// Générateur PDF minimal (texte, A4, Helvetica) — sans dépendance.
const W = 595, H = 842, M = 48;

// Caractères hors Latin-1 → équivalents WinAnsi ou texte simple
const WIN = { '€': 0x80, '•': 0x95, '–': 0x96, '—': 0x97, '‘': 0x27, '’': 0x27, '“': 0x22, '”': 0x22, '…': 0x85 };
const REPL = { '→': '->', '←': '<-', '★': '*', '✓': 'v', '✅': '', '🎟': '', '📍': '', '💳': '' };
function enc(str) {
  let out = '';
  for (const ch of String(str ?? '')) {
    if (WIN[ch]) out += String.fromCharCode(WIN[ch]);
    else if (REPL[ch] !== undefined) out += REPL[ch];
    else if (ch.charCodeAt(0) < 256) out += ch;
    else if (ch.charCodeAt(0) > 0xFFFF || (ch.charCodeAt(0) >= 0xD800 && ch.charCodeAt(0) <= 0xDFFF)) out += '';
    else out += '?';
  }
  return out.replace(/[\\()]/g, m => '\\' + m).replace(/[\r\n\t]/g, ' ');
}
const num = n => (Math.round(n * 100) / 100).toString();

class Pdf {
  constructor(title) { this.title = title; this.pages = []; this.newPage(); }
  newPage() { this.ops = []; this.y = H - M; this.pages.push(this.ops); }
  need(h) { if (this.y - h < M + 24) this.newPage(); }
  gap(n = 8) { this.y -= n; }
  rect(x, y, w, h, rgb) { this.ops.push(`${rgb} rg ${num(x)} ${num(y)} ${num(w)} ${num(h)} re f`); }
  line(rgb = '0.85 0.82 0.75') { this.need(8); this.ops.push(`${rgb} RG 0.6 w ${M} ${num(this.y)} m ${W - M} ${num(this.y)} l S`); this.y -= 8; }
  raw(text, x, y, size, bold, rgb = '0.14 0.14 0.12') { this.ops.push(`BT /${bold ? 'F2' : 'F1'} ${size} Tf ${rgb} rg ${num(x)} ${num(y)} Td (${enc(text)}) Tj ET`); }
  wrap(text, size, maxW) {
    const cw = size * 0.53, max = Math.max(10, Math.floor(maxW / cw)), words = String(text ?? '').split(/\s+/), lines = [];
    let cur = '';
    for (const w of words) {
      if ((cur + ' ' + w).trim().length > max) { if (cur) lines.push(cur); cur = w.length > max ? w.slice(0, max) : w; } else cur = (cur + ' ' + w).trim();
    }
    if (cur) lines.push(cur);
    return lines.length ? lines : [''];
  }
  text(t, { size = 10.5, bold = false, indent = 0, color, gapAfter = 3 } = {}) {
    for (const l of this.wrap(t, size, W - 2 * M - indent)) { this.need(size + 4); this.y -= size + 2; this.raw(l, M + indent, this.y, size, bold, color); }
    this.y -= gapAfter;
  }
  h2(t) { this.gap(10); this.need(40); this.text(t, { size: 13, bold: true, color: '0.18 0.44 0.42', gapAfter: 2 }); this.line(); }
  banner(title, sub) {
    this.rect(0, H - 92, W, 92, '0.18 0.44 0.42');
    this.raw(title, M, H - 48, 20, true, '1 1 1');
    this.raw(sub, M, H - 70, 10.5, false, '0.9 0.96 0.95');
    this.y = H - 92 - 22;
  }
  build(footer) {
    const objs = [];
    const add = s => { objs.push(s); return objs.length; };
    add('<< /Type /Catalog /Pages 2 0 R >>');
    add('PAGES');
    add('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>');
    add('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>');
    const kids = [];
    this.pages.forEach((ops, i) => {
      const foot = `BT /F1 8 Tf 0.45 0.43 0.39 rg ${M} 28 Td (${enc(footer)}) Tj ET BT /F1 8 Tf 0.45 0.43 0.39 rg ${W - M - 40} 28 Td (${enc(`Page ${i + 1}/${this.pages.length}`)}) Tj ET`;
      const content = ops.join('\n') + '\n' + foot;
      const c = add({ stream: content });
      kids.push(add(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${W} ${H}] /Resources << /Font << /F1 3 0 R /F2 4 0 R >> >> /Contents ${c} 0 R >>`));
    });
    objs[1] = `<< /Type /Pages /Count ${kids.length} /Kids [${kids.map(k => k + ' 0 R').join(' ')}] >>`;
    const info = add(`<< /Title (${enc(this.title)}) /Producer (Mundial 2030 & Terroir) >>`);
    const parts = [Buffer.from('%PDF-1.4\n', 'latin1')], offsets = [];
    let pos = parts[0].length;
    objs.forEach((o, i) => {
      const body = typeof o === 'string' ? o : `<< /Length ${Buffer.byteLength(o.stream, 'latin1')} >>\nstream\n${o.stream}\nendstream`;
      const b = Buffer.from(`${i + 1} 0 obj\n${body}\nendobj\n`, 'latin1');
      offsets.push(pos); parts.push(b); pos += b.length;
    });
    let xref = `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n` + offsets.map(o => String(o).padStart(10, '0') + ' 00000 n \n').join('');
    xref += `trailer\n<< /Size ${objs.length + 1} /Root 1 0 R /Info ${info} 0 R >>\nstartxref\n${pos}\n%%EOF`;
    parts.push(Buffer.from(xref, 'latin1'));
    return Buffer.concat(parts);
  }
}
module.exports = { Pdf };
