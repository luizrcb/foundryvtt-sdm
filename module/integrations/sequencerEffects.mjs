import { isAura, isAuraCopy, auraDistance } from '../helpers/auras.mjs';
import { declaredDamageType } from '../helpers/damage.mjs';
import {
  damageSounds,
  damageTheme,
  effectAsset,
  guessVisualTheme,
  itemKind,
  itemSoundValue,
  itemVisualTheme,
  MOMENT_ASSETS,
  themeAssets,
  THEME_ASSETS,
  WEAPON_ASSETS,
  WEAR_MOMENTS,
  weaponAnimationScale,
  weaponAttackKind,
  weaponDamageType,
  weaponEnergy
} from '../helpers/visualThemes.mjs';
import {
  damageSound,
  matchedSoundRule,
  momentSound,
  rangeBand,
  soundRuleOverride,
  themeCast,
  themeImpact,
  weaponSoundFor
} from '../helpers/soundRules.mjs';
import { tokenFor } from '../helpers/zones.mjs';
import {
  effectIntensity,
  lastingEffectsOn,
  loadPresetPack,
  noteVisualError,
  automatedAnimationsActive,
  visualsOn
} from './visualEffects.mjs';
import { UnarmedDamageItem } from '../helpers/itemUtils.mjs';
import { ssePath } from './sse.mjs';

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

/**
 * The item's own sound for a moment (empty: the rules decide). The two older fields keep their
 * meaning: the Sound is the attack/use (and area) cue, the Damage sound the hit.
 */
export function itemMomentSound(item, moment, name = '') {
  if (!item) return '';
  const specific = itemSoundValue(item, moment);
  if (specific) return specific;
  if (moment === 'damage') return itemSoundValue(item, 'damage', 'visualSoundDamage');
  if (['attack', 'use', 'area', 'ambient'].includes(moment)) return itemSound(item, name);
  return '';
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

/** The preset pack's sound for an item name (empty when the pack has none). */
export function presetItemSound(name = '') {
  return `${itemSounds.get(name) ?? ''}`.trim();
}

function intensity() {
  return effectIntensity();
}

/** What a sound rule matches on: who attacks, with what, how far, and what it hurts. */
function soundContext({ item = null, token = null, target = null, attack = '', hint = '' } = {}) {
  const actor = item?.actor ?? token?.actor ?? null;
  return {
    actor: actor?.type ?? '',
    tags: [...(actor?.system?.tags ?? [])].map(String),
    attack,
    weaponPresent: !!item,
    weaponKind: item ? itemKind(item) : '',
    weaponFeatures: [...(item?.system?.features ?? [])].map(String),
    itemType: item?.type ?? '',
    gearType: item?.system?.type ?? '',
    // An itemless attack has no damage type of its own: the actor's sheet says what it deals
    damageType: declaredDamageType(item) || `${hint ?? ''}`.trim(),
    range: rangeBand({ item, source: token, target })
  };
}

/**
 * Sounds only need Sequencer and the setting: what plays is decided by the sound rules (PSFX, SSE,
 * a file, or nothing at all), so no library is required.
 */
function soundOn() {
  return visualsOn();
}

/** A sound that exists in the installed PSFX: the requested one, else the first fallback. */
function resolveSound(file, fallbacks = []) {
  const db = globalThis.Sequencer?.Database;
  for (const candidate of [file, ...fallbacks]) {
    if (!candidate) continue;
    try {
      // An exact SSE id (`sse.misc.teleport.02`) becomes its file path.
      const sseFile = ssePath(candidate);
      if (sseFile) return sseFile;
      // A literal audio file is already playable even though it is not a database entry.
      if (/\.(?:ogg|mp3|wav|flac|m4a|aif|aiff)$/i.test(candidate)) return candidate;
      if (!db?.entryExists || db.entryExists(candidate)) return candidate;
    } catch {
      /* try the next one */
    }
  }
  return '';
}

/**
 * The animations test's cue: the tested item's own sound (presets/wtf-sounds.json) when the pack has
 * one, else the selected library's blunt impact (melee) or gunshot; at the token, like every sound.
 */
export function playTestSound(name = '', token = null, menu = 'melee') {
  const ranged = menu !== 'melee';
  const sound = itemSounds.get(name) || (ranged ? weaponSoundFor('gun', true) : damageSound('blunt'));
  const fallbacks = ranged
    ? ['psfx.casting.generic.001', 'psfx.casting.on-token.001']
    : ['psfx.impacts.bludgeoning.v1', 'psfx.impacts.slashing.v1', 'psfx.casting.generic.001'];
  // A test in the Referee's window: only this client hears it
  return playSound(sound, { token, fallbacks, local: true });
}

/**
 * A sound at a token / point, played through Sequencer (its own per-player volume and sound switch).
 * `local`: only this client hears it (personal sheet/inventory cues); default broadcasts to the table.
 */
function playSound(
  file,
  { token = null, point = null, fallbacks = [], local = false, volume = 0.6 } = {}
) {
  if (!soundOn()) return null;
  const sound = resolveSound(file, fallbacks);
  if (!sound) return null;
  const at = point ?? pointOf(token);
  try {
    const sequence = new Sequence({ moduleName: 'sdm' });
    // Global: Foundry v14 audio at a location is positional (heard from the listener token), so a
    // cue for the table would vanish for a client with no token selected. Without a place (a rest
    // on the sheet, a caravan with no token), it plays for everyone with no origin.
    const layer = sequence.sound().file(sound).globalSound().volume(volume);
    if (at) layer.atLocation(at);
    return sequence.play({ local });
  } catch (error) {
    noteVisualError(error, `sound ${sound}`);
    return null;
  }
}

export function themeOfItem(item, kind = '', hint = '') {
  return itemVisualTheme(item, { kind, hint }) || 'physical';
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

/**
 * How many token widths a melee swing covers before the weapon's own factor. Automated Animations'
 * melee sequence sizes a swing at five grid units, so the fallback here does the same: a custom item
 * (no preset) looks like the ones the pack animates.
 */
const WEAPON_SWING_FRAME = 5;

/** One shot at a token or a point, optionally travelling from another token. */
function oneShot(
  path,
  {
    token = null,
    point = null,
    from = null,
    tint = '',
    size = null,
    scale = 1.15,
    below = false,
    sound = '',
    soundFallbacks = []
  } = {}
) {
  if (!visualsOn() || !canvas?.ready || !path || intensity() === 'off') return null;
  const at = point ?? pointOf(token);
  if (!at) return null;
  const start = from ? pointOf(from) : null;
  try {
    const sequence = new Sequence({ moduleName: 'sdm' });
    const effect = start
      ? sequence.effect().file(path).atLocation(start).stretchTo(at)
      : sequence.effect().file(path).atLocation(at);
    if (tint) effect.tint(tint);
    if (size) effect.size(size);
    // A stretched effect already sizes itself between the two points: scaling it to a token too
    // makes Sequencer throw ("stretch towards an object, while scaling to fit another")
    else if (token && !start) effect.scaleToObject(scale);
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
  const context = { ...itemMomentContext(item, 'ambient'), theme };
  const sound = itemMomentSound(item, 'ambient') || momentSound('ambient', context) || themeCast(theme, context);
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

/** The actor and tags of a token, for a moment's rule conditions. */
function tokenContext(token) {
  return {
    actor: token?.actor?.type ?? '',
    tags: [...(token?.actor?.system?.tags ?? [])].map(String)
  };
}

/** A moment's context: its moment, and the actor and tags of the token it happened to. */
function momentContext(token, moment) {
  return { ...tokenContext(token), moment };
}

/** A moment's context when it happened on an actor (a rest, a level up, a caravan supply). */
function actorMomentContext(actor, moment) {
  return {
    actor: actor?.type ?? '',
    tags: [...(actor?.system?.tags ?? [])].map(String),
    moment
  };
}

/** An item's context for its own moments (recharge, wear, an aura it gave). */
function itemMomentContext(item, moment) {
  const token = sceneToken(item?.actor ?? null);
  return {
    ...tokenContext(token),
    moment,
    itemType: item?.type ?? '',
    gearType: item?.system?.type ?? '',
    weaponKind: item && isWeaponItem(item) ? itemKind(item) : '',
    weaponFeatures: [...(item?.system?.features ?? [])].map(String),
    damageType: declaredDamageType(item) || '',
    theme: item ? itemVisualTheme(item) : ''
  };
}

/**
 * A Use's context: what it does (heals, harms, applies a status or an effect, removes a condition)
 * and the conditions it names, so a rule can tell a potion from a poison.
 */
function useMomentContext(item, token) {
  const use = item?.system?.use ?? {};
  const actions = use.actions ?? {};
  const filled = value => !!`${value ?? ''}`.trim();
  const status = `${actions.status ?? ''}`.trim();
  const removes = (use.cures ?? []).map(String);
  if (status && `${actions.status_mode ?? 'apply'}` === 'remove') removes.push(status);
  const applies = status && `${actions.status_mode ?? 'apply'}` !== 'remove' ? [status] : [];
  const does = [];
  if (filled(use.life) || filled(use.ability) || filled(use.temp_life)) does.push('heal');
  if (filled(use.harm)) does.push('harm');
  if (applies.length) does.push('status');
  if (removes.length) does.push('cure');
  if (filled(actions.effect) || (actions.effects ?? []).length) does.push('effect');
  return {
    ...momentContext(token, 'use'),
    itemType: item?.type ?? '',
    gearType: item?.system?.type ?? '',
    damageType: `${use.harm_type ?? ''}`.trim(),
    use: does,
    statuses: [...new Set([...applies, ...removes])]
  };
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
  const item = effectItem(effect);
  // Several effects applied by one action (a power with auras, say) make one cue
  if (!cueOnce(auraCues, `aura|${actor.uuid}|${item?.uuid ?? ''}`)) return;
  const theme = auraTheme(effect);
  const context = { ...momentContext(token, 'aura'), theme };
  const sound =
    itemMomentSound(item, 'aura') ||
    effectAsset(effect.name)?.sound ||
    momentSound('aura', context) ||
    themeCast(theme, context);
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
  const context = { ...momentContext(token, 'hazard'), damageType, theme };
  oneShot(themeAssets(theme).impact, {
    token,
    sound: momentSound('hazard', context) || themeImpact(theme, context),
    soundFallbacks: ['psfx.impacts.bludgeoning.v1', 'psfx.impacts.slashing.v1']
  });
}

/**
 * The sound and look of a hit: the item's own Damage sound (its Sound on anything else), else the
 * damage type's own hit (types that share a theme sound apart), else its theme's. Healing with no
 * source keeps the generic heal.
 */
function damageCue({
  token = null,
  actor = null,
  healing = false,
  source = '',
  sourceTheme = '',
  sourceSound = '',
  sourceDamageSound = '',
  sourceDamageType = '',
  sourceKind = '',
  sourceFeatures = []
} = {}) {
  // The item's own theme (its sheet's field) decides, then the damage type it declares, even over a
  // name that says nothing; guessed otherwise
  const theme =
    sourceTheme ||
    guessVisualTheme(source ?? '', '', [], { hint: sourceDamageType, fallback: 'physical' });
  const ownSound = healing ? sourceSound : sourceDamageSound || sourceSound;
  const known = !!(source || sourceTheme || sourceSound || (!healing && sourceDamageSound));
  const typed = !healing && !sourceTheme ? damageSounds(sourceDamageType) : [];
  const who = actor ?? token?.actor ?? null;
  const context = {
    actor: who?.type ?? '',
    tags: [...(who?.system?.tags ?? [])].map(String),
    // Healing is its own moment: a rule for damage taken never colors a cure
    moment: healing ? 'heal' : 'damage',
    damageType: sourceDamageType,
    weaponKind: `${sourceKind ?? ''}`.trim(),
    weaponFeatures: [...(sourceFeatures ?? [])].map(String)
  };
  const sound =
    ownSound ||
    damageSound(sourceDamageType, context) ||
    typed[0] ||
    (healing && !known ? momentSound('heal', context) : themeImpact(theme, context));
  const soundFallbacks = healing
    ? ['psfx.casting.generic.001', 'psfx.casting.on-token.001']
    : [...typed.slice(1), themeImpact(theme, context), 'psfx.impacts.bludgeoning.v1', 'psfx.impacts.slashing.v1'];
  return { theme, typed, context, sound, soundFallbacks };
}

/** A damage roll's hit sound: its own Damage sound (or Sound), else its damage type's default. */
function onDamageRoll({
  token = null,
  actor = null,
  source = '',
  sourceTheme = '',
  sourceSound = '',
  sourceDamageSound = '',
  sourceDamageType = '',
  sourceKind = '',
  sourceFeatures = [],
  message = null,
  area = false
} = {}) {
  if (area || !soundOn() || intensity() === 'off') return;
  if (message && !soundOnce(message, 'damage')) return;
  const { sound, soundFallbacks } = damageCue({
    token,
    actor,
    source,
    sourceTheme,
    sourceSound,
    sourceDamageSound,
    sourceDamageType,
    sourceKind,
    sourceFeatures
  });
  playSound(sound, { token, fallbacks: soundFallbacks });
}

function onDamage({
  token,
  amount = 0,
  healing = false,
  source = '',
  sourceTheme = '',
  sourceSound = '',
  sourceDamageSound = '',
  sourceDamageType = '',
  sourceKind = '',
  sourceFeatures = [],
  quiet = false
} = {}) {
  if (intensity() === 'off' || !(amount > 0)) return;
  const theme =
    sourceTheme ||
    guessVisualTheme(source ?? '', '', [], { hint: sourceDamageType, fallback: 'physical' });
  // The action that caused it (an attack, a use, an area, a rest, a damage roll) already played its
  // cue: the impact keeps its visual, not a second sound
  if (quiet) {
    if (intensity() !== 'full') return;
    oneShot(healing ? themeAssets('healing').cast : themeAssets(theme).impact, { token });
    return;
  }
  const { sound, soundFallbacks } = damageCue({
    token,
    healing,
    source,
    sourceTheme,
    sourceSound,
    sourceDamageSound,
    sourceDamageType,
    sourceKind,
    sourceFeatures
  });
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
    itemMomentSound(item, 'deploy') ||
    (item?.type === 'mount'
      ? momentSound('deployRide', momentContext(token, 'deploy'))
      : item?.type === 'vehicle'
        ? momentSound('deployVehicle', momentContext(token, 'deploy'))
        : momentSound('deploy', momentContext(token, 'deploy')));
  oneShot(MOMENT_ASSETS.deploy, {
    token,
    sound,
    soundFallbacks: ['psfx.casting.generic.001']
  });
}

function onRecall({ item, token } = {}) {
  const sound =
    itemMomentSound(item, 'recall') ||
    (item?.type === 'mount'
      ? momentSound('recallRide', momentContext(token, 'recall'))
      : item?.type === 'vehicle'
        ? momentSound('recallVehicle', momentContext(token, 'recall'))
        : momentSound('recall', momentContext(token, 'recall')));
  oneShot(MOMENT_ASSETS.recall, {
    token,
    sound,
    soundFallbacks: ['psfx.casting.generic.001']
  });
}

/**
 * A light cue for turning on/off: its own field or row first, then the older Light field/row. Only
 * what the Referee set: a light that was never given a sound stays silent (no library default).
 */
function lightMomentSound(item, key, token) {
  const context = momentContext(token, key);
  return (
    itemMomentSound(item, key) ||
    matchedSoundRule({ ...context, moment: key })?.sound ||
    soundRuleOverride(`moment.${key}`) ||
    itemMomentSound(item, 'light') ||
    matchedSoundRule({ ...context, moment: 'light' })?.sound ||
    soundRuleOverride('moment.light')
  );
}

/** Play a light on/off cue (the visual is the same for both). */
function playLight(item, key, token, point = null) {
  const sound = lightMomentSound(item, key, token);
  if (!sound) return;
  oneShot(MOMENT_ASSETS.light, { token, point, sound });
}

function onLightLeft({ token, light = null, item = null } = {}) {
  const sound = lightMomentSound(item, 'lightOff', token) || momentSound('light', momentContext(token, 'light'));
  if (!sound) return;
  oneShot(MOMENT_ASSETS.light, {
    token,
    point: light?.x != null ? { x: light.x, y: light.y } : null,
    sound
  });
}

function onLightPickedUp({ token, light = null, item = null } = {}) {
  const sound = lightMomentSound(item, 'lightOn', token) || momentSound('light', momentContext(token, 'light'));
  if (!sound) return;
  oneShot(MOMENT_ASSETS.light, {
    token,
    point: light?.x != null ? { x: light.x, y: light.y } : null,
    sound
  });
}

/** The light was lit: its on cue (or the older Light sound), if the Referee gave one. */
function onLightOn({ item = null, actor = null } = {}) {
  if (!soundOn() || intensity() === 'off') return;
  playLight(item, 'lightOn', sceneToken(actor ?? item?.actor ?? null));
}

/** The light went out: its off cue (or the older Light sound), if the Referee gave one. */
function onLightOff({ item = null, actor = null } = {}) {
  if (!soundOn() || intensity() === 'off') return;
  playLight(item, 'lightOff', sceneToken(actor ?? item?.actor ?? null));
}

function onAuraEnter({ token, effect, source = '' } = {}) {
  if (intensity() === 'off') return;
  const theme = guessVisualTheme(source || effect?.name || '', '', [], {
    hint: declaredDamageType(effectItem(effect)),
    fallback: 'psychic'
  });
  const path = themeAssets(theme).burst;
  const item = effectItem(effect);
  const sound =
    itemMomentSound(item, 'auraEnter') || momentSound('sparkle', momentContext(token, 'aura'));
  // One cue per token/action, not one per aura effect it received
  const once = cueOnce(auraCues, `enter|${token?.document?.uuid ?? token?.id ?? ''}|${item?.uuid ?? ''}`);
  oneShot(path, {
    token,
    tint: tintFor(path, theme),
    sound: once ? sound : ''
  });
}

/** Entering or leaving the Noosphere: a mental shimmer. */
function onNoosphere({ tokens = [] } = {}, direction = 'enter') {
  const token = tokens[0];
  if (!token || !soundOn() || intensity() === 'off') return;
  playSound(direction === 'leave' ? momentSound('noosphereLeave', momentContext(token, 'noosphere')) : momentSound('noosphereEnter', momentContext(token, 'noosphere')), {
    token,
    fallbacks: ['psfx.casting.generic.001']
  });
}

/** Taking or leaving a form: a shapeshifting cast at the token. */
function onForm({ tokens = [], item = null } = {}, take = true) {
  const token = tokens[0];
  if (!token || !soundOn() || intensity() === 'off') return;
  const context = { ...momentContext(token, 'form'), form: take ? 'take' : 'end' };
  playSound(take ? itemMomentSound(item, 'formTake') || momentSound('formTake', context) : itemMomentSound(item, 'formEnd') || momentSound('formEnd', context), {
    token,
    fallbacks: ['psfx.casting.generic.001']
  });
}

/** A creature summoned or raised: a cast / necrotic impact at the new token. */
function onSummon({ tokens = [], raised = false, item = null } = {}) {
  const token = tokens[0];
  if (!token || !soundOn() || intensity() === 'off') return;
  playSound(
    itemMomentSound(item, 'summon') ||
      (raised ? momentSound('raise', momentContext(token, 'summon')) : momentSound('summon', momentContext(token, 'summon'))),
    {
      token,
      fallbacks: ['psfx.casting.generic.001']
    }
  );
}

/** A summon dismissed (or a raised body laid down): a teleport / necrotic sound at the token. */
function onDismiss({ tokens = [], raised = false, item = null } = {}) {
  const token = tokens[0];
  if (!token || !soundOn() || intensity() === 'off') return;
  playSound(itemMomentSound(item, 'dismiss') || (raised ? momentSound('dismissRaised', momentContext(token, 'dismiss')) : momentSound('dismiss', momentContext(token, 'dismiss'))), {
    token,
    fallbacks: ['psfx.casting.generic.001']
  });
}

/** An item's condition changed: recharge, repair, break, notch, running low, out. */
function onItemWear({ item = null, wear = '' } = {}) {
  const key = WEAR_MOMENTS[wear];
  if (!item || !key || !soundOn() || intensity() === 'off') return;
  const sound = itemMomentSound(item, key) || momentSound(key, itemMomentContext(item, key));
  if (!sound) return;
  if (key === 'recharge') markActionCue('recharge', item.actor ?? null);
  playSound(sound, { token: sceneToken(item.actor ?? null), local: true });
}

/** The item was readied (equipped): its own cue, when it has one. */
function onEquip({ item = null, actor = null } = {}) {
  if (!item || !soundOn() || intensity() === 'off') return;
  const sound = itemMomentSound(item, 'equip') || momentSound('equip', itemMomentContext(item, 'equip'));
  if (!sound) return;
  playSound(sound, { token: sceneToken(actor ?? item.actor ?? null), local: true });
}

/** A week of rest: the actor's own cue, when a rule gives one. */
function onRest({ actor = null } = {}) {
  if (!actor || !soundOn() || intensity() === 'off') return;
  const sound = momentSound('rest', actorMomentContext(actor, 'rest'));
  if (!sound) return;
  playSound(sound, { token: sceneToken(actor), local: true });
}

/** A level gained (an upgrade is pending): the actor's own cue, when a rule gives one. */
function onLevelUp({ actor = null } = {}) {
  if (!actor || !soundOn() || intensity() === 'off') return;
  const sound = momentSound('levelUp', actorMomentContext(actor, 'levelUp'));
  if (!sound) return;
  playSound(sound, { token: sceneToken(actor), local: true });
}

/** An upgrade applied (a trait, an ability or a hallmark's): its moment's cue, when a rule gives one. */
function onUpgrade({ actor = null, item = null } = {}) {
  if (!soundOn() || intensity() === 'off') return;
  const owner = actor ?? item?.actor ?? null;
  const context = item
    ? { ...itemMomentContext(item, 'upgrade'), actor: actor?.type ?? item?.actor?.type ?? '' }
    : actorMomentContext(owner, 'upgrade');
  const sound = momentSound('upgrade', context);
  if (!sound) return;
  playSound(sound, { token: sceneToken(owner), local: true });
}

/** A caravan's supplies consumed: the actor's own cue, when a rule gives one. */
function onConsumeSupply({ actor = null } = {}) {
  if (!actor || !soundOn() || intensity() === 'off') return;
  const sound = momentSound('consumeSupply', actorMomentContext(actor, 'consumeSupply'));
  if (!sound) return;
  playSound(sound, { token: sceneToken(actor), local: true });
}

/** A gear weapon: it has a look of its own (a blade, a claw, a gun), unlike a power or a consumable. */
function isWeaponItem(item) {
  if (!item) return false;
  const features = item.system?.features;
  const has = feature => (features?.has ? features.has(feature) : [...(features ?? [])].includes(feature));
  return item.system?.type === 'weapon' || has('weapon');
}

/** A weapon kind's animation: its own, else the generic swing or shot. */
function weaponAssetFor(kind, ranged) {
  const table = WEAPON_ASSETS[ranged ? 'ranged' : 'melee'];
  return table[kind] ?? table[ranged ? 'generic' : 'slash'] ?? '';
}

/** An actor's token on the viewed scene. */
function sceneToken(actor) {
  return (
    actor
      ?.getActiveTokens?.(false, false)
      ?.find(placeable => placeable.document?.parent === canvas?.scene) ?? null
  );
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
  const source = sceneToken(actor);
  if (!source) return false;
  // A weapon plays what it is on the target: an energy weapon's beam, a blade's swing, a gun's shot.
  // A ranged weapon with a look of its own (a flamethrower) keeps its theme, like a power or a consumable
  const weapon = isWeaponItem(item);
  const ranged = weapon && (rangedWeapon(item) || ['gun', 'laser', 'arrow'].includes(itemKind(item)));
  const energy = weapon ? weaponEnergy(item) : '';
  const typed = weapon && ranged && !energy ? damageTheme(weaponDamageType(item)) : '';
  const kind = weapon && !typed ? weaponAttackKind(item, ranged) : '';
  const swing = kind ? weaponAssetFor(kind, ranged) : '';
  if (swing) {
    const target = sceneToken(targets.find(Boolean));
    if (ranged && target && target !== source) oneShot(swing, { token: target, from: source });
    // A swing covers more than the token: the weapon's own size (a greataxe reaches further than a dagger)
    else
      oneShot(swing, {
        token: target ?? source,
        scale: WEAPON_SWING_FRAME * weaponAnimationScale(kind, item?.system?.features)
      });
    return true;
  }
  oneShot(themeAssets(theme).cast, { token: source });
  for (const target of targets) {
    const token = sceneToken(target);
    if (token) oneShot(themeAssets(theme).impact, { token });
  }
  return true;
}

// An asset built to cross the space between two tokens: JB2A's range versions (`.30ft`, `.60ft`…) and
// its projectiles. A swing, a cast or an impact asset keeps playing on the token it lands on.
const TRAVELLING_ASSET =
  /(?:^|[^a-z0-9])(?:lasershot|beam|bolt|bullet|arrow|missile|projectile|ray|disintegrate|magic[_\s]?missile|eldritch[_\s]?blast|energy[_\s]?strands|shield[_\s]?attack|throwable|thrown|javelin|dart)(?:[^a-z0-9]|$)|\d{1,3}\s*ft/i;

/** An item's own Animation path (its sheet): what plays instead of AA's preset and of the theme. */
export function playItemAnimation(path = '', { item = null, actor = null, targets = [], region = null } = {}) {
  const file = `${path ?? ''}`.trim();
  if (!file || !visualsOn() || intensity() === 'off') return false;
  if (region) {
    const size = sizeOfRegion(region);
    if (!size) return false;
    try {
      new Sequence({ moduleName: 'sdm' })
        .effect()
        .file(file)
        .atLocation(region)
        .size(size)
        .mask(region)
        .belowTokens(true)
        .play();
      return true;
    } catch (error) {
      noteVisualError(error, `item animation ${file}`);
      return false;
    }
  }
  const source = sceneToken(actor);
  if (!source) return false;
  const target = sceneToken(targets.find(Boolean)) ?? source;
  // A weapon's own animation (its sheet) covers the same ground as its swing would
  const weapon = isWeaponItem(item);
  const ranged = weapon && (rangedWeapon(item) || ['gun', 'laser', 'arrow'].includes(itemKind(item)));
  // A range asset (a laser, an arrow, a bolt) crosses from the caster to the target; a swing, a cast
  // or an impact plays where it lands
  oneShot(
    file,
    target !== source && TRAVELLING_ASSET.test(file)
      ? { token: target, from: source }
      : {
          token: target,
          ...(weapon && !ranged
            ? { scale: WEAPON_SWING_FRAME * weaponAnimationScale(itemKind(item), item?.system?.features) }
            : {})
        }
  );
  return true;
}

/** Splash: a burst on each token the weapon reached, after the attack's own animation. */
function onSplash({ item, hits = [] } = {}) {
  if (intensity() === 'off') return;
  const theme = themeOfItem(item);
  // One cue for the whole splash, not one per token it reached
  const sound = itemMomentSound(item, 'splash') || momentSound('splash');
  let withSound = !!sound;
  for (const actor of hits) {
    const played = oneShot(themeAssets(theme).burst, {
      token: actor
        ?.getActiveTokens?.(false, false)
        ?.find(t => t.document?.parent === canvas?.scene),
      sound: withSound ? sound : ''
    });
    if (played) withSound = false;
  }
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
  const context = { ...momentContext(inside ?? token, 'area'), theme };
  playSound(itemMomentSound(item, 'area') || momentSound('area', context) || themeImpact(theme, context), {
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

// The last cue a specific moment played for an actor (a recharge, say), so the action's generic cue
// can stay quiet instead of layering on top of it.
const actionCues = new Map();
function markActionCue(kind, actor) {
  if (!actor?.uuid) return;
  actionCues.set(`${kind}|${actor.uuid}`, Date.now());
}
function actionCueRecent(kind, actor, window = 1500) {
  if (!actor?.uuid) return false;
  const key = `${kind}|${actor.uuid}`;
  const at = actionCues.get(key);
  for (const [entry, time] of actionCues) if (Date.now() - time > 60_000) actionCues.delete(entry);
  return !!at && Date.now() - at < window;
}

// Aura cues from one action (several effects applied together) play once
const auraCues = new Map();
function cueOnce(map, key, window = 600) {
  const now = Date.now();
  const at = map.get(key);
  for (const [entry, time] of map) if (now - time > 60_000) map.delete(entry);
  if (at && now - at < window) return false;
  map.set(key, now);
  return true;
}

/** An attack: the weapon's swing or shot; a power's cast (once, also for an attack made with a power). */
function onAttackSound({ item, power = '', token, message, attack = '', targets = [], region = null, areaId = '' } = {}) {
  if (!soundOn() || intensity() === 'off') return;
  // An area attack's own cue plays when the area is placed (one cue per action)
  if (region || areaId) return;
  if (!soundOnce(message, 'cast')) return;
  const ownSound = itemMomentSound(item, 'attack', power);
  if (ownSound) {
    playSound(ownSound, { token, fallbacks: ['psfx.casting.generic.001'] });
    return;
  }
  const generic = !item || isUnarmedItem(item);
  // An itemless attack knows no damage type of its own: the actor's sheet says what it deals
  const context = soundContext({
    item,
    token,
    target: tokenFor(targets?.[0]),
    attack,
    hint: generic ? `${token?.actor?.system?.damage_type ?? ''}` : ''
  });
  // A fixed row (or a rule) for attacks in general, before the weapon's / power's own cue
  const attackMoment = momentSound('attack', { ...context, moment: 'attack' });
  if (attackMoment) return playSound(attackMoment, { token });
  if (generic) {
    const type = `${attack || 'melee'}`.toLowerCase();
    const ranged = context.range ? context.range !== 'close' : type !== 'melee';
    // Oldtech is Long Ago machinery and fantascience its stranger cousin: energy, never gunfire
    const shot =
      type === 'oldtech'
        ? 'oldtech'
        : type === 'fantascience' || type === 'magitech'
          ? 'laser'
          : 'arrow';
    // An older PSFX without the oldtech crackle: energy strands, else the hum
    playSound(weaponSoundFor(ranged ? shot : 'slash', ranged, context), { token, fallbacks: ['psfx.ranged-magic.generic.energy-strands.001.30ft', 'psfx.casting.sound.001'] });
    return;
  }
  if (power || item.system?.type === 'power') {
    const theme = themeOfItem(item, power ? 'power' : '');
    const castContext = { ...context, moment: 'cast', theme };
    return playSound(momentSound('cast', castContext) || themeCast(theme, castContext), { token });
  }
  const kindOfWeapon = itemKind(item);
  // A gun or a bow shoots even at close range
  const ranged = rangedWeapon(item) || ['gun', 'laser', 'arrow'].includes(kindOfWeapon);
  // An energy weapon (a beam, a blade of light, oldtech machinery) hums, it doesn't bang
  const energy = weaponEnergy(item);
  const sound = weaponSoundFor(weaponAttackKind(item, ranged), ranged, context);
  if (energy) {
    playSound(sound, { token, fallbacks: ['psfx.ranged-magic.generic.energy-strands.001.30ft', 'psfx.casting.sound.001'] });
    return;
  }
  playSound(sound, { token });
}

/** A power cast: its theme's cast sound (the attack's own hook already did it for an attack with a power). */
function onPowerSound({ item, power = '', token, message, region = null, areaId = '' } = {}) {
  if (!item || !soundOn() || intensity() === 'off') return;
  // An area power's own cue plays when the area is placed (one cue per action)
  if (region || areaId) return;
  if (!soundOnce(message, 'cast')) return;
  const theme = themeOfItem(item, item.system?.powers?.length ? 'album' : 'power');
  const context = { ...momentContext(token, 'cast'), theme };
  playSound(
    itemMomentSound(item, 'attack', power) || momentSound('cast', context) || themeCast(theme, context),
    { token, fallbacks: ['psfx.casting.generic.001'] }
  );
}

/** A consumable used: a healing shimmer or the theme's impact (an area's burst sounds once on placement). */
function onUseSound({ item, token, region = null, areaId = '' } = {}) {
  if (!item || region || areaId || !soundOn() || intensity() === 'off') return;
  // A recharge (a replenisher, a wear action) already made its own cue: the Use stays quiet
  if (actionCueRecent('recharge', item.actor ?? null)) return;
  const theme = themeOfItem(item);
  // What its Harm damage is (the Damage type field): that type's hit comes first, whatever the Use is
  const context = useMomentContext(item, token);
  const heals = context.use.includes('heal');
  const harmType = `${context.damageType ?? ''}`;
  const typed = harmType ? damageSounds(harmType) : [];
  const base = heals ? momentSound('heal', context) : themeImpact(theme, context);
  playSound(itemMomentSound(item, 'use') || momentSound('use', context) || damageSound(harmType, context) || typed[0] || base, {
    token,
    fallbacks: heals
      ? [...typed.slice(1), base, 'psfx.casting.generic.001']
      : [...typed.slice(1), themeImpact(theme, context), 'psfx.impacts.bludgeoning.v1', 'psfx.impacts.slashing.v1']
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
  Hooks.on('canvasReady', loadItemSounds);
  Hooks.on('sdm.hazard', onHazard);
  Hooks.on('sdm.damageRoll', onDamageRoll);
  Hooks.on('sdm.damageApplied', onDamage);
  Hooks.on('sdm.deploy', onDeploy);
  Hooks.on('sdm.recall', onRecall);
  Hooks.on('sdm.lightLeft', onLightLeft);
  Hooks.on('sdm.lightPickedUp', onLightPickedUp);
  Hooks.on('sdm.lightOn', onLightOn);
  Hooks.on('sdm.lightOff', onLightOff);
  Hooks.on('sdm.auraEnter', onAuraEnter);
  Hooks.on('sdm.splash', onSplash);
  Hooks.on('sdm.areaPlaced', onAreaPlaced);
  Hooks.on('sdm.noosphereEnter', payload => onNoosphere(payload, 'enter'));
  Hooks.on('sdm.noosphereLeave', payload => onNoosphere(payload, 'leave'));
  Hooks.on('sdm.formTake', payload => onForm(payload, true));
  Hooks.on('sdm.formEnd', payload => onForm(payload, false));
  Hooks.on('sdm.summon', onSummon);
  Hooks.on('sdm.dismiss', onDismiss);
  Hooks.on('sdm.itemWear', onItemWear);
  Hooks.on('sdm.equip', onEquip);
  Hooks.on('sdm.rest', onRest);
  Hooks.on('sdm.levelUp', onLevelUp);
  Hooks.on('sdm.upgrade', onUpgrade);
  Hooks.on('sdm.consumeSupply', onConsumeSupply);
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
