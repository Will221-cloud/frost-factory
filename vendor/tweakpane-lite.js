/**
 * Vendored single-file Tweakpane-compatible Debug Panel (zero CDN/runtime network dependency).
 * Loaded ONLY via dynamic import when `?debug=1` is present in the URL.
 * Provides Tweakpane-style Pane / Folder / Binding (slider, boolean, text) / Button / Export API.
 */

const STYLE_ID = 'tp-vendored-style';

function injectStyles() {
  if (typeof document === 'undefined' || document.getElementById(STYLE_ID)) return;
  const st = document.createElement('style');
  st.id = STYLE_ID;
  st.textContent = `
    .tp-v-root {
      position: fixed;
      top: 56px;
      right: 10px;
      width: 268px;
      max-height: calc(100vh - 120px);
      overflow-y: auto;
      z-index: 95;
      border-radius: 8px;
      background: rgba(24, 25, 30, 0.94);
      border: 1px solid rgba(148, 163, 184, 0.34);
      box-shadow: 0 14px 36px rgba(0, 0, 0, 0.72);
      color: #e2e8f0;
      font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
      font-size: 11px;
      user-select: none;
      backdrop-filter: blur(8px);
    }
    .tp-v-header {
      display: flex;
      align-items: center;
      justify-content: space-between;
      padding: 7px 10px;
      background: rgba(38, 41, 49, 0.95);
      border-bottom: 1px solid rgba(148, 163, 184, 0.22);
      font-weight: 800;
      color: #f8fafc;
      letter-spacing: 0.03em;
      cursor: pointer;
    }
    .tp-v-body {
      padding: 6px;
      display: flex;
      flex-direction: column;
      gap: 6px;
    }
    .tp-v-root.is-collapsed .tp-v-body { display: none; }
    .tp-v-folder {
      border: 1px solid rgba(148, 163, 184, 0.18);
      border-radius: 6px;
      background: rgba(15, 17, 22, 0.78);
      overflow: hidden;
    }
    .tp-v-folder-head {
      display: flex;
      align-items: center;
      justify-content: space-between;
      padding: 5px 8px;
      background: rgba(30, 34, 42, 0.9);
      color: #93c5fd;
      font-weight: 800;
      cursor: pointer;
    }
    .tp-v-folder-body {
      padding: 6px 8px;
      display: flex;
      flex-direction: column;
      gap: 6px;
    }
    .tp-v-folder.is-closed .tp-v-folder-body { display: none; }
    .tp-v-row {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 6px;
    }
    .tp-v-label {
      color: #cbd5e1;
      flex: 0 0 84px;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }
    .tp-v-ctrl {
      flex: 1 1 auto;
      display: flex;
      align-items: center;
      gap: 5px;
      min-width: 0;
    }
    .tp-v-ctrl input[type="range"] {
      flex: 1 1 auto;
      min-width: 60px;
      accent-color: #38bdf8;
      cursor: pointer;
    }
    .tp-v-val {
      width: 44px;
      text-align: right;
      color: #7dd3fc;
      font-variant-numeric: tabular-nums;
      flex-shrink: 0;
    }
    .tp-v-btn {
      width: 100%;
      min-height: 28px;
      padding: 4px 8px;
      border-radius: 5px;
      border: 1px solid rgba(56, 189, 248, 0.45);
      background: rgba(30, 41, 59, 0.9);
      color: #e0f2fe;
      font-family: inherit;
      font-size: 11px;
      font-weight: 700;
      cursor: pointer;
      text-align: center;
    }
    .tp-v-btn:hover {
      background: rgba(14, 116, 144, 0.55);
      border-color: #7dd3fc;
    }
    .tp-v-export {
      width: 100%;
      min-height: 86px;
      margin-top: 4px;
      padding: 6px;
      border-radius: 5px;
      border: 1px solid rgba(148, 163, 184, 0.3);
      background: #090d14;
      color: #a5f3fc;
      font-family: inherit;
      font-size: 10px;
      resize: vertical;
      box-sizing: border-box;
    }
  `;
  document.head.appendChild(st);
}

class ContainerApi {
  constructor(bodyEl) {
    this._bodyEl = bodyEl;
    this._refreshers = [];
  }

  addFolder({ title = 'Folder', expanded = true } = {}) {
    const wrap = document.createElement('div');
    wrap.className = `tp-v-folder${expanded ? '' : ' is-closed'}`;

    const head = document.createElement('div');
    head.className = 'tp-v-folder-head';
    const titleSpan = document.createElement('span');
    titleSpan.textContent = title;
    const arrow = document.createElement('span');
    arrow.textContent = expanded ? '▾' : '▸';
    head.appendChild(titleSpan);
    head.appendChild(arrow);
    head.addEventListener('click', () => {
      const closed = wrap.classList.toggle('is-closed');
      arrow.textContent = closed ? '▸' : '▾';
    });

    const body = document.createElement('div');
    body.className = 'tp-v-folder-body';
    wrap.appendChild(head);
    wrap.appendChild(body);
    this._bodyEl.appendChild(wrap);

    const api = new ContainerApi(body);
    this._refreshers.push(() => api.refresh());
    return api;
  }

  addBinding(target, key, opts = {}) {
    const row = document.createElement('div');
    row.className = 'tp-v-row';

    const label = document.createElement('span');
    label.className = 'tp-v-label';
    label.textContent = opts.label || key;
    label.title = opts.label || key;
    row.appendChild(label);

    const ctrl = document.createElement('div');
    ctrl.className = 'tp-v-ctrl';
    const listeners = [];

    const val = target[key];
    if (typeof val === 'boolean') {
      const cb = document.createElement('input');
      cb.type = 'checkbox';
      cb.checked = Boolean(val);
      cb.addEventListener('change', () => {
        target[key] = cb.checked;
        for (const fn of listeners) fn({ value: target[key] });
      });
      ctrl.appendChild(cb);
      this._refreshers.push(() => {
        cb.checked = Boolean(target[key]);
      });
    } else if (typeof val === 'number') {
      const min = opts.min ?? 0;
      const max = opts.max ?? 100;
      const step = opts.step ?? 1;
      const range = document.createElement('input');
      range.type = 'range';
      range.min = String(min);
      range.max = String(max);
      range.step = String(step);
      range.value = String(val);

      const readout = document.createElement('span');
      readout.className = 'tp-v-val';
      const fmt = (n) => (step < 0.01 ? n.toFixed(3) : step < 1 ? n.toFixed(2) : String(Math.round(n)));
      readout.textContent = fmt(val);

      range.addEventListener('input', () => {
        const next = Number(range.value);
        target[key] = next;
        readout.textContent = fmt(next);
        for (const fn of listeners) fn({ value: next });
      });
      ctrl.appendChild(range);
      ctrl.appendChild(readout);
      this._refreshers.push(() => {
        const cur = Number(target[key]);
        range.value = String(cur);
        readout.textContent = fmt(cur);
      });
    } else {
      const span = document.createElement('span');
      span.className = 'tp-v-val';
      span.style.width = 'auto';
      span.textContent = String(val ?? '');
      ctrl.appendChild(span);
      this._refreshers.push(() => {
        span.textContent = String(target[key] ?? '');
      });
    }

    row.appendChild(ctrl);
    this._bodyEl.appendChild(row);
    return {
      on(ev, fn) {
        if (ev === 'change') listeners.push(fn);
        return this;
      },
    };
  }

  addButton({ title = 'Action', id } = {}) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'tp-v-btn';
    if (id) btn.id = id;
    btn.textContent = title;
    const listeners = [];
    btn.addEventListener('click', () => {
      for (const fn of listeners) fn();
    });
    this._bodyEl.appendChild(btn);
    return {
      element: btn,
      on(ev, fn) {
        if (ev === 'click') listeners.push(fn);
        return this;
      },
    };
  }

  addTextarea(id, initialText = '') {
    const ta = document.createElement('textarea');
    ta.id = id;
    ta.className = 'tp-v-export';
    ta.readOnly = true;
    ta.value = initialText;
    this._bodyEl.appendChild(ta);
    return ta;
  }

  refresh() {
    for (const fn of this._refreshers) fn();
  }
}

export class Pane extends ContainerApi {
  constructor({ title = 'Tweakpane Debug', container } = {}) {
    injectStyles();
    const root = document.createElement('div');
    root.id = 'p3d-tweakpane';
    root.className = 'tp-v-root';
    root.setAttribute('role', 'region');
    root.setAttribute('aria-label', title);

    const header = document.createElement('div');
    header.className = 'tp-v-header';
    const tEl = document.createElement('span');
    tEl.textContent = title;
    const toggleEl = document.createElement('span');
    toggleEl.textContent = '▾';
    header.appendChild(tEl);
    header.appendChild(toggleEl);
    header.addEventListener('click', () => {
      const collapsed = root.classList.toggle('is-collapsed');
      toggleEl.textContent = collapsed ? '▸' : '▾';
    });

    const body = document.createElement('div');
    body.className = 'tp-v-body';
    root.appendChild(header);
    root.appendChild(body);
    (container || document.body).appendChild(root);

    super(body);
    this.element = root;
  }

  dispose() {
    this.element.remove();
  }
}
