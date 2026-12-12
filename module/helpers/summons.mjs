import TokenPlacement from '../canvas/token-placement.mjs';
import { ActorType } from './constants.mjs';
import { rollAmount } from './formulas.mjs';
import { $fmt, $l10n } from './globalUtils.mjs';
import { announce } from '../integrations/systemHooks.mjs';

/**
 * Summoning: the Summon trigger action (on a roll, a power's cast, a consumable's Use) brings creatures
 * onto the scene next to whoever used the item. The creature is an NPC, or a roll table whose results
 * are NPCs (one draw per creature). The Referee's game makes them: each NPC is copied once (per level)
 * into the "Summons" folder, and its tokens are unlinked, on the summoner's side and owned by the
 * summoner's players. In a running fight they join the combat and roll initiative; with rounds they
 * leave when those rounds are over (or when the fight ends); else they stay until dismissed.
 */

const SUMMON_QUERY = 'sdm.summon';
const RAISE_QUERY = 'sdm.raiseFallen';
const DISMISS_QUERY = 'sdm.dismissSummons';
const FLAG = 'summon';
const SOURCE_FLAG = 'summonSource';
// The source NPC's last change the copy was made from (a newer change refreshes the copy)
const SYNC_FLAG = 'summonSynced';
const CARD_FLAG = 'summonCard';
const HUD_CLASS = 'sdm-dismiss-summon';
// The effect a summoned creature carries (its token icon, Effects tab and effects panel)
const EFFECT_FLAG = 'summoned';
const EFFECT_ICON = 'icons/svg/portal.svg';
// A raised body's token image on the grid: a sickly green tint (its own tint comes back when it falls)
const RAISED_TINT = '#7fae5f';
// Rings of squares searched around the summoner for free places
const MAX_RINGS = 12;

const esc = text => foundry.utils.escapeHTML(String(text ?? ''));

/** The summon data of a token (null when it was not summoned). */
export function summonOf(token) {
  return token?.getFlag?.('sdm', FLAG) ?? null;
}

/** "Summoned by Bob (Raise Dead)" for a summoned token's actor (its sheet, effects panel); '' otherwise. */
export function summonedLabel(actor, { short = false } = {}) {
  const data = summonOf(actor?.token);
  if (!data) return '';
  if (data.raised && !short) return $fmt('SDM.Summon.RaisedBy', { actor: data.summonerName || '?', item: data.itemName || '?' });
  return $fmt(short ? 'SDM.Summon.ByShort' : 'SDM.Summon.By', { actor: data.summonerName || '?', item: data.itemName || '?' });
}

/** The marker effect of a summoned creature. */
export function isSummonedEffect(effect) {
  return !!effect?.getFlag?.('sdm', EFFECT_FLAG);
}

/** Summoned tokens of a scene, optionally only those of an item and summoner. */
function sceneSummons(scene, { item = null, summoner = null } = {}) {
  return (scene?.tokens ?? []).filter(token => {
    const data = summonOf(token);
    if (!data) return false;
    if (item && data.item !== item) return false;
    if (summoner && data.summoner !== summoner) return false;
    return true;
  });
}

/* -------------------------------------------- */
/*  Summoning (the user's game)                 */
/* -------------------------------------------- */

/** The Summon trigger action: creatures by `holder` (the item), for `actor`. */
export async function summonAction(holder, actor, trigger) {
  const scene = canvas?.scene;
  if (!scene) return ui.notifications.warn($l10n('SDM.Summon.NoScene'));
  if (!game.users.activeGM) return ui.notifications.warn($l10n('SDM.ErrorNoActiveGM'));
  const summonerToken = actor?.getActiveTokens?.(false, true).find(token => token.parent === scene) ?? null;
  if (!summonerToken) return ui.notifications.warn($fmt('SDM.Summon.NoToken', { actor: actor?.name ?? '' }));
  // Raise a targeted fallen creature first (none targeted: summon as usual)
  let raiseInto = null;
  if (trigger.summon_raise) {
    // A count of 0 ("1 - @overcharged") turns the whole action off, raising too
    if (`${trigger.summon_count ?? ''}`.trim() && (await rollAmount(trigger.summon_count, { item: holder, actor, fallback: 1 })).total <= 0) return;
    const fallen = [...game.user.targets].map(target => target.document).filter(token => token?.parent === scene && isFallen(token.actor));
    if (fallen.some(token => token.actor?.type !== ActorType.NPC)) return ui.notifications.warn($l10n('SDM.Summon.RaiseCharacter'));
    const barred = fallen.find(token => cannotBeRaised(token.actor));
    if (barred) return ui.notifications.warn($fmt('SDM.Summon.Unraisable', { name: barred.name }));
    // Rises as the creature: it takes the corpse's place (summoned there, the corpse token goes)
    if (fallen.length && trigger.summon_raise_as && trigger.summon) raiseInto = fallen[0];
    else if (fallen.length) return raiseAction(holder, actor, trigger, summonerToken, fallen[0]);
    else if (!trigger.summon) return ui.notifications.warn($fmt('SDM.Summon.RaiseNone', { item: holder.name }));
  }
  const source = trigger.summon ? await fromUuid(trigger.summon) : null;
  if (!['Actor', 'RollTable'].includes(source?.documentName)) {
    return ui.notifications.warn($fmt('SDM.Summon.Missing', { item: holder.name }));
  }

  // The rolls (how many, level) are shown on the card
  const rolled = [];
  const countRoll = await rollAmount(trigger.summon_count, { item: holder, actor, fallback: 1 });
  let count = Math.max(countRoll.total, 0);
  if (countRoll.roll) rolled.push($fmt('SDM.Summon.RolledCount', { formula: countRoll.roll.formula, total: countRoll.total }));
  // Up to a number at once (of this item and summoner, on this scene)
  if (`${trigger.summon_limit ?? ''}`.trim()) {
    const max = Math.max((await rollAmount(trigger.summon_limit, { item: holder, actor })).total, 0);
    const room = Math.max(max - sceneSummons(scene, { item: holder.uuid, summoner: actor.uuid }).length, 0);
    if (count > room) {
      ui.notifications.warn($fmt('SDM.Summon.Limit', { item: holder.name, max }));
      count = room;
    }
  }
  if (raiseInto) count = 1;
  if (!count) return;

  const creatures = [];
  for (let i = 0; i < count; i++) {
    const creature = source.documentName === 'RollTable' ? await drawCreature(source) : source;
    if (creature?.documentName === 'Actor') creatures.push(creature);
  }
  if (!creatures.length) return ui.notifications.warn($fmt('SDM.Summon.Missing', { item: holder.name }));

  const levelFormula = `${trigger.summon_level ?? ''}`.trim();
  const levelRoll = levelFormula ? await rollAmount(levelFormula, { item: holder, actor }) : null;
  const level = levelRoll ? Math.max(levelRoll.total, 0) : null;
  if (levelRoll?.roll) rolled.push($fmt('SDM.Summon.RolledLevel', { formula: levelRoll.roll.formula, total: level }));

  const placed = raiseInto
    ? creatures.slice(0, 1).map(creature => ({ uuid: creature.uuid, x: raiseInto.x, y: raiseInto.y, elevation: raiseInto.elevation ?? 0, rotation: raiseInto.rotation ?? 0 }))
    : trigger.summon_place === 'manual'
      ? await placeByHand(creatures)
      : placeNearby(summonerToken, creatures);
  if (!placed.length) return ui.notifications.info($fmt('SDM.Summon.NoPlace', { item: holder.name }));
  if (placed.length < creatures.length) ui.notifications.warn($fmt('SDM.Summon.SomeLeft', { count: creatures.length - placed.length }));

  const request = {
    sceneId: scene.id,
    summonerUuid: actor.uuid,
    summonerTokenId: summonerToken.id,
    itemUuid: holder.uuid,
    itemName: holder.name,
    creatures: placed,
    level,
    rounds: Math.max(Number(trigger.summon_rounds) || 0, 0),
    endsAtZero: !!trigger.summon_ends_at_zero,
    replaceTokenId: raiseInto?.id ?? null,
    userId: game.user.id
  };
  let result = null;
  try {
    result = game.user.isGM ? await createSummons(request) : await game.users.activeGM.query(SUMMON_QUERY, request, { timeout: 60000 });
  } catch (error) {
    console.error('SDM | Summoning failed', error);
  }
  if (!result?.tokens?.length) return ui.notifications.warn($fmt('SDM.Summon.Failed', { item: holder.name }));
  await summonCard(actor, holder, { ...result, rolled });
}

const defeatedStatus = () => CONFIG.specialStatusEffects?.DEFEATED ?? 'dead';

/** Marked as never raised (flags.sdm.unraisable, set by an effect: the Unraisable NPC extra, a trait, a form). */
export function cannotBeRaised(actor) {
  const flag = actor?.flags?.sdm?.unraisable;
  return flag === true || flag === 'true' || flag === 1 || flag === '1';
}

/**
 * Before a power is cast (and its cost paid): when it raises the fallen and a targeted fallen one can't
 * be raised (a character, or marked Unraisable), the warning to show; '' when it can go ahead.
 */
export function raiseBlockedReason(item) {
  const triggers = [...(item?.system?.triggers ?? []), ...(item?.effects?.contents ?? []).flatMap(e => (e.system?.isItemMod && !e.disabled ? e.system.triggers ?? [] : []))];
  if (!triggers.some(trigger => trigger?.roll === 'power' && trigger.summon_raise)) return '';
  const fallen = [...(game.user?.targets ?? [])].map(target => target.document).filter(token => token && isFallen(token.actor));
  if (fallen.some(token => token.actor?.type !== ActorType.NPC)) return $l10n('SDM.Summon.RaiseCharacter');
  const barred = fallen.find(token => cannotBeRaised(token.actor));
  return barred ? $fmt('SDM.Summon.Unraisable', { name: barred.name }) : '';
}

/** Fallen: 0 life or marked defeated. */
function isFallen(actor) {
  if (!actor) return false;
  return (Number(actor.system?.life?.value) || 0) <= 0 || !!actor.statuses?.has?.(defeatedStatus());
}

/** Raise the fallen NPC of this token for the summoner (the Referee's game does it), then the card. */
async function raiseAction(holder, actor, trigger, summonerToken, token) {
  const request = {
    sceneId: token.parent.id,
    tokenId: token.id,
    summonerUuid: actor.uuid,
    summonerTokenId: summonerToken.id,
    itemUuid: holder.uuid,
    itemName: holder.name,
    rounds: Math.max(Number(trigger.summon_rounds) || 0, 0),
    endsAtZero: !!trigger.summon_ends_at_zero,
    userId: game.user.id
  };
  let result = null;
  try {
    result = game.user.isGM ? await raiseFallen(request) : await game.users.activeGM.query(RAISE_QUERY, request, { timeout: 60000 });
  } catch (error) {
    console.error('SDM | Raising failed', error);
  }
  if (!result?.tokens?.length) return ui.notifications.warn($fmt('SDM.Summon.Failed', { item: holder.name }));
  await summonCard(actor, holder, { ...result, raised: true });
}

/** One creature from a roll table: the NPC of a drawn result (none: null). */
async function drawCreature(table) {
  try {
    const { results } = await table.roll();
    for (const result of results ?? []) {
      const uuid = result.documentUuid;
      const document = uuid ? await fromUuid(uuid) : null;
      if (document?.documentName === 'Actor') return document;
    }
  } catch (error) {
    console.error('SDM | Summon table draw failed', error);
  }
  return null;
}

/** Placed by hand, one by one (right-click or Esc skips one). */
async function placeByHand(creatures) {
  let placements = [];
  try {
    placements = await TokenPlacement.place({ tokens: creatures.map(creature => creature.prototypeToken) });
  } catch (error) {
    console.error('SDM | Placing summoned creatures failed', error);
  }
  return placements.map(({ prototypeToken, x, y, elevation, rotation }) => ({
    uuid: prototypeToken.parent.uuid,
    x,
    y,
    elevation: elevation ?? 0,
    rotation: rotation ?? 0
  }));
}

/** Square spiral offsets of one ring around the center. */
function ringOffsets(ring) {
  const offsets = [];
  for (let x = -ring; x <= ring; x++) offsets.push([x, -ring]);
  for (let y = -ring + 1; y <= ring; y++) offsets.push([ring, y]);
  for (let x = ring - 1; x >= -ring; x--) offsets.push([x, ring]);
  for (let y = ring - 1; y >= -ring + 1; y--) offsets.push([-ring, y]);
  return offsets;
}

function overlaps(a, b) {
  return a.x < b.x + b.width - 1 && b.x < a.x + a.width - 1 && a.y < b.y + b.height - 1 && b.y < a.y + a.height - 1;
}

/** A wall blocks the way from the summoner to the square. */
function wallBetween(origin, destination) {
  try {
    return !!CONFIG.Canvas.polygonBackends.move.testCollision(origin, destination, { type: 'move', mode: 'any' });
  } catch {
    return false;
  }
}

/** The nearest free squares around the summoner, in a square spiral (no walls between, no tokens). */
function placeNearby(summonerToken, creatures) {
  const grid = canvas.grid;
  const sizeX = grid.sizeX ?? grid.size;
  const sizeY = grid.sizeY ?? grid.size;
  const origin = summonerToken.object?.center ?? {
    x: summonerToken.x + (summonerToken.width * sizeX) / 2,
    y: summonerToken.y + (summonerToken.height * sizeY) / 2
  };
  const sceneRect = canvas.dimensions.sceneRect;
  const taken = canvas.tokens.placeables.map(token => token.bounds);
  const placed = [];
  for (const creature of creatures) {
    const token = creature.prototypeToken;
    const width = (token.width || 1) * sizeX;
    const height = (token.height || 1) * sizeY;
    let spot = null;
    for (let ring = 1; ring <= MAX_RINGS && !spot; ring++) {
      for (const [dx, dy] of ringOffsets(ring)) {
        const center = { x: origin.x + dx * sizeX, y: origin.y + dy * sizeY };
        let corner = { x: center.x - width / 2, y: center.y - height / 2 };
        if (!grid.isGridless) corner = grid.getSnappedPoint(corner, { mode: CONST.GRID_SNAPPING_MODES.TOP_LEFT_CORNER });
        const box = { x: corner.x, y: corner.y, width, height };
        if (box.x < sceneRect.x || box.y < sceneRect.y || box.x + width > sceneRect.right || box.y + height > sceneRect.bottom) continue;
        if (taken.some(other => overlaps(other, box))) continue;
        if (wallBetween(origin, { x: box.x + width / 2, y: box.y + height / 2 })) continue;
        spot = box;
        break;
      }
    }
    if (!spot) break;
    taken.push(spot);
    placed.push({ uuid: creature.uuid, x: spot.x, y: spot.y, elevation: summonerToken.elevation ?? 0, rotation: 0 });
  }
  return placed;
}

/** The chat card: who came, how long, and Target / Dismiss all. */
async function summonCard(actor, holder, result) {
  const names = result.names.map(esc).join(', ');
  const lasts = result.rounds
    ? $fmt(result.until ? 'SDM.Summon.LastsRounds' : 'SDM.Summon.LastsRoundsNoCombat', { rounds: result.rounds })
    : $l10n('SDM.Summon.LastsUntilDismissed');
  const content =
    `<div class="sdm-summon-card">` +
    `<p><i class="fa-solid fa-hand-sparkles"></i> ${$fmt(result.raised ? 'SDM.Summon.RaiseChat' : 'SDM.Summon.Chat', { actor: esc(actor.name), item: esc(holder.name), names })}</p>` +
    (result.rolled?.length ? `<p class="sdm-summon-rolls"><i class="fa-solid fa-dice"></i> ${result.rolled.map(esc).join(' · ')}</p>` : '') +
    `<p class="sdm-summon-lasts">${esc(lasts)}${result.endsAtZero ? ` ${esc($l10n('SDM.Summon.EndsAtZeroNote'))}` : ''}</p>` +
    `<div class="sdm-summon-buttons">` +
    `<button type="button" data-action="sdmSummonTarget"><i class="fa-solid fa-crosshairs" inert></i> ${esc($l10n('SDM.Summon.Target'))}</button>` +
    `<button type="button" data-action="sdmSummonDismiss"><i class="fa-solid fa-person-walking-arrow-right" inert></i> ${esc($l10n('SDM.Summon.DismissAll'))}</button>` +
    `</div></div>`;
  await ChatMessage.create({
    speaker: ChatMessage.getSpeaker({ actor }),
    content,
    flags: { sdm: { [CARD_FLAG]: { tokens: result.tokens } } }
  });
}

/* -------------------------------------------- */
/*  Making them (the Referee's game)            */
/* -------------------------------------------- */

async function summonsFolder() {
  const name = $l10n('SDM.Summon.Folder');
  return game.folders.find(f => f.type === 'Actor' && f.name === name) ?? Folder.create({ name, type: 'Actor' });
}

/** The world copy of a creature at a level (made once, in the Summons folder). */
async function summonActor(uuid, level) {
  const source = await fromUuid(uuid);
  if (source?.documentName !== 'Actor') return null;
  // A copy already in the Summons folder is used as it is
  if (!source.pack && source.getFlag('sdm', SOURCE_FLAG) && level === null) return source;
  const key = `${uuid}|${level ?? ''}`;
  // When the NPC was last changed: a copy made before that is brought up to date
  const stamp = Number(source._stats?.modifiedTime) || 0;
  const data = source.pack ? game.actors.fromCompendium(source) : source.toObject();
  delete data._id;
  foundry.utils.setProperty(data, 'prototypeToken.actorLink', false);
  foundry.utils.setProperty(data, `flags.sdm.${SOURCE_FLAG}`, key);
  foundry.utils.setProperty(data, `flags.sdm.${SYNC_FLAG}`, stamp);
  const existing = game.actors.find(actor => actor.getFlag('sdm', SOURCE_FLAG) === key);
  if (existing) {
    if ((Number(existing.getFlag('sdm', SYNC_FLAG)) || 0) >= stamp) return existing;
    return refreshCopy(existing, data, level);
  }
  const folder = await summonsFolder();
  data.folder = folder?.id ?? null;
  const actor = await Actor.implementation.create(data);
  if (actor && level !== null && actor.type === ActorType.NPC && level !== actor.system.level) await actor.levelUpNpcTo(level);
  return actor;
}

/**
 * The NPC changed since its copy was made: the copy takes its stats, token, items and effects again
 * (then its level). Summoned tokens already on a scene follow their copy too (they keep their own
 * changes, such as life lost).
 */
async function refreshCopy(copy, data, level) {
  const { system, prototypeToken, name, img, flags } = data;
  await copy.update({ name, img, system, prototypeToken, flags }, { diff: false, recursive: false });
  for (const kind of ['Item', 'ActiveEffect']) {
    const old = copy.getEmbeddedCollection(kind).map(doc => doc.id);
    if (!old.length) continue;
    try {
      await copy.deleteEmbeddedDocuments(kind, old);
    } catch (error) {
      // Another client may have removed one of them meanwhile: the rest still go
      console.warn(`SDM | Could not refresh the summon's ${kind}`, error);
    }
  }
  if (data.items?.length) await copy.createEmbeddedDocuments('Item', data.items.map(({ _id, ...item }) => item), { sdmKeepReadied: true });
  if (data.effects?.length) await copy.createEmbeddedDocuments('ActiveEffect', data.effects.map(({ _id, ...effect }) => effect));
  if (level !== null && copy.type === ActorType.NPC && level !== copy.system.level) await copy.levelUpNpcTo(level);
  return copy;
}

/** Players who own the summoner own the creature too. */
async function shareOwnership(actor, summoner) {
  const update = {};
  for (const user of game.users) {
    if (user.isGM || !summoner?.testUserPermission(user, 'OWNER')) continue;
    if (!actor.testUserPermission(user, 'OWNER')) update[`ownership.${user.id}`] = CONST.DOCUMENT_OWNERSHIP_LEVELS.OWNER;
  }
  if (Object.keys(update).length) await actor.update(update);
}

async function createSummons({ sceneId, summonerUuid, summonerTokenId, itemUuid, itemName, creatures = [], level = null, rounds = 0, endsAtZero = false, replaceTokenId = null, userId }) {
  const scene = game.scenes.get(sceneId);
  const user = game.users.get(userId);
  const summoner = summonerUuid ? await fromUuid(summonerUuid) : null;
  if (!scene || !user || !summoner) return null;
  // Only someone who owns the summoner summons for it
  if (!user.isGM && !summoner.testUserPermission(user, 'OWNER')) return null;
  const summonerToken = scene.tokens.get(summonerTokenId);
  const disposition = summonerToken?.disposition ?? summoner.prototypeToken?.disposition ?? CONST.TOKEN_DISPOSITIONS.NEUTRAL;
  const combat = game.combats.find(c => c.started && c.scene?.id === scene.id && c.combatants.some(cb => cb.tokenId === summonerTokenId)) ?? null;
  const until = rounds > 0 && combat ? { combat: combat.id, round: combat.round + rounds } : null;
  const id = foundry.utils.randomID();

  const actors = new Map();
  const tokensData = [];
  for (const { uuid, x, y, elevation = 0, rotation = 0 } of creatures) {
    if (!actors.has(uuid)) {
      const actor = await summonActor(uuid, level);
      if (actor) await shareOwnership(actor, summoner);
      actors.set(uuid, actor);
    }
    const actor = actors.get(uuid);
    if (!actor) continue;
    const document = await actor.getTokenDocument(
      {
        x,
        y,
        elevation,
        rotation,
        actorLink: false,
        disposition,
        // On the summoner's plane (the Noosphere stays apart): the corpse's, when one is replaced
        ...(scene.tokens.get(replaceTokenId)?.level ?? summonerToken?.level
          ? { level: scene.tokens.get(replaceTokenId)?.level ?? summonerToken?.level }
          : {}),
        // Risen from a corpse (Animate Corpse): the creature that takes its place is tinted like a raised body
        ...(replaceTokenId && !tokensData.length ? { texture: { tint: RAISED_TINT } } : {}),
        flags: { sdm: { [FLAG]: { id, item: itemUuid, itemName, summoner: summonerUuid, summonerName: summoner.name, until, endsAtZero: !!endsAtZero } } }
      },
      { parent: scene }
    );
    tokensData.push(document.toObject());
  }
  if (!tokensData.length) return null;
  const created = await scene.createEmbeddedDocuments('Token', tokensData);

  // Marked as summoned: an effect with its own icon on the token, in the Effects tab and the effects panel
  const lasts = until ? $fmt('SDM.Summon.LastsRounds', { rounds }) : $l10n('SDM.Summon.LastsUntilDismissed');
  for (const token of created) {
    try {
      await token.actor?.createEmbeddedDocuments('ActiveEffect', [
        {
          name: $l10n('SDM.Summon.EffectName'),
          img: EFFECT_ICON,
          showIcon: CONST.ACTIVE_EFFECT_SHOW_ICON?.ALWAYS ?? 2,
          // How long first (the effects panel shows the first line), then who
          description: `<p>${esc(lasts)}</p><p>${$fmt('SDM.Summon.By', { actor: esc(summoner.name), item: esc(itemName) })}</p>`,
          flags: { sdm: { [EFFECT_FLAG]: true } }
        }
      ]);
    } catch (error) {
      console.error('SDM | Could not mark a summoned creature', error);
    }
  }

  // A running fight: they join it and roll initiative
  if (combat && created.length) {
    try {
      const combatants = await combat.createEmbeddedDocuments(
        'Combatant',
        created.map(token => ({ tokenId: token.id, sceneId: scene.id, actorId: token.actorId, hidden: token.hidden }))
      );
      await combat.rollInitiative(combatants.map(combatant => combatant.id));
    } catch (error) {
      console.error('SDM | Summoned creatures could not join the combat', error);
    }
  }
  // Risen as the creature: the corpse it came from goes (out of any fight first)
  const corpse = replaceTokenId ? scene.tokens.get(replaceTokenId) : null;
  if (corpse && created.length && isFallen(corpse.actor) && !cannotBeRaised(corpse.actor)) {
    try {
      // Kept on the creature: dismissed, it leaves the corpse as it was
      await created[0].update({ [`flags.sdm.${FLAG}.corpse`]: corpse.toObject() });
      for (const fight of game.combats) {
        const gone = fight.combatants.filter(c => c.sceneId === scene.id && c.tokenId === corpse.id).map(c => c.id);
        if (gone.length) await fight.deleteEmbeddedDocuments('Combatant', gone);
      }
      await corpse.delete();
    } catch (error) {
      console.error('SDM | The corpse could not be replaced', error);
    }
  }
  announce('summon', {
    tokens: created,
    actor: summoner,
    item: itemUuid ? fromUuidSync(itemUuid) : null,
    raised: !!corpse
  });
  return { id, tokens: created.map(token => token.uuid), names: created.map(token => token.name), rounds, until, endsAtZero: !!endsAtZero, raised: !!corpse };
}

/**
 * Raise a fallen NPC's token for the summoner: full life, no longer defeated, on the summoner's side,
 * owned by the summoner's players, marked like a summon (its own stats, items and morale). Dismissed,
 * it falls again where it stands.
 */
async function raiseFallen({ sceneId, tokenId, summonerUuid, summonerTokenId, itemUuid, itemName, rounds = 0, endsAtZero = false, userId }) {
  const scene = game.scenes.get(sceneId);
  const user = game.users.get(userId);
  const summoner = summonerUuid ? await fromUuid(summonerUuid) : null;
  const token = scene?.tokens.get(tokenId);
  const actor = token?.actor;
  if (!token || !actor || !user || !summoner || actor.type !== ActorType.NPC || !isFallen(actor) || cannotBeRaised(actor)) return null;
  if (!user.isGM && !summoner.testUserPermission(user, 'OWNER')) return null;
  const summonerToken = scene.tokens.get(summonerTokenId);
  const disposition = summonerToken?.disposition ?? summoner.prototypeToken?.disposition ?? CONST.TOKEN_DISPOSITIONS.NEUTRAL;
  const combat = game.combats.find(c => c.started && c.scene?.id === scene.id && c.combatants.some(cb => cb.tokenId === summonerTokenId)) ?? null;
  const until = rounds > 0 && combat ? { combat: combat.id, round: combat.round + rounds } : null;
  const id = foundry.utils.randomID();

  // As it was, for when it is dismissed: its life, who owned it, its side, its image tint
  const before = {
    disposition: token.disposition,
    life: Number(actor.system.life?.value) || 0,
    defeated: !!actor.statuses?.has?.(defeatedStatus()),
    ownership: foundry.utils.deepClone(actor.ownership ?? {}),
    tint: token._source.texture?.tint ?? '#ffffff'
  };
  await actor.update({ 'system.life.value': Number(actor.system.life?.max) || 1 });
  if (actor.statuses?.has?.(defeatedStatus())) await actor.toggleStatusEffect(defeatedStatus(), { active: false });
  await shareOwnership(actor, summoner);
  await token.update({
    disposition,
    'texture.tint': RAISED_TINT,
    flags: {
      sdm: {
        [FLAG]: { id, item: itemUuid, itemName, summoner: summonerUuid, summonerName: summoner.name, until, endsAtZero: !!endsAtZero, raised: before }
      }
    }
  });
  const lasts = until ? $fmt('SDM.Summon.LastsRounds', { rounds }) : $l10n('SDM.Summon.LastsUntilDismissed');
  try {
    await actor.createEmbeddedDocuments('ActiveEffect', [
      {
        name: $l10n('SDM.Summon.RaisedEffectName'),
        img: EFFECT_ICON,
        showIcon: CONST.ACTIVE_EFFECT_SHOW_ICON?.ALWAYS ?? 2,
        description: `<p>${esc(lasts)}</p><p>${$fmt('SDM.Summon.RaisedBy', { actor: esc(summoner.name), item: esc(itemName) })}</p>`,
        flags: { sdm: { [EFFECT_FLAG]: true } }
      }
    ]);
  } catch (error) {
    console.error('SDM | Could not mark a raised creature', error);
  }
  // In a fight: back in it (no longer defeated), or joining it
  if (combat) {
    try {
      const combatant = combat.combatants.find(c => c.tokenId === token.id);
      if (combatant) await combatant.update({ defeated: false });
      else {
        const [created] = await combat.createEmbeddedDocuments('Combatant', [{ tokenId: token.id, sceneId: scene.id, actorId: token.actorId, hidden: token.hidden }]);
        if (created) await combat.rollInitiative([created.id]);
      }
    } catch (error) {
      console.error('SDM | The raised creature could not join the combat', error);
    }
  }
  announce('summon', { tokens: [token], actor: summoner, item: itemUuid ? fromUuidSync(itemUuid) : null, raised: true });
  return { id, tokens: [token.uuid], names: [token.name], rounds, until, endsAtZero: !!endsAtZero };
}

/** A raised body dismissed: it falls again (0 life, defeated, back on its old side, no longer marked). */
async function layDown(token) {
  const actor = token.actor;
  const before = summonOf(token)?.raised ?? {};
  await token.update({
    [`flags.sdm.${FLAG}`]: new foundry.data.operators.ForcedDeletion(),
    ...(before.disposition !== undefined ? { disposition: before.disposition } : {}),
    ...(before.tint !== undefined ? { 'texture.tint': before.tint } : {})
  });
  if (!actor) return;
  const marks = actor.effects.filter(effect => effect.getFlag('sdm', EFFECT_FLAG)).map(effect => effect.id);
  if (marks.length) await actor.deleteEmbeddedDocuments('ActiveEffect', marks);
  // Its life and owners as they were before it was raised
  await actor.update({ 'system.life.value': Number(before.life) || 0 });
  // Owners replaced whole (the summoner's players taken off again)
  if (before.ownership) await actor.update({ ownership: before.ownership }, { diff: false, recursive: false });
  // Defeated again only if it was (a body at 0 life may not have been marked)
  const defeated = before.defeated ?? true;
  if (!!actor.statuses?.has?.(defeatedStatus()) !== defeated) await actor.toggleStatusEffect(defeatedStatus(), { active: defeated });
  for (const combat of game.combats) {
    const combatant = combat.combatants.find(c => c.sceneId === token.parent.id && c.tokenId === token.id);
    if (combatant) await combatant.update({ defeated });
  }
}

/* -------------------------------------------- */
/*  Dismissing                                  */
/* -------------------------------------------- */

function announceDismiss(tokens = []) {
  const raised = tokens.filter(token => summonOf(token)?.raised);
  const leaving = tokens.filter(token => !summonOf(token)?.raised);
  const itemOf = list => (list.length ? (fromUuidSync(summonOf(list[0])?.item ?? '') ?? null) : null);
  if (raised.length) announce('dismiss', { tokens: raised, raised: true, item: itemOf(raised) });
  if (leaving.length) announce('dismiss', { tokens: leaving, raised: false, item: itemOf(leaving) });
}

/** Send summoned creatures away (their tokens are removed). The Referee's game does it. */
export async function dismissSummons(tokenUuids = []) {
  const uuids = tokenUuids.filter(Boolean);
  if (!uuids.length) return;
  // The sound and hook play on the game that asked (it is on the creatures' scene); the Referee's
  // game may be looking at another scene.
  const tokens = uuids.map(uuid => fromUuidSync(uuid)).filter(token => token?.documentName === 'Token');
  if (tokens.length) announceDismiss(tokens);
  if (game.user.isGM) return removeSummons({ tokenUuids: uuids, userId: game.user.id }, { sounds: false });
  const gm = game.users.activeGM;
  if (!gm) return ui.notifications.warn($l10n('SDM.ErrorNoActiveGM'));
  try {
    await gm.query(DISMISS_QUERY, { tokenUuids: uuids, userId: game.user.id }, { timeout: 30000 });
  } catch (error) {
    console.error('SDM | Dismissing summoned creatures failed', error);
  }
}

function canDismiss(user, token) {
  if (user.isGM || token.testUserPermission(user, 'OWNER')) return true;
  const summoner = fromUuidSync(summonOf(token)?.summoner ?? '');
  return !!summoner?.testUserPermission?.(user, 'OWNER');
}

async function removeSummons({ tokenUuids = [], userId }, { silent = false, sounds = true } = {}) {
  const user = game.users.get(userId) ?? game.user;
  const tokens = tokenUuids
    .map(uuid => fromUuidSync(uuid))
    .filter(token => token?.documentName === 'Token' && summonOf(token) && canDismiss(user, token));
  if (!tokens.length) return false;
  // Automatic dismissals (rounds over, fight over, summoner down) play here on the Referee's game;
  // one asked by a player already played on theirs.
  if (sounds) announceDismiss(tokens);
  // Raised bodies fall again where they stand; summoned creatures leave (sorted first: laying a body
  // down takes its summon mark off)
  const raised = tokens.filter(t => summonOf(t)?.raised);
  const leaving = tokens.filter(t => !summonOf(t)?.raised);
  for (const token of raised) await layDown(token);
  const byScene = new Map();
  for (const token of leaving) {
    if (!byScene.has(token.parent)) byScene.set(token.parent, []);
    byScene.get(token.parent).push(token);
  }
  for (const [scene, sceneTokens] of byScene) {
    // Do not leave a targeted token being deleted: core's target arrows can hold a null canvas
    for (const token of sceneTokens) {
      if (token.object && game.user.targets?.has(token.object)) game.user.targets.delete(token.object);
    }
    const ids = sceneTokens.map(token => token.id);
    // Creatures that rose from a corpse leave it back where it lay
    const corpses = sceneTokens.map(token => summonOf(token)?.corpse).filter(Boolean);
    // Out of any fight first
    for (const combat of game.combats) {
      const combatants = combat.combatants.filter(c => c.sceneId === scene.id && ids.includes(c.tokenId)).map(c => c.id);
      if (combatants.length) await combat.deleteEmbeddedDocuments('Combatant', combatants);
    }
    await scene.deleteEmbeddedDocuments('Token', ids);
    if (corpses.length) {
      try {
        await scene.createEmbeddedDocuments('Token', corpses.filter(data => !scene.tokens.has(data._id)), { keepId: true });
      } catch (error) {
        console.error('SDM | The corpse could not be put back', error);
      }
    }
  }
  if (!silent) {
    await ChatMessage.create({
      content: `<p><i class="fa-solid fa-person-walking-arrow-right"></i> ${$fmt('SDM.Summon.Gone', { names: tokens.map(token => esc(token.name)).join(', ') })}</p>`
    });
  }
  return true;
}

/* -------------------------------------------- */
/*  Hooks                                       */
/* -------------------------------------------- */

const isActiveGM = () => game.user.isGM && game.users.activeGM?.isSelf;

function summonsWhere(test) {
  return game.scenes.contents.flatMap(scene => sceneSummons(scene).filter(token => test(summonOf(token), token)));
}

/** Rounds over: they leave at the start of the round after their last one. */
async function onUpdateCombat(combat, changes) {
  if (!isActiveGM() || !('round' in changes)) return;
  const over = summonsWhere(data => data.until?.combat === combat.id && combat.round >= data.until.round);
  if (over.length) await removeSummons({ tokenUuids: over.map(token => token.uuid), userId: game.user.id });
}

/** The fight is over: summons that lasted rounds of it leave. */
async function onDeleteCombat(combat) {
  if (!isActiveGM()) return;
  const over = summonsWhere(data => data.until?.combat === combat.id);
  if (over.length) await removeSummons({ tokenUuids: over.map(token => token.uuid), userId: game.user.id });
}

/** The summoner drops to 0 life: summons that end then leave. */
async function onUpdateActor(actor, changes) {
  if (!isActiveGM()) return;
  if (foundry.utils.getProperty(changes, 'system.life.value') === undefined) return;
  if ((Number(actor.system?.life?.value) || 0) > 0) return;
  const over = summonsWhere(data => data.endsAtZero && data.summoner === actor.uuid);
  if (over.length) await removeSummons({ tokenUuids: over.map(token => token.uuid), userId: game.user.id });
}

/** Token HUD: Dismiss, for the Referee and those who own the creature or its summoner. */
function onRenderTokenHUD(hud, html) {
  const token = hud?.document ?? hud?.object?.document;
  if (!summonOf(token) || !canDismiss(game.user, token)) return;
  const root = html?.querySelectorAll ? html : html?.[0];
  if (!root || root.querySelector(`.${HUD_CLASS}`)) return;
  const label = $l10n('SDM.Summon.Dismiss');
  const button = document.createElement('button');
  button.type = 'button';
  button.classList.add('control-icon', HUD_CLASS);
  button.dataset.tooltip = label;
  button.setAttribute('aria-label', label);
  button.innerHTML = '<i class="fa-solid fa-person-walking-arrow-right" inert></i>';
  button.addEventListener('click', async event => {
    event.preventDefault();
    event.stopPropagation();
    await dismissSummons([token.uuid]);
  });
  (root.querySelector('.col.right') ?? root).append(button);
}

/** The summon card: Target the creatures still there, or Dismiss all of them. */
function onRenderChatMessage(message, html) {
  const data = message.getFlag?.('sdm', CARD_FLAG);
  if (!data) return;
  const root = html instanceof HTMLElement ? html : html?.[0];
  const buttons = root?.querySelector('.sdm-summon-buttons');
  if (!buttons) return;
  const present = () => (data.tokens ?? []).map(uuid => fromUuidSync(uuid)).filter(token => token?.documentName === 'Token');
  if (!present().length || !(game.user.isGM || message.isOwner)) {
    buttons.remove();
    return;
  }
  buttons.querySelector('[data-action="sdmSummonTarget"]')?.addEventListener('click', event => {
    event.preventDefault();
    const ids = present().filter(token => token.parent === canvas.scene).map(token => token.id);
    if (!ids.length) return;
    if (canvas.tokens.setTargets) canvas.tokens.setTargets(ids, { mode: 'replace' });
    else {
      for (const target of [...game.user.targets]) target.setTarget(false, { releaseOthers: false });
      for (const id of ids) canvas.tokens.get(id)?.setTarget(true, { releaseOthers: false });
    }
  });
  buttons.querySelector('[data-action="sdmSummonDismiss"]')?.addEventListener('click', async event => {
    event.preventDefault();
    await dismissSummons(present().map(token => token.uuid));
  });
}

export function setupSummons() {
  CONFIG.queries[SUMMON_QUERY] = createSummons;
  CONFIG.queries[RAISE_QUERY] = raiseFallen;
  CONFIG.queries[DISMISS_QUERY] = data => removeSummons(data, { sounds: false });
  Hooks.on('updateCombat', onUpdateCombat);
  Hooks.on('deleteCombat', onDeleteCombat);
  Hooks.on('updateActor', onUpdateActor);
  Hooks.on('renderTokenHUD', onRenderTokenHUD);
  Hooks.on('renderChatMessageHTML', onRenderChatMessage);
}
