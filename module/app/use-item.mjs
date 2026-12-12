import { ActorType, ItemType } from '../helpers/constants.mjs';
import { areaBlock, areaDamageReduction, areaState, itemArea, lingerEffects, placeArea, requestAreaSaves } from '../helpers/areas.mjs';
import { createChatMessage } from '../helpers/chatUtils.mjs';
import { cardHeader, cardWrap } from '../rolls/ui/cardParts.mjs';
import { damageTypeLabel, minimumOf, resolveDamage } from '../helpers/damage.mjs';
import { resolveFormula, showSideDice } from '../helpers/formulas.mjs';
import { lastChargeUpdate } from '../helpers/itemUtils.mjs';
import { counterMax, counterReset } from '../helpers/counters.mjs';
import { canRefillUses, getUsesCounter, spendUsesUpdate, usesLeft } from '../helpers/itemUses.mjs';
import { $fmt, $l10n } from '../helpers/globalUtils.mjs';
import { actionEffectIds, effectOwnedByItem } from '../helpers/effects.mjs';
import { deleteEffects } from '../helpers/deleteEffects.mjs';
import { getItemIdentifier } from '../helpers/effectReferences.mjs';
import { pickItemOfKind, putEffectsOnItem } from '../helpers/itemEffects.mjs';
import { isLightSource } from '../helpers/lights.mjs';
import { hasAnyTag } from '../helpers/tags.mjs';
import { announce, noteLifeSource, regionOf, tokenDocumentOf } from '../integrations/systemHooks.mjs';

/**
 * Using consumables (gear with the consumable feature) (separate from the caravan's Consume Supply).
 * "Use" restores life or an ability point (rolled formulas) and sends effects to its targets, then
 * spends the item:
 *  - replenish: the usage roll (charges are left alone),
 *  - charges: one charge (at 0 the item has run out),
 *  - otherwise one of its quantity (the item is removed at 0).
 * Effects are never copied by themselves: only the ones a Use action names (its Effect, with the
 * targets, a save and a duration) or, for an oil, the item's own effects on the item picked then
 * (`use.onto`). Auras, mods and effects that change the item itself stay on it.
 * Targets: the targeted tokens, else the selected ones, else the user's own character.
 * Actors the user does not own are changed by the active Referee.
 */

const CHANNEL = 'system.sdm';
const APPLY_ACTION = 'useItemApply';
const { DialogV2 } = foundry.applications.api;
const esc = text => foundry.utils.escapeHTML?.(String(text ?? '')) ?? String(text ?? '');

/** A life change that is part of a Use: the action already played its cue, so the impact stays quiet. */
const quietSource = source =>
  source ? (typeof source === 'string' ? { name: source, quiet: true } : { ...source, quiet: true }) : { quiet: true };

/** "full": restore everything (all missing life / all ability points) instead of a roll. */
export const isFullRestore = formula => `${formula ?? ''}`.trim().toLowerCase() === 'full';

/** Gear with the consumable feature. */
function isConsumable(item) {
  return item?.type === ItemType.GEAR && !!item.system?.features?.has?.('consumable');
}

/** A trait with a Use (paid with its bearer's resources; never used up). */
export function isTraitUse(item) {
  return item?.type === ItemType.TRAIT && !!item.system?.use?.enabled;
}

/** It can be used: a consumable, or a trait with a Use. */
export function isUsable(item) {
  return isConsumable(item) || isTraitUse(item);
}

/** Use would do nothing: no restoring, harm, cures, rest, purge, recharge, item, table or actions (its effects alone are not a Use). */
function useDoesNothing(item) {
  const use = item.system?.use ?? {};
  const filled = value => !!`${value ?? ''}`.trim();
  if (['life', 'ability', 'temp_life', 'harm', 'replenishes', 'onto', 'table'].some(key => filled(use[key]))) return false;
  if (use.cures?.length || use.rest || use.purge || use.overdose?.status || use.overdose?.effect) return false;
  if (hasUseActions(use.actions)) return false;
  return true;
}

/**
 * The Use button and menu entry show: a consumable, except a light item whose Use does nothing
 * (lighting it is its use, from the light button). A light item with a Use of its own keeps it.
 */
export function showsUse(item) {
  if (!isUsable(item)) return false;
  return !(isLightSource(item) && useDoesNothing(item));
}

/**
 * The Use reaches the tokens inside the item's area: it hurts, asks a save, lingers, copies effects
 * to them, restores them, or runs its Use actions on them. A Use that only recharges an item (or
 * puts effects on one picked then) reaches nobody: its picker is not an area, so no area is placed.
 */
function useReachesArea(item) {
  // A trait's Use has no area (a power trait's area is its power's)
  if (isTraitUse(item)) return false;
  const use = item.system?.use ?? {};
  const area = itemArea(item);
  if (!area) return false;
  // On the user only, or on an item picked then: the tokens inside aren't touched by the Use
  if (use.self || use.onto) return false;
  if (`${use.harm ?? ''}`.trim() || area.save || area.linger) return true;
  if (['life', 'ability', 'temp_life'].some(key => `${use[key] ?? ''}`.trim()) || use.cures?.length) return true;
  return hasUseActions(use.actions);
}

export function setupUseItem() {
  game.socket.on(CHANNEL, message => {
    if (message?.action !== APPLY_ACTION) return;
    if (game.users.activeGM?.id !== game.user.id) return;
    applyToActor(message.payload).catch(error => console.error('SDM | Use item failed', error));
  });
  // A temporary life effect ended (expired, deleted or disabled): the temporary life left is capped
  Hooks.on('deleteActiveEffect', (effect, options, userId) => onTempLifeEffectGone(effect, userId));
  Hooks.on('updateActiveEffect', (effect, changes, options, userId) => {
    if (changes.disabled === true) onTempLifeEffectGone(effect, userId);
  });
}

const TEMP_LIFE_FLAG = 'tempLife';

async function onTempLifeEffectGone(effect, userId) {
  if (userId !== game.user.id || !effect.getFlag('sdm', TEMP_LIFE_FLAG)) return;
  const actor = effect.parent;
  const temp = actor?.documentName === 'Actor' ? actor.system.temporary_life : null;
  if (!temp) return;
  // No other source: nothing left; otherwise at most the new maximum
  const cap = temp.enabled ? Math.max(Number(temp.max) || 0, 0) : 0;
  if ((Number(temp.value) || 0) > cap) await actor.update({ 'system.temporary_life.value': cap });
}

/**
 * Temporary life from a consumable: an effect (named after the item, lasting as long as its effects)
 * turns temporary life on and raises its maximum by the amount; the current temporary life rises by
 * the same amount. When the effect ends the maximum drops back and the rest is capped. Doses stack.
 */
export async function grantTemporaryLife(actor, { amount, name, img, origin, duration }) {
  if (!actor.system.temporary_life || !('enabled' in actor.system.temporary_life)) return;
  const data = {
    name: $fmt('SDM.Use.TempLifeEffect', { item: name ?? '' }),
    img: img || 'icons/svg/regen.svg',
    origin,
    transfer: false,
    system: {
      changes: [
        { key: 'system.temporary_life.enabled', type: 'override', value: true, phase: 'initial', priority: null },
        { key: 'system.temporary_life.max', type: 'add', value: amount, phase: 'initial', priority: null }
      ]
    },
    flags: { sdm: { temporary: true, [TEMP_LIFE_FLAG]: amount } }
  };
  if (duration) data.duration = duration;
  await actor.createEmbeddedDocuments('ActiveEffect', [data]);
  const temp = actor.system.temporary_life;
  const value = Math.min((Number(temp.value) || 0) + amount, Math.max(Number(temp.max) || 0, 0));
  await actor.update({ 'system.temporary_life.value': value });
}

function getTargets(actor, { requireOther = false } = {}) {
  const fromTokens = tokens => [...new Set([...tokens].map(token => token.actor).filter(Boolean))];
  const targeted = fromTokens(game.user.targets ?? []);
  if (targeted.length) return requireOther ? targeted.filter(target => target !== actor) : targeted;
  const selected = fromTokens(canvas?.tokens?.controlled ?? []);
  if (selected.length) return requireOther ? selected.filter(target => target !== actor) : selected;
  return requireOther ? [] : [actor];
}

/**
 * A Use meant for targets with one of its tags (an item for machines only, a vampire's blood): the
 * others are left out, and the ones it skipped are named.
 */
function targetsForUse(item, targets = []) {
  const tags = [...(item.system.use?.tags ?? [])];
  const except = [...(item.system.use?.except_tags ?? [])];
  if (!tags.length && !except.length) return targets;
  const kept = targets.filter(
    target => (!tags.length || hasAnyTag(target, tags)) && (!except.length || !hasAnyTag(target, except))
  );
  const skipped = targets.filter(target => !kept.includes(target));
  if (skipped.length) ui.notifications.warn($fmt('SDM.Tag.Skipped', { names: skipped.map(target => target.name).join(', ') }));
  if (targets.length && !kept.length) ui.notifications.warn($l10n('SDM.Tag.NoTarget'));
  return kept;
}

/** Actors a Use picks an item from: the user's own first, then the targeted (or selected) tokens' — never an area's. */
function itemPickerTargets(actor) {
  return [...new Map([actor, ...getTargets(actor)].filter(Boolean).map(other => [other.uuid, other])).values()];
}

/** Abilities a consumable can restore: any, only physical or only mental. */
export const ABILITY_GROUPS = { physical: ['str', 'end', 'agi'], mental: ['cha', 'aur', 'tho'] };

function abilityKeys(group) {
  const all = Object.keys(CONFIG.SDM.abilities);
  return ABILITY_GROUPS[group] ? all.filter(key => ABILITY_GROUPS[group].includes(key)) : all;
}

function abilityOptions(group) {
  return abilityKeys(group)
    .map(key => `<option value="${key}">${esc($l10n(CONFIG.SDM.abilities[key]))}</option>`)
    .join('');
}

/** Label of the ability restore, naming the group when it is limited. */
function abilityLabel(use) {
  const group = ABILITY_GROUPS[use.ability_group] ? $l10n(`SDM.Use.Group.${use.ability_group}`) : '';
  if (isFullRestore(use.ability)) return group ? $fmt('SDM.Use.RestoreAllGroup', { group }) : $l10n('SDM.Use.RestoreAllAbilities');
  return group ? $fmt('SDM.Use.RestoreGroup', { formula: esc(use.ability), group }) : $fmt('SDM.Use.RestoreAbility', { formula: esc(use.ability) });
}

/**
 * What this use does, picked with checkboxes when there is more than one option: restore life,
 * restore an ability (which one), grant temporary life (Black Light Lotus: smoke it to heal, or for
 * the charisma). Only the first option starts ticked. Harm and the roll table are not options: they
 * always happen, and the effects are the ones the Use actions name (not a choice).
 * Returns { life, ability, abilityKey, tempLife } (booleans), or null when closed.
 */
async function chooseUse(use) {
  const hasLife = !!use.life?.trim();
  const hasAbility = !!use.ability?.trim();
  const hasTemp = !!use.temp_life?.trim();
  const count = hasLife + hasAbility + hasTemp;
  const abilityFull = isFullRestore(use.ability);
  if (count <= 1) {
    return {
      life: hasLife,
      ability: hasAbility,
      abilityKey: null,
      tempLife: hasTemp,
      askAbility: hasAbility && !abilityFull
    };
  }

  const first = hasLife ? 'life' : hasAbility ? 'ability' : 'tempLife';
  const box = (kind, label) =>
    `<label class="sdm-upgrade-choice"><input type="checkbox" name="${kind}" ${kind === first ? 'checked' : ''} /> ${label}</label>`;
  const meantFor = use.for?.trim() ? `<p class="hint">${$fmt('SDM.Use.For', { for: esc(use.for.trim()) })}</p>` : '';
  const content = `<div class="sdm-upgrade">${meantFor}
      ${hasLife ? box('life', isFullRestore(use.life) ? $l10n('SDM.Use.RestoreAllLife') : $fmt('SDM.Use.RestoreLife', { formula: esc(use.life) })) : ''}
      ${hasAbility ? box('ability', abilityLabel(use)) + (abilityFull ? '' : `<div class="sdm-upgrade-detail"><select name="abilityKey">${abilityOptions(use.ability_group)}</select></div>`) : ''}
      ${hasTemp ? box('tempLife', $fmt('SDM.Use.TempLife', { formula: esc(use.temp_life) })) : ''}
    </div>`;
  return DialogV2.prompt({
    window: { title: $l10n('SDM.Use.Title'), icon: 'fa-solid fa-hand-holding-medical' },
    content,
    rejectClose: false,
    render: (event, dialog) => {
      // Picking an ability ticks the ability option
      const form = dialog.element.querySelector('form') ?? dialog.element;
      form.querySelector('select[name="abilityKey"]')?.addEventListener('focus', () => {
        const option = form.querySelector('input[name="ability"]');
        if (option) option.checked = true;
      });
    },
    ok: {
      label: $l10n('SDM.Use.Confirm'),
      callback: (event, button) => {
        const checked = name => !!button.form.querySelector(`input[name="${name}"]`)?.checked;
        return {
          life: checked('life'),
          ability: checked('ability'),
          abilityKey: button.form.elements.abilityKey?.value,
          tempLife: checked('tempLife')
        };
      }
    }
  });
}

/** Ask only which ability (single option: restore an ability), among its group. */
async function chooseAbility(group = '') {
  return DialogV2.prompt({
    window: { title: $l10n('SDM.Use.Title'), icon: 'fa-solid fa-hand-holding-medical' },
    content: `<div class="sdm-upgrade"><select name="abilityKey">${abilityOptions(group)}</select></div>`,
    rejectClose: false,
    ok: { label: $l10n('SDM.Use.Confirm'), callback: (event, button) => button.form.elements.abilityKey.value }
  });
}

/** The effect duration of a use, as active effect duration data (null: until removed by hand). */
function useDuration(use) {
  return durationData(use?.duration?.value, use?.duration?.units);
}

/**
 * An effect's duration (V14 shape) from a number and a unit: rounds end at the end of a turn,
 * minutes … weeks become seconds of world time (a calendar module advancing it expires them).
 * null when there is none.
 */
export function durationData(amount, units) {
  const value = Number(amount) || 0;
  if (!value || !units) return null;
  if (units === 'rounds') return { value, units: 'rounds', expiry: 'turnEnd' };
  const seconds = { minutes: 60, hours: 3600, days: 86400, weeks: 604800 }[units];
  return seconds ? { value: value * seconds, units: 'seconds' } : null;
}

/** Restoration and effects on one actor (here, or by the active Referee for actors the user does not own). */
async function applyToActor({ actorUuid, restores = [], restore, effects }) {
  const actor = await fromUuid(actorUuid);
  if (!actor) return;
  if (restore) restores = [restore]; // older clients
  for (const restore of restores) {
    // Ability damage: the ability's current score drops (never below 0)
    if (restore?.kind === 'abilityDamage' && restore.ability && restore.amount > 0) {
      const current = Number(actor.system?.abilities?.[restore.ability]?.current);
      if (!Number.isFinite(current)) continue;
      // For good: the score itself goes down (base), and its current points with it
      if (restore.permanent) {
        const base = Number(actor.system.abilities[restore.ability].base) || 0;
        const lowered = Math.max(base - restore.amount, 0);
        if (lowered === base) continue;
        await actor.update({
          [`system.abilities.${restore.ability}.base`]: lowered,
          [`system.abilities.${restore.ability}.current`]: Math.max(current - (base - lowered), 0)
        });
        await ChatMessage.create({
          speaker: ChatMessage.getSpeaker({ actor }),
          content: `<p><i class="fa-solid fa-heart-crack"></i> ${$fmt('SDM.Trigger.AbilityLossChat', {
            actor: esc(actor.name),
            amount: base - lowered,
            ability: esc($l10n(CONFIG.SDM.abilities[restore.ability])),
            source: esc(restore.reason ?? '')
          })}</p>`
        });
        continue;
      }
      const next = Math.max(current - restore.amount, 0);
      if (next === current) continue;
      await actor.update({ [`system.abilities.${restore.ability}.current`]: next });
      await ChatMessage.create({
        speaker: ChatMessage.getSpeaker({ actor }),
        content: `<p><i class="fa-solid fa-heart-crack"></i> ${$fmt('SDM.Trigger.AbilityDamageChat', {
          actor: esc(actor.name),
          amount: current - next,
          ability: esc($l10n(CONFIG.SDM.abilities[restore.ability])),
          source: esc(restore.reason ?? '')
        })}</p>`
      });
      continue;
    }
    // Effects put on the item picked when it was used (it is this actor's)
    if (restore?.kind === 'onItem') {
      const target = fromUuidSync(restore.itemUuid ?? '');
      if (target?.actor === actor) await putEffectsOnItem(target, restore.effects ?? [], { source: restore.source ?? '' });
      continue;
    }
    // A replenisher: the item picked when it was used is recharged (it is this actor's)
    if (restore?.kind === 'replenish') {
      const target = fromUuidSync(restore.itemUuid ?? '');
      if (target?.actor === actor) {
        const { rechargeItem } = await import('../rolls/triggers.mjs');
        await rechargeItem(target);
        // …and its counters that recharge back to their reset value
        const counters = rechargeableCounters(target);
        if (counters.length) await target.update(Object.fromEntries(counters.map(([key, counter]) => [`system.counters.${key}.value`, counterReset(counter, target)])));
      }
      continue;
    }
    // Purge: the effects other consumables copied onto this actor go
    if (restore?.kind === 'purge') {
      await purgeEffectsOf(actor, restore.usedItem);
      continue;
    }
    // Overdose: one more dose in the period; past the free ones, a save (harder each dose if escalating)
    if (restore?.kind === 'overdose') {
      await overdoseDose(actor, restore);
      continue;
    }
    // A rest: the rest dialog for this actor (its owner, or the Referee for actors the user doesn't own)
    if (restore?.kind === 'rest') {
      const { restActor } = await import('./rest.mjs');
      await restActor(actor);
      continue;
    }
    // Cures: remove the actor's own conditions (not those given by its items)
    if (restore?.kind === 'cure' && restore.statuses?.length) {
      const ids = actor.effects.filter(e => [...(e.statuses ?? [])].some(s => restore.statuses.includes(s))).map(e => e.id);
      if (ids.length) await deleteEffects(actor, ids);
      continue;
    }
    // Effects by id (a Referee's next-roll modifier, used by a roll)
    if (restore?.kind === 'deleteEffects' && restore.ids?.length) {
      const ids = restore.ids.filter(id => actor.effects.has(id));
      if (ids.length) await deleteEffects(actor, ids);
      continue;
    }
    // An item's effect copied by a trigger, taken off again (hero dice turned its save around)
    if (restore?.kind === 'uneffect' && restore.usedItem) {
      const ids = actor.effects
        .filter(e => e.getFlag('sdm', 'usedItem') === restore.usedItem && (!restore.name || e.name === restore.name))
        .map(e => e.id);
      if (ids.length) await deleteEffects(actor, ids);
      continue;
    }
    if (restore?.full) {
      if (restore.kind === 'life') noteLifeSource(actor, { quiet: true });
      await restoreAll(actor, restore.kind, restore.group);
      continue;
    }
    // Harm: life lost by whoever takes it (temporary life first, like damage)
    if (restore?.kind === 'harm' && restore.amount > 0) {
      noteLifeSource(actor, quietSource(restore.source || restore.reason || ''));
      await actor.applyDamage(restore.amount, 1, false, true, {
        reason: restore.reason ?? '',
        source: restore.source,
        ...(restore.silent ? { silent: true } : {})
      });
      continue;
    }
    // Healing (undoing damage applied automatically)
    if (restore?.kind === 'heal' && restore.amount > 0) {
      noteLifeSource(actor, quietSource(restore.source || restore.reason || ''));
      await actor.applyDamage(restore.amount, -1, false, true, {
        reason: restore.reason ?? '',
        source: restore.source,
        ...(restore.silent ? { silent: true } : {})
      });
      continue;
    }
    // Temporary life: an effect for as long as the item's effects last (actors without temporary life get none)
    if (restore?.kind === 'temp_life' && restore.amount > 0) {
      await grantTemporaryLife(actor, restore);
      continue;
    }
    if (restore?.kind === 'life' && restore.amount > 0) {
      noteLifeSource(actor, quietSource(restore.source || restore.reason || ''));
      await actor.applyDamage(restore.amount, -1, false, true, {
        reason: restore.reason ?? '',
        source: restore.source,
        ...(restore.silent ? { silent: true } : {})
      });
    } else if (restore?.kind === 'ability' && restore.amount > 0 && actor.system.abilities?.[restore.ability]) {
      const ability = actor.system.abilities[restore.ability];
      const full = ability.full ?? (ability.base ?? 0) + (ability.bonus ?? 0);
      const current = Math.min((Number(ability.current) || 0) + restore.amount, full);
      await actor.update({ [`system.abilities.${restore.ability}.current`]: current });
    }
  }
  if (effects?.length) await actor.createEmbeddedDocuments('ActiveEffect', effects);
}

/** All missing life (to its maximum), or every ability back to full (only physical / mental with a group). */
export async function restoreAll(actor, kind, group = '') {
  if (kind === 'life') {
    const life = actor.system.life;
    if (life && life.value < life.max) await actor.update({ 'system.life.value': life.max });
    return;
  }
  const update = {};
  for (const [key, ability] of Object.entries(actor.system.abilities ?? {})) {
    if (ABILITY_GROUPS[group] && !ABILITY_GROUPS[group].includes(key)) continue;
    const full = ability.full ?? (ability.base ?? 0) + (ability.bonus ?? 0);
    if ((Number(ability.current) || 0) < full) update[`system.abilities.${key}.current`] = full;
  }
  if (!foundry.utils.isEmpty(update)) await actor.update(update);
}

/**
 * A roll trigger's condition: a status of the Token HUD list put on the user's targeted tokens (or on
 * the one who rolled), like setting it from the HUD; actors that already have it are skipped.
 * Targets the user doesn't own are handled by the active GM.
 */
export async function applyStatusToTargets(
  statusId,
  actor,
  { self = false, remove = false, targets: given = null, rounds = 0, duration = null, save = null, silent = false, onlyIf = '', hazard = false } = {}
) {
  const status = CONFIG.statusEffects.find(s => s.id === statusId);
  if (!status) return;
  const name = game.i18n.localize(status.name ?? status.label ?? statusId);
  // Apply: those that don't have it yet; remove: those that have it. `given`: these actors instead
  // of the user's targets (a card button names its target)
  const candidates = given
    ? given.filter(Boolean)
    : self
      ? [actor].filter(Boolean)
      : [...new Set([...(game.user.targets ?? [])].map(token => token.actor).filter(Boolean))];
  const targets = candidates.filter(target => !!target.statuses?.has(statusId) === remove && (!onlyIf || !!target.statuses?.has(onlyIf)));
  if (!targets.length) {
    if (!given && !self && !game.user.targets?.size) ui.notifications.info($fmt('SDM.Trigger.NoTarget', { effect: name }));
    return;
  }
  // A save allowed: each target saves first (see save-against.mjs) and gets it only on a failure
  if (save && !remove) {
    const { saveAgainst } = await import('./save-against.mjs');
    for (const target of targets) {
      await saveAgainst(target, { status: statusId, rounds, duration, source: save.source ?? '', ability: save.ability ?? '', difficulty: save.difficulty ?? '' });
    }
    return;
  }
  const data = remove ? null : (await ActiveEffect.implementation.fromStatusEffect(statusId)).toObject();
  // How long it lasts: a duration given (a trigger's), else a number of rounds (a feature button's)
  const lasts = duration ?? (rounds > 0 ? durationData(rounds, 'rounds') : null);
  if (data && lasts) data.duration = { ...(data.duration ?? {}), ...lasts };
  // Put on by a hazard: immunities "only against hazards" (a sealed suit) keep it off
  if (data && hazard) foundry.utils.setProperty(data, 'flags.sdm.fromHazard', true);
  for (const target of targets) {
    const payload = remove
      ? { actorUuid: target.uuid, restores: [{ kind: 'cure', statuses: [statusId] }], effects: [] }
      : { actorUuid: target.uuid, restores: [], effects: [data] };
    if (target.isOwner) await applyToActor(payload);
    else if (game.users.activeGM) game.socket.emit(CHANNEL, { action: APPLY_ACTION, payload });
    else ui.notifications.warn($l10n('SDM.ErrorNoActiveGM'));
  }
  if (!silent) await conditionLine(actor, targets, name, remove);
}

/**
 * The chat line for a condition or effect put on / taken off: "Bob: Grabbed" ("Bob: no longer
 * Grabbed"), in the name of the one who got it (the roller's when several did). `silent`: the save
 * card already says it (a failed save, no sacrifice, hero dice).
 */
async function conditionLine(actor, targets, name, remove) {
  await ChatMessage.create({
    speaker: ChatMessage.getSpeaker({ actor: targets.length === 1 ? targets[0] : actor }),
    content: `<div class="sdm-card"><div class="sdm-card-tag info"><i class="fa-solid fa-bolt"></i> ${$fmt(remove ? 'SDM.Trigger.StatusRemoved' : 'SDM.Trigger.EffectApplied', {
      effect: esc(name),
      targets: targets.map(t => esc(t.name)).join(', ')
    })}</div></div>`
  });
}

/** Delete some of an actor's effects, here when the user owns it, else by the active Referee. */
export async function deleteEffectsOf(actor, ids = []) {
  if (!actor || !ids.length) return;
  const payload = { actorUuid: actor.uuid, restores: [{ kind: 'deleteEffects', ids }], effects: [] };
  if (actor.isOwner) await applyToActor(payload);
  else if (game.users.activeGM) game.socket.emit(CHANNEL, { action: APPLY_ACTION, payload });
}

/**
 * Damage (or healing) on one actor, here when the user owns it, else by the active Referee — for
 * damage applied automatically to the target of a damage roll, and its undo.
 */
export async function changeLifeOf(actor, amount, { heal = false, reason = '', source = '', silent = false } = {}) {
  const value = Number(amount) || 0;
  if (!actor || value <= 0) return false;
  noteLifeSource(actor, source || reason);
  const payload = {
    actorUuid: actor.uuid,
    restores: [
      {
        kind: heal ? 'heal' : 'harm',
        amount: value,
        ...(reason ? { reason } : {}),
        ...(source ? { source } : {}),
        // The card already says what was applied: no life-change card of its own
        ...(silent ? { silent: true } : {})
      }
    ],
    effects: []
  };
  if (actor.isOwner) await applyToActor(payload);
  else if (game.users.activeGM) game.socket.emit(CHANNEL, { action: APPLY_ACTION, payload });
  else {
    ui.notifications.warn($l10n('SDM.ErrorNoActiveGM'));
    return false;
  }
  return true;
}

/** Temporary life for an actor (through the Referee when the user doesn't own it): Colonist's night with the hexad. */
export async function giveTemporaryLife(actor, amount, { name = '', img = '' } = {}) {
  const value = Number(amount) || 0;
  if (!actor || value <= 0) return false;
  const payload = { actorUuid: actor.uuid, restores: [{ kind: 'temp_life', amount: value, name, img }], effects: [] };
  if (actor.isOwner) await applyToActor(payload);
  else if (game.users.activeGM) game.socket.emit(CHANNEL, { action: APPLY_ACTION, payload });
  else {
    ui.notifications.warn($l10n('SDM.ErrorNoActiveGM'));
    return false;
  }
  return true;
}

/** "poisoned, bleeding" */
export function statusNames(ids = []) {
  return ids
    .map(id => CONFIG.statusEffects.find(s => s.id === id))
    .filter(Boolean)
    .map(s => game.i18n.localize(s.name ?? s.label ?? s.id).toLowerCase())
    .join(', ');
}

/**
 * A roll trigger's (or a Use action's) effect: one of the item's effects, copied to the targets as a
 * temporary effect (removed by hand). Only effects named by an action are copied — never the whole
 * item.
 */
export async function applyItemEffectToTargets(item, effectId, actor, { self = false, targets: given = null, save = null, remove = false, silent = false, duration = null } = {}) {
  const effect = item.effects?.get?.(effectId);
  if (!effect) return;
  const effects = [useCopyOf(item, effect)];
  if (duration && !(Number(effects[0].duration?.value) > 0)) effects[0].duration = { ...(effects[0].duration ?? {}), ...duration };
  // "self": the one who rolled; `given`: these actors; otherwise the user's targeted tokens
  const targets = given
    ? given.filter(Boolean)
    : self
      ? [actor ?? item.actor].filter(Boolean)
      : [...new Set([...(game.user.targets ?? [])].map(token => token.actor).filter(Boolean))];
  if (!targets.length) {
    if (!given) ui.notifications.info($fmt('SDM.Trigger.NoTarget', { effect: effects[0].name }));
    return;
  }
  // A save allowed: each target saves first (see save-against.mjs) and gets it only on a failure
  if (save) {
    const { saveAgainst } = await import('./save-against.mjs');
    const statuses = [...(effects[0].statuses ?? [])];
    for (const target of targets) {
      await saveAgainst(target, {
        effect: { item: item.uuid, id: effectId, name: effects[0].name },
        status: statuses[0] ?? '',
        source: save.source ?? item.name,
        ability: save.ability ?? '',
        difficulty: save.difficulty ?? '',
        duration
      });
    }
    return;
  }
  // Taken off again (hero dice turned a failed save into a success)
  if (remove) {
    for (const target of targets) {
      const payload = { actorUuid: target.uuid, restores: [{ kind: 'uneffect', usedItem: item.uuid, name: effects[0].name }], effects: [] };
      if (target.isOwner) await applyToActor(payload);
      else if (game.users.activeGM) game.socket.emit(CHANNEL, { action: APPLY_ACTION, payload });
    }
    if (!silent) await conditionLine(actor, targets, effects[0].name, true);
    return;
  }
  for (const target of targets) {
    const payload = { actorUuid: target.uuid, restores: [], effects };
    if (target.isOwner) await applyToActor(payload);
    else if (game.users.activeGM) game.socket.emit(CHANNEL, { action: APPLY_ACTION, payload });
    else ui.notifications.warn($l10n('SDM.ErrorNoActiveGM'));
  }
  if (!silent) await conditionLine(actor, targets, effects[0].name, false);
}

/**
 * Put an effect (its data) on these actors: here when the user owns them, else by the active
 * Referee's game. Used by the attack card's feature buttons (subdual, mercy).
 */
export async function applyEffectToTargets(effectData, targets = []) {
  for (const target of targets) {
    if (!target) continue;
    const payload = { actorUuid: target.uuid, restores: [], effects: [effectData] };
    if (target.isOwner) await applyToActor(payload);
    else if (game.users.activeGM) game.socket.emit(CHANNEL, { action: APPLY_ACTION, payload });
    else ui.notifications.warn($l10n('SDM.ErrorNoActiveGM'));
  }
}

/** The item's own effects, sent by a Use onto an item (`use.onto`): an oil's effect changes the picked item, so it may change item properties; its auras, mods and the effects put on it stay where they are. */
function ontoEffects(item) {
  return (item.effects?.contents ?? []).filter(effect => !effectOwnedByItem(effect, { changes: false }));
}

/** An item effect as a temporary effect of a target (removed by hand). */
function useCopyOf(item, effect) {
  const data = effect.toObject();
  delete data._id;
  data.origin = item.uuid;
  data.transfer = false;
  data.disabled = false;
  foundry.utils.setProperty(data, 'flags.sdm.temporary', true);
  foundry.utils.setProperty(data, 'flags.sdm.usedItem', item.uuid);
  return data;
}

/**
 * Tooltip of the Use icon: a short list of what using it does (restores, effects, harm, table).
 * Returns HTML (the tooltip renders it).
 */
export function describeUse(item) {
  const system = item?.system;
  if (!system) return $l10n('SDM.Use.Action');
  const use = system.use ?? {};
  const lines = [];
  if (use.life?.trim()) lines.push(isFullRestore(use.life) ? $l10n('SDM.Use.RestoreAllLife') : $fmt('SDM.Use.RestoreLife', { formula: esc(use.life) }));
  if (use.ability?.trim()) {
    lines.push(
      isFullRestore(use.ability) || ABILITY_GROUPS[use.ability_group]
        ? abilityLabel(use)
        : $fmt('SDM.Use.Tip.RestoreAbility', { formula: esc(use.ability) })
    );
  }
  if (use.temp_life?.trim()) lines.push($fmt('SDM.Use.TempLife', { formula: esc(use.temp_life) }));
  // The effects it sends: an oil's (onto the item picked then) and the ones its actions name
  const named = hasUseActions(use.actions)
    ? actionEffectIds(use.actions).map(id => item.effects?.get?.(id)).filter(Boolean)
    : [];
  const effects = [...(use.onto ? ontoEffects(item) : []), ...named];
  if (effects.length) {
    const lasts = describeDuration(use);
    lines.push($fmt('SDM.Use.Tip.Effects', { effects: effects.map(e => esc(e.name)).join(', ') }) + (lasts ? ` (${lasts})` : ''));
  }
  // Always happen (not options)
  const always = [];
  const cost = costParts(item, { formulas: true });
  const either = isTraitUse(item) && (use.cost_either || !!use.cost_ability_or);
  if (cost.length) always.push($fmt('SDM.Use.ChatCost', { cost: cost.join(either ? ` ${$l10n('SDM.Use.CostOr')} ` : ', ') }));
  if (use.harm?.trim()) {
    const type = use.harm_type ? ` (${damageTypeLabel(use.harm_type)})` : '';
    always.push($fmt('SDM.Use.Tip.Harm', { formula: esc(use.harm) }) + type);
  }
  if (use.cures?.length) always.push($fmt('SDM.Use.ChatCures', { conditions: esc(statusNames(use.cures)) }));
  if (use.rest) always.push($l10n('SDM.Use.ChatRest'));
  if (hasUseActions(use.actions)) always.push($l10n('SDM.Use.Tip.Actions'));
  if (use.purge) always.push($l10n('SDM.Use.ChatPurge'));
  if (use.self) always.push($l10n('SDM.Use.SelfLabel'));
  if (use.requires_target && !use.self) always.push($l10n('SDM.Use.RequiresTargetLabel'));
  if (use.keep) always.push($l10n('SDM.Use.KeepLabel'));
  if (use.replenishes) always.push($fmt('SDM.Use.ChatReplenish', { item: $l10n(`SDM.Use.Replenishes.${use.replenishes}`) }));
  if (use.overdose?.status || use.overdose?.effect) always.push($l10n('SDM.Use.Tip.Overdose'));
  if (use.for?.trim()) always.push($fmt('SDM.Use.For', { for: esc(use.for.trim()) }));
  if (use.table) {
    const table = fromUuidSync(use.table);
    always.push($fmt('SDM.Use.Tip.Table', { table: esc(table?.name ?? $l10n('SDM.Trigger.Table')) }));
  }
  if (!lines.length && !always.length) lines.push($l10n('SDM.Use.Tip.Nothing'));

  // The title and the bullets: what it does (the dialog says the rest)
  const bullet = line => `<li>${`${line}`.replace(/:\s*$/, '')}</li>`;
  return `<strong>${esc($l10n('SDM.Use.Action'))}</strong><ul style="margin:2px 0 0 1em;padding:0">${[...lines, ...always].map(bullet).join('')}</ul>`;
}

/** Can it be used now? Returns a warning key, or null. */
export function blockedReason(item) {
  const system = item.system;
  // A trait: only its uses counter (if any) can stop it; it doesn't break or run out
  if (isTraitUse(item)) return getUsesCounter(item) && usesLeft(item) <= 0 ? 'SDM.Use.NoUses' : null;
  if (system.status === 'broken') return 'SDM.Use.Broken';
  if (system.resources === 'run_out') return 'SDM.Use.RunOut';
  const replenish = system.features?.has?.('replenish');
  if (!replenish && getUsesCounter(item)) return usesLeft(item) > 0 ? null : 'SDM.Use.NoUses';
  if (!replenish && system.features?.has?.('charges') && (Number(system.charges?.value) || 0) <= 0) return 'SDM.Use.NoCharges';
  return null;
}

export async function useItem(item) {
  const actor = item?.actor;
  if (!actor || !item.isOwner || !isUsable(item)) return;
  const blocked = blockedReason(item);
  if (blocked) {
    ui.notifications.warn($fmt(blocked, { item: item.name }));
    return;
  }

  // An item with an area: place it first; the tokens inside are the targets (none: nobody).
  // A Use that reaches nobody (a recharge, effects on a picked item) places no area.
  let areaTargets = null;
  let placed = null;
  if (useReachesArea(item) && canvas?.ready && canvas.scene) {
    placed = await placeArea({ actor, item });
    if (!placed) return;
    areaTargets = [...new Set(placed.tokens.map(token => token.actor).filter(Boolean))];
  }
  // Never on the user: needs another token targeted (or selected), and the user is left out
  const requireOther = !!item.system.use?.requires_target && !item.system.use?.self;
  const baseTargets = areaTargets
    ? requireOther
      ? areaTargets.filter(target => target !== actor)
      : areaTargets
    : item.system.use?.self
      ? [actor]
      : getTargets(actor, { requireOther });
  if (requireOther && !baseTargets.length) {
    ui.notifications.warn($fmt('SDM.Use.NeedsTarget', { item: item.name }));
    return;
  }
  const targets = targetsForUse(item, baseTargets);
  // Meant for the targets with one of its tags: nobody left, nothing is used
  if (baseTargets.length && !targets.length) return;
  // An area resolved by a save: its card asks everyone inside, and the harm and effects follow each save
  const areaSave = !!(areaTargets && itemArea(item)?.save);
  const choice = await chooseUse(item.system.use);
  if (!choice) return; // dialog closed
  const use = item.system.use;
  if (choice.askAbility) {
    choice.abilityKey = await chooseAbility(use.ability_group);
    if (!choice.abilityKey) return;
  }
  const restores = [];
  let rollHtml = '';
  let lastRoll = null;
  const rollFormula = async formula => {
    // Formulas can read counters and other values (@item.counters.doses.value)
    const roll = await new Roll(resolveFormula(formula, { item, actor }), actor.getRollData()).evaluate();
    lastRoll = roll;
    await showSideDice(roll);
    rollHtml += await roll.render();
    return Math.max(Number(roll.total) || 0, 0);
  };
  for (const kind of ['life', 'ability']) {
    if (!choice[kind]) continue;
    if (isFullRestore(use[kind])) {
      restores.push({ kind, full: true, ability: null, amount: 0, group: kind === 'ability' ? use.ability_group : '' });
      continue;
    }
    restores.push({ kind, ability: kind === 'ability' ? choice.abilityKey : null, amount: await rollFormula(use[kind]) });
  }
  if (choice.tempLife && use.temp_life?.trim()) {
    restores.push({
      kind: 'temp_life',
      amount: await rollFormula(use.temp_life),
      name: item.name,
      img: item.img,
      origin: item.uuid,
      duration: useDuration(use)
    });
  }
  // Harm always happens (not an option)
  if (use.harm?.trim()) {
    restores.push({
      kind: 'harm',
      amount: await rollFormula(use.harm),
      type: `${use.harm_type ?? ''}`.trim(),
      // For a resistance that keeps it to the roll's minimum
      minimum: minimumOf(lastRoll)
    });
  }
  // Cures always happen too
  const cures = (use.cures ?? []).filter(id => CONFIG.statusEffects.some(s => s.id === id));
  if (cures.length) restores.push({ kind: 'cure', statuses: cures });
  // A rest, every time (after the healing: the dialog then shows what is still missing)
  if (use.rest) restores.push({ kind: 'rest' });
  // Purges other consumables, every time
  if (use.purge) restores.push({ kind: 'purge', usedItem: item.uuid });
  // A replenisher: pick the item it recharges (none that fits: nothing is used up)
  const pickTargets = itemPickerTargets(actor);
  if (use.replenishes) {
    const picked = await pickReplenished(item, use.replenishes, pickTargets);
    if (!picked) return;
    restores.push({ kind: 'replenish', itemUuid: picked.uuid, name: picked.name });
  }
  // Overdose: counted on each target, a save once there are too many doses
  if (use.overdose?.status || use.overdose?.effect) {
    restores.push({ kind: 'overdose', itemUuid: item.uuid, key: getItemIdentifier(item) || item.id, overdose: { ...use.overdose } });
  }

  // An oil's effects go on the item picked now (its own effects: auras, mods and its mods stay on it),
  // lasting as long as the Use says unless the effect sets its own duration. Nothing else is copied:
  // a Use sends out only the effects its actions name.
  const duration = useDuration(use);
  let effects = (use.onto ? ontoEffects(item) : []).map(effect =>
    duration && !(Number(effect.duration?.value) > 0) ? { ...useCopyOf(item, effect), duration: { ...(effect.duration ?? {}), ...duration } } : useCopyOf(item, effect)
  );
  // Goes on an item (oil on a blade): its effects change one item picked now, not the targets
  if (use.onto && effects.length) {
    const picked = await pickItemOfKind(item, use.onto, pickTargets);
    if (!picked) return;
    restores.push({ kind: 'onItem', itemUuid: picked.uuid, name: picked.name, effects, source: item.name });
    effects = [];
  }
  const table = use.table ? await fromUuid(use.table) : null;
  // A lingering area that gives the item's effects (a halo) or hurts those inside (a trap) is a Use
  // of its own, even with nothing to restore, no effects copied and no Use actions
  const area = areaTargets ? itemArea(item) : null;
  const areaDoesSomething = !!area?.linger && (lingerEffects(item).length > 0 || !!area.round);
  // A trait's Use that only costs something (1 life to reshape bone) is a Use: the card says what it does
  const paidOnly = costParts(item, { formulas: true }).length > 0;
  if (!restores.length && !effects.length && !hasUseActions(use.actions) && !(areaSave && lingerEffects(item).length) && !areaDoesSomething && !paidOnly && table?.documentName !== 'RollTable') {
    ui.notifications.warn($fmt('SDM.Use.Nothing', { item: item.name }));
    return;
  }
  // Chat card: who used what on whom, and what it did (and who it is meant for: a reminder)
  // A trait's cost, paid by its bearer before anything happens (not enough: nothing does)
  const paid = await payUseCost(item, actor);
  if (!paid) return;
  const what = [];
  if (paid.length) what.push($fmt('SDM.Use.ChatCost', { cost: paid.join(', ') }));
  if (use.for?.trim()) what.push(`<i>${$fmt('SDM.Use.For', { for: esc(use.for.trim()) })}</i>`);
  for (const restore of restores) {
    if (restore.full && restore.kind === 'life') what.push($l10n('SDM.Use.RestoreAllLife'));
    else if (restore.full) what.push(abilityLabel(use));
    else if (restore.kind === 'life') what.push($fmt('SDM.Use.ChatLife', { amount: restore.amount }));
    else if (restore.kind === 'temp_life') what.push($fmt('SDM.Use.ChatTempLife', { amount: restore.amount }));
    else if (restore.kind === 'harm') what.push($fmt('SDM.Use.ChatHarm', { amount: restore.amount }));
    else if (restore.kind === 'cure') what.push($fmt('SDM.Use.ChatCures', { conditions: esc(statusNames(restore.statuses)) }));
    else if (restore.kind === 'rest') what.push($l10n('SDM.Use.ChatRest'));
    else if (restore.kind === 'purge') what.push($l10n('SDM.Use.ChatPurge'));
    else if (restore.kind === 'replenish') what.push($fmt('SDM.Use.ChatReplenish', { item: esc(restore.name) }));
    else if (restore.kind === 'onItem') {
      what.push($fmt('SDM.OnItem.Chat', { effects: restore.effects.map(e => esc(e.name)).join(', '), item: esc(restore.name) }) + (duration ? ` (${describeDuration(use)})` : ''));
    }
    else if (restore.kind === 'overdose') continue;
    else what.push($fmt('SDM.Use.ChatAbility', { amount: restore.amount, ability: $l10n(CONFIG.SDM.abilities[restore.ability]) }));
  }
  if (effects.length) {
    what.push(
      $fmt('SDM.Use.ChatEffects', { effects: effects.map(e => esc(e.name)).join(', ') }) +
        (duration ? ` (${describeDuration(use)})` : '')
    );
  }
  // Triggers on Use (this item's, and readied gear / traits / burdens watching it): on the card, then
  // their actions on the same targets
  const { itemRollTriggers, renderTriggers, runTriggerActions } = await import('../rolls/triggers.mjs');
  const fired = itemRollTriggers(item, 'use', { total: 0, dice: [] });
  // The Use's own actions (the same list as triggers'), as if a trigger of this item fired; an effect
  // it names lasts as long as the Use says ("for 1 day") when the action sets no duration
  const useTrigger = { ...use.actions, text: '' };
  const namesEffects = actionEffectIds(useTrigger).length > 0;
  if (namesEffects && !useTrigger.effect_duration && Number(use.duration?.value) > 0) {
    useTrigger.effect_duration = Number(use.duration.value);
    useTrigger.effect_duration_units = use.duration.units || '';
  }
  const useActions = hasUseActions(use.actions) ? [{ item, trigger: useTrigger }] : [];
  // The item picked then is what the card is about (a recharge, effects on an item): it names who
  // holds it, not the tokens the Use happened to have targeted
  const pickedOnly = restores.length > 0 && restores.every(r => r.kind === 'replenish' || r.kind === 'onItem');
  const pickedOwner = pickedOnly ? fromUuidSync(restores[0].itemUuid ?? '')?.actor : null;
  const cardTargets = pickedOwner ? [pickedOwner] : targets;
  const useMessage = await ChatMessage.create({
    speaker: ChatMessage.getSpeaker({ actor }),
    content: `<p><i class="fa-solid fa-hand-holding-medical"></i> ${$fmt('SDM.Use.Chat', {
      actor: esc(actor.name),
      item: esc(item.name),
      targets: cardTargets.map(t => esc(t.name)).join(', ')
    })}</p>${what.length ? `<p>${what.join('<br>')}</p>` : ''}${rollHtml}${renderTriggers(fired, { targets })}`
  });

  // A save area: its card, with the harm for each one by their save (buttons) and the effects on a failed one
  const harm = restores.find(r => r.kind === 'harm');
  if (areaSave) {
    const block = areaBlock(areaState({ mode: 'use', actor, item, kind: '', placed, total: harm?.amount ?? 0 }));
    const message = await createChatMessage({
      actor,
      content: cardWrap(cardHeader({ icon: 'fa-solid fa-bullseye', title: item.name }) + block.html, { kind: 'power' }),
      flags: { sdm: { areaCard: block.card } }
    });
    if (message) await requestAreaSaves(message);
  }

  // An item picked then (recharged, or with the effects put on it): done once, to its bearer — it
  // isn't one of the Use's targets (the token inside an area may not be the one holding it)
  for (const restore of restores.filter(r => r.kind === 'replenish' || r.kind === 'onItem')) {
    const owner = fromUuidSync(restore.itemUuid ?? '')?.actor;
    if (!owner) continue;
    const payload = { actorUuid: owner.uuid, restores: [restore], effects: [] };
    if (owner.isOwner) await applyToActor(payload);
    else if (game.users.activeGM) game.socket.emit(CHANNEL, { action: APPLY_ACTION, payload });
    else ui.notifications.warn($l10n('SDM.ErrorNoActiveGM'));
  }

  // Applied after the card, so the chat reads: use → healing
  for (const target of targets) {
    // In an area: harm less its reduction (Bystander); a save area's harm is on its card
    const own = areaSave
      ? restores.filter(r => r.kind !== 'harm')
      : restores.map(r => {
          if (r.kind !== 'harm') return r;
          // Its resistance to the Harm's type (none: the whole amount), then Bystander's level, as
          // an area's damage does
          const resisted = r.type ? resolveDamage(target, { total: r.amount, type: r.type, minimum: r.minimum ?? 0 }) : { amount: r.amount, mode: '' };
          const amount = areaTargets ? Math.max(resisted.amount - areaDamageReduction(target), 0) : resisted.amount;
          return { ...r, amount, mode: resisted.mode };
        });
    // The recharged / oiled item went above, to its own bearer
    const perTarget = own.filter(r => r.kind !== 'replenish' && r.kind !== 'onItem');
    const payload = { actorUuid: target.uuid, restores: perTarget, effects };
    if (target.isOwner) await applyToActor(payload);
    else if (game.users.activeGM) game.socket.emit(CHANNEL, { action: APPLY_ACTION, payload });
    else ui.notifications.warn($l10n('SDM.ErrorNoActiveGM'));
  }

  // The roll table, every time (strange beliefs, vision dreams…)
  if (table?.documentName === 'RollTable') await table.draw();

  // Before it is spent (the last one deletes the item, whose triggers and effects the actions need)
  if (useActions.length || fired.length) await runTriggerActions([...useActions, ...fired], { actor, targets });

  // The Use happened: announce it (visual effects, macros), with the area it was used in
  announce('use', {
    actor,
    token: tokenDocumentOf(actor),
    item,
    targets,
    message: useMessage,
    region: placed ? regionOf({ sceneId: canvas?.scene?.id, areaId: placed.areaId }) : null,
    areaId: placed?.areaId ?? ''
  });

  await spend(item);
}

/**
 * Counters a replenisher gives back (to their reset value): those that recharge (reset each round /
 * turn / rest / day / session, after combat, with a cooldown or a hero die), and those that count down
 * from full (reset value at their maximum) and are not full. Tallies that count up (kills) are left alone.
 */
function rechargeableCounters(item) {
  const usesKey = item.system?.uses?.counter;
  return Object.entries(item.system?.counters ?? {}).filter(([key, counter]) => {
    if (key === usesKey) return false;
    const value = Number(counter.value) || 0;
    const reset = counterReset(counter, item);
    if (value === reset) return false;
    if (counter.reset_each || counter.reset_on_combat_end || counter.hero_die || Number(counter.cooldown) > 0) return true;
    const max = counterMax(counter, item);
    return max !== null && reset >= max && value < reset;
  });
}

/** Something to give back: running low or run out, charges spent, its uses counter not full, a counter that recharges. */
function needsRecharge(item) {
  const system = item.system ?? {};
  if (['running_low', 'run_out'].includes(system.resources)) return true;
  if (system.features?.has?.('charges') && !system.features?.has?.('replenish') && (Number(system.charges?.value) || 0) < (Number(system.charges?.max) || 0)) return true;
  if (canRefillUses(item)) return true;
  return rechargeableCounters(item).length > 0;
}

/** Items a replenisher can recharge: something to give back, of its kind. */
function replenishable(item, kind) {
  const system = item.system ?? {};
  if (!needsRecharge(item)) return false;
  if (kind === 'small') {
    const cash = (Number(system.size?.value) || 0) * ({ soaps: 25, stones: 250, sacks: 2500 }[system.size?.unit] ?? 1);
    return cash <= 250;
  }
  if (kind === 'weapon') return system.type === 'weapon' || !!system.features?.has?.('weapon');
  // A dose: a consumable (a poison, a drug, a philter)
  if (kind === 'consumable') return item.type === 'gear' && !!system.features?.has?.('consumable');
  if (kind === 'machine') {
    // Vehicles and oldtech, and powered armor (a suit that runs on charges)
    return item.type === 'vehicle' || !!system.features?.has?.('oldtech') || !!system.armor?.powered;
  }
  if (kind === 'light') return isLightSource(item);
  return true;
}

/** Which item a replenisher recharges: the user's own first, then the targets' items that fit, picked in a dialog (null: none or closed). */
async function pickReplenished(item, kind, targets) {
  const candidates = targets.flatMap(actor => (actor.items?.contents ?? []).filter(other => other !== item && replenishable(other, kind)));
  if (!candidates.length) {
    ui.notifications.warn($fmt('SDM.Use.ReplenishNone', { item: item.name }));
    return null;
  }
  if (candidates.length === 1) return candidates[0];
  const several = new Set(candidates.map(c => c.actor)).size > 1;
  const options = candidates
    .map(c => {
      // What it is short of: run out, running low, its charges, or what needs recharging
      const state =
        c.system.resources === 'run_out'
          ? $l10n('SDM.ItemStatusRunOut')
          : c.system.resources === 'running_low'
            ? $l10n('SDM.ItemStatusRunningLow')
            : c.system.features?.has?.('charges') && (Number(c.system.charges?.value) || 0) < (Number(c.system.charges?.max) || 0)
              ? `${Number(c.system.charges.value) || 0}/${Number(c.system.charges.max) || 0}`
              : $l10n('SDM.Use.ReplenishSpent');
      return `<option value="${esc(c.uuid)}">${esc(several ? `${c.actor.name}: ${c.name}` : c.name)} (${esc(state)})</option>`;
    })
    .join('');
  const uuid = await foundry.applications.api.DialogV2.prompt({
    window: { title: item.name },
    content: `<div class="form-group"><label>${esc($l10n('SDM.Use.ReplenishPick'))}</label><select name="picked">${options}</select></div>`,
    ok: { label: 'SDM.Use.ReplenishGo', icon: 'fa-solid fa-battery-full', callback: (event, button) => button.form.elements.picked.value },
    rejectClose: false
  });
  if (!uuid) return null;
  const picked = candidates.find(c => c.uuid === uuid);
  // A pick that matches nothing (a stale dialog): say so instead of ending in silence
  if (!picked) ui.notifications.warn($fmt('SDM.Use.ReplenishNone', { item: item.name }));
  return picked ?? null;
}

/** Remove from the actor the effects that consumables copied onto it (not those of `except`). */
async function purgeEffectsOf(actor, except = '') {
  const ids = actor.effects
    .filter(e => {
      const used = e.getFlag('sdm', 'usedItem');
      if (!used || used === except) return false;
      const source = fromUuidSync(used);
      // A consumable (or one already used up and gone)
      return !source || isUsable(source);
    })
    .map(e => e.id);
  if (ids.length) await deleteEffects(actor, ids);
}

/** Put effects on an item (a trigger action): here when the user owns it, else by the Referee's game. */
export async function putEffectsOnItemOf(item, effects, { source = '' } = {}) {
  const actor = item?.actor;
  if (!actor || !effects?.length) return;
  if (item.isOwner) return putEffectsOnItem(item, effects, { source });
  const payload = { actorUuid: actor.uuid, restores: [{ kind: 'onItem', itemUuid: item.uuid, name: item.name, effects, source }], effects: [] };
  if (game.users.activeGM) game.socket.emit(CHANNEL, { action: APPLY_ACTION, payload });
  else ui.notifications.warn($l10n('SDM.ErrorNoActiveGM'));
}

/** Lower an actor's ability score (a trigger action): here, or by the Referee's game. */
export async function damageAbilityOf(actor, ability, amount, reason = '', { permanent = false } = {}) {
  if (!actor || !ability || !(amount > 0)) return;
  const payload = { actorUuid: actor.uuid, restores: [{ kind: 'abilityDamage', ability, amount, reason, permanent }], effects: [] };
  if (actor.isOwner) await applyToActor(payload);
  else if (game.users.activeGM) game.socket.emit(CHANNEL, { action: APPLY_ACTION, payload });
  else ui.notifications.warn($l10n('SDM.ErrorNoActiveGM'));
}

/** Purge an actor of consumables (a trigger action): here, or by the Referee's game. */
export async function purgeConsumables(actor, except = '') {
  if (!actor) return;
  const payload = { actorUuid: actor.uuid, restores: [{ kind: 'purge', usedItem: except }], effects: [] };
  if (actor.isOwner) await applyToActor(payload);
  else if (game.users.activeGM) game.socket.emit(CHANNEL, { action: APPLY_ACTION, payload });
  else ui.notifications.warn($l10n('SDM.ErrorNoActiveGM'));
}

/** A Use's own actions (the trigger action list): any of them set. */
export function hasUseActions(actions) {
  if (!actions) return false;
  return ['status', 'effect', 'effects', 'wear', 'counter', 'cast', 'use', 'light', 'charges_mode', 'life_mode', 'ability_damage', 'purge', 'dispel', 'revive', 'roll_formula', 'hero_dice', 'animate', 'noosphere', 'table', 'summon', 'summon_raise', 'create_item']
    .some(key => !!`${actions[key] ?? ''}`.trim());
}

const DIFFICULTY_STEPS = ['veryEasy', 'easy', '', 'hard', 'veryHard'];
const PERIOD_SECONDS = { days: 86400, weeks: 604800 };

/**
 * Count a dose on the actor (flags.sdm.doses.<item>: how many and since when). Once the doses within
 * the period are more than the free ones, the actor saves against the overdose condition (or effect);
 * escalating, each dose beyond moves the difficulty one step up (easy → standard → hard → very hard).
 */
async function overdoseDose(actor, { itemUuid, key, overdose }) {
  const now = game.time?.worldTime ?? 0;
  const span = PERIOD_SECONDS[overdose.period] ?? 0;
  const doses = actor.getFlag('sdm', 'doses')?.[key] ?? { count: 0, since: now };
  const fresh = span && now - (Number(doses.since) || 0) >= span;
  const count = (fresh ? 0 : Number(doses.count) || 0) + 1;
  await actor.update({ [`flags.sdm.doses.${key}`]: { count, since: fresh || !doses.count ? now : doses.since } });

  const beyond = count - (Number(overdose.after) || 0);
  if (beyond < 1) return;
  const start = Math.max(DIFFICULTY_STEPS.indexOf(overdose.difficulty ?? ''), 0);
  const difficulty = DIFFICULTY_STEPS[Math.min(start + (overdose.escalate ? beyond - 1 : 0), DIFFICULTY_STEPS.length - 1)];
  const item = fromUuidSync(itemUuid);
  const save = { ability: overdose.ability ?? '', difficulty, source: item?.name ?? '' };
  if (overdose.effect && item?.effects?.has(overdose.effect)) {
    await applyItemEffectToTargets(item, overdose.effect, actor, { targets: [actor], save });
  } else if (overdose.status) {
    await applyStatusToTargets(overdose.status, actor, { targets: [actor], save });
  }
}

/** "for 2 hours" */
function describeDuration(use) {
  const value = Number(use?.duration?.value) || 0;
  const units = use?.duration?.units;
  if (!value || !units) return '';
  return $fmt('SDM.Use.Duration', { value, units: $l10n(`SDM.Use.DurationUnit.${units}`) });
}

/** Replenish: usage roll (charges untouched). Uses counter: one use. Charges: one charge. Otherwise: one of its quantity. */
async function spend(item) {
  const system = item.system;
  // A trait is never used up: only its uses counter, if it has one
  if (isTraitUse(item)) {
    const update = getUsesCounter(item) ? spendUsesUpdate(item) : null;
    if (update) await item.update(update);
    return;
  }
  // Not used up: a usage roll, charges or uses still go; the item itself never does
  if (system.use?.keep && !system.features?.has?.('replenish') && !getUsesCounter(item) && !system.features?.has?.('charges')) return;
  if (system.features?.has?.('replenish')) {
    await item.spendUsage();
    return;
  }
  if (getUsesCounter(item)) {
    const update = spendUsesUpdate(item);
    if (update) await item.update(update);
    return;
  }
  if (system.features?.has?.('charges')) {
    const charges = Math.max((Number(system.charges?.value) || 0) - 1, 0);
    await item.update({
      'system.charges.value': charges,
      ...(charges === 0 ? { 'system.resources': 'run_out' } : lastChargeUpdate(item, charges))
    });
    return;
  }
  const quantity = (Number(system.quantity) || 1) - 1;
  if (quantity > 0) await item.update({ 'system.quantity': quantity });
  else await item.delete();
}

/** Usable items' effects only reach the actor when used, not while carried. */
export function isDormantEffect(effect) {
  return effect?.parent?.documentName === 'Item' && isConsumable(effect.parent);
}

/**
 * A trait Use's cost as words ("1d6-1 life, 1 hero die, 2 Strength"): its formulas, or the amounts
 * rolled (`amounts`).
 */
function costParts(item, { formulas = false, amounts = {} } = {}) {
  if (!isTraitUse(item)) return [];
  const use = item.system.use;
  const value = (key, formula) => (formulas ? `${formula ?? ''}`.trim() : amounts[key]);
  const parts = [];
  const life = value('life', use.cost_life);
  if (life) parts.push($fmt('SDM.Use.CostLife', { amount: life }));
  const hero = value('hero', use.cost_hero_dice);
  if (hero) parts.push($fmt('SDM.Use.CostHeroDice', { amount: hero }));
  const ability = use.cost_ability ? value('ability', use.cost_ability_amount) : 0;
  if (ability) parts.push(`${ability} ${$l10n(CONFIG.SDM.abilities[use.cost_ability])}`);
  const other = use.cost_ability_or ? value('abilityOr', use.cost_ability_amount) : 0;
  if (other) parts.push(`${other} ${$l10n(CONFIG.SDM.abilities[use.cost_ability_or])}`);
  return parts;
}

/** The costs of a trait Use that pays only one of them (asked): 'life', 'hero', 'ability', 'abilityOr'. */
function costOptions(use) {
  const filled = value => !!`${value ?? ''}`.trim();
  const options = [];
  if (filled(use.cost_life)) options.push('life');
  if (filled(use.cost_hero_dice)) options.push('hero');
  if (use.cost_ability && filled(use.cost_ability_amount)) options.push('ability');
  if (use.cost_ability_or && filled(use.cost_ability_amount)) options.push('abilityOr');
  return options;
}

/** One of them (a Use that costs this or that): the bearer picks; null when closed. */
async function pickCost(item, use) {
  const options = costOptions(use);
  if (options.length <= 1) return options[0] ?? '';
  const label = key =>
    key === 'life'
      ? $fmt('SDM.Use.CostLife', { amount: use.cost_life })
      : key === 'hero'
        ? $fmt('SDM.Use.CostHeroDice', { amount: use.cost_hero_dice })
        : `${use.cost_ability_amount} ${$l10n(CONFIG.SDM.abilities[key === 'ability' ? use.cost_ability : use.cost_ability_or])}`;
  const buttons = options.map((key, index) => ({ action: key, label: label(key), default: index === 0 }));
  return foundry.applications.api.DialogV2.wait({
    window: { title: item.name },
    content: `<p>${esc($l10n('SDM.Use.CostPick'))}</p>`,
    buttons,
    rejectClose: false
  });
}

/**
 * Pay a trait Use's cost from its bearer: life (it must keep at least 1), hero dice, ability points.
 * Returns the words of what was paid ([] when it costs nothing), or null when it can't be paid.
 */
async function payUseCost(item, actor) {
  if (!isTraitUse(item)) return [];
  const use = item.system.use;
  const roll = async formula => {
    if (!`${formula ?? ''}`.trim()) return 0;
    const result = await new Roll(resolveFormula(formula, { item, actor }), actor.getRollData()).evaluate();
    return Math.max(Math.round(Number(result.total) || 0), 0);
  };
  // Pays one of its costs (this or that): the bearer picks which
  const either = use.cost_either || !!use.cost_ability_or;
  const only = either ? await pickCost(item, use) : null;
  if (either && only === null) return null;
  const pays = key => !either || only === key;
  const abilityKey = either && only === 'abilityOr' ? use.cost_ability_or : use.cost_ability;
  const amounts = {
    life: pays('life') ? await roll(use.cost_life) : 0,
    hero: pays('hero') ? await roll(use.cost_hero_dice) : 0,
    ability: abilityKey && (pays('ability') || pays('abilityOr')) ? await roll(use.cost_ability_amount) : 0
  };
  const lifeNow = Number(actor.system?.life?.value) || 0;
  const heroNow = Number(actor.system?.hero_dice?.value) || 0;
  const abilityNow = Number(actor.system?.abilities?.[abilityKey]?.current) || 0;
  const short =
    (amounts.life && lifeNow <= amounts.life) ||
    (amounts.hero && (actor.type !== ActorType.CHARACTER || heroNow < amounts.hero)) ||
    (amounts.ability && (!actor.system?.abilities?.[abilityKey] || abilityNow < amounts.ability));
  const parts = [];
  if (amounts.life) parts.push($fmt('SDM.Use.CostLife', { amount: amounts.life }));
  if (amounts.hero) parts.push($fmt('SDM.Use.CostHeroDice', { amount: amounts.hero }));
  if (amounts.ability) parts.push(`${amounts.ability} ${$l10n(CONFIG.SDM.abilities[abilityKey])}`);
  if (short) {
    ui.notifications.warn($fmt('SDM.Use.CostShort', { item: item.name, cost: parts.join(', ') }));
    return null;
  }
  if (amounts.life) await changeLifeOf(actor, amounts.life, { reason: item.name, source: quietSource(item.name) });
  if (amounts.hero) await actor.update({ 'system.hero_dice.value': heroNow - amounts.hero });
  if (amounts.ability) await damageAbilityOf(actor, abilityKey, amounts.ability, item.name);
  return parts;
}
