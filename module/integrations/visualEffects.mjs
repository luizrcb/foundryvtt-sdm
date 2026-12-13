import { $fmt, $l10n } from '../helpers/globalUtils.mjs';
import { playTestSound } from './sequencerEffects.mjs';

/**
 * Visual effects (optional): attacks, powers, areas, consumables, hazards and auras animate when
 * the modules are there — nothing loads or plays without them, and nothing is required to play.
 *
 * The system announces every action through its own hooks (integrations/systemHooks.mjs). Two
 * listeners add the visuals:
 * - integrations/automatedAnimations.mjs: feeds Automated Animations the item, the user's token and
 *   who was hit, so the GM's own AA menus (and our preset pack) decide what plays;
 * - integrations/sequencerEffects.mjs: the moments AA doesn't cover (lingering areas, hazards,
 *   aura rings, damage taken, deploy/recall, lights), played through Sequencer with the themes in
 *   helpers/visualThemes.mjs.
 */

export const VISUAL_SETTING = 'enableVisualEffects';
export const PACK_SETTING = 'animationPackVersion';
export const PROMPT_SETTING = 'animationPromptedVersion';
export const INTENSITY_SETTING = 'effectIntensity';
export const LASTING_SETTING = 'lastingEffects';
export const MISSES_SETTING = 'playMisses';
export const PACK_PATH = 'systems/sdm/module/integrations/presets/wtf-autorec.json';

const { DialogV2 } = foundry.applications.api;

// The latest visual error, for game.sdm.api.visuals.status(): import failures, no AA preset, thrown
// sequences. Cleared by a successful import.
let lastError = null;

/** Remember the latest visual error (and still log it). */
export function noteVisualError(error, context = '') {
  const message = `${error?.message ?? error ?? ''}`.trim() || 'Unknown error';
  lastError = { at: Date.now(), message, context };
  console.warn(`SDM | Visual effects (${context || 'error'}): ${message}`);
}

/** Forget the last error (a successful import/test). */
export function clearVisualError() {
  lastError = null;
}

/** Whether the table has visual effects on and Sequencer is there to play them. */
export function visualsOn() {
  if (!game.modules.get('sequencer')?.active) return false;
  try {
    return game.settings.get('sdm', VISUAL_SETTING) !== false;
  } catch {
    return false;
  }
}

/** Full effects, reduced (no damage flashes, no aura rings) or off (this client). */
export function effectIntensity() {
  try {
    return game.settings.get('sdm', INTENSITY_SETTING) || 'full';
  } catch {
    return 'full';
  }
}

/** Lasting effects (area loops, aura rings) on this client. */
export function lastingEffectsOn() {
  try {
    return (
      visualsOn() &&
      game.settings.get('sdm', LASTING_SETTING) !== false &&
      effectIntensity() !== 'off'
    );
  } catch {
    return false;
  }
}

/** Misses play AA's miss version. */
export function playsMisses() {
  try {
    return game.settings.get('sdm', MISSES_SETTING) !== false;
  } catch {
    return true;
  }
}

export function automatedAnimationsActive() {
  return !!game.modules.get('autoanimations')?.active && !!globalThis.AutomatedAnimations;
}

export function jb2aActive() {
  return !!game.modules.get('JB2A_DnD5e')?.active || !!game.modules.get('jb2a_patreon')?.active;
}

/** PSFX (Peri's Sound Effects, free) provides the sounds; without it everything is silent. */
export function psfxActive() {
  return !!game.modules.get('psfx')?.active;
}

/** Every PSFX entry as a Sequencer database path, for the item sheet's Sound suggestions. */
let psfxSounds = null;
export function psfxSoundPaths() {
  if (psfxSounds) return psfxSounds;
  const db = game.modules.get('psfx')?.api?.psfxDatabase;
  if (!db) return [];
  const paths = [];
  const walk = (node, prefix) => {
    if (Array.isArray(node)) {
      if (prefix) paths.push(`psfx.${prefix}`);
      return;
    }
    if (!node || typeof node !== 'object') return;
    for (const [key, value] of Object.entries(node)) walk(value, prefix ? `${prefix}.${key}` : key);
  };
  walk(db, '');
  psfxSounds = paths.sort();
  return psfxSounds;
}

/** The settings: one optional feature, plus per-client intensity and AA's miss version. */
export function registerVisualSettings() {
  game.settings.register('sdm', VISUAL_SETTING, {
    name: 'SDM.SettingsEnableVisualEffects',
    hint: 'SDM.SettingsEnableVisualEffectsHint',
    scope: 'world',
    restricted: true,
    type: Boolean,
    // On when the table has Sequencer; nothing plays without it
    default: !!game.modules.get('sequencer')?.active,
    onChange: () => Hooks.callAll('sdm.visualsChanged')
  });

  game.settings.register('sdm', MISSES_SETTING, {
    name: 'SDM.SettingsPlayMisses',
    hint: 'SDM.SettingsPlayMissesHint',
    scope: 'world',
    restricted: true,
    type: Boolean,
    default: true
  });

  game.settings.register('sdm', 'enableConditionFilters', {
    name: 'SDM.SettingsConditionFilters',
    hint: 'SDM.SettingsConditionFiltersHint',
    scope: 'world',
    restricted: true,
    type: Boolean,
    default: false,
    onChange: () => Hooks.callAll('sdm.visualsChanged')
  });

  game.settings.register('sdm', LASTING_SETTING, {
    name: 'SDM.SettingsLastingEffects',
    hint: 'SDM.SettingsLastingEffectsHint',
    scope: 'client',
    config: false,
    type: Boolean,
    default: true,
    onChange: () => Hooks.callAll('sdm.visualsChanged')
  });

  game.settings.register('sdm', 'ambientAreaSounds', {
    name: 'SDM.SettingsAmbientAreaSounds',
    hint: 'SDM.SettingsAmbientAreaSoundsHint',
    scope: 'client',
    config: false,
    type: Boolean,
    default: false
  });

  game.settings.register('sdm', INTENSITY_SETTING, {
    name: 'SDM.SettingsEffectIntensity',
    hint: 'SDM.SettingsEffectIntensityHint',
    scope: 'client',
    config: false,
    type: String,
    choices: {
      full: 'SDM.VisualIntensityFull',
      reduced: 'SDM.VisualIntensityReduced',
      off: 'SDM.VisualIntensityOff'
    },
    default: 'full',
    onChange: () => Hooks.callAll('sdm.visualsChanged')
  });

  game.settings.register('sdm', PACK_SETTING, {
    name: 'SDM.VisualPackVersion',
    scope: 'world',
    config: false,
    type: String,
    default: ''
  });

  game.settings.register('sdm', PROMPT_SETTING, {
    name: 'SDM.VisualPromptedVersion',
    scope: 'world',
    config: false,
    type: String,
    default: ''
  });

  game.settings.registerMenu('sdm', 'visualAnimations', {
    name: 'SDM.VisualImportName',
    hint: 'SDM.VisualImportHint',
    label: 'SDM.VisualImportLabel',
    icon: 'fa-solid fa-wand-magic-sparkles',
    type: WtfAnimationsMenu,
    restricted: true
  });
}

/** Register the listeners once; the module imports stay out until the modules are there. */
export function setupVisualEffects() {
  // The public API (macros, world scripts): run the import again
  game.sdm.api.visuals = {
    importPresets: () => importPresets({ silent: false }),
    resetPresets: () => resetPresetPack(),
    status: () => visualStatus(),
    test: () => testVisualAnimation(),
    isOn: visualsOn,
    installed: () => ({
      sequencer: visualsOn(),
      automatedAnimations: automatedAnimationsActive(),
      jb2a: jb2aActive(),
      psfx: psfxActive()
    })
  };

  Hooks.once('ready', async () => {
    if (game.modules.get('sequencer')?.active) {
      const { setupSequencerEffects } = await import('./sequencerEffects.mjs');
      setupSequencerEffects();
    }
    if (game.modules.get('sequencer')?.active) {
      // Also without AA: the same listeners fall back to a Sequencer theme effect
      const { setupAutomatedAnimations } = await import('./automatedAnimations.mjs');
      setupAutomatedAnimations();
      if (game.user.isGM && automatedAnimationsActive()) await promptPack();
    }
    if (game.modules.get('tokenmagic')?.active) {
      const { setupTokenMagic } = await import('./tokenMagic.mjs');
      setupTokenMagic();
    }
    warnPhotosensitive();
  });
  // Turned on later in the session
  Hooks.on('clientSettingChanged', (key, value) => {
    if (key === 'core.photosensitiveMode' && value) warnPhotosensitive();
  });
}

/**
 * Photosensitivity Mode (core, this client) is on while the system's effects still flash here: say
 * which ones and where to turn them down. Core's mode doesn't reach the system's or FXMaster's effects.
 */
export async function warnPhotosensitive() {
  let on = false;
  try {
    on = !!game.settings.get('core', 'photosensitiveMode');
  } catch {
    on = false;
  }
  if (!on) return;
  const parts = [];
  // Full intensity: damage flashes and aura rings (reduced and off leave them out)
  if (visualsOn() && effectIntensity() === 'full') parts.push($l10n('SDM.PhotosensitiveAnimations'));
  if (game.modules.get('tokenmagic')?.active && game.settings.get('sdm', 'enableConditionFilters')) {
    parts.push($l10n('SDM.PhotosensitiveFilters'));
  }
  const { fxActive, fxConfig } = await import('./fxmaster.mjs');
  if (fxActive() && Object.values(fxConfig().moments).some(Boolean)) parts.push($l10n('SDM.PhotosensitiveFlashes'));
  if (!parts.length) return;
  ui.notifications.warn(`${$l10n('SDM.PhotosensitiveWarning')} ${parts.join(' ')}`, { permanent: true });
}

/** A one-glance report of what the visual layer has (modules, settings, imported entries). */
export function visualStatus() {
  const manager = globalThis.AutomatedAnimations?.AutorecManager;
  const menus = ['melee', 'range', 'ontoken', 'templatefx', 'aefx', 'aura', 'preset'];
  const entries = {};
  if (manager?.getMenu) {
    for (const menu of menus) {
      entries[menu] = (manager.getMenu(menu) ?? []).filter(entry => isOurEntry(entry)).length;
    }
  }
  const total = Object.values(entries).reduce((sum, count) => sum + count, 0);
  const ours = manager?.getMenu
    ? menus
        .flatMap(menu => (manager.getMenu(menu) ?? []).filter(entry => isOurEntry(entry)))
        .map(entry => ({
          label: entry.label,
          path: entry.primary?.video?.customPath ?? '',
          custom: entry.primary?.video?.enableCustom === true
        }))
    : [];
  const broken = ours.filter(entry => !entry.path || !entry.custom);
  const db = globalThis.Sequencer?.Database;
  const missing = db?.entryExists
    ? ours.filter(entry => entry.path && entry.custom && !db.entryExists(entry.path))
    : [];
  return {
    modules: {
      sequencer: !!game.modules.get('sequencer')?.active,
      automatedAnimations: automatedAnimationsActive(),
      jb2a: jb2aActive(),
      psfx: psfxActive(),
      tokenMagic: !!game.modules.get('tokenmagic')?.active
    },
    settings: {
      visualEffects: visualsOn(),
      intensity: effectIntensity(),
      lastingEffects: lastingEffectsOn(),
      misses: playsMisses(),
      ambientAreaSounds: (() => {
        try {
          return game.settings.get('sdm', 'ambientAreaSounds') === true;
        } catch {
          return false;
        }
      })()
    },
    pack: {
      version: game.settings.get('sdm', PACK_SETTING) || '',
      prompted: game.settings.get('sdm', PROMPT_SETTING) || ''
    },
    aa: (() => {
      try {
        return {
          enabled: game.settings.get('autoanimations', 'killAllAnim') !== 'off',
          autoRec: !game.settings.get('autoanimations', 'disableAutoRec')
        };
      } catch {
        return { enabled: null, autoRec: null };
      }
    })(),
    imported: {
      total,
      byMenu: entries,
      broken: broken.length,
      missing: missing.length,
      missingSamples: missing.slice(0, 5),
      sample: ours.slice(0, 3)
    },
    lastError: lastError
      ? { ...lastError, ageSeconds: Math.round((Date.now() - lastError.at) / 1000) }
      : null
  };
}

/** The generated preset pack (tools/build-animations.mjs), or null. */
export async function loadPresetPack() {
  try {
    const response = await fetch(PACK_PATH);
    if (!response.ok) return null;
    return await response.json();
  } catch (error) {
    console.warn('SDM | The animation presets could not be read', error);
    return null;
  }
}

/** "Add WTF animations" on the GM's first load with AA (and again when the pack changes). */
export async function promptPack() {
  if (!game.user.isGM || !visualsOn() || !automatedAnimationsActive() || !jb2aActive()) return;
  const pack = await loadPresetPack();
  if (!pack?.version) return;
  let prompted = '';
  try {
    prompted = game.settings.get('sdm', PROMPT_SETTING) || '';
  } catch {
    /* first load */
  }
  if (prompted === pack.version) {
    // Self-heal an older/partial import (untagged entries from before the metadata, or an import
    // that stopped halfway): only when this world already imported the pack.
    const manager = globalThis.AutomatedAnimations?.AutorecManager;
    const imported = manager?.getMenu
      ? ['melee', 'range', 'ontoken', 'templatefx', 'aefx', 'aura', 'preset']
          .flatMap(menu => manager.getMenu(menu) ?? [])
          .filter(entry => isOurEntry(entry)).length
      : 0;
    const expected = countPack(pack);
    let stored = '';
    try {
      stored = game.settings.get('sdm', PACK_SETTING) || '';
    } catch {
      /* not imported yet */
    }
    if (imported < expected && (imported > 0 || stored === pack.version)) {
      await importPresets({ silent: true });
    }
    return;
  }
  const add = await DialogV2.confirm({
    window: { title: $l10n('SDM.VisualImportTitle'), icon: 'fa-solid fa-wand-magic-sparkles' },
    content: `<p>${$fmt('SDM.VisualImportPrompt', { count: countPack(pack) })}</p>`,
    yes: { label: $l10n('SDM.VisualImportAdd'), icon: 'fa-solid fa-wand-magic-sparkles' },
    no: { label: $l10n('SDM.VisualImportLater') },
    rejectClose: false
  });
  // Offered again next load when it couldn't be added (AA or JB2A missing, for instance)
  if (add && !(await importPresets({ silent: true }))) return;
  await game.settings.set('sdm', PROMPT_SETTING, pack.version);
}

function countPack(pack) {
  return Object.values(pack.entries ?? {}).reduce(
    (count, entries) => count + (entries?.length ?? 0),
    0
  );
}

const rinsedLabel = label => `${label ?? ''}`.replace(/\s+/g, '').toLowerCase();

/**
 * What we generated for an entry: the fields we may update later without touching GM additions. A
 * melee swing's size is ours too (it follows what the weapon is); `size: false` reads the hash the
 * worlds imported before that.
 */
function entryHash(entry, menu = entry?.menu ?? '', { size = true } = {}) {
  const path = entry?.path ?? entry?.primary?.video?.customPath ?? '';
  const playOn = menu === 'ontoken' ? (entry?.primary?.options?.playOn ?? '') : '';
  const swing = size && menu === 'melee' ? (entry?.primary?.options?.size ?? '') : '';
  const sound = entry?.primary?.sound?.enable ? (entry.primary.sound.file ?? '') : '';
  return `${menu}|${path}|${playOn}|${swing}|${sound}`;
}

function isOurEntry(entry) {
  return entry?.metaData?.sdm === true;
}

function stampEntry(entry, menu, version) {
  entry.metaData = {
    ...(entry.metaData ?? {}),
    sdm: true,
    name: 'WTF Animations',
    moduleVersion: game.system?.version ?? '',
    sdmVersion: version,
    sdmHash: entryHash(entry, menu)
  };
}

/** Update only the fields we own on an entry the GM hasn't changed (path, play-on, sound). */
function applyOwnedFields(current, incoming, menu) {
  const video = current.primary?.video;
  if (!video) return false;
  let changed = false;
  const path = incoming.path ?? incoming.primary?.video?.customPath;
  if (path && video.customPath !== path) {
    video.customPath = path;
    changed = true;
  }
  if (video.enableCustom !== true) {
    video.enableCustom = true;
    changed = true;
  }
  if (menu === 'ontoken') {
    const playOn = incoming.primary?.options?.playOn;
    if (playOn && current.primary.options.playOn !== playOn) {
      current.primary.options.playOn = playOn;
      changed = true;
    }
  }
  // A melee swing's size follows what the weapon is (a greataxe reaches further than a dagger)
  if (menu === 'melee') {
    const size = incoming.primary?.options?.size;
    if (size !== undefined && current.primary.options.size !== size) {
      current.primary.options.size = size;
      changed = true;
    }
  }
  if (menu === 'templatefx') {
    for (const key of ['isMasked', 'scale']) {
      const value = incoming.primary?.options?.[key];
      if (value !== undefined && current.primary.options[key] !== value) {
        current.primary.options[key] = value;
        changed = true;
      }
    }
  }
  const sound = incoming.primary?.sound;
  if (sound?.enable) {
    if (JSON.stringify(current.primary.sound) !== JSON.stringify(sound)) {
      current.primary.sound = foundry.utils.deepClone(sound);
      changed = true;
    }
  }
  return changed;
}

/**
 * Bring the entries we imported before up to the new pack:
 * - ours and untouched (hash matches) → update the fields we own in place;
 * - ours but changed by the GM → keep theirs;
 * - someone else's entry with the same label → keep it;
 * - a label we own that moved to another menu → remove it there, merge adds it again.
 * Returns what happened, for the chat/notification line.
 */
async function syncOwnedEntries(manager, data, version, { dry = false } = {}) {
  const current = new Map();
  const byLabel = new Map();
  const dirty = new Set();
  // `data` also carries AA's schema version (a number): only menu arrays are entries
  const menus = Object.entries(data).filter(([, list]) => Array.isArray(list));
  for (const [menu, list] of menus) {
    const rows = foundry.utils.deepClone(manager.getMenu(menu) ?? []);
    current.set(menu, rows);
    for (const entry of rows) {
      const key = rinsedLabel(entry.label);
      if (!key || byLabel.has(key)) continue;
      byLabel.set(key, { menu, entry, list: rows });
    }
  }
  let updated = 0;
  let added = 0;
  let kept = 0;
  const skip = new Set();
  for (const [menu, list] of menus) {
    for (const incoming of list) {
      const key = rinsedLabel(incoming.label);
      const found = byLabel.get(key);
      if (!found) {
        added++;
        continue;
      }
      const sameMenu = found.menu === menu;
      const currentHash = entryHash(found.entry, found.menu);
      if (!isOurEntry(found.entry)) {
        // An entry from our earlier, untagged import: it has one of our labels and a JB2A custom
        // path. Adopt it (and bring it up to date) instead of leaving a stale copy behind.
        const video = found.entry.primary?.video;
        const legacyOurs =
          sameMenu &&
          video?.enableCustom === true &&
          `${video.customPath ?? ''}`.startsWith('jb2a.');
        if (legacyOurs) {
          if (applyOwnedFields(found.entry, incoming, menu)) updated++;
          stampEntry(found.entry, menu, version);
          dirty.add(found.menu);
          skip.add(`${menu}|${key}`);
          continue;
        }
        kept++;
        skip.add(`${menu}|${key}`);
        continue;
      }
      // A world imported before the melee size became ours still carries the older hash
      const stored = found.entry.metaData?.sdmHash;
      const untouched =
        stored === currentHash || stored === entryHash(found.entry, found.menu, { size: false });
      if (untouched && sameMenu) {
        if (applyOwnedFields(found.entry, incoming, menu)) updated++;
        found.entry.metaData.name = 'WTF Animations';
        found.entry.metaData.moduleVersion = game.system?.version ?? '';
        found.entry.metaData.sdmVersion = version;
        found.entry.metaData.sdmHash = entryHash(incoming, menu);
        dirty.add(menu);
        skip.add(`${menu}|${key}`);
      } else if (untouched && !sameMenu) {
        // Ours and untouched, but the new pack moved it: drop the old one and let the merge add it
        const index = found.list.findIndex(entry => entry.id === found.entry.id);
        if (index >= 0) {
          found.list.splice(index, 1);
          dirty.add(found.menu);
        }
        added++;
      } else {
        // The GM changed it: keep the change, do not overwrite
        kept++;
        skip.add(`${menu}|${key}`);
      }
    }
  }
  // Presets that no longer exist in the pack: remove our untouched ones (the GM's edits stay)
  let removed = 0;
  for (const [menu, list] of menus) {
    const incoming = new Set(list.map(entry => rinsedLabel(entry.label)));
    const rows = current.get(menu);
    const keep = rows.filter(entry => {
      if (!isOurEntry(entry)) return true;
      if (incoming.has(rinsedLabel(entry.label))) return true;
      if (entry.metaData?.sdmHash !== entryHash(entry, menu)) return true;
      removed++;
      return false;
    });
    if (keep.length !== rows.length) {
      current.set(menu, keep);
      dirty.add(menu);
    }
  }
  if (!dry) for (const menu of dirty) await manager.setMenu(menu, current.get(menu));
  for (const [menu, list] of menus) {
    data[menu] = list.filter(entry => !skip.has(`${menu}|${rinsedLabel(entry.label)}`));
  }
  return { added, updated, kept, removed };
}

/** Remove every entry this system imported, keeping the GM's own entries. */
export async function resetPresetPack() {
  if (!game.user.isGM) return false;
  const manager = globalThis.AutomatedAnimations?.AutorecManager;
  if (!manager?.getMenu || !manager?.setMenu) {
    ui.notifications.warn($l10n('SDM.VisualImportNeedAAVersion'));
    return false;
  }
  // Labels of the current pack; an untagged entry with one of them and a JB2A custom path came from
  // an earlier import of ours (before the metadata), so Reset can still remove it.
  const pack = await loadPresetPack();
  const labels = new Set(
    Object.values(pack?.entries ?? {})
      .flat()
      .map(entry => rinsedLabel(entry.label))
      .filter(Boolean)
  );
  for (const menu of ['melee', 'range', 'ontoken', 'templatefx', 'aura', 'preset', 'aefx']) {
    const list = manager.getMenu(menu) ?? [];
    const kept = list.filter(entry => {
      if (isOurEntry(entry)) return false;
      const legacy =
        labels.has(rinsedLabel(entry.label)) &&
        entry.primary?.video?.enableCustom === true &&
        `${entry.primary.video.customPath ?? ''}`.startsWith('jb2a.');
      return !legacy;
    });
    if (kept.length !== list.length) await manager.setMenu(menu, kept);
  }
  return importPresets({ silent: false });
}

/** The entries whose animation exists in the installed JB2A (nothing points to a missing file). */
function existingEntries(entries = {}) {
  const db = globalThis.Sequencer?.Database;
  const kept = {};
  for (const [menu, list] of Object.entries(entries)) {
    const rows = (list ?? []).filter(entry => {
      if (!entry?.path || !db?.entryExists) return true;
      try {
        return db.entryExists(entry.path);
      } catch {
        return false;
      }
    });
    if (rows.length) kept[menu] = rows;
  }
  return kept;
}

/** Merge the pack into AA's global autorec (AA never overwrites the GM's own entries). */
export async function importPresets({ silent = false } = {}) {
  if (!game.user.isGM) return false;
  if (!automatedAnimationsActive()) {
    if (!silent) ui.notifications.warn($l10n('SDM.VisualImportNeedAA'));
    return false;
  }
  if (!jb2aActive()) {
    if (!silent) ui.notifications.warn($l10n('SDM.VisualImportNeedJB2A'));
    return false;
  }
  const manager = globalThis.AutomatedAnimations?.AutorecManager;
  if (!manager?.mergeMenus || !manager?.getAutorecEntries) {
    if (!silent) ui.notifications.warn($l10n('SDM.VisualImportNeedAAVersion'));
    return false;
  }
  const pack = await loadPresetPack();
  if (!pack?.entries) {
    if (!silent) ui.notifications.warn($l10n('SDM.VisualImportMissing'));
    return false;
  }
  const entries = existingEntries(pack.entries);
  const count = Object.values(entries).reduce((total, list) => total + (list?.length ?? 0), 0);
  if (!count) {
    if (!silent) ui.notifications.warn($l10n('SDM.VisualImportNeedJB2A'));
    return false;
  }
  // AA's own schema version: our entries are completed by it on import (checkVersion brings an
  // older world up to it first)
  await manager.checkVersion?.();
  const version = manager.getAutorecEntries()?.version;
  if (!version) {
    if (!silent) ui.notifications.warn($l10n('SDM.VisualImportNeedAAVersion'));
    return false;
  }
  const data = { version, ...foundry.utils.deepClone(entries) };
  // Update what we imported before (only where the GM hasn't changed it), then merge the rest
  const counts = await syncOwnedEntries(manager, data, pack.version);
  for (const [menu, list] of Object.entries(data)) {
    if (!Array.isArray(list)) continue;
    for (const entry of list) {
      stampEntry(entry, menu, pack.version);
      delete entry.path;
    }
  }
  const options = Object.fromEntries(Object.keys(entries).map(menu => [menu, true]));
  try {
    await manager.mergeMenus(data, options);
  } catch (error) {
    noteVisualError(error, 'preset import');
    if (!silent) ui.notifications.error($l10n('SDM.VisualImportMissing'));
    return false;
  }
  await game.settings.set('sdm', PACK_SETTING, pack.version);
  clearVisualError();
  if (!silent) ui.notifications.info($fmt('SDM.VisualImportResult', counts));
  return true;
}

/** What an import would do, without writing anything (for the window's preview line). */
export async function previewPresets() {
  if (!game.user.isGM || !automatedAnimationsActive() || !jb2aActive()) return null;
  const manager = globalThis.AutomatedAnimations?.AutorecManager;
  if (!manager?.getMenu || !manager?.getAutorecEntries) return null;
  const pack = await loadPresetPack();
  if (!pack?.entries) return null;
  await manager.checkVersion?.();
  const version = manager.getAutorecEntries()?.version;
  if (!version) return null;
  const entries = existingEntries(pack.entries);
  if (!Object.keys(entries).length) return null;
  const data = { version, ...foundry.utils.deepClone(entries) };
  const counts = await syncOwnedEntries(manager, data, pack.version, { dry: true });
  return { ...counts, total: countPack(pack) };
}

/** The names the pack always has (and AA resolves without an item type): the test's fallback. */
const GENERIC_TESTS = [
  { label: 'Generic Melee Attack', menu: 'melee' },
  { label: 'Generic Ranged Attack', menu: 'range' },
  { label: 'Generic Fantascience Attack', menu: 'range' },
  { label: 'Generic Oldtech Attack', menu: 'range' },
  { label: 'Generic Magitech Attack', menu: 'range' }
];

/** A random entry of the pack that this client's JB2A actually has: the test plays a different one each click. */
async function randomTestEntry() {
  const pack = await loadPresetPack();
  const entries = existingEntries(pack?.entries ?? {});
  const pool = ['melee', 'range', 'ontoken'].flatMap(menu =>
    (entries[menu] ?? []).map(entry => ({ label: `${entry.label ?? ''}`.trim(), menu }))
  );
  const playable = pool.filter(entry => entry.label);
  return playable[Math.floor(Math.random() * playable.length)] ?? null;
}

/**
 * Try the whole chain on the selected token: AA → JB2A → Sequencer (a random preset of the pack,
 * with its sound when PSFX is there). A preset that AA cannot resolve falls back to the generic ones.
 */
export async function testVisualAnimation() {
  if (!automatedAnimationsActive()) {
    ui.notifications.warn($l10n('SDM.VisualImportTestNoAA'));
    return false;
  }
  const source = canvas?.tokens?.controlled?.[0] ?? canvas?.tokens?.placeables?.[0];
  if (!source) {
    ui.notifications.warn($l10n('SDM.VisualImportTestNoToken'));
    return false;
  }
  const target = [...(game.user?.targets ?? [])][0] ?? source;
  const first = (await randomTestEntry()) ?? GENERIC_TESTS[0];
  const candidates = [first, ...GENERIC_TESTS.filter(entry => entry.label !== first.label)];
  let failure = null;
  for (const entry of candidates) {
    try {
      const handler = await globalThis.AutomatedAnimations.playAnimation(
        source,
        { name: entry.label },
        {
          targets: [target],
          hitTargets: [target],
          playOnMiss: playsMisses(),
          overrideNames: [entry.label]
        }
      );
      if (!handler) {
        failure = new Error(`No Automated Animations preset for ${entry.label}`);
        continue;
      }
      clearVisualError();
      // The tested item's own sound, else a generic impact / cast (silent without PSFX)
      playTestSound(entry.label, entry.menu === 'melee' ? target : source, entry.menu);
      ui.notifications.info($fmt('SDM.VisualImportTestPlayed', { name: entry.label }));
      return true;
    } catch (error) {
      failure = error;
    }
  }
  noteVisualError(failure ?? 'No Automated Animations preset', 'test');
  ui.notifications.warn($l10n('SDM.VisualImportTestMissing'));
  return false;
}

/**
 * The Referee's button (Settings → Add WTF animations): the same merge, with what it will do and,
 * after it, how to change any animation in AA's own menus.
 */
/** The optional modules the system's animations, sounds and looks come from (shown to the Referee). */
const EFFECT_MODULES = [
  { name: 'Sequencer', ids: ['sequencer'], purpose: 'sequencer' },
  { name: 'JB2A', ids: ['JB2A_DnD5e', 'jb2a_patreon'], purpose: 'jb2a' },
  { name: 'Automated Animations', ids: ['autoanimations'], purpose: 'autoanimations' },
  { name: "Peri's Sound Effects (PSFX)", ids: ['psfx'], purpose: 'psfx' },
  { name: 'Token Magic FX', ids: ['tokenmagic'], purpose: 'tokenmagic' },
  { name: "Gambit's FXMaster", ids: ['fxmaster'], purpose: 'fxmaster' }
];

const MODULE_STATUS_ICONS = {
  active: 'fa-solid fa-circle-check',
  installed: 'fa-solid fa-circle-pause',
  missing: 'fa-regular fa-circle'
};

/** Each effects module and whether it is active, installed but off, or missing. */
export function effectModules() {
  return EFFECT_MODULES.map(entry => {
    const modules = entry.ids.map(id => game.modules.get(id)).filter(Boolean);
    const status = modules.some(m => m.active) ? 'active' : modules.length ? 'installed' : 'missing';
    return { ...entry, status, url: `https://foundryvtt.com/packages/${entry.ids[0]}` };
  });
}

function effectModulesHTML() {
  const esc = foundry.utils.escapeHTML;
  const rows = effectModules()
    .map(
      m =>
        `<tr class="sdm-fx-module ${m.status}">` +
        `<td><a href="${m.url}" target="_blank" rel="noopener">${esc(m.name)}</a></td>` +
        `<td><i class="${MODULE_STATUS_ICONS[m.status]}" inert></i> ${$l10n(`SDM.FXStatus${m.status.charAt(0).toUpperCase()}${m.status.slice(1)}`)}</td>` +
        `<td class="notes">${$l10n(`SDM.FXModule${m.purpose.charAt(0).toUpperCase()}${m.purpose.slice(1)}`)}</td></tr>`
    )
    .join('');
  return (
    `<fieldset class="sdm-fx-modules"><legend>${$l10n('SDM.FXModules')}</legend>` +
    `<p class="hint">${$l10n('SDM.FXModulesHint')}</p><table><tbody>${rows}</tbody></table></fieldset>`
  );
}

export class WtfAnimationsMenu extends foundry.applications.api.ApplicationV2 {
  static DEFAULT_OPTIONS = {
    id: 'sdm-wtf-animations',
    classes: ['sdm-wtf-animations'],
    window: {
      title: 'SDM.VisualImportTitle',
      icon: 'fa-solid fa-wand-magic-sparkles',
      resizable: true
    },
    position: { width: 560, height: 'auto' }
  };

  async _renderHTML() {
    const div = document.createElement('div');
    div.className = 'sdm-animations-import standard-form';
    const pack = await loadPresetPack();
    const count = pack ? countPack(pack) : 0;
    const version = pack?.version ?? '—';
    const preview = await previewPresets();
    div.innerHTML =
      effectModulesHTML() +
      `<p>${$l10n('SDM.VisualImportBody')}</p>` +
      `<p class="notes">${$fmt('SDM.VisualImportPack', { count, version })}</p>` +
      (preview ? `<p class="notes">${$fmt('SDM.VisualImportPreview', preview)}</p>` : '') +
      `<div class="form-footer"><button type="button" class="bright" data-action="import"${pack ? '' : ' disabled'}>` +
      `<i class="fa-solid fa-wand-magic-sparkles"></i> ${$l10n('SDM.VisualImportAdd')}</button>` +
      `<button type="button" data-action="reset"${pack ? '' : ' disabled'}>` +
      `<i class="fa-solid fa-rotate-left"></i> ${$l10n('SDM.VisualImportReset')}</button>` +
      `<button type="button" data-action="test">` +
      `<i class="fa-solid fa-play"></i> ${$l10n('SDM.VisualImportTest')}</button></div>`;
    return div;
  }

  _replaceHTML(result, content) {
    content.replaceChildren(result);
  }

  _onRender(context, options) {
    super._onRender?.(context, options);
    this.element.querySelector('[data-action="import"]')?.addEventListener('click', async event => {
      const button = event.currentTarget;
      button.disabled = true;
      await importPresets({ silent: false });
      button.disabled = false;
    });
    this.element.querySelector('[data-action="test"]')?.addEventListener('click', async event => {
      const button = event.currentTarget;
      button.disabled = true;
      await testVisualAnimation();
      button.disabled = false;
    });
    this.element.querySelector('[data-action="reset"]')?.addEventListener('click', async event => {
      const button = event.currentTarget;
      const confirmed = await DialogV2.confirm({
        window: { title: $l10n('SDM.VisualImportReset'), icon: 'fa-solid fa-rotate-left' },
        content: `<p>${$l10n('SDM.VisualImportResetConfirm')}</p>`,
        yes: { label: $l10n('SDM.VisualImportReset'), icon: 'fa-solid fa-rotate-left' },
        no: { label: $l10n('SDM.VisualImportLater') },
        rejectClose: false
      });
      if (!confirmed) return;
      button.disabled = true;
      await resetPresetPack();
      button.disabled = false;
    });
  }
}
