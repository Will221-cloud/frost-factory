import { DEFAULT_SIM_CONFIG, FEATURE_FLAGS, SimConfig, cloneConfig } from './config.ts';
import { PRESET_LAYOUTS } from './presets.ts';
import { PrototypeBScene, ToolMode } from './PrototypeBScene.ts';
import { PrototypeBSim } from './sim.ts';
import { Building, DIR_LABEL, Direction } from './types.ts';

const BUILDING_NAMES: Record<Building['type'], string> = {
  furnace: '核心爐火 (2×2 固定)',
  unload: '卸貨口 Lv1 (共用 48 格)',
  warehouse: '倉庫口 Lv1 (成品入倉)',
  belt: 'Mk1 輸送帶 (6.0 件/分)',
  splitter: '分揀器 (平均 / 優先)',
  thawer: '解凍機 (慢 2.5 / 快 6.0)',
  processor: '加工機 (2 進 1 出 + 廢渣)',
  recycler: '回收機 (吃渣 3.0 / 淨 -6kW)',
  vent: '排放口 (保底 12.0 件/分)',
};

const STATUS_NAMES: Record<Building['status'], string> = {
  idle: '待命',
  working: '運作中',
  starved: '缺料',
  blocked_output: '輸出回壓 (滿 3 格)',
  blocked_slag: '廢渣回壓 (滿 3 格)',
  throttled: '熱能降速中',
};

const CONFIG_EDIT_META: Array<{ key: keyof SimConfig; label: string; step: string }> = [
  { key: 'unloadStagingCapacity', label: '卸貨暫存上限 (件)', step: '1' },
  { key: 'unloadRateLv1', label: '卸貨口 Lv1 速率 (件/分)', step: '0.5' },
  { key: 'warehouseRateLv1', label: '倉庫口 Lv1 速率 (件/分)', step: '0.5' },
  { key: 'beltMk1Rate', label: 'Mk1 輸送帶速率 (件/分)', step: '0.5' },
  { key: 'beltTravelSecPerTile', label: '輸送帶單格移動秒數', step: '0.1' },
  { key: 'machineInputBuffer', label: '機台輸入緩衝 (格)', step: '1' },
  { key: 'machineOutputBuffer', label: '機台輸出緩衝 (格)', step: '1' },
  { key: 'thawSlowRate', label: '解凍慢檔速率 (件/分)', step: '0.5' },
  { key: 'thawSlowKw', label: '解凍慢檔功率 (kW)', step: '1' },
  { key: 'thawFastRate', label: '解凍快檔速率 (件/分)', step: '0.5' },
  { key: 'thawFastKw', label: '解凍快檔功率 (kW)', step: '1' },
  { key: 'thawFastDamageRate', label: '解凍快檔損壞率 (0-1)', step: '0.05' },
  { key: 'thawRevealProgress', label: '解凍揭露進度 (0-1)', step: '0.05' },
  { key: 'processorCycleSec', label: '加工機循環秒數 (2進1出)', step: '1' },
  { key: 'processorKw', label: '加工機功率 (kW)', step: '1' },
  { key: 'recyclerRate', label: '回收機吃渣速率 (件/分)', step: '0.5' },
  { key: 'recyclerDriveKw', label: '回收機驅動功耗 (kW)', step: '1' },
  { key: 'recyclerRegenKw', label: '回收機回生功率 (kW)', step: '1' },
  { key: 'ventMaxRate', label: '排放口保底速率 (件/分)', step: '1' },
  { key: 'ventKwPerItemPerMin', label: '排放耗能 (kW per 件/分)', step: '0.5' },
  { key: 'furnaceSupplyLv1', label: '爐火 Lv1 供給 (kW)', step: '5' },
  { key: 'beaconMinKw', label: '信標保底功率 (kW)', step: '1' },
  { key: 'beaconMaxKw', label: '信標滿功率上限 (kW)', step: '1' },
];

const FLAG_LABELS: Array<{ key: keyof typeof FEATURE_FLAGS; label: string }> = [
  { key: 'enableDistanceDecay', label: '距離衰減（貼爐過熱 / 6+格 +8%）' },
  { key: 'enableOverclock', label: '超頻（Satisfactory 指數曲線）' },
  { key: 'enableHighPressureOrders', label: '高壓訂單' },
  { key: 'enableFurnaceLv3', label: '爐火 Lv3 (280 kW)' },
  { key: 'enableConditionSensors', label: '條件感測器' },
  { key: 'enableModeBlueprints', label: '模式藍圖' },
  { key: 'enableFilterSplitter', label: '分揀器篩選模式（Lv2 解鎖）' },
];

function fmtClock(sec: number): string {
  const m = Math.floor(sec / 60);
  const s = Math.floor(sec % 60);
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

export class PrototypeBUI {
  private sim: PrototypeBSim;
  private scene: PrototypeBScene;

  constructor(sim: PrototypeBSim, scene: PrototypeBScene) {
    this.sim = sim;
    this.scene = scene;
    this.bindControls();
    this.populatePresets();
    this.updateTelemetry();
  }

  public showToast(message: string, kind: 'info' | 'warn' | 'err' = 'info'): void {
    const container = document.getElementById('toast-container');
    if (!container) return;
    const el = document.createElement('div');
    el.className = `toast ${kind === 'warn' ? 'toast-warn' : kind === 'err' ? 'toast-err' : ''}`;
    el.textContent = message;
    container.appendChild(el);
    window.setTimeout(() => {
      el.remove();
    }, 2600);
  }

  private getSeed(): number {
    const input = document.getElementById('seed-input') as HTMLInputElement | null;
    const parsed = Number(input?.value);
    return Number.isFinite(parsed) && parsed > 0 ? Math.floor(parsed) : this.sim.config.defaultSeed;
  }

  private populatePresets(): void {
    const select = document.getElementById('preset-select') as HTMLSelectElement | null;
    if (!select) return;
    select.innerHTML = '';
    for (const p of PRESET_LAYOUTS) {
      const opt = document.createElement('option');
      opt.value = p.id;
      opt.textContent = p.name;
      select.appendChild(opt);
    }
    select.addEventListener('change', () => {
      const preset = PRESET_LAYOUTS.find((p) => p.id === select.value);
      if (!preset) return;
      this.scene.cancelMoveRestore();
      this.sim.loadPreset(preset, this.getSeed());
      this.scene.selectedBuildingId = null;
      this.updateInspector(null);
      this.updateTelemetry();
      this.showToast(`已載入：${preset.name}`);
    });
  }

  private bindControls(): void {
    // Speed buttons
    document.querySelectorAll<HTMLButtonElement>('[data-speed]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const sp = Number(btn.dataset.speed);
        this.setSpeed(sp);
      });
    });

    // Drop buttons
    document.getElementById('btn-drop-24')?.addEventListener('click', () => {
      const seed = this.getSeed();
      const res = this.sim.triggerDrop(24, seed, false);
      if (!res.ok) this.showToast(res.reason || '倒貨失敗', 'err');
      else this.showToast(`已倒貨 ${res.dropped} 件（Seed #${seed}），清貨計時開始`);
      this.updateTelemetry();
    });

    document.getElementById('btn-drop-48')?.addEventListener('click', () => {
      const seed = this.getSeed();
      const res = this.sim.triggerDrop(48, seed, false);
      if (!res.ok) this.showToast(res.reason || '倒貨失敗', 'err');
      else this.showToast(`已倒貨 ${res.dropped} 件（雙人 24+24，Seed #${seed}）`);
      this.updateTelemetry();
    });

    document.getElementById('btn-reset-run')?.addEventListener('click', () => {
      this.sim.resetTelemetryAndItems(this.getSeed());
      this.updateTelemetry();
      this.updateInspector(this.scene.selectedBuildingId);
      this.showToast('已清空物品與遙測（保留目前產線配置）');
    });

    // Build toolbar
    document.querySelectorAll<HTMLButtonElement>('[data-tool]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const tool = btn.dataset.tool as ToolMode;
        this.scene.setTool(tool);
      });
    });

    document.getElementById('btn-rotate')?.addEventListener('click', () => {
      this.scene.rotateBuildOrSelection();
    });

    // Modals
    document.getElementById('btn-config')?.addEventListener('click', () => this.openConfigModal());
    document.getElementById('btn-benchmark')?.addEventListener('click', () => this.openBenchmarkModal());
    document.getElementById('btn-help')?.addEventListener('click', () => this.openModal('modal-help'));

    document.querySelectorAll<HTMLElement>('.modal-close').forEach((btn) => {
      btn.addEventListener('click', () => {
        const target = btn.dataset.close;
        if (target) this.closeModal(target);
      });
    });

    document.getElementById('btn-config-reset')?.addEventListener('click', () => {
      this.sim.config = cloneConfig(DEFAULT_SIM_CONFIG);
      this.renderConfigModalBody();
      this.showToast('已還原 SPEC_PROTOTYPE_B v0.1 預設常數');
    });

    document.getElementById('btn-config-apply')?.addEventListener('click', () => {
      this.applyConfigModalValues();
      this.closeModal('modal-config');
      this.showToast('已套用常數設定');
    });

    document.getElementById('btn-rerun-benchmark')?.addEventListener('click', () => {
      this.renderBenchmarkModalBody();
    });

    // Keyboard shortcuts
    window.addEventListener('keydown', (e) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLSelectElement) return;
      const k = e.key.toLowerCase();
      if (k === 'escape') {
        this.scene.setTool('select');
        document.querySelectorAll('.modal').forEach((m) => m.classList.add('hidden'));
      } else if (k === '1') this.scene.setTool('belt');
      else if (k === '2') this.scene.setTool('splitter');
      else if (k === '3') this.scene.setTool('thawer');
      else if (k === '4') this.scene.setTool('processor');
      else if (k === '5') this.scene.setTool('recycler');
      else if (k === '6') this.scene.setTool('vent');
      else if (k === 'm') this.scene.setTool('move');
      else if (k === 'x') this.scene.setTool('demolish');
      else if (k === 'r') this.scene.rotateBuildOrSelection();
      else if (k === 't') this.toggleSelectedPrimaryMode();
      else if (k === 'f') this.toggleSelectedSecondaryOption();
      else if (k === ' ') {
        e.preventDefault();
        this.setSpeed(this.scene.speedMultiplier === 0 ? 1 : 0);
      }
    });
  }

  private setSpeed(sp: number): void {
    this.scene.speedMultiplier = sp;
    document.querySelectorAll<HTMLButtonElement>('[data-speed]').forEach((b) => {
      b.classList.toggle('active', Number(b.dataset.speed) === sp);
    });
  }

  public syncToolHighlight(tool: ToolMode): void {
    document.querySelectorAll<HTMLButtonElement>('[data-tool]').forEach((b) => {
      b.classList.toggle('active', b.dataset.tool === tool);
    });
  }

  public syncDirectionLabel(dir: Direction): void {
    const el = document.getElementById('rotate-label');
    if (el) el.textContent = `朝${DIR_LABEL[dir]}`;
  }

  private toggleSelectedPrimaryMode(): void {
    const id = this.scene.selectedBuildingId;
    if (id === null) return;
    const b = this.sim.getBuildingById(id);
    if (!b) return;
    if (b.type === 'thawer') {
      const next = this.sim.toggleThawMode(b.id);
      this.showToast(`解凍機已切換為：${next === 'fast' ? '快檔 (6.0/m, 28kW, 35%損)' : '慢檔 (2.5/m, 10kW, 0%損)'}`);
      this.updateInspector(b.id);
    } else if (b.type === 'splitter') {
      const next = this.sim.toggleSplitterMode(b.id);
      this.showToast(`分揀器已切換為：${next === 'priority' ? '優先模式' : '平均模式'}`);
      this.updateInspector(b.id);
    }
  }

  private toggleSelectedSecondaryOption(): void {
    const id = this.scene.selectedBuildingId;
    if (id === null) return;
    const b = this.sim.getBuildingById(id);
    if (!b) return;
    if (b.type === 'processor') {
      const side = this.sim.flipProcessorSlagSide(b.id);
      this.showToast(`加工機廢渣出口已翻轉至：${side === 'right' ? '右側' : '左側'}`);
      this.updateInspector(b.id);
    } else if (b.type === 'splitter') {
      const side = this.sim.cycleSplitterPrioritySide(b.id);
      const label = side === 'front' ? '正前方' : side === 'right' ? '右側' : '左側';
      this.showToast(`分揀器優先出口改為：${label}`);
      this.updateInspector(b.id);
    }
  }

  public updateTelemetry(): void {
    const t = this.sim.getTelemetry();

    const clock = document.getElementById('sim-clock');
    if (clock) clock.textContent = fmtClock(t.simTimeSec);

    // Power bar segments (percentage of furnaceSupplyKw = 80)
    const supply = Math.max(1, t.furnaceSupplyKw);
    const floorPct = (this.sim.config.beaconMinKw / supply) * 100;
    const lineUsed = Math.min(t.lineBudgetKw, t.netLineDemandKw);
    const linePct = (lineUsed / supply) * 100;
    const bonusKw = Math.max(0, t.beaconKw - this.sim.config.beaconMinKw);
    const bonusPct = (bonusKw / supply) * 100;

    const elFloor = document.getElementById('bar-beacon-floor');
    const elLine = document.getElementById('bar-line');
    const elBonus = document.getElementById('bar-beacon-bonus');
    if (elFloor) elFloor.style.width = `${floorPct}%`;
    if (elLine) {
      elLine.style.width = `${linePct}%`;
      elLine.classList.toggle('overloaded', t.isThrottled);
    }
    if (elBonus) elBonus.style.width = `${bonusPct}%`;

    const badge = document.getElementById('power-scale-badge');
    if (badge) {
      if (t.isThrottled) {
        badge.className = 'badge badge-warn';
        badge.textContent = `${(t.powerScale * 100).toFixed(1)}% 熱能降速`;
      } else {
        badge.className = 'badge badge-ok';
        badge.textContent = '100% 滿速';
      }
    }

    this.setText(
      'tel-beacon',
      `${t.beaconKw.toFixed(1)} / 最低 ${t.minBeaconKw.toFixed(1)} kW`,
    );
    this.setText(
      'tel-demand',
      `${t.netLineDemandKw.toFixed(1)} / ${t.lineBudgetKw.toFixed(0)} kW`,
    );
    this.setText('tel-regen', t.recyclerRegenKw > 0 ? `-${t.recyclerRegenKw.toFixed(1)} kW` : '0.0 kW');
    this.setText(
      'tel-throttles',
      `${t.thermalThrottleCount} 次 (${t.thermalThrottleDurationSec.toFixed(1)}s)`,
    );

    // Utilization
    this.setBar('bar-util-thaw', 'tel-util-thaw', t.thawerUtilPct);
    this.setBar('bar-util-proc', 'tel-util-proc', t.processorUtilPct);
    this.setBar('bar-util-rec', 'tel-util-rec', t.recyclerUtilPct);

    // Queues & outputs
    this.setText('tel-unload', `${t.unloadStagingCount} / ${t.unloadStagingCapacity}`);
    this.setText('tel-queues', `${t.itemsOnBelts} / ${t.itemsInMachines}`);
    this.setText('tel-maxbuf', `${t.maxInputQueue} / ${t.maxOutputQueue} (限3)`);
    this.setText(
      'tel-finished',
      `${t.finishedStoredCount} (${t.finishedTotalValue.toFixed(1)}價)`,
    );
    this.setText(
      'tel-slag',
      `${t.slagProducedCount} / ${t.slagRecycledCount} / ${t.slagVentedCount}`,
    );
    this.setText('tel-meltwater', `${t.meltwaterTotalUnits.toFixed(0)} 單位`);

    // Active or Completed Drop Batch
    const dropBox = document.getElementById('drop-status-box');
    if (dropBox) {
      if (t.activeDrop) {
        const d = t.activeDrop;
        const elapsedSec = t.simTimeSec - d.startSec;
        const done = t.finishedStoredCount - d.finishedAtStart;
        const m8 = d.productsAt8Min !== null ? ` · 8分進度 ${d.productsAt8Min}/${d.expectedProducts}` : '';
        dropBox.innerHTML = `
          <div class="drop-row">
            <span>清貨進行中（倒貨 ${d.droppedItems} 件）</span>
            <strong class="val-warm">${(elapsedSec / 60).toFixed(2)} 分</strong>
          </div>
          <div class="drop-row">
            <span>成品入倉進度</span>
            <strong>${done} / ${d.expectedProducts} 件${m8}</strong>
          </div>
        `;
      } else if (t.lastCompletedDrop) {
        const d = t.lastCompletedDrop;
        const mins = (d.completedSec ?? 0) / 60;
        const m8 =
          d.productsAt8Min !== null ? ` · 8分里程碑 ${d.productsAt8Min}/${d.expectedProducts}` : '';
        dropBox.innerHTML = `
          <div class="drop-row">
            <span>上次清貨完成（${d.droppedItems} 件）</span>
            <strong class="val-good">${mins.toFixed(2)} 分鐘</strong>
          </div>
          <div class="drop-row">
            <span>Seed #${d.seed}</span>
            <strong>${d.expectedProducts}/${d.expectedProducts} 入倉${m8}</strong>
          </div>
        `;
      } else {
        dropBox.innerHTML =
          '<div class="drop-box-empty">點擊上方「倒貨 24 件」或「倒貨 48 件」開始清貨計時（清貨＝成品入倉）</div>';
      }
    }

    // Refresh inspector live values if a building is selected
    if (this.scene.selectedBuildingId !== null) {
      this.updateInspector(this.scene.selectedBuildingId);
    }
  }

  public updateInspector(buildingId: number | null): void {
    const typeEl = document.getElementById('inspector-type');
    const body = document.getElementById('inspector-body');
    if (!typeEl || !body) return;

    if (buildingId === null) {
      typeEl.textContent = '未選取';
      typeEl.className = 'badge badge-muted';
      body.innerHTML =
        '<p class="muted-hint">點選場上任一建築檢視緩衝、稼動率與熱能，或切換解凍慢／快檔、分揀平均／優先模式。</p>';
      return;
    }

    const b = this.sim.getBuildingById(buildingId);
    if (!b) {
      this.updateInspector(null);
      return;
    }

    typeEl.textContent = BUILDING_NAMES[b.type];
    typeEl.className = 'badge badge-ok';

    const ring = this.sim.getHeatRing(b.x, b.y);
    const zoneLabel =
      ring === 0
        ? '爐火本體'
        : ring === 1
          ? '過熱圈（v0.1 關閉）'
          : ring <= 5
            ? `黃金區（第 ${ring} 格）`
            : `衰減區（第 ${ring} 格，v0.1 關閉）`;

    const totalT = b.workingTimeSec + b.starvedTimeSec + b.blockedTimeSec;
    const utilPct = totalT > 0 ? ((b.workingTimeSec / totalT) * 100).toFixed(1) : '0.0';

    let rowsHtml = `
      <div class="inspector-kv"><span>座標 / 熱區</span><strong>(${b.x}, ${b.y}) · ${zoneLabel}</strong></div>
      <div class="inspector-kv"><span>目前狀態</span><strong>${STATUS_NAMES[b.status]}</strong></div>
      <div class="inspector-kv"><span>即時熱能</span><strong>${b.activePowerKw >= 0 ? '+' : ''}${b.activePowerKw.toFixed(1)} kW</strong></div>
    `;

    if (b.type === 'thawer') {
      const dmgPct = b.activeItem ? (b.activeItem.fastWorkFraction * 35).toFixed(1) : b.thawMode === 'fast' ? '35.0' : '0.0';
      const revealInfo = b.activeItem
        ? b.activeItem.revealed
          ? `已揭露：${b.activeItem.scrapName}`
          : `未揭露（${Math.floor(b.progress * 100)}% / 50%）`
        : '無作業中料件';
      rowsHtml += `
        <div class="inspector-kv"><span>檔位 / 損壞預估</span><strong>${b.thawMode === 'fast' ? '快檔 6.0/m' : '慢檔 2.5/m'} · 損 ${dmgPct}%</strong></div>
        <div class="inspector-kv"><span>50% 揭露狀態</span><strong>${revealInfo}</strong></div>
        <div class="inspector-kv"><span>進 / 出緩衝</span><strong>${b.inputBuffer.length}/3 · ${b.outputBuffer.length}/3</strong></div>
        <div class="inspector-kv"><span>單機稼動率</span><strong>${utilPct}% (累計 ${b.processedCount})</strong></div>
      `;
    } else if (b.type === 'processor') {
      rowsHtml += `
        <div class="inspector-kv"><span>進 / 成品 / 廢渣緩衝</span><strong>${b.inputBuffer.length}/3 · ${b.outputBuffer.length}/3 · ${b.slagBuffer.length}/3</strong></div>
        <div class="inspector-kv"><span>廢渣出口側</span><strong>${b.slagSide === 'right' ? '右側' : '左側'}（獨立口）</strong></div>
        <div class="inspector-kv"><span>單機稼動率</span><strong>${utilPct}% (累計 ${b.processedCount})</strong></div>
      `;
    } else if (b.type === 'splitter') {
      const pLabel = b.prioritySide === 'front' ? '正前' : b.prioritySide === 'right' ? '右側' : '左側';
      rowsHtml += `
        <div class="inspector-kv"><span>分流模式</span><strong>${b.splitterMode === 'priority' ? `優先 (${pLabel})` : '平均 (輪詢)'}</strong></div>
        <div class="inspector-kv"><span>累計通過</span><strong>${b.processedCount} 件</strong></div>
      `;
    } else if (b.type === 'recycler' || b.type === 'vent') {
      rowsHtml += `
        <div class="inspector-kv"><span>廢渣輸入緩衝</span><strong>${b.inputBuffer.length}/3</strong></div>
        <div class="inspector-kv"><span>單機稼動率</span><strong>${utilPct}% (累計 ${b.processedCount})</strong></div>
      `;
    } else if (b.type === 'unload') {
      rowsHtml += `
        <div class="inspector-kv"><span>共用暫存量</span><strong>${b.outputBuffer.length} / ${this.sim.config.unloadStagingCapacity} 件</strong></div>
        <div class="inspector-kv"><span>釋放上限</span><strong>${this.sim.config.unloadRateLv1.toFixed(1)} 件/分 (Lv1)</strong></div>
      `;
    }

    let actionsHtml = '<div class="inspector-actions">';
    if (b.type === 'thawer') {
      actionsHtml += `<button class="btn btn-primary btn-sm" id="insp-toggle-thaw">切${b.thawMode === 'slow' ? '快檔 (28kW)' : '慢檔 (10kW)'} [T]</button>`;
    }
    if (b.type === 'splitter') {
      actionsHtml += `<button class="btn btn-primary btn-sm" id="insp-toggle-split">切${b.splitterMode === 'even' ? '優先' : '平均'} [T]</button>`;
      if (b.splitterMode === 'priority') {
        actionsHtml += `<button class="btn btn-sm" id="insp-cycle-prio">換優先側 [F]</button>`;
      }
      actionsHtml += `<span class="locked-chip">篩選模式 (Lv2 解鎖)</span>`;
    }
    if (b.type === 'processor') {
      actionsHtml += `<button class="btn btn-sm" id="insp-flip-slag">翻轉廢渣口 [F]</button>`;
    }
    if (b.type !== 'furnace') {
      actionsHtml += `<button class="btn btn-sm" id="insp-rotate">旋轉 [R]</button>`;
      actionsHtml += `<button class="btn btn-sm" id="insp-move">無損搬移 [M]</button>`;
    }
    if (b.type !== 'furnace' && b.type !== 'unload' && b.type !== 'warehouse') {
      actionsHtml += `<button class="btn btn-danger btn-sm" id="insp-del">無損拆除 [X]</button>`;
    }
    actionsHtml += '</div>';

    body.innerHTML = rowsHtml + actionsHtml;

    document.getElementById('insp-toggle-thaw')?.addEventListener('click', () => this.toggleSelectedPrimaryMode());
    document.getElementById('insp-toggle-split')?.addEventListener('click', () => this.toggleSelectedPrimaryMode());
    document.getElementById('insp-cycle-prio')?.addEventListener('click', () => this.toggleSelectedSecondaryOption());
    document.getElementById('insp-flip-slag')?.addEventListener('click', () => this.toggleSelectedSecondaryOption());
    document.getElementById('insp-rotate')?.addEventListener('click', () => this.scene.rotateBuildOrSelection());
    document.getElementById('insp-move')?.addEventListener('click', () => {
      this.scene.setTool('move');
      this.showToast('搬移模式已啟動：點選建築拾取');
    });
    document.getElementById('insp-del')?.addEventListener('click', () => {
      const res = this.sim.demolishAt(b.x, b.y);
      if (res.ok) {
        this.scene.selectedBuildingId = null;
        this.updateInspector(null);
        this.showToast('已無損拆除建築');
      } else {
        this.showToast(res.reason || '無法拆除', 'err');
      }
    });
  }

  private openModal(id: string): void {
    document.getElementById(id)?.classList.remove('hidden');
  }

  private closeModal(id: string): void {
    document.getElementById(id)?.classList.add('hidden');
  }

  private openConfigModal(): void {
    this.renderConfigModalBody();
    this.openModal('modal-config');
  }

  private renderConfigModalBody(): void {
    const body = document.getElementById('config-modal-body');
    if (!body) return;

    const flagsHtml = FLAG_LABELS.map(
      (f) => `
      <div class="flag-card">
        <span>${f.label}</span>
        <span class="badge badge-muted">${FEATURE_FLAGS[f.key] ? 'ON' : 'OFF (v0.1)'}</span>
      </div>`,
    ).join('');

    const fieldsHtml = CONFIG_EDIT_META.map(
      (m) => `
      <div class="config-field">
        <label for="cfg-${m.key}">${m.label}</label>
        <input type="number" id="cfg-${m.key}" data-cfg-key="${m.key}" step="${m.step}" value="${this.sim.config[m.key]}" />
      </div>`,
    ).join('');

    body.innerHTML = `
      <h4 style="margin-bottom:8px;color:var(--frost);">v0.1 功能開關（留開關、不實作玩法）</h4>
      <div class="flag-grid">${flagsHtml}</div>
      <h4 style="margin-bottom:8px;color:var(--frost);">集中可調速率與熱能常數（src/prototype-b/config.ts）</h4>
      <div class="config-grid">${fieldsHtml}</div>
    `;
  }

  private applyConfigModalValues(): void {
    const inputs = document.querySelectorAll<HTMLInputElement>('[data-cfg-key]');
    inputs.forEach((inp) => {
      const key = inp.dataset.cfgKey as keyof SimConfig;
      const val = Number(inp.value);
      if (Number.isFinite(val) && val >= 0) {
        (this.sim.config[key] as number) = val;
      }
    });
    this.updateTelemetry();
  }

  private openBenchmarkModal(): void {
    this.renderBenchmarkModalBody();
    this.openModal('modal-benchmark');
  }

  private renderBenchmarkModalBody(): void {
    const body = document.getElementById('benchmark-modal-body');
    if (!body) return;

    const seed = this.getSeed();
    const runCase = (presetId: string, drop: number, maxMin: number) => {
      const s = new PrototypeBSim(this.sim.config);
      const preset = PRESET_LAYOUTS.find((p) => p.id === presetId)!;
      s.loadPreset(preset, seed);
      s.triggerDrop(drop, seed, false);
      while (s.simTimeSec < maxMin * 60) {
        s.step(1.0);
        if (s.lastCompletedDrop && s.activeDrop === null) break;
      }
      return s.getTelemetry();
    };

    const t24 = runCase('starter_single', 24, 15);
    const t48 = runCase('starter_single', 48, 20);
    const tPar = runCase('advanced_parallel', 24, 10);
    const tBot = runCase('bottleneck_demo', 24, 15);

    // 10-min continuous stability check
    const s10 = new PrototypeBSim(this.sim.config);
    s10.loadPreset(PRESET_LAYOUTS.find((p) => p.id === 'advanced_parallel')!, seed);
    s10.triggerDrop(24, seed);
    for (let sec = 0; sec < 600; sec++) {
      if (sec === 240) s10.triggerDrop(24, seed + 1);
      if (sec === 480) s10.triggerDrop(24, seed + 2);
      s10.step(1.0);
    }
    const t10 = s10.getTelemetry();

    const rows = [
      {
        name: '初期單線 · 24 件倒貨',
        target: '6.60 分 (±10%)',
        actual: `${((t24.lastCompletedDrop?.completedSec ?? 0) / 60).toFixed(2)} 分`,
        extra: `稼動 解${t24.thawerUtilPct.toFixed(0)}%/加${t24.processorUtilPct.toFixed(0)}% · 降速 ${t24.thermalThrottleCount} 次`,
        beacon: `${t24.minBeaconKw.toFixed(1)} kW`,
        pass: Math.abs(((t24.lastCompletedDrop?.completedSec ?? 0) / 60 - 6.6) / 6.6) <= 0.1 && t24.minBeaconKw >= 15,
      },
      {
        name: '初期單線 · 48 件倒貨',
        target: '12.60 分 (±10%)',
        actual: `${((t48.lastCompletedDrop?.completedSec ?? 0) / 60).toFixed(2)} 分`,
        extra: `8分進度 ${t48.lastCompletedDrop?.productsAt8Min ?? '-'}/24 · 稼動 解${t48.thawerUtilPct.toFixed(0)}%/加${t48.processorUtilPct.toFixed(0)}%`,
        beacon: `${t48.minBeaconKw.toFixed(1)} kW`,
        pass: Math.abs(((t48.lastCompletedDrop?.completedSec ?? 0) / 60 - 12.6) / 12.6) <= 0.1 && t48.minBeaconKw >= 15,
      },
      {
        name: '進階並聯 3:2 · 24 件倒貨',
        target: '4.00 分 (±10%)',
        actual: `${((tPar.lastCompletedDrop?.completedSec ?? 0) / 60).toFixed(2)} 分`,
        extra: `回收 ${tPar.slagRecycledCount} / 排放 ${tPar.slagVentedCount} · 降速 ${tPar.thermalThrottleCount} 次`,
        beacon: `${tPar.minBeaconKw.toFixed(1)} kW`,
        pass: Math.abs(((tPar.lastCompletedDrop?.completedSec ?? 0) / 60 - 4.0) / 4.0) <= 0.1 && tPar.minBeaconKw >= 15,
      },
      {
        name: '瓶頸實驗場（故意塞車）',
        target: '觸發降速且慢於並聯',
        actual: `${((tBot.lastCompletedDrop?.completedSec ?? 0) / 60).toFixed(2)} 分`,
        extra: `降速 ${tBot.thermalThrottleCount} 次 (${tBot.thermalThrottleDurationSec.toFixed(1)}s)`,
        beacon: `${tBot.minBeaconKw.toFixed(1)} kW`,
        pass: tBot.thermalThrottleCount > 0 && tBot.minBeaconKw >= 15,
      },
      {
        name: '10 分鐘連續模擬壓測',
        target: '不死鎖＋信標 ≥ 15 kW',
        actual: `${t10.finishedStoredCount} 成品入倉`,
        extra: `廢渣 產${t10.slagProducedCount}/回${t10.slagRecycledCount}/排${t10.slagVentedCount} · 融冰水 ${t10.meltwaterTotalUnits}`,
        beacon: `${t10.minBeaconKw.toFixed(1)} kW`,
        pass: t10.finishedStoredCount >= 26 && t10.minBeaconKw >= 15,
      },
    ];

    body.innerHTML = `
      <p style="margin-bottom:10px;color:var(--text-muted);font-size:12px;">
        使用目前常數表與固定種子 <code>#${seed}</code> 離線執行完整離散事件模擬：
      </p>
      <table class="data-table">
        <thead>
          <tr>
            <th>驗收項目</th>
            <th>SPEC 目標</th>
            <th>實測結果</th>
            <th>信標最低值</th>
            <th>遙測摘要</th>
            <th>判定</th>
          </tr>
        </thead>
        <tbody>
          ${rows
            .map(
              (r) => `
            <tr>
              <td><strong>${r.name}</strong></td>
              <td class="mono">${r.target}</td>
              <td class="mono">${r.actual}</td>
              <td class="mono">${r.beacon}</td>
              <td>${r.extra}</td>
              <td><span class="badge ${r.pass ? 'badge-ok' : 'badge-warn'}">${r.pass ? 'PASS' : 'CHECK'}</span></td>
            </tr>`,
            )
            .join('')}
        </tbody>
      </table>
    `;
  }

  private setText(id: string, text: string): void {
    const el = document.getElementById(id);
    if (el) el.textContent = text;
  }

  private setBar(barId: string, textId: string, pct: number): void {
    const clamped = Math.max(0, Math.min(100, pct));
    const bar = document.getElementById(barId);
    if (bar) bar.style.width = `${clamped}%`;
    this.setText(textId, `${clamped.toFixed(0)}%`);
  }
}
