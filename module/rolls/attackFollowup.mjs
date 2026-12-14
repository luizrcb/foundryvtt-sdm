/**
 * Attacks made with a chosen weapon or power (attack dialog, "With"): the chat card gets a button to
 * roll that item's damage (or the power) next. The attack's card carries the item in its flags
 * (`flags.sdm.attackItem`), so a hero dice result for that attack gets the same button.
 */
import { damageKindOfItem, damageTypeIcon, damageTypeLabel, meleeMode } from '../helpers/damage.mjs';
import { handsFree, isVersatileWeapon, oneHandedGrip, twoHandedGrip } from '../helpers/hands.mjs';

/** Which roll the button makes: a weapon's damage, a power, an album's power, an NPC's own damage. */
const ROLL_KIND = { weapon: 'damage', power: 'power', album: 'power_album', npc: 'rollNPCDamage' };

/**
 * The flag stored on the attack's card. An NPC attacking without a chosen item uses its own damage
 * (the Damage value of its sheet).
 */
export function attackItemFlag(actor, attackItem) {
  if (!actor) return null;
  if (attackItem?.id) {
    // A power the attack was made with was cast by it (its cost paid then)
    // ...and when it was cast overcharged, the power rolled from the card is the overcharged one
    return { id: attackItem.id, name: attackItem.name, kind: attackItem.kind, actor: actor.uuid, ...(attackItem.melee ? { melee: true } : {}), ...(attackItem.castOnAttack ? { castOnAttack: true } : {}), ...(attackItem.overcharged ? { overcharged: true } : {}), ...(attackItem.unpaid ? { unpaid: true } : {}) };
  }
  if (actor.type === 'npc') return { id: '', name: `${actor.system?.damage || '1d4'}`, kind: 'npc', actor: actor.uuid };
  return null;
}

/**
 * What the button will roll, read from the item as it is now: a weapon's damage (and its versatile
 * damage when a hand is free to hold it with, that one alone while it is held with both hands), a
 * power's or an album power's roll; an NPC's damage is already the button's name.
 */
function followupFormula(flag, actor) {
  if (flag.kind === 'npc') return '';
  const item = actor.items?.get(flag.id);
  if (!item) return '';
  if (flag.kind === 'weapon') {
    // Attacked with in its melee mode (a club): that damage
    const melee = flag.melee ? meleeMode(item) : null;
    if (melee) return melee.damage;
    const damage = item.system?.weapon?.damage ?? {};
    const bonus = Number(damage.bonus) || 0;
    const withBonus = formula => (formula && bonus ? `${formula}${bonus > 0 ? '+' : ''}${bonus}` : formula);
    // Held with both hands: the versatile damage alone
    if (twoHandedGrip(item) && damage.versatile) return withBonus(damage.versatile);
    const versatile = isVersatileWeapon(item) && (handsFree(actor) > 0 || oneHandedGrip(item));
    return [withBonus(damage.base), versatile ? withBonus(damage.versatile) : ''].filter(Boolean).join(' / ');
  }
  if (flag.kind === 'power') return `${item.system?.power?.roll_formula ?? ''}`;
  if (flag.kind === 'album') {
    const powers = item.system?.powers ?? [];
    return `${(powers[item.system?.powers_current_index] ?? powers[0])?.roll_formula ?? ''}`;
  }
  return '';
}

/** A power (or album power) that rolls nothing: after an area attack it is used at once, with no button. */
export function powerWithoutRoll(flag) {
  if (flag?.kind !== 'power' && flag?.kind !== 'album') return false;
  const actor = fromUuidSync(flag.actor);
  return !!actor?.items?.get(flag.id) && !followupFormula(flag, actor).trim();
}

/** Use the power that follows an area attack on the area's targets (no dialog: it rolls nothing). */
export async function usePowerOnArea(flag) {
  const actor = fromUuidSync(flag?.actor);
  const item = actor?.items?.get(flag?.id);
  if (!actor?.isOwner || !item || !(flag.areaTargets ?? []).length) return;
  await actor.performHudAction(
    ROLL_KIND[flag.kind],
    item.id,
    { label: item.name, areaTargets: flag.areaTargets.join(','), areaSaved: (flag.areaSaved ?? []).join(','), areaPass: flag.areaPass ?? '', castOnAttack: flag.castOnAttack ? 'true' : '', overchargedOnAttack: flag.overcharged ? 'true' : '', unpaidOnAttack: flag.unpaid ? 'true' : '' },
    true,
    false
  );
}

/** The button's HTML, or '' when the item is no longer on the actor. */
export function attackFollowupHtml(flag) {
  if (!flag?.kind) return '';
  const actor = fromUuidSync(flag.actor);
  if (!actor) return '';
  if (flag.kind !== 'npc' && !actor.items?.get(flag.id)) return '';
  const kind = ROLL_KIND[flag.kind] ?? 'damage';
  const isDamage = kind === 'damage' || kind === 'rollNPCDamage';
  const label = game.i18n.format(isDamage ? 'SDM.AttackFollowupDamage' : 'SDM.AttackFollowupPower', { item: flag.name });
  // What it rolls, and what kind of damage that is (the NPC's own, for its natural weapons), and on a
  // critical (consecutive natural 20s) the multiplier the dialog starts with
  const multiplier = flag.multiplier ? flag.multiplier.replace('*', '×') : '';
  const type =
    flag.kind === 'npc'
      ? `${actor.system?.damage_type ?? ''}`
      : damageKindOfItem(actor.items?.get(flag.id), { power: !isDamage, melee: !!flag.melee }).type;
  const esc = foundry.utils.escapeHTML;
  // The type keeps its icon and color; the rest of the formula stays text
  const typeHtml = type
    ? `<span class="sdm-damage-type-text sdm-dmg-${esc(type)}"><i class="${esc(damageTypeIcon(type))}"></i> ${esc(damageTypeLabel(type))}</span>`
    : '';
  const formulaParts = [followupFormula(flag, actor), multiplier].filter(Boolean).map(esc);
  if (typeHtml) formulaParts.push(typeHtml);
  const formula = formulaParts.join(' · ');
  const icon = isDamage ? 'fa-solid fa-burst' : 'fa-solid fa-wand-magic-sparkles';
  return (
    `<div class="sdm-attack-followup"><button type="button" class="sdm-primary" data-action="sdmAttackFollowup" data-kind="${kind}"` +
    ` data-item-id="${esc(flag.id)}" data-actor-uuid="${esc(flag.actor)}" data-multiplier="${esc(flag.multiplier ?? '')}" data-target-uuid="${esc(flag.target ?? '')}" data-area-targets="${esc((flag.areaTargets ?? []).join(','))}" data-area-saved="${esc((flag.areaSaved ?? []).join(','))}" data-area-pass="${esc(flag.areaPass ?? '')}" data-cast-on-attack="${flag.castOnAttack ? 'true' : ''}" data-overcharged-on-attack="${flag.overcharged ? 'true' : ''}" data-unpaid-on-attack="${flag.unpaid ? 'true' : ''}" data-melee="${flag.melee ? 'true' : ''}"><i class="${icon}"></i><span>${esc(label)}</span>` +
    `${formula ? `<span class="sdm-followup-formula">${formula}</span>` : ''}</button></div>`
  );
}

/** renderChatMessageHTML: the button opens the item's damage / power dialog (owners only). */
export function bindAttackFollowup(html) {
  html.querySelectorAll('[data-action="sdmAttackFollowup"]').forEach(button => {
    // Only whoever owns the actor can roll its damage / cast: the others don't see the button
    const owner = fromUuidSync(button.dataset.actorUuid);
    if (!owner?.isOwner) {
      (button.closest('.sdm-attack-followup') ?? button).remove();
      return;
    }
    button.addEventListener('click', async event => {
      event.preventDefault();
      const actor = fromUuidSync(button.dataset.actorUuid);
      if (!actor?.isOwner) return;
      // An area's damage: the tokens targeted now (the card targeted its hits; Shift+T adds or removes),
      // else the hits it stored
      if (button.dataset.areaTargets) {
        const targeted = [...(game.user.targets ?? [])].map(t => t.actor?.uuid).filter(Boolean);
        // …plus the ties the Referee let hit with a sacrifice
        const sacrificed = (button.dataset.areaExtra ?? '').split(',').filter(Boolean);
        if (targeted.length) button.dataset.areaTargets = [...new Set([...targeted, ...sacrificed])].join(',');
      }
      if (button.dataset.kind === 'rollNPCDamage') {
        return actor.performHudAction(
          'rollNPCDamage',
          '',
          { multiplier: button.dataset.multiplier, targetUuid: button.dataset.targetUuid, areaTargets: button.dataset.areaTargets ?? '', areaSaved: button.dataset.areaSaved ?? '', areaPass: button.dataset.areaPass ?? '' },
          !!event.shiftKey,
          !!event.ctrlKey
        );
      }
      const item = actor.items.get(button.dataset.itemId);
      if (!item) return ui.notifications.warn(game.i18n.localize('SDM.AttackFollowupGone'));
      await actor.performHudAction(
        button.dataset.kind,
        item.id,
        { label: item.name, multiplier: button.dataset.multiplier, targetUuid: button.dataset.targetUuid, areaTargets: button.dataset.areaTargets ?? '', areaSaved: button.dataset.areaSaved ?? '', areaPass: button.dataset.areaPass ?? '', castOnAttack: button.dataset.castOnAttack ?? '', overchargedOnAttack: button.dataset.overchargedOnAttack ?? '', unpaidOnAttack: button.dataset.unpaidOnAttack ?? '', melee: button.dataset.melee ?? '' },
        !!event.shiftKey,
        !!event.ctrlKey
      );
    });
  });
}
