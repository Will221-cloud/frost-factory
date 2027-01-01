import Phaser from 'phaser';
import {
  DEFAULT_PROTOTYPE_A_CONFIG,
  PrototypeAConfig,
  clonePrototypeAConfig,
  getParameterTableRows,
} from './config.ts';
import { IntentController } from './input.ts';
import {
  PrototypeAHudSnapshot,
  PrototypeARunTelemetry,
  PrototypeAScene,
} from './PrototypeAScene.ts';

function fmtTime(sec: number): string {
  const m = Math.floor(sec / 60);
  const s = (sec % 60).toFixed(1).padStart(4, '0');
  return `${String(m).padStart(2, '0')}:${s}`;
}

export function mountPrototypeA(rootEl: HTMLElement): void {
  const cfg: PrototypeAConfig = clonePrototypeAConfig(DEFAULT_PROTOTYPE_A_CONFIG);

  // Separate Desktop vs Mobile run histories (never mixed!)
  const desktopHistory: PrototypeARunTelemetry[] = [];
  const touchHistory: PrototypeARunTelemetry[] = [];
  const mixedHistory: PrototypeARunTelemetry[] = [];

  rootEl.innerHTML = `
    <div id="proto-a-root" class="pa-root">
      <!-- Top Compact HUD (all clickable targets >= 44x44 CSS px) -->
      <header class="pa-topbar ui-interactive">
        <div class="pa-hud-left">
          <div class="pa-hp-wrap">
            <span class="pa-hp-label">HP</span>
            <div class="pa-hp-bar"><div id="pa-hp-fill" style="width:100%"></div></div>
            <strong id="pa-hp-text" class="mono">120/120</strong>
          </div>
          <span id="pa-wave-pill" class="pa-pill">波次 1/3 · 剩 4</span>
          <span id="pa-clock-pill" class="pa-pill mono">00:00.0</span>
          <span id="pa-sprint-pill" class="pa-pill pa-pill-sprint hidden">⚡ 衝刺中</span>
        </div>

        <div class="pa-hud-right">
          <button class="pa-btn ui-interactive" id="pa-btn-restart" title="快速重開 (R)">↻ 重開</button>
          <button class="pa-btn ui-interactive" id="pa-btn-params" title="檢視/調整集中參數表">參數表</button>
          <button class="pa-btn ui-interactive" id="pa-btn-stats" title="檢視桌面/手機分開記錄的遙測">遙測</button>
          <button class="pa-btn ui-interactive" id="pa-btn-mute" title="開關音效">🔊</button>
          <a class="pa-btn ui-interactive" href="./" title="返回獨立入口頁">入口</a>
        </div>
      </header>

      <!-- Phaser Scale.FIT + CENTER_BOTH Arena Stage -->
      <main id="pa-stage" class="pa-stage">
        <div id="pa-phaser-host" class="pa-phaser-host"></div>

        <!-- Floating Dual-Stick Visual Layer (CSS px, pointer-events: none) -->
        <div id="pa-stick-left" class="pa-stick hidden">
          <div class="pa-stick-sprint-ring"></div>
          <div id="pa-stick-left-knob" class="pa-stick-knob"></div>
          <span id="pa-stick-left-tag" class="pa-stick-tag">移動</span>
        </div>
        <div id="pa-stick-right" class="pa-stick hidden">
          <div class="pa-stick-deadzone"></div>
          <div id="pa-stick-right-knob" class="pa-stick-knob pa-knob-aim"></div>
          <span id="pa-stick-right-tag" class="pa-stick-tag">瞄準</span>
        </div>

        <!-- Bottom Weapon HUD (Desktop + Mobile Info) -->
        <div class="pa-bottom-hud">
          <div class="pa-weapon-card ui-interactive" id="pa-weapon-1" data-slot="0">
            <kbd>1</kbd>
            <span class="pa-w-name">突擊步槍</span>
            <strong class="pa-w-ammo mono" id="pa-ammo-1">24/24</strong>
          </div>
          <div class="pa-weapon-card ui-interactive" id="pa-weapon-2" data-slot="1">
            <kbd>2</kbd>
            <span class="pa-w-name">霰彈槍</span>
            <strong class="pa-w-ammo mono" id="pa-ammo-2">6/6</strong>
          </div>
          <div id="pa-reload-chip" class="pa-reload-chip hidden">換彈中...</div>
        </div>

        <!-- Touch Action Buttons (CSS px >= 56x56, positioned in safe-area, 3+ multi-touch ready) -->
        <div id="pa-touch-actions" class="pa-touch-actions">
          <button id="pa-touch-interact" class="pa-touch-btn pa-touch-interact ui-interactive hidden" type="button">
            <span>互動</span>
            <small>補給</small>
          </button>
          <button id="pa-touch-swap" class="pa-touch-btn pa-touch-swap ui-interactive" type="button">
            <span id="pa-touch-swap-label">切槍</span>
            <small id="pa-touch-swap-sub">步槍</small>
          </button>
          <button id="pa-touch-reload" class="pa-touch-btn pa-touch-reload ui-interactive" type="button">
            <span>換彈</span>
            <small id="pa-touch-ammo">24/24</small>
          </button>
        </div>

        <!-- Subtle Touch Guide Hint on First Load (disappears once touched) -->
        <div id="pa-touch-hint" class="pa-touch-hint">
          左半屏拖曳移動（推滿外圈 &gt;92%＝衝刺） · 右半屏拖曳瞄準開火（&gt;12%死區）
        </div>
      </main>

      <!-- Portrait Orientation Guard (pauses without resetting state!) -->
      <div id="pa-portrait-guard" class="pa-portrait-guard hidden" role="alert">
        <div class="pa-portrait-card">
          <div class="pa-rotate-icon">📱↻</div>
          <h2>請轉為橫向遊玩</h2>
          <p>原型甲採用橫向雙搖桿配置。旋轉螢幕後將從目前進度無縫繼續，不會重置本局狀態。</p>
        </div>
      </div>

      <!-- Run Result Telemetry Modal -->
      <div id="pa-result-modal" class="modal hidden ui-interactive" role="dialog" aria-modal="true">
        <div class="modal-card modal-wide">
          <div class="modal-header">
            <h3 id="pa-result-title">戰鬥結算</h3>
            <span id="pa-result-device-badge" class="badge badge-ok">桌面鍵鼠</span>
          </div>
          <div class="modal-body" id="pa-result-body"></div>
          <div class="modal-footer">
            <button class="pa-btn" id="pa-btn-copy-result">複製本輪遙測</button>
            <button class="pa-btn" id="pa-btn-result-params">參數表</button>
            <button class="pa-btn pa-btn-primary" id="pa-btn-play-again">再打一趟 (R)</button>
          </div>
        </div>
      </div>

      <!-- Tunable Parameter Table Modal -->
      <div id="pa-params-modal" class="modal hidden ui-interactive" role="dialog" aria-modal="true">
        <div class="modal-card modal-wide">
          <div class="modal-header">
            <h3>原型甲 v0.1 集中可調參數表（含所有補齊初值）</h3>
            <button class="pa-btn" id="pa-params-close">✕</button>
          </div>
          <div class="modal-body" id="pa-params-body"></div>
          <div class="modal-footer">
            <button class="pa-btn" id="pa-params-reset">還原預設初值</button>
            <button class="pa-btn pa-btn-primary" id="pa-params-apply">套用並重開一局</button>
          </div>
        </div>
      </div>

      <!-- Separated Desktop vs Mobile Telemetry History Modal -->
      <div id="pa-stats-modal" class="modal hidden ui-interactive" role="dialog" aria-modal="true">
        <div class="modal-card modal-wide">
          <div class="modal-header">
            <h3>本工作階段遙測紀錄（桌面 / 手機分開列）</h3>
            <button class="pa-btn" id="pa-stats-close">✕</button>
          </div>
          <div class="modal-body" id="pa-stats-body"></div>
          <div class="modal-footer">
            <button class="pa-btn pa-btn-primary" id="pa-stats-close-2">返回戰鬥</button>
          </div>
        </div>
      </div>
    </div>
  `;

  const stageEl = document.getElementById('pa-stage')!;
  const phaserHost = document.getElementById('pa-phaser-host')!;
  const touchHint = document.getElementById('pa-touch-hint')!;
  const touchActions = document.getElementById('pa-touch-actions')!;

  const intentCtrl = new IntentController(cfg, (device) => {
    syncDeviceModeUI(device);
  });
  intentCtrl.attach(stageEl);

  const scene = new PrototypeAScene();
  let lastResult: PrototypeARunTelemetry | null = null;

  function syncDeviceModeUI(device: 'desktop' | 'touch'): void {
    const isCoarse = window.matchMedia?.('(pointer: coarse)').matches;
    const showTouch = device === 'touch' || isCoarse;
    touchActions.classList.toggle('visible', showTouch);
    touchHint.classList.toggle('visible', showTouch && !intentCtrl.usedTouch);
  }
  syncDeviceModeUI(intentCtrl.activeDevice);

  // Unlock Web Audio on first click/touch
  const unlockAudio = () => scene.sfx.unlock();
  window.addEventListener('pointerdown', unlockAudio, { once: true });
  window.addEventListener('touchstart', unlockAudio, { once: true, passive: true });

  // Render floating dual-stick DOM visuals smoothly in CSS pixels
  const leftStickEl = document.getElementById('pa-stick-left')!;
  const leftKnobEl = document.getElementById('pa-stick-left-knob')!;
  const leftTagEl = document.getElementById('pa-stick-left-tag')!;
  const rightStickEl = document.getElementById('pa-stick-right')!;
  const rightKnobEl = document.getElementById('pa-stick-right-knob')!;
  const rightTagEl = document.getElementById('pa-stick-right-tag')!;

  function renderStickVisuals(): void {
    const ls = intentCtrl.leftStickVisual;
    if (ls.active) {
      touchHint.classList.remove('visible');
      leftStickEl.classList.remove('hidden');
      leftStickEl.classList.toggle('sprinting', Boolean(ls.sprinting));
      leftStickEl.style.left = `${ls.originX}px`;
      leftStickEl.style.top = `${ls.originY}px`;
      leftKnobEl.style.transform = `translate(${ls.knobX - ls.originX}px, ${ls.knobY - ls.originY}px)`;
      leftTagEl.textContent = ls.sprinting ? '⚡ 衝刺' : '移動';
    } else {
      leftStickEl.classList.add('hidden');
    }

    const rs = intentCtrl.rightStickVisual;
    if (rs.active) {
      touchHint.classList.remove('visible');
      rightStickEl.classList.remove('hidden');
      rightStickEl.classList.toggle('firing', Boolean(rs.firing));
      rightStickEl.style.left = `${rs.originX}px`;
      rightStickEl.style.top = `${rs.originY}px`;
      rightKnobEl.style.transform = `translate(${rs.knobX - rs.originX}px, ${rs.knobY - rs.originY}px)`;
      rightTagEl.textContent = rs.firing ? '開火!' : '死區';
    } else {
      rightStickEl.classList.add('hidden');
    }
  }

  function updateHud(snap: PrototypeAHudSnapshot): void {
    const hpPct = Math.max(0, Math.min(100, (snap.hp / Math.max(1, snap.maxHp)) * 100));
    const hpFill = document.getElementById('pa-hp-fill');
    if (hpFill) {
      hpFill.style.width = `${hpPct}%`;
      hpFill.classList.toggle('low', hpPct <= 35);
    }
    const hpText = document.getElementById('pa-hp-text');
    if (hpText) hpText.textContent = `${snap.hp}/${snap.maxHp}`;

    const wavePill = document.getElementById('pa-wave-pill');
    if (wavePill) {
      wavePill.textContent = `波次 ${snap.waveIndex}/${snap.totalWaves} · 剩 ${snap.enemiesAlive} 敵`;
    }
    const clockPill = document.getElementById('pa-clock-pill');
    if (clockPill) clockPill.textContent = fmtTime(snap.runTimeSec);

    document.getElementById('pa-sprint-pill')?.classList.toggle('hidden', !snap.sprinting);

    const w1 = document.getElementById('pa-weapon-1');
    const w2 = document.getElementById('pa-weapon-2');
    w1?.classList.toggle('active', snap.weaponId === 'rifle');
    w2?.classList.toggle('active', snap.weaponId === 'shotgun');

    const activeAmmoText = `${snap.ammo}/${snap.magSize}`;
    if (snap.weaponId === 'rifle') {
      const a1 = document.getElementById('pa-ammo-1');
      if (a1) a1.textContent = activeAmmoText;
    } else {
      const a2 = document.getElementById('pa-ammo-2');
      if (a2) a2.textContent = activeAmmoText;
    }

    const reloadChip = document.getElementById('pa-reload-chip');
    if (reloadChip) {
      reloadChip.classList.toggle('hidden', !snap.reloading);
      if (snap.reloading) {
        reloadChip.textContent = `換彈中 ${Math.round(snap.reloadProgress * 100)}%`;
      }
    }

    // Touch action buttons
    const interactBtn = document.getElementById('pa-touch-interact');
    interactBtn?.classList.toggle('hidden', !snap.canInteract);

    const swapSub = document.getElementById('pa-touch-swap-sub');
    if (swapSub) swapSub.textContent = snap.weaponId === 'rifle' ? '步槍' : '霰彈';

    const touchAmmo = document.getElementById('pa-touch-ammo');
    if (touchAmmo) {
      touchAmmo.textContent = snap.reloading
        ? `${Math.round(snap.reloadProgress * 100)}%`
        : activeAmmoText;
    }
  }

  function showRunResult(tel: PrototypeARunTelemetry): void {
    lastResult = tel;
    if (tel.deviceMode === 'desktop') desktopHistory.push(tel);
    else if (tel.deviceMode === 'touch') touchHistory.push(tel);
    else mixedHistory.push(tel);

    const modal = document.getElementById('pa-result-modal')!;
    const title = document.getElementById('pa-result-title')!;
    const badge = document.getElementById('pa-result-device-badge')!;
    const body = document.getElementById('pa-result-body')!;

    title.textContent = tel.outcome === 'victory' ? '🏆 清場完成（全 3 波）' : '💀 陣亡（快速再打一趟）';
    badge.textContent =
      tel.deviceMode === 'desktop'
        ? '桌面鍵鼠紀錄'
        : tel.deviceMode === 'touch'
          ? '手機觸控紀錄'
          : '混用裝置紀錄';
    badge.className = `badge ${tel.deviceMode === 'touch' ? 'badge-warn' : 'badge-ok'}`;

    const crawlerTtk = tel.avgCrawlerTtkSec !== null ? `${tel.avgCrawlerTtkSec.toFixed(2)}s` : '—';
    const shooterTtk = tel.avgShooterTtkSec !== null ? `${tel.avgShooterTtkSec.toFixed(2)}s` : '—';
    const sprintNote = tel.heldSprintAlmostAllRun
      ? `${tel.sprintRatioPct.toFixed(0)}%（幾乎全程按住衝刺）`
      : `${tel.sprintRatioPct.toFixed(0)}%（間歇衝刺）`;

    body.innerHTML = `
      <div class="pa-tel-grid">
        <div class="metric"><span class="metric-label">清場／存活時間</span><strong>${fmtTime(tel.runTimeSec)}</strong></div>
        <div class="metric"><span class="metric-label">擊殺數（爬 / 射）</span><strong>${tel.killsTotal} (${tel.killsCrawler} / ${tel.killsShooter})</strong></div>
        <div class="metric"><span class="metric-label">平均單敵擊殺時間</span><strong>爬 ${crawlerTtk} · 射 ${shooterTtk}</strong></div>
        <div class="metric"><span class="metric-label">命中率（發數 / 彈丸）</span><strong class="val-gold">${tel.accuracyPct.toFixed(1)}% (${tel.shotsHit}/${tel.shotsFired} · ${tel.pelletsHit}丸)</strong></div>
        <div class="metric"><span class="metric-label">耗彈（步槍 / 霰彈 / 換彈）</span><strong>${tel.rifleAmmoUsed} / ${tel.shotgunAmmoUsed} / ${tel.reloadCount}次</strong></div>
        <div class="metric"><span class="metric-label">總受傷量（受擊次數）</span><strong class="val-err">${Math.round(tel.damageTaken)} HP (${tel.hitsTaken}次)</strong></div>
        <div class="metric"><span class="metric-label">衝刺佔移動時間</span><strong>${sprintNote}</strong></div>
        <div class="metric"><span class="metric-label">補給互動次數</span><strong>${tel.supplyUses} 次</strong></div>
      </div>
      <p class="muted-hint" style="margin-top:10px;">
        驗收自問：移動＋瞄準＋射擊＋衝刺爽不爽？敵人威脅感夠不夠？想不想再打一趟？
      </p>
    `;

    modal.classList.remove('hidden');
  }

  scene.initData(cfg, intentCtrl, {
    onHudUpdate: updateHud,
    onRunFinished: showRunResult,
    onStickRender: renderStickVisuals,
  });

  // Phaser Scale Manager: FIT + CENTER_BOTH maintaining 1280×720 design aspect ratio
  const game = new Phaser.Game({
    type: Phaser.AUTO,
    parent: phaserHost,
    width: cfg.arenaWidth,
    height: cfg.arenaHeight,
    backgroundColor: '#0b121c',
    antialias: true,
    scale: {
      mode: Phaser.Scale.FIT,
      autoCenter: Phaser.Scale.CENTER_BOTH,
    },
    scene: [scene],
  });

  // Pause safely when Portrait on mobile OR when tab/app goes to background (ZERO state loss!)
  const portraitGuard = document.getElementById('pa-portrait-guard')!;
  let modalOpen = false;

  function syncPauseState(): void {
    const isNarrowPortrait =
      window.innerHeight > window.innerWidth && Math.min(window.innerWidth, window.innerHeight) < 760;
    portraitGuard.classList.toggle('hidden', !isNarrowPortrait);
    const shouldPause = isNarrowPortrait || document.hidden || modalOpen;
    scene.setExternalPaused(shouldPause);
    game.scale.refresh();
  }

  window.addEventListener('resize', syncPauseState);
  window.addEventListener('orientationchange', () => window.setTimeout(syncPauseState, 120));
  document.addEventListener('visibilitychange', syncPauseState);
  syncPauseState();

  // Multi-touch safe button helper (fires on touchstart without stealing stick touches!)
  function bindMultiTouchButton(el: HTMLElement | null, handler: () => void): void {
    if (!el) return;
    let touched = false;
    el.addEventListener(
      'touchstart',
      (e) => {
        e.preventDefault();
        e.stopPropagation();
        touched = true;
        scene.sfx.unlock();
        handler();
      },
      { passive: false },
    );
    el.addEventListener('click', (e) => {
      e.stopPropagation();
      if (touched) {
        touched = false;
        return;
      }
      scene.sfx.unlock();
      handler();
    });
  }

  bindMultiTouchButton(document.getElementById('pa-touch-reload'), () =>
    intentCtrl.triggerReload(true),
  );
  bindMultiTouchButton(document.getElementById('pa-touch-swap'), () =>
    intentCtrl.triggerSwitchWeapon('toggle', true),
  );
  bindMultiTouchButton(document.getElementById('pa-touch-interact'), () =>
    intentCtrl.triggerInteract(true),
  );
  bindMultiTouchButton(document.getElementById('pa-weapon-1'), () =>
    intentCtrl.triggerSwitchWeapon(0, intentCtrl.activeDevice === 'touch'),
  );
  bindMultiTouchButton(document.getElementById('pa-weapon-2'), () =>
    intentCtrl.triggerSwitchWeapon(1, intentCtrl.activeDevice === 'touch'),
  );

  // Topbar buttons
  document.getElementById('pa-btn-restart')?.addEventListener('click', () => {
    document.getElementById('pa-result-modal')?.classList.add('hidden');
    modalOpen = false;
    syncPauseState();
    scene.startNewRun();
  });

  document.getElementById('pa-btn-mute')?.addEventListener('click', (e) => {
    scene.sfx.muted = !scene.sfx.muted;
    (e.currentTarget as HTMLButtonElement).textContent = scene.sfx.muted ? '🔇' : '🔊';
  });

  // Result modal actions
  document.getElementById('pa-btn-play-again')?.addEventListener('click', () => {
    document.getElementById('pa-result-modal')?.classList.add('hidden');
    modalOpen = false;
    syncPauseState();
    scene.startNewRun();
  });

  document.getElementById('pa-btn-copy-result')?.addEventListener('click', async () => {
    if (!lastResult) return;
    const r = lastResult;
    const text = `[原型甲 v0.1 | ${r.deviceMode}] 結果:${r.outcome} | 時間:${fmtTime(r.runTimeSec)} | 擊殺:${r.killsTotal}(爬${r.killsCrawler}/射${r.killsShooter}) | 命中率:${r.accuracyPct.toFixed(1)}%(${r.shotsHit}/${r.shotsFired}) | 耗彈:步${r.rifleAmmoUsed}/霰${r.shotgunAmmoUsed} | 受傷:${Math.round(r.damageTaken)}HP(${r.hitsTaken}次) | 衝刺佔比:${r.sprintRatioPct.toFixed(0)}%`;
    try {
      await navigator.clipboard.writeText(text);
      const btn = document.getElementById('pa-btn-copy-result');
      if (btn) btn.textContent = '已複製 ✓';
      window.setTimeout(() => {
        if (btn) btn.textContent = '複製本輪遙測';
      }, 1500);
    } catch {
      // Clipboard fallback ignored cleanly
    }
  });

  // Tunable Parameter Table Modal
  function openParamsModal(): void {
    modalOpen = true;
    syncPauseState();
    renderParamsTable();
    document.getElementById('pa-params-modal')?.classList.remove('hidden');
  }

  function closeParamsModal(): void {
    document.getElementById('pa-params-modal')?.classList.add('hidden');
    modalOpen = false;
    syncPauseState();
  }

  function renderParamsTable(): void {
    const body = document.getElementById('pa-params-body');
    if (!body) return;
    const rows = getParameterTableRows(cfg);
    body.innerHTML = `
      <p class="muted-hint" style="margin-bottom:10px;">
        所有數值集中於 <code>src/prototype-a/config.ts</code>；試玩後建議一次只調一個變因。
      </p>
      <div class="config-grid" style="margin-bottom:14px;">
        <div class="config-field"><label>玩家 HP</label><input type="number" id="pa-cfg-hp" value="${cfg.playerMaxHp}" step="10" /></div>
        <div class="config-field"><label>玩家移速 (px/s)</label><input type="number" id="pa-cfg-pspd" value="${cfg.playerMoveSpeedPx}" step="10" /></div>
        <div class="config-field"><label>衝刺倍率</label><input type="number" id="pa-cfg-sprint" value="${cfg.sprintSpeedMultiplier}" step="0.05" /></div>
        <div class="config-field"><label>霰彈換彈 (s)</label><input type="number" id="pa-cfg-sgrel" value="${cfg.weapons.shotgun.reloadSec}" step="0.1" /></div>
        <div class="config-field"><label>爬行者移速</label><input type="number" id="pa-cfg-cspd" value="${cfg.crawlerMoveSpeedPx}" step="10" /></div>
        <div class="config-field"><label>爬行者傷害</label><input type="number" id="pa-cfg-cdmg" value="${cfg.crawlerDamage}" step="2" /></div>
        <div class="config-field"><label>冰霜射手移速</label><input type="number" id="pa-cfg-sspd" value="${cfg.shooterMoveSpeedPx}" step="10" /></div>
        <div class="config-field"><label>冰霜射手傷害</label><input type="number" id="pa-cfg-sdmg" value="${cfg.shooterDamage}" step="2" /></div>
        <div class="config-field"><label>冰霜射手射程</label><input type="number" id="pa-cfg-srng" value="${cfg.shooterRangePx}" step="20" /></div>
      </div>
      <table class="data-table">
        <thead><tr><th>分類</th><th>參數</th><th>目前數值</th><th>來源</th></tr></thead>
        <tbody>
          ${rows
            .map(
              (r) => `
            <tr>
              <td>${r.group}</td>
              <td>${r.label}</td>
              <td class="mono">${r.value}</td>
              <td><span class="badge ${r.source === '規格錨點' ? 'badge-ok' : 'badge-warn'}">${r.source}</span></td>
            </tr>`,
            )
            .join('')}
        </tbody>
      </table>
    `;
  }

  document.getElementById('pa-btn-params')?.addEventListener('click', openParamsModal);
  document.getElementById('pa-btn-result-params')?.addEventListener('click', () => {
    document.getElementById('pa-result-modal')?.classList.add('hidden');
    openParamsModal();
  });
  document.getElementById('pa-params-close')?.addEventListener('click', closeParamsModal);
  document.getElementById('pa-params-reset')?.addEventListener('click', () => {
    Object.assign(cfg, clonePrototypeAConfig(DEFAULT_PROTOTYPE_A_CONFIG));
    renderParamsTable();
  });
  document.getElementById('pa-params-apply')?.addEventListener('click', () => {
    const num = (id: string, fallback: number) => {
      const v = Number((document.getElementById(id) as HTMLInputElement | null)?.value);
      return Number.isFinite(v) && v > 0 ? v : fallback;
    };
    cfg.playerMaxHp = num('pa-cfg-hp', cfg.playerMaxHp);
    cfg.playerMoveSpeedPx = num('pa-cfg-pspd', cfg.playerMoveSpeedPx);
    cfg.sprintSpeedMultiplier = num('pa-cfg-sprint', cfg.sprintSpeedMultiplier);
    cfg.weapons.shotgun.reloadSec = num('pa-cfg-sgrel', cfg.weapons.shotgun.reloadSec);
    cfg.crawlerMoveSpeedPx = num('pa-cfg-cspd', cfg.crawlerMoveSpeedPx);
    cfg.crawlerDamage = num('pa-cfg-cdmg', cfg.crawlerDamage);
    cfg.shooterMoveSpeedPx = num('pa-cfg-sspd', cfg.shooterMoveSpeedPx);
    cfg.shooterDamage = num('pa-cfg-sdmg', cfg.shooterDamage);
    cfg.shooterRangePx = num('pa-cfg-srng', cfg.shooterRangePx);
    closeParamsModal();
    scene.startNewRun();
  });

  // Separated Desktop vs Mobile Telemetry History Modal
  function renderHistorySection(title: string, list: PrototypeARunTelemetry[]): string {
    if (list.length === 0) {
      return `<h4 style="margin:10px 0 6px;color:var(--frost);">${title}（尚無完成紀錄）</h4>`;
    }
    return `
      <h4 style="margin:10px 0 6px;color:var(--frost);">${title}（${list.length} 局）</h4>
      <table class="data-table">
        <thead><tr><th>#</th><th>結果</th><th>時間</th><th>命中率</th><th>耗彈(步/霰)</th><th>受傷</th><th>衝刺%</th></tr></thead>
        <tbody>
          ${list
            .map(
              (r, i) => `
            <tr>
              <td class="mono">${i + 1}</td>
              <td>${r.outcome === 'victory' ? '勝' : '敗'}</td>
              <td class="mono">${fmtTime(r.runTimeSec)}</td>
              <td class="mono">${r.accuracyPct.toFixed(1)}% (${r.shotsHit}/${r.shotsFired})</td>
              <td class="mono">${r.rifleAmmoUsed} / ${r.shotgunAmmoUsed}</td>
              <td class="mono">${Math.round(r.damageTaken)} (${r.hitsTaken}次)</td>
              <td class="mono">${r.sprintRatioPct.toFixed(0)}%</td>
            </tr>`,
            )
            .join('')}
        </tbody>
      </table>
    `;
  }

  function openStatsModal(): void {
    modalOpen = true;
    syncPauseState();
    const body = document.getElementById('pa-stats-body');
    if (body) {
      body.innerHTML =
        renderHistorySection('桌面鍵鼠紀錄', desktopHistory) +
        renderHistorySection('手機觸控紀錄', touchHistory) +
        (mixedHistory.length > 0 ? renderHistorySection('混用裝置紀錄', mixedHistory) : '');
    }
    document.getElementById('pa-stats-modal')?.classList.remove('hidden');
  }

  function closeStatsModal(): void {
    document.getElementById('pa-stats-modal')?.classList.add('hidden');
    modalOpen = false;
    syncPauseState();
  }

  document.getElementById('pa-btn-stats')?.addEventListener('click', openStatsModal);
  document.getElementById('pa-stats-close')?.addEventListener('click', closeStatsModal);
  document.getElementById('pa-stats-close-2')?.addEventListener('click', closeStatsModal);

  // Expose debug handle
  (window as unknown as Record<string, unknown>).__FROST_PROTO_A__ = { cfg, scene, game };
}
