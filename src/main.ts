import './styles.css';
import { mountPrototypeA } from './prototype-a/app.ts';
import { mountPrototypeB } from './prototype-b/app.ts';
import { mountVerticalSlice } from './slice/app.ts';

function renderLauncher(root: HTMLElement): void {
  document.title = 'Frost Factory · 垂直切片 v0.7';
  root.innerHTML = `
    <div class="launcher">
      <div class="launcher-inner">
        <div class="launcher-head">
          <span class="brand-badge">Frost Factory · v0.7 垂直切片上線</span>
          <h1>選擇入口（垂直切片 / 原型甲 / 原型乙）</h1>
          <p class="launcher-sub">
            整合垂直切片（<code>?mode=slice</code>）串接完整單人核心迴圈、混合向量末日美術與漸進式爐火教學；獨立原型甲（<code>?mode=a</code>）與原型乙（<code>?mode=b</code>）原樣保留供參數回歸。
          </p>
        </div>

        <div class="launcher-cards">
          <a class="launcher-card card-slice" href="/?mode=slice">
            <div class="card-top">
              <span class="badge badge-warn">最新交付 · 整合垂直切片 v0.7</span>
              <span class="mono" style="font-size:11px;color:var(--text-muted);">?mode=slice</span>
            </div>
            <h2>🔥 整合垂直切片 v0.7：完整搜打撤 × 基地產線</h2>
            <p>
              爐火漸進教學（6 步可收合／跳過／重開）＋基地四機台＆戶外四素材 → 出門搜打撤（16+2 安全格、有限備彈、寒潮）→ 撤離自動倒貨 → 成品三選一兌換。支援桌面＋手機橫向。
            </p>
            <div class="card-cta">進入整合垂直切片 v0.7 →</div>
          </a>

          <a class="launcher-card card-a" href="/?mode=a">
            <div class="card-top">
              <span class="badge badge-ok">獨立回歸 · v0.1 原樣保留</span>
              <span class="mono" style="font-size:11px;color:var(--text-muted);">?mode=a</span>
            </div>
            <h2>🎯 原型甲 v0.1：單人射擊手感</h2>
            <p>
              純 2D 玩法＋3/4 俯視圓潤向量。支援桌面鍵鼠與手機橫向雙搖桿（左浮動移動＞92%衝刺、右浮動＞12%瞄準開火、3 點同時觸控），內建集中參數表與桌面／手機分離遙測。
            </p>
            <div class="card-cta">進入原型甲 v0.1 →</div>
          </a>

          <a class="launcher-card card-b" href="/?mode=b">
            <div class="card-top">
              <span class="badge badge-ok">獨立回歸 · v0.2 原樣保留</span>
              <span class="mono" style="font-size:11px;color:var(--text-muted);">?mode=b</span>
            </div>
            <h2>⚙ 原型乙 v0.2：自動化產線鏈</h2>
            <p>
              五種輸送帶物品圖示移動、塞車段紅橘高亮與 3 格緩衝可視化；手機橫向（844×390）下抽屜重排、單指平移雙指縮放與防誤拆確認。基準回歸值：6.64 / 12.64 / 4.13 分。
            </p>
            <div class="card-cta">進入原型乙 v0.2 →</div>
          </a>
        </div>
      </div>
    </div>
  `;
}

function boot(): void {
  const root = document.getElementById('root');
  if (!root) throw new Error('Missing #root');

  const params = new URLSearchParams(window.location.search);
  const mode = (params.get('mode') || '').toLowerCase();

  if (mode === 'slice') {
    document.title = 'Frost Factory · 整合垂直切片 v0.7';
    mountVerticalSlice(root);
  } else if (mode === 'a') {
    document.title = 'Frost Factory · 原型甲 v0.1 單人射擊手感';
    mountPrototypeA(root);
  } else if (mode === 'b') {
    document.title = 'Frost Factory · 原型乙 v0.2 自動化鏈';
    mountPrototypeB(root);
  } else {
    renderLauncher(root);
  }
}

boot();
