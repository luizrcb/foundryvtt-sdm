import { featureEnabled } from '../helpers/features.mjs';
import { $fmt, $l10n } from '../helpers/globalUtils.mjs';
import { resolveFormula, showSideDice } from '../helpers/formulas.mjs';
import { effectsOnItem, putEffectsOnItem } from '../helpers/itemEffects.mjs';
import { getUsesCounter, spendUsesUpdate, usesLeft } from '../helpers/itemUses.mjs';
import { lastChargeUpdate } from '../helpers/itemUtils.mjs';
import { durationData } from '../app/use-item.mjs';

/**
 * Damage boosts paid with a resource (Piezo Mace: spend 1d6 life for x2 damage; Noetic Blade:
 * 1 aura for x3; Magnificent Fireball: 1 life per shot, mandatory). The damage roll dialog offers
 * the boost; when used, the cost is rolled and paid by the actor and the damage is multiplied
 * (and/or gets extra damage).
 */

export function getBoost(item) {
  if (!featureEnabled('boost')) return null;
  const boost = item?.system?.boost;
  return boost?.enabled ? boost : null;
}

export const resourceLabel = resource =>
  resource === 'life'
    ? $l10n('SDM.Boost.Life')
    : resource === 'hero_die'
      ? $l10n('SDM.Boost.HeroDie')
      : resource === 'charges'
        ? $l10n('SDM.Boost.Charges')
        : resource === 'usage'
          ? $l10n('SDM.Boost.Usage')
          : $l10n(CONFIG.SDM.abilities[resource] ?? resource);

/** The item carries an Empower boost now (paid, still lasting). */
export function isEmpowered(item) {
  return effectsOnItem(item).some(effect => effect.getFlag('sdm', 'empowered'));
}

/**
 * The boost a damage roll gets: a temporary boost a trigger put on the item (mandatory, until used);
 * else as configured; a temporary one (Empower) only while empowered, then free and always on (it was
 * paid when empowered). null: none.
 */
export function damageBoost(item) {
  const granted = effectsOnItem(item).find(effect => !effect.disabled && effect.getFlag('sdm', 'boost'));
  if (granted) {
    const boost = granted.getFlag('sdm', 'boost');
    return { ...boost, cost: '0', mandatory: true, empowered: true, note: boost.note || $l10n('SDM.Boost.Empowered') };
  }
  const boost = getBoost(item);
  if (!boost?.lasts) return boost;
  return isEmpowered(item) ? { ...boost, cost: '0', mandatory: true, empowered: true, note: boost.note || $l10n('SDM.Boost.Empowered') } : null;
}

/** Empower: pay the boost once; it lasts its rounds, or until the item's next attack. */
export async function empowerItem(item) {
  const boost = getBoost(item);
  const actor = item?.actor;
  if (!boost?.lasts || !actor || isEmpowered(item)) return;
  const paid = await payBoost(actor, boost, item);
  if (paid === null) return;
  const lasting = boost.lasts === 'rounds' ? durationData(boost.rounds, 'rounds') : null;
  await putEffectsOnItem(
    item,
    [{ name: $fmt('SDM.Boost.EmpoweredName', { name: item.name }), img: item.img, system: { changes: [] }, flags: { sdm: { empowered: true } } }],
    { duration: lasting, source: item.name, until: boost.lasts === 'attack' ? 'attack' : '' }
  );
  const shown = { ...boost, cost: '0', note: '' };
  await ChatMessage.create({
    speaker: ChatMessage.getSpeaker({ actor }),
    content: `<p><i class="fa-solid fa-bolt"></i> ${foundry.utils.escapeHTML(
      $fmt(boost.lasts === 'rounds' ? 'SDM.Boost.EmpoweredRounds' : 'SDM.Boost.EmpoweredAttack', {
        actor: actor.name,
        item: item.name,
        result: describeBoost(shown, { item, actor }),
        rounds: boost.rounds
      })
    )}</p>`
  });
}

/** A boost with cost 0 is free: a situational bonus the player ticks (x2 vs vampires). */
export function isFreeBoost(boost) {
  return `${boost?.cost ?? ''}`.trim() === '0';
}

/** "Spend 1d6 life: x2 damage", "Spend 1 life: damage 1d12", "x2 (vs vampires)" */
export function describeBoost(boost, { item = null, actor = null } = {}) {
  // Counter references show as their current values ("pay 3 life", "damage 3d6")
  const shown = formula => (item || actor ? resolveFormula(formula, { item, actor }) : `${formula ?? ''}`.trim());
  const result = [];
  if (boost.damage) result.push($fmt('SDM.Boost.DamageBecomes', { formula: shown(boost.damage) }));
  if (boost.steps > 0) result.push($fmt(boost.step_max ? 'SDM.Boost.StepsUpTo' : 'SDM.Boost.StepsUp', { steps: boost.steps, max: boost.step_max }));
  if (boost.multiplier > 1) result.push(`x${boost.multiplier}`);
  if (boost.extra) result.push(`+${shown(boost.extra)}`);
  const what = result.length ? result.join(' ') : $l10n('SDM.Boost.NoResult');
  const note = boost.note ? ` (${boost.note})` : '';
  if (isFreeBoost(boost)) return `${what}${note}`;
  return (
    $fmt('SDM.Boost.Label', {
      cost: shown(boost.cost) || '1',
      resource: resourceLabel(boost.resource),
      result: what
    }) + note
  );
}

/** Roll flavor: what was paid ("3 life spent"), or the note of a free boost; the dice show in the roll's own flavor. */
export function describeBoostPaid(boost, amount) {
  if (isFreeBoost(boost)) return boost.note || $l10n('SDM.Boost.Used');
  return $fmt('SDM.Boost.Spent', { amount, resource: resourceLabel(boost.resource) });
}

/** Roll and pay the cost. Returns the amount paid (0 for a free boost), or null when the actor cannot pay it. */
export async function payBoost(actor, boost, item = null) {
  if (isFreeBoost(boost)) return 0;
  return payCost(actor, { resource: boost.resource, cost: boost.cost || '1', item });
}

/**
 * Roll a cost ("1d4") and take it from the actor: life (always paid), an ability's current score or
 * hero dice (refused when there is not enough). Posts what was paid; the amount, or null if unpaid.
 */
export async function payCost(actor, { resource = 'life', cost = '1', item = null } = {}) {
  // The cost can read counters and other values (@item.counters.kills.value)
  const formula = resolveFormula(`${cost}`.trim() || '1', { item, actor });
  const roll = await new Roll(formula, actor.getRollData()).evaluate();
  await showSideDice(roll);
  const amount = Math.max(Number(roll.total) || 0, 0);
  const notEnough = () => {
    ui.notifications.warn($fmt('SDM.CostResource.NotEnough', { resource: resourceLabel(resource) }));
    return null;
  };
  if (resource === 'usage') {
    // A usage roll of the item (run out: nothing to pay with)
    if (!item || item.system.resources === 'run_out') return notEnough();
    await item.spendUsage();
    return 1;
  }
  if (resource === 'charges') {
    // The item's uses counter, else its charges
    if (!item) return notEnough();
    if (getUsesCounter(item)) {
      if (usesLeft(item) < amount) return notEnough();
      await item.update(spendUsesUpdate(item, amount) ?? {});
    } else {
      const charges = Number(item.system.charges?.value) || 0;
      if (charges < amount) return notEnough();
      const next = charges - amount;
      await item.update({ 'system.charges.value': next, ...(next === 0 ? { 'system.resources': 'run_out' } : lastChargeUpdate(item, next)) });
    }
  } else if (resource === 'life') {
    await actor.applyDamage(amount, 1, false, true);
  } else if (resource === 'hero_die') {
    const dice = Number(actor.system.hero_dice?.value) || 0;
    if (dice < amount) return notEnough();
    await actor.update({ 'system.hero_dice.value': dice - amount });
  } else {
    const ability = actor.system.abilities?.[resource];
    if (!ability) return null;
    const current = Number(ability.current) || 0;
    if (current < amount) return notEnough();
    await actor.update({ [`system.abilities.${resource}.current`]: current - amount });
  }
  await ChatMessage.create({
    speaker: ChatMessage.getSpeaker({ actor }),
    content: `<p><i class="fa-solid fa-bolt"></i> ${$fmt('SDM.Boost.Paid', {
      actor: actor.name,
      amount,
      resource: resourceLabel(resource)
    })}</p>`
  });
  return amount;
}

/** Damage dice a number of steps up (d4 → d6 → d8…), none above the boost's limit. */
export function stepDamage(formula, boost, item) {
  if (!formula || !(boost?.steps > 0) || typeof item?._adjustDamageStep !== 'function') return formula;
  const stepped = item._adjustDamageStep(`${formula}`, 1, boost.steps);
  const max = Number(`${boost.step_max ?? ''}`.replace('d', '')) || 0;
  return max ? stepped.replace(/(\d+)d(\d+)/g, (match, count, die) => (Number(die) > max ? `${count}d${max}` : match)) : stepped;
}

/** The dialog multiplier ("*4") combined with the boost's (x2 → "*8"). */
export function combineMultiplier(multiplier, boost) {
  if (!(boost?.multiplier > 1)) return multiplier;
  const current = parseInt(`${multiplier || ''}`.replace('*', ''), 10) || 1;
  return `*${current * boost.multiplier}`;
}
