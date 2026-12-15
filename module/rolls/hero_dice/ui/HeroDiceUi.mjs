import { attackFollowupHtml } from '../../attackFollowup.mjs';
import { areaBlock, setTargets } from '../../../helpers/areas.mjs';
import { attackFeatureHtml } from '../../attackFeatures.mjs';
import { applyDamageHtml, damageKindOfMessage } from '../../ui/applyDamage.mjs';
import { damageTypeIcon, minimumOf, resolveDamage } from '../../../helpers/damage.mjs';
import { changeLifeOf } from '../../../app/use-item.mjs';
import { cardHeader, cardWrap, damageTypeCorner, marginText, resultStrip } from '../../ui/cardParts.mjs';
import { criticalMultiplier } from '../../sdmRoll.mjs';
import { recheckTriggersAfterHeroDice, renderTriggers, runTriggerActions } from '../../triggers.mjs';
import { recheckSaveAgainst, saveAgainstHtml, saveOutcome } from '../../../app/save-against.mjs';
import { createChatMessage } from '../../../helpers/chatUtils.mjs';
import { hidesDefenseOn, hidesFoeDefense } from '../../../helpers/attackVisibility.mjs';
import { alteredRoll } from '../core/alteredRoll.mjs';
import { $fmt, $l10n, capitalizeFirstLetter } from '../../../helpers/globalUtils.mjs';
import { templatePath } from '../../../helpers/templates.mjs';
import {
  renderSaveResult,
  renderNPCMoraleResult,
  renderCorruptionResult,
  renderReactionResult,
  renderDefeatResult,
  renderUsageResult,
  renderDangerResult,
  renderGroupChaseResult,
  renderRelifeResult
} from '../../ui/renderResults.mjs';

const { renderTemplate } = foundry.applications.handlebars;

export class HeroDiceUI {
  static getHeroDiceSelect(
    actor,
    includeZero = false,
    healingHouseRuleEnabled = false,
    bonusHeroDice = 0,
    includeModeToggle = true,
    resource = 'hero_dice',
    includeTouristDice = false,
    extraDice = 0
  ) {
    const maxHeroDice = actor.system[resource]?.value ?? 0;
    const touristDice =
      resource === 'hero_dice' && actor.system.tourist_dice.enabled
        ? actor.system.tourist_dice.value
        : 0;
    const diceAmount = (includeTouristDice ? maxHeroDice + touristDice : maxHeroDice) + extraDice;
    const options = Array.from(
      { length: diceAmount },
      (_, i) => `<option value="${i + 1}">${i + 1}</option>`
    ).join('');

    return `
      <div class="form-group">
        <label for="heroicQty">${$l10n('SDM.ItemQuantity')}</label>
        <select name="heroicQty">
          ${includeZero ? '<option value="0">0</option>' : ''}
          ${options}
        </select>
      </div>
      ${
        bonusHeroDice > 0
          ? `
        <div class="form-group mt-10">
          <label for="bonusQty">${$l10n('SDM.BonusHeroDice')}</label>
          <input type="text" name="bonusQty" value="${bonusHeroDice}" data-dtype="Number" disabled/>
        </div>`
          : ''
      }
      ${
        healingHouseRuleEnabled
          ? `<div class="form-group">
          <label for="healingHouseRule">${$l10n('SDM.SettingsHealingHouseRule')}</label>
          <input id="healingHouseRule" type="checkbox" name="healingHouseRule" />
          <p>${$l10n('SDM.SettingsHealingHouseRuleHint')}</p>
        </div>`
          : ''
      }
      ${
        includeModeToggle
          ? `
        <div class="form-group mt-10">
          <label for="heroMode">${$l10n('SDM.HeroDiceMode') || 'Hero Dice Mode'}</label>
          <select name="heroMode">
            <option value="increase">${$l10n('SDM.HeroDiceModeIncrease') || 'Increase (boost result)'}</option>
            <option value="decrease">${$l10n('SDM.HeroDiceModeDecrease') || 'Decrease (suppress result)'}</option>
          </select>
          <p class="hint">
            ${$l10n('SDM.HeroDiceModeHint') || 'Choose whether hero dice should raise or lower the previous roll. Decrease will floor dice at 1 and never explode.'}
          </p>
        </div>`
          : ''
      }
    `;
  }

  static async renderResultToChat(result, actor, flags, heroicBonusQty = 0, heroMode = 'increase', originalRoll = null) {
    const {
      keptDice,
      explosiveDice,
      distribution,
      nonTargetValue,
      total,
      targetMultiplier,
      targetGroupTotal,
      keepRule
    } = result;

    const remainingDice = explosiveDice.map(die => ({
      ...die,
      original: die.originalResults[0].result,
      isKept: keptDice.includes(die),
      dieFaces: die.faces
    }));

    const explosions = explosiveDice
      .filter(die => die.newExplosions.length)
      .map(die => ({
        dieFaces: die.faces,
        isKept: keptDice.includes(die),
        chain: die.newExplosions,
        index: die.dieIndex
      }));

    const defaultHeroDiceType = game.settings.get('sdm', 'defaultHeroDiceType');
    const heroDiceType = actor?.system?.hero_dice?.dice_type || defaultHeroDiceType;
    const actorData = actor?.system;
    const damageMultiplier = CONFIG.SDM.getDamageMultiplier(actorData.base_damage_multiplier || 2);
    const heroicIndexes = remainingDice
      .filter(remaining => remaining.isKept)
      .flatMap(remaining => (remaining.heroicAllocated || []).map(heroic => heroic.index));

    const sortedHeroDice = [...distribution.heroicResults].sort((a, b) => {
      const aUsed = heroicIndexes.includes(a.index);
      const bUsed = heroicIndexes.includes(b.index);

      // Both in used or both not used = preserve original order
      if (aUsed === bUsed) return 1;

      // Only a is used = a comes first
      if (aUsed) return -1;

      // Only b is used = b comes first
      return 1;
    });

    const templateData = {
      dice: remainingDice,
      heroicTotal: sortedHeroDice,
      heroicUsed: heroicIndexes,
      total,
      modifiers: nonTargetValue,
      multiplier: targetMultiplier !== 1 ? damageMultiplier[`*${targetMultiplier}`] : '',
      diceTotal: targetGroupTotal,
      keepCount: keepRule.count,
      explosions,
      heroDiceType,
      heroSign: heroMode === 'decrease' ? '−' : '+',
      heroMode: capitalizeFirstLetter(heroMode),
      // A damage roll's type: its badge in the roll box and the box's border (nothing for anything else)
      damageType: `${flags?.sdm?.damageType ?? ''}`.trim(),
      damageTypeCorner: flags?.sdm?.damageType ? damageTypeCorner(flags.sdm.damageType) : ''
    };

    const heroResultRoll = Roll.fromTerms([new foundry.dice.terms.NumericTerm({ number: total })]);

    heroResultRoll._evaluated = true;
    heroResultRoll._total = total;
    // The dice as the hero dice left them: hero dice can be spent again on this result
    const changedRoll = await alteredRoll(originalRoll, result);

    const flavor =
      `[${$l10n('SDM.FieldHeroDice')}]` +
      `${heroMode === 'decrease' ? `<br>${$l10n('SDM.HeroDiceModeDecrease')}` : ''}` +
      `${heroicBonusQty > 0 ? ` (${$l10n('SDM.FieldBonus')}: ${heroicBonusQty})` : ''}`;

    // An attack made with a weapon / power keeps its damage button on the hero dice result. Hero dice
    // can bump d20s to natural 20s (which explode again): the multiplier follows the result's 20s
    const attackItem = flags?.sdm?.attackItem ? { ...flags.sdm.attackItem } : null;
    if (attackItem) {
      // The multiplier is the attacker's item's (a mirrored weapon's own ×4 stays on the damage button)
      const attacker = fromUuidSync(attackItem.actor);
      const usedItem = attackItem.id ? attacker?.items?.get(attackItem.id) ?? null : null;
      attackItem.multiplier = criticalMultiplier(attacker, heroTwenties(keptDice), usedItem);
      // The target goes with the damage button only if the attack now hits it
      const checkHit = flags?.sdm?.triggerCheck;
      if (checkHit?.kind === 'attack' && Number.isFinite(checkHit.defense) && checkHit.defense !== null) {
        if (Number(total) > checkHit.defense && checkHit.targetUuid) attackItem.target = checkHit.targetUuid;
        else delete attackItem.target;
      }
    }
    // The attack's natural d20 after the hero dice (a hero die can make it 20, or lower): the vorpal
    // note and backfiring follow it, as the damage is still the attacker's
    const naturalD20 = keptDice.find(die => die?.faces === 20)?.modifiedValue ?? null;
    // Triggers that match the improved result but didn't match the original roll fire now
    const recheck = recheckTriggersAfterHeroDice(flags?.sdm?.triggerCheck, originalRoll, result);
    // The card: title and chips, the dice (the template), an attack's outcome before → after, the
    // triggers that fire now, and the damage button
    const check = flags?.sdm?.triggerCheck;
    const spent = distribution?.heroicResults?.length ?? 0;
    const chips = [game.i18n.format(spent === 1 ? 'SDM.Card.HeroDieSpent' : 'SDM.Card.HeroDiceSpent', { count: spent })];
    if (heroMode === 'decrease') chips.push($l10n('SDM.HeroDiceModeDecrease'));
    if (heroicBonusQty > 0) chips.push(`${$l10n('SDM.FieldBonus')}: ${heroicBonusQty}`);
    let strip = '';
    if (check?.kind === 'attack' && Number.isFinite(check.defense) && check.defense !== null && originalRoll) {
      const hit = value => Number(value) > check.defense;
      // A tie is not a miss: it asks for a sacrifice, as on the attack's own card
      const tie = value => Number(value) === check.defense;
      const word = value => $l10n(tie(value) ? 'SDM.ForceOrFail' : hit(value) ? 'SDM.Card.Hit' : 'SDM.Card.Miss').toUpperCase();
      // Only what it is now: the card that changed keeps the old result, if anyone wants it
      const after = word(total);
      // The attack's target, as on the attack's card (this card takes its place)
      const target = check.targetUuid ? fromUuidSync(check.targetUuid) : null;
      const token = target?.getActiveTokens?.()[0]?.document;
      const attacker = check.actor ? fromUuidSync(check.actor) : null;
      // A non-ally (or a targetless check, with the setting on): players don't see the defense or margin
      const hiddenDefense = hidesFoeDefense(attacker, target) || (hidesDefenseOn() && !target);
      strip = resultStrip({
        tone: tie(total) ? 'mid' : hit(total) ? 'good' : 'bad',
        img: target ? token?.texture?.src || target.img : '',
        name: target ? target.name : $l10n('SDM.Attack'),
        sub: `<i class="fa-solid fa-shield-halved"></i> ${foundry.utils.escapeHTML($l10n('SDM.FieldDefense'))} ${check.defense}`,
        outcome: after,
        margin: tie(total) ? '' : marginText(total - check.defense),
        foe: hiddenDefense,
        actor: target?.uuid ?? ''
      });
    }
    // An area card: every target inside checked again against the new total (the card takes the place
    // of the original, with its own Reposition, Target hits and Roll damage). A save area's card is
    // the damage roll itself (damage/power), so it keeps its saves and each one's share
    const areaCardFlag = flags?.sdm?.areaCard;
    const areaCard =
      areaCardFlag && (areaCardFlag.mode !== 'attack' || !areaCardFlag.save) ? areaCardFlag : null;
    let areaHero = null;
    if (areaCard) {
      areaHero = areaBlock({ ...areaCard, total: Number(total) || 0, isNat1: false, isNat20: heroTwenties(keptDice) > 0, multiplier: attackItem?.multiplier ?? areaCard.multiplier });
      strip = areaHero.html;
    }
    let actions = areaHero ? '' : attackFollowupHtml(attackItem);
    // The item's feature buttons and notes (entangle, petrify…, vorpal), as on the attack's card, for
    // the result as it is now (a natural 20 made by hero dice counts)
    if (check?.kind === 'attack' && check.withItem) {
      const attacker = fromUuidSync(check.actor);
      const target = check.targetUuid ? fromUuidSync(check.targetUuid) : null;
      const hits = Number.isFinite(check.defense) && check.defense !== null ? Number(total) > check.defense : null;
      actions += attackFeatureHtml({
        actor: attacker,
        item: attacker?.items?.get(check.withItem),
        targetActor: target,
        success: hits,
        isNat1: naturalD20 === 1,
        isNat20: naturalD20 === 20,
        natural: naturalD20
      });
    }
    // A damage roll (its card had the apply buttons): this card gets them for the new total, and damage
    // applied automatically by that card is corrected to it — only the difference, which this card's
    // Undo gives back (the old card's Undo still gives back what it applied)
    const source = game.messages.get(flags?.sdm?.sourceMessage ?? '');
    const sourceDiv = source?.content?.includes('sdm-apply-damage') ? document.createElement('div') : null;
    let damageTag = '';
    const damageFixes = [];
    let fixSource = '';
    if (sourceDiv) {
      sourceDiv.innerHTML = source.content;
      // What that roll was (optional): the buttons, and the corrections below, keep its type and the
      // roll's minimum (hero dice change a die, not how many there are)
      const sourceKind = damageKindOfMessage(source);
      const sourceMin = Number(sourceDiv.querySelector('.sdm-auto-damage')?.dataset.min) || minimumOf(heroResultRoll);
      // …and what it came from (its name, look and sound), for the card and the impact
      const applied = sourceDiv.querySelector('[data-action="sdmApplyDamage"]')?.dataset ?? {};
      const fromName = applied.source ?? '';
      const fromLook = {
        theme: applied.sourceTheme ?? '',
        sound: applied.sourceSound ?? '',
        damageSound: applied.sourceDamageSound ?? ''
      };
      fixSource = { name: fromName, ...fromLook, damageType: sourceKind.type, quiet: true };
      actions += applyDamageHtml(total, fromName, fromLook, { ...sourceKind, minimum: sourceMin }, true);
      // Every target the damage was applied to (one, or each one an area hit), unless undone
      const undone = source.getFlag('sdm', 'damageUndoneTargets') ?? [];
      for (const auto of sourceDiv.querySelectorAll('.sdm-auto-damage')) {
        const autoTarget = fromUuidSync(auto.dataset.targetUuid);
        // An area target with a reduction (Bystander): the same reduction on the new total; and its
        // resistance to the type, as the original card applied it
        const reduction = Number(auto.dataset.reduction) || 0;
        const min = Number(auto.dataset.min) || sourceMin;
        const newAmount = Math.max(resolveDamage(autoTarget, { total: Number(total) || 0, ...sourceKind, minimum: min }).amount - reduction, 0);
        const diff = newAmount - (Number(auto.dataset.amount) || 0);
        if (!autoTarget || !diff || source.getFlag('sdm', 'damageUndone') || undone.includes(autoTarget.uuid)) continue;
        damageFixes.push({ target: autoTarget, amount: Math.abs(diff), heal: diff < 0 });
        const text = game.i18n.format(diff > 0 ? 'SDM.Card.DamageAdded' : 'SDM.Card.DamageReduced', {
          amount: Math.abs(diff),
          target: autoTarget.name,
          total: newAmount
        });
        // A correction of damage keeps the type's icon and color; giving life back is a heart
        const tagType = diff > 0 && sourceKind.type ? ` sdm-damage-type sdm-dmg-${foundry.utils.escapeHTML(sourceKind.type)}` : '';
        const tagIcon = diff < 0 ? 'fa-solid fa-heart' : sourceKind.type ? damageTypeIcon(sourceKind.type) : 'fa-solid fa-heart-crack';
        damageTag +=
          `<div class="sdm-card-tag info sdm-auto-damage${tagType}" data-line-id="${foundry.utils.randomID()}" data-target-uuid="${foundry.utils.escapeHTML(autoTarget.uuid)}" data-amount="${Math.abs(diff)}"${diff < 0 ? ' data-heal="1"' : ''}>` +
          `<i class="${foundry.utils.escapeHTML(tagIcon)}"></i> ${foundry.utils.escapeHTML(text)}` +
          ` <button type="button" data-action="sdmUndoDamage"><i class="fa-solid fa-rotate-left"></i> ${foundry.utils.escapeHTML($l10n('SDM.Card.Undo'))}</button></div>`;
      }
    }
    await createChatMessage({
      actor,
      content: cardWrap(
        cardHeader({ icon: 'fa-solid fa-dice-d6', color: 'amber', title: $l10n('SDM.FieldHeroDice'), chips }) +
          (await renderTemplate(templatePath('/chat/hero-dice-result'), templateData)) +
          strip +
          damageTag +
          renderTriggers(recheck.fired) +
          (actions ? `<div class="sdm-card-actions">${actions}</div>` : ''),
        { kind: 'hero' }
      ),
      flavor: '',
      rolls: [heroResultRoll],
      flags: {
        sdm: {
          isHeroResult: true,
          // The roll it changes hides its modifiers: this card does too (its faces, its breakdown)
          ...(flags?.sdm?.hiddenModifiers ? { hiddenModifiers: true } : {}),
          ...(flags?.sdm?.sourceMessage ? { heroOf: flags.sdm.sourceMessage } : {}),
          // Spending hero dice again on this result: the dice now and the original roll's flags
          ...(changedRoll ? { heroRoll: changedRoll.toJSON(), heroFlags: foundry.utils.deepClone(flags ?? {}) } : {}),
          ...(attackItem ? { attackItem } : {}),
          ...(areaHero ? { areaCard: areaHero.card, ...(areaHero.attackItem ? { attackItem: areaHero.attackItem } : {}) } : {})
        }
      }
    });
    if (areaHero) setTargets(areaHero.hits);

    for (const fix of damageFixes)
      // The hero dice card already says the difference: no life-change card of its own
      await changeLifeOf(fix.target, fix.amount, { heal: fix.heal, reason: fix.heal ? 'DamageFixed' : '', ...(fix.heal ? {} : { source: fixSource }), silent: true });
    if (recheck.fired.length) await runTriggerActions(recheck.fired, { actor: recheck.actor });

    if (flags && flags?.sdm?.save) {
      const { label, targetNumber, speaker, cardTitle = '', chips = [] } = flags.sdm.save;
      // A save against a condition: the new card says whether it sticks (equal: the sacrifice buttons)
      const against = check?.kind === 'save' && check.saveAgainst ? check.saveAgainst : null;
      await renderSaveResult(
        { roll: heroResultRoll, label, targetNumber },
        {
          fromHeroDice: true,
          speaker,
          cardTitle,
          chips,
          extraHtml: against ? saveAgainstHtml(against, saveOutcome(total, targetNumber), fromUuidSync(check.actor)) : ''
        }
      );
    }

    // A save against a condition whose outcome the hero dice changed: the condition follows (after the
    // new save card, so its message comes under it)
    if (check?.kind === 'save' && check.saveAgainst && originalRoll && Number.isFinite(check.target)) {
      await recheckSaveAgainst(check, saveOutcome(originalRoll?.total, check.target), saveOutcome(result?.total, check.target));
    }

    if (flags && flags?.sdm?.corruption) {
      const { speaker } = flags.sdm.corruption;
      await renderCorruptionResult(
        { roll: heroResultRoll },
        {
          fromHeroDice: true,
          speaker
        }
      );
    }

    if (flags && flags?.sdm?.reaction) {
      const { charismaOperator, speaker } = flags.sdm.reaction;
      await renderReactionResult(
        { roll: heroResultRoll, charismaOperator },
        {
          fromHeroDice: true,
          speaker
        }
      );
    }

    if (flags && flags?.sdm?.defeat) {
      const { selectedAbility, speaker } = flags.sdm.defeat;
      await renderDefeatResult(
        { roll: heroResultRoll, selectedAbility },
        {
          fromHeroDice: true,
          speaker
        }
      );
    }

    if (flags && flags?.sdm?.morale) {
      const { targetNumber, speaker } = flags.sdm.morale;
      await renderNPCMoraleResult(
        { roll: heroResultRoll, targetNumber },
        {
          fromHeroDice: true,
          speaker
        }
      );
    }

    if (flags && flags?.sdm?.usage) {
      const { label, target, speaker } = flags.sdm.usage;
      await renderUsageResult(
        { roll: heroResultRoll, label, target },
        {
          fromHeroDice: true,
          speaker
        }
      );
    }

    if (flags && flags?.sdm?.danger) {
      const { label, targetNumber, speaker } = flags.sdm.danger;
      await renderDangerResult(
        { roll: heroResultRoll, label, targetNumber },
        {
          fromHeroDice: true,
          speaker
        }
      );
    }

    if (flags && flags?.sdm?.groupChase) {
      const { label, speaker } = flags.sdm.groupChase;
      await renderGroupChaseResult(
        { roll: heroResultRoll, label },
        {
          fromHeroDice: true,
          speaker
        }
      );
    }

    if (flags && flags?.sdm?.relife) {
      const { label, speaker, cost, ability } = flags.sdm.relife;
      await renderRelifeResult(
        { roll: heroResultRoll, label, cost, ability },
        {
          fromHeroDice: true,
          speaker
        }
      );
    }
  }
}

/**
 * Consecutive natural 20s of the kept d20s after hero dice: each chain (an exploding d20 split in
 * segments) read in order — every segment's value after the hero dice, then its new explosions —
 * counting 20s until the first other result. The best chain counts.
 */
export function heroTwenties(keptDice = []) {
  const chains = new Map();
  for (const die of keptDice) {
    if (die?.faces !== 20) continue;
    const key = die.chainId ?? `die-${die.dieIndex}`;
    if (!chains.has(key)) chains.set(key, []);
    chains.get(key).push(die);
  }
  let best = 0;
  for (const segments of chains.values()) {
    segments.sort((a, b) => (a.segmentIndex ?? 0) - (b.segmentIndex ?? 0));
    // A die holding several results (not split in segments): its earlier results come first
    const sequence = segments.flatMap(die => [
      ...(die.originalResults ?? []).slice(0, -1).map(r => r.result),
      die.modifiedValue,
      ...(die.newExplosions ?? [])
    ]);
    let n = 0;
    for (const value of sequence) {
      if (value !== 20) break;
      n++;
    }
    best = Math.max(best, n);
  }
  return best;
}
