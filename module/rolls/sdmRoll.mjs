import { powerCardData } from '../helpers/singleUsePowers.mjs';
import { getPowerCost } from '../helpers/powerCost.mjs';
import { attackFollowupHtml, attackItemFlag, powerWithoutRoll, usePowerOnArea } from './attackFollowup.mjs';
import { attackFeatureHtml } from './attackFeatures.mjs';
import { reachFirstNote } from '../helpers/zones.mjs';
import { areaApplyButtonsHtml, areaAttackButton, areaBlock, areaPowerButton, areaShares, areaState, itemArea, requestAreaSaves, setTargets } from '../helpers/areas.mjs';
import { hasLastFoeDamage } from '../helpers/auras.mjs';
import { announce, regionOf, tokenDocumentOf } from '../integrations/systemHooks.mjs';
import { rollAmount } from '../helpers/formulas.mjs';
import { itemEffectSource } from '../helpers/visualThemes.mjs';
import { planeAbility } from '../helpers/noosphere.mjs';
import { hidesFoeDefense, isFoeTarget } from '../helpers/attackVisibility.mjs';
import { hidesActorRollModifiers } from '../helpers/modifierVisibility.mjs';
import { jadeDefenseBonus } from '../helpers/gearDefense.mjs';
import { damageKindOfRoll, damageTypeIcon, minimumOf, resistanceLabel, resistanceTypes, resolveDamage } from '../helpers/damage.mjs';
import { bondDamageMultiplier, bondItemBonus } from '../helpers/bonds.mjs';
import { actorTriggers, attackTriggers, damageTriggers, itemRollTriggers, renderTriggers, runTriggerActions } from './triggers.mjs';
import { createChatMessage } from '../helpers/chatUtils.mjs';
import { getUsesCounter } from '../helpers/itemUses.mjs';
import { attackWithItem, endEffectsOnItem } from '../helpers/itemEffects.mjs';
import { isLit, putOutLight } from '../helpers/lights.mjs';
import { ActorType, AttackTarget, RollMode, RollType } from '../helpers/constants.mjs';
import { $l10n, capitalizeFirstLetter, toPascalCase } from '../helpers/globalUtils.mjs';
import { cardHeader, cardTag, cardWrap, marginText, resistanceTag, resultStrip, rollBox } from './ui/cardParts.mjs';
import { applyDamageHtml } from './ui/applyDamage.mjs';
import { changeLifeOf, grantTemporaryLife } from '../app/use-item.mjs';
import { awardNat20HeroDie } from '../helpers/heroDieOnNat20.mjs';

/**
 * Set on an item when an attack made with it rolled its usage (the time): the damage / power that
 * follows within a while is free. A new attack with it replaces the mark (a missed attack's mark
 * never makes the next attack free).
 */
const USE_PAID_FLAG = 'usePaidByAttack';
const USE_PAID_WINDOW = 30 * 60 * 1000;
/** Set on a vital weapon when its attack took the life: the damage that follows is the same use. */
const VITAL_PAID_FLAG = 'vitalPaidByAttack';

/**
 * One use of an item with replenish (usage roll; running low: the last use, no roll). Nothing when
 * the item has no replenish, or when the attack made with it already paid (the mark is cleared).
 * A run-out item isn't rolled again. Returns true when a use was spent now.
 */
async function spendItemUse(item, { attack = false } = {}) {
  // Gone already (the last of a stack thrown by the attack)
  if (!item?.actor || !item.actor.items?.has(item.id)) return false;
  const replenish = !!item.system?.features?.has?.('replenish');
  const stack = !replenish && spendsQuantity(item);
  if (!replenish && !stack) return false;
  const paid = item.getFlag('sdm', USE_PAID_FLAG);
  if (paid) {
    await item.unsetFlag('sdm', USE_PAID_FLAG);
    if (!attack && Date.now() - Number(paid) < USE_PAID_WINDOW) {
      // The attack threw the last one: gone now that its damage is rolled
      if (stack && !(Number(item.system.quantity) > 0)) await item.delete();
      return false;
    }
  }
  if (stack) {
    // The one thrown is the lit one: its light goes with it (not burnt up as well)
    if (isLit(item)) await putOutLight(item.actor, { itemId: item.id, keep: true });
    const quantity = Number(item.system.quantity) || 0;
    if (quantity > 1) await item.update({ 'system.quantity': quantity - 1 });
    // The last one thrown by an attack: kept at 0, run out, so the attack card can still roll its damage
    else if (attack) await item.update({ 'system.quantity': 0, 'system.resources': 'run_out' });
    else await item.delete();
    return true;
  }
  if (item.system.resources === 'run_out') return false;
  await item.spendUsage();
  return true;
}

/** A consumable weapon with no other resource (darts, a flarestick): each use is one of its quantity. */
function spendsQuantity(item) {
  const system = item.system ?? {};
  const features = system.features;
  if (!features?.has?.('consumable') || features.has('charges') || getUsesCounter(item)) return false;
  return system.type === 'weapon' || !!features.has('weapon');
}

/**
 * Vital: the weapon takes `vital.value` life from its user each time it is used. An attack made with
 * it is the use; the damage that follows within a while isn't another one (a mark, as replenish's).
 * A damage roll of its own is a use too. Returns true when the life was taken now.
 */
async function spendVitalUse(item, { attack = false } = {}) {
  if (!item?.actor || !item.actor.items?.has(item.id)) return false;
  const paid = item.getFlag?.('sdm', VITAL_PAID_FLAG);
  if (paid) {
    await item.unsetFlag('sdm', VITAL_PAID_FLAG);
    // The attack already paid for this use
    if (!attack && Date.now() - Number(paid) < USE_PAID_WINDOW) return false;
  }
  if (!item.system?.features?.has?.('vital')) return false;
  const { total } = await rollAmount(item.system?.vital?.value, { item, actor: item.actor, fallback: 0 });
  const amount = Math.max(0, total);
  if (!amount) return false;
  await changeLifeOf(item.actor, amount, { reason: item.name });
  if (attack && item.actor?.items?.has(item.id)) await item.setFlag('sdm', VITAL_PAID_FLAG, Date.now());
  return true;
}

export default class SDMRoll {
  constructor({
    actor,
    type,
    from,
    mode = RollMode.NORMAL,
    formula = '1d20',
    ability = '',
    skill = null,
    modifier = '',
    multiplier = '',
    explodingDice = true,
    versatile = false,
    targetActor,
    targetFromCard = false,
    // Damage for an area: the tokens it hit (actor uuids), each gets the damage
    areaTargets = [],
    // An area resolved by a save: the targets who passed it, and what a passed save does
    areaSaved = [],
    areaPass = '',
    // An area placed before the roll: { placed, item, kind } (helpers/areas.mjs)
    areaPlaced = null,
    // A save area's card rolled again: its state (who is inside, their saves), no new area placed
    areaCard = null,
    attackTarget = AttackTarget.PHYSICAL,
    sendPowerToChat = false,
    powerDescription = '',
    item = null,
    isCtrl = false,
    overcharged = false,
    extraFlags = {},
    attack = '',
    triggerItem = null,
    powerName = '',
    attackItem = null,
    // A weapon's damage in its melee mode (a gun used as a club): its type, no usage roll, no area
    meleeMode = false,
    // Power cost paid with ability points only (life is told by its own damage card)
    costPaid = ''
  }) {
    this.actor = actor;
    this.meleeMode = !!meleeMode || !!attackItem?.melee;
    // Attacks: the weapon / power the attack is made with ({ id, name, kind }), from the attack dialog
    this.attackItem = attackItem;
    // Which attack (melee, ranged, fantascience, oldtech): attack triggers can be limited to one
    this.attack = attack || '';
    // Album powers: the album holds the triggers (filtered by the power's name)
    this.triggerItem = triggerItem;
    this.powerName = powerName || '';
    this.type = type;
    this.from = from;
    this.mode = mode;
    this.formula = formula;
    this.ability = ability;
    this.skill = skill;
    this.modifier = foundry.dice.Roll.validate(modifier) ? modifier : '';
    this.multiplier = multiplier;
    this.explodingDice = explodingDice;
    this.versatile = versatile;
    this.targetActor = targetActor;
    this.targetFromCard = targetFromCard;
    this.areaTargets = (areaTargets ?? []).map(uuid => fromUuidSync(uuid)).filter(a => a instanceof Actor);
    this.areaPlaced = areaPlaced;
    this.areaCard = areaCard;
    this.areaSaved = Array.isArray(areaSaved) ? areaSaved : `${areaSaved ?? ''}`.split(',').filter(Boolean);
    this.areaPass = areaPass || '';
    this.attackTarget = attackTarget;
    this.sendPowerToChat = sendPowerToChat;
    this.powerDescription = powerDescription;
    this.item = item;
    this.isCtrl = isCtrl;
    this.overcharged = overcharged;
    this.roll;
    this.extraFlags = extraFlags;
    this.costPaid = costPaid;
  }

  /**
   * The formula this roll rolls (dice, exploding, multiplier, modifiers, escalator die, damage bonus).
   * The roll dialog's preview uses it too, so what it shows is what gets rolled.
   */
  buildFormula() {
    const expression = this.#buildDiceComponent();
    const explodingExpression = this.#applyExplodingDice(expression);
    const multipliedExpression = this.#applyMultiplier(explodingExpression);
    const { fixedModifiers, diceModifiers } = this.#calculateModifiers(this.type);

    const formulaComponents = [multipliedExpression, diceModifiers, fixedModifiers];

    const escalatorDie = game.settings.get('sdm', 'escalatorDie') ?? 0;
    if (escalatorDie > 0) formulaComponents.push(escalatorDie);
    const isDamageRoll = [RollType.DAMAGE, RollType.POWER, RollType.POWER_ALBUM].includes(this.type);
    // The actor's bonus damage, plus the weapon character's own when the item is a mirrored copy
    const damageBonus =
      (Number(this.actor?.system?.damage_bonus) || 0) + bondItemBonus(this.actor, this.item, 'damage_bonus');
    if (isDamageRoll && damageBonus > 0) formulaComponents.push(damageBonus);

    const formula = sanitizeExpression(formulaComponents.join('+'));
    return { formula, fixedModifiers, diceModifiers, escalatorDie };
  }

  async evaluate() {
    if (this.sendPowerToChat && this.item) {
      const sent = await this.#sendPowerCard();
      // The card is out: the power was cast (visual effects, macros)
      announce('power', this.#powerHookPayload(sent, { success: true }));
      // A power with no roll still fires its "always" power triggers (Eyes of Akaula: sees invisible)
      const source = this.triggerItem ?? this.item;
      const fired = itemRollTriggers(source, 'power', { total: 0, dice: [] }, { power: this.powerName }).filter(
        entry => entry.trigger.condition === 'always'
      );
      if (fired.length) {
        await ChatMessage.create({ speaker: ChatMessage.getSpeaker({ actor: this.actor }), content: renderTriggers(fired) });
        await runTriggerActions(fired, { actor: this.actor, overcharged: !!this.overcharged });
      }
      // Using the power is a use of its item, roll or not
      await spendItemUse(this.triggerItem ?? (this.item?.id ? this.item : null));
      return sent;
    }

    const { formula: sanitizedFormula, fixedModifiers, diceModifiers, escalatorDie } = this.buildFormula();
    const luckySevenRule = game.settings.get('sdm', 'luckySevenRule') || false;
    const isAttack = this.type === RollType.ATTACK;
    const isAbility = this.type === RollType.ABILITY;
    const isDamage = this.type === RollType.DAMAGE;
    const isPower = this.type === RollType.POWER;
    const isPowerAlbum = this.type === RollType.POWER_ALBUM;
    const isDamageRoll = isDamage || isPower || isPowerAlbum;
    let checkCritical = isAttack || isAbility;

    const flavor = this.#buildFlavorText(fixedModifiers, diceModifiers, escalatorDie);

    const flags = {};

    if (isDamageRoll) {
      flags['sdm.isDamageRoll'] = true;
    } else {
      flags['sdm.isTraitRoll'] = true;
    }

    // A cast power's card carries the power, to catch it by dragging the card into an album
    const castPower = (isPower || isPowerAlbum) && this.item ? powerCardData(this.item) : null;
    if (castPower) flags.sdm = { ...(flags.sdm ?? {}), power: castPower };
    // Cast or attacked with a single-use power: the card is marked
    const usedItem = isPower || isPowerAlbum ? this.item : isAttack && this.attackItem?.id ? this.actor?.items?.get(this.attackItem.id) : null;
    const usedPower = usedItem?.system?.powers?.length
      ? usedItem.system.powers[usedItem.system.powers_current_index || 0]
      : usedItem?.system?.power;
    if (usedPower?.single_use) flags.sdm = { ...(flags.sdm ?? {}), singleUse: true };

    const attackMapping = {
      [AttackTarget.PHYSICAL]: {
        icon: '<i class="fa-solid fa-shield-halved"></i>',
        property: 'defense'
      },
      [AttackTarget.MENTAL]: {
        icon: '<i class="fa-solid fa-brain"></i>',
        property: 'mental_defense'
      },
      [AttackTarget.SOCIAL]: {
        icon: '<i class="fa-solid fa-crown"></i>',
        property: 'social_defense'
      }
    };

    this.roll = new Roll(sanitizedFormula, this.actor.system);
    await this.roll.evaluate();

    let content = '';
    let attackSuccess = null; // known when attacking a target
    const nat = detectNat1OrNat20(this.roll);
    const { isNat1, isNat20, is13, is7 } = nat;
    // Card pieces (see ui/cardParts.mjs): result strip, note tags, extras, actions
    let resultHtml = '';
    const tags = [];
    let rollTone = '';

    if (this.type === RollType.ATTACK && this.targetActor && this.targetActor !== this.actor) {
      checkCritical = false;
      // Remember the foe attacked (hit or miss), for damage each round to the last foe (Irresistible)
      if (this.actor?.isOwner && hasLastFoeDamage(this.actor) && this.actor.getFlag('sdm', 'lastAttacked') !== this.targetActor.uuid) {
        await this.actor.setFlag('sdm', 'lastAttacked', this.targetActor.uuid);
      }
      // NPCs too: their mental and social defenses are the typed one plus those bonuses
      const { icon, property } = attackMapping[this.attackTarget] ?? attackMapping[AttackTarget.PHYSICAL];

      const targetDefense =
        (this.targetActor?.system[property] ?? this.targetActor?.system?.defense ?? 0) +
        jadeDefenseBonus(this.targetActor, this.actor);

      const attackResult = this.roll.total;
      const isSuccess = !isNat1 && (isNat20 || attackResult > targetDefense);
      attackSuccess = isSuccess;
      const forceOrFail = attackResult === targetDefense;

      let outcome = $l10n(isSuccess ? 'SDM.Card.Hit' : 'SDM.Card.Miss');
      let tone = isSuccess ? 'good' : 'bad';
      if (isNat1) {
        outcome = $l10n('SDM.CriticalFailure');
        tone = 'bad';
        rollTone = 'fumble';
      }
      if (isNat20) {
        outcome = $l10n('SDM.CriticalSuccess');
        tone = 'crit';
        rollTone = 'critical';
      }
      if (forceOrFail) {
        outcome = $l10n('SDM.ForceOrFail');
        tone = 'mid';
        rollTone = 'force';
      }
      const token = this.targetActor.getActiveTokens?.()[0]?.document;
      // A non-ally (a foe): players don't see its defense or the margin (the Referee does)
      const hiddenDefense = hidesFoeDefense(this.actor, this.targetActor);
      resultHtml = resultStrip({
        tone,
        img: token?.texture?.src || this.targetActor.img,
        name: this.targetActor.name,
        sub: `${icon} ${foundry.utils.escapeHTML($l10n('SDM.FieldDefense'))} ${targetDefense}`,
        outcome: outcome.toUpperCase(),
        margin: forceOrFail || isNat1 || isNat20 ? '' : marginText(attackResult - targetDefense),
        // The target's owner still sees its defense and by how much on their own client
        foe: hiddenDefense,
        actor: this.targetActor.uuid
      });
      // Resistances as the damage type's icon (the name and the mode on hover): an ally's only, since a
      // foe's are learnt when the damage lands (the line it leaves on the card). Hazards-only ones
      // never count for an attack.
      const resistanceHtml = isFoeTarget(this.actor, this.targetActor)
        ? ''
        : resistanceTag(resistanceTypes(this.targetActor).filter(entry => !entry.hazards), {
            label: `${$l10n('SDM.Resistances')}:`
          });
      if (resistanceHtml) tags.push(resistanceHtml);
      if (is13) tags.push(cardTag($l10n('SDM.DepletedResources'), { icon: 'fa-solid fa-triangle-exclamation' }));
      else if (is7 && luckySevenRule) tags.push(cardTag($l10n('SDM.LuckySeven'), { tone: 'good', icon: 'fa-solid fa-clover' }));
    } else if (checkCritical) {
      // No target (or an ability check): the natural 20 / 1 / 13 / 7 on the card itself
      checkCritical = false;
      if (isNat20) {
        rollTone = 'critical';
        resultHtml = resultStrip({ tone: 'crit', name: this.#cardTitle(), outcome: $l10n('SDM.CriticalSuccess').toUpperCase() });
      } else if (isNat1) {
        rollTone = 'fumble';
        resultHtml = resultStrip({ tone: 'bad', name: this.#cardTitle(), outcome: $l10n('SDM.CriticalFailure').toUpperCase() });
      } else if (is13) {
        rollTone = 'force';
        tags.push(cardTag($l10n('SDM.DepletedResources'), { icon: 'fa-solid fa-triangle-exclamation' }));
      } else if (luckySevenRule && is7) {
        tags.push(cardTag($l10n('SDM.LuckySeven'), { tone: 'good', icon: 'fa-solid fa-clover' }));
      }
    }

    // Optional: a natural 20 on an attack or ability check gives a hero die
    if ((isAttack || isAbility) && isNat20) {
      const heroTag = await awardNat20HeroDie(this.actor);
      if (heroTag) tags.push(heroTag);
    }

    let extras = '';
    if (this.powerDescription || isPower || isPowerAlbum) {
      const powerCard = await this.item.getItemChatCard({
        collapsed: true,
        displayWeight: false,
        actor: this.actor,
        overcharged: this.overcharged
      });
      extras += powerCard;
    }

    // Roll triggers: natural results on attacks (readied gear), damage results of the item
    const firedTriggers = isAttack
      ? attackTriggers(this.actor, this.roll, this.attack, attackSuccess, { withItem: this.attackItem?.id ?? '' })
      : isAbility
        ? actorTriggers(this.actor, 'ability', this.roll, { ability: this.ability })
        : isDamage && this.item
          ? damageTriggers(this.item, this.roll)
          : isPower && this.item?.id
            ? itemRollTriggers(this.item, 'power', this.roll)
            : isPowerAlbum && this.triggerItem
              ? itemRollTriggers(this.triggerItem, 'power', this.roll, { power: this.powerName })
              : [];
    // Whom the triggers act on: the target the attack card carried, else the user's targeted tokens
    const triggerTargets =
      this.targetFromCard && this.targetActor && this.targetActor !== this.actor ? [this.targetActor] : [...(game.user?.targets ?? [])];
    extras += renderTriggers(firedTriggers, { targets: triggerTargets });

    // Attack made with a weapon or power: a button to roll its damage / the power next (kept in the
    // flags, so a hero dice result for this attack gets it too)
    const attackItem = isAttack ? attackItemFlag(this.actor, this.attackItem) : null;
    // Consecutive natural 20s: the damage button suggests the critical multiplier (with the weapon's
    // own multiplier when the attack is made with a mirrored copy)
    if (attackItem) {
      const used = this.attackItem?.id ? this.actor?.items?.get(this.attackItem.id) : null;
      attackItem.multiplier = criticalMultiplier(this.actor, countConsecutiveTwenties(this.roll), used);
    }
    // Close combat against an adversary with reach that hasn't acted yet this round: it strikes first
    if (isAttack && this.targetActor) {
      const usedItem = this.attackItem?.id ? this.actor?.items?.get(this.attackItem.id) : null;
      const reachNote = reachFirstNote(this.actor, this.targetActor, {
        attack: this.attack,
        attackerHasReach: usedItem ? !!usedItem.system?.features?.has?.('reach') : null
      });
      if (reachNote) tags.push(cardTag(reachNote, { tone: 'info', icon: 'fa-solid fa-arrows-left-right-to-line' }));
    }
    // The item this roll came from (its theme and its own Sound), for the damage sound; the card's
    // right-click reads them from the flags too
    const effectSource = itemEffectSource(
      this.item ?? (this.attackItem?.id ? this.actor?.items?.get(this.attackItem.id) : null)
    );
    // Its damage type (optional: none, and the target's resistances are left alone) and whether it
    // goes through them
    const damageKind = isDamageRoll
      ? { ...damageKindOfRoll(this), minimum: minimumOf(this.roll) }
      : { type: '', ignores: '', minimum: 0 };
    // Actions: the damage / power button first (the main one), then the item's feature buttons
    let actions = '';
    // The target it hit goes with the damage button (applied to it with "Apply damage automatically")
    if (attackItem && attackSuccess && this.targetActor) attackItem.target = this.targetActor.uuid;
    // A damage roll that just placed its area: everyone inside takes it, as on an attack's damage
    if (isDamage && this.areaPlaced?.placed) {
      this.areaTargets = [...new Set(this.areaPlaced.placed.tokens.map(token => token.actor).filter(Boolean))];
    }
    // A save area: the attack roll has no say, so the card that rolled its damage carries the saves
    // and each one's share (the buttons above the area block), never a plain card-wide apply
    const saveArea = !!(
      (this.areaPlaced?.item && itemArea(this.areaPlaced.item, this.areaPlaced.kind)?.save) ||
      this.areaCard?.save
    );
    // Damage with a target: applied to it at once (optional), with an Undo for the roller and the Referee
    // An area's damage (or its power's roll: damage or healing): every token it hit, each less its
    // reduction (Bystander: its level)
    const areaRoll = (isDamage || ((isPower || isPowerAlbum) && this.roll.dice.length)) && this.areaTargets.length && this.roll.total > 0;
    const shares = areaRoll ? areaShares(this.areaTargets, this.roll.total, { saved: this.areaSaved, pass: this.areaPass, kind: damageKind }) : [];
    const autoApply = isDamage && !saveArea && game.settings.get('sdm', 'autoApplyDamage');
    const autoTarget =
      !shares.length && autoApply && this.targetActor && this.targetActor !== this.actor && this.roll.total > 0
        ? this.targetActor
        : null;
    const autoShares = autoTarget
      ? [{ target: autoTarget, reduction: 0, ...resolveDamage(autoTarget, { total: this.roll.total, ...damageKind }) }]
      : autoApply
        ? shares.filter(s => s.amount > 0)
        : [];
    // What was applied ("4 damage applied to Goblin"). The type is on the roll box's corner, so the
    // line doesn't say it again; its color and icon still tell it. A resistance that changed the
    // number is named here, once the damage has landed (the card doesn't preview a foe's).
    for (const share of autoShares) {
      const reduced = share.reduction ? ` (−${share.reduction})` : '';
      const note = share.mode ? ` (${resistanceLabel({ mode: share.mode, value: damageKind.type })})` : '';
      const applied = game.i18n.format('SDM.Card.DamageApplied', {
        amount: share.amount,
        target: share.target.name
      });
      const typeClass = damageKind.type ? ` sdm-damage-type sdm-dmg-${foundry.utils.escapeHTML(damageKind.type)}` : '';
      const typeIcon = damageKind.type ? damageTypeIcon(damageKind.type) : 'fa-solid fa-heart-crack';
      tags.push(
        `<div class="sdm-card-tag info sdm-auto-damage${typeClass}" data-line-id="${foundry.utils.randomID()}" data-target-uuid="${foundry.utils.escapeHTML(share.target.uuid)}" data-amount="${share.amount}" data-reduction="${share.reduction}"${damageKind.minimum ? ` data-min="${damageKind.minimum}"` : ''}>` +
          `<i class="${typeIcon}"></i> ${foundry.utils.escapeHTML(applied + reduced + note)}` +
          ` <button type="button" data-action="sdmUndoDamage"><i class="fa-solid fa-rotate-left"></i> ${foundry.utils.escapeHTML($l10n('SDM.Card.Undo'))}</button></div>`
      );
    }
    // Not applied automatically: a button per token hit (a power's: damage or heal)
    if (!autoApply && shares.length && !saveArea) tags.push(areaApplyButtonsHtml(shares, { heal: !isDamage, total: this.roll.total, source: this.#sourceName }));
    // The area was placed before the roll (an item with an area): the card shows each one inside.
    // Rolled again from a save area's card: the same area, the same saves, the new damage.
    let areaPlacedBlock = null;
    if (this.areaCard && (isAttack || isPower || isPowerAlbum || isDamage)) {
      areaPlacedBlock = areaBlock({ ...this.areaCard, total: Number(this.roll.total) || 0 });
      extras += areaPlacedBlock.html;
      flags.sdm = { ...(flags.sdm ?? {}), areaCard: areaPlacedBlock.card, ...(areaPlacedBlock.attackItem ? { attackItem: areaPlacedBlock.attackItem } : {}) };
      setTargets(areaPlacedBlock.hits);
    } else if (this.areaPlaced && (isAttack || isPower || isPowerAlbum || isDamage)) {
      const { placed, item: areaItem, kind, overcharged: areaOvercharged = false } = this.areaPlaced;
      areaPlacedBlock = areaBlock(
        areaState({
          mode: isAttack ? 'attack' : isPower || isPowerAlbum ? 'power' : 'damage',
          // This card rolled it: no repeated type / total chips in the area block
          embedded: true,
          actor: this.actor,
          item: areaItem,
          kind,
          placed,
          total: isAttack ? this.roll.total : this.roll.dice.length ? this.roll.total : 0,
          minimum: damageKind.minimum,
          isNat1,
          isNat20,
          attackTarget: this.attackTarget,
          multiplier: attackItem?.multiplier ?? '',
          overcharged: areaOvercharged,
          castOnAttack: !!attackItem?.castOnAttack,
          castOvercharged: !!attackItem?.overcharged,
          castUnpaid: !!attackItem?.unpaid
        })
      );
      extras += areaPlacedBlock.html;
      flags.sdm = { ...(flags.sdm ?? {}), areaCard: areaPlacedBlock.card, ...(areaPlacedBlock.attackItem ? { attackItem: areaPlacedBlock.attackItem } : {}) };
      setTargets(areaPlacedBlock.hits);
    }
    if (attackItem && !areaPlacedBlock) {
      actions += attackFollowupHtml(attackItem);
      flags.sdm = { ...(flags.sdm ?? {}), attackItem };
    }
    // An item with an area: place it, and the attack is compared with every defense inside (helpers/areas.mjs)
    if (isAttack && this.attackItem?.id && this.actor && !areaPlacedBlock && !this.meleeMode) {
      const areaItem = this.actor.items?.get(this.attackItem.id);
      if (areaItem) {
        actions += areaAttackButton({
          actor: this.actor,
          item: areaItem,
          total: this.roll.total,
          isNat1,
          isNat20,
          attackTarget: this.attackTarget,
          kind: this.attackItem.kind,
          multiplier: attackItem?.multiplier ?? '',
          castOnAttack: !!attackItem?.castOnAttack,
          castOvercharged: !!attackItem?.overcharged,
          castUnpaid: !!attackItem?.unpaid
        });
      }
    }
    // The item's features: backfiring, vorpal, blinding, burdening; spiked armor against unarmed (not
    // in its melee mode: a gun swung as a club neither backfires nor splashes)
    if (isAttack && this.attackItem?.id && !this.meleeMode) {
      const usedItem = this.actor?.items?.get(this.attackItem.id);
      actions += attackFeatureHtml({
        actor: this.actor,
        item: usedItem,
        targetActor: this.targetActor,
        success: attackSuccess,
        isNat1,
        isNat20,
        natural: nat.natural,
        total: this.roll.total,
        attackTarget: this.attackTarget
      });
    }
    // A power with an area: place it; everyone inside can take the power's roll (not when the power
    // follows an area attack: the area is placed already)
    if ((isPower || isPowerAlbum) && !areaPlacedBlock && !this.areaTargets.length) {
      const castItem = isPowerAlbum ? this.triggerItem : this.item?.id ? this.item : null;
      actions += areaPowerButton({ actor: this.actor, item: castItem, kind: isPowerAlbum ? 'album' : 'power', total: this.roll.dice.length ? this.roll.total : 0, overcharged: !!this.overcharged });
    }
    // Every action card plays its cue when rolled (the attack, the power's cast, the damage roll): the
    // impact when applied keeps its visual, not a second sound
    const quietImpact = true;
    // Damage (or a power's roll): full / half / double / heal on every damage card, applying the card's
    // total to the targeted (or selected) tokens. An area's card also has its buttons per token above.
    if ((isDamage || ((isPower || isPowerAlbum) && this.roll.dice.length)) && !saveArea)
      actions += applyDamageHtml(this.roll.total, this.#sourceName, effectSource, damageKind, quietImpact);

    content = cardWrap(
      cardHeader(this.#cardHeaderData(fixedModifiers, diceModifiers)) +
        (await rollBox(this.roll, { tone: rollTone, type: damageKind.type })) +
        resultHtml +
        tags.join('') +
        extras +
        (actions ? `<div class="sdm-card-actions">${actions}</div>` : '') +
        `<div class="sdm-card-foot"></div>`,
      { kind: this.type }
    );

    // Hero dice can change this roll: what its triggers need to be checked again on the result
    if ((isAttack || isAbility) && this.actor) {
      const defense = isAttack && this.targetActor
        ? Number(this.targetActor.system?.[this.attackTarget === AttackTarget.PHYSICAL ? 'defense' : `${this.attackTarget}_defense`] ?? this.targetActor.system?.defense) || 0
        : null;
      flags.sdm = {
        ...(flags.sdm ?? {}),
        triggerCheck: {
          kind: isAttack ? 'attack' : 'ability',
          actor: this.actor.uuid,
          attack: this.attack,
          ability: this.ability ?? '',
          withItem: this.attackItem?.id ?? '',
          defense,
          targetUuid: isAttack && this.targetActor ? this.targetActor.uuid : '',
          // Hit or miss against that target, and the defense it went against (helpers/life-events)
          success: isAttack ? attackSuccess : null,
          attackTarget: this.attackTarget ?? 'physical'
        }
      };
    }

    // The item this roll came from, for the damage sound's theme (the card's right-click reads it too)
    if (this.from)
      flags.sdm = {
        ...(flags.sdm ?? {}),
        source: this.#sourceName,
        ...(effectSource
          ? {
              sourceTheme: effectSource.theme,
              sourceSound: effectSource.sound,
              ...(effectSource.damageSound ? { sourceDamageSound: effectSource.damageSound } : {}),
              ...(effectSource.kind ? { sourceKind: effectSource.kind } : {}),
              ...(effectSource.features?.length ? { sourceFeatures: effectSource.features } : {})
            }
          : {})
      };

    // Its damage type (optional), for the apply buttons and the hero dice corrections of this card
    if (isDamageRoll && damageKind.type)
      flags.sdm = {
        ...(flags.sdm ?? {}),
        damageType: damageKind.type,
        ...(damageKind.ignores ? { damageIgnores: damageKind.ignores } : {})
      };

    const chatDataMessage = {
      actor: this.actor,
      rolls: [this.roll],
      // The card has its own title and chips (the old bracket line stays only in the roll's data)
      flavor: '',
      content,
      flags,
      checkCritical
    };

    if (this.isCtrl) {
      chatDataMessage.rollMode = CONST.DICE_ROLL_MODES.BLIND;
    }

    chatDataMessage.flags = { ...chatDataMessage.flags, ...this.extraFlags };
    // A non-friendly NPC's attack / ability card hides its modifiers from players (the Referee keeps
    // them; table view hides them too). After the extra flags, so nothing overwrites it.
    if ((isAttack || isAbility) && hidesActorRollModifiers(this.actor))
      chatDataMessage.flags = { ...chatDataMessage.flags, sdm: { ...(chatDataMessage.flags.sdm ?? {}), hiddenModifiers: true } };
    const rollMessage = await createChatMessage(chatDataMessage);
    // The card is out: announce the attack / the power (visual effects, macros), once, here
    if (isAttack) {
      announce('attack', this.#attackHookPayload(rollMessage, { attackSuccess, areaPlacedBlock, isNat1, isNat20 }));
    }
    if (isPower || isPowerAlbum) {
      announce('power', this.#powerHookPayload(rollMessage, { success: true, areaPlacedBlock }));
    }
    // A damage roll: its card plays the hit sound (when no area cue already played on placement),
    // once its 3D dice have landed
    const areaCue = isDamage && !!(this.areaTargets.length || this.areaPlaced?.placed || this.areaCard);
    const damagePayload = isDamage
      ? this.#damageHookPayload(rollMessage, { damageKind, effectSource, area: areaCue })
      : null;
    if (isDamage && this.item && !this.targetFromCard && !this.areaTargets.length) {
      // Damage rolled directly from an item (not the damage that follows an attack, which already animated)
      announce('damage', damagePayload);
    }
    // What follows the roll (damage applied, a trigger's condition or save, the damage sound) comes
    // after its card: wait for its 3D dice (Dice So Nice) to land
    if ((autoShares.length || firedTriggers.length || (isDamage && !areaCue)) && rollMessage?.id) {
      await game.dice3d?.waitFor3DAnimationByMessageID?.(rollMessage.id);
    }
    if (isDamage) announce('damageRoll', damagePayload);
    for (const share of autoShares)
      await changeLifeOf(share.target, share.amount, {
        reason: this.#sourceName,
        source: effectSource
          ? { ...effectSource, quiet: quietImpact }
          : { name: this.#sourceName, damageType: damageKind.type, quiet: quietImpact },
        // The card already says what was applied (with its Undo)
        silent: true
      });
    // An area resolved by a save: everyone inside saves (those still to, on a card rolled again)
    if (areaPlacedBlock?.card.save && rollMessage) await requestAreaSaves(rollMessage, { pending: true });
    // An area attack with a power that rolls nothing: the power happens now, on those hit (or inside)
    if (isAttack && areaPlacedBlock?.attackItem && powerWithoutRoll(areaPlacedBlock.attackItem)) await usePowerOnArea(areaPlacedBlock.attackItem);
    // The roll's target (the one an attack hit, carried by its damage button) gets the triggers' conditions
    if (firedTriggers.length) {
      // Only the target the attack card carried; otherwise the user's targeted tokens, as always
      const rollTargets = this.areaTargets.length
        ? this.areaTargets
        : this.targetFromCard && this.targetActor && this.targetActor !== this.actor ? [this.targetActor] : null;
      await runTriggerActions(firedTriggers, { actor: this.actor, targets: rollTargets, overcharged: !!this.overcharged });
    }

    if (isDamage && this.item && this.item?.system?.features?.has('draining')) {
      // A number or a formula (1d4, @level…), rolled now; a blank value drains nothing
      const { total } = await rollAmount(this.item?.system?.draining?.value, { item: this.item, actor: this.actor, fallback: 0 });
      const drainingAmount = Math.max(0, total);
      if (drainingAmount && this.actor) {
        // The wielder gains temporary life, as a pool of its own: hits stack (effects raising it),
        // never healing real life
        await grantTemporaryLife(this.actor, {
          amount: drainingAmount,
          name: this.item.name,
          img: this.item.img,
          origin: this.item.uuid
        });
      }
    }

    // Vital: the weapon takes life from its user each time it is used. The attack is the use; a
    // damage roll of its own is one too (the damage that follows the attack is the same use)
    const vitalItem = isAttack
      ? (this.attackItem?.id ? this.actor?.items?.get(this.attackItem.id) : null)
      : isDamage
        ? this.item
        : null;
    if (vitalItem) await spendVitalUse(vitalItem, { attack: isAttack });

    // Replenish: one usage roll per use of the item. An attack made with it is the use (rolled
    // with the attack); the damage or power that follows that attack doesn't roll again, and isn't
    // blocked if the attack ran it out. A damage roll or a cast on its own is a use too.
    if (isAttack && this.attackItem?.id) {
      const used = this.actor?.items?.get(this.attackItem.id);
      // Effects lasting until the next attack (Empower) serve this one; a missed earlier one's end
      if (used) await attackWithItem(used);
      if (!this.meleeMode && used?.system?.replenish?.on_attack !== false && (await spendItemUse(used, { attack: true })) && used.actor?.items?.has(used.id)) {
        await used.setFlag('sdm', USE_PAID_FLAG, Date.now());
      }
    }
    // A card rolled again from a save area (the same use): it spends nothing and ends no effect
    if (isDamage && !this.areaCard && !this.meleeMode && this.item?.system?.replenish?.on_attack !== false) await spendItemUse(this.item);
    // An Empower boost that lasts until the next attack is spent by this damage roll
    if (isDamage && !this.areaCard && this.item?.actor?.items?.has(this.item.id)) await endEffectsOnItem(this.item, 'attack');
    // Casting a power from an item with replenish uses it too (running low: last use, no roll)
    if (isPower || isPowerAlbum) await spendItemUse(isPowerAlbum ? this.triggerItem : this.item?.id ? this.item : null);
  }

  /**
   * What sdm.attack says: the weapon or power, the tokens it went for and those it hit, the area it
   * was placed with (when it was placed before the roll), and the card.
   */
  #attackHookPayload(message, { attackSuccess = null, areaPlacedBlock = null, isNat1 = false, isNat20 = false } = {}) {
    const actor = this.actor ?? null;
    const itemId = this.attackItem?.id && this.attackItem.kind !== 'npc' ? this.attackItem.id : '';
    const item = itemId ? actor?.items?.get(itemId) ?? null : null;
    const area = areaPlacedBlock?.card ?? null;
    const region = area ? regionOf(area) : null;
    const inside = (area?.inside ?? []).map(uuid => fromUuidSync(uuid)?.actor).filter(Boolean);
    const areaHits = (areaPlacedBlock?.hits ?? []).map(token => token?.actor).filter(Boolean);
    const target = this.targetActor && this.targetActor !== actor ? this.targetActor : null;
    const power = this.attackItem?.kind === 'power'
      ? `${item?.system?.power?.name || this.attackItem.name || ''}`.trim()
      : this.attackItem?.kind === 'album'
        ? `${albumPowerName(item)}`.trim()
        : '';
    return {
      actor,
      token: tokenDocumentOf(actor),
      item,
      power,
      kind: this.attackItem?.kind ?? '',
      attack: this.attack || '',
      targets: area ? inside : target ? [target] : [],
      hits: area ? (areaHits.length ? areaHits : inside) : attackSuccess && target ? [target] : [],
      natural: isNat20 || isNat1,
      critical: isNat20,
      fumble: isNat1,
      message,
      region,
      areaId: area?.areaId ?? ''
    };
  }

  /** What sdm.damage / sdm.damageRoll say: the item (or NPC), its damage type and its own sounds. */
  #damageHookPayload(message, { damageKind = {}, effectSource = '', area = false } = {}) {
    const actor = this.actor ?? null;
    const item = this.item?.id ? actor?.items?.get(this.item.id) ?? this.item : this.item ?? null;
    const targets = this.targetFromCard && this.targetActor
      ? [this.targetActor]
      : [...new Set([...(game.user?.targets ?? [])].map(token => token.actor).filter(Boolean))];
    return {
      actor,
      token: tokenDocumentOf(actor),
      item,
      targets: targets.length ? targets : [actor].filter(Boolean),
      amount: Number(this.roll?.total) || 0,
      healing: false,
      message,
      source: `${item?.name ?? this.from ?? ''}`,
      sourceTheme: `${effectSource?.theme ?? ''}`,
      sourceSound: `${effectSource?.sound ?? ''}`,
      sourceDamageSound: `${effectSource?.damageSound ?? ''}`,
      damageType: `${damageKind?.type ?? ''}`,
      sourceDamageType: `${damageKind?.type ?? ''}`,
      sourceKind: `${effectSource?.kind ?? ''}`,
      sourceFeatures: [...(effectSource?.features ?? [])],
      area: !!area
    };
  }

  /** What sdm.power says: the power (an album's current one), who it was cast on, and its area. */
  #powerHookPayload(message, { success = true, areaPlacedBlock = null } = {}) {
    const actor = this.actor ?? null;
    const item = this.type === RollType.POWER_ALBUM ? this.triggerItem ?? this.item : this.item;
    const area = areaPlacedBlock?.card ?? null;
    const region = area ? regionOf(area) : null;
    const inside = (area?.inside ?? []).map(uuid => fromUuidSync(uuid)?.actor).filter(Boolean);
    const targets = area
      ? inside
      : this.targetFromCard && this.targetActor && this.targetActor !== actor
        ? [this.targetActor]
        : [...new Set([...(game.user?.targets ?? [])].map(token => token.actor).filter(Boolean))];
    const power = this.powerName || (item?.system?.type === 'power' ? item?.system?.power?.name || item?.name : albumPowerName(item));
    return {
      actor,
      token: tokenDocumentOf(actor),
      item,
      power: `${power ?? ''}`.trim(),
      kind: this.type === RollType.POWER_ALBUM ? 'album' : 'power',
      success,
      overcharged: !!this.overcharged,
      targets,
      message,
      region,
      areaId: area?.areaId ?? ''
    };
  }

  #buildDiceComponent() {
    const keepModifier =
      this.mode === RollMode.ADVANTAGE ? 'kh' : this.mode === RollMode.DISADVANTAGE ? 'kl' : '';

    let diceExpression = keepModifier
      ? `{${this.formula}, ${this.formula}}${keepModifier}`
      : this.formula;
    return diceExpression;
  }

  #applyExplodingDice(rollExpression = '') {
    if (!this.explodingDice) {
      return rollExpression;
    }

    return rollExpression.replace(/\b(\d*d\d+)\b/g, '$1x');
  }

  #applyMultiplier(expression) {
    return this.multiplier ? `(${expression})${this.multiplier}` : expression;
  }

  #calculateModifiers(type) {
    if (type === 'save') {
      const abilityData =
        this.actor.type === ActorType.NPC
          ? { current: this.actor.system.bonus || 0 }
          : this.actor.system.abilities?.[this.ability] || { current: 0 };
      // The Noosphere: a Dreamwalker's mental abilities take the better of their pair
      const finalAbility = this.actor.type === ActorType.NPC ? abilityData.current || 0 : planeAbility(this.actor, this.ability);
      const ward = this.actor.system?.ward || 0;
      const burdenPenalty = this.actor.system?.burden_penalty || 0;
      const saveBonus = abilityData?.save_bonus || 0;
      const allSaveBonus = this.actor.system?.all_save_bonus || 0;
      let total = finalAbility + ward + saveBonus + allSaveBonus - burdenPenalty;

      const useHardLimitRule = game.settings.get('sdm', 'useHardLimitRule');
      if (useHardLimitRule) {
        const defaultHardLimitValue = game.settings.get('sdm', 'defaultHardLimitValue') || 20;
        total = Math.min(total, defaultHardLimitValue);
      }

      // Adiciona o modifier extra (que pode conter dados)
      const modifierComponents = this.#parseModifierString(this.modifier);
      const { fixedModifiers: fixedExtra, diceModifiers: diceExtra } =
        this.#separateFixedAndDice(modifierComponents);

      const fixed = (fixedExtra || 0) + total;
      return { fixedModifiers: fixed, diceModifiers: diceExtra || '' };
    }

    const actorData = this.actor?.system;
    let abilityMod = 0;

    if (type === 'custom') {
      abilityMod = 0;
      this.ability = '';
    } else if (this.actor?.type === ActorType.CHARACTER) {
      // In the Noosphere a Dreamwalker's mental abilities take the better of their pair
      abilityMod = planeAbility(this.actor, this.ability);
      const rollBonus = actorData?.abilities[this.ability]?.roll_bonus ?? 0;
      abilityMod += rollBonus;
    } else if (
      this.actor.type === ActorType.NPC &&
      ![RollType.DAMAGE, RollType.POWER, RollType.POWER_ALBUM].includes(type)
    ) {
      abilityMod = actorData?.bonus ?? 0;
    }

    const burdenPenalty = actorData?.burden_penalty || 0;
    const skillMod = this.skill?.mod || 0;
    const allBonuses = -burdenPenalty + abilityMod + skillMod;
    const modifierComponents = this.#parseModifierString(this.modifier);
    const fixedAndDice = this.#separateFixedAndDice([...modifierComponents, `${allBonuses}`]);

    const fixed = fixedAndDice.fixedModifiers;

    const useHardLimitRule = game.settings.get('sdm', 'useHardLimitRule');
    const defaultHardLimitValue = game.settings.get('sdm', 'defaultHardLimitValue') || 13;

    const finalFixed =
      useHardLimitRule && ![RollType.DAMAGE, RollType.POWER, RollType.POWER_ALBUM].includes(type)
        ? Math.min(fixed, defaultHardLimitValue)
        : fixed;
    fixedAndDice.fixedModifiers = finalFixed;

    return fixedAndDice;
  }

  /**
   * The parts of the modifier, as the formula adds them (not for saves: their card lists its own):
   * the ability (with its roll bonus), the burden penalty and the fixed number typed in the dialog.
   */
  #modifierParts() {
    const parts = { ability: 0, burden: 0, typed: 0 };
    if (this.type === 'save' || this.type === 'custom') return parts;
    const actorData = this.actor?.system;
    if (this.actor?.type === ActorType.CHARACTER && this.ability) {
      parts.ability = (Number(planeAbility(this.actor, this.ability)) || 0) + (Number(actorData?.abilities?.[this.ability]?.roll_bonus) || 0);
    } else if (this.actor?.type === ActorType.NPC && ![RollType.DAMAGE, RollType.POWER, RollType.POWER_ALBUM].includes(this.type)) {
      parts.ability = Number(actorData?.bonus) || 0;
    }
    parts.burden = Number(actorData?.burden_penalty) || 0;
    const { fixedModifiers } = this.#separateFixedAndDice(this.#parseModifierString(this.modifier));
    parts.typed = Number(fixedModifiers) || 0;
    return parts;
  }

  /** The card's title: "Ranged attack · Bola", "Damage · Spear", a power's name, an ability check. */
  #cardTitle() {
    if (this.type === RollType.ATTACK) {
      // With a weapon / power: its name (the icon and a chip say the kind); else "Melee attack"
      if (this.attackItem?.name) return this.attackItem.name;
      const kind = this.#attackKind();
      return kind ? capitalizeFirstLetter(game.i18n.format('SDM.Card.AttackTitle', { attack: kind })) : $l10n('SDM.Attack');
    }
    if (this.type === RollType.DAMAGE) return game.i18n.format('SDM.Card.DamageTitle', { item: this.from });
    return `${this.from ?? ''}`;
  }

  /** "corpo a corpo", "à distância"… (empty for a plain attack). */
  #attackKind() {
    if (!this.attack || this.attack === 'attack') return '';
    return $l10n(`SDM.Attack${capitalizeFirstLetter(this.attack)}`).toLowerCase();
  }

  /** What the roll came from, for the damage it deals: its name without the card title's cost ("Pyreball (cost: 3)"). */
  get #sourceName() {
    const from = `${this.from ?? ''}`;
    const cost = from.match(/\s*\(([^()]*):\s*(\d+)\)\s*$/);
    return (cost ? from.slice(0, cost.index) : from).trim();
  }

  /**
   * A power used with no roll: the card in the look of the others — its title and chips (ability, level,
   * cost, range, target, duration, overcharged), its description folded under them, and the Dangerous pill.
   */
  async #sendPowerCard() {
    const item = this.item;
    const header = this.#cardHeaderData();
    // "Raise Dead (cost: 1)": the cost becomes a chip
    const costMatch = `${header.title ?? ''}`.match(/\s*\(([^()]*):\s*(\d+)\)\s*$/);
    if (costMatch) header.title = header.title.slice(0, costMatch.index);
    const power = item.system?.power ?? {};
    const chips = [...header.chips];
    const level = Number(power.level);
    if (Number.isFinite(level) && level > 0) chips.unshift(game.i18n.format('SDM.Card.PowerLevelChip', { level }));
    let cost = costMatch ? Number(costMatch[2]) : null;
    if (cost === null && this.actor && item.system?.type === 'power') cost = getPowerCost(this.actor.system, power, !!this.overcharged);
    if (cost) chips.splice(1, 0, { text: game.i18n.format('SDM.Card.PowerCostChip', { cost }), color: 'heart' });
    const dangerous = !!power.is_dangerous || (cost && (Number(this.actor?.system?.level) || 0) < cost);
    const description = `${item.system?.description ?? ''}`.trim();
    const overcharge = `${power.overcharge ?? ''}`.trim();
    const body =
      description || overcharge
        ? `<details class="sdm-card-description"><summary>${$l10n('SDM.Card.Description')}</summary>${description}` +
          (overcharge ? `<p><strong>${$l10n('SDM.PowerOvercharge')}</strong></p>${overcharge}` : '') +
          `</details>`
        : '';
    const danger = dangerous
      ? `<ul class="card-footer pills unlist"><li class="pill transparent rollable" data-action="rollDangerous" data-target-number="${cost || 0}">` +
        `<span data-tooltip="${foundry.utils.escapeHTML($l10n('SDM.ItemFeature.dangerousDescription'))}">${$l10n('SDM.ItemFeature.dangerousAbbr')}</span></li></ul>`
      : '';
    const message = {
      actor: this.actor,
      flavor: '',
      content: cardWrap(cardHeader({ ...header, chips }) + body + danger, { kind: 'power' })
    };
    const caught = powerCardData(item);
    if (caught) message.flags = { sdm: { power: caught } };
    if (this.isCtrl) message.rollMode = CONST.DICE_ROLL_MODES.BLIND;
    return createChatMessage(message);
  }

  /** Icon, color, badge and chips of the card's title (what the old bracket flavor listed). */
  #cardHeaderData(fixedModifiers, diceModifiers) {
    const abilityColor = key => CONFIG.SDM.abilityColors?.[CONFIG.SDM.abilitiesKeys?.indexOf(key)] ?? '';
    const icons = { melee: 'fa-solid fa-sword', ranged: 'fa-solid fa-gun', fantascience: 'fa-solid fa-hat-wizard', oldtech: 'fa-solid fa-gamepad' };
    const isPowerRoll = this.type === RollType.POWER || this.type === RollType.POWER_ALBUM;
    let icon = 'fa-solid fa-dice-d20';
    let color = abilityColor(this.ability);
    if (this.type === RollType.ATTACK) icon = icons[this.attack] ?? 'fa-solid fa-swords';
    if (this.type === RollType.DAMAGE) {
      icon = 'fa-solid fa-burst';
      color = 'rust';
    }
    if (isPowerRoll) {
      icon = 'fa-solid fa-wand-magic-sparkles';
      color = 'heart';
    }
    const chips = [];
    if (this.type === RollType.ATTACK && this.attackItem?.name && this.#attackKind()) chips.push(this.#attackKind());
    // Where the modifier comes from, part by part (the formula shows the total): the ability with its
    // value, the skill, the burden penalty and what was typed in the roll dialog
    const parts = this.#modifierParts();
    const signed = value => `${value > 0 ? '+' : '−'}${Math.abs(value)}`;
    if (this.ability && CONFIG.SDM.abilityAbbreviations?.[this.ability] && (this.type !== RollType.ABILITY || parts.ability)) {
      const abbr = $l10n(CONFIG.SDM.abilityAbbreviations[this.ability]);
      chips.push({
        text: parts.ability ? `${abbr} ${signed(parts.ability)}` : abbr,
        color: abilityColor(this.ability),
        ...(parts.ability ? { sensitive: true } : {})
      });
    }
    if (this.skill?.name) {
      const text = `${this.skill.name}${this.skill.mod ? ` ${this.skill.mod > 0 ? '+' : ''}${this.skill.mod}` : ''}`;
      chips.push({ text, ...(this.skill.mod ? { sensitive: true } : {}) });
    }
    if ([RollType.ATTACK, RollType.POWER, RollType.POWER_ALBUM].includes(this.type) && this.attackTarget && this.attackTarget !== AttackTarget.PHYSICAL) {
      chips.push($l10n('SDM.Attack' + capitalizeFirstLetter(this.attackTarget)).toLowerCase());
    }
    if (parts.burden) chips.push({ text: `${$l10n('SDM.Card.BurdenChip')} ${signed(-parts.burden)}`, tooltip: $l10n('SDM.Card.BurdenChipHint'), sensitive: true });
    if (parts.typed) chips.push({ text: `${$l10n('SDM.RollModifier').toLowerCase()} ${signed(parts.typed)}`, tooltip: $l10n('SDM.Card.TypedChipHint'), sensitive: true });
    if (diceModifiers) chips.push({ text: `${diceModifiers}`, sensitive: true });
    if (this.mode && this.mode !== RollMode.NORMAL) {
      // The chip is short (↑v / ↓d); the full name stays on hover
      const modeKey = CONFIG.SDM.rollMode[this.mode] ?? this.mode;
      const abbrKey = `${modeKey}Abbr`;
      const abbr = game.i18n.has(abbrKey) ? $l10n(abbrKey) : $l10n(modeKey).toLowerCase();
      chips.push({ text: abbr, tooltip: $l10n(modeKey) });
    }
    if (this.versatile) chips.push($l10n('SDM.TwoHanded').toLowerCase());
    if (this.type === RollType.DAMAGE && this.explodingDice) chips.push($l10n('SDM.ExplodingDice').toLowerCase());
    // A power: its range, target and duration as written
    if (isPowerRoll) {
      const power =
        this.type === RollType.POWER
          ? this.item?.system?.power
          : (this.item?.system?.powers ?? []).find(p => `${p.name ?? ''}`.trim() === `${this.powerName ?? this.from ?? ''}`.trim());
      for (const field of ['range', 'target', 'duration']) if (power?.[field]) chips.push(`${power[field]}`);
      if (this.overcharged) chips.push({ text: $l10n('SDM.PowerOvercharge').toLowerCase(), color: 'heart' });
    }
    // The power cost paid with ability points (no life to tell it in a damage card)
    if (this.costPaid) {
      const paid = game.i18n.format('SDM.Card.CostPaidChip', { paid: this.costPaid });
      chips.push({ text: paid });
    }
    const damageMultiplier = CONFIG.SDM.getDamageMultiplier(bondDamageMultiplier(this.actor, this.item));
    const badge = this.multiplier ? `${damageMultiplier[this.multiplier] ?? `${this.multiplier}`}`.replace('*', '×').replace(/^x/, '×') : '';
    return { icon, color, title: this.#cardTitle(), badge, chips };
  }

  #buildFlavorText(fixedModifiers, diceModifiers) {
    if (this.type === 'save') {
      let text = this.from;
      const ward = this.actor.system?.ward;
      if (ward) {
        text += ` (${$l10n('TYPES.Item.ward').toLowerCase()} +${ward})`;
      }
      return text;
    }

    const damageMultiplier = CONFIG.SDM.getDamageMultiplier(bondDamageMultiplier(this.actor, this.item));
    const rollMode =
      this.mode === RollMode.NORMAL ? '' : $l10n(`SDM.Roll${capitalizeFirstLetter(this.mode)}Abbr`);
    const versatileLabel = $l10n('SDM.FeatureVersatile');
    const type = this.type === 'power_album' ? 'power' : this.type;
    const parts = [`[${$l10n(`SDM.${toPascalCase(type)}`)}]`, this.from];
    if (
      [RollType.ATTACK, RollType.POWER, RollType.POWER_ALBUM].includes(this.type) &&
      this.attackTarget !== AttackTarget.PHYSICAL
    ) {
      parts.push(`(${$l10n('SDM.Attack' + capitalizeFirstLetter(this.attackTarget))})`);
    }
    if (this.type !== RollType.ABILITY && this.ability)
      parts.push(`(${$l10n(CONFIG.SDM.abilityAbbreviations[this.ability])})`);
    if (this.skill) parts.push(`(${this.skill.name})`);
    if (this.versatile) parts.push(`(${versatileLabel})`);
    if (diceModifiers) parts.push(`(${diceModifiers})`);
    if (fixedModifiers) parts.push(`(${fixedModifiers >= 0 ? '+' : ''}${fixedModifiers})`);
    if (rollMode) parts.push(`(${rollMode})`);
    if (this.multiplier) parts.push(`(${damageMultiplier[this.multiplier] ?? `${this.multiplier}`.replace('*', 'x')})`);
    if (this.type === RollType.DAMAGE && this.explodingDice) parts.push(`(d*)`);

    const flavor = parts.join(' ');
    return flavor;
  }

  #parseModifierString(modifier = '') {
    return modifier.split(/(?=[+-])/g).filter(c => c !== '');
  }

  #separateFixedAndDice(components) {
    return components.reduce(
      (acc, component) => {
        if (component.includes('d')) {
          acc.diceModifiers += component;
        } else {
          const value = parseInt(component, 10) || 0;
          acc.fixedModifiers += value;
        }
        return acc;
      },
      { fixedModifiers: 0, diceModifiers: '' }
    );
  }
}

/** The power an album has selected (or its first). */
function albumPowerName(item) {
  const powers = item?.system?.powers ?? [];
  return powers[item?.system?.powers_current_index] ?? powers[0]?.name ?? '';
}

export function sanitizeExpression(rollExpression) {
  const cleaned = rollExpression
    .replace(/\+-+/g, '-')
    .replace(/(?<!^)-+/g, '-')
    .replace(/\++/g, '+')
    .replace(/(^[+ ]+)|([+ ]+$)/g, '')
    .replace(/\s+/g, '');

  foundry.dice.Roll.validate(cleaned);
  return cleaned;
}

export function collectAllDice(term) {
  if (term instanceof foundry.dice.terms.Die) return [term];
  if (term instanceof foundry.dice.terms.PoolTerm) {
    return term.rolls.flatMap(collectAllDice);
  }
  if (term instanceof foundry.dice.terms.ParentheticalTerm) {
    return collectAllDice(term.term);
  }
  if (Array.isArray(term.terms)) {
    return term.terms.flatMap(collectAllDice);
  }
  return [];
}

/**
 * Consecutive natural 20s of the kept d20 (an exploding d20 rolling 20, 20, …): 0 when the kept die
 * didn't start with a 20.
 */
export function countConsecutiveTwenties(roll) {
  let best = 0;
  const count = die => {
    if (!(die instanceof foundry.dice.terms.Die) || die.faces !== 20) return;
    let n = 0;
    for (const result of die.results) {
      if (result.result !== 20) break;
      n++;
    }
    best = Math.max(best, n);
  };
  for (const term of roll?.terms ?? []) {
    if (term instanceof foundry.dice.terms.PoolTerm) {
      term.results.forEach((res, index) => {
        if (res.active && term.rolls[index]) collectAllDice(term.rolls[index]).forEach(count);
      });
    } else collectAllDice(term).forEach(count);
  }
  return best;
}

/** The damage multiplier for consecutive natural 20s: the item's base (×2, or the weapon's ×4 for a
 * double-critical upgrade) for one, doubled for each more. */
export function criticalMultiplier(actor, twenties, item = null) {
  if (!twenties) return '';
  const options = Object.keys(CONFIG.SDM.getDamageMultiplier(bondDamageMultiplier(actor, item)));
  return options[Math.min(twenties, options.length) - 1] ?? '';
}

export function detectNat1OrNat20(roll) {
  let results = [];

  for (const term of roll.terms) {
    if (term instanceof foundry.dice.terms.PoolTerm) {
      term.results.forEach((res, index) => {
        if (!res.active) return;

        const subRoll = term.rolls[index];
        if (!subRoll) return;

        const dice = collectAllDice(subRoll);
        for (const die of dice) {
          if (!(die instanceof foundry.dice.terms.Die)) continue;

          const first = die.results.find(r => r.active);
          if (first) results.push(first.result);
        }
      });
    } else {
      const dice = collectAllDice(term);
      for (const die of dice) {
        if (!(die instanceof foundry.dice.terms.Die)) continue;

        const first = die.results.find(r => r.active);
        if (first) results.push(first.result);
      }
    }
  }

  results = results.sort((a, b) => b - a);
  const natural = results[0] ?? null;

  if (results[0] === 13) {
    return { isNat1: false, is13: true, is7: false, isNat20: false, natural };
  }

  if (results[0] === 7) {
    return { isNat1: false, is13: false, is7: true, isNat20: false, natural };
  }

  for (const r of results.sort((a, b) => b - a)) {
    if (r === 1) return { isNat1: true, is13: false, is7: false, isNat20: false, natural };
    if (r === 20) return { isNat1: false, is13: false, is7: false, isNat20: true, natural };
  }

  return { isNat1: false, is13: false, is7: false, isNat20: false, natural };
}
