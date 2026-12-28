/* 꿈문서 단독 앱: 문서 목록·검색·자동 저장. 저장소는 드림퀘스트온 중심 서버(/api/hub/v1/docs) */
'use strict';
(function () {
  const H = '/api/hub/v1';
  const $ = (id) => document.getElementById(id);
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const ago = (t) => { const s = Math.max(0, (Date.now() - t) / 1000); if (s < 60) return '방금'; if (s < 3600) return `${Math.floor(s / 60)}분 전`; if (s < 86400) return `${Math.floor(s / 3600)}시간 전`; return new Date(t).toLocaleDateString('ko-KR'); };
  const params = new URLSearchParams(location.search);
  if (params.get('embed') === '1') { $('top').hidden = true; document.body.classList.add('embed'); }

  const S = { view: 'all', docs: [], cur: null, ed: null, saving: false, dirty: false, q: '', timer: null };

  async function api(method, path, body) {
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
    const qs = S.view === 'trash' ? '?trash=1' : `?limit=${S.view === 'recent' ? 20 : 300}${S.q ? `&q=${encodeURIComponent(S.q)}` : ''}`;
    const d = await api('GET', '/docs' + qs);
    S.docs = d.docs || [];
    drawList();
  }
  function drawList() {
    const box = $('items');
    if (!S.docs.length) { box.innerHTML = `<div class="empty">${S.view === 'trash' ? '휴지통이 비어 있습니다.' : S.q ? '찾는 문서가 없습니다.' : '아직 문서가 없습니다. [＋ 새 문서]로 시작해 보세요.'}</div>`; return; }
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
  const itemHtml = (d) => `<button class="item${S.cur && S.cur.id === d.id ? ' on' : ''}" data-id="${esc(d.id)}" type="button"><div class="t">${esc(d.title || '제목 없음')}</div><div class="s">${esc(d.snippet ? d.snippet.replace(/\n/g, ' ') : '')}${d.snippet ? ' · ' : ''}${ago(d.updated)}</div></button>`;

  /* ---------- 문서 열기·저장 ---------- */
  async function open(id, opt = {}) {
    if (S.dirty) await save();
    let d;
    try { d = (await api('GET', `/docs/${encodeURIComponent(id)}`)).doc; } catch (e) { toast(e.message); return; }
    S.cur = d; S.dirty = false;
    if (location.hash !== '#' + id) history.replaceState(null, '', location.pathname + location.search + '#' + id);
    const folders = [...new Set(S.docs.map((x) => x.folder).filter(Boolean))];
    $('pane').innerHTML = `<div class="page">
      <button class="back" id="back" type="button">← 문서 목록</button>
      <input class="title" id="title" placeholder="제목 없음" value="${esc(d.title === '제목 없음' ? '' : d.title)}" ${d.deleted ? 'disabled' : ''}>
      <div class="meta"><span>폴더</span><input id="folder" list="folders" value="${esc(d.folder || '')}" placeholder="폴더 이름" ${d.deleted ? 'disabled' : ''}>
        <datalist id="folders">${folders.map((f) => `<option value="${esc(f)}">`).join('')}</datalist>
        <span id="metaSave">${ago(d.updated)} 저장됨</span><span class="sp"></span>
        <button class="btn plain small" id="copyMd" type="button">마크다운 복사</button>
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
    $('back').addEventListener('click', async () => { if (S.dirty) await save(); closeDoc(); loadList(); });
    drawList();
    if (opt.focus) setTimeout(() => $('title').focus(), 30);
  }
  function closeDoc() {
    if (S.ed) S.ed.destroy(); S.ed = null; S.cur = null;
    $('pane').innerHTML = '<div class="empty">왼쪽에서 문서를 고르거나 새 문서를 만들어 주세요.</div>';
    $('wrap').classList.remove('editing');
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
      drawList();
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
  $('new').addEventListener('click', () => createDoc().catch((e) => toast(e.message)));
  $('mNew').addEventListener('click', () => { $('menu').hidden = true; createDoc().catch((e) => toast(e.message)); });
  let qt = null;
  $('q').addEventListener('input', () => { clearTimeout(qt); qt = setTimeout(() => { S.q = $('q').value.trim(); if (S.view === 'trash') { S.view = 'all'; markTabs(); } loadList().catch((e) => toast(e.message)); }, 300); });
  window.addEventListener('beforeunload', (e) => { if (S.dirty) { save(); e.preventDefault(); e.returnValue = ''; } });
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden' && S.dirty) save(); });
  document.addEventListener('keydown', (e) => { if ((e.ctrlKey || e.metaKey) && e.key === 's') { e.preventDefault(); S.dirty = true; save(); } });
  window.addEventListener('hashchange', () => { const id = location.hash.slice(1); if (id && (!S.cur || S.cur.id !== id)) open(id); });

  // 다른 앱(드림퀘스트온)에서 새 문서를 넘겨받는 길: /doc/#new?from=<sessionStorage key>
  async function boot() {
    try { await loadList(); }
    catch (e) {
      if (e.status === 401) {
        $('wrap').innerHTML = `<div class="gate" style="flex:1"><h2>로그인이 필요합니다</h2><p>목행성·드림퀘스트온과 같은 계정으로 로그인합니다.</p>
          <div class="btns"><button class="btn" id="gK" type="button">카카오로 로그인</button><button class="btn plain" id="gG" type="button">구글로 로그인</button><a class="btn line" href="/" style="text-decoration:none">목행성에서 이메일로 로그인</a></div></div>`;
        const go = (p) => { location.href = `/api/account/v1/auth/start/${p}?callbackURL=${encodeURIComponent(location.origin + '/doc/')}`; };
        $('gK').addEventListener('click', () => go('kakao')); $('gG').addEventListener('click', () => go('google'));
        return;
      }
      $('items').innerHTML = `<div class="empty">${esc(e.message)}</div>`; return;
    }
    const id = location.hash.slice(1);
    if (id) open(id);
  }
  if ('serviceWorker' in navigator) navigator.serviceWorker.register('/sw.js').catch(() => {});
  boot();
})();
