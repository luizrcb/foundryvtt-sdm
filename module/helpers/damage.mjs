/**
 * Damage types and what resists them (both optional).
 *
 * A damage roll's type comes from its item — a weapon's damage, a power's — or, for the NPC's own
 * damage, from the actor (system.damage_type). Blank: no type, and the target's resistances are left
 * alone (the behaviour before types existed).
 *
 * Resistances live on the items (an item's own, gear while readied, traits) and on active effects;
 * an actor has none of its own. A type or a group (SDM.damageGroups) covers every type in it, and the
 * most protective mode wins: immune > minimum > half > double.
 */
import { $l10n } from './globalUtils.mjs';

/** The modes, most protective first. */
const MODE_RANK = { immune: 4, minimum: 3, half: 2, double: 1 };

/** The power an item rolls: an album's current one, else the item's own. */
export function currentPowerOf(item) {
  if (!item) return null;
  const powers = item.system?.powers;
  if (Array.isArray(powers) && powers.length) return powers[item.system.powers_current_index || 0] ?? powers[0];
  return item.system?.power ?? null;
}

/**
 * What an item's damage is: its weapon's, or its power's (`power`: the roll is the power, not the
 * weapon); a consumable's Harm, when neither says. `{ type: '', ignores: '' }` when it has none.
 */
export function damageKindOfItem(item, { power = false, melee = false } = {}) {
  if (!item) return { type: '', ignores: '' };
  // Its melee mode (a gun swung as a club): that damage's type, and it ignores nothing
  const mode = melee && !power ? meleeMode(item) : null;
  if (mode) return { type: mode.type, ignores: '' };
  const weapon = power ? null : item.system?.weapon?.damage;
  const source = weapon ?? currentPowerOf(item);
  return {
    type: `${source?.type || source?.damage_type || item.system?.use?.harm_type || ''}`,
    ignores: `${source?.ignores ?? ''}`
  };
}

/**
 * A weapon's melee mode ("works as a club (1d8) in melee"): { damage, type, label }, or null when it
 * has none (not enabled, or no damage).
 */
export function meleeMode(item) {
  const melee = item?.system?.weapon?.melee;
  const damage = `${melee?.damage ?? ''}`.trim();
  if (!melee?.enabled || !damage) return null;
  return { damage, type: `${melee.type ?? ''}`, label: `${melee.label ?? ''}`.trim() || $l10n('SDM.WeaponMeleeModeDefault') };
}

/** "RLD Revolutionary (club)": the weapon used in its melee mode. */
export function meleeModeName(item) {
  const mode = meleeMode(item);
  return mode ? `${item.name} (${mode.label})` : `${item?.name ?? ''}`;
}

/** The type, and what it ignores, of a roll (SdmRoll): its item's, else the NPC's own damage. */
export function damageKindOfRoll(roll) {
  if (roll?.item) return damageKindOfItem(roll.item, { power: roll.type === 'power' || roll.type === 'power_album', melee: !!roll.meleeMode });
  if (roll?.actor?.type === 'npc') return { type: `${roll.actor.system?.damage_type ?? ''}`, ignores: '' };
  return { type: '', ignores: '' };
}

/**
 * The damage type an item declares, whichever way it rolls (its weapon's, else its power's, else a
 * consumable's Harm): what its visuals are guessed from (helpers/visualThemes.mjs).
 */
export function declaredDamageType(item) {
  return `${item?.system?.weapon?.damage?.type || currentPowerOf(item)?.damage_type || item?.system?.use?.harm_type || ''}`;
}

/** A type's name (or a group's), in the current language. */
export function damageTypeLabel(value) {
  const key = CONFIG.SDM.damageTypes?.[value] ?? (CONFIG.SDM.damageGroups?.[value] ? `SDM.DamageGroup.${value}` : '');
  return key ? $l10n(key) : `${value}`;
}

/** A type's icon (a generic burst for one without its own), and its CSS color class. */
export function damageTypeIcon(value) {
  return CONFIG.SDM.damageTypeIcons?.[`${value ?? ''}`.trim()] ?? 'fa-solid fa-burst';
}

/** A type's icon as HTML ('' when there is none): the sheets show it by the damage type field. */
export function damageTypeIconHtml(value) {
  const type = `${value ?? ''}`.trim();
  if (!type) return '';
  return `<i class="sdm-damage-type-icon sdm-dmg-${foundry.utils.escapeHTML(type)} ${damageTypeIcon(type)}"></i>`;
}

/**
 * A type's name as a sentence needs it ("de Fogo" but "Contundente" in Portuguese): a language may
 * provide `SDM.DamageType.<type>Of` for the types that take a preposition (no dot: a key can't be
 * both a value and a parent).
 */
export function damageTypeInSentence(value) {
  const key = CONFIG.SDM.damageTypes?.[value];
  const ofKey = key ? `${key}Of` : '';
  return ofKey && game.i18n.has(ofKey) ? $l10n(ofKey) : damageTypeLabel(value);
}

/**
 * The damage types as a select's choices (slug → name), in the language's alphabetical order
 * (`groups`: with the groups that cover several types; `blank`: an empty first choice).
 */
export function damageTypeChoices({ groups = false, blank = false } = {}) {
  const entries = Object.entries(CONFIG.SDM.damageTypes ?? {});
  if (groups) entries.push(...Object.keys(CONFIG.SDM.damageGroups ?? {}).map(group => [group, `SDM.DamageGroup.${group}`]));
  const sorted = entries
    .map(([slug, key]) => [slug, $l10n(key)])
    .sort((a, b) => a[1].localeCompare(b[1], game.i18n.lang));
  return Object.fromEntries(blank ? [['', ''], ...sorted] : sorted);
}

/** Every type a resistance entry covers: the type itself, or each of the group's. */
function typesCoveredBy(value) {
  return CONFIG.SDM.damageGroups?.[value] ?? [value];
}

/** How a resistance shows on a card: "½ fire", "×2 blunt", "min piercing", "0 radiant". */
const MODE_SIGNS = { immune: '0', minimum: 'min', half: '½', double: '×2' };

/**
 * Everything the actor resists: `byType` (each damage type, its modes, the most protective first) and
 * `declared` (what the items and effects say, groups included). Resistances marked "only against
 * hazards" count for hazard damage (`hazard`) and are always declared, marked as such.
 */
export function collectResistances(actor, { hazard = false } = {}) {
  const byType = new Map();
  const declared = [];
  const add = (resistances, source) => {
    if (!resistances) return;
    const hazardsOnly = !!resistances.hazards;
    const counts = !hazardsOnly || hazard;
    for (const mode of Object.keys(MODE_RANK)) {
      for (const value of resistances[mode] ?? []) {
        if (!value) continue;
        // The same type and mode from two items of the same list: said once
        if (!declared.some(entry => entry.value === `${value}` && entry.mode === mode && entry.hazards === hazardsOnly))
          declared.push({ value: `${value}`, mode, source, hazards: hazardsOnly });
        if (!counts) continue;
        for (const type of typesCoveredBy(value)) {
          const list = byType.get(type) ?? [];
          if (!list.some(entry => entry.mode === mode)) list.push({ mode, source });
          list.sort((a, b) => MODE_RANK[b.mode] - MODE_RANK[a.mode]);
          byType.set(type, list);
        }
      }
    }
  };
  for (const item of actor?.items ?? []) {
    // Gear only while readied; traits are always on
    if (!['gear', 'trait'].includes(item.type)) continue;
    if (item.type === 'gear' && !item.system?.readied) continue;
    add(item.system?.resistances, item.name);
    // Its own effects, kept on it (an oil on a blade, a mod), while enabled and unexpired
    for (const effect of item.effects ?? []) {
      if (effect.transfer || !effect.active) continue;
      add(effect.system?.resistances, effect.name);
    }
    // Older items: the "resistant" feature and its value (a type or a group) are half damage
    const legacy = `${item.system?.resistant?.value ?? ''}`.trim();
    if (legacy && legacy !== '#') add({ half: [legacy] }, item.name);
    // Environmental gear: half damage from acid and toxins while it is readied
    if (item.system?.features?.has?.('environmental')) add({ half: ['acid', 'poison'] }, item.name);
  }
  for (const effect of actor?.allApplicableEffects?.() ?? []) {
    if (!effect.active) continue;
    add(effect.system?.resistances, effect.name);
  }
  return { byType, declared };
}

/** The resistance that applies to a type, or null: what the item goes through is left out of it. */
export function resistanceFor(actor, type, ignores = '', { hazard = false } = {}) {
  if (!type || ignores === 'both') return null;
  const list = collectResistances(actor, { hazard }).byType.get(type);
  if (!list?.length) return null;
  return list.find(entry => (entry.mode === 'immune' ? ignores !== 'immunities' : ignores !== 'resistances')) ?? null;
}

/** The minimum of a roll: every die on 1, plus the fixed bonuses (2d6+3: 5). */
export function minimumOf(roll) {
  const parts = (roll?.terms ?? []).map(minimumOfTerm);
  if (!parts.length) return 0;
  try {
    const total = Number(foundry.dice.Roll.safeEval(parts.join(' ')));
    return Number.isFinite(total) ? Math.max(Math.round(total), 0) : 0;
  } catch {
    return 0;
  }
}

function minimumOfTerm(term) {
  if (!term) return '0';
  // A die (or dice): each one on its lowest face (1), so just how many
  if (term.faces) return `${Math.max(Number(term.number) || 1, 1)}`;
  if (typeof term.number === 'number') return `${term.number}`;
  // An operator (" + ", " - "): part of the expression as it is
  if (typeof term.total === 'string') return term.total;
  if (Array.isArray(term.terms)) return `(${term.terms.map(minimumOfTerm).join(' ')})`;
  if (typeof term.total === 'number') return `${term.total}`;
  return '0';
}

/**
 * The damage a target really takes: its resistance to the type, if any.
 * `{ amount, mode, source }` (mode '' when nothing applied).
 */
export function resolveDamage(actor, { total = 0, type = '', minimum = 0, ignores = '', hazard = false } = {}) {
  const value = Number(total) || 0;
  const entry = value > 0 ? resistanceFor(actor, type, ignores, { hazard }) : null;
  if (!entry) return { amount: value, mode: '', source: '' };
  const amount =
    entry.mode === 'immune'
      ? 0
      : entry.mode === 'half'
        ? Math.ceil(value / 2)
        : entry.mode === 'double'
          ? value * 2
          : minimum > 0
            ? Math.min(value, minimum)
            : value;
  return { amount, mode: entry.mode, source: entry.source ?? '' };
}

/** A resistance, as a card shows it ("½ fire"). */
export function resistanceLabel(entry) {
  const label = `${resistanceSign(entry.mode)} ${damageTypeLabel(entry.value)}`;
  return entry.hazards ? `${label} (${$l10n('SDM.Resistance.hazardsShort')})` : label;
}

/** A resistance mode's sign, as a card shows it ("½", "×2", "0", "min"). */
export function resistanceSign(mode) {
  return MODE_SIGNS[mode] ?? `${mode ?? ''}`;
}

/**
 * What the actor resists, one entry per damage type (a group's entry becomes its types): what an
 * attack card shows. `{ type, mode, hazards }`, hazards meaning it only counts for hazard damage.
 */
export function resistanceTypes(actor) {
  const list = [];
  for (const entry of collectResistances(actor).declared) {
    for (const type of typesCoveredBy(entry.value)) {
      const seen = list.some(item => item.type === type && item.mode === entry.mode && item.hazards === entry.hazards);
      if (!seen) list.push({ type, mode: entry.mode, hazards: entry.hazards });
    }
  }
  return list;
}
