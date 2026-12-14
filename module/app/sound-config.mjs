/**
 * Sound rules (Referee): the list of conditions the system checks before its built-in tables, and
 * one row per default it can override.
 *
 * A custom rule matches on what the moment knows: who acts (character/npc, creature tags), the
 * attack (kind, weapon, features, band), the damage type and the theme. Rules are tried in order;
 * the first one that matches plays. With no rule, the defaults below decide, exactly as before.
 */

import { $l10n } from '../helpers/globalUtils.mjs';
import {
  customSoundRules,
  SOUND_RULE_GROUPS,
  soundLibrary,
  soundRuleDefault,
  soundRules
} from '../helpers/soundRules.mjs';
import { templatePath } from '../helpers/templates.mjs';
import { visualThemeChoices } from '../helpers/visualThemes.mjs';
import { psfxSoundPaths } from '../integrations/visualEffects.mjs';
import { ssePath, sseSoundPaths } from '../integrations/sse.mjs';

const { ApplicationV2, HandlebarsApplicationMixin, DialogV2 } = foundry.applications.api;

const ATTACKS = { '': 'SDM.SoundRuleAny', melee: 'SDM.AttackMelee', ranged: 'SDM.AttackRanged', oldtech: 'SDM.AttackOldtech', fantascience: 'SDM.AttackFantascience' };
const ACTORS = { '': 'SDM.SoundRuleAny', character: 'TYPES.Actor.character', npc: 'TYPES.Actor.npc' };
const MOMENTS = {
  '': 'SDM.SoundRuleAny',
  attack: 'SDM.SoundRuleMomentAttack',
  damage: 'SDM.SoundRuleDamage',
  cast: 'SDM.SoundRuleCast',
  area: 'SDM.SoundRuleMomentArea',
  use: 'SDM.SoundRuleMomentUse',
  aura: 'SDM.SoundRuleMomentAura',
  ambient: 'SDM.SoundRuleMomentAmbient',
  hazard: 'SDM.SoundRuleMomentHazard',
  heal: 'SDM.SoundMomentHeal',
  summon: 'SDM.SoundRuleMomentSummon',
  dismiss: 'SDM.SoundRuleMomentDismiss',
  deploy: 'SDM.SoundMomentDeploy',
  recall: 'SDM.SoundMomentRecall',
  light: 'SDM.SoundMomentLight',
  lightOn: 'SDM.SoundMomentLightOn',
  lightOff: 'SDM.SoundMomentLightOff',
  splash: 'SDM.SoundRuleMomentSplash',
  form: 'SDM.SoundRuleMomentForm',
  noosphere: 'SDM.SoundRuleMomentNoosphere',
  recharge: 'SDM.SoundMomentRecharge',
  repair: 'SDM.SoundMomentRepair',
  break: 'SDM.SoundMomentBreak',
  notch: 'SDM.SoundMomentNotch',
  runningLow: 'SDM.SoundMomentRunningLow',
  runOut: 'SDM.SoundMomentRunOut',
  rest: 'SDM.SoundMomentRest',
  levelUp: 'SDM.SoundMomentLevelUp',
  upgrade: 'SDM.SoundMomentUpgrade',
  consumeSupply: 'SDM.SoundMomentConsumeSupply',
  equip: 'SDM.SoundMomentEquip'
};
const ITEM_TYPES = {
  '': 'SDM.SoundRuleAny',
  gear: 'TYPES.Item.gear',
  trait: 'TYPES.Item.trait',
  burden: 'TYPES.Item.burden',
  mount: 'TYPES.Item.mount',
  vehicle: 'TYPES.Item.vehicle'
};
const RANGES = { '': 'SDM.SoundRuleAny', close: 'SDM.RangeClose', short: 'SDM.RangeShort', medium: 'SDM.RangeMedium', long: 'SDM.RangeLong' };
// An attack with no weapon (an NPC's own damage), or with one
const WEAPONS = { '': 'SDM.SoundRuleAny', true: 'SDM.SoundRuleWithWeapon', false: 'SDM.SoundRuleNoWeapon' };
// What a Use does (its context carries all that apply), and which way a form goes
const USE_DOES = {
  '': 'SDM.SoundRuleAny',
  heal: 'SDM.SoundRuleUseHeals',
  harm: 'SDM.SoundRuleUseHarms',
  status: 'SDM.SoundRuleUseStatus',
  effect: 'SDM.SoundRuleUseEffect',
  cure: 'SDM.SoundRuleUseCure'
};
const FORMS = { '': 'SDM.SoundRuleAny', take: 'SDM.SoundRuleFormTake', end: 'SDM.SoundRuleFormEnd' };
// Which library supplies the defaults (selector hidden for now; PSFX is the default)
const LIBRARIES = { auto: 'SDM.SoundLibraryAuto', psfx: 'SDM.SoundLibraryPsfx', sse: 'SDM.SoundLibrarySse' };

export default class SoundConfig extends HandlebarsApplicationMixin(ApplicationV2) {
  static DEFAULT_OPTIONS = {
    id: 'sdm-sound-config',
    classes: ['sdm', 'sdm-sound-config'],
    tag: 'form',
    window: { title: 'SDM.SoundConfigTitle', icon: 'fa-solid fa-volume-high', resizable: true },
    position: { width: 900, height: 720 },
    form: { submitOnChange: false, closeOnSubmit: false },
    actions: {
      play: SoundConfig.#onPlay,
      clear: SoundConfig.#onClear,
      reset: SoundConfig.#onReset,
      save: SoundConfig.#onSave,
      addRule: SoundConfig.#onAddRule,
      removeRule: SoundConfig.#onRemoveRule,
      upRule: SoundConfig.#onUpRule,
      downRule: SoundConfig.#onDownRule
    }
  };

  static PARTS = {
    form: { template: templatePath('app/sound-config'), scrollable: ['.sdm-sound-config-body'] }
  };

  rules = [];

  static open() {
    if (!game.user.isGM) return null;
    const app = (SoundConfig._instance ??= new SoundConfig());
    app.rules = foundry.utils.deepClone(customSoundRules());
    app.render(true);
    return app;
  }

  async _prepareContext() {
    const stored = soundRules();
    if (!this.rules.length && !this._loaded) {
      this.rules = foundry.utils.deepClone(customSoundRules());
      this._loaded = true;
    }
    return {
      rules: this.rules.map((rule, index) => ({
        ...rule,
        index,
        when: rule.when ?? {},
        weaponPresent: rule.when?.weaponPresent == null ? '' : `${rule.when.weaponPresent}`,
        tags: (rule.when?.tags ?? []).join(', '),
        features: (rule.when?.weaponFeatures ?? []).join(', '),
        status: (Array.isArray(rule.when?.status) ? rule.when.status : [rule.when?.status]).filter(Boolean).join(', ')
      })),
      choices: {
        actor: ACTORS,
        attack: ATTACKS,
        moment: MOMENTS,
        range: RANGES,
        weapon: WEAPONS,
        use: USE_DOES,
        form: FORMS,
        damage: { '': 'SDM.SoundRuleAny', ...CONFIG.SDM.damageTypes },
        theme: visualThemeChoices(),
        itemType: ITEM_TYPES,
        gearType: { '': 'SDM.SoundRuleAny', ...CONFIG.SDM.gearType }
      },
      library: soundLibrary(),
      libraries: LIBRARIES,
      groups: SOUND_RULE_GROUPS.map(group => ({
        id: group.id,
        label: group.label,
        rows: group.rows.map(row => ({
          ...row,
          default: soundRuleDefault(row.key),
          value: `${stored[row.key] ?? ''}`
        }))
      })),
      suggestions: [...new Set([...psfxSoundPaths(), ...(await sseSoundPaths())])].sort()
    };
  }

  /** The custom rules as they are in the window now (unsaved edits included). */
  #collect() {
    const rules = [];
    for (const row of this.element.querySelectorAll('[data-rule-index]')) {
      const get = field => row.querySelector(`[data-field="${field}"]`);
      const when = {};
      for (const field of ['moment', 'actor', 'attack', 'range', 'damage', 'use', 'form', 'itemType', 'gearType', 'theme']) {
        const value = `${get(field)?.value ?? ''}`.trim();
        if (value) when[field === 'damage' ? 'damageType' : field] = value;
      }
      const weapon = `${get('weaponKind')?.value ?? ''}`.trim();
      if (weapon) when.weaponKind = weapon;
      const weaponPresent = `${get('weaponPresent')?.value ?? ''}`.trim();
      if (weaponPresent) when.weaponPresent = weaponPresent === 'true';
      const statuses = `${get('status')?.value ?? ''}`.split(',').map(status => status.trim()).filter(Boolean);
      if (statuses.length) when.status = statuses;
      const tags = `${get('tags')?.value ?? ''}`.split(',').map(tag => tag.trim()).filter(Boolean);
      if (tags.length) when.tags = tags;
      const features = `${get('features')?.value ?? ''}`.split(',').map(feature => feature.trim()).filter(Boolean);
      if (features.length) when.weaponFeatures = features;
      rules.push({
        id: row.dataset.id || foundry.utils.randomID(),
        enabled: !!get('enabled')?.checked,
        when,
        sound: `${get('sound')?.value ?? ''}`.trim()
      });
    }
    this.rules = rules;
    return rules;
  }

  static #input(target) {
    return target.closest('tr, .sdm-sound-rule')?.querySelector('input[data-rule], input[data-field="sound"]') ?? null;
  }

  static async #onPlay(event, target) {
    const input = SoundConfig.#input(target);
    const key = input?.dataset.rule ?? '';
    const value = `${input?.value ?? ''}`.trim() || (key ? soundRuleDefault(key) : '');
    if (!value) return ui.notifications.warn($l10n('SDM.SoundConfigNeedSound'));
    // An exact SSE id (`sse.misc.teleport.02`) is a catalogue id, not a database path: play its file
    const file = ssePath(value) || value;
    if (globalThis.Sequencer?.Database) {
      try {
        return new Sequence().sound().file(file).globalSound().play({ local: true });
      } catch (error) {
        console.warn('SDM | the sound preview failed', error);
      }
    }
    if (file.includes('/')) return foundry.audio.AudioHelper.play({ src: file, volume: 0.8 }, false);
    return ui.notifications.warn($l10n('SDM.SoundConfigNeedSequencer'));
  }

  static #onClear(event, target) {
    const input = SoundConfig.#input(target);
    if (!input) return;
    input.value = '';
    input.focus();
  }

  static #onAddRule() {
    this.#collect();
    this.rules.push({ id: foundry.utils.randomID(), enabled: true, when: {}, sound: '' });
    this.render();
  }

  static #onRemoveRule(event, target) {
    this.#collect();
    this.rules.splice(Number(target.dataset.index), 1);
    this.render();
  }

  static #onUpRule(event, target) {
    this.#collect();
    const index = Number(target.dataset.index);
    if (index > 0) [this.rules[index - 1], this.rules[index]] = [this.rules[index], this.rules[index - 1]];
    this.render();
  }

  static #onDownRule(event, target) {
    this.#collect();
    const index = Number(target.dataset.index);
    if (index < this.rules.length - 1) [this.rules[index + 1], this.rules[index]] = [this.rules[index], this.rules[index + 1]];
    this.render();
  }

  static async #onReset() {
    const confirmed = await DialogV2.confirm({
      window: { title: $l10n('SDM.SoundConfigTitle') },
      content: `<p>${$l10n('SDM.SoundConfigResetAsk')}</p>`
    });
    if (!confirmed) return;
    await game.settings.set('sdm', 'soundRules', {});
    this.rules = [];
    ui.notifications.info($l10n('SDM.SoundConfigSaved'));
    this.render();
  }

  static async #onSave() {
    const rules = this.#collect().filter(rule => rule.sound);
    const fixed = {};
    for (const input of this.element.querySelectorAll('input[data-rule]')) {
      const value = `${input.value ?? ''}`.trim();
      if (value) fixed[input.dataset.rule] = value;
    }
    const library = this.element.querySelector('[data-field="library"]')?.value;
    if (library && LIBRARIES[library]) await game.settings.set('sdm', 'soundLibrary', library);
    await game.settings.set('sdm', 'soundRules', { ...fixed, rules });
    ui.notifications.info($l10n('SDM.SoundConfigSaved'));
    this.render();
  }
}
