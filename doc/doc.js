/* 꿈문서 단독 앱: 문서 목록·검색·자동 저장. 저장소는 드림퀘스트온 중심 서버(/api/hub/v1/docs)
   window.KKUM_MODE = 'map' 이면 꿈맵(마인드맵 단독 앱)으로 동작합니다. 같은 저장소·같은 계정입니다. */
'use strict';
(function () {
  const H = '/api/hub/v1';
  const $ = (id) => document.getElementById(id);
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const ago = (t) => { const s = Math.max(0, (Date.now() - t) / 1000); if (s < 60) return '방금'; if (s < 3600) return `${Math.floor(s / 60)}분 전`; if (s < 86400) return `${Math.floor(s / 3600)}시간 전`; return new Date(t).toLocaleDateString('ko-KR'); };
  const params = new URLSearchParams(location.search);
  if (params.get('embed') === '1') { $('top').hidden = true; document.body.classList.add('embed'); }

  const MODE = window.KKUM_MODE === 'map' ? 'map' : 'doc';
  const HOME = MODE === 'map' ? '/map/' : '/doc/';
  const S = { view: 'all', docs: [], cur: null, ed: null, saving: false, dirty: false, q: '', timer: null };
  const isMap = (c) => !!(c && c.kind === 'mindmap');

  /* 서버에 연결할 수 없거나 로그인하지 않았을 때: 이 기기(브라우저)에만 저장 */
  const LKEY = 'kkum-local-docs-v1';
  const lload = () => { try { return JSON.parse(localStorage.getItem(LKEY) || '[]'); } catch (e) { return []; } };
  const lsave = (a) => { try { localStorage.setItem(LKEY, JSON.stringify(a)); } catch (e) { const err = new Error('이 기기의 저장 공간이 가득 찼습니다.'); err.status = 507; throw err; } };
  const ltext = (c) => { try { return KkumMD.toText(c); } catch (e) { return ''; } };
  function localApi(method, path, body) {
    const u = new URL(path, 'http://x'); const seg = u.pathname.split('/').filter(Boolean);
    if (seg[0] !== 'docs') { const err = new Error('이 기능은 로그인하고 서버에 연결해야 쓸 수 있습니다.'); err.status = 503; throw err; }
    const all = lload(); const id = seg[1] && decodeURIComponent(seg[1]); const t = Date.now();
    const row = (d) => ({ id: d.id, title: d.title, folder: d.folder || '', kind: d.kind, version: d.version, deleted: !!d.deleted, created: d.created, updated: d.updated, snippet: (d.text || '').slice(0, 160) });
    if (!id && method === 'GET') {
      const trash = u.searchParams.get('trash') === '1'; const kind = u.searchParams.get('kind'); const q = (u.searchParams.get('q') || '').trim();
      let list = all.filter((d) => !!d.deleted === trash && (!kind || (kind === 'doc' ? d.kind !== 'mindmap' : d.kind === kind)));
      if (q) list = list.filter((d) => q.split(/\s+/).every((w) => (d.title + '\n' + (d.text || '')).includes(w)));
      list.sort((a, b) => b.updated - a.updated);
      return { docs: list.slice(0, Number(u.searchParams.get('limit')) || 300).map(row) };
    }
    if (!id && method === 'POST') {
      const d = { id: 'L' + t.toString(36) + Math.random().toString(36).slice(2, 6), title: body.title || '제목 없음', folder: body.folder || '', content: body.content, text: body.text || ltext(body.content), kind: body.content && body.content.kind === 'mindmap' ? 'mindmap' : 'doc', version: 1, deleted: false, created: t, updated: t };
      all.push(d); lsave(all); return { id: d.id, version: 1, updated: t };
    }
    const d = all.find((x) => x.id === id);
    if (!d) { const err = new Error('문서를 찾지 못했습니다.'); err.status = 404; throw err; }
    if (method === 'GET') return { doc: Object.assign(row(d), { content: d.content, text: d.text }) };
    if (method === 'PUT') {
      ['title', 'folder', 'text'].forEach((k) => { if (body[k] !== undefined) d[k] = body[k]; });
      if (body.content !== undefined) { d.content = body.content; d.kind = body.content && body.content.kind === 'mindmap' ? 'mindmap' : 'doc'; }
      if (body.deleted !== undefined) d.deleted = !!body.deleted;
      d.version += 1; d.updated = t; lsave(all); return { ok: true, version: d.version, updated: t };
    }
    if (method === 'DELETE') { lsave(all.filter((x) => x.id !== id)); return { ok: true }; }
    return {};
  }
  async function api(method, path, body) {
    if (S.local) return localApi(method, path, body);
    let r;
    try {
      r = await fetch(H + path, { method, credentials: 'same-origin', headers: Object.assign({ Accept: 'application/json' }, body !== undefined ? { 'Content-Type': 'application/json' } : {}), body: body !== undefined ? JSON.stringify(body) : undefined });
    } catch (e) { const err = new Error('인터넷 연결을 확인해 주세요.'); err.status = 0; throw err; }
    let d = null; try { d = await r.json(); } catch (e) { /* */ }
    if (!r.ok) { const err = new Error((d && d.message) || `처리하지 못했습니다 (${r.status}).`); err.status = r.status; err.code = d && d.error; err.data = d; throw err; }
    return d || {};
  }
  function toast(t, ms = 2600) { const el = $('toast'); el.textContent = t; el.hidden = false; clearTimeout(S.tt); S.tt = setTimeout(() => { el.hidden = true; }, ms); }
  function setSave(t, err) { const el = $('save'); el.textContent = t; el.classList.toggle('err', !!err); const m = document.getElementById('metaSave'); if (m) { m.textContent = t; m.style.color = err ? 'var(--bad)' : ''; } }

  /* ---------- 목록 ---------- */
  async function loadList() {
    const kind = MODE === 'map' ? '&kind=mindmap' : S.view === 'maps' ? '&kind=mindmap' : '';
    const qs = S.view === 'trash' ? `?trash=1${kind}` : `?limit=${S.view === 'recent' ? 20 : 300}${S.q ? `&q=${encodeURIComponent(S.q)}` : ''}${kind}`;
    const d = await api('GET', '/docs' + qs);
    S.docs = d.docs || [];
    drawList();
  }
  function drawList() {
    const box = $('items');
    if (!S.docs.length) {
      const none = MODE === 'map' || S.view === 'maps' ? '아직 마인드맵이 없습니다. [＋ 새 마인드맵]이나 [가져오기]로 시작해 보세요.' : '아직 문서가 없습니다. [＋ 새 문서]로 시작해 보세요.';
      box.innerHTML = `<div class="empty">${S.view === 'trash' ? '휴지통이 비어 있습니다.' : S.q ? '찾는 문서가 없습니다.' : none}</div>`; return;
    }
    let h = '';
    if (S.view === 'all' && !S.q) {
      const groups = new Map();
      for (const d of S.docs) { const k = d.folder || ''; if (!groups.has(k)) groups.set(k, []); groups.get(k).push(d); }
      const keys = [...groups.keys()].sort((a, b) => (a === '' ? 1 : b === '' ? -1 : a.localeCompare(b, 'ko')));
      for (const k of keys) { h += `<div class="folder">${esc(k || '폴더 없음')}</div>` + groups.get(k).map(itemHtml).join(''); }
    } else h = S.docs.map(itemHtml).join('');
    box.innerHTML = h;
    box.querySelectorAll('[data-id]').forEach((el) => el.addEventListener('click', () => open(el.dataset.id)));
  }
  const itemHtml = (d) => `<button class="item${S.cur && S.cur.id === d.id ? ' on' : ''}" data-id="${esc(d.id)}" type="button"><div class="t">${d.kind === 'mindmap' && MODE !== 'map' ? '<span class="kind">마인드맵</span>' : ''}${esc(d.title || '제목 없음')}</div><div class="s">${esc(d.snippet ? d.snippet.replace(/\n/g, ' ') : '')}${d.snippet ? ' · ' : ''}${ago(d.updated)}</div></button>`;

  /* ---------- 문서 열기·저장 ---------- */
  async function open(id, opt = {}) {
    if (S.dirty) await save();
    let d;
    try { d = (await api('GET', `/docs/${encodeURIComponent(id)}`)).doc; } catch (e) { toast(e.message); return; }
    S.cur = d; S.dirty = false;
    if (location.hash !== '#' + id) history.replaceState(null, '', location.pathname + location.search + '#' + id);
    if (isMap(d.content)) return openMap(d, opt);
    const folders = [...new Set(S.docs.map((x) => x.folder).filter(Boolean))];
    $('pane').innerHTML = `<div class="page">
      <button class="back" id="back" type="button">← 문서 목록</button>
      <input class="title" id="title" placeholder="제목 없음" value="${esc(d.title === '제목 없음' ? '' : d.title)}" ${d.deleted ? 'disabled' : ''}>
      <div class="meta"><span>폴더</span><input id="folder" list="folders" value="${esc(d.folder || '')}" placeholder="폴더 이름" ${d.deleted ? 'disabled' : ''}>
        <datalist id="folders">${folders.map((f) => `<option value="${esc(f)}">`).join('')}</datalist>
        <span id="metaSave">${ago(d.updated)} 저장됨</span><span class="sp"></span>
        <button class="btn plain small" id="copyMd" type="button">마크다운 복사</button>
        <button class="btn plain small" id="toMap" type="button">마인드맵으로 만들기</button>
        ${d.deleted ? '<button class="btn line small" id="restore" type="button">되살리기</button><button class="btn danger small" id="purge" type="button">완전히 지우기</button>'
    : '<button class="btn plain small" id="trash" type="button">휴지통으로</button>'}</div>
      <div id="ed"></div></div>`;
    $('wrap').classList.add('editing');
    S.ed = KkumEditor.mount($('ed'), { content: d.content, readOnly: !!d.deleted, toast, onChange: () => { S.dirty = true; queueSave(); } });
    if (!d.deleted) {
      $('title').addEventListener('input', () => { S.dirty = true; queueSave(); });
      $('title').addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); S.ed.focus(); } });
      $('folder').addEventListener('change', () => { S.dirty = true; queueSave(0); });
      $('trash').addEventListener('click', async () => { await save(); await api('PUT', `/docs/${d.id}`, { deleted: true }); toast('휴지통으로 옮겼습니다.'); closeDoc(); loadList(); });
    } else {
      $('restore').addEventListener('click', async () => { await api('PUT', `/docs/${d.id}`, { deleted: false }); toast('되살렸습니다.'); S.view = 'all'; markTabs(); await loadList(); open(d.id); });
      $('purge').addEventListener('click', async () => { if (!confirm('이 문서를 완전히 지울까요? 되돌릴 수 없습니다.')) return; await api('DELETE', `/docs/${d.id}`); toast('완전히 지웠습니다.'); closeDoc(); loadList(); });
    }
    $('copyMd').addEventListener('click', async () => { try { await navigator.clipboard.writeText(KkumMD.toMarkdown(S.ed.getContent())); toast('마크다운으로 복사했습니다.'); } catch (e) { toast('복사하지 못했습니다.'); } });
    $('toMap').addEventListener('click', async () => {
      await save();
      const map = KkumMD.mapFromOutline(KkumMD.toMarkdown(S.ed.getContent()), ($('title').value.trim() || d.title));
      await createMap({ title: (d.title || '제목 없음') + ' (마인드맵)', folder: d.folder, map });
      toast('글의 제목·목록 구조로 마인드맵을 만들었습니다.');
    });
    $('back').addEventListener('click', async () => { if (S.dirty) await save(); closeDoc(); loadList(); });
    drawList();
    if (opt.focus) setTimeout(() => $('title').focus(), 30);
  }

  /* ---------- 마인드맵 문서 ---------- */
  function openMap(d, opt = {}) {
    const folders = [...new Set(S.docs.map((x) => x.folder).filter(Boolean))];
    $('pane').innerHTML = `<div class="mpage">
      <div class="mhead">
        <button class="back" id="back" type="button">← 목록</button>
        <input class="mtitle" id="title" placeholder="제목 없음" value="${esc(d.title === '제목 없음' ? '' : d.title)}" ${d.deleted ? 'disabled' : ''}>
        <input class="mfolder" id="folder" list="folders" value="${esc(d.folder || '')}" placeholder="폴더" ${d.deleted ? 'disabled' : ''}>
        <datalist id="folders">${folders.map((f) => `<option value="${esc(f)}">`).join('')}</datalist>
        <span class="msave" id="metaSave">${ago(d.updated)} 저장됨</span>
      </div>
      <div class="mtools">
        ${d.deleted ? '<button class="btn line small" id="restore" type="button">되살리기</button><button class="btn danger small" id="purge" type="button">완전히 지우기</button>'
    : `<button class="btn plain small" id="mExport" type="button">내보내기</button>
        <button class="btn plain small" id="mMok" type="button">목행성으로 보내기</button>
        <button class="btn plain small" id="mAsk" type="button">반장에게 맡기기</button>
        <button class="btn plain small" id="mDoc" type="button">글 문서로 만들기</button>
        <button class="btn plain small" id="mCopy" type="button">개요 복사</button>
        <button class="btn plain small" id="trash" type="button">휴지통으로</button>`}
        <span class="mhelp">Tab 하위 · Enter 같은 줄 · F2 고치기 · Space 접기 · 끌어서 옮기기</span>
      </div>
      <div class="mbox" id="ed"></div></div>`;
    $('wrap').classList.add('editing', 'mapmode');
    const mm = KkumMap.mount($('ed'), { map: d.content.map, readOnly: !!d.deleted, toast, onChange: () => { S.dirty = true; queueSave(); } });
    S.ed = { getContent: () => { const m = mm.getMap(); return { version: 1, kind: 'mindmap', map: m }; }, focus: () => mm.focus(), destroy: () => mm.destroy(), mm };
    if (!d.deleted) {
      $('title').addEventListener('input', () => { S.dirty = true; queueSave(); });
      $('title').addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); mm.focus(); } });
      $('folder').addEventListener('change', () => { S.dirty = true; queueSave(0); });
      $('trash').addEventListener('click', async () => { await save(); await api('PUT', `/docs/${d.id}`, { deleted: true }); toast('휴지통으로 옮겼습니다.'); closeDoc(); loadList(); });
      $('mExport').addEventListener('click', () => exportSheet(mm, () => ($('title').value.trim() || d.title)));
      $('mMok').addEventListener('click', () => mokSheet(mm));
      $('mAsk').addEventListener('click', () => askSheet(mm, d));
      $('mDoc').addEventListener('click', async () => {
        await save();
        const md = KkumMD.mapToOutline(mm.getMap());
        await createDoc({ title: ($('title').value.trim() || d.title).replace(/ \(마인드맵\)$/, ''), folder: d.folder, content: KkumMD.fromMarkdown(md.replace(/^# .*\n?/, '')) });
        toast('마인드맵 가지를 목록 글로 옮긴 문서를 만들었습니다.');
      });
      $('mCopy').addEventListener('click', async () => { try { await navigator.clipboard.writeText(KkumMD.mapToOutline(mm.getMap())); toast('개요(마크다운)로 복사했습니다.'); } catch (e) { toast('복사하지 못했습니다.'); } });
    } else {
      $('restore').addEventListener('click', async () => { await api('PUT', `/docs/${d.id}`, { deleted: false }); toast('되살렸습니다.'); S.view = 'all'; markTabs(); await loadList(); open(d.id); });
      $('purge').addEventListener('click', async () => { if (!confirm('이 마인드맵을 완전히 지울까요? 되돌릴 수 없습니다.')) return; await api('DELETE', `/docs/${d.id}`); toast('완전히 지웠습니다.'); closeDoc(); loadList(); });
    }
    $('back').addEventListener('click', async () => { if (S.dirty) await save(); closeDoc(); loadList(); });
    drawList();
    setTimeout(() => (opt.focus ? $('title').focus() : mm.focus()), 30);
  }

  /* 작은 창 */
  function sheet(title, html, onReady) {
    const w = document.createElement('div'); w.className = 'sheet-bg';
    w.innerHTML = `<div class="sheet"><div class="sh-h"><b>${esc(title)}</b><button type="button" class="sh-x" aria-label="닫기">×</button></div><div class="sh-b">${html}</div></div>`;
    document.body.appendChild(w);
    const close = () => w.remove();
    w.addEventListener('click', (e) => { if (e.target === w || e.target.closest('.sh-x')) close(); });
    onReady(w.querySelector('.sh-b'), close);
    return close;
  }
  function download(name, data, type) {
    const blob = data instanceof Blob ? data : new Blob([data], { type: type || 'text/plain;charset=utf-8' });
    const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name; document.body.appendChild(a); a.click();
    setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
  }
  const safeName = (t) => (String(t || '마인드맵').replace(/[\\/:*?"<>|]+/g, ' ').trim().slice(0, 60) || '마인드맵');

  function exportSheet(mm, titleFn) {
    sheet('내보내기', `<div class="sh-list">
        <button type="button" data-x="png"><b>그림 (PNG)</b><span>카톡·문서에 바로 붙이는 그림</span></button>
        <button type="button" data-x="svg"><b>그림 (SVG)</b><span>크게 늘려도 깨지지 않는 그림</span></button>
        <button type="button" data-x="mm"><b>FreeMind (.mm)</b><span>다른 마인드맵 프로그램에서 열기 (XMind·Freeplane 등)</span></button>
        <button type="button" data-x="opml"><b>OPML (.opml)</b><span>개요 프로그램·워크플로위 등</span></button>
        <button type="button" data-x="md"><b>마크다운 (.md)</b><span>제목·목록 글</span></button>
        <button type="button" data-x="txt"><b>들여쓴 글 (.txt)</b><span>씽크와이즈 [텍스트 가져오기]에 쓸 수 있는 탭 들여쓰기 글</span></button>
      </div>`, (b, close) => {
      b.addEventListener('click', async (e) => {
        const x = e.target.closest('[data-x]'); if (!x) return;
        const map = mm.getMap(); const n = safeName(titleFn());
        try {
          if (x.dataset.x === 'png') download(n + '.png', await mm.exportPNG(2));
          else if (x.dataset.x === 'svg') download(n + '.svg', mm.exportSVG(), 'image/svg+xml');
          else if (x.dataset.x === 'mm') download(n + '.mm', KkumMapIO.toFreeMind(map), 'application/xml');
          else if (x.dataset.x === 'opml') download(n + '.opml', KkumMapIO.toOPML(map), 'text/xml');
          else if (x.dataset.x === 'md') download(n + '.md', KkumMapIO.toMarkdown(map), 'text/markdown;charset=utf-8');
          else if (x.dataset.x === 'txt') download(n + '.txt', '\ufeff' + KkumMapIO.toTabText(map));
          close();
        } catch (err) { toast(err.message); }
      });
    });
  }

  /* 가져오기: 씽크와이즈 XML·텍스트, FreeMind, XMind, OPML, 마크다운 */
  function importSheet() {
    sheet('마인드맵 가져오기', `<div class="sh-drop" id="drop"><b>파일을 여기에 끌어 놓거나 눌러서 고르세요</b>
        <span>씽크와이즈: [파일] → [다른 이름으로 저장] → <b>XML (*.xml)</b>이 가장 정확합니다. 텍스트(*.txt)도 됩니다.</span>
        <span>그 밖에 FreeMind·Freeplane(.mm), XMind(.xmind), OPML, 마크다운(.md), 들여쓴 글(.txt)을 읽습니다.</span>
        <span>백업 압축 파일 안의 <b>전체원본.json</b>을 넣으면 백업을 통째로 되살립니다.</span>
        <input type="file" id="pick" accept=".xml,.txt,.mm,.xmind,.opml,.md,.markdown,.rtf,.json" multiple hidden></div>
      <div class="sh-or">또는 개요 글을 붙여 넣기</div>
      <textarea id="paste" rows="6" placeholder="중심 주제&#10;&#9;큰 가지&#10;&#9;&#9;작은 가지&#10;(탭·공백 들여쓰기, - 목록, # 제목 모두 됩니다)"></textarea>
      <div class="sh-act"><button class="btn" id="pasteGo" type="button">붙여 넣은 글로 만들기</button></div>`, (b, close) => {
      const drop = b.querySelector('#drop'); const pick = b.querySelector('#pick');
      drop.addEventListener('click', () => pick.click());
      drop.addEventListener('dragover', (e) => { e.preventDefault(); drop.classList.add('on'); });
      drop.addEventListener('dragleave', () => drop.classList.remove('on'));
      drop.addEventListener('drop', (e) => { e.preventDefault(); drop.classList.remove('on'); close(); importFiles(e.dataTransfer.files); });
      pick.addEventListener('change', () => { close(); importFiles(pick.files); });
      b.querySelector('#pasteGo').addEventListener('click', async () => {
        const t = b.querySelector('#paste').value; if (!t.trim()) { toast('개요 글을 붙여 넣어 주세요.'); return; }
        try { const r = KkumMapIO.parse(t, ''); close(); await createMap({ title: r.title, map: r.map }); toast(`가지 ${r.count}개로 마인드맵을 만들었습니다.`); } catch (e) { toast(e.message); }
      });
    });
  }
  async function importFiles(files) {
    let last = null; let n = 0;
    for (const f of Array.from(files || [])) {
      if (/\.json$/i.test(f.name)) {   // 백업의 전체원본.json 되살리기
        try {
          const list = KkumBackup.parseBackup(JSON.parse(await f.text()));
          if (!list || !list.length) throw new Error('꿈맵·꿈문서 백업 파일(전체원본.json)이 아닙니다.');
          if (!confirm(`백업에 들어 있는 ${list.length}개를 되살릴까요? (지금 있는 문서는 그대로 두고 새로 만듭니다)`)) continue;
          for (const d of list) { const r = await api('POST', '/docs', { title: d.title, folder: d.folder, content: d.content, text: KkumMD.toText(d.content) }); last = r.id; n += 1; }
          toast(`백업에서 ${list.length}개를 되살렸습니다.`, 4000);
        } catch (e) { toast(`${f.name}: ${e.message}`, 6000); }
        continue;
      }
      try {
        const r = await KkumMapIO.importFile(f);
        const res = await api('POST', '/docs', { title: r.title, folder: '가져온 마인드맵', content: { version: 1, kind: 'mindmap', map: r.map }, text: KkumMD.mapToText(r.map) });
        last = res.id; n += 1;
        toast(`${f.name}: ${r.format} 형식, 가지 ${r.count}개를 가져왔습니다.`, 4000);
      } catch (e) { toast(`${f.name}: ${e.message}`, 6000); }
    }
    if (last) { S.view = 'all'; markTabs(); await loadList(); await open(last); if (n > 1) toast(`마인드맵 ${n}개를 가져왔습니다.`); }
  }

  /* 목행성으로 보내기: 고른 가지(없으면 전체)를 꿈일·세부 꿈일로 */
  async function growth(method, path, body) {
    const r = await fetch('/api/account/v1/growth/' + path, { method, credentials: 'same-origin', headers: Object.assign({ Accept: 'application/json' }, body ? { 'Content-Type': 'application/json' } : {}), body: body ? JSON.stringify(body) : undefined });
    let d = null; try { d = await r.json(); } catch (e) { /* */ }
    if (!r.ok) throw new Error((d && d.message) || `목행성에 저장하지 못했습니다 (${r.status}).`);
    return d;
  }
  const dayStr = (t) => { const d = new Date(t); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
  const toStart = (s) => new Date(s + 'T00:00:00+09:00').toISOString();
  const toEnd = (s) => new Date(s + 'T23:59:59+09:00').toISOString();
  async function mokSheet(mm) {
    const map = mm.getMap(); const sel = mm.selected();
    let boot;
    try { boot = await growth('GET', 'bootstrap'); } catch (e) { toast(e.message); return; }
    const projects = boot.projects || [];
    const whole = !sel || sel.id === map.root.id;
    const top = whole ? map.root : sel;
    const count = (n) => 1 + (n.children || []).reduce((a, c) => a + count(c), 0);
    const today = dayStr(Date.now());
    sheet('목행성으로 보내기', `<p class="sh-p">${whole ? `마인드맵 전체(<b>${esc(map.root.text)}</b>)` : `고른 가지 <b>${esc(sel.text)}</b>`}의 가지 ${whole ? count(map.root) - 1 : count(sel)}개를 목행성 꿈일로 만듭니다. 이미 보낸 가지는 이름·기간만 고칩니다.</p>
      <label class="sh-l">어느 목행성에 넣을까요?</label>
      <select id="proj"><option value="new">＋ 새 목행성 “${esc(top.text)}”</option>${projects.map((p) => `<option value="${p.id}">${esc(p.name)}</option>`).join('')}</select>
      <label class="sh-l">날짜가 없는 가지의 기간</label>
      <div class="sh-row"><input type="date" id="ds" value="${today}"><span>~</span><input type="date" id="de" value="${dayStr(Date.now() + 13 * 86400000)}"></div>
      <p class="sh-s">가지에 날짜를 넣어 두면(메모 → 시작·끝) 그 날짜를 씁니다. 날짜 없는 하위 가지는 위 가지 기간을 순서대로 나눠 갖습니다.</p>
      <div class="sh-act"><button class="btn" id="go" type="button">보내기</button></div>`, (b, close) => {
      b.querySelector('#go').addEventListener('click', async () => {
        const btn = b.querySelector('#go'); btn.disabled = true; btn.textContent = '보내는 중…';
        const ds = b.querySelector('#ds').value || today; let de = b.querySelector('#de').value || ds; if (de < ds) de = ds;
        try {
          let projectId = b.querySelector('#proj').value;
          if (projectId === 'new') { const p = await growth('POST', 'projects', { name: top.text.slice(0, 120), color: '#278a73' }); projectId = p.id; }
          projectId = Number(projectId);
          let made = 0; let fixed = 0;
          // 날짜 나누기: 하위 가지 n개가 부모 기간을 순서대로 나눔
          const split = (s, e, n, i) => { const a = Date.parse(s); const z = Date.parse(e); const span = Math.max(0, (z - a) / 86400000) + 1; const per = span / n; const st = Math.floor(per * i); const en = Math.max(st, Math.ceil(per * (i + 1)) - 1); return [dayStr(a + st * 86400000), dayStr(a + en * 86400000)]; };
          const send = async (n, parentDream, s, e) => {
            const s1 = n.start || s; const e1 = n.end && n.end >= s1 ? n.end : (n.start ? n.start : e);
            const body = { title: (n.text || '(이름 없음)').slice(0, 200), startsAt: toStart(s1), endsAt: toEnd(e1), note: (n.note || '').slice(0, 2000), status: '진행' };
            if (n.dreamId) {
              try { await growth('PATCH', 'dreams/' + n.dreamId, body); fixed += 1; } catch (err) { n.dreamId = null; }
            }
            if (!n.dreamId) { const r = await growth('POST', 'dreams', Object.assign({ projectId, parentId: parentDream || null }, body)); n.dreamId = r.id; made += 1; }
            n.start = n.start || s1; n.end = n.end || e1;
            const kids = n.children || [];
            for (let i = 0; i < kids.length; i++) { const [a, z] = split(s1, e1, kids.length, i); await send(kids[i], n.dreamId, a, z); }
          };
          // 전체를 보내면 중심 주제 = 목행성, 큰 가지부터 꿈일
          if (whole) { const kids = map.root.children || []; for (let i = 0; i < kids.length; i++) { const [a, z] = split(ds, de, kids.length, i); await send(kids[i], null, a, z); } }
          else await send(sel, null, ds, de);
          // 보낸 결과(연결 표시·날짜)를 마인드맵에 남김
          const byId = new Map(); const collect = (n) => { byId.set(n.id, n); (n.children || []).forEach(collect); }; collect(map.root);
          mm.update((live) => { const walk = (n) => { const src = byId.get(n.id); if (src) { if (src.dreamId) n.dreamId = src.dreamId; if (src.start) n.start = src.start; if (src.end) n.end = src.end; } (n.children || []).forEach(walk); }; walk(live.root); });
          close();
          toast(`목행성에 꿈일 ${made}개를 만들고 ${fixed}개를 고쳤습니다.`, 4000);
        } catch (err) { btn.disabled = false; btn.textContent = '보내기'; toast(err.message, 5000); }
      });
    });
  }

  /* 반장에게 맡기기: 드림퀘스트온 대화로 가지 내용을 넘김 */
  function askSheet(mm, d) {
    const sel = mm.selected(); const map = mm.getMap();
    const part = sel && sel.id !== map.root.id ? sel : map.root;
    const outline = KkumMD.mapToOutline({ root: part });
    sheet('반장에게 맡기기', `<p class="sh-p"><b>${esc(part.text)}</b> 가지를 드림퀘스트온 반장에게 넘깁니다. 반장이 일정을 잡고, 필요하면 여러 AI에게 나눠 맡깁니다.</p>
      <label class="sh-l">부탁할 말</label>
      <textarea id="ask" rows="3">이 마인드맵 가지 내용대로 할 일을 정리해서 목행성에 일정으로 넣고, 필요한 작업을 맡겨 줘.</textarea>
      <label class="sh-l">넘길 가지</label><pre class="sh-pre">${esc(outline)}</pre>
      <div class="sh-act"><button class="btn" id="go" type="button">보내기</button></div>`, (b, close) => {
      b.querySelector('#go').addEventListener('click', async () => {
        const text = `${b.querySelector('#ask').value.trim()}\n\n[마인드맵: ${d.title}]\n${outline}`;
        try { await api('POST', '/messages', { thread: 'main', role: 'user', text }); close(); toast('반장에게 보냈습니다. 드림퀘스트온 대화에서 답을 볼 수 있습니다.', 4000); }
        catch (e) { toast(e.message); }
      });
    });
  }
  /* ---------- 백업: 전체 내려받기 · 구글 드라이브 · 원드라이브 ---------- */
  async function allDocs() {
    if (S.local) return lload().filter((d) => !d.deleted);
    return (await api('GET', '/docs/export')).docs || [];
  }
  async function makeZip() {
    if (S.dirty) await save();
    const docs = await allDocs();
    const b = KkumBackup.buildFiles(docs);
    return { blob: new Blob([KkumBackup.zip(b.files)], { type: 'application/zip' }), name: b.name, maps: b.maps, texts: b.texts };
  }
  async function downloadAll() {
    try { toast('백업 파일을 만드는 중입니다…'); const z = await makeZip(); download(z.name, z.blob); toast(`마인드맵 ${z.maps}개·문서 ${z.texts}개를 압축 파일로 내려받았습니다.`, 4000); }
    catch (e) { toast(e.message, 5000); }
  }
  const GCLIENT_ID = '330010658417-2bfm6ogv9s3n9mgtgac1libsqu6p26pp.apps.googleusercontent.com';   // 목행성 간트와 같은 구글 앱
  const GDRIVE_SCOPE = 'https://www.googleapis.com/auth/drive.file';   // 이 앱이 만든 파일만 다룹니다
  const MSCLIENT_ID = '';   // 마이크로소프트 앱 등록 후 넣으면 원드라이브가 켜집니다
  const DRIVE_NAME = '꿈맵·꿈문서 백업.zip';
  const BK = { on: '', last: 0, tok: null, exp: 0, busy: false, timer: null, note: '' };
  try { BK.on = localStorage.getItem('kkum.drive') || ''; BK.last = Number(localStorage.getItem('kkum.drivelast')) || 0; } catch (e) { /* */ }
  function gsi() {
    return new Promise((res, rej) => {
      if (window.google && google.accounts && google.accounts.oauth2) return res();
      const el = document.createElement('script'); el.src = 'https://accounts.google.com/gsi/client'; el.async = true;
      el.onload = () => res(); el.onerror = () => rej(new Error('구글 연결 도구를 불러오지 못했습니다.')); document.head.append(el);
    });
  }
  async function gToken(interactive) {
    if (BK.tok && Date.now() < BK.exp - 60000) return BK.tok;
    await gsi();
    return new Promise((resolve, reject) => {
      const tc = google.accounts.oauth2.initTokenClient({
        client_id: GCLIENT_ID, scope: GDRIVE_SCOPE,
        callback: (r) => { if (r.error) return reject(new Error('구글 드라이브 연결을 허락받지 못했습니다.')); BK.tok = r.access_token; BK.exp = Date.now() + (Number(r.expires_in) || 3600) * 1000; resolve(BK.tok); },
        error_callback: () => reject(new Error('연결 창이 닫혔거나 막혔습니다. 팝업을 허용하고 다시 눌러 주세요.')),
      });
      tc.requestAccessToken({ prompt: interactive ? '' : 'none' });
    });
  }
  async function gUpload(tok, blob) {
    const H = { Authorization: 'Bearer ' + tok };
    const q = encodeURIComponent(`name='${DRIVE_NAME}' and trashed=false`);
    const f = await fetch('https://www.googleapis.com/drive/v3/files?q=' + q + '&fields=files(id)&spaces=drive', { headers: H });
    if (!f.ok) throw new Error(`구글 드라이브에 올리지 못했습니다 (${f.status}).`);
    const id = ((await f.json()).files || [])[0];
    let r;
    if (id) r = await fetch(`https://www.googleapis.com/upload/drive/v3/files/${id.id}?uploadType=media`, { method: 'PATCH', headers: Object.assign({ 'Content-Type': 'application/zip' }, H), body: blob });
    else {
      const bd = 'kkumbk' + Date.now();
      const body = new Blob([`--${bd}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${JSON.stringify({ name: DRIVE_NAME, mimeType: 'application/zip' })}\r\n--${bd}\r\nContent-Type: application/zip\r\n\r\n`, blob, `\r\n--${bd}--`]);
      r = await fetch('https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart', { method: 'POST', headers: Object.assign({ 'Content-Type': 'multipart/related; boundary=' + bd }, H), body });
    }
    if (!r.ok) throw new Error(`구글 드라이브에 올리지 못했습니다 (${r.status}).`);
  }
  async function driveRun(interactive) {
    if (BK.on !== 'g' || BK.busy) return;
    BK.busy = true; clearTimeout(BK.timer);
    try {
      const tok = await gToken(interactive);
      const z = await makeZip();
      await gUpload(tok, z.blob);
      BK.last = Date.now(); BK.note = ''; try { localStorage.setItem('kkum.drivelast', String(BK.last)); } catch (e) { /* */ }
      if (interactive) toast(`구글 드라이브에 “${DRIVE_NAME}”으로 보관했습니다.`, 4000);
    } catch (e) { BK.note = e.message; if (interactive) toast(e.message, 5000); }
    BK.busy = false; driveLabel();
  }
  // 고칠 때마다 바로 올리지 않고, 마지막으로 고친 뒤 5분이 지나면 한 번 올립니다.
  function driveSoon() { if (BK.on !== 'g') return; clearTimeout(BK.timer); BK.timer = setTimeout(() => driveRun(false), 5 * 60000); }
  function driveLabel() {
    const b = $('mDrive'); if (!b) return;
    if (BK.on !== 'g') { b.textContent = '구글 드라이브 자동 보관 켜기'; return; }
    b.textContent = `구글 드라이브 자동 보관: 켜짐${BK.last ? ` · ${ago(BK.last)} 보관` : ''}${BK.note ? ' · 다시 연결 필요' : ''} (누르면 지금 보관)`;
  }
  function driveSheet() {
    sheet('자동 보관', `<p class="sh-p">마인드맵과 꿈문서 전체를 압축 파일 하나(<b>${DRIVE_NAME}</b>)로 드라이브에 보관합니다. 고친 뒤 5분이 지나면 자동으로 새로 덮어씁니다. 드라이브가 예전 판을 30일 동안 보관합니다.</p>
      <div class="sh-list">
        <button type="button" data-d="g"><b>구글 드라이브 ${BK.on === 'g' ? '(켜짐) — 지금 보관하기' : '켜기'}</b><span>이 앱이 만든 파일만 다루는 권한만 요청합니다.${BK.last ? ` 마지막 보관: ${ago(BK.last)}` : ''}${BK.note ? ` · ${esc(BK.note)}` : ''}</span></button>
        <button type="button" data-d="m" ${MSCLIENT_ID ? '' : 'disabled'}><b>원드라이브 ${MSCLIENT_ID ? '켜기' : '(준비 중)'}</b><span>${MSCLIENT_ID ? '' : '마이크로소프트 앱 등록을 마치면 켤 수 있습니다. 목행성 간트의 원드라이브 백업과 함께 열립니다.'}</span></button>
        ${BK.on ? '<button type="button" data-d="off"><b>자동 보관 끄기</b><span>드라이브에 있는 파일은 지우지 않습니다.</span></button>' : ''}
      </div>`, (b, close) => {
      b.addEventListener('click', async (e) => {
        const x = e.target.closest('[data-d]'); if (!x || x.disabled) return;
        if (x.dataset.d === 'off') { BK.on = ''; try { localStorage.removeItem('kkum.drive'); } catch (er) { /* */ } close(); driveLabel(); toast('자동 보관을 껐습니다.'); return; }
        if (x.dataset.d === 'g') { BK.on = 'g'; try { localStorage.setItem('kkum.drive', 'g'); } catch (er) { /* */ } close(); await driveRun(true); }
      });
    });
  }

  async function createMap(init = {}) {
    if (S.dirty) await save();
    const map = init.map || KkumMap.newMap(init.title || '중심 주제');
    const content = { version: 1, kind: 'mindmap', map };
    const r = await api('POST', '/docs', { title: init.title || map.root.text || '새 마인드맵', folder: init.folder || '', content, text: KkumMD.mapToText(map) });
    if (MODE !== 'map' && S.view !== 'maps') S.view = 'all';
    markTabs(); S.q = ''; $('q').value = '';
    await loadList(); await open(r.id);   // 새 마인드맵은 바로 가지를 칠 수 있게 지도에 초점
  }
  function closeDoc() {
    if (S.ed) S.ed.destroy(); S.ed = null; S.cur = null;
    $('pane').innerHTML = MODE === 'map' ? '<div class="empty">왼쪽에서 마인드맵을 고르거나 새로 만들어 주세요.<br>씽크와이즈 파일은 XML로 저장해서 [가져오기]에 넣으면 됩니다.</div>' : '<div class="empty">왼쪽에서 문서를 고르거나 새 문서를 만들어 주세요.</div>';
    $('wrap').classList.remove('editing', 'mapmode');
    history.replaceState(null, '', location.pathname + location.search);
  }
  function queueSave(ms = 900) { clearTimeout(S.timer); setSave('저장 중…'); S.timer = setTimeout(save, ms); }
  async function save() {
    clearTimeout(S.timer);
    if (!S.cur || !S.ed || S.cur.deleted || !S.dirty) return;
    if (S.saving) { S.timer = setTimeout(save, 400); return; }
    S.saving = true; S.dirty = false;
    const content = S.ed.getContent();
    const title = ($('title') && $('title').value.trim()) || '제목 없음';
    const folder = $('folder') ? $('folder').value.trim() : '';
    try {
      const r = await api('PUT', `/docs/${S.cur.id}`, { title, folder, content, text: KkumMD.toText(content), baseVersion: S.cur.version });
      S.cur.version = r.version; S.cur.updated = r.updated; S.cur.title = title; S.cur.folder = folder;
      const li = S.docs.find((x) => x.id === S.cur.id); if (li) { li.title = title; li.folder = folder; li.updated = r.updated; }
      setSave('저장됨');
      drawList(); driveSoon();
    } catch (e) {
      if (e.code === 'conflict') {
        setSave('다른 곳에서 고침', true);
        if (confirm('다른 기기에서 이 문서를 먼저 고쳤습니다.\n[확인]: 새로 불러오기 (지금 고친 내용은 사라짐)\n[취소]: 지금 내용으로 덮어쓰기')) { open(S.cur.id); }
        else { S.cur.version = e.data.version; S.dirty = true; S.saving = false; return save(); }
      } else { setSave('저장 못 함', true); S.dirty = true; toast(e.message); }
    }
    S.saving = false;
  }
  async function createDoc(init = {}) {
    if (S.dirty) await save();
    const content = init.content || { version: 1, blocks: [{ id: KkumMD.uid(), type: 'p', html: '' }] };
    const r = await api('POST', '/docs', { title: init.title || '제목 없음', folder: init.folder || '', content, text: KkumMD.toText(content) });
    S.view = 'all'; markTabs(); S.q = ''; $('q').value = '';
    await loadList(); await open(r.id, { focus: !init.title });
  }

  /* ---------- 화면 조작 ---------- */
  function markTabs() { document.querySelectorAll('#tabs [data-v]').forEach((b) => b.classList.toggle('on', b.dataset.v === S.view)); }
  document.querySelectorAll('[data-v]').forEach((b) => b.addEventListener('click', async () => { $('menu').hidden = true; S.view = b.dataset.v; markTabs(); if (S.dirty) await save(); closeDoc(); loadList().catch((e) => toast(e.message)); }));
  $('burger').addEventListener('click', () => { $('menu').hidden = !$('menu').hidden; });
  const newOne = () => (MODE === 'map' || S.view === 'maps' ? createMap() : createDoc()).catch((e) => toast(e.message));
  $('new').addEventListener('click', newOne);
  $('mNew').addEventListener('click', () => { $('menu').hidden = true; newOne(); });
  const on = (id, fn) => { const el = $(id); if (el) el.addEventListener('click', () => { $('menu').hidden = true; fn(); }); };
  on('mNewMap', () => createMap().catch((e) => toast(e.message)));
  on('mImport', importSheet);
  on('mZip', downloadAll);
  on('mDrive', driveSheet);
  driveLabel();
  on('imp', importSheet);
  // 파일을 창에 끌어 놓으면 마인드맵으로 가져오기
  document.addEventListener('dragover', (e) => { if (e.dataTransfer && [...e.dataTransfer.types].includes('Files') && !e.target.closest('.kk')) e.preventDefault(); });
  document.addEventListener('drop', (e) => {
    if (!e.dataTransfer || !e.dataTransfer.files.length || e.target.closest('.kk') || e.target.closest('.sheet')) return;
    const ok = [...e.dataTransfer.files].filter((f) => /\.(xml|txt|mm|xmind|opml|md|markdown|rtf|json)$/i.test(f.name));
    if (!ok.length) return; e.preventDefault(); importFiles(ok);
  });
  let qt = null;
  $('q').addEventListener('input', () => { clearTimeout(qt); qt = setTimeout(() => { S.q = $('q').value.trim(); if (S.view === 'trash') { S.view = 'all'; markTabs(); } loadList().catch((e) => toast(e.message)); }, 300); });
  window.addEventListener('beforeunload', (e) => { if (S.dirty) { save(); e.preventDefault(); e.returnValue = ''; } });
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden' && S.dirty) save(); });
  document.addEventListener('keydown', (e) => { if ((e.ctrlKey || e.metaKey) && e.key === 's') { e.preventDefault(); S.dirty = true; save(); } });
  window.addEventListener('hashchange', () => { const id = location.hash.slice(1); if (id && (!S.cur || S.cur.id !== id)) open(id); });

  // 다른 앱(드림퀘스트온)에서 새 문서를 넘겨받는 길: /doc/#new?from=<sessionStorage key>
  function goLocal(why) {
    S.local = true;
    const bar = document.createElement('div'); bar.className = 'localbar';
    bar.innerHTML = `<span>${esc(why)} 지금 만드는 ${MODE === 'map' ? '마인드맵' : '문서'}은 <b>이 기기에만</b> 저장됩니다. 서버에 다시 연결되면 [서버로 옮기기]로 옮길 수 있습니다.</span><button class="btn small line" id="lRetry" type="button">다시 연결</button>`;
    document.querySelector('.tabs').after(bar);
    bar.querySelector('#lRetry').addEventListener('click', () => location.reload());
  }
  // 이 기기에만 저장해 둔 문서를 서버로 옮기기
  async function offerUpload() {
    const local = lload(); if (!local.length) return;
    const bar = document.createElement('div'); bar.className = 'localbar';
    bar.innerHTML = `<span>이 기기에만 저장된 문서 ${local.length}개가 있습니다.</span><button class="btn small" id="lUp" type="button">서버로 옮기기</button>`;
    document.querySelector('.tabs').after(bar);
    bar.querySelector('#lUp').addEventListener('click', async () => {
      let n = 0; const left = [];
      for (const d of local) {
        try { const r = await api('POST', '/docs', { title: d.title, folder: d.folder, content: d.content, text: d.text }); if (d.deleted) await api('PUT', `/docs/${r.id}`, { deleted: true }); n += 1; } catch (e) { left.push(d); }
      }
      lsave(left); bar.remove(); toast(`${n}개를 서버로 옮겼습니다.${left.length ? ` ${left.length}개는 옮기지 못했습니다.` : ''}`); loadList();
    });
  }
  async function boot() {
    try { await loadList(); }
    catch (e) {
      if (e.status === 401) {
        $('wrap').innerHTML = `<div class="gate" style="flex:1"><h2>로그인이 필요합니다</h2><p>목행성·드림퀘스트온과 같은 계정으로 로그인합니다.</p>
          <div class="btns"><button class="btn" id="gK" type="button">카카오로 로그인</button><button class="btn plain" id="gG" type="button">구글로 로그인</button><a class="btn line" href="/" style="text-decoration:none">목행성에서 이메일로 로그인</a><button class="btn plain" id="gL" type="button">로그인 없이 이 기기에서 쓰기</button></div></div>`;
        const go = (p) => { location.href = `/api/account/v1/auth/start/${p}?callbackURL=${encodeURIComponent(location.origin + HOME)}`; };
        $('gK').addEventListener('click', () => go('kakao')); $('gG').addEventListener('click', () => go('google'));
        $('gL').addEventListener('click', () => { location.hash = ''; sessionStorage.setItem('kkum-local', '1'); location.reload(); });
        return;
      }
      // 서버 오류(5xx)나 연결 끊김: 기다리게 하지 않고 이 기기 저장으로 바로 쓸 수 있게
      goLocal(`서버에 연결하지 못했습니다 (${e.status || '연결 끊김'}).`);
      await loadList().catch((er) => toast(er.message));
    }
    if (!S.local) offerUpload();
    if (BK.on === 'g' && Date.now() - BK.last > 6 * 3600000) setTimeout(() => driveRun(false), 8000);
    const id = location.hash.slice(1);
    if (id) open(id);
  }
  if (sessionStorage.getItem('kkum-local') === '1') { goLocal('로그인하지 않았습니다.'); }
  if ('serviceWorker' in navigator) navigator.serviceWorker.register('/sw.js').catch(() => {});
  boot();
})();
