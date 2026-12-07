/**
 * The Referee's carousing tables. Tables are normal Foundry RollTables; this window only chooses
 * them, names them and sets how they roll (ability, cost per die, debt penalty).
 */
import { $l10n } from '../../helpers/globalUtils.mjs';
import { templatePath } from '../../helpers/templates.mjs';
import { buildTableList } from '../group-check/GroupCheckHelpers.mjs';
import { readInput } from '../world-triggers-config.mjs';
import { carousingConfig, cleanTable, saveCarousingConfig } from './rules.mjs';

const { ApplicationV2, HandlebarsApplicationMixin } = foundry.applications.api;

let tableChoicesCache = null;

async function tableChoices() {
  tableChoicesCache ??= await buildTableList();
  return tableChoicesCache;
}

export default class CarousingConfig extends HandlebarsApplicationMixin(ApplicationV2) {
  static DEFAULT_OPTIONS = {
    id: 'sdm-carousing-config',
    classes: ['sdm', 'sdm-carousing-config'],
    tag: 'form',
    window: { title: 'SDM.Carousing.Config.Title', icon: 'fa-solid fa-gear', resizable: true },
    position: { width: 940, height: 'auto' },
    form: { submitOnChange: false, closeOnSubmit: false },
    actions: {
      add: CarousingConfig.#onAdd,
      remove: CarousingConfig.#onRemove,
      newTable: CarousingConfig.#onNewTable,
      refresh: CarousingConfig.#onRefresh,
      openTable: CarousingConfig.#onOpenTable,
      save: CarousingConfig.#onSave
    }
  };

  static PARTS = {
    form: { template: templatePath('app/carousing/config'), scrollable: ['.sdm-carousing-config-body'] }
  };

  static open() {
    if (!game.user.isGM) return null;
    const app = (CarousingConfig._instance ??= new CarousingConfig());
    const config = carousingConfig();
    app.state = { tables: config.tables, defaultId: config.defaultId };
    app.render(true);
    return app;
  }

  state = { tables: [], defaultId: '' };

  async _prepareContext(options) {
    const context = await super._prepareContext(options);
    const list = await tableChoices();
    const validUuids = new Set(list.map(table => table.uuid));
    const choices = {
      '': $l10n('SDM.Carousing.Config.NoTable'),
      ...Object.fromEntries(list.map(table => [table.uuid, table.label]))
    };
    for (const row of this.state.tables) {
      if (row.uuid && !validUuids.has(row.uuid)) {
        choices[row.uuid] = `${row.name || row.uuid} (${$l10n('SDM.Carousing.Config.Missing')})`;
      }
    }
    context.tableChoices = choices;
    context.abilityChoices = {
      '': $l10n('SDM.Carousing.Config.None'),
      ...Object.fromEntries(Object.entries(CONFIG.SDM.abilities).map(([key, label]) => [key, $l10n(label)]))
    };
    context.tables = this.state.tables.map((table, index) => ({
      ...table,
      index,
      path: `tables.${index}`,
      valid: !!table.uuid && validUuids.has(table.uuid)
    }));
    context.defaultId = this.state.defaultId;
    return context;
  }

  _onFirstRender(context, options) {
    super._onFirstRender?.(context, options);
    this.element.addEventListener('change', event => {
      const input = event.target.closest('[name]');
      if (!input) return;
      foundry.utils.setProperty(this.state, input.name, readInput(input));
      if (input.dataset.rerender !== undefined) this.render();
    });
  }

  _onClose(options) {
    super._onClose?.(options);
    if (CarousingConfig._instance === this) CarousingConfig._instance = null;
  }

  static #onAdd() {
    const row = cleanTable({
      name: $l10n('SDM.Carousing.Config.NewTable'),
      ability: 'cha',
      costPerDie: 100,
      debtPenalty: -2
    });
    this.state.tables.push(row);
    this.state.defaultId ||= row.id;
    this.render();
  }

  static #onRemove(event, target) {
    const index = Number(target.dataset.index);
    const [removed] = this.state.tables.splice(index, 1);
    if (removed && this.state.defaultId === removed.id) {
      this.state.defaultId = this.state.tables[0]?.id ?? '';
    }
    this.render();
  }

  static async #onNewTable() {
    try {
      const table = await RollTable.create({
        name: $l10n('SDM.Carousing.Config.NewTable'),
        formula: '1d20'
      });
      if (!table) return;
      const row = cleanTable({
        uuid: table.uuid,
        name: table.name,
        ability: 'cha',
        costPerDie: 100,
        debtPenalty: -2
      });
      this.state.tables.push(row);
      this.state.defaultId ||= row.id;
      tableChoicesCache = null;
      table.sheet?.render?.(true);
      this.render();
    } catch (error) {
      console.error('SDM | Carousing table creation failed', error);
      ui.notifications.error($l10n('SDM.Carousing.Config.NewFailed'));
    }
  }

  static #onRefresh() {
    tableChoicesCache = null;
    this.render();
  }

  static async #onOpenTable(event, target) {
    const uuid = target.dataset.uuid;
    if (!uuid) return;
    try {
      const table = await fromUuid(uuid);
      table?.sheet?.render(true);
    } catch {
      ui.notifications.warn($l10n('SDM.Carousing.Config.Missing'));
    }
  }

  static async #onSave() {
    try {
      await saveCarousingConfig(this.state.tables, this.state.defaultId);
      ui.notifications.info($l10n('SDM.Carousing.Config.Saved'));
      const config = carousingConfig();
      this.state = { tables: config.tables, defaultId: config.defaultId };
      this.render();
    } catch (error) {
      console.error('SDM | Carousing tables save failed', error);
      ui.notifications.error($l10n('SDM.Carousing.Config.SaveFailed'));
    }
  }
}

export function openCarousingConfig() {
  return CarousingConfig.open();
}
