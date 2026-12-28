import './styles.css';
import { mountPrototypeA } from './prototype-a/app.ts';
import { mountPrototypeB } from './prototype-b/app.ts';

function renderLauncher(root: HTMLElement): void {
  document.title = 'Frost Factory · 獨立原型入口（甲 / 乙）';
  root.innerHTML = `
    <div class="launcher">
      <div class="launcher-inner">
        <div class="launcher-head">
          <span class="brand-badge">Frost Factory · 獨立原型驗證</span>
          <h1>選擇要試玩的獨立原型</h1>
          <p class="launcher-sub">
            原型甲與原型乙各自為完全獨立的 Phaser Scene 與入口，過關前互不整合、互不污染。
          </p>
        </div>

        <div class="launcher-cards">
          <a class="launcher-card card-a" href="/?mode=a">
            <div class="card-top">
              <span class="badge badge-ok">已確認手感 · v0.1 未改動</span>
              <span class="mono" style="font-size:11px;color:var(--text-muted);">?mode=a</span>
            </div>
            <h2>🎯 原型甲 v0.1：單人射擊手感</h2>
            <p>
              純 2D 玩法＋3/4 俯視圓潤向量（暖冷對比／敵人發光眼睛）。支援桌面鍵鼠與手機橫向雙搖桿（左浮動移動＞92%衝刺、右浮動＞12%瞄準開火、3 點同時觸控），內建集中參數表與桌面／手機分離遙測。
            </p>
            <div class="card-cta">進入原型甲 v0.1 →</div>
          </a>

          <a class="launcher-card card-b" href="/?mode=b">
            <div class="card-top">
              <span class="badge badge-warn">最新交付 · 原型乙 v0.2</span>
              <span class="mono" style="font-size:11px;color:var(--text-muted);">?mode=b</span>
            </div>
            <h2>⚙ 原型乙 v0.2：自動化產線鏈（手機重排＋輸送帶可視化）</h2>
            <p>
              新增五種輸送帶物品圖示移動、塞車段紅橘高亮與 3 格緩衝可視化；手機橫向（844×390）重排為上畫布＋下分頁抽屜（建造／數據／預設）、單指平移雙指縮放與防誤拆確認。模擬邏輯與遙測數字 100% 不變。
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

  if (mode === 'a') {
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
