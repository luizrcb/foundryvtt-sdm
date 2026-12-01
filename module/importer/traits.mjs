/**
 * Traits (and burdens) → Item data. Book shapes:
 *  - numbered lists: "3. Exuberant. Each of your life points…" (the number may be on its own line);
 *  - unnumbered paragraphs: "Blessed State. When you spend a hero die…" (Pananthropy IN CHARACTER);
 *  - labelled lines: "Feline Telepathy: Cats can…", "» Bonuses: Always start with 9 Life.";
 *  - Our Golden Age status traits: "2 Baronial. Crafted to embody order…".
 */
import { escapeHtml, flow } from './normalize.mjs';
import { changesFromText, durationFromText, effectData } from './effects.mjs';

const SUB_LABELS = /^(?:Expert|Master|Overcharge|Benefit|Betterbuild|Note|Example|Burn|Also|Success|Failure|Limit)$/i;
const START = /^(?:\d{1,2}[.)]?\s+)?(?:-\s+)?(?<name>[\p{Lu}"'(][\p{L}\p{N}'’"() &\-]{0,44}?)(?<sep>[.:])\s+(?<rest>\S.*)$/u;
const NUMBER_ONLY = /^\d{1,2}[.)]?$/;

/** Does this line start a new trait? */
function traitStart(line) {
  const m = line.match(START);
  if (!m) return null;
  const name = m.groups.name.trim();
  if (SUB_LABELS.test(name) && !/^\d/.test(line)) return null;
  if (name.split(/\s+/).length > 6) return null;
  // a sentence that merely starts with a capital ("You call yourself…" has no early period)
  if (/^(?:You|Your|The|A|An|It|If|When|This|They|Each|Every|Once|Spend|Gain|Add)$/i.test(name.split(/\s+/)[0]) && m.groups.sep === '.') {
    if (name.split(/\s+/).length > 2) return null;
  }
  return { name, rest: m.groups.rest };
}

const RESOURCES = {
  life: { field: 'cost_life' },
  'hero die': { field: 'cost_hero_dice' },
  'hero dice': { field: 'cost_hero_dice' },
  strength: { ability: 'str' }, endurance: { ability: 'end' }, agility: { ability: 'agi' },
  charisma: { ability: 'cha' }, aura: { ability: 'aur' }, thought: { ability: 'tho' }
};
const AMOUNT_WORDS = { one: '1', a: '1', an: '1', two: '2', three: '3' };

/**
 * A trait's paid use ("spend 1 life to…", "Spend 1 charisma, hero die, or blood die to…"): one
 * resource only; a choice between resources is left to the Referee.
 */
function useFromText(text) {
  const m = text.match(/\b(?:spend|sacrifice|pay)\s+(\d*d\d+(?:[+-]\d+)?|\d+|one|a|an|two|three)\s+(life|hero di(?:e|ce)|strength|endurance|agility|charisma|aura|thought)(?:\s+points?)?\b(?<more>\s*(?:,|\bor\b))?/i);
  if (!m) return null;
  if (m.groups.more) return { choice: true };
  const amount = AMOUNT_WORDS[m[1].toLowerCase()] ?? m[1];
  const resource = RESOURCES[m[2].toLowerCase()];
  const use = { enabled: true, self: true };
  if (resource.field) use[resource.field] = amount;
  else { use.cost_ability = resource.ability; use.cost_ability_amount = amount; }
  const duration = durationFromText(text.slice(m.index));
  if (duration && /^\d+$/.test(String(duration.value))) use.duration = { value: Number(duration.value), units: duration.units };
  return use;
}

/** Once-per-something limits → a counter ("Used"), as the trait packs keep them. */
function counterFromText(text) {
  const per = text.match(/\bonce per (turn|round|day|session|scene|week)\b/i);
  const heroDie = /\bOnce\.\s*Recharge\b[^.]*\bhero die\b|\brecharge (?:it |\w+ )?with a hero die\b/i.test(text);
  if (!per && !heroDie) return null;
  const unit = per?.[1].toLowerCase() ?? '';
  return {
    label: 'Used',
    value: 0,
    max: 1,
    reset_value: 0,
    reset_on_combat_end: unit === 'turn' || unit === 'round' || unit === 'scene',
    reset_each: { turn: 'turn', round: 'round', day: 'day', session: 'session' }[unit] ?? '',
    hero_die: heroDie
  };
}

function buildTrait({ name, lines }, kind) {
  const text = flow(lines);
  const warnings = [];
  const system = { description: `<p>${escapeHtml(text)}</p>` };
  const data = kind === 'burden'
    ? { name, type: 'burden', system: { ...system, type: 'affliction' } }
    : { name, type: 'trait', system };
  const bits = [];
  const ladder = /\bExpert:\s*\+\d+/i.test(text);
  const { changes, notes } = changesFromText(text, { scaled: ladder && kind !== 'burden' });
  if (kind !== 'burden') {
    // a skill: "you are skilled at…" (when its bonus isn't already an effect) or an expert ladder
    if (ladder || (/\b(?:you are|you're|are)\s+skilled\b/i.test(text) && !changes.length)) {
      data.system.type = 'skill';
      data.system.skill = { rank: 1 };
      bits.push('skill +3');
    }
    const use = useFromText(text);
    if (use?.choice) warnings.push('hasUse');
    else if (use) { data.system.use = use; bits.push('use'); }
    const counter = counterFromText(text);
    if (counter) {
      data.system.counters = { used: counter };
      if (use && !use.choice) data.system.uses = { counter: 'used', mode: 'spent' };
      bits.push(counter.hero_die ? 'once, hero die' : `once per ${counter.reset_each || 'use'}`);
    }
  }
  if (changes.length) {
    data.effects = [effectData(name, changes)];
    bits.push(changes.map(c => `${c.key.replace(/^system\./, '')} ${c.type === 'override' ? '=' : '+'}${c.value}`).join(', '));
  }
  if (notes.length) warnings.push('bonusNeedsEffect');
  return { documentName: 'Item', data, warnings, summary: bits.join(' · ') };
}

/** Parse pasted trait text: one trait (single) or a list (multiple). kind: trait | burden. */
export function parseTraits(text, kind = 'trait', { multiple = true } = {}) {
  const lines = String(text).split('\n').map(l => l.trim()).filter(l => l && !NUMBER_ONLY.test(l) && !/^→/.test(l));
  if (!lines.length) return [];
  if (!multiple) {
    const first = traitStart(lines[0]);
    const name = first ? first.name : lines[0].replace(/^\d{1,2}[.)]?\s+/, '');
    const body = first ? [first.rest, ...lines.slice(1)] : lines.slice(1);
    return [buildTrait({ name, lines: body }, kind)];
  }
  const traits = [];
  let current = null;
  for (const line of lines) {
    const start = traitStart(line);
    // a new entry starts when the previous one ended a sentence (or there is none yet)
    const ended = !current || /[.!?)"]$/.test(current.lines.at(-1) ?? '.');
    if (start && ended) {
      current = { name: start.name.replace(/^-\s+/, ''), lines: [start.rest] };
      traits.push(current);
    } else if (current) current.lines.push(line);
  }
  return traits.map(t => buildTrait(t, kind));
}
