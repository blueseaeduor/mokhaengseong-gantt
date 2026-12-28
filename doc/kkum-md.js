/* 꿈문서 ↔ 마크다운 변환 (브라우저·Node 공용)
   문서 형식: { version: 1, blocks: [ { id, type, html?, checked?, src?, caption?, lang?, canvas? } ] }
   type: p, h1, h2, h3, ul, ol, todo, quote, code, divider, image, canvas */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.KkumMD = factory();
}(typeof self !== 'undefined' ? self : this, function () {
  'use strict';
  const uid = () => 'b' + Math.random().toString(36).slice(2, 10);
  const escHtml = (s) => String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  const unesc = (s) => String(s || '').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&');

  // 허용 태그만 남기는 정리 (b, i, u, s, code, a, br)
  function cleanHtml(html) {
    return String(html || '')
      .replace(/<(strong)(\s[^>]*)?>/gi, '<b>').replace(/<\/strong>/gi, '</b>')
      .replace(/<(em)(\s[^>]*)?>/gi, '<i>').replace(/<\/em>/gi, '</i>')
      .replace(/<(strike|del)(\s[^>]*)?>/gi, '<s>').replace(/<\/(strike|del)>/gi, '</s>')
      .replace(/<(div|p)(\s[^>]*)?>/gi, '<br>').replace(/<\/(div|p)>/gi, '')
      .replace(/<a\s[^>]*href\s*=\s*"([^"]*)"[^>]*>/gi, (m, h) => (/^(https?:|mailto:)/i.test(h) ? `<a href="${h.replace(/"/g, '')}">` : '<a>'))
      .replace(/<(?!\/?(b|i|u|s|code|a|br)\b)[^>]*>/gi, '')
      .replace(/<(b|i|u|s|code)\s[^>]*>/gi, '<$1>')
      .replace(/^(<br>)+/, '');
  }
  function htmlToMd(html) {
    return unesc(cleanHtml(html)
      .replace(/<br\s*\/?>/gi, '\n')
      .replace(/<b>([\s\S]*?)<\/b>/gi, '**$1**')
      .replace(/<i>([\s\S]*?)<\/i>/gi, '*$1*')
      .replace(/<s>([\s\S]*?)<\/s>/gi, '~~$1~~')
      .replace(/<u>([\s\S]*?)<\/u>/gi, '$1')
      .replace(/<code>([\s\S]*?)<\/code>/gi, '`$1`')
      .replace(/<a href="([^"]*)">([\s\S]*?)<\/a>/gi, '[$2]($1)')
      .replace(/<[^>]+>/g, ''));
  }
  function htmlToText(html) { return unesc(cleanHtml(html).replace(/<br\s*\/?>/gi, '\n').replace(/<[^>]+>/g, '')); }
  function mdInline(s) {
    return escHtml(s)
      .replace(/`([^`]+)`/g, '<code>$1</code>')
      .replace(/\*\*([^*]+)\*\*/g, '<b>$1</b>')
      .replace(/(^|[^*])\*([^*\s][^*]*)\*/g, '$1<i>$2</i>')
      .replace(/~~([^~]+)~~/g, '<s>$1</s>')
      .replace(/\[([^\]]+)\]\((https?:[^)\s]+)\)/g, '<a href="$2">$1</a>');
  }

  function canvasText(c) {
    if (!c || !Array.isArray(c.items)) return '';
    return c.items.filter((it) => it.text).map((it) => htmlToText(it.text)).join('\n');
  }

  function toMarkdown(doc) {
    const blocks = (doc && doc.blocks) || [];
    const out = []; let olN = 0;
    for (const b of blocks) {
      if (b.type !== 'ol') olN = 0;
      const t = htmlToMd(b.html);
      switch (b.type) {
        case 'h1': out.push(`# ${t}`); break;
        case 'h2': out.push(`## ${t}`); break;
        case 'h3': out.push(`### ${t}`); break;
        case 'ul': out.push(`- ${t}`); break;
        case 'ol': olN += 1; out.push(`${olN}. ${t}`); break;
        case 'todo': out.push(`- [${b.checked ? 'x' : ' '}] ${t}`); break;
        case 'quote': out.push(t.split('\n').map((l) => `> ${l}`).join('\n')); break;
        case 'code': out.push('```' + (b.lang || '') + '\n' + htmlToText(b.html) + '\n```'); break;
        case 'divider': out.push('---'); break;
        case 'image': out.push(`![${b.caption || '그림'}](${String(b.src || '').startsWith('data:') ? '(문서 안 그림)' : b.src || ''})`); break;
        case 'canvas': { const ct = canvasText(b.canvas); out.push(`[캔버스${ct ? ': ' + ct.replace(/\n/g, ' / ') : ''}]`); break; }
        default: out.push(t);
      }
    }
    // 목록끼리는 붙이고 나머지는 빈 줄로 띄움
    let md = '';
    blocks.forEach((b, i) => {
      if (i > 0) { const prev = blocks[i - 1].type; const list = ['ul', 'ol', 'todo']; md += list.includes(prev) && list.includes(b.type) ? '\n' : '\n\n'; }
      md += out[i];
    });
    return md;
  }

  function fromMarkdown(md) {
    const lines = String(md || '').replace(/\r/g, '').split('\n');
    const blocks = []; let code = null; let para = [];
    const flush = () => { if (para.length) { blocks.push({ id: uid(), type: 'p', html: mdInline(para.join(' ')) }); para = []; } };
    for (const ln of lines) {
      if (code) {
        if (/^```/.test(ln)) { blocks.push({ id: uid(), type: 'code', lang: code.lang, html: escHtml(code.lines.join('\n')).replace(/\n/g, '<br>') }); code = null; }
        else code.lines.push(ln);
        continue;
      }
      let m;
      if ((m = ln.match(/^```(\w*)/))) { flush(); code = { lang: m[1], lines: [] }; continue; }
      if (!ln.trim()) { flush(); continue; }
      if ((m = ln.match(/^(#{1,3})\s+(.*)/))) { flush(); blocks.push({ id: uid(), type: 'h' + m[1].length, html: mdInline(m[2]) }); continue; }
      if ((m = ln.match(/^#{4,6}\s+(.*)/))) { flush(); blocks.push({ id: uid(), type: 'h3', html: mdInline(m[1]) }); continue; }
      if (/^(-{3,}|\*{3,})\s*$/.test(ln)) { flush(); blocks.push({ id: uid(), type: 'divider' }); continue; }
      if ((m = ln.match(/^\s*[-*]\s+\[([ xX])\]\s+(.*)/))) { flush(); blocks.push({ id: uid(), type: 'todo', checked: m[1] !== ' ', html: mdInline(m[2]) }); continue; }
      if ((m = ln.match(/^\s*[-*•]\s+(.*)/))) { flush(); blocks.push({ id: uid(), type: 'ul', html: mdInline(m[1]) }); continue; }
      if ((m = ln.match(/^\s*\d+[.)]\s+(.*)/))) { flush(); blocks.push({ id: uid(), type: 'ol', html: mdInline(m[1]) }); continue; }
      if ((m = ln.match(/^>\s?(.*)/))) {
        flush();
        const last = blocks[blocks.length - 1];
        if (last && last.type === 'quote' && last._open) last.html += '<br>' + mdInline(m[1]);
        else blocks.push({ id: uid(), type: 'quote', html: mdInline(m[1]), _open: true });
        continue;
      }
      if ((m = ln.match(/^!\[([^\]]*)\]\((https?:[^)\s]+)\)/))) { flush(); blocks.push({ id: uid(), type: 'image', src: m[2], caption: m[1] }); continue; }
      if (/^\s*\|.*\|\s*$/.test(ln)) {  // 표는 글로 남김
        if (/^\s*\|?\s*:?-{2,}/.test(ln)) continue;
        flush(); blocks.push({ id: uid(), type: 'p', html: mdInline(ln.replace(/^\s*\||\|\s*$/g, '').split('|').map((c) => c.trim()).join(' · ')) });
        continue;
      }
      para.push(ln.trim());
    }
    if (code) blocks.push({ id: uid(), type: 'code', lang: code.lang, html: escHtml(code.lines.join('\n')).replace(/\n/g, '<br>') });
    flush();
    blocks.forEach((b) => { delete b._open; });
    if (!blocks.length) blocks.push({ id: uid(), type: 'p', html: '' });
    return { version: 1, blocks };
  }

  function toText(doc) {
    const blocks = (doc && doc.blocks) || [];
    return blocks.map((b) => (b.type === 'canvas' ? canvasText(b.canvas) : b.type === 'image' ? (b.caption || '') : htmlToText(b.html))).filter(Boolean).join('\n');
  }

  return { toMarkdown, fromMarkdown, toText, cleanHtml, htmlToText, mdInline, uid };
}));
