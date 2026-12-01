import { $l10n } from '../helpers/globalUtils.mjs';
import { damageTheme, guessVisualTheme, VISUAL_THEMES } from '../helpers/visualThemes.mjs';
import { isNoosphereLevel } from '../helpers/noosphere.mjs';
import { auraTheme, themeOfItem } from './sequencerEffects.mjs';
import { visualsOn } from './visualEffects.mjs';

/**
 * Gambit's FXMaster (optional), alongside the Sequencer animations, never in their place:
 * - Looks: particles on hazard regions, lingering and placed areas and visible auras (FXMaster region
 *   behaviors the Referee's game keeps in step), and on the Noösphere's levels (scene effects).
 * - Moments: a short scene filter for a critical hit, a heavy hit, an area's burst or (optionally)
 *   every hit — a shake, a flash of lightning, a tint of the damage's color.
 * - Weather: the Referee's picker in the WTF tab, for tables without Calendaria.
 * Each look and flash comes from the damage type's theme (helpers/visualThemes.mjs). The Referee sets
 * what plays where, how dense, and each theme's look and flash in the FXMaster menu.
 *
 * Regions where the Sequencer animations already play a loop (lingering areas, auras) default to
 * "only without animations", so the two don't stack; a region with the Referee's own FXMaster
 * behaviors is left alone.
 */

const MODULE = 'fxmaster';
const SETTING = 'fxmaster';
const PARTICLE_BEHAVIOR = `${MODULE}.particleEffectsRegion`;
const FILTER_BEHAVIOR = `${MODULE}.filterEffectsRegion`;
const FX_FLAG = 'fx'; // on our FXMaster behaviors: { sig }
const LOOK_FLAG = 'fxLook'; // on a hazard: '' (by its type), 'none' or a look
const NOOSPHERE_FLAG = 'fxNoosphere'; // on a scene: { sig, ids }
const CHANNEL = 'system.sdm';
const MOMENT_ACTION = 'sdmFxMoment';

/** The looks: FXMaster particles, each density a factor of the effect's own default. */
export const FX_LOOKS = {
  embers: [{ type: 'embers', options: { density: 1 } }],
  smoke: [{ type: 'fog', options: { density: 1.2, tint: '#4a4a4a' } }],
  ash: [{ type: 'embers', options: { density: 0.8, tint: '#3a3a3a' } }],
  frost: [{ type: 'snow', options: { density: 1 } }],
  toxic: [{ type: 'fog', options: { density: 1.4, tint: '#86c443' } }],
  acid: [{ type: 'bubbles', options: { density: 1.5, tint: '#a6e34a' } }],
  sparks: [{ type: 'stars', options: { density: 1.5, speed: 2, tint: '#7fe3ff' } }],
  glow: [{ type: 'stars', options: { density: 1.5, tint: '#fff1a8' } }],
  darkness: [{ type: 'fog', options: { density: 1.5, tint: '#2a1838' } }],
  haze: [{ type: 'fog', options: { density: 1.2, tint: '#a066ff' } }],
  void: [
    { type: 'fog', options: { density: 1.2, tint: '#140a24' } },
    { type: 'stars', options: { density: 1, tint: '#8a5cff' } }
  ],
  motes: [{ type: 'stars', options: { density: 1, speed: 0.5, tint: '#8ef0b0' } }],
  spores: [{ type: 'stars', options: { density: 1.2, speed: 0.3, tint: '#d9e36b' } }],
  dust: [{ type: 'fog', options: { density: 0.8, tint: '#a08a6a' } }],
  mist: [{ type: 'fog', options: { density: 1 } }],
  leaves: [{ type: 'autumnleaves', options: { density: 1 } }],
  dream: [
    { type: 'stars', options: { density: 0.8, speed: 0.4, tint: '#b48cff' } },
    { type: 'fog', options: { density: 0.6, tint: '#6b3bbf' } }
  ]
};

/** The flashes: short FXMaster scene filters. */
export const FX_FLASHES = {
  shake: [{ type: 'screenShake', options: { strength: 0.35, duration: 0.8 } }],
  lightning: [{ type: 'lightning', options: {} }],
  bloom: [{ type: 'bloom', options: {} }],
  warm: [{ type: 'color', options: { color: '#ff7a1a' } }],
  chill: [{ type: 'color', options: { color: '#8fd3ff' } }],
  sickly: [{ type: 'color', options: { color: '#86c443' } }],
  dark: [{ type: 'color', options: { color: '#3a2050', brightness: 0.7 } }],
  violet: [{ type: 'color', options: { color: '#a066ff' } }],
  verdant: [{ type: 'color', options: { color: '#5fbf5a' } }],
  soothing: [{ type: 'color', options: { color: '#8ef0b0' } }]
};

/** Each theme's look and flash until the Referee picks others ('' = none). */
const THEME_LOOKS = {
  fire: 'embers',
  cold: 'frost',
  acid: 'acid',
  poison: 'toxic',
  electric: 'sparks',
  radiant: 'glow',
  necrotic: 'darkness',
  psychic: 'haze',
  void: 'void',
  healing: 'motes',
  physical: '',
  tech: 'sparks',
  nature: 'spores'
};
const THEME_FLASHES = {
  fire: 'warm',
  cold: 'chill',
  acid: 'sickly',
  poison: 'sickly',
  electric: 'lightning',
  radiant: 'bloom',
  necrotic: 'dark',
  psychic: 'violet',
  void: 'dark',
  healing: 'soothing',
  physical: 'shake',
  tech: 'lightning',
  nature: 'verdant'
};

const INTENSITY = { light: 0.5, normal: 1, heavy: 1.6 };
// Where a look plays: never, always, or only while the world's Sequencer animations are off
const MODES = ['off', 'always', 'fallback'];
const PLACES = ['hazards', 'lingering', 'areas', 'auras'];
const MOMENTS = ['critical', 'heavy', 'areas', 'hits'];
const FLASH_MS = 900;

const DEFAULTS = {
  hazards: 'always',
  lingering: 'fallback',
  areas: 'fallback',
  auras: 'fallback',
  noosphere: 'dream',
  weather: true,
  intensity: 'normal',
  moments: { critical: true, heavy: true, areas: true, hits: false },
  looks: {},
  flashes: {}
};

/** FXMaster is there (its region behaviors and API). */
export function fxActive() {
  return !!game.modules.get(MODULE)?.active && !!CONFIG.fxmaster?.particleEffects;
}

/** The Referee's choices, filled in with the defaults. */
export function fxConfig() {
  let stored = {};
  try {
    stored = game.settings.get('sdm', SETTING) ?? {};
  } catch {
    stored = {};
  }
  return {
    ...DEFAULTS,
    ...stored,
    moments: { ...DEFAULTS.moments, ...(stored.moments ?? {}) },
    looks: { ...THEME_LOOKS, ...(stored.looks ?? {}) },
    flashes: { ...THEME_FLASHES, ...(stored.flashes ?? {}) }
  };
}

const isActiveGM = () => game.user.isGM && game.users.activeGM?.isSelf;
const fxApi = () => game.modules.get(MODULE)?.api ?? null;
const lookLabel = look => $l10n(`SDM.FXLook${cap(look)}`);
const flashLabel = flash => $l10n(`SDM.FXFlash${cap(flash)}`);
const validLook = look => (look && FX_LOOKS[look] ? look : '');
const validFlash = flash => (flash && FX_FLASHES[flash] ? flash : '');
const cap = text => `${text.charAt(0).toUpperCase()}${text.slice(1)}`;

/** A place's mode says it plays now. */
function placeOn(mode) {
  if (mode === 'always') return true;
  return mode === 'fallback' && !visualsOn();
}

/** Choices for a select, sorted by name after the leading ones. */
function sortedChoices(first, keys, label) {
  return {
    ...first,
    ...Object.fromEntries(keys.map(key => [key, label(key)]).sort((a, b) => a[1].localeCompare(b[1], game.i18n.lang)))
  };
}

/* -------------------------------------------- */
/*  Effect options                              */
/* -------------------------------------------- */

/** A number kept within the effect parameter's range. */
function clampParam(param, value) {
  let n = Number(value);
  if (!Number.isFinite(n)) return undefined;
  if (Number.isFinite(param?.min)) n = Math.max(param.min, n);
  if (Number.isFinite(param?.max)) n = Math.min(param.max, n);
  return n;
}

/**
 * One effect's options read against FXMaster's own parameters (unknown ones dropped): densities as a
 * factor of the default, scaled; colors applied. `full` starts from every parameter's default.
 */
function effectOptions(kind, entry, scale = 1, { full = false } = {}) {
  const db = kind === 'filter' ? CONFIG.fxmaster?.filterEffects : CONFIG.fxmaster?.particleEffects;
  const params = db?.[entry.type]?.parameters ?? null;
  if (!params) return null;
  const options = {};
  if (full) {
    for (const [key, param] of Object.entries(params)) {
      if (param?.value === undefined || typeof param.value === 'function') continue;
      options[key] = foundry.utils.deepClone(param.value);
    }
  }
  for (const [key, value] of Object.entries(entry.options ?? {})) {
    const param = params[key];
    if (!param) continue;
    if (key === 'density') options.density = clampParam(param, (Number(param.value) || 0.5) * value * scale);
    else if (param.type === 'color') options[key] = { value, apply: true };
    else if (typeof value === 'number') options[key] = clampParam(param, value);
    else options[key] = value;
  }
  // Seen from above, as our maps are (when the effect can)
  if (params.topDown) options.topDown = true;
  return options;
}

/** The look's FXMaster region behavior data (one behavior holds every particle of the look). */
function regionBehaviorSystem(look, scale) {
  const system = {};
  for (const entry of FX_LOOKS[look] ?? []) {
    const options = effectOptions('particle', entry, scale);
    if (!options) continue;
    system[`${entry.type}_enabled`] = true;
    for (const [key, value] of Object.entries(options)) {
      if (value && typeof value === 'object') {
        system[`${entry.type}_${key}`] = value.value;
        system[`${entry.type}_${key}_apply`] = value.apply;
      } else if (value !== undefined) system[`${entry.type}_${key}`] = value;
    }
  }
  return Object.keys(system).length ? system : null;
}

/* -------------------------------------------- */
/*  Regions                                     */
/* -------------------------------------------- */

/**
 * A hazard region's look: the one picked on a hazard, else its damage type's (or its name's).
 * null when a hazard says none.
 */
function hazardLook(region, config) {
  for (const behavior of region.behaviors ?? []) {
    if (behavior.type !== 'hazard' || behavior.disabled) continue;
    const own = `${behavior.getFlag('sdm', LOOK_FLAG) ?? ''}`;
    if (own === 'none') return null;
    if (validLook(own)) return own;
    const theme = guessVisualTheme(
      `${region.name ?? ''} ${behavior.name ?? ''} ${behavior.system?.condition ?? ''}`,
      '',
      [],
      { hint: behavior.system?.damageType ?? '', fallback: '' }
    );
    const look = theme ? validLook(config.looks[theme]) : '';
    if (look) return look;
  }
  return '';
}

function documentOf(uuid) {
  try {
    return uuid ? fromUuidSync(uuid) : null;
  } catch {
    return null;
  }
}

/** The look a region should have now ('' for none). */
function regionLook(region) {
  const config = fxConfig();
  const area = region.getFlag('sdm', 'area');
  if (area) {
    if (!placeOn(area.linger ? config.lingering : config.areas)) return '';
    // A hazard's own pick wins; else the item's theme, else the hazard's type (a drawn area)
    const picked = hazardLook(region, { ...config, looks: {} });
    if (picked === null) return '';
    if (picked) return picked;
    const item = documentOf(area.item);
    if (item) return validLook(config.looks[themeOfItem(item, area.kind)]);
    return hazardLook(region, config) || '';
  }
  const aura = region.getFlag('sdm', 'auraRegion');
  if (aura) {
    if (!placeOn(config.auras)) return '';
    const effect = documentOf(aura.effect);
    if (!effect?.system?.aura?.showRadius) return '';
    return validLook(config.looks[auraTheme(effect)]);
  }
  if (!placeOn(config.hazards)) return '';
  return hazardLook(region, config) || '';
}

/** Bring a region's FXMaster behaviors in step with its look (the Referee's game). */
async function syncRegion(region) {
  if (!fxActive() || !isActiveGM() || !region?.parent?.regions?.has(region.id)) return;
  const behaviors = [...(region.behaviors ?? [])];
  const own = behaviors.filter(b => b.getFlag('sdm', FX_FLAG));
  // The Referee's own FXMaster behaviors on it: theirs to run
  const theirs = behaviors.some(b => !b.getFlag('sdm', FX_FLAG) && (b.type === PARTICLE_BEHAVIOR || b.type === FILTER_BEHAVIOR));
  const config = fxConfig();
  const look = theirs ? '' : regionLook(region);
  const sig = look ? `${look}|${config.intensity}|${JSON.stringify(FX_LOOKS[look])}` : '';
  if (!look && !own.length) return;
  if (look && own.length === 1 && own[0].getFlag('sdm', FX_FLAG)?.sig === sig) return;
  if (own.length) await region.deleteEmbeddedDocuments('RegionBehavior', own.map(b => b.id));
  if (!look) return;
  const system = regionBehaviorSystem(look, INTENSITY[config.intensity] ?? 1);
  if (!system) return;
  await region.createEmbeddedDocuments('RegionBehavior', [
    { name: `WTF: ${lookLabel(look)}`, type: PARTICLE_BEHAVIOR, system, flags: { sdm: { [FX_FLAG]: { sig } } } }
  ]);
}

const pending = new Map();

/** Run a sync a moment later (a burst of updates is synced once). */
function later(key, run) {
  if (!fxActive() || !isActiveGM()) return;
  clearTimeout(pending.get(key));
  pending.set(
    key,
    setTimeout(() => {
      pending.delete(key);
      run().catch(error => console.warn('SDM | FXMaster look failed', error));
    }, 150)
  );
}

const scheduleRegion = region => region?.id && later(region.uuid, () => syncRegion(region));

/** A hazard's config gets a Look select (the Referee's, with FXMaster active). */
function onRenderBehaviorConfig(app, element) {
  const behavior = app.document;
  if (behavior?.type !== 'hazard' || !game.user.isGM || !fxActive()) return;
  const root = element instanceof HTMLElement ? element : element?.[0];
  if (!root || root.querySelector(`[name="flags.sdm.${LOOK_FLAG}"]`)) return;
  const anchor = root.querySelector('[name="system.damageType"]')?.closest('.form-group');
  if (!anchor) return;
  const current = `${behavior.getFlag('sdm', LOOK_FLAG) ?? ''}`;
  const choices = sortedChoices({ '': $l10n('SDM.FXLookAuto'), none: $l10n('SDM.FXLookNone') }, Object.keys(FX_LOOKS), lookLabel);
  const group = document.createElement('div');
  group.className = 'form-group';
  group.innerHTML =
    `<label>${$l10n('SDM.FXLook')}</label><div class="form-fields">${selectHTML(`flags.sdm.${LOOK_FLAG}`, choices, current)}</div>` +
    `<p class="hint">${$l10n('SDM.FXLookHint')}</p>`;
  anchor.after(group);
}

/* -------------------------------------------- */
/*  The Noösphere                               */
/* -------------------------------------------- */

/** The scene's Noösphere levels get the chosen look (FXMaster scene effects limited to those levels). */
async function syncNoosphere(scene) {
  const api = fxApi()?.effects;
  if (!fxActive() || !isActiveGM() || !scene || !api) return;
  const config = fxConfig();
  const levels = [...(scene.levels ?? [])].filter(isNoosphereLevel).map(level => level.id);
  const look = levels.length ? validLook(config.noosphere) : '';
  const sig = look ? `${look}|${config.intensity}|${levels.join(',')}|${JSON.stringify(FX_LOOKS[look])}` : '';
  const stored = scene.getFlag('sdm', NOOSPHERE_FLAG) ?? null;
  if ((stored?.sig ?? '') === sig) return;
  if (stored?.ids) await api.stop({ particles: stored.ids.particles ?? [], filters: stored.ids.filters ?? [], scene, skipFading: true });
  if (!look) {
    if (stored) await scene.unsetFlag('sdm', NOOSPHERE_FLAG);
    return;
  }
  const scale = INTENSITY[config.intensity] ?? 1;
  const particles = FX_LOOKS[look]
    .map((entry, index) => {
      const options = effectOptions('particle', entry, scale, { full: true });
      return options ? { id: `apiMacro_sdmNoosphere${index}_p`, type: entry.type, options: { ...options, levels } } : null;
    })
    .filter(Boolean);
  const ids = particles.length ? await api.play({ particles, scene, skipFading: true }) : null;
  await scene.setFlag('sdm', NOOSPHERE_FLAG, { sig, ids: ids || { particles: [], filters: [] } });
}

const scheduleNoosphere = scene => scene && later(`noosphere:${scene.id}`, () => syncNoosphere(scene));

/* -------------------------------------------- */
/*  Moments                                     */
/* -------------------------------------------- */

const running = new Set();

/** Play a flash on a scene for a moment, then take it off (the Referee's game). */
async function playFlash(scene, flash) {
  const api = fxApi()?.effects;
  if (!api || !scene || !FX_FLASHES[flash] || running.has(scene.id)) return;
  running.add(scene.id);
  try {
    const filters = FX_FLASHES[flash]
      .map((entry, index) => {
        const options = effectOptions('filter', entry, 1, { full: true });
        return options ? { id: `apiMacro_sdmFlash${index}_f`, type: entry.type, options } : null;
      })
      .filter(Boolean);
    if (!filters.length) return;
    const ids = await api.play({ filters, scene });
    await new Promise(resolve => setTimeout(resolve, FLASH_MS));
    if (ids) await api.stop({ ...ids, scene });
  } finally {
    running.delete(scene.id);
  }
}

/** A moment on the viewed scene: played by the Referee's game (scene effects are theirs to change). */
function moment(flash) {
  const scene = canvas?.scene;
  if (!fxActive() || !scene || !validFlash(flash)) return;
  if (isActiveGM()) playFlash(scene, flash).catch(error => console.warn('SDM | FXMaster flash failed', error));
  else game.socket.emit(CHANNEL, { action: MOMENT_ACTION, sceneId: scene.id, flash });
}

const themeFlash = (theme, config) => validFlash(config.flashes[theme]);

function onAttack({ critical, hits, item } = {}) {
  if (!hits && !critical) return;
  const config = fxConfig();
  const theme = item ? themeOfItem(item) : 'physical';
  if (critical && config.moments.critical) return moment(themeFlash(theme, config) || 'shake');
  if (config.moments.hits) moment(themeFlash(theme, config));
}

function onDamageApplied({ actor, amount = 0, healing = false, sourceTheme = '', sourceDamageType = '' } = {}) {
  if (healing || !(amount > 0)) return;
  const config = fxConfig();
  const max = Number(actor?.system?.life?.max) || 0;
  // Half a creature's life or more at once
  if (config.moments.heavy && max > 0 && amount >= max / 2) return moment('shake');
  // Every hit: one with no attack before it (a hazard, a trap), by its damage type
  if (config.moments.hits && !sourceTheme && sourceDamageType) moment(themeFlash(damageTheme(sourceDamageType), config));
}

function onAreaPlaced({ item } = {}) {
  if (!item || !fxConfig().moments.areas) return;
  moment(themeFlash(themeOfItem(item), fxConfig()));
}

/* -------------------------------------------- */
/*  Weather                                     */
/* -------------------------------------------- */

/** The weather picker shows: FXMaster on, the Referee wants it, and no Calendaria to keep the weather. */
export function weatherPickerOn() {
  return game.user.isGM && fxActive() && !!fxApi()?.presets && fxConfig().weather && !game.modules.get('calendaria')?.active;
}

/** FXMaster's weather presets, by name (ours where we have one). */
export function weatherChoices() {
  const names = fxApi()?.presets?.listValid?.() ?? [];
  return sortedChoices({ '': $l10n('SDM.FXWeatherClear') }, names, name => {
    const key = `SDM.FXWeather${cap(name)}`;
    return game.i18n.has(key) ? $l10n(key) : cap(name);
  });
}

/** The weather playing on a scene ('' for none). */
export function currentWeather(scene = canvas?.scene) {
  try {
    return fxApi()?.presets?.listActive?.({ scene })?.[0] ?? '';
  } catch {
    return '';
  }
}

/** Change the scene's weather (none to clear it). */
export async function setWeather(name, scene = canvas?.scene) {
  const presets = fxApi()?.presets;
  if (!presets || !scene) return;
  await presets.switch(name || null, { scene, silent: false });
}

/* -------------------------------------------- */
/*  Settings                                    */
/* -------------------------------------------- */

function selectHTML(name, choices, current) {
  const esc = foundry.utils.escapeHTML;
  return (
    `<select name="${name}">` +
    Object.entries(choices)
      .map(([value, label]) => `<option value="${esc(value)}"${value === current ? ' selected' : ''}>${esc(label)}</option>`)
      .join('') +
    '</select>'
  );
}

/** The Referee's FXMaster menu: where looks and moments play, and each theme's look and flash. */
export class FxMasterConfig extends foundry.applications.api.ApplicationV2 {
  static DEFAULT_OPTIONS = {
    id: 'sdm-fxmaster-config',
    tag: 'form',
    classes: ['sdm-fxmaster-config', 'standard-form'],
    window: { title: 'SDM.FXConfigTitle', icon: 'fa-solid fa-cloud-sun-rain', resizable: true },
    position: { width: 540, height: 680 },
    form: { handler: FxMasterConfig.#onSubmit, closeOnSubmit: true }
  };

  static async #onSubmit(event, form, formData) {
    const data = foundry.utils.expandObject(formData.object);
    const value = { intensity: INTENSITY[data.intensity] ? data.intensity : 'normal' };
    for (const place of PLACES) value[place] = MODES.includes(data[place]) ? data[place] : DEFAULTS[place];
    value.noosphere = validLook(data.noosphere);
    value.weather = !!data.weather;
    value.moments = Object.fromEntries(MOMENTS.map(key => [key, !!data.moments?.[key]]));
    value.looks = Object.fromEntries(VISUAL_THEMES.map(theme => [theme, validLook(data.looks?.[theme])]));
    value.flashes = Object.fromEntries(VISUAL_THEMES.map(theme => [theme, validFlash(data.flashes?.[theme])]));
    await game.settings.set('sdm', SETTING, value);
  }

  async _renderHTML() {
    const config = fxConfig();
    const group = (label, field, hint = '') =>
      `<div class="form-group"><label>${label}</label><div class="form-fields">${field}</div>` +
      (hint ? `<p class="hint">${hint}</p>` : '') +
      '</div>';
    const checkbox = (name, checked) => `<input type="checkbox" name="${name}"${checked ? ' checked' : ''}>`;
    const modes = Object.fromEntries(MODES.map(mode => [mode, $l10n(`SDM.FXMode${cap(mode)}`)]));
    const none = { '': $l10n('SDM.FXLookNone') };
    const looks = sortedChoices(none, Object.keys(FX_LOOKS), lookLabel);
    const flashes = sortedChoices(none, Object.keys(FX_FLASHES), flashLabel);
    const intensities = Object.fromEntries(Object.keys(INTENSITY).map(key => [key, $l10n(`SDM.FXIntensity${cap(key)}`)]));
    const themeRows = VISUAL_THEMES.map(theme =>
      group(
        $l10n(`SDM.VisualTheme${cap(theme)}`),
        selectHTML(`looks.${theme}`, looks, config.looks[theme] ?? '') + selectHTML(`flashes.${theme}`, flashes, config.flashes[theme] ?? '')
      )
    ).join('');
    // Each section folds on its title
    const section = (title, body) =>
      `<details class="sdm-fx-section" open><summary>${$l10n(title)}</summary>${body}</details>`;
    const div = document.createElement('div');
    div.className = 'scrollable';
    div.innerHTML =
      (fxActive() ? '' : `<p class="notification warning">${$l10n('SDM.FXNeedFxMaster')}</p>`) +
      section(
        'SDM.FXLooks',
        `<p class="hint">${$l10n('SDM.FXLooksHint')}</p>` +
          PLACES.map(place => group($l10n(`SDM.FXPlace${cap(place)}`), selectHTML(place, modes, config[place]))).join('') +
          group($l10n('SDM.FXPlaceNoosphere'), selectHTML('noosphere', looks, validLook(config.noosphere))) +
          group($l10n('SDM.FXIntensity'), selectHTML('intensity', intensities, config.intensity))
      ) +
      section(
        'SDM.FXMoments',
        `<p class="hint">${$l10n('SDM.FXMomentsHint')}</p>` +
          MOMENTS.map(key => group($l10n(`SDM.FXMoment${cap(key)}`), checkbox(`moments.${key}`, config.moments[key]))).join('')
      ) +
      section('SDM.FXThemes', `<p class="hint">${$l10n('SDM.FXThemesHint')}</p>${themeRows}`) +
      section('SDM.FXWeatherTitle', group($l10n('SDM.FXWeatherPicker'), checkbox('weather', config.weather), $l10n('SDM.FXWeatherPickerHint')));
    // Save stays in view below the sections, which scroll
    const footer = document.createElement('footer');
    footer.className = 'form-footer';
    footer.innerHTML = `<button type="submit"><i class="fa-solid fa-floppy-disk" inert></i> ${$l10n('SDM.FXSave')}</button>`;
    return [div, footer];
  }

  _replaceHTML(result, content) {
    content.replaceChildren(...result);
  }
}

/** Every region and Noösphere again (the Referee changed the looks, or the animations went on or off). */
export function syncAll() {
  if (ui.wtf?.rendered) ui.wtf.render();
  if (!fxActive() || !isActiveGM()) return;
  for (const scene of game.scenes) {
    for (const region of scene.regions) scheduleRegion(region);
    scheduleNoosphere(scene);
  }
}

/** The setting and its menu (call on init). */
export function registerFxMasterSettings() {
  game.settings.register('sdm', SETTING, {
    scope: 'world',
    config: false,
    type: Object,
    default: {},
    onChange: () => syncAll()
  });
  game.settings.registerMenu('sdm', 'fxmasterLooks', {
    name: 'SDM.FXConfigTitle',
    hint: 'SDM.FXConfigHint',
    label: 'SDM.FXConfigLabel',
    icon: 'fa-solid fa-cloud-sun-rain',
    type: FxMasterConfig,
    restricted: true
  });
}

/** The listeners (call on ready). */
export function setupFxMaster() {
  if (!game.modules.get(MODULE)?.active) return;
  Hooks.on('renderRegionBehaviorConfig', onRenderBehaviorConfig);
  for (const hook of ['createRegion', 'updateRegion']) Hooks.on(hook, region => scheduleRegion(region));
  for (const hook of ['createRegionBehavior', 'updateRegionBehavior', 'deleteRegionBehavior']) {
    Hooks.on(hook, behavior => {
      // Ours changing is the sync itself
      if (behavior.getFlag?.('sdm', FX_FLAG)) return;
      scheduleRegion(behavior.parent);
    });
  }
  // An aura shown or hidden: its regions again
  Hooks.on('updateActiveEffect', effect => {
    if (!effect.system?.aura || !isActiveGM()) return;
    for (const scene of game.scenes) {
      for (const region of scene.regions) if (region.getFlag('sdm', 'auraRegion')?.effect === effect.uuid) scheduleRegion(region);
    }
  });
  for (const hook of ['createLevel', 'updateLevel', 'deleteLevel']) Hooks.on(hook, level => scheduleNoosphere(level.parent));
  Hooks.on('sdm.visualsChanged', syncAll);
  Hooks.on('sdm.attack', onAttack);
  Hooks.on('sdm.damageApplied', onDamageApplied);
  Hooks.on('sdm.areaPlaced', onAreaPlaced);
  Hooks.on('canvasReady', () => ui.wtf?.rendered && ui.wtf.render());
  game.socket.on(CHANNEL, message => {
    if (message?.action !== MOMENT_ACTION || !isActiveGM()) return;
    playFlash(game.scenes.get(message.sceneId), message.flash).catch(error => console.warn('SDM | FXMaster flash failed', error));
  });
  syncAll();
}
