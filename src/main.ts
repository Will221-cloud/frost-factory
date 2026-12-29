import './styles.css';
import { mountPrototypeA } from './prototype-a/app.ts';
import { mountPrototypeB } from './prototype-b/app.ts';
import { mountVerticalSlice } from './slice/app.ts';

function renderLauncher(root: HTMLElement): void {
  document.title = 'Frost Factory · 垂直切片 v1.2';
  root.innerHTML = `
    <div class="launcher">
      <div class="launcher-inner">
        <div class="launcher-head">
          <span class="brand-badge">Frost Factory · v1.2 難度三檔 × 工藝詞綴鑄造</span>
          <h1>選擇入口（垂直切片 / 原型甲 / 原型乙）</h1>
          <p class="launcher-sub">
            整合垂直切片（<code>?mode=slice</code>）新增搜打撤三檔難度（普通／困難預設／地獄）與工藝詞綴鑄造最小版（未鑑定武裝核、慢／快檔解凍開獎、冷媒／回收半確定路線、6 種行為詞綴、3 趟結晶退化回爐轉移、倉庫旁假人試射靶）；獨立原型甲（<code>?mode=a</code>）與原型乙（<code>?mode=b</code>）原樣保留供參數回歸。
          </p>
        </div>

        <div class="launcher-cards">
          <a class="launcher-card card-slice" href="/?mode=slice">
            <div class="card-top">
              <span class="badge badge-warn">最新交付 · 整合垂直切片 v1.2</span>
              <span class="mono" style="font-size:11px;color:var(--text-muted);">?mode=slice</span>
            </div>
            <h2>🔥 整合垂直切片 v1.2：搜打撤難度 × 工藝詞綴鑄造</h2>
            <p>
              三檔難度（普通／困難／地獄）＋ 520px 感知與 700px 槍聲吸引 ＋ 未鑑定凍結武裝核 ＋ 慢檔 2 槽／快檔變異解凍開獎 ＋ 6 種行為詞綴 ＋ 3 趟退化回爐保留 1 詞綴 ＋ 基地倉庫旁假人試射靶。
            </p>
            <div class="card-cta">進入整合垂直切片 v1.2 →</div>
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
    document.title = 'Frost Factory · 整合垂直切片 v1.2';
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
