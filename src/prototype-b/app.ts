import Phaser from 'phaser';
import { PRESET_LAYOUTS } from './presets.ts';
import { PrototypeBScene } from './PrototypeBScene.ts';
import { PrototypeBSim } from './sim.ts';
import { PrototypeBUI } from './ui.ts';

/**
 * Mounts Prototype B v0.1 completely independently (unchanged logic & desktop layout).
 * Prototype B v0.2 mobile reflow & conveyor item visibility will arrive in Delivery #2.
 */
export function mountPrototypeB(rootEl: HTMLElement): void {
  rootEl.innerHTML = `
    <div id="app">
      <!-- Top Command Bar -->
      <header class="topbar">
        <div class="brand">
          <span class="brand-badge">原型乙 v0.1</span>
          <h1>Frost Factory 自動化鏈</h1>
          <a class="scene-pill" href="/" style="text-decoration:none;color:#bae6fd;" title="切換至獨立原型入口">
            ← 切換獨立入口（甲 / 乙）
          </a>
        </div>

        <div class="topbar-controls">
          <div class="control-group">
            <label for="preset-select">預設配置</label>
            <select id="preset-select"></select>
          </div>

          <div class="control-group speed-group" role="group" aria-label="模擬速度">
            <button class="btn btn-sm" data-speed="0" id="speed-0">⏸</button>
            <button class="btn btn-sm active" data-speed="1" id="speed-1">1×</button>
            <button class="btn btn-sm" data-speed="4" id="speed-4">4×</button>
            <button class="btn btn-sm" data-speed="10" id="speed-10">10×</button>
          </div>

          <div class="control-group drop-group">
            <input
              type="number"
              id="seed-input"
              value="20261228"
              title="固定種子（決定 8 種凍結垃圾分布與破損隨機序列）"
              aria-label="固定種子"
            />
            <button class="btn btn-primary btn-sm" id="btn-drop-24">倒貨 24 件</button>
            <button class="btn btn-accent btn-sm" id="btn-drop-48">倒貨 48 件</button>
            <button class="btn btn-ghost btn-sm" id="btn-reset-run" title="清空場上物品與遙測，保留目前建築配置">
              清場重跑
            </button>
          </div>

          <div class="control-group">
            <button class="btn btn-outline btn-sm" id="btn-benchmark">驗收基準</button>
            <button class="btn btn-outline btn-sm" id="btn-config">常數表</button>
            <button class="btn btn-outline btn-sm" id="btn-help">操作說明</button>
          </div>
        </div>
      </header>

      <!-- Main Workspace -->
      <main class="workspace">
        <section class="canvas-stage">
          <div id="phaser-container"></div>
          <div id="toast-container" class="toast-container" aria-live="polite"></div>

          <!-- Legend Overlay (top-left of canvas) -->
          <div class="canvas-legend">
            <span class="legend-item"><i class="dot dot-frozen"></i>凍結料</span>
            <span class="legend-item"><i class="dot dot-thawed"></i>完整解凍</span>
            <span class="legend-item"><i class="dot dot-damaged"></i>破損料 (40%)</span>
            <span class="legend-item"><i class="dot dot-finished"></i>成品</span>
            <span class="legend-item"><i class="dot dot-slag"></i>廢渣</span>
            <span class="legend-sep">|</span>
            <span class="legend-item"><i class="ring-chip ring-overheat"></i>1圈過熱(關)</span>
            <span class="legend-item"><i class="ring-chip ring-golden"></i>2–5圈黃金區</span>
            <span class="legend-item"><i class="ring-chip ring-cold"></i>6+圈衰減(關)</span>
          </div>

          <!-- Bottom Build Toolbar -->
          <div class="toolbar" id="build-toolbar">
            <button class="tool-btn active" data-tool="select" title="選取與設定建築 (Esc)">
              <kbd>Esc</kbd><span>選取</span>
            </button>
            <div class="tool-divider"></div>
            <button class="tool-btn" data-tool="belt" title="Mk1 輸送帶 6.0 件/分 — 支援左鍵拖曳連續鋪設 (1)">
              <kbd>1</kbd><span>Mk1 帶</span><small>6.0/m</small>
            </button>
            <button class="tool-btn" data-tool="splitter" title="分揀器：平均 / 優先模式 (2)">
              <kbd>2</kbd><span>分揀器</span><small>平/優</small>
            </button>
            <button class="tool-btn" data-tool="thawer" title="解凍機：慢 2.5(10kW) / 快 6.0(28kW, 35%損) + 50%揭露 (3)">
              <kbd>3</kbd><span>解凍機</span><small>2.5/6.0</small>
            </button>
            <button class="tool-btn" data-tool="processor" title="加工機：2進1出 4.0/m，產成品 2.0 + 廢渣 2.0，20kW (4)">
              <kbd>4</kbd><span>加工機</span><small>20kW</small>
            </button>
            <button class="tool-btn" data-tool="recycler" title="回收機：吃廢渣 3.0/m，驅動 6kW 回生 12kW (淨 -6kW) (5)">
              <kbd>5</kbd><span>回收機</span><small>-6kW</small>
            </button>
            <button class="tool-btn" data-tool="vent" title="排放口：保底吞吐 12.0/m，耗能 2.5kW/(件/分) (6)">
              <kbd>6</kbd><span>排放口</span><small>保底</small>
            </button>
            <div class="tool-divider"></div>
            <button class="tool-btn" data-tool="move" title="無損搬移（含卸貨口/倉庫口，設定與緩衝跟著走；爐火不可搬）(M)">
              <kbd>M</kbd><span>搬移</span>
            </button>
            <button class="tool-btn tool-danger" data-tool="demolish" title="無損拆除（爐火不可拆；卸貨/倉庫請用搬移）(X)">
              <kbd>X</kbd><span>拆除</span>
            </button>
            <button class="tool-btn" id="btn-rotate" title="順時針旋轉方向 (R)">
              <kbd>R</kbd><span id="rotate-label">朝東 →</span>
            </button>
          </div>
        </section>

        <!-- Right Telemetry & Inspector Sidebar -->
        <aside class="sidebar">
          <div class="panel">
            <div class="panel-header">
              <h2>熱能與信標（保底 ≥ 15 kW）</h2>
              <span id="power-scale-badge" class="badge badge-ok">100% 滿速</span>
            </div>

            <div class="power-bar-wrap">
              <div class="power-bar">
                <div class="power-seg seg-beacon-floor" id="bar-beacon-floor" style="width: 18.75%"></div>
                <div class="power-seg seg-line" id="bar-line" style="width: 0%"></div>
                <div class="power-seg seg-beacon-bonus" id="bar-beacon-bonus" style="width: 12.5%"></div>
              </div>
              <div class="power-bar-labels">
                <span>信標保底 15</span>
                <span>產線預算 65 kW</span>
                <span>爐火 80 kW</span>
              </div>
            </div>

            <div class="metric-grid">
              <div class="metric">
                <span class="metric-label">信標即時 / 最低</span>
                <strong id="tel-beacon" class="metric-val val-warm">25.0 / 25.0 kW</strong>
              </div>
              <div class="metric">
                <span class="metric-label">產線淨耗 / 預算</span>
                <strong id="tel-demand" class="metric-val">0.0 / 65 kW</strong>
              </div>
              <div class="metric">
                <span class="metric-label">回收淨回生</span>
                <strong id="tel-regen" class="metric-val val-good">0.0 kW</strong>
              </div>
              <div class="metric">
                <span class="metric-label">熱能降速次數</span>
                <strong id="tel-throttles" class="metric-val">0 次 (0.0s)</strong>
              </div>
            </div>
          </div>

          <div class="panel">
            <div class="panel-header">
              <h2>清貨與產線遙測</h2>
              <span id="sim-clock" class="mono-pill">00:00</span>
            </div>

            <div id="drop-status-box" class="drop-box">
              <div class="drop-box-empty">點擊上方「倒貨 24 件」或「倒貨 48 件」開始清貨計時</div>
            </div>

            <div class="util-rows">
              <div class="util-row">
                <span>解凍機稼動率</span>
                <div class="mini-bar"><div id="bar-util-thaw" style="width: 0%"></div></div>
                <strong id="tel-util-thaw">0%</strong>
              </div>
              <div class="util-row">
                <span>加工機稼動率</span>
                <div class="mini-bar"><div id="bar-util-proc" style="width: 0%"></div></div>
                <strong id="tel-util-proc">0%</strong>
              </div>
              <div class="util-row">
                <span>回收機稼動率</span>
                <div class="mini-bar"><div id="bar-util-rec" style="width: 0%"></div></div>
                <strong id="tel-util-rec">0%</strong>
              </div>
            </div>

            <div class="metric-grid compact">
              <div class="metric">
                <span class="metric-label">卸貨暫存</span>
                <strong id="tel-unload">0 / 48</strong>
              </div>
              <div class="metric">
                <span class="metric-label">帶上 / 機台排隊</span>
                <strong id="tel-queues">0 / 0</strong>
              </div>
              <div class="metric">
                <span class="metric-label">最大進 / 出緩衝</span>
                <strong id="tel-maxbuf">0 / 0 (限3)</strong>
              </div>
              <div class="metric">
                <span class="metric-label">成品入倉 (價值)</span>
                <strong id="tel-finished" class="val-gold">0 (0.0)</strong>
              </div>
              <div class="metric">
                <span class="metric-label">廢渣 產/回/排</span>
                <strong id="tel-slag">0 / 0 / 0</strong>
              </div>
              <div class="metric">
                <span class="metric-label">融冰水 (自動排)</span>
                <strong id="tel-meltwater">0 單位</strong>
              </div>
            </div>
          </div>

          <div class="panel inspector-panel">
            <div class="panel-header">
              <h2>建築檢查與設定</h2>
              <span id="inspector-type" class="badge badge-muted">未選取</span>
            </div>
            <div id="inspector-body" class="inspector-body">
              <p class="muted-hint">
                點選場上任一建築檢視進/出緩衝（各 3 格）、稼動率、狀態，或即時切換解凍慢/快檔與分揀平均/優先模式。
              </p>
            </div>
          </div>
        </aside>
      </main>
    </div>

    <div id="modal-config" class="modal hidden" role="dialog" aria-modal="true">
      <div class="modal-card modal-wide">
        <div class="modal-header">
          <h3>集中可調常數表 &amp; v0.1 功能開關</h3>
          <button class="btn btn-ghost btn-sm modal-close" data-close="modal-config">✕</button>
        </div>
        <div class="modal-body" id="config-modal-body"></div>
        <div class="modal-footer">
          <button class="btn btn-ghost btn-sm" id="btn-config-reset">還原 SPEC v0.1 預設值</button>
          <button class="btn btn-primary btn-sm" id="btn-config-apply">套用至目前模擬</button>
        </div>
      </div>
    </div>

    <div id="modal-benchmark" class="modal hidden" role="dialog" aria-modal="true">
      <div class="modal-card modal-wide">
        <div class="modal-header">
          <h3>SPEC_PROTOTYPE_B v0.1 自動化驗收基準</h3>
          <button class="btn btn-ghost btn-sm modal-close" data-close="modal-benchmark">✕</button>
        </div>
        <div class="modal-body" id="benchmark-modal-body"></div>
        <div class="modal-footer">
          <button class="btn btn-primary btn-sm" id="btn-rerun-benchmark">重新執行基準模擬</button>
          <button class="btn btn-ghost btn-sm modal-close" data-close="modal-benchmark">關閉</button>
        </div>
      </div>
    </div>

    <div id="modal-help" class="modal hidden" role="dialog" aria-modal="true">
      <div class="modal-card">
        <div class="modal-header">
          <h3>原型乙 v0.1 操作說明與驗收指引</h3>
          <button class="btn btn-ghost btn-sm modal-close" data-close="modal-help">✕</button>
        </div>
        <div class="modal-body help-body">
          <h4>快速驗證開工單目標</h4>
          <ol>
            <li><strong>初期單線清貨時間</strong>：預設為「① 初期單線」，按 <code>4×</code> 或 <code>10×</code> 再點「倒貨 24 件」或「倒貨 48 件」，確認清貨（成品入倉）約 <code>6.6 / 12.6 分鐘</code>（±10% 內）。</li>
            <li><strong>故意製造瓶頸再重排解掉</strong>：切換至「② 瓶頸實驗場」並倒貨 48 件，觀察單條 Mk1 帶塞車與全排放 <code>70 kW &gt; 65 kW</code> 觸發降速（信標死守 <code>15 kW</code>）。</li>
            <li><strong>解凍 50% 揭露與切檔損壞</strong>：選取運作中的解凍機按 <code>T</code> 切換慢／快檔。</li>
            <li><strong>無損搬移與爐火保護</strong>：按 <code>M</code> 點選任一建築（含卸貨口／倉庫口）即可無損搬移；中央 2×2 爐火不可拆搬。</li>
          </ol>
        </div>
        <div class="modal-footer">
          <button class="btn btn-primary btn-sm modal-close" data-close="modal-help">開始測試</button>
        </div>
      </div>
    </div>
  `;

  const container = document.getElementById('phaser-container');
  if (!container) throw new Error('Missing #phaser-container');

  const sim = new PrototypeBSim();
  sim.loadPreset(PRESET_LAYOUTS[0], sim.config.defaultSeed);

  const scene = new PrototypeBScene();
  let ui: PrototypeBUI | null = null;

  scene.initData(sim, {
    onSelectBuilding: (id) => ui?.updateInspector(id),
    onToolChange: (tool) => ui?.syncToolHighlight(tool),
    onDirChange: (dir) => ui?.syncDirectionLabel(dir),
    onToast: (msg, kind) => ui?.showToast(msg, kind),
    onTelemetryTick: () => ui?.updateTelemetry(),
  });

  const game = new Phaser.Game({
    type: Phaser.AUTO,
    parent: container,
    width: Math.max(880, container.clientWidth),
    height: Math.max(660, container.clientHeight),
    backgroundColor: '#0b121c',
    antialias: true,
    scale: {
      mode: Phaser.Scale.RESIZE,
      autoCenter: Phaser.Scale.CENTER_BOTH,
    },
    scene: [scene],
  });

  ui = new PrototypeBUI(sim, scene);

  (window as unknown as Record<string, unknown>).__FROST_SIM__ = sim;
  (window as unknown as Record<string, unknown>).__FROST_GAME__ = game;
}
