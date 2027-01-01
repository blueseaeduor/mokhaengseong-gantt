/* 꿈문서 편집기 부품 (블록 + 자유 캔버스)
   사용: const ed = KkumEditor.mount(el, { content, onChange(content), readOnly })
         ed.getContent(), ed.setContent(c), ed.focus(), ed.insertMarkdown(md), ed.destroy()
   단독 꿈문서 앱과 드림퀘스트온이 같은 부품을 씁니다. */
(function (root) {
  'use strict';
  const MD = root.KkumMD;
  const uid = () => 'b' + Math.random().toString(36).slice(2, 10);
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const TEXT_TYPES = ['p', 'h1', 'h2', 'h3', 'ul', 'ol', 'todo', 'quote', 'code'];
  const LIST_TYPES = ['ul', 'ol', 'todo'];
  const TYPE_MENU = [
    { type: 'p', label: '글', hint: '일반 글', key: 'text gul' },
    { type: 'h1', label: '큰 제목', hint: '#', key: 'h1 heading jemok' },
    { type: 'h2', label: '중간 제목', hint: '##', key: 'h2 heading jemok' },
    { type: 'h3', label: '작은 제목', hint: '###', key: 'h3 heading jemok' },
    { type: 'ul', label: '글머리 목록', hint: '-', key: 'list bullet mokrok' },
    { type: 'ol', label: '번호 목록', hint: '1.', key: 'number list beonho' },
    { type: 'todo', label: '할 일', hint: '[]', key: 'todo check hal il' },
    { type: 'quote', label: '인용', hint: '>', key: 'quote inyong' },
    { type: 'code', label: '코드', hint: '```', key: 'code' },
    { type: 'divider', label: '구분선', hint: '---', key: 'divider line gubun' },
    { type: 'image', label: '그림', hint: '사진 넣기', key: 'image picture geurim sajin' },
    { type: 'canvas', label: '자유 캔버스', hint: '글·메모·도형·펜을 자유롭게', key: 'canvas board kaenbeoseu pen' },
    { type: 'mindmap', label: '마인드맵', hint: '가지를 뻗어 생각 정리', key: 'mindmap mind map maindeumaep map gaji' },
  ];
  const COLORS = ['#1f2a37', '#d64545', '#e8912d', '#2f9e44', '#1c7ed6', '#7048e8'];
  const NOTE_COLORS = ['#fff3bf', '#ffe3e3', '#d3f9d8', '#d0ebff', '#e5dbff', '#f1f3f5'];

  /* ---------- 그림 줄이기 ---------- */
  function fileToDataUrl(file, max = 1600) {
    return new Promise((resolve, reject) => {
      const fr = new FileReader();
      fr.onerror = () => reject(new Error('그림을 읽지 못했습니다.'));
      fr.onload = () => {
        const img = new Image();
        img.onload = () => {
          const k = Math.min(1, max / Math.max(img.width, img.height));
          const c = document.createElement('canvas'); c.width = Math.round(img.width * k); c.height = Math.round(img.height * k);
          const g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); g.drawImage(img, 0, 0, c.width, c.height);
          resolve({ src: c.toDataURL('image/jpeg', 0.82), w: c.width, h: c.height });
        };
        img.onerror = () => reject(new Error('그림 형식을 열지 못했습니다.'));
        img.src = fr.result;
      };
      fr.readAsDataURL(file);
    });
  }
  function pickImage() {
    return new Promise((resolve) => {
      const inp = document.createElement('input'); inp.type = 'file'; inp.accept = 'image/*';
      inp.onchange = () => resolve(inp.files && inp.files[0] ? inp.files[0] : null);
      inp.click();
    });
  }

  /* ---------- 캐럿 도우미 ---------- */
  function caretOffset(el) {
    const sel = window.getSelection(); if (!sel.rangeCount) return 0;
    const r = sel.getRangeAt(0); if (!el.contains(r.startContainer)) return 0;
    const pre = r.cloneRange(); pre.selectNodeContents(el); pre.setEnd(r.startContainer, r.startOffset);
    return pre.toString().length;
  }
  function atStart(el) { const s = window.getSelection(); return s.isCollapsed && caretOffset(el) === 0; }
  function atEnd(el) { const s = window.getSelection(); return s.isCollapsed && caretOffset(el) >= el.textContent.length; }
  function placeCaret(el, where) {
    el.focus();
    const r = document.createRange(); const s = window.getSelection();
    if (where === 'start') { r.setStart(el, 0); r.collapse(true); }
    else if (typeof where === 'number') {
      let left = where; let node = null; let off = 0;
      const walk = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
      while (walk.nextNode()) { const n = walk.currentNode; if (left <= n.length) { node = n; off = left; break; } left -= n.length; }
      if (node) { r.setStart(node, off); r.collapse(true); } else { r.selectNodeContents(el); r.collapse(false); }
    } else { r.selectNodeContents(el); r.collapse(false); }
    s.removeAllRanges(); s.addRange(r);
  }
  // 캐럿 뒤쪽 내용을 잘라 html로 돌려줌
  function splitAtCaret(el) {
    const sel = window.getSelection(); if (!sel.rangeCount) return '';
    const r = sel.getRangeAt(0); r.deleteContents();
    const tail = document.createRange(); tail.setStart(r.startContainer, r.startOffset);
    tail.setEnd(el, el.childNodes.length);
    const frag = tail.extractContents(); const box = document.createElement('div'); box.appendChild(frag);
    return box.innerHTML;
  }

  /* ================= 마인드맵 블록 ================= */
  function MindBlock(block, ctx) {
    const el = document.createElement('div'); el.className = 'kc kmb'; el.contentEditable = 'false';
    if (!block.map) block.map = root.KkumMap ? root.KkumMap.newMap('중심 주제') : { version: 1, root: { id: uid(), text: '중심 주제', children: [] } };
    if (!block.h) block.h = 440;
    el.innerHTML = '<div class="kmb-box"></div><div class="kc-grip" title="높이 조절"></div>';
    const box = el.querySelector('.kmb-box'); box.style.height = block.h + 'px';
    if (!root.KkumMap) { box.textContent = '마인드맵 부품을 불러오지 못했습니다.'; return el; }
    let mm = null;
    const start = () => {
      if (mm) return;
      mm = root.KkumMap.mount(box, {
        map: block.map, readOnly: ctx.readOnly, toast: ctx.toast,
        extraButtons: [{ id: 'md', label: '개요로 넣기', title: '이 마인드맵을 아래에 목록 글로 넣기' }],
        onAction: (id) => { if (id === 'md' && ctx.insertMarkdown) ctx.insertMarkdown(block.id, MD.mapToOutline(mm.getMap()).replace(/^# .*\n?/, '')); },
        onChange: (m) => { delete m.view; block.map = m; ctx.changed(); },
      });
    };
    // 화면에 붙은 뒤에 크기를 잴 수 있으므로 다음 차례에 띄웁니다.
    requestAnimationFrame(() => requestAnimationFrame(start));
    el.addEventListener('keydown', (e) => e.stopPropagation());
    el.addEventListener('paste', (e) => e.stopPropagation());
    const grip = el.querySelector('.kc-grip');
    grip.addEventListener('pointerdown', (e) => {
      if (ctx.readOnly) return; grip.setPointerCapture(e.pointerId); const sy = e.clientY; const h0 = block.h;
      const mv = (ev) => { block.h = Math.max(240, Math.min(1600, h0 + ev.clientY - sy)); box.style.height = block.h + 'px'; };
      const up = () => { grip.removeEventListener('pointermove', mv); grip.removeEventListener('pointerup', up); ctx.changed(); };
      grip.addEventListener('pointermove', mv); grip.addEventListener('pointerup', up);
    });
    return el;
  }

  /* ================= 자유 캔버스 ================= */
  function Canvas(block, ctx) {
    const data = block.canvas = Object.assign({ h: 420, view: { x: 0, y: 0, z: 1 }, items: [] }, block.canvas || {});
    data.view = Object.assign({ x: 0, y: 0, z: 1 }, data.view || {});
    const st = { tool: 'select', color: COLORS[0], sel: null, editing: null };
    const el = document.createElement('div'); el.className = 'kc'; el.contentEditable = 'false';
    const tools = [['select', '↖', '선택·이동'], ['text', 'T', '글상자'], ['note', '▤', '메모지'], ['rect', '▭', '네모'], ['ellipse', '◯', '동그라미'], ['arrow', '→', '화살표'], ['pen', '✎', '펜'], ['image', '▣', '그림']];
    el.innerHTML = `<div class="kc-bar">${tools.map(([t, i, l]) => `<button type="button" data-t="${t}" title="${l}">${i}<span>${l}</span></button>`).join('')}
      <span class="kc-sep"></span>${COLORS.map((c) => `<button type="button" class="kc-color" data-c="${c}" style="--c:${c}" title="색"></button>`).join('')}
      <span class="kc-sep"></span><button type="button" data-z="-" title="축소">－</button><button type="button" data-z="0" title="처음 크기">100%</button><button type="button" data-z="+" title="확대">＋</button>
      <button type="button" data-del title="고른 것 지우기">지우기</button></div>
      <div class="kc-stage"><div class="kc-world"></div></div><div class="kc-grip" title="높이 조절"></div>`;
    const stage = el.querySelector('.kc-stage'); const world = el.querySelector('.kc-world');
    stage.style.height = data.h + 'px';
    const change = () => ctx.changed();
    const applyView = () => { world.style.transform = `translate(${data.view.x}px,${data.view.y}px) scale(${data.view.z})`; el.querySelector('[data-z="0"]').textContent = Math.round(data.view.z * 100) + '%'; };
    const toWorld = (e) => { const r = stage.getBoundingClientRect(); return { x: (e.clientX - r.left - data.view.x) / data.view.z, y: (e.clientY - r.top - data.view.y) / data.view.z }; };
    const markTool = () => {
      el.querySelectorAll('[data-t]').forEach((b) => b.classList.toggle('on', b.dataset.t === st.tool));
      el.querySelectorAll('[data-c]').forEach((b) => b.classList.toggle('on', b.dataset.c === st.color));
      stage.dataset.tool = st.tool;
    };

    function itemHtml(it) {
      const w = Math.max(4, it.w); const h = Math.max(4, it.h);
      if (it.kind === 'pen' || it.kind === 'arrow') {
        const pts = it.points || [];
        if (it.kind === 'arrow') {
          const [x1, y1, x2, y2] = pts; const id = 'ah' + it.id;
          return `<svg width="${w}" height="${h}" viewBox="0 0 ${w} ${h}" overflow="visible"><defs><marker id="${id}" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0 0L10 5L0 10z" fill="${it.color}"/></marker></defs><line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="${it.color}" stroke-width="2.5" marker-end="url(#${id})"/></svg>`;
        }
        let d = ''; for (let i = 0; i < pts.length; i += 2) d += (i ? 'L' : 'M') + pts[i].toFixed(1) + ' ' + pts[i + 1].toFixed(1);
        return `<svg width="${w}" height="${h}" viewBox="0 0 ${w} ${h}" overflow="visible"><path d="${d}" fill="none" stroke="${it.color}" stroke-width="${it.size || 3}" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
      }
      if (it.kind === 'image') return `<img src="${esc(it.src)}" alt="" draggable="false">`;
      return `<div class="kc-txt">${MD.cleanHtml(it.text || '')}</div>`;
    }
    function drawItem(it) {
      let n = world.querySelector(`[data-i="${it.id}"]`);
      if (!n) { n = document.createElement('div'); n.dataset.i = it.id; world.appendChild(n); }
      n.className = `kc-item k-${it.kind}${st.sel === it.id ? ' sel' : ''}`;
      n.style.cssText = `left:${it.x}px;top:${it.y}px;width:${it.w}px;height:${it.h}px;--c:${it.color || COLORS[0]};${it.kind === 'note' ? `background:${it.bg || NOTE_COLORS[0]};` : ''}`;
      if (st.editing !== it.id) n.innerHTML = itemHtml(it) + (st.sel === it.id && it.kind !== 'pen' && it.kind !== 'arrow' ? '<span class="kc-rs"></span>' : '');
    }
    function drawAll() { world.innerHTML = ''; data.items.forEach(drawItem); applyView(); markTool(); }
    const find = (id) => data.items.find((x) => x.id === id);
    function select(id) { const prev = st.sel; st.sel = id; if (prev && find(prev)) drawItem(find(prev)); if (id && find(id)) drawItem(find(id)); }
    function startEdit(it) {
      if (!['text', 'note', 'rect', 'ellipse'].includes(it.kind)) return;
      st.editing = it.id; drawItem(it);
      const n = world.querySelector(`[data-i="${it.id}"]`);
      let t = n.querySelector('.kc-txt'); if (!t) { n.innerHTML = '<div class="kc-txt"></div>'; t = n.querySelector('.kc-txt'); }
      t.contentEditable = 'true'; placeCaret(t, 'end');
      const done = () => {
        t.removeEventListener('blur', done);
        it.text = MD.cleanHtml(t.innerHTML); st.editing = null;
        if (it.kind === 'text' && !MD.htmlToText(it.text).trim()) { data.items = data.items.filter((x) => x !== it); n.remove(); st.sel = null; }
        else drawItem(it);
        change();
      };
      t.addEventListener('blur', done);
      t.addEventListener('keydown', (e) => { if (e.key === 'Escape') { e.preventDefault(); t.blur(); } e.stopPropagation(); });
    }

    // 도구 줄
    el.querySelector('.kc-bar').addEventListener('mousedown', (e) => e.preventDefault());
    el.querySelector('.kc-bar').addEventListener('click', async (e) => {
      const b = e.target.closest('button'); if (!b || ctx.readOnly) return;
      if (b.dataset.t) {
        if (b.dataset.t === 'image') {
          const f = await pickImage(); if (!f) return;
          try {
            const img = await fileToDataUrl(f, 1200); const k = Math.min(1, 360 / img.w);
            const r = stage.getBoundingClientRect();
            const it = { id: uid(), kind: 'image', src: img.src, x: (r.width / 2 - data.view.x) / data.view.z - img.w * k / 2, y: (40 - data.view.y) / data.view.z, w: img.w * k, h: img.h * k };
            data.items.push(it); select(it.id); drawItem(it); change();
          } catch (err) { ctx.toast(err.message); }
          return;
        }
        st.tool = b.dataset.t; markTool(); return;
      }
      if (b.dataset.c) {
        st.color = b.dataset.c; markTool();
        const it = st.sel && find(st.sel);
        if (it) { if (it.kind === 'note') it.bg = NOTE_COLORS[COLORS.indexOf(st.color)] || it.bg; else it.color = st.color; drawItem(it); change(); }
        return;
      }
      if (b.dataset.z) {
        const z = data.view.z; const nz = b.dataset.z === '0' ? 1 : Math.min(3, Math.max(0.25, z * (b.dataset.z === '+' ? 1.25 : 0.8)));
        const r = stage.getBoundingClientRect(); const cx = r.width / 2; const cy = r.height / 2;
        data.view.x = cx - (cx - data.view.x) * (nz / z); data.view.y = cy - (cy - data.view.y) * (nz / z); data.view.z = nz;
        applyView(); change(); return;
      }
      if (b.hasAttribute('data-del') && st.sel) { data.items = data.items.filter((x) => x.id !== st.sel); world.querySelector(`[data-i="${st.sel}"]`)?.remove(); st.sel = null; change(); }
    });

    // 그리기·이동
    let drag = null;
    stage.addEventListener('pointerdown', (e) => {
      if (ctx.readOnly || e.button > 0) return;
      if (e.target.closest('[contenteditable="true"]')) return;
      if (st.editing) { const ed = world.querySelector('[contenteditable="true"]'); if (ed) ed.blur(); }
      const p = toWorld(e); const itemEl = e.target.closest('.kc-item'); const it = itemEl && find(itemEl.dataset.i);
      stage.setPointerCapture(e.pointerId);
      if (st.tool === 'select') {
        if (it) {
          select(it.id);
          drag = e.target.classList.contains('kc-rs') ? { mode: 'resize', it, ox: p.x, oy: p.y, w: it.w, h: it.h } : { mode: 'move', it, ox: p.x - it.x, oy: p.y - it.y, moved: false };
        } else { select(null); drag = { mode: 'pan', sx: e.clientX, sy: e.clientY, vx: data.view.x, vy: data.view.y }; }
        return;
      }
      e.preventDefault();  // 무대가 포커스를 가져가 글상자 편집이 끊기지 않게
      const base = { id: uid(), color: st.color, x: p.x, y: p.y, w: 1, h: 1 };
      if (st.tool === 'text') { const n = Object.assign(base, { kind: 'text', w: 200, h: 40, text: '' }); data.items.push(n); st.tool = 'select'; markTool(); select(n.id); drawItem(n); setTimeout(() => startEdit(n), 0); drag = null; return; }
      if (st.tool === 'note') { const n = Object.assign(base, { kind: 'note', w: 180, h: 140, text: '', bg: NOTE_COLORS[COLORS.indexOf(st.color)] || NOTE_COLORS[0] }); data.items.push(n); st.tool = 'select'; markTool(); select(n.id); drawItem(n); setTimeout(() => startEdit(n), 0); drag = null; return; }
      if (st.tool === 'rect' || st.tool === 'ellipse') { const n = Object.assign(base, { kind: st.tool, text: '' }); data.items.push(n); drag = { mode: 'shape', it: n, sx: p.x, sy: p.y }; drawItem(n); return; }
      if (st.tool === 'arrow') { const n = Object.assign(base, { kind: 'arrow', points: [0, 0, 0, 0] }); data.items.push(n); drag = { mode: 'arrow', it: n, sx: p.x, sy: p.y }; return; }
      if (st.tool === 'pen') { drag = { mode: 'pen', pts: [p.x, p.y], path: null }; const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg'); svg.setAttribute('class', 'kc-live'); svg.setAttribute('overflow', 'visible'); svg.innerHTML = `<path fill="none" stroke="${st.color}" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/>`; world.appendChild(svg); drag.svg = svg; }
    });
    stage.addEventListener('pointermove', (e) => {
      if (!drag) return; const p = toWorld(e);
      if (drag.mode === 'pan') { data.view.x = drag.vx + e.clientX - drag.sx; data.view.y = drag.vy + e.clientY - drag.sy; applyView(); return; }
      if (drag.mode === 'move') { drag.it.x = p.x - drag.ox; drag.it.y = p.y - drag.oy; drag.moved = true; drawItem(drag.it); return; }
      if (drag.mode === 'resize') { drag.it.w = Math.max(30, drag.w + p.x - drag.ox); drag.it.h = Math.max(24, drag.h + p.y - drag.oy); drawItem(drag.it); return; }
      if (drag.mode === 'shape') { const it = drag.it; it.x = Math.min(drag.sx, p.x); it.y = Math.min(drag.sy, p.y); it.w = Math.abs(p.x - drag.sx); it.h = Math.abs(p.y - drag.sy); drawItem(it); return; }
      if (drag.mode === 'arrow') {
        const it = drag.it; const x = Math.min(drag.sx, p.x); const y = Math.min(drag.sy, p.y);
        it.x = x; it.y = y; it.w = Math.max(1, Math.abs(p.x - drag.sx)); it.h = Math.max(1, Math.abs(p.y - drag.sy));
        it.points = [drag.sx - x, drag.sy - y, p.x - x, p.y - y]; drawItem(it); return;
      }
      if (drag.mode === 'pen') {
        drag.pts.push(p.x, p.y); let d = '';
        for (let i = 0; i < drag.pts.length; i += 2) d += (i ? 'L' : 'M') + drag.pts[i].toFixed(1) + ' ' + drag.pts[i + 1].toFixed(1);
        drag.svg.firstChild.setAttribute('d', d);
      }
    });
    const end = () => {
      if (!drag) return; const d = drag; drag = null;
      if (d.mode === 'shape') { if (d.it.w < 8 || d.it.h < 8) { d.it.w = 140; d.it.h = 90; } st.tool = 'select'; markTool(); select(d.it.id); change(); return; }
      if (d.mode === 'arrow') { if (d.it.w + d.it.h < 10) { data.items = data.items.filter((x) => x !== d.it); world.querySelector(`[data-i="${d.it.id}"]`)?.remove(); } else { select(d.it.id); change(); } return; }
      if (d.mode === 'pen') {
        d.svg.remove(); if (d.pts.length < 4) return;
        const xs = d.pts.filter((_, i) => i % 2 === 0); const ys = d.pts.filter((_, i) => i % 2 === 1);
        const x = Math.min(...xs); const y = Math.min(...ys);
        const it = { id: uid(), kind: 'pen', color: st.color, size: 3, x, y, w: Math.max(1, Math.max(...xs) - x), h: Math.max(1, Math.max(...ys) - y), points: d.pts.map((v, i) => (i % 2 === 0 ? v - x : v - y)) };
        data.items.push(it); drawItem(it); change(); return;
      }
      if (d.mode === 'pan' || (d.mode === 'move' && d.moved) || d.mode === 'resize') change();
    };
    stage.addEventListener('pointerup', end); stage.addEventListener('pointercancel', end);
    stage.addEventListener('dblclick', (e) => {
      if (ctx.readOnly) return;
      const itemEl = e.target.closest('.kc-item'); const it = itemEl && find(itemEl.dataset.i);
      if (it) setTimeout(() => startEdit(it), 0);
      else { const p = toWorld(e); const n = { id: uid(), kind: 'text', color: st.color, x: p.x, y: p.y - 14, w: 200, h: 40, text: '' }; data.items.push(n); select(n.id); drawItem(n); setTimeout(() => startEdit(n), 0); }
    });
    stage.addEventListener('wheel', (e) => {
      if (!e.ctrlKey && !e.metaKey) return; e.preventDefault();
      const r = stage.getBoundingClientRect(); const cx = e.clientX - r.left; const cy = e.clientY - r.top;
      const z = data.view.z; const nz = Math.min(3, Math.max(0.25, z * (e.deltaY < 0 ? 1.1 : 0.9)));
      data.view.x = cx - (cx - data.view.x) * (nz / z); data.view.y = cy - (cy - data.view.y) * (nz / z); data.view.z = nz; applyView(); change();
    }, { passive: false });
    el.addEventListener('keydown', (e) => {
      if (st.editing) return;
      if ((e.key === 'Delete' || e.key === 'Backspace') && st.sel) { e.preventDefault(); e.stopPropagation(); data.items = data.items.filter((x) => x.id !== st.sel); world.querySelector(`[data-i="${st.sel}"]`)?.remove(); st.sel = null; change(); }
    });
    stage.tabIndex = 0;
    // 높이 조절
    const grip = el.querySelector('.kc-grip');
    grip.addEventListener('pointerdown', (e) => {
      if (ctx.readOnly) return; grip.setPointerCapture(e.pointerId); const sy = e.clientY; const h0 = data.h;
      const mv = (ev) => { data.h = Math.max(200, Math.min(1600, h0 + ev.clientY - sy)); stage.style.height = data.h + 'px'; };
      const up = () => { grip.removeEventListener('pointermove', mv); grip.removeEventListener('pointerup', up); change(); };
      grip.addEventListener('pointermove', mv); grip.addEventListener('pointerup', up);
    });
    if (ctx.readOnly) el.querySelector('.kc-bar').hidden = true;
    drawAll();
    return el;
  }

  /* ================= 블록 편집기 ================= */
  function mount(host, opts = {}) {
    const state = { blocks: [], readOnly: !!opts.readOnly };
    const root = document.createElement('div'); root.className = 'kk';
    host.innerHTML = ''; host.appendChild(root);
    let menu = null; let timer = null; let toolbar = null;
    const ctx = {
      readOnly: state.readOnly, changed: () => changed(), toast: opts.toast || ((t) => alert(t)),
      insertMarkdown: (afterId, md) => { let after = afterId; for (const b of MD.fromMarkdown(md).blocks) { insertAfter(after, b); after = b.id; } changed(); },
    };

    function changed() {
      clearTimeout(timer);
      timer = setTimeout(() => { if (opts.onChange) opts.onChange(getContent()); }, 500);
    }
    function load(content) {
      const c = content && Array.isArray(content.blocks) ? content : { version: 1, blocks: [] };
      state.blocks = JSON.parse(JSON.stringify(c.blocks));
      if (!state.blocks.length) state.blocks.push({ id: uid(), type: 'p', html: '' });
      state.blocks.forEach((b) => { if (!b.id) b.id = uid(); });
      render();
    }
    function getContent() {
      // 화면의 글을 데이터에 반영
      for (const b of state.blocks) {
        const n = root.querySelector(`[data-b="${b.id}"]`); if (!n) continue;
        const t = n.querySelector('.kk-t'); if (t && TEXT_TYPES.includes(b.type)) b.html = MD.cleanHtml(t.innerHTML);
        const cap = n.querySelector('.kk-cap'); if (cap) b.caption = cap.textContent.trim();
      }
      return { version: 1, blocks: JSON.parse(JSON.stringify(state.blocks)) };
    }
    const idx = (id) => state.blocks.findIndex((b) => b.id === id);
    const nodeOf = (id) => root.querySelector(`[data-b="${id}"]`);
    const textOf = (id) => { const n = nodeOf(id); return n && n.querySelector('.kk-t'); };

    function blockEl(b) {
      const n = document.createElement('div'); n.className = `kk-b t-${b.type}`; n.dataset.b = b.id;
      const handle = state.readOnly ? '' : `<button class="kk-h" type="button" draggable="true" title="끌어서 옮기기 · 눌러서 메뉴" contenteditable="false">⋮⋮</button>`;
      const ce = state.readOnly ? 'false' : 'true';
      const ph = { p: "'/'를 누르면 블록을 고를 수 있습니다", h1: '큰 제목', h2: '중간 제목', h3: '작은 제목', ul: '목록', ol: '목록', todo: '할 일', quote: '인용', code: '코드' }[b.type] || '';
      if (TEXT_TYPES.includes(b.type)) {
        let mark = '';
        if (b.type === 'ul') mark = '<span class="kk-m">•</span>';
        if (b.type === 'ol') mark = '<span class="kk-m kk-num"></span>';
        if (b.type === 'todo') mark = `<input type="checkbox" class="kk-chk"${b.checked ? ' checked' : ''}${state.readOnly ? ' disabled' : ''}>`;
        n.innerHTML = `${handle}${mark}<div class="kk-t" contenteditable="${ce}" spellcheck="false" data-ph="${esc(ph)}">${MD.cleanHtml(b.html || '')}</div>`;
        if (b.type === 'todo' && b.checked) n.classList.add('done');
      } else if (b.type === 'divider') {
        n.innerHTML = `${handle}<hr>`; n.tabIndex = 0;
      } else if (b.type === 'image') {
        n.innerHTML = `${handle}<figure><img src="${esc(b.src || '')}" alt="${esc(b.caption || '')}"><figcaption class="kk-cap" contenteditable="${ce}" data-ph="설명 (선택)">${esc(b.caption || '')}</figcaption></figure>`;
        n.tabIndex = 0;
      } else if (b.type === 'canvas') {
        n.innerHTML = handle; n.appendChild(Canvas(b, ctx));
      } else if (b.type === 'mindmap') {
        n.innerHTML = handle; n.appendChild(MindBlock(b, ctx));
      }
      return n;
    }
    function numberLists() {
      let k = 0;
      root.querySelectorAll('.kk-b').forEach((n) => {
        if (n.classList.contains('t-ol')) { k += 1; const m = n.querySelector('.kk-num'); if (m) m.textContent = k + '.'; } else k = 0;
      });
    }
    function render() { root.innerHTML = ''; state.blocks.forEach((b) => root.appendChild(blockEl(b))); numberLists(); }
    function rerender(b) { const old = nodeOf(b.id); const n = blockEl(b); old.replaceWith(n); numberLists(); return n; }
    function insertAfter(afterId, b) {
      const i = afterId ? idx(afterId) : -1; state.blocks.splice(i + 1, 0, b);
      const n = blockEl(b); const ref = afterId ? nodeOf(afterId) : null;
      if (ref) ref.after(n); else root.prepend(n);
      numberLists(); return n;
    }
    function removeBlock(id) { const i = idx(id); if (i < 0) return; state.blocks.splice(i, 1); nodeOf(id)?.remove(); if (!state.blocks.length) insertAfter(null, { id: uid(), type: 'p', html: '' }); numberLists(); }
    function setType(b, type) {
      const t = textOf(b.id); if (t) b.html = MD.cleanHtml(t.innerHTML);
      if (type === b.type) return;
      if (['divider', 'image', 'canvas', 'mindmap'].includes(type)) {
        const empty = !MD.htmlToText(b.html || '').trim();
        const nb = { id: uid(), type };
        if (type === 'canvas') nb.canvas = { h: 420, view: { x: 0, y: 0, z: 1 }, items: [] };
        if (type === 'mindmap') { nb.h = 440; nb.map = MD.mapFromOutline('', empty ? '중심 주제' : MD.htmlToText(b.html).trim().slice(0, 80)); }
        if (type === 'image') { addImage(b.id, empty); return; }
        if (empty && TEXT_TYPES.includes(b.type)) { const i = idx(b.id); state.blocks[i] = nb; nodeOf(b.id).replaceWith(blockEl(nb)); }
        else insertAfter(b.id, nb);
        const after = { id: uid(), type: 'p', html: '' };
        if (state.blocks[state.blocks.length - 1].id === nb.id) insertAfter(nb.id, after);
        numberLists(); changed(); return;
      }
      b.type = type; if (type !== 'todo') delete b.checked;
      const n = rerender(b); placeCaret(n.querySelector('.kk-t'), 'end'); changed();
    }
    async function addImage(afterId, replaceEmpty) {
      const f = await pickImage(); if (!f) return;
      try {
        const img = await fileToDataUrl(f);
        const nb = { id: uid(), type: 'image', src: img.src, caption: '' };
        if (replaceEmpty) { const i = idx(afterId); state.blocks[i] = nb; nodeOf(afterId).replaceWith(blockEl(nb)); }
        else insertAfter(afterId, nb);
        if (state.blocks[state.blocks.length - 1].id === nb.id) insertAfter(nb.id, { id: uid(), type: 'p', html: '' });
        changed();
      } catch (e) { ctx.toast(e.message); }
    }

    /* ---- / 메뉴 ---- */
    function closeMenu() { if (menu) { menu.remove(); menu = null; } }
    function openMenu(anchor, onPick, opt = {}) {
      closeMenu();
      menu = document.createElement('div'); menu.className = 'kk-menu';
      let q = ''; let sel = 0;
      const items = () => (opt.items || TYPE_MENU).filter((m) => !q || m.label.includes(q) || m.key.includes(q.toLowerCase()) || (m.hint || '').includes(q));
      const draw = () => {
        const list = items(); sel = Math.min(sel, Math.max(0, list.length - 1));
        menu.innerHTML = (opt.title ? `<div class="kk-mt">${esc(opt.title)}</div>` : '') + (list.length ? list.map((m, i) => `<button type="button" class="${i === sel ? 'on' : ''}" data-i="${i}"><b>${esc(m.label)}</b><span>${esc(m.hint || '')}</span></button>`).join('') : '<div class="kk-me">맞는 블록이 없습니다</div>');
        menu.querySelectorAll('button').forEach((bt) => bt.addEventListener('mousedown', (e) => { e.preventDefault(); const m = items()[Number(bt.dataset.i)]; closeMenu(); onPick(m); }));
      };
      draw();
      const r = anchor.getBoundingClientRect(); const hr = root.getBoundingClientRect();
      menu.style.left = Math.max(0, r.left - hr.left) + 'px'; menu.style.top = (r.bottom - hr.top + 4) + 'px';
      root.appendChild(menu);
      menu.api = {
        key(e) {
          const list = items();
          if (e.key === 'ArrowDown') { sel = (sel + 1) % Math.max(1, list.length); draw(); return true; }
          if (e.key === 'ArrowUp') { sel = (sel - 1 + list.length) % Math.max(1, list.length); draw(); return true; }
          if (e.key === 'Enter') { const m = list[sel]; closeMenu(); if (m) onPick(m); return true; }
          if (e.key === 'Escape') { closeMenu(); return true; }
          return false;
        },
        filter(text) { q = text; sel = 0; draw(); },
      };
    }

    /* ---- 글자 꾸미기 막대 ---- */
    function showToolbar() {
      const s = window.getSelection();
      if (state.readOnly || !s.rangeCount || s.isCollapsed || !root.contains(s.anchorNode) || !s.anchorNode.parentElement.closest('.kk-t')) { hideToolbar(); return; }
      const r = s.getRangeAt(0).getBoundingClientRect(); const hr = root.getBoundingClientRect();
      if (!toolbar) {
        toolbar = document.createElement('div'); toolbar.className = 'kk-tb';
        toolbar.innerHTML = '<button data-c="bold" type="button"><b>B</b></button><button data-c="italic" type="button"><i>I</i></button><button data-c="underline" type="button"><u>U</u></button><button data-c="strikeThrough" type="button"><s>S</s></button><button data-c="code" type="button">코드</button><button data-c="link" type="button">링크</button>';
        toolbar.addEventListener('mousedown', (e) => {
          e.preventDefault(); const b = e.target.closest('button'); if (!b) return;
          const c = b.dataset.c;
          if (c === 'code') { const t = window.getSelection().toString(); document.execCommand('insertHTML', false, `<code>${esc(t)}</code>`); }
          else if (c === 'link') { const u = prompt('링크 주소(https://…)'); if (u && /^https?:\/\//.test(u)) document.execCommand('createLink', false, u); }
          else document.execCommand(c);
          changed();
        });
        root.appendChild(toolbar);
      }
      toolbar.style.left = Math.max(0, r.left - hr.left) + 'px'; toolbar.style.top = (r.top - hr.top - 40) + 'px'; toolbar.hidden = false;
    }
    function hideToolbar() { if (toolbar) toolbar.hidden = true; }
    document.addEventListener('selectionchange', showToolbar);

    /* ---- 키보드 ---- */
    root.addEventListener('keydown', (e) => {
      if (state.readOnly) return;
      const t = e.target.closest('.kk-t'); if (!t) return;
      const n = t.closest('.kk-b'); const b = state.blocks[idx(n.dataset.b)];
      if (menu && menu.api.key(e)) { e.preventDefault(); return; }
      if (e.isComposing) return;
      if (e.key === 'Enter' && !e.shiftKey) {
        if (b.type === 'code') return; // 코드 안에서는 줄바꿈
        e.preventDefault();
        if (LIST_TYPES.includes(b.type) && !t.textContent.trim()) { setType(b, 'p'); return; }
        const tail = splitAtCaret(t); b.html = MD.cleanHtml(t.innerHTML);
        const type = LIST_TYPES.includes(b.type) ? b.type : 'p';
        const nb = { id: uid(), type, html: MD.cleanHtml(tail) };
        const nn = insertAfter(b.id, nb); placeCaret(nn.querySelector('.kk-t'), 'start'); changed();
        return;
      }
      if (e.key === 'Backspace' && atStart(t)) {
        if (b.type !== 'p') { e.preventDefault(); setType(b, 'p'); placeCaret(textOf(b.id), 'start'); return; }
        const i = idx(b.id); const prev = state.blocks[i - 1];
        if (!prev) return;
        e.preventDefault();
        if (TEXT_TYPES.includes(prev.type)) {
          const pt = textOf(prev.id); const len = pt.textContent.length;
          pt.innerHTML = MD.cleanHtml(pt.innerHTML) + MD.cleanHtml(t.innerHTML); prev.html = MD.cleanHtml(pt.innerHTML);
          removeBlock(b.id); placeCaret(pt, len); changed();
        } else if (!t.textContent.trim()) { removeBlock(b.id); nodeOf(prev.id)?.focus(); changed(); }
        else { removeBlock(prev.id); changed(); }
        return;
      }
      if (e.key === 'ArrowUp' && atStart(t)) { const prev = state.blocks[idx(b.id) - 1]; const pt = prev && textOf(prev.id); if (pt) { e.preventDefault(); placeCaret(pt, 'end'); } return; }
      if (e.key === 'ArrowDown' && atEnd(t)) { const next = state.blocks[idx(b.id) + 1]; const nt = next && textOf(next.id); if (nt) { e.preventDefault(); placeCaret(nt, 'start'); } return; }
      if (e.key === 'Tab') { e.preventDefault(); return; }
    });
    root.addEventListener('input', (e) => {
      const t = e.target.closest('.kk-t'); if (!t) { changed(); return; }
      const n = t.closest('.kk-b'); const b = state.blocks[idx(n.dataset.b)];
      const txt = t.textContent;
      // / 메뉴
      if (b.type === 'p' && txt.startsWith('/')) {
        if (!menu) openMenu(t, (m) => { t.textContent = ''; b.html = ''; setType(b, m.type); });
        menu.api.filter(txt.slice(1)); return changed();
      } else if (menu && !txt.startsWith('/')) closeMenu();
      // 마크다운 단축 입력
      if (b.type === 'p' && !e.isComposing) {
        const rules = [[/^#\s$/, 'h1'], [/^##\s$/, 'h2'], [/^###\s$/, 'h3'], [/^[-*]\s$/, 'ul'], [/^1[.)]\s$/, 'ol'], [/^\[\s?\]\s$/, 'todo'], [/^>\s$/, 'quote'], [/^```$/, 'code'], [/^---$/, 'divider']];
        const plain = txt.replace(/\u00a0/g, ' ');
        for (const [re, type] of rules) if (re.test(plain)) { t.innerHTML = ''; b.html = ''; setType(b, type); return; }
      }
      changed();
    });
    root.addEventListener('change', (e) => {
      if (!e.target.classList.contains('kk-chk')) return;
      const n = e.target.closest('.kk-b'); const b = state.blocks[idx(n.dataset.b)];
      b.checked = e.target.checked; n.classList.toggle('done', b.checked); changed();
    });
    root.addEventListener('keydown', (e) => {   // 구분선·그림 블록 지우기
      const n = e.target.classList && e.target.classList.contains('kk-b') ? e.target : null;
      if (!n || state.readOnly) return;
      if (e.key === 'Backspace' || e.key === 'Delete') { e.preventDefault(); const i = idx(n.dataset.b); removeBlock(n.dataset.b); const prev = state.blocks[Math.max(0, i - 1)]; const pt = prev && textOf(prev.id); if (pt) placeCaret(pt, 'end'); changed(); }
    });
    root.addEventListener('focusout', () => setTimeout(() => { if (!root.contains(document.activeElement)) closeMenu(); }, 120));
    // 붙여넣기: 그림은 그림 블록, 여러 줄 글은 마크다운으로 해석
    root.addEventListener('paste', async (e) => {
      if (state.readOnly) return;
      const t = e.target.closest('.kk-t'); if (!t) return;
      const n = t.closest('.kk-b'); const b = state.blocks[idx(n.dataset.b)];
      const files = [...(e.clipboardData.files || [])].filter((f) => f.type.startsWith('image/'));
      if (files.length) {
        e.preventDefault();
        for (const f of files) { try { const img = await fileToDataUrl(f); insertAfter(b.id, { id: uid(), type: 'image', src: img.src, caption: '' }); } catch (err) { ctx.toast(err.message); } }
        changed(); return;
      }
      const text = e.clipboardData.getData('text/plain'); e.preventDefault();
      if (b.type === 'code' || !/\n/.test(text)) { document.execCommand('insertText', false, text); return; }
      const parsed = MD.fromMarkdown(text).blocks; let after = b.id;
      if (!t.textContent.trim() && parsed.length) { const first = parsed.shift(); Object.assign(b, first, { id: b.id }); after = rerender(b) && b.id; }
      for (const pb of parsed) { insertAfter(after, pb); after = pb.id; }
      changed();
    });
    // 블록 손잡이: 메뉴·끌어 옮기기
    let dragId = null;
    root.addEventListener('click', (e) => {
      const h = e.target.closest('.kk-h'); if (!h || state.readOnly) return;
      const b = state.blocks[idx(h.closest('.kk-b').dataset.b)];
      const acts = [
        { type: '_up', label: '위로 옮기기', hint: '', key: 'up' }, { type: '_down', label: '아래로 옮기기', hint: '', key: 'down' },
        { type: '_dup', label: '복제', hint: '', key: 'dup' }, { type: '_del', label: '지우기', hint: '', key: 'del' },
        ...TYPE_MENU.filter((m) => TEXT_TYPES.includes(m.type) && TEXT_TYPES.includes(b.type)).map((m) => Object.assign({}, m, { label: '→ ' + m.label })),
      ];
      openMenu(h, (m) => {
        const i = idx(b.id);
        if (m.type === '_del') { removeBlock(b.id); }
        else if (m.type === '_dup') { const c = JSON.parse(JSON.stringify(getContent().blocks[i])); c.id = uid(); insertAfter(b.id, c); }
        else if (m.type === '_up' && i > 0) { state.blocks.splice(i, 1); state.blocks.splice(i - 1, 0, b); nodeOf(b.id).after(nodeOf(state.blocks[i].id)); numberLists(); }
        else if (m.type === '_down' && i < state.blocks.length - 1) { state.blocks.splice(i, 1); state.blocks.splice(i + 1, 0, b); nodeOf(state.blocks[i].id).after(nodeOf(b.id)); numberLists(); }
        else if (!m.type.startsWith('_')) setType(b, m.type);
        changed();
      }, { items: acts, title: '블록' });
    });
    root.addEventListener('dragstart', (e) => { const h = e.target.closest && e.target.closest('.kk-h'); if (!h) return; dragId = h.closest('.kk-b').dataset.b; e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', ''); });
    root.addEventListener('dragover', (e) => { if (!dragId) return; e.preventDefault(); const n = e.target.closest('.kk-b'); root.querySelectorAll('.drop').forEach((x) => x.classList.remove('drop')); if (n && n.dataset.b !== dragId) n.classList.add('drop'); });
    root.addEventListener('drop', (e) => {
      if (!dragId) return; e.preventDefault(); const n = e.target.closest('.kk-b'); root.querySelectorAll('.drop').forEach((x) => x.classList.remove('drop'));
      if (n && n.dataset.b !== dragId) { const b = state.blocks[idx(dragId)]; state.blocks.splice(idx(dragId), 1); state.blocks.splice(idx(n.dataset.b) + 1, 0, b); n.after(nodeOf(dragId)); numberLists(); changed(); }
      dragId = null;
    });
    root.addEventListener('dragend', () => { dragId = null; root.querySelectorAll('.drop').forEach((x) => x.classList.remove('drop')); });
    // 빈 곳을 누르면 마지막 블록으로
    host.addEventListener('mousedown', (e) => {
      if (state.readOnly || e.target !== host) return;
      e.preventDefault();
      const last = state.blocks[state.blocks.length - 1];
      if (last && TEXT_TYPES.includes(last.type)) placeCaret(textOf(last.id), 'end');
      else placeCaret(insertAfter(last && last.id, { id: uid(), type: 'p', html: '' }).querySelector('.kk-t'), 'end');
    });

    load(opts.content);
    return {
      getContent,
      setContent: load,
      focus() { const f = state.blocks.find((b) => TEXT_TYPES.includes(b.type)); if (f) placeCaret(textOf(f.id), 'end'); },
      insertMarkdown(md) { const add = MD.fromMarkdown(md).blocks; let after = state.blocks[state.blocks.length - 1].id; for (const b of add) { insertAfter(after, b); after = b.id; } changed(); },
      destroy() { document.removeEventListener('selectionchange', showToolbar); host.innerHTML = ''; },
    };
  }

  root.KkumEditor = { mount, fileToDataUrl };
}(typeof self !== 'undefined' ? self : this));
