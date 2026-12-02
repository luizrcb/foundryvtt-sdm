/**
 * Powers → Item data (gear of type "power"). Formats:
 *  - SDM (Magitecnica codices, Vastlands, Our Golden Age): Name / aliases / "P: R: T: D:" / effect /
 *    "Overcharge: …" (+ Note, Dangerous, Limit…);
 *  - UVG 2E spells: the same without the P: line (level 1);
 *  - UVG 1E synopsis: "Name (p.14)" / effect / "⁘⁘ Power N: …" tiers.
 */
import { escapeHtml, flow } from './normalize.mjs';
import { findFormula, guessDamageType, isNameLike } from './tokens.mjs';

const HEAD = /^\s*(?:P:\s*\S|R:\s*\S.*\bT:)/;
const KV = /\b([PRTD]):\s*(.+?)(?=\s+\b[PRTD]:\s|$)/gu;
const SUB = /^\s*(Overcharge(?:\s+Again)?(?:\s*\((x\d+)\))?|Note|Extract|Limit|Dangerous|Success|Failure|Alternate(?:ly)?)\s*:\s*(.*)$/iu;
const TIER_1E = /^\s*(?:⁘⁘|-)?\s*Power\s+(\d+):\s*(.*)$/iu;
const AREA_WORDS = [
  [/\b(?:small (?:radius|area)|adjacent)\b/i, 'small'],
  [/(?:área|area|raio) pequen[oa]|adjacente/i, 'small'],
  [/(?:área|area|raio) médi[oa]/i, 'medium'],
  [/(?:área|area|raio) grande/i, 'large'],
  [/\b(\d+)\s*m(?:eter)?s?\s*(?:cube|sphere|diameter|radius|across)\b/i, null],
  [/\bmedium area\b/i, 'medium'],
  [/\blarge area\b/i, 'large']
];

/** P value: "2", "1–8 (variable)", "variable" → { level, variable }. */
function parseP(text = '') {
  const m = String(text).match(/(\d+)(?:\s*[–-]\s*(\d+))?/);
  return { level: m ? Number(m[1]) : 1, variable: /variable|variável/i.test(text) || !!m?.[2] };
}

/** Area from the target text ("a 9 meter cube", "10m diameter") → { area, across }. */
function parseArea(target = '') {
  const m = String(target).match(/(\d+)\s*m(?:eter|etre)?s?\s*(cube|sphere|diameter|radius|across|square)?/i);
  if (!m) return null;
  const meters = Number(m[1]) * (/radius/i.test(m[2] ?? '') ? 2 : 1);
  const area = meters <= 4 ? 'small' : meters <= 16 ? 'medium' : 'large';
  const shape = /cube|square/i.test(m[2] ?? '') ? 'square' : 'circle';
  return { area, across: meters, shape };
}

/** "USHA'S UPLIFT" → "Usha's Uplift" (names in capitals only). */
export function titleCase(name = '') {
  const s = String(name).trim();
  if (!s || s !== s.toUpperCase() || !/\p{Lu}{2}/u.test(s)) return s;
  return s.toLowerCase().replace(/(^|[\s(-])(\p{Ll})/gu, (m, a, b) => a + b.toUpperCase());
}

function htmlParagraphs(parts) {
  return parts.filter(Boolean).map(p => `<p>${escapeHtml(flow(p))}</p>`).join('');
}

/** One power block (lines) → Item data. */
function buildPower(block) {
  const warnings = [];
  const { name, aliases, headLines, body } = block;
  const head = headLines.join(' ');
  const fields = {};
  for (const m of head.matchAll(KV)) fields[m[1]] = m[2].trim();

  const effect = [];
  const subs = [];
  let current = null;
  for (const line of body) {
    const sub = line.match(SUB);
    if (sub) {
      current = { label: sub[1], mult: sub[2] ?? '', text: [sub[3]] };
      subs.push(current);
    } else if (current) current.text.push(line);
    else effect.push(line);
  }

  const { level, variable } = fields.P ? parseP(fields.P) : { level: 1, variable: false };
  if (!fields.P) warnings.push('noPowerLevel');
  if (variable) warnings.push('variablePower');
  const effectText = flow(effect);
  const overcharges = subs.filter(s => /^overcharge/i.test(s.label));
  const others = subs.filter(s => !/^overcharge/i.test(s.label));
  const dangerous = others.some(s => /^dangerous/i.test(s.label) || /\b(?:is|very) dangerous\b/i.test(flow(s.text)))
    || /\b(?:is|very) dangerous\b|^dangerous\b/i.test(effectText);

  const power = {
    name: '',
    level,
    range: fields.R ?? '',
    target: fields.T ?? '',
    duration: fields.D ?? '',
    is_dangerous: dangerous,
    overcharge: overcharges.map(o => `<p>${o.mult ? `${escapeHtml(o.mult)}: ` : ''}${escapeHtml(flow(o.text))}</p>`).join('')
  };
  const roll = findFormula(effectText);
  if (roll) power.roll_formula = roll;
  const overRoll = overcharges.length ? findFormula(flow(overcharges[0].text)) : '';
  if (overRoll) power.overcharge_roll_formula = overRoll;
  if (roll) {
    const type = guessDamageType(`${name} ${effectText}`);
    if (type) power.damage_type = type;
  }
  const area = parseArea(power.target);
  if (area) {
    power.area = area.area;
    power.area_across = area.across;
    power.area_shape = area.shape;
  }
  if (/\b(?:saves?|save or)\b/i.test(effectText)) power.area_resolve = area ? 'save' : power.area_resolve;
  if (!power.area_resolve) delete power.area_resolve;

  const description = [
    aliases ? `<p><em>${escapeHtml(aliases)}</em></p>` : '',
    htmlParagraphs([effectText]),
    others.map(o => `<p><strong>${escapeHtml(o.label)}:</strong> ${escapeHtml(flow(o.text))}</p>`).join('')
  ].join('');

  const data = {
    name: titleCase(name) || 'Power',
    type: 'gear',
    system: { type: 'power', description, power, size: { value: 1, unit: 'stones' } }
  };
  const bits = [`P${level}${variable ? '+' : ''}`, power.range, power.target, power.duration].filter(Boolean);
  if (power.overcharge) bits.push('overcharge');
  if (dangerous) bits.push('dangerous');
  return { documentName: 'Item', data, warnings, summary: bits.join(' · ') };
}

/** UVG 1E tier powers ("Name (p.87)" + "⁘⁘ Power N: …"). */
function build1E(block) {
  const tiers = [];
  const effect = [];
  let current = null;
  for (const line of block.body) {
    const m = line.match(TIER_1E);
    if (m) { current = { p: Number(m[1]), text: [m[2]] }; tiers.push(current); }
    else if (current) current.text.push(line);
    else effect.push(line);
  }
  const [base, ...more] = tiers;
  const effectText = flow([...effect, base ? flow(base.text) : '']);
  const power = {
    name: '',
    level: base?.p ?? 1,
    range: '', target: '', duration: '',
    is_dangerous: /dangerous/i.test(block.body.join(' ')),
    overcharge: more.map(t => `<p>Power ${t.p}: ${escapeHtml(flow(t.text))}</p>`).join('')
  };
  const roll = findFormula(effectText);
  if (roll) power.roll_formula = roll;
  const data = {
    name: block.name,
    type: 'gear',
    system: { type: 'power', description: htmlParagraphs([effectText]), power, size: { value: 1, unit: 'stones' } }
  };
  return { documentName: 'Item', data, warnings: ['tieredPower'], summary: `P${power.level} · ${tiers.length} tiers` };
}

/**
 * The pt-BR markers (the system's own abbreviations: N: Alc: Alv: Dur:, and Sobrecarga, Nota,
 * Perigoso, Limite) read as the English ones. Only a line with two or more head markers is a head, so
 * an "N:" in prose stays as it is.
 */
const PT_HEAD = [
  [/(^|\s)N:(?=\s)/g, '$1P:'],
  [/(^|\s)Alc:(?=\s)/gi, '$1R:'],
  [/(^|\s)Alv:(?=\s)/gi, '$1T:'],
  [/(^|\s)Dur:(?=\s)/gi, '$1D:']
];
const PT_SUB = [
  [/^(\s*)Sobrecarga(\s+de\s+novo)?(\s*\(x\d+\))?\s*:/i, (m, a, again, mult) => `${a}Overcharge${again ? ' Again' : ''}${mult ?? ''}:`],
  [/^(\s*)Nota\s*:/i, '$1Note:'],
  [/^(\s*)Perigos[oa]\s*:/i, '$1Dangerous:'],
  [/^(\s*)Limite\s*:/i, '$1Limit:'],
  [/^(\s*)Extra(?:ir|ção|cao)\s*:/i, '$1Extract:'],
  [/^(\s*)Sucesso\s*:/i, '$1Success:'],
  [/^(\s*)Falha\s*:/i, '$1Failure:'],
  [/^(\s*)(?:Alternativa(?:mente)?|Alternado)\s*:/i, '$1Alternate:'],
  // UVG 1E tiers: "Poder 2:" (and "⁘⁘ Poder 2:")
  [/^(\s*(?:⁘⁘|-)?\s*)Poder\s+(\d+)\s*:/i, '$1Power $2:']
];
function fromPortuguese(line) {
  const markers = (line.match(/(?:^|\s)(?:N|Alc|Alv|Dur):\s/gi) ?? []).length;
  let out = line;
  if (markers >= 2) for (const [re, to] of PT_HEAD) out = out.replace(re, to);
  for (const [re, to] of PT_SUB) out = out.replace(re, to);
  return out;
}

/** Split pasted text into power blocks. */
export function parsePowers(text, { multiple = true } = {}) {
  const lines = String(text).split('\n').map(l => fromPortuguese(l.trim()));
  const nonEmpty = lines.filter(Boolean);
  const results = [];

  // UVG 1E tiers
  if (nonEmpty.some(l => TIER_1E.test(l)) && !nonEmpty.some(l => HEAD.test(l))) {
    const blocks = [];
    let current = null;
    for (let i = 0; i < nonEmpty.length; i++) {
      const line = nonEmpty[i];
      const named = line.match(/^(.+?)\s*\((?:p\.\s*\d+|[A-Z]{3,6})\)$/);
      if (named || (!current && isNameLike(line))) {
        current = { name: named ? named[1] : line, body: [] };
        blocks.push(current);
      } else if (current) current.body.push(line);
    }
    return (multiple ? blocks : blocks.slice(0, 1)).map(build1E);
  }

  const heads = [];
  nonEmpty.forEach((line, i) => { if (HEAD.test(line) && !(i > 0 && HEAD.test(nonEmpty[i - 1]))) heads.push(i); });
  if (!heads.length) {
    // no head: the whole text is one power (name, then effect)
    const [name, ...body] = nonEmpty;
    return name ? [buildPower({ name, aliases: '', headLines: [], body })] : [];
  }
  const blocks = heads.map((h, k) => {
    // head lines: this one and following ones that carry R:/T:/D: keys
    let end = h + 1;
    while (end < nonEmpty.length && /^\s*[RTD]:\s/.test(nonEmpty[end])) end++;
    // name and aliases: up to two lines above the head
    const prevEnd = k ? heads[k - 1] : -1;
    let nameIdx = h - 1;
    let aliases = '';
    const above = nonEmpty[h - 1] ?? '';
    const above2 = nonEmpty[h - 2] ?? '';
    if (h - 2 > prevEnd && isNameLike(above2) && !SUB.test(above2) && !/[.]$/.test(above)) {
      nameIdx = h - 2;
      aliases = above;
    }
    return { start: nameIdx, head: h, headEnd: end, name: nonEmpty[nameIdx] ?? '', aliases };
  });
  blocks.forEach((b, k) => {
    const stop = k + 1 < blocks.length ? blocks[k + 1].start : nonEmpty.length;
    const headLines = nonEmpty.slice(b.head, b.headEnd);
    // page numbers and section headings ("E. Apocrypha of the O.S.") between powers are dropped
    const body = nonEmpty.slice(b.headEnd, stop).filter(l => !/^\d{1,3}$/.test(l) && !/^(?:[A-Z]|[IVX]+)\.\s+\p{Lu}[^.]*(?:\.\S+)*$/u.test(l));
    results.push(buildPower({ name: b.name, aliases: b.aliases, headLines, body }));
  });
  return multiple ? results : results.slice(0, 1);
}
