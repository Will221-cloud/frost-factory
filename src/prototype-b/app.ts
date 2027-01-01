import Phaser from 'phaser';
import { PRESET_LAYOUTS } from './presets.ts';
import { PrototypeBScene } from './PrototypeBScene.ts';
import { PrototypeBSim } from './sim.ts';
import { PrototypeBUI } from './ui.ts';

/**
 * Mounts Prototype B v0.2 completely independently from Prototype A.
 * Desktop (>=1024x560): full 2-column command layout.
 * Mobile Landscape (844x390 / 800x360 / tablets): top compact controls, full-width canvas
 * with pan/pinch-zoom, and bottom tabbed drawer (建造 / 數據[預設收合] / 預設).
 */
export function mountPrototypeB(rootEl: HTMLElement): void {
  rootEl.innerHTML = `
    <div id="app" class="pb-app">
      <!-- Top Command Bar (Desktop full + Mobile compact >=44px touch targets) -->
      <header class="topbar pb-topbar">
        <div class="brand pb-brand">
          <span class="brand-badge">原型乙 v0.2</span>
          <h1 class="pb-title">Frost Factory 自動化鏈</h1>
          <a class="scene-pill pb-entry-link" href="./" title="切換至獨立原型入口">入口</a>
        </div>

        <div class="topbar-controls pb-controls">
          <div class="control-group pb-preset-group">
            <label for="preset-select" class="desktop-only">預設配置</label>
            <select id="preset-select" aria-label="預設配置"></select>
          </div>

          <div class="control-group speed-group" role="group" aria-label="模擬速度">
            <button class="btn btn-sm pb-touch-target" data-speed="0" id="speed-0">⏸</button>
            <button class="btn btn-sm pb-touch-target active" data-speed="1" id="speed-1">1×</button>
            <button class="btn btn-sm pb-touch-target" data-speed="4" id="speed-4">4×</button>
            <button class="btn btn-sm pb-touch-target" data-speed="10" id="speed-10">10×</button>
          </div>

          <div class="control-group drop-group">
            <input
              type="number"
              id="seed-input"
              class="desktop-only"
              value="20261228"
              title="固定種子（決定 8 種凍結垃圾分布與破損隨機序列）"
              aria-label="固定種子"
            />
            <button class="btn btn-primary btn-sm pb-touch-target" id="btn-drop-24">
              <span class="desktop-only">倒貨 24 件</span>
              <span class="mobile-only">倒24</span>
            </button>
            <button class="btn btn-accent btn-sm pb-touch-target" id="btn-drop-48">
              <span class="desktop-only">倒貨 48 件</span>
              <span class="mobile-only">倒48</span>
            </button>
            <button class="btn btn-ghost btn-sm desktop-only" id="btn-reset-run" title="清空場上物品與遙測，保留目前建築配置">
              清場重跑
            </button>
          </div>

          <!-- Mobile live mini status pill (1-tap toggles Data drawer) -->
          <button class="pb-mini-status mobile-only" id="pb-mini-status" type="button" title="點選展開遙測數據">
            <span id="pb-mini-beacon">25kW</span>
            <span>·</span>
            <span id="pb-mini-clock" class="mono">00:00</span>
          </button>

          <div class="control-group desktop-only">
            <button class="btn btn-outline btn-sm" id="btn-benchmark">驗收基準</button>
            <button class="btn btn-outline btn-sm" id="btn-config">常數表</button>
            <button class="btn btn-outline btn-sm" id="btn-help">操作說明</button>
          </div>
        </div>
      </header>

      <!-- Main Workspace -->
      <main class="workspace pb-workspace">
        <section class="canvas-stage pb-stage">
          <div id="phaser-container"></div>
          <div id="toast-container" class="toast-container" aria-live="polite"></div>

          <!-- Legend Overlay (top-left of canvas) -->
          <div class="canvas-legend pb-legend">
            <span class="legend-item"><i class="dot dot-frozen"></i>凍結</span>
            <span class="legend-item"><i class="dot dot-thawed"></i>解凍</span>
            <span class="legend-item"><i class="dot dot-damaged"></i>破損</span>
            <span class="legend-item"><i class="dot dot-finished"></i>成品</span>
            <span class="legend-item"><i class="dot dot-slag"></i>廢渣</span>
            <span class="legend-sep desktop-only">|</span>
            <span class="legend-item desktop-only"><i class="ring-chip ring-overheat"></i>1圈過熱(關)</span>
            <span class="legend-item desktop-only"><i class="ring-chip ring-golden"></i>2–5圈黃金區</span>
            <span class="legend-item desktop-only"><i class="ring-chip ring-cold"></i>6+圈衰減(關)</span>
          </div>

          <!-- Camera Zoom / Center Controls (top-right of canvas, >=44x44 CSS px on mobile) -->
          <div class="pb-cam-controls">
            <button class="pb-cam-btn" id="pb-zoom-in" type="button" title="放大畫面">＋</button>
            <button class="pb-cam-btn" id="pb-zoom-out" type="button" title="縮小畫面">－</button>
            <button class="pb-cam-btn" id="pb-zoom-reset" type="button" title="重置置中">置中</button>
          </div>

          <!-- Mobile Anti-Misclick Confirm Bar (Move Place / Demolish) -->
          <div id="pb-confirm-bar" class="pb-confirm-bar hidden" role="alert">
            <span id="pb-confirm-label">確認操作？</span>
            <div class="pb-confirm-actions">
              <button class="btn btn-sm pb-touch-target" id="pb-confirm-rotate" type="button">旋轉 R</button>
              <button class="btn btn-primary btn-sm pb-touch-target" id="pb-confirm-ok" type="button">確認</button>
              <button class="btn btn-danger btn-sm pb-touch-target" id="pb-confirm-cancel" type="button">取消</button>
            </div>
          </div>

          <!-- Mobile Quick Inspector Chip (appears above dock when selecting a machine on mobile) -->
          <div id="pb-quick-insp" class="pb-quick-insp mobile-only hidden"></div>

          <!-- Mobile Drawer Sheet: Presets & Tools (tab = 'presets') -->
          <div id="pb-presets-sheet" class="pb-sheet hidden">
            <div class="pb-sheet-header">
              <strong>預設配置與驗收工具</strong>
              <button class="btn btn-sm pb-touch-target" id="pb-close-presets" type="button">收合 ✕</button>
            </div>
            <div class="pb-sheet-body">
              <div id="pb-preset-cards" class="pb-preset-cards"></div>
              <div class="pb-sheet-tools">
                <label class="pb-seed-inline">
                  <span>固定種子</span>
                  <input type="number" id="seed-input-mobile" value="20261228" />
                </label>
                <button class="btn btn-sm pb-touch-target" id="btn-reset-run-mobile" type="button">清場重跑</button>
                <button class="btn btn-primary btn-sm pb-touch-target" id="btn-benchmark-mobile" type="button">驗收基準表</button>
                <button class="btn btn-outline btn-sm pb-touch-target" id="btn-config-mobile" type="button">常數表</button>
                <button class="btn btn-outline btn-sm pb-touch-target" id="btn-help-mobile" type="button">操作說明</button>
              </div>
            </div>
          </div>

          <!-- Bottom Dock: Mobile Tabs (建造 / 數據 / 預設) + Horizontally Scrollable Build Strip -->
          <div class="pb-bottom-dock">
            <div class="pb-drawer-tabs mobile-only" role="tablist" aria-label="底部功能分頁">
              <button class="pb-tab-btn active" data-pb-tab="build" id="pb-tab-build" type="button">建造</button>
              <button class="pb-tab-btn" data-pb-tab="data" id="pb-tab-data" type="button">數據</button>
              <button class="pb-tab-btn" data-pb-tab="presets" id="pb-tab-presets" type="button">預設</button>
            </div>

            <div class="toolbar pb-toolbar" id="build-toolbar">
              <button class="tool-btn active" data-tool="select" title="選取與設定建築／單指拖曳平移 (Esc)">
                <kbd>Esc</kbd><span>選取</span>
              </button>
              <div class="tool-divider"></div>
              <button class="tool-btn" data-tool="belt" title="Mk1 輸送帶 6.0 件/分 — 支援拖曳連續鋪設 (1)">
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
          </div>
        </section>

        <!-- Right Telemetry & Inspector Sidebar (Desktop: docked right; Mobile: collapsible bottom sheet, CLOSED by default!) -->
        <aside class="sidebar pb-sidebar" id="pb-data-drawer">
          <div class="pb-sheet-header mobile-only">
            <strong>熱能・清貨遙測與建築檢視</strong>
            <button class="btn btn-sm pb-touch-target" id="pb-close-data" type="button">收合 ✕</button>
          </div>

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

      <!-- Portrait Orientation Guard (matches Prototype A — pauses without resetting state!) -->
      <div id="pb-portrait-guard" class="pa-portrait-guard hidden" role="alert">
        <div class="pa-portrait-card">
          <div class="pa-rotate-icon">📱↻</div>
          <h2>請轉為橫向操作產線</h2>
          <p>原型乙採用橫向畫布＋底部抽屜配置。旋轉螢幕後將從目前進度無縫繼續，不會遺失任何建築或遙測狀態。</p>
        </div>
      </div>
    </div>

    <div id="modal-config" class="modal hidden" role="dialog" aria-modal="true">
      <div class="modal-card modal-wide">
        <div class="modal-header">
          <h3>集中可調常數表 &amp; v0.1/v0.2 功能開關</h3>
          <button class="btn btn-ghost btn-sm pb-touch-target modal-close" data-close="modal-config">✕</button>
        </div>
        <div class="modal-body" id="config-modal-body"></div>
        <div class="modal-footer">
          <button class="btn btn-ghost btn-sm pb-touch-target" id="btn-config-reset">還原 SPEC 預設值</button>
          <button class="btn btn-primary btn-sm pb-touch-target" id="btn-config-apply">套用至目前模擬</button>
        </div>
      </div>
    </div>

    <div id="modal-benchmark" class="modal hidden" role="dialog" aria-modal="true">
      <div class="modal-card modal-wide">
        <div class="modal-header">
          <h3>SPEC_PROTOTYPE_B v0.2 站內驗收基準回歸表</h3>
          <button class="btn btn-ghost btn-sm pb-touch-target modal-close" data-close="modal-benchmark">✕</button>
        </div>
        <div class="modal-body" id="benchmark-modal-body"></div>
        <div class="modal-footer">
          <button class="btn btn-primary btn-sm pb-touch-target" id="btn-rerun-benchmark">重新執行基準模擬</button>
          <button class="btn btn-ghost btn-sm pb-touch-target modal-close" data-close="modal-benchmark">關閉</button>
        </div>
      </div>
    </div>

    <div id="modal-help" class="modal hidden" role="dialog" aria-modal="true">
      <div class="modal-card">
        <div class="modal-header">
          <h3>原型乙 v0.2 操作說明（桌面＋手機橫向）</h3>
          <button class="btn btn-ghost btn-sm pb-touch-target modal-close" data-close="modal-help">✕</button>
        </div>
        <div class="modal-body help-body">
          <h4>輸送帶物品與瓶頸判讀（v0.2 新增）</h4>
          <ul>
            <li><strong>五種物品圖示</strong>：冰藍方塊＋十字＝凍結料、亮青菱形＝完整解凍、紅菱形＋黃斜線＝破損料、金六邊形＝成品、橘圓塊＝廢渣。</li>
            <li><strong>塞車與緩衝高亮</strong>：輸送帶停滯時轉為紅橘閃爍「堵塞」、滿載限流顯示「限6/m」；機台進／出／廢渣 3 格緩衝直接顯示堆疊物品色塊，滿 3/3 時亮紅框提示「入滿3/3 / 出滿回壓 / 廢渣滿」。</li>
          </ul>
          <h4>手機橫向操作（844×390 基準）</h4>
          <ul>
            <li><strong>畫布瀏覽</strong>：選取模式下<strong>單指拖曳平移</strong>、任意模式<strong>雙指縮放</strong>，或點右上「＋／－／置中」。</li>
            <li><strong>底部抽屜</strong>：「建造」為橫向滑動選單（點機台再點格子放置）；「數據」預設收合、一點展開遙測；「預設」切換預設配置與打開驗收基準表。</li>
            <li><strong>防誤拆確認</strong>：手機進入「搬移」或「拆除」模式後，點擊目標會彈出確認列，避免手滑誤拆；爐火不可拆搬、卸貨口／倉庫口可無損搬移。</li>
          </ul>
          <h4>桌面快捷鍵</h4>
          <ul>
            <li><code>1–6</code> 藍圖建造（輸送帶支援左鍵拖曳）、<code>R</code> 旋轉、<code>T</code> 切慢/快檔或平均/優先、<code>F</code> 翻轉廢渣口/換優先側、<code>M</code> 無損搬移、<code>X</code>/右鍵 拆除、<code>滾輪</code> 縮放、<code>中鍵</code> 平移、<code>Space</code> 暫停。</li>
          </ul>
        </div>
        <div class="modal-footer">
          <button class="btn btn-primary btn-sm pb-touch-target modal-close" data-close="modal-help">開始測試</button>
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
    onPendingConfirmChange: (pending) => ui?.syncPendingConfirm(pending),
  });

  const game = new Phaser.Game({
    type: Phaser.AUTO,
    parent: container,
    width: Math.max(320, container.clientWidth),
    height: Math.max(200, container.clientHeight),
    backgroundColor: '#0b121c',
    antialias: true,
    scale: {
      mode: Phaser.Scale.RESIZE,
      autoCenter: Phaser.Scale.CENTER_BOTH,
    },
    scene: [scene],
  });

  ui = new PrototypeBUI(sim, scene);

  // Portrait Guard + Background Pause (ZERO state reset!)
  const containerEl = container;
  const portraitGuard = document.getElementById('pb-portrait-guard')!;
  function syncPortraitAndPause(): void {
    const isNarrowPortrait =
      window.innerHeight > window.innerWidth && Math.min(window.innerWidth, window.innerHeight) < 760;
    portraitGuard.classList.toggle('hidden', !isNarrowPortrait);
    scene.setExternalPaused(isNarrowPortrait || document.hidden);
    window.requestAnimationFrame(() => {
      const w = Math.max(200, containerEl.clientWidth);
      const h = Math.max(160, containerEl.clientHeight);
      game.scale.resize(w, h);
      scene.fitCameraToGrid();
    });
  }
  window.addEventListener('resize', syncPortraitAndPause);
  window.addEventListener('orientationchange', () => window.setTimeout(syncPortraitAndPause, 150));
  document.addEventListener('visibilitychange', syncPortraitAndPause);
  syncPortraitAndPause();

  (window as unknown as Record<string, unknown>).__FROST_SIM__ = sim;
  (window as unknown as Record<string, unknown>).__FROST_GAME__ = game;
}
