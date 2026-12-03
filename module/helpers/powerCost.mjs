import { ActorType } from './constants.mjs';
import { $fmt, $l10n } from './globalUtils.mjs';

/**
 * Power cost: casting a power costs (caster's power cost × power level) life, doubled when
 * overcharged, minus the caster's power cost bonus (at least 1; level 0 powers are free).
 * The caster pays when using the power, with life and/or ability points by choice
 * (1 ability point = 1 life). Life can drop to 0, which calls for a defeat roll.
 */

export function getPowerCost(actorSystem = {}, powerData = {}, overcharge = false) {
  const level = Number(powerData?.level) || 0;
  const perLevel = Number(actorSystem?.power_cost ?? 2);
  const bonus = Number(actorSystem?.power_cost_bonus) || 0;
  let cost = Math.ceil(perLevel * level);
  if (overcharge) cost *= 2;
  return Math.max(cost - bonus, level === 0 ? 0 : 1);
}

/** Does this actor pay power costs (characters, automation on)? */
export function paysPowerCost(actor) {
  return actor?.type === ActorType.CHARACTER && game.settings.get('sdm', 'automatePowerCost');
}

/** Life the caster can spend (temporary life is spent first). */
function availableLife(actor) {
  const life = Number(actor.system.life?.value) || 0;
  const temp = actor.system.temporary_life;
  return life + (temp?.enabled ? Number(temp.value) || 0 : 0);
}

/**
 * Pay the cost: the points given per ability ({ str: 1, aur: 2 }, any abilities), and life for the
 * rest. Life can drop to 0. Returns { life, abilities, defeated, paid } ('paid' is the text of what
 * was spent), or null when it can't be paid (nothing is spent then): an ability without those
 * points, more ability points than the cost, or not enough life for the rest.
 */
export async function payPowerCost(actor, cost, { fromAbilities = {}, lifeFrom = null } = {}) {
  // Whose life pays the rest: the caster's, or its bond partner's (an item shared in the bond)
  const payer = lifeFrom ?? actor;
  cost = Math.max(Number(cost) || 0, 0);
  if (!cost) return { life: 0, abilities: {}, defeated: false };

  const abilityLabel = key => $l10n(CONFIG.SDM.abilities[key] ?? key);
  const spend = {};
  for (const [key, raw] of Object.entries(fromAbilities ?? {})) {
    const points = Math.max(Math.trunc(Number(raw) || 0), 0);
    if (!points) continue;
    const current = Number(actor.system.abilities?.[key]?.current) || 0;
    if (!actor.system.abilities?.[key] || current < points) {
      ui.notifications.warn($fmt('SDM.PowerCostPay.NotEnoughAbility', { ability: abilityLabel(key), current }));
      return null;
    }
    spend[key] = points;
  }
  const abilityTotal = Object.values(spend).reduce((sum, n) => sum + n, 0);
  if (abilityTotal > cost) {
    ui.notifications.warn($fmt('SDM.PowerCostPay.TooMuch', { cost, points: abilityTotal }));
    return null;
  }
  const lifePart = cost - abilityTotal;
  const lifeLeft = availableLife(payer);
  if (lifePart > lifeLeft) {
    ui.notifications.warn($fmt('SDM.PowerCostPay.NotEnoughLife', { cost, life: lifeLeft, missing: lifePart - lifeLeft }));
    return null;
  }

  if (abilityTotal) {
    const update = {};
    for (const [key, points] of Object.entries(spend)) {
      update[`system.abilities.${key}.current`] = (Number(actor.system.abilities[key].current) || 0) - points;
    }
    await actor.update(update);
  }

  // What is being paid, for the card that tells it: the damage card's cause (life), or the power's
  // own card (only ability points, no life)
  const parts = [];
  if (lifePart > 0) {
    const lifePaid = `${lifePart} ${$l10n('SDM.Boost.Life')}${payer !== actor ? ` (${payer.name})` : ''}`;
    parts.push(lifePaid);
  }
  for (const [key, points] of Object.entries(spend)) parts.push(`${points} ${abilityLabel(key)}`);
  const paid = parts.join(' + ');

  if (lifePart > 0) {
    await payer.applyDamage(lifePart, 1, false, true, {
      reason: $fmt('SDM.PowerCostPay.Cause', { paid })
    });
  }

  const defeated = lifePart > 0 && payer === actor && (Number(actor.system.life?.value) || 0) <= 0;
  return { life: lifePart, abilities: spend, defeated, paid };
}

/**
 * Danger warning for the cast dialog: a dangerous power, or a cost above the caster's level
 * (normal use and/or overcharge). Returns HTML, or '' when casting is safe.
 */
export function getPowerDangerHtml(actorSystem = {}, powerData = {}, { canOvercharge = false } = {}) {
  const level = Number(actorSystem?.level) || 0;
  const cost = getPowerCost(actorSystem, powerData);
  const overCost = getPowerCost(actorSystem, powerData, true);
  const line = text => `<p><i class="fa-solid fa-triangle-exclamation"></i> ${text}</p>`;
  if (powerData?.is_dangerous) return line($l10n('SDM.PowerDanger.Dangerous'));
  if (cost > level) return line($fmt('SDM.PowerDanger.Cost', { cost, level }));
  if (canOvercharge && overCost > level) return line($fmt('SDM.PowerDanger.Overcharge', { cost: overCost, level }));
  return '';
}
