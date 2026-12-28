/* 드림퀘스트온 허브 (휴대폰·웹): 오늘 · 대화(반장 AI) · 작업 승인
   - 데이터: /api/hub/v1 (중심 서버), 목행성 꿈일: /api/account/v1/growth (같은 로그인)
   - 실제 AI 실행은 집 PC의 드림퀘스트온 앱이 맡습니다. 여기서 보낸 요청은 PC가 켜져 있으면 바로, 꺼져 있으면 켜질 때 처리됩니다. */
'use strict';
(function () {
  const H = '/api/hub/v1';
  const G = '/api/account/v1/growth/';
  const $ = (id) => document.getElementById(id);
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const KST = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Seoul', year: 'numeric', month: '2-digit', day: '2-digit' });
  const day = (d) => KST.format(d instanceof Date ? d : new Date(d));
  const today = () => day(new Date());
  const addDays = (d, n) => { const t = new Date(`${d}T12:00:00+09:00`); t.setUTCDate(t.getUTCDate() + n); return day(t); };
  const toStart = (d) => new Date(`${d}T00:00:00+09:00`).toISOString();
  const toEnd = (d) => new Date(`${d}T23:59:59+09:00`).toISOString();
  const md = (s) => { const p = String(s || '').split('-'); return p.length === 3 ? `${Number(p[1])}/${Number(p[2])}` : s; };
  const ago = (t) => { const s = Math.max(0, (Date.now() - t) / 1000); if (s < 60) return '방금'; if (s < 3600) return `${Math.floor(s / 60)}분 전`; if (s < 86400) return `${Math.floor(s / 3600)}시간 전`; return `${Math.floor(s / 86400)}일 전`; };

  const S = {
    tab: 'chat', status: null, boot: null, bootErr: '', jobs: [], templates: null,
    msgs: [], lastMsg: 0, waitingReply: {}, job: null, jobId: null, timers: {}, sending: false,
  };

  class ApiError extends Error { constructor(status, code, msg) { super(msg || code || String(status)); this.status = status; this.code = code; } }
  async function call(method, url, body) {
    let r;
    try {
      r = await fetch(url, {
        method, credentials: 'same-origin',
        headers: Object.assign({ Accept: 'application/json' }, body !== undefined ? { 'Content-Type': 'application/json' } : {}),
        body: body !== undefined ? JSON.stringify(body) : undefined,
      });
    } catch (e) { throw new ApiError(0, 'network', '인터넷 연결을 확인해 주세요.'); }
    let d = null;
    try { d = await r.json(); } catch (e) { /* 내용 없음 */ }
    if (!r.ok) throw new ApiError(r.status, d && d.error, (d && d.message) || `요청을 처리하지 못했습니다 (${r.status}).`);
    return d || {};
  }
  const hub = (m, p, b) => call(m, H + p, b);
  const growth = (m, p, b) => call(m, G + p, b);

  function toast(t, ms = 2600) {
    const el = $('toast'); el.textContent = t; el.hidden = false;
    clearTimeout(S.timers.toast); S.timers.toast = setTimeout(() => { el.hidden = true; }, ms);
  }
  function sheet(html, onMount) {
    $('sheet').innerHTML = `<div class="in">${html}</div>`;
    $('sheet').hidden = false; $('sheetBack').hidden = false;
    if (onMount) onMount($('sheet'));
  }
  function closeSheet() { $('sheet').hidden = true; $('sheetBack').hidden = true; $('sheet').innerHTML = ''; }
  $('sheetBack').addEventListener('click', closeSheet);

  /* ---------- 데이터 ---------- */
  async function loadStatus() {
    S.status = await hub('GET', '/status');
    const pc = (S.status.devices || []).find((d) => d.online);
    const el = $('pcState');
    el.classList.toggle('on', !!pc);
    $('pcLabel').textContent = pc ? `PC 켜짐` : ((S.status.devices || []).length ? 'PC 꺼짐' : 'PC 미연결');
    el.title = pc ? `${pc.name} 실행기가 켜져 있습니다` : '요청은 PC의 드림퀘스트온 앱이 켜지면 처리됩니다';
  }
  async function loadBoot() {
    try { S.boot = await growth('GET', 'bootstrap'); S.bootErr = ''; } catch (e) { S.boot = null; S.bootErr = e.message; }
  }
  async function loadJobs() { const d = await hub('GET', '/jobs?limit=50'); S.jobs = d.jobs || []; }
  async function loadTemplates() {
    if (S.templates) return S.templates;
    try { const d = await hub('GET', '/kv/templates'); S.templates = Array.isArray(d.value) ? d.value : []; } catch (e) { S.templates = []; }
    return S.templates;
  }
  const pcOnline = () => !!(S.status && (S.status.devices || []).some((d) => d.online));
  const pcNote = () => (pcOnline() ? 'PC에 보냈습니다.' : 'PC가 꺼져 있어, 켜지면 처리됩니다.');

  /* ---------- 공통 화면 조각 ---------- */
  const STATUS = {
    ready: ['준비', ''], running: ['진행 중', 'run'], waiting: ['승인 대기', 'wait'], paused: ['일시정지', 'bad'],
    stopped: ['멈춤', ''], done: ['완료', 'done'],
  };
  const chipOf = (st) => { const s = STATUS[st] || [st || '-', '']; return `<span class="chip ${s[1]}">${esc(s[0])}</span>`; };
  function jobCard(j) {
    const sm = j.summary || {};
    const step = sm.stepName ? `${esc(sm.stepName)} · ${sm.done || 0}/${sm.total || 0}단계` : '';
    const what = j.waiting ? (sm.waitKind === 'confirm' ? '실행 전 승인을 기다립니다' : sm.waitKind === 'user' ? '결정을 기다립니다' : '결과 승인을 기다립니다') : '';
    return `<div class="card tap" data-job="${esc(j.id)}"><div class="row"><div class="grow">
      <div class="title">${esc(sm.icon || '')} ${esc(j.title)}</div>
      <div class="muted">${step}${what ? ` · ${what}` : ''} · ${ago(j.updated)}</div></div>${chipOf(j.status)}</div></div>`;
  }
  function bindJobCards(root) {
    root.querySelectorAll('[data-job]').forEach((el) => el.addEventListener('click', () => openJob(el.dataset.job)));
  }

  /* ---------- 오늘 ---------- */
  function activeDreams() {
    const b = S.boot; if (!b) return [];
    const t = today();
    const proj = Object.fromEntries((b.projects || []).map((p) => [p.id, p]));
    return (b.dreams || []).filter((d) => {
      if (d.status === '완료') return false;
      const s = day(d.starts_at), e = day(d.ends_at);
      return s <= t && t <= e;
    }).map((d) => Object.assign({}, d, { project: proj[d.project_id] }))
      .sort((a, b2) => String(a.ends_at).localeCompare(String(b2.ends_at))).slice(0, 40);
  }
  async function renderToday() {
    const v = $('view');
    const waiting = S.jobs.filter((j) => j.waiting);
    const running = S.jobs.filter((j) => j.status === 'running');
    const dreams = activeDreams();
    let h = '';
    if (!pcOnline()) h += `<div class="notice">PC의 드림퀘스트온 앱이 꺼져 있습니다. 여기서 맡긴 일과 승인은 PC가 켜지면 이어서 처리됩니다.</div>`;
    h += `<div class="btns" style="margin-top:0"><button class="btn" id="newJob" type="button">＋ 새 작업 맡기기</button><button class="btn line" id="goChat" type="button">반장에게 말하기</button></div>`;
    h += `<h2>승인 기다리는 일 ${waiting.length ? `(${waiting.length})` : ''}</h2>`;
    h += waiting.length ? waiting.map(jobCard).join('') : `<div class="muted">기다리는 일이 없습니다.</div>`;
    if (running.length) h += `<h2>진행 중</h2>${running.map(jobCard).join('')}`;
    h += `<h2>오늘 꿈일</h2>`;
    if (S.bootErr) h += `<div class="muted">목행성을 불러오지 못했습니다: ${esc(S.bootErr)}</div>`;
    else if (!dreams.length) h += `<div class="muted">오늘 기간에 걸친 꿈일이 없습니다.</div>`;
    else h += dreams.map((d) => `<div class="card tap" data-dream="${d.id}"><div class="row"><div class="grow">
      <div class="title">${d.parent_id ? '└ ' : ''}${esc(d.title)}</div>
      <div class="muted">${esc(d.project ? d.project.name : '')} · ${md(day(d.starts_at))}~${md(day(d.ends_at))}</div></div>
      <span class="chip ${d.status === '진행' || d.status === '진행중' ? 'run' : ''}">${esc(d.status || '-')}</span></div></div>`).join('');
    v.innerHTML = h;
    $('newJob').addEventListener('click', () => newJobSheet());
    $('goChat').addEventListener('click', () => go('chat'));
    bindJobCards(v);
    v.querySelectorAll('[data-dream]').forEach((el) => el.addEventListener('click', () => dreamSheet(Number(el.dataset.dream))));
  }

  function dreamSheet(id) {
    const d = (S.boot.dreams || []).find((x) => x.id === id); if (!d) return;
    const opts = (S.boot.statusOptions || ['진행', '중단', '완료']).filter((n) => n !== d.status);
    sheet(`<h3>${esc(d.title)}</h3><div class="muted">${md(day(d.starts_at))} ~ ${md(day(d.ends_at))} · 지금 상태: ${esc(d.status || '-')}</div>
      ${d.note ? `<p class="muted">${esc(d.note)}</p>` : ''}
      <label class="f">상태 바꾸기</label><div class="btns" style="margin-top:0">${opts.map((n) => `<button class="btn plain small" data-st="${esc(n)}" type="button">${esc(n)}</button>`).join('')}</div>
      <div class="btns"><button class="btn" id="dreamAI" type="button">AI에게 맡기기</button><button class="btn plain" id="dreamClose" type="button">닫기</button></div>`, (el) => {
      el.querySelectorAll('[data-st]').forEach((b) => b.addEventListener('click', async () => {
        b.disabled = true;
        try {
          await patchDream(d, { status: b.dataset.st });
          toast('상태를 바꿨습니다.'); closeSheet(); await loadBoot(); render();
        } catch (e) { toast(e.message); b.disabled = false; }
      }));
      $('dreamAI').addEventListener('click', () => { closeSheet(); newJobSheet({ title: d.title, dreamId: d.id }); });
      $('dreamClose').addEventListener('click', closeSheet);
    });
  }

  /* ---------- 목행성 쓰기 ---------- */
  async function ensureStatus(name) {
    const have = (S.boot && S.boot.statusOptions) || [];
    if (!name || have.includes(name)) return;
    try { await growth('POST', 'status-options', { name }); } catch (e) { if (e.status !== 409) throw e; }
    if (S.boot) S.boot.statusOptions = [...have, name];
  }
  async function patchDream(d, ch) {
    const status = ch.status || d.status || '진행';
    await ensureStatus(status);
    await growth('PATCH', `dreams/${d.id}`, {
      title: ch.title || d.title,
      startsAt: ch.start ? toStart(ch.start) : d.starts_at,
      endsAt: ch.end ? toEnd(ch.end) : d.ends_at,
      note: ch.note != null ? ch.note : (d.note || ''),
      status,
    });
  }

  /* ---------- 새 작업 ---------- */
  async function newJobSheet(pre = {}) {
    const tpls = await loadTemplates();
    if (!tpls.length) {
      sheet(`<h3>새 작업 맡기기</h3><div class="notice">아직 템플릿 목록이 없습니다. PC에서 드림퀘스트온 앱을 한 번 켜면 목록이 올라옵니다.</div>
        <p class="muted">그 전에도 [대화] 탭에서 반장 AI에게 말로 맡길 수 있습니다.</p><div class="btns"><button class="btn plain" id="x" type="button">닫기</button></div>`,
      () => $('x').addEventListener('click', closeSheet));
      return;
    }
    const projects = (S.boot && S.boot.projects) || [];
    const first = tpls.find((t) => t.id === pre.templateId) || tpls[0];
    const fields = (t) => (t.inputs || []).map((f) => `<label class="f">${esc(f.label)}${f.required ? ' *' : ''}</label>
      ${f.type === 'textarea' ? `<textarea class="i" data-in="${esc(f.key)}" placeholder="${esc(f.placeholder || '')}"></textarea>` : `<input class="i" data-in="${esc(f.key)}" placeholder="${esc(f.placeholder || '')}">`}`).join('');
    sheet(`<h3>새 작업 맡기기</h3>
      <label class="f">템플릿</label><select class="i" id="njT">${tpls.map((t) => `<option value="${esc(t.id)}"${t.id === first.id ? ' selected' : ''}>${esc(t.icon || '')} ${esc(t.name)}</option>`).join('')}</select>
      <div class="muted" id="njD" style="margin-top:6px">${esc(first.description || '')}</div>
      <label class="f">작업 이름</label><input class="i" id="njTitle" value="${esc(pre.title || '')}" placeholder="비우면 자동으로 정합니다">
      <div id="njF">${fields(first)}</div>
      ${pre.dreamId ? `<div class="check">◐ 이 꿈일 아래에 단계가 세부 꿈일로 들어갑니다.</div>` : `
      <label class="check"><input type="checkbox" id="njMok"> 목행성에 꿈일로 등록</label>
      <div id="njMokBox" hidden><select class="i" id="njProj">${projects.map((p) => `<option value="${p.id}">${esc(p.name)}</option>`).join('')}<option value="__new">＋ 새 목행성 만들기</option></select>
      <input class="i" id="njNewProj" placeholder="새 목행성 이름" style="margin-top:8px" hidden>
      <label class="f">기간(일)</label><input class="i" id="njDays" type="number" min="1" max="365" value="7"></div>`}
      <div class="btns"><button class="btn" id="njGo" type="button">맡기기</button><button class="btn plain" id="njX" type="button">취소</button></div>`, () => {
      const sel = $('njT');
      sel.addEventListener('change', () => {
        const t = tpls.find((x) => x.id === sel.value);
        $('njF').innerHTML = fields(t); $('njD').textContent = t.description || '';
      });
      if ($('njMok')) {
        $('njMok').addEventListener('change', () => { $('njMokBox').hidden = !$('njMok').checked; });
        $('njProj').addEventListener('change', () => { $('njNewProj').hidden = $('njProj').value !== '__new'; });
      }
      $('njX').addEventListener('click', closeSheet);
      $('njGo').addEventListener('click', async () => {
        const t = tpls.find((x) => x.id === sel.value);
        const inputs = {};
        document.querySelectorAll('[data-in]').forEach((el) => { inputs[el.dataset.in] = el.value.trim(); });
        const miss = (t.inputs || []).find((f) => f.required && !inputs[f.key]);
        if (miss) { toast(`"${miss.label}"을(를) 적어 주세요.`); return; }
        let mok = null;
        if (pre.dreamId) mok = { enabled: true, dreamId: pre.dreamId, withSteps: true };
        else if ($('njMok') && $('njMok').checked) {
          mok = { enabled: true, withSteps: true, days: Number($('njDays').value) || 7 };
          if ($('njProj').value === '__new') mok.newProjectName = $('njNewProj').value.trim() || $('njTitle').value.trim() || t.name;
          else mok.projectId = Number($('njProj').value);
        }
        $('njGo').disabled = true;
        try {
          await hub('POST', '/requests', { kind: 'job.create', payload: { templateId: t.id, title: $('njTitle').value.trim(), inputs, mok } });
          closeSheet(); toast(`작업을 맡겼습니다. ${pcNote()}`, 3500);
          setTimeout(refreshAll, 4000);
        } catch (e) { toast(e.message); $('njGo').disabled = false; }
      });
    });
  }

  /* ---------- 대화 ---------- */
  const KIND = { 'job.create': '작업 시작', 'job.action': '작업 조작', 'dream.create': '꿈일 만들기', 'dream.update': '꿈일 바꾸기', 'doc.create': '꿈문서 만들기' };
  function propHtml(m, p, i) {
    const st = (m.meta.states || {})[p.id || i];
    const stHtml = st === 'applied' ? `<div class="state ok">✓ ${m.meta.auto ? '알아서 반영했습니다' : '반영했습니다'}</div>`
      : st === 'declined' ? '<div class="state no">거절했습니다</div>'
        : st && st.indexOf('error:') === 0 ? `<div class="state err">반영하지 못했습니다: ${esc(st.slice(6))}</div>` : '';
    return `<div class="prop"><div class="kind">${esc(KIND[p.type] || p.type)}</div><div class="lab">${esc(p.label || '')}</div>
      ${p.detail ? `<div class="muted" style="white-space:pre-wrap">${esc(p.detail)}</div>` : ''}
      ${p.type === 'doc.create' && st === 'applied' ? `<a class="muted" href="/doc/">꿈문서에서 보기 →</a>` : ''}
      ${st && st.indexOf('error:') !== 0 ? stHtml : `${stHtml}<div class="btns"><button class="btn small" data-ap="${esc(m.id)}|${i}" type="button">승인</button><button class="btn plain small" data-de="${esc(m.id)}|${i}" type="button">거절</button></div>`}</div>`;
  }
  function renderChat() {
    const v = $('view');
    const auto = !(S.prefs && S.prefs.autoApply === false);
    let h = `<div class="autobar"><span>${auto ? '반장이 일정 배치와 작업 시작까지 <b>알아서 반영</b>합니다.' : '반장의 제안은 <b>승인한 것만</b> 반영합니다.'}</span>
      <button class="btn plain small" id="autoT" type="button">${auto ? '승인 후 반영으로' : '알아서 반영으로'}</button></div>`;
    h += '<div class="chat" id="chatList">';
    if (!S.msgs.length) h += `<div class="msg system">해야 할 일을 말하면 반장이 목행성 어디에 언제 넣을지 정하고, AI 팀에게 일을 나눠 맡깁니다. 예) "다이즐 한의원 제안서 금요일까지 써 줘", "노리담 색칠공부 강아지 6종 만들어 줘", "색칠공부 꿈일을 다음 주로 미뤄 줘"</div>`;
    for (const m of S.msgs) {
      if (m.role === 'user') { h += `<div class="msg user">${esc(m.text)}</div>`; continue; }
      if (m.role === 'system') { h += `<div class="msg system">${esc(m.text)}</div>`; continue; }
      const props = (m.meta && m.meta.proposals) || [];
      h += `<div class="msg assistant"><div class="who">반장${m.meta && m.meta.provider ? ` · ${esc(m.meta.provider)}` : ''}</div>${esc(m.text)}${props.map((p, i) => propHtml(m, p, i)).join('')}</div>`;
    }
    const waiting = Object.keys(S.waitingReply).length;
    if (waiting) h += `<div class="msg assistant typing">${pcOnline() ? '반장이 답을 준비하고 있습니다…' : 'PC가 꺼져 있습니다. PC가 켜지면 반장이 답합니다.'}</div>`;
    h += '</div>';
    v.innerHTML = h;
    let comp = document.querySelector('.composer');
    if (!comp) {
      comp = document.createElement('div'); comp.className = 'composer';
      comp.innerHTML = `<div class="in"><textarea id="say" rows="1" placeholder="반장에게 말하기"></textarea><button class="btn" id="sayGo" type="button">보내기</button></div>`;
      document.body.appendChild(comp);
      const ta = $('say');
      ta.addEventListener('input', () => { ta.style.height = 'auto'; ta.style.height = Math.min(140, ta.scrollHeight) + 'px'; });
      ta.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.shiftKey && !e.isComposing && window.innerWidth > 700) { e.preventDefault(); sendSay(); } });
      $('sayGo').addEventListener('click', sendSay);
    }
    $('autoT').addEventListener('click', async () => {
      const next = { ...(S.prefs || {}), autoApply: !auto };
      try { await hub('PUT', '/kv/prefs', { value: next }); S.prefs = next; toast(next.autoApply ? '이제 반장이 알아서 반영합니다.' : '이제 승인한 제안만 반영합니다.'); renderChat(); } catch (e) { toast(e.message); }
    });
    v.querySelectorAll('[data-ap]').forEach((b) => b.addEventListener('click', () => applyProposal(b, b.dataset.ap, true)));
    v.querySelectorAll('[data-de]').forEach((b) => b.addEventListener('click', () => applyProposal(b, b.dataset.de, false)));
    requestAnimationFrame(() => window.scrollTo(0, document.body.scrollHeight));
  }
  async function loadPrefs() {
    try { const d = await hub('GET', '/kv/prefs'); S.prefs = d.value || {}; } catch (e) { S.prefs = S.prefs || {}; }
  }
  async function loadMsgs(full) {
    if (full || !S.prefs) await loadPrefs();
    const d = await hub('GET', `/messages?thread=main${full || !S.lastMsg ? '' : `&after=${S.lastMsg}`}`);
    const list = d.messages || [];
    if (full || !S.lastMsg) S.msgs = list;
    else { const ids = new Set(S.msgs.map((m) => m.id)); for (const m of list) if (!ids.has(m.id)) S.msgs.push(m); }
    if (S.msgs.length) S.lastMsg = Math.max(S.lastMsg, ...S.msgs.map((m) => m.created));
    for (const m of S.msgs) if (m.role === 'assistant' && m.meta && m.meta.replyTo) delete S.waitingReply[m.meta.replyTo];
    // 반장이 실패한 요청은 기다림 표시를 지움
    for (const [mid, rid] of Object.entries(S.waitingReply)) {
      if (!rid || Date.now() - (S.timers['w' + mid] || 0) < 15000) continue;
      S.timers['w' + mid] = Date.now();
      try { const r = await hub('GET', `/requests/${rid}`); if (r.request && (r.request.status === 'failed' || r.request.status === 'cancelled')) delete S.waitingReply[mid]; } catch (e) { /* 다음에 */ }
    }
    return list.length;
  }
  async function sendSay() {
    const ta = $('say'); const text = ta.value.trim();
    if (!text || S.sending) return;
    S.sending = true; $('sayGo').disabled = true;
    try {
      const r = await hub('POST', '/messages', { thread: 'main', role: 'user', text });
      S.waitingReply[r.id] = r.requestId; S.timers['w' + r.id] = Date.now();
      ta.value = ''; ta.style.height = 'auto';
      await loadMsgs(); renderChat();
    } catch (e) { toast(e.message); }
    S.sending = false; $('sayGo').disabled = false;
  }
  async function applyProposal(btn, key, yes) {
    const [mid, iStr] = key.split('|'); const i = Number(iStr);
    const m = S.msgs.find((x) => x.id === mid); if (!m) return;
    const p = m.meta.proposals[i]; const pid = p.id || i;
    btn.closest('.btns').querySelectorAll('button').forEach((b) => { b.disabled = true; });
    let state = 'declined';
    if (yes) {
      try { await runProposal(p); state = 'applied'; } catch (e) { state = 'error:' + e.message; }
    }
    const states = Object.assign({}, m.meta.states || {}, { [pid]: state });
    try { const r = await hub('PATCH', `/messages/${mid}`, { meta: { states } }); m.meta = r.meta; } catch (e) { m.meta.states = states; }
    if (state === 'applied') toast(p.type.indexOf('job.') === 0 ? `반영했습니다. ${pcNote()}` : '목행성에 반영했습니다.');
    if (p.type.indexOf('dream.') === 0) loadBoot();
    renderChat();
  }
  async function runProposal(p) {
    if (p.type === 'job.create') {
      await hub('POST', '/requests', { kind: 'job.create', payload: { templateId: p.templateId, title: p.title || '', inputs: p.inputs || {}, request: p.request || '', mok: p.mok || null } });
      return;
    }
    if (p.type === 'job.action') {
      await hub('POST', '/requests', { kind: 'job.action', payload: { jobId: p.jobId, type: p.action, text: p.text || '' } });
      return;
    }
    if (p.type === 'doc.create') {
      const content = window.KkumMD.fromMarkdown(p.markdown || '');
      await hub('POST', '/docs', { title: p.title || '제목 없음', folder: p.folder || '', content, text: window.KkumMD.toText(content) });
      return;
    }
    if (!S.boot) await loadBoot();
    if (!S.boot) throw new Error('목행성을 불러오지 못했습니다.');
    if (p.type === 'dream.create') {
      let projectId = Number(p.projectId) || null;
      if (!projectId && p.newProjectName) {
        const pr = await growth('POST', 'projects', { name: String(p.newProjectName).slice(0, 120), color: '#278a73' });
        projectId = pr.id;
      }
      if (!projectId) throw new Error('넣을 목행성을 정하지 못했습니다.');
      const status = p.status || '진행';
      await ensureStatus(status);
      const start = p.start || today(); const end = p.end || start;
      await growth('POST', 'dreams', {
        projectId, parentId: p.parentId ? Number(p.parentId) : null, title: String(p.title || '(이름 없음)').slice(0, 200),
        startsAt: toStart(start), endsAt: toEnd(end < start ? start : end), note: String(p.note || '').slice(0, 2000), status,
      });
      return;
    }
    if (p.type === 'dream.update') {
      const d = (S.boot.dreams || []).find((x) => x.id === Number(p.dreamId));
      if (!d) throw new Error('그 꿈일을 찾지 못했습니다. 목행성에서 지워졌을 수 있습니다.');
      await patchDream(d, { title: p.title, start: p.start, end: p.end, status: p.status, note: p.note });
      return;
    }
    throw new Error('알 수 없는 제안입니다.');
  }

  /* ---------- 작업 ---------- */
  function renderJobs() {
    const v = $('view');
    v.innerHTML = `<div class="btns" style="margin-top:0"><button class="btn" id="newJob2" type="button">＋ 새 작업 맡기기</button></div><h2>작업</h2>`
      + (S.jobs.length ? S.jobs.map(jobCard).join('') : `<div class="empty">아직 올라온 작업이 없습니다. PC의 드림퀘스트온 앱에서 한 작업이 여기에 보입니다.</div>`);
    $('newJob2').addEventListener('click', () => newJobSheet());
    bindJobCards(v);
  }
  function mdHtml(src) {
    const lines = String(src || '').replace(/\r/g, '').split('\n');
    let out = ''; let list = null; let code = false; let buf = [];
    const inline = (s) => esc(s).replace(/`([^`]+)`/g, '<code>$1</code>').replace(/\*\*([^*]+)\*\*/g, '<b>$1</b>');
    const flush = () => { if (list) { out += `</${list}>`; list = null; } };
    let tbl = null;
    const flushTbl = () => {
      if (!tbl) return;
      const rows = tbl.filter((r) => !/^\s*\|?\s*:?-{2,}/.test(r)).map((r) => r.replace(/^\s*\|/, '').replace(/\|\s*$/, '').split('|').map((c) => inline(c.trim())));
      out += `<div class="tbl"><table>${rows.map((r, i) => `<tr>${r.map((c) => (i === 0 ? `<th>${c}</th>` : `<td>${c}</td>`)).join('')}</tr>`).join('')}</table></div>`;
      tbl = null;
    };
    for (const ln of lines) {
      if (!code && /^\s*\|.*\|\s*$/.test(ln)) { flush(); (tbl = tbl || []).push(ln); continue; }
      flushTbl();
      if (/^```/.test(ln)) { if (code) { out += `<pre>${esc(buf.join('\n'))}</pre>`; buf = []; code = false; } else { flush(); code = true; } continue; }
      if (code) { buf.push(ln); continue; }
      let m;
      if ((m = ln.match(/^#{1,6}\s+(.*)/))) { flush(); out += `<h4>${inline(m[1])}</h4>`; continue; }
      if ((m = ln.match(/^\s*[-*]\s+(.*)/))) { if (list !== 'ul') { flush(); out += '<ul>'; list = 'ul'; } out += `<li>${inline(m[1])}</li>`; continue; }
      if ((m = ln.match(/^\s*\d+[.)]\s+(.*)/))) { if (list !== 'ol') { flush(); out += '<ol>'; list = 'ol'; } out += `<li>${inline(m[1])}</li>`; continue; }
      flush();
      if (ln.trim()) out += `<p>${inline(ln)}</p>`;
    }
    if (code) out += `<pre>${esc(buf.join('\n'))}</pre>`;
    flushTbl(); flush();
    return out;
  }
  const ICON = { done: ['✓', 'done'], skipped: ['–', ''], running: ['…', 'run'], waiting: ['!', 'wait'], failed: ['×', 'bad'], pending: ['', ''] };
  async function openJob(id) {
    S.jobId = id; S.tab = 'jobs'; markTabs();
    $('view').innerHTML = '<div class="loading">불러오는 중입니다…</div>';
    try { const d = await hub('GET', `/jobs/${encodeURIComponent(id)}`); S.job = d.job; } catch (e) { toast(e.message); S.jobId = null; render(); return; }
    renderJob();
  }
  function renderJob() {
    const j = S.job; const d = j.data || {};
    const steps = d.steps || [];
    const cur = steps[d.currentStep || 0] || steps.find((s) => s.status === 'waiting' || s.status === 'running');
    const show = cur && (cur.output || (cur.thumbs && cur.thumbs.length) || (cur.files && cur.files.length)) ? cur
      : [...steps].reverse().find((s) => s.output);
    let h = `<button class="back" id="back" type="button">← 작업 목록</button>
      <div class="row"><div class="grow"><div class="title" style="font-size:18px">${esc(d.icon || '')} ${esc(j.title)}</div>
      <div class="muted">${esc(d.templateName || '')} · ${ago(j.updated)} 갱신</div></div>${chipOf(j.status)}</div>`;
    h += actionsHtml(j, d, cur);
    if (show) {
      h += `<h2>${esc(show.name)} 결과</h2><div class="out">${show.output ? mdHtml(show.output) : '<span class="muted">글 결과가 없습니다.</span>'}`;
      if (show.thumbs && show.thumbs.length) h += `<div class="thumbs">${show.thumbs.map((t) => `<figure><img src="${esc(t.src)}" alt="${esc(t.name)}" loading="lazy"><figcaption>${esc(t.name)}</figcaption></figure>`).join('')}</div>`;
      if (show.files && show.files.length) h += `<div class="files">파일: ${show.files.slice(0, 20).map(esc).join(', ')}${show.files.length > 20 ? ' …' : ''}</div>`;
      if (show.qa && show.qa.length) h += `<div class="qa">${show.qa.slice(-3).map((x) => `<div class="q">Q. ${esc(x.q)}</div><div>${mdHtml(x.a)}</div>`).join('')}</div>`;
      h += '</div>';
      if (show.output) h += `<div class="btns"><button class="btn line small" id="toDoc" type="button">꿈문서로 저장</button></div>`;
    }
    h += `<h2>단계</h2><div class="card"><ul class="steps">${steps.map((s, i) => {
      const ic = ICON[s.status] || ['', ''];
      return `<li><span class="ic ${ic[1]}">${ic[0] || i + 1}</span><div class="grow"><div class="title" style="font-weight:600">${esc(s.name)}</div>
        <div class="muted">${esc(s.roleLabel || '')}${s.provider ? ` · ${esc(s.provider)}` : ''}${s.status === 'waiting' ? ' · 승인 대기' : s.status === 'failed' ? ' · 실패' : ''}</div></div></li>`;
    }).join('')}</ul></div>`;
    if (d.messages && d.messages.length) {
      h += `<h2>진행 기록</h2><div class="card">${d.messages.slice(-12).reverse().map((m) => `<div class="muted" style="padding:4px 0">${esc(String(m.text || '').slice(0, 300))}</div>`).join('')}</div>`;
    }
    $('view').innerHTML = h;
    $('back').addEventListener('click', () => { S.jobId = null; S.job = null; render(); });
    if ($('toDoc')) $('toDoc').addEventListener('click', async () => {
      const content = window.KkumMD.fromMarkdown(show.output);
      try {
        const r = await hub('POST', '/docs', { title: `${j.title} — ${show.name}`, folder: j.title.slice(0, 60), content, text: window.KkumMD.toText(content) });
        toast('꿈문서로 저장했습니다.');
        setTimeout(() => { location.href = `/doc/${location.search.includes('embed=1') ? '?embed=1' : ''}#${r.id}`; }, 600);
      } catch (e) { toast(e.message); }
    });
    document.querySelectorAll('[data-act]').forEach((b) => b.addEventListener('click', () => jobAction(b.dataset.act, cur)));
  }
  function actionsHtml(j, d, cur) {
    if (!cur) return '';
    const memo = `<textarea class="i" id="memo" placeholder="메모·수정할 점·질문을 적을 수 있습니다"></textarea>`;
    if (j.status === 'waiting' && cur.status === 'waiting') {
      if (cur.confirmBefore && !cur.confirmed) {
        return `<div class="card" style="margin-top:12px"><div class="title">실행 전 승인</div><div class="muted">"${esc(cur.name)}" 단계는 실행하기 전에 승인이 필요합니다.</div>${memo}
          <div class="btns"><button class="btn" data-act="approve" type="button">실행 승인</button><button class="btn plain" data-act="skip" type="button">건너뛰기</button><button class="btn plain" data-act="ask" type="button">질문하기</button></div></div>`;
      }
      if (cur.kind === 'user') {
        return `<div class="card" style="margin-top:12px"><div class="title">결정이 필요합니다</div><div class="muted">${esc(cur.userGuide || cur.name)}</div>${memo}
          <div class="btns"><button class="btn" data-act="approve" type="button">결정 보내기</button><button class="btn plain" data-act="ask" type="button">질문하기</button></div></div>`;
      }
      return `<div class="card" style="margin-top:12px"><div class="title">결과 승인</div><div class="muted">"${esc(cur.name)}" 결과를 확인하고 승인하거나 수정을 요청합니다.</div>${memo}
        <div class="btns"><button class="btn" data-act="approve" type="button">승인</button><button class="btn line" data-act="revise" type="button">수정 요청</button><button class="btn plain" data-act="ask" type="button">질문하기</button></div></div>`;
    }
    if (j.status === 'running' || j.status === 'ready') {
      return `<div class="btns"><button class="btn danger" data-act="stop" type="button">멈추기</button></div>`;
    }
    if (j.status === 'paused' || j.status === 'stopped') {
      return `<div class="btns"><button class="btn" data-act="resume" type="button">이어서 진행</button></div>`;
    }
    return '';
  }
  async function jobAction(type, cur) {
    const memo = $('memo') ? $('memo').value.trim() : '';
    if ((type === 'revise' || type === 'ask') && !memo) { toast(type === 'ask' ? '질문을 적어 주세요.' : '수정할 점을 적어 주세요.'); return; }
    if (type === 'stop' && !confirm('이 작업을 멈출까요?')) return;
    document.querySelectorAll('[data-act]').forEach((b) => { b.disabled = true; });
    try {
      await hub('POST', '/requests', { kind: 'job.action', payload: { jobId: S.job.id, type, text: memo, stepId: cur && cur.id } });
      toast(pcNote());
    } catch (e) { toast(e.message); }
    setTimeout(() => { if (S.jobId) openJob(S.jobId); }, pcOnline() ? 5000 : 800);
  }

  /* ---------- 통합 검색 ---------- */
  function renderSearch() {
    const v = $('view');
    v.innerHTML = `<input class="i" id="sq" type="search" placeholder="문서·대화·작업·꿈일에서 찾기" value="${esc(S.sq || '')}"><div id="sr" style="margin-top:12px"></div>`;
    const q = $('sq');
    let t = null;
    q.addEventListener('input', () => { clearTimeout(t); t = setTimeout(() => doSearch(q.value.trim()), 300); });
    if (S.sq) doSearch(S.sq); else $('sr').innerHTML = '<div class="muted">꿈문서, 반장과 나눈 대화, 작업, 목행성 꿈일을 한 번에 찾습니다. 가져온 ChatGPT·Claude 대화도 꿈문서로 들어 있어 함께 찾습니다.</div>';
    setTimeout(() => q.focus(), 50);
  }
  async function doSearch(q) {
    S.sq = q; const box = $('sr'); if (!box) return;
    if (!q) { box.innerHTML = ''; return; }
    box.innerHTML = '<div class="muted">찾는 중입니다…</div>';
    let res = [];
    try { res = (await hub('GET', `/search?q=${encodeURIComponent(q)}`)).results || []; } catch (e) { box.innerHTML = `<div class="muted">${esc(e.message)}</div>`; return; }
    if (!S.boot) await loadBoot();
    const dreams = ((S.boot && S.boot.dreams) || []).filter((d) => (d.title + ' ' + (d.note || '')).includes(q)).slice(0, 15)
      .map((d) => ({ type: 'dream', id: d.id, title: d.title, sub: `${md(day(d.starts_at))}~${md(day(d.ends_at))} · ${d.status || ''}`, snippet: d.note || '' }));
    const all = [...res.filter((r) => r.type === 'doc'), ...dreams, ...res.filter((r) => r.type !== 'doc')];
    const L = { doc: '꿈문서', job: '작업', message: '대화', dream: '꿈일' };
    box.innerHTML = all.length ? all.map((r, i) => `<div class="card tap" data-r="${i}"><div class="row"><div class="grow"><div class="title">${esc(r.title || '')}</div>
      <div class="muted">${esc(r.sub || '')}${r.snippet ? ` · ${esc(String(r.snippet).replace(/\n/g, ' ').slice(0, 140))}` : ''}</div></div><span class="chip">${L[r.type]}</span></div></div>`).join('')
      : '<div class="muted">찾는 내용이 없습니다.</div>';
    box.querySelectorAll('[data-r]').forEach((el) => el.addEventListener('click', () => {
      const r = all[Number(el.dataset.r)];
      if (r.type === 'doc') location.href = `/doc/${location.search.includes('embed=1') ? '?embed=1' : ''}#${r.id}`;
      else if (r.type === 'job') openJob(r.id);
      else if (r.type === 'dream') dreamSheet(r.id);
      else go('chat');
    }));
  }

  /* ---------- 내 계정·데이터 ---------- */
  async function accountSheet() {
    let acc = null; try { acc = (await hub('GET', '/account')).account; } catch (e) { /* */ }
    const plan = acc ? ({ trial: '체험', owner: '운영자', basic: '기본', pro: '프로' }[acc.plan] || acc.plan) : '-';
    sheet(`<h3>내 계정·데이터</h3><div class="muted">${esc(S.status && S.status.user ? S.status.user.name : '')} · 요금제: ${esc(plan)}${acc && acc.plan === 'trial' ? ` (체험 ${new Date(acc.trialUntil).toLocaleDateString('ko-KR')}까지)` : ''}</div>
      <p class="muted">요금 결제는 아직 연결되지 않았습니다. 지금은 모든 기능을 제한 없이 씁니다.</p>
      <div class="btns"><a class="btn line" href="/api/hub/v1/account/export" download>내 데이터 내려받기</a></div>
      <label class="f">모든 데이터 지우기 (되돌릴 수 없음)</label><input class="i" id="delC" placeholder="모두 지우기 라고 적어 주세요">
      <div class="btns"><button class="btn danger" id="delGo" type="button">드림퀘스트온 데이터 모두 지우기</button><button class="btn plain" id="accX" type="button">닫기</button></div>
      <p class="muted">목행성 일정과 회원 정보는 지우지 않습니다. 작업·대화·꿈문서·설정만 지웁니다.</p>`, () => {
      $('accX').addEventListener('click', closeSheet);
      $('delGo').addEventListener('click', async () => {
        if ($('delC').value.trim() !== '모두 지우기') { toast('확인 문구를 정확히 적어 주세요.'); return; }
        try { await hub('POST', '/account/delete', { confirm: '모두 지우기' }); toast('모두 지웠습니다.'); closeSheet(); S.msgs = []; S.jobs = []; refreshAll(); } catch (e) { toast(e.message); }
      });
    });
  }

  /* ---------- 화면 전환·새로고침 ---------- */
  function markTabs() {
    document.querySelectorAll('.tab-scroll [data-tab]').forEach((b) => b.classList.toggle('on', b.dataset.tab === S.tab));
    const n = S.jobs.filter((j) => j.waiting).length;
    const t = document.querySelector('.tab-scroll [data-tab="today"]');
    t.innerHTML = `오늘${n ? `<span class="badge">${n}</span>` : ''}`;
    const comp = document.querySelector('.composer');
    if (comp && S.tab !== 'chat') comp.remove();
  }
  function render() {
    markTabs();
    if (S.tab === 'today') return renderToday();
    if (S.tab === 'chat') return renderChat();
    if (S.tab === 'jobs') return S.jobId && S.job ? renderJob() : renderJobs();
    if (S.tab === 'search') return renderSearch();
  }
  function go(tab) {
    S.tab = tab; S.jobId = tab === 'jobs' ? S.jobId : null;
    $('menu').hidden = true;
    if (tab === 'chat') { loadMsgs(true).then(render).catch((e) => toast(e.message)); }
    render();
  }
  document.querySelectorAll('[data-tab]').forEach((b) => b.addEventListener('click', () => { S.jobId = null; go(b.dataset.tab); }));
  document.querySelectorAll('[data-go]').forEach((b) => b.addEventListener('click', () => { location.href = b.dataset.go + (location.search.includes('embed=1') ? '?embed=1' : ''); }));
  $('burger').addEventListener('click', () => { $('menu').hidden = !$('menu').hidden; });
  $('newJobMenu').addEventListener('click', () => { $('menu').hidden = true; newJobSheet(); });
  $('myData').addEventListener('click', () => { $('menu').hidden = true; accountSheet(); });
  $('clearChat').addEventListener('click', async () => {
    $('menu').hidden = true;
    if (!confirm('반장과 나눈 대화 기록을 모두 지울까요?')) return;
    try { await hub('DELETE', '/messages?thread=main'); S.msgs = []; S.lastMsg = 0; S.waitingReply = {}; render(); } catch (e) { toast(e.message); }
  });
  $('pcState').addEventListener('click', () => {
    const ds = (S.status && S.status.devices) || [];
    toast(ds.length ? ds.map((d) => `${d.name}: ${d.online ? '켜짐' : `꺼짐 (${ago(d.lastSeen)} 마지막 연결)`}`).join(' / ') : 'PC의 드림퀘스트온 앱(0.4.0 이상)에서 목행성에 로그인하면 연결됩니다.', 4000);
  });

  async function refreshAll() {
    try {
      await Promise.all([loadStatus(), loadJobs()]);
      if (S.tab === 'today') await loadBoot();
      if (S.tab === 'chat') await loadMsgs();
      if (S.jobId) { const d = await hub('GET', `/jobs/${encodeURIComponent(S.jobId)}`); S.job = d.job; }
      const typing = (document.activeElement && /TEXTAREA|INPUT|SELECT/.test(document.activeElement.tagName) && S.tab !== 'chat') || S.tab === 'search';
      if (!typing && $('sheet').hidden) render();
    } catch (e) { if (e.status === 401) location.reload(); }
  }
  function schedule() {
    clearTimeout(S.timers.poll);
    const fast = S.tab === 'chat' && Object.keys(S.waitingReply).length;
    S.timers.poll = setTimeout(async () => {
      if (document.visibilityState === 'visible') {
        if (S.tab === 'chat') {
          try {
            const before = S.msgs.length; const waiting = Object.keys(S.waitingReply).length;
            await loadMsgs();
            if (S.msgs.length !== before || Object.keys(S.waitingReply).length !== waiting) renderChat();
          } catch (e) { /* 다음에 */ }
          if (Date.now() - (S.timers.full || 0) > 20000) { S.timers.full = Date.now(); try { await loadStatus(); } catch (e) { /* */ } }
        } else await refreshAll();
      }
      schedule();
    }, fast ? 2500 : (S.tab === 'chat' ? 5000 : 15000));
  }
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') refreshAll(); });

  function gate(msg, sub) {
    $('tabs').hidden = true;
    $('view').innerHTML = `<div class="gate"><h2>${esc(msg)}</h2><p>${esc(sub || '')}</p>
      <div class="btns"><button class="btn wide" id="gK" type="button">카카오로 로그인</button><button class="btn plain wide" id="gG" type="button">구글로 로그인</button>
      <a class="btn line wide" href="/" style="text-decoration:none">목행성에서 이메일로 로그인</a></div></div>`;
    const start = (p) => { location.href = `/api/account/v1/auth/start/${p}?callbackURL=${encodeURIComponent(location.origin + '/hub/')}`; };
    $('gK').addEventListener('click', () => start('kakao'));
    $('gG').addEventListener('click', () => start('google'));
  }

  async function boot() {
    try { await loadStatus(); }
    catch (e) {
      if (e.status === 401) return gate('로그인이 필요합니다', '목행성과 같은 계정으로 로그인합니다.');
      if (e.code === 'hub_not_configured') { $('view').innerHTML = `<div class="gate"><h2>중심 서버 준비 중</h2><p>${esc(e.message)}</p></div>`; return; }
      $('view').innerHTML = `<div class="gate"><h2>연결하지 못했습니다</h2><p>${esc(e.message)}</p><div class="btns"><button class="btn" onclick="location.reload()" type="button">다시 시도</button></div></div>`;
      return;
    }
    await Promise.all([loadJobs().catch(() => {}), loadBoot()]);
    const want = new URLSearchParams(location.search).get('tab');
    if (want && ['today', 'chat', 'jobs', 'search'].includes(want)) S.tab = want;
    if (S.tab === 'chat') await loadMsgs(true).catch(() => {});
    render(); schedule();
  }
  if ('serviceWorker' in navigator) navigator.serviceWorker.register('/sw.js').catch(() => {});
  boot();
})();
