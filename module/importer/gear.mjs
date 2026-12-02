/**
 * Gear rows → Item data: weapons, armors, wards, general gear and consumables, and rides (mounts,
 * vehicles). Stats come from a table's columns (layout copies) or from the compact tail Our Golden
 * Age and the path item tables put at the end of a description ("Long, 1d10, re 10, 2 st.").
 */
import {
  ABILITY_KEYS, COST_CELL_RE, DICE_RE, SIZE_CELL_RE, findFormula, guessDamageType, guessWeaponPhysical,
  parseCost, parseFeatures, parseRange, parseSize, parseSpeed, toFormula
} from './tokens.mjs';
import { escapeHtml, flow } from './normalize.mjs';
import { changesFromText, durationFromText, effectData, immunitiesFromText, resistancesFromText, statusFromText } from './effects.mjs';
import { boostFromText, triggersFromText } from './triggers.mjs';
import { splitGluedName, splitRows } from './rows.mjs';

const RANGE_WORD = /^(?:close|short|medium|med|long|near|far|distant|v\.?\s*short)$/i;
// A row's type word ("Armor +4, heavy", "Ward +2, trinket"): the type, not a feature
const TYPE_WORDS = {
  armor: ['small', 'light', 'medium', 'heavy', 'golem'],
  ward: ['trinket', 'wearable', 'portable', 'bulky']
};
// Ability names, longest first so "aura" is not read as "aur" ("1d6 + str", "2d4 + strength")
const ABILITY_WORDS = Object.keys(ABILITY_KEYS).sort((a, b) => b.length - a.length).join('|');
const DICE_TOKEN = new RegExp(
  `^(\\d*d\\d+\\*?(?:\\s*[+-]\\s*\\d+)?(?:\\s*\\/\\s*\\d*d\\d+\\*?)?)(?:\\s*\\+\\s*(${ABILITY_WORDS}))?(?:\\s+(?:dmg|damage))?(?:\\s+([a-z]+))?$`,
  'i'
);

/** Classify one stat token. */
function statToken(raw) {
  const t = raw.trim().replace(/[.,;]$/, '');
  let m;
  const range = t.replace(/\s+range$/i, '').trim();
  if (RANGE_WORD.test(range)) return { kind: 'range', value: parseRange(range) };
  if ((m = t.match(DICE_TOKEN))) return { kind: 'dice', value: m[1], ability: ABILITY_KEYS[m[2]?.toLowerCase()] ?? '', type: m[3] ?? '' };
  // "heat damage", "psychic damage" (its kind): the damage type, not a feature or description word
  if (/\b(?:dmg|damage)$/i.test(t)) {
    const type = guessDamageType(t);
    if (type) return { kind: 'damageType', value: type };
  }
  if ((m = t.match(/^(?:re|reload)\s+(\d+)$/i))) return { kind: 're', value: Number(m[1]) };
  if ((m = t.match(/^(?:armou?r|arm|ar)\s*\+(\d+)$/i))) return { kind: 'armor', value: Number(m[1]) };
  if ((m = t.match(/^(?:ward|wrd|wd)\s*\+(\d+)$/i))) return { kind: 'ward', value: Number(m[1]) };
  // "+2 ward", "+1 armor" (the number first)
  if ((m = t.match(/^\+(\d+)\s+(armou?r|ward)$/i))) return { kind: /^w/i.test(m[2]) ? 'ward' : 'armor', value: Number(m[1]) };
  if (SIZE_CELL_RE.test(t)) return { kind: 'size', value: parseSize(t) };
  // "5 sp (none if attached)": the size, the remark stays in the text
  if ((m = t.match(/^(.+?)\s*(\([^)]*\))$/)) && SIZE_CELL_RE.test(m[1])) return { kind: 'size', value: parseSize(m[1]), note: m[2] };
  if ((m = t.match(/^L(\d+)$/))) return { kind: 'level', value: Number(m[1]) };
  if ((m = t.match(/^(?:carry|cap|capacity)\s*(\d+)$/i))) return { kind: 'capacity', value: Number(m[1]) };
  // "fast (day)": the first speed the row gives
  const speed = t.replace(/\s*\([^)]*\)$/, '');
  if (/^(?:v(?:ery)?\s*)?(?:v(?:ery)?\s*)?(?:slow|fast)$/i.test(speed)) return { kind: 'speed', value: parseSpeed(speed), raw: t };
  if ((m = t.match(/^(str|end|agi|cha|aur|tho)\s*([+-]\d+)$/i))) return { kind: 'ability', value: m[0] };
  // "+3 strength" (the books put the number first, the ability word after it)
  if ((m = t.match(new RegExp(`^([+-]\\d+)\\s+(${ABILITY_WORDS})$`, 'i')))) return { kind: 'ability', value: m[0] };
  // "strength +2" (the word, then the number)
  if ((m = t.match(new RegExp(`^(${ABILITY_WORDS})\\s*([+-]\\d+)$`, 'i')))) return { kind: 'ability', value: m[0] };
  // "Life +2", "+2 life": more life for the bearer
  if ((m = t.match(/^life\s*\+(\d+)$|^\+(\d+)\s+life$/i))) return { kind: 'life', value: Number(m[1] ?? m[2]) };
  // "Golem 10 life", "12 life": the armor's own life (a golem armor, VLG p77)
  if ((m = t.match(/^(golem\s+)?(\d+)\s+life$/i))) return { kind: 'lifePool', value: Number(m[2]), golem: !!m[1], raw: t };
  return { kind: 'word', value: t };
}
const STRONG = new Set(['range', 'dice', 're', 'armor', 'ward', 'size', 'level', 'capacity']);

/**
 * Pull the compact stat tail off a description. Returns { description, stats } (stats: classified
 * tokens, empty when the text has no tail).
 */
export function takeStatTail(text = '') {
  // a price at the end ("2,995 albs", "(€159.95)") is neither description nor a stat
  const s = String(text)
    .replace(/\s+(?:\(?€\s?[\d.,]+k?\)?|[\d.,]+k?\s*(?:₧|m?albs|mlbs)(?:\s*\(€(?:[\d.,]+k?|NA)\))?|NA\s*\(€[\d.,]+k?\))$/u, '')
    .trim();
  // a book reference after the stats ("7 st. (→ VLG p77)") stays with the description
  const ref = s.match(/\s*(\((?:→|->|see)\s*[^)]*\))$/u);
  if (ref) {
    const out = takeStatTail(s.slice(0, ref.index));
    return { description: `${out.description} ${ref[1]}`.trim(), stats: out.stats };
  }
  // the last sentence (a "." followed by a space and a capital, or the start)
  const cut = [...s.matchAll(/[.!?]\s+(?=["'(\p{Lu}\d])/gu)].map(m => m.index + 1);
  const start = cut.length ? cut.at(-1) : 0;
  const last = s.slice(start).trim();
  const tokens = last.replace(/[.,;]$/, '').split(/\s*,\s*/);
  const kinds = tokens.map(statToken);
  let first = kinds.findIndex(k => STRONG.has(k.kind));
  if (first < 0) return { description: s, stats: [] };
  // known feature words right before the stats belong to them ("reach, cavalry, 1d12*, 1 st.")
  // other stats right before ("+2 strength, Armor +7", "Life +2, charisma +1, 2 st.")
  while (first > 0 && kinds[first - 1].kind !== 'word') first--;
  while (first > 0 && kinds[first - 1].kind === 'word') {
    const value = kinds[first - 1].value;
    // "Stuns on natural 13. reach": the sentence stays, the feature word after it goes to the stats
    const dot = value.lastIndexOf('. ');
    const tailWord = dot >= 0 ? value.slice(dot + 2) : value;
    if (!parseFeatures(tailWord).features.length) break;
    if (dot >= 0) {
      tokens.splice(first - 1, 1, value.slice(0, dot + 1), tailWord);
      kinds.splice(first - 1, 1, { kind: 'word', value: value.slice(0, dot + 1) }, statToken(tailWord));
      break;
    }
    first--;
  }
  // a stat tail ends with a stat, or is made of stats from its first token ("L1, carry 2, light")
  if (kinds.at(-1).kind === 'word' && first !== 0) return { description: s, stats: [] };
  const kept = tokens.slice(0, first).join(', ').replace(/\.$/, '');
  let before = s.slice(0, start).trim();
  let stats = kinds.slice(first);
  // a sentence of stats only right before ("12 life, +2 strength. Armor +7, heavy…") is part of the tail
  if (!kept && before) {
    const body = before.replace(/\.$/, '');
    const prevCut = [...body.matchAll(/[.!?]\s+(?=["'(\p{Lu}\d+-])/gu)].map(m => m.index + 1);
    const prevStart = prevCut.length ? prevCut.at(-1) : 0;
    const prevKinds = body.slice(prevStart).trim().split(/\s*,\s*/).map(statToken);
    if (prevStart > 0 && prevKinds.every(k => k.kind !== 'word')) {
      before = body.slice(0, prevStart).trim();
      stats = [...prevKinds, ...stats];
    }
  }
  const description = `${before}${kept ? ` ${kept}.` : ''}`.trim();
  return { description, stats };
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
  if (type === 'vehicle' || type === 'mount' || type === 'ride') {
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
    if (DICE_TOKEN.test(cell) || /^\d*d\d+.*(?:\/|or|x)\s*\d*d?\d+/.test(cell)) {
      const dice = statToken(cell);
      tail.unshift(dice.kind === 'dice' ? dice : { kind: 'dice', value: cell });
      rest.pop();
      continue;
    }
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
  // "225₧ (€NA)": a local price with no euro one
  if (!cost && /₧|albs|mlbs/.test(costText)) warnings.push('localCurrency', 'noCost');
  if (!cost) return;
  system.cost = cost.value;
  if (cost.frequency) system.cost_frequency = cost.frequency;
  if (cost.note) warnings.push('costNote');
  if (/₧|albs|mlbs|NA/.test(costText)) warnings.push('localCurrency');
}

/**
 * The ability a weapon's damage adds, when the text says so ("1d6 + str", "damage + str",
 * "adds strength to damage", "damage includes tho"). Blank otherwise: the book's damage is the
 * whole formula, so the item's field stays empty and its damage roll adds no ability bonus.
 */
export function damageAbilityFromText(text = '') {
  const s = String(text);
  const patterns = [
    new RegExp(`\\d*d\\d+\\s*\\+\\s*(?:the\\s+)?(${ABILITY_WORDS})\\b`, 'i'),
    new RegExp(`\\b(?:damage|dmg)\\b[^.;]{0,24}?(?:\\+|\\b(?:includes?|adds?|plus|uses?)\\b)[^.;]{0,24}?\\b(${ABILITY_WORDS})\\b`, 'i'),
    new RegExp(`\\b(?:adds?|includes?|plus|uses?)\\s+(?:the\\s+)?(${ABILITY_WORDS})\\b[^.;]{0,12}?\\b(?:to|in)\\s+(?:the\\s+)?(?:damage|dmg)\\b`, 'i'),
    new RegExp(`\\b(${ABILITY_WORDS})\\b[^.;]{0,10}?\\bto\\s+(?:the\\s+)?(?:damage|dmg)\\b`, 'i')
  ];
  for (const pattern of patterns) {
    const m = s.match(pattern);
    if (m) return ABILITY_KEYS[m[1].toLowerCase()];
  }
  return '';
}

/** Its armor type by its size, as the books sort them: soaps small, 0–1 stones light, 2 medium, 3+ heavy. */
function armorTypeFromSize(size) {
  if (!size) return '';
  if (size.unit === 'soaps') return 'small';
  if (size.unit !== 'stones') return '';
  const value = Number(size.value) || 0;
  return value <= 1 ? 'light' : value === 2 ? 'medium' : 'heavy';
}

/** A ward's type by its size: soaps trinket, 1 stone wearable, 2 stones portable, 3+ bulky. */
function wardTypeFromSize(size) {
  if (!size) return '';
  if (size.unit === 'soaps') return 'trinket';
  if (size.unit !== 'stones') return '';
  const value = Number(size.value) || 0;
  return value <= 1 ? 'wearable' : value === 2 ? 'portable' : 'bulky';
}

/** A blade named in the row's first sentence ("This illegal glass blade…"): slashing. */
function physicalTypeInText(text = '') {
  const first = String(text).match(/^[^.!?]*/)?.[0] ?? '';
  return guessWeaponPhysical(first) === 'slashing' ? 'slashing' : '';
}

/** The damage type a description names as such ("deals non-lethal psychic damage", "heat damage"). */
function damageTypeSaidIn(text = '') {
  for (const m of String(text).matchAll(/\b((?:[a-z-]+\s+){0,3})damage\b/gi)) {
    const type = guessDamageType(m[1]);
    if (type) return type;
  }
  return '';
}

const IRREGULAR = {
  wolves: 'wolf', elves: 'elf', dwarves: 'dwarf', thieves: 'thief', knives: 'knife', lives: 'life',
  halves: 'half', leaves: 'leaf', calves: 'calf', men: 'man', women: 'woman', mice: 'mouse',
  lice: 'louse', children: 'child', geese: 'goose', feet: 'foot', teeth: 'tooth', oxen: 'ox',
  people: 'person', fungi: 'fungus', cacti: 'cactus', larvae: 'larva', octopi: 'octopus',
  zombies: 'zombie', movies: 'movie', cookies: 'cookie', pies: 'pie', rookies: 'rookie', hippies: 'hippie',
  brownies: 'brownie', smoothies: 'smoothie', goalies: 'goalie', pixies: 'pixie', bogies: 'bogie',
  undead: 'undead', species: 'species', sheep: 'sheep', deer: 'deer', fish: 'fish', bison: 'bison'
};

/** One word to its singular: "fairies" → fairy, "wolves" → wolf, "glass" and "octopus" stay. */
function singularWord(word = '') {
  const w = String(word).toLowerCase();
  if (IRREGULAR[w]) return IRREGULAR[w];
  if (/(?:men|women)$/.test(w) && w.length > 4) return w.replace(/men$/, 'man');
  if (/(?:ss|us|is|ous)$/.test(w) || w.length <= 3) return w;
  if (/[^aeiou]ies$/.test(w)) return w.replace(/ies$/, 'y');
  if (/(?:ches|shes|sses|xes|zes)$/.test(w)) return w.replace(/es$/, '');
  if (/s$/.test(w)) return w.slice(0, -1);
  return w;
}

/** A tag, always singular and slugged: "Fairies" → fairy, "metal golems" → metal-golem. */
export function singular(text = '') {
  const words = String(text).toLowerCase().replace(/[^\p{L}\p{N}\s-]/gu, ' ').trim().split(/[\s-]+/u).filter(Boolean);
  if (!words.length) return '';
  words.push(singularWord(words.pop()));
  return words.join('-');
}

/** What a weapon does extra damage to: "deals double damage to fairies and cats" → 2×, fairy and cat tags. */
export function damageVsFromText(text = '') {
  const m = String(text).match(
    /\b(?:deals?\s+)?(double|triple|quadruple|x\s*2|×\s*2|x\s*3|×\s*3|x\s*4|×\s*4)\s+(?:damage\s+|dmg\s+)?(?:to|vs\.?|against)\s+([^.;]+)/i
  );
  if (!m) return null;
  const word = m[1].toLowerCase();
  const multiplier = /quad|4/.test(word) ? 4 : /trip|3/.test(word) ? 3 : 2;
  const tags = [];
  for (const part of m[2].split(/,|\band\b|&/i)) {
    const word = part
      .trim()
      .toLowerCase()
      .replace(/^(?:all|any|a|an|the)\s+/, '')
      .replace(/\s+(?:targets?|creatures?|foes?|enemies|beings|monsters)$/, '')
      .trim();
    if (!word) continue;
    const tag = singular(word);
    if (tag && !tags.includes(tag)) tags.push(tag);
  }
  return tags.length ? { tags, multiplier } : null;
}

/**
 * A ranged weapon used another way in close combat: "Works as a club (1d8) in melee", "can be swung as
 * a hammer (1d6)", "bayonet (1d6) in melee", "1d6 as a club" → { enabled, damage, type, label }.
 */
export function meleeModeFromText(text = '') {
  const s = String(text);
  const dice = '(\\d*d\\d+\\*?(?:\\s*[+-]\\s*\\d+)?)';
  const patterns = [
    // "works as a club (1d8)", "can be swung as a hammer (1d6)", "doubles as a spear (1d6) in melee"
    [new RegExp(`\\b(?:works|serves|doubles|counts|can be (?:used|swung|wielded))\\s+as\\s+(?:a|an)\\s+([a-z -]+?)\\s*\\(${dice}[^)]*\\)`, 'i'), 1, 2],
    // "its bayonet (1d6) in melee", "a club (1d8) in melee"
    [new RegExp(`\\b([a-z-]+)\\s*\\(${dice}[^)]*\\)\\s+in (?:melee|close combat|close quarters)\\b`, 'i'), 1, 2],
    // "1d6 in melee as a club"
    [new RegExp(`\\b${dice}\\s+(?:damage\\s+)?in (?:melee|close combat)(?:\\s+as\\s+(?:a|an)\\s+([a-z-]+))?`, 'i'), 2, 1],
    // "In melee it deals [[/r 1d8]] damage" (Hunting Lance)
    [new RegExp(`\\bin (?:melee|close combat),?\\s+(?:it\\s+)?(?:deals|does|hits for)\\s+(?:\\[\\[\\/r\\s*)?${dice}(?:\\]\\])?()`, 'i'), 2, 1]
  ];
  for (const [re, labelAt, diceAt] of patterns) {
    const m = s.match(re);
    if (!m) continue;
    const label = `${m[labelAt] ?? ''}`.trim().toLowerCase().replace(/^(?:its|the|a|an)\s+/, '');
    return { enabled: true, damage: toFormula(m[diceAt].replace(/\s+/g, '')), type: guessWeaponPhysical(label), label };
  }
  return null;
}

/** The kind a weapon is said to be ("Sonic blaster", "laser rifle", "acid sprayer"): its damage type. */
function elementalWeaponType(text = '') {
  const m = String(text).match(/\b([a-z]+)(?:[- ]powered)?[- ](?:blasters?|guns?|rifles?|pistols?|cannons?|throwers?|projectors?|beams?|rays?|emitters?|sprayers?|whips?|blades?|swords?|knives|knife|grenades?|bombs?|launchers?|wands?|staffs?|staves|rods?|lances?|spears?|maces?|gauntlets?|weapons?)\b/i);
  return m ? guessDamageType(m[1]) : '';
}

// UVG 2E tables print the stats right after the name: "Axe 1d6 Close 1 st Combine with…", "Chain Mail
// +6 Heavy 3 st Hot and cumbersome…", "Chronometer 1 sp Jeweled timepiece…", and rides "Porter 1
// Tough-ass professionals. 2 sacks normal 1 supply"
const LEAD_SIZE = '\\d+(?:\\.\\d+)?\\s*(?:sp|st|sk|sacks?|stones?|soaps?)\\.?';
const LEAD_DICE = '\\d*d\\d+\\*?(?:[+-]\\d+)?(?:\\/\\d*d\\d+\\*?(?:[+-]\\d+)?)?';
const LEAD_SPEED = 'v\\s*v\\s*slow|v(?:ery)?\\s*slow|slow|normal|fast|v(?:ery)?\\s*fast';
const ARMOR_COLUMN = 'light|medium|heavy|shield|golem|small|trinket|wearable|portable|bulky';
// A name: a few words, no sentence in it
const leadName = name => !!name && !/[.!?]\s/.test(name) && name.split(/\s+/).length <= 8;

/** The stats of a 2E row, when it is one: { name, text, stats } (stat tokens, as takeStatTail gives). */
export function leadColumns(row, type) {
  const full = String((row.warnings ?? []).includes('nameGuessed') ? row.text : `${row.name ?? ''} ${row.text ?? ''}`)
    .replace(/\s+/g, ' ')
    .trim();
  let m;
  if (type === 'weapon' || type === 'augment') {
    m = full.match(new RegExp(`^(.+?)\\s+(${LEAD_DICE})\\s+(close|short|medium|long)\\s+(${LEAD_SIZE})\\s+(.*)$`, 'i'));
    if (m && leadName(m[1])) return { name: m[1], text: m[5], stats: [statToken(m[2]), statToken(m[3]), statToken(m[4])] };
  }
  if (type === 'armor' || type === 'ward') {
    m = full.match(new RegExp(`^(.+?)\\s+\\+(\\d+)\\s+(${ARMOR_COLUMN})\\s+(${LEAD_SIZE})\\s+(.*)$`, 'i'));
    if (m && leadName(m[1])) {
      // A shield is light armor (UVG 2E)
      const kind = m[3].toLowerCase() === 'shield' ? 'light' : m[3].toLowerCase();
      return { name: m[1], text: m[5], stats: [{ kind: type, value: Number(m[2]) }, { kind: 'word', value: kind }, statToken(m[4])] };
    }
  }
  if (type === 'vehicle' || type === 'mount' || type === 'ride') {
    m = full.match(new RegExp(`^(.+?)\\s+(\\d+)\\s+(.*?)\\s*(\\d+(?:\\.\\d+)?)\\s+sacks?\\s+(${LEAD_SPEED})\\s+(.+)$`, 'i'));
    if (m && leadName(m[1])) {
      return {
        name: m[1],
        text: m[3],
        stats: [
          { kind: 'level', value: Number(m[2]) },
          { kind: 'capacity', value: Number(m[4]) },
          { kind: 'speed', value: parseSpeed(m[5]) },
          { kind: 'supply', value: m[6].trim() }
        ]
      };
    }
  }
  if (['gear', 'consumable', 'augment', 'kit'].includes(type)) {
    m = full.match(new RegExp(`^(.+?)\\s+(${LEAD_SIZE})\\s+([\\p{Lu}\\d].*)$`, 'iu'));
    if (m && leadName(m[1]) && !/\d\s*(?:sp|st|sk)\b/i.test(m[1])) return { name: m[1], text: m[3], stats: [statToken(m[2])] };
  }
  return null;
}

/** Feature words a 2E row writes in its text ("Versatile, throwing (Short).", "Hot and cumbersome."). */
function leadFeatureWords(text, type) {
  // weapons: the first sentence lists them; armor: anywhere ("Cool. Woven from…", "…breathable, cumbersome.")
  const sentences = String(text).split(/(?<=[.!?])\s+/);
  const scan = type === 'weapon' || type === 'augment' ? sentences.slice(0, 1) : sentences;
  const words = [];
  for (const sentence of scan) {
    for (const raw of sentence.replace(/[.!?]$/, '').split(/,|\band\b/i)) {
      const word = raw.trim().replace(/^(?:pretty|very|quite|also|but)\s+/i, '');
      // "rare" in a sentence is how often it is found, not the restricted feature
      if (!word || /^(?:very )?rare$/i.test(word)) continue;
      const parsed = parseFeatures(word);
      if (parsed.features.length || Object.keys(parsed.values).length || /^cumbersome$/i.test(word)) words.push(word);
    }
  }
  return words;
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
  // UVG 2E: the stats right after the name; the features its text names
  const lead = row.cells ? null : leadColumns(row, type);
  if (lead) {
    name = lead.name;
    text = lead.text;
    const i = warnings.indexOf('nameGuessed');
    if (i >= 0) warnings.splice(i, 1);
    // "Shield (there is only one)", "Dagger: a cult classic": the remark goes to the description
    const remark = name.match(/^(.+?)(?::\s+|\s+\()(\p{Ll}[^)]*)\)?$/u);
    if (remark) { name = remark[1].trim(); text = `${remark[2].charAt(0).toUpperCase()}${remark[2].slice(1)}. ${text}`; }
  }
  // A ride table can hold both: a living one is a mount, a machine a vehicle (what it eats says it too)
  if (type === 'ride') {
    const supply = lead?.stats.find(s => s.kind === 'supply')?.value ?? '';
    type = /\b(?:grazing|necromancy)\b/i.test(supply) ? 'mount' : /\b(?:animals?|humans?)\b/i.test(supply) ? 'vehicle' : rideKind(name, text);
  }
  // A ride's stats are their own sentence, even before a last remark ("L3, carry 4, levitating.
  // Propeller fans cost an extra €300.")
  const rideStats = !lead && (type === 'vehicle' || type === 'mount') && !stats.some(s => s.kind === 'level')
    ? text.match(/(?:^|[.!?]\s+)(L\d+,\s*(?:carry|cap(?:acity)?)\s*\d+[^.]*)\.?/i)
    : null;
  if (lead) {
    const featureWords = ['weapon', 'armor', 'ward', 'augment'].includes(type) ? leadFeatureWords(text, type) : [];
    stats = [...lead.stats, ...featureWords.map(word => statToken(word)), ...stats];
  } else if (rideStats) {
    stats = [...rideStats[1].split(/\s*,\s*/).map(statToken), ...stats];
    const before = text.slice(0, rideStats.index) + (/^[.!?]/.test(rideStats[0]) ? rideStats[0][0] : '');
    text = `${before} ${text.slice(rideStats.index + rideStats[0].length)}`.replace(/\s+/g, ' ').trim();
  } else {
    const tail = takeStatTail(text);
    text = tail.description;
    stats = [...tail.stats, ...stats];
  }
  // A general-gear row with an armor or ward bonus ("Ward +1, 9 sp."): that kind of item
  if (type === 'gear') {
    const protects = stats.find(s => s.kind === 'ward' || s.kind === 'armor');
    if (protects) return buildGear(row, protects.kind);
    // …one that heals or cures ("Restores 2d6 Life", "Generic remedies against venom"): a consumable
    if (/\b(?:restores?|heals?)\s+(?:\d*d\d+|\d+)\s+life\b|\bremed(?:y|ies) against\b|\bcures?\b/i.test(text)) return buildGear(row, 'consumable');
  }

  const isRide = type === 'vehicle' || type === 'mount';
  const systemType = { weapon: 'weapon', armor: 'armor', ward: 'ward', gear: '', consumable: '', augment: 'augment', kit: '' }[type] ?? '';
  const data = isRide
    ? { name: name || 'Ride', type, system: { features: [], description: '' } }
    : baseGear(name, systemType);
  const system = data.system;
  applyCost(system, costText, warnings);

  const words = [];
  const abilityStats = [];
  let lifeBonus = 0;
  const lifePools = [];
  const notes = [];
  let dice = null;
  let diceAbility = '';
  let saidDamageType = '';
  for (const token of stats) {
    switch (token.kind) {
      case 'range': system.weapon ??= {}; system.weapon.range = token.value; break;
      case 'dice': dice = token; diceAbility = token.ability || diceAbility; break;
      case 'damageType': saidDamageType = token.value; break;
      case 're': system.replenish = { value: token.value }; system.features.push('replenish'); break;
      case 'armor': system.armor = { ...(system.armor ?? {}), value: token.value }; break;
      case 'ward': system.ward = { ...(system.ward ?? {}), value: token.value }; break;
      case 'size': if (token.value) system.size = token.value; if (token.note) notes.push(`${token.value.value} ${token.value.unit} ${token.note}`); break;
      case 'level': system.level = token.value; break;
      case 'capacity': system.capacity = token.value; break;
      case 'speed':
        // "fast (day), slow (night)": the first is the speed, the text keeps both
        if (token.value !== null && system.speed === undefined) system.speed = token.value;
        if (token.raw && /\(/.test(token.raw)) notes.push(token.raw);
        break;
      case 'supply': system.supply = token.value === '-' || token.value === '—' ? '' : token.value; break;
      case 'ability': abilityStats.push(token.value); break;
      case 'life': lifeBonus += token.value; break;
      case 'lifePool': lifePools.push(token); break;
      default: words.push(token.value);
    }
  }

  // feature words (and values some carry)
  let saidType = (TYPE_WORDS[type] ?? []).find(t => words.some(w => w.trim().toLowerCase() === t)) ?? '';
  if (saidType) words.splice(words.findIndex(w => w.trim().toLowerCase() === saidType), 1);
  // An armor's own life ("Golem 10 life", or "12 life" on golem armor): a golem armor, the life stays in its text
  if (type === 'armor' && (lifePools.some(p => p.golem || /\bgolem\b/i.test(text)) || /\bgolem armou?r\b/i.test(text))) saidType = 'golem';
  // "cumbersome" armor: the armor's own flag, not the bulky feature
  let cumbersome = false;
  if (type === 'armor') {
    const i = words.findIndex(w => w.trim().toLowerCase() === 'cumbersome');
    if (i >= 0) { words.splice(i, 1); cumbersome = true; }
  }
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
  const extra = [...lifePools.map(p => p.raw), ...notes, ...parsed.unknown];
  // "Hidden inventory (+4 sp)", "pockets (+2 sp)": room for small items
  const pocket = text.match(/\b(?:inventory|pockets?|storage)\s*\(\+(\d+)\s*(?:sp|soaps?)\)/i);
  if (pocket && !system.pocket) {
    system.pocket = { value: Number(pocket[1]) };
    if (!system.features.includes('pocket')) system.features.push('pocket');
  }

  // A weapon whose damage the row prints inside a sentence ("explodes dealing 2d4* damage")
  if (!dice && (type === 'weapon' || system.type === 'weapon')) {
    const said = text.match(/\b(\d*d\d+\*?(?:\s*[+-]\s*\d+)?)\s+(?:dmg|damage)\b/i);
    if (said) dice = { kind: 'dice', value: toFormula(said[1]), type: '', ability: '' };
  }

  // "Set of 12", "Sold in packs of 10": how many come together
  const set = text.match(/\b(?:set|pack|box|bundle|bag|quiver)s? of (\d+)\b/i) ?? text.match(/\b(\d+)-(?:pack|set|box)\b/i);
  if (set) system.quantity = Number(set[1]);

  // Weapons: damage, versatile, damage type, attack ability
  if (dice) {
    const pair = String(dice.value).match(/^(\d*d\d+\*?(?:[+-]\d+)?)\s*(?:\/|or)\s*(\d*d\d+\*?(?:[+-]\d+)?)$/i);
    if (type === 'augment') system.features.push('weapon');
    if (type === 'weapon' || type === 'augment' || (!isRide && !systemType)) {
      system.weapon ??= {};
      system.weapon.damage = { base: toFormula(pair ? pair[1] : dice.value) };
      if (pair) { system.weapon.damage.versatile = toFormula(pair[2]); system.weapon.versatile = true; }
      if (system.features.includes('versatile') && !pair) system.weapon.versatile = true;
      const typed = dice.type ? guessDamageType(dice.type) : saidDamageType;
      const damageType = typed
        || guessDamageType([...system.features, ...words, name].join(' '))
        || elementalWeaponType(text)
        || guessWeaponPhysical(name)
        // what its first sentence says it is ("Novel SMG.", "A blade on a stick.")
        || guessWeaponPhysical(text.split(/[.!?]/)[0])
        || physicalTypeInText(text)
        || damageTypeSaidIn(text);
      if (damageType) system.weapon.damage.type = damageType;
      if (parsed.values.ignores) system.weapon.damage.ignores = parsed.values.ignores;
      if (!systemType && type !== 'weapon' && type !== 'augment') system.type = 'weapon';
    } else if (isRide) {
      system.attributes = { damage: toFormula(dice.value) };
    } else {
      extra.push(dice.value);
    }
  }
  if (system.weapon || system.type === 'weapon') {
    // Its damage adds no ability modifier unless the text says so ("1d6 + str", "adds str to damage"):
    // the field makes the damage roll add that bonus, so it stays empty like the system's own weapons
    const ability = diceAbility || damageAbilityFromText(text);
    if (ability) system.default_ability = ability;
    // thrown weapons have a short range (Vastlands p71); others without one are melee
    if (system.weapon && !system.weapon.range) system.weapon.range = system.features.includes('throwing') ? 'short' : 'close';
    // "Works as a club (1d8) in melee": a ranged weapon's melee mode
    if (system.weapon && system.weapon.range !== 'close') {
      const melee = meleeModeFromText(text);
      if (melee) system.weapon.melee = melee;
    }
    // "deals double damage to fairies and cats", "double dmg vs. metal targets": x2 against those tags
    const damageVs = damageVsFromText(text);
    if (damageVs) system.damage_vs = damageVs;
    // "explodes dealing 2d4* damage to all nearby": an area attack (small)
    if (!system.area && /\b(?:all|everyone|every creature|all targets|all foes)\s+(?:nearby|around|in the area|within the area)\b/i.test(text)) {
      system.area = { value: 'small' };
      if (!system.features.includes('area')) system.features.push('area');
    }
    // "can be concealed in a body", "easy to hide"
    if (!system.features.includes('concealed') && /\bconceal(?:ed|able|s)?\b|\beasy to hide\b/i.test(text)) {
      system.features.push('concealed');
    }
  }

  // Armors and wards: at least 1 (a row whose bonus the table does not print still protects), the
  // type from its size as the books sort them, and an armor row with a ward bonus serves as a ward
  if (type === 'armor') {
    const printedArmor = Number(system.armor?.value) || 0;
    if (!printedArmor && system.ward?.value) {
      // A ward printed in the armor table (an amulet, a mask) with no armor of its own: a ward item
      system.type = 'ward';
      delete system.armor;
      system.ward = { ...system.ward, value: Math.max(1, Number(system.ward.value) || 0) };
      const wardType = wardTypeFromSize(system.size);
      if (wardType) system.ward.type = wardType;
    } else {
      system.armor = { ...(system.armor ?? {}), value: Math.max(1, printedArmor) };
      const armorType = saidType || armorTypeFromSize(system.size);
      if (armorType) system.armor.type = armorType;
      if (system.ward?.value && !system.features.includes('ward')) system.features.push('ward');
      if (cumbersome) system.armor.cumbersome = true;
    }
  }
  if (type === 'ward') {
    // A ward's armor bonus, printed in the same +N cell (or as "armor +1")
    if (!system.ward?.value && system.armor?.value) { system.ward = { value: system.armor.value, armor: 0 }; delete system.armor; }
    else if (system.ward && system.armor?.value) { system.ward.armor = system.armor.value; delete system.armor; }
    system.ward = { ...(system.ward ?? {}), value: Math.max(1, Number(system.ward?.value) || 0) };
    const wardType = saidType || wardTypeFromSize(system.size);
    if (wardType) system.ward.type = wardType;
  }

  // Weapons the text calls oldtech or fantascience ("…doesn't look like other oldtech", "a fantascience
  // blade"): those features, so they are used through those attacks (and their triggers follow them)
  if (system.type === 'weapon') {
    const said = `${name} ${text}`;
    const tech = [
      ['oldtech', /\boldtech\b/i, /\b(?:not|non-?)\s*(?:an?\s+)?oldtech\b/i],
      ['fantascience', /\bfantasci(?:ence|entific)?\b/i, /\b(?:not|non-?)\s*(?:an?\s+)?fantasci/i]
    ];
    for (const [feature, says, denies] of tech) {
      if (says.test(said) && !denies.test(said) && !system.features.includes(feature)) system.features.push(feature);
    }
  }

  // Weapons (and implants that are weapons): roll triggers from the description ("Stuns on natural 13", "Max dmg: …")
  if (system.type === 'weapon' || system.features.includes('weapon')) {
    const f = system.features;
    const attack = f.includes('oldtech') ? 'oldtech' : f.includes('fantascience') ? 'fantascience'
      : system.weapon?.range && system.weapon.range !== 'close' ? 'ranged' : 'melee';
    const triggers = triggersFromText(text, { attack });
    if (triggers.length) system.triggers = triggers;
    const boost = boostFromText(text);
    if (boost) system.boost = boost;
  }

  if (!isRide) {
    const feature = key => { if (!system.features.includes(key)) system.features.push(key); };
    // "Illegal.", "Restricted in public", "Not strictly legal for private use": restricted
    if (/\b(?:illegal|restricted|contraband|banned|not (?:strictly |quite )?legal)\b/i.test(text)) feature('restricted');
    // "everything in a small area", "small area": its area (a weapon's is read with its attack)
    if (!system.area) {
      const area = text.match(/\b(small|medium|large)\s+(?:area|radius|blast|cloud)\b/i);
      if (area) { system.area = { value: area[1].toLowerCase() }; feature('area'); }
    }
    // Conditions it keeps off its bearer while readied ("Protects from … contact poisons", "can't be
    // stunned"): not a weapon's (its text is about the target) nor a consumable's (it cures them)
    if (type !== 'consumable' && system.type !== 'weapon') {
      const immunities = immunitiesFromText(text);
      if (immunities.length) system.immunities = immunities;
    }
    // "Glows with the gentle light…", "bioluminescent": a glowing item (its light preset)
    if (/\b(?:glows?|glowing|bioluminescent|luminous|sheds? light|gives? off light)\b/i.test(text)) feature('glowing');
    // Gear that costs life to use ("Spend 1 life and 5 minutes to…", "a drop of blood (1 life)",
    // "1 life per cloud"): a Use that pays it, and the item is kept (like the Field Glove)
    if (type !== 'consumable' && system.type !== 'weapon') {
      // …not life it gives ("regenerates 1 life per day", "enriches air with oxygen (1 life per hour)")
      const gives = /\b(?:regenerat|restor|heal|enrich|gain|grant|recover|absorb|bonus|holds?|stores?)/i;
      const sentences = text.split(/(?<=[.!?])\s+/).filter(sentence => !gives.test(sentence));
      const said = sentences.join(' ');
      const cost = said.match(/\b(?:spend|pay|sacrifice|use|feed(?:\s+it)?|water(?:\s+it)?\s+with|costs?|consumes?)\b[^.;!?]{0,40}?\b(\d*d\d+|\d+)\s+life\b/i)
        ?? said.match(/\b(\d*d\d+|\d+)\s+life\s+per\s+(?!level\b)\w+/i);
      if (cost) {
        feature('consumable');
        system.use = { ...(system.use ?? {}), harm: toFormula(cost[1]), keep: true, self: !system.area };
        const duration = numericDuration(durationFromText(text));
        if (duration) system.use.duration = duration;
      }
    }
  }

  // Consumables: what Use does
  if (type === 'consumable') {
    if (!system.features.includes('consumable')) system.features.push('consumable');
    // "Bottle contains 3.75 cups", "holds 5 doses": whole doses, as charges
    const doses = text.match(/\b(?:contains?|holds?|has|with|of)\s+(\d+(?:\.\d+)?|two|three|four|five|six|ten|twelve)\s+(?:cups?|doses?|servings?|shots?|uses?|portions?|drinks?|sips?|helpings?|slices?|pills?|tablets?)\b/i);
    const count = doses ? Math.floor(Number(doses[1]) || { two: 2, three: 3, four: 4, five: 5, six: 6, ten: 10, twelve: 12 }[doses[1].toLowerCase()]) : 0;
    if (count > 1 && !system.charges) {
      system.charges = { value: count, max: count };
      if (!system.features.includes('charges')) system.features.push('charges');
    }
    const use = consumableUse(text);
    if (Object.keys(use).length) system.use = use;
    if (!system.size) system.size = { value: 1, unit: 'soaps' };
  }

  // Bonuses the item gives ("str +1, end +1", "Grants cha +2", "+1 thought"): an effect, on the
  // bearer while readied (a consumable's go on its targets when used)
  if (!isRide) {
    const { changes } = changesFromText([abilityStats.join(', '), consumableEffectText(type, text)].filter(Boolean).join('. '));
    if (lifeBonus && !changes.some(c => c.key === 'system.life.bonus')) changes.push({ key: 'system.life.bonus', type: 'add', value: lifeBonus, phase: 'initial' });
    if (changes.length) {
      const duration = type === 'consumable' ? durationFromText(text) : null;
      data.effects = [effectData(cleanName(name), changes, { transfer: type !== 'consumable', duration: numericDuration(duration) })];
    }
  }

  // What it resists ("take half damage from coherent light (lasers) and fire attacks")
  const resistances = resistancesFromText(text);
  if (Object.keys(resistances).length) system.resistances = { ...(system.resistances ?? {}), ...resistances };

  // A starting kit: packed items (ten per sack it would weigh), carried as 1 stone
  if (type === 'kit') {
    const sacks = system.size?.unit === 'sacks' ? Number(system.size.value) || 1 : 1;
    system.starting_kit = true;
    system.packed_remaining_items = Math.round(10 * sacks);
    system.size = { value: 1, unit: 'stones' };
  }

  if (isRide) {
    // what it eats: grazing → grazer, necromancy → undead
    if (/\bgrazing\b/i.test(system.supply ?? '') && !system.features.includes('grazer')) system.features.push('grazer');
    if (/\bnecromancy\b/i.test(system.supply ?? '') && !system.features.includes('undead')) system.features.push('undead');
    if (system.level === undefined) warnings.push('noLevel');
    if (system.capacity === undefined) warnings.push('noCapacity');
    const all = `${name} ${text} ${words.join(', ')}`;
    if (type === 'vehicle' && /\b(?:golem|self-propelled|engines?|motors?|autogolem|propellers?|autopilot|drives itself)\b/i.test(all)) system.automatic = true;
    // what the ride is, as the transport features name it
    const said = [
      // (not "might be a golem", "golem versions also exist")
      ['golem', /^(?![\s\S]*\b(?:might|may) be an? golem|[\s\S]*golem versions)[\s\S]*\b(?:auto|bio-?)?golems?\b/i],
      ['solar', /\bsolar\b|\bphotosynthetic\b/i],
      ['sentient', /(?<!semi-)\bsentient\b/i],
      ['flying', /\b(?:flying|flies|gliding|glider|balloon|blimp|airship)\b/i],
      ['water', /\b(?:boats?|ships?|feluccas?|catamarans?|gondolas?|(?:water|sail)crafts?|rafts?|canoes?|watercraft|navettes?|swimming|aquatic)\b/i],
      ['all_terrain', /\ball[- ]terrain\b/i]
    ];
    for (const [feature, re] of said) if (re.test(all) && !system.features.includes(feature)) system.features.push(feature);
    // a cart or sled a steed pulls (one that moves on its own, pedalled or powered, is neither)
    const ownPower = system.automatic || /\b(?:[\w-]+-powered|powered by|propulsion|propelled|pedal(?:s|led)?|self-\w+ing)\b/i.test(all);
    if (type === 'vehicle' && !ownPower) {
      const pulled = /\b(?:sled|sledge|sleigh|skids?|toboggan)s?\b/i.test(all) ? 'sled' : /\b(?:carts?|wagons?|carriages?|coach|chariots?|buggy|trailers?)\b/i.test(all) ? 'cart' : '';
      if (pulled && !system.features.includes(pulled)) system.features.push(pulled);
    }
  }

  if (!system.size && !isRide) system.size = { value: 1, unit: 'stones' };
  if (!costText) warnings.push('noCost');

  const descriptionParts = [text];
  if (extra.length) descriptionParts.push(extra.join(', '));
  system.description = descriptionParts.filter(Boolean).map(p => `<p>${escapeHtml(flow(p))}</p>`).join('');
  data.name = cleanName(data.name);
  // kind: what it was read as (a gear row that heals is read as a consumable)
  return { documentName: 'Item', data, warnings: [...new Set(warnings)], summary: gearSummary(data), source: row, kind: type };
}

/** A duration with a plain number (formulas are left to the Referee). */
function numericDuration(duration) {
  return duration && /^\d+$/.test(String(duration.value)) ? { value: Number(duration.value), units: duration.units } : null;
}

/** The text a consumable's effect reads: its bonuses, not its healing ("restores 1d6 life"). */
function consumableEffectText(type, text) {
  return type === 'consumable' ? text.replace(/\b(?:restores?|regain|heals?)\b[^.,;]*[.,;]?/gi, '') : text;
}

/** A consumable's Use, by phrase: healing, temporary life, abilities, harm, cures, rest, overdose, duration. */
export function consumableUse(text) {
  const use = {};
  const life = text.match(/\b(?:restores?|regain|heals?)\s+(\d*d\d+\*?(?:\s*[+-]\s*\d+)?|\d+)\s+life\b/i);
  if (life) use.life = toFormula(life[1]);
  const temp = text.match(/\b(?:grants?|gain)\s+\+?(\d*d\d+|\d+)\s+(?:temporary\s+|bonus\s+)?life\b/i);
  if (temp && !life) use.temp_life = toFormula(temp[1]);
  const ability = text.match(/\b(?:restores?|regain)\b[^.]*?\b(\d+|\d*d\d+)\s+(physical|mental)?\s*(?:ability|stat)(?:\s+score)?\s+points?/i);
  if (ability) { use.ability = toFormula(ability[1]); if (ability[2]) use.ability_group = ability[2].toLowerCase(); }
  else if (/\brestores? (?:lost |missing )?mental (?:attributes|abilities|stats)\b/i.test(text)) { use.ability = '1'; use.ability_group = 'mental'; }
  // what it costs the user ("lose 1d3 life throwing up", "drains 1 life")
  const harm = text.match(/\b(?:lose|loses|drains?|costs?)\s+(\d*d\d+|\d+)\s+life\b/i);
  if (harm) use.harm = toFormula(harm[1]);
  // conditions it removes ("stops bleeding", "cures poison", "remedies against venom, …")
  const cures = new Set();
  const cureLists = [
    ...[...text.matchAll(/\b(?:cures?|removes?|stops?|ends?|purges?|neutrali[sz]es?|remed(?:y|ies) against|antidote (?:to|for)|against)\s+([^.;]+)/gi)].map(m => m[1]),
    // "Generic venom, toxin, … remedy."
    ...[...text.matchAll(/([^.;]+?)\s+(?:remed(?:y|ies)|antidotes?|cures?)\b(?!\s+(?:against|for|to))/gi)].map(m => m[1])
  ];
  for (const list of cureLists) {
    const m = [null, list];
    for (const part of m[1].split(/,|\band\b|\bor\b/)) {
      const id = statusFromText(part);
      if (id) cures.add(id);
    }
  }
  if (cures.size) use.cures = [...cures];
  if (/\b(?:like|counts as|as good as) a (?:short |long )?rest\b/i.test(text)) use.rest = true;
  // "Excessive consumption may cause petrification (easy save after 2nd can, medium after 3rd…)"
  const od = text.match(/\b(?:may cause|causes?|risks?)\s+([^(.]+?)\s*\((very easy|easy|medium|moderate|hard|very hard)\s+save after (\d+)(?:st|nd|rd|th)\b([^)]*)\)/i);
  if (od) {
    const status = statusFromText(od[1]);
    use.overdose = {
      ...(status ? { status } : {}),
      after: Number(od[3]) - 1,
      difficulty: { 'very easy': 'veryEasy', easy: 'easy', medium: '', moderate: '', hard: 'hard', 'very hard': 'veryHard' }[od[2].toLowerCase()],
      escalate: /\b(?:medium|hard|etc)\b/i.test(od[4])
    };
  }
  const duration = numericDuration(durationFromText(text));
  if (duration) use.duration = duration;
  // Who it is for ("Feeds a vampire", "used to instruct zombies and other post-mortals") and who never
  // ("not for constructs"): creature tags, singular
  const tags = [
    ...targetTags(text, /\b(?:feeds?|nourishes|only for|meant for|made for|for use by|used to (?:instruct|feed|heal|revive|nourish|train|calm|tame))\s+([^.;!?]+)/gi),
    // "Restores 2d8 Life to a machine"
    ...targetTags(text, /\b(?:restores?|heals?|repairs?)\s+(?:\d*d\d+|\d+)\s+life\s+to\s+([^.;!?]+)/gi)
  ].filter((tag, i, all) => all.indexOf(tag) === i);
  if (tags.length) use.tags = tags;
  const except = targetTags(text, /\bnot (?:for|meant for|safe for|to be used (?:on|by))\s+([^.;!?]+)/gi);
  if (except.length) use.except_tags = except;
  return use;
}

const NOT_A_TARGET = /^(?:few|several|many|days?|hours?|weeks?|months?|years?|minutes?|while|long|you|yourself|them|it|one|person|people|anyone|everyone|use|sale|free|life|now|later)$/i;

/** Creature tags a phrase names: "a vampire for a few days" → vampire; "zombies and other post-mortals" → zombie, post-mortal. */
function targetTags(text, re) {
  const tags = [];
  for (const m of String(text).matchAll(re)) {
    for (const part of m[1].split(/,|\band\b|\bor\b|&/i)) {
      const words = part.trim().toLowerCase().replace(/^(?:a|an|one|the|all|any|other|some)\s+/, '').replace(/^(?:other|some)\s+/, '').split(/\s+/);
      const word = words[0];
      if (!word || !/^[a-z-]+$/.test(word) || NOT_A_TARGET.test(word)) break;
      const tag = singular(word);
      if (tag && !tags.includes(tag)) tags.push(tag);
      // stop at the first part with more than a noun ("a vampire for a few days")
      if (words.length > 1) break;
    }
  }
  return tags;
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
  if (s.weapon?.melee?.enabled) bits.push(`${s.weapon.melee.label || 'melee'} ${s.weapon.melee.damage}`);
  if (s.armor?.value) bits.push(`armor +${s.armor.value}`);
  if (s.ward?.value) bits.push(`ward +${s.ward.value}`);
  if (s.replenish?.value) bits.push(`re ${s.replenish.value}`);
  if (s.level !== undefined) bits.push(`L${s.level}`);
  if (s.capacity !== undefined) bits.push(`cap ${s.capacity}`);
  if (s.use?.life) bits.push(`+${s.use.life} life`);
  if (s.use?.temp_life) bits.push(`+${s.use.temp_life} temp life`);
  if (s.use?.cures?.length) bits.push(`cures ${s.use.cures.join(', ')}`);
  if (s.use?.overdose) bits.push('overdose');
  if (s.boost) bits.push(`boost ${s.boost.extra ? `+${s.boost.extra}` : `x${s.boost.multiplier}`} for ${s.boost.cost} ${s.boost.resource}`);
  if (s.triggers?.length) bits.push(`${s.triggers.length} trigger${s.triggers.length > 1 ? 's' : ''}`);
  if (data.effects?.length) bits.push(data.effects[0].system.changes.map(c => `${c.key.replace(/^system\.(?:abilities\.)?/, '')} ${c.value}`).join(', '));
  if (s.size) bits.push(`${s.size.value} ${s.size.unit}`);
  if (s.cost !== undefined) bits.push(`€${s.cost}${s.cost_frequency ? `/${s.cost_frequency}` : ''}`);
  if (s.features?.length) bits.push(s.features.join(', '));
  return bits.join(' · ');
}

// What a ride is, by its words: machines and craft are vehicles, beasts and grown creatures mounts
const VEHICLE_WORDS = /\b(?:bikes?|bicycles?|cycles?|carts?|cars?|carriages?|wagons?|coach|boats?|ships?|vessels?|rafts?|(?:water|hover|air)?crafts?|canoes?|feluccas?|gondolas?|catamarans?|navettes?|balloons?|blimps?|airships?|kites?|gliders?|bus|buses|trains?|trams?|rail|rovers?|pods?|discs?|discus|palanquins?|sleds?|sledges?|rickshaws?|wheels?|propellers?|engines?|motors?|hulls?|sails?|vehicles?|autopilot|outboard|machines?)\b/gi;
const MOUNT_WORDS = /\b(?:beasts?|servantbeasts?|animals?|creatures?|steeds?|horses?|mules?|camels?|ox|oxen|mounts?|arthropods?|insects?|spiders?|arachnids?|crabs?|birds?|lizards?|equines?|felines?|canines?|symbiotes?|flesh|bred|breed|sentient|brain|legs|flippers|wings|saddle|humans?|laborers?|porters?|slaves?|hirelings?|professionals?|\w+beasts?)\b/gi;

/** "vehicle" or "mount" for a ride row: the name counts double; a tie is a vehicle. */
export function rideKind(name = '', text = '') {
  const count = (re, s) => new Set((String(s).match(re) ?? []).map(w => w.toLowerCase())).size;
  const machine = count(VEHICLE_WORDS, name) * 2 + count(VEHICLE_WORDS, text);
  const beast = count(MOUNT_WORDS, name) * 2 + count(MOUNT_WORDS, text);
  return beast > machine ? 'mount' : 'vehicle';
}

/** Parse pasted gear text: one item (single) or a table of them (multiple). */
export function parseGear(text, type, { multiple = true } = {}) {
  const { rows } = splitRows(text, { multiple });
  return rows.map(row => buildGear(row, type)).filter(r => r.data.name);
}

export { DICE_RE, findFormula };
