/* 꿈맵·꿈문서 백업 묶음 만들기 (브라우저·PC 앱 함께 씀)
   KkumBackup.buildFiles(docs) → [{ name, data }]   docs: [{ id, title, folder, kind, content, updated }]
   KkumBackup.zip(files) → Uint8Array (압축하지 않은 zip, 한글 파일 이름 그대로)
   KkumBackup.parseBackup(json) → docs 배열 (전체원본.json 되살리기용) */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./kkum-md.js'));
  else root.KkumBackup = factory(root.KkumMD);
}(typeof self !== 'undefined' ? self : this, function (MD) {
  'use strict';
  const enc = new TextEncoder();
  const escX = (s) => String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/\n/g, '&#10;');
  const safe = (t, fb) => (String(t || '').replace(/[\\/:*?"<>|\r\n\t]+/g, ' ').replace(/\s+/g, ' ').replace(/^[. ]+|[. ]+$/g, '').slice(0, 80) || fb);
  const pad = (n) => String(n).padStart(2, '0');
  const stamp = (t) => { const d = new Date(t || Date.now()); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; };

  function toFreeMind(map) {
    const walk = (n, d) => {
      const sp = '  '.repeat(d);
      const attrs = [`TEXT="${escX(n.text)}"`, n.link ? `LINK="${escX(n.link)}"` : '', n.collapsed ? 'FOLDED="true"' : '', n.color ? `COLOR="${n.color}"` : '', d === 1 && n.side ? `POSITION="${n.side}"` : ''].filter(Boolean).join(' ');
      const note = n.note ? `${sp}  <richcontent TYPE="NOTE"><html><body><p>${escX(n.note)}</p></body></html></richcontent>\n` : '';
      const ch = (n.children || []).map((c) => walk(c, d + 1)).join('');
      return (ch || note) ? `${sp}<node ${attrs}>\n${note}${ch}${sp}</node>\n` : `${sp}<node ${attrs}/>\n`;
    };
    return `<map version="1.0.1">\n${walk(map.root, 0)}</map>\n`;
  }

  function buildFiles(docs, opt = {}) {
    const files = []; const used = new Set();
    const uniq = (name) => { let n = name; let k = 2; while (used.has(n.toLowerCase())) { n = name.replace(/(\.[^.\/]+)$/, ` (${k})$1`); k += 1; } used.add(n.toLowerCase()); return n; };
    let maps = 0; let texts = 0;
    for (const d of docs) {
      if (!d || !d.content || d.deleted) continue;
      const folder = d.folder ? safe(d.folder, '') + '/' : '';
      const title = safe(d.title, '제목 없음');
      if (d.content.kind === 'mindmap' && d.content.map && d.content.map.root) {
        const base = uniq(`꿈맵/${folder}${title}.mm`).replace(/\.mm$/, '');
        used.add((base + '.md').toLowerCase());
        files.push({ name: base + '.mm', data: toFreeMind(d.content.map) });
        files.push({ name: base + '.md', data: MD.mapToOutline(d.content.map) + '\n' });
        maps += 1;
      } else {
        const name = uniq(`꿈문서/${folder}${title}.md`);
        let md = ''; try { md = MD.toMarkdown(d.content); } catch (e) { md = d.text || ''; }
        files.push({ name, data: `# ${d.title || '제목 없음'}\n\n${md}\n` });
        texts += 1;
      }
    }
    const raw = { kind: 'kkum-backup', version: 1, exportedAt: new Date().toISOString(), docs: docs.filter((d) => d && !d.deleted).map((d) => ({ id: d.id, title: d.title, folder: d.folder || '', kind: d.kind || (d.content && d.content.kind === 'mindmap' ? 'mindmap' : 'doc'), content: d.content, updated: d.updated })) };
    files.push({ name: '전체원본.json', data: JSON.stringify(raw) });
    files.push({ name: '읽어보기.txt', data: [
      `꿈맵·꿈문서 백업 (${stamp()})`, '',
      `마인드맵 ${maps}개: 꿈맵 폴더 (.mm = FreeMind 형식 — XMind·Freeplane 등에서 열 수 있음, .md = 개요 글)`,
      `글 문서 ${texts}개: 꿈문서 폴더 (.md = 마크다운 글)`, '',
      '전체원본.json: 꿈맵·꿈문서의 [가져오기]에 넣으면 모두 그대로 되살릴 수 있습니다.',
    ].join('\r\n') });
    return { files, maps, texts, name: opt.name || `꿈맵·꿈문서 백업 ${stamp()}.zip` };
  }

  /* ---------- zip (저장 방식, CRC32) ---------- */
  const CRC = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
  function crc32(b) { let c = 0xffffffff; for (let i = 0; i < b.length; i++) c = CRC[(c ^ b[i]) & 0xff] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; }
  function zip(files) {
    const parts = []; const central = []; let off = 0;
    const d = new Date(); const dosT = (d.getHours() << 11) | (d.getMinutes() << 5) | (d.getSeconds() >> 1); const dosD = ((d.getFullYear() - 1980) << 9) | ((d.getMonth() + 1) << 5) | d.getDate();
    for (const f of files) {
      const name = enc.encode(f.name); const data = typeof f.data === 'string' ? enc.encode(f.data) : f.data; const crc = crc32(data);
      const h = new DataView(new ArrayBuffer(30));
      h.setUint32(0, 0x04034b50, true); h.setUint16(4, 20, true); h.setUint16(6, 0x0800, true); h.setUint16(8, 0, true);
      h.setUint16(10, dosT, true); h.setUint16(12, dosD, true); h.setUint32(14, crc, true); h.setUint32(18, data.length, true); h.setUint32(22, data.length, true);
      h.setUint16(26, name.length, true); h.setUint16(28, 0, true);
      parts.push(new Uint8Array(h.buffer), name, data);
      const c = new DataView(new ArrayBuffer(46));
      c.setUint32(0, 0x02014b50, true); c.setUint16(4, 20, true); c.setUint16(6, 20, true); c.setUint16(8, 0x0800, true); c.setUint16(10, 0, true);
      c.setUint16(12, dosT, true); c.setUint16(14, dosD, true); c.setUint32(16, crc, true); c.setUint32(20, data.length, true); c.setUint32(24, data.length, true);
      c.setUint16(28, name.length, true); c.setUint32(42, off, true);
      central.push(new Uint8Array(c.buffer), name);
      off += 30 + name.length + data.length;
    }
    const cdSize = central.reduce((a, b) => a + b.length, 0);
    const e = new DataView(new ArrayBuffer(22));
    e.setUint32(0, 0x06054b50, true); e.setUint16(8, files.length, true); e.setUint16(10, files.length, true); e.setUint32(12, cdSize, true); e.setUint32(16, off, true);
    const all = [...parts, ...central, new Uint8Array(e.buffer)];
    const out = new Uint8Array(all.reduce((a, b) => a + b.length, 0)); let p = 0; for (const a of all) { out.set(a, p); p += a.length; }
    return out;
  }

  // 전체원본.json 또는 드림퀘스트온 '내 데이터 내보내기' 파일 → 되살릴 문서 목록
  function parseBackup(obj) {
    if (!obj || typeof obj !== 'object') return null;
    if (obj.kind === 'kkum-backup' && Array.isArray(obj.docs)) return obj.docs.filter((d) => d && d.content);
    if (Array.isArray(obj.docs) && obj.docs.length && typeof obj.docs[0].content === 'string') {
      return obj.docs.filter((d) => !d.deleted).map((d) => { let c = null; try { c = JSON.parse(d.content); } catch (e) { /* */ } return c ? { title: d.title, folder: d.folder || '', content: c } : null; }).filter(Boolean);
    }
    return null;
  }

  return { buildFiles, zip, parseBackup, toFreeMind, stamp };
}));
