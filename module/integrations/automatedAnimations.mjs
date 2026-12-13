import { itemArea } from '../helpers/areas.mjs';
import { guessVisualTheme, itemOriginalName, nameWithOriginal } from '../helpers/visualThemes.mjs';
import { isUsable } from '../app/use-item.mjs';
import { playFallback, playItemAnimation } from './sequencerEffects.mjs';
import { UnarmedDamageItem } from '../helpers/itemUtils.mjs';
import {
  automatedAnimationsActive,
  noteVisualError,
  playsMisses,
  visualsOn
} from './visualEffects.mjs';

/**
 * Automated Animations support: at the moment each action resolves, the system hands AA the item,
 * the roller's token and who was hit, once, on the roller's game. AA plays whatever its menus say
 * for that item — our preset pack by default (presets/wtf-autorec.json), or the GM's own changes.
 *
 * Area items animate when their area is placed (the region is AA's template), not when the attack
 * is rolled: the system announces both, and the area's own moment is the one with a shape to fill.
 */

const MENUS = ['attack', 'power', 'use', 'areaPlaced'];
// An area placed before the roll (Area first) is announced before the attack: let the roll take over
const pendingAreas = new Map();
const played = new Map();
const PENDING_AREA_MS = 500;

/** AA's own switches: if the Referee turned animations or autorec off, do not fall back to ours. */
function aaDisabled() {
  try {
    return (
      game.settings.get('autoanimations', 'killAllAnim') === 'off' ||
      !!game.settings.get('autoanimations', 'disableAutoRec')
    );
  } catch {
    return false;
  }
}

/** The actor's token on the viewed scene (what AA plays from and on), or null. */
function canvasToken(actor) {
  if (!actor) return null;
  try {
    const tokens = actor.getActiveTokens?.(false, false) ?? [];
    return tokens.find(token => token.document?.parent === canvas?.scene) ?? tokens[0] ?? null;
  } catch {
    return null;
  }
}

function tokensOf(actors = []) {
  return (actors ?? []).map(canvasToken).filter(Boolean);
}

/** The item AA matches by name: an album power is passed as a temporary item named after the power. */
function aaItem(item, power = '') {
  if (!item) return null;
  const name = `${power ?? ''}`.trim();
  if (!name || name === item.name) return item;
  const albumPower =
    (item.system?.powers ?? []).find(entry => `${entry.name ?? ''}`.trim() === name) ?? null;
  return {
    name,
    img: albumPower?.img || item.system?.power?.img || item.img,
    type: item.type,
    system: item.system,
    flags: {}
  };
}

function areaKind(item, kind = '') {
  if (kind) return kind;
  if (item?.system?.type === 'power') return 'power';
  if (item?.system?.powers?.length) return 'album';
  return '';
}

/** The power an item carries: a power item's own, or an album's current one. */
function powerOf(item, kind = '') {
  if (!item) return {};
  if (kind === 'album' || item.system?.powers?.length) {
    const powers = item.system?.powers ?? [];
    return powers[item.system?.powers_current_index] ?? powers[0] ?? {};
  }
  return item.system?.power ?? {};
}

/** Whether the action is one with an area (it waits for the region). */
function hasArea(item, kind) {
  if (!item) return false;
  return !!itemArea(item, areaKind(item, kind));
}

// Shapes AA can fill from one simple shape; a cone or line drawn as grid squares would make AA
// play one effect per row, so those are left to Sequencer (one burst on the area).
const SIMPLE_SHAPES = ['circle', 'square', 'ring'];

function shapeOf(payload) {
  const flag = payload.region?.getFlag?.('sdm', 'area');
  if (flag?.shape) return flag.shape;
  return itemArea(payload.item, areaKind(payload.item, payload.kind))?.shape ?? '';
}

/** A one-shape, unsaved region for AA: the area's bounds as a circle, square or ring. */
function areaTemplate(region, shape) {
  if (!region?.bounds || !SIMPLE_SHAPES.includes(shape)) return null;
  const { x, y, width, height } = region.bounds;
  const center = { x: x + width / 2, y: y + height / 2 };
  const size = Math.max(width, height);
  let areaShape;
  if (shape === 'square') {
    areaShape = {
      type: 'rectangle',
      x,
      y,
      width,
      height,
      anchorX: 0,
      anchorY: 0,
      rotation: 0,
      gridBased: false
    };
  } else if (shape === 'ring') {
    const wall = Math.max(size / 10, 1);
    areaShape = {
      type: 'ring',
      x: center.x,
      y: center.y,
      radius: size / 2 - wall / 2,
      innerWidth: wall / 2,
      outerWidth: wall / 2,
      gridBased: false
    };
  } else {
    areaShape = { type: 'circle', x: center.x, y: center.y, radius: size / 2, gridBased: false };
  }
  try {
    return new CONFIG.Region.documentClass(
      {
        // The placed region's own id: AA masks the animation with this template, and Sequencer
        // resolves a mask by UUID in the scene — with a fresh id the mask is empty and the effect
        // is drawn fully clipped away (seen only as its sound)
        _id: region.id,
        name: region.name,
        color: region.color,
        shapes: [areaShape],
        levels: region.levels ?? [],
        elevation: region.elevation,
        restriction: region.restriction,
        flags: region.flags,
        visibility: 0
      },
      { parent: region.parent }
    );
  } catch (error) {
    console.warn('SDM | The area template could not be made for Automated Animations', error);
    return null;
  }
}

function once(message, key) {
  const id = message?.id ?? key;
  const stamp = `${id}|${key}`;
  if (played.has(stamp)) return false;
  played.set(stamp, Date.now());
  // Keep the list short: a minute is long enough for the same card to be announced twice
  for (const [entry, time] of played) if (Date.now() - time > 60_000) played.delete(entry);
  return true;
}

function markAnimated(message) {
  if (message?.setFlag) message.setFlag('sdm', 'animated', true).catch(() => {});
}

function cancelPendingArea(item) {
  const key = item?.uuid;
  const timer = key ? pendingAreas.get(key) : null;
  if (timer) {
    clearTimeout(timer);
    pendingAreas.delete(key);
  }
}

/**
 * Play one action: `targets` are the tokens it went for, `hits` those it hit (misses play AA's miss
 * version when the setting is on), `region` the placed area (AA's template).
 */
async function play({
  actor,
  item,
  power = '',
  kind = '',
  targets = [],
  hits = [],
  region = null,
  template = null,
  message = null,
  key = '',
  hint = ''
}) {
  if (!visualsOn()) return;
  const sourceToken = canvasToken(actor);
  // A sheet roll with no token has nowhere to play from
  if (!sourceToken || !item) return;
  // The item's own Animation (its sheet) plays instead of AA's preset and of the theme's fallback
  const ownAnimation = `${item.getFlag?.('sdm', 'visualAnimation') ?? ''}`.trim();
  if (ownAnimation) {
    playItemAnimation(ownAnimation, { item, actor, targets, region });
    markAnimated(message);
    return;
  }
  if (!automatedAnimationsActive()) {
    if (!aaDisabled()) await playFallback({ item, actor, targets, region, hint });
    return;
  }
  // An item's own Visual theme is the source of truth: it plays instead of AA's preset
  if (`${item.system?.visualTheme ?? ''}`.trim()) {
    await playFallback({ item, actor, targets, region, hint });
    markAnimated(message);
    return;
  }
  const animationItem = aaItem(item, power);
  if (!animationItem) return;
  let targetTokens = tokensOf(targets);
  // An attack or power with nothing targeted still shows at the source (a swing, a cast) instead
  // of silently doing nothing: AA's melee/range animations need at least one target.
  if (!targetTokens.length) targetTokens = [sourceToken];
  const hitTokens = tokensOf(hits);
  if (!once(message, key || animationItem.name)) return;
  const overrideNames = [
    // The original English name a translated (Babele) copy keeps: AA's presets are named in English
    ...new Set([itemOriginalName(item), animationItem.name, item.name, `${power ?? ''}`.trim()].filter(Boolean))
  ];
  try {
    const handler = await globalThis.AutomatedAnimations.playAnimation(sourceToken, animationItem, {
      targets: targetTokens,
      hitTargets: hitTokens,
      playOnMiss: playsMisses(),
      templateData: template ?? region ?? undefined,
      overrideNames,
      extraNames: [powerOf(item, kind)?.name].filter(Boolean)
    });
    if (!handler) {
      noteVisualError(`No Automated Animations preset for ${animationItem.name}`, 'attack/power');
      if (!aaDisabled()) await playFallback({ item, actor, targets, region });
    }
    markAnimated(message);
  } catch (error) {
    noteVisualError(error, `Automated Animations: ${animationItem.name}`);
  }
}

/** An unarmed attack: the item every character starts with. */
function isUnarmed(item) {
  return (
    item?._stats?.compendiumSource === UnarmedDamageItem ||
    item?.getFlag?.('sdm', 'fromCompendium') === UnarmedDamageItem ||
    item?.name === 'Unarmed Damage'
  );
}

/** The item a generic attack uses (no weapon/power, or unarmed): named by attack type. */
function genericAttackItem(attack = '') {
  const type = `${attack || 'melee'}`.toLowerCase();
  const ranged = ['ranged', 'oldtech', 'fantascience', 'magitech'].includes(type);
  const name =
    type === 'melee'
      ? 'Generic Melee Attack'
      : type === 'fantascience'
        ? 'Generic Fantascience Attack'
        : type === 'oldtech'
          ? 'Generic Oldtech Attack'
          : type === 'magitech'
            ? 'Generic Magitech Attack'
            : 'Generic Ranged Attack';
  // A weapon stand-in: its kind and band pick the swing / shot of the fallback animation
  const features = ['oldtech', 'fantascience', 'magitech'].includes(type) ? [type] : [];
  return {
    name,
    type: 'gear',
    system: { type: 'weapon', features, weapon: { range: ranged ? 'medium' : 'close' } },
    flags: {}
  };
}

/** The attack: the weapon or power, its target(s) and those it hit; with its region when placed first. */
function onAttack(payload) {
  const generic = !payload.item || isUnarmed(payload.item);
  const item = generic ? genericAttackItem(payload.attack) : payload.item;
  const area = !!payload.region || hasArea(item, payload.kind);
  // An item with an area waits for the area to be placed (Place area on the card). Without it this
  // hook plays nothing, so the area's own animation (placed just before this) must not be cancelled
  if (area && !payload.region) return;
  cancelPendingArea(payload.item);
  const template = areaTemplate(payload.region, shapeOf({ ...payload, item }));
  // A cone or line (grid squares): Sequencer plays it as one burst instead of one effect per row
  if (payload.region && !template) return;
  return play({
    actor: payload.actor,
    item,
    power: payload.power,
    kind: payload.kind,
    targets: payload.targets,
    hits: payload.hits,
    region: payload.region,
    template,
    message: payload.message,
    // An attack with no weapon (an NPC's natural damage) uses the actor's own damage type
    hint: generic ? `${payload.actor?.system?.damage_type ?? ''}` : ''
  });
}

/** A power cast (with or without an attack): on the targets, or on the caster for a buff / a healing. */
function onPower(payload) {
  // A power used on a placed area (a power that rolls nothing, after the area's own card): without
  // the region it plays nothing, and the area's pending animation stays
  if (hasArea(payload.item, payload.kind) && !payload.region) return;
  cancelPendingArea(payload.item);
  const template = areaTemplate(payload.region, shapeOf(payload));
  if (payload.region && !template) return;
  const power = powerOf(payload.item, payload.kind);
  const roll = `${power.roll_formula ?? ''}`.trim();
  const targetText = `${power.target ?? ''}`.toLowerCase();
  const theme = guessVisualTheme(
    `${nameWithOriginal(payload.item)} ${power.name ?? payload.power ?? ''}`,
    `${payload.item?.system?.description ?? ''} ${power.description ?? ''}`,
    [...(payload.item?.system?.categories ?? [])],
    { hint: `${power.damage_type ?? ''}`, fallback: 'psychic' }
  );
  // Healing and buffs land on the targets, or on the caster with none
  const onSelf = !roll || theme === 'healing' || /\bself\b|yourself|caster/.test(targetText);
  const targets = payload.targets?.length ? payload.targets : onSelf ? [payload.actor] : [];
  return play({
    actor: payload.actor,
    item: payload.item,
    power: payload.power,
    kind: payload.kind,
    targets,
    hits: targets,
    region: payload.region,
    template,
    message: payload.message
  });
}

/** A consumable used: drink / inject on its bearer, throw / use on the targets or the area. */
function onUse(payload) {
  cancelPendingArea(payload.item);
  const template = areaTemplate(payload.region, shapeOf(payload));
  if (payload.region && !template) return;
  const targets = payload.targets?.length ? payload.targets : [payload.actor];
  return play({
    actor: payload.actor,
    item: payload.item,
    kind: '',
    targets,
    hits: targets,
    region: payload.region,
    template,
    message: payload.message
  });
}

/** An area placed by an item that rolls nothing of its own (a grenade, a lingering area). */
function onAreaPlaced(payload) {
  const { item } = payload;
  if (!item || isUsable(item)) return;
  const shape = payload.shape || shapeOf(payload);
  const template = areaTemplate(payload.region, shape);
  // A cone or line: one Sequencer burst on the whole area, not one effect per row of squares
  if (!template) return;
  // Area first: the attack / power that follows plays it with its region
  cancelPendingArea(item);
  const key = item.uuid;
  const timer = setTimeout(() => {
    pendingAreas.delete(key);
    play({
      actor: payload.actor,
      item,
      kind: areaKind(item),
      targets: payload.inside,
      hits: payload.inside,
      region: payload.region,
      template,
      key: `area:${payload.region?.id ?? ''}`
    });
  }, PENDING_AREA_MS);
  pendingAreas.set(key, timer);
}

export function setupAutomatedAnimations() {
  // AA also watches chat messages for item ids (our cards carry them on their buttons): a WTF card
  // was already announced by the system, so its generic detection stops here.
  Hooks.on('AutomatedAnimations-WorkflowStart', data => {
    if (data?.workflow?.flags?.sdm) data.stopWorkflow = true;
  });
  const handlers = {
    attack: onAttack,
    power: onPower,
    use: onUse,
    areaPlaced: onAreaPlaced
  };
  for (const menu of MENUS) {
    Hooks.on(`sdm.${menu}`, payload => {
      Promise.resolve(handlers[menu](payload ?? {})).catch(error =>
        console.error(`SDM | Animation (${menu}) failed`, error)
      );
    });
  }
}
