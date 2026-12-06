import { $fmt, $l10n } from './globalUtils.mjs';
import { isPetLinkItem } from '../items/petLinks.mjs';

/**
 * Marks that tell a pet (an actor linked from a pet item) from the other NPCs and characters:
 * an amber paw on its sheet (a banner naming the owner, and the window title), on its directory
 * row, in its Token HUD, and on its token (a client setting turns the token mark off).
 * The bond's bearer link is a pet item too: the bearer gets the paw everywhere, but keeps only the
 * bond banner on its sheet (that one already names the weapon and opens it).
 */

const BADGE = 'sdmPetBadge';
const PAW_SOURCE = 'icons/svg/pawprint.svg';
const AMBER = 0xe0a83a;

// actor uuid → { owners: Actor[], world: boolean, bondOnly: boolean }
let index = null;
let pawTexture = null;
let pawLoading = null;

const isBondLink = item => !!item?.getFlag?.('sdm', 'bondPet');

/** Who links this actor as a pet, from every pet item in the world. */
function buildIndex() {
  const petIndex = new Map();
  const add = (uuid, owner, bond) => {
    if (!uuid) return;
    let entry = petIndex.get(uuid);
    if (!entry) {
      entry = { owners: [], world: false, bondOnly: true };
      petIndex.set(uuid, entry);
    }
    if (owner) {
      if (!entry.owners.includes(owner)) entry.owners.push(owner);
    } else entry.world = true;
    // Linked by an ordinary pet item as well: it gets the full pet marking
    if (!bond) entry.bondOnly = false;
  };
  for (const item of game.items ?? []) if (isPetLinkItem(item)) add(item.system?.pet, null, isBondLink(item));
  for (const actor of game.actors ?? []) {
    for (const item of actor.items ?? []) if (isPetLinkItem(item)) add(item.system?.pet, actor, isBondLink(item));
  }
  return petIndex;
}

function petEntry(actor) {
  const base = actor?.token?.baseActor ?? actor;
  if (!base?.uuid) return null;
  index ??= buildIndex();
  return index.get(base.uuid) ?? null;
}

/** "Pet of A" (all owners on the tooltip), or just "Pet" for a pet linked by a world item. */
function petLabel(entry) {
  const names = entry.owners.map(owner => owner?.name).filter(Boolean);
  if (names.length) return $fmt('SDM.Pet.Of', { name: names[0] });
  return $l10n('SDM.Pet.Mark');
}

function petTooltip(entry) {
  const names = entry.owners.map(owner => owner?.name).filter(Boolean);
  return names.length ? $fmt('SDM.Pet.Of', { name: names.join(', ') }) : $l10n('SDM.Pet.Mark');
}

/** Whether an actor is a pet, with the tooltip naming its owner (null when it is not one). */
export function petMarkOf(actor) {
  const entry = petEntry(actor);
  return entry ? { tooltip: petTooltip(entry) } : null;
}

/* -------------------------------------------- */
/*  Sheet: banner and title                     */
/* -------------------------------------------- */

function onRenderActorSheet(app, html) {
  const actor = app.document ?? app.actor;
  if (!(actor instanceof Actor)) return;
  const root = html instanceof HTMLElement ? html : html?.[0];
  if (!root) return;

  const title = root.querySelector('.window-title') ?? root.closest?.('.application')?.querySelector('.window-title');
  title?.querySelector('.sdm-pet-title')?.remove();
  root.querySelector('.sdm-pet-banner')?.remove();
  const entry = petEntry(actor);
  if (!entry) return;

  if (title) {
    const mark = document.createElement('i');
    mark.className = 'fa-solid fa-paw sdm-pet-title';
    mark.setAttribute('aria-hidden', 'true');
    mark.dataset.tooltip = petTooltip(entry);
    title.prepend(mark);
  }

  const owner = entry.owners[0] ?? null;
  // A bond bearer keeps only the bond banner (it already names the weapon and opens it)
  if (entry.bondOnly) return;
  const esc = foundry.utils.escapeHTML;
  const banner = document.createElement('div');
  banner.className = 'sdm-pet-banner';
  banner.dataset.tooltip = petTooltip(entry);
  banner.innerHTML =
    '<i class="fa-solid fa-paw sdm-pet-icon" inert></i>' +
    `<span class="sdm-pet-name">${esc(petLabel(entry))}</span>` +
    (owner
      ? `<button type="button" class="sdm-pet-open"><i class="fa-solid fa-up-right-from-square" inert></i> ${esc($l10n('SDM.Pet.OpenOwner'))}</button>`
      : '');
  banner.querySelector('.sdm-pet-open')?.addEventListener('click', event => {
    event.preventDefault();
    owner?.sheet?.render(true);
  });
  (root.querySelector('.window-content') ?? root).prepend(banner);
}

/* -------------------------------------------- */
/*  Actor directory                             */
/* -------------------------------------------- */

function onRenderActorDirectory(app, html) {
  const root = html instanceof HTMLElement ? html : html?.[0];
  if (!root) return;
  for (const row of root.querySelectorAll('.directory-item[data-entry-id]')) {
    row.querySelector('.sdm-pet-dir')?.remove();
    row.classList.remove('sdm-pet-row');
    const actor = game.actors.get(row.dataset.entryId);
    const entry = actor ? petEntry(actor) : null;
    if (!entry) continue;
    row.classList.add('sdm-pet-row');
    const mark = document.createElement('i');
    mark.className = 'fa-solid fa-paw sdm-pet-dir';
    mark.dataset.tooltip = petTooltip(entry);
    (row.querySelector('.entry-name') ?? row).before(mark);
  }
}

/* -------------------------------------------- */
/*  Combat tracker                              */
/* -------------------------------------------- */

function onRenderCombatTracker(app, html) {
  const root = html instanceof HTMLElement ? html : html?.[0];
  if (!root) return;
  const combat = app.viewed ?? game.combats.active;
  for (const row of root.querySelectorAll('.combatant[data-combatant-id]')) {
    row.querySelector('.sdm-combat-pet')?.remove();
    const combatant = combat?.combatants?.get(row.dataset.combatantId);
    const actor = combatant?.token?.baseActor ?? combatant?.actor;
    const entry = actor ? petMarkOf(actor) : null;
    if (!entry) continue;
    const name = row.querySelector('.token-name .name') ?? row.querySelector('.token-name');
    if (!name) continue;
    const mark = document.createElement('i');
    mark.className = 'fa-solid fa-paw sdm-combat-pet';
    mark.dataset.tooltip = entry.tooltip;
    mark.setAttribute('aria-hidden', 'true');
    name.append(mark);
  }
}

/* -------------------------------------------- */
/*  Token HUD and token badge                   */
/* -------------------------------------------- */

function onRenderTokenHUD(hud, html) {
  const root = html instanceof HTMLElement ? html : html?.[0];
  if (!root || root.querySelector('.sdm-pet-hud')) return;
  const tokenDoc = hud?.document ?? hud?.object?.document;
  const actor = tokenDoc?.baseActor ?? tokenDoc?.actor ?? hud?.actor;
  const entry = actor ? petEntry(actor) : null;
  if (!entry) return;

  const owner = entry.owners[0] ?? null;
  const label = petTooltip(entry);
  const mark = document.createElement(owner ? 'button' : 'div');
  if (owner) mark.type = 'button';
  mark.classList.add('control-icon', 'sdm-pet-hud');
  mark.dataset.tooltip = label;
  mark.setAttribute('aria-label', label);
  mark.innerHTML = '<i class="fa-solid fa-paw" inert></i>';
  if (owner) {
    mark.addEventListener('click', event => {
      event.preventDefault();
      event.stopPropagation();
      owner.sheet?.render(true);
    });
  }
  (root.querySelector('.col.right') ?? root).append(mark);
}

function badgeOf(token) {
  return token?.children?.find(child => child.name === BADGE) ?? null;
}

function removeBadge(token) {
  const badge = badgeOf(token);
  if (badge && !badge.destroyed) badge.destroy({ children: true });
}

function loadPaw() {
  if (pawTexture) return Promise.resolve(pawTexture);
  if (!pawLoading) {
    pawLoading = foundry.canvas
      .loadTexture(PAW_SOURCE)
      .then(texture => (pawTexture = texture))
      .catch(error => {
        console.warn('SDM | Pet token badge texture not loaded', error);
        return null;
      });
  }
  return pawLoading;
}

function placeBadge(token, badge) {
  const size = Math.min(Number(token.w) || 0, Number(token.h) || 0);
  if (!size) return;
  const radius = Math.max(size * 0.16, 6);
  const background = badge.getChildByName('bg');
  const paw = badge.getChildByName('paw');
  background.clear();
  background.beginFill(0x000000, 0.55);
  background.drawCircle(0, 0, radius);
  background.endFill();
  paw.width = paw.height = radius * 1.3;
  badge.x = token.w - radius - size * 0.02;
  badge.y = radius + size * 0.02;
}

async function updatePetBadge(token) {
  if (!token || token.destroyed) return;
  const enabled = game.settings.get('sdm', 'petTokenBadge');
  const tokenDoc = token.document;
  const actor = tokenDoc?.baseActor ?? tokenDoc?.actor ?? token.actor;
  const entry = enabled && actor ? petEntry(actor) : null;
  if (!entry) return removeBadge(token);

  let badge = badgeOf(token);
  if (!badge) {
    const texture = await loadPaw();
    if (!texture || token.destroyed) return;
    // Another draw/refresh may have added it while the texture loaded
    badge = badgeOf(token);
    if (!badge) {
      badge = new PIXI.Container();
      badge.name = BADGE;
      badge.eventMode = 'none';
      const background = new PIXI.Graphics();
      background.name = 'bg';
      const paw = new PIXI.Sprite(texture);
      paw.name = 'paw';
      paw.anchor.set(0.5);
      paw.tint = AMBER;
      badge.addChild(background, paw);
      token.addChild(badge);
    }
  }
  placeBadge(token, badge);
}

/** Rebuild the pet index and bring every drawn token's badge in step. */
export function refreshPetBadges() {
  index = null;
  for (const token of canvas?.tokens?.placeables ?? []) updatePetBadge(token);
}

export function setupPetVisuals() {
  Hooks.on('renderActorSheetV2', onRenderActorSheet);
  Hooks.on('renderActorDirectory', onRenderActorDirectory);
  Hooks.on('renderCombatTracker', onRenderCombatTracker);
  Hooks.on('renderTokenHUD', onRenderTokenHUD);
  Hooks.on('drawToken', token => updatePetBadge(token));
  Hooks.on('refreshToken', token => updatePetBadge(token));
  Hooks.on('destroyToken', token => removeBadge(token));
  Hooks.on('canvasReady', refreshPetBadges);
  Hooks.on('createItem', refreshPetBadges);
  Hooks.on('deleteItem', refreshPetBadges);
  Hooks.on('createActor', refreshPetBadges);
  Hooks.on('deleteActor', refreshPetBadges);
  // Only a pet link change matters: system.pet, the item type, or the bond link flag
  Hooks.on('updateItem', (item, changes) => {
    const petChange =
      foundry.utils.hasProperty(changes, 'system.pet') ||
      foundry.utils.hasProperty(changes, 'system.type') ||
      foundry.utils.hasProperty(changes, 'flags.sdm.bondPet') ||
      changes.type !== undefined;
    if (petChange) refreshPetBadges();
  });
}
