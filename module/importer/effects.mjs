/**
 * Book phrases → system mechanics, shared by the builders: Active Effect changes ("That's a +3
 * bonus to all saves", "+1 cha", "Gain 1 life per level"), conditions ("stuns", "poisons the
 * target"), durations ("for 1d6 rounds") and save difficulties ("(hard save)"). Grammar only: no
 * item names. Pure (no Foundry globals).
 */
import { ABILITY_KEYS, guessDamageType, toFormula } from './tokens.mjs';

const ABILITY = '(strength|endurance|agility|charisma|aura|thought|str|end|agi|cha|aur|tho)';
const NUMBER_WORDS = { a: 1, an: 1, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6 };
const num = s => NUMBER_WORDS[String(s).toLowerCase()] ?? Number(s);

// "to X" targets of a bonus → effect keys (the system's own, as the trait packs use them)
const TARGETS = [
  [/^(?:all\s+)?saves?(?: and \w+)?$/i, ['system.all_save_bonus']],
  [/^defen[cs]e and attacks?$|^attacks? and defen[cs]e$/i, ['system.defense_bonus', 'system.attack_bonus']],
  [/^(?:physical\s+)?defen[cs]e$/i, ['system.defense_bonus']],
  [/^mental defen[cs]e$/i, ['system.mental_defense_bonus']],
  [/^social defen[cs]e$/i, ['system.social_defense_bonus']],
  [/^(?:all\s+)?attacks?(?: rolls?)?$/i, ['system.attack_bonus']],
  [/^damage(?: rolls?)?$/i, ['system.damage_bonus']],
  [/^reaction(?: rolls?)?$/i, ['system.reaction_bonus']],
  [/^ward$/i, ['system.ward_bonus']],
  [/^armou?r$/i, ['system.armor_bonus']],
  [/^morale(?: rolls?| tests?)?$/i, ['system.morale']],
  [new RegExp(`^${ABILITY}\\s+(?:rolls?|tests?|checks?)$`, 'i'), m => [`system.abilities.${ABILITY_KEYS[m[1].toLowerCase()]}.roll_bonus`]],
  [new RegExp(`^${ABILITY}\\s+saves?$`, 'i'), m => [`system.abilities.${ABILITY_KEYS[m[1].toLowerCase()]}.save_bonus`]],
  [new RegExp(`^${ABILITY}$`, 'i'), m => [`system.abilities.${ABILITY_KEYS[m[1].toLowerCase()]}.bonus`]]
];
// a bonus that only applies sometimes stays in the description (the Referee applies it)
const CONDITIONAL = /\b(?:when|while|against|vs\.?|versus|if|unless|during|next to|near|in the|on the|for the|after|before|with)\b/i;

function keysFor(target) {
  const t = target.trim().replace(/^(?:your|all your)\s+/i, '');
  for (const [re, keys] of TARGETS) {
    const m = t.match(re);
    if (m) return typeof keys === 'function' ? keys(m) : keys;
  }
  return null;
}

/**
 * Effect changes from a text. scaled: the trait has an expert ladder ("Expert: +6; master: +9"),
 * so a "+3" becomes "3*@item.skill.rank". Returns { changes, notes } (notes: phrases left alone).
 */
export function changesFromText(text = '', { scaled = false } = {}) {
  const changes = [];
  const notes = [];
  const s = String(text);
  const add = (key, value, type = 'add') => {
    if (!changes.some(c => c.key === key)) changes.push({ key, type, value, phase: 'initial' });
  };
  const bonusValue = n => (scaled ? `${n}*@item.skill.rank` : n);

  // "That's a +3 bonus to all saves." / "That's +2 to reaction rolls." / "+3 bonus to defense and attack"
  for (const m of s.matchAll(/(?:That's\s+(?:a\s+)?)?\+(\d+)\s+(?:bonus\s+)?to\s+([^.;:]+?)(?=[.;:]|\s+Expert\b|$)/gi)) {
    const target = m[2].trim();
    if (CONDITIONAL.test(target)) { notes.push(m[0].trim()); continue; }
    const keys = keysFor(target);
    if (!keys) { notes.push(m[0].trim()); continue; }
    for (const key of keys) add(key, bonusValue(Number(m[1])));
  }
  // "gain a +3 armor bonus", "+1 ward"
  for (const m of s.matchAll(/\b(?:gain|grants?|has)\s+(?:a\s+)?\+(\d+)\s+(armou?r|ward|defen[cs]e|attack|damage)(?:\s+bonus)?\b(?![^.]*\b(?:when|while|against|if|next to)\b)/gi)) {
    const keys = keysFor(m[2]);
    if (keys) for (const key of keys) add(key, bonusValue(Number(m[1])));
  }
  // "Gain 1 endurance", "increase your Strength by 1", "Grants cha +2", "(+1 cha)", "+1 aura"
  const ability = (word, value) => add(`system.abilities.${ABILITY_KEYS[word.toLowerCase()]}.bonus`, value);
  for (const m of s.matchAll(new RegExp(`\\b(?:gain|grants?)\\s+(\\d+|a|an|one)\\s+${ABILITY}\\b(?!\\s+(?:damage|point|test|roll|save))`, 'gi'))) ability(m[2], num(m[1]));
  for (const m of s.matchAll(new RegExp(`\\b(?:increases?|raises?)\\s+(?:the\\s+\\w+'s\\s+|your\\s+|its\\s+)?${ABILITY}\\s+by\\s+(\\d+)`, 'gi'))) ability(m[1], Number(m[2]));
  for (const m of s.matchAll(new RegExp(`\\b${ABILITY}\\s*([+-]\\d+)\\b`, 'gi'))) ability(m[1], Number(m[2]));
  for (const m of s.matchAll(new RegExp(`(?:^|[\\s(])([+-]\\d+)\\s+${ABILITY}\\b(?!\\s+(?:damage|point|test|roll|save))`, 'gi'))) ability(m[2], Number(m[1]));
  // "reduces initiative and thought by 1", "lowers your strength by 2": a penalty
  for (const m of s.matchAll(/\b(?:reduces?|lowers?|decreases?)\s+(?:your\s+|its\s+|the\s+)?([a-z ,]+?)\s+by\s+(\d+)\b/gi)) {
    for (const word of m[1].split(/,|\band\b/)) {
      const key = ABILITY_KEYS[word.trim().toLowerCase()];
      if (key) ability(word.trim(), -Number(m[2]));
    }
  }
  // "Gain 1 life per level", "gain 2 extra life per level", "grants +3 life"
  const perLevel = s.match(/\b(?:gain|gains)\s+(\d+)\s+(?:extra\s+|more\s+)?life\s+per\s+level\b/i);
  if (perLevel) add('system.life.bonus', `${perLevel[1]}*@level`);
  else {
    const life = s.match(/\b(?:grants?|gain)\s+\+(\d+)\s+life\b/i);
    if (life) add('system.life.bonus', Number(life[1]));
  }
  // "+1 to all saves" written as "gain +1 to all saves" is covered above; "Gain +1 ward"
  // "advantage when you roll endurance", "advantage on agility tests"
  const adv = s.match(new RegExp(`\\badvantage (?:when you roll|on|to)\\s+(?:all\\s+)?${ABILITY}\\b`, 'i'));
  if (adv) add(`system.abilities.${ABILITY_KEYS[adv[1].toLowerCase()]}.roll_mode`, 'advantage', 'override');
  // "a number of <things> equal to your level for free, ignoring inventory"
  const slots = s.match(/\ba number of ([\w\s]+?) equal to your level\b[^.]*\b(?:for free|ignoring inventory)/i);
  if (slots) {
    const what = slots[1].toLowerCase();
    const key = /weapon/.test(what) ? 'system.weapon_item_slots_bonus'
      : /power|spell/.test(what) ? 'system.power_slots_bonus'
      : /pet|sidekick|friend/.test(what) ? 'system.pet_slots_bonus'
      : /small|object|soap/.test(what) ? 'system.small_item_slots_bonus'
      : '';
    if (key) add(key, '@level');
    else notes.push(slots[0]);
  }
  // "ignore a burden" (drinks, drugs) → one burden less
  if (/\bignore (?:a|one|1) (?:physical |mental )?burden\b/i.test(s)) add('system.burden_penalty_bonus', -1);
  return { changes, notes };
}

/** An Active Effect for the changes (transferred to the bearer: passive while carried/readied). */
export function effectData(name, changes, { transfer = true, duration = null } = {}) {
  const effect = { name, type: 'base', system: { changes }, transfer, disabled: false };
  if (duration?.value) effect.duration = { value: duration.value, units: duration.units };
  return effect;
}

// Condition words → status ids (CONFIG.statusEffects of the system)
const STATUS_WORDS = [
  [/\bstun(?:s|ned|ning)?\b|\bloses? (?:an |1 |one )?action\b|\blose (?:their|its) (?:next )?turn\b/i, 'stun'],
  [/\bparaly[sz]/i, 'paralysis'],
  [/\bpetrif/i, 'petrified'],
  [/\b(?:puts? (?:it|them|the target)? ?to sleep|asleep|sleep(?:s|ing)?|slumber)\b/i, 'sleep'],
  [/\bunconscious\b|\bknock(?:s|ed)? out\b/i, 'unconscious'],
  [/\bblind(?:s|ed|ing|ness)?\b/i, 'blind'],
  [/\bdeaf(?:en|ens|ened)?\b/i, 'deaf'],
  [/\bnause/i, 'nauseated'],
  [/\bconfus/i, 'confused'],
  [/\bmad(?:ness)?\b|\bmind breaks\b/i, 'mad'],
  [/\b(?:fear|frighten|terrif)/i, 'fear'],
  [/\bpoison|\bvenom|\btoxin|\binfect/i, 'poison'],
  [/\bbleed/i, 'bleeding'],
  [/\b(?:burn(?:s|ing)?|aflame|alight|on fire|ignit)/i, 'burning'],
  [/\bcorro(?:de|sion|sive)/i, 'corrode'],
  [/\bprone\b|\bknock(?:s|ed)? (?:it |them |the target )?down\b|\btrip(?:s|ped)?\b/i, 'prone'],
  [/\bslow(?:s|ed)\b/i, 'slowed'],
  [/\bweaken/i, 'weakened'],
  [/\b(?:entangl|immobili[sz]|restrain|grab(?:s|bed)?|wraps? around|pinned)/i, 'restrain']
];

/**
 * Conditions a worn or carried item keeps off its bearer: "immune to fear", "Protects from all skin
 * infections and most contact poisons", "can't be stunned", "filters … toxins", "fearless" → status
 * ids. A bonus against them ("bonus vs charms") is not an immunity.
 */
export function immunitiesFromText(text = '') {
  const found = new Set();
  for (const sentence of String(text).split(/(?<=[.!?])\s+/)) {
    if (/\bbonus\b|\badvantage\b/i.test(sentence)) continue;
    const lists = [
      ...[...sentence.matchAll(/\b(?:immune to|immunity (?:to|from)|protects? (?:you |the wearer |its wearer )?(?:from|against)|proof (?:vs\.?|against)|prevents?|wards? off|filters?(?: out)?|stops?|can'?t be|cannot be)\s+([^.;!?]+)/gi)].map(m => m[1]),
      ...[...sentence.matchAll(/\b([a-z]+)\s+immun(?:ity|e)\b/gi)].map(m => m[1])
    ];
    if (/\bfearless\b/i.test(sentence)) found.add('fear');
    for (const list of lists) {
      for (const part of list.split(/,|\band\b|\bor\b|&/i)) {
        const id = statusFromText(part);
        if (id) found.add(id);
      }
    }
  }
  return [...found];
}

/** The condition a phrase names (blank: none). */
export function statusFromText(text = '') {
  for (const [re, id] of STATUS_WORDS) if (re.test(text)) return id;
  return '';
}

/** "(hard save)", "(save)", "save or…" → { save, difficulty } (difficulty: '' standard). */
export function saveFromText(text = '') {
  const m = String(text).match(/\(?\b(very easy|easy|hard|very hard)\s+save\b|\(save\)|\bsave or\b|\bsaves? to (?:avoid|resist|negate|break)/i);
  if (!m) return { save: false, difficulty: '' };
  const word = (m[1] ?? '').toLowerCase();
  const difficulty = { 'very easy': 'veryEasy', easy: 'easy', hard: 'hard', 'very hard': 'veryHard' }[word] ?? '';
  return { save: true, difficulty };
}

/** "for 1 round", "for an hour", "for 1d6 rounds", "lasts a week" → { value, units } (value may be a formula). */
export function durationFromText(text = '') {
  const m = String(text).match(/\b(?:for|lasts?|during)\s+(?:(\d*d\d+|\d+|a|an|one|two|three|several)\s+)?(round|minute|hour|day|week)s?\b/i);
  if (!m) return null;
  let value = m[1] ?? '1';
  if (/^\d*d\d+$/i.test(value)) value = toFormula(value);
  else value = /several/i.test(value) ? 3 : num(value);
  return { value, units: `${m[2].toLowerCase()}s` };
}

// "take half damage from coherent light (lasers) and fire attacks", "immune to radiation and poison"
const RESISTANCE_PHRASES = [
  ['half', /\bhalf\s+damage\s+from\s+([^.;]+)/i],
  ['minimum', /\bminimum\s+damage\s+from\s+([^.;]+)/i],
  ['double', /\bdouble\s+damage\s+from\s+([^.;]+)/i],
  ['immune', /\b(?:immune|immunity)\s+(?:to|from)\s+([^.;]+)/i],
  // "grants electrical immunity", "fire immune"
  ['immune', /\b((?:[a-z]+\s+){1,2})(?:immunity|immune)\b/i],
  // "Resist energy attacks!", "resists fire": half damage
  ['half', /\bresists?\s+([^.;!]+)/i],
  // "provides resistance against radiant damage"
  ['half', /\bresistance (?:against|to)\s+([^.;!]+)/i]
];

/** The damage types (or groups) a phrase lists: "coherent light (lasers) and fire attacks" → radiant, fire. */
function damageTypesIn(list = '') {
  const types = [];
  for (const part of String(list).split(/,|\band\b|&|\+/i)) {
    const chunk = part.trim();
    if (!chunk) continue;
    const group = chunk.match(/\b(physical|energy)\b/i)?.[1]?.toLowerCase();
    const type = group ?? guessDamageType(chunk);
    if (type && !types.includes(type)) types.push(type);
  }
  return types;
}

/** What an item resists, by phrase → { half: ['fire', 'radiant'], immune: ['poison'] } (the system's field). */
export function resistancesFromText(text = '') {
  const s = String(text);
  const out = {};
  for (const [mode, re] of RESISTANCE_PHRASES) {
    for (const m of s.matchAll(new RegExp(re.source, 'gi'))) {
      const types = damageTypesIn(m[1]);
      if (!types.length) continue;
      out[mode] = [...new Set([...(out[mode] ?? []), ...types])];
    }
  }
  return out;
}
