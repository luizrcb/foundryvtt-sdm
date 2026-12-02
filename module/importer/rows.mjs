/**
 * Book tables → rows. Two copy shapes reach the importer:
 *  - flowing copies (most PDF viewers): each cell on its own line(s), the row's die index on a line
 *    of its own ("1", "Fishing Spear", "It floats. … Short, 1d6+1, 1 st.", "€5");
 *  - layout copies: one table row per line, cells separated by runs of spaces, long cells wrapped
 *    onto lines above and below the one with the numbers.
 * A row comes out as { name, text, cost, cells: [] , warnings }.
 */
import { COST_CELL_RE, SIZE_CELL_RE, isNameLike, parseCost, parseFeatures } from './tokens.mjs';
import { flow, looksLikeLayout } from './normalize.mjs';

const INDEX_ONLY = /^(\d{1,3})[.)]?$/;
const INDEX_LEAD = /^(\d{1,3})[.)]?\s+(?=["'(\p{Lu}])/u;
const HINT_RE = /→\s*(Weapons|Armor|Armors|Rides|Consumables|Equipment|Wards|Traits|Corruption)\b/i;
const TRAILING_COST = /\s+(\(?€\s?[\d.,]+k?(?:\s*\/\s*\w+)?\)?|[\d.,]+k?\s*(?:₧|m?albs|mlbs)\s*\(€(?:[\d.,]+k?|NA)\)|NA\s*\(€[\d.,]+k?\)|"free"|free)\s*$/u;

/** The table kind a "→ Weapons: VLG p68" pointer gives (weapon, armor, ride, consumable…). */
export function tableHint(text) {
  const m = String(text).match(HINT_RE);
  if (!m) return '';
  const word = m[1].toLowerCase();
  return { weapons: 'weapon', armor: 'armor', armors: 'armor', rides: 'ride', consumables: 'consumable', equipment: 'gear', wards: 'ward', traits: 'trait', corruption: 'corruption' }[word] ?? '';
}

/** Split a name glued to its description ("Blue Leather Armor Squamous fabrics feed…"). */
export function splitGluedName(line) {
  const words = line.trim().split(/\s+/);
  let run = 0;
  const capital = (w, i) => (i === 0 ? /^[\p{Lu}\d"'(.]/u : /^[\p{Lu}"'(.]/u).test(w);
  // a name runs over capital words and the small words between them ("Cloak of Scales")
  while (run < words.length) {
    if (capital(words[run], run)) { run++; continue; }
    if (run && /^(?:of|the|and|de|du|la|le|a|an|in|on|da|do|das|dos|e)$/i.test(words[run]) && capital(words[run + 1] ?? '', run + 1)) { run++; continue; }
    break;
  }
  // a capital word ending a sentence ("Spider Collar Decapitated? This…") starts the description
  const end = words.slice(0, run).findIndex((w, i) => i > 0 && /[.?!]$/.test(w));
  if (end > 0) return { name: words.slice(0, end).join(' '), rest: words.slice(end).join(' ') };
  // a description that opens with a rules verb ("Hollow Compass Spend 1 life…")
  const verb = words.slice(1, run).findIndex(w => /^(?:Spend|Use|Pay|Gain|Roll|Take|Deal|Add|Grants?|Lose|Costs?|Heals?|Restores?|Contains|Holds|Gaste|Use|Pague|Ganha|Role|Causa|Concede|Perde|Custa|Cura|Recupera|Restaura)$/.test(w));
  if (verb >= 0) return { name: words.slice(0, verb + 1).join(' '), rest: words.slice(verb + 1).join(' ') };
  // a description that starts with a number ("Humanhead Steer 8-inch miniature…"): the whole run is the name
  if (run >= 2 && run < words.length && /^\d/.test(words[run])) return { name: words.slice(0, run).join(' '), rest: words.slice(run).join(' ') };
  if (run >= 2 && run < words.length) return { name: words.slice(0, run - 1).join(' '), rest: words.slice(run - 1).join(' ') };
  return null;
}

/** Name and description lines of a row (flowing copy). */
function nameAndBody(lines, warnings) {
  if (!lines.length) return { name: '', body: [] };
  const [first, ...rest] = lines;
  if (isNameLike(first)) {
    // A name broken over two short lines ("Oldsettler" / "Oathmeal")
    if (rest.length > 1 && isNameLike(rest[0]) && rest[0].split(/\s+/).length <= 3 && !/[.,]/.test(rest[0])) {
      return { name: `${first} ${rest[0]}`, body: rest.slice(1) };
    }
    return { name: first, body: rest };
  }
  // "Fishing Spear It floats. …": the name ends where the description's first sentence starts
  const glued = splitGluedName(first);
  if (glued) return { name: glued.name, body: [glued.rest, ...rest] };
  warnings.push('nameGuessed');
  return { name: first.split(/\s+/).slice(0, 4).join(' '), body: lines };
}

/** Rows of a flowing copy. */
function flowingRows(lines) {
  const rows = [];
  const header = [];
  let current = null;
  let lastIndex = 0;
  // A pasted fragment may start mid-table ("5 Clockwork Exo…"): its first number is a row start
  // …and after a row that ended with its price, a lower number starts the next table
  let priced = false;
  const startsRow = n => n === 1 || n === lastIndex + 1 || lastIndex === 0 || (priced && n <= lastIndex);
  for (const raw of lines) {
    const line = raw.trim();
    if (!line) continue;
    // A row whose number was lost in the copy (" Humanhead Steer 8-inch…"), right after a priced row:
    // a new row, and the next number starts counting again
    if (priced && current && !INDEX_ONLY.test(line) && !INDEX_LEAD.test(line) && !COST_CELL_RE.test(line) && /^\p{Lu}/u.test(line)) {
      current = { index: 0, lines: [line] };
      rows.push(current);
      lastIndex = 0;
      priced = TRAILING_COST.test(` ${line}`);
      continue;
    }
    let m = line.match(INDEX_ONLY);
    if (m && startsRow(Number(m[1]))) {
      current = { index: Number(m[1]), lines: [] };
      rows.push(current);
      lastIndex = current.index;
      priced = false;
      continue;
    }
    m = line.match(INDEX_LEAD);
    if (m && startsRow(Number(m[1]))) {
      current = { index: Number(m[1]), lines: [line.slice(m[0].length)] };
      rows.push(current);
      lastIndex = current.index;
      priced = TRAILING_COST.test(` ${line}`);
      continue;
    }
    if (current) current.lines.push(line);
    else header.push(line);
    priced = !!current && (COST_CELL_RE.test(line) || TRAILING_COST.test(` ${line}`));
  }
  return { header, rows };
}

/** Cost on its own line (or lines: "2,995 albs" then "(€159.95)"), or at the end of the last line. */
function takeCost(lines) {
  const taken = [];
  while (lines.length && COST_CELL_RE.test(lines.at(-1).trim())) taken.unshift(lines.pop().trim());
  if (taken.length) return taken.join(' ');
  const last = lines.length - 1;
  if (last >= 0) {
    const m = lines[last].match(TRAILING_COST);
    if (m) {
      lines[last] = lines[last].slice(0, m.index).trim();
      return m[1];
    }
  }
  return '';
}

/** Split a layout line into cells with their start columns. */
function cellsOf(line) {
  const cells = [];
  const re = /\S+(?:\s\S+)*/g;
  let m;
  while ((m = re.exec(line))) {
    // cells are separated by 2+ spaces: re-split a match on 2+ space runs
    let offset = m.index;
    for (const part of m[0].split(/(\s{2,})/)) {
      if (part.trim()) cells.push({ start: offset, text: part.trim() });
      offset += part.length;
    }
  }
  return cells;
}

/** Column starts shared by the table's lines (offsets seen on 2+ lines, merged within 3 characters). */
function columnStarts(lines) {
  const starts = [];
  for (const line of lines) for (const c of cellsOf(line)) starts.push(c.start);
  starts.sort((a, b) => a - b);
  const clusters = [];
  for (const x of starts) {
    const last = clusters.at(-1);
    if (last && x - last.max <= 3) { last.max = x; last.count++; }
    else clusters.push({ min: x, max: x, count: 1 });
  }
  return clusters.filter(c => c.count >= 2).map(c => c.min);
}

/** A cell that can only be a stat column: dice, size, price, bonus, number or known feature words. */
function isStatCell(text) {
  const t = text.trim();
  if (COST_CELL_RE.test(t) || SIZE_CELL_RE.test(t) || /^[+-]?\d+(?:\.\d+)?$/.test(t)) return true;
  if (/^\d*d\d+\*?(?:\s*[+/x-]\s*\d*d?\d+\*?)*(?:\s+(?:\d+(?:\.\d+)?\s*(?:st|sp|sk)))?$/i.test(t)) return true;
  const { features, unknown } = parseFeatures(t);
  return features.length > 0 && unknown.length === 0;
}

const HEADER_LINE = /^\s*d\d+\b|\b(?:Cost|Dmg|Lvl|Features|Stats)\b/;

/** Rows of a layout copy: anchor lines carry the index; wrapped lines go to the row they continue. */
function layoutRows(lines) {
  const anchors = [];
  let lastIndex = 0;
  lines.forEach((line, i) => {
    const m = line.match(/^\s*(\d{1,3})[.)]?(?:\s+\S|$)/);
    if (m && (Number(m[1]) === 1 || Number(m[1]) === lastIndex + 1) && /\S\s{2,}\S/.test(line.trim())) {
      anchors.push({ i, index: Number(m[1]) });
      lastIndex = Number(m[1]);
    }
  });
  if (!anchors.length) return { rows: [] };

  // The table's lines: from the first wrapped line above row 1 (up to a header or a blank line)
  let first = anchors[0].i;
  while (first > 0 && lines[first - 1].trim() && !HEADER_LINE.test(lines[first - 1])) first--;
  const tableLines = lines.slice(first).filter(l => l.trim() && !HEADER_LINE.test(l));
  const starts = columnStarts(tableLines);
  const columnOf = start => {
    let col = 0;
    starts.forEach((s, k) => { if (s <= start + 2) col = k; });
    return col;
  };

  const rows = anchors.map(a => ({ index: a.index, anchor: a.i, columns: starts.map(() => []) }));
  // Cells of a line, also split where a known column starts inside a cell after a single space
  // ("hardpoints. hot, spiked", "1d12* 1 st")
  const lineCells = i => {
    const out = [];
    for (const cell of cellsOf(lines[i])) {
      const end = cell.start + cell.text.length;
      let from = cell.start;
      for (const [k, s] of starts.entries()) {
        // only stat columns (after name and description): names glued to text are split by words
        if (k < 2 || s <= from + 1 || s >= end) continue;
        for (let j = s - 4; j <= s + 1; j++) {
          if (j <= from || lines[i][j - 1] !== ' ' || lines[i][j] === ' ') continue;
          const left = lines[i].slice(from, j).trim();
          const right = lines[i].slice(j, end).trim();
          if (left.endsWith(',')) continue;
          // into the description column only after a name's alias: "(combat steed) revived deep…"
          if (k === 2 ? !/^\([^)]*\)$/.test(left) : !isStatCell(right)) continue;
          out.push({ start: from, text: left });
          from = j;
          break;
        }
      }
      out.push({ start: from, text: lines[i].slice(from, end).trim() });
    }
    return out.filter(c => c.text);
  };
  const add = (row, i) => {
    for (const cell of lineCells(i)) {
      const col = columnOf(cell.start);
      // a name glued to the start of its description on the anchor line: split by words
      if (i === row.anchor && col === 1 && starts.length > 2 && cell.text.split(/\s+/).length > 4) {
        const glued = splitGluedName(cell.text);
        if (glued) {
          row.columns[1].push({ order: i, text: glued.name });
          row.columns[2].push({ order: i, text: glued.rest });
          continue;
        }
      }
      row.columns[col].push({ order: i, text: cell.text });
    }
  };
  // the column's text on its latest line so far
  const lastText = (row, col) => [...row.columns[col]].sort((x, y) => x.order - y.order).at(-1)?.text ?? '';
  // Does this wrapped line continue the row above (else it starts the row below)?
  const continues = (row, i) => {
    const cells = lineCells(i);
    let cell = cells[0];
    if (!cell) return true;
    // a short name fragment ("Blade", "(megabison)"): its description cell decides
    if (columnOf(cell.start) === 1 && cells[1] && !/^\(/.test(cell.text) && cell.text.split(/\s+/).length <= 3 && !/\./.test(cell.text)) cell = cells[1];
    const col = columnOf(cell.start);
    const before = lastText(row, col).trim();
    if (/^\(/.test(cell.text)) return true; // "(megabison)": the name's alias
    if (!before) return /^\p{Ll}/u.test(cell.text);
    if (/(?:[,/-]|\bor|\band)$/.test(before)) return true;
    if (/[.!?)"]$/.test(before)) return false;
    return /^\p{Ll}/u.test(cell.text) && before.length > 25;
  };

  for (let k = 0; k < rows.length; k++) {
    const row = rows[k];
    const next = rows[k + 1];
    add(row, row.anchor);
    // wrapped lines above the first anchor
    if (k === 0) for (let i = first; i < row.anchor; i++) if (lines[i].trim()) add(row, i);
    const end = next ? next.anchor : lines.length;
    let toNext = false;
    for (let i = row.anchor + 1; i < end; i++) {
      if (!lines[i].trim()) { if (!next) break; continue; }
      if (HEADER_LINE.test(lines[i])) { if (!next) break; continue; }
      if (!next) { add(row, i); continue; }
      if (!toNext && continues(row, i)) add(row, i);
      else { toNext = true; add(next, i); }
    }
  }

  return {
    rows: rows.map(row => {
      const cells = row.columns.map(parts => parts.sort((x, y) => x.order - y.order).map(p => p.text).join(' ').trim());
      cells[0] = String(row.index);
      return { index: row.index, cells: cells.filter((c, k) => k === 0 || c) };
    })
  };
}

/**
 * Rows of a pasted table. single: the whole text is one row (its index, if any, is dropped).
 * Returns { hint, rows: [{ name, text, cost, cells, layout, warnings }] }.
 */
export function splitRows(text, { multiple = true } = {}) {
  const lines = String(text).split('\n');
  const hint = tableHint(text);
  const layout = looksLikeLayout(text);

  if (!multiple) {
    const body = lines.map(l => l.trim()).filter(l => l && !HINT_RE.test(l));
    if (body.length && INDEX_ONLY.test(body[0])) body.shift();
    else if (body.length && INDEX_LEAD.test(body[0])) body[0] = body[0].replace(INDEX_LEAD, '');
    if (layout && body.length === 1) {
      const cells = cellsOf(body[0]).map(c => c.text);
      return { hint, rows: [{ cells, layout: true, warnings: [] }] };
    }
    const warnings = [];
    const cost = takeCost(body);
    const { name, body: rest } = nameAndBody(body, warnings);
    return { hint, rows: [{ name, text: flow(rest), cost, cells: null, layout: false, warnings }] };
  }

  if (layout) {
    const { rows } = layoutRows(lines);
    if (rows.length) return { hint, rows: rows.map(r => ({ index: r.index, cells: r.cells, layout: true, warnings: [] })) };
  }
  // Two tables copied onto one line ("… €15 1 Woodoola Sparkling…", "…regenerating. 1 Bamboo Bicycle…"):
  // a "1" and a capital word after a price or a sentence end starts the next table
  const split = lines.flatMap(l => (/\S\s{2,}\S/.test(l.trim()) ? [l] : l.split(/(?<=(?:€\s?[\d.,]+k?\)?|[.!?"]))\s{1,3}(?=1\s+\p{Lu}\p{Ll})/u)));
  const { rows } = flowingRows(split.filter(l => !HINT_RE.test(l)));
  return {
    hint,
    rows: rows.map(r => {
      const warnings = [];
      const body = [...r.lines];
      const cost = takeCost(body);
      const { name, body: rest } = nameAndBody(body, warnings);
      return { index: r.index, name, text: flow(rest), cost, cells: null, layout: false, warnings };
    })
  };
}

export { parseCost };
