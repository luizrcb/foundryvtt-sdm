/**
 * Table counters editor (Referee, WTF tab): one list, each counter shown everywhere or on the
 * scenes it names. Editing here only sets them up (no world trigger fires); during play the bar
 * changes them.
 */
import { cleanCounter, saveCounters, tableCounters } from '../helpers/tableCounterStore.mjs';
import { $l10n } from '../helpers/globalUtils.mjs';
import { templatePath } from '../helpers/templates.mjs';
import { readInput } from './world-triggers-config.mjs';

const { ApplicationV2, HandlebarsApplicationMixin } = foundry.applications.api;

export default class TableCountersConfig extends HandlebarsApplicationMixin(ApplicationV2) {
  static DEFAULT_OPTIONS = {
    id: 'sdm-table-counters-config',
    classes: ['sdm', 'sdm-table-config', 'sdm-table-counters-editor'],
    tag: 'form',
    window: { title: 'SDM.TableCountersTitle', icon: 'fa-solid fa-list-ol', resizable: true },
    position: { width: 760, height: 'auto' },
    form: { submitOnChange: false, closeOnSubmit: false },
    actions: {
      add: TableCountersConfig.#onAdd,
      remove: TableCountersConfig.#onRemove,
      save: TableCountersConfig.#onSave
    }
  };

  static PARTS = {
    form: { template: templatePath('app/table-counters'), scrollable: ['.sdm-table-config-body'] }
  };

  static open() {
    if (!game.user.isGM) return null;
    const app = (TableCountersConfig._instance ??= new TableCountersConfig());
    app.state = { counters: tableCounters() };
    app.render(true);
    return app;
  }

  state = { counters: [] };

  async _prepareContext(options) {
    const context = await super._prepareContext(options);
    context.visibility = { all: $l10n('SDM.TableCounterVisibleAll'), gm: $l10n('SDM.TableCounterVisibleGm') };
    context.resets = {
      '': $l10n('SDM.TableCounterResetNever'),
      session: $l10n('SDM.TableCounterResetSession'),
      combat: $l10n('SDM.TableCounterResetCombat')
    };
    const scenes = Object.fromEntries(
      game.scenes.contents.sort((a, b) => a.name.localeCompare(b.name)).map(scene => [scene.id, scene.name])
    );
    context.counters = this.state.counters.map((counter, index) => ({
      ...counter,
      index,
      path: `counters.${index}`,
      // Scenes that were deleted keep their place until the counter is saved
      scenes: counter.scenes.filter(id => id in scenes),
      sceneChoices: scenes
    }));
    return context;
  }

  _onFirstRender(context, options) {
    super._onFirstRender?.(context, options);
    // The form stays between renders: one listener keeps what the Referee types in the state
    this.element.addEventListener('change', event => {
      const input = event.target.closest('[name]');
      if (!input) return;
      foundry.utils.setProperty(this.state, input.name, readInput(input));
    });
  }

  static #onAdd() {
    this.state.counters.push(cleanCounter({ name: $l10n('SDM.TableCounterNew'), key: `counter-${this.state.counters.length + 1}` }));
    this.render();
  }

  static #onRemove(event, target) {
    this.state.counters.splice(Number(target.dataset.index), 1);
    this.render();
  }

  static async #onSave() {
    await saveCounters(this.state.counters);
    this.state.counters = tableCounters();
    ui.notifications.info($l10n('SDM.TableCountersSaved'));
    this.render();
  }
}
