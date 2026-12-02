/**
 * Table counters editor (Referee, WTF tab): the world's counters and the viewed scene's. Editing
 * here only sets them up (no world trigger fires); during play the bar changes them.
 */
import { CounterScope, cleanCounter, saveCounters, sceneCounters, worldCounters } from '../helpers/tableCounterStore.mjs';
import { $l10n } from '../helpers/globalUtils.mjs';
import { templatePath } from '../helpers/templates.mjs';
import { readInput } from './world-triggers-config.mjs';

const { ApplicationV2, HandlebarsApplicationMixin } = foundry.applications.api;

export default class TableCountersConfig extends HandlebarsApplicationMixin(ApplicationV2) {
  static DEFAULT_OPTIONS = {
    id: 'sdm-table-counters-config',
    classes: ['sdm', 'sdm-table-config'],
    tag: 'form',
    window: { title: 'SDM.TableCountersTitle', icon: 'fa-solid fa-list-ol', resizable: true },
    position: { width: 880, height: 'auto' },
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
    app.load();
    app.render(true);
    return app;
  }

  state = { world: [], scene: [] };
  scene = null;

  /** Read the stored counters again (opening the window, changing scene). */
  load() {
    this.scene = canvas?.scene ?? null;
    this.state = { world: worldCounters(), scene: this.scene ? sceneCounters(this.scene) : [] };
  }

  async _prepareContext(options) {
    const context = await super._prepareContext(options);
    const visibility = { all: $l10n('SDM.TableCounterVisibleAll'), gm: $l10n('SDM.TableCounterVisibleGm') };
    const resets = { '': $l10n('SDM.TableCounterResetNever'), session: $l10n('SDM.TableCounterResetSession'), combat: $l10n('SDM.TableCounterResetCombat') };
    const rows = (scope, list) => list.map((counter, index) => ({ ...counter, index, scope, path: `${scope}.${index}` }));
    context.visibility = visibility;
    context.resets = resets;
    context.sections = [
      { scope: CounterScope.WORLD, title: $l10n('SDM.TableCountersWorld'), counters: rows(CounterScope.WORLD, this.state.world), enabled: true },
      {
        scope: CounterScope.SCENE,
        title: this.scene ? `${$l10n('SDM.TableCountersScene')}: ${this.scene.name}` : $l10n('SDM.TableCountersScene'),
        counters: rows(CounterScope.SCENE, this.state.scene),
        enabled: !!this.scene,
        empty: this.scene ? '' : $l10n('SDM.TableCountersNoScene')
      }
    ];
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

  static #onAdd(event, target) {
    const scope = target.dataset.scope;
    this.state[scope].push(cleanCounter({ name: $l10n('SDM.TableCounterNew'), key: `counter-${this.state[scope].length + 1}` }));
    this.render();
  }

  static #onRemove(event, target) {
    this.state[target.dataset.scope].splice(Number(target.dataset.index), 1);
    this.render();
  }

  static async #onSave() {
    await saveCounters(CounterScope.WORLD, this.state.world);
    if (this.scene) await saveCounters(CounterScope.SCENE, this.state.scene, this.scene);
    ui.notifications.info($l10n('SDM.TableCountersSaved'));
    this.load();
    this.render();
  }
}
