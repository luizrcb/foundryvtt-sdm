import { ItemType } from './constants.mjs';
import { $fmt, $l10n } from './globalUtils.mjs';
import { deleteEffects } from './deleteEffects.mjs';

/**
 * Effects put on an item (not on a character) by a consumable's Use or a trigger: oil on a blade,
 * a charm on armor, a boost to a gun. They change the item itself (transfer off), last until
 * removed or for a time: rounds end with the combat's rounds, minutes … weeks with world time.
 * The end is kept on the effect (flags.sdm.onItem.ends) and checked here, by the active GM.
 */

export const ON_ITEM_FLAG = 'onItem';
const esc = text => foundry.utils.escapeHTML?.(String(text ?? '')) ?? String(text ?? '');

/** Kinds of item a consumable can go on (as picked on Use). */
export const ONTO_KINDS = ['any', 'weapon', 'armor', 'machine', 'small'];

/** Is this item of that kind? any; a weapon; armor; a machine (vehicles, oldtech); small (1 stone or less). */
export function itemOfKind(item, kind) {
  if (!item || item.type === ItemType.TRAIT) return false;
  const system = item.system ?? {};
  if (kind === 'weapon') return system.type === 'weapon' || !!system.features?.has?.('weapon');
  if (kind === 'armor') return system.type === 'armor' || system.type === 'ward';
  if (kind === 'machine') return item.type === 'vehicle' || !!system.features?.has?.('oldtech');
  if (kind === 'small') {
    const cash = (Number(system.size?.value) || 0) * ({ soaps: 25, stones: 250, sacks: 2500 }[system.size?.unit] ?? 1);
    return cash <= 250;
  }
  return item.type === ItemType.GEAR || item.type === 'vehicle';
}

/** Pick one of these actors' items of a kind (dialog); null when none fits or it is closed. */
export async function pickItemOfKind(source, kind, actors) {
  const candidates = actors.flatMap(actor => (actor?.items?.contents ?? []).filter(other => other !== source && itemOfKind(other, kind || 'any')));
  if (!candidates.length) {
    ui.notifications.warn($fmt('SDM.OnItem.None', { item: source.name }));
    return null;
  }
  const several = new Set(candidates.map(c => c.actor)).size > 1;
  const options = candidates.map(c => `<option value="${esc(c.uuid)}">${esc(several ? `${c.actor.name}: ${c.name}` : c.name)}</option>`).join('');
  const uuid = await foundry.applications.api.DialogV2.prompt({
    window: { title: source.name },
    content: `<div class="form-group"><label>${esc($l10n('SDM.OnItem.Pick'))}</label><select name="picked">${options}</select></div>`,
    ok: { label: 'SDM.OnItem.Go', icon: 'fa-solid fa-wand-magic-sparkles', callback: (event, button) => button.form.elements.picked.value },
    rejectClose: false
  });
  if (!uuid) return null;
  const picked = candidates.find(c => c.uuid === uuid);
  // A pick that matches nothing (a stale dialog): say so instead of ending in silence
  if (!picked) ui.notifications.warn($fmt('SDM.OnItem.None', { item: source.name }));
  return picked ?? null;
}

/** When an effect with this duration ends (null: until removed). Rounds outside combat: until removed. */
function endsFor(duration) {
  const value = Number(duration?.value) || 0;
  if (!value) return null;
  if (duration.units === 'rounds') {
    const combat = game.combat;
    return combat?.started ? { combat: combat.id, round: combat.round + value } : null;
  }
  if (duration.units === 'seconds') return { time: game.time.worldTime + value };
  return null;
}

/**
 * Put effects (effect data, as copied from an item) on `target`: they change the item itself.
 * `duration`: active effect duration data (rounds / seconds), or null for the effect's own (or none).
 * `until`: also ends at this event ('attack': the item's next attack). Returns the created effects.
 */
export async function putEffectsOnItem(target, effects, { duration = null, source = '', until = '' } = {}) {
  if (!target || !effects?.length) return [];
  // The same effect from the same source again (a second coat of oil) replaces the first: it doesn't stack
  const names = new Set(effects.map(effect => effect.name));
  const again = (target.effects?.contents ?? []).filter(
    existing => names.has(existing.name) && existing.getFlag('sdm', ON_ITEM_FLAG) && (existing.getFlag('sdm', ON_ITEM_FLAG)?.source ?? '') === source
  );
  if (again.length) await deleteEffects(target, again.map(existing => existing.id));
  const data = effects.map(effect => {
    const copy = foundry.utils.deepClone(effect);
    delete copy._id;
    copy.transfer = false;
    copy.disabled = false;
    if (duration) copy.duration = { ...(copy.duration ?? {}), ...duration };
    const ends = endsFor(copy.duration);
    foundry.utils.setProperty(copy, `flags.sdm.${ON_ITEM_FLAG}`, { source, ...(ends ? { ends } : {}), ...(until ? { until } : {}) });
    return copy;
  });
  return target.createEmbeddedDocuments('ActiveEffect', data);
}

/** The effects put on this item (by Use or triggers). */
export function effectsOnItem(item) {
  return (item?.effects?.contents ?? []).filter(effect => effect.getFlag('sdm', ON_ITEM_FLAG));
}

/** End the effects put on this item that last until an event (an attack). */
export async function endEffectsOnItem(item, event) {
  const ending = effectsOnItem(item).filter(effect => effect.getFlag('sdm', ON_ITEM_FLAG)?.until === event);
  if (ending.length) await endEffects(item, ending);
}

/**
 * An attack made with the item: effects lasting until the next attack serve this attack's damage roll
 * (which ends them); one still there from an earlier attack (it missed, no damage) ends now.
 */
export async function attackWithItem(item) {
  const lasting = effectsOnItem(item).filter(effect => effect.getFlag('sdm', ON_ITEM_FLAG)?.until === 'attack');
  const spent = lasting.filter(effect => effect.getFlag('sdm', ON_ITEM_FLAG)?.attacked);
  if (spent.length) await endEffects(item, spent);
  for (const effect of lasting.filter(e => !spent.includes(e))) await effect.setFlag('sdm', `${ON_ITEM_FLAG}.attacked`, true);
}

async function endEffects(item, effects) {
  await deleteEffects(item, effects.map(e => e.id));
  await ChatMessage.create({
    speaker: ChatMessage.getSpeaker({ actor: item.actor }),
    content: `<p><i class="fa-solid fa-hourglass-end"></i> ${esc($fmt('SDM.OnItem.Ended', { effects: effects.map(e => e.name).join(', '), item: item.name }))}</p>`
  });
}

/** Actors to check: world actors and the unlinked tokens of the viewed scenes. */
function actorsToCheck() {
  const actors = new Set(game.actors);
  for (const scene of game.scenes.filter(s => s.active || s.isView)) {
    for (const token of scene.tokens) if (!token.actorLink && token.actor) actors.add(token.actor);
  }
  return actors;
}

/** Remove the item effects whose time is up (combatEnded: that combat's round effects end too). */
async function expireItemEffects({ combatEnded = null } = {}) {
  if (!game.users.activeGM?.isSelf) return;
  const time = game.time.worldTime;
  for (const actor of actorsToCheck()) {
    for (const item of actor.items) {
      const ended = effectsOnItem(item).filter(effect => {
        const ends = effect.getFlag('sdm', ON_ITEM_FLAG)?.ends;
        if (!ends) return false;
        if (ends.time !== undefined) return time >= ends.time;
        if (ends.combat && ends.combat === combatEnded) return true;
        const combat = game.combats.get(ends.combat);
        if (!combat) return true; // its combat is gone
        return combat.round >= ends.round;
      });
      if (ended.length) await endEffects(item, ended);
    }
  }
}

export function setupItemEffects() {
  Hooks.on('updateCombat', (combat, changed) => {
    if ('round' in (changed ?? {})) expireItemEffects();
  });
  Hooks.on('deleteCombat', combat => expireItemEffects({ combatEnded: combat.id }));
  Hooks.on('updateWorldTime', () => expireItemEffects());
}
