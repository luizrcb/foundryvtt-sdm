/**
 * SSE (Synthetic Sound Effects): the sci-fi library, when that module is installed.
 *
 * The library classifies every sound with facets (role, domain, energy, tech…) and derives groups
 * from them, so a moment asks for what it needs instead of naming a file:
 *
 *   cuePath({ domain: 'weapon', role: 'shot', tech: 'oldtech' })
 *
 * It answers with a Sequencer path (sse.<category>.<name>, one variant at random) or with the file
 * itself when the database is not there, and with '' when SSE is not installed, so every caller
 * keeps its PSFX fallback.
 */

let api = null;
let loading = null;

export function sseActive() {
  return !!game.modules.get('sse')?.active;
}

export function sseReady() {
  return !!api;
}

/** Reads the catalogue once, after the module's api is ready. */
export function loadSse() {
  if (!sseActive()) return Promise.resolve(null);
  if (api) return Promise.resolve(api);
  if (loading) return loading;
  loading = Promise.resolve(game.modules.get('sse')?.api?.ready)
    .then(() => {
      api = game.modules.get('sse')?.api ?? null;
      return api;
    })
    .catch(error => {
      console.warn('SDM | SSE could not be read', error);
      api = null;
      return null;
    });
  return loading;
}

/**
 * The damage types SSE covers, as cues. The ones it does not (slashing, piercing, necrotic, psychic,
 * poison, stuckforce) stay with PSFX. Radiant is a laser hit; sonic borrows the electric zap.
 */
const DAMAGE_CUES = {
  radiant: { role: 'impact', energy: 'electric' },
  electric: { role: 'impact', energy: 'electric' },
  sonic: { role: 'impact', energy: 'electric' },
  blunt: { role: 'impact', domain: 'machine', material: 'metal' },
  acid: { category: 'misc', energy: 'acid' }
};

/** A damage type's cue, or null when SSE has nothing for it. */
export function damageCue(type) {
  return DAMAGE_CUES[`${type ?? ''}`.trim()] ?? null;
}

/** An energy weapon's shot: oldtech crackles, fantascience hums. SSE has no melee energy sound. */
export function weaponCue({ tech = '', ranged = false } = {}) {
  if (!ranged) return null;
  return tech === 'oldtech'
    ? { domain: 'weapon', role: 'shot', tech: 'oldtech' }
    : { domain: 'weapon', role: 'shot', energy: 'energy', tech: 'fantascience' };
}

/** A theme's cast sound, where SSE has one (its spells are the tech-looking ones). */
export function themeCue(theme = '') {
  return theme === 'tech' ? { role: 'cast', domain: 'weapon', energy: 'energy' } : null;
}

/** A group's Sequencer path (a variant at random), else the first variant's file, else ''. */
function groupPath(name) {
  const plain = `${name ?? ''}`.replace(/^sse\./, '');
  let variants = [];
  try {
    variants = api.variants?.(plain) ?? [];
  } catch {
    return '';
  }
  if (!variants.length) return '';
  const group = `sse.${plain}`;
  try {
    if (globalThis.Sequencer?.Database?.entryExists?.(group)) return group;
  } catch {
    /* the file below still plays */
  }
  return api.path?.(variants[0]) ?? '';
}

/**
 * The best sound for a cue: a group path (random variant), else its file, else ''.
 * A cue may name one exact `group` instead of facets (a hit SSE's own fallback would widen).
 */
export function cuePath(cue) {
  if (!cue || !api) return '';
  if (cue.group) return groupPath(cue.group);
  let record = null;
  try {
    record = api.resolve(cue);
  } catch (error) {
    return '';
  }
  if (!record) return '';
  return groupPath(record.group) || api.path?.(record.id) || '';
}

/** A cue's sound, or the given fallback (a PSFX path) when SSE cannot answer. */
export function sseSound(cue, fallback = '') {
  return cuePath(cue) || fallback;
}

/** The file behind an SSE id or record, or '' when SSE is not loaded. */
export function ssePath(ref) {
  try {
    return api?.path?.(ref) || '';
  } catch {
    return '';
  }
}

/**
 * Every group (random variant) plus every individual id (one exact file), for the sound rules and
 * the item sheet's Sound suggestions.
 */
export async function sseSoundPaths() {
  const loaded = await loadSse();
  if (!loaded) return [];
  try {
    const groups = Object.keys(loaded.groups()).map(group => `sse.${group}`);
    const variants = (loaded.sounds ?? []).map(sound => sound.id);
    return [...new Set([...groups, ...variants])].sort();
  } catch {
    return [];
  }
}

/** The catalogue is read before the first sound, so a cue can answer without waiting. */
Hooks.once('ready', () => {
  if (sseActive()) loadSse();
});
