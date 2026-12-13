import { SizeUnit } from './helpers/constants.mjs';
import { $l10n, formatNumber, toPascalCase } from './helpers/globalUtils.mjs';
import { convertToSacks, getRowRolls, getWealthFromItems, hasPowerAlbum, isUnarmedDamageItem, itemMods, modTooltip } from './helpers/itemUtils.mjs';
import { getHallmarkUpgradeSummary } from './app/level-upgrades.mjs';
import { isLightSource, isLit, lightBlockedReason } from './helpers/lights.mjs';
import { featureEnabled } from './helpers/features.mjs';
import { describeUse, showsUse } from './app/use-item.mjs';
import { isAnimatable, isAnimationBlocked } from './helpers/animatedItems.mjs';
import { auraSourceName, isAura } from './helpers/auras.mjs';
import { actionEffectIds, effectTransferMark } from './helpers/effects.mjs';
import { isWeaponForm } from './helpers/bonds.mjs';
import { damageTypeIconHtml } from './helpers/damage.mjs';
import { canHoldTwoHanded, twoHandedGrip } from './helpers/hands.mjs';

export function registerHandlebarsHelpers() {
  const $$ = (name, fn) => Handlebars.registerHelper(name, fn);

  $$('$$', function (path) {
    return 'systems/sdm/templates/' + path + '.hbs';
  });

  // Gear holding a list of powers (power album or album feature)
  $$('sdmHasAlbum', function (item) {
    return hasPowerAlbum(item);
  });

  // The weapon character's form (its upgrades are chosen in the character's level-up)
  $$('sdmIsWeaponForm', item => isWeaponForm(item));

  // Unarmed Damage: always readied, never transferred
  $$('sdmIsUnarmed', item => isUnarmedDamageItem(item));

  // A versatile weapon readied: its row shows the grip icon, lit while it is held with both hands
  $$('sdmCanHoldTwoHanded', item => canHoldTwoHanded(item));
  $$('sdmTwoHandedGrip', item => twoHandedGrip(item));

  // Gear that lights its bearer's token (light category or glowing feature)
  $$('sdmIsLight', item => isLightSource(item));
  // A damage type's icon, for the field that chooses it ('' when the field is empty)
  $$('sdmDamageTypeIcon', type => damageTypeIconHtml(type));
  // Optional systems the GM can turn off: {{#if (sdmFeature 'counters')}}
  $$('sdmFeature', name => featureEnabled(name));
  // Counters: reset each round / turn of a combat
  $$('sdmCounterResetChoices', () => ({
    '': 'SDM.Counter.ResetEachNone',
    round: 'SDM.Counter.ResetEachRound',
    turn: 'SDM.Counter.ResetEachTurn',
    rest: 'SDM.Counter.ResetEachRest',
    day: 'SDM.Counter.ResetEachDay',
    session: 'SDM.Counter.ResetEachSession'
  }));
  // Counters with a cooldown: counted in rounds or the owner's turns, from each use or from running out
  $$('sdmCooldownUnits', () => ({ round: 'SDM.Counter.CooldownUnit.round', turn: 'SDM.Counter.CooldownUnit.turn' }));
  $$('sdmCooldownFrom', () => ({ use: 'SDM.Counter.CooldownFrom.use', empty: 'SDM.Counter.CooldownFrom.empty' }));
  // A replenisher's kind: what it can recharge ('' none)
  $$('sdmReplenishChoices', () => ({
    '': 'SDM.Use.Replenishes.none',
    any: 'SDM.Use.Replenishes.any',
    small: 'SDM.Use.Replenishes.small',
    weapon: 'SDM.Use.Replenishes.weapon',
    machine: 'SDM.Use.Replenishes.machine',
    light: 'SDM.Use.Replenishes.light'
  }));
  $$('sdmOntoChoices', () => ({
    '': 'SDM.Use.Replenishes.none',
    any: 'SDM.Use.Replenishes.any',
    weapon: 'SDM.Use.Replenishes.weapon',
    armor: 'SDM.OnItem.Armor',
    machine: 'SDM.Use.Replenishes.machine',
    small: 'SDM.Use.Replenishes.small'
  }));
  $$('sdmIsLit', item => isLit(item));
  $$('sdmOnceAbilityChoices', () => ({
    '': 'SDM.Trigger.WearNone',
    secondChance: 'SDM.Once.secondChance',
    fakeOut: 'SDM.Once.fakeOut',
    recast: 'SDM.Once.recast'
  }));
  // A single-use power, or an album holding one
  $$(
    'sdmSingleUse',
    item => !!item?.system?.power?.single_use || (item?.system?.powers ?? []).some(power => power?.single_use)
  );
  // Can be lit now (a light source not lit, not blocked): the row shows the unlit flame to click
  // Can be animated now (the animated feature, not animated, nothing blocking it): the row's faded ghost
  $$('sdmCanAnimate', item => isAnimatable(item) && !item.system?.animation?.active && !isAnimationBlocked(item));
  $$('sdmCanLight', item => isLightSource(item) && !isLit(item) && !lightBlockedReason(item));
  // Auras: an aura effect, and the source of a copy an aura gave ("Aura from Bob")
  $$('sdmIsAura', effect => isAura(effect));
  $$('sdmAuraSource', effect => auraSourceName(effect));
  // Item mods: the mark in effect lists (its hover text), the mods on an item, and the name of the
  // mod in a slot of the installed-mods track (its number when the slot is empty)
  $$('sdmIsMod', effect => !!effect?.system?.isItemMod);
  $$('sdmModTooltip', effect => modTooltip(effect));
  // The effect's reach: it follows its item to the actor (transfer) or stays on the item itself
  $$('sdmTransferMark', effect => effectTransferMark(effect));
  // The effects a trigger's action copies (ids; an older single field or a comma-joined value reads too)
  $$('sdmEffectIds', action => actionEffectIds(action));
  $$('sdmItemMods', item => itemMods(item));
  $$('sdmModAt', (item, index) => itemMods(item).filter(mod => !mod.upgrade)[Number(index) - 1]?.name ?? index);
  // Use icon tooltip: what using a consumable does and what it spends
  $$('sdmUseTooltip', item => describeUse(item));
  $$('sdmShowsUse', item => showsUse(item));

  const rowRolls = (item, actorType, editable) => getRowRolls(item, actorType, editable);
  $$('sdmRowImage', (item, actorType, editable) => rowRolls(item, actorType, editable).image);
  $$('sdmRowIcons', (item, actorType, editable) => rowRolls(item, actorType, editable).icons);

  // Inventory tooltip of a hallmark: "Hallmark: +2 damage per die, Glowing, Lich-bane"
  $$('sdmHallmarkTooltip', function (item) {
    const upgrades = getHallmarkUpgradeSummary(item).map(upgrade => upgrade.label);
    const label = $l10n('SDM.HallmarkItem');
    return upgrades.length ? `${label}: ${upgrades.join(', ')}` : label;
  });

  // Display-only number with the locale's thousands separators (1.500 / 1,500)
  $$('localeNumber', function (value) {
    return formatNumber(value);
  });

  $$('sdmSpeed', function (value) {
    return CONFIG.SDM.formatSpeed(value);
  });

  $$('sdmSpeedChoices', function (value) {
    return CONFIG.SDM.getSpeedChoices(value);
  });

  $$('toLowerCase', function (str) {
    return str.toLowerCase();
  });

  $$('toUpperCase', function (str) {
    return str.toUpperCase();
  });

  $$('toPascalCase', function (str) {
    return toPascalCase(str);
  });

  // some one to an index
  $$('addOne', function (index) {
    return index + 1;
  });

  $$('wasHeroUsed', function (index, options) {
    const context = options.data.root;
    return context.usedHeroIndexes.includes(index) ? '' : 'discarded';
  });

  $$('contains', function (array, value, options) {
    if (!array || !array.length || value === undefined || value === null) return false;
    const response = array.includes(parseInt(value, 10));
    return response;
  });

  $$('isCharacter', function (actorType, options) {
    return ['npc', 'character'].includes(actorType);
  });

  const reduceOp = function (args, reducer) {
    args = Array.from(args);
    args.pop(); // => options
    var first = args.shift();
    return args.reduce(reducer, first);
  };

  $$('eq', function () {
    return reduceOp(arguments, (a, b) => a === b);
  });

  $$('ne', function () {
    return reduceOp(arguments, (a, b) => a !== b);
  });

  $$('lt', function () {
    return reduceOp(arguments, (a, b) => a < b);
  });

  $$('gt', function () {
    return reduceOp(arguments, (a, b) => a > b);
  });

  $$('lte', function () {
    return reduceOp(arguments, (a, b) => a <= b);
  });

  $$('gte', function () {
    return reduceOp(arguments, (a, b) => a >= b);
  });

  $$('and', function () {
    return reduceOp(arguments, (a, b) => a && b);
  });

  $$('or', function () {
    return reduceOp(arguments, (a, b) => a || b);
  });

  $$('checkOriginalDie', function (index, options) {
    const context = options.data.root;
    return index === 0 && context.firstDiceExploded;
  });

  $$('slotsTaken', function (container, options) {
    if (!container.length) return container.length;

    const slotsTaken = container.reduce((acc, item) => {
      return acc + (item.system.slots_taken || 1);
    }, 0);
    return slotsTaken;
  });

  $$('dynamicHTML', function (context, options) {
    // Create a safe string from the compiled HTML
    return new Handlebars.SafeString(Handlebars.compile(context)(this));
  });

  $$('multiply', function (A, B) {
    const numberA = parseInt(A, 10);
    const numberB = parseInt(B, 10);
    return numberA * numberB;
  });

  $$('toInt', function (A) {
    return parseInt(A, 10);
  });

  $$('fragment', function (options) {
    return new Handlebars.SafeString(options.fn(this));
  });

  $$('getItemTitle', function (item) {
    return item.getInventoryTitle();
  });

  $$('toSacks', function (slotsInStones, displayUnit = true) {
    const inSacks = convertToSacks(slotsInStones, SizeUnit.STONES);

    if (!displayUnit) return inSacks;

    return `${inSacks} ${$l10n('SDM.UnitSacksAbbr')}`;
  });

  function alphaLabel(i) {
    let s = '';
    i += 1;
    while (i > 0) {
      const r = (i - 1) % 26;
      s = String.fromCharCode(65 + r) + s;
      i = Math.floor((i - 1) / 26);
    }
    return s;
  }

  $$('alphaFromIndex', function (idx, location = 'A') {
    const start = idx * 2;
    if (location === 'A') return alphaLabel(start);
    if (location === 'B') return alphaLabel(start + 1);
    return ''; // fallback se location não for 'A' nem 'B'
  });

  $$('getEstimatedValue', function (items = []) {
    if (!items && !items.length) return 0;
    return getWealthFromItems(items);
  });

  // "N Times" loop for handlebars.
  //  Block is executed N times starting from start.
  //
  // Usage:
  // {{#times_from 1 10}}
  //   <span>{{this}}</span>
  // {{/times_from}}
  $$('times_from', function (start, n, block) {
    let accum = '';
    for (let i = start; i <= n; ++i) {
      accum += block.fn(i);
    }
    return accum;
  });

  $$('multiboxes', function (selected, options) {
    let html = options.fn(this);

    // Fix for single non-array values.
    if (!Array.isArray(selected)) {
      selected = [selected];
    }

    if (typeof selected !== 'undefined') {
      selected.forEach(selected_value => {
        if (selected_value !== false) {
          let escapedValue = RegExp.escape(Handlebars.escapeExpression(selected_value));
          let rgx = new RegExp(' value=\"' + escapedValue + '\"');
          let oldHtml = html;
          html = html.replace(rgx, '$& checked');
          while (oldHtml === html && escapedValue >= 0) {
            escapedValue--;
            rgx = new RegExp(' value=\"' + escapedValue + '\"');
            html = html.replace(rgx, '$& checked');
          }
        }
      });
    }
    return html;
  });

  // A set that isn't there has nothing in it (an effect out of a compendium has no item, a field is null)
  $$('has', function (set, value) {
    if (set == null) return false;
    if (typeof set.has === 'function') return set.has(value);
    return Array.isArray(set) && set.includes(value);
  });

  $$('isDefeated', function(statuses = new Set()) {
    return statuses.has('dead');
  })

  $$('numberedFeature', function (feature) {
    return ['area', 'replenish', 'flare', 'pocket', 'resistant'].includes(feature);
  });

  $$('replace', function (originalString = '', removedString = '', addedString = '') {
    return originalString.replace(removedString, addedString);
  });

  $$('featureDisplay', function (featureKey, parentSystem) {
    let str = $l10n(`SDM.ItemFeature.${featureKey}Abbr`);
    const numberedFeatures = ['area', 'range', 'replenish', 'flare', 'pocket', 'resistant'];
    if (numberedFeatures.includes(featureKey)) {
      const value = parentSystem[featureKey]?.value;
      if (featureKey === 'area') {
        const capitalized = value.charAt(0).toUpperCase() + value.slice(1);
        const replacement = $l10n(`SDM.Area${capitalized}Abbr`);
        str = str.replace('#', replacement);
      } else if (featureKey === 'range') {
        const capitalized = value.charAt(0).toUpperCase() + value.slice(1);
        const replacement = $l10n(`SDM.Range${capitalized}`);
        str = str.replace('#', replacement);
      } else {
        str = str.replace('#', value);
      }
    }
    return str;
  });
}
