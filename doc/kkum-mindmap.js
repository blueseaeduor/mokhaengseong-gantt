/* 꿈맵: 마인드맵 편집기 부품
   사용: const mm = KkumMap.mount(el, { map, onChange(map), readOnly, toast, onAction(name, node) })
         mm.getMap(), mm.setMap(m), mm.fit(), mm.selected(), mm.exportSVG(), mm.exportPNG(), mm.destroy()
   꿈맵 단독 앱, 꿈문서의 마인드맵 문서·마인드맵 블록이 같은 부품을 씁니다. */
(function (root) {
  'use strict';
  const MD = root.KkumMD;
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const uid = () => 'n' + Math.random().toString(36).slice(2, 10);
  const PALETTE = ['#e8590c', '#1c7ed6', '#2f9e44', '#ae3ec9', '#f08c00', '#0c8599', '#d6336c', '#5f3dc4'];
  const H_GAP = 44; const V_GAP = 10;

  function newMap(title) { return { version: 1, root: { id: uid(), text: title || '중심 주제', children: [] } }; }
  function clone(o) { return JSON.parse(JSON.stringify(o)); }
  function walk(n, fn, parent = null, depth = 0) { fn(n, parent, depth); (n.children || []).forEach((c) => walk(c, fn, n, depth + 1)); }

  function mount(host, opts = {}) {
    const st = {
      map: null, sel: null, editing: null, readOnly: !!opts.readOnly,
      view: { x: 0, y: 0, z: 1 }, pos: new Map(), undo: [], redo: [], dragging: null,
    };
    const el = document.createElement('div'); el.className = 'km'; el.tabIndex = 0;
    el.innerHTML = `<div class="km-bar">
        <button type="button" data-a="child" title="하위 가지 (Tab)">＋ 하위</button>
        <button type="button" data-a="sibling" title="같은 줄 가지 (Enter)">＋ 같은 줄</button>
        <button type="button" data-a="edit" title="글 고치기 (F2·두 번 누르기)">고치기</button>
        <button type="button" data-a="del" title="지우기 (Delete)">지우기</button>
        <button type="button" data-a="fold" title="접기·펼치기 (Space)">접기</button>
        <span class="km-sep"></span>
        ${PALETTE.map((c) => `<button type="button" class="km-color" data-color="${c}" style="--c:${c}" title="가지 색"></button>`).join('')}
        <span class="km-sep"></span>
        <button type="button" data-a="note" title="메모·링크·날짜">메모</button>
        <button type="button" data-a="undo" title="되돌리기 (Ctrl+Z)">↶</button>
        <button type="button" data-a="redo" title="다시 하기 (Ctrl+Y)">↷</button>
        <span class="km-sep"></span>
        <button type="button" data-a="zout" title="축소">－</button><button type="button" data-a="fit" title="한눈에 보기">맞춤</button><button type="button" data-a="zin" title="확대">＋</button>
        <span class="km-extra"></span>
      </div>
      <div class="km-stage"><svg class="km-lines"></svg><div class="km-world"></div></div>
      <div class="km-panel" hidden></div>`;
    host.innerHTML = ''; host.appendChild(el);
    const stage = el.querySelector('.km-stage'); const world = el.querySelector('.km-world'); const svg = el.querySelector('.km-lines');
    const panel = el.querySelector('.km-panel');
    if (st.readOnly) el.querySelector('.km-bar').hidden = true;
    if (opts.extraButtons) el.querySelector('.km-extra').innerHTML = opts.extraButtons.map((b) => `<button type="button" data-x="${esc(b.id)}" title="${esc(b.title || '')}">${esc(b.label)}</button>`).join('');

    let changeTimer = null;
    const changed = (pushUndo = true) => {
      if (pushUndo) { st.undo.push(st.lastSnap); if (st.undo.length > 80) st.undo.shift(); st.redo = []; }
      st.lastSnap = JSON.stringify(st.map);
      clearTimeout(changeTimer); changeTimer = setTimeout(() => { if (opts.onChange) opts.onChange(getMap()); }, 400);
    };
    const snapBefore = () => { /* 바꾸기 전 상태는 st.lastSnap */ };
    function find(id, n = st.map.root, parent = null) {
      if (n.id === id) return { node: n, parent };
      for (const c of n.children || []) { const r = find(id, c, n); if (r) return r; }
      return null;
    }
    const isRoot = (id) => st.map.root.id === id;

    /* ---------- 배치 ---------- */
    function branchColor(node, parent, rootChildColor) { return node.color || rootChildColor; }
    function render() {
      const rootNode = st.map.root;
      // 1) 보이는 가지를 그려서 크기 재기
      const seen = new Set();
      const have = new Map(); world.querySelectorAll('.km-node').forEach((d) => have.set(d.dataset.id, d));
      const ensure = (n, depth, color) => {
        seen.add(n.id);
        let d = have.get(n.id);
        if (!d) { d = document.createElement('div'); d.dataset.id = n.id; world.appendChild(d); have.set(n.id, d); }
        d.className = `km-node d${Math.min(depth, 3)}${st.sel === n.id ? ' sel' : ''}${n.collapsed && n.children && n.children.length ? ' folded' : ''}${n.bold ? ' bold' : ''}`;
        d.style.setProperty('--bc', color || '#1c7ed6');
        if (st.editing !== n.id) {
          const badges = [];
          if (n.note) badges.push('<span class="km-b" title="메모">✎</span>');
          if (n.link) badges.push(`<a class="km-b" href="${esc(n.link)}" target="_blank" rel="noopener" title="${esc(n.link)}">↗</a>`);
          if (n.start) badges.push(`<span class="km-date">${esc(n.start.slice(5).replace('-', '/'))}${n.end && n.end !== n.start ? '~' + esc(n.end.slice(5).replace('-', '/')) : ''}</span>`);
          if (n.dreamId) badges.push('<span class="km-b" title="목행성 꿈일과 연결됨">◐</span>');
          if (n.collapsed && n.children && n.children.length) badges.push(`<span class="km-more">+${countAll(n) - 1}</span>`);
          d.innerHTML = `<span class="km-t">${esc(n.text || ' ')}</span>${badges.join('')}`;
        }
        if (!n.collapsed) (n.children || []).forEach((c, i) => ensure(c, depth + 1, depth === 0 ? (c.color || PALETTE[i % PALETTE.length]) : (c.color || color)));
      };
      ensure(rootNode, 0, '#186254');
      have.forEach((d, id) => { if (!seen.has(id)) { d.remove(); have.delete(id); } });
      const size = new Map();
      have.forEach((d, id) => size.set(id, { w: d.offsetWidth, h: d.offsetHeight }));
      // 2) 좌우로 나누고 자리 계산
      st.pos.clear();
      const sz = (n) => size.get(n.id) || { w: 80, h: 30 };
      const kids = (n) => (n.collapsed ? [] : n.children || []);
      const blockH = new Map();
      const measure = (n) => { const ch = kids(n); let h = 0; ch.forEach((c) => { h += measure(c) + V_GAP; }); if (ch.length) h -= V_GAP; const v = Math.max(sz(n).h, h); blockH.set(n.id, v); return v; };
      const place = (n, cx, cy, dir) => {
        st.pos.set(n.id, { cx, cy, w: sz(n).w, h: sz(n).h, dir });
        const ch = kids(n); if (!ch.length) return;
        let total = 0; ch.forEach((c) => { total += blockH.get(c.id) + V_GAP; }); total -= V_GAP;
        let y = cy - total / 2;
        for (const c of ch) {
          const bh = blockH.get(c.id); const w = sz(c).w;
          const x = dir > 0 ? cx + sz(n).w / 2 + H_GAP + w / 2 : cx - sz(n).w / 2 - H_GAP - w / 2;
          place(c, x, y + bh / 2, dir); y += bh + V_GAP;
        }
      };
      const rc = kids(rootNode);
      const right = []; const left = [];
      rc.forEach((c, i) => { const side = c.side || (i % 2 === 0 ? 'right' : 'left'); (side === 'left' ? left : right).push(c); });
      if (!left.length && right.length > 3) { /* 처음에는 오른쪽부터 채우고, 많아지면 왼쪽으로 */ }
      rc.forEach(measure);
      st.pos.set(rootNode.id, { cx: 0, cy: 0, w: sz(rootNode).w, h: sz(rootNode).h, dir: 0 });
      const side = (arr, dir) => {
        let total = 0; arr.forEach((c) => { total += blockH.get(c.id) + V_GAP * 2; }); total -= V_GAP * 2;
        let y = -total / 2;
        for (const c of arr) {
          const bh = blockH.get(c.id); const w = sz(c).w;
          const x = dir > 0 ? sz(rootNode).w / 2 + H_GAP * 1.4 + w / 2 : -sz(rootNode).w / 2 - H_GAP * 1.4 - w / 2;
          place(c, x, y + bh / 2, dir); y += bh + V_GAP * 2;
        }
      };
      side(right, 1); side(left, -1);
      // 3) 자리 놓기 + 선 그리기
      let minX = Infinity; let minY = Infinity; let maxX = -Infinity; let maxY = -Infinity;
      st.pos.forEach((p, id) => {
        const d = have.get(id); if (!d) return;
        d.style.left = `${p.cx - p.w / 2}px`; d.style.top = `${p.cy - p.h / 2}px`;
        minX = Math.min(minX, p.cx - p.w / 2); maxX = Math.max(maxX, p.cx + p.w / 2); minY = Math.min(minY, p.cy - p.h / 2); maxY = Math.max(maxY, p.cy + p.h / 2);
      });
      st.bounds = { minX, minY, maxX, maxY };
      let paths = '';
      const drawLines = (n, depth, color) => {
        const p = st.pos.get(n.id); if (!p) return;
        kids(n).forEach((c, i) => {
          const q = st.pos.get(c.id); if (!q) return;
          const col = depth === 0 ? (c.color || PALETTE[i % PALETTE.length]) : (c.color || color);
          const x1 = q.dir > 0 ? p.cx + p.w / 2 : p.cx - p.w / 2; const y1 = p.cy + (depth >= 1 ? p.h / 2 - 1 : 0);
          const x2 = q.dir > 0 ? q.cx - q.w / 2 : q.cx + q.w / 2; const y2 = q.cy + (depth + 1 >= 2 ? q.h / 2 - 1 : 0);
          const mx = (x1 + x2) / 2;
          paths += `<path d="M${x1} ${y1} C${mx} ${y1}, ${mx} ${y2}, ${x2} ${y2}" stroke="${col}" stroke-width="${depth === 0 ? 3 : 2}" fill="none" stroke-linecap="round"/>`;
          if (depth + 1 >= 2) { const x3 = q.dir > 0 ? q.cx + q.w / 2 : q.cx - q.w / 2; paths += `<path d="M${x2} ${y2} L${x3} ${y2}" stroke="${col}" stroke-width="2" fill="none"/>`; }
          drawLines(c, depth + 1, col);
        });
      };
      drawLines(rootNode, 0, '#186254');
      svg.innerHTML = paths;
      applyView();
    }
    function countAll(n) { let k = 1; (n.children || []).forEach((c) => { k += countAll(c); }); return k; }
    function applyView() {
      const t = `translate(${st.view.x}px,${st.view.y}px) scale(${st.view.z})`;
      world.style.transform = t; svg.style.transform = t;
    }
    // whole=true([맞춤] 단추): 아무리 커도 전체를 한 화면에. 처음 열 때는 글씨가 읽히는 크기 아래로 줄이지 않고 중심 주제를 가운데에.
    function fit(whole) {
      const b = st.bounds; if (!b) return;
      const r = stage.getBoundingClientRect(); const pad = 40;
      const narrow = r.width < 640;
      const want = Math.min((r.width - pad * 2) / Math.max(1, b.maxX - b.minX), (r.height - pad * 2) / Math.max(1, b.maxY - b.minY));
      const floor = whole === true ? 0.12 : narrow ? 0.62 : 0.6;
      const z = Math.min(1.2, Math.max(floor, want));
      st.view.z = z;
      if (want < floor) { const rp = st.pos.get(st.map.root.id) || { cx: 0, cy: 0 }; st.view.x = r.width / 2 - rp.cx * z; st.view.y = r.height / 2 - rp.cy * z; }
      else { st.view.x = r.width / 2 - ((b.minX + b.maxX) / 2) * z; st.view.y = r.height / 2 - ((b.minY + b.maxY) / 2) * z; }
      applyView();
    }
    function center(id) {
      const p = st.pos.get(id); if (!p) return; const r = stage.getBoundingClientRect();
      const sx = p.cx * st.view.z + st.view.x; const sy = p.cy * st.view.z + st.view.y;
      if (sx < 60 || sx > r.width - 60 || sy < 40 || sy > r.height - 40) { st.view.x = r.width / 2 - p.cx * st.view.z; st.view.y = r.height / 2 - p.cy * st.view.z; applyView(); }
    }
    function select(id) {
      st.sel = id;
      world.querySelectorAll('.km-node.sel').forEach((d) => d.classList.remove('sel'));
      const d = id && world.querySelector(`[data-id="${id}"]`); if (d) d.classList.add('sel');
      if (id) center(id);
      if (!panel.hidden && id) openPanel(); else if (!id) panel.hidden = true;
      if (opts.onSelect) opts.onSelect(id ? find(id).node : null);
    }

    /* ---------- 고치기 ---------- */
    function startEdit(id, selectAll = true) {
      if (st.readOnly) return;
      const d = world.querySelector(`[data-id="${id}"]`); if (!d) return;
      const f = find(id); st.editing = id;
      d.innerHTML = `<span class="km-t" contenteditable="true" spellcheck="false">${esc(f.node.text)}</span>`;
      const t = d.querySelector('.km-t'); t.focus();
      const r = document.createRange(); r.selectNodeContents(t); if (!selectAll) r.collapse(false);
      const s = window.getSelection(); s.removeAllRanges(); s.addRange(r);
      const done = (save) => {
        if (st.editing !== id) return;
        st.editing = null;
        // Shift+Enter로 넣은 줄바꿈은 살립니다.
        const v = (t.innerText || t.textContent).replace(/\u00a0/g, ' ').split('\n').map((l) => l.replace(/\s+/g, ' ').trim()).filter(Boolean).join('\n');
        if (save && v !== f.node.text) { f.node.text = v || '새 가지'; changed(); }
        render(); el.focus({ preventScroll: true });
      };
      t.addEventListener('keydown', (e) => {
        e.stopPropagation();
        if (e.isComposing) return;
        if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); done(true); }
        else if (e.key === 'Escape') { e.preventDefault(); done(false); }
        else if (e.key === 'Tab') { e.preventDefault(); done(true); addChild(); }
      });
      t.addEventListener('blur', () => done(true));
      t.addEventListener('input', () => { /* 글이 바뀌면 크기가 바뀌므로 다시 배치 */ const keep = st.editing; st.editing = keep; });
    }
    function addChild(text) {
      if (st.readOnly) return; const f = find(st.sel || st.map.root.id); if (!f) return;
      const n = { id: uid(), text: text || '새 가지', children: [] };
      if (isRoot(f.node.id)) { const r = f.node.children.filter((c) => (c.side || 'right') === 'right').length; const l = f.node.children.length - r; n.side = l < r ? 'left' : 'right'; }
      f.node.collapsed = false; f.node.children.push(n); changed(); render(); select(n.id); startEdit(n.id);
    }
    function addSibling() {
      if (st.readOnly) return; if (!st.sel || isRoot(st.sel)) return addChild();
      const f = find(st.sel); const i = f.parent.children.indexOf(f.node);
      const n = { id: uid(), text: '새 가지', children: [] }; if (f.node.side) n.side = f.node.side;
      f.parent.children.splice(i + 1, 0, n); changed(); render(); select(n.id); startEdit(n.id);
    }
    function removeSel() {
      if (st.readOnly || !st.sel || isRoot(st.sel)) return;
      const f = find(st.sel); const i = f.parent.children.indexOf(f.node);
      f.parent.children.splice(i, 1); changed(); render();
      select((f.parent.children[i] || f.parent.children[i - 1] || f.parent).id);
    }
    function toggleFold(id = st.sel) { const f = id && find(id); if (!f || !f.node.children.length) return; f.node.collapsed = !f.node.collapsed; changed(); render(); select(id); }
    function setColor(c) { const f = st.sel && find(st.sel); if (!f || isRoot(f.node.id)) return; f.node.color = c; changed(); render(); }
    function moveSibling(delta) {
      const f = st.sel && find(st.sel); if (!f || !f.parent) return;
      const arr = f.parent.children; const i = arr.indexOf(f.node); const j = i + delta; if (j < 0 || j >= arr.length) return;
      arr.splice(i, 1); arr.splice(j, 0, f.node); changed(); render(); select(f.node.id);
    }
    function doUndo() { if (!st.undo.length) return; st.redo.push(JSON.stringify(st.map)); st.map = JSON.parse(st.undo.pop()); st.lastSnap = JSON.stringify(st.map); render(); if (opts.onChange) opts.onChange(getMap()); }
    function doRedo() { if (!st.redo.length) return; st.undo.push(JSON.stringify(st.map)); st.map = JSON.parse(st.redo.pop()); st.lastSnap = JSON.stringify(st.map); render(); if (opts.onChange) opts.onChange(getMap()); }

    function navigate(key) {
      const id = st.sel || st.map.root.id; const p = st.pos.get(id); if (!p) return select(st.map.root.id);
      const f = find(id);
      if (key === 'ArrowLeft' || key === 'ArrowRight') {
        const dir = key === 'ArrowRight' ? 1 : -1;
        if (isRoot(id)) { const kids = f.node.children.filter((c) => st.pos.get(c.id) && st.pos.get(c.id).dir === dir); if (kids[0]) select(kids[0].id); return; }
        if (p.dir === dir) { if (f.node.collapsed) toggleFold(id); const k = (f.node.children || [])[0]; if (k) select(k.id); } else if (f.parent) select(f.parent.id);
        return;
      }
      // 위·아래: 화면에서 가까운 가지
      let best = null; let bd = Infinity;
      st.pos.forEach((q, qid) => {
        if (qid === id) return; const dy = q.cy - p.cy; if (key === 'ArrowUp' ? dy >= -2 : dy <= 2) return;
        const dist = Math.abs(dy) + Math.abs(q.cx - p.cx) * 0.6; if (dist < bd) { bd = dist; best = qid; }
      });
      if (best) select(best);
    }

    /* ---------- 메모·링크·날짜 ---------- */
    function openPanel() {
      const f = st.sel && find(st.sel); if (!f) { panel.hidden = true; return; }
      const n = f.node;
      panel.innerHTML = `<div class="km-ph"><b>${esc(n.text)}</b><button type="button" data-p="close" title="닫기">×</button></div>
        <label>메모</label><textarea data-f="note" rows="4" ${st.readOnly ? 'disabled' : ''}>${esc(n.note || '')}</textarea>
        <label>링크</label><input data-f="link" placeholder="https://" value="${esc(n.link || '')}" ${st.readOnly ? 'disabled' : ''}>
        <div class="km-dates"><div><label>시작</label><input type="date" data-f="start" value="${esc(n.start || '')}" ${st.readOnly ? 'disabled' : ''}></div><div><label>끝</label><input type="date" data-f="end" value="${esc(n.end || '')}" ${st.readOnly ? 'disabled' : ''}></div></div>
        ${n.dreamId ? '<div class="km-pm">◐ 목행성 꿈일과 연결되어 있습니다.</div>' : ''}`;
      panel.hidden = false;
      panel.querySelector('[data-p="close"]').onclick = () => { panel.hidden = true; };
      panel.querySelectorAll('[data-f]').forEach((inp) => {
        inp.addEventListener('keydown', (e) => e.stopPropagation());
        inp.addEventListener('change', () => {
          const k = inp.dataset.f; const v = inp.value.trim();
          if (k === 'link' && v && !/^https?:\/\//.test(v)) { (opts.toast || alert)('링크는 http:// 또는 https://로 시작해야 합니다.'); return; }
          if (v) n[k] = v; else delete n[k];
          if (k === 'start' && n.end && n.start && n.end < n.start) n.end = n.start;
          changed(); render();
        });
      });
    }

    /* ---------- 마우스·터치 ---------- */
    const pointers = new Map(); let pan = null; let pinch = null; let lastTap = { id: null, t: 0 };
    stage.addEventListener('pointerdown', (e) => {
      if (e.target.closest('[contenteditable="true"]') || e.target.closest('a')) return;
      el.focus({ preventScroll: true });
      pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      stage.setPointerCapture(e.pointerId);
      if (pointers.size === 2) {
        const [a, b] = [...pointers.values()];
        pinch = { d: Math.hypot(a.x - b.x, a.y - b.y), z: st.view.z, x: st.view.x, y: st.view.y, cx: (a.x + b.x) / 2, cy: (a.y + b.y) / 2 };
        pan = null; st.dragging = null; return;
      }
      const nd = e.target.closest('.km-node');
      if (nd) {
        const id = nd.dataset.id;
        const now = Date.now();
        if (lastTap.id === id && now - lastTap.t < 380) { lastTap = { id: null, t: 0 }; select(id); startEdit(id); return; }
        lastTap = { id, t: now };
        select(id);
        if (!st.readOnly && !isRoot(id)) st.dragging = { id, sx: e.clientX, sy: e.clientY, moved: false, ghost: null };
        return;
      }
      pan = { sx: e.clientX, sy: e.clientY, x: st.view.x, y: st.view.y };
    });
    stage.addEventListener('pointermove', (e) => {
      if (pointers.has(e.pointerId)) pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (pinch && pointers.size === 2) {
        const [a, b] = [...pointers.values()]; const d = Math.hypot(a.x - b.x, a.y - b.y);
        const z = Math.min(2.5, Math.max(0.25, pinch.z * d / pinch.d)); const r = stage.getBoundingClientRect();
        const cx = pinch.cx - r.left; const cy = pinch.cy - r.top;
        st.view.z = z; st.view.x = cx - (cx - pinch.x) * (z / pinch.z); st.view.y = cy - (cy - pinch.y) * (z / pinch.z); applyView(); return;
      }
      if (pan) { st.view.x = pan.x + e.clientX - pan.sx; st.view.y = pan.y + e.clientY - pan.sy; applyView(); return; }
      const dg = st.dragging; if (!dg) return;
      if (!dg.moved && Math.hypot(e.clientX - dg.sx, e.clientY - dg.sy) < 6) return;
      if (!dg.moved) { dg.moved = true; const src = world.querySelector(`[data-id="${dg.id}"]`); dg.ghost = src.cloneNode(true); dg.ghost.classList.add('km-ghost'); el.appendChild(dg.ghost); src.classList.add('km-dragsrc'); }
      const r = el.getBoundingClientRect(); dg.ghost.style.left = `${e.clientX - r.left + 8}px`; dg.ghost.style.top = `${e.clientY - r.top + 8}px`;
      world.querySelectorAll('.km-drop').forEach((x) => x.classList.remove('km-drop'));
      const under = document.elementsFromPoint(e.clientX, e.clientY).find((x) => x.classList && x.classList.contains('km-node') && !x.classList.contains('km-ghost'));
      dg.target = null;
      if (under && under.dataset.id !== dg.id && !isDescendant(dg.id, under.dataset.id)) { under.classList.add('km-drop'); dg.target = under.dataset.id; }
    });
    const endPtr = (e) => {
      pointers.delete(e.pointerId);
      if (pointers.size < 2) pinch = null;
      if (pan) { pan = null; return; }
      const dg = st.dragging; st.dragging = null;
      if (!dg || !dg.moved) return;
      dg.ghost && dg.ghost.remove();
      world.querySelectorAll('.km-drop,.km-dragsrc').forEach((x) => x.classList.remove('km-drop', 'km-dragsrc'));
      if (dg.target) {
        const f = find(dg.id); const t = find(dg.target);
        f.parent.children.splice(f.parent.children.indexOf(f.node), 1);
        if (isRoot(t.node.id)) { const p = st.pos.get(dg.target); const r = stage.getBoundingClientRect(); const wx = (e.clientX - r.left - st.view.x) / st.view.z; f.node.side = wx < p.cx ? 'left' : 'right'; } else delete f.node.side;
        t.node.collapsed = false; t.node.children.push(f.node); changed(); render(); select(f.node.id);
      }
    };
    stage.addEventListener('pointerup', endPtr); stage.addEventListener('pointercancel', endPtr);
    function isDescendant(ancestorId, id) { const a = find(ancestorId); let hit = false; if (a) walk(a.node, (n) => { if (n.id === id) hit = true; }); return hit; }
    stage.addEventListener('wheel', (e) => {
      e.preventDefault();
      if (e.ctrlKey || e.metaKey) {
        const r = stage.getBoundingClientRect(); const cx = e.clientX - r.left; const cy = e.clientY - r.top;
        const z0 = st.view.z; const z = Math.min(2.5, Math.max(0.25, z0 * (e.deltaY < 0 ? 1.1 : 0.9)));
        st.view.x = cx - (cx - st.view.x) * (z / z0); st.view.y = cy - (cy - st.view.y) * (z / z0); st.view.z = z;
      } else { st.view.x -= e.deltaX; st.view.y -= e.deltaY; }
      applyView();
    }, { passive: false });

    /* ---------- 자판 ---------- */
    el.addEventListener('keydown', (e) => {
      if (st.editing || e.target.closest('.km-panel') || e.isComposing) return;
      const k = e.key; const mod = e.ctrlKey || e.metaKey;
      if (mod && (k === 'z' || k === 'Z')) { e.preventDefault(); if (e.shiftKey) doRedo(); else doUndo(); return; }
      if (mod && (k === 'y' || k === 'Y')) { e.preventDefault(); doRedo(); return; }
      if (st.readOnly) { if (k.startsWith('Arrow')) { e.preventDefault(); navigate(k); } return; }
      if (k === 'Tab') { e.preventDefault(); addChild(); return; }
      if (k === 'Enter') { e.preventDefault(); if (e.shiftKey) addChild(); else addSibling(); return; }
      if (k === 'F2') { e.preventDefault(); if (st.sel) startEdit(st.sel, false); return; }
      if (k === 'Delete' || k === 'Backspace') { e.preventDefault(); removeSel(); return; }
      if (k === ' ') { e.preventDefault(); toggleFold(); return; }
      if (e.altKey && (k === 'ArrowUp' || k === 'ArrowDown')) { e.preventDefault(); moveSibling(k === 'ArrowUp' ? -1 : 1); return; }
      if (k.startsWith('Arrow')) { e.preventDefault(); navigate(k); return; }
      if (((k.length === 1 && !mod && !e.altKey) || k === 'Process' || e.keyCode === 229) && st.sel) { startEdit(st.sel); }   // 바로 글자를 치면(한글 포함) 고치기
    });

    /* ---------- 도구 줄 ---------- */
    el.querySelector('.km-bar').addEventListener('mousedown', (e) => { if (e.target.closest('button')) e.preventDefault(); });
    el.querySelector('.km-bar').addEventListener('click', (e) => {
      const b = e.target.closest('button'); if (!b) return;
      if (b.dataset.color) return setColor(b.dataset.color);
      if (b.dataset.x) { if (opts.onAction) opts.onAction(b.dataset.x, st.sel ? find(st.sel).node : null, api); return; }
      const a = b.dataset.a;
      if (a === 'child') addChild(); else if (a === 'sibling') addSibling(); else if (a === 'edit') { if (st.sel) startEdit(st.sel, false); }
      else if (a === 'del') removeSel(); else if (a === 'fold') toggleFold(); else if (a === 'note') { if (!st.sel) select(st.map.root.id); openPanel(); }
      else if (a === 'undo') doUndo(); else if (a === 'redo') doRedo();
      else if (a === 'fit') fit(true);
      else if (a === 'zin' || a === 'zout') { const r = stage.getBoundingClientRect(); const cx = r.width / 2; const cy = r.height / 2; const z0 = st.view.z; const z = Math.min(2.5, Math.max(0.25, z0 * (a === 'zin' ? 1.2 : 0.83))); st.view.x = cx - (cx - st.view.x) * (z / z0); st.view.y = cy - (cy - st.view.y) * (z / z0); st.view.z = z; applyView(); }
    });

    /* ---------- 내보내기 ---------- */
    function exportSVG() {
      const b = st.bounds; const pad = 30; const W = Math.ceil(b.maxX - b.minX + pad * 2); const H = Math.ceil(b.maxY - b.minY + pad * 2);
      const ox = -b.minX + pad; const oy = -b.minY + pad;
      let out = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" font-family="Pretendard, 'Malgun Gothic', sans-serif"><rect width="100%" height="100%" fill="#ffffff"/><g transform="translate(${ox},${oy})">${svg.innerHTML}`;
      world.querySelectorAll('.km-node').forEach((d) => {
        const p = st.pos.get(d.dataset.id); if (!p) return; const f = find(d.dataset.id); const cs = getComputedStyle(d);
        const x = p.cx - p.w / 2; const y = p.cy - p.h / 2;
        const fs = parseFloat(cs.fontSize); const lh = fs * 1.35; const lines = String(f.node.text || '').split('\n');
        const bg = cs.backgroundColor; const bc = cs.borderTopColor; const bw = parseFloat(cs.borderTopWidth) || 0;
        if (bg && bg !== 'rgba(0, 0, 0, 0)' && bg !== 'transparent') out += `<rect x="${x}" y="${y}" width="${p.w}" height="${p.h}" rx="${parseFloat(cs.borderTopLeftRadius) || 0}" fill="${bg}" ${bw ? `stroke="${bc}" stroke-width="${bw}"` : ''}/>`;
        const y0 = p.cy - ((lines.length - 1) * lh) / 2 + fs * 0.35 - (d.classList.contains('d2') || d.classList.contains('d3') ? 2 : 0);
        out += `<text x="${p.cx}" y="${y0}" text-anchor="middle" font-size="${cs.fontSize}" font-weight="${cs.fontWeight}" fill="${cs.color}">${lines.map((l, i) => `<tspan x="${p.cx}" dy="${i ? lh : 0}">${esc(l)}</tspan>`).join('')}</text>`;
      });
      return out + '</g></svg>';
    }
    function exportPNG(scale = 2) {
      return new Promise((resolve, reject) => {
        const s = exportSVG(); const img = new Image();
        img.onload = () => { const c = document.createElement('canvas'); c.width = img.width * scale; c.height = img.height * scale; const g = c.getContext('2d'); g.scale(scale, scale); g.drawImage(img, 0, 0); c.toBlob((bl) => (bl ? resolve(bl) : reject(new Error('그림을 만들지 못했습니다.'))), 'image/png'); };
        img.onerror = () => reject(new Error('그림을 만들지 못했습니다.'));
        img.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(s);
      });
    }

    function getMap() { const m = clone(st.map); m.view = { ...st.view }; return m; }
    function setMap(m, opt = {}) {
      st.map = m && m.root ? clone(m) : newMap();
      walk(st.map.root, (n) => { if (!n.id) n.id = uid(); if (!Array.isArray(n.children)) n.children = []; });
      delete st.map.view;
      st.lastSnap = JSON.stringify(st.map); if (!opt.keepUndo) { st.undo = []; st.redo = []; }
      render();
      if (m && m.view && !opt.fit) { st.view = { ...m.view }; applyView(); } else requestAnimationFrame(fit);
      if (!st.sel || !find(st.sel)) select(st.map.root.id);
    }
    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(() => applyView()) : null; if (ro) ro.observe(stage);
    const api = {
      getMap, setMap, fit, exportSVG, exportPNG, render,
      selected: () => (st.sel ? find(st.sel).node : null),
      update(fn) { fn(st.map); changed(); render(); },
      focus: () => el.focus({ preventScroll: true }),
      destroy() { if (ro) ro.disconnect(); host.innerHTML = ''; },
    };
    setMap(opts.map, { fit: true });
    return api;
  }

  root.KkumMap = { mount, newMap, PALETTE };
}(typeof self !== 'undefined' ? self : this));
