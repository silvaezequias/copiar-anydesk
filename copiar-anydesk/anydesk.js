// Detecta um ID do AnyDesk dentro de um texto (mensagem digitada ou texto lido por OCR).
// IDs do AnyDesk têm 9 ou 10 dígitos, geralmente exibidos em grupos de 3: "1 234 567 890".
// Também aceita alias no formato "nome@ad".
(function (root) {
  const KEYWORD = /any\s*desk|anydesk|\bany\b|\bid\b|\bc[oó]digo\b|local de trabalho|este dispositivo|this device|this desk|your address|seu endere[cç]o/i;

  // Corrige letras que o OCR costuma confundir com números, só em "palavras" que já têm dígitos.
  function fixOcr(text) {
    // "l 234 567 890": primeiro dígito sozinho lido como letra
    text = text.replace(/(^|\s)[lI|!](?=\s?[0-9OoSB]{3}\b)/g, '$11');
    return text.replace(/[0-9OoQDIl|!SsBZz]{1,4}/g, (tok) => {
      const digits = (tok.match(/\d/g) || []).length;
      if (digits === 0 || digits < tok.length / 2) return tok;
      return tok
        .replace(/[OoQD]/g, '0')
        .replace(/[Il|!]/g, '1')
        .replace(/[Ss]/g, '5')
        .replace(/B/g, '8')
        .replace(/[Zz]/g, '2');
    });
  }

  function format(digits) {
    // 1234567890 -> "1 234 567 890" (só para mostrar no aviso; o que vai para a área de transferência é só dígitos)
    return digits.replace(/\B(?=(\d{3})+(?!\d))/g, ' ');
  }

  function find(text, opts = {}) {
    if (!text) return null;
    let src = String(text).replace(/ /g, ' ');
    if (opts.ocr) src = fixOcr(src);

    // Alias do AnyDesk, ex.: "suporte@ad"
    const alias = src.match(/(?:^|[\s:])([a-z0-9][a-z0-9._-]{0,40}@ad)\b/i);

    const candidates = [];
    const re = /(\d[\d .\-]{7,18}\d)/g;
    let m;
    while ((m = re.exec(src))) {
      const raw = m[1].trim();
      const before = src.slice(Math.max(0, m.index - 1), m.index);
      const after = src.slice(m.index + m[1].length, m.index + m[1].length + 1);
      if (/\d/.test(before) || /\d/.test(after)) continue;

      // Uma sequência pode conter mais de um ID separado por espaços largos; separa por 2+ espaços.
      // Se sobrar lixo grudado (ex.: OCR leu "1 737 890 572 0"), tenta janelas no formato do AnyDesk.
      const parts = [];
      for (const p of raw.split(/\s{2,}/)) {
        parts.push(p);
        const toks = p.trim().split(/[ .]+/);
        if (p.replace(/\D/g, '').length > 10 && toks.every((t) => /^\d+$/.test(t))) {
          for (let i = 0; i < toks.length; i++) {
            for (let j = i + 3; j <= Math.min(toks.length, i + 4); j++) {
              const win = toks.slice(i, j);
              if (/^\d{1,3}$/.test(win[0]) && win.slice(1).every((t) => /^\d{3}$/.test(t))) parts.push(win.join(' '));
            }
          }
        }
      }
      for (const part of parts) {
        const digits = part.replace(/\D/g, '');
        if (digits.length !== 9 && digits.length !== 10) continue;

        let score = 0;
        const ctx = src.slice(Math.max(0, m.index - 60), m.index);
        if (KEYWORD.test(ctx)) score += 3;
        if (/^\d{1,3}( \d{3}){2,3}$/.test(part.trim())) score += 2; // formato do AnyDesk
        if (/^\d+$/.test(part.trim())) score += 1; // tudo junto
        if (/\d{4,5}-\d{4}$/.test(part.trim())) score -= 3; // cara de telefone 3456-7890
        if (/\+\s*$/.test(src.slice(Math.max(0, m.index - 2), m.index))) score -= 4; // +55...
        if (/\(\d{2}\)\s*$/.test(src.slice(Math.max(0, m.index - 6), m.index))) score -= 4; // (11) ...
        if (/^(\d)\1+$/.test(digits)) score -= 5; // 000000000
        candidates.push({ digits, score, index: m.index });
      }
    }

    candidates.sort((a, b) => b.score - a.score || a.index - b.index);
    const best = candidates.find((c) => c.score >= 0);
    if (best) return { id: best.digits, display: format(best.digits) };
    if (alias) return { id: alias[1], display: alias[1] };
    return null;
  }

  root.AnyDeskFinder = { find, fixOcr, format };
  if (typeof module !== 'undefined') module.exports = root.AnyDeskFinder;
})(typeof globalThis !== 'undefined' ? globalThis : self);
