/**
 * Content importer (Referee): paste text from the books, pick what it is (a weapon, a table of
 * armors, a creature…), read it, check the preview and create the documents in a world folder.
 * The parsing lives in module/importer (pure, testable); this window only shows and creates.
 */
import { GEAR_TYPES, IMPORT_TYPES, RIDE_TYPES, parseImport, suggestedType } from '../importer/index.mjs';
import { buildGear } from '../importer/gear.mjs';
import { $fmt, $l10n } from '../helpers/globalUtils.mjs';
import { templatePath } from '../helpers/templates.mjs';

const { ApplicationV2, HandlebarsApplicationMixin } = foundry.applications.api;

const TYPE_LABELS = {
  weapon: 'SDM.ImporterTypeWeapon',
  armor: 'SDM.ImporterTypeArmor',
  ward: 'SDM.ImporterTypeWard',
  gear: 'SDM.ImporterTypeGear',
  consumable: 'SDM.ImporterTypeConsumable',
  augment: 'SDM.ImporterTypeAugment',
  kit: 'SDM.ImporterTypeKit',
  power: 'SDM.ImporterTypePower',
  trait: 'SDM.ImporterTypeTrait',
  burden: 'SDM.ImporterTypeBurden',
  ride: 'SDM.ImporterTypeRide',
  vehicle: 'SDM.ImporterTypeVehicle',
  mount: 'SDM.ImporterTypeMount',
  npc: 'SDM.ImporterTypeNpc',
  npcShorthand: 'SDM.ImporterTypeNpcShorthand'
};

export default class ContentImporter extends HandlebarsApplicationMixin(ApplicationV2) {
  static DEFAULT_OPTIONS = {
    id: 'sdm-content-importer',
    classes: ['sdm', 'sdm-importer'],
    tag: 'form',
    window: { title: 'SDM.ImporterTitle', icon: 'fa-solid fa-file-import', resizable: true },
    position: { width: 760, height: 720 },
    form: { submitOnChange: false, closeOnSubmit: false },
    actions: {
      read: ContentImporter.#onRead,
      create: ContentImporter.#onCreate,
      selectAll: ContentImporter.#onSelectAll
    }
  };

  static PARTS = {
    form: { template: templatePath('app/importer'), scrollable: ['.sdm-importer-results'] }
  };

  /** The open window (one at a time). */
  static open() {
    if (!game.user.isGM) return null;
    const app = ContentImporter._instance ??= new ContentImporter();
    app.render(true);
    return app;
  }

  state = { type: 'weapon', multiple: true, text: '', folder: '', results: [] };

  async _prepareContext(options) {
    const context = await super._prepareContext(options);
    const documentName = IMPORT_TYPES[this.state.type] ?? 'Item';
    const folders = game.folders.filter(f => f.type === documentName).map(f => f.name);
    context.state = this.state;
    context.types = Object.fromEntries(Object.entries(TYPE_LABELS).map(([k, v]) => [k, $l10n(v)]));
    const typeOptions = keys => Object.fromEntries(keys.map(k => [k, $l10n(TYPE_LABELS[k])]));
    context.folders = [...new Set(folders)].sort((a, b) => a.localeCompare(b));
    context.results = this.state.results.map((r, i) => ({
      index: i,
      name: r.data.name,
      selected: r.selected,
      summary: r.summary,
      gearType: (GEAR_TYPES.includes(r.type) || RIDE_TYPES.includes(r.type)) && r.source ? r.type : '',
      typeOptions: typeOptions(RIDE_TYPES.includes(r.type) ? RIDE_TYPES : GEAR_TYPES),
      warnings: r.warnings.map(w => $l10n(`SDM.ImporterWarn${w.charAt(0).toUpperCase()}${w.slice(1)}`)).join('\n'),
      icon: r.documentName === 'Actor' ? 'fa-solid fa-dragon' : 'fa-solid fa-suitcase'
    }));
    context.selectedCount = this.state.results.filter(r => r.selected).length;
    context.hasResults = this.state.results.length > 0;
    return context;
  }

  _onRender(context, options) {
    super._onRender?.(context, options);
    const form = this.element;
    // keep what the Referee types (re-renders would lose it)
    form.querySelector('[name="text"]')?.addEventListener('input', event => {
      this.state.text = event.currentTarget.value;
    });
    form.querySelector('[name="text"]')?.addEventListener('paste', () => {
      // a pasted table that names its kind ("→ Weapons: VLG p68") picks the content type
      setTimeout(() => {
        const suggested = suggestedType(this.state.text);
        if (suggested && suggested !== this.state.type) {
          this.state.type = suggested;
          const select = form.querySelector('[name="type"]');
          if (select) select.value = suggested;
        }
      });
    });
    form.querySelector('[name="type"]')?.addEventListener('change', event => {
      this.state.type = event.currentTarget.value;
      this.state.results = [];
      this.render();
    });
    for (const radio of form.querySelectorAll('[name="multiple"]')) {
      radio.addEventListener('change', event => { this.state.multiple = event.currentTarget.value === 'true'; });
    }
    form.querySelector('[name="folder"]')?.addEventListener('input', event => {
      this.state.folder = event.currentTarget.value;
    });
    for (const row of form.querySelectorAll('[data-result]')) {
      const result = this.state.results[Number(row.dataset.result)];
      if (!result) continue;
      row.querySelector('[data-field="selected"]')?.addEventListener('change', event => {
        result.selected = event.currentTarget.checked;
        this.#updateCount();
      });
      row.querySelector('[data-field="name"]')?.addEventListener('change', event => {
        result.data.name = event.currentTarget.value.trim() || result.data.name;
      });
      row.querySelector('[data-field="gearType"]')?.addEventListener('change', event => {
        // the row read again as another kind of gear (a ward in an armor table, a mount in a ride table)
        const rebuilt = buildGear(result.source, event.currentTarget.value);
        rebuilt.data.name = result.data.name;
        Object.assign(result, rebuilt, { type: event.currentTarget.value });
        this.render();
      });
    }
  }

  #updateCount() {
    const count = this.state.results.filter(r => r.selected).length;
    const button = this.element.querySelector('[data-action="create"]');
    if (button) {
      button.disabled = !count;
      const label = button.querySelector('span');
      if (label) label.textContent = $fmt('SDM.ImporterCreateCount', { count });
    }
  }

  /** Read the text: parse it into documents to preview. */
  static #onRead() {
    const app = /** @type {ContentImporter} */ (this);
    const form = app.element;
    app.state.text = form.querySelector('[name="text"]')?.value ?? app.state.text;
    app.state.type = form.querySelector('[name="type"]')?.value ?? app.state.type;
    app.state.multiple = form.querySelector('[name="multiple"]:checked')?.value !== 'false';
    app.state.folder = form.querySelector('[name="folder"]')?.value ?? app.state.folder;
    let results = [];
    try {
      results = parseImport(app.state.text, app.state.type, { multiple: app.state.multiple });
    } catch (error) {
      console.error('SDM | Importer could not read the text', error);
    }
    if (!results.length) ui.notifications.warn($l10n('SDM.ImporterNothing'));
    app.state.results = results.map(r => ({ ...r, selected: true }));
    app.render();
  }

  static #onSelectAll() {
    const app = /** @type {ContentImporter} */ (this);
    const all = app.state.results.every(r => r.selected);
    for (const r of app.state.results) r.selected = !all;
    app.render();
  }

  /** Create the selected documents (in the folder, created when it doesn't exist). */
  static async #onCreate() {
    const app = /** @type {ContentImporter} */ (this);
    if (!game.user.isGM) return;
    const chosen = app.state.results.filter(r => r.selected);
    if (!chosen.length) return;
    app.state.folder = app.element.querySelector('[name="folder"]')?.value?.trim() ?? app.state.folder;
    const created = [];
    for (const documentName of ['Item', 'Actor']) {
      const batch = chosen.filter(r => r.documentName === documentName);
      if (!batch.length) continue;
      const folder = await app.#folderFor(documentName);
      const cls = getDocumentClass(documentName);
      const data = batch.map(r => {
        const d = foundry.utils.deepClone(r.data);
        if (folder) d.folder = folder.id;
        // Effects get their id now: the item's first load names them in the Use actions (helpers/effects.mjs)
        if (documentName === 'Item') for (const effect of d.effects ?? []) effect._id ??= foundry.utils.randomID();
        return d;
      });
      try {
        created.push(...(await cls.createDocuments(data)));
      } catch (error) {
        console.error('SDM | Importer could not create documents', error);
        ui.notifications.error($l10n('SDM.ImporterFailed'));
      }
    }
    if (!created.length) return;
    ui.notifications.info($fmt('SDM.ImporterCreated', { count: created.length }));
    // the created ones leave the preview; the rest stay to fix and create later
    app.state.results = app.state.results.filter(r => !r.selected);
    app.render();
  }

  /** The world folder named in the form for this document type (created if missing; none if blank). */
  async #folderFor(documentName) {
    const name = this.state.folder?.trim();
    if (!name) return null;
    const existing = game.folders.find(f => f.type === documentName && f.name === name);
    if (existing) return existing;
    return getDocumentClass('Folder').create({ name, type: documentName });
  }

  _onClose(options) {
    super._onClose?.(options);
    if (ContentImporter._instance === this) ContentImporter._instance = null;
  }
}
