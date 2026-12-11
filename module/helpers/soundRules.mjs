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

import { ZONE_BANDS, measureTokens } from './zones.mjs';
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
export function damageSound(type, context = {}) {
  const list = DAMAGE_SOUNDS[type] ?? [];
  const fallback = soundRule(`damage.${type}`, list[0] ?? '');
  return resolveSound({ ...context, moment: context.moment ?? 'damage', damageType: type }, fallback);
}

/** A theme's cast sound. */
export function themeCast(theme, context = {}) {
  const fallback = soundRule(`theme.${theme}.cast`, themeSounds(theme).cast);
  return resolveSound({ ...context, moment: context.moment ?? 'cast', theme }, fallback);
}

/** A theme's impact sound. */
export function themeImpact(theme, context = {}) {
  const fallback = soundRule(`theme.${theme}.impact`, themeSounds(theme).impact);
  return resolveSound({ ...context, moment: context.moment ?? 'impact', theme }, fallback);
}

function themeSounds(theme) {
  return THEME_SOUNDS[theme] ?? THEME_SOUNDS.physical;
}

/** A weapon's sound, by what it is (a melee swing or a ranged shot). */
export function weaponSoundFor(kind, ranged = false, context = {}) {
  const table = ranged ? WEAPON_SOUNDS.ranged : WEAPON_SOUNDS.melee;
  const fallback = soundRule(`weapon.${ranged ? 'ranged' : 'melee'}.${kind}`, table[kind] ?? table[ranged ? 'generic' : 'slash']);
  return resolveSound(
    {
      ...context,
      moment: 'attack',
      attack: context.attack ?? (ranged ? 'ranged' : 'melee'),
      weaponKind: kind,
      weaponPresent: context.weaponPresent ?? true,
      range: context.range ?? (ranged ? '' : 'close')
    },
    fallback
  );
}

/** A moment's sound (deploy, recall, heal, light…). */
export function momentSound(key, context = {}) {
  const fallback = soundRule(`moment.${key}`, MOMENT_SOUNDS[key] ?? '');
  return resolveSound({ ...context, moment: context.moment ?? key }, fallback);
}

/** The rule's default, for the window's placeholder. */
export function soundRuleDefault(key) {
  return SOUND_RULES.get(key)?.default ?? '';
}

/* ------------------------------ context ------------------------------ */

/** The band of a distance, as a name (`close`…`long`). */
function bandName(index) {
  return ['close', 'short', 'medium', 'long'][index] ?? '';
}

/**
 * The band an attack is made at: the item's declared range when it has one, else the distance on the
 * grid (unarmed, an item without range, an NPC without an item), using the same zone limits the
 * system uses for distances.
 */
export function rangeBand({ item = null, source = null, target = null } = {}) {
  const declared = `${item?.system?.weapon?.range ?? item?.system?.range?.type ?? ''}`.trim().toLowerCase();
  if (declared) return declared;
  try {
    return bandName(ZONE_BANDS.indexOf(measureTokens(source, target)?.band));
  } catch {
    return '';
  }
}

const CONTEXT_FIELDS = [
  'moment',
  'actor',
  'attack',
  'weaponPresent',
  'weaponKind',
  'range',
  'damageType',
  'theme',
  // What a Use does (an array: heals, harms, status, effect, cure) and a form's direction
  'use',
  'form'
];

/** A condition is empty (any) or must match; arrays must contain the context's value. */
function ruleMatches(when = {}, context = {}) {
  for (const field of CONTEXT_FIELDS) {
    const wanted = when[field];
    if (wanted == null || wanted === '') continue;
    const actual = context[field];
    const wantedValues = Array.isArray(wanted) ? wanted.map(String) : null;
    const actualValues = Array.isArray(actual) ? actual.map(String) : null;
    if (wantedValues) {
      if (!wantedValues.every(value => (actualValues ?? [`${actual ?? ''}`]).includes(value))) return false;
    } else if (actualValues) {
      // A context with several values (what a Use does) matches the choice it includes
      if (!actualValues.includes(`${wanted}`)) return false;
    } else if (`${wanted}` !== `${actual ?? ''}`) {
      return false;
    }
  }
  const tags = (when.tags ?? []).map(String);
  if (tags.length) {
    const have = (context.tags ?? []).map(String);
    if (!tags.every(tag => have.includes(tag))) return false;
  }
  const features = (when.weaponFeatures ?? []).map(String);
  if (features.length) {
    const have = (context.weaponFeatures ?? []).map(String);
    if (!features.every(feature => have.includes(feature))) return false;
  }
  const statuses = (Array.isArray(when.status) ? when.status : [when.status]).filter(Boolean).map(String);
  if (statuses.length) {
    const have = (context.statuses ?? []).map(String);
    if (!statuses.every(status => have.includes(status))) return false;
  }
  return true;
}

/** The Referee's custom rules, in order. */
export function customSoundRules() {
  const rules = soundRules().rules;
  return Array.isArray(rules) ? rules : [];
}

/** The first custom rule that fits, by order, else the given fallback. */
export function resolveSound(context = {}, fallback = '') {
  for (const rule of customSoundRules()) {
    if (rule?.enabled === false || !rule?.sound) continue;
    if (ruleMatches(rule.when, context)) return rule.sound;
  }
  return fallback;
}
