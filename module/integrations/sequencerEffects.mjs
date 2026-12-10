import { isAura, isAuraCopy, auraDistance } from '../helpers/auras.mjs';
import { declaredDamageType } from '../helpers/damage.mjs';
import {
  damageSounds,
  effectAsset,
  guessVisualTheme,
  MOMENT_ASSETS,
  MOMENT_SOUNDS,
  themeAssets,
  themeSounds,
  THEME_ASSETS,
  weaponKind,
  WEAPON_ASSETS,
  weaponEnergy,
  weaponSound
} from '../helpers/visualThemes.mjs';
import {
  effectIntensity,
  lastingEffectsOn,
  loadPresetPack,
  noteVisualError,
  psfxActive,
  automatedAnimationsActive,
  visualsOn
} from './visualEffects.mjs';
import { cuePath, damageCue, loadSse, sseActive, sseSound, themeCue, weaponCue } from './sse.mjs';
import { UnarmedDamageItem } from '../helpers/itemUtils.mjs';

/**
 * Sequencer effects for the moments Automated Animations doesn't cover: lingering areas, hazards,
 * aura rings, a token entering an aura, damage / healing taken, deploy and recall, lights.
 *
 * They are local to each client (the client's "Lasting effects" and "Effect intensity" settings
 * decide), so a weak machine can skip the loops while the rest of the table sees them. Each picks
 * its animation from the item's or effect's theme (helpers/visualThemes.mjs) unless it names one.
 */

const areaLoops = new Map();
const auraRings = new Map();
const effectLoops = new Map();
const ambientTimers = new Map();
const itemSounds = new Map();
const SOUNDS_PATH = 'systems/sdm/module/integrations/presets/wtf-sounds.json';

/** Per-item sound overrides from the preset pack (or an item's flags.sdm.visualSound). */
function itemSound(item, name = '') {
  if (!item) return `${name ? itemSounds.get(name) : ''}`.trim();
  const own = item.getFlag?.('sdm', 'visualSound');
  return `${own || itemSounds.get(item.name) || (name ? itemSounds.get(name) : '') || ''}`.trim();
}

async function loadItemSounds() {
  try {
    const response = await fetch(SOUNDS_PATH);
    if (!response.ok) return;
    const data = await response.json();
    itemSounds.clear();
    for (const [name, sound] of Object.entries(data.sounds ?? {})) {
      if (sound) itemSounds.set(name, sound);
    }
  } catch (error) {
    console.warn('SDM | The per-item sounds could not be read', error);
  }
}

function intensity() {
  return effectIntensity();
}

/** Sounds need Sequencer and a library (SSE or PSFX): without either, everything stays silent. */
function soundOn() {
  return visualsOn() && (psfxActive() || sseActive());
}

/** A sound file (the system's, a module's, an upload) rather than a database entry. */
function isSoundFile(candidate) {
  return `${candidate}`.includes('/') && /\.(ogg|mp3|wav|webm|flac|m4a)$/i.test(`${candidate}`);
}

/** A sound that exists: a file, an SSE or PSFX entry; the requested one, else the first fallback. */
function resolveSound(file, fallbacks = []) {
  const db = globalThis.Sequencer?.Database;
  for (const candidate of [file, ...fallbacks]) {
    if (!candidate) continue;
    if (isSoundFile(candidate)) return candidate;
    try {
      if (!db?.entryExists || db.entryExists(candidate)) return candidate;
    } catch {
      /* try the next one */
    }
  }
  return '';
}

/**
 * The animations test's cue: the tested item's own sound (presets/wtf-sounds.json) when the pack has
 * one, else a generic impact (melee) or cast; at the token, through PSFX like every other sound.
 */
export function playTestSound(name = '', token = null, menu = 'melee') {
  const sound = itemSounds.get(name) || '';
  const fallbacks =
    menu === 'melee'
      ? ['psfx.impacts.bludgeoning.v1', 'psfx.impacts.slashing.v1', 'psfx.casting.generic.001']
      : ['psfx.casting.generic.001', 'psfx.casting.on-token.001'];
  return playSound(sound, { token, fallbacks });
}

/** A sound at a token / point, played through Sequencer (its own per-player volume and sound switch). */
function playSound(
  file,
  { token = null, point = null, fallbacks = [], local = false, volume = 0.6 } = {}
) {
  if (!soundOn()) return null;
  const sound = resolveSound(file, fallbacks);
  if (!sound) return null;
  const at = point ?? pointOf(token);
  if (!at) return null;
  try {
    const sequence = new Sequence({ moduleName: 'sdm' });
    // Global: Foundry v14 audio at a location is positional (heard from the listener token), so a
    // cue for the table would vanish for a client with no token selected
    sequence.sound().file(sound).atLocation(at).globalSound().volume(volume);
    return sequence.play({ local });
  } catch (error) {
    noteVisualError(error, `sound ${sound}`);
    return null;
  }
}

export function themeOfItem(item, kind = '', hint = '') {
  if (!item) return 'physical';
  const chosen = `${item.system?.visualTheme ?? ''}`.trim();
  if (chosen) return chosen;
  const power =
    kind === 'album'
      ? (item.system?.powers?.[item.system?.powers_current_index] ?? item.system?.powers?.[0])
      : null;
  const name = power?.name ? `${item.name} ${power.name}` : item.name;
  return guessVisualTheme(
    name,
    item.system?.description ?? power?.description ?? '',
    [...(item.system?.categories ?? [])],
    {
      // What its damage is, when it has a look of its own (a gun typed radiant, a mace typed electric);
      // `hint` is what the actor's own damage is, for an attack with no weapon (an NPC's bite)
      hint: declaredDamageType(item) || hint,
      fallback:
        item.system?.type === 'power' || kind === 'power' || kind === 'album'
          ? 'psychic'
          : 'physical'
    }
  );
}

/** A lingering area's animation: its own (item / power), else its theme's loop. */
function areaAnimation(item, kind = '') {
  if (!item) return MOMENT_ASSETS.deploy;
  const power =
    kind === 'album'
      ? (item.system?.powers?.[item.system?.powers_current_index] ?? item.system?.powers?.[0])
      : null;
  const own =
    power?.area_animation ||
    (item.system?.type === 'power' ? item.system?.power?.area_animation : '') ||
    item.system?.area?.animation ||
    '';
  return `${own ?? ''}`.trim() || themeAssets(themeOfItem(item, kind)).loop;
}

/** A token's square, even when its document is already deleted (a recalled creature). */
function pointOf(token) {
  if (!token) return null;
  if (token.center) return token.center;
  const size = token.parent?.grid?.size ?? canvas?.scene?.grid?.size ?? 100;
  return {
    x: (token.x ?? 0) + ((token.width ?? 1) * size) / 2,
    y: (token.y ?? 0) + ((token.height ?? 1) * size) / 2
  };
}

function pointOfRegion(region) {
  const bounds = region?.bounds;
  if (bounds) return { x: bounds.x + bounds.width / 2, y: bounds.y + bounds.height / 2 };
  const shape = region?.shapes?.[0];
  if (shape?.center) return shape.center;
  if (shape)
    return {
      x: (shape.x ?? 0) + (shape.width ?? 0) / 2,
      y: (shape.y ?? 0) + (shape.height ?? 0) / 2
    };
  return null;
}

function sizeOfRegion(region) {
  const bounds = region?.bounds;
  if (!bounds) return null;
  return { width: Math.max(bounds.width, 1), height: Math.max(bounds.height, 1) };
}

/** A theme's color only on a neutral (grey / white) asset; the others already carry their color. */
function tintFor(path, theme) {
  return /\.(grey|white)(\.|$)/i.test(`${path ?? ''}`) ? themeAssets(theme).tint : '';
}

/** One shot at a token or a point. */
function oneShot(
  path,
  {
    token = null,
    point = null,
    tint = '',
    size = null,
    below = false,
    sound = '',
    soundFallbacks = []
  } = {}
) {
  if (!visualsOn() || !canvas?.ready || !path || intensity() === 'off') return null;
  const at = point ?? pointOf(token);
  if (!at) return null;
  try {
    const sequence = new Sequence({ moduleName: 'sdm' });
    const effect = sequence.effect().file(path).atLocation(at);
    if (tint) effect.tint(tint);
    if (size) effect.size(size);
    else if (token) effect.scaleToObject(1.15);
    if (below) effect.belowTokens(true);
    const resolvedSound = sound ? resolveSound(sound, soundFallbacks) : '';
    if (resolvedSound)
      sequence.sound().file(resolvedSound).atLocation(at).globalSound().volume(0.6);
    return effect.play();
  } catch (error) {
    noteVisualError(error, `effect ${path}`);
    return null;
  }
}

/** A loop attached to a region or a token (lasting effects). */
function looping(path, { region = null, token = null, tint = '', name = '', size = null } = {}) {
  if (!canvas?.ready || !path || !lastingEffectsOn()) return null;
  try {
    const sequence = new Sequence({ moduleName: 'sdm' });
    const effect = sequence
      .effect()
      .file(path)
      .name(name || path)
      .opacity(0.8)
      .belowTokens(true);
    if (region) {
      const regionSize = size ?? sizeOfRegion(region);
      effect.attachTo(region, { bindElevation: false });
      effect.mask(region);
      if (regionSize) effect.size(regionSize);
    } else if (token) {
      effect.attachTo(token, { bindElevation: false, bindRotation: false });
      if (size) effect.size(size);
    } else return null;
    if (tint) effect.tint(tint);
    effect.persist();
    return sequence.play({ local: true });
  } catch (error) {
    noteVisualError(error, `loop ${path}`);
    return null;
  }
}

/* -------------------------------------------- */
/*  Lingering areas                             */
/* -------------------------------------------- */

const AREA_FLAG = 'area';

function ambientOn() {
  try {
    return game.settings.get('sdm', 'ambientAreaSounds') === true;
  } catch {
    return false;
  }
}

/** Optional soft cue while a lingering area lasts, on this client only. */
function startAmbient(region, item, theme) {
  stopAmbient(region);
  if (!ambientOn() || !soundOn()) return;
  const at = region.bounds
    ? {
        x: region.bounds.x + region.bounds.width / 2,
        y: region.bounds.y + region.bounds.height / 2
      }
    : null;
  const sound =
    itemSound(item) ||
    cuePath(theme === 'tech' ? { role: 'loop', domain: 'machine' } : null) ||
    themeSounds(theme).cast;
  const tick = () =>
    playSound(sound, {
      point: at,
      fallbacks: ['psfx.casting.generic.001'],
      local: true,
      volume: 0.22
    });
  tick();
  ambientTimers.set(region.id, setInterval(tick, 8000));
}

function stopAmbient(region) {
  const timer = ambientTimers.get(region.id);
  if (timer) clearInterval(timer);
  ambientTimers.delete(region.id);
}

function playAreaLoop(region) {
  const flag = region.getFlag?.('sdm', AREA_FLAG);
  if (!flag?.linger || !lastingEffectsOn() || areaLoops.has(region.id)) return;
  const item = flag.item ? fromUuidSync(flag.item) : null;
  const kind =
    flag.kind ??
    (item?.system?.powers?.length ? 'album' : item?.system?.type === 'power' ? 'power' : '');
  const path = areaAnimation(item, kind);
  const name = `sdm-area-loop-${region.id}`;
  areaLoops.set(region.id, name);
  looping(path, { region, tint: tintFor(path, themeOfItem(item, kind)), name });
  startAmbient(region, item, themeOfItem(item, kind));
}

function endAreaLoop(region) {
  stopAmbient(region);
  const name = areaLoops.get(region.id);
  if (!name) return;
  areaLoops.delete(region.id);
  try {
    globalThis.Sequencer?.EffectManager?.endEffects({ name });
  } catch {
    /* the region went with the scene */
  }
}

/* -------------------------------------------- */
/*  Aura rings                                  */
/* -------------------------------------------- */

/** The item an effect belongs to or came from: what its damage type is read from. */
function effectItem(effect) {
  if (effect?.parent?.documentName === 'Item') return effect.parent;
  const uuid = `${effect?.getFlag?.('sdm', 'usedItem') ?? ''}`;
  return uuid ? fromUuidSync(uuid) : null;
}

export function auraTheme(effect) {
  return guessVisualTheme(effect?.name ?? '', effect?.description ?? '', [], {
    // An aura that comes from a typed item looks like it (a fire power's aura burns)
    hint: declaredDamageType(effectItem(effect)),
    fallback: 'psychic'
  });
}

function auraRingPath(effect) {
  return `${effect?.system?.aura?.animation ?? ''}`.trim() || themeAssets(auraTheme(effect)).loop;
}

function auraColor(effect) {
  const color = effect?.system?.aura?.color;
  if (color) return color.css ?? String(color);
  return '';
}

function playAuraRing(effect, token) {
  if (!lastingEffectsOn() || intensity() !== 'full') return;
  // Only auras marked visible draw their reach; the others stay in the Regions layer for the Referee
  if (!effect.system?.aura?.showRadius) return;
  const key = `${effect.uuid}|${token.id}`;
  if (auraRings.has(key)) return;
  const scene = token.parent ?? canvas?.scene;
  if (!scene) return;
  const radius = auraDistance(effect, scene);
  const pixelsPerUnit =
    (scene.dimensions?.distancePixels ?? scene.grid?.size ?? 100) /
    (Number(scene.grid?.distance) || 1);
  // From the token's edge: its own size is part of the diameter (large and multi-tile tokens)
  const gridSize = scene.grid?.size ?? 100;
  const tokenSize =
    Math.max(
      Number(token.width ?? token.document?.width) || 1,
      Number(token.height ?? token.document?.height) || 1
    ) * gridSize;
  const size = Math.max(radius * pixelsPerUnit * 2 + tokenSize, tokenSize);
  const name = `sdm-aura-${effect.id}-${token.id}`;
  auraRings.set(key, name);
  const path = auraRingPath(effect);
  looping(path, {
    token,
    tint: auraColor(effect) || tintFor(path, auraTheme(effect)),
    name,
    size: { width: size, height: size }
  });
}

function endAuraRing(name) {
  if (!name) return;
  try {
    globalThis.Sequencer?.EffectManager?.endEffects({ name });
  } catch {
    /* the token went with the scene */
  }
}

function endAuraRings() {
  for (const name of auraRings.values()) endAuraRing(name);
  auraRings.clear();
}

/** The aura effects the actor radiates (not the copies it received). */
function sourceAuras(actor) {
  try {
    return [...(actor.allApplicableEffects?.() ?? [])].filter(
      effect => isAura(effect) && effect.active && !isAuraCopy(effect)
    );
  } catch {
    return [];
  }
}

function syncAuraRings() {
  endAuraRings();
  if (!lastingEffectsOn() || intensity() !== 'full' || !canvas?.ready) return;
  for (const token of canvas.tokens?.placeables ?? []) {
    const actor = token.actor;
    if (!actor) continue;
    for (const effect of sourceAuras(actor)) playAuraRing(effect, token);
  }
}

/** Does an effect update touch what an aura ring or a lasting loop draws? */
const AURA_PATHS = [
  'system.aura.enabled',
  'system.aura.showRadius',
  'system.aura.animation',
  'system.aura.color',
  'system.aura.band',
  'system.aura.spaces',
  'system.aura.distance',
  'disabled'
];
const LOOP_PATHS = ['system.roundDamage.formula', 'system.turnHeal.formula', 'disabled'];

function touches(changes, paths) {
  return paths.some(path => foundry.utils.hasProperty(changes ?? {}, path));
}

/** One aura changed: start, move or end its rings (not a full rescan on every update). */
function updateAuraRings(effect, canPlay = true) {
  if (!effect) return;
  const actor =
    effect.parent?.documentName === 'Actor' ? effect.parent : (effect.parent?.actor ?? null);
  const prefix = `sdm-aura-${effect.id}-`;
  for (const [key, name] of auraRings) {
    if (!name.startsWith(prefix)) continue;
    auraRings.delete(key);
    endAuraRing(name);
  }
  if (!canPlay || !isAura(effect) || isAuraCopy(effect) || !effect.active) return;
  const tokens = (actor?.getActiveTokens?.(false, false) ?? []).filter(
    token => token.document?.parent === canvas?.scene
  );
  for (const token of tokens) playAuraRing(effect, token);
}

/* -------------------------------------------- */
/*  Lasting effects on a token                  */
/* -------------------------------------------- */

/** An effect that works each round (damage or healing) gets a loop on its tokens. */
function lastingEffect(effect) {
  const system = effect?.system ?? {};
  return !!(system.roundDamage?.formula || system.turnHeal?.formula);
}

function effectLoopPath(effect) {
  return effectAsset(effect?.name)?.loop || themeAssets(auraTheme(effect)).loop;
}

function effectLoopTint(effect, path) {
  return effectAsset(effect?.name)?.tint || tintFor(path, auraTheme(effect));
}

function playEffectLoop(effect, token) {
  if (!lastingEffectsOn() || intensity() !== 'full') return;
  if (!lastingEffect(effect) || isAuraCopy(effect) || !effect.active) return;
  const key = `${effect.uuid}|${token.id}`;
  if (effectLoops.has(key)) return;
  const path = effectLoopPath(effect);
  const name = `sdm-effect-${effect.uuid}-${token.id}`;
  effectLoops.set(key, name);
  looping(path, { token, tint: effectLoopTint(effect, path), name });
}

function updateEffectLoops(effect, canPlay = true) {
  if (!effect) return;
  const prefix = `sdm-effect-${effect.uuid}-`;
  for (const [key, name] of effectLoops) {
    if (!name.startsWith(prefix)) continue;
    effectLoops.delete(key);
    endAuraRing(name);
  }
  if (!canPlay || !lastingEffect(effect) || isAuraCopy(effect) || !effect.active) return;
  const actor =
    effect.parent?.documentName === 'Actor' ? effect.parent : (effect.parent?.actor ?? null);
  const tokens = (actor?.getActiveTokens?.(false, false) ?? []).filter(
    token => token.document?.parent === canvas?.scene
  );
  for (const token of tokens) playEffectLoop(effect, token);
}

function syncEffectLoops() {
  for (const name of effectLoops.values()) endAuraRing(name);
  effectLoops.clear();
  if (!lastingEffectsOn() || intensity() !== 'full' || !canvas?.ready) return;
  for (const token of canvas.tokens?.placeables ?? []) {
    const actor = token.actor;
    if (!actor) continue;
    let effects = [];
    try {
      effects = [...(actor.allApplicableEffects?.() ?? [])];
    } catch {
      effects = [];
    }
    for (const effect of effects) playEffectLoop(effect, token);
  }
}

/** A lasting effect applied: its sound, once (the creating client's game). */
function onEffectCreated(effect, data, userId) {
  if (game.user?.id !== userId || isAuraCopy(effect)) return;
  if (!isAura(effect) && !lastingEffect(effect)) return;
  if (!soundOn() || intensity() === 'off') return;
  const actor =
    effect.parent?.documentName === 'Actor' ? effect.parent : (effect.parent?.actor ?? null);
  const token = actor
    ?.getActiveTokens?.(false, false)
    ?.find(placeable => placeable.document?.parent === canvas?.scene);
  if (!token) return;
  const theme = auraTheme(effect);
  const sound =
    effectAsset(effect.name)?.sound ||
    cuePath(theme === 'tech' ? { role: 'cast', domain: 'body', energy: 'force' } : null) ||
    themeSounds(theme).cast;
  playSound(sound, { token, fallbacks: ['psfx.casting.generic.001'] });
}

/* -------------------------------------------- */
/*  Moments                                     */
/* -------------------------------------------- */

function onHazard({ token, damage = 0, condition = '', damageType = '' } = {}) {
  if (intensity() === 'off') return;
  // Its damage gives its own impact when it is applied (sdm.damageApplied): this one is for what
  // hurts nothing, a gas that only blinds or a trap that only holds
  if (damage > 0 || !condition) return;
  const theme = guessVisualTheme(condition ?? '', '', [], { hint: damageType, fallback: 'physical' });
  oneShot(themeAssets(theme).impact, {
    token,
    sound: sseSound(damageCue(damageType), themeSounds(theme).impact),
    soundFallbacks: ['psfx.impacts.bludgeoning.v1', 'psfx.impacts.slashing.v1']
  });
}

function onDamage({
  token,
  amount = 0,
  healing = false,
  source = '',
  sourceTheme = '',
  sourceSound = '',
  sourceDamageType = ''
} = {}) {
  if (intensity() === 'off' || !(amount > 0)) return;
  // The item's own theme (its sheet's field) decides, then the damage type it declares, even over a
  // name that says nothing; guessed otherwise
  const theme =
    sourceTheme ||
    guessVisualTheme(source ?? '', '', [], { hint: sourceDamageType, fallback: 'physical' });
  // An item's own Sound wins, then its own theme's; else the damage type's own hit (types that share
  // a theme sound apart), then the theme's. Healing with no source keeps the generic heal
  const known = !!(source || sourceTheme || sourceSound);
  const typed = !healing && !sourceTheme ? damageSounds(sourceDamageType) : [];
  const sse = healing ? '' : cuePath(damageCue(sourceDamageType));
  const sound =
    sourceSound ||
    sse ||
    typed[0] ||
    (healing && !known ? MOMENT_SOUNDS.heal : themeSounds(theme).impact);
  const soundFallbacks = healing
    ? ['psfx.casting.generic.001', 'psfx.casting.on-token.001']
    : [...typed.slice(1), themeSounds(theme).impact, 'psfx.impacts.bludgeoning.v1', 'psfx.impacts.slashing.v1'];
  // Reduced: no damage flashes (the aura rings go too), but the sound still plays
  if (intensity() !== 'full') {
    playSound(sound, { token, fallbacks: soundFallbacks });
    return;
  }
  oneShot(healing ? themeAssets('healing').cast : themeAssets(theme).impact, {
    token,
    sound,
    soundFallbacks
  });
}

function onDeploy({ item, token } = {}) {
  const sound =
    item?.type === 'mount'
      ? MOMENT_SOUNDS.deployRide
      : item?.type === 'vehicle'
        ? sseSound({ category: 'vehicle', moment: 'deployVehicle' }, MOMENT_SOUNDS.deployVehicle)
        : MOMENT_SOUNDS.deploy;
  oneShot(MOMENT_ASSETS.deploy, {
    token,
    sound,
    soundFallbacks: ['psfx.casting.generic.001']
  });
}

function onRecall({ item, token } = {}) {
  const recall = sseSound({ category: 'misc', moment: 'recall' }, '');
  const sound =
    item?.type === 'mount'
      ? recall || MOMENT_SOUNDS.recallRide
      : item?.type === 'vehicle'
        ? recall || MOMENT_SOUNDS.recallVehicle
        : recall || MOMENT_SOUNDS.recall;
  oneShot(MOMENT_ASSETS.recall, {
    token,
    sound,
    soundFallbacks: ['psfx.casting.generic.001']
  });
}

function onLightLeft({ token, light = null } = {}) {
  oneShot(MOMENT_ASSETS.light, {
    token,
    point: light?.x != null ? { x: light.x, y: light.y } : null,
    sound: MOMENT_SOUNDS.light
  });
}

function onLightPickedUp({ token, light = null } = {}) {
  oneShot(MOMENT_ASSETS.light, {
    token,
    point: light?.x != null ? { x: light.x, y: light.y } : null,
    sound: MOMENT_SOUNDS.light
  });
}

function onAuraEnter({ token, effect, source = '' } = {}) {
  if (intensity() === 'off') return;
  const theme = guessVisualTheme(source || effect?.name || '', '', [], {
    hint: declaredDamageType(effectItem(effect)),
    fallback: 'psychic'
  });
  const path = themeAssets(theme).burst;
  oneShot(path, { token, tint: tintFor(path, theme), sound: MOMENT_SOUNDS.sparkle });
}

/** Entering or leaving the Noosphere: a mental shimmer. */
function onNoosphere({ tokens = [] } = {}, direction = 'enter') {
  const token = tokens[0];
  if (!token || !soundOn() || intensity() === 'off') return;
  playSound(direction === 'leave' ? MOMENT_SOUNDS.noosphereLeave : MOMENT_SOUNDS.noosphereEnter, {
    token,
    fallbacks: ['psfx.casting.generic.001']
  });
}

/** Taking or leaving a form: a shapeshifting cast at the token. */
function onForm({ tokens = [] } = {}, take = true) {
  const token = tokens[0];
  if (!token || !soundOn() || intensity() === 'off') return;
  playSound(take ? MOMENT_SOUNDS.formTake : MOMENT_SOUNDS.formEnd, {
    token,
    fallbacks: ['psfx.casting.generic.001']
  });
}

/** A creature summoned or raised: a cast / necrotic impact at the new token. */
function onSummon({ tokens = [], raised = false } = {}) {
  const token = tokens[0];
  if (!token || !soundOn() || intensity() === 'off') return;
  playSound(raised ? MOMENT_SOUNDS.raise : MOMENT_SOUNDS.summon, {
    token,
    fallbacks: ['psfx.casting.generic.001']
  });
}

/** A summon dismissed (or a raised body laid down): a teleport / necrotic sound at the token. */
function onDismiss({ tokens = [], raised = false } = {}) {
  const token = tokens[0];
  if (!token || !soundOn() || intensity() === 'off') return;
  playSound(raised ? MOMENT_SOUNDS.dismissRaised : MOMENT_SOUNDS.dismiss, {
    token,
    fallbacks: ['psfx.casting.generic.001']
  });
}

/** A simple theme visual when Automated Animations has no preset (or is not active). */
export function playFallback({ item, actor, targets = [], region = null, hint = '' } = {}) {
  if (!visualsOn() || intensity() === 'off') return false;
  const theme = themeOfItem(item, '', hint);
  if (region) {
    const size = sizeOfRegion(region);
    if (!size) return false;
    const path = themeAssets(theme).burst;
    try {
      new Sequence({ moduleName: 'sdm' })
        .effect()
        .file(path)
        .atLocation(region)
        .size(size)
        .mask(region)
        .belowTokens(true)
        .play();
      return true;
    } catch (error) {
      noteVisualError(error, `fallback area ${path}`);
      return false;
    }
  }
  const source = actor
    ?.getActiveTokens?.(false, false)
    ?.find(placeable => placeable.document?.parent === canvas?.scene);
  if (!source) return false;
  oneShot(themeAssets(theme).cast, { token: source });
  for (const target of targets) {
    const token = target
      ?.getActiveTokens?.(false, false)
      ?.find(placeable => placeable.document?.parent === canvas?.scene);
    if (token) oneShot(themeAssets(theme).impact, { token });
  }
  return true;
}

/** Splash: a burst on each token the weapon reached, after the attack's own animation. */
function onSplash({ item, hits = [] } = {}) {
  if (intensity() === 'off') return;
  const theme = themeOfItem(item);
  for (const actor of hits)
    oneShot(themeAssets(theme).burst, {
      token: actor
        ?.getActiveTokens?.(false, false)
        ?.find(t => t.document?.parent === canvas?.scene),
      sound: sseSound({ role: 'impact', domain: 'hazard', energy: 'kinetic' }, MOMENT_SOUNDS.splash)
    });
}

// A cone or line is drawn as rows of squares: AA would play one effect per row, so these areas get
// a single burst over their bounds from Sequencer.
const SEQUENCER_SHAPES = ['cone', 'line', 'emanation'];

function onAreaPlaced({ region, item, shape, token } = {}) {
  // Drawn areas (no item) stay silent; an item's area bursts once
  if (!item || !region || intensity() === 'off' || !visualsOn()) return;
  const theme = themeOfItem(item);
  // Every item area makes its burst sound; the circle/square/ring visual is AA's, the cone/line one is here
  const inside = [...(region.tokens ?? [])][0]?.object ?? null;
  // A placed area bursts: an explosion, not the theme's cast
  const burstCue = theme === 'tech' ? { role: 'impact', domain: 'hazard', energy: 'kinetic' } : null;
  playSound(itemSound(item) || cuePath(burstCue) || themeSounds(theme).impact, {
    fallbacks: [
      'psfx.casting.generic.001',
      'psfx.impacts.bludgeoning.v1',
      'psfx.impacts.slashing.v1'
    ],
    token: inside ?? token,
    point: pointOfRegion(region)
  });
  // If AA is not there to fill circles/squares/rings, Sequencer fills every shape
  if (automatedAnimationsActive() && !SEQUENCER_SHAPES.includes(shape)) return;
  const size = sizeOfRegion(region);
  if (!size) return;
  const path = themeAssets(theme).burst;
  try {
    const effect = new Sequence({ moduleName: 'sdm' })
      .effect()
      .file(path)
      .atLocation(region)
      .size(size)
      .mask(region)
      .belowTokens(true);
    const tint = tintFor(path, theme);
    if (tint) effect.tint(tint);
    effect.play();
  } catch (error) {
    noteVisualError(error, `area ${path}`);
  }
}

/* -------------------------------------------- */
/*  Action sounds (PSFX)                        */
/* -------------------------------------------- */

function isUnarmedItem(item) {
  return (
    item?._stats?.compendiumSource === UnarmedDamageItem ||
    item?.getFlag?.('sdm', 'fromCompendium') === UnarmedDamageItem ||
    item?.name === 'Unarmed Damage'
  );
}

function rangedWeapon(item) {
  const range = `${item?.system?.weapon?.range ?? ''}`.trim().toLowerCase();
  return !!range && range !== 'close';
}

const sounded = new Map();
function soundOnce(message, key) {
  const id = message?.id ?? key;
  const stamp = `${id}|${key}`;
  if (sounded.has(stamp)) return false;
  sounded.set(stamp, Date.now());
  for (const [entry, time] of sounded) if (Date.now() - time > 60_000) sounded.delete(entry);
  return true;
}

/** An attack: the weapon's swing or shot; a power's cast (once, also for an attack made with a power). */
function onAttackSound({ item, power = '', token, message, attack = '' } = {}) {
  if (!soundOn() || intensity() === 'off') return;
  if (!soundOnce(message, 'cast')) return;
  const ownSound = itemSound(item, power);
  if (ownSound) {
    playSound(ownSound, { token, fallbacks: ['psfx.casting.generic.001'] });
    return;
  }
  const generic = !item || isUnarmedItem(item);
  if (generic) {
    const type = `${attack || 'melee'}`.toLowerCase();
    const ranged = type !== 'melee';
    // Oldtech is Long Ago machinery and fantascience its stranger cousin: energy, never gunfire
    const shot =
      type === 'oldtech'
        ? 'oldtech'
        : type === 'fantascience' || type === 'magitech'
          ? 'laser'
          : 'arrow';
    // Only machinery hums: a plain bow or a thrown rock keeps its own sound
    const techType =
      type === 'oldtech'
        ? 'oldtech'
        : type === 'fantascience' || type === 'magitech'
          ? 'fantascience'
          : '';
    const cue = ranged && techType ? weaponCue({ tech: techType, ranged }) : null;
    // An older PSFX without the oldtech crackle: energy strands, else the hum
    playSound(sseSound(cue, weaponSound(ranged ? shot : 'slash', ranged)), { token, fallbacks: ['psfx.ranged-magic.generic.energy-strands.001.30ft', 'psfx.casting.sound.001'] });
    return;
  }
  if (power || item.system?.type === 'power') {
    const theme = themeOfItem(item, power ? 'power' : '');
    return playSound(sseSound(themeCue(theme), themeSounds(theme).cast), { token });
  }
  const kindOfWeapon = weaponKind(item.name, [...(item.system?.features ?? [])]);
  // A gun or a bow shoots even at close range
  const ranged = rangedWeapon(item) || ['gun', 'laser', 'arrow'].includes(kindOfWeapon);
  // An energy weapon (typed radiant, electric, psychic…) or oldtech machinery hums, it doesn't bang
  const energy = weaponEnergy(item);
  if (energy) {
    const cue = weaponCue({ tech: energy === 'tech' ? 'oldtech' : '', ranged });
    playSound(sseSound(cue, weaponSound(ranged ? (energy === 'tech' ? 'oldtech' : 'laser') : 'energy', ranged)), { token, fallbacks: ['psfx.ranged-magic.generic.energy-strands.001.30ft', 'psfx.casting.sound.001'] });
    return;
  }
  playSound(weaponSound(kindOfWeapon, ranged), { token });
}

/** A power cast: its theme's cast sound (the attack's own hook already did it for an attack with a power). */
function onPowerSound({ item, power = '', token, message } = {}) {
  if (!item || !soundOn() || intensity() === 'off') return;
  if (!soundOnce(message, 'cast')) return;
  const theme = themeOfItem(item, item.system?.powers?.length ? 'album' : 'power');
  playSound(
    itemSound(item, power) || sseSound(themeCue(theme), themeSounds(theme).cast),
    { token, fallbacks: ['psfx.casting.generic.001'] }
  );
}

/** A consumable used: a healing shimmer or the theme's impact (an area's burst sounds once on placement). */
function onUseSound({ item, token, region = null } = {}) {
  if (!item || region || !soundOn() || intensity() === 'off') return;
  const theme = themeOfItem(item);
  const heals =
    `${item.system?.use?.life ?? ''}`.trim() || `${item.system?.use?.ability ?? ''}`.trim();
  // What its Harm damage is (the Damage type field): that type's hit comes first, whatever the Use is
  const harmType = `${item.system?.use?.harm_type ?? ''}`.trim();
  const typed = harmType ? damageSounds(harmType) : [];
  const base = heals ? MOMENT_SOUNDS.heal : themeSounds(theme).impact;
  const sse = cuePath(damageCue(harmType) ?? themeCue(theme));
  playSound(sse || typed[0] || itemSound(item) || base, {
    token,
    fallbacks: heals
      ? [...typed.slice(1), base, 'psfx.casting.generic.001']
      : [...typed.slice(1), themeSounds(theme).impact, 'psfx.impacts.bludgeoning.v1', 'psfx.impacts.slashing.v1']
  });
}

/* -------------------------------------------- */
/*  Wiring                                      */
/* -------------------------------------------- */

/** Preload the theme/weapon assets and the current scene's item animations. */
let preloadedScene = '';
async function preloadVisualAssets() {
  const scene = canvas?.scene;
  if (!scene || preloadedScene === scene.id) return;
  preloadedScene = scene.id;
  const paths = new Set();
  for (const assets of Object.values(THEME_ASSETS)) {
    for (const [key, path] of Object.entries(assets)) if (key !== 'tint') paths.add(path);
  }
  for (const assets of Object.values(WEAPON_ASSETS)) {
    for (const path of Object.values(assets)) paths.add(path);
  }
  try {
    const pack = await loadPresetPack();
    const byLabel = new Map(
      Object.values(pack?.entries ?? {})
        .flat()
        .map(entry => [entry.label, entry.path])
    );
    for (const token of canvas.tokens?.placeables ?? []) {
      for (const item of token.actor?.items ?? []) {
        const path = byLabel.get(item.name);
        if (path) paths.add(path);
      }
    }
  } catch {
    /* the base assets are enough */
  }
  globalThis.Sequencer?.Preloader?.preloadForClients([...paths], false);
}

/** The loops that are already on the map (a client joining, a scene change, a settings change). */
function refreshPersistent() {
  endAuraRings();
  for (const id of [...areaLoops.keys()]) {
    const region = canvas?.scene?.regions?.get(id);
    if (region) endAreaLoop(region);
    else areaLoops.delete(id);
  }
  for (const region of canvas?.scene?.regions ?? []) playAreaLoop(region);
  syncAuraRings();
  syncEffectLoops();
}

export function setupSequencerEffects() {
  loadItemSounds();
  loadSse();
  Hooks.on('canvasReady', loadItemSounds);
  Hooks.on('sdm.hazard', onHazard);
  Hooks.on('sdm.damageApplied', onDamage);
  Hooks.on('sdm.deploy', onDeploy);
  Hooks.on('sdm.recall', onRecall);
  Hooks.on('sdm.lightLeft', onLightLeft);
  Hooks.on('sdm.lightPickedUp', onLightPickedUp);
  Hooks.on('sdm.auraEnter', onAuraEnter);
  Hooks.on('sdm.splash', onSplash);
  Hooks.on('sdm.areaPlaced', onAreaPlaced);
  Hooks.on('sdm.noosphereEnter', payload => onNoosphere(payload, 'enter'));
  Hooks.on('sdm.noosphereLeave', payload => onNoosphere(payload, 'leave'));
  Hooks.on('sdm.formTake', payload => onForm(payload, true));
  Hooks.on('sdm.formEnd', payload => onForm(payload, false));
  Hooks.on('sdm.summon', onSummon);
  Hooks.on('sdm.dismiss', onDismiss);
  Hooks.on('sdm.attack', onAttackSound);
  Hooks.on('sdm.power', onPowerSound);
  Hooks.on('sdm.use', onUseSound);

  // Lingering areas: every client plays its own loop (each one's "Lasting effects")
  Hooks.on('createRegion', region => playAreaLoop(region));
  Hooks.on('deleteRegion', region => endAreaLoop(region));
  Hooks.on('updateRegion', (region, changes) => {
    // Repositioned or moved with its user: the size follows
    if (!areaLoops.has(region.id) || !(changes?.shapes || changes?.attachment || changes?.bounds))
      return;
    endAreaLoop(region);
    playAreaLoop(region);
  });

  // Aura rings and lasting effect loops: on, changed or gone
  Hooks.on('createActiveEffect', (effect, data, userId) => {
    updateAuraRings(effect, true);
    updateEffectLoops(effect, true);
    onEffectCreated(effect, data, userId);
  });
  Hooks.on('updateActiveEffect', (effect, changes) => {
    if (touches(changes, AURA_PATHS)) updateAuraRings(effect, true);
    if (touches(changes, LOOP_PATHS)) updateEffectLoops(effect, true);
  });
  Hooks.on('deleteActiveEffect', effect => {
    updateAuraRings(effect, false);
    updateEffectLoops(effect, false);
  });
  Hooks.on('canvasReady', () => {
    refreshPersistent();
    preloadVisualAssets();
  });
  Hooks.on('sdm.visualsChanged', refreshPersistent);
  if (canvas?.ready) {
    refreshPersistent();
    preloadVisualAssets();
  }
}
