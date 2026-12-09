/**
 * A weapon and its bearer (Eternal Weapon and Mortal Bearer): two characters paired. Each borrows the
 * abilities it lacks — the ones an effect marks faded (0. Weapon: strength, endurance, agility;
 * 0. Bearer: charisma, aura, thought) — from the other, live: shown, rolled, used for defenses and
 * spent on the one that has them. They also share one Player XP pool, kept on the weapon (the bearer
 * shows it and invests it too; its own stored value waits, untouched, for the end of the pairing).
 * The weapon's weapon items (its form) are mirrored on the bearer, so
 * the bearer attacks with them, carrying their weight; a mirror follows its source and goes with the pairing.
 * Spending resources (charges, uses, counters, quantity) works from either side: the mirror and its source
 * are one thing, so what the bearer spends shows on the weapon's item too (other changes go on the source).
 *
 * Pairing: drop the bearer's actor on the weapon's sheet. The weapon gets a pet item for the bearer
 * (its free pet slot); deleting that item ends the pairing. Flags: flags.sdm.bond = { partner, role }
 * on both actors, flags.sdm.bondPet on the pet item, flags.sdm.bondMirror = source item uuid on mirrors.
 */
import { ActorType, GearType, ItemType, TraitType } from './constants.mjs';
import { getLevel } from './actorUtils.mjs';
import { $fmt, $l10n } from './globalUtils.mjs';

const BOND = 'bond';
const PET = 'bondPet';
const MIRROR = 'bondMirror';
const EFFECT_MIRROR = 'bondMirrorEffect';
const FORM = 'formItem';
// Actors being deleted: their mirrored items go with them (the copy in the bearer's hands)
const DELETING_ACTORS = new WeakSet();

/** The actor paired with this one (or null). */
export function bondPartner(actor) {
  const uuid = actor?.flags?.sdm?.[BOND]?.partner;
  if (!uuid) return null;
  const partner = fromUuidSync(uuid);
  return partner instanceof Actor && partner !== actor ? partner : null;
}

/** The weapon is out on the grid: its token is on this scene (the bearer's copies wait). */
function weaponOnScene(actor) {
  const weapon = bondRole(actor) === 'bearer' ? bondPartner(actor) : null;
  return !!weapon && !!canvas?.scene?.tokens?.some(token => token.actorId === weapon.id);
}

/** Open a sheet, or close/minimize it when already open (the core's character sheet toggle). */
function toggleActorSheet(actor) {
  const sheet = actor?.sheet;
  if (!sheet) return null;
  if (sheet.rendered) {
    const minimized = sheet instanceof foundry.applications.api.ApplicationV2 ? sheet.minimized : sheet._minimized;
    if (minimized) sheet.maximize();
    else sheet.close();
  } else sheet.render(true);
  return sheet;
}

/**
 * Keybinding: opens (or, like the core's character sheet key, closes/minimizes) the bearer's sheet
 * when the character played is a paired weapon. The character played is the single controlled
 * token's actor, else the configured character. A selected bearer opens its own sheet; anything
 * else opens nothing.
 */
export function toggleBearerSheet() {
  const token = canvas?.ready && canvas.tokens.controlled.length === 1 ? canvas.tokens.controlled[0] : null;
  // An unlinked token keeps its own copy of the actor: the pairing flag is read from the world
  // actor (a token made before the pairing would otherwise not know it), the sheet from the token
  const actor = token ? token.actor : game.user.character;
  const base = token?.document?.baseActor;
  if (!actor && !base) return null;
  const role = bondRole(actor) || bondRole(base);
  // The selected token is the bearer: show the bearer itself
  if (token && role === 'bearer') return toggleActorSheet(actor ?? base);
  if (role !== 'weapon') return null;
  const bearer = bondPartner(actor) ?? bondPartner(base);
  if (!bearer) return null;
  return toggleActorSheet(bearer);
}

/** This actor's role in its pairing: 'weapon', 'bearer' or ''. */
export const bondRole = actor => `${actor?.flags?.sdm?.[BOND]?.role ?? ''}`;

/** A mirrored weapon item (the weapon's form, on its bearer). */
export const isBondMirror = item => !!item?.getFlag?.('sdm', MIRROR);

/** Is this item's mirrored copy on `actor` (the bearer)? */
export const isMirroredOn = (actor, item) =>
  !!item && (actor?.items ?? []).some(mirror => mirror.getFlag?.('sdm', MIRROR) === item.uuid);

/** The weapon character's form item (its body): the item whose level and XP follow the character. */
export function formItemOf(actor) {
  const id = actor?.flags?.sdm?.[FORM];
  return id ? actor.items?.get(id) ?? null : null;
}

/** Is this item the form of the weapon character that has it? */
export function isWeaponForm(item) {
  const actor = item?.parent;
  return !!actor && actor.flags?.sdm?.[FORM] === item.id;
}

/**
 * The weapon character's form: asked when it gets a bearer (always), marked as a hallmark whose level
 * and XP follow the character. Its mod slots and level-up upgrades are the hallmark rules.
 */
export async function askWeaponForm(weapon) {
  if (!weapon?.isOwner) return null;
  const candidates = weapon.items.filter(isWeaponItem);
  if (!candidates.length) {
    ui.notifications.warn($fmt('SDM.WeaponForm.None', { name: weapon.name }));
    return null;
  }
  const current = formItemOf(weapon);
  const esc = foundry.utils.escapeHTML;
  const options = candidates
    .map(item => `<option value="${item.id}"${item === current ? ' selected' : ''}>${esc(item.name)}</option>`)
    .join('');
  const data = await foundry.applications.api.DialogV2.prompt({
    window: { title: $l10n('SDM.WeaponForm.Title'), icon: 'fa-solid fa-shield-halved' },
    content: `<p>${$fmt('SDM.WeaponForm.Ask', { name: esc(weapon.name) })}</p>
      <div class="form-group"><label>${$l10n('SDM.WeaponForm.Label')}</label>
      <div class="form-fields"><select name="form">${options}</select></div></div>`,
    modal: true,
    rejectClose: false,
    ok: {
      label: $l10n('SDM.WeaponForm.Confirm'),
      icon: 'fa-solid fa-check',
      callback: (event, button) => ({ form: button.form.elements.form.value })
    }
  });
  const form = data ? weapon.items.get(data.form) : null;
  if (!form) return null;
  await weapon.update({ [`flags.sdm.${FORM}`]: form.id });
  await syncFormHallmark(weapon, form);
  // An older pair: the form's effects (its mods) are brought to the bearer's copy now
  const bearer = bondPartner(weapon);
  const mirror = mirrorItemFor(bearer, form);
  if (bearer?.isOwner && mirror) {
    await bearer.deleteEmbeddedDocuments('Item', [mirror.id], { sdmBond: true });
    await bearer.createEmbeddedDocuments('Item', [mirrorItemData(form)], { sdmBond: true });
  }
  return form;
}

/** The form's hallmark level and XP follow the weapon character's own (never its pending upgrades). */
export async function syncFormHallmark(weapon, form = formItemOf(weapon)) {
  if (!weapon || weapon.type !== ActorType.CHARACTER || !form) return;
  const xp = `${parseInt(weapon.system?.experience, 10) || 0}`;
  const level = getLevel(parseInt(xp, 10) || 0);
  const hallmark = form.system?.hallmark ?? {};
  const update = {};
  if (`${hallmark.experience ?? '0'}` !== xp) update['system.hallmark.experience'] = xp;
  if (Number(hallmark.level) !== level) update['system.hallmark.level'] = level;
  // The form never keeps upgrades of its own: the character's level-up dialog offers them
  if (Number(hallmark.pending_upgrades) !== 0) update['system.hallmark.pending_upgrades'] = 0;
  if (Number(hallmark.upgrades_level) !== level) update['system.hallmark.upgrades_level'] = level;
  if (!form.system?.is_hallmark) update['system.is_hallmark'] = true;
  // The form is the character's body: always readied
  if (!form.system?.readied) update['system.readied'] = true;
  if (Object.keys(update).length) await form.update(update, { sdmFormSync: true });
}

/**
 * A pair's bonus that a mirrored copy of the weapon's gear carries: the weapon character's own
 * (`attack_bonus`, `damage_bonus`), read live at roll time so both sides always match.
 */
export function bondItemBonus(actor, item, field) {
  if (!isBondMirror(item)) return 0;
  return Number(bondPartner(actor)?.system?.[field]) || 0;
}

/**
 * The critical damage multiplier of a roll made with this item: the bearer's and the weapon
 * character's (a double-critical weapon upgrade works through the mirror; it doesn't stack twice).
 */
export function bondDamageMultiplier(actor, item) {
  const own = Number(actor?.system?.base_damage_multiplier) || 2;
  if (!isBondMirror(item)) return own;
  return Math.max(own, Number(bondPartner(actor)?.system?.base_damage_multiplier) || 2);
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
 * Data preparation: the weapon is out on the grid (its token on this scene), so the bearer's copies
 * of its gear (the mirrors) wait — faded on the sheet and not readied: they no longer take slots,
 * weigh on the bearer or are used from here while the weapon itself is on the map.
 */
export function applyBondMirrorAway(actor) {
  if (!weaponOnScene(actor)) return;
  for (const item of actor.items) {
    if (item.type === ItemType.GEAR && isBondMirror(item)) item.system.readied = false;
  }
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

export const isWeaponItem = item =>
  item?.type === ItemType.GEAR &&
  (item.system?.type === GearType.WEAPON || !!item.system?.features?.has?.('weapon') || !!item.system?.bond_shared) &&
  !isBondMirror(item);

/** A power trait of the weapon character: its powers can be cast from the bearer too. */
const isPowerTrait = item =>
  item?.type === ItemType.TRAIT && item.system?.type === TraitType.POWER && !isBondMirror(item);

/** Items of the weapon mirrored on its bearer: its form (weapons, shared gear) and its power traits. */
const isMirrorSource = item => isWeaponItem(item) || isPowerTrait(item);

/** The item takes no inventory slots (`slots_override` 0: the weapon as the body, an implant). */
const takesNoSlots = system =>
  system?.slots_override !== undefined && system?.slots_override !== null && Number(system.slots_override) === 0;

/**
 * A mirror of a weapon item, for the bearer: readied, flagged with its source. On the weapon the form
 * is the weapon itself (no slots); in the bearer's hands it weighs what it weighs — unless the item
 * takes no slots, which the copy keeps. A mirror is never a hallmark: the weapon character keeps that
 * (its level still sets the mod slots).
 */
function mirrorData(item) {
  const data = item.toObject();
  delete data._id;
  delete data.folder;
  delete data.sort;
  // A form that takes no slots takes none in the bearer's hands either; any other override is the
  // weapon's own, and the copy weighs what it weighs
  if (!takesNoSlots(data.system)) delete data.system.slots_override;
  delete data.system.is_hallmark;
  data.system.readied = true;
  data.system.container = '';
  foundry.utils.setProperty(data, `flags.sdm.${MIRROR}`, item.uuid);
  return data;
}

/** Mirror item data, with each effect flagged with the source effect (changes follow their own). */
function mirrorItemData(item) {
  const data = mirrorData(item);
  const sourceEffects = new Map((item.effects?.contents ?? []).map(effect => [effect._id, effect.uuid]));
  for (const effect of data.effects ?? []) {
    const uuid = sourceEffects.get(effect._id);
    if (uuid) foundry.utils.setProperty(effect, `flags.sdm.${EFFECT_MIRROR}`, uuid);
  }
  return data;
}

/** Pair a weapon character with its bearer (the dropped actor). */
export async function pairBearer(weapon, bearer) {
  if (!weapon?.isOwner || !bearer?.isOwner) {
    ui.notifications.warn($fmt('SDM.Bond.NotOwner', { name: (!weapon?.isOwner ? weapon : bearer)?.name ?? '' }));
    return false;
  }
  // A weapon character always has a form (its body): asked here, before anything changes
  const form = await askWeaponForm(weapon);
  if (!form) return false;
  for (const actor of [weapon, bearer]) if (bondPartner(actor)) await unpair(actor);
  await weapon.setFlag('sdm', BOND, { partner: bearer.uuid, role: 'weapon' });
  await bearer.setFlag('sdm', BOND, { partner: weapon.uuid, role: 'bearer' });
  await syncFormHallmark(weapon, form);
  await weapon.createEmbeddedDocuments(
    'Item',
    [{ name: bearer.name, type: ItemType.GEAR, img: bearer.img, system: { type: GearType.PET, pet: bearer.uuid, size: { value: 1, unit: 'soaps' } }, flags: { sdm: { [PET]: true } } }],
    { sdmBond: true }
  );
  const mirrors = weapon.items.filter(isMirrorSource).map(mirrorItemData);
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
function onUpdateActor(actor, changes, options, userId) {
  // The weapon's form follows the character's level and XP
  if (userId === game.user.id && (changes.system?.experience !== undefined || changes.system?.level !== undefined)) {
    syncFormHallmark(actor);
  }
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
  if (bearer?.isOwner) await bearer.createEmbeddedDocuments('Item', [mirrorItemData(item)], { sdmBond: true });
}

/** The resources an item spends (charges, the resources mark, its counters and quantity), from an update's changes. */
function spentResources(changes) {
  const system = changes?.system ?? {};
  const update = {};
  if (system.charges?.value !== undefined) update['system.charges.value'] = system.charges.value;
  if (system.resources !== undefined) update['system.resources'] = system.resources;
  if (system.quantity !== undefined) update['system.quantity'] = system.quantity;
  for (const [key, counter] of Object.entries(system.counters ?? {})) {
    if (counter?.value !== undefined) update[`system.counters.${key}.value`] = counter.value;
  }
  return update;
}

/**
 * A mirror spends the item's resources (charges, uses, ammo, quantity): the mirror and the weapon's
 * item are one thing, so the source follows. Everything else is changed on the source, and the mirror
 * copies it (onItemUpdated); this is the only change that goes the other way.
 */
async function syncMirrorSpending(mirror, changes) {
  const update = spentResources(changes);
  if (!Object.keys(update).length) return;
  const source = fromUuidSync(mirror.getFlag('sdm', MIRROR));
  if (!(source instanceof Item) || !source.isOwner) return;
  // Only what actually moved: the item sheet posts every field, and equal values are not a spend
  for (const [path, value] of Object.entries(update)) {
    if (foundry.utils.getProperty(source, path) === value) delete update[path];
  }
  if (!Object.keys(update).length) return;
  // Not a source change of its own: the mirror already has it (and its update came from here)
  await source.update(update, { sdmBond: true });
}

async function onItemUpdated(item, changes, options, userId) {
  if (userId !== game.user.id || options?.sdmBond) return;
  // The bearer's copy spending the item's resources: the weapon's item follows
  if (isBondMirror(item)) return syncMirrorSpending(item, changes);
  if (bondRole(item.parent) !== 'weapon') return;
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
  const updates = mirrors.map(mirror => ({
    _id: mirror.id,
    name: fresh.name,
    img: fresh.img,
    system: { ...fresh.system, readied: mirror.system.readied, is_hallmark: false },
    // The item's "no slots" belongs to the bearer's copy too; any other override does not
    ...(takesNoSlots(fresh.system) ? {} : { 'system.-=slots_override': null })
  }));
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

/** The bearer's copy of a weapon item (where its effects are kept in step). */
function mirrorItemFor(bearer, sourceItem) {
  return bearer?.items?.find(mirror => mirror.getFlag('sdm', MIRROR) === sourceItem?.uuid) ?? null;
}

/** The copy of one effect on the mirror item (its source effect uuid is flagged). */
function mirrorEffectFor(mirror, effect) {
  return mirror?.effects?.find(copy => copy.getFlag('sdm', EFFECT_MIRROR) === effect.uuid) ?? null;
}

/** The weapon item an effect belongs to (its effects are mirrored), or null. */
function mirroredSourceItem(effect) {
  const item = effect.parent;
  if (item?.documentName !== 'Item' || bondRole(item.parent) !== 'weapon') return null;
  return item;
}

/** An effect added to a weapon item (a mod, a hallmark upgrade): the bearer gets it too. */
async function onEffectMirrorCreated(effect, options, userId) {
  if (userId !== game.user.id || options?.sdmBond) return;
  const item = mirroredSourceItem(effect);
  const bearer = item ? bondPartner(item.parent) : null;
  const mirror = mirrorItemFor(bearer, item);
  if (!mirror?.isOwner) return;
  const data = effect.toObject();
  delete data._id;
  foundry.utils.setProperty(data, `flags.sdm.${EFFECT_MIRROR}`, effect.uuid);
  await mirror.createEmbeddedDocuments('ActiveEffect', [data], { sdmBond: true });
}

async function onEffectMirrorUpdated(effect, changes, options, userId) {
  if (userId !== game.user.id || options?.sdmBond) return;
  const item = mirroredSourceItem(effect);
  const bearer = item ? bondPartner(item.parent) : null;
  const copy = mirrorEffectFor(mirrorItemFor(bearer, item), effect);
  if (!copy) return;
  const update = foundry.utils.deepClone(changes);
  delete update._id;
  await copy.parent.updateEmbeddedDocuments('ActiveEffect', [{ _id: copy.id, ...update }], { sdmBond: true });
}

async function onEffectMirrorDeleted(effect, options, userId) {
  if (userId !== game.user.id || options?.sdmBond) return;
  const item = mirroredSourceItem(effect);
  const bearer = item ? bondPartner(item.parent) : null;
  const copy = mirrorEffectFor(mirrorItemFor(bearer, item), effect);
  if (copy) await copy.parent.deleteEmbeddedDocuments('ActiveEffect', [copy.id], { sdmBond: true });
}

/** A mirror stays while they are paired: it can't be deleted by hand, nor copied anywhere else. */
function onPreDeleteMirror(item, options, userId) {
  if (options?.sdmBond || !isBondMirror(item)) return;
  const actor = item.parent;
  // Deleting the bearer itself must not be blocked by its copies
  if (DELETING_ACTORS.has(actor)) return;
  // The pairing gone: a leftover copy can be removed
  if (!bondPartner(actor)) return;
  if (userId === game.user.id) ui.notifications.warn($fmt('SDM.Bond.MirrorStays', { item: item.name }));
  return false;
}

function onPreCreateMirror(item, data, options) {
  if (options?.sdmBond) return;
  // A copy of the weapon (or the bearer link item) only comes from the pairing
  if (foundry.utils.getProperty(data, `flags.sdm.${MIRROR}`)) return false;
  if (foundry.utils.getProperty(data, `flags.sdm.${PET}`)) return false;
}

/** The actor is going away: its own mirrored items are allowed to go with it. */
function onPreDeleteActor(actor) {
  DELETING_ACTORS.add(actor);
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
  // The weapon out on the grid: its copies wait (faded, as they are not readied)
  const mirrorAway = weaponOnScene(actor);
  for (const row of root.querySelectorAll('[data-item-id]')) {
    const item = actor.items.get(row.dataset.itemId);
    if (!isBondMirror(item)) continue;
    if (mirrorAway && item.type === ItemType.GEAR) row.classList.add('sdm-bond-away');
    if (row.querySelector('.sdm-bond-source')) continue;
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

/** GM: place the weapon a bearer carries beside it, or select its token when already on the scene. */
async function placeBondWeaponToken(tokenDoc, tokenObject) {
  const base = tokenDoc?.baseActor;
  const weapon = base ? bondPartner(base) : null;
  if (!weapon || bondRole(base) !== 'bearer' || !canvas.scene) return false;
  const existing = canvas.scene.tokens.find(token => token.actorId === weapon.id);
  if (existing) {
    existing.object?.control({ releaseOthers: true });
    return true;
  }
  const origin = tokenObject ?? tokenDoc.object;
  const raw = origin
    ? { x: origin.x + origin.w, y: origin.y }
    : { x: tokenDoc.x + (canvas.grid.sizeX ?? canvas.grid.size), y: tokenDoc.y };
  const point = canvas.tokens.getSnappedPoint ? canvas.tokens.getSnappedPoint(raw) : raw;
  const token = await weapon.getTokenDocument(point);
  await canvas.scene.createEmbeddedDocuments('Token', [token.toObject()], { sdmNoVariation: true });
  return true;
}

/** GM Token HUD: a bearer's token offers to place the weapon it carries on the grid. */
function onRenderTokenHUD(hud, html) {
  if (!game.user.isGM) return;
  const tokenDoc = hud?.document ?? hud?.object?.document;
  const base = tokenDoc?.baseActor;
  const weapon = base ? bondPartner(base) : null;
  if (!weapon || bondRole(base) !== 'bearer') return;
  const root = html instanceof HTMLElement ? html : html?.[0];
  if (!root || root.querySelector('.sdm-bond-place-weapon')) return;
  const label = $fmt('SDM.Bond.PlaceWeapon', { name: weapon.name });
  const button = document.createElement('button');
  button.type = 'button';
  button.classList.add('control-icon', 'sdm-bond-place-weapon');
  button.dataset.tooltip = label;
  button.setAttribute('aria-label', label);
  button.innerHTML = '<i class="fa-solid fa-sword" inert></i>';
  button.addEventListener('click', async event => {
    event.preventDefault();
    event.stopPropagation();
    await placeBondWeaponToken(tokenDoc, hud?.object);
  });
  (root.querySelector('.col.right') ?? root).append(button);
}

/** The weapon's token came or went: the bearer's numbers and sheet follow (its copies wait). */
function refreshBondBearer(actor) {
  const bearer = bondRole(actor) === 'weapon' ? bondPartner(actor) : null;
  if (!bearer) return;
  bearer.reset();
  if (bearer.sheet?.rendered) bearer.sheet.render(false);
}

/** A token went down or came off the grid. */
function onTokenChanged(tokenDoc) {
  const actor = tokenDoc?.baseActor ?? tokenDoc?.actor;
  if (actor) refreshBondBearer(actor);
}

/** Another scene: what is on the grid changed for every bearer. */
function onBondCanvasReady() {
  for (const actor of game.actors ?? []) {
    if (bondRole(actor) !== 'bearer') continue;
    actor.reset();
    if (actor.sheet?.rendered) actor.sheet.render(false);
  }
}

export function setupBonds() {
  Hooks.on('renderActorSheetV2', onRenderActorSheet);
  Hooks.on('renderTokenHUD', onRenderTokenHUD);
  Hooks.on('createToken', onTokenChanged);
  Hooks.on('deleteToken', onTokenChanged);
  Hooks.on('canvasReady', onBondCanvasReady);
  Hooks.on('deleteActor', onDeleteActor);
  Hooks.on('preDeleteActor', onPreDeleteActor);
  Hooks.on('updateActor', onUpdateActor);
  Hooks.on('createActiveEffect', onEffectChanged);
  Hooks.on('updateActiveEffect', onEffectChanged);
  Hooks.on('deleteActiveEffect', onEffectChanged);
  Hooks.on('createActiveEffect', onEffectMirrorCreated);
  Hooks.on('updateActiveEffect', onEffectMirrorUpdated);
  Hooks.on('deleteActiveEffect', onEffectMirrorDeleted);
  Hooks.on('createItem', onItemCreated);
  Hooks.on('updateItem', onItemUpdated);
  Hooks.on('deleteItem', onItemDeleted);
  Hooks.on('preDeleteItem', onPreDeleteMirror);
  Hooks.on('preCreateItem', onPreCreateMirror);
}
