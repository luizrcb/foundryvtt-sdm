/**
 * Sound rules (Referee): one row per moment the system plays a sound for — damage taken, each
 * weapon kind, each theme's cast and impact, and the moments (deploy, recall, heal, light…).
 *
 * Every row shows the default it uses when left empty (the PSFX paths the system always used).
 * Typing another entry — a PSFX path, an SSE group, a file — overrides just that row. Nothing is
 * required: an empty world sounds exactly as it did before.
 */

import { $l10n } from '../helpers/globalUtils.mjs';
import { SOUND_RULES, SOUND_RULE_GROUPS, soundRules } from '../helpers/soundRules.mjs';
import { templatePath } from '../helpers/templates.mjs';
import { psfxSoundPaths } from '../integrations/visualEffects.mjs';
import { sseSoundPaths } from '../integrations/sse.mjs';

const { ApplicationV2, HandlebarsApplicationMixin, DialogV2 } = foundry.applications.api;

export default class SoundConfig extends HandlebarsApplicationMixin(ApplicationV2) {
  static DEFAULT_OPTIONS = {
    id: 'sdm-sound-config',
    classes: ['sdm', 'sdm-sound-config'],
    tag: 'form',
    window: { title: 'SDM.SoundConfigTitle', icon: 'fa-solid fa-volume-high', resizable: true },
    position: { width: 820, height: 680 },
    form: { submitOnChange: false, closeOnSubmit: false },
    actions: {
      play: SoundConfig.#onPlay,
      clear: SoundConfig.#onClear,
      reset: SoundConfig.#onReset,
      save: SoundConfig.#onSave
    }
  };

  static PARTS = {
    form: { template: templatePath('app/sound-config'), scrollable: ['.sdm-sound-config-body'] }
  };

  static open() {
    if (!game.user.isGM) return null;
    const app = (SoundConfig._instance ??= new SoundConfig());
    app.render(true);
    return app;
  }

  async _prepareContext() {
    const stored = soundRules();
    return {
      groups: SOUND_RULE_GROUPS.map(group => ({
        id: group.id,
        label: group.label,
        rows: group.rows.map(row => ({ ...row, value: `${stored[row.key] ?? ''}` }))
      })),
      suggestions: [...new Set([...psfxSoundPaths(), ...sseSoundPaths()])].sort()
    };
  }

  static #input(target) {
    return target.closest('tr')?.querySelector('input[data-rule]') ?? null;
  }

  /** The row's entry, or its default, played locally so the Referee can compare. */
  static async #onPlay(event, target) {
    const input = SoundConfig.#input(target);
    const key = input?.dataset.rule ?? '';
    const value = `${input?.value ?? ''}`.trim() || SOUND_RULES.get(key)?.default || '';
    if (!value) return ui.notifications.warn($l10n('SDM.SoundConfigNeedSound'));
    if (globalThis.Sequencer?.Database) {
      try {
        return new Sequence().sound().file(value).globalSound().play({ local: true });
      } catch (error) {
        console.warn('SDM | the sound preview failed', error);
      }
    }
    if (value.includes('/')) return foundry.audio.AudioHelper.play({ src: value, volume: 0.8 }, false);
    return ui.notifications.warn($l10n('SDM.SoundConfigNeedSequencer'));
  }

  static #onClear(event, target) {
    const input = SoundConfig.#input(target);
    if (!input) return;
    input.value = '';
    input.focus();
  }

  static async #onReset() {
    const confirmed = await DialogV2.confirm({
      window: { title: $l10n('SDM.SoundConfigTitle') },
      content: `<p>${$l10n('SDM.SoundConfigResetAsk')}</p>`
    });
    if (!confirmed) return;
    await game.settings.set('sdm', 'soundRules', {});
    ui.notifications.info($l10n('SDM.SoundConfigSaved'));
    this.render();
  }

  static async #onSave() {
    const rules = {};
    for (const input of this.element.querySelectorAll('input[data-rule]')) {
      const value = `${input.value ?? ''}`.trim();
      if (value) rules[input.dataset.rule] = value;
    }
    await game.settings.set('sdm', 'soundRules', rules);
    ui.notifications.info($l10n('SDM.SoundConfigSaved'));
    this.render();
  }
}
