import { isAura, isAuraCopy, auraDistance } from '../helpers/auras.mjs';
import { guessVisualTheme, MOMENT_ASSETS, themeAssets } from '../helpers/visualThemes.mjs';
import { effectIntensity, lastingEffectsOn, visualsOn } from './visualEffects.mjs';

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

function intensity() {
  return effectIntensity();
}

function themeOfItem(item, kind = '') {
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
function oneShot(path, { token = null, point = null, tint = '', size = null, below = false } = {}) {
  if (!visualsOn() || !path || intensity() === 'off') return null;
  const at = point ?? pointOf(token);
  if (!at) return null;
  try {
    const sequence = new Sequence({ moduleName: 'sdm' });
    const effect = sequence.effect().file(path).atLocation(at);
    if (tint) effect.tint(tint);
    if (size) effect.size(size);
    else if (token) effect.scaleToObject(1.15);
    if (below) effect.belowTokens(true);
    return effect.play();
  } catch (error) {
    console.warn(`SDM | The effect ${path} could not play`, error);
    return null;
  }
}

/** A loop attached to a region or a token (lasting effects). */
function looping(path, { region = null, token = null, tint = '', name = '', size = null } = {}) {
  if (!path || !lastingEffectsOn()) return null;
  try {
    const sequence = new Sequence({ moduleName: 'sdm' }).local();
    const effect = sequence
      .effect()
      .file(path)
      .name(name || path)
      .opacity(0.8)
      .belowTokens(true);
    if (region) {
      const regionSize = size ?? sizeOfRegion(region);
      effect.attachTo(region, { bindElevation: false });
      if (regionSize) effect.size(regionSize);
    } else if (token) {
      effect.attachTo(token, { bindElevation: false, bindRotation: false });
      if (size) effect.size(size);
    } else return null;
    if (tint) effect.tint(tint);
    effect.persist();
    return effect.play();
  } catch (error) {
    console.warn(`SDM | The effect ${path} could not loop`, error);
    return null;
  }
}

/* -------------------------------------------- */
/*  Lingering areas                             */
/* -------------------------------------------- */

const AREA_FLAG = 'area';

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
}

function endAreaLoop(region) {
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

function auraTheme(effect) {
  return guessVisualTheme(effect?.name ?? '', effect?.description ?? '', [], {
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
  const size = Math.max(radius * pixelsPerUnit * 2, scene.grid?.size ?? 100);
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
/*  Moments                                     */
/* -------------------------------------------- */

function onHazard({ token, damage = 0, condition = '' } = {}) {
  if (intensity() === 'off' || !(damage > 0 || condition)) return;
  const theme = guessVisualTheme(condition ?? '', '', [], { fallback: 'physical' });
  oneShot(themeAssets(theme).impact, { token });
}

function onDamage({ token, amount = 0, healing = false, source = '' } = {}) {
  // Reduced: no damage flashes (the aura rings go too)
  if (intensity() !== 'full' || !(amount > 0)) return;
  if (healing) return oneShot(themeAssets('healing').cast, { token });
  const theme = guessVisualTheme(source ?? '', '', [], { fallback: 'physical' });
  oneShot(themeAssets(theme).impact, { token });
}

function onDeploy({ token } = {}) {
  oneShot(MOMENT_ASSETS.deploy, { token });
}

function onRecall({ token } = {}) {
  oneShot(MOMENT_ASSETS.recall, { token });
}

function onLightLeft({ token, light = null } = {}) {
  oneShot(MOMENT_ASSETS.light, {
    token,
    point: light?.x != null ? { x: light.x, y: light.y } : null
  });
}

function onLightPickedUp({ token, light = null } = {}) {
  oneShot(MOMENT_ASSETS.light, {
    token,
    point: light?.x != null ? { x: light.x, y: light.y } : null
  });
}

function onAuraEnter({ token, effect, source = '' } = {}) {
  if (intensity() === 'off') return;
  const theme = guessVisualTheme(source || effect?.name || '', '', [], { fallback: 'psychic' });
  const path = themeAssets(theme).burst;
  oneShot(path, { token, tint: tintFor(path, theme) });
}

/** Splash: a burst on each token the weapon reached, after the attack's own animation. */
function onSplash({ item, hits = [] } = {}) {
  if (intensity() === 'off') return;
  const theme = themeOfItem(item);
  for (const actor of hits)
    oneShot(themeAssets(theme).burst, {
      token: actor?.getActiveTokens?.(false, false)?.find(t => t.document?.parent === canvas?.scene)
    });
}

// A cone or line is drawn as rows of squares: AA would play one effect per row, so these areas get
// a single burst over their bounds from Sequencer.
const SEQUENCER_SHAPES = ['cone', 'line', 'emanation'];

function onAreaPlaced({ region, item, shape } = {}) {
  if (!region || !SEQUENCER_SHAPES.includes(shape)) return;
  const size = sizeOfRegion(region);
  if (!size || intensity() === 'off' || !visualsOn()) return;
  const theme = themeOfItem(item);
  const path = themeAssets(theme).burst;
  try {
    const effect = new Sequence({ moduleName: 'sdm' })
      .effect()
      .file(path)
      .atLocation(region)
      .size(size)
      .belowTokens(true);
    const tint = tintFor(path, theme);
    if (tint) effect.tint(tint);
    effect.play();
  } catch (error) {
    console.warn(`SDM | The area effect ${path} could not play`, error);
  }
}

/* -------------------------------------------- */
/*  Wiring                                      */
/* -------------------------------------------- */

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
}

export function setupSequencerEffects() {
  Hooks.on('sdm.hazard', onHazard);
  Hooks.on('sdm.damageApplied', onDamage);
  Hooks.on('sdm.deploy', onDeploy);
  Hooks.on('sdm.recall', onRecall);
  Hooks.on('sdm.lightLeft', onLightLeft);
  Hooks.on('sdm.lightPickedUp', onLightPickedUp);
  Hooks.on('sdm.auraEnter', onAuraEnter);
  Hooks.on('sdm.splash', onSplash);
  Hooks.on('sdm.areaPlaced', onAreaPlaced);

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

  // Aura rings: when an aura is on, changed or gone
  Hooks.on('createActiveEffect', effect => updateAuraRings(effect, true));
  Hooks.on('updateActiveEffect', effect => updateAuraRings(effect, true));
  Hooks.on('deleteActiveEffect', effect => updateAuraRings(effect, false));
  Hooks.on('canvasReady', refreshPersistent);
  Hooks.on('sdm.visualsChanged', refreshPersistent);
  if (canvas?.ready) refreshPersistent();
}
