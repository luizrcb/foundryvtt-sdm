import { applyItemEffectToTargets, applyStatusToTargets, changeLifeOf, durationData, isUsable, putEffectsOnItemOf, useItem } from '../app/use-item.mjs';
import { saveDifficultyValue } from '../app/save-against.mjs';
import { ActorType, GearType, ItemStatusType, ItemType } from '../helpers/constants.mjs';
import { counterMax, resetCounters, stepCounter } from '../helpers/counters.mjs';
import { getItemIdentifier } from '../helpers/effectReferences.mjs';
import { getUsesCounter, refillUsesUpdate, setUsesLeftUpdate, usesLeft } from '../helpers/itemUses.mjs';
import { featureEnabled } from '../helpers/features.mjs';
import { hasAnyTag } from '../helpers/tags.mjs';
import { bondPartner, isBondMirror, isMirroredOn } from '../helpers/bonds.mjs';
import { $fmt, $l10n } from '../helpers/globalUtils.mjs';
import { pickItemOfKind, putEffectsOnItem } from '../helpers/itemEffects.mjs';
import { hasPowerAlbum, isUnarmedAttackItem } from '../helpers/itemUtils.mjs';
import { payCost, resourceLabel } from './boost.mjs';
import { numberValue, resolveFormula, rollAmount } from '../helpers/formulas.mjs';
import { applyChromatypeDice } from '../helpers/diceTheme.mjs';
import { isLightSource, isLit, lightItem, putOutLight, toggleLight } from '../helpers/lights.mjs';
import { summonAction } from '../helpers/summons.mjs';
import { noosphereAction } from '../helpers/noosphere.mjs';
import { damageKindOfItem, resolveDamage } from '../helpers/damage.mjs';
import { itemEffectSource } from '../helpers/visualThemes.mjs';
import { actionEffectIds } from '../helpers/effects.mjs';
import { announce } from '../integrations/systemHooks.mjs';

/**
 * Roll triggers of gear, highlighted on chat cards:
 *  - attack: natural N on the d20 (attacks are not tied to a weapon, so the readied items of the
 *    attacker are checked),
 *  - damage (that item's damage roll): total N, any die showing N, all dice at their maximum,
 *    all dice at 1, or two dice matching.
 * A weapon and its bearer are one for this: an attack or kill by one is the other's, and damage with
 * a mirrored copy of the weapon's gear is the weapon character's own (see helpers/bonds.mjs).
 */

const esc = text => foundry.utils.escapeHTML?.(String(text ?? '')) ?? String(text ?? '');

function activeResults(roll) {
  return (roll?.dice ?? []).flatMap(die => die.results.filter(r => r.active !== false).map(r => ({ value: r.result, faces: die.faces })));
}

function naturalD20(roll) {
  const d20 = (roll?.dice ?? []).find(die => die.faces === 20);
  return d20?.results.find(r => r.active !== false)?.result ?? null;
}

/** A trigger's number: a number, or a formula reading counters and other values (no dice). */
function triggerTarget(trigger, item) {
  return numberValue(trigger.value, { item, actor: item?.actor });
}

function matches(trigger, roll, { usageTarget = null, success = null } = {}, item = null) {
  const target = triggerTarget(trigger, item);
  // A value that is blank or not a number never matches
  const needsValue = ['natural', 'naturalAtLeast', 'naturalAtMost', 'total', 'totalAtLeast', 'totalAtMost', 'die'];
  if (target === null && needsValue.includes(trigger.condition)) return false;
  const results = activeResults(roll);
  const natural = naturalD20(roll);
  const total = Number(roll.total);
  switch (trigger.condition) {
    case 'natural':
      return natural === target;
    case 'naturalAtLeast':
      return natural !== null && natural >= target;
    case 'naturalAtMost':
      return natural !== null && natural <= target;
    case 'total':
      return total === target;
    case 'totalAtLeast':
      return total >= target;
    case 'totalAtMost':
      return total <= target;
    // Saves, defeat, attacks against a target: the roll's outcome (null when it has none)
    case 'always':
      return true;
    case 'success':
      return success === true;
    case 'failure':
      return success === false;
    // Usage rolls: a natural 13 is always running low; at or under the replenish score runs out
    case 'runningLow':
      return usageTarget !== null && total === 13;
    case 'runOut':
      return usageTarget !== null && total !== 13 && total <= usageTarget;
    case 'die':
      return results.some(r => r.value === target);
    case 'max':
      return results.length > 0 && results.every(r => r.value === r.faces);
    case 'min':
      return results.length > 0 && results.every(r => r.value === 1);
    case 'matching': {
      const values = results.map(r => r.value);
      return values.length > 1 && new Set(values).size < values.length;
    }
    default:
      return false;
  }
}

/** Does a roll fire a trigger's condition (natural N, total N, max…)? Used by world triggers too. */
export function rollMatches(trigger, roll, options = {}, item = null) {
  return matches(trigger, roll, options, item);
}

/** Items whose triggers watch the actor's own rolls: readied gear, and all traits and burdens. */
function watchingItems(actor) {
  return (actor?.items ?? []).filter(item =>
    item.type === ItemType.GEAR ? !!item.system.readied : [ItemType.TRAIT, ItemType.BURDEN].includes(item.type)
  );
}

/**
 * The partner's items whose triggers also watch this actor's rolls: traits, burdens and gear that is
 * not mirrored here (a mirrored copy carries those triggers already), and no mirrors of its own.
 */
function partnerWatchItems(actor, partner) {
  return watchingItems(partner).filter(item => !isBondMirror(item) && !isMirroredOn(actor, item));
}

/** Triggers among these items for a roll not tied to an item (no actor check: a pair's items are one). */
function holdersTriggers(
  items,
  rollKind,
  roll,
  { attack = '', ability = '', success = null, chosen = null } = {}
) {
  const fired = [];
  for (const item of items) {
    for (const trigger of itemTriggers(item)) {
      if (trigger.roll !== rollKind) continue;
      // Attacks: whose attack fires it ("From" — the item it is made with, chosen in the attack dialog)
      if (rollKind === 'attack' && !attackFromMatches(item, trigger, chosen)) continue;
      // Attacks with an album: only with that power (by name), the album's selected one
      if (rollKind === 'attack' && trigger.power && !albumPowerMatches(chosen, trigger.power)) continue;
      // An NPC's single attack ('attack') fires the triggers of any attack type (its weapon decides)
      if (rollKind === 'attack' && trigger.attack && attack && attack !== 'attack' && trigger.attack !== attack) continue;
      if (['save', 'ability'].includes(rollKind) && trigger.ability && ability && trigger.ability !== ability) continue;
      if (matches(trigger, roll, { success }, item)) fired.push({ item, trigger });
    }
  }
  return fired;
}

/**
 * Triggers of a roll not tied to an item (attack, save, ability check, defeat): the actor's readied
 * gear, traits and burdens. Filters: the kind of attack, the ability ('' = any).
 */
export function actorTriggers(actor, rollKind, roll, { attack = '', ability = '', success = null, withItem = '' } = {}) {
  if (!featureEnabled('triggers')) return [];
  const chosen = rollKind === 'attack' && withItem ? actor.items.get(withItem) ?? null : null;
  return holdersTriggers(watchingItems(actor), rollKind, roll, { attack, ability, success, chosen });
}

/**
 * Event triggers (helpers/life-events.mjs) of an actor's readied gear, traits and burdens: on a kill,
 * on its death, when an attack hits it (filtered by the attack's kind: melee, ranged…). A kill by one
 * of a weapon and its bearer is a kill by the other: its traits and burdens count too.
 */
export function eventTriggers(actor, kind, { attack = '' } = {}) {
  const fired = [];
  if (!actor || !featureEnabled('triggers')) return fired;
  const holders = [...watchingItems(actor)];
  const partner = kind === 'kill' ? bondPartner(actor) : null;
  if (partner) holders.push(...partnerWatchItems(actor, partner));
  for (const item of holders) {
    for (const trigger of itemTriggers(item)) {
      if (trigger.roll !== kind) continue;
      if (kind === 'hit' && trigger.attack && attack && attack !== 'attack' && trigger.attack !== attack) continue;
      fired.push({ item, trigger });
    }
  }
  return fired;
}

/** Post the fired event triggers on the chat and run their actions (`targets`: who they act on). */
export async function fireEventTriggers(fired, actor, { targets = null } = {}) {
  if (!fired.length) return;
  await ChatMessage.create({ speaker: ChatMessage.getSpeaker({ actor }), content: renderTriggers(fired, { targets }) });
  await runTriggerActions(fired, { actor, targets });
}

/** An attack made with an album (or gear with the album feature) uses its selected power: is it `name`? */
function albumPowerMatches(chosen, name) {
  const powers = chosen?.system?.powers;
  if (!Array.isArray(powers) || !powers.length) return false;
  const current = powers[chosen.system.powers_current_index || 0] ?? powers[0];
  return `${current?.name ?? ''}`.trim().toLowerCase() === `${name}`.trim().toLowerCase();
}

/**
 * Does an attack made with `chosen` (null: none chosen, "—") fire this trigger held by `holder`?
 * From "this item" (the default): on a weapon / power, only an attack made with it (or with none
 * chosen); on other gear, traits and burdens, any attack. "Any item": any attack. "The item…": an
 * attack made with that item (by identifier). "Unarmed": an attack made with Unarmed Damage.
 */
function attackFromMatches(holder, trigger, chosen) {
  switch (trigger.from || '') {
    case 'any':
      return true;
    case 'item':
      return !!chosen && !!trigger.from_item && getItemIdentifier(chosen) === trigger.from_item;
    case 'unarmed':
      return !!chosen && isUnarmedAttackItem(chosen);
    default:
      return isAttackGear(holder) ? !chosen || chosen.id === holder.id : true;
  }
}

/** Gear an attack can be made with: weapons (or the weapon feature), powers and power albums. */
function isAttackGear(item) {
  if (item.type !== ItemType.GEAR) return false;
  const type = item.system?.type;
  return type === 'weapon' || type === 'power' || type === 'power_album' || !!item.system?.features?.has?.('weapon');
}

/**
 * Triggers of an attack, for that kind of attack (melee, ranged, fantascience, oldtech). Made with a
 * chosen item (`withItem`), the other weapons and powers are left out; other gear, traits and burdens
 * still watch it. A weapon and its bearer attack as one: the partner's traits, burdens and gear that
 * is not mirrored here count too.
 */
export function attackTriggers(actor, roll, attack = '', success = null, { withItem = '' } = {}) {
  const fired = actorTriggers(actor, 'attack', roll, { attack, success, withItem });
  if (!featureEnabled('triggers')) return fired;
  const partner = bondPartner(actor);
  if (!partner) return fired;
  const chosen = withItem ? actor.items.get(withItem) ?? null : null;
  const theirs = holdersTriggers(partnerWatchItems(actor, partner), 'attack', roll, {
    attack,
    success,
    chosen
  });
  return fired.concat(theirs);
}

/** Does this trigger (held by `holder`) watch the rolls of `item`? ("From": this item, any item, one item) */
function watchesItem(trigger, holder, item) {
  const from = trigger.from || '';
  if (from === 'any') return true;
  if (from === 'item') return !!trigger.from_item && trigger.from_item === getItemIdentifier(item);
  return holder.id === item.id;
}

/**
 * Triggers of one item's roll: damage, power (an album's power: `power` is its name) or usage
 * (`usageTarget` is the replenish score). The item's own triggers, and those of the actor's readied
 * gear, traits and burdens that watch this item (or any item). A mirrored copy of the weapon's gear
 * is the weapon character's own: its traits, burdens and gear that is not mirrored here count too.
 */
export function itemRollTriggers(item, rollKind, roll, { power = '', ...options } = {}) {
  if (!featureEnabled('triggers') || !item) return [];
  const name = `${power ?? ''}`.trim().toLowerCase();
  const holders = [item, ...watchingItems(item.actor).filter(other => other.id !== item.id)];
  const partner = isBondMirror(item) ? bondPartner(item.actor) : null;
  if (partner) holders.push(...partnerWatchItems(item.actor, partner));
  const fired = [];
  for (const holder of holders) {
    for (const trigger of itemTriggers(holder)) {
      if (trigger.roll !== rollKind || !watchesItem(trigger, holder, item)) continue;
      if (rollKind === 'power' && trigger.power && name && trigger.power.trim().toLowerCase() !== name) continue;
      // A consumable's Use has no roll: it always fires
      if (rollKind === 'use' || matches(trigger, roll, options, holder)) fired.push({ item: holder, trigger });
    }
  }
  return fired;
}

/** Triggers of an item's damage roll. */
export function damageTriggers(item, roll) {
  return itemRollTriggers(item, 'damage', roll);
}

/**
 * What fired triggers do besides their text (each optional): draw a roll table, put one of the
 * item's effects on the targets (temporary, like Use), wear the item, step one of its counters.
 */
let chainDepth = 0;
const MAX_CHAIN = 3;

export async function runTriggerActions(fired, { actor, targets = null, overcharged = false } = {}) {
  const list = withTheirTargets(fired, targets);
  if (!list.length) return;
  // Actions can roll again (a power, a usage roll…): stop long chains and loops
  if (chainDepth >= MAX_CHAIN) return;
  chainDepth++;
  try {
    const ready = list
      .filter(entry => overchargeFits(entry.trigger, overcharged))
      .map(entry => ({ ...entry, trigger: withOvercharge(entry.trigger, overcharged) }))
      .map(entry => withLevelTargets(entry, actor, targets))
      .filter(Boolean);
    await runActions(await chooseAmong(ready), { actor, targets });
  } finally {
    chainDepth--;
  }
}

/** Fired only when overcharged ('only'), only when not ('not'), or either way. */
function overchargeFits(trigger, overcharged) {
  if (trigger?.overcharged === 'only') return !!overcharged;
  if (trigger?.overcharged === 'not') return !overcharged;
  return true;
}

const levelOf = actor => Number(actor?.system?.level) || 0;

/**
 * A trigger limited to targets of a lower level than the one who rolled, or than its bond partner (a
 * bearer striking for its weapon: Doombringer): it acts on those only, and not at all when none is.
 */
function withLevelTargets(entry, actor, targets) {
  const mode = entry?.trigger?.target_level;
  if (!mode) return entry;
  const roller = actor ?? entry.item?.actor;
  const reference = mode === 'below_partner' ? bondPartner(roller) : roller;
  if (!reference) return null;
  const level = levelOf(reference);
  const lower = [...(targets ?? game.user?.targets ?? [])].map(target => target?.actor ?? target).filter(target => target && levelOf(target) < level);
  return lower.length ? { ...entry, targets: lower } : null;
}

/**
 * Triggers limited to targets with one of their tags (a hit against the undead): the others are left
 * out. With no tags the trigger is the same for anyone; the targets are the ones given, else the
 * user's.
 */
function withTheirTargets(fired = [], targets = null) {
  const list = fired ?? [];
  return list.filter(entry => {
    const tags = [...(entry?.trigger?.target_tags ?? [])];
    if (!tags.length) return true;
    const actors = [...(targets ?? game.user?.targets ?? [])].map(target => target?.actor ?? target).filter(Boolean);
    return actors.some(actor => hasAnyTag(actor, tags));
  });
}

/** A trigger that does nothing this time: its summon count comes to 0 ("1 - @overcharged" when overcharged). */
function switchedOff(trigger) {
  if (!trigger.summon && !trigger.summon_raise) return false;
  const count = `${trigger.summon_count ?? ''}`.trim();
  return !!count && numberValue(count) === 0;
}

/**
 * Triggers with the same *Ask between* name are one choice: those not switched off are offered to the roller
 * (by their text), and only the one picked runs (one left: it runs; closed: none of them).
 */
async function chooseAmong(fired) {
  const groups = new Map();
  for (const entry of fired) {
    const key = `${entry.trigger.choose ?? ''}`.trim();
    if (!key) continue;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(entry);
  }
  if (!groups.size) return fired;
  const dropped = new Set();
  for (const [key, entries] of groups) {
    const live = entries.filter(entry => !switchedOff(entry.trigger));
    for (const entry of entries) if (!live.includes(entry)) dropped.add(entry);
    if (live.length <= 1) continue;
    const options = live.map((entry, index) => `<option value="${index}">${esc(entry.trigger.text || entry.item.name)}</option>`).join('');
    const picked = await foundry.applications.api.DialogV2.prompt({
      window: { title: key },
      content: `<div class="form-group"><select name="choice">${options}</select></div>`,
      ok: { label: 'SDM.Trigger.ChooseGo', callback: (event, button) => button.form.elements.choice.value },
      rejectClose: false
    });
    for (const [index, entry] of live.entries()) if (picked === null || picked === undefined || Number(picked) !== index) dropped.add(entry);
  }
  return fired.filter(entry => !dropped.has(entry));
}

/**
 * The trigger with @overcharged in its formulas read as 1 (the power was overcharged) or 0, so a
 * summon count "1 + @overcharged" or a level "@level + 2 * @overcharged" grows when overcharged.
 */
function withOvercharge(trigger, overcharged) {
  if (!trigger) return trigger;
  const value = overcharged ? '1' : '0';
  // Kept for the actions that copy effects (an effect put on an item reads it then)
  let changed = overcharged ? { ...trigger, _overcharged: true } : null;
  for (const [key, field] of Object.entries(trigger)) {
    if (typeof field !== 'string' || !field.includes('@overcharged')) continue;
    changed ??= { ...trigger };
    changed[key] = field.replaceAll('@overcharged', value);
  }
  return changed ?? trigger;
}

/** The effects an action copies: its list, or the older single one (a comma string reads as ids). */
function triggerEffectIds(trigger) {
  return actionEffectIds(trigger);
}

// `targets`: the roll's own target (a damage roll from the card of an attack that hit it), used instead
// of the user's targeted tokens, which may have changed or be empty by then
async function runActions(fired, { actor, targets = null } = {}) {
  const allTargets = targets;
  for (const { item, trigger, delta = 0, targets: ownTargets = null } of fired) {
    // A trigger limited to some of the targets (lower level) acts on those only
    const targets = ownTargets ?? allTargets;
    // Counter / charge triggers can scale their add and spend amounts by the size of the change
    const times = trigger.by_change && delta ? Math.abs(delta) : 1;
    try {
      // A cost is paid first (once, whatever the change); unpaid or declined, the actions are skipped
      if (!(await payTriggerCost(item, trigger, actor ?? item.actor))) continue;
      if (trigger.table) {
        const table = await fromUuid(trigger.table);
        if (table?.documentName === 'RollTable') await table.draw();
      }
      // The effects it copies: one or more (the older single `effect` still reads)
      for (const effectId of triggerEffectIds(trigger)) {
        if (trigger.effect_target === 'item') {
          await effectOnItemAction(item, actor ?? item.actor, trigger, targets, effectId);
        } else {
          await applyItemEffectToTargets(item, effectId, actor ?? item.actor, {
            self: trigger.effect_target === 'self',
            targets: trigger.effect_target === 'self' ? null : targets,
            duration: durationData(trigger.effect_duration, trigger.effect_duration_units),
            save: trigger.effect_save ? { ability: trigger.effect_save_ability ?? '', difficulty: saveDifficultyValue(trigger.effect_save_difficulty, trigger.effect_save_target), source: item.name } : null
          });
        }
      }
      if (trigger.status) {
        await applyStatusToTargets(trigger.status, actor ?? item.actor, {
          self: trigger.status_target === 'self',
          targets: trigger.status_target === 'self' ? null : targets,
          remove: trigger.status_mode === 'remove',
          onlyIf: trigger.status_if ?? '',
          duration: await statusDuration(trigger, item, actor ?? item.actor),
          save: trigger.status_mode !== 'remove' && trigger.status_save
            ? { ability: trigger.status_save_ability ?? '', difficulty: saveDifficultyValue(trigger.status_save_difficulty, trigger.status_save_target), source: item.name }
            : null
        });
      }
      if (trigger.wear) await wearItem(item, trigger.wear);
      const roller = actor ?? item.actor;
      // The counter of this item, or of its owner
      const counterDoc = trigger.counter_scope === 'actor' ? item.actor ?? roller : item;
      if (trigger.counter && counterDoc?.system?.counters?.[trigger.counter]) {
        const mode = trigger.counter_mode || 'add';
        if (mode === 'reset') await resetCounters(counterDoc, { key: trigger.counter });
        // The step is a number or a formula (dice and references allowed)
        const amount = ctx => rollAmount(trigger.counter_step, { item, actor: roller, ...ctx }).then(r => r.total);
        if (mode === 'set') await setCounter(counterDoc, trigger.counter, await amount({ fallback: 0 }));
        else await stepCounter(counterDoc, trigger.counter, (await amount({ fallback: 1 })) * times);
      }
      if (trigger.light && featureEnabled('lights')) await lightAction(item, roller, trigger);
      if (trigger.charges_mode) await chargesAction(item, roller, trigger, times);
      if (trigger.boost_item) await boostAction(item, roller, trigger);
      if (trigger.use) await useAction(item, roller, trigger);
      if (trigger.cast) await castAction(item, roller, trigger);
      if (trigger.life_mode) await lifeAction(item, roller, trigger, targets, times);
      if (trigger.purge) await purgeAction(item, roller, trigger, targets);
      if (trigger.ability_damage) await abilityDamageAction(item, roller, trigger, targets, times);
      if (trigger.dispel) await dispelAction(item, roller, trigger, targets);
      if (trigger.revive) await reviveAction(item, roller);
      if (`${trigger.roll_formula ?? ''}`.trim()) await rollAction(item, roller, trigger);
      if (`${trigger.hero_dice ?? ''}`.trim()) await heroDiceAction(item, roller, trigger, times);
      if (trigger.animate) await animateAction(item, roller, trigger);
      if (trigger.noosphere) await noosphereAction(roller, trigger.noosphere);
      if (trigger.summon || trigger.summon_raise) await summonAction(item, roller, trigger);
      if (`${trigger.create_item ?? ''}`.trim()) await createItemAction(item, roller, trigger, times);
    } catch (error) {
      console.error('SDM | Trigger action failed', error);
    }
  }
}

/** Pay a trigger's cost (asking first if set); false when it is declined or cannot be paid. */
async function payTriggerCost(item, trigger, actor) {
  if (!actor) return true;
  // Asked with nothing to pay: a choice to make (the weapon may revive its bearer)
  if (!trigger.cost_resource) {
    if (!trigger.cost_ask) return true;
    const confirmed = await foundry.applications.api.DialogV2.confirm({
      window: { title: item.name },
      content: `<p>${esc($fmt('SDM.Trigger.AskQuestion', { item: item.name }))}</p>${trigger.text ? `<p><i>${esc(trigger.text)}</i></p>` : ''}`,
      rejectClose: false
    });
    if (!confirmed) {
      await ChatMessage.create({
        speaker: ChatMessage.getSpeaker({ actor }),
        content: `<p><i class="fa-solid fa-ban"></i> ${esc($fmt('SDM.Trigger.AskDeclined', { item: item.name }))}</p>`
      });
      return false;
    }
    return true;
  }
  const cost = `${trigger.cost ?? ''}`.trim() || '1';
  // Shown with counter references as their current values ("pay 3 life"); rolled only when paid
  const shownCost = resolveFormula(cost, { item, actor }) || cost;
  const resource = resourceLabel(trigger.cost_resource);
  const skip = key =>
    ChatMessage.create({
      speaker: ChatMessage.getSpeaker({ actor }),
      content: `<p><i class="fa-solid fa-ban"></i> ${esc($fmt(key, { item: item.name, cost: shownCost, resource }))}</p>`
    });
  if (trigger.cost_ask) {
    const question = $fmt('SDM.Trigger.CostQuestion', { item: item.name, cost: shownCost, resource });
    const confirmed = await foundry.applications.api.DialogV2.confirm({
      window: { title: item.name },
      content: `<p>${esc(question)}</p>${trigger.text ? `<p><i>${esc(trigger.text)}</i></p>` : ''}`,
      rejectClose: false
    });
    if (!confirmed) {
      await skip('SDM.Trigger.CostDeclined');
      return false;
    }
  }
  const paid = await payCost(actor, { resource: trigger.cost_resource, cost, item });
  if (paid === null) {
    await skip('SDM.Trigger.CostUnpaid');
    return false;
  }
  return true;
}

/**
 * An item's triggers: its own, then those of its installed mods (enabled mod effects with triggers),
 * so a mod's "on hit" works on whatever item it is put on.
 */
export function itemTriggers(item) {
  // An attuned item's special abilities (its triggers) wait until it becomes a hallmark
  if (item?.system?.features?.has?.('attune') && !item.system?.is_hallmark) return [];
  const own = item?.system?.triggers ?? [];
  const mods = (item?.effects?.contents ?? [])
    // Mods, and effects put on the item (oil on a blade, Imbue Edge): their triggers join the item's
    .filter(effect => (effect.system?.isItemMod || effect.getFlag?.('sdm', 'onItem')) && !effect.disabled && effect.system.triggers?.length)
    .flatMap(effect => effect.system.triggers);
  return mods.length ? [...own, ...mods] : own;
}

/** An item picked in a trigger: '@self' (the item holding the trigger) or an identifier on the actor. */
export function resolveTriggerItem(holder, actor, value, accept = () => true) {
  if (!value) return null;
  if (value === '@self') return accept(holder) ? holder : null;
  const candidates = (actor?.items ?? []).filter(item => getItemIdentifier(item) === value && accept(item));
  // Readied ones first (several items can share a name)
  return candidates.find(item => item.system?.readied) ?? candidates[0] ?? null;
}

function missingItem(holder, value) {
  ui.notifications.warn($fmt('SDM.Trigger.MissingItem', { item: holder.name, target: value === '@self' ? holder.name : value }));
}

export function isCastable(item) {
  return !!item && (item.system?.type === GearType.POWER || hasPowerAlbum(item));
}

/** Light, put out or toggle an item's light (the light rules apply: readied, charges, usage roll). */
async function lightAction(holder, actor, trigger) {
  const target = resolveTriggerItem(holder, actor, trigger.light_item || '@self', isLightSource);
  if (!target) return missingItem(holder, trigger.light_item || '@self');
  if (trigger.light === 'put_out') return putOutLight(target.actor, { itemId: target.id });
  // Flare: lit for a while (it goes out on its own)
  if (trigger.light === 'flare') {
    return lightItem(target, { duration: durationData(trigger.light_duration, trigger.light_duration_units || 'rounds') });
  }
  if (trigger.light === 'light') return isLit(target) ? null : lightItem(target);
  return toggleLight(target);
}

/** Heal or damage the targets (the user's targeted tokens) or the one who rolled. */
async function lifeAction(holder, actor, trigger, targets, times = 1) {
  const { total } = await rollAmount(trigger.life_amount || '1', { item: holder, actor, fallback: 1 });
  const amount = total * times;
  if (amount <= 0) return;
  const actors =
    trigger.life_target === 'self'
      ? [actor].filter(Boolean)
      : (targets ?? [...game.user.targets]).map(target => target?.actor ?? target).filter(Boolean);
  if (!actors.length) {
    ui.notifications.warn($fmt('SDM.Trigger.NoTargets', { item: holder.name }));
    return;
  }
  const heal = trigger.life_mode === 'heal';
  // Damage is the item's (its power's for a power roll): each target's resistance to it applies, and
  // the hit looks and sounds like the item
  const kind = heal ? { type: '', ignores: '' } : damageKindOfItem(holder, { power: trigger.roll === 'power' });
  const source = { ...itemEffectSource(holder), ...(kind.type ? { damageType: kind.type } : {}) };
  for (const target of actors) {
    const dealt = kind.type ? resolveDamage(target, { total: amount, ...kind }).amount : amount;
    await changeLifeOf(target, dealt, { heal, reason: holder.name, source });
  }
}

/**
 * Ability damage: lower one ability of the targets (or the one who rolled) by an amount, never
 * below 0. 'choose': the roller picks the ability. Characters only (NPCs have no ability scores).
 */
async function abilityDamageAction(holder, actor, trigger, targets, times = 1) {
  const actors = (
    trigger.ability_damage_target === 'self'
      ? [actor]
      : (targets ?? [...game.user.targets]).map(target => target?.actor ?? target)
  ).filter(target => target?.system?.abilities);
  if (!actors.length) {
    ui.notifications.warn($fmt('SDM.Trigger.NoTargets', { item: holder.name }));
    return;
  }
  let ability = trigger.ability_damage;
  if (ability === 'choose') {
    const options = Object.entries(CONFIG.SDM.abilities)
      .map(([key, label]) => `<option value="${key}">${esc($l10n(label))}</option>`)
      .join('');
    ability = await foundry.applications.api.DialogV2.prompt({
      window: { title: holder.name },
      content: `<p>${esc($l10n('SDM.Trigger.AbilityDamageChoose'))}</p><select name="ability">${options}</select>`,
      ok: { label: $l10n('SDM.Trigger.AbilityDamage'), callback: (event, button) => button.form.elements.ability.value },
      rejectClose: false
    });
    if (!ability) return;
  }
  const { total } = await rollAmount(trigger.ability_damage_amount || '1', { item: holder, actor, fallback: 1 });
  const amount = total * times;
  if (amount <= 0) return;
  const { damageAbilityOf } = await import('../app/use-item.mjs');
  for (const target of actors) await damageAbilityOf(target, ability, amount, holder.name, { permanent: !!trigger.ability_damage_permanent });
}

/**
 * Dispel: end a power or enchantment on the targets (or the one who rolled): an effect a power put
 * there (its origin is a power, an album or a gear with powers). More than one: the roller picks.
 */
async function dispelAction(holder, actor, trigger, targets) {
  const actors =
    trigger.dispel === 'self'
      ? [actor].filter(Boolean)
      : (targets ?? [...game.user.targets]).map(target => target?.actor ?? target).filter(Boolean);
  if (!actors.length) {
    ui.notifications.warn($fmt('SDM.Trigger.NoTargets', { item: holder.name }));
    return;
  }
  const fromPower = effect => {
    const origin = effect.origin ? fromUuidSync(effect.origin) : null;
    const item = origin?.documentName === 'Item' ? origin : origin?.parent?.documentName === 'Item' ? origin.parent : null;
    return !!item && item !== holder && (item.system?.type === GearType.POWER || hasPowerAlbum(item));
  };
  const choices = actors.flatMap(target => target.effects.filter(fromPower).map(effect => ({ target, effect })));
  if (!choices.length) {
    await ChatMessage.create({
      speaker: ChatMessage.getSpeaker({ actor }),
      content: `<p><i class="fa-solid fa-ban"></i> ${esc($fmt('SDM.Trigger.DispelNone', { item: holder.name }))}</p>`
    });
    return;
  }
  let picked = choices[0];
  if (choices.length > 1) {
    const options = choices.map(({ target, effect }, index) => `<option value="${index}">${esc(`${effect.name} (${target.name})`)}</option>`).join('');
    const index = await foundry.applications.api.DialogV2.prompt({
      window: { title: holder.name },
      content: `<p>${esc($l10n('SDM.Trigger.DispelChoose'))}</p><select name="effect">${options}</select>`,
      ok: { label: $l10n('SDM.Trigger.Dispel'), callback: (event, button) => button.form.elements.effect.value },
      rejectClose: false
    });
    if (index === null || index === undefined) return;
    picked = choices[Number(index)];
  }
  const { target, effect } = picked;
  const name = effect.name;
  if (!target.isOwner && !game.users.activeGM) return ui.notifications.warn($l10n('SDM.ErrorNoActiveGM'));
  const { deleteEffectsOf } = await import('../app/use-item.mjs');
  await deleteEffectsOf(target, [effect.id]);
  await ChatMessage.create({
    speaker: ChatMessage.getSpeaker({ actor }),
    content: `<p><i class="fa-solid fa-wand-magic"></i> ${esc($fmt('SDM.Trigger.DispelChat', { effect: name, actor: target.name, item: holder.name }))}</p>`
  });
}

/** Revive: the one who rolled comes back from death (dead and unconscious off, full life). */
async function reviveAction(holder, actor) {
  if (!actor || !actor.isOwner) return;
  for (const status of ['dead', 'unconscious']) {
    if (actor.statuses?.has?.(status)) await actor.toggleStatusEffect(status, { active: false });
  }
  const max = Number(actor.system?.life?.max) || 1;
  await actor.update({ 'system.life.value': max });
  await ChatMessage.create({
    speaker: ChatMessage.getSpeaker({ actor }),
    content: `<p><i class="fa-solid fa-heart-pulse"></i> ${esc($fmt('SDM.Trigger.ReviveChat', { actor: actor.name, item: holder.name }))}</p>`
  });
}

/** Purge the targets (or the one who rolled) of consumables: the effects they copied go. */
async function purgeAction(holder, actor, trigger, targets) {
  const actors =
    trigger.purge === 'self'
      ? [actor].filter(Boolean)
      : (targets ?? [...game.user.targets]).map(target => target?.actor ?? target).filter(Boolean);
  if (!actors.length) {
    ui.notifications.warn($fmt('SDM.Trigger.NoTargets', { item: holder.name }));
    return;
  }
  const { purgeConsumables } = await import('../app/use-item.mjs');
  for (const target of actors) await purgeConsumables(target, holder.uuid);
}

/** Roll a formula to chat (it can read counters and other values). */
async function rollAction(holder, actor, trigger) {
  const owner = actor ?? holder.actor;
  const roll = await new Roll(resolveFormula(trigger.roll_formula, { item: holder, actor: owner }), owner?.getRollData?.() ?? {}).evaluate();
  await applyChromatypeDice(roll).toMessage({ speaker: ChatMessage.getSpeaker({ actor: owner }), flavor: holder.name });
}

/** The one who rolled gains hero dice (or loses them, negative), between 0 and the maximum. */
async function heroDiceAction(holder, actor, trigger, times = 1) {
  if (actor?.type !== ActorType.CHARACTER || !actor.isOwner) return;
  const { total } = await rollAmount(trigger.hero_dice, { item: holder, actor, fallback: 0 });
  const change = total * times;
  if (!change) return;
  const value = Number(actor.system.hero_dice?.value) || 0;
  const max = Number(actor.system.hero_dice?.max) || 0;
  const next = Math.min(Math.max(value + change, 0), max);
  if (next !== value) await actor.update({ 'system.hero_dice.value': next });
}

/**
 * Create an item on the one who rolled: a copy of the one the action names (a skill lemma, a seed).
 * Its name follows the action's pattern: "{name}" asks for it ("Lemma: {name}" → "Lemma: Lock-picking");
 * an item that grants a skill takes the asked name as the skill's.
 */
async function createItemAction(holder, actor, trigger, times = 1) {
  if (!actor?.isOwner) return;
  const source = await fromUuid(`${trigger.create_item}`.trim());
  if (!(source instanceof Item)) return ui.notifications.warn($l10n('SDM.Trigger.CreateItemMissing'));
  const pattern = `${trigger.create_name ?? ''}`.trim();
  let asked = '';
  if (pattern.includes('{name}')) {
    const esc = foundry.utils.escapeHTML;
    asked = await foundry.applications.api.DialogV2.prompt({
      window: { title: holder?.name ?? source.name },
      content: `<label class="sdm-create-item-name">${esc($fmt('SDM.Trigger.CreateItemAsk', { pattern }))}<input type="text" name="name" autofocus /></label>`,
      ok: { label: $l10n('SDM.Trigger.CreateItemOk'), callback: (event, button) => `${button.form.elements.name.value ?? ''}`.trim() },
      rejectClose: false
    });
    if (!asked) return;
  }
  const data = source.toObject();
  delete data._id;
  delete data.folder;
  delete data.sort;
  delete data.ownership;
  if (data._stats) data._stats = { compendiumSource: source.uuid };
  if (pattern) data.name = pattern.replace(/\{name\}/g, asked);
  if (asked && data.system?.skill_grant?.enabled) data.system.skill_grant.name = asked;
  const count = Math.max(1, Math.min(Number(times) || 1, 20));
  await actor.createEmbeddedDocuments('Item', Array.from({ length: count }, () => foundry.utils.deepClone(data)));
  ui.notifications.info($fmt('SDM.Trigger.CreateItemDone', { item: data.name, actor: actor.name }));
}

/** Animate or deanimate an animated item: the Referee does it, a player asks (or animates, with token rights). */
async function animateAction(holder, actor, trigger) {
  const { animateItem, deanimateItem, isAnimatable, requestAnimation, requestDeanimation } = await import('../helpers/animatedItems.mjs');
  const target = resolveTriggerItem(holder, actor, trigger.animate_item || '@self', isAnimatable);
  if (!target) return missingItem(holder, trigger.animate_item || '@self');
  const active = !!target.system.animation?.active;
  if (trigger.animate === 'animate' && !active) return game.user.isGM ? animateItem(target) : requestAnimation(target);
  if (trigger.animate === 'deanimate' && active) return game.user.isGM ? deanimateItem(target) : requestDeanimation(target);
}

/** Items whose charges a trigger can change: charges, or uses kept in a counter. */
export function hasCharges(item) {
  return !!item?.system?.features?.has?.('charges') || !!getUsesCounter(item);
}

/**
 * Spend, add or set charges (or the uses of the item's uses counter), never below 0 or above the
 * maximum. Like spending elsewhere: one left of several is running low, none is run out, and getting
 * charges back clears the mark (items with replenish keep the marks of their usage rolls).
 */
/**
 * A temporary boost on an item (its next damage roll): multiplier, extra damage and/or die steps,
 * lasting until its next attack or some rounds. Paid once by the trigger, if it has a cost.
 */
async function boostAction(holder, actor, trigger) {
  const target = resolveTriggerItem(holder, actor, trigger.boost_item || '@self', item => item?.type === ItemType.GEAR);
  if (!target) return missingItem(holder, trigger.boost_item || '@self');
  const boost = {
    multiplier: Math.max(Number(trigger.boost_multiplier) || 0, 0),
    extra: `${trigger.boost_extra ?? ''}`.trim(),
    steps: Math.max(Number(trigger.boost_steps) || 0, 0),
    step_max: trigger.boost_step_max || '',
    note: `${trigger.boost_note ?? ''}`.trim()
  };
  if (boost.multiplier <= 1 && !boost.extra && !boost.steps) {
    ui.notifications.warn($fmt('SDM.Trigger.BoostNothing', { item: holder.name }));
    return;
  }
  const lasts = trigger.boost_lasts === 'rounds' ? 'rounds' : 'attack';
  const rounds = Math.max(Number(trigger.boost_rounds) || 1, 1);
  const duration = lasts === 'rounds' ? durationData(rounds, 'rounds') : null;
  await putEffectsOnItem(
    target,
    [
      {
        name: $fmt('SDM.Boost.EmpoweredName', { name: target.name }),
        img: target.img,
        system: { changes: [] },
        flags: { sdm: { boost } }
      }
    ],
    { duration, source: holder.name, until: lasts === 'attack' ? 'attack' : '' }
  );
}

async function chargesAction(holder, actor, trigger, times = 1) {
  if (trigger.charges_of === 'quantity') return quantityAction(holder, actor, trigger, times);
  const target = resolveTriggerItem(holder, actor, trigger.charges_item || '@self', hasCharges);
  if (!target) return missingItem(holder, trigger.charges_item || '@self');
  // "Set" uses the number as it is; spend / add follow the size of the change when asked
  const { total } = await rollAmount(trigger.charges_amount, { item: holder, actor, fallback: 0 });
  const base = Math.max(total, 0);
  const amount = trigger.charges_mode === 'set' ? base : base * times;
  const next = current => (trigger.charges_mode === 'set' ? amount : trigger.charges_mode === 'add' ? current + amount : current - amount);

  // Uses kept in a counter: the counter follows, and its marks are set when it changes
  if (getUsesCounter(target)) {
    const left = usesLeft(target);
    const update = setUsesLeftUpdate(target, next(left === Infinity ? 0 : left));
    if (update && Object.keys(update).length) await target.update(update);
    return;
  }

  const system = target.system;
  const max = Number(system.charges?.max) || 0;
  let value = Math.max(next(Number(system.charges?.value) || 0), 0);
  if (max > 0) value = Math.min(value, max);
  const update = {};
  if (value !== system.charges?.value) update['system.charges.value'] = value;
  if (!system.features?.has?.('replenish')) {
    const resources = value === 0 ? 'run_out' : value === 1 && max > 1 ? 'running_low' : '';
    if (resources !== (system.resources ?? '')) update['system.resources'] = resources;
  }
  if (Object.keys(update).length) await target.update(update);
}

/** A condition's duration: a number or a formula (1d6 rounds) rolled now; blank: until removed. */
async function statusDuration(trigger, item, actor) {
  const formula = `${trigger.status_duration ?? ''}`.trim();
  if (!formula) return null;
  const { total } = await rollAmount(formula, { item, actor, fallback: 0 });
  return durationData(total, trigger.status_duration_units);
}

/** Put one of the holder's effects on an item (it changes that item), for a time or until removed. */
async function effectOnItemAction(holder, actor, trigger, targets = null, effectId = '') {
  const which = trigger.effect_item || '@self';
  let target;
  if (which === '@pick' || which === '@pickWeapon') {
    // Picked now: one of the targets' items (none targeted: the user's own)
    const owners = targets?.length ? targets : [...new Set([...(game.user.targets ?? [])].map(token => token.actor).filter(Boolean))];
    target = await pickItemOfKind(holder, which === '@pickWeapon' ? 'weapon' : 'any', owners.length ? owners : [actor]);
    if (!target) return;
  } else {
    target = resolveTriggerItem(holder, actor, which, item => item?.type === ItemType.GEAR);
    if (!target) return missingItem(holder, which);
  }
  const effect = holder.effects?.get?.(effectId || actionEffectIds(trigger)[0] || '');
  if (!effect) return;
  const data = effect.toObject();
  data.origin = holder.uuid;
  // Its own triggers read @overcharged as the cast was (Imbue Edge: save or die only when overcharged)
  const fill = text => (typeof text === 'string' ? text.replaceAll('@overcharged', trigger._overcharged ? '1' : '0') : text);
  for (const own of data.system?.triggers ?? []) for (const key of Object.keys(own)) own[key] = fill(own[key]);
  const duration = durationData(trigger.effect_duration, trigger.effect_duration_units);
  if (duration) data.duration = { ...(data.duration ?? {}), ...duration };
  await putEffectsOnItemOf(target, [data], { source: holder.name });
}

/** Spend, add or set an item's quantity (spare ammo, a stack): spending the last one removes the item. */
async function quantityAction(holder, actor, trigger, times = 1) {
  const target = resolveTriggerItem(holder, actor, trigger.charges_item || '@self', item => item?.type === ItemType.GEAR);
  if (!target) return missingItem(holder, trigger.charges_item || '@self');
  const { total } = await rollAmount(trigger.charges_amount, { item: holder, actor, fallback: 0 });
  const base = Math.max(total, 0);
  const amount = trigger.charges_mode === 'set' ? base : base * times;
  const current = Number(target.system.quantity) || 0;
  const next = Math.max(trigger.charges_mode === 'set' ? amount : trigger.charges_mode === 'add' ? current + amount : current - amount, 0);
  if (next === current) return;
  if (next === 0 && trigger.charges_mode === 'spend') {
    await target.delete();
    return ChatMessage.create({
      speaker: ChatMessage.getSpeaker({ actor: target.actor ?? actor }),
      content: `<p><i class="fa-solid fa-box-open"></i> ${esc($fmt('SDM.Trigger.QuantityGone', { item: target.name }))}</p>`
    });
  }
  await target.update({ 'system.quantity': next });
}

/** Use a consumable (its Use action: asks what to apply when it has several options). */
async function useAction(holder, actor, trigger) {
  const target = resolveTriggerItem(holder, actor, trigger.use, isUsable);
  if (!target) return missingItem(holder, trigger.use);
  return useItem(target);
}

/**
 * Use a power: a power item, or one power of an album (by name; blank: its selected power).
 * Normal: the cast dialog opens (cost and danger warning). Free: cast at once, no cost.
 */
async function castAction(holder, actor, trigger) {
  // A broken or run-out item can't be cast from (as on the sheet)
  const target = resolveTriggerItem(
    holder,
    actor,
    trigger.cast,
    item => isCastable(item) && item.system.status !== ItemStatusType.BROKEN && item.system.resources !== 'run_out'
  );
  if (!target) return missingItem(holder, trigger.cast);
  const sheet = target.actor?.sheet;
  if (!sheet || !target.actor.isOwner) return;
  const isAlbum = target.system.type !== GearType.POWER;
  if (isAlbum && !(target.system.powers?.length > 0)) return missingItem(holder, trigger.cast);
  const dataset = {
    type: isAlbum ? 'power_album' : 'power',
    powerName: trigger.cast_power ?? '',
    freeCast: trigger.cast_free ? 'true' : ''
  };
  const row = { dataset: { documentClass: 'Item', itemId: target.id } };
  const fakeTarget = { dataset, closest: () => row };
  const noop = () => {};
  const event = { preventDefault: noop, stopPropagation: noop, detail: 1, shiftKey: false, ctrlKey: false, currentTarget: fakeTarget, target: fakeTarget };
  return sheet.constructor._onRoll.call(sheet, event, fakeTarget);
}

/** Cast a power item, or an album's power by name, for free (no cast dialog, no cost): Recast. */
export async function castPowerFree(target, actor, powerName = '') {
  const sheet = (actor ?? target.actor)?.sheet;
  if (!sheet || !target.actor?.isOwner) return;
  const isAlbum = target.system.type !== GearType.POWER;
  const dataset = { type: isAlbum ? 'power_album' : 'power', powerName: powerName ?? '', freeCast: 'true' };
  const row = { dataset: { documentClass: 'Item', itemId: target.id } };
  const fakeTarget = { dataset, closest: () => row };
  const noop = () => {};
  const event = { preventDefault: noop, stopPropagation: noop, detail: 1, shiftKey: false, ctrlKey: false, currentTarget: fakeTarget, target: fakeTarget };
  return sheet.constructor._onRoll.call(sheet, event, fakeTarget);
}

/** Recharge an item (the menu's Recharge): charges back to max unless replenish, running low / run out cleared. */
export function rechargeItem(item) {
  return wearItem(item, 'recharge');
}

async function wearItem(item, wear) {
  const system = item.system;
  /** Save it and announce the wear (the item's Sound tab and the Sound rules can give it a cue). */
  const change = async update => {
    await item.update(update);
    announce('itemWear', { item, actor: item.actor ?? null, wear });
  };
  // Repair one step (broken → notched → whole) or fully
  if (wear === 'repair') {
    if (system.status === ItemStatusType.BROKEN) return change({ 'system.status': ItemStatusType.NOTCHED });
    if (system.status === ItemStatusType.NOTCHED) return change({ 'system.status': '' });
    return;
  }
  if (wear === 'repair_full') {
    if (system.status !== '') return change({ 'system.status': '' });
    return;
  }
  // Recharge: like the menu's Recharge (charges back to max unless replenish; clears running low / run out)
  if (wear === 'recharge') {
    const refill = system.features?.has?.('charges') && !system.features?.has?.('replenish');
    const update = {};
    if (system.resources !== '') update['system.resources'] = '';
    if (refill && system.charges?.value !== system.charges?.max) update['system.charges.value'] = system.charges.max;
    Object.assign(update, refillUsesUpdate(item));
    if (Object.keys(update).length) return change(update);
    return;
  }
  if (wear === 'notch' && system.status === '') return change({ 'system.status': ItemStatusType.NOTCHED });
  if (wear === 'break' && system.status !== ItemStatusType.BROKEN) {
    return change({ 'system.status': ItemStatusType.BROKEN, 'system.readied': false });
  }
  if (wear === 'running_low' && system.resources === '') return change({ 'system.resources': 'running_low' });
  if (wear === 'run_out' && system.resources !== 'run_out') return change({ 'system.resources': 'run_out' });
}

export function describeCondition(trigger, item = null) {
  if (trigger.roll === 'use') return game.i18n.localize('SDM.Trigger.OnUse');
  if (['kill', 'death', 'hit'].includes(trigger.roll)) return game.i18n.localize(`SDM.Trigger.On.${trigger.roll}`);
  const condition = trigger.condition === 'counterMax' ? 'full' : trigger.condition;
  // Counters and charges have a value, usage rolls a result
  const tracked = trigger.roll === 'counter' || trigger.roll === 'charges';
  const prefix = condition.startsWith('total') ? (tracked ? 'value' : trigger.roll === 'usage' ? 'result' : '') : '';
  const key = prefix ? condition.replace('total', prefix) : condition;
  const text = $fmt(`SDM.Trigger.Condition.${key}`, { value: triggerTarget(trigger, item) ?? trigger.value });
  // Counter triggers name the counter: "Kills: total 5+"; charge triggers say "Charges"
  if (trigger.roll === 'counter') {
    const owner = trigger.watch_scope === 'actor' ? item?.actor : item;
    const label = owner?.system?.counters?.[trigger.watch]?.label ?? trigger.watch;
    return `${label}: ${text}`;
  }
  if (trigger.roll === 'charges') return `${$l10n('SDM.Trigger.Charges')}: ${text}`;
  return text;
}

/** What a trigger without a text does, from its condition and effect actions: "Burning (save)". */
function actionSummary(item, trigger) {
  const parts = [];
  const save = ` (${game.i18n.localize('SDM.Trigger.StatusSave')})`;
  if (trigger.status) {
    const status = CONFIG.statusEffects.find(effect => effect.id === trigger.status);
    const name = status ? game.i18n.localize(status.name) : trigger.status;
    const removing = trigger.status_mode === 'remove';
    parts.push(`${removing ? '− ' : ''}${name}${!removing && trigger.status_save ? save : ''}`);
  }
  for (const id of triggerEffectIds(trigger)) {
    const effect = item.effects?.get?.(id);
    if (effect) parts.push(`${effect.name}${trigger.effect_save ? save : ''}`);
  }
  if (trigger.summon || trigger.summon_raise) parts.push(game.i18n.localize('SDM.Trigger.Summon'));
  if (trigger.noosphere) parts.push(game.i18n.localize(`SDM.Trigger.NoosphereMode.${trigger.noosphere}`));
  return parts.join(', ');
}

/**
 * Trigger actions that act on targets (a Condition or an Effect not on the roller) when the roll had
 * none: the row gets a button to apply them to the tokens targeted later.
 */
function targetActionButton(item, trigger) {
  const effectIds = triggerEffectIds(trigger);
  const onTargets = (trigger.status && trigger.status_target !== 'self') || (effectIds.length && trigger.effect_target === 'targets');
  if (!onTargets || !item?.uuid) return '';
  const index = itemTriggers(item).indexOf(trigger);
  if (index < 0) return '';
  const names = [];
  if (trigger.status && trigger.status_target !== 'self') {
    const status = CONFIG.statusEffects.find(effect => effect.id === trigger.status);
    names.push(`${trigger.status_mode === 'remove' ? '− ' : ''}${status ? game.i18n.localize(status.name) : trigger.status}`);
  }
  if (effectIds.length && trigger.effect_target === 'targets') names.push(...effectIds.map(id => item.effects?.get?.(id)?.name ?? ''));
  const label = game.i18n.format('SDM.Trigger.ApplyToTargets', { what: names.filter(Boolean).join(', ') });
  return (
    `<button type="button" class="sdm-trigger-apply" data-action="sdmTriggerApply" data-item-uuid="${esc(item.uuid)}" data-index="${index}">` +
    `<i class="fa-solid fa-crosshairs"></i> ${esc(label)}</button>`
  );
}

/**
 * The triggers that fired, on the roll's card. `targets`: whom their actions act on (default: the
 * user's targeted tokens); with none, actions on targets get an "apply to targets" button.
 */
export function renderTriggers(fired, { targets } = {}) {
  const list = withTheirTargets(fired, targets);
  if (!list.length) return '';
  const hasTargets = (targets ?? [...(game.user?.targets ?? [])]).length > 0;
  // One line per trigger (a tag), the fired note on hover; its Apply button stays inline when nobody
  // was targeted
  const label = $l10n('SDM.Trigger.Fired');
  return list
    .map(({ item, trigger }) => {
      const text = trigger.text || actionSummary(item, trigger);
      const button = hasTargets ? '' : targetActionButton(item, trigger);
      return (
        `<div class="sdm-card-tag info sdm-trigger-tag" data-tooltip="${esc(label)}">` +
        `<i class="fa-solid fa-bolt"></i> <b>${esc(item.name)}</b> (${esc(describeCondition(trigger, item))})` +
        `${text ? `: ${esc(text)}` : ''}${button}</div>`
      );
    })
    .join('');
}

/**
 * renderChatMessageHTML: a trigger's "apply to targets" button — its Condition and Effect actions on
 * the tokens the user targets now (a save, its difficulty and the duration as the trigger says;
 * targets the user doesn't own go through the Referee). The roller is the card's speaker.
 */
export function bindTriggerApply(message, html) {
  html.querySelectorAll('[data-action="sdmTriggerApply"]').forEach(button =>
    button.addEventListener('click', async event => {
      event.preventDefault();
      const item = await fromUuid(button.dataset.itemUuid);
      const trigger = item ? itemTriggers(item)[Number(button.dataset.index)] : null;
      if (!trigger) return;
      const targets = [...new Set([...(game.user.targets ?? [])].map(token => token.actor).filter(Boolean))];
      if (!targets.length) return ui.notifications.info(game.i18n.localize('SDM.Trigger.ApplyNoTarget'));
      const actor = ChatMessage.getSpeakerActor?.(message.speaker) ?? item.actor;
      if (triggerEffectIds(trigger).length && trigger.effect_target === 'targets') {
        for (const effectId of triggerEffectIds(trigger)) {
          await applyItemEffectToTargets(item, effectId, actor, {
            targets,
            duration: durationData(trigger.effect_duration, trigger.effect_duration_units),
            save: trigger.effect_save ? { ability: trigger.effect_save_ability ?? '', difficulty: saveDifficultyValue(trigger.effect_save_difficulty, trigger.effect_save_target), source: item.name } : null
          });
        }
      }
      if (trigger.status && trigger.status_target !== 'self') {
        await applyStatusToTargets(trigger.status, actor, {
          targets,
          remove: trigger.status_mode === 'remove',
          onlyIf: trigger.status_if ?? '',
          duration: await statusDuration(trigger, item, actor),
          save:
            trigger.status_mode !== 'remove' && trigger.status_save
              ? { ability: trigger.status_save_ability ?? '', difficulty: saveDifficultyValue(trigger.status_save_difficulty, trigger.status_save_target), source: item.name }
              : null
        });
      }
    })
  );
}

/** Set a counter to a value (between 0 and its maximum). */
async function setCounter(item, key, value) {
  const counter = item?.system?.counters?.[key];
  if (!counter) return;
  let next = Math.max(Math.trunc(Number(value) || 0), 0);
  const max = counterMax(counter, item);
  if (max !== null) next = Math.min(next, max);
  if (next !== counter.value) await item.update({ [`system.counters.${key}.value`]: next });
}

/* ---------- Counter and charge triggers ---------- */

/** A threshold condition on a value (with its maximum): =, ≥, ≤, full, empty. */
function thresholdMatches(condition, target, value, max) {
  if (target === null && condition.startsWith('total')) return false;
  const hasMax = Number.isFinite(max) && max !== null && max > 0;
  switch (condition) {
    case 'total':
      return value === target;
    case 'totalAtLeast':
      return value >= target;
    case 'totalAtMost':
      return value <= target;
    case 'counterMax':
    case 'full':
      return hasMax && value >= max;
    case 'empty':
      return value <= 0;
    default:
      return false;
  }
}

/**
 * Does a change of a counter or of charges fire this trigger? Changes / increases / decreases fire on
 * every change; "=" when the value lands on the number; "≥" / "≤" on every change while true (or only
 * when they become true, with "once"); full / empty when they are reached.
 */
export function changeMatches(trigger, before, now, max, item = null) {
  if (before === now) return false;
  const target = triggerTarget(trigger, item);
  const condition = trigger.condition === 'counterMax' ? 'full' : trigger.condition;
  const crossed = () =>
    !thresholdMatches(condition, target, before, max) && thresholdMatches(condition, target, now, max);
  switch (condition) {
    case 'changes':
      return true;
    case 'increases':
      return now > before;
    case 'decreases':
      return now < before;
    case 'totalAtLeast':
    case 'totalAtMost':
      return trigger.once ? crossed() : thresholdMatches(condition, target, now, max);
    default:
      return crossed();
  }
}

/** Before an update: remember the counter values (and charges) that are about to change. */
function rememberBefore(doc, changes, options, key) {
  const changed = foundry.utils.getProperty(changes, 'system.counters');
  if (changed && typeof changed === 'object') {
    const before = {};
    for (const counterKey of Object.keys(changed)) {
      const counter = doc.system?.counters?.[counterKey];
      if (counter) before[counterKey] = Number(counter.value) || 0;
    }
    if (Object.keys(before).length) options[key] = before;
  }
}

function onPreUpdateItemCounters(item, changes, options) {
  rememberBefore(item, changes, options, 'sdmCountersBefore');
  if (foundry.utils.getProperty(changes, 'system.charges.value') !== undefined) {
    options.sdmChargesBefore = Number(item.system?.charges?.value) || 0;
  }
}

function onPreUpdateActorCounters(actor, changes, options) {
  rememberBefore(actor, changes, options, 'sdmActorCountersBefore');
}

async function fireChangeTriggers(fired, actor) {
  if (!fired.length) return;
  await ChatMessage.create({
    speaker: ChatMessage.getSpeaker({ actor }),
    content: renderTriggers(fired)
  });
  await runTriggerActions(fired, { actor });
}

/** After an item update: its own counter triggers and its charge triggers. */
async function onUpdateItemCounters(item, changes, options, userId) {
  if (userId !== game.user.id || !featureEnabled('triggers') || chainDepth >= MAX_CHAIN) return;
  const counters = featureEnabled('counters') ? options?.sdmCountersBefore : null;
  const charges = options?.sdmChargesBefore;
  if (!counters && charges === undefined) return;
  const fired = [];
  for (const trigger of itemTriggers(item)) {
    if (trigger.roll === 'counter' && counters && trigger.watch_scope !== 'actor' && trigger.watch in counters) {
      const now = item.system.counters?.[trigger.watch];
      if (!now) continue;
      const before = counters[trigger.watch];
      const value = Number(now.value) || 0;
      if (changeMatches(trigger, before, value, counterMax(now, item), item)) fired.push({ item, trigger, delta: value - before });
    } else if (trigger.roll === 'charges' && charges !== undefined) {
      const value = Number(item.system.charges?.value) || 0;
      const max = Number(item.system.charges?.max) || 0;
      if (changeMatches(trigger, charges, value, max, item)) fired.push({ item, trigger, delta: value - charges });
    }
  }
  await fireChangeTriggers(fired, item.actor);
}

/** After an actor update: triggers of its readied gear, traits and burdens watching its counters. */
async function onUpdateActorCounters(actor, changes, options, userId) {
  const before = options?.sdmActorCountersBefore;
  if (!before || userId !== game.user.id) return;
  if (!featureEnabled('triggers') || !featureEnabled('counters') || chainDepth >= MAX_CHAIN) return;
  const fired = [];
  for (const item of watchingItems(actor)) {
    for (const trigger of itemTriggers(item)) {
      if (trigger.roll !== 'counter' || trigger.watch_scope !== 'actor' || !(trigger.watch in before)) continue;
      const now = actor.system.counters?.[trigger.watch];
      if (!now) continue;
      const value = Number(now.value) || 0;
      if (changeMatches(trigger, before[trigger.watch], value, counterMax(now, actor), item)) {
        fired.push({ item, trigger, delta: value - before[trigger.watch] });
      }
    }
  }
  await fireChangeTriggers(fired, actor);
}

export function setupTriggers() {
  Hooks.on('preUpdateItem', onPreUpdateItemCounters);
  Hooks.on('updateItem', onUpdateItemCounters);
  Hooks.on('preUpdateActor', onPreUpdateActorCounters);
  Hooks.on('updateActor', onUpdateActorCounters);
}

/**
 * Hero dice change a roll after its triggers fired: check them again on the improved result and fire
 * those that match now but didn't before. `check` is the card's flags.sdm.triggerCheck ({ kind:
 * attack | ability | save, actor, attack, ability, withItem, defense, target }); `heroResult` the hero
 * dice engine's result (kept dice after the hero dice, total). A die bumped to 20 counts as natural.
 * Returns { fired, actor } (nothing to fire: fired = []).
 */
export function recheckTriggersAfterHeroDice(check, originalRoll, heroResult) {
  const actor = check?.actor ? fromUuidSync(check.actor) : null;
  if (!actor || !originalRoll || !heroResult) return { fired: [], actor };
  const heroRoll = {
    total: Number(heroResult.total),
    dice: (heroResult.keptDice ?? []).map(die => ({
      faces: die.faces,
      results: [die.modifiedValue, ...(die.newExplosions ?? [])].map(result => ({ result, active: true }))
    }))
  };
  const successOf = roll => {
    const total = Number(roll.total);
    if (check.kind === 'save') return Number.isFinite(check.target) ? total >= check.target : null;
    if (check.kind === 'attack' && Number.isFinite(check.defense)) {
      const natural = naturalD20(roll);
      return natural !== 1 && (natural === 20 || total > check.defense);
    }
    return null;
  };
  const firedFor = roll => {
    const success = successOf(roll);
    if (check.kind === 'attack') return attackTriggers(actor, roll, check.attack ?? '', success, { withItem: check.withItem ?? '' });
    if (check.kind === 'ability') return actorTriggers(actor, 'ability', roll, { ability: check.ability ?? '' });
    if (check.kind === 'save') return actorTriggers(actor, 'save', roll, { ability: check.ability ?? '', success });
    return [];
  };
  const before = firedFor(originalRoll);
  const fired = firedFor(heroRoll).filter(entry => !before.some(old => old.item === entry.item && old.trigger === entry.trigger));
  return { fired, actor };
}
