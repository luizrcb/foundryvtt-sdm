import { bindCollapsibleSections } from '../helpers/collapsibleSections.mjs';
import PowerDataModel from '../data/power-data.mjs';
import { SdmItem } from '../documents/item.mjs';
import { createNPCByLevel, getActorOptions, getXpToNextLevel } from '../helpers/actorUtils.mjs';
import { openProgressLog } from '../app/progress-log.mjs';
import { getItemIdentifier, getItemReference } from '../helpers/effectReferences.mjs';
import { getCounters, promptNewCounter, removeCounter, resetCounters, stepCounter } from '../helpers/counters.mjs';
import { getHallmarkUpgradeSummary, openHallmarkUpgradeDialog } from '../app/level-upgrades.mjs';
import { isWeaponForm } from '../helpers/bonds.mjs';
import { makeNpcFriendly } from '../items/petItem.mjs';
import { hasPowerAlbum, isUnarmedDamageItem } from '../helpers/itemUtils.mjs';
import { isLightSource, LIGHT_PRESET_CHOICES, POWER_LIGHT_PRESET_CHOICES } from '../helpers/lights.mjs';
import { isAnimatable as isAnimatableItem } from '../helpers/animatedItems.mjs';
import { giveTemporaryLife, isUsable } from '../app/use-item.mjs';
import { isSentientRide, refillRideStats, rideTable } from '../helpers/rideStats.mjs';
import { getUsesCounter, USES_MODES } from '../helpers/itemUses.mjs';
import { animationPaths, itemKind, itemVisualTheme, visualThemeChoices } from '../helpers/visualThemes.mjs';
import { psfxSoundPaths } from '../integrations/visualEffects.mjs';
import { ssePath, sseSoundPaths } from '../integrations/sse.mjs';
import { announce } from '../integrations/systemHooks.mjs';
import { hasCharges as triggerHasCharges, isCastable } from '../rolls/triggers.mjs';
import {
  animateItem,
  deanimateItem,
  fillAttributesFromTable,
  getAnimationLevel,
  getAnimationTable,
  getAnimationTableChoices,
  getLinkedNpc,
  getDamageSource,
  isAnimatable,
  getAnimationBlock,
  isAnimationBlocked,
  isRideItem,
  isWeaponItem,
  linkNpcToItem,
  requestAnimation,
  canAnimateWithoutApproval
} from '../helpers/animatedItems.mjs';
import { ActorType, DEFAULT_PET_ICON, GearType, ItemStatusType, ItemType } from '../helpers/constants.mjs';
import { actionEffectIds, prepareActiveEffectCategories } from '../helpers/effects.mjs';
import { $fmt, $l10n, constructHTMLButton } from '../helpers/globalUtils.mjs';
import { templatePath } from '../helpers/templates.mjs';
import { bindNumberInputs, unformatNumberInputs, reformatNumberInputs } from '../helpers/numberFormat.mjs';
import { damageTypeChoices } from '../helpers/damage.mjs';
import { bindTagInputs, setTag, tagAxes, tagChips } from '../helpers/tags.mjs';

/** Colonist: members of the hexad. */
const HEXAD_MAX = 5;

/** The save difficulties an area's save can have (labels as on the save request). */
const AREA_SAVE_DIFFICULTIES = () => ({
  '': 'SDM.SaveDifficulty.standard',
  veryEasy: 'SDM.SaveDifficulty.veryEasy',
  easy: 'SDM.SaveDifficulty.easy',
  hard: 'SDM.SaveDifficulty.hard',
  veryHard: 'SDM.SaveDifficulty.veryHard',
  target: 'SDM.SaveDifficulty.target'
});

const cap = value => `${value ?? ''}`.charAt(0).toUpperCase() + `${value ?? ''}`.slice(1);

/**
 * The visual theme choices for the sheet. The Referee sees the guess on the empty option (the theme
 * and, when the kind has a name, what the weapon is), so a wrong guess is visible before choosing.
 */
function themeChoices(item) {
  const choices = Object.fromEntries(
    Object.entries(visualThemeChoices()).map(([value, key]) => [value, key ? game.i18n.localize(key) : ''])
  );
  if (!game.user.isGM || `${item?.system?.visualTheme ?? ''}`.trim()) return choices;
  const theme = itemVisualTheme(item);
  if (!theme) return choices;
  const kind = itemKind(item);
  const kindKey = `SDM.SoundWeapon${cap(kind)}`;
  // A kind without a name of its own ("slash", "generic") shows the theme alone
  const translated = game.i18n.localize(kindKey);
  const kindLabel = translated === kindKey ? '' : translated;
  choices[''] = game.i18n.format(kindLabel ? 'SDM.VisualThemeGuess' : 'SDM.VisualThemeGuessTheme', {
    theme: game.i18n.localize(`SDM.VisualTheme${cap(theme)}`),
    kind: kindLabel
  });
  return choices;
}

const { api, sheets } = foundry.applications;
const { DialogV2 } = foundry.applications.api;
const DragDrop = foundry.applications.ux.DragDrop.implementation;
const FilePicker = foundry.applications.apps.FilePicker.implementation;
const TextEditor = foundry.applications.ux.TextEditor.implementation;
const { performIntegerSort } = foundry.utils;
/**
 * Extend the basic ItemSheet with some very simple modifications
 * @extends {ItemSheetV2}
 */
/** A power of an album as power item data (extracting it, or dragging it out of the album). */
function powerToItemData(power) {
  const { name, img, description, ...data } = foundry.utils.duplicate(power);
  return {
    type: ItemType.GEAR,
    name,
    img,
    system: { type: GearType.POWER, description, power: { ...data } }
  };
}


const O = 'SDM.Trigger.Option.';
const D20_CONDITIONS = ['always', 'natural', 'naturalAtLeast', 'naturalAtMost', 'total', 'totalAtLeast', 'totalAtMost', 'success', 'failure'];
const TRIGGER_CONDITIONS_BY_ROLL = {
  attack: D20_CONDITIONS,
  save: D20_CONDITIONS,
  ability: D20_CONDITIONS,
  defeat: D20_CONDITIONS,
  damage: ['always', 'total', 'totalAtLeast', 'totalAtMost', 'die', 'max', 'min', 'matching'],
  power: ['always', 'total', 'totalAtLeast', 'totalAtMost', 'die', 'max', 'min', 'matching'],
  usage: ['total', 'totalAtLeast', 'totalAtMost', 'runningLow', 'runOut'],
  use: ['always'],
  counter: ['total', 'totalAtLeast', 'totalAtMost', 'increases', 'decreases', 'changes', 'full', 'empty'],
  charges: ['total', 'totalAtLeast', 'totalAtMost', 'increases', 'decreases', 'changes', 'full', 'empty'],
  // Events (helpers/life-events.mjs): they happen or they don't
  kill: ['always'],
  death: ['always'],
  hit: ['always']
};

/** The condition choices of one trigger: those of its roll (plus its current one, if it is not among them). */
function triggerConditionChoices(trigger) {
  const roll = trigger.roll;
  const tracked = roll === 'counter' || roll === 'charges';
  const label = condition => {
    if (condition === 'counterMax') return `${O}full`;
    if (!condition.startsWith('total')) return `${O}${condition}`;
    if (tracked) return `${O}${condition.replace('total', 'value')}`;
    if (roll === 'usage') return `${O}${condition.replace('total', 'result')}`;
    return `${O}${condition}`;
  };
  const list = [...(TRIGGER_CONDITIONS_BY_ROLL[roll] ?? D20_CONDITIONS)];
  if (trigger.condition && !list.includes(trigger.condition)) list.push(trigger.condition);
  return Object.fromEntries(list.map(condition => [condition, label(condition)]));
}

/**
 * Item pickers of the triggers: this item and the owner's items (by identifier), for "From" and the
 * use-a-power / use-a-consumable / light actions. Values not found (item on no actor, or removed)
 * stay listed by their identifier so nothing is lost on save.
 */
function triggerItemChoices(item, triggers = item?.system?.triggers ?? []) {
  const actorItems = (item?.actor?.items ?? []).filter(other => other.id !== item?.id);
  const self = $l10n('SDM.Trigger.ThisItem');
  const pick = (accept, { none = true, withSelf = true } = {}) => {
    const choices = {};
    if (none) choices[''] = '—';
    // No parent item (a mod in the compendium): @self is the item it is installed on
    if (withSelf && (!item || accept(item))) choices['@self'] = self;
    for (const other of actorItems) {
      if (!accept(other)) continue;
      const id = getItemIdentifier(other);
      if (id && !(id in choices)) choices[id] = other.name;
    }
    return choices;
  };
  const keep = (choices, values) => {
    for (const value of values) if (value && !(value in choices)) choices[value] = value === '@self' ? self : value;
    return choices;
  };
  return {
    triggerSourceItems: keep(pick(other => other.type === ItemType.GEAR, { withSelf: false }), triggers.map(t => t.from_item)),
    triggerCastItems: keep(pick(isCastable), triggers.map(t => t.cast)),
    triggerUseItems: keep(pick(isUsable), triggers.map(t => t.use)),
    triggerLightItems: keep(pick(isLightSource, { none: false }), triggers.map(t => t.light_item)),
    // Charges / uses, or the quantity of any gear
    triggerChargeItems: keep(pick(other => triggerHasCharges(other) || other.type === ItemType.GEAR, { none: false }), triggers.map(t => t.charges_item)),
    // A boost goes on a weapon (or any gear with a damage roll)
    triggerBoostItems: keep(pick(other => other.type === ItemType.GEAR), triggers.map(t => t.boost_item)),
    triggerEffectItems: {
      '@pickWeapon': game.i18n.localize('SDM.Trigger.EffectItemPickWeapon'),
      '@pick': game.i18n.localize('SDM.Trigger.EffectItemPick'),
      ...keep(pick(other => other.type === ItemType.GEAR, { none: false }), triggers.map(t => t.effect_item).filter(v => !`${v}`.startsWith('@pick')))
    },
    triggerAnimateItems: keep(pick(isAnimatableItem, { none: false }), triggers.map(t => t.animate_item))
  };
}


/**
 * The choices of the roll triggers editor (item Effects tab, item mod's effect sheet): rolls,
 * conditions, actions and the item pickers, for `item` and these `triggers`.
 */
export function triggerEditorContext(item, triggers = []) {
  const parentEffects = (item?.effects ?? []).map(effect => [effect.id, effect.name]);
  return {
      triggerRolls: {
        attack: 'SDM.Trigger.Roll.attack',
        damage: 'SDM.Trigger.Roll.damage',
        power: 'SDM.Trigger.Roll.power',
        usage: 'SDM.Trigger.Roll.usage',
        use: 'SDM.Trigger.Roll.use',
        save: 'SDM.Trigger.Roll.save',
        ability: 'SDM.Trigger.Roll.ability',
        defeat: 'SDM.Trigger.Roll.defeat',
        counter: 'SDM.Trigger.Roll.counter',
        charges: 'SDM.Trigger.Roll.charges',
        kill: 'SDM.Trigger.Roll.kill',
        death: 'SDM.Trigger.Roll.death',
        hit: 'SDM.Trigger.Roll.hit'
      },
      triggerCounterModes: {
        add: 'SDM.Trigger.CounterMode.add',
        set: 'SDM.Trigger.CounterMode.set',
        reset: 'SDM.Trigger.CounterMode.reset'
      },
      triggerAbilities: { '': 'SDM.Trigger.AbilityAny', ...CONFIG.SDM.abilities },
      triggerEffectTargets: { targets: 'SDM.Trigger.EffectTargets', self: 'SDM.Trigger.EffectSelf' },
      triggerEffectItemTargets: { targets: 'SDM.Trigger.EffectTargets', self: 'SDM.Trigger.EffectSelf', item: 'SDM.Trigger.EffectItem' },
      triggerAttacks: {
        '': 'SDM.Trigger.AttackAny',
        melee: 'SDM.AttackMelee',
        ranged: 'SDM.AttackRanged',
        fantascience: 'SDM.AttackFantascience',
        oldtech: 'SDM.AttackOldtech'
      },
      // Each trigger lists only the conditions that fit its roll
      triggerConditionChoices: triggers.map(trigger => triggerConditionChoices(trigger)),
      triggerWear: {
        '': 'SDM.Trigger.WearNone',
        notch: 'SDM.Trigger.Wear.notch',
        break: 'SDM.Trigger.Wear.break',
        running_low: 'SDM.Trigger.Wear.running_low',
        run_out: 'SDM.Trigger.Wear.run_out',
        repair: 'SDM.Trigger.Wear.repair',
        repair_full: 'SDM.Trigger.Wear.repair_full',
        recharge: 'SDM.Trigger.Wear.recharge'
      },
      triggerTargetTags: triggers.map(trigger => tagChips(trigger.target_tags)),
      // The effects an action copies: the parent item's, or the values already set (a mod in the compendium)
      triggerEffects: Object.fromEntries([
        ['', ''],
        ...parentEffects,
        ...triggers.flatMap(trigger => actionEffectIds(trigger))
          .filter(id => id && !parentEffects.some(([known]) => known === id))
          .map(id => [id, id])
      ]),
      // The same choices for the effects' multiple select (no empty entry)
      triggerEffectChoices: Object.fromEntries([
        ...parentEffects,
        ...triggers.flatMap(trigger => actionEffectIds(trigger))
          .filter(id => id && !parentEffects.some(([known]) => known === id))
          .map(id => [id, id])
      ]),
      // Conditions a trigger can put on its targets / self: the Token HUD's list
      triggerStatusModes: { apply: 'SDM.Trigger.StatusApply', remove: 'SDM.Trigger.StatusRemove' },
      // A condition with a save: the ability suggested to characters ('' = by the condition)
      triggerSaveDifficulties: {
        veryEasy: 'SDM.SaveDifficulty.veryEasyStep',
        easy: 'SDM.SaveDifficulty.easyStep',
        '': 'SDM.SaveDifficulty.standard',
        hard: 'SDM.SaveDifficulty.hardStep',
        veryHard: 'SDM.SaveDifficulty.veryHardStep',
        target: 'SDM.SaveDifficulty.target'
      },
      triggerSaveAbilities: {
        '': 'SDM.Trigger.StatusSaveAbilityAuto',
        ...Object.fromEntries(['str', 'end', 'agi', 'cha', 'aur', 'tho'].map(key => [key, CONFIG.SDM.abilities[key]]))
      },
      // A consumable's overdose: how long doses are counted, and the first save's difficulty
      useOverduePeriods: { '': 'SDM.Use.OverdosePeriod.ever', days: 'SDM.Use.OverdosePeriod.days', weeks: 'SDM.Use.OverdosePeriod.weeks' },
      useOverdoseDifficulties: {
        veryEasy: 'SDM.SaveDifficulty.veryEasyStep',
        easy: 'SDM.SaveDifficulty.easyStep',
        '': 'SDM.SaveDifficulty.standard',
        hard: 'SDM.SaveDifficulty.hardStep',
        veryHard: 'SDM.SaveDifficulty.veryHardStep'
      },
      triggerStatuses: Object.fromEntries([
        ['', ''],
        ...CONFIG.statusEffects
          .map(status => [status.id, game.i18n.localize(status.name ?? status.label ?? status.id)])
          .sort((a, b) => a[1].localeCompare(b[1], game.i18n.lang))
      ]),
      // Only on targets that already have a condition (blank: any target)
      triggerStatusIf: Object.fromEntries([
        ['', game.i18n.localize('SDM.Trigger.StatusIfAny')],
        ...CONFIG.statusEffects
          .map(status => [status.id, game.i18n.format('SDM.Trigger.StatusIfHas', { status: game.i18n.localize(status.name ?? status.label ?? status.id) })])
          .sort((a, b) => a[1].localeCompare(b[1], game.i18n.lang))
      ]),
      // A consumable's Use: the conditions it cures (same list, no blank)
      useCureChoices: Object.fromEntries(
        CONFIG.statusEffects
          .map(status => [status.id, game.i18n.localize(status.name ?? status.label ?? status.id)])
          .sort((a, b) => a[1].localeCompare(b[1], game.i18n.lang))
      ),
      // What the item (or an effect) resists: the damage types and the groups covering several,
      // alphabetically in the current language
      resistanceTypes: damageTypeChoices({ groups: true }),
      triggerCounters: Object.fromEntries([
        ['', ''],
        ...Object.entries(item?.system?.counters ?? {}).map(([key, counter]) => [key, counter.label])
      ]),
      // The owner's counters (character, NPC); keys used by the triggers stay listed when missing
      triggerActorCounters: Object.fromEntries([
        ['', ''],
        ...Object.entries(item?.actor?.system?.counters ?? {}).map(([key, counter]) => [key, counter.label]),
        ...triggers
          .flatMap(t => [t.watch_scope === 'actor' ? t.watch : '', t.counter_scope === 'actor' ? t.counter : ''])
          .filter(key => key && !item?.actor?.system?.counters?.[key])
          .map(key => [key, key])
      ]),
      triggerScopes: { '': 'SDM.Trigger.Scope.item', actor: 'SDM.Trigger.Scope.actor' },
      triggerFrom: { '': 'SDM.Trigger.From.self', any: 'SDM.Trigger.From.any', item: 'SDM.Trigger.From.item' },
      // Attack triggers: the item the attack is made with (attack dialog's "With"), or unarmed
      triggerAttackFrom: {
        '': 'SDM.Trigger.From.self',
        any: 'SDM.Trigger.From.any',
        item: 'SDM.Trigger.From.item',
        unarmed: 'SDM.Trigger.From.unarmed'
      },
      // Consumables (Use)
      // Nothing picked shows empty (any ability / until removed), not a default choice
      useAbilityGroups: { '': '', physical: 'SDM.Use.Group.physical', mental: 'SDM.Use.Group.mental' },
      useDurationUnits: {
        '': '',
        rounds: 'SDM.Use.DurationUnit.rounds',
        minutes: 'SDM.Use.DurationUnit.minutes',
        hours: 'SDM.Use.DurationUnit.hours',
        days: 'SDM.Use.DurationUnit.days',
        weeks: 'SDM.Use.DurationUnit.weeks'
      },
      triggerCostResources: {
        '': 'SDM.Trigger.WearNone',
        life: 'SDM.CostResource.Life',
        ...CONFIG.SDM.abilities,
        hero_die: 'SDM.CostResource.HeroDie'
      },
      triggerChargeModes: {
        '': 'SDM.Trigger.WearNone',
        spend: 'SDM.Trigger.ChargesMode.spend',
        add: 'SDM.Trigger.ChargesMode.add',
        set: 'SDM.Trigger.ChargesMode.set'
      },
      // A boost on a weapon: how long it lasts, and the cap of the die steps
      triggerBoostLasts: { attack: 'SDM.Boost.Lasts.attack', rounds: 'SDM.Boost.Lasts.rounds' },
      triggerBoostStepMax: { '': 'SDM.Boost.StepMaxNone', d4: 'd4', d6: 'd6', d8: 'd8', d10: 'd10', d12: 'd12', d20: 'd20' },
      triggerChargeOf: {
        '': 'SDM.Trigger.ChargesOf.charges',
        quantity: 'SDM.Trigger.ChargesOf.quantity'
      },
      triggerLightModes: {
        '': 'SDM.Trigger.WearNone',
        light: 'SDM.Trigger.LightMode.light',
        put_out: 'SDM.Trigger.LightMode.put_out',
        toggle: 'SDM.Trigger.LightMode.toggle',
        flare: 'SDM.Trigger.LightMode.flare'
      },
      triggerLifeModes: {
        '': 'SDM.Trigger.WearNone',
        heal: 'SDM.Trigger.LifeMode.heal',
        damage: 'SDM.Trigger.LifeMode.damage'
      },
      triggerAbilityDamage: {
        '': 'SDM.Trigger.WearNone',
        choose: 'SDM.Trigger.AbilityDamageChooseOption',
        ...Object.fromEntries(['str', 'end', 'agi', 'cha', 'aur', 'tho'].map(key => [key, CONFIG.SDM.abilities[key]]))
      },
      triggerPurgeModes: { '': 'SDM.Trigger.WearNone', targets: 'SDM.Trigger.EffectTargets', self: 'SDM.Trigger.EffectSelf' },
      triggerTargetLevels: {
        '': 'SDM.Trigger.TargetLevel.any',
        below_self: 'SDM.Trigger.TargetLevel.below_self',
        below_partner: 'SDM.Trigger.TargetLevel.below_partner'
      },
      triggerOverchargedModes: {
        '': 'SDM.Trigger.Overcharged.any',
        only: 'SDM.Trigger.Overcharged.only',
        not: 'SDM.Trigger.Overcharged.not'
      },
      triggerAnimateModes: {
        '': 'SDM.Trigger.WearNone',
        animate: 'SDM.Trigger.AnimateMode.animate',
        deanimate: 'SDM.Trigger.AnimateMode.deanimate'
      },
      triggerNoosphereModes: {
        '': 'SDM.Trigger.WearNone',
        enter: 'SDM.Trigger.NoosphereMode.enter',
        leave: 'SDM.Trigger.NoosphereMode.leave',
        toggle: 'SDM.Trigger.NoosphereMode.toggle'
      },
      triggerSummonPlaces: { auto: 'SDM.Trigger.SummonPlace.auto', manual: 'SDM.Trigger.SummonPlace.manual' },
      // The creature or table each Summon action names (by uuid), for the editor
      triggerSummonNames: Object.fromEntries(
        [...triggers, item?.system?.use?.actions]
          .map(trigger => trigger?.summon)
          .filter(Boolean)
          .map(uuid => [uuid, fromUuidSync(uuid)?.name ?? uuid])
      ),
      // The item each Create item action copies (by uuid), for the editor
      triggerCreateNames: Object.fromEntries(
        [...triggers, item?.system?.use?.actions]
          .map(trigger => trigger?.create_item)
          .filter(Boolean)
          .map(uuid => [uuid, fromUuidSync(uuid)?.name ?? uuid])
      ),
      ...triggerItemChoices(item, triggers)
  };
}

/**
 * Roll triggers editor: drops on its fields — a roll table on the Table action, an NPC or a roll
 * table on the Summon action. The field changes and the form saves it.
 */
export function bindTriggerDrops(root) {
  const fields = [
    ['input.sdm-trigger-table', data => data?.type === 'RollTable'],
    ['.sdm-trigger-summon', data => ['Actor', 'RollTable'].includes(data?.type)],
    ['.sdm-trigger-create', data => data?.type === 'Item']
  ];
  for (const [selector, accepts] of fields) {
    root?.querySelectorAll(selector).forEach(field => {
      field.addEventListener('dragover', event => event.preventDefault());
      field.addEventListener('drop', event => {
        event.preventDefault();
        event.stopPropagation();
        const data = foundry.applications.ux.TextEditor.implementation.getDragEventData(event);
        if (!accepts(data) || !data.uuid) return;
        const input = field.matches('input') ? field : field.querySelector('input');
        if (!input) return;
        input.value = data.uuid;
        input.dispatchEvent(new Event('change', { bubbles: true }));
      });
    });
  }
  // Summon: clear the creature
  root?.querySelectorAll('.sdm-trigger-summon-clear').forEach(button =>
    button.addEventListener('click', event => {
      event.preventDefault();
      event.stopPropagation();
      const input = button.closest('.sdm-trigger-summon, .sdm-trigger-create')?.querySelector('input[type="hidden"]');
      if (!input) return;
      input.value = '';
      input.dispatchEvent(new Event('change', { bubbles: true }));
    })
  );
}

export class SdmItemSheet extends api.HandlebarsApplicationMixin(sheets.ItemSheetV2) {
  constructor(options = {}) {
    super(options);

    const classes = [...this.options.classes];
    const window = { ...this.options.window };
    const controls = [...this.options.window.controls];

    // if (game.user.isGM) {
    //   controls.push({
    //     action: 'spawnNPC',
    //     icon: 'fa-solid fa-robot',
    //     label: 'Spawn NPC',
    //     ownership: 'OWNER'
    //   });
    // }

    window.controls = controls;

    // Update options with the new classes array
    this.options = {
      ...this.options,
      classes,
      window
    };

    this.#dragDrop = this.#createDragDropHandlers();
  }

  /** @override */
  static DEFAULT_OPTIONS = {
    classes: ['sdm', 'item'],
    window: {
      resizable: true
    },
    actions: {
      refillRideStats: this._onRefillRideStats,
      previewSound: this._onPreviewSound,
      explainSound: this._onExplainSound,
      onEditImage: this._onEditImage,
      onEditPowerImage: this._onEditPowerImage,
      viewDoc: this._viewEffect,
      addPower: this._onCreatePower,
      deletePower: this._onDeletePower,
      extractPower: this._onExtractPower,
      nextPower: this._onNextPower,
      prevPower: this._onPrevPower,
      selectPower: this._onSelectPower,
      addCounter: this._onAddCounter,
      addTrigger: this._onAddTrigger,
      removeTrigger: this._onRemoveTrigger,
      stepCounter: this._onStepCounter,
      resetCounter: this._onResetCounter,
      removeCounter: this._onRemoveCounter,
      castPower: this._onCastPower,
      duplicatePower: this._onDuplicatePower,
      showOvercharge: this._onShowOvercharge,
      createDoc: this._createEffect,
      deleteDoc: this._deleteEffect,
      toggleEffect: this._toggleEffect,
      toggleReadied: this._toggleReadied,
      removeTag: this._onRemoveTag,
      toggleItemStatus: { handler: this._toggleItemStatus, buttons: [0, 2] },
      toggleIsHallmark: this._toggleIsHallmark,
      setItemStatus: this._setItemStatus,
      setItemResources: this._setItemResources,
      radioToggle: this._radioToggle,
      spawnNPC: this._onSpawnNPC,
      animateItem: this._onAnimateItem,
      chooseHallmarkUpgrade: this._onChooseHallmarkUpgrade,
      showProgressLog: this._onShowProgressLog,
      copyItemReference: this._onCopyItemReference,
      requestAnimation: this._onRequestAnimation,
      deanimateItem: this._onDeanimateItem,
      fillAnimationFromTable: this._onFillAnimationFromTable,
      sendToChat: this._onSendToChat,
      toggleFeaturesEdit: this._onToggleFeaturesEdit,
      removeHexadMember: this._onRemoveHexadMember,
      openHexadMember: this._onOpenHexadMember,
      nightWithHexad: this._onNightWithHexad,
      openPetActor: this._onOpenPetActor,
      unlinkActor: this._onUnlinkActor
    },
    form: {
      submitOnChange: true
    },
    // Custom property that's merged into `this.options`
    dragDrop: [{ dragSelector: '[data-drag]', dropSelector: null }]
  };

  /* -------------------------------------------- */

  /** @override */
  static PARTS = {
    header: {
      template: templatePath('item/header')
    },
    tabs: {
      // Foundry-provided generic template
      template: 'templates/generic/tab-navigation.hbs'
    },
    description: {
      template: templatePath('item/description'),
      scrollable: ['']
    },
    attributesFeature: {
      template: templatePath('item/attribute-parts/feature')
    },
    powerAlbum: {
      template: templatePath('item/attribute-parts/power_album'),
      scrollable: ['']
    },
    effects: {
      template: templatePath('item/effects'),
      scrollable: ['']
    },
    features: {
      template: templatePath('item/features'),
      scrollable: ['']
    },
    categories: {
      template: templatePath('item/categories')
    },
    animation: {
      template: templatePath('item/animation'),
      scrollable: ['']
    },
    sound: {
      template: templatePath('item/sound'),
      scrollable: ['']
    },
    gmNotes: {
      template: templatePath('item/gm-notes'),
      scrollable: ['']
    }
  };

  /** @override */
  _configureRenderOptions(options) {
    const displayItemCategoriesTab = game.settings.get('sdm', 'displayItemCategoriesTab');
    super._configureRenderOptions(options);
    // Not all parts always render
    options.parts = ['header', 'tabs'];
    // Don't show the other tabs if only limited view
    if (this.document.limited) return;
    // Control which parts show based on document subtype
    switch (this.document.type) {
      case 'gear':
        // Power albums and gear with the album feature hold a list of powers
        if (hasPowerAlbum(this.document)) {
          options.parts.push('powerAlbum');
        }

        options.parts.push('description');

        if (
          ![GearType.CORRUPTION, GearType.AFFLICTION, GearType.PET].includes(
            this.document.system.type
          )
        ) {
          options.parts.push('features');
        }

        options.parts.push('effects');
        if (displayItemCategoriesTab && game.user.isGM) {
          options.parts.push('categories');
        }
        break;
      case 'mount':
      case 'vehicle':
        options.parts.push('description', 'features', 'effects');
        break;
      default:
        options.parts.push('description', 'effects');
        if (displayItemCategoriesTab && game.user.isGM) {
          options.parts.push('categories');
        }

        break;
    }

    // Items with the "animated" feature get the Animation tab
    if (isAnimatable(this.document) && !isRideItem(this.document)) options.parts.push('animation');

    // The Referee's Look & sound tab (the item's look and its own cues), when they ask for it.
    // Only the v2 sheet has it: the classic sheet never showed these fields.
    if (this.constructor.V2 && game.user.isGM && game.settings.get('sdm', 'displayVisualSound')) options.parts.push('sound');

    // GM-only notes tab, for every item type (shown when the Referee asks for it)
    if (game.user.isGM && game.settings.get('sdm', 'showGmNotesTab')) options.parts.push('gmNotes');
  }

  /* -------------------------------------------- */

  async _prepareContext(options) {
    const extendedSkillRanks = game.settings.get('sdm', 'extendedSkillRanks') || false;
    const defaultModifierStep = game.settings.get('sdm', 'skillModifierStep') || 3;
    const allSKillMods = {
      ...CONFIG.SDM.skillMod,
      ...(extendedSkillRanks ? CONFIG.SDM.extraSkillMod : {})
    };

    const soundFlags = this.item.getFlag('sdm', 'sounds') ?? {};
    const soundValue = key => `${soundFlags?.[key] ?? ''}`;
    const legacySound = key => `${this.item.getFlag('sdm', key) ?? ''}`;
    const soundRows = [
      { name: 'flags.sdm.visualSound', label: 'SDM.VisualSound', hint: 'SDM.VisualSoundHint', value: legacySound('visualSound'), explain: true },
      { name: 'flags.sdm.visualSoundDamage', label: 'SDM.VisualDamageSound', hint: 'SDM.VisualDamageSoundHint', value: legacySound('visualSoundDamage'), explain: true },
      { name: 'flags.sdm.sounds.area', label: 'SDM.ItemSoundArea', value: soundValue('area') },
      { name: 'flags.sdm.sounds.aura', label: 'SDM.ItemSoundAura', value: soundValue('aura') },
      { name: 'flags.sdm.sounds.auraEnter', label: 'SDM.ItemSoundAuraEnter', value: soundValue('auraEnter') },
      { name: 'flags.sdm.sounds.lightOn', label: 'SDM.SoundMomentLightOn', value: soundValue('lightOn') },
      { name: 'flags.sdm.sounds.lightOff', label: 'SDM.SoundMomentLightOff', value: soundValue('lightOff') },
      { name: 'flags.sdm.sounds.light', label: 'SDM.SoundMomentLight', value: soundValue('light') },
      { name: 'flags.sdm.sounds.deploy', label: 'SDM.SoundMomentDeploy', value: soundValue('deploy') },
      { name: 'flags.sdm.sounds.recall', label: 'SDM.SoundMomentRecall', value: soundValue('recall') },
      { name: 'flags.sdm.sounds.summon', label: 'SDM.SoundMomentSummon', value: soundValue('summon') },
      { name: 'flags.sdm.sounds.dismiss', label: 'SDM.SoundMomentDismiss', value: soundValue('dismiss') },
      { name: 'flags.sdm.sounds.splash', label: 'SDM.SoundMomentSplash', value: soundValue('splash') },
      { name: 'flags.sdm.sounds.formTake', label: 'SDM.SoundMomentFormTake', value: soundValue('formTake') },
      { name: 'flags.sdm.sounds.formEnd', label: 'SDM.SoundMomentFormEnd', value: soundValue('formEnd') },
      { name: 'flags.sdm.sounds.readItem', label: 'SDM.SoundMomentReadItem', value: soundValue('readItem') },
      { name: 'flags.sdm.sounds.recharge', label: 'SDM.SoundMomentRecharge', value: soundValue('recharge') },
      { name: 'flags.sdm.sounds.repair', label: 'SDM.SoundMomentRepair', value: soundValue('repair') },
      { name: 'flags.sdm.sounds.break', label: 'SDM.SoundMomentBreak', value: soundValue('break') },
      { name: 'flags.sdm.sounds.notch', label: 'SDM.SoundMomentNotch', value: soundValue('notch') },
      { name: 'flags.sdm.sounds.runningLow', label: 'SDM.SoundMomentRunningLow', value: soundValue('runningLow') },
      { name: 'flags.sdm.sounds.runOut', label: 'SDM.SoundMomentRunOut', value: soundValue('runOut') }
    ];

    const context = {
      // Validates both permissions and compendium status
      editable: this.isEditable,
      owner: this.document.isOwner,
      limited: this.document.limited,
      // Add the item document.
      item: this.item,
      // Adding system and flags for easier access
      system: this.item.system,
      flags: this.item.flags,
      // Adding a pointer to CONFIG.SDM
      config: CONFIG.SDM,
      // Creature tags: a trait's own (they go to its bearer) and a consumable's targets, with the
      // known ones for the input's list (helpers/tags.mjs)
      itemTags: tagChips(this.item.system.tags),
      useTags: tagChips(this.item.system.use?.tags),
      useExceptTags: tagChips(this.item.system.use?.except_tags),
      damageVsTags: tagChips(this.item.system.damage_vs?.tags),
      areaTags: tagChips(this.item.system.area?.tags),
      powerAreaTags: tagChips(this.item.system.power?.area_tags),
      tagAxes: tagAxes(),
      // How many it has set (conditions it can't get, damage against, resistances): the folded section's count
      traitsCount:
        (this.item.system.immunities?.length ?? 0) +
        (this.item.system.save_advantage?.length ?? 0) +
        (this.item.system.damage_vs?.statuses?.length ? 1 : 0) +
        (this.item.system.damage_vs?.tags?.size ? 1 : 0) +
        ['immune', 'minimum', 'half', 'double'].reduce(
          (count, mode) => count + (this.item.system.resistances?.[mode]?.size ?? 0),
          0
        ),
      // You can factor out context construction to helper functions
      tabs: this._getTabs(options.parts),
      // Necessary for formInput and formFields helpers
      fields: this.document.schema.fields,
      systemFields: this.document.system.schema.fields,
      pullModes: CONFIG.SDM.pullModes,
      possibleRiders: getActorOptions('character'),
      sizeUnits: CONFIG.SDM.sizeUnits,
      areaValues: CONFIG.SDM.areaValues,
      areaShapes: CONFIG.SDM.areaShapes,
      areaAffects: CONFIG.SDM.areaAffects,
      splashDamage: CONFIG.SDM.splashDamage,
      areaResolve: CONFIG.SDM.areaResolve,
      areaSavePass: CONFIG.SDM.areaSavePass,
      areaRoundDamage: CONFIG.SDM.areaRoundDamage,
      areaLights: CONFIG.SDM.areaLights,
      // Visual effects (optional): the item's theme (empty = guessed from its name and description).
      // GM only: the empty option says what the guess resolves to (theme · what the weapon is)
      visualThemes: themeChoices(this.item),
      // PSFX entries and SSE groups (a group plays one of its files at random)
      visualSounds: [...psfxSoundPaths(), ...(await sseSoundPaths())],
      // The system's own animation paths, for the item's Animation field
      visualAnimations: animationPaths(),
      // Its own cues for its moments (empty: the Sound rules)
      soundRows,
      // Save difficulties (standard, easier, harder, a target) and abilities, for areas resolved by a save
      areaSaveDifficulties: AREA_SAVE_DIFFICULTIES(),
      areaSaveAbilities: { '': 'SDM.AreaSaveAbilityAny', ...CONFIG.SDM.abilities },
      splashShapes: CONFIG.SDM.splashShapes,
      // Powers: an area of small, medium or large (no single target entry)
      powerAreaValues: Object.fromEntries(Object.entries(CONFIG.SDM.areaValues).filter(([key]) => key !== 'single')),
      rangeValues: CONFIG.SDM.rangeType,
      skillMod: allSKillMods,
      skillGrantWhen: { carried: 'SDM.SkillGrant.WhenCarried', readied: 'SDM.SkillGrant.WhenReadied' },
      skillModifierStep: defaultModifierStep,
      abilities: CONFIG.SDM.getOrderedAbilities(),
      isGM: game.user.isGM,
      isWeaponForm: isWeaponForm(this.item),
      // Hands the gear takes: a feature fixes the number (hands free, two-handed, implant, a natural
      // weapon) or an effect changes it, and the field is disabled; otherwise it is the item's own or
      // its type's (a weapon 1)
      handsLocked:
        ['natural', 'hands_free', 'implant', 'two_handed'].some(feature => this.item.system.features?.has?.(feature)) ||
        isUnarmedDamageItem(this.item) ||
        this.item.overrides?.system?.hands !== undefined,
      hallmarkXpToNextLevel: getXpToNextLevel(this.item.system.hallmark?.experience ?? 0),
      // Mods gained as hallmark upgrades (outside the mod slots)
      // How other effects read this item's values once an actor has it: @items.<type>:<identifier>.<path>
      itemReference: getItemReference(this.item),
      hallmarkUpgrades: getHallmarkUpgradeSummary(this.item),
      counters: getCounters(this.item),
      counterScope: '@item',
      // Gear can keep its uses in one of its counters (instead of charges)
      usesCounterChoices: Object.fromEntries([
        ['', '—'],
        ...Object.entries(this.item.system.counters ?? {}).map(([key, counter]) => [key, counter.label]),
        ...(this.item.system.uses?.counter && !this.item.system.counters?.[this.item.system.uses.counter]
          ? [[this.item.system.uses.counter, this.item.system.uses.counter]]
          : [])
      ]),
      usesModes: USES_MODES,
      lightPresets: LIGHT_PRESET_CHOICES,
      powerLightPresets: POWER_LIGHT_PRESET_CHOICES,
      lightAnimations: {
        '': 'SDM.Light.NoAnimation',
        ...Object.fromEntries(Object.entries(CONFIG.Canvas.lightAnimations ?? {}).map(([key, cfg]) => [key, cfg.label]))
      },
      ...triggerEditorContext(this.item, this.item.system.triggers ?? []),
      boostResources: {
        life: 'SDM.CostResource.Life',
        ...CONFIG.SDM.abilities,
        hero_die: 'SDM.CostResource.HeroDie',
        charges: 'SDM.Boost.ChargesResource',
        usage: 'SDM.Boost.UsageResource'
      },
      boostStepMax: { '': game.i18n.localize('SDM.Boost.StepMaxNone'), d4: 'd4', d6: 'd6', d8: 'd8', d10: 'd10', d12: 'd12', d20: 'd20' },
      boostLasts: { '': 'SDM.Boost.Lasts.roll', rounds: 'SDM.Boost.Lasts.rounds', attack: 'SDM.Boost.Lasts.attack' }
    };

    // Features: grouped by where they come from (general, then the item type's own list), each with
    // its description (the tooltip) and a normalized text for the tab's search
    const featureSet = new Set(this.item.system.features ?? []);
    const featureEntry = option => {
      const description = `${option.label}Description`;
      return {
        value: option.value,
        label: option.label,
        description,
        search: `${game.i18n.localize(option.label)} ${game.i18n.localize(description)}`.toLocaleLowerCase(),
        checked: featureSet.has(option.value)
      };
    };
    const featureGroups = [];
    const addFeatureGroup = (label, list) => {
      if (!list?.length) return;
      const features = list
        .map(featureEntry)
        .sort((a, b) => game.i18n.localize(a.label).localeCompare(game.i18n.localize(b.label)));
      featureGroups.push({ label, features, selected: features.filter(feature => feature.checked).length });
    };

    if (this.item.type === ItemType.GEAR && this.item.system.type === GearType.WARD) {
      addFeatureGroup('SDM.FeatureGroup.Base', CONFIG.SDM.baseFeatures);
      addFeatureGroup('TYPES.Item.ward', CONFIG.SDM.wardFeatures);
    } else if (this.item.type === ItemType.GEAR && this.item.system.type === GearType.ARMOR) {
      addFeatureGroup('SDM.FeatureGroup.Base', CONFIG.SDM.baseFeatures);
      addFeatureGroup('TYPES.Item.armor', CONFIG.SDM.armorFeatures);
    } else if (this.item.type === ItemType.GEAR && this.item.system.type === GearType.WEAPON) {
      addFeatureGroup('SDM.FeatureGroup.Base', CONFIG.SDM.baseFeatures);
      addFeatureGroup('TYPES.Item.weapon', CONFIG.SDM.weaponFeatures);
    } else if ([ItemType.MOUNT, ItemType.VEHICLE].includes(this.item.type)) {
      addFeatureGroup('SDM.FeatureGroup.Transport', CONFIG.SDM.transportFeatures);
      // The ride's stats: the book's ride table, or (sentient) an NPC table to pick
      context.rideStats = {
        sentient: isSentientRide(this.item),
        table: rideTable(this.item),
        tables: getAnimationTableChoices(),
        // Deploy / Recall: the Referee does it, owners ask
        deployed: !!this.item.system.animation?.active,
        blocked: isAnimationBlocked(this.item),
        canManage: game.user.isGM && !this.item.pack,
        canRequest: !game.user.isGM && this.item.isOwner && !this.item.pack
      };
    } else {
      addFeatureGroup('SDM.FeatureGroup.Base', CONFIG.SDM.baseFeatures);
    }

    context.featureGroups = featureGroups;
    context.featureSelected = featureGroups.flatMap(group => group.features.filter(feature => feature.checked));
    context.featureSelectedCount = context.featureSelected.length;
    context.featureSingleGroup = featureGroups.length === 1;

    const isPet = this.item.system.type === GearType.PET;

    // Colonist: the hexad (up to five creatures) and the night that gives them temporary life
    if (getItemIdentifier(this.item) === 'colonist' && this.item.actor) {
      const members = (this.item.getFlag('sdm', 'hexad') ?? []).map(uuid => ({ uuid, actor: fromUuidSync(uuid) }));
      context.hexad = {
        members: members.map(m => ({ uuid: m.uuid, name: m.actor?.name ?? game.i18n.localize('SDM.Item.PetNotFound'), img: m.actor?.img, missing: !m.actor })),
        count: members.length,
        max: HEXAD_MAX,
        level: Number(this.item.actor.system?.level) || 0
      };
    }

    if (isPet && this.item.system.pet) {
      context.petActor = await fromUuid(this.item.system.pet).catch(() => null);
      // Linked to a pet that no longer exists: show it, so it can be unlinked or relinked
      context.petMissing = !context.petActor;
      context.defaultPetIcon = DEFAULT_PET_ICON;
    }

    if (hasPowerAlbum(this.item)) {
      // Calculate navigation states
      context.powers = context.system?.powers;
      context.enrichedPowers = await this._getPowersDescriptions(context.powers);
      context.currentPowerIndex = context.system.powers_current_index || 0;
      context.powerCount = context.powers.length;
      context.hasPrevious = context.currentPowerIndex > 0;
      context.hasNext = context.currentPowerIndex < context.powers.length - 1;
      context.albumFull = context.powers.length >= (this.item.system.max_powers ?? 0);
      // Powers can be used from the album list when the item is ready on an actor
      const system = this.item.system;
      context.canCastPowers =
        !!this.item.actor &&
        this.item.isOwner &&
        !!system.readied &&
        system.status !== 'broken' &&
        system.resources !== 'run_out';
    }

    return context;
  }

  /** @override */
  async _preparePartContext(partId, context) {
    switch (partId) {
      case 'attributesFeature':
      case 'attributesMount':
      case 'powerAlbum':
      case 'features':
        context.tab = context.tabs[partId];
        // Locked until the pencil is clicked (avoids ticking features by mistake)
        context.featuresEditing = !!this._featuresEditing;
        break;
      case 'categories':
        // Necessary for preserving active tab on re-render
        context.tab = context.tabs[partId];
        break;
      case 'sound':
        // Necessary for preserving active tab on re-render
        context.tab = context.tabs[partId];
        break;
      case 'description':
        context.tab = context.tabs[partId];
        // Enrich description info for display
        // Enrichment turns text like `[[/r 1d20]]` into buttons
        context.enrichedDescription = await TextEditor.enrichHTML(this.item.system.description, {
          // Whether to show secret blocks in the finished html
          secrets: this.document.isOwner,
          // Data to fill in for inline rolls
          rollData: this.item.getRollData(),
          // Relative UUID resolution
          relativeTo: this.item
        });
        break;
      case 'gmNotes':
        context.tab = context.tabs[partId];
        context.enrichedGmNotes = await TextEditor.enrichHTML(this.item.system.gm_notes ?? '', {
          secrets: true,
          rollData: this.item.getRollData(),
          relativeTo: this.item
        });
        break;
      case 'animation': {
        context.tab = context.tabs[partId];
        // The world creature, or the compendium NPC it will be imported from on first animation
        const compendiumUuid = this.item.system.animation?.actor?.startsWith?.('Compendium.') ? this.item.system.animation.actor : null;
        const compendiumNpc = compendiumUuid ? fromUuidSync(compendiumUuid) : null;
        const npc =
          getLinkedNpc(this.item) ?? (compendiumNpc ? { uuid: compendiumUuid, name: compendiumNpc.name ?? compendiumUuid } : null);
        context.animation = {
          level: getAnimationLevel(this.item),
          isHallmark: !!this.item.system.is_hallmark,
          table: getAnimationTable(this.item),
          tables: getAnimationTableChoices(),
          modes: { energy: 'SDM.Animation.ModeEnergy', walks: 'SDM.Animation.ModeWalks' },
          npc,
          active: !!this.item.system.animation?.active,
          blocked: isAnimationBlocked(this.item),
          blockHint: getAnimationBlock(this.item),
          hasCharges: this.item.system.features?.has?.('charges') ?? false,
          hasReplenish: this.item.system.features?.has?.('replenish') ?? false,
          hasUsesCounter: !!getUsesCounter(this.item),
          // Shown next to the cost: the uses counter when the item keeps its uses there, else charges
          charges: getUsesCounter(this.item)
            ? { value: getUsesCounter(this.item).counter.value, max: getUsesCounter(this.item).max ?? '—' }
            : this.item.system.charges,
          sizeUnits: CONFIG.SDM.sizeUnits,
          isWeapon: isWeaponItem(this.item),
          damageSources: {
            auto: game.i18n.format('SDM.Animation.DamageAutoResolved', {
              source: game.i18n.localize(
                getDamageSource(this.item) === 'weapon' ? 'SDM.Animation.DamageWeapon' : 'SDM.Animation.DamageCreature'
              )
            }),
            weapon: 'SDM.Animation.DamageWeapon',
            creature: 'SDM.Animation.DamageCreature'
          },
          // Animating and deanimating are the Referee's; the item's owner configures the tab (for now)
          canManage: game.user.isGM,
          canEdit: this.item.isOwner && !this.item.pack,
          // Players who own the item ask the Referee to animate it
          canRequest:
            !game.user.isGM && this.item.isOwner && !this.item.system.animation?.active && !!this.item.parent,
          // Players allowed to create and delete tokens animate it themselves
          animatesSelf: canAnimateWithoutApproval()
        };
        break;
      }
      case 'effects':
        context.tab = context.tabs[partId];
        // Prepare active effects for easier access
        context.effects = prepareActiveEffectCategories(this.item.effects);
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

    // Only a power album opens on its album; other gear with the album feature keeps its usual tab
    const defaultTab = this.document.system?.type === GearType.POWER_ALBUM && parts.includes('powerAlbum')
      ? 'album'
      : parts.includes('attributes')
        ? 'attributes'
        : 'description';
    // Default tab for first time it's rendered this session
    if (!this.tabGroups[tabGroup]) this.tabGroups[tabGroup] = defaultTab;
    return parts.reduce((tabs, partId) => {
      const tab = {
        cssClass: '',
        group: tabGroup,
        // Matches tab property to
        id: '',
        // FontAwesome Icon, if you so choose
        icon: '',
        // Run through localization
        label: 'SDM.ItemTab'
      };
      switch (partId) {
        case 'header':
        case 'tabs':
          return tabs;
        case 'description':
          tab.id = 'description';
          tab.label += 'Description';
          tab.icon = 'fa fa-scroll';
          break;
        case 'attributesFeature':
          tab.id = 'attributes';
          tab.label += 'Attributes';
          break;
        case 'powerAlbum':
          tab.id = 'album';
          tab.label += 'Album';
          tab.icon = 'fa fa-book';
          break;
        case 'effects':
          tab.id = 'effects';
          tab.label += 'Effects';
          tab.icon = 'fa fa-bolt';
          break;
        case 'features':
          tab.id = 'features';
          tab.label += 'Features';
          tab.icon = 'fa fa-gears';
          break;
        case 'categories':
          tab.id = 'categories';
          tab.label += 'Categories';
          tab.icon = 'fa fa-tag';
          break;
        case 'gmNotes':
          tab.id = 'gmNotes';
          tab.label += 'GMNotes';
          tab.icon = 'fa fa-user-secret';
          break;
        case 'animation':
          tab.id = 'animation';
          tab.label += 'Animation';
          tab.icon = 'fa fa-ghost';
          break;
        case 'sound':
          tab.id = 'sound';
          tab.label += 'LookSound';
          tab.icon = 'fa fa-volume-high';
          break;
      }
      if (this.tabGroups[tabGroup] === tab.id) tab.cssClass = 'active';
      tabs[partId] = tab;
      return tabs;
    }, {});
  }

  /**
   * Actions performed after any render of the Application.
   * Post-render steps are not awaited by the render process.
   * @param {ApplicationRenderContext} context      Prepared context data
   * @param {RenderOptions} options                 Provided render options
   * @protected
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
    bindTagInputs(this.element, this.item);
    this.#dragDrop.forEach(d => d.bind(this.element));
    this.#bindAlbum();
    this.#bindFeaturePicker(context);
    bindCollapsibleSections(this);
    // Roll triggers: an actions panel opened or closed by hand stays that way across re-renders
    this._triggerActionsOpen ??= new Map();
    this.element.querySelectorAll('details.sdm-trigger-actions[data-index]').forEach(details => {
      const index = details.dataset.index;
      if (this._triggerActionsOpen.has(index)) details.open = this._triggerActionsOpen.get(index);
      details.addEventListener('toggle', () => this._triggerActionsOpen.set(index, details.open));
    });
    // Roll triggers: drop a roll table on the table field, an NPC or a table on the summon field
    bindTriggerDrops(this.element);
    // You may want to add other special handling here
    // Foundry comes with a large number of utility classes, e.g. SearchFilter
    // That you may want to  implement yourself.
    const selectElement = this.element.querySelector('#gearType');
    selectElement?.addEventListener('change', event => {
      const tabs = this.element.querySelectorAll('[data-tab]');
      if (event.target.value !== 'power_album') {
        this.tabGroups['primary'] = 'description';
        for (let t of tabs) {
          if (t.dataset.group && t.dataset.group !== 'primary') continue;
          t.classList.toggle('active', t.dataset.tab === 'description');
        }
      } else {
        this.tabGroups['primary'] = 'album';
        for (let t of tabs) {
          if (t.dataset.group && t.dataset.group !== 'primary') continue;
          t.classList.toggle('active', t.dataset.tab === 'album');
        }
      }
    });

    this.#disableOverrides();
  }

  /** @inheritdoc */
  async _renderFrame(options) {
    const frame = await super._renderFrame(options);

    const buttons = [];

    buttons.push(
      constructHTMLButton({
        label: '',
        classes: ['header-control', 'icon', 'fa-solid', 'fa-share-from-square'],
        dataset: { action: 'sendToChat', tooltip: 'SDM.Item.Share' }
      })
    );

    this.window.controls.after(...buttons);

    return frame;
  }

  // async _onSubmitForm(formConfig, event) {
  //   // eslint-disable-next-line no-undef
  //   let formData = new foundry.applications.ux.FormDataExtended(this.element);
  //   const expandedFormData = foundry.utils.expandObject(formData.object);
  //   const { mergeObject, setProperty } = foundry.utils;
  //   expandedFormData.system = mergeObject(expandedFormData.system, this.item.system);
  //   await this.item.update(expandedFormData);
  //   //await super._onSubmitForm(formConfig, event);
  // }

  async _getPowersDescriptions(powers) {
    if (!powers) return {};

    const descriptions = await Promise.all(
      powers?.map(async ({ description }, index) => {
        const enriched = await TextEditor.enrichHTML(description, {
          relativeTo: this.document
          // secrets: this.document.isOwner
        });
        return [index, enriched];
      })
    );
    return Object.fromEntries(descriptions);
  }

  /**************
   *
   *   ACTIONS
   *
   **************/

  /**
   * Handle changing a Document's image.
   *
   * @this SdmItemSheet
   * @param {PointerEvent} event   The originating click event
   * @param {HTMLElement} target   The capturing HTML element which defined a [data-action]
   * @returns {Promise}
   * @protected
   */
  /** A Sound field's icon: plays what is typed there, for the Referee. */
  static async _onPreviewSound(event, target) {
    const input = target.closest('.v2-visual-sound')?.querySelector('input');
    const value = `${input?.value ?? ''}`.trim();
    if (!value) return;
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
  }

  /** The Sound field's info icon: what will play for this item, and the conditions a rule sees. */
  static async _onExplainSound(event, target) {
    const { openSoundExplain } = await import('../app/sound-explain.mjs');
    return openSoundExplain(this.item);
  }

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

  /**
   * Handle changing a Document's image.
   *
   * @this SdmItemSheet
   * @param {PointerEvent} event   The originating click event
   * @param {HTMLElement} target   The capturing HTML element which defined a [data-action]
   * @returns {Promise}
   * @protected
   */
  static async _onEditPowerImage(event, target) {
    const powerIndex = parseInt(target.dataset.index, 10);
    const current = foundry.utils.getProperty(this.item, target.dataset.edit);

    let changedPowers = foundry.utils.duplicate(this.item.system.powers);

    const { img } =
      this.item.constructor.getDefaultArtwork?.(new PowerDataModel().toObject()) ?? {};

    const fp = new FilePicker({
      current,
      type: 'image',
      redirectToRoot: img ? [img] : [],
      callback: async path => {
        changedPowers = changedPowers.map((power, index) => {
          if (index === powerIndex) {
            return { ...power, img: path };
          }

          return power;
        });

        await this.item.update({
          'system.powers': changedPowers
        });
        return this.render();
      },
      top: this.position.top + 40,
      left: this.position.left + 10
    });
    return fp.browse();
  }

  /**
   * Renders an embedded document's sheet
   *
   * @this SdmItemSheet
   * @param {PointerEvent} event   The originating click event
   * @param {HTMLElement} target   The capturing HTML element which defined a [data-action]
   * @protected
   */
  static async _viewEffect(event, target) {
    const effect = this._getEffect(target);
    effect.sheet.render(true);
  }

  /**
   * Handles item deletion
   *
   * @this SdmItemSheet
   * @param {PointerEvent} event   The originating click event
   * @param {HTMLElement} target   The capturing HTML element which defined a [data-action]
   * @protected
   */
  static async _deleteEffect(event, target) {
    const effect = this._getEffect(target);
    await effect.delete();
  }

  /**
   * Handle creating a new Owned Item or ActiveEffect for the actor using initial data
   * defined in the HTML dataset
   *
   * @this SdmItemSheet
   * @param {PointerEvent} event   The originating click event
   * @param {HTMLElement} target   The capturing HTML element which defined a [data-action]
   * @private
   */
  static async _createEffect(event, target) {
    // Retrieve the configured document class for ActiveEffect
    const aeCls = getDocumentClass('ActiveEffect');
    // Prepare the document creation data by initializing it a default name.
    // As of v12, you can define custom Active Effect subtypes just like Item subtypes if you want
    const effectData = {
      name: aeCls.defaultName({
        // defaultName handles an undefined type gracefully
        type: target.dataset.type,
        parent: this.item
      })
    };
    // Loop through the dataset and add it to our effectData
    for (const [dataKey, value] of Object.entries(target.dataset)) {
      // These data attributes are reserved for the action handling
      if (['action', 'documentClass'].includes(dataKey)) continue;
      // Nested properties require dot notation in the HTML, e.g. anything with `system`
      // An example exists in spells.hbs, with `data-system.spell-level`
      // which turns into the dataKey 'system.spellLevel'
      foundry.utils.setProperty(effectData, dataKey, value);
    }

    // Finally, create the embedded document!
    await aeCls.create(effectData, { parent: this.item });
  }

  static async _onPrevPower(event, target) {
    const currentIndex = this.item.system.powers_current_index || 0;
    if (currentIndex > 0) {
      await this.item.update({
        'system.powers_current_index': currentIndex - 1
      });
      this.render();
    }
  }

  /** A tag chip's ×: the tag goes off the item (a trait's, off the one it described). */
  static async _onRemoveTag(event, target) {
    event.preventDefault();
    event.stopPropagation();
    await setTag(this.item, target.closest('.sdm-tags')?.dataset.path, target.dataset.tag, true);
  }

  /** Roll triggers: the whole list is saved (never one element by path). */
  static async _onAddTrigger() {
    const triggers = foundry.utils.duplicate(this.item.system.triggers ?? []);
    // Traits and burdens mostly react to saves; gear to attacks
    const roll = this.item.type === ItemType.GEAR ? 'attack' : 'save';
    triggers.push({ roll, attack: '', ability: '', power: '', condition: 'natural', value: 13, text: '' });
    await this.item.update({ 'system.triggers': triggers });
  }

  static async _onRemoveTrigger(event, target) {
    const triggers = foundry.utils.duplicate(this.item.system.triggers ?? []);
    triggers.splice(parseInt(target.dataset.index, 10), 1);
    await this.item.update({ 'system.triggers': triggers });
  }

  static async _onAddCounter() {
    await promptNewCounter(this.item);
  }

  static async _onStepCounter(event, target) {
    await stepCounter(this.item, target.dataset.key, parseInt(target.dataset.step, 10) || 0);
  }

  static async _onResetCounter(event, target) {
    await resetCounters(this.item, { key: target.dataset.key });
  }

  static async _onRemoveCounter(event, target) {
    await removeCounter(this.item, target.dataset.key);
  }

  /** Album list: use that power (the actor's roll, with that power preselected). */
  static async _onCastPower(event, target) {
    event.stopPropagation();
    const actor = this.item.actor;
    const index = parseInt(target.dataset.index, 10);
    if (!actor?.sheet || !Number.isInteger(index)) return;
    if (index !== (this.item.system.powers_current_index || 0)) {
      await this.item.update({ 'system.powers_current_index': index });
    }
    // The actor sheet's roll reads the item from its inventory row
    const row = document.createElement('li');
    row.dataset.documentClass = 'Item';
    row.dataset.itemId = this.item.id;
    const button = document.createElement('div');
    button.dataset.type = 'power_album';
    button.dataset.label = this.item.name;
    row.append(button);
    const roll = actor.sheet.constructor._onRoll ?? actor.sheet.options?.actions?.roll;
    if (typeof roll === 'function') await roll.call(actor.sheet, event, button);
  }

  /** Copy a power right after it (album limit permitting). */
  static async _onDuplicatePower(event, target) {
    const powers = foundry.utils.duplicate(this.item.system.powers ?? []);
    const index = parseInt(target.dataset.index, 10);
    if (!powers[index]) return;
    if (powers.length >= this.item.system.max_powers) {
      ui.notifications.warn($fmt('SDM.ErrorMaxPowers', { item: this.item.name }));
      return;
    }
    powers.splice(index + 1, 0, foundry.utils.duplicate(powers[index]));
    await this.item.update({ 'system.powers': powers, 'system.powers_current_index': index + 1 });
  }

  /** An empty overcharge is collapsed: show it and start editing. */
  static _onShowOvercharge(event, target) {
    const block = target.closest('.sdm-album-power')?.querySelector('.sdm-album-overcharge');
    if (!block) return;
    block.hidden = false;
    target.hidden = true;
    block.querySelector('prose-mirror button.toggle, prose-mirror .toggle')?.click();
  }

  /** @override */
  async _onFirstRender(context, options) {
    await super._onFirstRender(context, options);
    // Right-click on a power of the album list
    this._createContextMenu(this._getAlbumContextOptions, '.sdm-album-entry', {
      hookName: 'getAlbumPowerContextOptions',
      parentClassHooks: false,
      fixed: true
    });
  }

  /** Album list menu: duplicate and delete (owner), extract (Referee). */
  _getAlbumContextOptions() {
    const run = (handler, target) => handler.call(this, new Event('click'), target);
    return [
      {
        label: 'SDM.DuplicatePower',
        icon: '<i class="fa-solid fa-clone"></i>',
        visible: () => this.isEditable,
        onClick: (event, target) => run(SdmItemSheet._onDuplicatePower, target)
      },
      {
        label: 'SDM.ExtractPower',
        icon: '<i class="fa-solid fa-file-import"></i>',
        visible: () => game.user.isGM,
        onClick: (event, target) => run(SdmItemSheet._onExtractPower, target)
      },
      {
        label: 'SDM.DeletePower',
        icon: '<i class="fa-solid fa-trash"></i>',
        visible: () => this.isEditable,
        onClick: (event, target) => run(SdmItemSheet._onDeletePower, target)
      }
    ];
  }

  /** Album tab: drop zone highlight and keyboard navigation (↑/↓ or W/S). */
  #bindAlbum() {
    const album = this.element.querySelector('.sdm-album');
    if (!album) return;
    album.addEventListener('dragover', () => album.classList.add('is-dragover'));
    album.addEventListener('dragleave', event => {
      if (!album.contains(event.relatedTarget)) album.classList.remove('is-dragover');
    });
    const list = album.querySelector('.sdm-album-list');
    list?.addEventListener('keydown', async event => {
      const key = event.key.toLowerCase();
      const step = ['arrowup', 'w'].includes(key) ? -1 : ['arrowdown', 's'].includes(key) ? 1 : 0;
      if (!step) return;
      // Not for Foundry's own keys (W/S would also move the canvas)
      event.preventDefault();
      event.stopPropagation();
      const powers = this.item.system.powers ?? [];
      const next = (this.item.system.powers_current_index || 0) + step;
      if (next < 0 || next >= powers.length) return;
      this._focusAlbumList = true;
      await this.item.update({ 'system.powers_current_index': next });
    });
    // Keep the focus on the list after the re-render, to keep moving with the keys
    if (this._focusAlbumList) {
      this._focusAlbumList = false;
      list?.focus();
    }
  }

  /**
   * Features tab: the descriptions on hover, groups that fold, and a search that only hides options
   * (the checkboxes stay in the form: hiding them must never uncheck a feature).
   */
  #bindFeaturePicker(context) {
    const picker = this.element.querySelector('multi-checkbox.sdm-features-picker');
    if (!picker) return;
    customElements.upgrade(picker);

    const info = new Map(
      (context.featureGroups ?? []).flatMap(group => group.features ?? []).map(feature => [feature.value, feature])
    );
    const labels = [...picker.querySelectorAll('label.checkbox')];
    for (const label of labels) {
      const value = label.querySelector('input[type=checkbox]')?.value;
      const feature = value ? info.get(value) : null;
      if (!feature) continue;
      label.classList.add('sdm-feature-option');
      label.dataset.search = feature.search;
      label.dataset.tooltip = game.i18n.localize(feature.description);
    }

    const locked = !this._featuresEditing;
    const groups = [...picker.querySelectorAll('fieldset.checkbox-group')];
    const detailsList = groups.map(fieldset => {
      const details = document.createElement('details');
      details.className = 'sdm-feature-group';
      const summary = document.createElement('summary');
      const legend = fieldset.querySelector('legend');
      const total = fieldset.querySelectorAll('input[type=checkbox]').length;
      const checked = fieldset.querySelectorAll('input[type=checkbox]:checked').length;
      const name = document.createElement('span');
      name.textContent = legend?.textContent ?? '';
      const count = document.createElement('span');
      count.className = 'sdm-feature-group-count';
      count.textContent = `${checked}/${total}`;
      summary.append(name, count);
      details.append(summary);
      fieldset.before(details);
      details.append(fieldset);
      legend?.remove();
      // Inert, not disabled: a locked checkbox still submits its value
      fieldset.inert = locked;
      // Editing shows every group; leaving edit closes them again
      details.open = !locked;
      return details;
    });

    const search = this.element.querySelector('.sdm-features-search');
    const empty = this.element.querySelector('.sdm-features-empty');
    const applyFilter = () => {
      const query = `${search?.value ?? ''}`.trim().toLocaleLowerCase();
      let visible = 0;
      for (const label of labels) {
        const match = !query || `${label.dataset.search ?? label.textContent}`.toLocaleLowerCase().includes(query);
        label.classList.toggle('sdm-feature-missing', !match);
        if (match) visible++;
      }
      for (const details of detailsList) {
        const any = [...details.querySelectorAll('label.checkbox')].some(
          label => !label.classList.contains('sdm-feature-missing')
        );
        details.hidden = !any;
        details.open = query && any ? true : !locked;
      }
      if (empty) empty.hidden = visible > 0;
    };
    search?.addEventListener('input', applyFilter);
    search?.addEventListener('search', applyFilter);
  }

  /** Move a power to another place in the album, keeping the shown power. */
  async _movePower(from, to) {
    const powers = foundry.utils.duplicate(this.item.system.powers ?? []);
    if (from === to || !powers[from] || to < 0 || to >= powers.length) return;
    const [moved] = powers.splice(from, 1);
    powers.splice(to, 0, moved);
    const current = this.item.system.powers_current_index || 0;
    const shown = current === from ? to : current;
    await this.item.update({ 'system.powers': powers, 'system.powers_current_index': shown });
  }

  /** Album list: show that power. */
  static async _onSelectPower(event, target) {
    const index = parseInt(target.dataset.index, 10);
    if (!Number.isInteger(index) || index === (this.item.system.powers_current_index || 0)) return;
    await this.item.update({ 'system.powers_current_index': index });
    this.render();
  }

  static async _onNextPower(event, target) {
    const currentIndex = this.item.system.powers_current_index || 0;
    const powers = this.item.system.powers || [];
    if (currentIndex < powers.length - 1) {
      await this.item.update({
        'system.powers_current_index': currentIndex + 1
      });
      this.render();
    }
  }

  static newPower(data) {
    const basePower = new PowerDataModel().toObject();
    basePower.name = $fmt('SDM.DOCUMENT.New', { type: $l10n('SDM.Power') });
    if (!data) return basePower;
    // Everything the power has (damage type, area, light…), on the album's defaults
    const known = Object.fromEntries(Object.entries(data).filter(([key, value]) => key in basePower && value !== undefined));
    return { ...basePower, ...foundry.utils.deepClone(known), single_use: !!data.single_use };
  }

  static async _onCreatePower(event, target, data) {
    const powerAlbum = this.item.system.powers;

    if (powerAlbum.length >= this.item.system.max_powers) {
      ui.notifications.warn($fmt('SDM.ErrorMaxPowers', { item: this.item.name }));
      return;
    }

    let newPower = SdmItemSheet.newPower(data);
    const updatedContainer = foundry.utils.duplicate(this.item.system.powers);
    updatedContainer.push(newPower);

    await this.item.update({
      'system.powers': updatedContainer,
      'system.powers_current_index': updatedContainer.length - 1
    });
    this.render();
  }

  static async _onDeletePower(event, target) {
    const powerAlbum = this.item.system.powers;

    const powerIndex = parseInt(target.dataset.index, 10);
    if (powerIndex < 0 || !powerAlbum.length || powerIndex >= powerAlbum.length) {
      return;
    }

    let powerName = powerAlbum[powerIndex].name;

    const proceed = await DialogV2.confirm({
      content: `<b>${$fmt('SDM.DeleteDocConfirmation', { doc: powerName })}</b>`,
      modal: true,
      rejectClose: false,
      yes: { label: $l10n('SDM.ButtonYes') },
      no: { label: $l10n('SDM.ButtonNo') }
    });
    if (!proceed) return;

    let newCurrentIndex;

    if (powerIndex === 0) {
      newCurrentIndex = 0;
    } else if (powerIndex <= powerAlbum.length - 1) {
      newCurrentIndex = powerIndex - 1;
    }

    let updatedContainer = foundry.utils.duplicate(this.item.system.powers);
    updatedContainer.splice(powerIndex, 1);

    await this.item.update({
      'system.powers': updatedContainer,
      'system.powers_current_index': newCurrentIndex
    });
    this.render();
  }

  static async _onExtractPower(event, target) {
    if (!game.user.isGM) return;

    const powerAlbum = this.item.system.powers;

    const powerIndex = parseInt(target.dataset.index, 10);
    if (powerIndex < 0 || !powerAlbum.length || powerIndex >= powerAlbum.length) {
      return;
    }
    const newPowerData = powerToItemData(powerAlbum[powerIndex]);
    const { name } = newPowerData;

    await SdmItem.create(newPowerData);
    ui.notifications.info(
      $fmt('SDM.PowerExtractionComplete', { power: name, power_album: this.item.name })
    );
  }

  /**
   * Determines effect parent to pass to helper
   *
   * @this SdmItemSheet
   * @param {PointerEvent} event   The originating click event
   * @param {HTMLElement} target   The capturing HTML element which defined a [data-action]
   * @private
   */
  static async _toggleEffect(event, target) {
    const effect = this._getEffect(target);
    await effect.update({ disabled: !effect.disabled });
  }

  /**
   * Determines effect parent to pass to helper
   *
   * @this SdmItemSheet
   * @param {PointerEvent} event   The originating click event
   * @param {HTMLElement} target   The capturing HTML element which defined a [data-action]
   * @private
   */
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

  static async _toggleReadied() {
    await this.item.toggleReadied();
  }

  /** Set the integrity directly (''/notched/broken). Broken items are unequipped. */
  static async _setItemStatus(event, target) {
    const value = target.dataset.value ?? '';
    const before = this.item.system.status;
    if (before === value) return;
    const update = { 'system.status': value };
    if (value === ItemStatusType.BROKEN) update['system.readied'] = false;
    await this.item.update(update);
    announce('itemWear', {
      item: this.item,
      actor: this.item.actor ?? null,
      wear:
        value === ItemStatusType.BROKEN
          ? 'break'
          : value === ItemStatusType.NOTCHED
            ? before === ItemStatusType.BROKEN
              ? 'repair'
              : 'notch'
            : 'repair'
    });
  }

  /** Set the resources directly (''/running_low/run_out). */
  static async _setItemResources(event, target) {
    await this.item.toggleItemResources(target.dataset.value ?? '');
  }

  static async _toggleIsHallmark() {
    await this.item.toggleIsHallmark();
  }

  static async _toggleItemStatus(event) {
    await this.item.toggleItemStatus(event);
  }

  /** Colonist: take a creature out of the hexad. */
  static async _onRemoveHexadMember(event, target) {
    const uuid = target.closest('[data-uuid]')?.dataset.uuid;
    const hexad = this.item.getFlag('sdm', 'hexad') ?? [];
    await this.item.setFlag('sdm', 'hexad', hexad.filter(u => u !== uuid));
  }

  static async _onOpenHexadMember(event, target) {
    const actor = await fromUuid(target.closest('[data-uuid]')?.dataset.uuid ?? '');
    actor?.sheet?.render(true);
  }

  /** Colonist: a night in the colonist's vicinity gives each hexad member temporary life equal to the colonist's level. */
  static async _onNightWithHexad() {
    const owner = this.item.actor;
    const level = Number(owner?.system?.level) || 0;
    if (!owner || level <= 0) return;
    const members = (this.item.getFlag('sdm', 'hexad') ?? []).map(uuid => fromUuidSync(uuid)).filter(Boolean);
    if (!members.length) return;
    for (const actor of members) await giveTemporaryLife(actor, level, { name: this.item.name, img: this.item.img });
    await ChatMessage.create({
      speaker: ChatMessage.getSpeaker({ actor: owner }),
      content: `<p>${foundry.utils.escapeHTML($fmt('SDM.Hexad.NightDone', { name: owner.name, amount: level, members: members.map(a => a.name).join(', ') }))}</p>`
    });
  }

  /** Leaving the Features tab locks it again. */
  changeTab(tab, group, options) {
    super.changeTab(tab, group, options);
    if (tab !== 'features' && this._featuresEditing) {
      this._featuresEditing = false;
      this.render({ parts: ['features'] });
    }
  }

  /** Features tab: lock / unlock the checkboxes. */
  static _onToggleFeaturesEdit() {
    this._featuresEditing = !this._featuresEditing;
    this.render({ parts: ['features'] });
  }

  static async _onSendToChat(event, target) {
    const actor = this.item.parent ? this.item.parent : null;
    await this.item.sendToChat({ actor, collapsed: false });
  }

  static async _onRequestAnimation() {
    requestAnimation(this.item);
  }

  /** Copy "@items.<identifier>" for use in active effect values. */
  static async _onCopyItemReference(event) {
    event.preventDefault();
    const reference = getItemReference(this.item)?.reference;
    if (!reference) return;
    await game.clipboard.copyPlainText(reference);
    ui.notifications.info($fmt('SDM.Effect.ItemReferenceCopied', { reference }));
  }

  /** The owner's progress history, only this hallmark's entries. */
  static async _onShowProgressLog(event) {
    event.preventDefault();
    if (!this.item.parent) return;
    await openProgressLog(this.item.parent, { subject: `hallmark:${this.item.id}` });
  }

  static async _onChooseHallmarkUpgrade() {
    await openHallmarkUpgradeDialog(this.item);
  }

  static async _onAnimateItem() {
    await animateItem(this.item, { app: this });
  }

  static async _onDeanimateItem() {
    await deanimateItem(this.item);
  }

  static async _onFillAnimationFromTable() {
    if (!this.item.isOwner) return;
    await fillAttributesFromTable(this.item);
  }

  static async _onSpawnNPC(event, target) {
    // let's allow to spawn from table or directly from all attributes
    const item = this.item;
    const itemLevel = Math.max(item.system.hallmark.level, item.system.attributes.level);

    const npcData = await createNPCByLevel({
      name: item.name,
      lvl: itemLevel,
      tableName: 'generic-synthesized-creature',
      image: item.img,
      ownership: item.ownership,
      linked: true,
      biography: `<p>NPC Spawned from: @UUID[${item.uuid}]{${item.name}}</p>`
    });

    // const virtualActor = new SdmActor({
    //   type: 'npc',
    //   name: item.name,
    //   img: item.img,
    //   system: { ...attributes }
    // }).toObject();
  }

  /** Helper Functions */

  /**
   * Fetches the row with the data for the rendered embedded document
   *
   * @param {HTMLElement} target  The element with the action
   * @returns {HTMLLIElement} The document's row
   */
  _getEffect(target) {
    const li = target.closest('.effect');
    return this.item.effects.get(li?.dataset?.effectId);
  }

  /**
   *
   * DragDrop
   *
   */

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
    const li = event.currentTarget;
    if ('link' in event.target.dataset) return;

    let dragData = null;

    // A power of the album: dragged out (it becomes a power item) or to another place in the list
    if (li.dataset.powerIndex !== undefined) {
      const index = parseInt(li.dataset.powerIndex, 10);
      const power = this.item.system.powers?.[index];
      if (power) {
        dragData = {
          type: 'Item',
          data: powerToItemData(power),
          sdmAlbum: { uuid: this.item.uuid, index }
        };
      }
    }

    // Active Effect
    if (li.dataset.effectId) {
      const effect = this.item.effects.get(li.dataset.effectId);
      dragData = effect.toDragData();
    }

    if (!dragData) return;

    // Set data transfer
    event.dataTransfer.setData('text/plain', JSON.stringify(dragData));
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
    const data = TextEditor.getDragEventData(event);
    const item = this.item;
    this.element?.querySelector('.sdm-album')?.classList.remove('is-dragover');

    // A power of this album dropped on its own list: reorder (anywhere else on the sheet: nothing)
    if (data?.sdmAlbum?.uuid === item.uuid) {
      const entry = event.target.closest?.('[data-power-index]');
      if (entry) await this._movePower(data.sdmAlbum.index, parseInt(entry.dataset.powerIndex, 10));
      return;
    }
    const allowed = Hooks.call('dropItemSheetData', item, this, data);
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

  /* -------------------------------------------- */

  /**
   * Handle the dropping of ActiveEffect data onto an Actor Sheet
   * @param {DragEvent} event                  The concluding DragEvent which contains drop data
   * @param {object} data                      The data transfer extracted from the event
   * @returns {Promise<ActiveEffect|boolean>}  The created ActiveEffect object
   *                                           or false if it couldn't be created.
   * @protected
   */
  async _onDropActiveEffect(event, data) {
    const aeCls = getDocumentClass('ActiveEffect');
    const effect = await aeCls.fromDropData(data);
    if (!this.item.isOwner || !effect) return false;

    if (this.item.uuid === effect.parent?.uuid) return this._onEffectSort(event, effect);
    return aeCls.create(effect, { parent: this.item });
  }

  /**
   * Sorts an Active Effect based on its surrounding attributes
   *
   * @param {DragEvent} event
   * @param {ActiveEffect} effect
   */
  _onEffectSort(event, effect) {
    const effects = this.item.effects;
    const dropTarget = event.target.closest('[data-effect-id]');
    if (!dropTarget) return;
    const target = effects.get(dropTarget.dataset.effectId);

    // Don't sort on yourself
    if (effect.id === target.id) return;

    // Identify sibling items based on adjacent HTML elements
    const siblings = [];
    for (let el of dropTarget.parentElement.children) {
      const siblingId = el.dataset.effectId;
      if (siblingId && siblingId !== effect.id) siblings.push(effects.get(el.dataset.effectId));
    }

    // Perform the sort
    const sortUpdates = performIntegerSort(effect, {
      target,
      siblings
    });
    const updateData = sortUpdates.map(u => {
      const update = u.update;
      update._id = u.target._id;
      return update;
    });

    // Perform the update
    return this.item.updateEmbeddedDocuments('ActiveEffect', updateData);
  }

  /**
   * Opens the Actor sheet of the Actor linked to this Pet item.
   *
   * @this SdmItemSheet
   * @param {PointerEvent} event
   * @param {HTMLElement} target
   * @protected
   */
  static async _onOpenPetActor(event, target) {
    const petUuid = this.item.system.pet;
    if (!petUuid) return;

    const actor = await fromUuid(petUuid);
    if (!actor) {
      ui.notifications.warn($l10n('SDM.WarningPetActorMissing'));
      return;
    }
    actor.sheet.render(true);
  }

  /* -------------------------------------------- */

  /**
   * Handle dropping of an Actor data onto another Actor sheet
   * @param {DragEvent} event            The concluding DragEvent which contains drop data
   * @param {object} data                The data transfer extracted from the event
   * @returns {Promise<object|boolean>}  A data object which describes the result of the drop,
   *                                     or false if the drop was not permitted.
   * @protected
   */
  async _onDropActor(event, data) {
    if (!this.item.isOwner) return false;
    // Colonist: a creature dropped on the trait joins the hexad (up to five, not the colonist)
    if (getItemIdentifier(this.item) === 'colonist' && this.item.actor) {
      const actor = await fromUuid(data.uuid);
      if (actor?.documentName !== 'Actor' || actor === this.item.actor) return false;
      const hexad = this.item.getFlag('sdm', 'hexad') ?? [];
      if (hexad.includes(actor.uuid)) return false;
      if (hexad.length >= HEXAD_MAX) {
        ui.notifications.warn($fmt('SDM.Hexad.Full', { max: HEXAD_MAX }));
        return false;
      }
      return this.item.setFlag('sdm', 'hexad', [...hexad, actor.uuid]);
    }
    // Animated items: the Referee drops the NPC the item turns into
    if (isAnimatable(this.item)) {
      const actor = await fromUuid(data.uuid);
      if (actor?.type === ActorType.NPC) return linkNpcToItem(this.item, actor);
    }
    if (this.item.system.type !== GearType.PET) return false;

    if (this.item.system.pet) {
      ui.notifications.warn($fmt('SDM.WarningPetAlreadyLinked', { pet: this.item.name }));
      return false;
    }

    const droppedActor = await fromUuid(data.uuid);
    if (droppedActor?.documentName !== 'Actor') return false;

    // A compendium pet item (delivered ready to use) points at a compendium actor: nothing is
    // imported now, each copy imports its own pet when it joins an actor. It keeps its own name and
    // description; the actor's image replaces only the default pet icon.
    if (this.item.pack) {
      if (!droppedActor.pack) {
        ui.notifications.warn($l10n('SDM.Pet.CompendiumNeedsCompendiumActor'));
        return false;
      }
      await this.item.update({
        'system.pet': droppedActor.uuid,
        ...(this.item.img === DEFAULT_PET_ICON && { img: droppedActor.img })
      });
      return;
    }

    if (!this.item?.parent || this.item?.parent?.id === droppedActor.id) return false;
    // A compendium actor dropped on an item of an actor: linked now, imported by the Referee
    // (petLinks.mjs) into the "Pets" folder right after

    const { name: petName, img: petImg, system: petData } = droppedActor;
    const { biography: petBiography } = petData;
    const originalDescription = this.item.system.description ?? '';

    const description = `${originalDescription}${petBiography ?? ''}`;

    await this.item.update({
      name: petName,
      img: petImg,
      'system.pet': droppedActor.uuid,
      'system.description': description,
      'flags.sdm.originalDescription': originalDescription
    });
    // A character's pet is on its side
    if (this.item.parent?.type === ActorType.CHARACTER && !droppedActor.pack) await makeNpcFriendly(droppedActor);
  }

  /**
   * Unlinks the Actor currently linked to a Pet item, restoring the item
   * to a plain, unnamed Gear with the default pet artwork and reverting
   * the description to its pre-drop state.
   *
   * @this SdmItemSheet
   * @param {PointerEvent} event
   * @param {HTMLElement} target
   * @protected
   */
  static async _onUnlinkActor(event, target) {
    const petUuid = this.item.system.pet;
    if (!petUuid) return;

    const proceed = await DialogV2.confirm({
      content: `<b>${$fmt('SDM.UnlinkPetConfirmation', { pet: this.item.name })}</b>`,
      modal: true,
      rejectClose: false,
      yes: { label: $l10n('SDM.ButtonYes') },
      no: { label: $l10n('SDM.ButtonNo') }
    });
    if (!proceed) return;

    const originalDescription = this.item.getFlag('sdm', 'originalDescription');
    const originalItem = this.item.type;
    await this.item.update({
      name: $l10n(`TYPES.Item.${originalItem}`),
      img: DEFAULT_PET_ICON,
      'system.pet': '',
      // Only touch the description if we actually stashed an original
      ...(originalDescription !== undefined && {
        'system.description': originalDescription
      }),
      'flags.sdm.originalDescription': new foundry.data.operators.ForcedDeletion()
    });

    this.render();
  }

  /* -------------------------------------------- */

  /**
   * Handle dropping of an item reference or item data onto an Actor Sheet
   * @param {DragEvent} event            The concluding DragEvent which contains drop data
   * @param {object} data                The data transfer extracted from the event
   * @returns {Promise<Item[]|boolean>}  The created or updated Item instances,
   *                                     or false if the drop was not permitted.
   * @protected
   */
  async _onDropItem(event, data) {
    if (!this.item.isOwner) return false;
    // Dragged power data without a document (a caught power, a power dragged out of an album)
    const droppedItem =
      !data?.uuid && data?.data ? new Item.implementation(data.data) : await Item.implementation.fromDropData(data);

    // A power dropped on gear with an album (power album or album feature) joins its powers
    if (!hasPowerAlbum(this.item) || droppedItem?.system?.type !== GearType.POWER) {
      return false;
    }

    // All of the power (damage type, area, light…), with the item's name, image and description
    const power = droppedItem.system.power?.toObject?.() ?? foundry.utils.deepClone(droppedItem.system.power ?? {});
    const { description } = droppedItem.system;
    const { img, name } = droppedItem;

    await SdmItemSheet._onCreatePower.call(this, null, null, {
      ...power,
      img,
      name,
      // A power caught from the chat is single use
      single_use: !!power.single_use || !!data.sdmCaught,
      description
    });
  }

  /* -------------------------------------------- */

  /**
   * Handle dropping of a Folder on an Actor Sheet.
   * The core sheet currently supports dropping a Folder of Items to create all items as owned items.
   * @param {DragEvent} event     The concluding DragEvent which contains drop data
   * @param {object} data         The data transfer extracted from the event
   * @returns {Promise<Item[]>}
   * @protected
   */
  async _onDropFolder(event, data) {
    if (!this.item.isOwner) return [];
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
        dragover: this._onDragOver.bind(this),
        drop: this._onDrop.bind(this)
      };
      return new DragDrop(d);
    });
  }

  /**
   * Submit a document update based on the processed form data.
   * @param {SubmitEvent} event                   The originating form submission event
   * @param {HTMLFormElement} form                The form element that was submitted
   * @param {object} submitData                   Processed and validated form data to be used
   *                                              for a document update
   * @returns {Promise<void>}
   * @protected
   * @override
   */
  /** Ride stats card: fill the stats from the ride's table at its level now. */
  static async _onRefillRideStats(event) {
    event.preventDefault();
    await refillRideStats(this.item);
  }

  async _processSubmitData(event, form, submitData) {
    const overrides = foundry.utils.flattenObject(this.item.overrides);
    for (let k of Object.keys(overrides)) delete submitData[k];
    await this.document.update(submitData);
  }

  /**
   * Disables inputs subject to active effects
   */
  #disableOverrides() {
    const flatOverrides = foundry.utils.flattenObject(this.item.overrides);
    for (const override of Object.keys(flatOverrides)) {
      const input = this.element.querySelector(`[name="${override}"]`);
      if (input) {
        input.disabled = true;
      }
    }
  }
}
