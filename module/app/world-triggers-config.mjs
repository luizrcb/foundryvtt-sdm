/**
 * World triggers editor (Referee, WTF tab): on a roll or on a table counter, with actions for the
 * whole table (helpers/worldTriggers.mjs).
 */
import {
  ACTION_TYPES,
  COUNTER_CONDITIONS,
  ROLLERS,
  ROLL_CONDITIONS,
  ROLL_KINDS,
  VALUE_CONDITIONS,
  WorldTriggerOn,
  cleanAction,
  cleanTrigger,
  runWorldTrigger,
  saveWorldTriggers,
  worldTriggers
} from '../helpers/worldTriggers.mjs';
import { sceneCounters, worldCounters } from '../helpers/tableCounterStore.mjs';
import { $fmt, $l10n } from '../helpers/globalUtils.mjs';
import { templatePath } from '../helpers/templates.mjs';

const { ApplicationV2, HandlebarsApplicationMixin } = foundry.applications.api;

/** The value of a form input as the state keeps it (checkbox: boolean, number: number or blank). */
export function readInput(input) {
  if (input.type === 'checkbox') return input.checked;
  if (input.type === 'number') return input.value === '' ? '' : Number(input.value);
  return input.value;
}

/** Counter conditions read as "value 13" rather than "total 13". */
const COUNTER_LABEL = { total: 'value', totalAtLeast: 'valueAtLeast', totalAtMost: 'valueAtMost' };

const options = (keys, label) => Object.fromEntries(keys.map(key => [key, $l10n(label(key))]));

export default class WorldTriggersConfig extends HandlebarsApplicationMixin(ApplicationV2) {
  static DEFAULT_OPTIONS = {
    id: 'sdm-world-triggers-config',
    classes: ['sdm', 'sdm-table-config', 'sdm-world-triggers'],
    tag: 'form',
    window: { title: 'SDM.WorldTriggers', icon: 'fa-solid fa-bolt', resizable: true },
    position: { width: 720, height: 680 },
    form: { submitOnChange: false, closeOnSubmit: false },
    actions: {
      addTrigger: WorldTriggersConfig.#onAddTrigger,
      removeTrigger: WorldTriggersConfig.#onRemoveTrigger,
      testTrigger: WorldTriggersConfig.#onTestTrigger,
      addAction: WorldTriggersConfig.#onAddAction,
      removeAction: WorldTriggersConfig.#onRemoveAction,
      browseSound: WorldTriggersConfig.#onBrowseSound,
      save: WorldTriggersConfig.#onSave
    }
  };

  static PARTS = {
    form: { template: templatePath('app/world-triggers'), scrollable: ['.sdm-table-config-body'] }
  };

  static open() {
    if (!game.user.isGM) return null;
    const app = (WorldTriggersConfig._instance ??= new WorldTriggersConfig());
    app.state = { triggers: worldTriggers() };
    app.render(true);
    return app;
  }

  state = { triggers: [] };

  async _prepareContext(options_) {
    const context = await super._prepareContext(options_);
    const scene = canvas?.scene ?? null;
    const counterRefs = {
      '': '',
      ...Object.fromEntries(worldCounters().map(c => [`world.${c.key}`, `${c.name || c.key} (@world.${c.key})`])),
      ...Object.fromEntries((scene ? sceneCounters(scene) : []).map(c => [`scene.${c.key}`, `${c.name || c.key} (@scene.${c.key})`]))
    };
    context.on = options(Object.values(WorldTriggerOn), key => `SDM.WorldTriggerOn${key.capitalize()}`);
    context.rollers = options(ROLLERS, key => `SDM.WorldTriggerWho${key.capitalize()}`);
    context.kinds = options(ROLL_KINDS, key => `SDM.WorldTriggerKind${key.capitalize()}`);
    context.actionTypes = options(ACTION_TYPES, key => `SDM.WorldTriggerAction${key.capitalize()}`);
    context.modes = options(['step', 'set'], key => `SDM.WorldTriggerMode${key.capitalize()}`);
    context.heroTo = options(['roller', 'all'], key => `SDM.WorldTriggerHeroTo${key.capitalize()}`);
    context.counterRefs = counterRefs;
    const conditionLabel = (key, counter) => $fmt(`SDM.Trigger.Condition.${counter ? COUNTER_LABEL[key] ?? key : key}`, { value: 'N' });
    const rollConditions = Object.fromEntries(ROLL_CONDITIONS.map(key => [key, conditionLabel(key, false)]));
    const counterConditions = Object.fromEntries(COUNTER_CONDITIONS.map(key => [key, conditionLabel(key, true)]));
    context.triggers = this.state.triggers.map((trigger, index) => {
      const onCounter = trigger.on === WorldTriggerOn.COUNTER;
      return {
        ...trigger,
        index,
        path: `triggers.${index}`,
        onCounter,
        conditions: onCounter ? counterConditions : rollConditions,
        needsValue: VALUE_CONDITIONS.includes(trigger.condition),
        canOnce: onCounter && ['totalAtLeast', 'totalAtMost'].includes(trigger.condition),
        counterRefs: trigger.counter && !(trigger.counter in counterRefs) ? { ...counterRefs, [trigger.counter]: `@${trigger.counter}` } : counterRefs,
        actions: trigger.actions.map((action, actionIndex) => ({
          ...action,
          index: actionIndex,
          path: `triggers.${index}.actions.${actionIndex}`,
          [`is${action.type.capitalize()}`]: true,
          counterRefs: action.counter && !(action.counter in counterRefs) ? { ...counterRefs, [action.counter]: `@${action.counter}` } : counterRefs
        }))
      };
    });
    return context;
  }

  _onFirstRender(context, options_) {
    super._onFirstRender?.(context, options_);
    const form = this.element;
    // The form stays between renders: one listener keeps what the Referee types in the state
    form.addEventListener('change', event => {
      const input = event.target.closest('[name]');
      if (!input) return;
      foundry.utils.setProperty(this.state, input.name, readInput(input));
      if (input.dataset.rerender !== undefined) {
        this.state.triggers = this.state.triggers.map(cleanTrigger);
        this.render();
      }
    });
    // Roll tables and macros dropped on their field
    form.addEventListener('dragover', event => {
      if (event.target.closest('[data-drop]')) event.preventDefault();
    });
    form.addEventListener('drop', event => {
      const input = event.target.closest('[data-drop]');
      if (!input) return;
      event.preventDefault();
      const data = foundry.applications.ux.TextEditor.implementation.getDragEventData(event);
      if (!data?.uuid || data.type !== input.dataset.drop) {
        ui.notifications.warn($l10n(input.dataset.drop === 'Macro' ? 'SDM.WorldTriggerDropMacro' : 'SDM.WorldTriggerDropTable'));
        return;
      }
      input.value = data.uuid;
      foundry.utils.setProperty(this.state, input.name, data.uuid);
    });
  }

  #trigger(target) {
    return this.state.triggers[Number(target.closest('[data-trigger]')?.dataset.trigger)];
  }

  static #onAddTrigger() {
    this.state.triggers.push(
      cleanTrigger({ name: $l10n('SDM.WorldTriggerNew'), on: 'roll', condition: 'natural', value: '13', actions: [{ type: 'sound' }] })
    );
    this.render();
  }

  static #onRemoveTrigger(event, target) {
    this.state.triggers.splice(Number(target.closest('[data-trigger]').dataset.trigger), 1);
    this.render();
  }

  static async #onTestTrigger(event, target) {
    const trigger = this.#trigger(target);
    if (trigger) await runWorldTrigger(cleanTrigger(trigger), { actor: game.user.character ?? null });
  }

  static #onAddAction(event, target) {
    this.#trigger(target)?.actions.push(cleanAction({ type: 'chat' }));
    this.render();
  }

  static #onRemoveAction(event, target) {
    this.#trigger(target)?.actions.splice(Number(target.closest('[data-action-index]').dataset.actionIndex), 1);
    this.render();
  }

  static #onBrowseSound(event, target) {
    const input = target.closest('.sdm-world-trigger-sound').querySelector('input[type="text"]');
    const FilePicker = foundry.applications.apps.FilePicker.implementation;
    new FilePicker({
      type: 'audio',
      current: input.value,
      callback: path => {
        input.value = path;
        foundry.utils.setProperty(this.state, input.name, path);
      }
    }).render(true);
  }

  static async #onSave() {
    await saveWorldTriggers(this.state.triggers);
    this.state.triggers = worldTriggers();
    ui.notifications.info($l10n('SDM.WorldTriggersSaved'));
    this.render();
  }
}
