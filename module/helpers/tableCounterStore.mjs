/**
 * Table counters: numbers the whole table sees, kept by the Referee — a world counter (a world
 * setting) or a scene counter (a flag on its scene, shown while that scene is viewed). They only
 * count: no roll adds them. Formulas can read them as @world.<key> and @scene.<key> (trigger values,
 * amounts), and world triggers can watch and change them (helpers/worldTriggers.mjs).
 *
 * This module only stores and reads them (no imports from the rest of the system, so formulas can
 * use it without import cycles).
 */

export const COUNTERS_SETTING = 'tableCounters';
export const TRIGGERS_SETTING = 'worldTriggers';
export const POSITION_SETTING = 'tableCountersPosition';
export const SCENE_FLAG = 'tableCounters';

export const CounterScope = Object.freeze({ WORLD: 'world', SCENE: 'scene' });

/** A counter as stored: { id, key, name, value, min, max, visible: 'all' | 'gm', reset: '' | 'session' | 'combat', color }. */
export function cleanCounter(raw = {}) {
  const number = value => (value === '' || value === null || value === undefined || !Number.isFinite(Number(value)) ? null : Math.trunc(Number(value)));
  const counter = {
    id: raw.id || foundry.utils.randomID(),
    key: counterKey(raw.key || raw.name || 'counter'),
    name: `${raw.name ?? ''}`.trim(),
    value: number(raw.value) ?? 0,
    min: number(raw.min),
    max: number(raw.max),
    visible: raw.visible === 'gm' ? 'gm' : 'all',
    reset: ['session', 'combat'].includes(raw.reset) ? raw.reset : '',
    start: number(raw.start),
    color: /^#[0-9a-f]{6}$/i.test(raw.color ?? '') ? raw.color : ''
  };
  counter.value = clampCounter(counter, counter.value);
  return counter;
}

/** A key formulas can use: lowercase letters, digits, - and _. */
export function counterKey(text) {
  const key = `${text ?? ''}`
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, '-')
    .replace(/^-+|-+$/g, '');
  return key || 'counter';
}

/** Keys unique within a list (a repeated key gets -2, -3…). */
export function uniqueKeys(counters) {
  const seen = new Set();
  for (const counter of counters) {
    let key = counter.key;
    for (let n = 2; seen.has(key); n++) key = `${counter.key}-${n}`;
    counter.key = key;
    seen.add(key);
  }
  return counters;
}

/** A value inside the counter's minimum and maximum (blank: no limit). */
export function clampCounter(counter, value) {
  let next = Math.trunc(Number(value) || 0);
  if (counter.min !== null && counter.min !== undefined) next = Math.max(next, counter.min);
  if (counter.max !== null && counter.max !== undefined) next = Math.min(next, counter.max);
  return next;
}

/** The value a counter goes back to when it resets: its start value, else its minimum, else 0. */
export function resetValue(counter) {
  return clampCounter(counter, counter.start ?? counter.min ?? 0);
}

/** The scene whose counters are meant when none is named: the one viewed, else the active one. */
export function defaultScene() {
  return game.scenes?.viewed ?? game.scenes?.active ?? null;
}

export function worldCounters() {
  try {
    const list = game.settings.get('sdm', COUNTERS_SETTING);
    return Array.isArray(list) ? list.map(cleanCounter) : [];
  } catch {
    return [];
  }
}

export function sceneCounters(scene = defaultScene()) {
  const list = scene?.getFlag?.('sdm', SCENE_FLAG);
  return Array.isArray(list) ? list.map(cleanCounter) : [];
}

export function countersOf(scope, scene = defaultScene()) {
  return scope === CounterScope.SCENE ? sceneCounters(scene) : worldCounters();
}

/** A counter by key (or id) in a scope. */
export function findCounter(scope, keyOrId, scene = defaultScene()) {
  return countersOf(scope, scene).find(c => c.key === keyOrId || c.id === keyOrId) ?? null;
}

/** "world.hours" / "scene.alarm" → { scope, key }; a bare key is a world counter. */
export function parseCounterRef(ref) {
  const text = `${ref ?? ''}`.trim().replace(/^@/, '');
  const match = /^(world|scene)\.([\w-]+)/.exec(text);
  if (match) return { scope: match[1], key: match[2] };
  return text ? { scope: CounterScope.WORLD, key: text } : null;
}

/** The value of @world.<key> / @scene.<key> (null when there is no such counter). */
export function counterValue(scope, key, scene = defaultScene()) {
  const counter = findCounter(scope, key, scene);
  return counter ? counter.value : null;
}

/** Store a whole list (Referee). */
export async function saveCounters(scope, counters, scene = defaultScene()) {
  const list = uniqueKeys(counters.map(cleanCounter));
  if (scope === CounterScope.SCENE) {
    if (!scene) return null;
    return scene.setFlag('sdm', SCENE_FLAG, list);
  }
  return game.settings.set('sdm', COUNTERS_SETTING, list);
}

/** Replace @world.<key> and @scene.<key> (an optional .value after them) by their numbers. */
export function resolveCounterReferences(text, scene = defaultScene()) {
  if (!`${text ?? ''}`.includes('@world.') && !`${text ?? ''}`.includes('@scene.')) return `${text ?? ''}`;
  return `${text}`.replace(/@(world|scene)\.([\w-]+?)(?:\.value)?(?![\w-])/g, (full, scope, key) => {
    const value = counterValue(scope, key, scene);
    if (value === null) {
      console.warn(`SDM | No ${scope} counter "${key}" for "${full}" (counted as 0).`);
      return '0';
    }
    return value < 0 ? `(${value})` : String(value);
  });
}
