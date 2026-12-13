/**
 * What will play for an item: the conditions its attack and its damage give the sound rules, and the
 * sound that wins (the item's own Sound, a custom rule, the rule field or the library default).
 *
 * This is the answer to "which values do I type in Sound rules?": the table shows the exact context
 * a rule matches, with the fields the editor offers, so a Referee can copy them instead of guessing.
 */

import { declaredDamageType } from '../helpers/damage.mjs';
import { $l10n } from '../helpers/globalUtils.mjs';
import { isUnarmedDamageItem } from '../helpers/itemUtils.mjs';
import {
  DAMAGE_SOUNDS,
  THEME_SOUNDS,
  WEAPON_SOUNDS,
  itemEffectSource,
  itemVisualTheme,
  weaponAttackKind,
  weaponEnergy
} from '../helpers/visualThemes.mjs';
import {
  addCustomSoundRule,
  matchedSoundRule,
  rangeBand,
  soundRule,
  soundRules
} from '../helpers/soundRules.mjs';
import { presetItemSound } from '../integrations/sequencerEffects.mjs';
import { ssePath } from '../integrations/sse.mjs';

const { DialogV2 } = foundry.applications.api;
const esc = value => foundry.utils.escapeHTML(`${value ?? ''}`);
const list = value => [...(value ?? [])].map(String);

function actorInfo(item) {
  const actor = item?.actor ?? null;
  return {
    actor: `${actor?.type ?? ''}`,
    tags: list(actor?.system?.tags)
  };
}

function rangedWeapon(item) {
  const range = `${item?.system?.weapon?.range ?? ''}`.trim().toLowerCase();
  return !!range && range !== 'close';
}

function isPower(item) {
  return item?.system?.type === 'power' || (Array.isArray(item?.system?.powers) && item.system.powers.length > 0);
}

function isUnarmed(item) {
  return isUnarmedDamageItem(item) || `${item?.name ?? ''}` === 'Unarmed Damage';
}

/** The item's own sound, then the preset pack, then a custom rule, then the field, then the library. */
function resolveCase({ key, fallback, context, ownSound = '', ownLabel = 'sound', preset = '' }) {
  if (ownSound) return { sound: ownSound, source: 'item', ownLabel };
  if (preset) return { sound: preset, source: 'preset' };
  const match = matchedSoundRule(context);
  if (match) return { sound: match.sound, source: 'custom', index: match.index + 1 };
  const field = `${soundRules()[key] ?? ''}`.trim();
  if (field) return { sound: field, source: 'field' };
  const sound = soundRule(key, fallback);
  return { sound, source: sound ? 'default' : 'none' };
}

/** The fields each default key is chosen by: with no rule, only these can change the sound. */
const KEY_FIELDS = {
  damage: ['damageType'],
  weapon: ['attack', 'weaponKind'],
  theme: ['theme'],
  moment: []
};

/** The context field a rule condition reads (the rules name the damage a Use does by its statuses). */
const CONTEXT_FIELD = { status: 'statuses' };

/**
 * The fields that decided a row's sound: the conditions of the rule that won, else the fields its
 * default key is made of. Anything else cannot change what plays, so it is not shown.
 */
function decidedBy(data) {
  if (data.source === 'custom') {
    const match = matchedSoundRule(data.context);
    if (match) return new Set(['moment', ...Object.keys(match.rule.when ?? {})]);
  }
  return new Set(['moment', ...(KEY_FIELDS[`${data.key}`.split('.')[0]] ?? [])]);
}

function conditions(context, { fields, rangeUnknown = false }) {
  const lines = [];
  const add = (key, value) => {
    if (value == null || value === '' || (Array.isArray(value) && !value.length)) return;
    lines.push(`${key}=${Array.isArray(value) ? value.join(',') : value}`);
  };
  add('moment', context.moment);
  for (const key of ['actor', 'attack', 'range', 'damageType', 'theme', 'itemType', 'gearType', 'weaponPresent', 'weaponKind', 'weaponFeatures', 'tags', 'use', 'form', 'status']) {
    if (!fields.has(key)) continue;
    if (key === 'range' && rangeUnknown) lines.push(`range=(${$l10n('SDM.SoundExplainRange')})`);
    else if (key === 'weaponPresent') {
      if (context.weaponPresent) add('weaponPresent', 'true');
    } else add(key, context[CONTEXT_FIELD[key] ?? key]);
  }
  return lines;
}

/** The context as a custom rule's `when`: only the fields that decided the sound. */
function ruleWhen(context, fields) {
  const when = {};
  for (const field of fields) {
    const value = context[CONTEXT_FIELD[field] ?? field];
    if (value == null || value === '' || (Array.isArray(value) && !value.length)) continue;
    when[field] = Array.isArray(value) ? [...value] : value;
  }
  return when;
}

function attackCase(item) {
  const source = itemEffectSource(item);
  const { actor, tags } = actorInfo(item);
  const features = list(item?.system?.features);
  const ranged = rangedWeapon(item) || ['gun', 'laser', 'arrow'].includes(source.kind);
  const kind = isUnarmed(item) ? (ranged ? 'arrow' : 'slash') : weaponAttackKind(item, ranged);
  const table = WEAPON_SOUNDS[ranged ? 'ranged' : 'melee'];
  const fallback = table[kind] ?? table[ranged ? 'generic' : 'slash'];
  const key = `weapon.${ranged ? 'ranged' : 'melee'}.${kind}`;
  const range = rangeBand({ item });
  const damageType = declaredDamageType(item) || (isUnarmed(item) ? `${item.actor?.system?.damage_type ?? ''}` : '');
  const context = {
    moment: 'attack',
    actor,
    tags,
    attack: ranged ? 'ranged' : 'melee',
    range,
    damageType,
    weaponPresent: true,
    weaponKind: kind,
    weaponFeatures: features
  };
  return {
    label: $l10n('SDM.SoundRuleMomentAttack'),
    key,
    context,
    rangeUnknown: !range,
    ...resolveCase({ key, fallback, context, ownSound: source.sound, preset: presetItemSound(item.name) })
  };
}

function castCase(item) {
  const source = itemEffectSource(item);
  const theme = itemVisualTheme(item, { kind: 'power' }) || 'physical';
  const key = `theme.${theme}.cast`;
  const fallback = THEME_SOUNDS[theme]?.cast ?? THEME_SOUNDS.physical.cast;
  // A power's cast is announced without the attack's context (a cast from the sheet or a card)
  const context = { moment: 'cast', theme };
  return {
    label: $l10n('SDM.SoundExplainCast'),
    key,
    context,
    rangeUnknown: false,
    ...resolveCase({ key, fallback, context, ownSound: source.sound, preset: presetItemSound(item.name) })
  };
}

function damageCase(item) {
  const source = itemEffectSource(item);
  const { actor, tags } = actorInfo(item);
  const features = list(item?.system?.features);
  const type = declaredDamageType(item) || source.damageType;
  const theme = source.theme || itemVisualTheme(item);
  const ownSound = source.damageSound || source.sound;
  const ownLabel = source.damageSound ? 'damageSound' : 'sound';
  const context = {
    moment: 'damage',
    actor,
    tags,
    damageType: type,
    weaponKind: source.kind,
    weaponFeatures: features
  };
  let key;
  let fallback;
  if (type) {
    key = `damage.${type}`;
    fallback = DAMAGE_SOUNDS[type]?.[0] ?? '';
  } else {
    key = `theme.${theme}.impact`;
    fallback = THEME_SOUNDS[theme]?.impact ?? THEME_SOUNDS.physical.impact;
  }
  return {
    label: $l10n('SDM.SoundRulesDamage'),
    key,
    context,
    rangeUnknown: false,
    ...resolveCase({ key, fallback, context, ownSound, ownLabel })
  };
}

function sourceName(data) {
  switch (data.source) {
    case 'item':
      return data.ownLabel === 'damageSound' ? $l10n('SDM.VisualDamageSound') : $l10n('SDM.VisualSound');
    case 'preset':
      return $l10n('SDM.SoundExplainPreset');
    case 'custom':
      return `${$l10n('SDM.SoundExplainRule')} ${data.index}`;
    case 'field':
      return $l10n('SDM.SoundExplainField');
    case 'default':
      return $l10n('SDM.SoundExplainDefault');
    default:
      return $l10n('SDM.SoundExplainNone');
  }
}

function preview(sound) {
  if (!sound) return;
  // An exact SSE id (`sse.misc.teleport.02`) is a catalogue id, not a database path: play its file
  const file = ssePath(sound) || sound;
  if (globalThis.Sequencer?.Database) {
    try {
      return new Sequence().sound().file(file).globalSound().play({ local: true });
    } catch (error) {
      console.warn('SDM | the sound preview failed', error);
    }
  }
  if (file.includes('/')) return foundry.audio.AudioHelper.play({ src: file, volume: 0.8 }, false);
  return null;
}

/** The explainer window for an item: attack, damage (and a power's cast). */
export function openSoundExplain(item) {
  if (!item) return null;
  const cases = [];
  if (isPower(item)) cases.push(castCase(item));
  else cases.push(attackCase(item));
  cases.push(damageCase(item));

  const rows = cases
    .map((data, index) => {
      const fields = decidedBy(data);
      const cond = conditions(data.context, { fields, rangeUnknown: data.rangeUnknown }).map(esc).join('<br>');
      const sound = `${data.sound ?? ''}`;
      const play = sound
        ? `<button type="button" class="sdm-icon-button" data-sound="${esc(sound)}" data-tooltip="${esc($l10n('SDM.SoundRulePlay'))}" aria-label="${esc($l10n('SDM.SoundRulePlay'))}"><i class="fa-solid fa-play" inert></i></button>`
        : '';
      const canCreate =
        sound &&
        data.source !== 'item' &&
        data.source !== 'preset' &&
        ['attack', 'damage'].includes(data.context.moment);
      const create = canCreate
        ? `<button type="button" class="sdm-icon-button" data-create-rule="${index}" data-tooltip="${esc($l10n('SDM.SoundExplainCreate'))}" aria-label="${esc($l10n('SDM.SoundExplainCreate'))}"><i class="fa-solid fa-plus" inert></i></button>`
        : '';
      return (
        `<tr><td><strong>${esc(data.label)}</strong><br><code>${esc(data.key)}</code></td>` +
        `<td><code>${cond}</code></td>` +
        `<td>${play}${create} ${esc(sourceName(data))}<br><code>${sound ? esc(sound) : '—'}</code></td></tr>`
      );
    })
    .join('');

  const notes = [$l10n('SDM.SoundExplainHint')];
  if (!isPower(item) && weaponEnergy(item)) notes.push($l10n('SDM.SoundExplainTech'));
  const html =
    `<p class="notes">${notes.map(esc).join('<br>')}</p>` +
    `<table class="sdm-sound-explain"><thead><tr>` +
    `<th>${esc($l10n('SDM.SoundExplainMoment'))}</th>` +
    `<th>${esc($l10n('SDM.SoundExplainConditions'))}</th>` +
    `<th>${esc($l10n('SDM.SoundRuleSound'))}</th>` +
    `</tr></thead><tbody>${rows}</tbody></table>`;

  const dialog = new DialogV2({
    classes: ['sdm', 'sdm-sound-explain-dialog'],
    window: { title: `${$l10n('SDM.SoundExplain')} · ${item.name}`, resizable: true },
    position: { width: 760 },
    content: html,
    buttons: [
      {
        action: 'rules',
        label: $l10n('SDM.SoundConfigLabel'),
        callback: async () => {
          const { default: SoundConfig } = await import('./sound-config.mjs');
          SoundConfig.open();
        }
      },
      { action: 'close', label: 'Close', default: true, callback: () => {} }
    ]
  });

  dialog.render({ force: true }).then(() => {
    for (const button of dialog.element?.querySelectorAll('button[data-sound]') ?? []) {
      button.addEventListener('click', event => {
        event.preventDefault();
        preview(button.dataset.sound);
      });
    }
    for (const button of dialog.element?.querySelectorAll('button[data-create-rule]') ?? []) {
      button.addEventListener('click', async event => {
        event.preventDefault();
        const data = cases[Number(button.dataset.createRule)];
        if (!data) return;
        button.disabled = true;
        try {
          await addCustomSoundRule(ruleWhen(data.context, decidedBy(data)), data.sound);
          ui.notifications.info($l10n('SDM.SoundExplainRuleAdded'));
          dialog.close();
          const { default: SoundConfig } = await import('./sound-config.mjs');
          SoundConfig.open();
        } catch (error) {
          console.warn('SDM | the sound rule could not be created', error);
          button.disabled = false;
        }
      });
    }
  });
  return dialog;
}
