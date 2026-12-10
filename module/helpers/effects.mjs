/**
 * Whether an effect follows its item to the actor (transfer) or stays on the item itself — the mark
 * the effect's own sheet and the compendia show. Effect lists leave it out: they only hold effects
 * already on the actor or on the item.
 * Only where the core asks the question: an effect on an actor always has transfer off (the core sets
 * it), so the mark would say "stays on the item" about an actor's own effect.
 * @param {ActiveEffect|object} effect    The effect, or its index entry in a compendium pack
 * @return {'actor'|'item'|''}            '' when there is no mark to show
 */
export function effectTransferMark(effect) {
  if (!effect) return '';
  if (effect.parent?.documentName === 'Actor') return '';
  return effect.transfer === false ? 'item' : 'actor';
}

/**
 * Prepare the data structure for Active Effects which are currently embedded in an Actor or Item.
 * @param {ActiveEffect[]} effects    A collection or generator of Active Effect documents to prepare sheet data for
 * @return {object}                   Data for rendering
 */
export function prepareActiveEffectCategories(effects) {
  // Define effect header categories
  const categories = {
    temporary: {
      type: 'temporary',
      label: game.i18n.localize('SDM.Effect.Temporary'),
      effects: []
    },
    passive: {
      type: 'passive',
      label: game.i18n.localize('SDM.Effect.Passive'),
      effects: []
    },
    inactive: {
      type: 'inactive',
      label: game.i18n.localize('SDM.Effect.Inactive'),
      effects: []
    }
  };

  // Iterate over active effects, classifying them into categories
  for (const e of effects) {
    if (e.disabled) categories.inactive.effects.push(e);
    else if (e.isTemporary || e.getFlag?.('sdm', 'temporary')) categories.temporary.effects.push(e);
    else categories.passive.effects.push(e);
  }

  // Sort each category
  for (const c of Object.values(categories)) {
    c.effects.sort((a, b) => (a.sort || 0) - (b.sort || 0));
  }
  return categories;
}

/**
 * An effect that belongs to the item itself, not to whoever uses it: a mod (or a hallmark upgrade),
 * an aura, one put on the item by an oil or a trigger, or — unless `changes` is off — one that changes
 * only the item's own properties (the keys of the effect editor's item list). A Use never passes these
 * on: it sends out only what its actions name.
 * Works on an effect document and on its raw source (the item migration).
 */
export function effectOwnedByItem(effect, { changes = true } = {}) {
  const system = effect?.system ?? {};
  if (system.isItemMod || system.aura?.enabled) return true;
  if (effect?.flags?.sdm?.onItem ?? effect?.getFlag?.('sdm', 'onItem')) return true;
  const list = system.changes ?? [];
  if (!changes || !list.length) return false;
  const itemKeys = new Set(CONFIG.SDM?.itemPropertiesToActiveEffects ?? []);
  return list.every(change => itemKeys.has(change.key));
}

/** Every list of actions in an item's source: its triggers, its Use actions and those of its effects (mods). */
function actionListsOf(source) {
  const lists = [];
  const push = value => {
    if (Array.isArray(value)) lists.push(value);
  };
  push(source?.system?.triggers);
  if (source?.system?.use?.actions) lists.push([source.system.use.actions]);
  for (const effect of source?.effects ?? []) push(effect?.system?.triggers);
  return lists;
}

/** The ids of a list of effect references, splitting the comma-joined strings older builds saved. */
function effectIdsOf(values) {
  return values
    .flatMap(value => `${value ?? ''}`.split(','))
    .map(id => id.trim())
    .filter(Boolean);
}

/**
 * The effects an action copies: its `effects` list, or the older single `effect` when that list is
 * empty. A value a multi-select saved as one comma-joined string reads as one id per entry.
 */
export function actionEffectIds(action) {
  const raw = action?.effects;
  const effects = Array.isArray(raw) ? raw : ((raw === undefined) || (raw === null)) ? [] : [raw];
  const ids = effects.length ? effectIdsOf(effects) : effectIdsOf([action?.effect]);
  return [...new Set(ids)];
}

/**
 * Older item data, on load: an action's single `effect` moves into its `effects` list (triggers, the
 * Use actions, a mod's triggers), and a Use that relied on copying every effect of the item names the
 * one it had. A Use used to copy them all; now it sends only the ones it names (its actions' Effects,
 * or an oil's `use.onto`). Auras, mods, effects put on the item and effects that change the item
 * itself were never what a Use does, and are left out.
 */
export function migrateItemEffectsData(source) {
  for (const list of actionListsOf(source)) {
    for (const action of list) {
      if (!action || typeof action !== 'object') continue;
      const raw = action.effects;
      const listed = (raw !== undefined) && (raw !== null);
      if (!action.effect && !listed) continue;
      // The old single effect joins the list, and a multi-select saved as one comma-joined string
      // (older builds) splits back into one id per entry
      const current = !listed ? [] : Array.isArray(raw) ? raw : [raw];
      const ids = [...new Set([...effectIdsOf(action.effect ? [action.effect] : []), ...effectIdsOf(current)])];
      if (action.effect || (ids.length !== current.length) || ids.some((id, index) => `${current[index]}` !== id)) {
        action.effects = ids;
        action.effect = '';
      }
    }
  }
  const system = source?.system ?? {};
  const use = system.use;
  if (!use) return;
  const usable = source.type === 'trait' ? !!use.enabled : (system.features ?? []).includes('consumable');
  if (!usable || use.onto) return;
  const actions = use.actions ?? {};
  if (actions.effect || (actions.effects ?? []).length) return;
  const effects = (source.effects ?? []).filter(
    effect => effect && !effect.disabled && !effectOwnedByItem(effect) && !(source.type === 'trait' && effect.transfer)
  );
  // Several: no way to know which ones the book meant; the Referee names them in the Use
  if (effects.length !== 1 || !effects[0]._id) return;
  use.actions = actions;
  actions.effects = [effects[0]._id];
  actions.effect_target = use.self ? 'self' : 'targets';
  if (Number(use.duration?.value) > 0) {
    actions.effect_duration = Number(use.duration.value);
    actions.effect_duration_units = use.duration.units || '';
  }
}
