/**
 * Gear rows → Item data: weapons, armors, wards, general gear and consumables, and rides (mounts,
 * vehicles). Stats come from a table's columns (layout copies) or from the compact tail Our Golden
 * Age and the path item tables put at the end of a description ("Long, 1d10, re 10, 2 st.").
 */
import {
  COST_CELL_RE, DICE_RE, SIZE_CELL_RE, findFormula, guessDamageType, guessWeaponPhysical, parseCost,
  parseFeatures, parseRange, parseSize, parseSpeed, toFormula
} from './tokens.mjs';
import { escapeHtml, flow } from './normalize.mjs';
import { splitGluedName, splitRows } from './rows.mjs';

const RANGE_WORD = /^(?:close|short|medium|med|long|near|far|distant|v\.?\s*short)$/i;
const DICE_TOKEN = /^(\d*d\d+\*?(?:\s*[+-]\s*\d+)?(?:\s*\/\s*\d*d\d+\*?)?)(?:\s+(?:dmg|damage))?(?:\s+([a-z]+))?$/i;

/** Classify one stat token. */
function statToken(raw) {
  const t = raw.trim().replace(/\.$/, '');
  let m;
  if (RANGE_WORD.test(t)) return { kind: 'range', value: parseRange(t) };
  if ((m = t.match(DICE_TOKEN))) return { kind: 'dice', value: m[1], type: m[2] ?? '' };
  if ((m = t.match(/^(?:re|reload)\s+(\d+)$/i))) return { kind: 're', value: Number(m[1]) };
  if ((m = t.match(/^(?:armor|arm)\s*\+(\d+)$/i))) return { kind: 'armor', value: Number(m[1]) };
  if ((m = t.match(/^(?:ward|wrd)\s*\+(\d+)$/i))) return { kind: 'ward', value: Number(m[1]) };
  if (SIZE_CELL_RE.test(t)) return { kind: 'size', value: parseSize(t) };
  if ((m = t.match(/^L(\d+)$/))) return { kind: 'level', value: Number(m[1]) };
  if ((m = t.match(/^(?:carry|cap|capacity)\s*(\d+)$/i))) return { kind: 'capacity', value: Number(m[1]) };
  if (/^(?:v(?:ery)?\s*)?(?:v(?:ery)?\s*)?(?:slow|fast)$/i.test(t)) return { kind: 'speed', value: parseSpeed(t) };
  if ((m = t.match(/^(str|end|agi|cha|aur|tho)\s*([+-]\d+)$/i))) return { kind: 'ability', value: m[0] };
  return { kind: 'word', value: t };
}
const STRONG = new Set(['range', 'dice', 're', 'armor', 'ward', 'size', 'level', 'capacity']);

/**
 * Pull the compact stat tail off a description. Returns { description, stats } (stats: classified
 * tokens, empty when the text has no tail).
 */
export function takeStatTail(text = '') {
  const s = String(text).trim();
  // the last sentence (a "." followed by a space and a capital, or the start)
  const cut = [...s.matchAll(/\.\s+(?=["'(\p{Lu}\d])/gu)].map(m => m.index + 1);
  const start = cut.length ? cut.at(-1) : 0;
  const last = s.slice(start).trim();
  const tokens = last.replace(/\.$/, '').split(/\s*,\s*/);
  const kinds = tokens.map(statToken);
  const first = kinds.findIndex(k => STRONG.has(k.kind));
  if (first < 0) return { description: s, stats: [] };
  // a stat tail ends with a stat, or is made of stats from its first token ("L1, carry 2, light")
  if (kinds.at(-1).kind === 'word' && first !== 0) return { description: s, stats: [] };
  const kept = tokens.slice(0, first).join(', ');
  const description = `${s.slice(0, start).trim()}${kept ? ` ${kept}.` : ''}`.trim();
  return { description, stats: kinds.slice(first) };
}

/** Classify the cells of a layout row (right to left: cost, size, numbers, features, name, text). */
function readCells(cells, type) {
  const out = { name: '', text: '', cost: '', stats: [] };
  const rest = [...cells];
  if (rest.length && /^\d{1,3}[.)]?$/.test(rest[0])) rest.shift();
  else if (rest.length && /^\d{1,3}[.)]?\s+/.test(rest[0])) rest[0] = rest[0].replace(/^\d{1,3}[.)]?\s+/, '');
  if (rest.length && COST_CELL_RE.test(rest.at(-1))) out.cost = rest.pop();
  const tail = [];
  // Rides: Lvl Cap Spd Sup columns
  if (type === 'vehicle' || type === 'mount') {
    const nums = [];
    while (rest.length > 2 && /^(?:\d+(?:\.\d+)?|-|—|necr|grazing|v{0,2}\s?(?:slow|fast|norm(?:al)?)|v\s*v\s*slow|v fast)$/i.test(rest.at(-1))) nums.unshift(rest.pop());
    // a speed cell can be split ("vv" / "slow"): merged back by the pattern above when on one line
    if (nums.length >= 2) {
      const [lvl, cap, spd, sup] = nums;
      tail.push({ kind: 'level', value: Number(lvl) }, { kind: 'capacity', value: Number(cap) });
      if (spd !== undefined) tail.push({ kind: 'speed', value: parseSpeed(spd) });
      if (sup !== undefined) tail.push({ kind: 'supply', value: sup });
    }
  }
  while (rest.length > 1) {
    const cell = rest.at(-1);
    if (SIZE_CELL_RE.test(cell)) { tail.unshift({ kind: 'size', value: parseSize(cell) }); rest.pop(); continue; }
    if (DICE_TOKEN.test(cell) || /^\d*d\d+.*(?:\/|or|x)\s*\d*d?\d+/.test(cell)) { tail.unshift({ kind: 'dice', value: cell }); rest.pop(); continue; }
    if (/^\+\d+$/.test(cell)) { tail.unshift({ kind: type === 'ward' ? 'ward' : 'armor', value: Number(cell.slice(1)) }); rest.pop(); continue; }
    // features / stats column: a comma list, or one known feature word
    // name, description, then a features / stats column
    if (rest.length > 2) {
      const tokens = cell.split(/\s*,\s*/).map(statToken);
      tail.unshift(...tokens);
      rest.pop();
      continue;
    }
    break;
  }
  out.stats = tail;
  if (rest.length === 1) {
    const glued = rest[0].split(/\s+/).length > 5 ? splitGluedName(rest[0]) : null;
    out.name = glued ? glued.name : rest[0];
    out.text = glued ? glued.rest : '';
    if (glued) out.guessed = true;
  } else {
    out.name = rest[0] ?? '';
    out.text = rest.slice(1).join(' ');
  }
  return out;
}

/** Base Item data every gear type shares. */
function baseGear(name, systemType) {
  return { name: name || 'Item', type: 'gear', system: { type: systemType, features: [], description: '' } };
}

function applyCost(system, costText, warnings) {
  if (!costText || /^[—-]$/.test(costText.trim())) return;
  const cost = parseCost(costText);
  if (!cost) return;
  system.cost = cost.value;
  if (cost.frequency) system.cost_frequency = cost.frequency;
  if (cost.note) warnings.push('costNote');
  if (/₧|albs|NA/.test(costText)) warnings.push('localCurrency');
}

/**
 * Turn a row (name, description, cost, stat tokens) into Item data for the chosen type:
 * weapon | armor | ward | gear | consumable | vehicle | mount.
 */
export function buildGear(row, type) {
  const warnings = [...(row.warnings ?? [])];
  let name = row.name ?? '';
  let text = row.text ?? '';
  let costText = row.cost ?? '';
  let stats = [];
  if (row.cells) {
    const read = readCells(row.cells, type);
    name = read.name;
    text = read.text;
    costText = read.cost;
    stats = read.stats;
    if (read.guessed) warnings.push('nameGuessed');
  }
  const tail = takeStatTail(text);
  text = tail.description;
  stats = [...tail.stats, ...stats];

  const isRide = type === 'vehicle' || type === 'mount';
  const systemType = { weapon: 'weapon', armor: 'armor', ward: 'ward', gear: '', consumable: '' }[type] ?? '';
  const data = isRide
    ? { name: name || 'Ride', type, system: { features: [], description: '' } }
    : baseGear(name, systemType);
  const system = data.system;
  applyCost(system, costText, warnings);

  const words = [];
  let dice = null;
  for (const token of stats) {
    switch (token.kind) {
      case 'range': system.weapon ??= {}; system.weapon.range = token.value; break;
      case 'dice': dice = token; break;
      case 're': system.replenish = { value: token.value }; system.features.push('replenish'); break;
      case 'armor': system.armor = { ...(system.armor ?? {}), value: token.value }; break;
      case 'ward': system.ward = { ...(system.ward ?? {}), value: token.value }; break;
      case 'size': if (token.value) system.size = token.value; break;
      case 'level': system.level = token.value; break;
      case 'capacity': system.capacity = token.value; break;
      case 'speed': if (token.value !== null) system.speed = token.value; break;
      case 'supply': system.supply = token.value === '-' || token.value === '—' ? '' : token.value; break;
      default: words.push(token.value);
    }
  }

  // feature words (and values some carry)
  const parsed = parseFeatures(words.join(', '));
  for (const f of parsed.features) if (!system.features.includes(f)) system.features.push(f);
  if (parsed.values.replenish && !system.replenish) { system.replenish = { value: parsed.values.replenish }; }
  if (parsed.values.flare) system.flare = { value: parsed.values.flare };
  if (parsed.values.pocket) system.pocket = { value: parsed.values.pocket };
  if (parsed.values.charges) {
    if (type === 'armor') system.armor = { ...(system.armor ?? {}), powered: { max_charges: parsed.values.charges, remaining_charges: parsed.values.charges } };
    else { system.charges = { value: parsed.values.charges, max: parsed.values.charges }; system.features.push('charges'); }
  }
  if (parsed.values.area) system.area = { value: parsed.values.area };
  const extra = [...parsed.unknown];

  // Weapons: damage, versatile, damage type, attack ability
  if (dice) {
    const pair = String(dice.value).match(/^(\d*d\d+\*?(?:[+-]\d+)?)\s*(?:\/|or)\s*(\d*d\d+\*?(?:[+-]\d+)?)$/i);
    if (type === 'weapon' || (!isRide && !systemType)) {
      system.weapon ??= {};
      system.weapon.damage = { base: toFormula(pair ? pair[1] : dice.value) };
      if (pair) { system.weapon.damage.versatile = toFormula(pair[2]); system.weapon.versatile = true; }
      if (system.features.includes('versatile') && !pair) system.weapon.versatile = true;
      const typed = dice.type ? guessDamageType(dice.type) : '';
      const damageType = typed || guessDamageType([...system.features, ...words, name].join(' ')) || guessWeaponPhysical(name);
      if (damageType) system.weapon.damage.type = damageType;
      if (parsed.values.ignores) system.weapon.damage.ignores = parsed.values.ignores;
      if (!systemType && type !== 'weapon') system.type = 'weapon';
    } else if (isRide) {
      system.attributes = { damage: toFormula(dice.value) };
    } else {
      extra.push(dice.value);
    }
  }
  if (system.weapon || system.type === 'weapon') {
    const f = system.features;
    system.default_ability = parsed.values.ability
      ?? (f.includes('fantascience') ? 'cha' : f.includes('oldtech') ? 'tho' : system.weapon?.range && system.weapon.range !== 'close' ? 'agi' : 'str');
    if (system.weapon && !system.weapon.range) system.weapon.range = 'close';
  }

  // Armor with only a ward bonus (and the other way round)
  if (type === 'armor' && !system.armor?.value && system.ward?.value) warnings.push('noArmorValue');
  if (type === 'ward' && !system.ward?.value && system.armor?.value) { system.ward = { value: system.armor.value, armor: 0 }; delete system.armor; }
  if (type === 'ward' && system.ward && system.armor?.value) { system.ward.armor = system.armor.value; delete system.armor; }
  if ((type === 'armor' || type === 'ward') && system.ward?.value && system.armor?.value && type === 'armor') {
    if (!system.features.includes('ward')) system.features.push('ward');
  }

  // Consumables: what Use restores
  if (type === 'consumable') {
    if (!system.features.includes('consumable')) system.features.push('consumable');
    const use = {};
    const life = text.match(/\b(?:restores?|regain|heals?)\s+(\d*d\d+\*?(?:\s*[+-]\s*\d+)?|\d+)\s+life\b/i);
    if (life) use.life = toFormula(life[1]);
    const temp = text.match(/\b(?:grants?|gain)\s+\+?(\d*d\d+|\d+)\s+(?:temporary\s+)?life\b/i);
    if (temp && !life) use.temp_life = toFormula(temp[1]);
    const ability = text.match(/\b(?:restores?|regain)\b[^.]*?\b(\d+)\s+(physical|mental)?\s*(?:ability|stat)\s+points?/i);
    if (ability) { use.ability = ability[1]; if (ability[2]) use.ability_group = ability[2].toLowerCase(); }
    if (Object.keys(use).length) system.use = use;
    if (!system.size) system.size = { value: 1, unit: 'soaps' };
  }

  if (isRide) {
    if (system.level === undefined) warnings.push('noLevel');
    if (system.capacity === undefined) warnings.push('noCapacity');
    if (type === 'vehicle' && /\b(?:golem|self-propelled|engine|motor|autogolem|propeller|drives itself)\b/i.test(`${name} ${text}`)) system.automatic = true;
  }

  if (!system.size && !isRide) warnings.push('noSize');
  if (!costText) warnings.push('noCost');

  const descriptionParts = [text];
  if (extra.length) descriptionParts.push(extra.join(', '));
  system.description = descriptionParts.filter(Boolean).map(p => `<p>${escapeHtml(flow(p))}</p>`).join('');
  data.name = cleanName(data.name);
  return { documentName: 'Item', data, warnings: [...new Set(warnings)], summary: gearSummary(data), source: row };
}

function cleanName(name) {
  return String(name).replace(/\s+/g, ' ').replace(/[.:]+$/, '').trim() || 'Item';
}

/** A one-line summary for the preview. */
export function gearSummary(data) {
  const s = data.system;
  const bits = [];
  if (s.weapon?.damage?.base) bits.push(s.weapon.damage.versatile ? `${s.weapon.damage.base}/${s.weapon.damage.versatile}` : s.weapon.damage.base);
  if (s.weapon?.damage?.type) bits.push(s.weapon.damage.type);
  if (s.weapon?.range) bits.push(s.weapon.range);
  if (s.armor?.value) bits.push(`armor +${s.armor.value}`);
  if (s.ward?.value) bits.push(`ward +${s.ward.value}`);
  if (s.replenish?.value) bits.push(`re ${s.replenish.value}`);
  if (s.level !== undefined) bits.push(`L${s.level}`);
  if (s.capacity !== undefined) bits.push(`cap ${s.capacity}`);
  if (s.use?.life) bits.push(`+${s.use.life} life`);
  if (s.size) bits.push(`${s.size.value} ${s.size.unit}`);
  if (s.cost !== undefined) bits.push(`€${s.cost}${s.cost_frequency ? `/${s.cost_frequency}` : ''}`);
  if (s.features?.length) bits.push(s.features.join(', '));
  return bits.join(' · ');
}

/** Parse pasted gear text: one item (single) or a table of them (multiple). */
export function parseGear(text, type, { multiple = true } = {}) {
  const { rows } = splitRows(text, { multiple });
  return rows.map(row => buildGear(row, type)).filter(r => r.data.name);
}

export { DICE_RE, findFormula };
