/* 꿈맵 가져오기·내보내기
   KkumMapIO.importFile(file) → Promise<{ map, title, format }>
   KkumMapIO.parse(text, name) → { map, title, format }
   지원: 씽크와이즈 XML(.xml)·텍스트(.txt), FreeMind·Freeplane(.mm), OPML(.opml), XMind(.xmind), 마크다운(.md), 들여쓴 글
   내보내기: toFreeMind(map), toOPML(map), toMarkdown(map), toTabText(map) */
(function (root) {
  'use strict';
  const MD = root.KkumMD;
  const uid = () => 'n' + Math.random().toString(36).slice(2, 10);
  const node = (text) => ({ id: uid(), text: clean(text), children: [] });
  // 제목의 줄바꿈은 살리고(씽크와이즈 여러 줄 주제), 줄마다 빈칸만 정리합니다.
  function clean(s) { return String(s == null ? '' : s).replace(/\u00a0/g, ' ').replace(/\r/g, '').split('\n').map((l) => l.replace(/[ \t]+/g, ' ').trim()).filter(Boolean).join('\n'); }
  const escX = (s) => String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/\n/g, '&#10;');
  const oneLine = (s) => String(s || '').replace(/\s*\n\s*/g, ' ');

  /* ---------- 글자 인코딩 (씽크와이즈 텍스트는 EUC-KR일 수 있음) ---------- */
  function decode(buf) {
    const b = new Uint8Array(buf);
    if (b[0] === 0xff && b[1] === 0xfe) return new TextDecoder('utf-16le').decode(b);
    if (b[0] === 0xfe && b[1] === 0xff) return new TextDecoder('utf-16be').decode(b);
    const head = new TextDecoder('ascii').decode(b.slice(0, 200));
    const m = head.match(/encoding=["']([\w-]+)["']/i);
    if (m && !/utf-?8/i.test(m[1])) { try { return new TextDecoder(m[1].toLowerCase()).decode(b); } catch (e) { /* 아래로 */ } }
    try { return new TextDecoder('utf-8', { fatal: true }).decode(b); } catch (e) { /* utf-8이 아니면 */ }
    try { return new TextDecoder('euc-kr').decode(b); } catch (e) { return new TextDecoder('utf-8').decode(b); }
  }

  /* ---------- XML 일반 읽기 (씽크와이즈·알 수 없는 XML) ---------- */
  const LABEL_ATTRS = ['text', 'TEXT', 'title', 'Title', 'name', 'Name', 'caption', 'Caption', 'label', 'Label', 'subject', 'Subject', 'value', 'Value', 'topic', 'Topic'];
  const LABEL_TAGS = /^(text|title|caption|label|name|subject|topictext|topic-title|plaintext|string|value|content)$/i;
  const NOTE_TAGS = /^(note|notes|memo|comment|description|desc|richcontent)$/i;
  const LINK_ATTRS = ['link', 'LINK', 'href', 'url', 'URL', 'hyperlink', 'Hyperlink'];
  const kids = (el) => Array.from(el.children || []);
  // XML 속성 이름은 대소문자를 가리므로(Text·TEXT·text) 소문자로 맞춰 찾습니다.
  function attr(el, names) {
    if (!el || !el.attributes) return '';
    const want = names.map((n) => n.toLowerCase());
    for (const w of want) for (const a of Array.from(el.attributes)) if (a.name.replace(/^.*:/, '').toLowerCase() === w && a.value.trim()) return a.value;
    return '';
  }
  const local = (el) => (el.localName || el.nodeName || '').replace(/^.*:/, '');

  function parseXML(text) {
    const doc = new DOMParser().parseFromString(text.replace(/^\uFEFF/, ''), 'application/xml');
    if (doc.getElementsByTagName('parsererror').length) throw new Error('XML 파일을 읽지 못했습니다. 파일이 깨졌거나 XML 형식이 아닐 수 있습니다.');
    return doc;
  }
  function ownLabel(el, nodeTag) {
    const v0 = attr(el, LABEL_ATTRS); if (v0) return v0;
    for (const c of kids(el)) {
      if (local(c) === nodeTag) continue;
      if (LABEL_TAGS.test(local(c)) && !/link|url/i.test(local(c))) { const v = c.getAttribute('value') || c.textContent; if (v && v.trim()) return v; }
    }
    // 자식 요소 없이 글만 있는 경우
    const direct = Array.from(el.childNodes).filter((n) => n.nodeType === 3 || n.nodeType === 4).map((n) => n.nodeValue).join('').trim();
    if (direct) return direct;
    return '';
  }
  function ownNote(el, nodeTag) {
    for (const c of kids(el)) {
      if (local(c) === nodeTag) continue;
      if (NOTE_TAGS.test(local(c))) { const v = (c.textContent || '').replace(/\s+\n/g, '\n').trim(); if (v) return v.slice(0, 4000); }
    }
    return attr(el, ['note', 'memo', 'notes', 'comment']).trim();
  }
  function ownLink(el, nodeTag) {
    const v0 = attr(el, LINK_ATTRS); if (/^https?:\/\//.test(v0)) return v0;
    for (const c of kids(el)) {
      if (local(c) === nodeTag || !/link|url|href/i.test(local(c))) continue;
      const v = attr(c, LINK_ATTRS.concat(['value', 'path', 'target'])); if (/^https?:\/\//.test(v)) return v;
      const t = (c.textContent || '').trim(); if (/^https?:\/\/\S+$/.test(t)) return t;
    }
    return '';
  }

  // 스스로 겹쳐 들어가는(자기 안에 같은 이름이 또 있는) 요소 중 가장 많은 것을 가지로 봅니다.
  function guessNodeTag(doc) {
    const count = {}; const nested = {};
    const all = doc.getElementsByTagName('*');
    for (const el of all) {
      const t = local(el); count[t] = (count[t] || 0) + 1;
      let p = el.parentElement; let depth = 0;
      while (p && depth < 6) { if (local(p) === t) { nested[t] = (nested[t] || 0) + 1; break; } p = p.parentElement; depth++; }
    }
    let best = null; let score = 0;
    for (const t of Object.keys(nested)) { if (LABEL_TAGS.test(t) || NOTE_TAGS.test(t)) continue; const s = nested[t] * 2 + count[t]; if (s > score) { score = s; best = t; } }
    if (best) return best;
    // 겹치는 요소가 없으면 제목 속성을 가진 가장 흔한 요소
    for (const t of Object.keys(count).sort((a, b) => count[b] - count[a])) {
      const el = doc.getElementsByTagName(t)[0]; if (attr(el, LABEL_ATTRS)) return t;
    }
    return null;
  }
  function fromXMLTree(doc, nodeTag) {
    const tops = Array.from(doc.getElementsByTagName('*')).filter((el) => local(el) === nodeTag && !hasAncestor(el, nodeTag));
    const build = (el) => {
      const n = node(ownLabel(el, nodeTag) || '(제목 없음)');
      const note = ownNote(el, nodeTag); if (note && note !== n.text) n.note = note;
      const link = ownLink(el, nodeTag); if (link) n.link = link;
      const folded = attr(el, ['folded', 'collapsed', 'fold']);
      if (folded === 'true' || folded === '1') n.collapsed = true;
      const col = attr(el, ['color', 'linecolor', 'branchcolor']);
      if (col && /^#[0-9a-f]{6}$/i.test(col)) n.color = col;
      const direct = findChildNodes(el, nodeTag);
      n.children = direct.map(build);
      return n;
    };
    const trees = tops.map(build);
    if (trees.length === 1) return trees[0];
    const r = node('가져온 마인드맵'); r.children = trees; return r;
  }
  // 바로 아래 가지(중간에 묶음 요소가 있어도 찾기): 다른 가지를 거치지 않고 닿는 가지
  function findChildNodes(el, tag) {
    const out = [];
    const visit = (p) => { for (const c of kids(p)) { if (local(c) === tag) out.push(c); else visit(c); } };
    visit(el); return out;
  }
  function hasAncestor(el, tag) { let p = el.parentElement; while (p) { if (local(p) === tag) return true; p = p.parentElement; } return false; }

  /* 씽크와이즈(영문판 이름 MindMapper) XML: <MindMapper><item><title>…</title><font/><item>…</item></item>
     isRollUp=1 접힘, branchColor=RRGGBBAA 가지 색, posx로 중심의 왼쪽·오른쪽 */
  function parseMindMapper(doc) {
    const rgb = (v) => { const m = /^([0-9a-f]{6})[0-9a-f]{2}$/i.exec(v || ''); return m && m[1].toLowerCase() !== '000000' && m[1].toLowerCase() !== 'ffffff' ? '#' + m[1].toLowerCase() : null; };
    const itemsOf = (el) => kids(el).filter((c) => local(c) === 'item');
    const titleOf = (el) => { const t = kids(el).find((c) => local(c) === 'title'); return clean(t ? t.textContent : ''); };
    let tops = itemsOf(doc.documentElement).filter((el) => titleOf(el) || itemsOf(el).length);   // 빈 떠 있는 주제는 버림
    if (!tops.length) throw new Error('씽크와이즈 파일 안에 주제가 없습니다.');
    const rootEl = tops[0];
    const rx = parseFloat(rootEl.getAttribute('posx')) || 0;
    const build = (el, depth, parentColor) => {
      const n = node(titleOf(el) || '(제목 없음)');
      if (el.getAttribute('isRollUp') === '1' && itemsOf(el).length) n.collapsed = true;
      const col = rgb(el.getAttribute('branchColor'));
      if (col && depth >= 1 && col !== parentColor) n.color = col;
      if (depth === 1) { const x = parseFloat(el.getAttribute('posx')); if (!isNaN(x)) n.side = x < rx ? 'left' : 'right'; }
      const font = kids(el).find((c) => local(c) === 'font'); if (font && font.getAttribute('bold') === '1' && depth > 0) n.bold = true;
      const note = ownNote(el, 'item'); if (note) n.note = note;
      const link = ownLink(el, 'item'); if (link) n.link = link;
      n.children = itemsOf(el).map((c) => build(c, depth + 1, (depth >= 1 ? (col || parentColor) : col) || parentColor));
      return n;
    };
    const root = build(rootEl, 0, null);
    // 중심과 떨어져 떠 있는 주제는 중심 아래 가지로 붙임
    tops.slice(1).forEach((el) => { const f = build(el, 1, null); f.text = f.text || '떠 있는 주제'; root.children.push(f); });
    return { map: { version: 1, root }, format: '씽크와이즈 XML' };
  }

  function parseGenericXML(text) {
    const doc = parseXML(text);
    const rootTag = local(doc.documentElement).toLowerCase();
    if (rootTag === 'mindmapper' || rootTag === 'thinkwise') return parseMindMapper(doc);
    if (rootTag === 'map' && doc.getElementsByTagName('node').length) return { map: { version: 1, root: fromXMLTree(doc, 'node') }, format: 'FreeMind' };
    if (rootTag === 'opml') return parseOPMLDoc(doc);
    if (rootTag === 'xmap-content') return { map: { version: 1, root: fromXMLTree(doc, 'topic') }, format: 'XMind(옛 형식)' };
    const tag = guessNodeTag(doc);
    if (!tag) throw new Error('이 XML에서 가지 구조를 찾지 못했습니다. 파일을 보내 주시면 맞춰 드리겠습니다.');
    return { map: { version: 1, root: fromXMLTree(doc, tag) }, format: `XML(<${tag}>)` };
  }
  function parseOPMLDoc(doc) {
    const body = doc.getElementsByTagName('body')[0];
    const build = (el) => { const n = node(el.getAttribute('text') || el.getAttribute('title') || ''); const note = el.getAttribute('_note'); if (note) n.note = note; n.children = kids(el).filter((c) => local(c) === 'outline').map(build); return n; };
    const tops = body ? kids(body).filter((c) => local(c) === 'outline').map(build) : [];
    const t = doc.getElementsByTagName('title')[0];
    let r;
    if (tops.length === 1) r = tops[0]; else { r = node((t && t.textContent) || '가져온 마인드맵'); r.children = tops; }
    return { map: { version: 1, root: r }, format: 'OPML' };
  }

  /* ---------- 들여쓴 글 (씽크와이즈 텍스트 내보내기) ---------- */
  function parseIndentText(text) {
    const lines = text.replace(/^\uFEFF/, '').replace(/\r/g, '').split('\n').filter((l) => l.trim());
    if (!lines.length) throw new Error('빈 파일입니다.');
    // 마크다운처럼 보이면 마크다운으로
    if (lines.some((l) => /^#{1,6}\s/.test(l)) || lines.filter((l) => /^\s*([-*+]|\d+[.)])\s/.test(l)).length > lines.length / 2) return { map: MD.mapFromOutline(text), format: '마크다운 개요' };
    // 번호식 (1. / 1.1 / 1.1.1)
    if (lines.filter((l) => /^\s*\d+(\.\d+)*\.?\s+\S/.test(l)).length >= lines.length * 0.6) {
      const items = lines.map((l) => { const m = l.trim().match(/^(\d+(?:\.\d+)*)\.?\s+(.*)$/); return m ? { level: m[1].split('.').length, text: m[2] } : { level: 99, text: l.trim() }; });
      return { map: fromLevels(items), format: '번호 개요' };
    }
    const width = (l) => { const m = l.match(/^[\t \u3000]*/)[0]; let w = 0; for (const ch of m) w += ch === '\t' ? 4 : ch === '\u3000' ? 2 : 1; return w; };
    const ws = [...new Set(lines.map(width))].sort((a, b) => a - b);
    const items = lines.map((l) => ({ level: ws.indexOf(width(l)), text: l.trim().replace(/^([-*•·▶▷■□●○◆◇※]|\d+[.)])\s*/, '') }));
    return { map: fromLevels(items), format: '들여쓴 글' };
  }
  function fromLevels(items) {
    const lv0 = items.filter((i) => i.level === Math.min(...items.map((x) => x.level)));
    let r; let rest = items;
    const min = Math.min(...items.map((x) => x.level));
    if (lv0.length === 1 && items[0].level === min) { r = node(items[0].text); rest = items.slice(1); } else r = node('가져온 마인드맵');
    const base = lv0.length === 1 && items[0].level === min ? min + 1 : min;
    const path = [r];
    for (const it of rest) {
      const d = Math.max(0, Math.min(it.level - base, path.length - 1));
      const n = node(it.text); path[d].children.push(n); path.length = d + 1; path.push(n);
    }
    return { version: 1, root: r };
  }

  /* ---------- XMind (.xmind = zip) ---------- */
  async function unzip(buf) {
    const b = new Uint8Array(buf); const dv = new DataView(buf); const files = {};
    let eocd = -1; for (let i = b.length - 22; i >= Math.max(0, b.length - 65557); i--) if (dv.getUint32(i, true) === 0x06054b50) { eocd = i; break; }
    if (eocd < 0) throw new Error('압축 파일을 읽지 못했습니다.');
    let p = dv.getUint32(eocd + 16, true); const n = dv.getUint16(eocd + 10, true);
    for (let k = 0; k < n; k++) {
      const method = dv.getUint16(p + 10, true); const csize = dv.getUint32(p + 20, true); const nl = dv.getUint16(p + 28, true); const el = dv.getUint16(p + 30, true); const cl = dv.getUint16(p + 32, true); const off = dv.getUint32(p + 42, true);
      const name = new TextDecoder().decode(b.slice(p + 46, p + 46 + nl));
      const lnl = dv.getUint16(off + 26, true); const lel = dv.getUint16(off + 28, true); const data = b.slice(off + 30 + lnl + lel, off + 30 + lnl + lel + csize);
      files[name] = { method, data }; p += 46 + nl + el + cl;
    }
    const read = async (name) => {
      const f = files[name]; if (!f) return null;
      if (f.method === 0) return new TextDecoder().decode(f.data);
      const ds = new DecompressionStream('deflate-raw'); const s = new Blob([f.data]).stream().pipeThrough(ds);
      return new TextDecoder().decode(await new Response(s).arrayBuffer());
    };
    return { names: Object.keys(files), read };
  }
  async function parseXMind(buf) {
    const z = await unzip(buf);
    const json = await z.read('content.json');
    if (json) {
      const sheets = JSON.parse(json); const sheet = sheets[0]; if (!sheet) throw new Error('XMind 안에 시트가 없습니다.');
      const build = (t) => { const n = node(t.title || ''); if (t.notes && t.notes.plain && t.notes.plain.content) n.note = t.notes.plain.content; if (t.href && /^https?:/.test(t.href)) n.link = t.href; const ch = (t.children && (t.children.attached || [])) || []; n.children = ch.map(build); return n; };
      return { map: { version: 1, root: build(sheet.rootTopic) }, format: 'XMind' };
    }
    const xml = await z.read('content.xml'); if (!xml) throw new Error('XMind 파일 내용을 찾지 못했습니다.');
    const doc = parseXML(xml); const sheet = doc.getElementsByTagName('sheet')[0];
    const topic = sheet ? Array.from(sheet.children).find((c) => local(c) === 'topic') : doc.getElementsByTagName('topic')[0];
    const build = (t) => { const title = Array.from(t.children).find((c) => local(c) === 'title'); const n = node(title ? title.textContent : ''); const ch = Array.from(t.children).find((c) => local(c) === 'children'); if (ch) { Array.from(ch.children).filter((c) => local(c) === 'topics').forEach((ts) => { if ((ts.getAttribute('type') || 'attached') === 'attached') Array.from(ts.children).filter((c) => local(c) === 'topic').forEach((c) => n.children.push(build(c))); }); } return n; };
    return { map: { version: 1, root: build(topic) }, format: 'XMind(옛 형식)' };
  }

  /* ---------- 입구 ---------- */
  function parse(text, name = '') {
    const ext = (name.match(/\.([a-z0-9]+)$/i) || [])[1] || '';
    const t = text.trim();
    let r;
    if (/^(xml|mm|opml)$/i.test(ext) || t.startsWith('<')) r = parseGenericXML(text);
    else if (/^rtf$/i.test(ext) || t.startsWith('{\\rtf')) r = parseIndentText(rtfToText(text));
    else r = parseIndentText(text);
    if (/^rtf$/i.test(ext)) r.format = 'RTF(글만)';
    const title = (r.map.root.text && r.map.root.text !== '가져온 마인드맵') ? oneLine(r.map.root.text) : name.replace(/\.[^.]+$/, '') || '가져온 마인드맵';
    if (r.map.root.text === '가져온 마인드맵') r.map.root.text = title;
    return { ...r, title, count: count(r.map.root) };
  }
  function count(n) { let k = 1; (n.children || []).forEach((c) => { k += count(c); }); return k; }
  function rtfToText(rtf) {
    // 단순 RTF → 글 (들여쓰기 \tab 유지)
    let s = rtf.replace(/\\'([0-9a-f]{2})/gi, (m, h) => String.fromCharCode(parseInt(h, 16)));
    s = s.replace(/\\u(-?\d+)\??/g, (m, d) => String.fromCharCode(d < 0 ? +d + 65536 : +d));
    s = s.replace(/\{\\\*[^{}]*\}/g, '').replace(/\{\\(fonttbl|colortbl|stylesheet|info)[\s\S]*?\}\}/g, '');
    s = s.replace(/\\par[d]?\b ?/g, '\n').replace(/\\tab\b ?/g, '\t').replace(/\\li(\d+)/g, (m, n) => '\u0001' + n + '\u0002');
    s = s.replace(/\\[a-z]+-?\d* ?/gi, '').replace(/[{}]/g, '');
    s = s.split('\n').map((l) => { const m = l.match(/\u0001(\d+)\u0002/); const ind = m ? Math.round(+m[1] / 360) : 0; return '\t'.repeat(ind) + l.replace(/\u0001\d+\u0002/g, ''); }).join('\n');
    return s;
  }
  async function importFile(file) {
    const name = file.name || '';
    const buf = await file.arrayBuffer();
    if (/\.xmind$/i.test(name)) { const r = await parseXMind(buf); r.title = r.map.root.text || name.replace(/\.[^.]+$/, ''); r.count = count(r.map.root); return r; }
    if (/\.twd$/i.test(name)) throw new Error('씽크와이즈 원본(.twd)은 읽을 수 없습니다. 씽크와이즈에서 [다른 이름으로 저장] → XML(.xml) 또는 텍스트(.txt)로 저장한 파일을 넣어 주세요.');
    if (/\.(docx|xlsx|pptx|hwp|pdf)$/i.test(name)) throw new Error('이 형식은 가지 구조가 남지 않습니다. 씽크와이즈에서 XML(.xml) 또는 텍스트(.txt)로 저장해 주세요.');
    return parse(decode(buf), name);
  }

  /* ---------- 내보내기 ---------- */
  function toFreeMind(map) {
    const walk = (n, d) => {
      const pad = '  '.repeat(d);
      const attrs = [`TEXT="${escX(n.text)}"`, n.link ? `LINK="${escX(n.link)}"` : '', n.collapsed ? 'FOLDED="true"' : '', n.color ? `COLOR="${n.color}"` : '', d === 1 && n.side ? `POSITION="${n.side}"` : ''].filter(Boolean).join(' ');
      const note = n.note ? `${pad}  <richcontent TYPE="NOTE"><html><body><p>${escX(n.note)}</p></body></html></richcontent>\n` : '';
      const ch = (n.children || []).map((c) => walk(c, d + 1)).join('');
      return (ch || note) ? `${pad}<node ${attrs}>\n${note}${ch}${pad}</node>\n` : `${pad}<node ${attrs}/>\n`;
    };
    return `<map version="1.0.1">\n${walk(map.root, 0)}</map>\n`;
  }
  function toOPML(map) {
    const walk = (n, d) => { const pad = '  '.repeat(d + 2); const a = `text="${escX(oneLine(n.text))}"${n.note ? ` _note="${escX(n.note)}"` : ''}`; const ch = (n.children || []).map((c) => walk(c, d + 1)).join(''); return ch ? `${pad}<outline ${a}>\n${ch}${pad}</outline>\n` : `${pad}<outline ${a}/>\n`; };
    return `<?xml version="1.0" encoding="UTF-8"?>\n<opml version="2.0">\n  <head><title>${escX(map.root.text)}</title></head>\n  <body>\n${walk(map.root, 0)}  </body>\n</opml>\n`;
  }
  function toTabText(map) { const out = []; const walk = (n, d) => { out.push('\t'.repeat(d) + oneLine(n.text)); (n.children || []).forEach((c) => walk(c, d + 1)); }; walk(map.root, 0); return out.join('\r\n'); }
  const toMarkdown = (map) => MD.mapToOutline(map);

  root.KkumMapIO = { parse, importFile, decode, toFreeMind, toOPML, toTabText, toMarkdown, count };
}(typeof self !== 'undefined' ? self : this));
