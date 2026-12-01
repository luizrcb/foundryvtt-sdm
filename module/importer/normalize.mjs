/**
 * Text cleanup for book text pasted into the importer (PDF copy/paste from the UVG / SDM books):
 * dropped ligatures, chapter tab letters, page numbers, bullets and typography.
 * Pure functions: no Foundry globals, so they can be tested in Node.
 */

// Pages-made PDFs (Biomantica, Pananthropy) lose the ff / fi / fl / ft ligatures on copy
const LIGATURES = [
  ['su ering', 'suffering'], ['su ers', 'suffers'], ['su er', 'suffer'], ['su ice', 'suffice'],
  ['A er', 'After'], ['a er', 'after'], ['therea er', 'thereafter'],
  ['E ects', 'Effects'], ['e ects', 'effects'], ['E ect', 'Effect'], ['e ect', 'effect'],
  ['di erent', 'different'], ['di icult', 'difficult'], ['o ered', 'offered'], ['o er', 'offer'],
  ['a ord', 'afford'], ['a liction', 'affliction'], ['bu oons', 'buffoons'], ['Scu ed', 'Scuffed'],
  ['Bere ', 'Bereft '], ['sti ', 'stiff '], ['shi ', 'shift '], ['Swi ', 'Swift '], ['li ', 'lift ']
];

/** Repair words that lost their ligature (only whole-word matches). */
export function repairLigatures(text) {
  let out = text;
  for (const [broken, fixed] of LIGATURES) {
    const escaped = broken.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    out = out.replace(new RegExp(`(^|[^\\p{L}])${escaped}(?=[^\\p{L}]|$)`, 'gu'), `$1${fixed}`);
  }
  return out;
}

/**
 * Clean pasted text, keeping its lines (parsers rely on line breaks and, in layout copies, on runs
 * of spaces between columns).
 */
export function normalizeText(raw = '') {
  let text = String(raw)
    .replace(/\r\n?/g, '\n')
    .replace(/ /g, ' ')
    .replace(/­/g, '')
    .replace(/\t/g, '    ')
    .replace(/[‘’]/g, "'")
    .replace(/[“”]/g, '"')
    .replace(/…/g, '...')
    .replace(/×/g, 'x')
    .replace(/−/g, '-');
  text = repairLigatures(text);

  const lines = [];
  for (let line of text.split('\n')) {
    // Chapter tab letters at the end of layout lines ("…  €10     _e")
    line = line.replace(/\s{2,}[A-Za-z_]{1,3}\s*$/u, '');
    // …and at the start of layout lines ("ch      A blade on a stick."): blanked, keeping the columns
    line = line.replace(/^[A-Za-z_]{1,3}(?=\s{2,}\S)/u, m => ' '.repeat(m.length));
    const trimmed = line.trim();
    // Tab letters and page numbers on their own line
    if (/^[A-Za-z_]{1,3}$/.test(trimmed) && !/^[IVX]+$/.test(trimmed)) continue;
    if (/^(?:P\.)?\d{1,3}$/.test(trimmed) && lines.length && !/^\s*$/.test(lines.at(-1) ?? '')) {
      // a bare number can also be a table index ("1" on its own line): keep it, the caller decides
      lines.push(line.replace(/\s+$/, ''));
      continue;
    }
    // Dingbat-only lines (section ornaments)
    if (/^[✿☘︎⚔✖ℌΞΩαω◊•⬡\s]+$/u.test(trimmed) && trimmed) continue;
    // Bullets → "- "
    line = line.replace(/^(\s*)(?:u|»|•|⬡)\s+(?=\S)/u, '$1- ');
    lines.push(line.replace(/\s+$/, ''));
  }
  return lines.join('\n').replace(/\n{3,}/g, '\n\n').trim();
}

/** Join words split by a line-end hyphen ("magi-\ntechnical") when the next word is lowercase. */
export function joinHyphens(text) {
  return text.replace(/(\p{Ll})-\n\s*(\p{Ll})/gu, '$1$2');
}

/** Lines joined into flowing text (single spaces). */
export function flow(lines) {
  const text = Array.isArray(lines) ? lines.join('\n') : String(lines ?? '');
  return joinHyphens(text).replace(/\s*\n\s*/g, ' ').replace(/\s{2,}/g, ' ').trim();
}

/** True when the text looks like a layout copy (columns separated by runs of spaces). */
export function looksLikeLayout(text) {
  const lines = text.split('\n').filter(l => l.trim());
  if (!lines.length) return false;
  const columned = lines.filter(l => /\S\s{3,}\S/.test(l.trim())).length;
  return columned / lines.length > 0.3;
}

/** Escape text for HTML. */
export function escapeHtml(text = '') {
  return String(text).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
}

/** Paragraphs (blank-line separated or given as an array) as HTML. */
export function toHtml(paragraphs) {
  const list = (Array.isArray(paragraphs) ? paragraphs : String(paragraphs ?? '').split(/\n\s*\n/))
    .map(p => flow(p))
    .filter(Boolean);
  return list.map(p => `<p>${escapeHtml(p)}</p>`).join('');
}
