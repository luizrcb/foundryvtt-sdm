/**
 * Table counters: numbers the whole table sees, kept by the Referee in one list (a world setting).
 * Each counter is shown on every scene, or only on the scenes it names. They only count: no roll
 * adds them. Formulas read them as @world.<key> (trigger values, amounts), and world triggers can
 * watch and change them (helpers/worldTriggers.mjs).
 *
 * This module only stores and reads them (no imports from the rest of the system, so formulas can
 * use it without import cycles).
 */

export const COUNTERS_SETTING = 'tableCounters';
export const TRIGGERS_SETTING = 'worldTriggers';
export const POSITION_SETTING = 'tableCountersPosition';

/**
 * A counter as stored: { id, key, name, value, min, max, start, visible: 'all' | 'gm',
 * reset: '' | 'session' | 'combat', color, scenes: [scene ids] (empty: every scene) }.
 */
export function cleanCounter(raw = {}) {
  const number = value => (value === '' || value === null || value === undefined || !Number.isFinite(Number(value)) ? null : Math.trunc(Number(value)));
  const scenes = Array.isArray(raw.scenes) ? raw.scenes : raw.scenes ? [raw.scenes] : [];
  const counter = {
    id: raw.id || foundry.utils.randomID(),
    key: counterKey(raw.key || raw.name || 'counter'),
    name: `${raw.name ?? ''}`.trim(),
    value: number(raw.value) ?? 0,
    min: number(raw.min),
    max: number(raw.max),
    start: number(raw.start),
    visible: raw.visible === 'gm' ? 'gm' : 'all',
    reset: ['session', 'combat'].includes(raw.reset) ? raw.reset : '',
    color: /^#[0-9a-f]{6}$/i.test(raw.color ?? '') ? raw.color : '',
    scenes: [...new Set(scenes.filter(id => typeof id === 'string' && id))]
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

/** Keys unique within the list (a repeated key gets -2, -3…). */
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

/** Is the counter shown on this scene? (No scenes named: on all of them.) */
export function shownOn(counter, scene) {
  if (!counter.scenes?.length) return true;
  return !!scene && counter.scenes.includes(scene.id);
}

export function tableCounters() {
  try {
    const list = game.settings.get('sdm', COUNTERS_SETTING);
    return Array.isArray(list) ? list.map(cleanCounter) : [];
  } catch {
    return [];
  }
}

/** A counter by key (or id). */
export function findCounter(keyOrId) {
  return tableCounters().find(c => c.key === keyOrId || c.id === keyOrId) ?? null;
}

/** "world.hours", "@world.hours" or "hours" → "hours". */
export function parseCounterRef(ref) {
  const text = `${ref ?? ''}`.trim().replace(/^@/, '').replace(/^world\./, '');
  return /^[\w-]+$/.test(text) ? text : null;
}

/** The value of @world.<key> (null when there is no such counter). */
export function counterValue(key) {
  return findCounter(key)?.value ?? null;
}

/** Store the whole list (Referee). */
export async function saveCounters(counters) {
  return game.settings.set('sdm', COUNTERS_SETTING, uniqueKeys(counters.map(cleanCounter)));
}

/** Replace @world.<key> (an optional .value after it) by its number. */
export function resolveCounterReferences(text) {
  const raw = `${text ?? ''}`;
  if (!raw.includes('@world.')) return raw;
  return raw.replace(/@world\.([\w-]+?)(?:\.value)?(?![\w-])/g, (full, key) => {
    const value = counterValue(key);
    if (value === null) {
      console.warn(`SDM | No counter "${key}" for "${full}" (counted as 0).`);
      return '0';
    }
    return value < 0 ? `(${value})` : String(value);
  });
}
