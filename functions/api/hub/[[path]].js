// 드림퀘스트온 중심 서버 (허브)
// - 목행성과 같은 주소(/api/hub/*)에서 돌아가고, 로그인은 통합 회원 시스템을 그대로 씁니다.
// - 데이터는 Cloudflare D1(바인딩 이름 HUB)에 회원별로 저장합니다. 표는 처음 부를 때 자동으로 만듭니다.
// - 휴대폰·웹(요청·승인) ↔ PC 실행기(드림퀘스트온 앱) 사이의 요청 큐와 작업 기록을 맡습니다.
const PREFIX = '/api/hub/v1';
const DEFAULT_ACCOUNT = 'https://goodgamedu-account-service.goodgamedu-account-service.workers.dev';
const ONLINE_MS = 90 * 1000;          // 이 시간 안에 신호를 보낸 PC는 "켜짐"
const MAX_JOB_BYTES = 900 * 1024;     // 작업 기록 한 건 최대 크기
const MAX_TEXT = 20000;
const MAX_DOC_BYTES = 950 * 1024;   // 꿈문서 한 개 최대 크기(그림 포함)
const REQUEST_KINDS = ['job.create', 'job.action', 'chat', 'template.list'];
const docRow = (r, full) => {
  const o = { id: r.id, title: r.title, folder: r.folder || '', mokProject: r.mok_project, kind: r.kind || 'doc', version: r.version, deleted: !!r.deleted, created: r.created, updated: r.updated };
  if (full) { o.content = parse(r.content, null); o.text = r.text || ''; } else o.snippet = String(r.snippet || '').slice(0, 160);
  return o;
};

const SCHEMA = [
  `CREATE TABLE IF NOT EXISTS devices (id TEXT PRIMARY KEY, user TEXT NOT NULL, name TEXT, info TEXT, last_seen INTEGER)`,
  `CREATE TABLE IF NOT EXISTS projects (id TEXT PRIMARY KEY, user TEXT NOT NULL, name TEXT, folder TEXT, rules TEXT, color TEXT, created INTEGER, updated INTEGER)`,
  `CREATE TABLE IF NOT EXISTS jobs (id TEXT PRIMARY KEY, user TEXT NOT NULL, project_id TEXT, title TEXT, template TEXT, status TEXT, waiting INTEGER DEFAULT 0, summary TEXT, data TEXT, device TEXT, updated INTEGER)`,
  `CREATE TABLE IF NOT EXISTS requests (id TEXT PRIMARY KEY, user TEXT NOT NULL, kind TEXT, payload TEXT, status TEXT, result TEXT, device TEXT, created INTEGER, updated INTEGER)`,
  `CREATE TABLE IF NOT EXISTS messages (id TEXT PRIMARY KEY, user TEXT NOT NULL, thread TEXT, role TEXT, text TEXT, meta TEXT, created INTEGER)`,
  `CREATE TABLE IF NOT EXISTS kv (user TEXT NOT NULL, k TEXT NOT NULL, v TEXT, updated INTEGER, PRIMARY KEY (user, k))`,
  `CREATE TABLE IF NOT EXISTS docs (id TEXT PRIMARY KEY, user TEXT NOT NULL, title TEXT, folder TEXT, mok_project INTEGER, content TEXT, text TEXT, version INTEGER DEFAULT 1, deleted INTEGER DEFAULT 0, created INTEGER, updated INTEGER)`,
  `CREATE INDEX IF NOT EXISTS docs_user ON docs (user, deleted, updated)`,
  `CREATE TABLE IF NOT EXISTS accounts (user TEXT PRIMARY KEY, plan TEXT, trial_until INTEGER, created INTEGER)`,
  `CREATE TABLE IF NOT EXISTS sess (k TEXT PRIMARY KEY, user TEXT, exp INTEGER)`,
  `CREATE INDEX IF NOT EXISTS jobs_user ON jobs (user, updated)`,
  `CREATE INDEX IF NOT EXISTS req_user ON requests (user, status, created)`,
  `CREATE INDEX IF NOT EXISTS msg_user ON messages (user, thread, created)`,
  `CREATE INDEX IF NOT EXISTS dev_user ON devices (user)`,
  `CREATE INDEX IF NOT EXISTS proj_user ON projects (user)`,
];
let schemaReady = null;

const json = (status, obj) => new Response(JSON.stringify(obj), {
  status, headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' },
});
const fail = (status, error, message) => json(status, { error, message });
const now = () => Date.now();
const uid = () => crypto.randomUUID();
const str = (v, n = 200) => String(v == null ? '' : v).slice(0, n);
const docKind = (c) => (c && c.kind === 'mindmap' ? 'mindmap' : 'doc');
const parse = (s, d = null) => { try { return s ? JSON.parse(s) : d; } catch (e) { return d; } };

async function ensureSchema(db) {
  if (!schemaReady) {
    schemaReady = db.batch(SCHEMA.map((q) => db.prepare(q)))
      // 마인드맵 등 문서 종류 칸 (예전 표에는 없으므로 한 번 덧붙임. 이미 있으면 오류가 나도 괜찮음)
      .then(() => db.prepare('ALTER TABLE docs ADD COLUMN kind TEXT').run().catch(() => null))
      .catch((e) => { schemaReady = null; throw e; });
  }
  return schemaReady;
}

// 로그인 확인 결과를 10분 동안 기억합니다.
// PC 앱은 4초마다 일을 가져가므로, 그때마다 회원 서버(goodgamedu-accounts D1)에 물으면 하루 수백만 줄을 읽어
// D1 무료 한도(하루 500만 줄)를 넘깁니다. 같은 쿠키는 이 기억(먼저 메모리, 다음 HUB 표)으로 답합니다.
const SESS_TTL = 10 * 60 * 1000;
const memSess = new Map();
async function sessKey(cookie) {
  const parts = cookie.split(';').map((x) => x.trim()).filter((x) => /session|auth|sid/i.test(x.split('=')[0]));
  const src = (parts.length ? parts : [cookie]).sort().join(';');
  const h = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(src));
  return [...new Uint8Array(h)].map((b) => b.toString(16).padStart(2, '0')).join('');
}
async function whoAmI(request, env) {
  const cookie = request.headers.get('Cookie') || '';
  if (!cookie) return null;
  const key = await sessKey(cookie); const t = now();
  const m = memSess.get(key); if (m && m.exp > t) return m.user;
  const db = env.HUB;
  if (db) {
    try {
      await ensureSchema(db);
      const row = await db.prepare('SELECT user, exp FROM sess WHERE k = ?').bind(key).first();
      if (row && row.exp > t) { const u = parse(row.user, null); if (u && u.id) { memSess.set(key, { user: u, exp: row.exp }); return u; } }
    } catch (e) { /* 기억이 없으면 회원 서버에 물음 */ }
  }
  const u = await askAccount(cookie, env);
  if (u && !u.error) {
    const exp = t + SESS_TTL;
    if (memSess.size > 500) memSess.clear();
    memSess.set(key, { user: u, exp });
    if (db) {
      try {
        await db.prepare('INSERT OR REPLACE INTO sess (k, user, exp) VALUES (?, ?, ?)').bind(key, JSON.stringify(u), exp).run();
        if (Math.random() < 0.02) await db.prepare('DELETE FROM sess WHERE exp < ?').bind(t).run();
      } catch (e) { /* */ }
    }
  }
  return u;
}
// 통합 회원 시스템에 로그인 쿠키를 보여 주고 누구인지 확인
async function askAccount(cookie, env) {
  const base = (env.ACCOUNT_SERVICE_URL || DEFAULT_ACCOUNT).replace(/\/$/, '');
  const init = { method: 'GET', headers: { Cookie: cookie, Accept: 'application/json' } };
  let res;
  try {
    res = env.ACCOUNT ? await env.ACCOUNT.fetch(new Request(base + '/v1/me', init)) : await fetch(base + '/v1/me', init);
  } catch (e) { return { error: 'account_unreachable' }; }
  if (res.status >= 500) return { error: 'account_unreachable' };
  if (!res.ok) return null;
  let d = null;
  try { d = await res.json(); } catch (e) { return null; }
  const u = d && d.user;
  if (!u) return null;
  const id = str(u.id || u.userId || u.email, 120);
  if (!id) return null;
  return { id, name: str(u.name || u.email || '내 계정', 80) };
}

async function body(request) {
  const text = await request.text();
  if (text.length > MAX_JOB_BYTES + 4096) throw Object.assign(new Error('too_large'), { status: 413 });
  return parse(text, {}) || {};
}

function jobRow(r, full) {
  const o = {
    id: r.id, projectId: r.project_id, title: r.title, template: r.template, status: r.status,
    waiting: !!r.waiting, summary: parse(r.summary, {}), device: r.device, updated: r.updated,
  };
  if (full) o.data = parse(r.data, null);
  return o;
}
const reqRow = (r) => ({
  id: r.id, kind: r.kind, payload: parse(r.payload, {}), status: r.status, result: parse(r.result, null),
  device: r.device, created: r.created, updated: r.updated,
});
const msgRow = (r) => ({ id: r.id, thread: r.thread, role: r.role, text: r.text, meta: parse(r.meta, {}), created: r.created });

export async function onRequest({ request, env }) {
  const url = new URL(request.url);
  if (!url.pathname.startsWith(PREFIX)) return fail(404, 'not_found');
  const parts = url.pathname.slice(PREFIX.length).split('/').filter(Boolean).map(decodeURIComponent);
  const method = request.method;

  // 쓰기 요청은 같은 주소에서 온 것만 (다른 사이트가 몰래 보내는 요청 막기)
  if (method !== 'GET' && method !== 'HEAD') {
    const origin = request.headers.get('Origin');
    if (!origin || origin !== url.origin) return fail(403, 'bad_origin', '허용되지 않은 요청입니다.');
  }

  const me = await whoAmI(request, env);
  if (me && me.error) return fail(502, 'account_unreachable', '회원 서버에 연결하지 못했습니다.');
  if (!me) return fail(401, 'login_required', '로그인이 필요합니다.');

  const db = env.HUB;
  if (!db) return fail(503, 'hub_not_configured', '중심 서버 저장소(D1, 이름 HUB)가 아직 연결되지 않았습니다.');
  try { await ensureSchema(db); } catch (e) { return fail(500, 'schema_failed', '저장소를 준비하지 못했습니다.'); }

  const U = me.id;
  try {
    const [a, b, c] = parts;

    // ---------- 상태 ----------
    if (a === 'status' && method === 'GET') {
      const { results } = await db.prepare('SELECT id, name, last_seen FROM devices WHERE user = ? ORDER BY last_seen DESC LIMIT 10').bind(U).all();
      const t = now();
      return json(200, {
        ok: true, user: me, time: t,
        devices: results.map((d) => ({ id: d.id, name: d.name, lastSeen: d.last_seen, online: t - (d.last_seen || 0) < ONLINE_MS })),
      });
    }

    // ---------- PC 기기 신호 ----------
    if (a === 'devices' && b === 'heartbeat' && method === 'POST') {
      const p = await body(request);
      const id = str(p.id, 80);
      if (!id) return fail(400, 'bad_request');
      await db.prepare(`INSERT INTO devices (id, user, name, info, last_seen) VALUES (?, ?, ?, ?, ?)
        ON CONFLICT(id) DO UPDATE SET name = excluded.name, info = excluded.info, last_seen = excluded.last_seen WHERE devices.user = excluded.user`)
        .bind(id, U, str(p.name || 'PC', 80), JSON.stringify(p.info || {}).slice(0, 4000), now()).run();
      return json(200, { ok: true });
    }

    // ---------- 작은 설정 저장 (템플릿 목록 등 PC가 올려 두는 값) ----------
    if (a === 'kv' && b) {
      const k = str(b, 60);
      if (method === 'GET') {
        const r = await db.prepare('SELECT v, updated FROM kv WHERE user = ? AND k = ?').bind(U, k).first();
        return json(200, { key: k, value: r ? parse(r.v, null) : null, updated: r ? r.updated : 0 });
      }
      if (method === 'PUT') {
        const p = await body(request);
        const v = JSON.stringify(p.value === undefined ? null : p.value);
        if (v.length > 200000) return fail(413, 'too_large');
        await db.prepare(`INSERT INTO kv (user, k, v, updated) VALUES (?, ?, ?, ?)
          ON CONFLICT(user, k) DO UPDATE SET v = excluded.v, updated = excluded.updated`).bind(U, k, v, now()).run();
        return json(200, { ok: true });
      }
    }

    // ---------- 프로젝트 ----------
    if (a === 'projects') {
      if (!b && method === 'GET') {
        const { results } = await db.prepare('SELECT * FROM projects WHERE user = ? ORDER BY updated DESC LIMIT 200').bind(U).all();
        return json(200, { projects: results.map((r) => ({ id: r.id, name: r.name, folder: r.folder, rules: r.rules, color: r.color, updated: r.updated })) });
      }
      if (!b && method === 'POST') {
        const p = await body(request);
        const id = uid(); const t = now();
        await db.prepare('INSERT INTO projects (id, user, name, folder, rules, color, created, updated) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
          .bind(id, U, str(p.name || '새 프로젝트', 80), str(p.folder, 400), str(p.rules, MAX_TEXT), str(p.color || '#278a73', 20), t, t).run();
        return json(201, { id });
      }
      if (b && method === 'PATCH') {
        const p = await body(request);
        const cur = await db.prepare('SELECT * FROM projects WHERE id = ? AND user = ?').bind(b, U).first();
        if (!cur) return fail(404, 'not_found');
        await db.prepare('UPDATE projects SET name = ?, folder = ?, rules = ?, color = ?, updated = ? WHERE id = ? AND user = ?')
          .bind(str(p.name ?? cur.name, 80), str(p.folder ?? cur.folder, 400), str(p.rules ?? cur.rules, MAX_TEXT), str(p.color ?? cur.color, 20), now(), b, U).run();
        return json(200, { ok: true });
      }
      if (b && method === 'DELETE') {
        await db.prepare('DELETE FROM projects WHERE id = ? AND user = ?').bind(b, U).run();
        return json(200, { ok: true });
      }
    }

    // ---------- 작업 (PC가 올리는 진행 기록) ----------
    if (a === 'jobs') {
      if (!b && method === 'GET') {
        const limit = Math.min(100, Math.max(1, Number(url.searchParams.get('limit')) || 40));
        const { results } = await db.prepare('SELECT id, project_id, title, template, status, waiting, summary, device, updated FROM jobs WHERE user = ? ORDER BY updated DESC LIMIT ?').bind(U, limit).all();
        return json(200, { jobs: results.map((r) => jobRow(r, false)) });
      }
      if (b && method === 'GET') {
        const r = await db.prepare('SELECT * FROM jobs WHERE id = ? AND user = ?').bind(b, U).first();
        if (!r) return fail(404, 'not_found', '작업을 찾지 못했습니다.');
        return json(200, { job: jobRow(r, true) });
      }
      if (b && method === 'PUT') {
        const p = await body(request);
        const data = JSON.stringify(p.data || null);
        if (data.length > MAX_JOB_BYTES) return fail(413, 'too_large', '작업 기록이 너무 큽니다.');
        await db.prepare(`INSERT INTO jobs (id, user, project_id, title, template, status, waiting, summary, data, device, updated) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
          ON CONFLICT(id) DO UPDATE SET project_id = excluded.project_id, title = excluded.title, template = excluded.template, status = excluded.status,
            waiting = excluded.waiting, summary = excluded.summary, data = excluded.data, device = excluded.device, updated = excluded.updated
          WHERE jobs.user = excluded.user`)
          .bind(str(b, 80), U, p.projectId ? str(p.projectId, 80) : null, str(p.title, 200), str(p.template, 80), str(p.status, 20),
            p.waiting ? 1 : 0, JSON.stringify(p.summary || {}).slice(0, 8000), data, str(p.device, 80), now()).run();
        return json(200, { ok: true });
      }
      if (b && method === 'DELETE') {
        await db.prepare('DELETE FROM jobs WHERE id = ? AND user = ?').bind(b, U).run();
        return json(200, { ok: true });
      }
    }

    // ---------- 통합 검색 (문서·대화·작업) ----------
    if (a === 'search' && method === 'GET') {
      const q = str(url.searchParams.get('q') || '', 100).trim();
      if (!q) return json(200, { results: [] });
      const like = `%${q}%`;
      const [docs, msgs, jobs] = await Promise.all([
        db.prepare("SELECT id, title, folder, kind, updated, instr(text, ?) AS pos, text FROM docs WHERE user = ? AND deleted = 0 AND (title LIKE ? OR text LIKE ?) ORDER BY updated DESC LIMIT 30").bind(q, U, like, like).all(),
        db.prepare("SELECT id, role, text, created FROM messages WHERE user = ? AND text LIKE ? ORDER BY created DESC LIMIT 20").bind(U, like).all(),
        db.prepare("SELECT id, title, status, summary, updated FROM jobs WHERE user = ? AND (title LIKE ? OR summary LIKE ?) ORDER BY updated DESC LIMIT 20").bind(U, like, like).all(),
      ]);
      const around = (t, i) => { t = String(t || ''); if (i <= 0) return t.slice(0, 140); return (i > 50 ? '…' : '') + t.slice(Math.max(0, i - 50), i + 100); };
      const results = [
        ...docs.results.map((r) => ({ type: 'doc', kind: r.kind || 'doc', id: r.id, title: r.title, sub: (r.kind === 'mindmap' ? '마인드맵' : '') + (r.kind === 'mindmap' && r.folder ? ' · ' : '') + (r.folder || ''), snippet: around(r.text, (r.pos || 0) - 1), time: r.updated })),
        ...jobs.results.map((r) => ({ type: 'job', id: r.id, title: r.title, sub: r.status, snippet: '', time: r.updated })),
        ...msgs.results.map((r) => ({ type: 'message', id: r.id, title: r.role === 'user' ? '내가 한 말' : '반장의 답', sub: '', snippet: around(r.text, String(r.text).indexOf(q)), time: r.created })),
      ];
      return json(200, { results });
    }

    // ---------- 내 데이터 내보내기·지우기 (판매 버전 개인정보) ----------
    if (a === 'account' && b === 'export' && method === 'GET') {
      const tables = ['projects', 'jobs', 'requests', 'messages', 'docs', 'kv', 'devices'];
      const out = { exportedAt: new Date().toISOString(), user: me };
      for (const t of tables) { const { results } = await db.prepare(`SELECT * FROM ${t} WHERE user = ?`).bind(U).all(); out[t] = results; }
      return new Response(JSON.stringify(out, null, 1), { status: 200, headers: { 'Content-Type': 'application/json; charset=utf-8', 'Content-Disposition': 'attachment; filename="dreamquest-export.json"', 'Cache-Control': 'no-store' } });
    }
    if (a === 'account' && b === 'delete' && method === 'POST') {
      const p = await body(request);
      if (p.confirm !== '모두 지우기') return fail(400, 'confirm_required', '확인 문구가 맞지 않습니다.');
      const tables = ['projects', 'jobs', 'requests', 'messages', 'docs', 'kv', 'devices', 'accounts'];
      await db.batch(tables.map((t) => db.prepare(`DELETE FROM ${t} WHERE user = ?`).bind(U)));
      return json(200, { ok: true });
    }

    // ---------- 요금제 정보 (결제 연동 전: 보기만) ----------
    if (a === 'account' && !b && method === 'GET') {
      let acc = await db.prepare('SELECT * FROM accounts WHERE user = ?').bind(U).first();
      if (!acc) {
        const t = now();
        await db.prepare('INSERT OR IGNORE INTO accounts (user, plan, trial_until, created) VALUES (?, ?, ?, ?)').bind(U, 'trial', t + 30 * 86400000, t).run();
        acc = { user: U, plan: 'trial', trial_until: t + 30 * 86400000, created: t };
      }
      return json(200, { account: { plan: acc.plan, trialUntil: acc.trial_until, created: acc.created, enforce: false } });
    }

    // ---------- 꿈문서 ----------
    if (a === 'docs') {
      // 백업용: 휴지통에 없는 문서 전부(내용 포함)
      if (b === 'export' && method === 'GET') {
        const { results } = await db.prepare('SELECT id, title, folder, kind, content, updated FROM docs WHERE user = ? AND deleted = 0 ORDER BY updated DESC').bind(U).all();
        return json(200, { exportedAt: now(), docs: results.map((r) => ({ id: r.id, title: r.title, folder: r.folder || '', kind: r.kind || 'doc', content: parse(r.content, null), updated: r.updated })) });
      }
      if (!b && method === 'GET') {
        const q = str(url.searchParams.get('q') || '', 100).trim();
        const folder = url.searchParams.get('folder');
        const trash = url.searchParams.get('trash') === '1' ? 1 : 0;
        const limit = Math.min(300, Math.max(1, Number(url.searchParams.get('limit')) || 200));
        let sql = 'SELECT id, title, folder, mok_project, kind, version, deleted, created, updated, substr(text, 1, 200) AS snippet FROM docs WHERE user = ? AND deleted = ?';
        const args = [U, trash];
        const kind = url.searchParams.get('kind');
        if (kind === 'doc') sql += " AND (kind IS NULL OR kind = '' OR kind = 'doc')";
        else if (kind) { sql += ' AND kind = ?'; args.push(str(kind, 20)); }
        if (folder != null) { sql += ' AND folder = ?'; args.push(str(folder, 80)); }
        if (q) {
          const words = q.split(/\s+/).filter(Boolean).slice(0, 5);
          for (const w of words) { sql += ' AND (title LIKE ? OR text LIKE ?)'; args.push(`%${w}%`, `%${w}%`); }
        }
        sql += ' ORDER BY updated DESC LIMIT ?'; args.push(limit);
        const { results } = await db.prepare(sql).bind(...args).all();
        if (q) {   // 찾은 낱말 둘레를 미리보기로
          const w = q.split(/\s+/)[0];
          for (const r of results) {
            const full = await db.prepare('SELECT text FROM docs WHERE id = ?').bind(r.id).first();
            const t = (full && full.text) || ''; const i = t.indexOf(w);
            if (i > 40) r.snippet = '…' + t.slice(i - 40, i + 120);
          }
        }
        return json(200, { docs: results.map((r) => docRow(r, false)) });
      }
      if (!b && method === 'POST') {
        const p = await body(request);
        const content = JSON.stringify(p.content || { version: 1, blocks: [] });
        if (content.length > MAX_DOC_BYTES) return fail(413, 'too_large', '문서가 너무 큽니다. 그림을 줄여 주세요.');
        const id = uid(); const t = now();
        const kind = docKind(p.content);
        await db.prepare('INSERT INTO docs (id, user, title, folder, mok_project, content, text, version, deleted, created, updated, kind) VALUES (?, ?, ?, ?, ?, ?, ?, 1, 0, ?, ?, ?)')
          .bind(id, U, str(p.title || '제목 없음', 200), str(p.folder, 80), p.mokProject ? Number(p.mokProject) : null, content, str(p.text, 200000), t, t, kind).run();
        return json(201, { id, version: 1, updated: t });
      }
      if (b && method === 'GET') {
        const r = await db.prepare('SELECT * FROM docs WHERE id = ? AND user = ?').bind(b, U).first();
        if (!r) return fail(404, 'not_found', '문서를 찾지 못했습니다.');
        return json(200, { doc: docRow(r, true) });
      }
      if (b && method === 'PUT') {
        const p = await body(request);
        const cur = await db.prepare('SELECT version, title, folder, mok_project, content, text, deleted, kind FROM docs WHERE id = ? AND user = ?').bind(b, U).first();
        if (!cur) return fail(404, 'not_found', '문서를 찾지 못했습니다.');
        if (p.baseVersion && Number(p.baseVersion) !== cur.version) {
          return json(409, { error: 'conflict', message: '다른 곳에서 먼저 고쳤습니다.', version: cur.version });
        }
        const content = p.content !== undefined ? JSON.stringify(p.content) : cur.content;
        if (content.length > MAX_DOC_BYTES) return fail(413, 'too_large', '문서가 너무 큽니다. 그림을 줄여 주세요.');
        const t = now(); const v = cur.version + 1;
        await db.prepare('UPDATE docs SET title = ?, folder = ?, mok_project = ?, content = ?, text = ?, deleted = ?, version = ?, updated = ?, kind = ? WHERE id = ? AND user = ?')
          .bind(str(p.title ?? cur.title, 200), str(p.folder ?? cur.folder, 80), p.mokProject !== undefined ? (p.mokProject ? Number(p.mokProject) : null) : cur.mok_project,
            content, p.text !== undefined ? str(p.text, 200000) : cur.text, p.deleted !== undefined ? (p.deleted ? 1 : 0) : cur.deleted, v, t,
            p.content !== undefined ? docKind(p.content) : (cur.kind || 'doc'), b, U).run();
        return json(200, { ok: true, version: v, updated: t });
      }
      if (b && method === 'DELETE') {   // 휴지통에 있는 문서만 완전히 지움
        await db.prepare('DELETE FROM docs WHERE id = ? AND user = ? AND deleted = 1').bind(b, U).run();
        return json(200, { ok: true });
      }
    }

    // ---------- 요청 큐 (휴대폰·웹 → PC 실행기) ----------
    if (a === 'requests') {
      if (!b && method === 'POST') {
        const p = await body(request);
        const kind = str(p.kind, 40);
        if (!REQUEST_KINDS.includes(kind)) return fail(400, 'bad_kind', '알 수 없는 요청입니다.');
        const id = uid(); const t = now();
        await db.prepare('INSERT INTO requests (id, user, kind, payload, status, result, device, created, updated) VALUES (?, ?, ?, ?, ?, NULL, NULL, ?, ?)')
          .bind(id, U, kind, JSON.stringify(p.payload || {}).slice(0, 60000), 'new', t, t).run();
        return json(201, { id });
      }
      if (!b && method === 'GET') {
        const status = str(url.searchParams.get('status') || '', 20);
        const limit = Math.min(50, Math.max(1, Number(url.searchParams.get('limit')) || 20));
        const q = status
          ? db.prepare('SELECT * FROM requests WHERE user = ? AND status = ? ORDER BY created ASC LIMIT ?').bind(U, status, limit)
          : db.prepare('SELECT * FROM requests WHERE user = ? ORDER BY created DESC LIMIT ?').bind(U, limit);
        const { results } = await q.all();
        return json(200, { requests: results.map(reqRow) });
      }
      if (b && !c && method === 'GET') {
        const r = await db.prepare('SELECT * FROM requests WHERE id = ? AND user = ?').bind(b, U).first();
        if (!r) return fail(404, 'not_found');
        return json(200, { request: reqRow(r) });
      }
      if (b && c === 'take' && method === 'POST') {
        const p = await body(request);
        const r = await db.prepare(`UPDATE requests SET status = 'taken', device = ?, updated = ? WHERE id = ? AND user = ? AND status = 'new'`)
          .bind(str(p.device, 80), now(), b, U).run();
        return json(200, { taken: !!(r.meta && r.meta.changes) });
      }
      if (b && c === 'finish' && method === 'POST') {
        const p = await body(request);
        const status = p.status === 'failed' ? 'failed' : 'done';
        await db.prepare('UPDATE requests SET status = ?, result = ?, updated = ? WHERE id = ? AND user = ?')
          .bind(status, JSON.stringify(p.result || null).slice(0, 60000), now(), b, U).run();
        return json(200, { ok: true });
      }
      if (b && c === 'cancel' && method === 'POST') {
        await db.prepare(`UPDATE requests SET status = 'cancelled', updated = ? WHERE id = ? AND user = ? AND status = 'new'`).bind(now(), b, U).run();
        return json(200, { ok: true });
      }
    }

    // ---------- 대화 ----------
    if (a === 'messages') {
      if (!b && method === 'GET') {
        const thread = str(url.searchParams.get('thread') || 'main', 60);
        const after = Number(url.searchParams.get('after')) || 0;
        const limit = Math.min(200, Math.max(1, Number(url.searchParams.get('limit')) || 60));
        const q = after
          ? db.prepare('SELECT * FROM messages WHERE user = ? AND thread = ? AND created > ? ORDER BY created ASC LIMIT ?').bind(U, thread, after, limit)
          : db.prepare('SELECT * FROM (SELECT * FROM messages WHERE user = ? AND thread = ? ORDER BY created DESC LIMIT ?) ORDER BY created ASC').bind(U, thread, limit);
        const { results } = await q.all();
        return json(200, { messages: results.map(msgRow) });
      }
      if (!b && method === 'POST') {
        const p = await body(request);
        const role = ['user', 'assistant', 'system'].includes(p.role) ? p.role : 'user';
        const text = str(p.text, MAX_TEXT).trim();
        if (!text) return fail(400, 'empty');
        const thread = str(p.thread || 'main', 60);
        const id = uid(); const t = now();
        const stmts = [db.prepare('INSERT INTO messages (id, user, thread, role, text, meta, created) VALUES (?, ?, ?, ?, ?, ?, ?)')
          .bind(id, U, thread, role, text, JSON.stringify(p.meta || {}).slice(0, 30000), t)];
        let requestId = null;
        if (role === 'user') {   // 사용자가 말하면 반장에게 일감으로 넘김
          requestId = uid();
          stmts.push(db.prepare('INSERT INTO requests (id, user, kind, payload, status, result, device, created, updated) VALUES (?, ?, ?, ?, ?, NULL, NULL, ?, ?)')
            .bind(requestId, U, 'chat', JSON.stringify({ messageId: id, thread, text }), 'new', t, t));
        }
        await db.batch(stmts);
        return json(201, { id, requestId, created: t });
      }
      if (b && method === 'PATCH') {
        const p = await body(request);
        const cur = await db.prepare('SELECT meta FROM messages WHERE id = ? AND user = ?').bind(b, U).first();
        if (!cur) return fail(404, 'not_found');
        const meta = Object.assign(parse(cur.meta, {}), p.meta || {});
        await db.prepare('UPDATE messages SET meta = ? WHERE id = ? AND user = ?').bind(JSON.stringify(meta).slice(0, 30000), b, U).run();
        return json(200, { ok: true, meta });
      }
      if (!b && method === 'DELETE') {
        const thread = str(url.searchParams.get('thread') || 'main', 60);
        await db.prepare('DELETE FROM messages WHERE user = ? AND thread = ?').bind(U, thread).run();
        return json(200, { ok: true });
      }
    }

    return fail(404, 'not_found');
  } catch (e) {
    if (e && e.status === 413) return fail(413, 'too_large');
    return fail(500, 'server_error', '처리하지 못했습니다. 잠시 뒤 다시 시도해 주세요.');
  }
}
