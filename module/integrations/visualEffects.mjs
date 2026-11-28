import { $fmt, $l10n } from '../helpers/globalUtils.mjs';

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
    if (automatedAnimationsActive()) {
      const { setupAutomatedAnimations } = await import('./automatedAnimations.mjs');
      setupAutomatedAnimations();
      if (game.user.isGM) await promptPack();
    }
    if (game.modules.get('tokenmagic')?.active) {
      const { setupTokenMagic } = await import('./tokenMagic.mjs');
      setupTokenMagic();
    }
  });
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
  if (prompted === pack.version) return;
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
  for (const list of Object.values(data)) {
    if (!Array.isArray(list)) continue;
    for (const entry of list) delete entry.path;
  }
  const options = Object.fromEntries(Object.keys(entries).map(menu => [menu, true]));
  try {
    await manager.mergeMenus(data, options);
  } catch (error) {
    console.error(
      'SDM | The animation presets could not be merged into Automated Animations',
      error
    );
    if (!silent) ui.notifications.error($l10n('SDM.VisualImportMissing'));
    return false;
  }
  await game.settings.set('sdm', PACK_SETTING, pack.version);
  if (!silent) ui.notifications.info($fmt('SDM.VisualImportDone', { count }));
  return true;
}

/**
 * The Referee's button (Settings → Add WTF animations): the same merge, with what it will do and,
 * after it, how to change any animation in AA's own menus.
 */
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
    div.innerHTML =
      `<p>${$l10n('SDM.VisualImportBody')}</p>` +
      `<p class="notes">${$fmt('SDM.VisualImportPack', { count, version })}</p>` +
      `<div class="form-footer"><button type="button" class="bright" data-action="import"${pack ? '' : ' disabled'}>` +
      `<i class="fa-solid fa-wand-magic-sparkles"></i> ${$l10n('SDM.VisualImportAdd')}</button></div>`;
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
  }
}
