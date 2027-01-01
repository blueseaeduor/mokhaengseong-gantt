var __defProp = Object.defineProperty;
var __name = (target, value) => __defProp(target, "name", { value, configurable: true });

// .wrangler/tmp/bundle-gs9Zkx/strip-cf-connecting-ip-header.js
function stripCfConnectingIPHeader(input, init) {
  const request = new Request(input, init);
  request.headers.delete("CF-Connecting-IP");
  return request;
}
__name(stripCfConnectingIPHeader, "stripCfConnectingIPHeader");
globalThis.fetch = new Proxy(globalThis.fetch, {
  apply(target, thisArg, argArray) {
    return Reflect.apply(target, thisArg, [
      stripCfConnectingIPHeader.apply(null, argArray)
    ]);
  }
});

// .wrangler/tmp/pages-b2XhKi/functionsWorker-0.44848912176887556.mjs
var __defProp2 = Object.defineProperty;
var __name2 = /* @__PURE__ */ __name((target, value) => __defProp2(target, "name", { value, configurable: true }), "__name");
function stripCfConnectingIPHeader2(input, init) {
  const request = new Request(input, init);
  request.headers.delete("CF-Connecting-IP");
  return request;
}
__name(stripCfConnectingIPHeader2, "stripCfConnectingIPHeader");
__name2(stripCfConnectingIPHeader2, "stripCfConnectingIPHeader");
globalThis.fetch = new Proxy(globalThis.fetch, {
  apply(target, thisArg, argArray) {
    return Reflect.apply(target, thisArg, [
      stripCfConnectingIPHeader2.apply(null, argArray)
    ]);
  }
});
var PREFIX = "/api/account";
var DEFAULT_BASE = "https://goodgamedu-account-service.goodgamedu-account-service.workers.dev";
var ALLOW = [
  /^\/v1\/me$/,
  /^\/v1\/growth\/.+/,
  /^\/v1\/auth\/start\/(google|kakao)$/,
  /^\/api\/auth\/.+/
];
async function onRequest({ request, env }) {
  const url = new URL(request.url);
  const sub = url.pathname.startsWith(PREFIX) ? url.pathname.slice(PREFIX.length) : url.pathname;
  if (!ALLOW.some((re) => re.test(sub))) {
    return new Response(JSON.stringify({ error: "not_found" }), {
      status: 404,
      headers: { "Content-Type": "application/json", "Cache-Control": "no-store" }
    });
  }
  if (sub === "/api/auth/error") {
    const code = (url.searchParams.get("error") || "login_failed").replace(/[^a-z0-9_]/gi, "").slice(0, 40) || "login_failed";
    return new Response(null, { status: 302, headers: { Location: "/?error=" + code, "Cache-Control": "no-store" } });
  }
  const targetPath = sub.startsWith("/api/auth/") ? url.pathname : sub;
  const base = (env.ACCOUNT_SERVICE_URL || DEFAULT_BASE).replace(/\/$/, "");
  const target = new URL(base + targetPath + url.search);
  const headers = new Headers(request.headers);
  headers.set("X-GoodGamedu-Auth-Base-URL", url.origin + PREFIX);
  headers.delete("host");
  const hasBody = request.method !== "GET" && request.method !== "HEAD";
  const init = {
    method: request.method,
    headers,
    body: hasBody ? await request.arrayBuffer() : void 0,
    redirect: "manual"
  };
  const res = env.ACCOUNT ? await env.ACCOUNT.fetch(new Request(target.toString(), init)) : await fetch(target.toString(), init);
  const out = new Response(res.body, res);
  out.headers.set("Cache-Control", "no-store");
  return out;
}
__name(onRequest, "onRequest");
__name2(onRequest, "onRequest");
var PREFIX2 = "/api/hub/v1";
var DEFAULT_ACCOUNT = "https://goodgamedu-account-service.goodgamedu-account-service.workers.dev";
var ONLINE_MS = 90 * 1e3;
var MAX_JOB_BYTES = 900 * 1024;
var MAX_TEXT = 2e4;
var MAX_DOC_BYTES = 950 * 1024;
var REQUEST_KINDS = ["job.create", "job.action", "chat", "template.list"];
var docRow = /* @__PURE__ */ __name2((r, full) => {
  const o = { id: r.id, title: r.title, folder: r.folder || "", mokProject: r.mok_project, kind: r.kind || "doc", version: r.version, deleted: !!r.deleted, created: r.created, updated: r.updated };
  if (full) {
    o.content = parse(r.content, null);
    o.text = r.text || "";
  } else
    o.snippet = String(r.snippet || "").slice(0, 160);
  return o;
}, "docRow");
var SCHEMA = [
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
  `CREATE INDEX IF NOT EXISTS proj_user ON projects (user)`
];
var schemaReady = null;
var json = /* @__PURE__ */ __name2((status, obj) => new Response(JSON.stringify(obj), {
  status,
  headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" }
}), "json");
var fail = /* @__PURE__ */ __name2((status, error, message) => json(status, { error, message }), "fail");
var now = /* @__PURE__ */ __name2(() => Date.now(), "now");
var uid = /* @__PURE__ */ __name2(() => crypto.randomUUID(), "uid");
var str = /* @__PURE__ */ __name2((v, n = 200) => String(v == null ? "" : v).slice(0, n), "str");
var docKind = /* @__PURE__ */ __name2((c) => c && c.kind === "mindmap" ? "mindmap" : "doc", "docKind");
var parse = /* @__PURE__ */ __name2((s, d = null) => {
  try {
    return s ? JSON.parse(s) : d;
  } catch (e) {
    return d;
  }
}, "parse");
async function ensureSchema(db) {
  if (!schemaReady) {
    schemaReady = db.batch(SCHEMA.map((q) => db.prepare(q))).then(() => db.prepare("ALTER TABLE docs ADD COLUMN kind TEXT").run().catch(() => null)).catch((e) => {
      schemaReady = null;
      throw e;
    });
  }
  return schemaReady;
}
__name(ensureSchema, "ensureSchema");
__name2(ensureSchema, "ensureSchema");
var SESS_TTL = 10 * 60 * 1e3;
var memSess = /* @__PURE__ */ new Map();
async function sessKey(cookie) {
  const parts = cookie.split(";").map((x) => x.trim()).filter((x) => /session|auth|sid/i.test(x.split("=")[0]));
  const src = (parts.length ? parts : [cookie]).sort().join(";");
  const h = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(src));
  return [...new Uint8Array(h)].map((b) => b.toString(16).padStart(2, "0")).join("");
}
__name(sessKey, "sessKey");
__name2(sessKey, "sessKey");
async function whoAmI(request, env) {
  const cookie = request.headers.get("Cookie") || "";
  if (!cookie)
    return null;
  const key = await sessKey(cookie);
  const t = now();
  const m = memSess.get(key);
  if (m && m.exp > t)
    return m.user;
  const db = env.HUB;
  if (db) {
    try {
      await ensureSchema(db);
      const row = await db.prepare("SELECT user, exp FROM sess WHERE k = ?").bind(key).first();
      if (row && row.exp > t) {
        const u2 = parse(row.user, null);
        if (u2 && u2.id) {
          memSess.set(key, { user: u2, exp: row.exp });
          return u2;
        }
      }
    } catch (e) {
    }
  }
  const u = await askAccount(cookie, env);
  if (u && !u.error) {
    const exp = t + SESS_TTL;
    if (memSess.size > 500)
      memSess.clear();
    memSess.set(key, { user: u, exp });
    if (db) {
      try {
        await db.prepare("INSERT OR REPLACE INTO sess (k, user, exp) VALUES (?, ?, ?)").bind(key, JSON.stringify(u), exp).run();
        if (Math.random() < 0.02)
          await db.prepare("DELETE FROM sess WHERE exp < ?").bind(t).run();
      } catch (e) {
      }
    }
  }
  return u;
}
__name(whoAmI, "whoAmI");
__name2(whoAmI, "whoAmI");
async function askAccount(cookie, env) {
  const base = (env.ACCOUNT_SERVICE_URL || DEFAULT_ACCOUNT).replace(/\/$/, "");
  const init = { method: "GET", headers: { Cookie: cookie, Accept: "application/json" } };
  let res;
  try {
    res = env.ACCOUNT ? await env.ACCOUNT.fetch(new Request(base + "/v1/me", init)) : await fetch(base + "/v1/me", init);
  } catch (e) {
    return { error: "account_unreachable" };
  }
  if (res.status >= 500)
    return { error: "account_unreachable" };
  if (!res.ok)
    return null;
  let d = null;
  try {
    d = await res.json();
  } catch (e) {
    return null;
  }
  const u = d && d.user;
  if (!u)
    return null;
  const id = str(u.id || u.userId || u.email, 120);
  if (!id)
    return null;
  return { id, name: str(u.name || u.email || "\uB0B4 \uACC4\uC815", 80) };
}
__name(askAccount, "askAccount");
__name2(askAccount, "askAccount");
async function body(request) {
  const text = await request.text();
  if (text.length > MAX_JOB_BYTES + 4096)
    throw Object.assign(new Error("too_large"), { status: 413 });
  return parse(text, {}) || {};
}
__name(body, "body");
__name2(body, "body");
function jobRow(r, full) {
  const o = {
    id: r.id,
    projectId: r.project_id,
    title: r.title,
    template: r.template,
    status: r.status,
    waiting: !!r.waiting,
    summary: parse(r.summary, {}),
    device: r.device,
    updated: r.updated
  };
  if (full)
    o.data = parse(r.data, null);
  return o;
}
__name(jobRow, "jobRow");
__name2(jobRow, "jobRow");
var reqRow = /* @__PURE__ */ __name2((r) => ({
  id: r.id,
  kind: r.kind,
  payload: parse(r.payload, {}),
  status: r.status,
  result: parse(r.result, null),
  device: r.device,
  created: r.created,
  updated: r.updated
}), "reqRow");
var msgRow = /* @__PURE__ */ __name2((r) => ({ id: r.id, thread: r.thread, role: r.role, text: r.text, meta: parse(r.meta, {}), created: r.created }), "msgRow");
async function onRequest2({ request, env }) {
  const url = new URL(request.url);
  if (!url.pathname.startsWith(PREFIX2))
    return fail(404, "not_found");
  const parts = url.pathname.slice(PREFIX2.length).split("/").filter(Boolean).map(decodeURIComponent);
  const method = request.method;
  if (method !== "GET" && method !== "HEAD") {
    const origin = request.headers.get("Origin");
    if (!origin || origin !== url.origin)
      return fail(403, "bad_origin", "\uD5C8\uC6A9\uB418\uC9C0 \uC54A\uC740 \uC694\uCCAD\uC785\uB2C8\uB2E4.");
  }
  const me = await whoAmI(request, env);
  if (me && me.error)
    return fail(502, "account_unreachable", "\uD68C\uC6D0 \uC11C\uBC84\uC5D0 \uC5F0\uACB0\uD558\uC9C0 \uBABB\uD588\uC2B5\uB2C8\uB2E4.");
  if (!me)
    return fail(401, "login_required", "\uB85C\uADF8\uC778\uC774 \uD544\uC694\uD569\uB2C8\uB2E4.");
  const db = env.HUB;
  if (!db)
    return fail(503, "hub_not_configured", "\uC911\uC2EC \uC11C\uBC84 \uC800\uC7A5\uC18C(D1, \uC774\uB984 HUB)\uAC00 \uC544\uC9C1 \uC5F0\uACB0\uB418\uC9C0 \uC54A\uC558\uC2B5\uB2C8\uB2E4.");
  try {
    await ensureSchema(db);
  } catch (e) {
    return fail(500, "schema_failed", "\uC800\uC7A5\uC18C\uB97C \uC900\uBE44\uD558\uC9C0 \uBABB\uD588\uC2B5\uB2C8\uB2E4.");
  }
  const U = me.id;
  try {
    const [a, b, c] = parts;
    if (a === "status" && method === "GET") {
      const { results } = await db.prepare("SELECT id, name, last_seen FROM devices WHERE user = ? ORDER BY last_seen DESC LIMIT 10").bind(U).all();
      const t = now();
      return json(200, {
        ok: true,
        user: me,
        time: t,
        devices: results.map((d) => ({ id: d.id, name: d.name, lastSeen: d.last_seen, online: t - (d.last_seen || 0) < ONLINE_MS }))
      });
    }
    if (a === "devices" && b === "heartbeat" && method === "POST") {
      const p = await body(request);
      const id = str(p.id, 80);
      if (!id)
        return fail(400, "bad_request");
      await db.prepare(`INSERT INTO devices (id, user, name, info, last_seen) VALUES (?, ?, ?, ?, ?)
        ON CONFLICT(id) DO UPDATE SET name = excluded.name, info = excluded.info, last_seen = excluded.last_seen WHERE devices.user = excluded.user`).bind(id, U, str(p.name || "PC", 80), JSON.stringify(p.info || {}).slice(0, 4e3), now()).run();
      return json(200, { ok: true });
    }
    if (a === "kv" && b) {
      const k = str(b, 60);
      if (method === "GET") {
        const r = await db.prepare("SELECT v, updated FROM kv WHERE user = ? AND k = ?").bind(U, k).first();
        return json(200, { key: k, value: r ? parse(r.v, null) : null, updated: r ? r.updated : 0 });
      }
      if (method === "PUT") {
        const p = await body(request);
        const v = JSON.stringify(p.value === void 0 ? null : p.value);
        if (v.length > 2e5)
          return fail(413, "too_large");
        await db.prepare(`INSERT INTO kv (user, k, v, updated) VALUES (?, ?, ?, ?)
          ON CONFLICT(user, k) DO UPDATE SET v = excluded.v, updated = excluded.updated`).bind(U, k, v, now()).run();
        return json(200, { ok: true });
      }
    }
    if (a === "projects") {
      if (!b && method === "GET") {
        const { results } = await db.prepare("SELECT * FROM projects WHERE user = ? ORDER BY updated DESC LIMIT 200").bind(U).all();
        return json(200, { projects: results.map((r) => ({ id: r.id, name: r.name, folder: r.folder, rules: r.rules, color: r.color, updated: r.updated })) });
      }
      if (!b && method === "POST") {
        const p = await body(request);
        const id = uid();
        const t = now();
        await db.prepare("INSERT INTO projects (id, user, name, folder, rules, color, created, updated) VALUES (?, ?, ?, ?, ?, ?, ?, ?)").bind(id, U, str(p.name || "\uC0C8 \uD504\uB85C\uC81D\uD2B8", 80), str(p.folder, 400), str(p.rules, MAX_TEXT), str(p.color || "#278a73", 20), t, t).run();
        return json(201, { id });
      }
      if (b && method === "PATCH") {
        const p = await body(request);
        const cur = await db.prepare("SELECT * FROM projects WHERE id = ? AND user = ?").bind(b, U).first();
        if (!cur)
          return fail(404, "not_found");
        await db.prepare("UPDATE projects SET name = ?, folder = ?, rules = ?, color = ?, updated = ? WHERE id = ? AND user = ?").bind(str(p.name ?? cur.name, 80), str(p.folder ?? cur.folder, 400), str(p.rules ?? cur.rules, MAX_TEXT), str(p.color ?? cur.color, 20), now(), b, U).run();
        return json(200, { ok: true });
      }
      if (b && method === "DELETE") {
        await db.prepare("DELETE FROM projects WHERE id = ? AND user = ?").bind(b, U).run();
        return json(200, { ok: true });
      }
    }
    if (a === "jobs") {
      if (!b && method === "GET") {
        const limit = Math.min(100, Math.max(1, Number(url.searchParams.get("limit")) || 40));
        const { results } = await db.prepare("SELECT id, project_id, title, template, status, waiting, summary, device, updated FROM jobs WHERE user = ? ORDER BY updated DESC LIMIT ?").bind(U, limit).all();
        return json(200, { jobs: results.map((r) => jobRow(r, false)) });
      }
      if (b && method === "GET") {
        const r = await db.prepare("SELECT * FROM jobs WHERE id = ? AND user = ?").bind(b, U).first();
        if (!r)
          return fail(404, "not_found", "\uC791\uC5C5\uC744 \uCC3E\uC9C0 \uBABB\uD588\uC2B5\uB2C8\uB2E4.");
        return json(200, { job: jobRow(r, true) });
      }
      if (b && method === "PUT") {
        const p = await body(request);
        const data = JSON.stringify(p.data || null);
        if (data.length > MAX_JOB_BYTES)
          return fail(413, "too_large", "\uC791\uC5C5 \uAE30\uB85D\uC774 \uB108\uBB34 \uD07D\uB2C8\uB2E4.");
        await db.prepare(`INSERT INTO jobs (id, user, project_id, title, template, status, waiting, summary, data, device, updated) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
          ON CONFLICT(id) DO UPDATE SET project_id = excluded.project_id, title = excluded.title, template = excluded.template, status = excluded.status,
            waiting = excluded.waiting, summary = excluded.summary, data = excluded.data, device = excluded.device, updated = excluded.updated
          WHERE jobs.user = excluded.user`).bind(
          str(b, 80),
          U,
          p.projectId ? str(p.projectId, 80) : null,
          str(p.title, 200),
          str(p.template, 80),
          str(p.status, 20),
          p.waiting ? 1 : 0,
          JSON.stringify(p.summary || {}).slice(0, 8e3),
          data,
          str(p.device, 80),
          now()
        ).run();
        return json(200, { ok: true });
      }
      if (b && method === "DELETE") {
        await db.prepare("DELETE FROM jobs WHERE id = ? AND user = ?").bind(b, U).run();
        return json(200, { ok: true });
      }
    }
    if (a === "search" && method === "GET") {
      const q = str(url.searchParams.get("q") || "", 100).trim();
      if (!q)
        return json(200, { results: [] });
      const like = `%${q}%`;
      const [docs, msgs, jobs] = await Promise.all([
        db.prepare("SELECT id, title, folder, kind, updated, instr(text, ?) AS pos, text FROM docs WHERE user = ? AND deleted = 0 AND (title LIKE ? OR text LIKE ?) ORDER BY updated DESC LIMIT 30").bind(q, U, like, like).all(),
        db.prepare("SELECT id, role, text, created FROM messages WHERE user = ? AND text LIKE ? ORDER BY created DESC LIMIT 20").bind(U, like).all(),
        db.prepare("SELECT id, title, status, summary, updated FROM jobs WHERE user = ? AND (title LIKE ? OR summary LIKE ?) ORDER BY updated DESC LIMIT 20").bind(U, like, like).all()
      ]);
      const around = /* @__PURE__ */ __name2((t, i) => {
        t = String(t || "");
        if (i <= 0)
          return t.slice(0, 140);
        return (i > 50 ? "\u2026" : "") + t.slice(Math.max(0, i - 50), i + 100);
      }, "around");
      const results = [
        ...docs.results.map((r) => ({ type: "doc", kind: r.kind || "doc", id: r.id, title: r.title, sub: (r.kind === "mindmap" ? "\uB9C8\uC778\uB4DC\uB9F5" : "") + (r.kind === "mindmap" && r.folder ? " \xB7 " : "") + (r.folder || ""), snippet: around(r.text, (r.pos || 0) - 1), time: r.updated })),
        ...jobs.results.map((r) => ({ type: "job", id: r.id, title: r.title, sub: r.status, snippet: "", time: r.updated })),
        ...msgs.results.map((r) => ({ type: "message", id: r.id, title: r.role === "user" ? "\uB0B4\uAC00 \uD55C \uB9D0" : "\uBC18\uC7A5\uC758 \uB2F5", sub: "", snippet: around(r.text, String(r.text).indexOf(q)), time: r.created }))
      ];
      return json(200, { results });
    }
    if (a === "account" && b === "export" && method === "GET") {
      const tables = ["projects", "jobs", "requests", "messages", "docs", "kv", "devices"];
      const out = { exportedAt: (/* @__PURE__ */ new Date()).toISOString(), user: me };
      for (const t of tables) {
        const { results } = await db.prepare(`SELECT * FROM ${t} WHERE user = ?`).bind(U).all();
        out[t] = results;
      }
      return new Response(JSON.stringify(out, null, 1), { status: 200, headers: { "Content-Type": "application/json; charset=utf-8", "Content-Disposition": 'attachment; filename="dreamquest-export.json"', "Cache-Control": "no-store" } });
    }
    if (a === "account" && b === "delete" && method === "POST") {
      const p = await body(request);
      if (p.confirm !== "\uBAA8\uB450 \uC9C0\uC6B0\uAE30")
        return fail(400, "confirm_required", "\uD655\uC778 \uBB38\uAD6C\uAC00 \uB9DE\uC9C0 \uC54A\uC2B5\uB2C8\uB2E4.");
      const tables = ["projects", "jobs", "requests", "messages", "docs", "kv", "devices", "accounts"];
      await db.batch(tables.map((t) => db.prepare(`DELETE FROM ${t} WHERE user = ?`).bind(U)));
      return json(200, { ok: true });
    }
    if (a === "account" && !b && method === "GET") {
      let acc = await db.prepare("SELECT * FROM accounts WHERE user = ?").bind(U).first();
      if (!acc) {
        const t = now();
        await db.prepare("INSERT OR IGNORE INTO accounts (user, plan, trial_until, created) VALUES (?, ?, ?, ?)").bind(U, "trial", t + 30 * 864e5, t).run();
        acc = { user: U, plan: "trial", trial_until: t + 30 * 864e5, created: t };
      }
      return json(200, { account: { plan: acc.plan, trialUntil: acc.trial_until, created: acc.created, enforce: false } });
    }
    if (a === "docs") {
      if (b === "export" && method === "GET") {
        const { results } = await db.prepare("SELECT id, title, folder, kind, content, updated FROM docs WHERE user = ? AND deleted = 0 ORDER BY updated DESC").bind(U).all();
        return json(200, { exportedAt: now(), docs: results.map((r) => ({ id: r.id, title: r.title, folder: r.folder || "", kind: r.kind || "doc", content: parse(r.content, null), updated: r.updated })) });
      }
      if (!b && method === "GET") {
        const q = str(url.searchParams.get("q") || "", 100).trim();
        const folder = url.searchParams.get("folder");
        const trash = url.searchParams.get("trash") === "1" ? 1 : 0;
        const limit = Math.min(300, Math.max(1, Number(url.searchParams.get("limit")) || 200));
        let sql = "SELECT id, title, folder, mok_project, kind, version, deleted, created, updated, substr(text, 1, 200) AS snippet FROM docs WHERE user = ? AND deleted = ?";
        const args = [U, trash];
        const kind = url.searchParams.get("kind");
        if (kind === "doc")
          sql += " AND (kind IS NULL OR kind = '' OR kind = 'doc')";
        else if (kind) {
          sql += " AND kind = ?";
          args.push(str(kind, 20));
        }
        if (folder != null) {
          sql += " AND folder = ?";
          args.push(str(folder, 80));
        }
        if (q) {
          const words = q.split(/\s+/).filter(Boolean).slice(0, 5);
          for (const w of words) {
            sql += " AND (title LIKE ? OR text LIKE ?)";
            args.push(`%${w}%`, `%${w}%`);
          }
        }
        sql += " ORDER BY updated DESC LIMIT ?";
        args.push(limit);
        const { results } = await db.prepare(sql).bind(...args).all();
        if (q) {
          const w = q.split(/\s+/)[0];
          for (const r of results) {
            const full = await db.prepare("SELECT text FROM docs WHERE id = ?").bind(r.id).first();
            const t = full && full.text || "";
            const i = t.indexOf(w);
            if (i > 40)
              r.snippet = "\u2026" + t.slice(i - 40, i + 120);
          }
        }
        return json(200, { docs: results.map((r) => docRow(r, false)) });
      }
      if (!b && method === "POST") {
        const p = await body(request);
        const content = JSON.stringify(p.content || { version: 1, blocks: [] });
        if (content.length > MAX_DOC_BYTES)
          return fail(413, "too_large", "\uBB38\uC11C\uAC00 \uB108\uBB34 \uD07D\uB2C8\uB2E4. \uADF8\uB9BC\uC744 \uC904\uC5EC \uC8FC\uC138\uC694.");
        const id = uid();
        const t = now();
        const kind = docKind(p.content);
        await db.prepare("INSERT INTO docs (id, user, title, folder, mok_project, content, text, version, deleted, created, updated, kind) VALUES (?, ?, ?, ?, ?, ?, ?, 1, 0, ?, ?, ?)").bind(id, U, str(p.title || "\uC81C\uBAA9 \uC5C6\uC74C", 200), str(p.folder, 80), p.mokProject ? Number(p.mokProject) : null, content, str(p.text, 2e5), t, t, kind).run();
        return json(201, { id, version: 1, updated: t });
      }
      if (b && method === "GET") {
        const r = await db.prepare("SELECT * FROM docs WHERE id = ? AND user = ?").bind(b, U).first();
        if (!r)
          return fail(404, "not_found", "\uBB38\uC11C\uB97C \uCC3E\uC9C0 \uBABB\uD588\uC2B5\uB2C8\uB2E4.");
        return json(200, { doc: docRow(r, true) });
      }
      if (b && method === "PUT") {
        const p = await body(request);
        const cur = await db.prepare("SELECT version, title, folder, mok_project, content, text, deleted, kind FROM docs WHERE id = ? AND user = ?").bind(b, U).first();
        if (!cur)
          return fail(404, "not_found", "\uBB38\uC11C\uB97C \uCC3E\uC9C0 \uBABB\uD588\uC2B5\uB2C8\uB2E4.");
        if (p.baseVersion && Number(p.baseVersion) !== cur.version) {
          return json(409, { error: "conflict", message: "\uB2E4\uB978 \uACF3\uC5D0\uC11C \uBA3C\uC800 \uACE0\uCCE4\uC2B5\uB2C8\uB2E4.", version: cur.version });
        }
        const content = p.content !== void 0 ? JSON.stringify(p.content) : cur.content;
        if (content.length > MAX_DOC_BYTES)
          return fail(413, "too_large", "\uBB38\uC11C\uAC00 \uB108\uBB34 \uD07D\uB2C8\uB2E4. \uADF8\uB9BC\uC744 \uC904\uC5EC \uC8FC\uC138\uC694.");
        const t = now();
        const v = cur.version + 1;
        await db.prepare("UPDATE docs SET title = ?, folder = ?, mok_project = ?, content = ?, text = ?, deleted = ?, version = ?, updated = ?, kind = ? WHERE id = ? AND user = ?").bind(
          str(p.title ?? cur.title, 200),
          str(p.folder ?? cur.folder, 80),
          p.mokProject !== void 0 ? p.mokProject ? Number(p.mokProject) : null : cur.mok_project,
          content,
          p.text !== void 0 ? str(p.text, 2e5) : cur.text,
          p.deleted !== void 0 ? p.deleted ? 1 : 0 : cur.deleted,
          v,
          t,
          p.content !== void 0 ? docKind(p.content) : cur.kind || "doc",
          b,
          U
        ).run();
        return json(200, { ok: true, version: v, updated: t });
      }
      if (b && method === "DELETE") {
        await db.prepare("DELETE FROM docs WHERE id = ? AND user = ? AND deleted = 1").bind(b, U).run();
        return json(200, { ok: true });
      }
    }
    if (a === "requests") {
      if (!b && method === "POST") {
        const p = await body(request);
        const kind = str(p.kind, 40);
        if (!REQUEST_KINDS.includes(kind))
          return fail(400, "bad_kind", "\uC54C \uC218 \uC5C6\uB294 \uC694\uCCAD\uC785\uB2C8\uB2E4.");
        const id = uid();
        const t = now();
        await db.prepare("INSERT INTO requests (id, user, kind, payload, status, result, device, created, updated) VALUES (?, ?, ?, ?, ?, NULL, NULL, ?, ?)").bind(id, U, kind, JSON.stringify(p.payload || {}).slice(0, 6e4), "new", t, t).run();
        return json(201, { id });
      }
      if (!b && method === "GET") {
        const status = str(url.searchParams.get("status") || "", 20);
        const limit = Math.min(50, Math.max(1, Number(url.searchParams.get("limit")) || 20));
        const q = status ? db.prepare("SELECT * FROM requests WHERE user = ? AND status = ? ORDER BY created ASC LIMIT ?").bind(U, status, limit) : db.prepare("SELECT * FROM requests WHERE user = ? ORDER BY created DESC LIMIT ?").bind(U, limit);
        const { results } = await q.all();
        return json(200, { requests: results.map(reqRow) });
      }
      if (b && !c && method === "GET") {
        const r = await db.prepare("SELECT * FROM requests WHERE id = ? AND user = ?").bind(b, U).first();
        if (!r)
          return fail(404, "not_found");
        return json(200, { request: reqRow(r) });
      }
      if (b && c === "take" && method === "POST") {
        const p = await body(request);
        const r = await db.prepare(`UPDATE requests SET status = 'taken', device = ?, updated = ? WHERE id = ? AND user = ? AND status = 'new'`).bind(str(p.device, 80), now(), b, U).run();
        return json(200, { taken: !!(r.meta && r.meta.changes) });
      }
      if (b && c === "finish" && method === "POST") {
        const p = await body(request);
        const status = p.status === "failed" ? "failed" : "done";
        await db.prepare("UPDATE requests SET status = ?, result = ?, updated = ? WHERE id = ? AND user = ?").bind(status, JSON.stringify(p.result || null).slice(0, 6e4), now(), b, U).run();
        return json(200, { ok: true });
      }
      if (b && c === "cancel" && method === "POST") {
        await db.prepare(`UPDATE requests SET status = 'cancelled', updated = ? WHERE id = ? AND user = ? AND status = 'new'`).bind(now(), b, U).run();
        return json(200, { ok: true });
      }
    }
    if (a === "messages") {
      if (!b && method === "GET") {
        const thread = str(url.searchParams.get("thread") || "main", 60);
        const after = Number(url.searchParams.get("after")) || 0;
        const limit = Math.min(200, Math.max(1, Number(url.searchParams.get("limit")) || 60));
        const q = after ? db.prepare("SELECT * FROM messages WHERE user = ? AND thread = ? AND created > ? ORDER BY created ASC LIMIT ?").bind(U, thread, after, limit) : db.prepare("SELECT * FROM (SELECT * FROM messages WHERE user = ? AND thread = ? ORDER BY created DESC LIMIT ?) ORDER BY created ASC").bind(U, thread, limit);
        const { results } = await q.all();
        return json(200, { messages: results.map(msgRow) });
      }
      if (!b && method === "POST") {
        const p = await body(request);
        const role = ["user", "assistant", "system"].includes(p.role) ? p.role : "user";
        const text = str(p.text, MAX_TEXT).trim();
        if (!text)
          return fail(400, "empty");
        const thread = str(p.thread || "main", 60);
        const id = uid();
        const t = now();
        const stmts = [db.prepare("INSERT INTO messages (id, user, thread, role, text, meta, created) VALUES (?, ?, ?, ?, ?, ?, ?)").bind(id, U, thread, role, text, JSON.stringify(p.meta || {}).slice(0, 3e4), t)];
        let requestId = null;
        if (role === "user") {
          requestId = uid();
          stmts.push(db.prepare("INSERT INTO requests (id, user, kind, payload, status, result, device, created, updated) VALUES (?, ?, ?, ?, ?, NULL, NULL, ?, ?)").bind(requestId, U, "chat", JSON.stringify({ messageId: id, thread, text }), "new", t, t));
        }
        await db.batch(stmts);
        return json(201, { id, requestId, created: t });
      }
      if (b && method === "PATCH") {
        const p = await body(request);
        const cur = await db.prepare("SELECT meta FROM messages WHERE id = ? AND user = ?").bind(b, U).first();
        if (!cur)
          return fail(404, "not_found");
        const meta = Object.assign(parse(cur.meta, {}), p.meta || {});
        await db.prepare("UPDATE messages SET meta = ? WHERE id = ? AND user = ?").bind(JSON.stringify(meta).slice(0, 3e4), b, U).run();
        return json(200, { ok: true, meta });
      }
      if (!b && method === "DELETE") {
        const thread = str(url.searchParams.get("thread") || "main", 60);
        await db.prepare("DELETE FROM messages WHERE user = ? AND thread = ?").bind(U, thread).run();
        return json(200, { ok: true });
      }
    }
    return fail(404, "not_found");
  } catch (e) {
    if (e && e.status === 413)
      return fail(413, "too_large");
    return fail(500, "server_error", "\uCC98\uB9AC\uD558\uC9C0 \uBABB\uD588\uC2B5\uB2C8\uB2E4. \uC7A0\uC2DC \uB4A4 \uB2E4\uC2DC \uC2DC\uB3C4\uD574 \uC8FC\uC138\uC694.");
  }
}
__name(onRequest2, "onRequest2");
__name2(onRequest2, "onRequest");
var routes = [
  {
    routePath: "/api/account/:path*",
    mountPath: "/api/account",
    method: "",
    middlewares: [],
    modules: [onRequest]
  },
  {
    routePath: "/api/hub/:path*",
    mountPath: "/api/hub",
    method: "",
    middlewares: [],
    modules: [onRequest2]
  }
];
function lexer(str2) {
  var tokens = [];
  var i = 0;
  while (i < str2.length) {
    var char = str2[i];
    if (char === "*" || char === "+" || char === "?") {
      tokens.push({ type: "MODIFIER", index: i, value: str2[i++] });
      continue;
    }
    if (char === "\\") {
      tokens.push({ type: "ESCAPED_CHAR", index: i++, value: str2[i++] });
      continue;
    }
    if (char === "{") {
      tokens.push({ type: "OPEN", index: i, value: str2[i++] });
      continue;
    }
    if (char === "}") {
      tokens.push({ type: "CLOSE", index: i, value: str2[i++] });
      continue;
    }
    if (char === ":") {
      var name = "";
      var j = i + 1;
      while (j < str2.length) {
        var code = str2.charCodeAt(j);
        if (
          // `0-9`
          code >= 48 && code <= 57 || // `A-Z`
          code >= 65 && code <= 90 || // `a-z`
          code >= 97 && code <= 122 || // `_`
          code === 95
        ) {
          name += str2[j++];
          continue;
        }
        break;
      }
      if (!name)
        throw new TypeError("Missing parameter name at ".concat(i));
      tokens.push({ type: "NAME", index: i, value: name });
      i = j;
      continue;
    }
    if (char === "(") {
      var count = 1;
      var pattern = "";
      var j = i + 1;
      if (str2[j] === "?") {
        throw new TypeError('Pattern cannot start with "?" at '.concat(j));
      }
      while (j < str2.length) {
        if (str2[j] === "\\") {
          pattern += str2[j++] + str2[j++];
          continue;
        }
        if (str2[j] === ")") {
          count--;
          if (count === 0) {
            j++;
            break;
          }
        } else if (str2[j] === "(") {
          count++;
          if (str2[j + 1] !== "?") {
            throw new TypeError("Capturing groups are not allowed at ".concat(j));
          }
        }
        pattern += str2[j++];
      }
      if (count)
        throw new TypeError("Unbalanced pattern at ".concat(i));
      if (!pattern)
        throw new TypeError("Missing pattern at ".concat(i));
      tokens.push({ type: "PATTERN", index: i, value: pattern });
      i = j;
      continue;
    }
    tokens.push({ type: "CHAR", index: i, value: str2[i++] });
  }
  tokens.push({ type: "END", index: i, value: "" });
  return tokens;
}
__name(lexer, "lexer");
__name2(lexer, "lexer");
function parse2(str2, options) {
  if (options === void 0) {
    options = {};
  }
  var tokens = lexer(str2);
  var _a = options.prefixes, prefixes = _a === void 0 ? "./" : _a, _b = options.delimiter, delimiter = _b === void 0 ? "/#?" : _b;
  var result = [];
  var key = 0;
  var i = 0;
  var path = "";
  var tryConsume = /* @__PURE__ */ __name2(function(type) {
    if (i < tokens.length && tokens[i].type === type)
      return tokens[i++].value;
  }, "tryConsume");
  var mustConsume = /* @__PURE__ */ __name2(function(type) {
    var value2 = tryConsume(type);
    if (value2 !== void 0)
      return value2;
    var _a2 = tokens[i], nextType = _a2.type, index = _a2.index;
    throw new TypeError("Unexpected ".concat(nextType, " at ").concat(index, ", expected ").concat(type));
  }, "mustConsume");
  var consumeText = /* @__PURE__ */ __name2(function() {
    var result2 = "";
    var value2;
    while (value2 = tryConsume("CHAR") || tryConsume("ESCAPED_CHAR")) {
      result2 += value2;
    }
    return result2;
  }, "consumeText");
  var isSafe = /* @__PURE__ */ __name2(function(value2) {
    for (var _i = 0, delimiter_1 = delimiter; _i < delimiter_1.length; _i++) {
      var char2 = delimiter_1[_i];
      if (value2.indexOf(char2) > -1)
        return true;
    }
    return false;
  }, "isSafe");
  var safePattern = /* @__PURE__ */ __name2(function(prefix2) {
    var prev = result[result.length - 1];
    var prevText = prefix2 || (prev && typeof prev === "string" ? prev : "");
    if (prev && !prevText) {
      throw new TypeError('Must have text between two parameters, missing text after "'.concat(prev.name, '"'));
    }
    if (!prevText || isSafe(prevText))
      return "[^".concat(escapeString(delimiter), "]+?");
    return "(?:(?!".concat(escapeString(prevText), ")[^").concat(escapeString(delimiter), "])+?");
  }, "safePattern");
  while (i < tokens.length) {
    var char = tryConsume("CHAR");
    var name = tryConsume("NAME");
    var pattern = tryConsume("PATTERN");
    if (name || pattern) {
      var prefix = char || "";
      if (prefixes.indexOf(prefix) === -1) {
        path += prefix;
        prefix = "";
      }
      if (path) {
        result.push(path);
        path = "";
      }
      result.push({
        name: name || key++,
        prefix,
        suffix: "",
        pattern: pattern || safePattern(prefix),
        modifier: tryConsume("MODIFIER") || ""
      });
      continue;
    }
    var value = char || tryConsume("ESCAPED_CHAR");
    if (value) {
      path += value;
      continue;
    }
    if (path) {
      result.push(path);
      path = "";
    }
    var open = tryConsume("OPEN");
    if (open) {
      var prefix = consumeText();
      var name_1 = tryConsume("NAME") || "";
      var pattern_1 = tryConsume("PATTERN") || "";
      var suffix = consumeText();
      mustConsume("CLOSE");
      result.push({
        name: name_1 || (pattern_1 ? key++ : ""),
        pattern: name_1 && !pattern_1 ? safePattern(prefix) : pattern_1,
        prefix,
        suffix,
        modifier: tryConsume("MODIFIER") || ""
      });
      continue;
    }
    mustConsume("END");
  }
  return result;
}
__name(parse2, "parse2");
__name2(parse2, "parse");
function match(str2, options) {
  var keys = [];
  var re = pathToRegexp(str2, keys, options);
  return regexpToFunction(re, keys, options);
}
__name(match, "match");
__name2(match, "match");
function regexpToFunction(re, keys, options) {
  if (options === void 0) {
    options = {};
  }
  var _a = options.decode, decode = _a === void 0 ? function(x) {
    return x;
  } : _a;
  return function(pathname) {
    var m = re.exec(pathname);
    if (!m)
      return false;
    var path = m[0], index = m.index;
    var params = /* @__PURE__ */ Object.create(null);
    var _loop_1 = /* @__PURE__ */ __name2(function(i2) {
      if (m[i2] === void 0)
        return "continue";
      var key = keys[i2 - 1];
      if (key.modifier === "*" || key.modifier === "+") {
        params[key.name] = m[i2].split(key.prefix + key.suffix).map(function(value) {
          return decode(value, key);
        });
      } else {
        params[key.name] = decode(m[i2], key);
      }
    }, "_loop_1");
    for (var i = 1; i < m.length; i++) {
      _loop_1(i);
    }
    return { path, index, params };
  };
}
__name(regexpToFunction, "regexpToFunction");
__name2(regexpToFunction, "regexpToFunction");
function escapeString(str2) {
  return str2.replace(/([.+*?=^!:${}()[\]|/\\])/g, "\\$1");
}
__name(escapeString, "escapeString");
__name2(escapeString, "escapeString");
function flags(options) {
  return options && options.sensitive ? "" : "i";
}
__name(flags, "flags");
__name2(flags, "flags");
function regexpToRegexp(path, keys) {
  if (!keys)
    return path;
  var groupsRegex = /\((?:\?<(.*?)>)?(?!\?)/g;
  var index = 0;
  var execResult = groupsRegex.exec(path.source);
  while (execResult) {
    keys.push({
      // Use parenthesized substring match if available, index otherwise
      name: execResult[1] || index++,
      prefix: "",
      suffix: "",
      modifier: "",
      pattern: ""
    });
    execResult = groupsRegex.exec(path.source);
  }
  return path;
}
__name(regexpToRegexp, "regexpToRegexp");
__name2(regexpToRegexp, "regexpToRegexp");
function arrayToRegexp(paths, keys, options) {
  var parts = paths.map(function(path) {
    return pathToRegexp(path, keys, options).source;
  });
  return new RegExp("(?:".concat(parts.join("|"), ")"), flags(options));
}
__name(arrayToRegexp, "arrayToRegexp");
__name2(arrayToRegexp, "arrayToRegexp");
function stringToRegexp(path, keys, options) {
  return tokensToRegexp(parse2(path, options), keys, options);
}
__name(stringToRegexp, "stringToRegexp");
__name2(stringToRegexp, "stringToRegexp");
function tokensToRegexp(tokens, keys, options) {
  if (options === void 0) {
    options = {};
  }
  var _a = options.strict, strict = _a === void 0 ? false : _a, _b = options.start, start = _b === void 0 ? true : _b, _c = options.end, end = _c === void 0 ? true : _c, _d = options.encode, encode = _d === void 0 ? function(x) {
    return x;
  } : _d, _e = options.delimiter, delimiter = _e === void 0 ? "/#?" : _e, _f = options.endsWith, endsWith = _f === void 0 ? "" : _f;
  var endsWithRe = "[".concat(escapeString(endsWith), "]|$");
  var delimiterRe = "[".concat(escapeString(delimiter), "]");
  var route = start ? "^" : "";
  for (var _i = 0, tokens_1 = tokens; _i < tokens_1.length; _i++) {
    var token = tokens_1[_i];
    if (typeof token === "string") {
      route += escapeString(encode(token));
    } else {
      var prefix = escapeString(encode(token.prefix));
      var suffix = escapeString(encode(token.suffix));
      if (token.pattern) {
        if (keys)
          keys.push(token);
        if (prefix || suffix) {
          if (token.modifier === "+" || token.modifier === "*") {
            var mod = token.modifier === "*" ? "?" : "";
            route += "(?:".concat(prefix, "((?:").concat(token.pattern, ")(?:").concat(suffix).concat(prefix, "(?:").concat(token.pattern, "))*)").concat(suffix, ")").concat(mod);
          } else {
            route += "(?:".concat(prefix, "(").concat(token.pattern, ")").concat(suffix, ")").concat(token.modifier);
          }
        } else {
          if (token.modifier === "+" || token.modifier === "*") {
            throw new TypeError('Can not repeat "'.concat(token.name, '" without a prefix and suffix'));
          }
          route += "(".concat(token.pattern, ")").concat(token.modifier);
        }
      } else {
        route += "(?:".concat(prefix).concat(suffix, ")").concat(token.modifier);
      }
    }
  }
  if (end) {
    if (!strict)
      route += "".concat(delimiterRe, "?");
    route += !options.endsWith ? "$" : "(?=".concat(endsWithRe, ")");
  } else {
    var endToken = tokens[tokens.length - 1];
    var isEndDelimited = typeof endToken === "string" ? delimiterRe.indexOf(endToken[endToken.length - 1]) > -1 : endToken === void 0;
    if (!strict) {
      route += "(?:".concat(delimiterRe, "(?=").concat(endsWithRe, "))?");
    }
    if (!isEndDelimited) {
      route += "(?=".concat(delimiterRe, "|").concat(endsWithRe, ")");
    }
  }
  return new RegExp(route, flags(options));
}
__name(tokensToRegexp, "tokensToRegexp");
__name2(tokensToRegexp, "tokensToRegexp");
function pathToRegexp(path, keys, options) {
  if (path instanceof RegExp)
    return regexpToRegexp(path, keys);
  if (Array.isArray(path))
    return arrayToRegexp(path, keys, options);
  return stringToRegexp(path, keys, options);
}
__name(pathToRegexp, "pathToRegexp");
__name2(pathToRegexp, "pathToRegexp");
var escapeRegex = /[.+?^${}()|[\]\\]/g;
function* executeRequest(request) {
  const requestPath = new URL(request.url).pathname;
  for (const route of [...routes].reverse()) {
    if (route.method && route.method !== request.method) {
      continue;
    }
    const routeMatcher = match(route.routePath.replace(escapeRegex, "\\$&"), {
      end: false
    });
    const mountMatcher = match(route.mountPath.replace(escapeRegex, "\\$&"), {
      end: false
    });
    const matchResult = routeMatcher(requestPath);
    const mountMatchResult = mountMatcher(requestPath);
    if (matchResult && mountMatchResult) {
      for (const handler of route.middlewares.flat()) {
        yield {
          handler,
          params: matchResult.params,
          path: mountMatchResult.path
        };
      }
    }
  }
  for (const route of routes) {
    if (route.method && route.method !== request.method) {
      continue;
    }
    const routeMatcher = match(route.routePath.replace(escapeRegex, "\\$&"), {
      end: true
    });
    const mountMatcher = match(route.mountPath.replace(escapeRegex, "\\$&"), {
      end: false
    });
    const matchResult = routeMatcher(requestPath);
    const mountMatchResult = mountMatcher(requestPath);
    if (matchResult && mountMatchResult && route.modules.length) {
      for (const handler of route.modules.flat()) {
        yield {
          handler,
          params: matchResult.params,
          path: matchResult.path
        };
      }
      break;
    }
  }
}
__name(executeRequest, "executeRequest");
__name2(executeRequest, "executeRequest");
var pages_template_worker_default = {
  async fetch(originalRequest, env, workerContext) {
    let request = originalRequest;
    const handlerIterator = executeRequest(request);
    let data = {};
    let isFailOpen = false;
    const next = /* @__PURE__ */ __name2(async (input, init) => {
      if (input !== void 0) {
        let url = input;
        if (typeof input === "string") {
          url = new URL(input, request.url).toString();
        }
        request = new Request(url, init);
      }
      const result = handlerIterator.next();
      if (result.done === false) {
        const { handler, params, path } = result.value;
        const context = {
          request: new Request(request.clone()),
          functionPath: path,
          next,
          params,
          get data() {
            return data;
          },
          set data(value) {
            if (typeof value !== "object" || value === null) {
              throw new Error("context.data must be an object");
            }
            data = value;
          },
          env,
          waitUntil: workerContext.waitUntil.bind(workerContext),
          passThroughOnException: () => {
            isFailOpen = true;
          }
        };
        const response = await handler(context);
        if (!(response instanceof Response)) {
          throw new Error("Your Pages function should return a Response");
        }
        return cloneResponse(response);
      } else if ("ASSETS") {
        const response = await env["ASSETS"].fetch(request);
        return cloneResponse(response);
      } else {
        const response = await fetch(request);
        return cloneResponse(response);
      }
    }, "next");
    try {
      return await next();
    } catch (error) {
      if (isFailOpen) {
        const response = await env["ASSETS"].fetch(request);
        return cloneResponse(response);
      }
      throw error;
    }
  }
};
var cloneResponse = /* @__PURE__ */ __name2((response) => (
  // https://fetch.spec.whatwg.org/#null-body-status
  new Response(
    [101, 204, 205, 304].includes(response.status) ? null : response.body,
    response
  )
), "cloneResponse");
var drainBody = /* @__PURE__ */ __name2(async (request, env, _ctx, middlewareCtx) => {
  try {
    return await middlewareCtx.next(request, env);
  } finally {
    try {
      if (request.body !== null && !request.bodyUsed) {
        const reader = request.body.getReader();
        while (!(await reader.read()).done) {
        }
      }
    } catch (e) {
      console.error("Failed to drain the unused request body.", e);
    }
  }
}, "drainBody");
var middleware_ensure_req_body_drained_default = drainBody;
function reduceError(e) {
  return {
    name: e?.name,
    message: e?.message ?? String(e),
    stack: e?.stack,
    cause: e?.cause === void 0 ? void 0 : reduceError(e.cause)
  };
}
__name(reduceError, "reduceError");
__name2(reduceError, "reduceError");
var jsonError = /* @__PURE__ */ __name2(async (request, env, _ctx, middlewareCtx) => {
  try {
    return await middlewareCtx.next(request, env);
  } catch (e) {
    const error = reduceError(e);
    return Response.json(error, {
      status: 500,
      headers: { "MF-Experimental-Error-Stack": "true" }
    });
  }
}, "jsonError");
var middleware_miniflare3_json_error_default = jsonError;
var __INTERNAL_WRANGLER_MIDDLEWARE__ = [
  middleware_ensure_req_body_drained_default,
  middleware_miniflare3_json_error_default
];
var middleware_insertion_facade_default = pages_template_worker_default;
var __facade_middleware__ = [];
function __facade_register__(...args) {
  __facade_middleware__.push(...args.flat());
}
__name(__facade_register__, "__facade_register__");
__name2(__facade_register__, "__facade_register__");
function __facade_invokeChain__(request, env, ctx, dispatch, middlewareChain) {
  const [head, ...tail] = middlewareChain;
  const middlewareCtx = {
    dispatch,
    next(newRequest, newEnv) {
      return __facade_invokeChain__(newRequest, newEnv, ctx, dispatch, tail);
    }
  };
  return head(request, env, ctx, middlewareCtx);
}
__name(__facade_invokeChain__, "__facade_invokeChain__");
__name2(__facade_invokeChain__, "__facade_invokeChain__");
function __facade_invoke__(request, env, ctx, dispatch, finalMiddleware) {
  return __facade_invokeChain__(request, env, ctx, dispatch, [
    ...__facade_middleware__,
    finalMiddleware
  ]);
}
__name(__facade_invoke__, "__facade_invoke__");
__name2(__facade_invoke__, "__facade_invoke__");
var __Facade_ScheduledController__ = /* @__PURE__ */ __name(class {
  constructor(scheduledTime, cron, noRetry) {
    this.scheduledTime = scheduledTime;
    this.cron = cron;
    this.#noRetry = noRetry;
  }
  #noRetry;
  noRetry() {
    if (!(this instanceof __Facade_ScheduledController__)) {
      throw new TypeError("Illegal invocation");
    }
    this.#noRetry();
  }
}, "__Facade_ScheduledController__");
__name2(__Facade_ScheduledController__, "__Facade_ScheduledController__");
function wrapExportedHandler(worker) {
  if (__INTERNAL_WRANGLER_MIDDLEWARE__ === void 0 || __INTERNAL_WRANGLER_MIDDLEWARE__.length === 0) {
    return worker;
  }
  for (const middleware of __INTERNAL_WRANGLER_MIDDLEWARE__) {
    __facade_register__(middleware);
  }
  const fetchDispatcher = /* @__PURE__ */ __name2(function(request, env, ctx) {
    if (worker.fetch === void 0) {
      throw new Error("Handler does not export a fetch() function.");
    }
    return worker.fetch(request, env, ctx);
  }, "fetchDispatcher");
  return {
    ...worker,
    fetch(request, env, ctx) {
      const dispatcher = /* @__PURE__ */ __name2(function(type, init) {
        if (type === "scheduled" && worker.scheduled !== void 0) {
          const controller = new __Facade_ScheduledController__(
            Date.now(),
            init.cron ?? "",
            () => {
            }
          );
          return worker.scheduled(controller, env, ctx);
        }
      }, "dispatcher");
      return __facade_invoke__(request, env, ctx, dispatcher, fetchDispatcher);
    }
  };
}
__name(wrapExportedHandler, "wrapExportedHandler");
__name2(wrapExportedHandler, "wrapExportedHandler");
function wrapWorkerEntrypoint(klass) {
  if (__INTERNAL_WRANGLER_MIDDLEWARE__ === void 0 || __INTERNAL_WRANGLER_MIDDLEWARE__.length === 0) {
    return klass;
  }
  for (const middleware of __INTERNAL_WRANGLER_MIDDLEWARE__) {
    __facade_register__(middleware);
  }
  return class extends klass {
    #fetchDispatcher = (request, env, ctx) => {
      this.env = env;
      this.ctx = ctx;
      if (super.fetch === void 0) {
        throw new Error("Entrypoint class does not define a fetch() function.");
      }
      return super.fetch(request);
    };
    #dispatcher = (type, init) => {
      if (type === "scheduled" && super.scheduled !== void 0) {
        const controller = new __Facade_ScheduledController__(
          Date.now(),
          init.cron ?? "",
          () => {
          }
        );
        return super.scheduled(controller);
      }
    };
    fetch(request) {
      return __facade_invoke__(
        request,
        this.env,
        this.ctx,
        this.#dispatcher,
        this.#fetchDispatcher
      );
    }
  };
}
__name(wrapWorkerEntrypoint, "wrapWorkerEntrypoint");
__name2(wrapWorkerEntrypoint, "wrapWorkerEntrypoint");
var WRAPPED_ENTRY;
if (typeof middleware_insertion_facade_default === "object") {
  WRAPPED_ENTRY = wrapExportedHandler(middleware_insertion_facade_default);
} else if (typeof middleware_insertion_facade_default === "function") {
  WRAPPED_ENTRY = wrapWorkerEntrypoint(middleware_insertion_facade_default);
}
var middleware_loader_entry_default = WRAPPED_ENTRY;

// ../hubtest/node_modules/wrangler/templates/middleware/middleware-ensure-req-body-drained.ts
var drainBody2 = /* @__PURE__ */ __name(async (request, env, _ctx, middlewareCtx) => {
  try {
    return await middlewareCtx.next(request, env);
  } finally {
    try {
      if (request.body !== null && !request.bodyUsed) {
        const reader = request.body.getReader();
        while (!(await reader.read()).done) {
        }
      }
    } catch (e) {
      console.error("Failed to drain the unused request body.", e);
    }
  }
}, "drainBody");
var middleware_ensure_req_body_drained_default2 = drainBody2;

// ../hubtest/node_modules/wrangler/templates/middleware/middleware-miniflare3-json-error.ts
function reduceError2(e) {
  return {
    name: e?.name,
    message: e?.message ?? String(e),
    stack: e?.stack,
    cause: e?.cause === void 0 ? void 0 : reduceError2(e.cause)
  };
}
__name(reduceError2, "reduceError");
var jsonError2 = /* @__PURE__ */ __name(async (request, env, _ctx, middlewareCtx) => {
  try {
    return await middlewareCtx.next(request, env);
  } catch (e) {
    const error = reduceError2(e);
    return Response.json(error, {
      status: 500,
      headers: { "MF-Experimental-Error-Stack": "true" }
    });
  }
}, "jsonError");
var middleware_miniflare3_json_error_default2 = jsonError2;

// .wrangler/tmp/bundle-gs9Zkx/middleware-insertion-facade.js
var __INTERNAL_WRANGLER_MIDDLEWARE__2 = [
  middleware_ensure_req_body_drained_default2,
  middleware_miniflare3_json_error_default2
];
var middleware_insertion_facade_default2 = middleware_loader_entry_default;

// ../hubtest/node_modules/wrangler/templates/middleware/common.ts
var __facade_middleware__2 = [];
function __facade_register__2(...args) {
  __facade_middleware__2.push(...args.flat());
}
__name(__facade_register__2, "__facade_register__");
function __facade_invokeChain__2(request, env, ctx, dispatch, middlewareChain) {
  const [head, ...tail] = middlewareChain;
  const middlewareCtx = {
    dispatch,
    next(newRequest, newEnv) {
      return __facade_invokeChain__2(newRequest, newEnv, ctx, dispatch, tail);
    }
  };
  return head(request, env, ctx, middlewareCtx);
}
__name(__facade_invokeChain__2, "__facade_invokeChain__");
function __facade_invoke__2(request, env, ctx, dispatch, finalMiddleware) {
  return __facade_invokeChain__2(request, env, ctx, dispatch, [
    ...__facade_middleware__2,
    finalMiddleware
  ]);
}
__name(__facade_invoke__2, "__facade_invoke__");

// .wrangler/tmp/bundle-gs9Zkx/middleware-loader.entry.ts
var __Facade_ScheduledController__2 = class {
  constructor(scheduledTime, cron, noRetry) {
    this.scheduledTime = scheduledTime;
    this.cron = cron;
    this.#noRetry = noRetry;
  }
  #noRetry;
  noRetry() {
    if (!(this instanceof __Facade_ScheduledController__2)) {
      throw new TypeError("Illegal invocation");
    }
    this.#noRetry();
  }
};
__name(__Facade_ScheduledController__2, "__Facade_ScheduledController__");
function wrapExportedHandler2(worker) {
  if (__INTERNAL_WRANGLER_MIDDLEWARE__2 === void 0 || __INTERNAL_WRANGLER_MIDDLEWARE__2.length === 0) {
    return worker;
  }
  for (const middleware of __INTERNAL_WRANGLER_MIDDLEWARE__2) {
    __facade_register__2(middleware);
  }
  const fetchDispatcher = /* @__PURE__ */ __name(function(request, env, ctx) {
    if (worker.fetch === void 0) {
      throw new Error("Handler does not export a fetch() function.");
    }
    return worker.fetch(request, env, ctx);
  }, "fetchDispatcher");
  return {
    ...worker,
    fetch(request, env, ctx) {
      const dispatcher = /* @__PURE__ */ __name(function(type, init) {
        if (type === "scheduled" && worker.scheduled !== void 0) {
          const controller = new __Facade_ScheduledController__2(
            Date.now(),
            init.cron ?? "",
            () => {
            }
          );
          return worker.scheduled(controller, env, ctx);
        }
      }, "dispatcher");
      return __facade_invoke__2(request, env, ctx, dispatcher, fetchDispatcher);
    }
  };
}
__name(wrapExportedHandler2, "wrapExportedHandler");
function wrapWorkerEntrypoint2(klass) {
  if (__INTERNAL_WRANGLER_MIDDLEWARE__2 === void 0 || __INTERNAL_WRANGLER_MIDDLEWARE__2.length === 0) {
    return klass;
  }
  for (const middleware of __INTERNAL_WRANGLER_MIDDLEWARE__2) {
    __facade_register__2(middleware);
  }
  return class extends klass {
    #fetchDispatcher = (request, env, ctx) => {
      this.env = env;
      this.ctx = ctx;
      if (super.fetch === void 0) {
        throw new Error("Entrypoint class does not define a fetch() function.");
      }
      return super.fetch(request);
    };
    #dispatcher = (type, init) => {
      if (type === "scheduled" && super.scheduled !== void 0) {
        const controller = new __Facade_ScheduledController__2(
          Date.now(),
          init.cron ?? "",
          () => {
          }
        );
        return super.scheduled(controller);
      }
    };
    fetch(request) {
      return __facade_invoke__2(
        request,
        this.env,
        this.ctx,
        this.#dispatcher,
        this.#fetchDispatcher
      );
    }
  };
}
__name(wrapWorkerEntrypoint2, "wrapWorkerEntrypoint");
var WRAPPED_ENTRY2;
if (typeof middleware_insertion_facade_default2 === "object") {
  WRAPPED_ENTRY2 = wrapExportedHandler2(middleware_insertion_facade_default2);
} else if (typeof middleware_insertion_facade_default2 === "function") {
  WRAPPED_ENTRY2 = wrapWorkerEntrypoint2(middleware_insertion_facade_default2);
}
var middleware_loader_entry_default2 = WRAPPED_ENTRY2;
export {
  __INTERNAL_WRANGLER_MIDDLEWARE__2 as __INTERNAL_WRANGLER_MIDDLEWARE__,
  middleware_loader_entry_default2 as default
};
//# sourceMappingURL=functionsWorker-0.44848912176887556.js.map
