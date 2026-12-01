/**
 * Roll triggers from gear descriptions, by phrase: "Stuns on natural 13", "Decapitate on natural
 * 20", "Max dmg: give target's soul one command", "Minimum damage: …", "stuns on matching damage
 * dice", "if any die rolls a natural 6", "Spend 1 life to stun (save)". The shape follows the
 * system's triggers (data/triggers-field.mjs). Pure (no Foundry globals).
 */
import { durationFromText, saveFromText, statusFromText } from './effects.mjs';

const ABILITY_RESOURCE = { life: 'life', strength: 'str', endurance: 'end', agility: 'agi', charisma: 'cha', aura: 'aur', thought: 'tho', 'hero die': 'hero_die' };

/** Sentences of a description (keeps "B.I.L.I." and "1d6+1" together). */
function sentences(text) {
  return String(text).split(/(?<=[.!?])\s+(?=["'(\p{Lu}\d])/u).map(s => s.trim()).filter(Boolean);
}

/** Status, its save and duration from a trigger's phrase. */
function withStatus(trigger, phrase) {
  const status = statusFromText(phrase);
  if (!status) return trigger;
  trigger.status = status;
  const { save, difficulty } = saveFromText(phrase);
  if (save) {
    trigger.status_save = true;
    if (difficulty) trigger.status_save_difficulty = difficulty;
  }
  const duration = durationFromText(phrase);
  if (duration) {
    trigger.status_duration = String(duration.value);
    trigger.status_duration_units = duration.units;
  }
  return trigger;
}

/**
 * Triggers in a gear description. attack: which attacks they watch ('melee', 'ranged', 'oldtech',
 * 'fantascience'; the weapon's own kind).
 */
export function triggersFromText(text = '', { attack = '' } = {}) {
  const triggers = [];
  for (const sentence of sentences(text)) {
    let m;
    const text = sentence.replace(/\s+/g, ' ').replace(/\.$/, '');
    // "Max dmg: …" / "Maximum damage: …" / "Minimum damage: …"
    if ((m = text.match(/^(max(?:imum)?|min(?:imum)?)\.?\s+(?:dmg|damage)\s*:\s*(.+)$/i))) {
      triggers.push(withStatus({ roll: 'damage', condition: /^max/i.test(m[1]) ? 'max' : 'min', value: '0', text: capital(m[2]) }, m[2]));
      continue;
    }
    // "… on 16–20" (a range of a d20): from that number up
    if ((m = text.match(/\bon (\d{1,2})\s*[–—-]\s*(\d{1,2})\b/)) && statusFromText(text)) {
      const rest = text.replace(m[0], '').replace(/^[,\s]+|[,.\s]+$/g, '').replace(/\s{2,}/g, ' ');
      triggers.push(withStatus({ roll: 'attack', condition: 'naturalAtLeast', value: m[1], attack, text: capital(rest || text) }, rest));
      continue;
    }
    // "… on (a) natural 13", "On a natural 7, they…", "natural 17+", "natural 18 or higher"
    if ((m = text.match(/\bon (?:a |any )?natural (\d{1,2})(\+| or (?:higher|more|better))?/i))) {
      const rest = text.replace(m[0], '').replace(/\s+([.,;])/g, '$1').replace(/^[,\s]+|[,.\s]+$/g, '').replace(/\s{2,}/g, ' ');
      triggers.push(withStatus({ roll: 'attack', condition: m[2] ? 'naturalAtLeast' : 'natural', value: m[1], attack, text: capital(rest || text) }, rest));
      continue;
    }
    // "… on matching damage dice"
    if (/\bmatching (?:damage )?dice\b/i.test(text)) {
      const rest = text.replace(/\s*on matching (?:damage )?dice/i, '');
      triggers.push(withStatus({ roll: 'damage', condition: 'matching', value: '0', text: capital(rest) }, rest));
      continue;
    }
    // "… if any die rolls a natural 6" / "Damage roll 13: …"
    if ((m = text.match(/\bif any (?:damage )?die rolls? (?:a )?(?:natural )?(\d+)/i))) {
      const rest = text.replace(m[0], '').trim();
      triggers.push(withStatus({ roll: 'damage', condition: 'die', value: m[1], text: capital(rest) }, rest));
      continue;
    }
    if ((m = text.match(/^damage roll (\d+)\s*:\s*(.+)$/i))) {
      triggers.push(withStatus({ roll: 'damage', condition: 'total', value: m[1], text: capital(m[2]) }, m[2]));
      continue;
    }
    // "Save or confused for 1d4 rounds", "The target saves or is knocked prone": on a hit
    if (/\bsaves? or\b/i.test(text) && !/^spend\b/i.test(text) && statusFromText(text.replace(/^.*?\bsaves? or\b/i, ''))) {
      const after = text.replace(/^.*?\bsaves? or\b/i, '');
      const trigger = withStatus({ roll: 'attack', condition: 'success', attack, text: capital(text) }, after);
      trigger.status_save = true;
      const { difficulty } = saveFromText(text);
      if (difficulty) trigger.status_save_difficulty = difficulty;
      triggers.push(trigger);
      continue;
    }
    // "Spend 1 life to stun (save)" (a damage boost is not a trigger: see boostFromText)
    if (boostFromText(text)) continue;
    if ((m = text.match(/^spend (\d+|one|a|an) (life|strength|endurance|agility|charisma|aura|thought|hero die)\b\s+to\s+(.+)$/i))) {
      const cost = /^\d+$/.test(m[1]) ? m[1] : '1';
      triggers.push(withStatus({ roll: 'attack', condition: 'success', attack, text: capital(text), cost_resource: ABILITY_RESOURCE[m[2].toLowerCase()], cost, cost_ask: true }, m[3]));
      continue;
    }
  }
  return triggers;
}

const MULTIPLIERS = { double: 2, triple: 3, quadruple: 4 };

/**
 * A paid damage boost (the system's boost): "Spend 1 life to deal +1d6 dmg", "Spend 1 aura to deal
 * triple damage", "spend 1d6 life for x2 damage". Returns the boost fields, or null.
 */
export function boostFromText(text = '') {
  const m = String(text).match(/\bspend (\d*d\d+|\d+|one|a|an) (life|strength|endurance|agility|charisma|aura|thought|hero die)\b\s+(?:to deal|for)\s+(\+\s*\d*d\d+|\+\s*\d+|double|triple|quadruple|x\s*\d+)\s*(?:dmg|damage)?/i);
  if (!m) return null;
  const boost = { enabled: true, resource: ABILITY_RESOURCE[m[2].toLowerCase()], cost: /^(?:one|a|an)$/i.test(m[1]) ? '1' : m[1] };
  const amount = m[3].replace(/\s+/g, '').toLowerCase();
  if (MULTIPLIERS[amount]) boost.multiplier = MULTIPLIERS[amount];
  else if (amount.startsWith('x')) boost.multiplier = Number(amount.slice(1));
  else boost.extra = amount.replace(/^\+/, '');
  return boost;
}

function capital(s = '') {
  const t = String(s).trim().replace(/[.,;:]+$/, '');
  return t.charAt(0).toUpperCase() + t.slice(1);
}
