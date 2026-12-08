/**
 * Implants: gear with the `implant` feature is attached to its bearer's body; removing it (deleting
 * it from the actor) costs 1 life, as the feature says. The life loss goes through the usual flow
 * (the owner here, else the active Referee: app/use-item.mjs), with the item named as the reason.
 */
import { ItemType } from './constants.mjs';
import { $fmt } from './globalUtils.mjs';
import { changeLifeOf } from '../app/use-item.mjs';

const IMPLANT_COST = 1;

async function onDeleteItem(item, options, userId) {
  if (userId !== game.user.id || !(item.parent instanceof Actor)) return;
  if (item.type !== ItemType.GEAR || !item.system?.features?.has?.('implant')) return;
  await changeLifeOf(item.parent, IMPLANT_COST, { reason: $fmt('SDM.Implant.Removed', { item: item.name }) });
}

/** Registered once (sdm.mjs): removing an implant costs its bearer life. */
export function setupImplants() {
  Hooks.on('deleteItem', onDeleteItem);
}
