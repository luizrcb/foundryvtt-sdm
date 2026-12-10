/**
 * Sound rules: what plays at each moment, and the Referee's overrides for it.
 *
 * The defaults are exactly the tables in helpers/visualThemes.mjs (PSFX when it is installed). A
 * Referee may replace any of them with another entry — a PSFX path, an SSE group, a file — and the
 * override is stored in the world setting `soundRules` as `{ [key]: value }`. An empty value means
 * "the default", so a world that never opens the configuration sounds like it always did.
 *
 * Every library is optional: these functions only choose a path; playing it is the integration's
 * business.
 */

import {
  DAMAGE_SOUNDS,
  MOMENT_SOUNDS,
  THEME_SOUNDS,
  VISUAL_THEMES,
  WEAPON_SOUNDS
} from './visualThemes.mjs';

const cap = value => `${value ?? ''}`.charAt(0).toUpperCase() + `${value ?? ''}`.slice(1);

const MELEE_KINDS = Object.keys(WEAPON_SOUNDS.melee);
const RANGED_KINDS = Object.keys(WEAPON_SOUNDS.ranged);
const MOMENTS = Object.keys(MOMENT_SOUNDS);

/** Every rule the configuration offers: its key, its label and the value used when it is empty. */
export const SOUND_RULE_GROUPS = [
  {
    id: 'damage',
    label: 'SDM.SoundRulesDamage',
    rows: Object.keys(DAMAGE_SOUNDS).map(type => ({
      key: `damage.${type}`,
      label: `SDM.DamageType.${type}`,
      default: DAMAGE_SOUNDS[type][0] ?? ''
    }))
  },
  {
    id: 'weapons',
    label: 'SDM.SoundRulesWeapons',
    rows: [
      ...MELEE_KINDS.map(kind => ({
        key: `weapon.melee.${kind}`,
        label: `SDM.SoundWeapon${cap(kind)}`,
        detail: 'SDM.SoundRuleMelee',
        default: WEAPON_SOUNDS.melee[kind]
      })),
      ...RANGED_KINDS.map(kind => ({
        key: `weapon.ranged.${kind}`,
        label: `SDM.SoundWeapon${cap(kind)}`,
        detail: 'SDM.SoundRuleRanged',
        default: WEAPON_SOUNDS.ranged[kind]
      }))
    ]
  },
  {
    id: 'themes',
    label: 'SDM.SoundRulesThemes',
    rows: VISUAL_THEMES.flatMap(theme => [
      {
        key: `theme.${theme}.cast`,
        label: `SDM.VisualTheme${cap(theme)}`,
        detail: 'SDM.SoundRuleCast',
        default: THEME_SOUNDS[theme]?.cast ?? THEME_SOUNDS.physical.cast
      },
      {
        key: `theme.${theme}.impact`,
        label: `SDM.VisualTheme${cap(theme)}`,
        detail: 'SDM.SoundRuleImpact',
        default: THEME_SOUNDS[theme]?.impact ?? THEME_SOUNDS.physical.impact
      }
    ])
  },
  {
    id: 'moments',
    label: 'SDM.SoundRulesMoments',
    rows: MOMENTS.map(key => ({
      key: `moment.${key}`,
      label: `SDM.SoundMoment${cap(key)}`,
      default: MOMENT_SOUNDS[key]
    }))
  }
];

/** Every rule by its key, for the configuration window. */
export const SOUND_RULES = new Map(
  SOUND_RULE_GROUPS.flatMap(group => group.rows.map(row => [row.key, row]))
);

/** The overrides the Referee saved (empty object when there are none). */
export function soundRules() {
  try {
    return game.settings.get('sdm', 'soundRules') ?? {};
  } catch {
    return {};
  }
}

/** The sound for a rule: the Referee's, else the default it was given. */
export function soundRule(key, fallback = '') {
  const value = `${soundRules()[key] ?? ''}`.trim();
  return value || fallback;
}

/** A damage type's hit sound. */
export function damageSound(type) {
  const list = DAMAGE_SOUNDS[type] ?? [];
  return soundRule(`damage.${type}`, list[0] ?? '');
}

/** A theme's cast sound. */
export function themeCast(theme) {
  return soundRule(`theme.${theme}.cast`, themeSounds(theme).cast);
}

/** A theme's impact sound. */
export function themeImpact(theme) {
  return soundRule(`theme.${theme}.impact`, themeSounds(theme).impact);
}

function themeSounds(theme) {
  return THEME_SOUNDS[theme] ?? THEME_SOUNDS.physical;
}

/** A weapon's sound, by what it is (a melee swing or a ranged shot). */
export function weaponSoundFor(kind, ranged = false) {
  const table = ranged ? WEAPON_SOUNDS.ranged : WEAPON_SOUNDS.melee;
  const fallback = table[kind] ?? table[ranged ? 'generic' : 'slash'];
  return soundRule(`weapon.${ranged ? 'ranged' : 'melee'}.${kind}`, fallback);
}

/** A moment's sound (deploy, recall, heal, light…). */
export function momentSound(key) {
  return soundRule(`moment.${key}`, MOMENT_SOUNDS[key] ?? '');
}

/** The rule's default, for the window's placeholder. */
export function soundRuleDefault(key) {
  return SOUND_RULES.get(key)?.default ?? '';
}
