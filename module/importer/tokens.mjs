/**
 * Book notation → system values: dice, money, sizes, ranges, features, damage types, speeds and the
 * creature level table. Pure functions (no Foundry globals).
 */
import { PT_FEATURES } from './pt-features.mjs';

/** One die expression as written in the books (1d6, 2d6*, 1d20+1d6+12, 1d6 x4). */
export const DICE_RE = /\b\d*d\d+\*?(?:\s*[+-]\s*(?:\d*d\d+\*?|\d+)(?![\d]*\s*(?:st|sp|sk)\b))*(?:\s*x\s*\d+)?/iu;

/**
 * A book formula as a Foundry formula. Multipliers first ("1d6 x4" → "1d6*4", "x2"), then the
 * exploding mark ("1d6*" → "1d6x"), so one never reads as the other.
 */
export function toFormula(expr = '') {
  let s = String(expr).trim();
  if (!s) return '';
  s = s.replace(/\s+x\s*(\d+)/giu, '*$1').replace(/(\d)\s*x\s*(\d*d\d+)/giu, '$1*$2');
  s = s.replace(/(\d*d\d+)\*(?=$|[\s+\-)*/])/giu, '$1x');
  s = s.replace(/\s+/g, '');
  // "d6" alone → "1d6"
  s = s.replace(/(^|[^\d])d(\d+)/g, '$11d$2');
  return s;
}

/** First die expression in a text, as a Foundry formula (blank: none). */
export function findFormula(text = '') {
  const m = String(text).match(DICE_RE);
  return m ? toFormula(m[0]) : '';
}

/** Money: "€1,500", "€1.5k", "€11k", "€7/week", "(€249.95)", "11.2₧ (€60)", "NA (€200)", "+20€". */
export function parseCost(text = '') {
  const s = String(text);
  if (/^\s*"?free"?\s*$/i.test(s)) return { value: 0, frequency: '', note: '' };
  const euro = s.match(/€\s?(\d{1,3}(?:,\d{3})+|\d+(?:\.\d+)?)(k)?(?:\s*(?:\/|per)\s*(week|wk|day|dose|sack|cap|month))?/iu)
    ?? s.match(/(\d+(?:\.\d+)?)\s*€/u);
  if (!euro) return null;
  let value = Number(String(euro[1]).replace(/,/g, ''));
  if (euro[2]) value *= 1000;
  const per = (euro[3] ?? '').toLowerCase();
  const frequency = per.startsWith('w') ? 'week' : per === 'day' ? 'day' : '';
  const note = per && !frequency ? per : '';
  return { value: whole(value), frequency, note };
}

/** A string that is only a price (a table's cost cell). */
export const COST_CELL_RE = /^(?:\(?€\s?[\d.,]+k?(?:\s*\/\s*\w+)?\)?|—|-|[\d.,]+k?\s*(?:₧|m?albs|mlbs)(?:\s*\(€(?:[\d.,]+k?|NA)\))?|NA\s*\(€[\d.,]+k?\))$/iu;

const SIZE_UNITS = { sk: 'sacks', sack: 'sacks', sacks: 'sacks', st: 'stones', stone: 'stones', stones: 'stones', sp: 'soaps', soap: 'soaps', soaps: 'soaps' };

/** The system has no decimals: a broken number rounds up ("€19.95" → 20, "0.5 st" → 1). */
export const whole = value => (Number.isFinite(Number(value)) ? Math.ceil(Number(value)) : value);

/** Size: "1 st", "5 sp", "0.5 st", "2 sacks", "Stone", "5 soaps". */
export function parseSize(text = '') {
  const s = String(text).trim();
  let m = s.match(/(?:^|[\s,(])(\d+(?:\.\d+)?)\s*(sk|st|sp|sacks?|stones?|soaps?)\b\.?/iu);
  if (m) return { value: whole(m[1]), unit: SIZE_UNITS[m[2].toLowerCase()] };
  m = s.match(/^(sack|stone|soap)$/iu);
  if (m) return { value: 1, unit: SIZE_UNITS[m[1].toLowerCase()] };
  return null;
}
export const SIZE_CELL_RE = /^(?:\d+(?:\.\d+)?\s*(?:sk|st|sp|sacks?|stones?|soaps?)\.?|sack|stone|soap)$/iu;

/** Range words of all the books → close / short / medium / long. */
export function parseRange(text = '') {
  const s = String(text).toLowerCase().trim();
  if (/^(?:close|adjacent|here|melee)$/.test(s)) return 'close';
  if (/^(?:short|near|there|v\.?\s*short)$/.test(s)) return 'short';
  if (/^(?:med(?:ium)?|far|over there)$/.test(s)) return 'medium';
  if (/^(?:long|distant|off-stage|extreme)$/.test(s)) return 'long';
  return '';
}

// Book words → system feature keys (CONFIG.SDM.features). Unknown words are left out (they stay in
// the description).
const FEATURE_ALIASES = {
  'armor piercing': 'armor_piercing', 'armor-piercing': 'armor_piercing', 'armor-cracking': 'armor_piercing',
  atrophy: 'atrophy', attune: 'attune', backfiring: 'backfiring', blinding: 'blinding', burdening: 'burdening',
  cavalry: 'cavalry', mounted: 'cavalry', confusing: 'confusing', burst: 'burst', clumsy: 'clumsy',
  concealed: 'concealed', conceal: 'concealed', corrupting: 'corrupting', deathly: 'deathly',
  entangling: 'entangling', fantascience: 'fantascience', fantasci: 'fantascience', fearsome: 'fearsome',
  frag: 'frag', 'hands-free': 'hands_free', 'hands free': 'hands_free', heat: 'heat', 'high heat': 'heat',
  intravenous: 'intravenous', mad: 'mad', mercy: 'mercy', necrotic: 'necrotic', oldtech: 'oldtech',
  petrifying: 'petrifying', psychic: 'psychic', radiant: 'radiant', reach: 'reach', slow: 'slow',
  slumber: 'slumber', subdual: 'subdual', '2h': 'two_handed', 'two-handed': 'two_handed', 'two handed': 'two_handed',
  versatile: 'versatile', vital: 'vital',
  bulky: 'bulky', cumbersome: 'bulky', large: 'large', bulletproof: 'bulletproof', burn: 'burn', living: 'living',
  lucent: 'lucent', mirror: 'mirror', powered: 'powered', sunder: 'sunder', interfacing: 'interfacing',
  spiked: 'spiked', stylish: 'stylish', armor: 'armor', ward: 'ward', weapon: 'weapon',
  antimagic: 'antimagic', auto: 'auto', booster: 'booster', cramping: 'cramping', deathlike: 'deathlike',
  emplaced: 'emplaced', heretical: 'heretical', jade: 'jade', 'spell eater': 'spell_eater', scary: 'scary',
  stealthy: 'stealthy', undreaming: 'undreaming', vessel: 'vessel', watchful: 'watchful',
  album: 'album', consumable: 'consumable', cool: 'cool', corpsefed: 'corpsefed', camo: 'camolion',
  'camo lion': 'camolion', enviro: 'environmental', environmental: 'environmental', flare: 'flare',
  glowing: 'glowing', glow: 'glowing', hot: 'hot', 'semi-sentient': 'semi_sentient', 'semi sentient': 'semi_sentient',
  resistant: 'resistant', restricted: 'restricted', rare: 'restricted', 'very rare': 'restricted', illegal: 'restricted',
  throwing: 'throwing', thrown: 'throwing', implant: 'implant', loud: 'loud', 'very loud': 'loud', pocket: 'pocket',
  silent: 'silent', vorpal: 'vorpal', 'limited land': 'limited_land', shapebound: 'shapebound',
  // rides
  'all terrain': 'all_terrain', 'all-terrain': 'all_terrain', cart: 'cart', coalem: 'coalem', combat: 'combat',
  sled: 'sled', flying: 'flying', fuel: 'fuel', golem: 'golem', grazer: 'grazer', grazing: 'grazer',
  sentient: 'sentient', solar: 'solar', undead: 'undead', underwater: 'underwater', void: 'void', water: 'water',
  atom: 'atom', dark: 'dark', pneumavore: 'pneumavore'
};

/** Feature words in a comma list (or a stats tail) → feature keys, plus values some carry. */
export function parseFeatures(text = '') {
  const features = new Set();
  const values = {};
  const unknown = [];
  for (let raw of String(text).split(/\s*[,;]\s*/)) {
    let word = raw.trim().replace(/\.$/, '').toLowerCase();
    if (!word) continue;
    let m;
    if ((m = word.match(/^(?:re|reload)\s+(\d+)$/))) { features.add('replenish'); values.replenish = Number(m[1]); continue; }
    if ((m = word.match(/^powered\s+(\d+)$/))) { features.add('powered'); values.charges = Number(m[1]); continue; }
    if ((m = word.match(/^flare\s+(\d+)$/))) { features.add('flare'); values.flare = Number(m[1]); continue; }
    if ((m = word.match(/^pocket\s+(\d+)$/))) { features.add('pocket'); values.pocket = Number(m[1]); continue; }
    if ((m = word.match(/^area\s+([sml])$/))) { features.add('area'); values.area = { s: 'small', m: 'medium', l: 'large' }[m[1]]; continue; }
    if ((m = word.match(/^(small|medium|large)\s+(?:radius|area)$/))) { features.add('area'); values.area = m[1].toLowerCase(); continue; }
    if (/^single use$/.test(word)) { features.add('consumable'); continue; }
    // The books' attack-ability column ("str or agi"): the attack dialog picks it per actor, not the item
    if (/^str or agi$|^strength or agility$/.test(word)) continue;
    if (/^ignores (?:damage )?resist/.test(word)) { values.ignores = 'resistances'; continue; }
    if (/^stores? up to/.test(word)) { unknown.push(raw.trim()); continue; }
    word = word.replace(/^(?:usually |optional )/, '');
    const bare = word.replace(/\s*\(.*\)$/, '');
    const key = FEATURE_ALIASES[word] ?? FEATURE_ALIASES[bare] ?? PT_FEATURES[word] ?? PT_FEATURES[bare];
    if (key) features.add(key);
    else unknown.push(raw.trim());
  }
  return { features: [...features], values, unknown };
}

/**
 * The damage type a text suggests (system keys): laser, radiation and strong light are radiant;
 * holy is psychic; heat and flame are fire.
 */
export function guessDamageType(text = '') {
  const s = ` ${String(text).toLowerCase()} `;
  if (/\b(?:radiant|laser|radiation|rad\b|ray gun|blinding ray|coherent light|starlight|solar)\b/.test(s)) return 'radiant';
  if (/\b(?:necrotic|unholy|rot\b|decay)/.test(s)) return 'necrotic';
  if (/\b(?:psychic|mental|mind|holy|psionic|thought damage)\b/.test(s)) return 'psychic';
  if (/\b(?:fire|flame|heat|burn(?:ing)?|incendiar|plasma)\b/.test(s)) return 'fire';
  if (/\b(?:sonic|sound|thunder|loud)\b/.test(s)) return 'sonic';
  if (/\b(?:electric(?:al|ity)?|lightning|shock)\b/.test(s)) return 'electric';
  if (/\b(?:acid|caustic|corrod)/.test(s)) return 'acid';
  if (/\b(?:cold|frost|ice|freez)/.test(s)) return 'cold';
  if (/\b(?:poison|toxin|venom)/.test(s)) return 'poison';
  if (/\b(?:forcefield|force field|stuckforce|force)\b/.test(s)) return 'stuckforce';
  if (/\b(?:blunt|crushing|bludgeoning)\b/.test(s)) return 'blunt';
  if (/\b(?:slashing|cutting)\b/.test(s)) return 'slashing';
  if (/\b(?:piercing|puncture)\b/.test(s)) return 'piercing';
  return '';
}

/** Physical damage type from the weapon's name (blade, club, spear…). */
export function guessWeaponPhysical(name = '') {
  const s = String(name).toLowerCase();
  if (/(?:sword|sabre|saber|axe|blade|knife|dagger|machete|shiv|scimitar|claw|whip|flenser|siphon)/.test(s)) return 'slashing';
  if (/(?:spear|lance|bow|bolt|crossbow|needle|pike|arrow|rifle|pistol|gun|bolter|tooth|smg|carbine|musket|bayonet|spike)/.test(s)) return 'piercing';
  if (/(?:club|mace|hammer|stick|rod|staff|pole|truncheon|baton|rock|stone|flail|cane|fist)/.test(s)) return 'blunt';
  return '';
}

/** Ride speeds → system steps (-3 very very slow … 2 very fast). */
export function parseSpeed(text = '') {
  const s = String(text).toLowerCase().replace(/\./g, '').trim();
  if (/^v(?:ery)?\s*v(?:ery)?\s*slow$/.test(s)) return -3;
  if (/^v(?:ery)?\s*slow$/.test(s)) return -2;
  if (/^slow$/.test(s)) return -1;
  if (/^(?:norm(?:al)?|standard)$/.test(s)) return 0;
  if (/^fast$/.test(s)) return 1;
  if (/^v(?:ery)?\s*fast$/.test(s)) return 2;
  return null;
}

/** Ability names and abbreviations → system keys. */
export const ABILITY_KEYS = {
  str: 'str', strength: 'str', end: 'end', endurance: 'end', agi: 'agi', agility: 'agi',
  cha: 'cha', charisma: 'cha', aur: 'aur', aura: 'aur', tho: 'tho', thought: 'tho'
};

/**
 * Creature level table (UVG 2E p202, Vastlands "Generic Synthesized Creature"): stats for a
 * creature known only by its level.
 */
export const LEVEL_TABLE = [
  { life: 4, morale: 3, defense: 10, bonus: 2, damage: '1d4' },
  { life: 8, morale: 4, defense: 11, bonus: 3, damage: '1d6' },
  { life: 12, morale: 5, defense: 12, bonus: 4, damage: '1d8' },
  { life: 16, morale: 6, defense: 12, bonus: 5, damage: '1d10' },
  { life: 22, morale: 6, defense: 13, bonus: 6, damage: '1d12' },
  { life: 29, morale: 7, defense: 13, bonus: 7, damage: '1d8+5' },
  { life: 38, morale: 7, defense: 14, bonus: 8, damage: '1d10+6' },
  { life: 52, morale: 8, defense: 14, bonus: 9, damage: '1d12+7' },
  { life: 68, morale: 8, defense: 15, bonus: 10, damage: '2d8+8' },
  { life: 90, morale: 8, defense: 15, bonus: 11, damage: '1d20+11' },
  { life: 120, morale: 9, defense: 16, bonus: 12, damage: '1d20+1d6+12' },
  { life: 155, morale: 9, defense: 16, bonus: 13, damage: '1d20+1d8+13' },
  { life: 195, morale: 9, defense: 17, bonus: 14, damage: '1d20+1d10+14' },
  { life: 240, morale: 10, defense: 17, bonus: 15, damage: '1d20+1d12+15' },
  { life: 300, morale: 10, defense: 18, bonus: 16, damage: '2d20+16' },
  { life: 375, morale: 10, defense: 18, bonus: 17, damage: '2d20+1d8+17' },
  { life: 500, morale: 10, defense: 19, bonus: 18, damage: '2d20+1d12+18' },
  { life: 666, morale: 11, defense: 20, bonus: 19, damage: '3d20+20' }
];

/** Level-table stats (levels above 17 use the last row). */
export function statsForLevel(level = 1) {
  const l = Math.max(0, Math.min(LEVEL_TABLE.length - 1, Math.trunc(Number(level) || 0)));
  return { ...LEVEL_TABLE[l] };
}

/** "Title Case" check for short name lines. */
export function isNameLike(line = '') {
  const s = String(line).trim();
  if (!s || s.length > 48) return false;
  if (/[.:;!?]$/.test(s) && !/\.\.\.$/.test(s)) return false;
  const words = s.split(/\s+/);
  if (words.length > 6) return false;
  return /^[\p{Lu}\d"'(]/u.test(s);
}
