/**
 * A weapon and its bearer (Eternal Weapon and Mortal Bearer): two characters paired. Each borrows the
 * abilities it lacks — the ones an effect marks faded (0. Weapon: strength, endurance, agility;
 * 0. Bearer: charisma, aura, thought) — from the other, live: shown, rolled, used for defenses and
 * spent on the one that has them. They also share one Player XP pool, kept on the weapon (the bearer
 * shows it and invests it too; its own stored value waits, untouched, for the end of the pairing).
 * The weapon's weapon items (its form) are mirrored on the bearer, so
 * the bearer attacks with them, carrying their weight; a mirror follows its source and goes with the pairing.
 *
 * Pairing: drop the bearer's actor on the weapon's sheet. The weapon gets a pet item for the bearer
 * (its free pet slot); deleting that item ends the pairing. Flags: flags.sdm.bond = { partner, role }
 * on both actors, flags.sdm.bondPet on the pet item, flags.sdm.bondMirror = source item uuid on mirrors.
 */
import { ActorType, GearType, ItemType, TraitType } from './constants.mjs';
import { $fmt, $l10n } from './globalUtils.mjs';

const BOND = 'bond';
const PET = 'bondPet';
const MIRROR = 'bondMirror';

/** The actor paired with this one (or null). */
export function bondPartner(actor) {
  const uuid = actor?.flags?.sdm?.[BOND]?.partner;
  if (!uuid) return null;
  const partner = fromUuidSync(uuid);
  return partner instanceof Actor && partner !== actor ? partner : null;
}

/** This actor's role in its pairing: 'weapon', 'bearer' or ''. */
export const bondRole = actor => `${actor?.flags?.sdm?.[BOND]?.role ?? ''}`;

/** A mirrored weapon item (the weapon's form, on its bearer). */
export const isBondMirror = item => !!item?.getFlag?.('sdm', MIRROR);

/** Is this item's mirrored copy on `actor` (the bearer)? */
export const isMirroredOn = (actor, item) =>
  !!item && (actor?.items ?? []).some(mirror => mirror.getFlag?.('sdm', MIRROR) === item.uuid);

/**
 * A pair's bonus that a mirrored copy of the weapon's gear carries: the weapon character's own
 * (`attack_bonus`, `damage_bonus`), read live at roll time so both sides always match.
 */
export function bondItemBonus(actor, item, field) {
  if (!isBondMirror(item)) return 0;
  return Number(bondPartner(actor)?.system?.[field]) || 0;
}

/**
 * Data preparation: the faded abilities take the partner's values (base, current, bonus) and say
 * whose they are (ability.borrowed: the partner's name).
 */
export function applyBondAbilities(actor) {
  const partner = bondPartner(actor);
  if (!partner) return;
  for (const [key, ability] of Object.entries(actor.system.abilities ?? {})) {
    const source = partner.system?.abilities?.[key];
    if (!ability?.faded || !source || source.faded) continue;
    ability.base = Number(source.base) || 0;
    ability.current = Number(source.current) || 0;
    ability.bonus = Number(source.bonus) || 0;
    ability.borrowed = partner.name;
  }
}

/** The borrowed abilities of an actor (keys). */
function borrowedKeys(actor) {
  return Object.entries(actor?.system?.abilities ?? {})
    .filter(([, ability]) => ability?.borrowed)
    .map(([key]) => key);
}

/**
 * Data preparation: a pair has one Player XP pool, kept on the weapon. The bearer shows it too
 * (its own stored value waits, untouched, for the end of the pairing).
 */
export function applyBondPlayerXp(actor) {
  if (bondRole(actor) !== 'bearer') return;
  const weapon = bondPartner(actor);
  if (!weapon) return;
  actor.system.player_experience = `${weapon.system?.player_experience ?? '0'}`;
}

/**
 * Actor._preUpdate: a Player XP change on the bearer goes to the weapon (the single pool).
 * Returns the weapon's update (or null); the change is taken out of this one.
 */
export function redirectPlayerXp(actor, changes, { reset = false } = {}) {
  const xp = changes?.system?.player_experience;
  if (xp === undefined || bondRole(actor) !== 'bearer') return null;
  const weapon = bondPartner(actor);
  if (!weapon) return null;
  delete changes.system.player_experience;
  // Rerolling the bearer is not a share: the pool stays as it is
  if (reset) return null;
  return { partner: weapon, update: { 'system.player_experience': `${xp}` } };
}

/**
 * Actor._preUpdate: a change to a borrowed ability (spent, damaged, restored) goes to the partner
 * that has it. Returns the partner's update (or null); the change is taken out of this one.
 */
export function redirectBorrowed(actor, changes) {
  const partner = bondPartner(actor);
  const abilities = changes?.system?.abilities;
  if (!partner || !abilities) return null;
  const update = {};
  for (const key of borrowedKeys(actor)) {
    const change = abilities[key];
    if (!change) continue;
    for (const field of ['current', 'base']) {
      if (change[field] === undefined) continue;
      if (Number(change[field]) !== Number(actor.system.abilities[key][field])) update[`system.abilities.${key}.${field}`] = change[field];
      delete change[field];
    }
  }
  return Object.keys(update).length ? { partner, update } : null;
}

const isWeaponItem = item =>
  item?.type === ItemType.GEAR &&
  (item.system?.type === GearType.WEAPON || !!item.system?.features?.has?.('weapon') || !!item.system?.bond_shared) &&
  !isBondMirror(item);

/** A power trait of the weapon character: its powers can be cast from the bearer too. */
const isPowerTrait = item =>
  item?.type === ItemType.TRAIT && item.system?.type === TraitType.POWER && !isBondMirror(item);

/** Items of the weapon mirrored on its bearer: its form (weapons, shared gear) and its power traits. */
const isMirrorSource = item => isWeaponItem(item) || isPowerTrait(item);

/**
 * A mirror of a weapon item, for the bearer: readied, flagged with its source. On the weapon the form
 * is the weapon itself (no slots); in the bearer's hands it weighs what it weighs. A mirror is never a
 * hallmark: the weapon character keeps that (its level still sets the mod slots).
 */
function mirrorData(item) {
  const data = item.toObject();
  delete data._id;
  delete data.folder;
  delete data.sort;
  delete data.system.slots_override;
  delete data.system.is_hallmark;
  data.system.readied = true;
  data.system.container = '';
  foundry.utils.setProperty(data, `flags.sdm.${MIRROR}`, item.uuid);
  return data;
}

/** Pair a weapon character with its bearer (the dropped actor). */
export async function pairBearer(weapon, bearer) {
  if (!weapon?.isOwner || !bearer?.isOwner) {
    ui.notifications.warn($fmt('SDM.Bond.NotOwner', { name: (!weapon?.isOwner ? weapon : bearer)?.name ?? '' }));
    return false;
  }
  for (const actor of [weapon, bearer]) if (bondPartner(actor)) await unpair(actor);
  await weapon.setFlag('sdm', BOND, { partner: bearer.uuid, role: 'weapon' });
  await bearer.setFlag('sdm', BOND, { partner: weapon.uuid, role: 'bearer' });
  await weapon.createEmbeddedDocuments(
    'Item',
    [{ name: bearer.name, type: ItemType.GEAR, img: bearer.img, system: { type: GearType.PET, pet: bearer.uuid, size: { value: 1, unit: 'soaps' } }, flags: { sdm: { [PET]: true } } }],
    { sdmBond: true }
  );
  const mirrors = weapon.items.filter(isMirrorSource).map(mirrorData);
  if (mirrors.length) await bearer.createEmbeddedDocuments('Item', mirrors, { sdmBond: true });
  ui.notifications.info($fmt('SDM.Bond.Paired', { bearer: bearer.name, weapon: weapon.name }));
  return true;
}

/** End a pairing (either side): flags off, the pet item and the mirrors gone. */
export async function unpair(actor) {
  const partner = bondPartner(actor);
  const weapon = bondRole(actor) === 'weapon' ? actor : partner;
  const bearer = weapon === actor ? partner : actor;
  for (const side of [weapon, bearer]) if (side?.isOwner && side.getFlag('sdm', BOND)) await side.unsetFlag('sdm', BOND);
  const pets = weapon?.isOwner ? weapon.items.filter(item => item.getFlag('sdm', PET)).map(item => item.id) : [];
  if (pets.length) await weapon.deleteEmbeddedDocuments('Item', pets, { sdmBond: true });
  const mirrors = bearer?.isOwner ? bearer.items.filter(isBondMirror).map(item => item.id) : [];
  if (mirrors.length) await bearer.deleteEmbeddedDocuments('Item', mirrors, { sdmBond: true });
  if (weapon && bearer) ui.notifications.info($fmt('SDM.Bond.Unpaired', { bearer: bearer.name, weapon: weapon.name }));
}

/** Drop of a character on a character's sheet: make it the bearer of this one (asks first). */
export async function dropBearer(weapon, dropped) {
  if (weapon?.type !== ActorType.CHARACTER || dropped?.type !== ActorType.CHARACTER || dropped === weapon) return false;
  if (bondPartner(weapon) === dropped) return false;
  const yes = await foundry.applications.api.DialogV2.confirm({
    window: { title: weapon.name },
    content: `<p>${$fmt('SDM.Bond.Confirm', { bearer: foundry.utils.escapeHTML(dropped.name), weapon: foundry.utils.escapeHTML(weapon.name) })}</p>`,
    rejectClose: false
  });
  if (!yes) return false;
  return pairBearer(weapon, dropped);
}

/** The partner's sheets and data follow this actor's changes (its abilities, its name, the shared XP). */
function onUpdateActor(actor, changes) {
  if (
    !changes.system?.abilities &&
    changes.system?.player_experience === undefined &&
    changes.name === undefined &&
    !changes.effects &&
    !changes.flags?.sdm?.bond
  )
    return;
  const partner = bondPartner(actor);
  if (!partner) return;
  partner.reset();
  partner.sheet?.rendered && partner.sheet.render(false);
}

/** An effect on one side changes what the other borrows. */
function onEffectChanged(effect) {
  const actor = effect.parent instanceof Actor ? effect.parent : effect.parent?.parent;
  const partner = actor instanceof Actor ? bondPartner(actor) : null;
  if (!partner) return;
  partner.reset();
  partner.sheet?.rendered && partner.sheet.render(false);
}

/** The weapon's form and power traits: mirrored on the bearer (created, changed, deleted with them). */
async function onItemCreated(item, options, userId) {
  if (userId !== game.user.id || options?.sdmBond || !isMirrorSource(item) || bondRole(item.parent) !== 'weapon') return;
  const bearer = bondPartner(item.parent);
  if (bearer?.isOwner) await bearer.createEmbeddedDocuments('Item', [mirrorData(item)], { sdmBond: true });
}

async function onItemUpdated(item, changes, options, userId) {
  if (userId !== game.user.id || options?.sdmBond || isBondMirror(item) || bondRole(item.parent) !== 'weapon') return;
  const bearer = bondPartner(item.parent);
  if (!bearer?.isOwner) return;
  const mirrors = bearer.items.filter(mirror => mirror.getFlag('sdm', MIRROR) === item.uuid);
  // No longer a weapon, shared gear or a power trait: its copy goes
  if (!isMirrorSource(item)) {
    if (mirrors.length) await bearer.deleteEmbeddedDocuments('Item', mirrors.map(m => m.id), { sdmBond: true });
    return;
  }
  const fresh = mirrorData(item);
  // Just made a weapon or shared (Shared in a bond ticked): the bearer gets its copy now
  if (!mirrors.length) return bearer.createEmbeddedDocuments('Item', [fresh], { sdmBond: true });
  const updates = mirrors.map(mirror => ({ _id: mirror.id, name: fresh.name, img: fresh.img, system: { ...fresh.system, readied: mirror.system.readied, is_hallmark: false }, 'system.-=slots_override': null }));
  await bearer.updateEmbeddedDocuments('Item', updates, { sdmBond: true });
}

async function onItemDeleted(item, options, userId) {
  if (userId !== game.user.id || options?.sdmBond) return;
  // The bearer's pet item gone: the pairing ends
  if (item.getFlag('sdm', PET) && item.parent) return unpair(item.parent);
  if (!isMirrorSource(item) || bondRole(item.parent) !== 'weapon') return;
  const bearer = bondPartner(item.parent);
  const mirrors = bearer?.isOwner ? bearer.items.filter(mirror => mirror.getFlag('sdm', MIRROR) === item.uuid).map(m => m.id) : [];
  if (mirrors.length) await bearer.deleteEmbeddedDocuments('Item', mirrors, { sdmBond: true });
}

/** A mirror stays while they are paired: it can't be deleted by hand, nor copied anywhere else. */
function onPreDeleteMirror(item, options, userId) {
  if (options?.sdmBond || !isBondMirror(item)) return;
  // The Referee can always remove it, and anyone once the pairing is gone
  if (game.users.get(userId)?.isGM || !bondPartner(item.parent)) return;
  if (userId === game.user.id) ui.notifications.warn($fmt('SDM.Bond.MirrorStays', { item: item.name }));
  return false;
}

function onPreCreateMirror(item, data, options) {
  if (options?.sdmBond || !foundry.utils.getProperty(data, `flags.sdm.${MIRROR}`)) return;
  return false;
}

/** One of a pair deleted: the other is left on its own (no flag, no pet item, no mirrors). */
async function onDeleteActor(actor, options, userId) {
  if (userId !== game.user.id) return;
  for (const other of game.actors ?? []) {
    if (other.flags?.sdm?.[BOND]?.partner !== actor.uuid || !other.isOwner) continue;
    await other.unsetFlag('sdm', BOND);
    const leftovers = other.items.filter(item => isBondMirror(item) || item.getFlag('sdm', PET)).map(item => item.id);
    if (leftovers.length) await other.deleteEmbeddedDocuments('Item', leftovers, { sdmBond: true });
  }
}

/**
 * A paired actor's sheet: a bar under the header naming the partner ("Bears Ur Gun", "Borne by Kesh")
 * that opens its sheet, and a link mark on the mirrored form's row (opens the weapon).
 */
function onRenderActorSheet(app, html) {
  const actor = app.document ?? app.actor;
  const root = html instanceof HTMLElement ? html : html?.[0];
  if (!root || !(actor instanceof Actor)) return;
  root.querySelector('.sdm-bond-banner')?.remove();
  const partner = bondPartner(actor);
  if (!partner) return;
  const esc = foundry.utils.escapeHTML;
  const label = bondRole(actor) === 'weapon' ? 'SDM.Bond.BorneBy' : 'SDM.Bond.Bears';
  const banner = document.createElement('div');
  banner.className = 'sdm-form-banner sdm-bond-banner';
  banner.innerHTML =
    `${partner.img ? `<img src="${esc(partner.img)}" alt="" />` : '<i class="fa-solid fa-link"></i>'}` +
    `<span class="sdm-form-name">${esc($fmt(label, { name: partner.name }))}</span>` +
    `<button type="button" class="sdm-bond-open"><i class="fa-solid fa-up-right-from-square" inert></i> ${esc($l10n('SDM.Bond.Open'))}</button>`;
  banner.querySelector('.sdm-bond-open')?.addEventListener('click', event => {
    event.preventDefault();
    partner.sheet?.render(true);
  });
  (root.querySelector('.window-content') ?? root).prepend(banner);
  for (const row of root.querySelectorAll('[data-item-id]')) {
    const item = actor.items.get(row.dataset.itemId);
    if (!isBondMirror(item) || row.querySelector('.sdm-bond-source')) continue;
    const mark = document.createElement('a');
    mark.className = 'sdm-bond-source';
    mark.dataset.tooltip = $fmt('SDM.Bond.From', { name: partner.name });
    mark.innerHTML = '<i class="fa-solid fa-link" inert></i>';
    mark.addEventListener('click', event => {
      event.preventDefault();
      event.stopPropagation();
      partner.sheet?.render(true);
    });
    (row.querySelector('.item-name') ?? row).append(mark);
  }
}

export function setupBonds() {
  Hooks.on('renderActorSheetV2', onRenderActorSheet);
  Hooks.on('deleteActor', onDeleteActor);
  Hooks.on('updateActor', onUpdateActor);
  Hooks.on('createActiveEffect', onEffectChanged);
  Hooks.on('updateActiveEffect', onEffectChanged);
  Hooks.on('deleteActiveEffect', onEffectChanged);
  Hooks.on('createItem', onItemCreated);
  Hooks.on('updateItem', onItemUpdated);
  Hooks.on('deleteItem', onItemDeleted);
  Hooks.on('preDeleteItem', onPreDeleteMirror);
  Hooks.on('preCreateItem', onPreCreateMirror);
}
