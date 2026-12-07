import { listedEffects } from '../helpers/auras.mjs';
import { bindCollapsibleSections } from '../helpers/collapsibleSections.mjs';
import { ACTOR_COUNTER_ACTIONS, getCounters, stepCounter } from '../helpers/counters.mjs';
import CompendiumBrowser from '../app/compendium-browser.mjs';
import TokenPlacement from '../canvas/token-placement.mjs';
import { makeNpcFriendly } from '../items/petItem.mjs';
import { ActorType, GearType, ItemType, SizeUnit, SLOTS_PER_SACK } from '../helpers/constants.mjs';
import { prepareActiveEffectCategories } from '../helpers/effects.mjs';
import {
  $fmt,
  $l10n,
  constructHTMLButton,
  foundryVersionIsAtLeast,
  getSeasonAndWeek
} from '../helpers/globalUtils.mjs';
import {
  convertSizeUnit,
  convertToCash,
  getSlotsTaken,
  ITEMS_ALLOWED_IN_CONTAINERS,
  ITEMS_NOT_ALLOWED_IN_CARAVANS,
  SUBTYPES_NOT_ALLOWED_IN_CARAVANS
} from '../helpers/itemUtils.mjs';
import { templatePath } from '../helpers/templates.mjs';
import { animateItem, deanimateItem, isAnimationBlocked, requestAnimation } from '../helpers/animatedItems.mjs';
import { pullMultiplier, vehiclePullMode } from '../helpers/transportUtils.mjs';
import { openItemTransferDialog } from '../items/transfer.mjs';
import { bindNumberInputs, unformatNumberInputs, reformatNumberInputs } from '../helpers/numberFormat.mjs';
import { getCompactMode, setCompactMode } from '../helpers/sheetPrefs.mjs';
import { bondPartner, bondRole, isBondMirror } from '../helpers/bonds.mjs';
import { petMarkOf } from '../helpers/petVisuals.mjs';

const { api, sheets } = foundry.applications;
const { DialogV2 } = foundry.applications.api;
const DragDrop = foundry.applications.ux.DragDrop.implementation;
const FilePicker = foundry.applications.apps.FilePicker.implementation;
const TextEditor = foundry.applications.ux.TextEditor.implementation;
const { performIntegerSort } = foundry.utils;

const FLAG_SCOPE = 'sdm';
const FLAG_SACK = 'sackIndex';

// Item types that are allowed on caravans but never placed into (or consume) sacks
const SACK_EXCLUDED_TYPES = [...ITEMS_NOT_ALLOWED_IN_CARAVANS, ItemType.MOUNT, ItemType.VEHICLE];
const TRANSPORT_ITEM_TYPES = [ItemType.MOUNT, ItemType.VEHICLE];

/**
 * Extend the basic ActorSheet with some very simple modifications
 * @extends {ActorSheetV2}
 */
export class SdmCaravanSheet extends api.HandlebarsApplicationMixin(sheets.ActorSheetV2) {
  constructor(options = {}) {
    super(options);
    this.#dragDrop = this.#createDragDropHandlers();
  }

  /** @override */
  static DEFAULT_OPTIONS = {
    classes: ['sdm', 'actor', 'caravan'],
    position: {
      width: 800,
      height: 800
    },
    window: {
      resizable: true
    },
    actions: {
      ...ACTOR_COUNTER_ACTIONS,
      createDoc: this._createAndViewDoc,
      deleteDoc: this._deleteDoc,
      onEditImage: this._onEditImage,
      roll: this._onRoll,
      toggleEffect: this._toggleEffect,
      transferItem: this._onTransferItem,
      viewDoc: this._viewDoc,
      openDoc: { handler: this._openDoc, buttons: [0] },
      addTransport: this._addTransport,
      deleteTransport: this._deleteTransport,
      deleteCrew: this._deleteCrew,
      addRoute: this._addRoute,
      deleteRoute: this._deleteRoute,
      consumeSupplies: this._consumeSupplies,
      radioToggle: this._radioToggle,
      viewCrewMember: this._viewCrewMember,
      openPetSheet: this._onOpenPetSheet,
      toggleCompact: this._onToggleCompact,
      placeCrewMembers: this._onPlaceCrewMembers,
      openCompendiumBrowser: this._onOpenCompendiumBrowser,
      deployRide: this._onDeployRide,
      recallRide: this._onRecallRide,
      requestDeployRide: this._onRequestDeployRide,
      assignMountVehicle: this._onAssignMountVehicle,
      setMountPullMode: this._onSetMountPullMode
    },
    // Custom property that's merged into `this.options`
    dragDrop: [{ dragSelector: '[data-drag]', dropSelector: '[data-drop], [data-item-id]' }],
    form: {
      submitOnChange: true
    }
  };

  /** @override */
  static PARTS = {
    header: {
      template: templatePath('actor/caravan/header')
    },
    tabs: {
      // Foundry-provided generic template
      template: 'templates/generic/tab-navigation.hbs'
    },
    inventory: {
      template: templatePath('actor/caravan/inventory'),
      scrollable: ['']
    },
    biography: {
      template: templatePath('actor/biography'),
      scrollable: ['']
    },
    notes: {
      template: templatePath('actor/notes'),
      scrollable: ['']
    },
    effects: {
      template: templatePath('actor/effects'),
      scrollable: ['']
    },
    transport: {
      template: templatePath('actor/caravan/transport'),
      scrollable: ['']
    },
    crew: {
      template: templatePath('actor/caravan/crew'),
      scrollable: ['']
    },
    routes: {
      template: templatePath('actor/caravan/routes'),
      scrollable: ['']
    }
  };

  /** @override */
  _configureRenderOptions(options) {
    super._configureRenderOptions(options);
    // Not all parts always render
    options.parts = ['header', 'tabs'];
    // Don't show the other tabs if only limited view
    if (!this.document.limited) {
      options.parts.push('inventory', 'crew', 'transport', 'routes', 'notes', 'effects');
    }
    options.parts.push('biography');
  }

  /* -------------------------------------------- */

  /** @inheritdoc */
  async _renderFrame(options) {
    const frame = await super._renderFrame(options);

    const buttons = [
      constructHTMLButton({
        label: '',
        classes: ['header-control', 'icon', 'fa-solid', 'fa-location-pin'],
        dataset: { action: 'placeCrewMembers', tooltip: 'SDM.PlaceCrewMembers' }
      }),
      constructHTMLButton({
        label: '',
        classes: ['header-control', 'icon', 'fa-solid', 'fa-compress'],
        dataset: { action: 'toggleCompact', tooltip: 'SDM.CompactMode' }
      })
    ];

    buttons.push(
      constructHTMLButton({
        label: '',
        classes: ['header-control', 'icon', 'fa-solid', 'fa-book-open-reader'],
        dataset: { action: 'openCompendiumBrowser', tooltip: 'SDM.CompendiumBrowser.Title' }
      })
    );

    this.window.controls.after(...buttons);

    return frame;
  }

  /** @override */
  async _prepareContext(options) {
    let caravanWeek;
    let caravanMonth;
    let caravanDate;
    let caravanDateShort;
    let calendariaIntegration = false;
    if (globalThis.CALENDARIA) {
      const currentDate = globalThis.CALENDARIA.api.getCurrentDateTime();
      const weekday = globalThis.CALENDARIA.api.getCurrentWeekday();
      const { day, month, year } = currentDate;
      const { week, season } = getSeasonAndWeek(day, month);
      caravanWeek = week;
      caravanMonth = month;

      caravanDateShort = $fmt('SDM.FormattedDate', {
        weekday: $l10n(`SDM.WeekDayShort.${weekday.index}`),
        month: $l10n(`SDM.MonthShort.${month}`),
        day,
        year,
        season: $l10n(`SDM.Season.${season}`)
      });

      caravanDate = $fmt('SDM.FormattedDate', {
        weekday: $l10n(`SDM.WeekDay.${weekday.index}`),
        month: $l10n(`SDM.Month.${month}`),
        day,
        year,
        season: $l10n(`SDM.Season.${season}`)
      });
      const calendar = globalThis.CALENDARIA.api.getActiveCalendar();
      calendariaIntegration =
        game.settings.get('sdm', 'calendarIntegration') &&
        calendar.metadata.id === 'rainbowlands';
    }

    // Output initialization
    const context = {
      // Validates both permissions and compendium status
      editable: this.isEditable,
      owner: this.document.isOwner,
      limited: this.document.limited,
      // Add the actor document.
      actor: this.actor,
      // Add the actor's data to context.data for easier access, as well as flags.
      system: this.actor.system,
      flags: this.actor.flags,
      // Adding a pointer to CONFIG.SDM
      config: CONFIG.SDM,
      tabs: this._getTabs(options.parts),
      // Necessary for formInput and formFields helpers
      fields: this.document.schema.fields,
      systemFields: this.document.system.schema.fields,
      // Add isGM to the context
      isGM: game.user.isGM,
      calendariaIntegration,
      caravanDays: Number(game.settings.get('sdm', 'dayTally')) || 0,
      caravanWeek,
      caravanMonth,
      caravanDate,
      caravanDateShort
    };
    context.isToken = this.document.isToken;
    const countCrewWeight = game.settings.get('sdm', 'countCrewWeight');

    const crew = context.system?.crew;
    const players = [];
    const npcs = [];

    let totalCrewWeight = 0;
    let totalCrewCash = 0;
    // Who is in the crew: a bearer only takes the weapon's gear out of its own weight when the
    // weapon itself rides along, on its own row
    const crewIds = new Set(Object.values(crew ?? {}).map(entry => entry?.id).filter(Boolean));

    if (crew) {
      for (const [key, member] of Object.entries(crew)) {
        const memberId = member.id;
        const crewMember = await fromUuid(memberId);
        if (!crewMember) continue;
        member.name = crewMember?.name;
        member.img = crewMember?.img;
        member.system = crewMember?.system;
        member.key = key;
        member.totalCash = crewMember?.getTotalCash();
        totalCrewCash += member?.totalCash;
        member.totalWeight = crewMember?.getTotalWeight();
        member.type = crewMember?.type;
        const pet = petMarkOf(crewMember);
        member.isPet = !!pet;
        member.petTooltip = pet?.tooltip ?? '';
        member.deployable = member.deployable !== false;

        if (crewMember.items) {
          // Get all pet items
          const petItems = crewMember.items.filter(
            item => item.type === ItemType.GEAR && item.system?.type === GearType.PET
          );
          for (const petItem of petItems) {
            const petUuid = petItem.system?.pet;
            if (petUuid) {
              // Check if this pet actor is in the crew
              const isPetInCrew = Object.values(crew).some(m => m.id === petUuid);
              if (isPetInCrew) {
                // Subtract the weight of this pet item from member.totalWeight
                const petWeight = convertToCash(
                  petItem.system.size.value * petItem.system.quantity,
                  petItem.system.size.unit
                );
                member.totalWeight -= petWeight;
              }
            }
          }

          // The weapon's gear rides on its bearer (the mirrored items): when the weapon itself is
          // in the crew that weight is counted on the weapon's own row, so it comes out of the
          // bearer's here — the same way a pet item comes out of its owner when the pet is in the crew.
          // A mirror already put aside (the weapon's token is out on the grid) takes no slots, so
          // there is nothing to take out.
          const weapon = bondRole(crewMember) === 'bearer' ? bondPartner(crewMember) : null;
          if (weapon && crewIds.has(weapon.uuid)) {
            const mirrorWeight = crewMember.items
              .filter(item => isBondMirror(item) && item.type === ItemType.GEAR && item.system?.readied)
              .reduce((sum, mirror) => {
                const { value = 1, unit = SizeUnit.CASH } = mirror.system?.size ?? {};
                const quantity = mirror.system?.quantity ?? 1;
                return sum + convertToCash(value * quantity, unit);
              }, 0);
            member.totalWeight = Math.max(member.totalWeight - mirrorWeight, 0);
          }
        }

        member.totalWeightInStones = Math.ceil(
          convertSizeUnit(member.totalWeight, SizeUnit.CASH, SizeUnit.STONES)
        );

        if (countCrewWeight) {
          totalCrewWeight += member.totalWeight;
        }

        if (crewMember.type === ActorType.CHARACTER) {
          players.push(member);
        } else {
          npcs.push(member);
        }
      }
    }

    context.crew_players = players;
    context.crew_npcs = npcs;
    context.totalCrewCash = totalCrewCash;
    context.totalCrewWeight = totalCrewWeight;
    context.totalCrewSlots =
      totalCrewWeight === 0
        ? totalCrewWeight
        : Math.ceil(convertSizeUnit(totalCrewWeight, SizeUnit.CASH, SizeUnit.STONES));
    context.isCompactMode = getCompactMode(this.actor, true);

    this._prepareTransport(context);

    // Offloading context prep to a helper function
    await this._prepareItems(context);

    return context;
  }

  /** @override */
  async _preparePartContext(partId, context) {
    switch (partId) {
      case 'inventory':
      case 'crew':
      case 'transport':
      case 'routes':
        context.tab = context.tabs[partId];
        break;
      case 'biography':
        context.tab = context.tabs[partId];
        // Enrich biography info for display
        // Enrichment turns text like `[[/r 1d20]]` into buttons
        context.enrichedBiography = await TextEditor.enrichHTML(this.actor.system.biography, {
          // Whether to show secret blocks in the finished html
          secrets: this.document.isOwner,
          // Data to fill in for inline rolls
          rollData: this.actor.getRollData(),
          // Relative UUID resolution
          relativeTo: this.actor
        });
        break;
      case 'notes':
        context.tab = context.tabs[partId];
        // Enrich notes info for display
        // Enrichment turns text like `[[/r 1d20]]` into buttons
        context.enrichedNotes = await TextEditor.enrichHTML(this.actor.system.notes, {
          // Whether to show secret blocks in the finished html
          secrets: this.document.isOwner,
          // Data to fill in for inline rolls
          rollData: this.actor.getRollData(),
          // Relative UUID resolution
          relativeTo: this.actor
        });
        break;
      case 'effects':
        context.tab = context.tabs[partId];
        // The actor's own counters (managed at the top of the Effects tab)
        context.counters = getCounters(this.actor);
        context.counterScope = '@actor';
        // Prepare active effects
        context.effects = prepareActiveEffectCategories(
          // All effects stored on the actor and its items, its auras included
          listedEffects(this.actor)
        );
        break;
    }

    return context;
  }

  /**
   * Generates the data for the generic tab navigation template
   * @param {string[]} parts An array of named template parts to render
   * @returns {Record<string, Partial<ApplicationTab>>}
   * @protected
   */
  _getTabs(parts) {
    // If you have sub-tabs this is necessary to change
    const tabGroup = 'primary';
    // Default tab for first time it's rendered this session
    if (!this.tabGroups[tabGroup]) this.tabGroups[tabGroup] = 'inventory';
    return parts.reduce((tabs, partId) => {
      const tab = {
        cssClass: '',
        group: tabGroup,
        // Matches tab property to
        id: '',
        // FontAwesome Icon, if you so choose
        icon: '',
        // Run through localization
        label: 'SDM.Tab'
      };
      switch (partId) {
        case 'header':
        case 'tabs':
          return tabs;
        case 'inventory':
          tab.id = 'inventory';
          tab.label += 'CaravanInventory';
          tab.icon = 'fa fa-toolbox';
          break;
        case 'crew':
          tab.id = 'crew';
          tab.label += 'Crew';
          tab.icon = 'fa fa-screwdriver-wrench';
          break;
        case 'transport':
          tab.id = 'transport';
          tab.label += 'Transport';
          tab.icon = 'fa fa-truck-monster';
          break;
        case 'routes':
          tab.id = 'routes';
          tab.label += 'Routes';
          tab.icon = 'fa fa-route';
          break;
        case 'effects':
          tab.id = 'effects';
          tab.label += 'Effects';
          tab.icon = 'fa fa-bolt';
          break;
        case 'notes':
          tab.id = 'notes';
          tab.label += 'CaravanNotes';
          tab.icon = 'fa fa-map-location';
          break;
        case 'biography':
          tab.id = 'biography';
          tab.label += 'Biography';
          tab.icon = 'fa fa-book';
          break;
      }

      if (getCompactMode(this.actor, true)) {
        tab.tooltip = tab.label;
        tab.label = '';
      }

      if (this.tabGroups[tabGroup] === tab.id) tab.cssClass = 'active';
      tabs[partId] = tab;
      return tabs;
    }, {});
  }

  /**
   * Prepare mount/vehicle data for the transport tab.
   *
   * @param {object} context The context object to mutate
   */
  _prepareTransport(context) {
    const system = this.actor.system;
    context.autoTransport = game.settings.get('sdm', 'automateCaravanTransport');
    context.transportBreakdown = system.transport_breakdown;
    context.transportUnderHauled = system.transport_under_hauled;

    if (!context.autoTransport) return;

    const sortFn = (a, b) => (a.sort ?? 0) - (b.sort ?? 0);
    const featureTags = doc =>
      [...(doc.system.features ?? [])].sort().map(f => ({
        label: $l10n(`SDM.ItemFeature.${f}Abbr`),
        tooltip: $l10n(`SDM.ItemFeature.${f}Description`)
      }));
    const vehicleDocs = this.actor.items.filter(i => i.type === ItemType.VEHICLE).sort(sortFn);
    const mountDocs = this.actor.items.filter(i => i.type === ItemType.MOUNT).sort(sortFn);
    const breakdown = system.transport_breakdown ?? {};
    const vehicleInfo = new Map((breakdown.vehicles ?? []).map(v => [v.id, v]));
    const underHauled = new Set(system.transport_under_hauled ?? []);

    context.vehicleOptions = vehicleDocs.reduce((acc, v) => {
      acc[v.id] = v.name;
      return acc;
    }, {});

    context.transportVehicles = vehicleDocs.map(v => {
      const info = vehicleInfo.get(v.id) ?? {};
      return {
        id: v.id,
        name: v.name,
        img: v.img,
        system: v.system,
        need: info.need ?? v.system.capacity,
        pullPower: info.pullPower ?? 0,
        underHauled: underHauled.has(v.id),
        mountCount: mountDocs.filter(m => m.system.pull_vehicle_id === v.id).length,
        features: featureTags(v),
        deployed: !!v.system.animation?.active,
        deployBlocked: isAnimationBlocked(v)
      };
    });

    const vehicleIds = new Set(vehicleDocs.map(v => v.id));
    context.transportMounts = mountDocs.map(m => {
      const vehicle = vehicleDocs.find(v => v.id === m.system.pull_vehicle_id) ?? null;
      const assigned = !!vehicle;
      // a vehicle with Cart/Sled forces the mode; otherwise the mount's own mode is used
      const forcedMode = assigned && !vehicle.system.automatic ? vehiclePullMode(vehicle) : null;
      const pullMode = forcedMode ?? m.system.pull_mode;
      return {
        id: m.id,
        name: m.name,
        img: m.img,
        system: m.system,
        deployed: !!m.system.animation?.active,
        deployBlocked: isAnimationBlocked(m),
        assigned,
        selectedVehicleId: assigned ? vehicle.id : '',
        pullMode,
        pullModeLocked: !!forcedMode,
        pullModeLockedTooltip: forcedMode
          ? $fmt('SDM.TransportPullModeFromVehicle', {
              vehicle: vehicle.name,
              feature: $l10n(`SDM.ItemFeature.${forcedMode === 'carting' ? 'cart' : 'sled'}`)
            })
          : '',
        needsPullMode: assigned && !pullMode,
        pullPower: (m.system.capacity || 0) * pullMultiplier(pullMode),
        features: featureTags(m)
      };
    });

    context.underHauledNames = context.transportVehicles
      .filter(v => v.underHauled)
      .map(v => v.name)
      .join(', ');

    const signed = n => `${n > 0 ? '+' : ''}${n}`;
    const toTooltip = (title, lines) =>
      `<strong>${foundry.utils.escapeHTML(title)}</strong><br>${lines
        .map(l => foundry.utils.escapeHTML(l))
        .join('<br>')}`;

    // Capacity breakdown
    const capacityLines = [];
    for (const v of context.transportVehicles) {
      if (v.system.automatic) {
        capacityLines.push(`${v.name}: ${v.need} (${$l10n('SDM.ItemVehicleAutomatic')})`);
      } else {
        const status = v.underHauled ? $l10n('SDM.TransportUnderHauled') : '✓';
        capacityLines.push(
          `${v.name}: ${v.need} — ${$l10n('SDM.PullPower')} ${v.pullPower} ${status}`
        );
      }
    }
    for (const m of breakdown.unassignedMounts ?? []) {
      capacityLines.push(`${m.name}: +${m.capacity}`);
    }
    if (system.capacity_bonus) {
      capacityLines.push(
        `${$l10n('SDM.TransportCapacityBonus')}: ${signed(system.capacity_bonus)}`
      );
    }
    context.transportCapacityTooltip = toTooltip(
      `${$l10n('SDM.FieldCapacity')}: ${system.capacity}`,
      capacityLines
    );

    // Speed breakdown
    const speedLines = [];
    const speedGroups = [
      ['vehicle', 'SDM.TransportSpeedVehicles', breakdown.speedVehicles],
      ['mount', 'SDM.TransportSpeedMounts', breakdown.speedMounts]
    ];
    for (const [group, labelKey, pace] of speedGroups) {
      if (pace === null || pace === undefined) continue;
      speedLines.push(`${$l10n(labelKey)}: ${signed(pace)}`);
      for (const p of (breakdown.speedParts ?? []).filter(x => x.group === group)) {
        const parts =
          p.vehicleSpeed !== null && p.mountSpeed !== null
            ? `${signed(p.vehicleSpeed)} ${signed(p.mountSpeed)} = ${signed(p.value)}`
            : signed(p.value);
        speedLines.push(`  · ${p.name}: ${parts}`);
      }
    }
    if (system.speed_bonus) {
      speedLines.push(`${$l10n('SDM.TransportSpeedBonus')}: ${signed(system.speed_bonus)}`);
    }
    context.transportSpeedTooltip = toTooltip(
      `${$l10n('SDM.FieldSpeed')}: ${CONFIG.SDM.formatSpeed(system.speed)}`,
      speedLines
    );
  }

  /**
   * Organize and classify Items for Actor sheets.
   *
   * @param {object} context The context object to mutate
   */
  async _prepareItems(context) {
    const totalCrewSlots = context.totalCrewSlots || 0;
    const totalSacks = this.actor.totalSacks;
    const crewFullSacks = Math.floor(totalCrewSlots / SLOTS_PER_SACK);
    const remainder = totalCrewSlots % SLOTS_PER_SACK;
    const freeSacks = Math.max(totalSacks - crewFullSacks, 0);

    const inventory = this.actor.system.inventory || {};

    // Ensure inventory entries exist for freeSacks
    const updates = {};
    for (let i = 0; i < freeSacks; i++) {
      if (!inventory[i]) updates[`system.inventory.${i}`] = { name: '' };
    }
    if (Object.keys(updates).length) await this.actor.update(updates);

    // Build sacks array
    const sacks = [];
    let firstSackMaxSlots = SLOTS_PER_SACK;
    if (remainder > 0 && freeSacks > 0) {
      firstSackMaxSlots = SLOTS_PER_SACK - remainder;
    }
    for (let i = 0; i < freeSacks; i++) {
      const maxSlots = i === 0 && remainder > 0 ? firstSackMaxSlots : SLOTS_PER_SACK;
      sacks.push({
        index: i,
        name:
          inventory[i]?.name || `${game.i18n.format('SDM.InventorySackLabel', { number: i + 1 })}`,
        items: [],
        usedSlots: 0,
        maxSlots: maxSlots
      });
    }

    const overflow = {
      index: freeSacks,
      name: `${game.i18n.localize('SDM.UnitSack')} ${freeSacks + 1}`,
      items: [],
      usedSlots: 0,
      maxSlots: Infinity
    };

    const items = [...this.document.items]
      .filter(it => !SACK_EXCLUDED_TYPES.includes(it.type))
      .sort((a, b) => (a.sort ?? 0) - (b.sort ?? 0));

    const firstFitIndex = need => sacks.findIndex(s => s.usedSlots + need <= s.maxSlots);

    for (const item of items) {
      let need = Number(item.system?.slots_taken ?? 1) || 1;

      if (item.system?.size?.unit === SizeUnit.CASH) {
        if (item.system.quantity === 0) need = 0;
        const weightRules = game.settings.get('sdm', 'currencyWeight');
        if (weightRules === 'weightless') need = 0;
        if (weightRules === 'single_stone') need = 1;
      }

      if (item.system?.container) need = 0;

      const flaggedIdx = Number(item.getFlag(FLAG_SCOPE, FLAG_SACK));
      const hasValidFlag = Number.isFinite(flaggedIdx) && flaggedIdx >= 0 && flaggedIdx < freeSacks;

      if (hasValidFlag && sacks[flaggedIdx].usedSlots + need <= sacks[flaggedIdx].maxSlots) {
        sacks[flaggedIdx].items.push(item);
        sacks[flaggedIdx].usedSlots += need;
        continue;
      }

      const fit = firstFitIndex(need);
      if (fit !== -1) {
        sacks[fit].items.push(item);
        sacks[fit].usedSlots += need;
      } else {
        overflow.items.push(item);
        overflow.usedSlots += need;
      }
    }

    sacks.forEach(s => s.items.sort((a, b) => (a.sort ?? 0) - (b.sort ?? 0)));

    // Build crew sack
    const crewMembers = [...context.crew_players, ...context.crew_npcs];
    const crewSack = {
      type: 'crew',
      name: game.i18n.localize('SDM.Crew'),
      members: crewMembers.map(m => ({
        name: m.name,
        weight: m.totalWeightInStones || 0,
        type: m.type,
        key: m.key,
        isPet: m.isPet,
        petTooltip: m.petTooltip
      })),
      usedSlots: totalCrewSlots,
      maxSlots: totalCrewSlots // always full, but we show it as used/max
    };

    context.cargo = sacks;
    context.crewSack = crewSack;
    if (overflow.items.length) context.overflow = overflow;
    context.canRenameSacks = this.actor.isOwner;

    // Totals
    context.totalUsedSlots =
      sacks.reduce((a, s) => a + s.usedSlots, 0) + overflow.usedSlots + totalCrewSlots;
    context.totalMaxSlots = this.actor.maxSlots;
    context.overloaded = context.totalUsedSlots > context.totalMaxSlots;
    // Free space as whole sacks + stones ("3 sacks + 4 stones")
    const free = Math.max(context.totalMaxSlots - context.totalUsedSlots, 0);
    context.freeSacks = Math.floor(free / SLOTS_PER_SACK);
    context.freeStones = free % SLOTS_PER_SACK;
  }

  _getDropSackIndex(event) {
    const el = event.target?.closest?.('.sack-drop');
    if (!el) return null;
    const idx = Number(el.dataset.sackIndex);
    return Number.isFinite(idx) ? idx : null;
  }

  _reapplyStripes() {
    const root = this.element.querySelector('.items-list.collapsible-items.list-border');
    if (!root) return;

    const items = Array.from(root.querySelectorAll('li.item'));
    let visibleIndex = 0;

    items.forEach(li => {
      li.classList.remove('stripe-even', 'stripe-odd');
      if (li.offsetParent !== null) {
        li.classList.add(visibleIndex % 2 === 0 ? 'stripe-odd' : 'stripe-even');
        visibleIndex++;
      }
    });
  }

  _handleContainers() {
    const actor = this.actor;
    const root = this.element;

    const rows = Array.from(root.querySelectorAll('li.item'));

    for (const li of rows) {
      const item = actor.items.get(li.dataset.itemId);
      if (!item) continue;

      const parentId = item.system.container?.trim();
      if (!parentId) continue;

      const parentRow = root.querySelector(`li.item[data-item-id="${parentId}"]`);
      if (!parentRow) continue;

      parentRow.insertAdjacentElement('afterend', li);
      li.classList.add('item-child');
    }

    for (const li of rows) {
      const item = actor.items.get(li.dataset.itemId);
      if (!item) continue;

      const parentId = item.system.container?.trim();
      if (!parentId) continue;

      const parent = fromUuidSync(parentId);
      const collapsed = parent?.getFlag('sdm', 'isCollapsed');

      li.style.display = collapsed ? 'none' : '';
    }

    for (const li of rows) {
      const item = actor.items.get(li.dataset.itemId);
      if (!item || item.system.type !== 'container') continue;

      const collapsed = item.getFlag('sdm', 'isCollapsed');
      const nameDiv = li.querySelector('.item-name');

      if (!nameDiv.querySelector('.container-indicator')) {
        const icon = document.createElement('i');
        icon.classList.add(
          'fas',
          collapsed ? 'fa-angle-right' : 'fa-angle-down',
          'container-indicator'
        );
        icon.style.marginLeft = '5px;';
        icon.style.padding = '8px';

        li.addEventListener('click', async ev => {
          ev.preventDefault();
          if (ev.detail > 1) return;

          await item.setFlag('sdm', 'isCollapsed', !collapsed);
          this.render();
        });

        const nameRow = nameDiv.querySelector('.flexrow');
        nameRow.append(icon);
      }
    }

    this._reapplyStripes();
  }

  /**
   * Actions performed after any render of the Application.
   * Post-render steps are not awaited by the render process.
   * @param {ApplicationRenderContext} context      Prepared context data
   * @param {RenderOptions} options                 Provided render options
   * @protected
   * @override
   */

  /**
   * Numeric inputs show thousands separators; switch them back to plain
   * numbers while the form is read and submitted.
   * @override
   */
  async _onSubmitForm(formConfig, event) {
    unformatNumberInputs(this.element);
    try {
      return await super._onSubmitForm(formConfig, event);
    } finally {
      reformatNumberInputs(this.element);
    }
  }

  _onRender(context, options) {
    bindNumberInputs(this.element, this.document);
    bindCollapsibleSections(this);
    // Counter chips: right-click is −1 here, and never opens the row's context menu
    this.element.querySelectorAll('.sdm-counter-chip').forEach(chip =>
      chip.addEventListener('contextmenu', async event => {
        event.preventDefault();
        event.stopPropagation();
        if (!this.isEditable || !chip.dataset.action) return;
        const doc = chip.dataset.action === 'stepActorCounter' ? this.actor : this._getEmbeddedDocument(chip);
        if (doc) await stepCounter(doc, chip.dataset.key, -1);
      })
    );
    // Listen for date changes during advancement

    this.#dragDrop.forEach(d => d.bind(this.element));
    this.#disableOverrides();
    // You may want to add other special handling here
    // Foundry comes with a large number of utility classes, e.g. SearchFilter
    // That you may want to implement yourself.

    // Compact is the starting state (until the user switches it)
    const isCompact = getCompactMode(this.actor, true);
    this.element.classList.toggle('compact', isCompact);

    // Add item change listeners
    this._handleContainers();

    // The whole transport tab accepts drops; highlight it while something is dragged over it
    const transportTab = this.element.querySelector('.tab.transport');
    if (transportTab && !transportTab.dataset.dropHighlight) {
      transportTab.dataset.dropHighlight = 'true';
      let depth = 0;
      const clear = () => {
        depth = 0;
        transportTab.classList.remove('drop-area');
      };
      transportTab.addEventListener('dragenter', () => {
        depth += 1;
        transportTab.classList.add('drop-area');
      });
      transportTab.addEventListener('dragleave', () => {
        depth = Math.max(0, depth - 1);
        if (!depth) transportTab.classList.remove('drop-area');
      });
      // capture: inner rows stop propagation of the drop event
      transportTab.addEventListener('drop', clear, true);
      transportTab.addEventListener('dragend', clear);
    }

    // Transport selects: AppV2 actions fire on click, so also dispatch on change
    this.element
      .querySelectorAll(
        'select[data-action="assignMountVehicle"], select[data-action="setMountPullMode"]'
      )
      .forEach(select => {
        select.addEventListener('change', event => {
          event.stopPropagation();
          const handler =
            select.dataset.action === 'assignMountVehicle'
              ? SdmCaravanSheet._onAssignMountVehicle
              : SdmCaravanSheet._onSetMountPullMode;
          handler.call(this, event, select);
        });
      });

    // Inline edits of mount/vehicle fields in the transport tab (speed, supply)
    this.element.querySelectorAll('[data-item-field]').forEach(input => {
      input.addEventListener('change', async event => {
        event.stopPropagation(); // don't submit the actor form
        const item = this.actor.items.get(input.closest('[data-item-id]')?.dataset.itemId);
        if (!item || !TRANSPORT_ITEM_TYPES.includes(item.type)) return;
        const field = input.dataset.itemField;
        const value = input.dataset.dtype === 'Number' ? Number(input.value) : input.value;
        if (foundry.utils.getProperty(item, field) === value) return;
        await item.update({ [field]: value });
      });
    });
  }

  /**
   * Actions performed after a first render of the Application.
   * @param {ApplicationRenderContext} context      Prepared context data.
   * @param {RenderOptions} options                 Provided render options.
   * @protected
   */
  async _onFirstRender(context, options) {
    await super._onFirstRender(context, options);

    this._setupCalendarChangeListener();

    this._createContextMenu(
      this._getItemListContextOptions,
      '[data-document-class][data-item-id]',
      {
        hookName: 'getItemListContextOptions',
        parentClassHooks: false,
        fixed: true
      }
    );
  }

  _getItemListContextOptions() {
    return this.actor._getItemListContextOptions();
  }

  /**
   * Set up listeners for item changes specific to this actor
   */
  // Update the item listeners to handle updates
  // Updated listener setup with proper hook handling
  // _setupItemListeners() {
  //   const actorId = this.actor.id;

  //   this._teardownItemListeners();

  //   this._itemListeners = {
  //     preCreate: Hooks.on('preCreateItem', (item, options, userId) => {
  //       if (item.parent?.id === actorId && !this._validateItemWeight(item)) return false;
  //     }),
  //     create: Hooks.on('createItem', async (item, options, userId) => {
  //       if (item.parent?.id === actorId) {
  //         const shouldAllow = this._checkCarriedWeight(item);
  //         if (!shouldAllow) return false;

  //         // Run your existing effects hook
  //         await onItemCreateActiveEffects(item);
  //       }
  //     }),
  //     preUpdate: Hooks.on('preUpdateItem', (item, changedData) => {
  //       if (item.parent?.id === actorId) {
  //         const shouldAllow = this._checkCarriedWeight(item, changedData);
  //         if (!shouldAllow) return false;
  //       }
  //     }),
  //     update: Hooks.on('updateItem', (item, changes, options, userId) => {
  //       if (item.parent?.id === actorId) {
  //         return onItemUpdate(item, changes);
  //       }
  //     }),
  //     delete: Hooks.on('deleteItem', (item, options, userId) => {
  //       if (item.parent?.id === actorId) return;
  //     })
  //   };
  // }

  static async _onOpenCompendiumBrowser(event, target) {
    event.preventDefault();
    event.stopPropagation();
    if (event.detail > 1) return; // Ignore repeated clicks

    return CompendiumBrowser.open();
  }

  // Add this method to handle item updates
  _onItemUpdate(item, updateData) {
    // Calculate potential new weight
    const originalWeight = convertToCash(
      item.system.size.value * item.system.quantity,
      item.system.size.unit
    );

    let newSizeValue = item.system.size.value;
    let newSizeUnit = item.system.size.unit;
    let newQuantity = item.system.quantity;

    // Update values from pending changes
    if (updateData?.system?.size?.value !== undefined) {
      newSizeValue = updateData.system.size.value;
    }
    if (updateData?.system?.size?.unit !== undefined) {
      newSizeUnit = updateData.system.size.unit;
    }
    if (updateData?.system?.quantity !== undefined) {
      newQuantity = updateData.system.quantity;
    }

    const newWeight = convertToCash(newSizeValue * newQuantity, newSizeUnit);
    const currentCarriedWeight = this.actor.getCarriedGearWeight() - originalWeight + newWeight;
    const totalCapacityInSacks = this.actor.system.capacity + this.actor.system.capacity_bonus;
    const maxCarryWeight = convertToCash(totalCapacityInSacks, SizeUnit.SACKS);

    if (currentCarriedWeight > maxCarryWeight) {
      ui.notifications.warning('Updating this item would exceed your carry weight limit.');
      return false;
    }
    return true;
  }

  _checkActorWeightLimit(additionalSlots = 0, itemType) {
    if (this.actor.type === ActorType.NPC) {
      return true;
    }

    if (this.actor.type === ActorType.CARAVAN) {
      return true;
    }

    const itemSlotsTaken = this.actor.system.item_slots_taken;
    const actorItemSlots = this.actor.system.item_slots;
    const traitSlotsTaken = this.actor.system.trait_slots_taken;
    const actorTraitSlots = this.actor.system.trait_slots;

    if (itemType === ItemType.GEAR) {
      if (itemSlotsTaken + additionalSlots <= actorItemSlots) return true;
    } else if (itemType === ItemType.TRAIT) {
      if (traitSlotsTaken + additionalSlots <= actorTraitSlots) return true;
    }

    const actorBurdenPenalty = this.actor.system.burden_penalty || 0;
    const newBurdenPenalTy = additionalSlots + actorBurdenPenalty;
    const maxBurdenSlots = this.actor.system.burden_slots;

    return newBurdenPenalTy <= maxBurdenSlots;
  }

  _checkCarriedWeight(item, updateData) {
    if (this.actor.type === ActorType.NPC) {
      return true;
    }

    if (this.actor.type === ActorType.CARAVAN) {
      return true;
    }

    let itemSlots = getSlotsTaken(item?.system);

    if (updateData && !updateData?.system) return true;

    let updateDataSlots = updateData ? getSlotsTaken(updateData?.system) : null;

    if (updateData && updateDataSlots <= itemSlots) {
      return true;
    }

    const slotsTaken = updateData ? updateDataSlots - itemSlots : itemSlots;
    const validWeight = this._checkActorWeightLimit(slotsTaken, item.type);

    if (!validWeight) {
      ui.notifications.error($fmt('SDM.ErrorWeightLimit', { target: this.actor.name }));
      return false;
    }
    return true;
  }

  // Helper validation method
  _validateItemWeight(item) {
    if (this.actor.type === ActorType.NPC) {
      return true;
    }

    if (this.actor.type === ActorType.CARAVAN) {
      return true;
    }

    const itemSlots = item.system.slots_taken || 1;
    const validWeight = this._checkActorWeightLimit(itemSlots, item.type);

    if (!validWeight) {
      ui.notifications.error($fmt('SDM.ErrorWeightLimit', { target: this.actor.name }));
      return false;
    }

    return true;
  }

  _setupCalendarChangeListener() {
    this._calendarListener = {
      onCDateChange: Hooks.on('calendaria.dayChange', data => {
        this.document.sheet.render(true);
      }),
      onDayTallyChange: Hooks.on('updateSetting', setting => {
        if (setting.key === 'sdm.dayTally') this.document.sheet.render(true);
      })
    };
  }

  _teardownCalendarListener() {
    if (!this._calendarListener) return;
    Hooks.off('calendaria.dayChange', this._calendarListener.onCDateChange);
    Hooks.off('updateSetting', this._calendarListener.onDayTallyChange);
    this._calendarListener = null;
  }

  /** @override */
  async close(options) {
    //this._teardownItemListeners();
    this._teardownCalendarListener();
    return super.close(options);
  }

  /**************
   *
   *   ACTIONS
   *
   **************/

  /**
   * Handle changing a Document's image.
   *
   * @this SdmCaravanSheet
   * @param {PointerEvent} event   The originating click event
   * @param {HTMLElement} target   The capturing HTML element which defined a [data-action]
   * @returns {Promise}
   * @protected
   */
  static async _onEditImage(event, target) {
    const attr = target.dataset.edit;
    const current = foundry.utils.getProperty(this.document, attr);
    const { img } = this.document.constructor.getDefaultArtwork?.(this.document.toObject()) ?? {};
    const fp = new FilePicker({
      current,
      type: 'image',
      redirectToRoot: img ? [img] : [],
      callback: path => {
        this.document.update({ [attr]: path });
      },
      top: this.position.top + 40,
      left: this.position.left + 10
    });
    return fp.browse();
  }

  static _radioToggle(event) {
    let target = event.target;
    if (!(target instanceof Element)) return;

    // If click landed on/inside a <label>, resolve the control
    if (target.tagName === 'LABEL' || target.closest('label')) {
      const label = target.tagName === 'LABEL' ? target : target.closest('label');
      const forId = label.getAttribute('for');
      const control =
        label.control ||
        (forId ? document.getElementById(forId) : null) ||
        label.querySelector('input,select,textarea,button,[tabindex]');
      if (control) target = control;
    }

    const isInput = target instanceof HTMLInputElement;
    const isChecked = isInput ? target.checked : false;

    // Use the element you attached the listener to as the search root
    const root = event.currentTarget instanceof HTMLElement ? event.currentTarget : document;

    if (isChecked || event.type === 'contextmenu') {
      // find the next lowest-value radio with the same name and click it
      if (!isInput) return;
      const name = target.name;
      const cur = parseInt(target.value, 10);
      if (!name || Number.isNaN(cur)) {
        target.click();
        return;
      }

      const prevVal = String(cur - 1);
      const selector = `input[type="radio"][name="${name}"][value="${prevVal}"]`;
      const next = root.querySelector(selector) || document.querySelector(selector); // fallback

      if (next instanceof HTMLInputElement) next.click();
    } else {
      if (target instanceof HTMLElement) target.click();
    }
  }

  /**
   * Renders an embedded document's sheet
   *
   * @this SdmCaravanSheet
   * @param {PointerEvent} event   The originating click event
   * @param {HTMLElement} target   The capturing HTML element which defined a [data-action]
   * @protected
   */
  /** Rides take the field: the Referee deploys and recalls them, owners ask. */
  static async _onDeployRide(event, target) {
    const item = this._getEmbeddedDocument(target);
    if (item && game.user.isGM) await animateItem(item, { app: this });
  }

  static async _onRecallRide(event, target) {
    const item = this._getEmbeddedDocument(target);
    if (item && game.user.isGM) await deanimateItem(item);
  }

  static async _onRequestDeployRide(event, target) {
    const item = this._getEmbeddedDocument(target);
    if (item?.isOwner) await requestAnimation(item);
  }

  static async _viewDoc(event, target) {
    const doc = this._getEmbeddedDocument(target);
    doc.sheet.render(true);
  }

  /**
   * Handles item deletion
   *
   * @this SdmCaravanSheet
   * @param {PointerEvent} event   The originating click event
   * @param {HTMLElement} target   The capturing HTML element which defined a [data-action]
   * @protected
   */
  static async _deleteDoc(event, target) {
    const doc = this._getEmbeddedDocument(target);
    const proceed = await DialogV2.confirm({
      content: `<b>${$fmt('SDM.DeleteDocConfirmation', { doc: doc.name })}</b>`,
      modal: true,
      rejectClose: false,
      yes: { label: $l10n('SDM.ButtonYes') },
      no: { label: $l10n('SDM.ButtonNo') }
    });
    if (proceed) await doc.delete();
  }

  /**
   * Handle creating a new Owned Item or ActiveEffect for the actor using initial data defined in the HTML dataset
   *
   * @this SdmCaravanSheet
   * @param {PointerEvent} event   The originating click event
   * @param {HTMLElement} target   The capturing HTML element which defined a [data-action]
   * @private
   */
  static async _createDoc(event, target) {
    const docCls = getDocumentClass(target.dataset.documentClass);
    const docData = {
      name: docCls.defaultName({
        type: target.dataset.type,
        parent: this.actor
      })
    };

    // Apply dataset properties
    for (const [dataKey, value] of Object.entries(target.dataset)) {
      if (['action', 'documentClass'].includes(dataKey)) continue;
      foundry.utils.setProperty(docData, dataKey, value);
    }

    // Determine sort to place at bottom
    const collection = docCls.documentName === 'Item' ? this.actor.items : this.actor.effects;
    const maxSort = collection.reduce((max, doc) => Math.max(max, doc.sort || 0), 0);
    docData.sort = maxSort + 100; // or any increment

    return await docCls.create(docData, { parent: this.actor });
  }

  /**
   * Assign a mount to a vehicle (or clear the assignment when data-vehicle-id / value is empty).
   *
   * @this SdmCaravanSheet
   * @param {Event} event
   * @param {HTMLElement} target
   */
  static async _onAssignMountVehicle(event, target) {
    const mount = this.actor.items.get(target.dataset.mountId);
    if (!mount || mount.type !== ItemType.MOUNT) return;
    const vehicleId = target.tagName === 'SELECT' ? target.value : (target.dataset.vehicleId ?? '');
    if ((mount.system.pull_vehicle_id || '') === vehicleId) return;
    await mount.update({ 'system.pull_vehicle_id': vehicleId });
  }

  /**
   * Change a mount's pull mode.
   *
   * @this SdmCaravanSheet
   * @param {Event} event
   * @param {HTMLElement} target
   */
  static async _onSetMountPullMode(event, target) {
    const mount = this.actor.items.get(target.dataset.mountId);
    if (!mount || mount.type !== ItemType.MOUNT) return;
    const pullMode = target.value ?? '';
    if (pullMode && !(pullMode in CONFIG.SDM.pullModes)) return;
    if ((mount.system.pull_mode || '') === pullMode) return;
    await mount.update({ 'system.pull_mode': pullMode });
  }

  /**
   * Handles creating a new Owned Item and already open it for Editing
   *
   * @this SdmCaravanSheet
   * @param {PointerEvent} event   The originating click event
   * @param {HTMLElement} target   The capturing HTML element which defined a [data-action]
   * @protected
   */
  static async _createAndViewDoc(event, target) {
    const newDoc = await SdmCaravanSheet._createDoc.call(this, event, target);
    newDoc.sheet.render(true);
  }

  /**
   * Determines effect parent to pass to helper
   *
   * @this SdmCaravanSheet
   * @param {PointerEvent} event   The originating click event
   * @param {HTMLElement} target   The capturing HTML element which defined a [data-action]
   * @private
   */
  static async _toggleEffect(event, target) {
    const effect = this._getEmbeddedDocument(target);
    await effect.update({ disabled: !effect.disabled });
  }

  /**
   * Handle clickable rolls.
   *
   * @this SdmCaravanSheet
   * @param {PointerEvent} event   The originating click event
   * @param {HTMLElement} target   The capturing HTML element which defined a [data-action]
   * @protected
   */
  static async _onRoll(event, target) {
    event.preventDefault(); // Don't open context menu
    event.stopPropagation(); // Don't trigger other events
    if (event.detail > 1) return; // Ignore repeated clicks

    // Get common data attributes
    const dataset = target.dataset;
    const key = dataset.key;
    const label = dataset.label || key;
    const skill = dataset.skill;
    const versatile = !!dataset.versatile;
    const rollType = dataset.rollType;
    const clickedButton = event.button;

    if (clickedButton === 2) {
      if (rollType !== 'item') return;
      const item = this._getEmbeddedDocument(target);
      return openItemTransferDialog(item, this.actor);
    }

    // Handle item rolls.
    switch (dataset.rollType) {
      case 'item':
        const item = this._getEmbeddedDocument(target);
        if (!item || item?.type !== ItemType.WEAPON) return;
        const weaponLabel = $l10n(`TYPES.Item.${item.type}`);
        return this._openCustomRollModal(key, label, skill, weaponLabel, item, versatile);
      //if (item) return item.roll(event, versatile);
    }

    //const abilitiesLabel = $l10n(CONFIG.SDM.abilitiesLabel);

    // const ChatLabel = dataset.label ? `[${abilitiesLabel}] ${dataset.label}` : '';

    // // Handle rolls that supply the formula directly.
    // if (dataset.roll) {
    //   // return RollHandler.performRoll(this.actor, null, ChatLabel, {
    //   //   roll: dataset.roll
    //   // });
    // }

    const rolledFrom = dataset.rollType ?? 'ability';
    const rolledFromlabel = $l10n(CONFIG.SDM.rollSource[rolledFrom]);

    this._openCustomRollModal(key, label, skill, rolledFromlabel);
  }

  static async _onTransferItem(event, target) {
    event.preventDefault(); // Don't open context menu
    event.stopPropagation(); // Don't trigger other events
    if (event.detail > 1) return; // Ignore repeated clicks
    const item = this._getEmbeddedDocument(target);
    return openItemTransferDialog(item, this.actor);
  }

  static async _openDoc(event, target) {
    const { detail, button } = event;

    if (button === 0) {
      if (detail <= 1 || detail > 2) return;
      return SdmCaravanSheet._viewDoc.call(this, event, target);
    }
  }

  static async _addTransport(event, target) {
    event.preventDefault();
    event.stopPropagation();

    const newKey = foundry.utils.randomID();
    const transportLength = Object.keys(this.actor.system.transport).length;

    await this.actor.update({
      'system.transport': {
        [`${newKey}`]: {
          name: `${$l10n('SDM.Transport')} (${transportLength})`,
          level: 0,
          capacity: 1,
          cargo: '',
          speed: 0,
          cost: '',
          supply: ''
        }
      }
    });
  }

  static async _deleteTransport(event, target) {
    const dataset = target.dataset;
    const key = dataset.key;

    const transport = this.actor.system.transport[key];

    const proceed = await DialogV2.confirm({
      content: `<b>${$fmt('SDM.DeleteDocConfirmation', { doc: transport.name })}</b>`,
      modal: true,
      rejectClose: false,
      yes: { label: $l10n('SDM.ButtonYes') },
      no: { label: $l10n('SDM.ButtonNo') }
    });
    if (!proceed) return;

    let deleteOperation;

    if (foundryVersionIsAtLeast('14')) {
      deleteOperation = {
        [`system.transport.${key}`]: _del
      };
    } else {
      deleteOperation = {
        [`system.transport.${key}`]: new foundry.data.operators.ForcedDeletion()
      };
    }

    await this.actor.update(deleteOperation);
  }

  static async _addRoute(event, target) {
    event.preventDefault();
    event.stopPropagation();

    const newKey = foundry.utils.randomID();
    const routesLength = Object.keys(this.actor.system.routes).length;

    await this.actor.update({
      'system.routes': {
        [`${newKey}`]: {
          name: `New route (${routesLength})`,
          agent: '',
          quirk: '',
          locationA: '',
          eta: '',
          locationB: '',
          investment: '',
          risk: ''
        }
      }
    });
  }

  static async _deleteRoute(event, target) {
    const dataset = target.dataset;
    const key = dataset.key;

    const route = this.actor.system.routes[key];

    const proceed = await DialogV2.confirm({
      content: `<b>${$fmt('SDM.DeleteDocConfirmation', { doc: route.name })}</b>`,
      modal: true,
      rejectClose: false,
      yes: { label: $l10n('SDM.ButtonYes') },
      no: { label: $l10n('SDM.ButtonNo') }
    });
    if (!proceed) return;

    let deleteOperation;

    if (foundryVersionIsAtLeast('14')) {
      deleteOperation = {
        [`system.routes.${key}`]: _del
      };
    } else {
      deleteOperation = {
        [`system.routes.${key}`]: new foundry.data.operators.ForcedDeletion()
      };
    }

    await this.actor.update(deleteOperation);
  }

  static async _deleteCrew(event, target) {
    const dataset = target.dataset;
    const key = dataset.key;
    const forceProceed = !!dataset?.proceed;

    const crew = this.actor.system.crew[key];
    if (!forceProceed) {
      const proceed = await DialogV2.confirm({
        content: `<b>${$fmt('SDM.DeleteDocConfirmation', { doc: crew.name })}</b>`,
        modal: true,
        rejectClose: false,
        yes: { label: $l10n('SDM.ButtonYes') },
        no: { label: $l10n('SDM.ButtonNo') }
      });
      if (!proceed) return;
    }

    let deleteOperation;

    if (foundryVersionIsAtLeast('14')) {
      deleteOperation = {
        [`system.crew.${key}`]: _del
      };
    } else {
      deleteOperation = {
        [`system.crew.${key}`]: new foundry.data.operators.ForcedDeletion()
      };
    }

    await this.actor.update(deleteOperation);
  }

  static async _viewCrewMember(event, target) {
    const dataset = target.dataset;
    const key = dataset.key;

    const { detail } = event;
    if (detail <= 1 || detail > 2) return;

    const crewId = this.actor.system.crew[key].id;

    const crewMember = await fromUuid(crewId);
    if (!crewMember) {
      target.dataset.proceed = true;
      return SdmCaravanSheet._deleteCrew.call(this, event, target);
    }
    await crewMember.sheet.render(true);
  }

  static async _onOpenPetSheet(event, target) {
    event.preventDefault(); // Don't open context menu
    event.stopPropagation(); // Don't trigger other events

    if (event.detail > 1) return;

    const item = this._getEmbeddedDocument(target);

    if (item.system.type !== GearType.PET) return;

    if (!item.system.pet) return;

    const petDocument = await fromUuid(item.system.pet);
    if (!petDocument) return;

    petDocument.sheet.render(true);
  }

  static async _onToggleCompact(event, target) {
    event.preventDefault();
    event.stopPropagation();
    if (event.detail > 1) return; // Ignore repeated clicks

    // A view preference of this client: anyone who can see the sheet can switch it
    const newMode = !getCompactMode(this.actor, true);
    setCompactMode(this.actor, newMode);
    this.element.classList.toggle('compact', newMode);
    return this.render();
  }

  static async _consumeSupplies() {
    return this.actor.consumeSupplies();
  }

  static async _onPlaceCrewMembers(event, target) {
    if (!game.user.isGM || !canvas.scene) return;
    // Optional filter from the crew tab buttons: 'character' or 'npc'
    const onlyType = target?.dataset?.crewType;
    const crew = this.actor.system.crew;
    const members = [];
    const notDeployable = new Set(
      Object.values(crew ?? {})
        .filter(member => member?.deployable === false)
        .map(member => member.id)
    );

    if (crew) {
      for (const [key, member] of Object.entries(crew)) {
        const memberId = member.id;
        const crewMember = await fromUuid(memberId);
        if (crewMember) {
          members.push(crewMember);
        }
      }
    }

    // Characters always come first. A weapon rides with its bearer, and a pet marked as not
    // deployable stays with the caravan: neither gets a token.
    const placeable = members.filter(
      actor => !notDeployable.has(actor.uuid) && !(bondRole(actor) === 'weapon' && bondPartner(actor))
    );
    const filtered = (onlyType ? placeable.filter(actor => actor.type === onlyType) : [...placeable]).sort(
      (a, b) => Number(a.type !== ActorType.CHARACTER) - Number(b.type !== ActorType.CHARACTER)
    );
    members.length = 0;
    members.push(...filtered);

    if (!members.length) return;
    const minimized = !this.minimized;
    await this.minimize();
    const tokensData = [];

    try {
      const placements = await TokenPlacement.place({
        tokens: members.map(actor => actor.prototypeToken)
      });
      for (const placement of placements) {
        const actor = placement.prototypeToken.actor;
        const appendNumber =
          !placement.prototypeToken.actorLink && placement.prototypeToken.appendNumber;
        delete placement.prototypeToken;
        const tokenDocument = await actor.getTokenDocument(placement);
        if (appendNumber) TokenPlacement.adjustAppendedNumber(tokenDocument, placement);
        tokensData.push(tokenDocument.toObject());
      }
    } catch (err) {
      console.log(err);
    } finally {
      if (minimized) this.maximize();
    }

    await canvas.scene.createEmbeddedDocuments('Token', tokensData, { sdmNoVariation: true });
  }

  /** Helper Functions */

  /**
   * Fetches the embedded document representing the containing HTML element
   *
   * @param {HTMLElement} target    The element subject to search
   * @returns {Item | ActiveEffect} The embedded Item or ActiveEffect
   */
  _getEmbeddedDocument(target) {
    const docRow = target.closest('li[data-document-class]');
    if (!docRow) return;
    if (docRow.dataset.documentClass === 'Item') {
      return this.actor.items.get(docRow.dataset.itemId);
    } else if (docRow.dataset.documentClass === 'ActiveEffect') {
      const parent =
        docRow.dataset.parentId === this.actor.id
          ? this.actor
          : this.actor.items.get(docRow?.dataset.parentId);
      return parent.effects.get(docRow?.dataset.effectId);
    } else return console.warn('Could not find document class');
  }

  /***************
   *
   * Drag and Drop
   *
   ***************/

  /**
   * Define whether a user is able to begin a dragstart workflow for a given drag selector
   * @param {string} selector       The candidate HTML selector for dragging
   * @returns {boolean}             Can the current user drag this selector?
   * @protected
   */
  _canDragStart(selector) {
    // game.user fetches the current user
    return this.isEditable;
  }

  /**
   * Define whether a user is able to conclude a drag-and-drop workflow for a given drop selector
   * @param {string} selector       The candidate HTML selector for the drop target
   * @returns {boolean}             Can the current user drop on this selector?
   * @protected
   */
  _canDragDrop(selector) {
    // game.user fetches the current user
    return this.isEditable;
  }

  /**
   * Callback actions which occur at the beginning of a drag start workflow.
   * @param {DragEvent} event       The originating DragEvent
   * @protected
   */
  _onDragStart(event) {
    const section = event.target.closest('.tab.inventory.scrollable.active');
    const transportSection = event.target.closest('.tab.transport.active');
    if (!section && !transportSection) return;

    if (section) {
      const sacks = Array.from(section.querySelectorAll('.sack-drop'));
      sacks.forEach(s => s.classList.add('drop-area'));
    }

    const docRow = event.currentTarget.closest('li');
    if ('link' in event.target.dataset) return;

    // Chained operation
    let dragData = this._getEmbeddedDocument(docRow)?.toDragData();

    if (!dragData) return;

    // Set data transfer
    event.dataTransfer.setData('text/plain', JSON.stringify(dragData));
  }

  _onDragEnd(event) {
    const section = event.target.closest('.tab.inventory.scrollable.active');
    if (!section) return;

    const sacks = Array.from(section.querySelectorAll('.sack-drop'));
    sacks.forEach(s => s.classList.remove('drop-area'));
  }

  /**
   * Callback actions which occur when a dragged element is over a drop target.
   * @param {DragEvent} event       The originating DragEvent
   * @protected
   */
  _onDragOver(event) {}

  /**
   * Callback actions which occur when a dragged element is dropped on a target.
   * @param {DragEvent} event       The originating DragEvent
   * @protected
   */
  async _onDrop(event) {
    event.preventDefault(); // prevent default browser behaviour
    event.stopPropagation(); // stop event from bubbling to other listeners

    const data = TextEditor.getDragEventData(event);
    const actor = this.actor;
    const allowed = Hooks.call('dropActorSheetData', actor, this, data);
    if (allowed === false) return;

    // Handle different data types
    switch (data.type) {
      case 'ActiveEffect':
        return this._onDropActiveEffect(event, data);
      case 'Actor':
        return this._onDropActor(event, data);
      case 'Item':
        return this._onDropItem(event, data);
      case 'Folder':
        return this._onDropFolder(event, data);
    }
  }

  /**
   * Handle the dropping of ActiveEffect data onto an Actor Sheet
   * @param {DragEvent} event                  The concluding DragEvent which contains drop data
   * @param {object} data                      The data transfer extracted from the event
   * @returns {Promise<ActiveEffect|boolean>}  The created ActiveEffect object or false if it couldn't be created.
   * @protected
   */
  async _onDropActiveEffect(event, data) {
    const aeCls = getDocumentClass('ActiveEffect');
    const effect = await aeCls.fromDropData(data);
    if (!this.actor.isOwner || !effect) return false;
    if (effect.target === this.actor) return this._onSortActiveEffect(event, effect);
    return aeCls.create(effect, { parent: this.actor });
  }

  /**
   * Handle a drop event for an existing embedded Active Effect to sort that Active Effect relative to its siblings
   *
   * @param {DragEvent} event
   * @param {ActiveEffect} effect
   */
  async _onSortActiveEffect(event, effect) {
    /** @type {HTMLElement} */
    const dropTarget = event.target.closest('[data-effect-id]');
    if (!dropTarget) return;
    const target = this._getEmbeddedDocument(dropTarget);

    // Don't sort on yourself
    if (effect.uuid === target.uuid) return;

    // Identify sibling items based on adjacent HTML elements
    const siblings = [];
    for (const el of dropTarget.parentElement.children) {
      const siblingId = el.dataset.effectId;
      const parentId = el.dataset.parentId;
      if (siblingId && parentId && (siblingId !== effect.id || parentId !== effect.parent.id))
        siblings.push(this._getEmbeddedDocument(el));
    }

    // Perform the sort
    const sortUpdates = performIntegerSort(effect, {
      target,
      siblings
    });

    // Split the updates up by parent document
    const directUpdates = [];

    const grandchildUpdateData = sortUpdates.reduce((items, u) => {
      const parentId = u.target.parent.id;
      const update = { _id: u.target.id, ...u.update };
      if (parentId === this.actor.id) {
        directUpdates.push(update);
        return items;
      }
      if (items[parentId]) items[parentId].push(update);
      else items[parentId] = [update];
      return items;
    }, {});

    // Effects-on-items updates
    for (const [itemId, updates] of Object.entries(grandchildUpdateData)) {
      await this.actor.items.get(itemId).updateEmbeddedDocuments('ActiveEffect', updates);
    }

    // Update on the main actor
    return this.actor.updateEmbeddedDocuments('ActiveEffect', directUpdates);
  }

  /**
   * Handle dropping of an Actor data onto another Actor sheet
   * @param {DragEvent} event            The concluding DragEvent which contains drop data
   * @param {object} data                The data transfer extracted from the event
   * @returns {Promise<object|boolean>}  A data object which describes the result of the drop, or false if the drop was
   *                                     not permitted.
   * @protected
   */
  async _onDropActor(event, data) {
    if (!this.actor.isOwner) return false;
    if (event.currentTarget.id !== 'crew-tab') return false;

    const droppedActor = await fromUuid(data.uuid);
    if (droppedActor.type == ActorType.CARAVAN) return false;

    // Get current crew data
    const currentCrew = this.actor.system.crew || {};

    // Find all keys with the same actor ID
    const duplicateKeys = [];
    for (const [key, crewMember] of Object.entries(currentCrew)) {
      if (crewMember.id === droppedActor.uuid) {
        duplicateKeys.push(key);
      }
    }

    // Prepare update object
    const updateData = {};

    if (duplicateKeys.length > 0) {
      // UPDATE EXISTING ENTRY - use the first duplicate found
      const existingKey = duplicateKeys[0];
      const existingCrew = currentCrew[existingKey];

      // Update the existing entry
      updateData[`system.crew.${existingKey}`] = {
        ...existingCrew, // Keep existing data
        id: droppedActor.uuid
      };
    } else {
      // CREATE NEW ENTRY (same as before, but refined)
      const newKey = foundry.utils.randomID();

      // Create the new crew member entry
      updateData[`system.crew.${newKey}`] = {
        id: droppedActor.uuid
      };
    }

    // Apply all changes in a single update
    await this.actor.update(updateData);
    // Crew NPCs are on the caravan's side
    await makeNpcFriendly(droppedActor);
  }

  /* -------------------------------------------- */

  _getDropSackIndexFromEvent(event) {
    const el = event?.target?.closest?.('.sack-drop');
    if (!el) return null;
    const idx = Number(el.dataset.sackIndex);
    return Number.isFinite(idx) ? idx : null;
  }

  _buildUsageMap(actor, capacity, excludeIds = []) {
    const usage = new Map();

    for (let i = 0; i < Math.max(capacity, 1); i++) {
      usage.set(i, { used: 0, max: SLOTS_PER_SACK });
    }

    let maxIdx = capacity - 1;
    for (const it of actor.items) {
      const idx = Number(it.getFlag(FLAG_SCOPE, FLAG_SACK));
      if (Number.isFinite(idx)) maxIdx = Math.max(maxIdx, idx);
    }
    for (let i = capacity; i <= maxIdx; i++) {
      if (!usage.has(i)) usage.set(i, { used: 0, max: SLOTS_PER_SACK });
    }

    for (const it of actor.items) {
      if (SACK_EXCLUDED_TYPES.includes(it.type)) continue;
      if (excludeIds.includes(it.id)) continue; // ← changed

      let s = Number(it.system?.slots_taken ?? 1) || 1;
      if (it.system?.container) {
        s = 0;
      }
      const idx = Number(it.getFlag(FLAG_SCOPE, FLAG_SACK));
      if (Number.isFinite(idx)) {
        if (!usage.has(idx)) usage.set(idx, { used: 0, max: SLOTS_PER_SACK });
        usage.get(idx).used += s;
      } else {
        const base = usage.get(0) ?? { used: 0, max: SLOTS_PER_SACK };
        base.used += s;
        usage.set(0, base);
      }
    }

    return usage;
  }

  _findOrCreateOverflowIndex(usage, capacity, need) {
    for (const [idx, info] of usage.entries()) {
      if (idx >= capacity && info.used + need <= info.max) return idx;
    }
    const nextIdx = Math.max(...usage.keys(), capacity - 1) + 1;
    usage.set(nextIdx, { used: 0, max: SLOTS_PER_SACK });
    return nextIdx;
  }

  /**
   * Handle dropping of an item reference or item data onto an Actor Sheet
   * @param {DragEvent} event            The concluding DragEvent which contains drop data
   * @param {object} data                The data transfer extracted from the event
   * @returns {Promise<Item[]|boolean>}  The created or updated Item instances, or false if the drop was not permitted.
   * @protected
   */
  async _onDropItem(event, data) {
    if (!this.actor.isOwner) return false;

    let item = await Item.implementation.fromDropData(data);
    if (!item) return false;

    if (TRANSPORT_ITEM_TYPES.includes(item.type)) return this._onDropTransportItem(event, item);

    if (ITEMS_NOT_ALLOWED_IN_CARAVANS.includes(item.type)) return false;
    if (SUBTYPES_NOT_ALLOWED_IN_CARAVANS.includes(item.system.type)) return false;

    const capacity = Number(this.actor.totalSacks ?? 0);
    const targetIdx = this._getDropSackIndexFromEvent(event);
    const aimedIdx = Number.isFinite(targetIdx) ? targetIdx : 0;

    const sameActor = item?.parent?.uuid === this.actor.uuid;

    // --- Calculate total slots needed (container + children) ---
    const baseNeed = Number(item?.system?.slots_taken ?? 1) || 1;
    let totalNeed = baseNeed;
    let childrenIds = [];

    if (item.system.type === GearType.CONTAINER) {
      const children = sameActor
        ? this.actor.items.filter(i => i.system.container === item.uuid)
        : item.parent?.items.filter(i => i.system.container === item.uuid) || [];
      totalNeed = children.reduce(
        (sum, child) => sum + (Number(child.system.slots_taken) || 1),
        baseNeed
      );
      childrenIds = children.map(c => c.id);
    }

    // --- Build usage map, excluding the moved item(s) ---
    const usage = this._buildUsageMap(this.actor, capacity);
    if (!usage.has(aimedIdx)) usage.set(aimedIdx, { used: 0, max: SLOTS_PER_SACK });

    let finalIdx = aimedIdx;
    const aimedInfo = usage.get(aimedIdx);
    if (aimedInfo.used + totalNeed > aimedInfo.max) {
      finalIdx = this._findOrCreateOverflowIndex(usage, capacity, totalNeed);
    }

    // --- Same actor: internal reorganization ---
    if (sameActor) {
      const oldIdx = Number(item.getFlag(FLAG_SCOPE, FLAG_SACK)) || 0;
      const dropTargetEl = event.target.closest('li[data-item-id]');
      let targetItem = null;
      if (dropTargetEl) {
        targetItem = this.actor.items.get(dropTargetEl.dataset.itemId);
      }

      if (targetItem) {
        const targetSackIdx = targetItem.getFlag(FLAG_SCOPE, FLAG_SACK) ?? 0;
        if (oldIdx !== targetSackIdx) {
          // Move the dropped item (and its children if container) to the target sack first
          await this._moveItemToSack(item, targetSackIdx, oldIdx);
          // After moving, re-fetch the dropped item (its ID remains the same)
          const freshItem = this.actor.items.get(item.id);
          if (!freshItem) return false;
          item = freshItem;
        }
        await this._handleCaravanItemDrop(event, item, targetItem, targetSackIdx);
        return this._reapplyStripes();
      } else {
        // Drop on empty space
        if (oldIdx === finalIdx) {
          // Same sack: remove from container and move to bottom of sack
          if (item.system.type === GearType.CONTAINER) {
            // Containers dropped on empty space in same sack: do nothing? actor sheet returns.
            return false;
          }
          // Find max sort in this sack (excluding this item)
          const itemsInSack = this.actor.items.filter(
            i => (i.getFlag(FLAG_SCOPE, FLAG_SACK) ?? 0) === oldIdx && i.id !== item.id
          );
          const maxSort = itemsInSack.reduce((max, i) => Math.max(max, i.sort || 0), 0);
          await item.update({
            'system.container': '',
            sort: maxSort + 100
          });
          return this._reapplyStripes();
        } else {
          // Different sack: move the whole block
          await this._moveItemToSack(item, finalIdx, oldIdx);
          return this._reapplyStripes();
        }
      }
    }

    // --- Cross‑actor drop ---
    // (capacity already checked, finalIdx is valid)
    if (item.system.type === GearType.CONTAINER) {
      // Transfer container with all its contents
      const isCopy = false; // moving, not copying
      await this._transferContainerWithContents(item, item.parent, this.actor, finalIdx, isCopy);
      return this._reapplyStripes();
    } else {
      // Normal item
      const createData = item.toObject();
      foundry.utils.setProperty(createData, `flags.${FLAG_SCOPE}.${FLAG_SACK}`, finalIdx);
      createData.system.container = ''; // always root when moving to another actor

      if (item.parent?.isOwner) {
        const itemToDelete = fromUuidSync(item.uuid);
        await itemToDelete.delete();
      }

      this.actor.createEmbeddedDocuments('Item', [createData]);
      return this._reapplyStripes();
    }
  }

  /**
   * Handle dropping a mount or vehicle onto the caravan sheet.
   * Mounts/vehicles never go into sacks. Foreign items are embedded first.
   * Dropped on a row of the same type (mount on mount, vehicle on vehicle) → reorder.
   * Mount dropped on a vehicle row → assign it to that vehicle.
   *
   * @param {DragEvent} event
   * @param {Item} item
   * @returns {Promise<Item|boolean>}
   * @protected
   */
  async _onDropTransportItem(event, item) {
    const vehicleEl = event.target?.closest?.('[data-vehicle-drop]');

    let embedded = item.parent?.uuid === this.actor.uuid ? item : null;
    if (!embedded) {
      const createData = item.toObject();
      delete createData._id;
      if (createData.flags?.[FLAG_SCOPE]) delete createData.flags[FLAG_SCOPE][FLAG_SACK];
      if (item.type === ItemType.MOUNT) {
        // ids from another actor never point at a vehicle here
        foundry.utils.setProperty(createData, 'system.pull_vehicle_id', '');
      }
      const maxSort = this.actor.items.reduce((max, i) => Math.max(max, i.sort || 0), 0);
      createData.sort = maxSort + 100;
      [embedded] = await this.actor.createEmbeddedDocuments('Item', [createData]);
      if (!embedded) return false;
    }

    // Reorder: dropped onto another row of the same type
    const rowEl = event.target?.closest?.('li[data-item-id]');
    const rowItem = rowEl ? this.actor.items.get(rowEl.dataset.itemId) : null;
    if (rowItem && rowItem.type === embedded.type) {
      if (rowItem.id !== embedded.id)
        await this._sortTransportItem(event, embedded, rowItem, rowEl);
      return embedded;
    }

    if (embedded.type !== ItemType.MOUNT) return embedded;

    if (vehicleEl) {
      const vehicleId = vehicleEl.dataset.itemId;
      const vehicle = this.actor.items.get(vehicleId);
      if (vehicle?.type === ItemType.VEHICLE && embedded.system.pull_vehicle_id !== vehicleId) {
        await embedded.update({ 'system.pull_vehicle_id': vehicleId });
      }
    }

    return embedded;
  }

  /**
   * Reorder a mount among mounts (or a vehicle among vehicles). Dropping on the top half of a
   * row places the item before it, on the bottom half after it.
   *
   * @param {DragEvent} event
   * @param {Item} item       The dragged item
   * @param {Item} target     The item whose row received the drop
   * @param {HTMLElement} targetEl
   * @protected
   */
  async _sortTransportItem(event, item, target, targetEl) {
    const siblings = this.actor.items.filter(i => i.type === item.type && i.id !== item.id);
    const rect = targetEl.getBoundingClientRect();
    const sortBefore = event.clientY < rect.top + rect.height / 2;

    const updates = performIntegerSort(item, { target, siblings, sortBefore }).map(u => ({
      _id: u.target.id,
      ...u.update
    }));
    if (updates.length) await this.actor.updateEmbeddedDocuments('Item', updates);
  }

  async _rebuildAllSacks() {
    // Group items by sack index
    const itemsBySack = new Map();
    for (const item of this.actor.items) {
      const sackIdx = item.getFlag(FLAG_SCOPE, FLAG_SACK) ?? 0;
      if (!itemsBySack.has(sackIdx)) itemsBySack.set(sackIdx, []);
      itemsBySack.get(sackIdx).push(item);
    }

    const updates = [];

    for (const [sackIdx, items] of itemsBySack.entries()) {
      // Separate containers and loose items, build container map
      const containers = [];
      const looseItems = [];
      const containerMap = new Map();

      for (const item of items) {
        if (item.system.type === GearType.CONTAINER) {
          containers.push(item);
          containerMap.set(item.uuid, []);
        } else if (!item.system.container) {
          looseItems.push(item);
        }
      }

      // Collect children
      for (const item of items) {
        const containerId = item.system.container;
        if (containerId && containerMap.has(containerId)) {
          containerMap.get(containerId).push(item);
        }
      }

      // Sort containers and loose items by current sort (preserve user order)
      containers.sort((a, b) => a.sort - b.sort);
      looseItems.sort((a, b) => a.sort - b.sort);

      const finalOrder = [];

      finalOrder.push(...looseItems);

      for (const container of containers) {
        finalOrder.push(container);
        const children = containerMap.get(container.uuid).sort((a, b) => a.sort - b.sort);
        finalOrder.push(...children);
      }

      // Generate updates for this sack (spaced by 100 for future insertions)
      finalOrder.forEach((item, index) => {
        updates.push({
          _id: item.id,
          sort: (index + 1) * 100
        });
      });
    }

    if (updates.length) {
      await this.actor.updateEmbeddedDocuments('Item', updates);
    }
  }

  async _handleCaravanItemDrop(event, droppedItem, targetItem, sackIdx) {
    const isDroppedContainer = droppedItem.system.type === GearType.CONTAINER;
    const isTargetContainer = targetItem.system.type === GearType.CONTAINER;

    // Helper to get a container and its direct children, sorted
    const getBlock = container => {
      const children = this.actor.items
        .filter(i => i.system.container === container.uuid)
        .sort((a, b) => a.sort - b.sort);
      return [container, ...children];
    };

    // --- CASE 1: Dropped item is a container (restored) ---
    if (isDroppedContainer) {
      if (isTargetContainer) {
        // Swap the two container blocks (container + all children)
        const droppedBlock = getBlock(droppedItem);
        const targetBlock = getBlock(targetItem);
        const droppedSort = droppedBlock[0].sort;
        const targetSort = targetBlock[0].sort;

        const updates = [];
        for (let i = 0; i < droppedBlock.length; i++) {
          updates.push({ _id: droppedBlock[i].id, sort: targetSort + i });
        }
        for (let i = 0; i < targetBlock.length; i++) {
          updates.push({ _id: targetBlock[i].id, sort: droppedSort + i });
        }
        await this.actor.updateEmbeddedDocuments('Item', updates);
        await this._rebuildAllSacks();
        return;
      } else {
        // Dropped container onto a non‑container (loose) item
        // Cannot drop a container into another container's interior
        if (targetItem.system.container) return false;

        // Swap the container and the target item (standard sort)
        await this._onSortItem(event, droppedItem);

        // Renumber children to follow the container sequentially
        const container = this.actor.items.get(droppedItem.id);
        const children = this.actor.items
          .filter(i => i.system.container === container.uuid)
          .sort((a, b) => a.sort - b.sort);

        if (children.length) {
          const updates = [];
          let base = container.sort;
          for (let i = 0; i < children.length; i++) {
            updates.push({
              _id: children[i].id,
              sort: base + i + 1
            });
          }
          await this.actor.updateEmbeddedDocuments('Item', updates);
        }
        return;
      }
    }

    // --- CASE 2: Dropped item is NOT a container ---
    // Check if allowed inside a container (if target is a container)
    if (isTargetContainer && !ITEMS_ALLOWED_IN_CONTAINERS.includes(droppedItem.system.type)) {
      return false;
    }

    // Determine the new container UUID and the sack index that container resides in
    let newContainer = '';
    let newSackIdx = sackIdx; // default to the drop sack

    if (isTargetContainer) {
      newContainer = targetItem.uuid;
      newSackIdx = targetItem.getFlag(FLAG_SCOPE, FLAG_SACK) ?? sackIdx;

      // If the item is already inside this container, do nothing
      if (droppedItem.system.container === newContainer) {
        return false;
      }
    } else if (targetItem.system.container) {
      newContainer = targetItem.system.container;
      // Find the container item to get its sack
      const containerItem = await fromUuid(newContainer);
      if (containerItem) {
        newSackIdx = containerItem.getFlag(FLAG_SCOPE, FLAG_SACK) ?? sackIdx;
      }
    } else {
      newContainer = '';
      // Dropping onto a loose item in same sack – sack index remains sackIdx
    }

    // Update container reference and sack flag if either changed
    const containerChanged = droppedItem.system.container !== newContainer;
    const sackChanged = droppedItem.getFlag(FLAG_SCOPE, FLAG_SACK) !== newSackIdx;
    if (containerChanged || sackChanged) {
      const updates = {
        'system.container': newContainer,
        [`flags.${FLAG_SCOPE}.${FLAG_SACK}`]: newSackIdx
      };
      const response = await droppedItem.update(updates);
      if (!response) return false;
    }

    // Handle sorting / placement
    if (isTargetContainer) {
      // Place the item at the end of the container's children
      const children = this.actor.items
        .filter(i => i.system.container === newContainer)
        .sort((a, b) => a.sort - b.sort);

      let newSort;
      if (children.length) {
        // If there are children, place after the last one
        newSort = children[children.length - 1].sort + 1;
      } else {
        // No children, place immediately after the container
        newSort = targetItem.sort + 1;
      }
      await droppedItem.update({ sort: newSort });
      await this._rebuildAllSacks();
    } else {
      // Drop onto a non‑container item: swap sorts
      await this._onSortItem(event, droppedItem);
    }
  }

  _getMaxSortInSack(sackIdx, excludeIds = []) {
    let maxSort = 0;
    for (const it of this.actor.items) {
      if (excludeIds.includes(it.id)) continue;
      if ((it.getFlag(FLAG_SCOPE, FLAG_SACK) ?? 0) === sackIdx) {
        maxSort = Math.max(maxSort, it.sort || 0);
      }
    }
    return maxSort;
  }

  async _moveItemToSack(item, newSackIdx, oldSackIdx) {
    const isContainer = item.system.type === GearType.CONTAINER;
    const children = isContainer
      ? this.actor.items
          .filter(i => i.system.container === item.uuid)
          .sort((a, b) => a.sort - b.sort)
      : [];

    const allMovingIds = [item.id, ...children.map(c => c.id)];
    const maxSort = this._getMaxSortInSack(newSackIdx, allMovingIds);
    let baseSort = maxSort + 100;

    const updates = [];

    // Update the container or single item
    const updateObj = {
      _id: item.id,
      [`flags.${FLAG_SCOPE}.${FLAG_SACK}`]: newSackIdx,
      sort: baseSort
    };
    if (!isContainer) {
      updateObj['system.container'] = ''; // remove from old container when moving sacks
    }
    updates.push(updateObj);

    // Update children (only if container) – they stay inside the container
    for (let i = 0; i < children.length; i++) {
      updates.push({
        _id: children[i].id,
        [`flags.${FLAG_SCOPE}.${FLAG_SACK}`]: newSackIdx,
        sort: baseSort + i + 1
      });
    }

    await this.actor.updateEmbeddedDocuments('Item', updates);
  }

  async _transferContainerWithContents(
    containerItem,
    sourceActor,
    targetActor,
    targetSackIdx,
    isCopy = false
  ) {
    // Duplicate the container
    const containerData = foundry.utils.duplicate(containerItem.toObject());
    delete containerData._id;
    delete containerData.sort;
    delete containerData.folder;
    foundry.utils.setProperty(containerData, `flags.${FLAG_SCOPE}.${FLAG_SACK}`, targetSackIdx);
    containerData.system.container = ''; // root in the new actor

    const [createdContainer] = await targetActor.createEmbeddedDocuments('Item', [containerData]);
    const newContainerUuid = createdContainer.uuid;

    // Find children in the source actor
    const children = sourceActor.items.filter(i => i.system.container === containerItem.uuid);

    if (children.length) {
      const childrenData = children.map(child => {
        const data = foundry.utils.duplicate(child.toObject());
        delete data._id;
        delete data.sort;
        delete data.folder;
        data.system.container = newContainerUuid;
        foundry.utils.setProperty(data, `flags.${FLAG_SCOPE}.${FLAG_SACK}`, targetSackIdx);
        return data;
      });
      await targetActor.createEmbeddedDocuments('Item', childrenData);
    }

    // Delete originals if this is a move (not a copy)
    if (!isCopy) {
      const idsToDelete = [containerItem.id, ...children.map(c => c.id)];
      await sourceActor.deleteEmbeddedDocuments('Item', idsToDelete);
    }

    return createdContainer;
  }

  /**
   * Handle dropping of a Folder on an Actor Sheet.
   * The core sheet currently supports dropping a Folder of Items to create all items as owned items.
   * @param {DragEvent} event     The concluding DragEvent which contains drop data
   * @param {object} data         The data transfer extracted from the event
   * @returns {Promise<Item[]>}
   * @protected
   */
  async _onDropFolder(event, data) {
    if (!this.actor.isOwner) return [];
    const folder = await Folder.implementation.fromDropData(data);
    if (folder.type !== 'Item') return [];
    const droppedItemData = await Promise.all(
      folder.contents.map(async item => {
        if (!(document instanceof Item)) item = await fromUuid(item.uuid);
        return item;
      })
    );
    return this._onDropItemCreate(droppedItemData, event);
  }

  /**
   * Handle the final creation of dropped Item data on the Actor.
   * This method is factored out to allow downstream classes the opportunity to override item creation behavior.
   * @param {object[]|object} itemData      The item data requested for creation
   * @param {DragEvent} event               The concluding DragEvent which provided the drop data
   * @returns {Promise<Item[]>}
   * @private
   */
  async _onDropItemCreate(itemData, event) {
    itemData = itemData instanceof Array ? itemData : [itemData];

    itemData = itemData.map(item => {
      item.system.readied = false;
      return item;
    });

    // Calculate total weight of new items using data model defaults
    let totalNewWeight = itemData.reduce((sum, item) => {
      const system = item.system || {};
      const size = system.size || {};
      const sizeValue = size.value !== undefined ? size.value : 1;
      const sizeUnit = size.unit || SizeUnit.STONES; // Default to STONES
      const quantity = system.quantity !== undefined ? system.quantity : 1;
      return sum + convertToCash(sizeValue * quantity, sizeUnit);
    }, 0);

    const currentCarriedWeight = this.actor.getCarriedGearWeight();
    //const maxCarryWeight = this.actor.maxWeight;

    if (currentCarriedWeight + totalNewWeight > maxCarryWeight) {
      // ui.notifications.error('Adding this item will exceed your carry weight limit.');
    }

    return this.actor.createEmbeddedDocuments('Item', itemData);
  }

  /**
   * Handle a drop event for an existing embedded Item to sort that Item relative to its siblings
   * @param {Event} event
   * @param {Item} item
   * @private
   */
  _onSortItem(event, item) {
    // Get the drag source and drop target
    const items = this.actor.items;
    const dropTarget = event.target.closest('[data-item-id]');
    if (!dropTarget) return;
    const target = items.get(dropTarget.dataset.itemId);

    // Don't sort on yourself
    if (item.id === target.id) return;

    // Identify sibling items based on adjacent HTML elements
    const siblings = [];
    for (let el of dropTarget.parentElement.children) {
      const siblingId = el.dataset.itemId;
      if (siblingId && siblingId !== item.id) siblings.push(items.get(el.dataset.itemId));
    }

    // Perform the sort
    const sortUpdates = performIntegerSort(item, {
      target,
      siblings
    });
    const updateData = sortUpdates.map(u => {
      const update = u.update;
      update._id = u.target._id;
      return update;
    });

    // Perform the update
    return this.actor.updateEmbeddedDocuments('Item', updateData);
  }

  /** The following pieces set up drag handling and are unlikely to need modification  */

  /**
   * Returns an array of DragDrop instances
   * @type {DragDrop[]}
   */
  get dragDrop() {
    return this.#dragDrop;
  }

  // This is marked as private because there's no real need
  // for subclasses or external hooks to mess with it directly
  #dragDrop;

  /**
   * Create drag-and-drop workflow handlers for this Application
   * @returns {DragDrop[]}     An array of DragDrop handlers
   * @private
   */
  #createDragDropHandlers() {
    return this.options.dragDrop.map(d => {
      d.permissions = {
        dragstart: this._canDragStart.bind(this),
        drop: this._canDragDrop.bind(this)
      };
      d.callbacks = {
        dragstart: this._onDragStart.bind(this),
        dragend: this._onDragEnd.bind(this),
        dragover: this._onDragOver.bind(this),
        drop: this._onDrop.bind(this)
      };
      return new DragDrop(d);
    });
  }

  /********************
   *
   * Actor Override Handling
   *
   ********************/

  /**
   * Submit a document update based on the processed form data.
   * @param {SubmitEvent} event                   The originating form submission event
   * @param {HTMLFormElement} form                The form element that was submitted
   * @param {object} submitData                   Processed and validated form data to be used for a document update
   * @returns {Promise<void>}
   * @protected
   * @override
   */
  async _processSubmitData(event, form, submitData) {
    const overrides = foundry.utils.flattenObject(this.actor.overrides);
    for (let k of Object.keys(overrides)) delete submitData[k];
    await this.document.update(submitData);
  }

  /**
   * Disables inputs subject to active effects
   */
  #disableOverrides() {
    const flatOverrides = foundry.utils.flattenObject(this.actor.overrides);
    for (const override of Object.keys(flatOverrides)) {
      const input = this.element.querySelector(`[name="${override}"]`);
      if (input) {
        input.disabled = true;
      }
    }
  }
}
