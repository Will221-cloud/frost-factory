import Phaser from 'phaser';
import { IntentController } from '../prototype-a/input.ts';
import { PrototypeBScene, ToolMode } from '../prototype-b/PrototypeBScene.ts';
import { DIR_LABEL, Direction } from '../prototype-b/types.ts';
import {
  AFFIX_CATALOG,
  AFFIX_CATEGORY_LABEL,
  AffixCategory,
  AffixId,
  CRAFT_ROUTE_LABEL,
  ThawRevealEvent,
} from './affix.ts';
import {
  DEFAULT_SLICE_CONFIG,
  DifficultyTier,
  PRODUCT_CATALOG,
  cloneSliceConfig,
  getSliceParamRows,
} from './config.ts';
import {
  ExpeditionHudSnapshot,
  SliceExpeditionScene,
} from './SliceExpeditionScene.ts';
import { SliceWorldState, sizeLabel } from './state.ts';

function fmtMinSec(sec: number): string {
  const m = Math.floor(sec / 60);
  const s = Math.floor(sec % 60);
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

type SliceIconId = 'frozen' | 'alloy' | 'heat-exchanger' | 'slag' | 'ammo' | 'medkit';

function iconImg(id: SliceIconId, cls = 'slice-ico'): string {
  return `<img class="${cls}" src="./assets/icon-${id}.png" alt="" onerror="this.style.display='none'" />`;
}

function productIconId(productId: string): SliceIconId {
  if (productId === 'heat_exchanger' || productId === 'energy_core') return 'heat-exchanger';
  return 'alloy';
}

export function mountVerticalSlice(rootEl: HTMLElement): void {
  const state = new SliceWorldState();
  const restoredSave = state.loadFromLocalStorage();

  let activeGame: Phaser.Game | null = null;
  let baseScene: PrototypeBScene | null = null;
  let expScene: SliceExpeditionScene | null = null;
  let intentCtrl: IntentController | null = null;
  let activeBaseKeyHandler: ((e: KeyboardEvent) => void) | null = null;
  let modalOpen = false;
  let activeThawReveal: ThawRevealEvent | null = null;
  let lastReturnNotice: { outcome: 'extracted' | 'died'; msg: string } | null = restoredSave
    ? { outcome: 'extracted', msg: '已從本機存檔恢復基地產線與物資進度（可於參數表或基地重置存檔）' }
    : null;

  state.onStateChanged = () => {
    state.saveToLocalStorage();
  };

  window.addEventListener('beforeunload', () => {
    state.saveToLocalStorage();
  });
  window.setInterval(() => {
    if (state.mode === 'base') state.saveToLocalStorage();
  }, 5000);

  function destroyActiveGame(): void {
    if (activeBaseKeyHandler) {
      window.removeEventListener('keydown', activeBaseKeyHandler);
      activeBaseKeyHandler = null;
    }
    if (intentCtrl) {
      intentCtrl.detach();
      intentCtrl = null;
    }
    if (activeGame) {
      activeGame.destroy(true);
      activeGame = null;
    }
    baseScene = null;
    expScene = null;
  }

  function showToast(msg: string, kind: 'info' | 'warn' | 'err' = 'info'): void {
    const host = document.getElementById('slice-toast-host');
    if (!host) return;
    const el = document.createElement('div');
    el.className = `toast ${kind === 'warn' ? 'toast-warn' : kind === 'err' ? 'toast-err' : ''}`;
    el.textContent = msg;
    host.appendChild(el);
    window.setTimeout(() => el.remove(), 3400);
  }

  function renderThawRevealOverlay(): void {
    const host = document.getElementById('slice-thaw-reveal-host');
    if (!host) return;
    if (!activeThawReveal) {
      host.innerHTML = '';
      host.classList.add('hidden');
      return;
    }
    const ev = activeThawReveal;
    const isMut = Boolean(ev.mutationAffix);
    const mutDef = ev.mutationAffix ? AFFIX_CATALOG[ev.mutationAffix] : null;
    host.classList.remove('hidden');
    host.innerHTML = `
      <div class="slice-reveal-card ${isMut ? 'is-mutation' : 'is-intact'} ui-interactive" role="status">
        <div class="slice-reveal-head">
          <span class="slice-reveal-tag">${ev.thawMode === 'slow' ? '✨ 慢檔完整開獎' : '⚡ 快檔急凍開獎'}</span>
          <button class="slice-tut-mini-btn" id="slice-reveal-close" type="button">收起 ✕</button>
        </div>
        <strong class="slice-reveal-title">${ev.headline}</strong>
        <p class="slice-reveal-desc">${ev.detail}</p>
        ${
          mutDef
            ? `<div class="slice-affix-row"><span class="slice-affix-chip" style="border-color:${mutDef.badgeColor};color:${mutDef.badgeColor};">${mutDef.name} · ${mutDef.visualCue}</span></div>`
            : `<div class="slice-affix-row"><span class="slice-affix-chip" style="border-color:#38bdf8;color:#7dd3fc;">槽位 1：路線鎖定行為槽</span><span class="slice-affix-chip" style="border-color:#fbbf24;color:#fde68a;">槽位 2：互補系統互動槽</span></div>`
        }
      </div>
    `;
    document.getElementById('slice-reveal-close')?.addEventListener('click', () => {
      activeThawReveal = null;
      renderThawRevealOverlay();
    });
  }

  state.onProductArrivedWhileOutside = (productName, totalStored) => {
    showToast(`🏭 基地入倉 +1「${productName}」（倉儲 ${totalStored} 件 · 雷達／抗寒加成提升！）`);
  };

  state.onThawReveal = (ev) => {
    activeThawReveal = ev;
    if (state.mode === 'base') {
      baseScene?.triggerThawRevealFx(
        ev.x,
        ev.y,
        ev.mutationAffix ? `⚡ 變異:${AFFIX_CATALOG[ev.mutationAffix].name}` : '✨ 2詞綴槽開獎!',
        ev.mutationAffix ? 0xfb7185 : 0xfbbf24,
      );
      renderThawRevealOverlay();
    }
    showToast(ev.headline, ev.mutationAffix ? 'warn' : 'info');
  };

  state.onWeaponCrafted = (w) => {
    showToast(`🔧 鑄造完成！「${w.name}」已入庫並裝備（可點基地假人靶試射！）`);
  };

  function renderModalsHtml(): string {
    return `
      <!-- Portrait Orientation Guard -->
      <div id="slice-portrait-guard" class="pa-portrait-guard hidden" role="alert">
        <div class="pa-portrait-card">
          <div class="pa-rotate-icon">📱↻</div>
          <h2>請轉為橫向遊玩垂直切片</h2>
          <p>旋轉螢幕後將從目前進度無縫繼續，不會遺失基地產線或出門戰況。</p>
        </div>
      </div>

      <!-- Tunable Parameter Table Modal -->
      <div id="slice-params-modal" class="modal hidden ui-interactive" role="dialog" aria-modal="true">
        <div class="modal-card modal-wide">
          <div class="modal-header">
            <h3>垂直切片 v1.2 集中可調參數表（難度三檔＋工藝詞綴鑄造）</h3>
            <button class="pa-btn" id="slice-params-close">✕</button>
          </div>
          <div class="modal-body" id="slice-params-body"></div>
          <div class="modal-footer">
            <button class="pa-btn" id="slice-tut-restart" type="button">🔥 重開教學</button>
            <button class="pa-btn" id="slice-params-reset">還原初值</button>
            <button class="pa-btn pa-btn-primary" id="slice-params-apply">套用參數</button>
          </div>
        </div>
      </div>

      <!-- Slice Telemetry Modal -->
      <div id="slice-tel-modal" class="modal hidden ui-interactive" role="dialog" aria-modal="true">
        <div class="modal-card modal-wide">
          <div class="modal-header">
            <h3>垂直切片 v1.2 迴圈遙測紀錄</h3>
            <button class="pa-btn" id="slice-tel-close">✕</button>
          </div>
          <div class="modal-body" id="slice-tel-body"></div>
          <div class="modal-footer">
            <button class="pa-btn" id="slice-tel-copy">複製遙測摘要</button>
            <button class="pa-btn pa-btn-primary" id="slice-tel-close-2">關閉</button>
          </div>
        </div>
      </div>

      <!-- Expedition Backpack & Affix Weapon Inspection Modal -->
      <div id="slice-bag-modal" class="modal hidden ui-interactive" role="dialog" aria-modal="true">
        <div class="modal-card">
          <div class="modal-header">
            <h3>揹包、安全格與裝備詞綴武器</h3>
            <button class="pa-btn" id="slice-bag-close">✕</button>
          </div>
          <div class="modal-body" id="slice-bag-body"></div>
          <div class="modal-footer">
            <button class="pa-btn pa-btn-primary" id="slice-bag-close-2">返回戰場</button>
          </div>
        </div>
      </div>
    `;
  }

  const TUTORIAL_COPY: Record<
    1 | 2 | 3 | 4 | 5 | 6,
    { title: string; body: string; arrow: string }
  > = {
    1: {
      title: '歡迎',
      body: '這是你的爐火，基地的心臟。先出門搜刮凍結料回來。',
      arrow: '↗ 點擊上方「🚀 出門搜打撤」',
    },
    2: {
      title: '戶外',
      body: '找發光的凍結料箱，按 E 採集；站在綠圈撤離。',
      arrow: '靠近發光料箱按 [E] 採集',
    },
    3: {
      title: '撤離',
      body: '揹包有貨了，回綠色撤離圈。',
      arrow: '沿綠點方向返回南方綠色撤離圈',
    },
    4: {
      title: '產線',
      body: '凍結料已倒進卸貨口。看它沿輸送帶進解凍機——產線不用顧，你出門它照跑。',
      arrow: '等候第 1 件成品入倉（可用 4×/10× 或直接再出門）',
    },
    5: {
      title: '兌換',
      body: '成品可以換彈藥、回血，或投入爐火升級。先換一包彈藥。',
      arrow: '→ 前往「成品三選一」兌換彈藥／回血／爐火',
    },
    6: {
      title: '自由',
      body: '教學完成。記住三件事：基地無人永遠安全、寒潮第 10 分鐘來、死亡掉揹包但安全格保留。',
      arrow: '',
    },
  };

  let lastTutorialRenderKey = '';

  function refreshTutorialUi(force = false): void {
    const host = document.getElementById('slice-tut-host');
    if (!host) return;
    const t = state.tutorial;
    const renderKey = `${state.mode}|${t.status}|${t.step}|${t.collapsed}`;
    host.dataset.tutStatus = t.status;
    host.dataset.tutStep = String(t.step);

    // Sync target UI highlight pulses
    const deployBtn = document.getElementById('slice-btn-deploy');
    const ammoBtn = document.getElementById('sb-ex-ammo');
    const hubTab = document.getElementById('sb-tab-hub');
    const hubMini = document.getElementById('slice-mobile-hub-btn');
    const desktopDrawerBtn = document.getElementById('sb-desktop-drawer-toggle');
    const showStep1Pulse = state.mode === 'base' && t.status === 'active' && t.step === 1 && !t.collapsed;
    const showStep5Pulse = state.mode === 'base' && t.status === 'active' && t.step === 5 && !t.collapsed;
    deployBtn?.classList.toggle('tut-target-pulse', showStep1Pulse);
    ammoBtn?.classList.toggle('tut-target-pulse', showStep5Pulse);
    hubTab?.classList.toggle('tut-target-pulse', showStep5Pulse);
    hubMini?.classList.toggle('tut-target-pulse', showStep5Pulse);
    desktopDrawerBtn?.classList.toggle('tut-target-pulse', showStep5Pulse);

    if (!force && renderKey === lastTutorialRenderKey) return;
    lastTutorialRenderKey = renderKey;

    if (t.status !== 'active') {
      host.innerHTML = '';
      host.classList.add('hidden');
      return;
    }

    host.classList.remove('hidden');
    const copy = TUTORIAL_COPY[t.step];

    if (t.collapsed) {
      host.innerHTML = `
        <button id="slice-tut-expand" class="slice-tut-pill ui-interactive" type="button" title="展開爐火教學">
          🔥 教學 ${t.step}/6 · ${copy.title}
        </button>
      `;
      document.getElementById('slice-tut-expand')?.addEventListener('click', (e) => {
        e.stopPropagation();
        state.dispatch({ type: 'TOGGLE_TUTORIAL_COLLAPSED', collapsed: false });
        refreshTutorialUi(true);
      });
      return;
    }

    host.innerHTML = `
      <div class="slice-tut-card ui-interactive" role="region" aria-label="爐火引導教學">
        <div class="slice-tut-head">
          <span class="slice-tut-badge">🔥 爐火引導 ${t.step}/6 · ${copy.title}</span>
          <div class="slice-tut-head-btns">
            <button id="slice-tut-collapse" class="slice-tut-mini-btn" type="button" title="收合為爐火小圖示">收合</button>
            <button id="slice-tut-skip" class="slice-tut-mini-btn slice-tut-skip-btn" type="button">跳過教學</button>
          </div>
        </div>
        <p class="slice-tut-body">${copy.body}</p>
        ${copy.arrow ? `<div class="slice-tut-arrow">${copy.arrow}</div>` : ''}
        ${
          t.step === 6
            ? `<div class="slice-tut-finish-row">
                <button id="slice-tut-finish" class="btn btn-primary btn-sm" type="button">開始自由遊玩</button>
              </div>`
            : ''
        }
      </div>
    `;

    document.getElementById('slice-tut-collapse')?.addEventListener('click', (e) => {
      e.stopPropagation();
      state.dispatch({ type: 'TOGGLE_TUTORIAL_COLLAPSED', collapsed: true });
      refreshTutorialUi(true);
    });
    document.getElementById('slice-tut-skip')?.addEventListener('click', (e) => {
      e.stopPropagation();
      const res = state.dispatch({ type: 'SKIP_TUTORIAL' });
      showToast(res.message);
      refreshTutorialUi(true);
    });
    document.getElementById('slice-tut-finish')?.addEventListener('click', (e) => {
      e.stopPropagation();
      const res = state.dispatch({ type: 'COMPLETE_TUTORIAL' });
      showToast(res.message);
      refreshTutorialUi(true);
    });
  }

  function bindSharedModalEvents(): void {
    const closeParams = () => {
      document.getElementById('slice-params-modal')?.classList.add('hidden');
      modalOpen = false;
      syncPause();
    };
    const closeTel = () => {
      document.getElementById('slice-tel-modal')?.classList.add('hidden');
      modalOpen = false;
      syncPause();
    };
    const closeBag = () => {
      document.getElementById('slice-bag-modal')?.classList.add('hidden');
      modalOpen = false;
      syncPause();
    };

    document.getElementById('slice-params-close')?.addEventListener('click', closeParams);
    document.getElementById('slice-tel-close')?.addEventListener('click', closeTel);
    document.getElementById('slice-tel-close-2')?.addEventListener('click', closeTel);
    document.getElementById('slice-bag-close')?.addEventListener('click', closeBag);
    document.getElementById('slice-bag-close-2')?.addEventListener('click', closeBag);

    document.getElementById('slice-tut-restart')?.addEventListener('click', () => {
      const res = state.dispatch({ type: 'RESTART_TUTORIAL' });
      closeParams();
      refreshTutorialUi(true);
      showToast(res.message);
    });

    document.getElementById('slice-params-reset')?.addEventListener('click', () => {
      state.sliceCfg = cloneSliceConfig(DEFAULT_SLICE_CONFIG);
      renderParamsModalBody();
      showToast('已還原切片 v1.2 初值');
    });

    document.getElementById('slice-params-apply')?.addEventListener('click', () => {
      const num = (id: string, fb: number) => {
        const v = Number((document.getElementById(id) as HTMLInputElement | null)?.value);
        return Number.isFinite(v) && v >= 0 ? v : fb;
      };
      const chk = (id: string, fb: boolean) => {
        const el = document.getElementById(id) as HTMLInputElement | null;
        return el ? el.checked : fb;
      };
      const sel = (id: string, fb: string) => {
        const el = document.getElementById(id) as HTMLSelectElement | null;
        return el ? el.value : fb;
      };

      const diffKey = state.sliceCfg.difficulty;
      const dp = state.sliceCfg.difficultyPresets[diffKey];
      dp.crawlerHp = Math.max(20, num('sc-diff-chp', dp.crawlerHp));
      dp.crawlerDamage = Math.max(1, num('sc-diff-cdmg', dp.crawlerDamage));
      dp.shooterHp = Math.max(20, num('sc-diff-shp', dp.shooterHp));
      dp.shooterDamage = Math.max(1, num('sc-diff-sdmg', dp.shooterDamage));
      dp.maxConcurrentEnemies = Math.max(4, Math.min(20, Math.round(num('sc-diff-maxe', dp.maxConcurrentEnemies))));
      dp.coldFrontBaseDps = num('sc-cold-dps', dp.coldFrontBaseDps);
      dp.enemyDropChance = Math.min(1, num('sc-drop-ch', dp.enemyDropChance));
      dp.crateCount = Math.max(4, Math.min(13, Math.round(num('sc-diff-crates', dp.crateCount))));

      // Mirror active difficulty values to top-level fields
      state.sliceCfg.coldFrontBaseDps = dp.coldFrontBaseDps;
      state.sliceCfg.enemyDropChance = dp.enemyDropChance;
      state.sliceCfg.crateCount = dp.crateCount;
      state.sliceCfg.maxConcurrentEnemies = dp.maxConcurrentEnemies;

      // Affix Foundry tunable probabilities & route lock mapping
      const af = state.sliceCfg.affixFoundry;
      af.fastThawMutationChance = Math.min(1, num('sc-af-mut', af.fastThawMutationChance));
      af.perfectDeepfreezeCoreChance = Math.min(1, num('sc-af-deep', af.perfectDeepfreezeCoreChance));
      af.weaponMaxTrips = Math.max(1, Math.round(num('sc-af-trips', af.weaponMaxTrips)));
      const coolCat = sel('sc-af-route-cool', af.routeCategoryMap.coolant_line) as AffixCategory;
      const recCat = sel('sc-af-route-rec', af.routeCategoryMap.recycler_line) as AffixCategory;
      if (coolCat === 'shooting' || coolCat === 'system') af.routeCategoryMap.coolant_line = coolCat;
      if (recCat === 'shooting' || recCat === 'system') af.routeCategoryMap.recycler_line = recCat;

      state.sliceCfg.startingRifleReserve = num('sc-rifle-res', state.sliceCfg.startingRifleReserve);
      state.sliceCfg.startingShotgunReserve = num('sc-sg-res', state.sliceCfg.startingShotgunReserve);
      state.sliceCfg.medkitHealHp = num('sc-med-heal', state.sliceCfg.medkitHealHp);
      state.sliceCfg.coldFrontStartMin = num('sc-cold-min', state.sliceCfg.coldFrontStartMin);
      state.sliceCfg.beaconMaxColdMitigationPct = Math.min(
        0.85,
        num('sc-cold-mit', state.sliceCfg.beaconMaxColdMitigationPct),
      );
      state.sliceCfg.showDebugFastForward = chk('sc-show-ff', state.sliceCfg.showDebugFastForward);
      document
        .getElementById('se-btn-ff2')
        ?.classList.toggle('hidden', !state.sliceCfg.showDebugFastForward);

      state.sliceCfg.enableVignette = chk('sc-atmo-vig', state.sliceCfg.enableVignette);
      state.sliceCfg.enableColdFrontFog = chk('sc-atmo-fog', state.sliceCfg.enableColdFrontFog);
      state.sliceCfg.enableFurnaceGlow = chk('sc-atmo-glow', state.sliceCfg.enableFurnaceGlow);
      state.sliceCfg.enableBeaconAura = chk('sc-atmo-beacon', state.sliceCfg.enableBeaconAura);

      state.saveToLocalStorage();
      closeParams();
      showToast('已套用切片 v1.2 參數並存檔');
    });

    document.getElementById('slice-tel-copy')?.addEventListener('click', async () => {
      const snap = state.getSnapshot();
      const lines = [
        `[Frost Factory 垂直切片 v1.2] 難度:${snap.difficulty} | 總趟次:${snap.tripCount} | 倉庫成品:${snap.totalWarehouseProducts} | 詞綴武器:${snap.craftedWeapons.length} | 爐火升級:${snap.furnaceUpgrade.heatExchanger}/${snap.furnaceUpgrade.heatExchangerNeed}芯 + ${snap.furnaceUpgrade.alloyIngot}/${snap.furnaceUpgrade.alloyIngotNeed}錠`,
        `兌換紀錄: 彈藥包×${snap.exchanges.ammoExchanges} / 回血包×${snap.exchanges.medkitExchanges}`,
        ...snap.recentTrips.map(
          (t) =>
            `  #${t.tripNumber} [${t.difficulty}/${t.deviceMode}] ${t.outcome === 'extracted' ? '撤離' : '陣亡'} | 時長:${fmtMinSec(t.durationSec)} | 帶回:${t.itemsDeliveredToUnload}件 (核${t.coresLooted ?? 0}/掉${t.itemsLostOnDeath}/安保${t.safePouchSaved}) | 寒潮存活:${t.coldFrontSurvivedSec.toFixed(0)}s | 回基地暫存:${t.unloadQueueAfterReturn}/48`,
        ),
      ];
      try {
        await navigator.clipboard.writeText(lines.join('\n'));
        showToast('已複製切片遙測摘要');
      } catch {
        // Ignore clipboard errors cleanly
      }
    });
  }

  function renderParamsModalBody(): void {
    const body = document.getElementById('slice-params-body');
    if (!body) return;
    const c = state.sliceCfg;
    const dp = state.getEffectiveDifficulty();
    const af = c.affixFoundry;
    const rows = getSliceParamRows(c);
    body.innerHTML = `
      <div class="config-grid" style="margin-bottom:12px;">
        <div class="config-field"><label>［${dp.label}］爬行者 HP</label><input type="number" id="sc-diff-chp" value="${dp.crawlerHp}" step="10" /></div>
        <div class="config-field"><label>［${dp.label}］爬行者傷害</label><input type="number" id="sc-diff-cdmg" value="${dp.crawlerDamage}" step="2" /></div>
        <div class="config-field"><label>［${dp.label}］射手 HP</label><input type="number" id="sc-diff-shp" value="${dp.shooterHp}" step="10" /></div>
        <div class="config-field"><label>［${dp.label}］射手傷害</label><input type="number" id="sc-diff-sdmg" value="${dp.shooterDamage}" step="2" /></div>
        <div class="config-field"><label>［${dp.label}］同場敵上限</label><input type="number" id="sc-diff-maxe" value="${dp.maxConcurrentEnemies}" step="1" /></div>
        <div class="config-field"><label>［${dp.label}］地圖料箱數 (4–13)</label><input type="number" id="sc-diff-crates" value="${dp.crateCount}" step="1" /></div>
        <div class="config-field"><label>［${dp.label}］寒潮扣血/秒</label><input type="number" id="sc-cold-dps" value="${dp.coldFrontBaseDps}" step="0.5" /></div>
        <div class="config-field"><label>［${dp.label}］敵掉料機率 (0–1)</label><input type="number" id="sc-drop-ch" value="${dp.enemyDropChance}" step="0.05" /></div>
        <div class="config-field"><label>快檔變異機率 (0–1)</label><input type="number" id="sc-af-mut" value="${af.fastThawMutationChance}" step="0.05" /></div>
        <div class="config-field"><label>完美深凍高核機率 (0–1)</label><input type="number" id="sc-af-deep" value="${af.perfectDeepfreezeCoreChance}" step="0.05" /></div>
        <div class="config-field"><label>實驗武器退化趟次</label><input type="number" id="sc-af-trips" value="${af.weaponMaxTrips}" step="1" /></div>
        <div class="config-field">
          <label>冷媒線鎖定詞綴類別</label>
          <select id="sc-af-route-cool">
            <option value="shooting" ${af.routeCategoryMap.coolant_line === 'shooting' ? 'selected' : ''}>射擊行為</option>
            <option value="system" ${af.routeCategoryMap.coolant_line === 'system' ? 'selected' : ''}>系統咬合</option>
          </select>
        </div>
        <div class="config-field">
          <label>回收線鎖定詞綴類別</label>
          <select id="sc-af-route-rec">
            <option value="system" ${af.routeCategoryMap.recycler_line === 'system' ? 'selected' : ''}>系統咬合</option>
            <option value="shooting" ${af.routeCategoryMap.recycler_line === 'shooting' ? 'selected' : ''}>射擊行為</option>
          </select>
        </div>
        <div class="config-field"><label>初始步槍備彈</label><input type="number" id="sc-rifle-res" value="${c.startingRifleReserve}" step="24" /></div>
        <div class="config-field"><label>初始霰彈備彈</label><input type="number" id="sc-sg-res" value="${c.startingShotgunReserve}" step="6" /></div>
        <div class="config-field"><label>回血包補量 (HP)</label><input type="number" id="sc-med-heal" value="${c.medkitHealHp}" step="5" /></div>
        <div class="config-field"><label>寒潮開始 (分)</label><input type="number" id="sc-cold-min" value="${c.coldFrontStartMin}" step="1" /></div>
        <div class="config-field"><label>信標最高抗寒 (0–0.85)</label><input type="number" id="sc-cold-mit" value="${c.beaconMaxColdMitigationPct}" step="0.05" /></div>
        <div class="config-field"><label for="sc-show-ff">顯示戶外除錯快轉 (⏩+2分)</label><input type="checkbox" id="sc-show-ff" ${c.showDebugFastForward ? 'checked' : ''} style="width:20px;height:20px;" /></div>
        <div class="config-field"><label for="sc-atmo-vig">氛圍：暗角 Vignette</label><input type="checkbox" id="sc-atmo-vig" ${c.enableVignette ? 'checked' : ''} style="width:20px;height:20px;" /></div>
        <div class="config-field"><label for="sc-atmo-fog">氛圍：戶外寒潮霧漸濃</label><input type="checkbox" id="sc-atmo-fog" ${c.enableColdFrontFog ? 'checked' : ''} style="width:20px;height:20px;" /></div>
        <div class="config-field"><label for="sc-atmo-glow">氛圍：爐火暖光呼吸</label><input type="checkbox" id="sc-atmo-glow" ${c.enableFurnaceGlow ? 'checked' : ''} style="width:20px;height:20px;" /></div>
        <div class="config-field"><label for="sc-atmo-beacon">氛圍：信標光圈</label><input type="checkbox" id="sc-atmo-beacon" ${c.enableBeaconAura ? 'checked' : ''} style="width:20px;height:20px;" /></div>
      </div>

      ${
        state.mode === 'base'
          ? `<div class="slice-debug-foundry-bar">
              <span class="muted-hint" style="margin-right:6px;">v1.2 鑄造試玩快捷（驗收／試射用）：</span>
              <button class="pa-btn" id="sc-dbg-inject-core" type="button">✦ 投 2 顆武裝核進卸貨口</button>
              <button class="pa-btn" id="sc-dbg-trigger-reveal" type="button">✨ 推進至解凍開獎瞬間</button>
              <button class="pa-btn" id="sc-dbg-grant-prism" type="button">🔫 發放折射＋磁吸實驗步槍</button>
              <button class="pa-btn" id="sc-dbg-grant-recoil" type="button">💥 發放後座推射變異槍</button>
            </div>`
          : ''
      }

      <table class="data-table">
        <thead><tr><th>模組</th><th>參數</th><th>目前數值</th></tr></thead>
        <tbody>
          ${rows.map((r) => `<tr><td>${r.group}</td><td>${r.label}</td><td class="mono">${r.value}</td></tr>`).join('')}
        </tbody>
      </table>
    `;

    // Bind v1.2 foundry test buttons when in Base mode
    const closeAndRefresh = () => {
      document.getElementById('slice-params-modal')?.classList.add('hidden');
      modalOpen = false;
      syncPause();
    };

    document.getElementById('sc-dbg-inject-core')?.addEventListener('click', () => {
      const r = state.dispatch({ type: 'DEBUG_INJECT_CORES', count: 2, coreTier: 'standard' });
      closeAndRefresh();
      showToast(r.message);
    });

    document.getElementById('sc-dbg-trigger-reveal')?.addEventListener('click', () => {
      const prevRevealId = state.lastThawReveal?.id ?? 0;
      const unload = state.sim.getUnloadPort();
      const hasCoreQueued =
        unload?.outputBuffer.some((it) => it.isWeaponCore) ||
        state.sim.getAllBuildings().some(
          (b) =>
            b.activeItem?.isWeaponCore ||
            b.transitItem?.isWeaponCore ||
            b.inputBuffer.some((it) => it.isWeaponCore),
        );
      if (!hasCoreQueued) {
        state.dispatch({ type: 'DEBUG_INJECT_CORES', count: 2, coreTier: 'standard' });
      }
      // Step simulation in 2s slices up to 120s until a Weapon Core finishes thawing and fires the Reveal!
      for (let i = 0; i < 60; i++) {
        state.sim.step(2);
        if ((state.lastThawReveal?.id ?? 0) > prevRevealId) break;
      }
      closeAndRefresh();
      renderThawRevealOverlay();
    });

    document.getElementById('sc-dbg-grant-prism')?.addEventListener('click', () => {
      const r = state.dispatch({
        type: 'DEBUG_GRANT_WEAPON',
        affixes: ['ricochet_prism', 'magnet_scavenge'],
        baseWeapon: 'rifle',
        routeUsed: 'coolant_line',
        thawModeUsed: 'slow',
        coreTier: 'high',
      });
      closeAndRefresh();
      showToast(r.message);
    });

    document.getElementById('sc-dbg-grant-recoil')?.addEventListener('click', () => {
      const r = state.dispatch({
        type: 'DEBUG_GRANT_WEAPON',
        affixes: ['recoil_blast'],
        baseWeapon: 'shotgun',
        routeUsed: 'coolant_line',
        thawModeUsed: 'fast',
        coreTier: 'standard',
      });
      closeAndRefresh();
      showToast(r.message);
    });
  }

  function openParamsModal(): void {
    modalOpen = true;
    syncPause();
    renderParamsModalBody();
    document.getElementById('slice-params-modal')?.classList.remove('hidden');
  }

  function openTelemetryModal(): void {
    modalOpen = true;
    syncPause();
    const body = document.getElementById('slice-tel-body');
    if (body) {
      const snap = state.getSnapshot();
      const telB = state.sim.getTelemetry();
      const diffLbl: Record<DifficultyTier, string> = { normal: '普通', hard: '困難', hell: '地獄' };
      const rows = snap.recentTrips
        .map(
          (t) => `
          <tr>
            <td class="mono">#${t.tripNumber}</td>
            <td><span class="badge badge-muted">${diffLbl[t.difficulty ?? 'normal']}</span></td>
            <td><span class="badge ${t.outcome === 'extracted' ? 'badge-ok' : 'badge-warn'}">${t.outcome === 'extracted' ? '撤離' : '陣亡'}</span></td>
            <td class="mono">${fmtMinSec(t.durationSec)}</td>
            <td class="mono">${t.itemsDeliveredToUnload} 件 (核${t.coresLooted ?? 0}/掉${t.itemsLostOnDeath}/安${t.safePouchSaved})</td>
            <td class="mono">${t.reachedColdFront ? `${t.coldFrontSurvivedSec.toFixed(0)}s` : t.reached8MinWarning ? '達提醒' : '寒潮前撤'}</td>
            <td class="mono">暫存 ${t.unloadQueueAfterReturn}/48 · 倉 ${t.warehouseProductsAfterReturn}</td>
          </tr>`,
        )
        .join('');

      body.innerHTML = `
        <div class="pa-tel-grid" style="margin-bottom:12px;">
          <div class="metric"><span class="metric-label">累計出門趟次 / 目前難度</span><strong>${snap.tripCount} 趟 · ${diffLbl[snap.difficulty]}</strong></div>
          <div class="metric"><span class="metric-label">卸貨暫存 / 倉庫成品 / 詞綴武器</span><strong>${telB.unloadStagingCount}/48 · ${snap.totalWarehouseProducts} 件 · ${snap.craftedWeapons.length} 把</strong></div>
          <div class="metric"><span class="metric-label">成品兌換（彈藥 / 回血）</span><strong>${snap.exchanges.ammoExchanges} 次 / ${snap.exchanges.medkitExchanges} 次</strong></div>
          <div class="metric"><span class="metric-label">爐火 Lv2 材料進度</span><strong>芯 ${snap.furnaceUpgrade.heatExchanger}/${snap.furnaceUpgrade.heatExchangerNeed} · 錠 ${snap.furnaceUpgrade.alloyIngot}/${snap.furnaceUpgrade.alloyIngotNeed}</strong></div>
        </div>
        ${
          rows
            ? `<table class="data-table">
                <thead><tr><th>趟次</th><th>難度</th><th>結果</th><th>時長</th><th>帶回（核/掉/安）</th><th>寒潮存活</th><th>回基地產線狀態</th></tr></thead>
                <tbody>${rows}</tbody>
              </table>`
            : '<p class="muted-hint">尚未完成任何一趟出門搜打撤。點「🚀 出門搜打撤」跑完第一趟即會自動記錄遙測。</p>'
        }
      `;
    }
    document.getElementById('slice-tel-modal')?.classList.remove('hidden');
  }

  function openBagModal(): void {
    modalOpen = true;
    syncPause();
    const body = document.getElementById('slice-bag-body');
    if (body) {
      const eq = state.getEquippedWeapon();
      const renderItemChip = (it: { scrapName: string; size: 'small' | 'medium' | 'large'; isWeaponCore?: boolean; coreTier?: 'standard' | 'high' }) =>
        `<span class="slice-bag-chip ${it.isWeaponCore ? 'is-core' : ''}">${it.isWeaponCore ? '✦ ' : ''}${it.scrapName} <small>(${sizeLabel(it.size)})</small></span>`;

      body.innerHTML = `
        <div class="slice-bag-section">
          <h4>裝備中實驗武器</h4>
          ${
            eq
              ? `<div class="slice-weapon-card is-equipped">
                  <div class="slice-weapon-head">
                    <strong>${eq.name}</strong>
                    <span class="badge badge-ok">剩餘 ${eq.maxTrips - eq.tripsUsed}/${eq.maxTrips} 趟</span>
                  </div>
                  <div class="slice-affix-list">
                    ${eq.affixes
                      .map((id) => {
                        const d = AFFIX_CATALOG[id];
                        return `<div class="slice-affix-line"><span class="slice-affix-chip" style="border-color:${d.badgeColor};color:${d.badgeColor};">${d.name}</span><span>${d.description}</span></div>`;
                      })
                      .join('')}
                  </div>
                </div>`
              : '<p class="muted-hint">目前使用制式武器（無詞綴，不退化）。將「未鑑定凍結武裝核」帶回基地解凍＋加工即可鑄造詞綴武器。</p>'
          }
        </div>
        <div class="slice-bag-section">
          <h4>安全格（${state.getUsedSlots(state.safePouch).toFixed(1)} / ${state.sliceCfg.safePouchSlots} 格 · 死亡保留）</h4>
          <div class="slice-bag-grid">
            ${state.safePouch.length > 0 ? state.safePouch.map(renderItemChip).join('') : '<span class="muted-hint">空</span>'}
          </div>
        </div>
        <div class="slice-bag-section">
          <h4>揹包（${state.getUsedSlots(state.backpack).toFixed(1)} / ${state.sliceCfg.backpackSlots} 格 · 死亡掉落）</h4>
          <div class="slice-bag-grid">
            ${state.backpack.length > 0 ? state.backpack.map(renderItemChip).join('') : '<span class="muted-hint">空</span>'}
          </div>
        </div>
      `;
    }
    document.getElementById('slice-bag-modal')?.classList.remove('hidden');
  }

  function syncPause(): void {
    const guard = document.getElementById('slice-portrait-guard');
    const isNarrowPortrait =
      window.innerHeight > window.innerWidth && Math.min(window.innerWidth, window.innerHeight) < 760;
    guard?.classList.toggle('hidden', !isNarrowPortrait);
    const shouldPause = isNarrowPortrait || document.hidden || modalOpen;
    baseScene?.setExternalPaused(shouldPause);
    expScene?.setExternalPaused(shouldPause);

    if (baseScene && activeGame) {
      const host = document.getElementById('slice-base-canvas');
      if (host) {
        window.requestAnimationFrame(() => {
          activeGame?.scale.resize(Math.max(200, host.clientWidth), Math.max(160, host.clientHeight));
          baseScene?.fitCameraToGrid();
        });
      }
    } else if (activeGame) {
      activeGame.scale.refresh();
    }
  }

  window.addEventListener('resize', syncPause);
  window.addEventListener('orientationchange', () => window.setTimeout(syncPause, 150));
  document.addEventListener('visibilitychange', syncPause);

  // ============================================================================
  // MODE 1: BASE HUB (整備 ＋ 產線 ＋ 難度三檔 ＋ 工藝詞綴鑄造 ＋ 假人試射靶)
  // ============================================================================
  function renderBaseView(): void {
    destroyActiveGame();
    state.mode = 'base';
    let lastArmoryRenderKey = '';

    const diffButtonsHtml = (cls = '') => {
      const cur = state.sliceCfg.difficulty;
      return `
        <div class="control-group slice-diff-group ${cls}" role="group" aria-label="搜打撤難度選擇">
          <button class="btn btn-sm pb-touch-target ${cur === 'normal' ? 'active' : ''}" data-diff="normal" type="button" title="普通：現行基準數值">普通</button>
          <button class="btn btn-sm pb-touch-target ${cur === 'hard' ? 'active' : ''}" data-diff="hard" type="button" title="困難（預設）：9初始敵/12上限、強敵與高掉率">困難</button>
          <button class="btn btn-sm pb-touch-target ${cur === 'hell' ? 'active' : ''}" data-diff="hell" type="button" title="地獄：困難再 +30% 敵量傷害、掉落再加">地獄</button>
        </div>
      `;
    };

    rootEl.innerHTML = `
      <div id="app" class="pb-app slice-app">
        <header class="topbar pb-topbar">
          <div class="brand pb-brand">
            <span class="brand-badge" style="background:linear-gradient(135deg,#d97706,#f59e0b);">切片 v1.3 · 基地</span>
            <a class="scene-pill pb-entry-link" href="./" title="返回獨立入口">入口</a>
          </div>

          <div class="topbar-controls pb-controls">
            ${diffButtonsHtml('slice-diff-top')}

            <button class="btn btn-accent btn-sm pb-touch-target slice-launch-btn" id="slice-btn-deploy" type="button">
              🚀 出門搜打撤
            </button>

            <div class="control-group speed-group">
              <button class="btn btn-sm pb-touch-target" data-speed="0">⏸</button>
              <button class="btn btn-sm pb-touch-target active" data-speed="1">1×</button>
              <button class="btn btn-sm pb-touch-target" data-speed="4">4×</button>
              <button class="btn btn-sm pb-touch-target" data-speed="10">10×</button>
            </div>

            <span id="slice-base-loadout" class="pa-pill mono desktop-only">HP 120 · 步24/96 · 霰6/18 · 補1</span>

            <button class="pb-mini-status mobile-only" id="slice-mobile-hub-btn" type="button">
              <span id="slice-mini-prod">成品 0</span>
              <span>·</span>
              <span id="slice-mini-beacon">25kW</span>
            </button>

            <div class="control-group">
              <button class="btn btn-outline btn-sm pb-touch-target" id="slice-btn-tel" type="button">遙測</button>
              <button class="btn btn-outline btn-sm pb-touch-target desktop-only" id="slice-btn-params" type="button">參數表</button>
            </div>
          </div>
        </header>

        <main class="workspace pb-workspace">
          <section class="canvas-stage pb-stage">
            <div id="slice-base-canvas" class="slice-base-canvas"></div>
            <div id="slice-thaw-reveal-host" class="slice-thaw-reveal-host hidden"></div>
            <div id="slice-tut-host" class="slice-tut-host slice-tut-base hidden"></div>
            <div id="slice-toast-host" class="toast-container" aria-live="polite"></div>

            ${
              lastReturnNotice
                ? `<div id="slice-return-banner" class="slice-return-banner ${lastReturnNotice.outcome === 'died' ? 'is-death' : ''}">
                    <span>${lastReturnNotice.msg}</span>
                    <button class="btn btn-sm pb-touch-target" id="slice-dismiss-banner" type="button">知道了</button>
                  </div>`
                : ''
            }

            <div class="canvas-legend pb-legend" title="按住 Alt 或選擇建造工具顯示藍圖格線與爐火範圍">
              <span class="legend-item">${iconImg('frozen', 'slice-ico-sm')}凍結</span>
              <span class="legend-item"><i class="dot dot-thawed"></i>解凍</span>
              <span class="legend-item"><i class="dot dot-damaged"></i>破損</span>
              <span class="legend-item">${iconImg('alloy', 'slice-ico-sm')}成品</span>
              <span class="legend-item"><i class="dot dot-core"></i>武裝核</span>
            </div>

            <div class="pb-cam-controls">
              <button class="pb-cam-btn slice-testfire-cam-btn" id="sb-test-fire-quick" type="button" title="於倉庫口旁假人靶試射目前裝備武器">🎯 試射</button>
              <button class="pb-cam-btn" id="sb-zoom-in" type="button" title="放大">＋</button>
              <button class="pb-cam-btn" id="sb-zoom-out" type="button" title="縮小">－</button>
              <button class="pb-cam-btn" id="sb-zoom-reset" type="button" title="重新聚焦爐火與主產線 (1.35×)">置中</button>
              <button class="pb-cam-btn slice-drawer-toggle-btn desktop-only" id="sb-desktop-drawer-toggle" type="button" aria-expanded="false" title="展開／收合工藝詞綴武裝庫與成品兌換抽屜">
                🧰 武裝/兌換 <span id="sb-drawer-prod-badge" class="slice-drawer-count">0</span> <span id="sb-drawer-arrow">◂</span>
              </button>
            </div>

            <div id="sb-quick-insp" class="pb-quick-insp slice-quick-insp hidden"></div>

            <div id="sb-confirm-bar" class="pb-confirm-bar hidden" role="alert">
              <span id="sb-confirm-label">確認操作？</span>
              <div class="pb-confirm-actions">
                <button class="btn btn-sm pb-touch-target" id="sb-confirm-rotate" type="button">旋轉 R</button>
                <button class="btn btn-primary btn-sm pb-touch-target" id="sb-confirm-ok" type="button">確認</button>
                <button class="btn btn-danger btn-sm pb-touch-target" id="sb-confirm-cancel" type="button">取消</button>
              </div>
            </div>

            <div class="pb-bottom-dock">
              <div class="pb-drawer-tabs mobile-only">
                <button class="pb-tab-btn active" id="sb-tab-build" type="button">建造</button>
                <button class="pb-tab-btn" id="sb-tab-hub" type="button">整備/武器</button>
              </div>
              <div class="toolbar pb-toolbar" id="sb-toolbar">
                <button class="tool-btn active" data-tool="select"><kbd>Esc</kbd><span>選取</span></button>
                <div class="tool-divider"></div>
                <button class="tool-btn" data-tool="belt"><kbd>1</kbd><span>Mk1 帶</span><small>6.0/m</small></button>
                <button class="tool-btn" data-tool="splitter"><kbd>2</kbd><span>分揀器</span><small>平/優</small></button>
                <button class="tool-btn" data-tool="thawer"><kbd>3</kbd><span>解凍機</span><small>2.5/6.0</small></button>
                <button class="tool-btn" data-tool="processor"><kbd>4</kbd><span>加工機</span><small>20kW</small></button>
                <button class="tool-btn" data-tool="recycler"><kbd>5</kbd><span>回收機</span><small>-6kW</small></button>
                <button class="tool-btn" data-tool="vent"><kbd>6</kbd><span>排放口</span><small>保底</small></button>
                <div class="tool-divider"></div>
                <button class="tool-btn" data-tool="move"><kbd>M</kbd><span>搬移</span></button>
                <button class="tool-btn tool-danger" data-tool="demolish"><kbd>X</kbd><span>拆除</span></button>
                <button class="tool-btn" id="sb-rotate"><kbd>R</kbd><span id="sb-rot-lbl">朝東 →</span></button>
              </div>
            </div>
          </section>

          <!-- Base Hub Sidebar (Desktop collapsible right drawer [collapsed by default] / Mobile bottom sheet) -->
          <aside class="sidebar pb-sidebar slice-hub-drawer" id="sb-hub-drawer">
            <div class="pb-sheet-header slice-drawer-header">
              <strong>基地整備・詞綴武裝・成品兌換</strong>
              <button class="btn btn-sm pb-touch-target" id="sb-close-hub" type="button">收合 ✕</button>
            </div>

            <!-- 0. Craft-Affix Foundry Armory & Test Range (v1.2) -->
            <div class="panel slice-armory-panel">
              <div class="panel-header">
                <h2>工藝詞綴武裝庫</h2>
                <button class="btn btn-accent btn-sm pb-touch-target" id="sb-test-fire-btn" type="button">🎯 假人試射</button>
              </div>
              <div class="mobile-only" style="margin-bottom:8px;">
                <div class="drop-row" style="font-size:11px;color:var(--text-muted);margin-bottom:4px;"><span>出門難度（自動存檔）</span></div>
                ${diffButtonsHtml('slice-diff-drawer')}
              </div>
              <div id="sb-armory-body"></div>
            </div>

            <!-- 1. Three-way Product Exchange -->
            <div class="panel">
              <div class="panel-header">
                <h2>成品用途（三選一）</h2>
                <strong id="sb-total-prod" class="val-gold mono">倉儲 0 件</strong>
              </div>
              <div id="sb-prod-pills" class="slice-prod-grid"></div>
              <div class="slice-exchange-stack">
                <button class="btn btn-primary btn-sm pb-touch-target" id="sb-ex-ammo" type="button">
                  ${iconImg('ammo')}彈藥包（1 成品 → 步+96 / 霰+18）
                </button>
                <button class="btn btn-sm pb-touch-target" id="sb-ex-med" type="button">
                  ${iconImg('medkit')}回血包（1 成品 → +1 包 / +60HP）
                </button>
                <button class="btn btn-accent btn-sm pb-touch-target" id="sb-ex-furnace" type="button">
                  ${iconImg('heat-exchanger')}投入爐火 Lv2 升級料
                </button>
              </div>
              <div class="slice-upgrade-box">
                <div class="drop-row">
                  <span>爐火 Lv1→Lv2 材料進度（不解鎖 Lv2）</span>
                  <strong id="sb-upg-total" class="mono">0 / 20</strong>
                </div>
                <div class="mini-bar" style="height:9px;margin:4px 0;"><div id="sb-upg-bar" style="width:0%;background:linear-gradient(90deg,#f59e0b,#fde047);"></div></div>
                <div class="drop-row" style="font-size:11px;color:var(--text-muted);">
                  <span id="sb-upg-hx">${iconImg('heat-exchanger', 'slice-ico-sm')}精密熱交換芯 0/4</span>
                  <span id="sb-upg-alloy">${iconImg('alloy', 'slice-ico-sm')}基礎合金錠 0/16</span>
                </div>
              </div>
            </div>

            <!-- 2. Loadout, Medkit & Beacon Pure Bonus Preview -->
            <div class="panel">
              <div class="panel-header">
                <h2>出門整備與信標加成</h2>
                <span id="sb-beacon-badge" class="badge badge-ok">25.0 kW</span>
              </div>
              <div class="metric-grid compact" style="margin-top:0;">
                <div class="metric"><span class="metric-label">HP / 回血包</span><strong id="sb-hp-med">120/120 · 1包</strong></div>
                <div class="metric"><span class="metric-label">步槍 / 霰彈備彈</span><strong id="sb-ammo-res">24+96 / 6+18</strong></div>
                <div class="metric"><span class="metric-label">卸貨暫存 / 帶上</span><strong id="sb-unload-q">0/48 · 0</strong></div>
                <div class="metric"><span class="metric-label">戶外純加成（雷達/抗寒）</span><strong id="sb-synergy" class="val-good">520px / -29%</strong></div>
              </div>
              <div class="inspector-actions" style="margin-top:8px;">
                <button class="btn btn-accent btn-sm pb-touch-target hidden" id="sb-manual-dump" type="button">${iconImg('frozen', 'slice-ico-sm')}手動補倒貨 (0)</button>
                <button class="btn btn-sm pb-touch-target" id="sb-use-med" type="button">${iconImg('medkit', 'slice-ico-sm')}基地使用回血包</button>
                <button class="btn btn-sm pb-touch-target" id="sb-swap-safe" type="button">${iconImg('frozen', 'slice-ico-sm')}互換安全格</button>
                <button class="btn btn-danger btn-sm pb-touch-target" id="sb-reset-save" type="button">重置存檔</button>
                <button class="btn btn-outline btn-sm pb-touch-target mobile-only" id="slice-btn-params-m" type="button">參數表</button>
              </div>
            </div>

            <!-- 3. Building Inspector -->
            <div class="panel inspector-panel">
              <div class="panel-header">
                <h2>產線建築設定</h2>
                <span id="sb-insp-type" class="badge badge-muted">未選取</span>
              </div>
              <div id="sb-insp-body" class="inspector-body">
                <p class="muted-hint">點選產線機台切換慢／快檔、平均／優先，或直接按上方「🚀 出門搜打撤」（產線將於背景照跑）。</p>
              </div>
            </div>
          </aside>
        </main>
      </div>
      ${renderModalsHtml()}
    `;

    bindSharedModalEvents();

    const canvasHost = document.getElementById('slice-base-canvas')!;
    const scene = new PrototypeBScene();
    baseScene = scene;

    const triggerBaseTestFire = () => {
      const eq = state.getEquippedWeapon();
      const affixes = eq ? eq.affixes : [];
      const baseW = eq ? eq.baseWeapon : 'rifle';
      const label = eq ? eq.name : '制式突擊步槍';
      const fired = scene.fireTestDummy(affixes, baseW, label);
      if (fired) {
        const desc = eq
          ? eq.affixes.map((id) => AFFIX_CATALOG[id].name).join('＋')
          : '無詞綴制式彈道';
        showToast(`🎯 基地假人靶試射：${label}（${desc}）`);
      }
    };

    const renderArmorySection = () => {
      const host = document.getElementById('sb-armory-body');
      if (!host) return;
      const key = JSON.stringify({
        eq: state.equippedWeaponUid,
        inh: state.inheritedAffix,
        list: state.craftedWeapons.map((w) => [w.uid, w.tripsUsed, w.degraded, w.affixes.join(',')]),
      });
      if (key === lastArmoryRenderKey) return;
      lastArmoryRenderKey = key;

      const eqRaw = state.getEquippedWeaponRaw();
      const inhDef = state.inheritedAffix ? AFFIX_CATALOG[state.inheritedAffix] : null;
      const afCfg = state.sliceCfg.affixFoundry;

      const inheritedHtml = inhDef
        ? `<div class="slice-inherit-banner">🔥 爐火繼承槽：已鎖定 <b style="color:${inhDef.badgeColor}">【${inhDef.name}】</b>（下把鑄造必定繼承）</div>`
        : `<div class="slice-inherit-hint">路線規則：冷媒線→<b>${AFFIX_CATEGORY_LABEL[afCfg.routeCategoryMap.coolant_line]}</b> ｜ 回收線→<b>${AFFIX_CATEGORY_LABEL[afCfg.routeCategoryMap.recycler_line]}</b></div>`;

      const listHtml =
        state.craftedWeapons.length === 0
          ? `<p class="muted-hint" style="margin:6px 0 0;">尚無實驗詞綴武器。出門拾取發光「未鑑定凍結武裝核」帶回基地解凍＋加工即自動鑄造（慢檔 2 槽／快檔拆材＋變異）。</p>`
          : state.craftedWeapons
              .slice(0, 5)
              .map((w) => {
                const isEq = state.equippedWeaponUid === w.uid;
                const tripsLeft = Math.max(0, w.maxTrips - w.tripsUsed);
                const affixChips = w.affixes
                  .map((id) => {
                    const d = AFFIX_CATALOG[id];
                    return `<div class="slice-affix-line"><span class="slice-affix-chip" style="border-color:${d.badgeColor};color:${d.badgeColor};">${d.name}</span><span>${d.description}</span></div>`;
                  })
                  .join('');
                const resmeltBtns = w.affixes
                  .map((id) => {
                    const d = AFFIX_CATALOG[id];
                    return `<button class="btn btn-sm slice-resmelt-btn" data-resmelt-uid="${w.uid}" data-keep-affix="${id}" type="button">♻ 回爐留【${d.shortName}】</button>`;
                  })
                  .join('');
                return `
                  <div class="slice-weapon-card ${isEq ? 'is-equipped' : ''} ${w.degraded ? 'is-degraded' : ''}">
                    <div class="slice-weapon-head">
                      <strong>${w.name}</strong>
                      <span class="badge ${w.degraded ? 'badge-warn' : isEq ? 'badge-ok' : 'badge-muted'}">
                        ${w.degraded ? '❄ 已結晶退化' : isEq ? `裝備中 · ${tripsLeft}/${w.maxTrips}趟` : `${tripsLeft}/${w.maxTrips}趟`}
                      </span>
                    </div>
                    <div class="slice-weapon-meta">${w.baseWeapon === 'rifle' ? '步槍底' : '霰彈底'} · ${w.thawModeUsed === 'slow' ? '慢檔2槽' : '快檔變異'} · ${CRAFT_ROUTE_LABEL[w.routeUsed]}</div>
                    <div class="slice-affix-list">${affixChips}</div>
                    <div class="slice-weapon-actions">
                      ${
                        !w.degraded && !isEq
                          ? `<button class="btn btn-primary btn-sm" data-equip-uid="${w.uid}" type="button">裝備</button>`
                          : isEq
                            ? `<button class="btn btn-sm" data-equip-uid="none" type="button">改用制式</button>`
                            : ''
                      }
                      ${resmeltBtns}
                    </div>
                  </div>
                `;
              })
              .join('');

      host.innerHTML = `${inheritedHtml}${listHtml}`;
      if (eqRaw?.degraded) {
        host.insertAdjacentHTML(
          'afterbegin',
          `<div class="slice-degraded-alert">❄ 「${eqRaw.name}」已滿 ${eqRaw.maxTrips} 趟結晶退化，請點下方「♻ 回爐留詞綴」轉移至下一把！</div>`,
        );
      }

      host.querySelectorAll<HTMLButtonElement>('[data-equip-uid]').forEach((btn) => {
        btn.addEventListener('click', () => {
          const raw = btn.dataset.equipUid;
          const uid = raw === 'none' ? null : Number(raw);
          const r = state.dispatch({ type: 'EQUIP_WEAPON', weaponUid: uid });
          showToast(r.message, r.ok ? 'info' : 'warn');
          renderArmorySection();
        });
      });

      host.querySelectorAll<HTMLButtonElement>('[data-resmelt-uid]').forEach((btn) => {
        btn.addEventListener('click', () => {
          const uid = Number(btn.dataset.resmeltUid);
          const keepAffix = btn.dataset.keepAffix as AffixId;
          const r = state.dispatch({ type: 'RESMELT_WEAPON', weaponUid: uid, keepAffix });
          showToast(r.message, r.ok ? 'info' : 'warn');
          renderArmorySection();
        });
      });
    };

    const refreshBaseUi = () => {
      const snap = state.getSnapshot();
      const tel = state.sim.getTelemetry();

      const loadoutEl = document.getElementById('slice-base-loadout');
      if (loadoutEl) {
        const eq = state.getEquippedWeapon();
        const wTag = eq ? ` · ✦${eq.affixes.map((id) => AFFIX_CATALOG[id].shortName).join('/')}` : '';
        loadoutEl.textContent = `HP ${snap.playerHp}/${snap.playerMaxHp} · 步${snap.rifleMag}+${snap.rifleReserve} · 霰${snap.shotgunMag}+${snap.shotgunReserve} · 補${snap.medkits}${wTag}`;
      }

      const mProd = document.getElementById('slice-mini-prod');
      if (mProd) mProd.textContent = `成品 ${snap.totalWarehouseProducts}`;
      const mBeac = document.getElementById('slice-mini-beacon');
      if (mBeac) mBeac.textContent = `${tel.beaconKw.toFixed(0)}kW`;
      const dBadge = document.getElementById('sb-drawer-prod-badge');
      if (dBadge) dBadge.textContent = String(snap.totalWarehouseProducts);

      const totProd = document.getElementById('sb-total-prod');
      if (totProd) totProd.textContent = `倉儲 ${snap.totalWarehouseProducts} 件`;

      const pillsHost = document.getElementById('sb-prod-pills');
      if (pillsHost) {
        pillsHost.innerHTML = PRODUCT_CATALOG.map((p) => {
          const cnt = snap.warehouseProducts[p.id] ?? 0;
          return `<span class="slice-prod-pill ${p.usedForFurnaceLv2 ? 'is-upg' : ''}"><span class="slice-prod-name">${iconImg(productIconId(p.id), 'slice-ico-sm')}${p.shortName}</span><b>${cnt}</b></span>`;
        }).join('');
      }

      const u = snap.furnaceUpgrade;
      const uTot = u.heatExchanger + u.alloyIngot;
      const uMax = u.heatExchangerNeed + u.alloyIngotNeed;
      const uTotEl = document.getElementById('sb-upg-total');
      if (uTotEl) uTotEl.textContent = u.completed ? '20 / 20 已備齊 ✓' : `${uTot} / ${uMax}`;
      const uBar = document.getElementById('sb-upg-bar');
      if (uBar) uBar.style.width = `${Math.min(100, (uTot / Math.max(1, uMax)) * 100)}%`;
      const uHx = document.getElementById('sb-upg-hx');
      if (uHx) uHx.innerHTML = `${iconImg('heat-exchanger', 'slice-ico-sm')}精密熱交換芯 ${u.heatExchanger}/${u.heatExchangerNeed}`;
      const uAl = document.getElementById('sb-upg-alloy');
      if (uAl) uAl.innerHTML = `${iconImg('alloy', 'slice-ico-sm')}基礎合金錠 ${u.alloyIngot}/${u.alloyIngotNeed}`;

      const bBadge = document.getElementById('sb-beacon-badge');
      if (bBadge) {
        bBadge.textContent = tel.isThrottled
          ? `⚡ ${tel.beaconKw.toFixed(1)} kW (${Math.round(tel.powerScale * 100)}%)`
          : `信標 ${tel.beaconKw.toFixed(1)} kW`;
        bBadge.className = `badge ${tel.isThrottled ? 'badge-warn' : 'badge-ok'}`;
      }

      const hpMed = document.getElementById('sb-hp-med');
      if (hpMed) hpMed.textContent = `${snap.playerHp}/${snap.playerMaxHp} · ${snap.medkits}包`;
      const ammoRes = document.getElementById('sb-ammo-res');
      if (ammoRes) ammoRes.textContent = `${snap.rifleMag}+${snap.rifleReserve} / ${snap.shotgunMag}+${snap.shotgunReserve}`;
      const unQ = document.getElementById('sb-unload-q');
      if (unQ) unQ.textContent = `${tel.unloadStagingCount}/48 · 帶${tel.itemsOnBelts}`;
      const synEl = document.getElementById('sb-synergy');
      if (synEl) {
        synEl.textContent = `${Math.round(snap.synergy.radarRangePx)}px / -${Math.round(snap.synergy.coldMitigationPct * 100)}%`;
      }

      const overflowCnt = snap.backpackCount + snap.safeCount;
      const dumpBtn = document.getElementById('sb-manual-dump');
      if (dumpBtn) {
        dumpBtn.classList.toggle('hidden', overflowCnt <= 0);
        dumpBtn.innerHTML = `${iconImg('frozen', 'slice-ico-sm')}手動補倒貨 (${overflowCnt} 件)`;
      }

      if (baseScene) {
        canvasHost.dataset.baseSprites = baseScene.getBaseArtDebugState().loaded.join(',');
        canvasHost.dataset.difficulty = state.sliceCfg.difficulty;
        canvasHost.dataset.weapons = String(state.craftedWeapons.length);
      }
      renderArmorySection();
      refreshTutorialUi();
    };

    const setDesktopDrawerOpen = (open: boolean) => {
      const drawer = document.getElementById('sb-hub-drawer');
      const toggleBtn = document.getElementById('sb-desktop-drawer-toggle');
      const arrow = document.getElementById('sb-drawer-arrow');
      drawer?.classList.toggle('desktop-open', open);
      toggleBtn?.setAttribute('aria-expanded', open ? 'true' : 'false');
      if (arrow) arrow.textContent = open ? '▸' : '◂';
    };

    const updateBaseInspector = (buildingId: number | null) => {
      const typeEl = document.getElementById('sb-insp-type');
      const body = document.getElementById('sb-insp-body');
      const quickEl = document.getElementById('sb-quick-insp');
      if (!typeEl || !body) return;
      if (buildingId === null) {
        typeEl.textContent = '未選取';
        typeEl.className = 'badge badge-muted';
        body.innerHTML = '<p class="muted-hint">點選場上機台檢視狀態、工藝路線鎖定，或點擊倉庫旁假人靶試射詞綴武器。</p>';
        if (quickEl) {
          quickEl.innerHTML = '';
          quickEl.classList.add('hidden');
        }
        return;
      }
      const b = state.sim.getBuildingById(buildingId);
      if (!b) return;
      typeEl.textContent = `${b.type.toUpperCase()} (${b.x},${b.y})`;
      typeEl.className = 'badge badge-ok';
      let extraInfo = '';
      let btns = '';
      let qBtns = '';
      let qTitle = `${b.type.toUpperCase()} (${b.x},${b.y})`;
      if (b.type === 'thawer') {
        qTitle = `解凍機 · ${b.thawMode === 'slow' ? '慢檔2槽' : '快檔變異'}`;
        extraInfo = `<div class="inspector-kv"><span>武裝核解凍效果</span><strong>${b.thawMode === 'slow' ? '慢檔：保留 2 詞綴槽' : '快檔：拆材＋高機率變異'}</strong></div>`;
        btns += `<button class="btn btn-primary btn-sm pb-touch-target" id="sbi-thaw">切${b.thawMode === 'slow' ? '快檔' : '慢檔'} [T]</button>`;
        qBtns += `<button class="btn btn-primary btn-sm pb-touch-target" id="sbq-thaw" type="button">切${b.thawMode === 'slow' ? '快檔' : '慢檔'} T</button>`;
      } else if (b.type === 'splitter') {
        qTitle = `分揀器 · ${b.splitterMode === 'even' ? '平均' : '優先'}`;
        btns += `<button class="btn btn-primary btn-sm pb-touch-target" id="sbi-split">切${b.splitterMode === 'even' ? '優先' : '平均'} [T]</button>`;
        qBtns += `<button class="btn btn-primary btn-sm pb-touch-target" id="sbq-split" type="button">切${b.splitterMode === 'even' ? '優先' : '平均'} T</button>`;
        if (b.splitterMode === 'priority') {
          btns += `<button class="btn btn-sm pb-touch-target" id="sbi-prio">換優先側 [F]</button>`;
          qBtns += `<button class="btn btn-sm pb-touch-target" id="sbq-prio" type="button">換側 F</button>`;
        }
      } else if (b.type === 'processor') {
        const route = state.sim.detectProcessorCraftRoute(b.id);
        const cat = state.sliceCfg.affixFoundry.routeCategoryMap[route];
        qTitle = `加工機 · ${route === 'recycler_line' ? '回收線' : '冷媒線'}`;
        extraInfo = `<div class="inspector-kv"><span>工藝詞綴路線</span><strong>${route === 'recycler_line' ? '♻ 回收線' : '❄ 冷媒線'} → ${AFFIX_CATEGORY_LABEL[cat]}</strong></div>`;
        btns += `<button class="btn btn-sm pb-touch-target" id="sbi-slag">翻轉廢渣口 [F]</button>`;
        qBtns += `<button class="btn btn-sm pb-touch-target" id="sbq-slag" type="button">翻渣口 F</button>`;
      } else if (b.type === 'furnace') {
        qTitle = `核心爐火 · 信標 ${state.sim.beaconKw.toFixed(1)}kW`;
      } else if (b.type === 'unload') {
        qTitle = `卸貨口 ${b.outputBuffer.length}/48`;
      } else if (b.type === 'warehouse') {
        qTitle = `倉庫口 · 成品 ${state.sim.finishedStoredCount}`;
      } else if (b.type === 'recycler') {
        qTitle = `回收機 · 緩衝 ${b.inputBuffer.length}/3`;
      } else if (b.type === 'vent') {
        qTitle = `排放口 · ${b.activeItem ? `${b.activePowerKw.toFixed(1)}kW` : '待命'}`;
      }
      if (b.type !== 'furnace') {
        btns += `<button class="btn btn-sm pb-touch-target" id="sbi-rot">旋轉 [R]</button>`;
        qBtns += `<button class="btn btn-sm pb-touch-target" id="sbq-rot" type="button">旋轉 R</button>`;
      }
      body.innerHTML = `
        <div class="inspector-kv"><span>進/出緩衝</span><strong>${b.inputBuffer.length}/3 · ${b.outputBuffer.length}/3</strong></div>
        ${extraInfo}
        <div class="inspector-actions">${btns}</div>
      `;
      if (quickEl) {
        quickEl.classList.remove('hidden');
        quickEl.innerHTML = `
          <span class="pb-quick-title">${qTitle}</span>
          <div class="pb-quick-btns">
            ${qBtns}
            <button class="btn btn-outline btn-sm pb-touch-target desktop-only" id="sbq-open-drawer" type="button">面板</button>
          </div>
        `;
      }
      const bindToggle = (id: string, fn: () => void) => {
        document.getElementById(id)?.addEventListener('click', fn);
      };
      bindToggle('sbi-thaw', () => {
        state.sim.toggleThawMode(b.id);
        updateBaseInspector(b.id);
      });
      bindToggle('sbq-thaw', () => {
        state.sim.toggleThawMode(b.id);
        updateBaseInspector(b.id);
      });
      bindToggle('sbi-split', () => {
        state.sim.toggleSplitterMode(b.id);
        updateBaseInspector(b.id);
      });
      bindToggle('sbq-split', () => {
        state.sim.toggleSplitterMode(b.id);
        updateBaseInspector(b.id);
      });
      bindToggle('sbi-prio', () => {
        state.sim.cycleSplitterPrioritySide(b.id);
        updateBaseInspector(b.id);
      });
      bindToggle('sbq-prio', () => {
        state.sim.cycleSplitterPrioritySide(b.id);
        updateBaseInspector(b.id);
      });
      bindToggle('sbi-slag', () => {
        state.sim.flipProcessorSlagSide(b.id);
        updateBaseInspector(b.id);
      });
      bindToggle('sbq-slag', () => {
        state.sim.flipProcessorSlagSide(b.id);
        updateBaseInspector(b.id);
      });
      bindToggle('sbi-rot', () => scene.rotateBuildOrSelection());
      bindToggle('sbq-rot', () => scene.rotateBuildOrSelection());
      bindToggle('sbq-open-drawer', () => setDesktopDrawerOpen(true));
    };

    scene.initData(
      state.sim,
      {
        onSelectBuilding: updateBaseInspector,
        onToolChange: (tool) => {
          document.querySelectorAll<HTMLButtonElement>('#sb-toolbar [data-tool]').forEach((b) => {
            b.classList.toggle('active', b.dataset.tool === tool);
          });
        },
        onDirChange: (dir: Direction) => {
          const el = document.getElementById('sb-rot-lbl');
          if (el) el.textContent = `朝${DIR_LABEL[dir]}`;
        },
        onToast: showToast,
        onTelemetryTick: refreshBaseUi,
        onPendingConfirmChange: (pending) => {
          const bar = document.getElementById('sb-confirm-bar');
          const lbl = document.getElementById('sb-confirm-label');
          const rot = document.getElementById('sb-confirm-rotate');
          if (!bar || !lbl) return;
          if (!pending) {
            bar.classList.add('hidden');
            return;
          }
          lbl.textContent = pending.label;
          rot?.classList.toggle('hidden', pending.kind !== 'move_place');
          bar.classList.remove('hidden');
        },
      },
      {
        useArtSprites: true,
        onTestDummyClick: triggerBaseTestFire,
        getAtmosphere: () => {
          const needTot = Math.max(
            1,
            state.sliceCfg.furnaceUpgradeNeedHeatExchanger + state.sliceCfg.furnaceUpgradeNeedAlloyIngot,
          );
          const curTot = state.furnaceHeatExchangerContributed + state.furnaceAlloyContributed;
          return {
            enableVignette: state.sliceCfg.enableVignette,
            enableFurnaceGlow: state.sliceCfg.enableFurnaceGlow,
            enableBeaconAura: state.sliceCfg.enableBeaconAura,
            furnaceProgressFrac: Math.min(1, curTot / needTot),
            furnaceUpgraded: state.furnaceUpgradeCompleted,
          };
        },
      },
    );

    activeGame = new Phaser.Game({
      type: Phaser.AUTO,
      parent: canvasHost,
      width: Math.max(320, canvasHost.clientWidth),
      height: Math.max(200, canvasHost.clientHeight),
      backgroundColor: '#091320',
      antialias: true,
      scale: { mode: Phaser.Scale.RESIZE, autoCenter: Phaser.Scale.CENTER_BOTH },
      scene: [scene],
    });

    // Difficulty 3-tier selector bindings (synced between topbar & mobile drawer)
    document.querySelectorAll<HTMLButtonElement>('[data-diff]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const tier = btn.dataset.diff as DifficultyTier;
        const r = state.dispatch({ type: 'SET_DIFFICULTY', difficulty: tier });
        document.querySelectorAll<HTMLButtonElement>('[data-diff]').forEach((x) => {
          x.classList.toggle('active', x.dataset.diff === tier);
        });
        showToast(r.message);
        refreshBaseUi();
      });
    });

    // Test-fire buttons (Sidebar + Quick canvas corner)
    document.getElementById('sb-test-fire-btn')?.addEventListener('click', triggerBaseTestFire);
    document.getElementById('sb-test-fire-quick')?.addEventListener('click', triggerBaseTestFire);

    // Base button events
    document.getElementById('slice-btn-deploy')?.addEventListener('click', () => {
      lastReturnNotice = null;
      activeThawReveal = null;
      const res = state.dispatch({ type: 'START_EXPEDITION' });
      renderExpeditionView();
      showToast(res.message);
    });

    document.getElementById('slice-dismiss-banner')?.addEventListener('click', () => {
      lastReturnNotice = null;
      document.getElementById('slice-return-banner')?.remove();
    });

    const blurAfter = (fn: () => void) => (e: Event) => {
      if (e.currentTarget instanceof HTMLElement) e.currentTarget.blur();
      fn();
    };

    document.querySelectorAll<HTMLButtonElement>('[data-speed]').forEach((btn) => {
      btn.addEventListener(
        'click',
        blurAfter(() => {
          scene.speedMultiplier = Number(btn.dataset.speed);
          document.querySelectorAll<HTMLButtonElement>('[data-speed]').forEach((x) => {
            x.classList.toggle('active', x === btn);
          });
        }),
      );
    });

    document.querySelectorAll<HTMLButtonElement>('#sb-toolbar [data-tool]').forEach((btn) => {
      btn.addEventListener(
        'click',
        blurAfter(() => scene.setTool(btn.dataset.tool as ToolMode)),
      );
    });
    document.getElementById('sb-rotate')?.addEventListener('click', blurAfter(() => scene.rotateBuildOrSelection()));
    document.getElementById('sb-zoom-in')?.addEventListener('click', blurAfter(() => scene.zoomBy(1.2)));
    document.getElementById('sb-zoom-out')?.addEventListener('click', blurAfter(() => scene.zoomBy(0.84)));
    document.getElementById('sb-zoom-reset')?.addEventListener('click', blurAfter(() => scene.fitCameraToGrid()));
    document.getElementById('sb-confirm-ok')?.addEventListener('click', blurAfter(() => scene.confirmPendingAction()));
    document.getElementById('sb-confirm-cancel')?.addEventListener('click', blurAfter(() => scene.cancelPendingAction()));
    document.getElementById('sb-confirm-rotate')?.addEventListener('click', blurAfter(() => scene.rotateBuildOrSelection()));

    // Wire Base keyboard shortcuts (1-6, Esc, R, T, F, M, X, Space)
    const setSpeedUi = (sp: number) => {
      scene.speedMultiplier = sp;
      document.querySelectorAll<HTMLButtonElement>('[data-speed]').forEach((x) => {
        x.classList.toggle('active', Number(x.dataset.speed) === sp);
      });
    };

    activeBaseKeyHandler = (e: KeyboardEvent) => {
      if (
        e.target instanceof HTMLInputElement ||
        e.target instanceof HTMLTextAreaElement ||
        e.target instanceof HTMLSelectElement
      ) {
        return;
      }
      const k = e.key.toLowerCase();
      const code = e.code;

      if (k === 'escape' || code === 'Escape') {
        scene.setTool('select');
        setDesktopDrawerOpen(false);
        document.querySelectorAll('.modal').forEach((m) => m.classList.add('hidden'));
        modalOpen = false;
        syncPause();
      } else if (k === '1' || code === 'Digit1') {
        scene.setTool('belt');
      } else if (k === '2' || code === 'Digit2') {
        scene.setTool('splitter');
      } else if (k === '3' || code === 'Digit3') {
        scene.setTool('thawer');
      } else if (k === '4' || code === 'Digit4') {
        scene.setTool('processor');
      } else if (k === '5' || code === 'Digit5') {
        scene.setTool('recycler');
      } else if (k === '6' || code === 'Digit6') {
        scene.setTool('vent');
      } else if (k === 'm' || code === 'KeyM') {
        scene.setTool('move');
      } else if (k === 'x' || code === 'KeyX') {
        scene.setTool('demolish');
      } else if (k === 'r' || code === 'KeyR') {
        scene.rotateBuildOrSelection();
      } else if (k === 't' || code === 'KeyT') {
        const selId = scene.selectedBuildingId;
        if (selId !== null) {
          const b = state.sim.getBuildingById(selId);
          if (b?.type === 'thawer') {
            const next = state.sim.toggleThawMode(b.id);
            showToast(`解凍機切換為：${next === 'fast' ? '快檔 (6.0/m, 28kW)' : '慢檔 (2.5/m, 10kW)'}`);
            updateBaseInspector(b.id);
          } else if (b?.type === 'splitter') {
            const next = state.sim.toggleSplitterMode(b.id);
            showToast(`分揀器切換為：${next === 'priority' ? '優先模式' : '平均模式'}`);
            updateBaseInspector(b.id);
          }
        }
      } else if (k === 'f' || code === 'KeyF') {
        const selId = scene.selectedBuildingId;
        if (selId !== null) {
          const b = state.sim.getBuildingById(selId);
          if (b?.type === 'processor') {
            const side = state.sim.flipProcessorSlagSide(b.id);
            showToast(`加工機廢渣出口翻轉至：${side === 'right' ? '右側' : '左側'}`);
            updateBaseInspector(b.id);
          } else if (b?.type === 'splitter') {
            const side = state.sim.cycleSplitterPrioritySide(b.id);
            showToast(`分揀器優先出口：${side === 'front' ? '正前' : side === 'right' ? '右側' : '左側'}`);
            updateBaseInspector(b.id);
          }
        }
      } else if (k === ' ' || code === 'Space') {
        e.preventDefault();
        setSpeedUi(scene.speedMultiplier === 0 ? 1 : 0);
      }
    };
    window.addEventListener('keydown', activeBaseKeyHandler);

    // Desktop & Mobile Hub drawer toggle (collapsed by default on both!)
    const toggleHubDrawer = (open: boolean) => {
      document.getElementById('sb-hub-drawer')?.classList.toggle('mobile-open', open);
      document.getElementById('sb-tab-hub')?.classList.toggle('active', open);
      document.getElementById('sb-tab-build')?.classList.toggle('active', !open);
    };
    document.getElementById('sb-desktop-drawer-toggle')?.addEventListener(
      'click',
      blurAfter(() => {
        const isOpen = document.getElementById('sb-hub-drawer')?.classList.contains('desktop-open');
        setDesktopDrawerOpen(!isOpen);
      }),
    );
    document.getElementById('sb-tab-hub')?.addEventListener('click', () => {
      const isOpen = document.getElementById('sb-hub-drawer')?.classList.contains('mobile-open');
      toggleHubDrawer(!isOpen);
    });
    document.getElementById('sb-tab-build')?.addEventListener('click', () => toggleHubDrawer(false));
    document.getElementById('sb-close-hub')?.addEventListener(
      'click',
      blurAfter(() => {
        toggleHubDrawer(false);
        setDesktopDrawerOpen(false);
      }),
    );
    document.getElementById('slice-mobile-hub-btn')?.addEventListener('click', () => {
      const isOpen = document.getElementById('sb-hub-drawer')?.classList.contains('mobile-open');
      toggleHubDrawer(!isOpen);
    });

    // 3-Way Exchanges
    document.getElementById('sb-ex-ammo')?.addEventListener('click', () => {
      const r = state.dispatch({ type: 'EXCHANGE_AMMO' });
      showToast(r.message, r.ok ? 'info' : 'warn');
      refreshBaseUi();
    });
    document.getElementById('sb-ex-med')?.addEventListener('click', () => {
      const r = state.dispatch({ type: 'EXCHANGE_MEDKIT' });
      showToast(r.message, r.ok ? 'info' : 'warn');
      refreshBaseUi();
    });
    document.getElementById('sb-ex-furnace')?.addEventListener('click', () => {
      const r = state.dispatch({ type: 'CONTRIBUTE_FURNACE_UPGRADE' });
      showToast(r.message, r.ok ? 'info' : 'warn');
      refreshBaseUi();
    });
    document.getElementById('sb-use-med')?.addEventListener('click', () => {
      const r = state.dispatch({ type: 'USE_MEDKIT' });
      showToast(r.message, r.ok ? 'info' : 'warn');
      refreshBaseUi();
    });
    document.getElementById('sb-manual-dump')?.addEventListener('click', () => {
      const r = state.dispatch({ type: 'DUMP_REMAINING_CARGO' });
      showToast(r.message, r.ok ? 'info' : 'warn');
      refreshBaseUi();
    });
    document.getElementById('sb-reset-save')?.addEventListener('click', () => {
      if (!window.confirm('確定要清除本機存檔並重置基地產線、倉儲成品與遙測紀錄嗎？')) return;
      SliceWorldState.clearLocalStorageSave();
      window.location.reload();
    });
    document.getElementById('sb-swap-safe')?.addEventListener('click', () => {
      const r = state.dispatch({ type: 'SWAP_SAFE_POUCH' });
      showToast(r.message, r.ok ? 'info' : 'warn');
      refreshBaseUi();
    });

    document.getElementById('slice-btn-params')?.addEventListener('click', openParamsModal);
    document.getElementById('slice-btn-params-m')?.addEventListener('click', () => {
      toggleHubDrawer(false);
      openParamsModal();
    });
    document.getElementById('slice-btn-tel')?.addEventListener('click', openTelemetryModal);

    refreshBaseUi();
    refreshTutorialUi(true);
    renderThawRevealOverlay();
    syncPause();
  }

  // ============================================================================
  // MODE 2: EXPEDITION (出門搜打撤 ＋ 難度三檔 ＋ 詞綴武器 ＋ 寒潮計時 ＋ 信標加成)
  // ============================================================================
  function renderExpeditionView(): void {
    destroyActiveGame();

    const initDiff = state.getEffectiveDifficulty();
    rootEl.innerHTML = `
      <div class="pa-root slice-exp-root">
        <header class="pa-topbar ui-interactive">
          <div class="pa-hud-left">
            <span id="se-diff-pill" class="pa-pill slice-diff-badge is-${initDiff.id}">${initDiff.label}</span>
            <div class="pa-hp-wrap">
              <span class="pa-hp-label">HP</span>
              <div class="pa-hp-bar"><div id="se-hp-fill" style="width:100%"></div></div>
              <strong id="se-hp-text" class="mono">120/120</strong>
            </div>
            <span id="se-clock-pill" class="pa-pill mono" title="撤離提醒與寒潮倒數">00:00 / 10:00</span>
            <span id="se-cargo-pill" class="pa-pill" title="16格揹包（死亡掉落）＋2格安全格（死亡保留）">${iconImg('frozen', 'slice-ico-sm')}<span id="se-cargo-text">揹 0/16 · 安 0/2</span></span>
            <span id="se-base-pill" class="pa-pill desktop-only" title="基地產線即時在背景運行並強化雷達與抗寒">${iconImg('alloy', 'slice-ico-sm')}<span id="se-base-text">信標 25kW · 成品 0</span></span>
          </div>

          <div class="pa-hud-right">
            <button class="pa-btn ui-interactive" id="se-btn-bag" title="檢視揹包、安全格與裝備詞綴武器說明">🎒 揹包/武器</button>
            <button class="pa-btn ui-interactive" id="se-btn-swap-safe" title="一鍵互換最高價值揹包料與安全格">${iconImg('frozen', 'slice-ico-sm')}安全格互換</button>
            <button class="pa-btn ui-interactive" id="se-btn-med" title="使用回血包 +60 HP (H)">${iconImg('medkit', 'slice-ico-sm')}<span id="se-med-cnt">1</span></button>
            <button class="pa-btn ui-interactive ${state.sliceCfg.showDebugFastForward ? '' : 'hidden'}" id="se-btn-ff2" title="除錯快轉 +2 分鐘（同步推進基地產線，快速測 8 分／10 分寒潮）">⏩+2分</button>
            <button class="pa-btn ui-interactive desktop-only" id="se-btn-params">參數表</button>
            <button class="pa-btn ui-interactive" id="se-btn-mute">🔊</button>
          </div>
        </header>

        <main id="se-stage" class="pa-stage">
          <div id="se-phaser-host" class="pa-phaser-host"></div>
          <div id="slice-tut-host" class="slice-tut-host slice-tut-exp hidden"></div>
          <div id="slice-toast-host" class="toast-container" aria-live="polite"></div>

          <!-- Active Experimental Affix Weapon Strip (visible whenever carrying an affix weapon) -->
          <div id="se-affix-strip" class="slice-exp-affix-strip hidden"></div>

          <!-- Floating Dual-Stick Visuals -->
          <div id="se-stick-left" class="pa-stick hidden">
            <div class="pa-stick-sprint-ring"></div>
            <div id="se-stick-left-knob" class="pa-stick-knob"></div>
            <span id="se-stick-left-tag" class="pa-stick-tag">移動</span>
          </div>
          <div id="se-stick-right" class="pa-stick hidden">
            <div class="pa-stick-deadzone"></div>
            <div id="se-stick-right-knob" class="pa-stick-knob pa-knob-aim"></div>
            <span id="se-stick-right-tag" class="pa-stick-tag">瞄準</span>
          </div>

          <!-- Bottom Weapon & Reserve Ammo HUD -->
          <div class="pa-bottom-hud">
            <div class="pa-weapon-card ui-interactive active" id="se-w1">
              <kbd>1</kbd>${iconImg('ammo', 'slice-ico-sm')}<span class="pa-w-name" id="se-w1-name">步槍</span><strong class="pa-w-ammo mono" id="se-ammo-1">24+96</strong>
            </div>
            <div class="pa-weapon-card ui-interactive" id="se-w2">
              <kbd>2</kbd>${iconImg('ammo', 'slice-ico-sm')}<span class="pa-w-name" id="se-w2-name">霰彈</span><strong class="pa-w-ammo mono" id="se-ammo-2">6+18</strong>
            </div>
            <div id="se-reload-chip" class="pa-reload-chip hidden">換彈中</div>
          </div>

          <!-- Touch Action Buttons (>=56px CSS px, 3+ simultaneous multi-touch!) -->
          <div id="se-touch-actions" class="pa-touch-actions">
            <button id="se-touch-interact" class="pa-touch-btn pa-touch-interact ui-interactive hidden" type="button">
              <span id="se-touch-int-lbl">互動</span>
              <small>E</small>
            </button>
            <button id="se-touch-swap" class="pa-touch-btn pa-touch-swap ui-interactive" type="button">
              <span>切槍</span>
              <small id="se-touch-wlbl">步槍</small>
            </button>
            <button id="se-touch-reload" class="pa-touch-btn pa-touch-reload ui-interactive" type="button">
              <span>換彈</span>
              <small id="se-touch-ammo">24+96</small>
            </button>
          </div>
        </main>
      </div>
      ${renderModalsHtml()}
    `;

    bindSharedModalEvents();
    refreshTutorialUi(true);

    const stageEl = document.getElementById('se-stage')!;
    const hostEl = document.getElementById('se-phaser-host')!;
    const touchActions = document.getElementById('se-touch-actions')!;

    intentCtrl = new IntentController(state.combatCfg, (dev) => {
      const showT = dev === 'touch' || window.matchMedia?.('(pointer: coarse)').matches;
      touchActions.classList.toggle('visible', showT);
    });
    intentCtrl.attach(stageEl);
    touchActions.classList.toggle(
      'visible',
      intentCtrl.activeDevice === 'touch' || window.matchMedia?.('(pointer: coarse)').matches,
    );

    const lsEl = document.getElementById('se-stick-left')!;
    const lsKnob = document.getElementById('se-stick-left-knob')!;
    const lsTag = document.getElementById('se-stick-left-tag')!;
    const rsEl = document.getElementById('se-stick-right')!;
    const rsKnob = document.getElementById('se-stick-right-knob')!;
    const rsTag = document.getElementById('se-stick-right-tag')!;

    const renderSticks = () => {
      if (!intentCtrl) return;
      const ls = intentCtrl.leftStickVisual;
      if (ls.active) {
        lsEl.classList.remove('hidden');
        lsEl.classList.toggle('sprinting', Boolean(ls.sprinting));
        lsEl.style.left = `${ls.originX}px`;
        lsEl.style.top = `${ls.originY}px`;
        lsKnob.style.transform = `translate(${ls.knobX - ls.originX}px, ${ls.knobY - ls.originY}px)`;
        lsTag.textContent = ls.sprinting ? '⚡ 衝刺' : '移動';
      } else {
        lsEl.classList.add('hidden');
      }

      const rs = intentCtrl.rightStickVisual;
      if (rs.active) {
        rsEl.classList.remove('hidden');
        rsEl.classList.toggle('firing', Boolean(rs.firing));
        rsEl.style.left = `${rs.originX}px`;
        rsEl.style.top = `${rs.originY}px`;
        rsKnob.style.transform = `translate(${rs.knobX - rs.originX}px, ${rs.knobY - rs.originY}px)`;
        rsTag.textContent = rs.firing ? '開火!' : '死區';
      } else {
        rsEl.classList.add('hidden');
      }
    };

    let lastAffixStripKey = '';
    const updateExpHud = (s: ExpeditionHudSnapshot) => {
      const hpPct = Math.max(0, Math.min(100, (s.hp / Math.max(1, s.maxHp)) * 100));
      const hpFill = document.getElementById('se-hp-fill');
      if (hpFill) {
        hpFill.style.width = `${hpPct}%`;
        hpFill.classList.toggle('low', hpPct <= 35);
      }
      const hpTxt = document.getElementById('se-hp-text');
      if (hpTxt) hpTxt.textContent = `${s.hp}/${s.maxHp}`;

      const clk = document.getElementById('se-clock-pill');
      if (clk) {
        const greedMark = s.countdownSpeedMult > 1.01 ? ' ⚡貪寒' : '';
        const targetTxt = fmtMinSec(s.coldStartSec);
        clk.textContent = s.inColdFront
          ? `❄ ${fmtMinSec(s.tripElapsedSec)} (-${s.effectiveColdDps.toFixed(1)}/s)`
          : s.inWarningPhase
            ? `⚠ ${fmtMinSec(s.tripElapsedSec)} / ${targetTxt}${greedMark}`
            : `${fmtMinSec(s.tripElapsedSec)} / ${targetTxt}${greedMark}`;
        clk.classList.toggle('pa-pill-sprint', s.inWarningPhase && !s.inColdFront);
        clk.classList.toggle('slice-cold-pill', s.inColdFront);
      }

      const cargoTxt = document.getElementById('se-cargo-text');
      if (cargoTxt) {
        const coreSuffix = s.coresInCargo > 0 ? ` · ✦核${s.coresInCargo}` : '';
        cargoTxt.textContent = `揹 ${s.backpackUsed.toFixed(1)}/${s.backpackMax} · 安 ${s.safeUsed.toFixed(1)}/${s.safeMax}${coreSuffix}`;
      }

      const baseTxt = document.getElementById('se-base-text');
      if (baseTxt) {
        baseTxt.textContent = `信標 ${s.beaconKw.toFixed(0)}kW · 雷達${Math.round(s.radarRangePx)} · 倉${s.warehouseProducts}(+${s.productsFinishedThisTrip})`;
      }

      const medCnt = document.getElementById('se-med-cnt');
      if (medCnt) medCnt.textContent = String(s.medkits);

      document.getElementById('se-w1')?.classList.toggle('active', s.weaponId === 'rifle');
      document.getElementById('se-w2')?.classList.toggle('active', s.weaponId === 'shotgun');
      const w1Name = document.getElementById('se-w1-name');
      if (w1Name) w1Name.textContent = s.equippedBaseWeapon === 'rifle' && s.equippedWeaponName ? '✦實驗步槍' : '步槍';
      const w2Name = document.getElementById('se-w2-name');
      if (w2Name) w2Name.textContent = s.equippedBaseWeapon === 'shotgun' && s.equippedWeaponName ? '✦實驗霰彈' : '霰彈';

      const a1 = document.getElementById('se-ammo-1');
      if (a1) a1.textContent = `${s.rifleMag}+${s.rifleReserve}`;
      const a2 = document.getElementById('se-ammo-2');
      if (a2) a2.textContent = `${s.shotgunMag}+${s.shotgunReserve}`;

      const strip = document.getElementById('se-affix-strip');
      if (strip) {
        const stripKey = `${s.equippedWeaponName ?? ''}|${s.activeAffixes.join(',')}|${s.weaponTripsText ?? ''}|${s.magnetBoostSec > 0 ? 1 : 0}`;
        if (stripKey !== lastAffixStripKey) {
          lastAffixStripKey = stripKey;
          if (s.equippedWeaponName && s.activeAffixes.length > 0) {
            strip.classList.remove('hidden');
            strip.innerHTML = `
              <strong>${s.equippedWeaponName}</strong>
              ${s.activeAffixes
                .map((id) => {
                  const d = AFFIX_CATALOG[id];
                  return `<span class="slice-affix-chip" style="border-color:${d.badgeColor};color:${d.badgeColor};">${d.name}</span>`;
                })
                .join('')}
              <span class="mono" style="font-size:10px;color:#cbd5e1;">${s.weaponTripsText ?? ''}</span>
              ${s.magnetBoostSec > 0 ? '<span class="slice-affix-chip" style="border-color:#fde047;color:#fde047;">⚡ 磁吸加速中</span>' : ''}
            `;
          } else {
            strip.classList.add('hidden');
          }
        }
      }

      const rc = document.getElementById('se-reload-chip');
      if (rc) {
        rc.classList.toggle('hidden', !s.reloading);
        if (s.reloading) rc.textContent = `換彈 ${Math.round(s.reloadProgress * 100)}%`;
      }

      const tInt = document.getElementById('se-touch-interact');
      const tIntLbl = document.getElementById('se-touch-int-lbl');
      if (tInt && tIntLbl) {
        tInt.classList.toggle('hidden', !s.interactPrompt);
        if (s.interactPrompt) tIntLbl.textContent = s.interactPrompt;
      }
      const tW = document.getElementById('se-touch-wlbl');
      if (tW) tW.textContent = s.weaponId === 'rifle' ? '步槍' : '霰彈';
      const tA = document.getElementById('se-touch-ammo');
      if (tA) {
        tA.textContent =
          s.weaponId === 'rifle'
            ? `${s.rifleMag}+${s.rifleReserve}`
            : `${s.shotgunMag}+${s.shotgunReserve}`;
      }

      if (expScene) {
        const dbg = expScene.getVisualDebugState();
        stageEl.dataset.fps = String(dbg.fps);
        stageEl.dataset.enemies = String(dbg.enemiesAlive);
        stageEl.dataset.difficulty = s.difficulty;
        stageEl.dataset.crates = String(dbg.cratesRemaining);
        stageEl.dataset.sprites = Object.entries(dbg.spritesReady)
          .filter(([, ok]) => ok)
          .map(([k]) => k)
          .join(',');
      }
      refreshTutorialUi();
    };

    const scene = new SliceExpeditionScene();
    expScene = scene;
    scene.initData(state, intentCtrl, {
      onHudUpdate: updateExpHud,
      onStickRender: renderSticks,
      onToast: showToast,
      onReturnToBase: (outcome, summaryMsg) => {
        lastReturnNotice = { outcome, msg: summaryMsg };
        renderBaseView();
      },
    });

    activeGame = new Phaser.Game({
      type: Phaser.AUTO,
      parent: hostEl,
      width: 1280,
      height: 720,
      backgroundColor: '#182738',
      antialias: true,
      scale: { mode: Phaser.Scale.FIT, autoCenter: Phaser.Scale.CENTER_BOTH },
      scene: [scene],
    });

    const unlock = () => scene.sfx.unlock();
    window.addEventListener('pointerdown', unlock, { once: true });
    window.addEventListener('touchstart', unlock, { once: true, passive: true });

    const bindTouchBtn = (id: string, fn: () => void) => {
      const el = document.getElementById(id);
      if (!el) return;
      let touched = false;
      el.addEventListener(
        'touchstart',
        (e) => {
          e.preventDefault();
          e.stopPropagation();
          touched = true;
          scene.sfx.unlock();
          fn();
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
        fn();
      });
    };

    bindTouchBtn('se-touch-reload', () => intentCtrl?.triggerReload(true));
    bindTouchBtn('se-touch-swap', () => intentCtrl?.triggerSwitchWeapon('toggle', true));
    bindTouchBtn('se-touch-interact', () => intentCtrl?.triggerInteract(true));
    bindTouchBtn('se-w1', () => intentCtrl?.triggerSwitchWeapon(0, false));
    bindTouchBtn('se-w2', () => intentCtrl?.triggerSwitchWeapon(1, false));

    document.getElementById('se-btn-bag')?.addEventListener('click', openBagModal);
    document.getElementById('se-btn-med')?.addEventListener('click', () => scene.useMedkit());
    document.getElementById('se-btn-swap-safe')?.addEventListener('click', () => {
      const r = state.dispatch({ type: 'SWAP_SAFE_POUCH' });
      showToast(r.message, r.ok ? 'info' : 'warn');
    });
    document.getElementById('se-btn-ff2')?.addEventListener('click', () => scene.debugAdvanceTime(120));
    document.getElementById('se-btn-params')?.addEventListener('click', openParamsModal);
    document.getElementById('se-btn-mute')?.addEventListener('click', (e) => {
      scene.sfx.muted = !scene.sfx.muted;
      (e.currentTarget as HTMLButtonElement).textContent = scene.sfx.muted ? '🔇' : '🔊';
    });

    syncPause();
  }

  // Expose debug handle & start in Base Hub
  (window as unknown as Record<string, unknown>).__FROST_SLICE__ = state;
  (window as unknown as Record<string, unknown>).__FROST_SLICE_DEBUG__ = {
    state,
    getBaseScene: () => baseScene,
    getExpScene: () => expScene,
  };
  renderBaseView();
}

export { sizeLabel };
