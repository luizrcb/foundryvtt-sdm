import { $l10n, capitalizeFirstLetter, formatNumber } from '../helpers/globalUtils.mjs';
import { damageTypeLabel } from '../helpers/damage.mjs';
import { convertSizeUnit, quantityForPrice, quantityForWeight } from '../helpers/itemUtils.mjs';
import { ActorType, SizeUnit } from '../helpers/constants.mjs';
import { bindingLabel, currentBinding } from '../helpers/keybindingSettings.mjs';
import { removeCashFromActor } from '../macros/gm/giveCash.mjs';
import { readPackCache, writePackCache } from './compendium-browser-cache.mjs';

const ApplicationV2 = foundry.applications?.api?.ApplicationV2;
const HandlebarsApplicationMixin = foundry.applications?.api?.HandlebarsApplicationMixin;
const ContextMenu = foundry.applications.ux.ContextMenu.implementation;

export default class CompendiumBrowser extends HandlebarsApplicationMixin(ApplicationV2) {
  static DEFAULT_OPTIONS = {
    id: 'compendium-browser',
    classes: ['compendium-browser', 'dialog-lg'],
    tag: 'form',
    window: {
      title: 'SDM.CompendiumBrowser.Title',
      minimizable: true,
      resizable: true
    },
    actions: {
      clearName: CompendiumBrowser.#onClearName,
      openLink: CompendiumBrowser.#onOpenLink,
      setFilter: CompendiumBrowser.#onSetFilter,
      removeFilter: CompendiumBrowser.#onRemoveFilter,
      clearFilters: CompendiumBrowser.#onClearFilters,
      submitSearch: CompendiumBrowser.#onSubmitSearch,
      toggleGroup: CompendiumBrowser.#onToggleGroup
    },
    form: {
      handler: CompendiumBrowser.#onHandleSubmit,
      closeOnSubmit: false
    },
    position: { width: 900, height: 600 },
    filters: {
      locked: {},
      initial: {
        documentClass: 'Item',
        types: new Set(['gear'])
      }
    },
    selection: { min: null, max: null },
    tab: 'all-gear',
    world: {
      includeWorldItems: false
    }
  };

  static PARTS = {
    tabs: {
      id: 'tabs',
      classes: ['tabs-horizontal'],
      template: 'systems/sdm/templates/compendium/browser-tabs.hbs'
    },
    content: {
      id: 'content',
      classes: ['browser-content-wrapper'],
      template: 'systems/sdm/templates/compendium/browser-content.hbs'
    }
  };

  static TABS = [
    {
      tab: 'all-gear', // id kept for callers that open the browser on this tab
      label: 'SDM.CompendiumBrowser.Tabs.AllItems',
      icon: 'fas fa-toolbox',
      documentClass: 'Item',
      types: ['gear', 'mount', 'vehicle'],
      // filter definitions come from these types (keeps the gear filters this tab always had)
      filterTypes: ['gear']
    },
    {
      tab: 'weapons',
      label: 'SDM.CompendiumBrowser.Tabs.Weapons',
      icon: 'fas fa-sword',
      documentClass: 'Item',
      types: ['gear'],
      initialFilters: { subtype: { weapon: 1 } }
    },
    {
      tab: 'armors',
      label: 'SDM.CompendiumBrowser.Tabs.Armors',
      icon: 'fas fa-shield',
      documentClass: 'Item',
      types: ['gear'],
      initialFilters: { subtype: { armor: 1 } }
    },
    {
      tab: 'wards',
      label: 'SDM.CompendiumBrowser.Tabs.Wards',
      icon: 'fas fa-eye',
      documentClass: 'Item',
      types: ['gear'],
      initialFilters: { subtype: { ward: 1 } }
    },
    {
      tab: 'powers',
      label: 'SDM.CompendiumBrowser.Tabs.Powers',
      icon: 'fas fa-fire',
      documentClass: 'Item',
      types: ['gear'],
      initialFilters: { subtype: { power: 1 } }
    },
    {
      tab: 'traits',
      label: 'SDM.CompendiumBrowser.Tabs.Traits',
      icon: 'fas fa-dna',
      documentClass: 'Item',
      types: ['trait']
    },
    {
      tab: 'transport',
      label: 'SDM.CompendiumBrowser.Tabs.Transport',
      icon: 'fas fa-horse',
      documentClass: 'Item',
      types: ['mount', 'vehicle']
    },
    {
      // The effects: the Referee's only (a player has no use for the extra pack's effects)
      tab: 'effects',
      label: 'SDM.CompendiumBrowser.Tabs.Effects',
      icon: 'fas fa-wand-magic-sparkles',
      documentClass: 'ActiveEffect',
      types: [],
      gmOnly: true
    }
  ];

  static FILTER_GROUPS = [
    {
      key: 'common',
      label: 'SDM.CompendiumBrowser.Filters.Common',
      keys: [
        'cost',
        'sizeValue',
        'sizeUnit',
        'startingKit',
        'supplyType',
        'paths',
        'features',
        'categories'
      ]
    },
    {
      key: 'weapon',
      label: 'SDM.CompendiumBrowser.Filters.Weapon',
      keys: ['weaponRange']
    },
    {
      key: 'armor',
      label: 'SDM.CompendiumBrowser.Filters.Armor',
      keys: ['armorValue', 'armorType']
    },
    {
      key: 'ward',
      label: 'SDM.CompendiumBrowser.Filters.Ward',
      keys: ['wardValue', 'wardType']
    },
    {
      key: 'power',
      label: 'SDM.CompendiumBrowser.Filters.Power',
      keys: ['powerLevel', 'powerDangerous']
    },
    {
      key: 'transport',
      label: 'SDM.CompendiumBrowser.Filters.Transport',
      keys: [
        'transportType',
        'transportLevel',
        'transportCapacity',
        'transportSpeed',
        'transportAutomatic'
      ]
    },
    {
      key: 'effects',
      label: 'SDM.CompendiumBrowser.Filters.Effects',
      keys: ['effectMod', 'modType', 'modCost', 'effectForm', 'effectVision', 'effectSense', 'visionRange']
    },
    {
      key: 'auras',
      label: 'SDM.CompendiumBrowser.Filters.EffectAuras',
      keys: ['effectAura', 'auraBand', 'auraDisposition']
    },
    {
      key: 'changes',
      label: 'SDM.CompendiumBrowser.Filters.EffectChanges',
      keys: ['changeType', 'appliesCondition', 'effectResists']
    },
    {
      key: 'rounds',
      label: 'SDM.CompendiumBrowser.Filters.EffectRounds',
      keys: ['roundDamage', 'turnHeal']
    },
    {
      key: 'body',
      label: 'SDM.CompendiumBrowser.Filters.EffectBody',
      keys: ['temperature', 'blood', 'em']
    }
  ];

  static BATCHING = { MARGIN: 50, SIZE: 50 };
  static SEARCH_DELAY = 400;

  // ======================== CACHE =========================
  static #cache = new Map();
  static #allItems = [];
  static #cacheReady = false;
  static #loadingNotification = null;
  static #isOpening = false;
  static #loadingPromise = null;
  static #successNotified = false;

  /**
   * Abre o navegador (singleton). A janela abre na hora; o cache entra em segundo plano e a janela vai
   * recebendo o que chega (não bloqueia a UI).
   */
  static async open() {
    // 1. Verifica se já existe uma janela com o ID fixo
    const existingWindow = ui.windows['compendium-browser'];
    if (existingWindow) {
      existingWindow.render(true);
      if (existingWindow.bringToFront) existingWindow.bringToFront();
      return;
    }

    // 2. Evita múltiplas chamadas concorrentes
    if (this.#isOpening) {
      await this.#isOpening;
      const newWindow = ui.windows['compendium-browser'];
      if (newWindow) {
        newWindow.render(true);
        if (newWindow.bringToFront) newWindow.bringToFront();
      }
      return;
    }

    // 3. Cria a instância e renderiza (o cache vem depois, e a janela se atualiza sozinha)
    this.#isOpening = (async () => {
      try {
        const instance = new CompendiumBrowser();
        await instance.render({ force: true });
      } finally {
        this.#isOpening = false;
      }
    })();

    await this.#isOpening;
    this.preloadCache();
  }

  /**
   * Load the world items and every pack into memory, one database read per pack (the packs in parallel).
   * The window is not blocked: it opens at once and takes what arrives, pack by pack.
   */
  static async preloadCache(force = false) {
    if (this.#loadingPromise) return this.#loadingPromise;
    if (this.#cacheReady && !force) {
      console.debug('CompendiumBrowser: Cache already ready, skipping preload.');
      return;
    }

    this.#showLoadingNotification();

    const start = performance.now();
    console.debug('CompendiumBrowser: Starting cache preload...');

    this.#loadingPromise = (async () => {
      try {
        const items = [];
        // The flat list is this same array from the start: an open window shows what has arrived
        this.#allItems = items;

        // 1) World items (already in memory)
        if (game.items && typeof game.items.forEach === 'function') {
          for (const item of game.items) items.push(this.#buildItemData(item, true));
          console.debug(`CompendiumBrowser: Loaded ${game.items.size} world items.`);
        } else {
          console.warn('CompendiumBrowser: game.items not available or not iterable.');
        }

        // 2) Compendium packs: items always, effects for the Referee (their tab is the Referee's)
        const packs = game.packs.filter(p => p.visible
          && (p.documentName === 'Item' || (game.user.isGM && p.documentName === 'ActiveEffect')));
        // The packs read in a past session (same system, language and Babele) come from the durable cache:
        // their entries already carry the translated descriptions, so the pack is not read again
        const stamp = this.#cacheStamp();
        const stored = await readPackCache(stamp);
        console.debug(`CompendiumBrowser: ${stored.size} packs from the durable cache, ${packs.length} in the world.`);

        await Promise.all(packs.map(async pack => {
          const packId = pack.metadata?.id || pack.id || pack.collection;
          try {
            const cached = stored.get(packId);
            if (cached?.length) {
              this.#cache.set(packId, cached);
              items.push(...cached);
              this.#renderOpen();
              return;
            }
            const docs = await pack.getDocuments();
            if (!docs.length) return;
            const packItems = docs.map(doc => this.#buildItemData(doc, false, packId));
            this.#cache.set(packId, packItems);
            items.push(...packItems);
            console.debug(`CompendiumBrowser: Pack "${packId}" loaded (${packItems.length}).`);
            this.#renderOpen();
            // Kept for the next session, the entries as they are (descriptions already translated)
            writePackCache(stamp, packId, packItems.map(entry => this.#storable(entry)));
          } catch (err) {
            console.error(`CompendiumBrowser: Failed to process pack "${pack.id}":`, err);
          }
        }));

        this.#cacheReady = true;
        const elapsed = performance.now() - start;
        console.debug(
          `CompendiumBrowser: Cache built in ${elapsed.toFixed(2)}ms with ${items.length} total items.`
        );

        this.#clearLoadingNotification();
        this.#renderOpen();

        // Exibe a mensagem de sucesso apenas uma vez
        if (!this.#successNotified) {
          this.#successNotified = true;
          ui.notifications.info(
            // The shortcut as the user has it now (none: no shortcut in the message)
            currentBinding('openCompendiumBrowser')
              ? game.i18n.format('SDM.CompendiumBrowser.Loaded', { count: items.length, shortcut: bindingLabel(currentBinding('openCompendiumBrowser')) })
              : game.i18n.format('SDM.CompendiumBrowser.LoadedNoKey', { count: items.length }),
            { timeout: 3000 }
          );
        }
      } catch (err) {
        console.error('CompendiumBrowser: Fatal error during cache preload:', err);
        this.#clearLoadingNotification();
        ui.notifications.error(game.i18n.localize('SDM.CompendiumBrowser.LoadError'));
      } finally {
        // Ready even on a fatal error: the window keeps whatever arrived and shows its empty state
        this.#cacheReady = true;
        this.#allItems ??= [];
        this.#loadingPromise = null;
      }
    })();

    return this.#loadingPromise;
  }

  /** The window, if it is open, takes what has arrived (a burst of packs: a single render). */
  static #renderOpen = foundry.utils.debounce(() => {
    const app = ui.windows['compendium-browser'];
    if (app?.rendered) app.render(true);
  }, 200);

  static #showLoadingNotification() {
    if (this.#loadingNotification) return;
    const msg = game.i18n.localize('SDM.CompendiumBrowser.Loading');
    this.#loadingNotification = ui.notifications.info(msg, { classes: ['compendium-loading'] });
  }

  static #clearLoadingNotification() {
    if (this.#loadingNotification) {
      const el = this.#loadingNotification;
      if (el && el.parentNode) el.parentNode.removeChild(el);
      this.#loadingNotification = null;
    }
    document.querySelectorAll('.notification.info.compendium-loading').forEach(el => el.remove());
  }

  static #buildItemData(doc, isWorld, packId = null) {
    const system = doc.system || {};
    const documentClass = doc.documentName ?? 'Item';
    const uuid = isWorld ? `${documentClass}.${doc.id}` : `Compendium.${packId}.${doc.id}`;
    const searchableText = this.#buildSearchableText(doc);

    return {
      _id: doc.id,
      name: doc.name,
      type: doc.type,
      documentClass,
      system: system,
      img: doc.img || (documentClass === 'ActiveEffect' ? 'icons/svg/aura.svg' : 'icons/svg/item-bag.svg'),
      description: typeof doc.description === 'string' ? doc.description : '',
      folder: doc._source?.folder ?? doc.folder ?? null,
      // What the filters read beyond the system: the system's own flags (thermal, blood) and the
      // conditions the effect applies
      flags: { sdm: foundry.utils.deepClone(doc.flags?.sdm ?? {}) },
      statuses: [...(doc.statuses ?? [])],
      // An effect's reach: it follows its item to the bearer (transfer) or stays on the item
      transfer: documentClass === 'ActiveEffect' ? doc.transfer !== false : null,
      uuid: uuid,
      isWorldItem: isWorld,
      packId: packId,
      searchableText: searchableText,
      _source: doc._source || null
    };
  }

  /**
   * An entry as stored: plain data (a DataModel becomes an object), without the copy of its source.
   */
  static #storable(entry) {
    return { ...entry, system: entry.system?.toObject?.() ?? entry.system ?? {}, _source: null };
  }

  /**
   * What a stored cache is only valid for: the system, the language, Babele, and the shape of the entries.
   * A system or Babele update, or another language, reads the packs again.
   */
  static #cacheStamp() {
    const babele = game.modules.get('babele');
    return [game.system.id, game.system.version, game.i18n.lang, babele?.active ? babele.version : '', 'v3'].join('|');
  }

  /** Throw the memory cache away (the Referee's reset in the settings): the next open reads the packs again. */
  static forgetCache() {
    this.#cache.clear();
    this.#allItems = [];
    this.#cacheReady = false;
    this.#successNotified = false;
  }

  /**
   * Description HTML for a card tooltip, or '' when there is no visible text
   * (null, '', or empty markup like '<p></p>'), so the card gets no tooltip at all.
   */
  static #getDescriptionTooltip(description) {
    if (!description || typeof description !== 'string') return '';
    const text = description
      .replace(/<[^>]*>/g, '')
      .replace(/&nbsp;/g, ' ')
      .trim();
    const hasMedia = /<(img|video|iframe|table)\b/i.test(description);
    return text || hasMedia ? description : '';
  }

  static #buildSearchableText(doc) {
    const parts = [doc.name || ''];
    // An effect keeps its description on the document itself, an item in its system
    if (typeof doc.description === 'string') parts.push(doc.description);
    const sys = doc.system || {};
    if (sys.description) parts.push(sys.description);
    if (sys.features) {
      if (Array.isArray(sys.features)) parts.push(sys.features.join(' '));
      else if (typeof sys.features === 'object') parts.push(Object.values(sys.features).join(' '));
    }
    if (sys.categories) {
      if (Array.isArray(sys.categories)) parts.push(sys.categories.join(' '));
      else if (typeof sys.categories === 'object')
        parts.push(Object.values(sys.categories).join(' '));
    }
    if (sys.paths) {
      if (Array.isArray(sys.paths)) parts.push(sys.paths.join(' '));
      else if (typeof sys.paths === 'object') parts.push(Object.values(sys.paths).join(' '));
    }
    return parts.join(' ').toLowerCase();
  }
  // ========================================================

  #filters;
  #selected = new Set();
  /** Result ordering chosen in the results bar ('auto' keeps the original behavior) */
  #sortBy = 'auto';

  static SORT_OPTIONS = {
    auto: 'SDM.CompendiumBrowser.Sort.Auto',
    name: 'SDM.CompendiumBrowser.Sort.Name',
    cost: 'SDM.CompendiumBrowser.Sort.Cost',
    size: 'SDM.CompendiumBrowser.Sort.Size',
    source: 'SDM.CompendiumBrowser.Sort.Source'
  };

  constructor(...args) {
    super(...args);
    this.#filters = this.options.filters?.initial ?? {};
    this.expandedSections = new Map();
    this.tabGroups = this.tabGroups ?? {};
    this.tabGroups.primary = this.options.tab;

    if (foundry.utils.isEmpty(this.options.filters.locked)) {
      const tab = this.constructor.TABS.find(t => t.tab === this.options.tab);
      if (!tab) this.options.tab = 'all-gear';
      this._applyTabFilters(this.options.tab, { keepFilters: true });
    }

    // Fallback: se o cache não estiver pronto, inicia o carregamento (raro)
    if (!CompendiumBrowser.#cacheReady) {
      CompendiumBrowser.preloadCache().catch(e => console.warn('Cache preload failed', e));
    }
  }

  /**
   * The card a context menu entry refers to. With `fixed: true` the menu lives on the
   * document body, so the card comes from the `target` argument, not from the click event.
   */
  static #contextCard(event, target) {
    const candidates = [target, event?.currentTarget, event?.target, event];
    for (const el of candidates) {
      const card = el instanceof HTMLElement ? el.closest('[data-uuid]') : null;
      if (card) return card;
    }
    return null;
  }

  /** @override */
  _onFirstRender(context, options) {
    super._onFirstRender(context, options);

    new ContextMenu(
      this.element,
      '.item-card[data-uuid]',
      [
        {
          label: 'SDM.Item.View',
          icon: '<i class="fa-solid fa-eye"></i>',
          onClick: (event, target) => {
            const card = CompendiumBrowser.#contextCard(event, target);
            if (card) CompendiumBrowser.#onOpenLink(null, card);
          }
        },
        {
          label: 'SDM.Item.Share',
          icon: '<i class="fa-solid fa-share-from-square"></i>',
          // An effect has no item card to share
          visible: (event, target) =>
            CompendiumBrowser.#contextCard(event, target)?.dataset.documentClass !== 'ActiveEffect',
          onClick: async (event, target) => {
            const uuid = CompendiumBrowser.#contextCard(event, target)?.dataset.uuid;
            if (!uuid) return;
            await this.#onSendToChat(uuid);
          }
        },
        {
          label: 'SDM.CompendiumBrowser.AddToToken',
          icon: '<i class="fa-solid fa-user-plus"></i>',
          visible: () => game.user.isGM,
          onClick: async (event, target) => {
            const card = CompendiumBrowser.#contextCard(event, target);
            const uuid = card?.dataset.uuid;
            if (!uuid) return;
            // An effect goes on the actor itself; an item, in its inventory
            if (card.dataset.documentClass === 'ActiveEffect') await CompendiumBrowser.#addEffectToActors(uuid);
            else await CompendiumBrowser.#addToSelectedToken(uuid);
          }
        }
      ],
      // fixed: render the menu on the document body so result cards never cover it
      { jQuery: false, fixed: true }
    );
  }

  /**
   * Who can receive what the browser hands out: the selected tokens' actors (ticked; two tokens of the
   * same linked actor share one entry) plus the characters and caravans.
   */
  static #actorChoices() {
    const ticked = new Map();
    for (const token of canvas?.tokens?.controlled ?? []) {
      const actor = token.actor;
      if (!actor || ticked.has(actor.uuid)) continue;
      ticked.set(actor.uuid, { actor, img: token.document?.texture?.src || actor.img });
    }
    const others = game.actors
      .filter(a => [ActorType.CHARACTER, ActorType.CARAVAN].includes(a.type) && !ticked.has(a.uuid))
      .sort((a, b) => a.name.localeCompare(b.name, game.i18n.lang))
      .map(actor => ({ actor, img: actor.img }));
    return { ticked, choices: [...ticked.values(), ...others] };
  }

  /** The actor checkboxes of the "add to" dialogs. */
  static #actorCheckboxes(ticked, choices) {
    const esc = text => foundry.utils.escapeHTML(String(text ?? ''));
    return choices
      .map(
        ({ actor, img }) => `
        <label class="sdm-give-actor">
          <input type="checkbox" name="actors" value="${esc(actor.uuid)}"${ticked.has(actor.uuid) ? ' checked' : ''} />
          <img src="${esc(img)}" alt="" />
          <span>${esc(actor.name)}</span>
        </label>`
      )
      .join('');
  }

  /**
   * Referee: give the item to the chosen actors. The dialog shows the item and the actors who can
   * take it — the selected tokens' actors come ticked, and with nothing selected the characters and
   * caravans are there to tick — plus how many to add and whether to charge it (the unit price,
   * editable, and the total it makes with the quantity; each one pays the total, and those who
   * can't are skipped).
   */
  static async #addToSelectedToken(uuid) {
    const { ticked, choices } = CompendiumBrowser.#actorChoices();
    if (!choices.length) {
      ui.notifications.warn($l10n('SDM.CompendiumBrowser.NoActor'));
      return;
    }
    const source = await fromUuid(uuid);
    if (source?.documentName !== 'Item') return;
    const esc = text => foundry.utils.escapeHTML(String(text ?? ''));
    const unitPrice = Number(source.system?.cost) || 0;
    const actorChoices = CompendiumBrowser.#actorCheckboxes(ticked, choices);
    const content = `
      <div class="sdm-give-item">
        <div class="sdm-give-who"><img src="${esc(source.img)}" alt="" /><span>${esc(source.name)}</span></div>
      </div>
      <div class="sdm-give-actors">${actorChoices}</div>
      <div class="form-group sdm-give-quantity">
        <label>${esc($l10n('SDM.ItemQuantity'))}</label>
        <input type="number" name="quantity" min="1" step="1" value="1" />
      </div>
      <div class="form-group sdm-give-charge">
        <label><input type="checkbox" name="charge" /> ${esc($l10n('SDM.CompendiumBrowser.Charge'))}</label>
        <span>${esc($l10n('SDM.CashSymbol'))}</span>
        <input type="number" name="price" min="0" step="any" value="${unitPrice || ''}" data-tooltip="SDM.UnitPrice" />
        <span class="sdm-give-eq">=</span>
        <strong class="sdm-give-total" id="sdm-give-total" data-tooltip="SDM.TotalToCharge">${esc($l10n('SDM.CashSymbol'))}${formatNumber(unitPrice)}</strong>
      </div>
      <div class="form-group sdm-give-quantity">
        <label>${esc($l10n('SDM.QuantityByPrice'))}</label>
        <input type="number" name="totalPrice" min="0" step="1" />
      </div>
      <div class="form-group sdm-give-quantity">
        <label>${esc($l10n('SDM.QuantityByWeight'))}</label>
        <input type="number" name="totalWeight" min="0" step="any" />
        <select name="totalWeightUnit">
          <option value="stones">${esc($l10n('SDM.UnitStones'))}</option>
          <option value="sacks">${esc($l10n('SDM.UnitSacks'))}</option>
        </select>
      </div>`;
    const result = await foundry.applications.api.DialogV2.prompt({
      window: { title: 'SDM.CompendiumBrowser.AddToToken', icon: 'fa-solid fa-user-plus' },
      content,
      ok: {
        label: 'SDM.CompendiumBrowser.Add',
        callback: (event, button) => {
          const form = button.form;
          return {
            actors: [...form.querySelectorAll('input[name="actors"]:checked')].map(input => input.value),
            charge: form.elements.charge.checked,
            price: Math.max(0, Number(form.elements.price.value) || 0),
            quantity: Math.max(1, Math.floor(Number(form.elements.quantity.value) || 1))
          };
        }
      },
      rejectClose: false,
      // A DialogV2 has no render callback: the total is wired through the renderDialogV2 hook
      giveItemTotal: ({ unitPrice, quantity }) => `${$l10n('SDM.CashSymbol')}${formatNumber(unitPrice * quantity)}`,
      // And so are the quantity targets: a final price or a final weight sets how many arrive
      giveItemQuantity: {
        price: (price, unitPrice) => quantityForPrice(source.system, price, unitPrice),
        weight: (value, unit) =>
          quantityForWeight(
            source.system,
            convertSizeUnit(Number(value) || 0, unit === 'sacks' ? SizeUnit.SACKS : SizeUnit.STONES, SizeUnit.STONES)
          )
      }
    });
    if (!result) return;

    const chosen = choices.filter(({ actor }) => result.actors.includes(actor.uuid));
    if (!chosen.length) return;
    const total = result.price * result.quantity;
    const priceText = `${$l10n('SDM.CashSymbol')}${formatNumber(total)}`;
    const given = [];
    const skipped = [];
    for (const { actor } of chosen) {
      if (result.charge && total > 0) {
        const paid = await removeCashFromActor(actor, total);
        if (paid === false) {
          skipped.push(actor.name);
          continue;
        }
      }
      // One stack: what the total above charges is what arrives on the sheet
      const data = game.items.fromCompendium(source);
      foundry.utils.setProperty(data, 'system.quantity', result.quantity);
      const [created] = await actor.createEmbeddedDocuments('Item', [data]);
      if (created) given.push(actor.name);
    }
    if (skipped.length) {
      ui.notifications.warn(game.i18n.format('SDM.CompendiumBrowser.NotEnoughCash', { actor: skipped.join(', '), price: priceText }));
    }
    if (given.length) {
      const key = result.quantity > 1 ? 'SDM.CompendiumBrowser.AddedMany' : 'SDM.CompendiumBrowser.Added';
      ui.notifications.info(game.i18n.format(key, { item: source.name, count: result.quantity, actor: given.join(', ') }));
    }
  }

  /**
   * A compendium effect onto the chosen actors (the effects tab's Add to token): what the effect is
   * (its changes, vision, form, thermal and blood flags) goes as it is.
   */
  static async #addEffectToActors(uuid) {
    const { ticked, choices } = CompendiumBrowser.#actorChoices();
    if (!choices.length) {
      ui.notifications.warn($l10n('SDM.CompendiumBrowser.NoActor'));
      return;
    }
    const source = await fromUuid(uuid);
    if (source?.documentName !== 'ActiveEffect') return;
    // A mod changes an item (its own sheet takes it), not an actor; a mod type without the mod flag
    // is an item-only variant of one
    if (source.system?.isItemMod || source.system?.modType) {
      ui.notifications.warn(game.i18n.localize('SDM.ItemModOnItem'));
      return;
    }
    const esc = text => foundry.utils.escapeHTML(String(text ?? ''));
    const content = `
      <div class="sdm-give-item">
        <div class="sdm-give-who"><img src="${esc(source.img)}" alt="" /><span>${esc(source.name)}</span></div>
      </div>
      <div class="sdm-give-actors">${CompendiumBrowser.#actorCheckboxes(ticked, choices)}</div>`;
    const actors = await foundry.applications.api.DialogV2.prompt({
      window: { title: 'SDM.CompendiumBrowser.AddToToken', icon: 'fa-solid fa-user-plus' },
      content,
      ok: {
        label: 'SDM.CompendiumBrowser.Add',
        callback: (event, button) => [...button.form.querySelectorAll('input[name="actors"]:checked')].map(input => input.value)
      },
      rejectClose: false
    });
    if (!actors?.length) return;

    const given = [];
    for (const { actor } of choices) {
      if (!actors.includes(actor.uuid)) continue;
      const data = source.toObject();
      delete data._id;
      delete data._key;
      const [created] = await actor.createEmbeddedDocuments('ActiveEffect', [data]);
      if (created) given.push(actor.name);
    }
    if (given.length) {
      ui.notifications.info(game.i18n.format('SDM.CompendiumBrowser.Added', { item: source.name, actor: given.join(', ') }));
    }
  }

  /** @override */
  _onClose() {
    // A janela será removida do ui.windows automaticamente
    super._onClose();
  }

  get currentFilters() {
    const filters = foundry.utils.mergeObject(this.#filters, this.options.filters.locked, {
      inplace: false
    });
    delete filters.exclusive;
    filters.documentClass ??= 'Item';
    return filters;
  }

  get selected() {
    return this.#selected;
  }

  get displaySelection() {
    return !!this.options.selection.min || !!this.options.selection.max;
  }

  _debouncedSearch = foundry.utils.debounce(
    this.#onSearchName.bind(this),
    this.constructor.SEARCH_DELAY
  );

  _applyTabFilters(tabId, { keepFilters = false } = {}) {
    const tab = this.constructor.TABS.find(t => t.tab === tabId);
    if (!tab) return;
    const { documentClass, types, filterTypes } = tab;
    this.#filters.documentClass = documentClass;
    this.#filters.types = new Set(types);
    if (filterTypes) this.#filters.filterTypes = new Set(filterTypes);
    else delete this.#filters.filterTypes;

    if (!keepFilters) {
      delete this.#filters.additional;
    } else {
      if (this.#filters.additional) {
        delete this.#filters.additional.subtype;
        if (Object.keys(this.#filters.additional).length === 0) {
          delete this.#filters.additional;
        }
      }
    }

    if (tab.initialFilters) {
      this.#filters.additional ??= {};
      foundry.utils.mergeObject(this.#filters.additional, tab.initialFilters);
    }
  }

  #onSearchName(event) {
    const input = event.target.closest('search')?.querySelector('input[type="text"]');
    if (!input) return;
    this.#filters.name = input.value;
    this._searchInputToFocus = input;
    this.render(true).then(() => {
      if (this._searchInputToFocus && document.activeElement !== this._searchInputToFocus) {
        this._searchInputToFocus.focus();
        this._searchInputToFocus.setSelectionRange(
          this._searchInputToFocus.value.length,
          this._searchInputToFocus.value.length
        );
      }
      this._searchInputToFocus = null;
    });
  }

  async changeTab(tab, group, options = {}) {
    if (group !== 'primary') return;
    const entry = this.constructor.TABS.find(t => t.tab === tab);
    if (!entry || (entry.gmOnly && !game.user.isGM)) return;
    this.tabGroups.primary = tab;
    const resetTabs = ['all-gear', 'traits', 'transport', 'effects'];
    const keepFilters = !resetTabs.includes(tab);
    this._applyTabFilters(tab, { keepFilters });
    this.render(true);
  }

  #getCostSubtitle(item) {
    const system = item.system || {};
    if (!system.cost) return '';
    const cost = system.cost * (system.quantity || 1);
    const freq = system.cost_frequency
      ? `/${$l10n(`SDM.Frequency${capitalizeFirstLetter(system.cost_frequency)}`)}`
      : '';
    return `${$l10n('SDM.CashSymbol')}${formatNumber(cost)}${freq}`;
  }

  #getWeightSubtitle(item) {
    const system = item.system || {};
    if (!system.size?.value || system.size.unit === 'cash') return '';
    return `${system.size.value} ${$l10n(`SDM.Unit.${system.size.unit}.abbr`)}`;
  }

  #getTypeLabel(item) {
    const type = item.type;
    const subtype = item.system?.type;
    if (subtype) {
      const key = CONFIG.SDM.gearType[subtype];
      const label = $l10n(key);
      if (label !== key) return label;
    }
    return $l10n(`TYPES.Item.${type}`) || type;
  }

  #getFeatures(item) {
    const system = item.system || {};
    const features = system.features || [];
    const result = [];

    if (system.type === 'power' && system.power?.is_dangerous) {
      result.push({
        label: $l10n('SDM.ItemFeature.dangerousAbbr'),
        tooltip: $l10n('SDM.ItemFeature.dangerousDescription'),
        className: 'dangerous'
      });
    }

    const featureIterable = Array.isArray(features) || features instanceof Set ? features : [];
    for (const feat of featureIterable) {
      let label = $l10n(`SDM.ItemFeature.${feat}Abbr`) || feat;
      if (['area', 'replenish', 'flare', 'pocket', 'resistant'].includes(feat)) {
        const value = system[feat]?.value ?? '';
        if (feat === 'area') {
          const capitalized = value.charAt(0).toUpperCase() + value.slice(1);
          const replacement = $l10n(`SDM.Area${capitalized}Abbr`);
          label = label.replace('#', replacement);
        } else if (feat === 'range') {
          const capitalized = value.charAt(0).toUpperCase() + value.slice(1);
          const replacement = $l10n(`SDM.Range${capitalized}`);
          label = label.replace('#', replacement);
        } else {
          label = label.replace('#', value);
        }
      }
      result.push({
        label,
        tooltip: $l10n(`SDM.ItemFeature.${feat}Description`),
        className: ''
      });
    }
    return result;
  }

  #getSubtitle(doc) {
    const system = doc.system || {};
    const type = doc.type;
    let parts = [];

    if (type === 'gear') {
      const subtype = system.type || system.subtype;
      if (subtype) {
        const label = $l10n(`SDM.GearType.${subtype}`) || subtype;
        parts.push(label);
      }
      if (system.cost) parts.push(`(${$l10n('SDM.CashSymbol')}${formatNumber(system.cost)})`);
    } else if (type === 'trait') {
      const subtype = system.type || system.subtype;
      if (subtype) {
        const label = $l10n(`SDM.TraitType.${subtype}`) || subtype;
        parts.push(label);
      }
    } else if (type === 'burden') {
      const subtype = system.type || system.subtype;
      if (subtype) {
        const label = $l10n(`SDM.BurdenType.${subtype}`) || subtype;
        parts.push(label);
      }
    } else if (type === 'mount' || type === 'vehicle') {
      parts.push(`${$l10n('SDM.FieldCapacity')} ${system.capacity ?? 0}`);
      parts.push(CONFIG.SDM.formatSpeed(system.speed ?? 0));
      if (type === 'vehicle' && system.automatic) parts.push($l10n('SDM.ItemVehicleAutomatic'));
      if (system.cost) parts.push(`(${$l10n('SDM.CashSymbol')}${formatNumber(system.cost)})`);
    }
    return parts.join(' • ');
  }

  #getWeaponDamage(item) {
    const system = item.system || {};
    const weapon = system.weapon || {};
    if (!weapon.damage?.base) return '';
    let dmg = weapon.damage.base;
    if (weapon.damage.versatile) dmg += `/${weapon.damage.versatile}`;
    const range = weapon.range ? ` (${$l10n(CONFIG.SDM.rangeType[weapon.range])})` : '';
    return `⚔️ ${dmg}${range}`;
  }

  #getArmorValue(item) {
    const armor = item.system?.armor || {};
    if (!armor.value) return '';
    return `🛡️ ${armor.value}`;
  }

  #getWardValue(item) {
    const ward = item.system?.ward || {};
    if (!ward.value) return '';
    return `👁️ ${ward.value}`;
  }

  #getValueByPath(obj, path) {
    if (!path) return undefined;
    const parts = path.split('.');
    let current = obj;
    for (const part of parts) {
      if (current === undefined || current === null) return undefined;
      current = current[part];
    }
    return current;
  }

  #getSelectedSubtypes(filters) {
    const subtypeFilter = filters.additional?.subtype;
    if (!subtypeFilter) return [];
    return Object.keys(subtypeFilter).filter(k => subtypeFilter[k]);
  }

  #isFilterRelevant(key, data, selectedSubtypes) {
    const dependencies = {
      weaponRange: ['weapon'],
      armorValue: ['armor'],
      armorType: ['armor'],
      wardValue: ['ward'],
      wardType: ['ward'],
      powerLevel: ['power'],
      powerDangerous: ['power']
    };

    if (dependencies[key]) {
      if (selectedSubtypes.length === 0) return true;
      return dependencies[key].some(st => selectedSubtypes.includes(st));
    }
    return true;
  }

  // ============================================================
  //  FILTERS & MATCH
  // ============================================================
  #matchesFilters(
    doc,
    filters,
    filterDefinitions,
    { skipTextSearch = false, searchableText = null } = {}
  ) {
    if (!skipTextSearch && filters.name) {
      const search = filters.name.toLowerCase();
      let textToSearch = searchableText;
      if (!textToSearch) {
        const fieldsToCheck = [
          doc.name,
          doc.system?.description,
          doc.system?.features,
          doc.system?.categories
        ];
        textToSearch = fieldsToCheck
          .filter(v => v !== undefined && v !== null)
          .map(v => {
            if (Array.isArray(v)) return v.join(' ');
            if (v && typeof v === 'object' && typeof v[Symbol.iterator] === 'function') {
              return Array.from(v).join(' ');
            }
            return String(v);
          })
          .join(' ')
          .toLowerCase();
      }
      if (!textToSearch.includes(search)) return false;
    }

    const additional = filters.additional || {};
    if (foundry.utils.isEmpty(additional)) return true;

    for (const [key, filterValue] of Object.entries(additional)) {
      const def = filterDefinitions.get(key);
      if (!def) continue;

      switch (def.type) {
        case 'set': {
          if (typeof filterValue !== 'object' || filterValue === null || Array.isArray(filterValue))
            continue;
          const selectedKeys = Object.keys(filterValue).filter(k => filterValue[k]);
          if (selectedKeys.length === 0) continue;

          // A filter may bring its own test (a record of changes: any of them of the ticked kinds)
          if (def.config.test) {
            if (!def.config.test(doc, selectedKeys)) return false;
            break;
          }

          const docValue = this.#getValueByPath(doc, def.config.keyPath);

          const hasAnySelected = value => {
            if (Array.isArray(value)) {
              return value.some(v => selectedKeys.includes(v));
            }
            if (value instanceof Set) {
              return [...value].some(v => selectedKeys.includes(v));
            }
            if (value && typeof value === 'object') {
              // A record of switches (an effect's senses): on when one of the ticked ones is on
              return selectedKeys.some(k => !!value[k]);
            }
            return selectedKeys.includes(value);
          };

          if (!hasAnySelected(docValue)) return false;
          break;
        }
        case 'boolean': {
          const expected = !!filterValue;
          // A filter may bring its own test (a formula that must be filled, a set that must not be empty)
          const docValue = def.config.test ? def.config.test(doc) : this.#getValueByPath(doc, def.config.keyPath);
          if (!!docValue !== expected) return false;
          break;
        }
        case 'range': {
          if (typeof filterValue !== 'object' || filterValue === null) continue;
          const docValue = this.#getValueByPath(doc, def.config.keyPath);
          if (docValue === undefined || docValue === null) return false;
          const min = filterValue.min;
          const max = filterValue.max;
          if (min !== undefined && docValue < min) return false;
          if (max !== undefined && docValue > max) return false;
          break;
        }
        default:
          continue;
      }
    }
    return true;
  }

  async _prepareContext(options) {
    const context = await super._prepareContext(options);
    context.filters = this.currentFilters;

    // The filters come from the data models of the tab's documents (effects have none of their own)
    const dataModels = CONFIG[context.filters.documentClass]?.dataModels;
    let filterDefinitions = new Map();
    if (dataModels) {
      let entries = Object.entries(dataModels);
      const filterTypes = context.filters.filterTypes?.size
        ? context.filters.filterTypes
        : context.filters.types;
      if (filterTypes?.size) {
        entries = entries.filter(([type]) => filterTypes.has(type));
      }
      filterDefinitions =
        entries
          .map(([, model]) => model.compendiumBrowserFilters ?? new Map())
          .reduce(
            (final, second) => CompendiumBrowser.intersectFilters(second, final, context.filters),
            null
          ) ?? new Map();
    }
    context.filterDefinitions = filterDefinitions;

    const activeTab = this.tabGroups.primary;
    context.tabs = this.constructor.TABS.filter(t => !t.gmOnly || game.user.isGM).map(t => ({
      ...t,
      active: t.tab === activeTab
    }));

    context.searchValue = this.#filters.name || '';
    context.filterGroups = this.#prepareFilterGroups(context);
    context.activeFilters = this.#prepareActiveFilters(context);
    context.sortBy = this.#sortBy;
    context.sortOptions = Object.fromEntries(
      Object.entries(this.constructor.SORT_OPTIONS).map(([k, v]) => [k, $l10n(v)])
    );

    const resultsData = await this.#prepareResults(context, options);
    context.results = resultsData.results;
    context.resultsCount = game.i18n.format('SDM.CompendiumBrowser.ResultsCount', {
      count: formatNumber(context.results.length)
    });
    context.displaySelection = resultsData.displaySelection;
    context.emptyMessage = resultsData.emptyMessage;

    const footerData = this.#prepareFooter(context);
    context.summary = footerData.summary;
    context.invalid = footerData.invalid;
    context.invalidTooltip = footerData.invalidTooltip;

    return context;
  }

  #prepareFilterGroups(context) {
    const filterDefinitions = context.filterDefinitions || new Map();
    const lockExclusive = this.options.filters.locked.exclusive === true;
    const additional = [];
    const selectedSubtypes = this.#getSelectedSubtypes(context.filters);

    for (const [key, data] of filterDefinitions.entries()) {
      if (!this.#isFilterRelevant(key, data, selectedSubtypes)) continue;

      let sort = 0;
      switch (data.type) {
        case 'boolean':
          sort = 1;
          break;
        case 'range':
          sort = 2;
          break;
        case 'set':
          sort = 3;
          break;
      }

      const generateLocked = (value, def) => {
        if (lockExclusive && value !== undefined) {
          if (def?.type === 'range') return { min: true, max: true };
          if (def?.type === 'set' && def.config?.choices) {
            return Object.fromEntries(Object.keys(def.config.choices).map(k => [k, true]));
          }
          return true;
        }
        if (foundry.utils.getType(value) === 'Object') {
          return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, generateLocked(v)]));
        }
        return value !== undefined;
      };

      data.expandId = key;

      if (data.type === 'range') {
        const currentValue = context.filters.additional?.[key] || {};
        const rangeValue = {
          min: Number.isInteger(currentValue.min) ? currentValue.min : '',
          max: Number.isInteger(currentValue.max) ? currentValue.max : ''
        };
        additional.push({
          ...data,
          key,
          sort,
          value: rangeValue,
          locked: generateLocked(this.options.filters.locked?.additional?.[key], data)
        });
        continue;
      }

      if (data.type === 'set') {
        let choices =
          foundry.utils.getType(data.config.choices) === 'function'
            ? data.config.choices(context.filters)
            : data.config.choices;
        if (foundry.utils.getType(choices) !== 'Object') continue;

        if (data.config.sort) {
          let entries = Object.entries(choices);
          if (typeof data.config.sort === 'function') {
            entries.sort(data.config.sort);
          } else if (data.config.sort === 'asc' || data.config.sort === true) {
            entries.sort((a, b) => {
              const labelA = $l10n(a[1]);
              const labelB = $l10n(b[1]);
              return labelA.localeCompare(labelB);
            });
          } else if (data.config.sort === 'desc') {
            entries.sort((a, b) => {
              const labelA = $l10n(a[1]);
              const labelB = $l10n(b[1]);
              return labelB.localeCompare(labelA);
            });
          }
          data.config.choices = Object.fromEntries(entries);
          choices = data.config.choices;
        }

        const groups = Object.entries(choices).reduce((groups, [k, v]) => {
          groups[v.group] ??= {};
          groups[v.group][k] = v;
          return groups;
        }, {});

        if (Object.keys(groups).length > 1) {
          Object.entries(groups).forEach(([group, groupChoices]) => {
            additional.push({
              ...data,
              key,
              sort,
              expandId: `${key}-${group}`,
              expanded:
                this.expandedSections.get(`${key}-${group}`) ?? !data.config.collapseGroup?.(group),
              label: game.i18n.format('SDM.CompendiumBrowser.Filters.Grouped', {
                type: $l10n(data.label),
                group
              }),
              config: { ...data.config, choices: groupChoices },
              value: context.filters.additional?.[key],
              locked: generateLocked(this.options.filters.locked?.additional?.[key], data)
            });
          });
        } else {
          additional.push({
            ...data,
            key,
            sort,
            expanded: this.expandedSections.get(data.expandId) ?? !data.collapseGroup?.(null),
            value: context.filters.additional?.[key],
            locked: generateLocked(this.options.filters.locked?.additional?.[key], data)
          });
        }
        continue;
      }

      additional.push({
        ...data,
        key,
        sort,
        value: context.filters.additional?.[key],
        locked: generateLocked(this.options.filters.locked?.additional?.[key], data)
      });
    }

    const groups = [];
    for (const groupDef of this.constructor.FILTER_GROUPS) {
      const groupKey = groupDef.key;
      const filtersInGroup = additional.filter(f => groupDef.keys.includes(f.key));
      if (filtersInGroup.length === 0) continue;
      const defaultExpanded = groupKey === 'common';
      const expanded = this.expandedSections.get(`group-${groupKey}`) ?? defaultExpanded;
      groups.push({
        groupKey,
        groupLabel: groupDef.label,
        expanded,
        count: filtersInGroup.reduce((sum, f) => sum + CompendiumBrowser.#countActive(f), 0),
        filters: filtersInGroup
      });
    }
    additional.sort((a, b) => a.sort - b.sort);
    return groups;
  }

  // ======================== CACHED RESULTS =========================
  async #prepareResults(context, options) {
    const filters = context.filters;
    const types = filters.types || new Set();
    const filterDefinitions = context.filterDefinitions;

    // No cache yet: the window shows right away and fills in as the packs arrive (open() started the load)
    const loading = !CompendiumBrowser.#cacheReady;
    if (loading) CompendiumBrowser.preloadCache();

    let candidates = CompendiumBrowser.#allItems;

    if (!game.user.isGM) {
      candidates = candidates.filter(item => {
        if (!item.isWorldItem) return true;
        const worldItem = game.items.get(item._id);
        if (!worldItem) return false;
        return worldItem.testUserPermission(game.user, CONST.DOCUMENT_OWNERSHIP_LEVELS.LIMITED);
      });
    }

    // The tab's kind of document: items, or the Referee's effects
    const documentClass = filters.documentClass ?? 'Item';
    candidates = candidates.filter(item => (item.documentClass ?? 'Item') === documentClass);
    if (documentClass === 'ActiveEffect' && !game.user.isGM) return { results: [], displaySelection: false, emptyMessage: null };

    if (types.size) {
      candidates = candidates.filter(item => types.has(item.type));
    }

    candidates = candidates.filter(item =>
      this.#matchesFilters(item, filters, filterDefinitions, {
        skipTextSearch: true
      })
    );

    if (filters.name) {
      const search = filters.name.toLowerCase();
      candidates = candidates.filter(item => item.searchableText.includes(search));
    }

    const hasCostFilter = !!(
      filters.additional?.cost?.min !== undefined || filters.additional?.cost?.max !== undefined
    );
    if (hasCostFilter) {
      candidates.sort((a, b) => (a.system?.cost ?? Infinity) - (b.system?.cost ?? Infinity));
    } else {
      candidates.sort((a, b) => a.name.localeCompare(b.name, game.i18n.lang));
    }

    const hasFeature = (features, key) => {
      if (!features) return false;
      if (Array.isArray(features)) return features.includes(key);
      if (features instanceof Set) return features.has(key);
      return false;
    };

    const results = candidates.map(item => {
      const system = item.system || {};
      const type = item.type;
      const features = system.features || [];

      const isWeapon =
        type === 'gear' && (system.type === 'weapon' || hasFeature(features, 'weapon'));
      const isArmor = type === 'gear' && (system.type === 'armor' || hasFeature(features, 'armor'));
      const isWard = type === 'gear' && (system.type === 'ward' || hasFeature(features, 'ward'));
      const isPower = type === 'gear' && system.type === 'power';
      const isTransport = type === 'mount' || type === 'vehicle';
      const isVersatile = hasFeature(features, 'versatile');

      let weaponDisplay = '';
      if (isWeapon && system.weapon?.damage) {
        const base = system.weapon.damage.base;
        const versatile =
          system.weapon.versatile || isVersatile ? `/${system.weapon.damage.versatile}` : '';
        const rangeKey = system.weapon.range;
        const rangeLabel = rangeKey ? $l10n(CONFIG.SDM.rangeType?.[rangeKey] || rangeKey) : '';
        const range = rangeLabel ? ` (${rangeLabel})` : '';
        // What its damage is (a type, when it has one)
        const typeLabel = system.weapon.damage.type ? ` · ${damageTypeLabel(system.weapon.damage.type)}` : '';
        weaponDisplay = `${base}${versatile}${typeLabel}${range}`;
      }

      let armorValue = '';
      if (isArmor && system.armor?.value !== undefined) armorValue = system.armor.value;
      let wardValue = '';
      if (isWard && system.ward?.value !== undefined) wardValue = system.ward.value;

      let sourceLabel = item.isWorldItem ? $l10n('SDM.WorldItem') : '';
      if (!item.isWorldItem && item.packId) {
        const pack =
          game.packs.get(item.packId) ?? game.packs.find(p => p.collection === item.packId);
        if (pack) sourceLabel = pack.metadata?.label || item.packId;
      }
      if (!item.isWorldItem && (item.folder ?? item._source?.folder)) {
        const pack =
          game.packs.get(item.packId) ?? game.packs.find(p => p.collection === item.packId);
        if (pack?.folders) {
          const folderName = pack.folders.get(item.folder ?? item._source?.folder)?.name;
          if (folderName) sourceLabel += ` (${folderName})`;
        }
      }

      return {
        uuid: item.uuid,
        name: item.name,
        img: item.img,
        documentClass: item.documentClass ?? 'Item',
        subtitle: this.#getSubtitle(item),
        source: sourceLabel,
        document: item,
        isWorldItem: item.isWorldItem,
        extraInfo: '',
        isWeapon,
        isArmor,
        isWard,
        isPower,
        isTransport,
        powerLevel: isPower ? system.power?.level || '' : '',
        weaponDisplay,
        armorValue,
        wardValue,
        costSubtitle: this.#getCostSubtitle(item),
        weightSubtitle: this.#getWeightSubtitle(item),
        typeLabel: item.documentClass === 'ActiveEffect' ? '' : this.#getTypeLabel(item),
        features: this.#getFeatures(item),
        tooltip: CompendiumBrowser.#getDescriptionTooltip(system.description || item.description)
      };
    });

    this.#sortResults(results);

    return {
      results,
      displaySelection: this.displaySelection,
      emptyMessage: results.length === 0
        ? (loading ? 'SDM.CompendiumBrowser.LoadingResults' : 'SDM.CompendiumBrowser.NoResults')
        : null
    };
  }

  /** Number of active values in a prepared filter (used by the group badges). */
  static #countActive(filter) {
    const value = filter.value;
    if (filter.type === 'range') {
      return (value?.min !== '' && value?.min !== undefined) ||
        (value?.max !== '' && value?.max !== undefined)
        ? 1
        : 0;
    }
    if (filter.type === 'boolean') return value ? 1 : 0;
    if (filter.type === 'set') {
      if (!value || typeof value !== 'object') return 0;
      return Object.keys(filter.config?.choices ?? {}).filter(k => value[k]).length;
    }
    return 0;
  }

  /** Chips for the results bar: the text search and every active filter value. */
  #prepareActiveFilters(context) {
    const chips = [];
    // A label is an i18n key or a text (localize leaves a text as it is)
    const label = text => (typeof text === 'string' ? $l10n(text) : text);

    if (context.filters.name) {
      chips.push({ key: 'name', label: `“${context.filters.name}”` });
    }

    const additional = context.filters.additional ?? {};
    // Filters a tab sets by itself (e.g. the weapons tab) are not shown as removable chips
    const tab = this.constructor.TABS.find(t => t.tab === this.tabGroups.primary);
    const tabKeys = new Set(Object.keys(tab?.initialFilters ?? {}));

    for (const [key, value] of Object.entries(additional)) {
      if (tabKeys.has(key)) continue;
      const def = context.filterDefinitions?.get(key);
      if (!def) continue;
      const name = label(def.label);

      if (def.type === 'range') {
        const min = value?.min;
        const max = value?.max;
        if (min === undefined && max === undefined) continue;
        const from = min === undefined ? '…' : formatNumber(min);
        const to = max === undefined ? '…' : formatNumber(max);
        chips.push({ key, label: `${name}: ${from}–${to}` });
      } else if (def.type === 'boolean') {
        if (value) chips.push({ key, label: name });
      } else if (def.type === 'set' && value && typeof value === 'object') {
        const choices =
          typeof def.config?.choices === 'function'
            ? def.config.choices(context.filters)
            : (def.config?.choices ?? {});
        for (const [choice, on] of Object.entries(value)) {
          if (!on) continue;
          const c = choices[choice];
          const choiceLabel = label(typeof c === 'string' ? c : (c?.label ?? choice));
          chips.push({ key, choice, label: `${name}: ${choiceLabel}` });
        }
      }
    }
    return chips;
  }

  #sortResults(results) {
    const lang = game.i18n.lang;
    const byName = (a, b) => a.name.localeCompare(b.name, lang);
    const cost = r => {
      const c = Number(r.document?.system?.cost);
      return Number.isFinite(c) && c > 0 ? c : Infinity;
    };
    const size = r => {
      const s = r.document?.system?.size;
      if (!s || s.value === undefined || s.value === null) return Infinity;
      try {
        return convertSizeUnit(Number(s.value) || 0, s.unit || SizeUnit.STONES, SizeUnit.STONES);
      } catch {
        return Number(s.value) || 0;
      }
    };

    switch (this.#sortBy) {
      case 'name':
        results.sort(byName);
        break;
      case 'cost':
        results.sort((a, b) => cost(a) - cost(b) || byName(a, b));
        break;
      case 'size':
        results.sort((a, b) => size(a) - size(b) || byName(a, b));
        break;
      case 'source':
        results.sort(
          (a, b) => (a.source || '').localeCompare(b.source || '', lang) || byName(a, b)
        );
        break;
      default:
        // 'auto': keep the order computed above (by cost when filtering by cost, else by name)
        break;
    }
  }

  #prepareFooter(context) {
    if (!this.displaySelection) {
      return { summary: '', invalid: false, invalidTooltip: '' };
    }
    const count = this.#selected.size;
    const min = this.options.selection.min ?? 0;
    const max = this.options.selection.max ?? Infinity;
    const summary = game.i18n.format('SDM.CompendiumBrowser.SelectionSummary', {
      count,
      min: min || '–',
      max: max === Infinity ? '∞' : max
    });
    const invalid = count < min || count > max;
    const invalidTooltip = invalid ? $l10n('SDM.CompendiumBrowser.SelectionInvalid') : '';
    return { summary, invalid, invalidTooltip };
  }

  static intersectFilters(first, second, currentFilters) {
    const final = new Map();
    for (const [key, firstConfig] of first.entries()) {
      const secondConfig = second?.get(key);
      if (secondConfig?.type && firstConfig.type !== secondConfig.type) continue;
      const finalConfig = foundry.utils.deepClone(firstConfig);
      if (foundry.utils.getType(finalConfig.config?.choices) === 'function') {
        finalConfig.config.choices = finalConfig.config.choices(currentFilters);
      }

      switch (secondConfig?.type) {
        case 'range':
          if ('min' in firstConfig.config || 'min' in secondConfig.config) {
            if (!('min' in firstConfig.config) || !('min' in secondConfig.config)) continue;
            finalConfig.config.min = Math.max(firstConfig.config.min, secondConfig.config.min);
          }
          if ('max' in firstConfig.config || 'max' in secondConfig.config) {
            if (!('max' in firstConfig.config) || !('max' in secondConfig.config)) continue;
            finalConfig.config.max = Math.min(firstConfig.config.max, secondConfig.config.max);
          }
          if (
            'min' in finalConfig.config &&
            'max' in finalConfig.config &&
            finalConfig.config.min > finalConfig.config.max
          )
            continue;
          break;
        case 'set':
          const choices =
            foundry.utils.getType(secondConfig.config.choices) === 'function'
              ? secondConfig.config.choices(currentFilters)
              : secondConfig.config.choices;
          Object.keys(finalConfig.config.choices).forEach(k => {
            if (!(k in choices)) delete finalConfig.config.choices[k];
          });
          if (foundry.utils.isEmpty(finalConfig.config.choices)) continue;
          break;
      }
      final.set(key, finalConfig);
    }
    return final;
  }

  /** @this {CompendiumBrowser} */
  static #onHandleSubmit(event, form, formData) {
    event.preventDefault();
  }

  /** @this {CompendiumBrowser} */
  static #onClearName(event, target) {
    const input = target.closest('search')?.querySelector(':scope > input');
    if (input) {
      input.value = '';
      this.#filters.name = '';
      this.render(true);
    }
  }

  /** @this {CompendiumBrowser} */
  static #onOpenLink(event, target) {
    const uuid = target.closest('[data-uuid]')?.dataset.uuid;
    if (uuid) {
      fromUuid(uuid).then(doc => doc?.sheet?.render(true));
    }
  }

  /** @this {CompendiumBrowser} */
  static #onSetFilter(event, target) {
    const { name, checked, type, value, dataset } = target;
    if (!name.startsWith('additional.')) return;

    if (!this.#filters.additional) {
      this.#filters.additional = {};
    }

    if (dataset.dtype === 'Number') {
      const match = name.match(/additional\.(\w+)\.(min|max)/);
      if (match) {
        const [, rangeKey, rangePart] = match;
        if (!this.#filters.additional[rangeKey]) {
          this.#filters.additional[rangeKey] = {};
        }
        const num = parseInt(value, 10);
        if (value === '' || isNaN(num)) {
          delete this.#filters.additional[rangeKey][rangePart];
          if (Object.keys(this.#filters.additional[rangeKey]).length === 0) {
            delete this.#filters.additional[rangeKey];
          }
        } else {
          this.#filters.additional[rangeKey][rangePart] = num;
        }
        this.render(true);
        return;
      }
    }

    const path = name.split('.');
    const key = path[1];
    const subKey = path[2];

    if (subKey) {
      if (!this.#filters.additional[key]) this.#filters.additional[key] = {};
      this.#filters.additional[key][subKey] = checked;
      this.render(true);
      return;
    }

    if (type === 'checkbox') {
      // A filter that is off is no filter at all (not "must be false")
      if (checked) this.#filters.additional[key] = true;
      else delete this.#filters.additional[key];
      this.render(true);
    }
  }

  /** @this {CompendiumBrowser} */
  static #onRemoveFilter(event, target) {
    const { key, choice } = target.dataset;
    if (key === 'name') {
      this.#filters.name = '';
    } else if (this.#filters.additional?.[key] !== undefined) {
      if (choice && typeof this.#filters.additional[key] === 'object') {
        delete this.#filters.additional[key][choice];
        if (!Object.values(this.#filters.additional[key]).some(Boolean)) {
          delete this.#filters.additional[key];
        }
      } else {
        delete this.#filters.additional[key];
      }
    }
    this.render(true);
  }

  /** @this {CompendiumBrowser} */
  static #onClearFilters() {
    this.#filters.name = '';
    // Keep the filters the current tab sets by itself
    const tab = this.constructor.TABS.find(t => t.tab === this.tabGroups.primary);
    delete this.#filters.additional;
    if (tab?.initialFilters) {
      this.#filters.additional = foundry.utils.deepClone(tab.initialFilters);
    }
    this.render(true);
  }

  /** @this {CompendiumBrowser} */
  static #onSubmitSearch(event, target) {
    const input = this.element.querySelector('search input[type="text"]');
    if (input) {
      this.#filters.name = input.value;
      this.render(true);
    }
  }

  /** @this {CompendiumBrowser} */
  static #onToggleGroup(event, target) {
    const header = target.closest('.group-header');
    if (!header) return;
    const group = header.closest('.filter-group');
    if (!group) return;

    const content = group.querySelector('.group-content');
    const icon = header.querySelector('i');
    const groupKey = group.dataset.group;
    const isExpanded = !content.classList.contains('collapsed');

    if (isExpanded) {
      content.classList.add('collapsed');
      if (icon) icon.className = 'fas fa-chevron-right';
      this.expandedSections.set(`group-${groupKey}`, false);
    } else {
      const container = group.closest('.filter-container') || document;
      const allGroups = container.querySelectorAll('.filter-group');

      allGroups.forEach(otherGroup => {
        if (otherGroup === group) return;

        const otherContent = otherGroup.querySelector('.group-content');
        const otherIcon = otherGroup.querySelector('.group-header i');
        const otherKey = otherGroup.dataset.group;

        if (otherContent && !otherContent.classList.contains('collapsed')) {
          otherContent.classList.add('collapsed');
          if (otherIcon) otherIcon.className = 'fas fa-chevron-right';
          if (otherKey) this.expandedSections.set(`group-${otherKey}`, false);
        }
      });

      content.classList.remove('collapsed');
      if (icon) icon.className = 'fas fa-chevron-down';
      this.expandedSections.set(`group-${groupKey}`, true);
    }
  }

  static injectSidebarButton(html) {
    const button = document.createElement('button');
    button.type = 'button';
    button.classList.add('open-compendium-browser');
    button.style = 'flex-basis: 100%';
    button.innerHTML = `
      <i class="fa-solid fa-book-open-reader"></i>
      ${$l10n('SDM.CompendiumBrowser.Open')}
    `;
    button.addEventListener('click', () => CompendiumBrowser.open());

    let headerActions = html.querySelector('.header-actions');
    if (!headerActions) {
      headerActions = document.createElement('div');
      headerActions.className = 'header-actions action-buttons flexrow';
      html.querySelector(':scope > header').insertAdjacentElement('afterbegin', headerActions);
    }
    headerActions.append(button);
  }

  _attachFrameListeners() {
    super._attachFrameListeners();

    this.element.addEventListener('change', event => {
      const target = event.target;
      if (target.matches('select[name="cbSortBy"]')) {
        this.#sortBy = target.value || 'auto';
        this.render(true);
        return;
      }
      if (!target.matches('input[name^="additional."]')) return;

      const match = target.name.match(/additional\.(\w+)\.(min|max)/);
      if (match && target.dataset.dtype === 'Number') {
        const [, key, part] = match;
        const value = target.value.trim();
        const num = parseInt(value, 10);

        if (!this.#filters.additional) this.#filters.additional = {};
        if (!this.#filters.additional[key]) this.#filters.additional[key] = {};

        if (value === '' || isNaN(num)) {
          delete this.#filters.additional[key][part];
          if (Object.keys(this.#filters.additional[key]).length === 0) {
            delete this.#filters.additional[key];
          }
        } else {
          this.#filters.additional[key][part] = num;
        }
        this.render(true);
        return;
      }

      if (target.type === 'checkbox') {
        CompendiumBrowser.#onSetFilter.call(this, event, target);
      }
    });

    // Typing doesn't search (slow typing kept firing it): Enter, the search button, or leaving the field
    this.element.addEventListener('change', event => {
      const input = event.target;
      if (!input.matches('search input[type="text"]')) return;
      if ((this.#filters.name ?? '') === input.value) return;
      CompendiumBrowser.#onSubmitSearch.call(this, event, input);
    });

    this.element.addEventListener('keydown', event => {
      const input = event.target.closest('search input[type="text"]');
      if (input && event.key === 'Enter') {
        event.preventDefault();
        this._debouncedSearch.cancel?.();
        CompendiumBrowser.#onSubmitSearch.call(this, event, input);
      }
    });

    this.element.addEventListener('click', event => {
      const tabLink = event.target.closest('.tabs-horizontal a[data-tab]');
      if (!tabLink) return;
      event.preventDefault();
      this.changeTab(tabLink.dataset.tab, 'primary');
    });

    this.element.addEventListener('dragstart', event => {
      const card = event.target.closest('.item-card');
      if (!card) return;
      const uuid = card.dataset.uuid;
      if (!uuid) return;
      const dragData = JSON.stringify({ type: card.dataset.documentClass || 'Item', uuid });
      event.dataTransfer.setData('text/plain', dragData);
      event.dataTransfer.effectAllowed = 'copy';

      const dragImage = card.cloneNode(true);
      dragImage.style.position = 'absolute';
      dragImage.style.top = '-1000px';
      dragImage.style.width = '260px';
      dragImage.style.background = 'var(--color-bg-primary)';
      dragImage.style.border = '1px solid var(--color-text-primary)';
      dragImage.style.borderRadius = '6px';
      dragImage.style.padding = '6px';
      document.body.appendChild(dragImage);
      event.dataTransfer.setDragImage(dragImage, 10, 10);
      setTimeout(() => document.body.removeChild(dragImage), 0);
    });
  }

  async #onSendToChat(uuid) {
    const doc = await fromUuid(uuid);
    if (!doc) {
      ui.notifications.warn('Item not found.');
      return;
    }
    if (typeof doc.sendToChat === 'function') {
      await doc.sendToChat({ actor: null });
    } else {
      const content = await renderTemplate('systems/sdm/templates/chat/item-card.hbs', {
        item: doc,
        collapsed: false
      });
      await ChatMessage.create({ content, flavor: doc.name });
    }
  }
}

// Expor globalmente para facilitar testes no console
globalThis.CompendiumBrowser = CompendiumBrowser;
