/**
 * Optional Token Magic FX condition filters. When the world setting is on and Token Magic FX is
 * active, a few conditions get a token filter: a faint outline for invisible / hidden, a distortion
 * for confused / mad, flames for burning, fumes for poisoned / nauseated and a red glow for bleeding.
 *
 * The active Referee's game applies them (filters live on the token document), so every client sees
 * the same. Off by default; without the module nothing happens.
 */

const SETTING = 'enableConditionFilters';
const FILTER_ID = id => `sdm-${id}`;

// Each condition maps to a TMFX preset (cloned and marked with our own filter id, so removing one
// never touches a GM's own filters) and optional parameter overrides.
const FILTERS = {
  invisible: { id: 'invisible', preset: 'outline', params: { color: 0x9fd8ff, thickness: 2 } },
  hidden: { id: 'invisible', preset: 'outline', params: { color: 0x9fd8ff, thickness: 2 } },
  confused: { id: 'confused', preset: 'distortion' },
  mad: { id: 'confused', preset: 'distortion' },
  burning: { id: 'burning', preset: 'fire' },
  poison: { id: 'poison', preset: 'fumes', params: { color: 0x7c9a3a } },
  nauseated: { id: 'poison', preset: 'fumes', params: { color: 0x7c9a3a } },
  bleeding: {
    id: 'bleeding',
    preset: 'glow',
    params: {
      color: 0xff3333,
      animated: {
        color: {
          active: true,
          loopDuration: 2000,
          animType: 'colorOscillation',
          val1: 0x330000,
          val2: 0xff3333
        }
      }
    }
  }
};

const FILTER_IDS = [...new Set(Object.values(FILTERS).map(def => FILTER_ID(def.id)))];

function enabled() {
  try {
    return game.settings.get('sdm', SETTING) === true;
  } catch {
    return false;
  }
}

function paramsFor(condition) {
  const def = FILTERS[condition];
  if (!def) return null;
  const preset = globalThis.TokenMagic?.getPreset?.(def.preset);
  if (!Array.isArray(preset)) return null;
  return preset.map(entry => ({
    ...foundry.utils.deepClone(entry),
    ...(def.params ?? {}),
    filterId: FILTER_ID(def.id)
  }));
}

function tokenPlaceables() {
  return [...(canvas?.tokens?.placeables ?? [])];
}

/** The filters a token's actor should have (conditions → filter ids). */
function wantedFor(token) {
  const statuses = token.actor?.statuses ?? new Set();
  const wanted = new Map(); // filter id → params
  for (const condition of statuses) {
    const def = FILTERS[condition];
    if (!def) continue;
    const id = FILTER_ID(def.id);
    if (wanted.has(id)) continue;
    const params = paramsFor(condition);
    if (params) wanted.set(id, params);
  }
  return wanted;
}

async function removeAll(token) {
  const api = globalThis.TokenMagic;
  if (!api?.deleteFilters) return;
  for (const id of FILTER_IDS) {
    try {
      await api.deleteFilters(token.document ?? token, id);
    } catch {
      /* no filter of that id */
    }
  }
}

let running = false;
let pending = false;

async function sync() {
  // One game does the document updates: the active Referee's
  if (game.users.activeGM?.id !== game.user.id) return;
  const api = globalThis.TokenMagic;
  if (!api) return;
  if (running) {
    pending = true;
    return;
  }
  running = true;
  try {
    const on = enabled();
    for (const token of tokenPlaceables()) {
      if (!on) {
        await removeAll(token);
        continue;
      }
      const wanted = wantedFor(token);
      for (const [id, params] of wanted) await api.addUpdateFilters(token, params);
      for (const id of FILTER_IDS) {
        if (!wanted.has(id)) {
          try {
            await api.deleteFilters(token.document ?? token, id);
          } catch {
            /* not applied */
          }
        }
      }
    }
  } catch (error) {
    console.warn('SDM | Condition filters failed', error);
  } finally {
    running = false;
    if (pending) {
      pending = false;
      schedule();
    }
  }
}

const schedule = foundry.utils.debounce(() => sync(), 150);

export function setupTokenMagic() {
  if (!game.modules.get('tokenmagic')?.active) return;
  for (const hook of ['createActiveEffect', 'updateActiveEffect', 'deleteActiveEffect']) {
    Hooks.on(hook, () => schedule());
  }
  for (const hook of ['createToken', 'updateToken', 'deleteToken']) {
    Hooks.on(hook, () => schedule());
  }
  Hooks.on('canvasReady', () => schedule());
  Hooks.on('sdm.visualsChanged', () => schedule());
  if (canvas?.ready) schedule();
}
