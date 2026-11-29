import { ArmorType, PullMode, WardType } from './constants.mjs';
import { capitalizeFirstLetter } from './globalUtils.mjs';

export const SDM = {};

/**
 * The set of Ability Scores used within the system.
 * @type {Object}
 */

SDM.abilities = {
  str: 'SDM.AbilityStr',
  end: 'SDM.AbilityEnd',
  agi: 'SDM.AbilityAgi',
  cha: 'SDM.AbilityCha',
  aur: 'SDM.AbilityAur',
  tho: 'SDM.AbilityTho'
};

SDM.abilitiesKeys = ['str', 'end', 'agi', 'cha', 'aur', 'tho'];

SDM.abilityColors = ['rust', 'pumpkin', 'amber', 'sky', 'azure', 'royal'];

SDM.attackColors = {
  melee: 'lime',
  ranged: 'pine',
  fantascience: 'heart',
  oldtech: 'plum'
};

SDM.resources = {
  hero_dice: 'SDM.FieldHeroDice',
  blood_dice: 'SDM.FieldBloodDice',
  tourist_dice: 'SDM.FieldTouristDice'
};

SDM.resourcesKeys = ['hero_dice', 'blood_dice', 'tourist_dice'];

SDM.abilitySaveIcons = {
  str: 'fa-solid fa-hand-fist',
  end: 'fa-solid fa-heartbeat',
  agi: 'fa-solid fa-person-running',
  cha: 'fa-solid fa-clover',
  aur: 'fa-solid fa-splotch',
  tho: 'fa-solid fa-cloud'
};

SDM.defenseIcons = {
  physical: 'fa-solid fa-shield-halved',
  mental: 'fa-solid fa-brain',
  social: 'fa-solid fa-crown'
};

SDM.abilityAbbreviations = {
  str: 'SDM.AbilityStrAbbr',
  end: 'SDM.AbilityEndAbbr',
  agi: 'SDM.AbilityAgiAbbr',
  cha: 'SDM.AbilityChaAbbr',
  aur: 'SDM.AbilityAurAbbr',
  tho: 'SDM.AbilityThoAbbr'
};

SDM.areaShapes = {
  circle: 'SDM.AreaShape.circle',
  cone: 'SDM.AreaShape.cone',
  line: 'SDM.AreaShape.line',
  square: 'SDM.AreaShape.square',
  ring: 'SDM.AreaShape.ring',
  emanation: 'SDM.AreaShape.emanation'
};

SDM.areaAffects = {
  everyone: 'SDM.AreaAffects.everyone',
  enemies: 'SDM.AreaAffects.enemies',
  allies: 'SDM.AreaAffects.allies'
};

SDM.splashDamage = {
  formula: 'SDM.SplashDamage.formula',
  weapon: 'SDM.SplashDamage.weapon',
  half: 'SDM.SplashDamage.half'
};

SDM.splashShapes = {
  around: 'SDM.SplashShape.around',
  cone: 'SDM.SplashShape.cone',
  behind_line: 'SDM.SplashShape.behind_line',
  behind_cone: 'SDM.SplashShape.behind_cone'
};

SDM.areaResolve = {
  attack: 'SDM.AreaResolve.attack',
  save: 'SDM.AreaResolve.save'
};

SDM.areaLights = {
  none: 'SDM.Light.Preset.none',
  reach: 'SDM.Aura.LightReach',
  torch: 'SDM.Light.Preset.torch',
  lantern: 'SDM.Light.Preset.lantern',
  candle: 'SDM.Light.Preset.candle',
  glow: 'SDM.Light.Preset.glow'
};

SDM.areaRoundDamage = {
  none: 'SDM.AreaRoundDamage.none',
  item: 'SDM.AreaRoundDamage.item',
  formula: 'SDM.AreaRoundDamage.formula'
};

SDM.areaSavePass = {
  avoid: 'SDM.AreaSavePass.avoid',
  half: 'SDM.AreaSavePass.half',
  shorter: 'SDM.AreaSavePass.shorter'
};

SDM.areaValues = {
  single: 'SDM.AreaSingle',
  small: 'SDM.AreaSmall',
  medium: 'SDM.AreaMedium',
  large: 'SDM.AreaLarge'
};

SDM.sizeUnits = {
  sacks: 'SDM.UnitSacks',
  stones: 'SDM.UnitStones',
  soaps: 'SDM.UnitSoaps',
  cash: 'SDM.UnitCash'
};

SDM.fatigue = 'SDM.Actor.Character.FIELDS.fatigue.label';
SDM.versatile = 'SDM.FeatureVersatile';

SDM.abilitiesOrder = {
  en: ['str', 'end', 'agi', 'cha', 'aur', 'tho'],
  //'pt-BR': ['str', 'end', 'agi', 'cha', 'aur', 'tho']
  'pt-BR': ['cha', 'tho', 'str', 'agi', 'aur', 'end']
};

SDM.frequency = {
  day: 'SDM.FrequencyDay',
  week: 'SDM.FrequencyWeek'
};

SDM.itemStatus = {
  notched: 'SDM.ItemStatusNotched',
  broken: 'SDM.ItemStatusBroken'
};

SDM.itemResources = {
  running_low: 'SDM.ItemResourcesRunningLow',
  run_out: 'SDM.ItemResourcesRunOut'
};

SDM.accentColorOptions = {
  aqua: 'SDM.ColorAqua',
  black: 'SDM.ColorBlack',
  blue: 'SDM.ColorBlue',
  brown: 'SDM.ColorBrown',
  crimson: 'SDM.ColorCrimson',
  electricBlue: 'SDM.ColorElectricBlue',
  emerald: 'SDM.ColorEmerald',
  gold: 'SDM.ColorGold',
  green: 'SDM.ColorGreen',
  ice: 'SDM.ColorIce',
  lime: 'SDM.ColorLime',
  mint: 'SDM.ColorMint',
  neonPurple: 'SDM.ColorNeonPurple',
  neonRose: 'SDM.ColorNeonRose',
  neonYellow: 'SDM.ColorNeonYellow',
  olive: 'SDM.ColorOlive',
  orange: 'SDM.ColorOrange',
  pink: 'SDM.ColorPink',
  purple: 'SDM.ColorPurple',
  red: 'SDM.ColorRed',
  roseGold: 'SDM.ColorRoseGold',
  silver: 'SDM.ColorSilver',
  sky: 'SDM.ColorSky',
  tangerine: 'SDM.ColorTangerine',
  teal: 'SDM.ColorTeal',
  ultraviolet: 'SDM.ColorUltraviolet',
  violet: 'SDM.ColorViolet',
  white: 'SDM.ColorWhite',
  yellow: 'SDM.ColorYellow'
};

SDM.diceThemeOptions = {
  'sdm-aqua': 'SDM.ColorAqua',
  'sdm-black': 'SDM.ColorBlack',
  'sdm-blue': 'SDM.ColorBlue',
  'sdm-brown': 'SDM.ColorBrown',
  'sdm-chromatype': 'SDM.DSNChromatypeSame',
  'sdm-cool': 'SDM.DiceTheme.Cool',
  'sdm-crimson': 'SDM.ColorCrimson',
  'sdm-dark': 'SDM.DiceTheme.Dark',
  'sdm-electricBlue': 'SDM.ColorElectricBlue',
  'sdm-emerald': 'SDM.ColorEmerald',
  'sdm-gold': 'SDM.ColorGold',
  'sdm-green': 'SDM.ColorGreen',
  'sdm-hero': 'SDM.HeroDiceDefaultStyle',
  'sdm-ice': 'SDM.ColorIce',
  'sdm-light': 'SDM.DiceTheme.Light',
  'sdm-lime': 'SDM.ColorLime',
  'sdm-luxury': 'SDM.DiceTheme.Luxury',
  'sdm-mint': 'SDM.ColorMint',
  'sdm-neon': 'SDM.DiceTheme.Neon',
  'sdm-neonPurple': 'SDM.ColorNeonPurple',
  'sdm-neonRose': 'SDM.ColorNeonRose',
  'sdm-neonYellow': 'SDM.ColorNeonYellow',
  'sdm-olive': 'SDM.ColorOlive',
  'sdm-oracle': 'SDM.OracleDiceDefaultStyle',
  'sdm-orange': 'SDM.ColorOrange',
  'sdm-pink': 'SDM.ColorPink',
  'sdm-purple': 'SDM.ColorPurple',
  'sdm-rainbowlands': 'SDM.DiceTheme.Rainbowlands',
  'sdm-red': 'SDM.ColorRed',
  'sdm-romantic': 'SDM.DiceTheme.Romantic',
  'sdm-roseGold': 'SDM.ColorRoseGold',
  'sdm-silver': 'SDM.ColorSilver',
  'sdm-sky': 'SDM.ColorSky',
  'sdm-tangerine': 'SDM.ColorTangerine',
  'sdm-teal': 'SDM.ColorTeal',
  'sdm-ultraviolet': 'SDM.ColorUltraviolet',
  'sdm-violet': 'SDM.ColorViolet',
  'sdm-warm': 'SDM.DiceTheme.Warm',
  'sdm-white': 'SDM.ColorWhite',
  'sdm-yellow': 'SDM.ColorYellow'
};

function getOrderedAbilities(language = 'en') {
  let lang = Object.keys(SDM.abilitiesOrder).includes(language) ? language : 'en';
  const reorderedAbilities = {};
  SDM.abilitiesOrder[lang].forEach(abilityKey => {
    reorderedAbilities[abilityKey] = SDM.abilities[abilityKey];
  });
  return reorderedAbilities;
}

SDM.getOrderedAbilities = getOrderedAbilities;

SDM.pullModes = Object.values(PullMode).reduce((acc, pullMode) => {
  acc[pullMode] = `SDM.PullMode${capitalizeFirstLetter(pullMode)}`;
  return acc;
}, {});

const abilitiesLabel = 'SDM.Ability';

SDM.abilitiesLabel = abilitiesLabel;
SDM.modifierLabel = 'SDM.RollModifier';
SDM.rollTypeLabel = 'SDM.RollMode';

SDM.rollMode = {
  disadvantage: 'SDM.RollDisadvantage',
  normal: 'SDM.RollNormal',
  advantage: 'SDM.RollAdvantage'
};

SDM.attackTarget = {
  physical: 'SDM.AttackPhysical',
  mental: 'SDM.AttackMental',
  social: 'SDM.AttackSocial'
};

SDM.rollSource = {
  ability: abilitiesLabel,
  skill: 'SDM.Actor.Character.FIELDS.skills.label',
  gear: 'TYPES.Item.gear',
  weapon: 'TYPES.Item.weapon',
  attack: 'Attack'
};

SDM.damageMultiplier = {
  '*2': 'x2',
  '*4': 'x4',
  '*8': 'x8',
  '*16': 'x16',
  '*32': 'x32'
};

SDM.getDamageMultiplier = function generateDamageMultiplier(base = 2, ranks = 5) {
  const sequence = [];
  const multiplierObject = {};

  // Gerar sequência de multiplicadores
  for (let i = 0; i < ranks; i++) {
    const value = base * Math.pow(2, i); // base * 2^i
    sequence.push(value);
    multiplierObject[`*${value}`] = `x${value}`;
  }

  return multiplierObject;
};

SDM.speedOptions = {
  'SDM.SpeedVeryVerySlow': -3,
  'SDM.SpeedVerySlow': -2,
  'SDM.SpeedSlow': -1,
  'SDM.SpeedStandard': 0,
  'SDM.SpeedFast': 1,
  'SDM.SpeedVeryFast': 2
};

SDM.reverseSpeedValues = {
  '-3': 'SDM.SpeedVeryVerySlow',
  '-2': 'SDM.SpeedVerySlow',
  '-1': 'SDM.SpeedSlow',
  0: 'SDM.SpeedStandard',
  1: 'SDM.SpeedFast',
  2: 'SDM.SpeedVeryFast'
};

function getSpeedFromValue(speedValue = 0) {
  const constrained = Math.clamp(speedValue, -3, 2);
  return SDM.reverseSpeedValues[`${constrained}`];
}

/**
 * Speed is not capped: values beyond -3..2 keep their real number and borrow the
 * nearest description, e.g. 4 → "Very Fast (+4)", -5 → "Very Very Slow (-5)".
 */
function formatSpeed(speedValue = 0) {
  const value = Number(speedValue) || 0;
  // some locales embed the number in the label ("Fast (+1)"); strip it and append the real one
  const name = game.i18n.localize(getSpeedFromValue(value)).replace(/\s*\([^)]*\)\s*$/, '');
  return `${name} (${value > 0 ? '+' : ''}${value})`;
}

/**
 * Choices for a speed <select>: the standard -3..2 steps plus the current value when it is
 * outside that range, so out-of-range values (active effects, bonuses) still display correctly.
 * @returns {Array<{value: number, label: string}>}
 */
function getSpeedChoices(currentValue) {
  const values = [-3, -2, -1, 0, 1, 2];
  const current = Number(currentValue);
  if (Number.isInteger(current) && !values.includes(current)) values.push(current);
  return values.sort((a, b) => a - b).map(value => ({ value, label: formatSpeed(value) }));
}

SDM.getSpeedFromValue = getSpeedFromValue;
SDM.formatSpeed = formatSpeed;
SDM.getSpeedChoices = getSpeedChoices;

SDM.characterPropertiesToActiveEffects = [
  'system.abilities.agi.bonus',
  'system.abilities.agi.roll_bonus',
  'system.abilities.agi.roll_mode',
  'system.abilities.agi.save_bonus',
  'system.abilities.aur.bonus',
  'system.abilities.aur.roll_bonus',
  'system.abilities.aur.roll_mode',
  'system.abilities.aur.save_bonus',
  'system.abilities.cha.bonus',
  'system.abilities.cha.roll_bonus',
  'system.abilities.cha.roll_mode',
  'system.abilities.cha.save_bonus',
  'system.abilities.end.bonus',
  'system.abilities.end.roll_bonus',
  'system.abilities.end.roll_mode',
  'system.abilities.end.save_bonus',
  'system.abilities.str.bonus',
  'system.abilities.str.roll_bonus',
  'system.abilities.str.roll_mode',
  'system.abilities.str.save_bonus',
  'system.abilities.tho.bonus',
  'system.abilities.tho.roll_bonus',
  'system.abilities.tho.roll_mode',
  'system.abilities.tho.save_bonus',
  'system.affliction_slots_bonus',
  'system.all_save_bonus',
  'system.armor_bonus',
  'system.armor_stone_defense',
  'system.boat_capacity_bonus',
  'system.unarmed_damage_steps',
  'system.attack_bonus',
  'system.augment_slots_bonus',
  'system.base_damage_multiplier',
  'system.blood_dice.bonus',
  'system.blood_dice.dice_type',
  'system.blood_dice.enabled',
  'system.borrowed_life.enabled',
  'system.borrowed_life.max_limit',
  'system.burden_penalty_bonus',
  'system.burden_slots_bonus',
  'system.capacity',
  'system.corruption.roll_bonus',
  'system.corruption.roll_mode',
  'system.damage_bonus',
  'system.defeat.roll_bonus',
  'system.defeat.roll_mode',
  'system.defense_bonus',
  'system.fantascience.bonus',
  'system.fantascience.roll_mode',
  'system.hero_dice.bonus',
  'system.hero_dice.dice_type',
  'system.initiative_bonus',
  'system.item_slots_bonus',
  'system.life.bonus',
  'system.melee.bonus',
  'system.melee.roll_mode',
  'system.mental_defense_bonus',
  'system.oldtech.bonus',
  'system.oldtech.roll_mode',
  'system.packed_item_slots_bonus',
  'system.pet_slots_bonus',
  'system.power_cost_bonus',
  'system.power_cost',
  'system.power_slots_bonus',
  'system.prestige',
  'system.ranged.bonus',
  'system.ranged.roll_mode',
  'system.reaction_bonus',
  'system.readied_armor_take_no_slots',
  'system.readied_item_slots_bonus',
  'system.size.unit',
  'system.size.value',
  'system.small_item_slots_bonus',
  'system.social_defense_bonus',
  'system.speed',
  'system.temporary_life.enabled',
  'system.temporary_life.max',
  'system.tourist_dice.bonus',
  'system.tourist_dice.dice_type',
  'system.tourist_dice.enabled',
  'system.tourist_dice.max',
  'system.trait_slots_bonus',
  'system.ward_bonus',
  'system.weapon_item_slots_bonus'
];

SDM.itemPropertiesToActiveEffects = [
  'system.area.value',
  'system.armor.type',
  'system.armor.value',
  'system.capacity.max',
  'system.categories',
  'system.charges.max',
  'system.charges.value',
  'system.cost',
  'system.cure_steps.completed',
  'system.cure_steps.required',
  'system.default_ability',
  'system.description',
  'system.features',
  'system.flare.value',
  'system.is_hallmark',
  'system.is_supply',
  'system.max_powers',
  'system.packed_remaining_items',
  'system.pocket.value',
  'system.power.default_ability',
  'system.power.description',
  'system.power.duration',
  'system.power.img',
  'system.power.is_dangerous',
  'system.power.level',
  'system.power.name',
  'system.power.overcharge_roll_formula',
  'system.power.overcharge',
  'system.power.range',
  'system.power.roll_formula',
  'system.power.target',
  'system.powers_current_index',
  'system.quantity',
  'system.range.value',
  'system.replenish.value',
  'system.resistant.value',
  'system.resources',
  'system.size.unit',
  'system.size.value',
  'system.slots_override',
  'system.starting_kit',
  'system.status',
  'system.supply_type',
  'system.ward.type',
  'system.ward.value',
  'system.weapon.damage.base',
  'system.weapon.damage.bonus',
  'system.weapon.damage.versatile',
  'system.weapon.range'
];

SDM.itemType = {
  gear: 'TYPES.Item.gear',
  trait: 'TYPES.Item.trait',
  burden: 'TYPES.Item.burden'
};

SDM.gearType = {
  affliction: 'TYPES.Item.affliction',
  armor: 'TYPES.Item.armor',
  augment: 'TYPES.Item.augment',
  container: 'TYPES.Item.container',
  corruption: 'TYPES.Item.corruption',
  pet: 'TYPES.Item.pet',
  power_album: 'TYPES.Item.power_album',
  power: 'TYPES.Item.power',
  ward: 'TYPES.Item.ward',
  weapon: 'TYPES.Item.weapon'
};

SDM.itemModType = {
  armor_ward: 'SDM.ItemMod.ArmorWard',
  augment: 'SDM.ItemMod.Augment',
  container: 'SDM.ItemMod.Container',
  gear: 'SDM.ItemMod.Gear',
  power_album: 'SDM.ItemMod.PowerAlbum',
  // Mounts and vehicles (the book's Mods & Upgrades for rides)
  ride: 'SDM.ItemMod.Ride',
  weapon: 'SDM.ItemMod.Weapon'
};

SDM.traitType = {
  affliction: 'TYPES.Item.affliction',
  augment: 'TYPES.Item.augment',
  corruption: 'TYPES.Item.corruption',
  pet: 'TYPES.Item.pet',
  power: 'TYPES.Item.power',
  skill: 'TYPES.Item.skill'
};

SDM.burdenType = {
  affliction: 'TYPES.Item.affliction',
  power: 'TYPES.Item.power'
};

SDM.rangeType = {
  close: 'SDM.RangeClose',
  short: 'SDM.RangeShort',
  medium: 'SDM.RangeMedium',
  long: 'SDM.RangeLong'
};

// Optional: a damage roll's type (blank: no type, as before). Groups count as every type in them
SDM.damageTypes = {
  blunt: 'SDM.DamageType.blunt',
  slashing: 'SDM.DamageType.slashing',
  piercing: 'SDM.DamageType.piercing',
  fire: 'SDM.DamageType.fire',
  cold: 'SDM.DamageType.cold',
  electric: 'SDM.DamageType.electric',
  acid: 'SDM.DamageType.acid',
  radiant: 'SDM.DamageType.radiant',
  necrotic: 'SDM.DamageType.necrotic',
  psychic: 'SDM.DamageType.psychic'
};

SDM.damageGroups = {
  physical: ['blunt', 'slashing', 'piercing'],
  energy: ['fire', 'cold', 'electric', 'acid']
};

// What a resistance does to a damage roll of that type: the most protective one wins
SDM.resistanceModes = {
  minimum: 'SDM.ResistanceMode.minimum',
  half: 'SDM.ResistanceMode.half',
  double: 'SDM.ResistanceMode.double',
  immune: 'SDM.ResistanceMode.immune'
};

// Items (and powers) that go through some or all of a target's resistances
SDM.damageIgnores = {
  '': 'SDM.DamageIgnores.none',
  resistances: 'SDM.DamageIgnores.resistances',
  immunities: 'SDM.DamageIgnores.immunities',
  both: 'SDM.DamageIgnores.both'
};

SDM.SupplyType = {
  animal: 'SDM.SupplyTypeAnimal',
  human: 'SDM.SupplyTypeHuman',
  machine: 'SDM.SupplyTypeMachine',
  undead: 'SDM.SupplyTypeUndead'
};

SDM.skillMod = {
  1: 'SDM.SkillSkilled',
  2: 'SDM.SkillExpert',
  3: 'SDM.SkillMaster'
};

SDM.extraSkillMod = {
  4: 'SDM.SkillPhylake',
  5: 'SDM.SkillBuilder'
};

SDM.armorType = Object.values(ArmorType).reduce((acc, armorType) => {
  acc[armorType] = `SDM.ArmorType${capitalizeFirstLetter(armorType)}`;
  return acc;
}, {});

SDM.wardType = Object.values(WardType).reduce((acc, wardType) => {
  acc[wardType] = `SDM.WardType${capitalizeFirstLetter(wardType)}`;
  return acc;
}, {});

SDM.months = {
  1: 'SDM.MonthTrucking.1',
  2: 'SDM.MonthTrucking.2',
  3: 'SDM.MonthTrucking.3',
  4: 'SDM.MonthTrucking.4',
  5: 'SDM.MonthTrucking.5',
  6: 'SDM.MonthTrucking.6',
  7: 'SDM.MonthTrucking.7',
  8: 'SDM.MonthTrucking.8',
  9: 'SDM.MonthTrucking.9',
  10: 'SDM.MonthTrucking.10',
  11: 'SDM.MonthTrucking.11',
  12: 'SDM.MonthTrucking.12'
};

SDM.defeatAbilities = {
  end: 'SDM.DefeatAbilityEndurance',
  aur: 'SDM.DefeatAbilityAura'
};

SDM.baseFeatures = [
  { value: 'album', label: 'SDM.ItemFeature.album' },
  { value: 'area', label: 'SDM.ItemFeature.area' },
  { value: 'charges', label: 'SDM.ItemFeature.charges' },
  { value: 'consumable', label: 'SDM.ItemFeature.consumable' },
  { value: 'cool', label: 'SDM.ItemFeature.cool' },
  { value: 'replenish', label: 'SDM.ItemFeature.replenish' },
  { value: 'corpsefed', label: 'SDM.ItemFeature.corpsefed' },
  { value: 'camolion', label: 'SDM.ItemFeature.camolion' },
  { value: 'environmental', label: 'SDM.ItemFeature.environmental' },
  { value: 'flare', label: 'SDM.ItemFeature.flare' },
  { value: 'glowing', label: 'SDM.ItemFeature.glowing' },
  { value: 'hot', label: 'SDM.ItemFeature.hot' },
  { value: 'semi_sentient', label: 'SDM.ItemFeature.semi_sentient' },
  { value: 'resistant', label: 'SDM.ItemFeature.resistant' },
  { value: 'restricted', label: 'SDM.ItemFeature.restricted' },
  { value: 'throwing', label: 'SDM.ItemFeature.throwing' },
  { value: 'implant', label: 'SDM.ItemFeature.implant' },
  { value: 'loud', label: 'SDM.ItemFeature.loud' },
  { value: 'pocket', label: 'SDM.ItemFeature.pocket' },
  { value: 'silent', label: 'SDM.ItemFeature.silent' },
  { value: 'vorpal', label: 'SDM.ItemFeature.vorpal' },
  { value: 'range', label: 'SDM.ItemFeature.range' },
  { value: 'animated', label: 'SDM.ItemFeature.animated' },
  { value: 'shapebound', label: 'SDM.ItemFeature.shapebound' },
];

SDM.wardFeatures = [
  { value: 'antimagic', label: 'SDM.ItemFeature.antimagic' },
  { value: 'armor', label: 'SDM.ItemFeature.armor' },
  { value: 'auto', label: 'SDM.ItemFeature.auto' },
  { value: 'booster', label: 'SDM.ItemFeature.booster' },
  { value: 'cramping', label: 'SDM.ItemFeature.cramping' },
  { value: 'deathlike', label: 'SDM.ItemFeature.deathlike' },
  { value: 'emplaced', label: 'SDM.ItemFeature.emplaced' },
  { value: 'heretical', label: 'SDM.ItemFeature.heretical' },
  { value: 'jade', label: 'SDM.ItemFeature.jade' },
  { value: 'limited_land', label: 'SDM.ItemFeature.limited_land' },
  { value: 'spell_eater', label: 'SDM.ItemFeature.spell_eater' },
  { value: 'scary', label: 'SDM.ItemFeature.scary' },
  { value: 'stealthy', label: 'SDM.ItemFeature.stealthy' },
  { value: 'undreaming', label: 'SDM.ItemFeature.undreaming' },
  { value: 'vessel', label: 'SDM.ItemFeature.vessel' },
  { value: 'watchful', label: 'SDM.ItemFeature.watchful' },
  { value: 'weapon', label: 'SDM.ItemFeature.weapon' }
];

SDM.armorFeatures = [
  { value: 'bulky', label: 'SDM.ItemFeature.bulky' },
  { value: 'large', label: 'SDM.ItemFeature.large' },
  { value: 'bulletproof', label: 'SDM.ItemFeature.bulletproof' },
  { value: 'burn', label: 'SDM.ItemFeature.burn' },
  { value: 'living', label: 'SDM.ItemFeature.living' },
  { value: 'lucent', label: 'SDM.ItemFeature.lucent' },
  { value: 'mirror', label: 'SDM.ItemFeature.mirror' },
  { value: 'oldtech', label: 'SDM.ItemFeature.oldtech' },
  { value: 'powered', label: 'SDM.ItemFeature.powered' },
  { value: 'hands_free', label: 'SDM.ItemFeature.hands_free' },
  { value: 'sunder', label: 'SDM.ItemFeature.sunder' },
  { value: 'interfacing', label: 'SDM.ItemFeature.interfacing' },
  { value: 'spiked', label: 'SDM.ItemFeature.spiked' },
  { value: 'stylish', label: 'SDM.ItemFeature.stylish' },
  { value: 'intravenous', label: 'SDM.ItemFeature.intravenous' },
  { value: 'ward', label: 'SDM.ItemFeature.ward' },
  { value: 'weapon', label: 'SDM.ItemFeature.weapon' }
];

SDM.weaponFeatures = [
  { value: 'armor_piercing', label: 'SDM.ItemFeature.armor_piercing' },
  { value: 'atrophy', label: 'SDM.ItemFeature.atrophy' },
  { value: 'attune', label: 'SDM.ItemFeature.attune' },
  { value: 'backfiring', label: 'SDM.ItemFeature.backfiring' },
  { value: 'blinding', label: 'SDM.ItemFeature.blinding' },
  { value: 'burdening', label: 'SDM.ItemFeature.burdening' },
  { value: 'cavalry', label: 'SDM.ItemFeature.cavalry' },
  { value: 'confusing', label: 'SDM.ItemFeature.confusing' },
  { value: 'burst', label: 'SDM.ItemFeature.burst' },
  { value: 'clumsy', label: 'SDM.ItemFeature.clumsy' },
  { value: 'concealed', label: 'SDM.ItemFeature.concealed' },
  { value: 'corrupting', label: 'SDM.ItemFeature.corrupting' },
  { value: 'deathly', label: 'SDM.ItemFeature.deathly' },
  { value: 'entangling', label: 'SDM.ItemFeature.entangling' },
  { value: 'fantascience', label: 'SDM.ItemFeature.fantascience' },
  { value: 'fearsome', label: 'SDM.ItemFeature.fearsome' },
  { value: 'frag', label: 'SDM.ItemFeature.frag' },
  { value: 'hands_free', label: 'SDM.ItemFeature.hands_free' },
  { value: 'heat', label: 'SDM.ItemFeature.heat' },
  { value: 'intravenous', label: 'SDM.ItemFeature.intravenous' },
  { value: 'mad', label: 'SDM.ItemFeature.mad' },
  { value: 'mercy', label: 'SDM.ItemFeature.mercy' },
  { value: 'necrotic', label: 'SDM.ItemFeature.necrotic' },
  { value: 'oldtech', label: 'SDM.ItemFeature.oldtech' },
  { value: 'petrifying', label: 'SDM.ItemFeature.petrifying' },
  { value: 'psychic', label: 'SDM.ItemFeature.psychic' },
  { value: 'radiant', label: 'SDM.ItemFeature.radiant' },
  { value: 'reach', label: 'SDM.ItemFeature.reach' },
  { value: 'slow', label: 'SDM.ItemFeature.slow' },
  { value: 'slumber', label: 'SDM.ItemFeature.slumber' },
  { value: 'subdual', label: 'SDM.ItemFeature.subdual' },
  { value: 'two_handed', label: 'SDM.ItemFeature.two_handed' },
  { value: 'versatile', label: 'SDM.ItemFeature.versatile' },
  { value: 'vital', label: 'SDM.ItemFeature.vital' }
];

// Mount & vehicle features. `ride_` keys avoid clashing with gear features of the same name.
SDM.transportFeatures = [
  { value: 'all_terrain', label: 'SDM.ItemFeature.all_terrain' },
  { value: 'atom', label: 'SDM.ItemFeature.atom' },
  { value: 'cart', label: 'SDM.ItemFeature.cart' },
  { value: 'coalem', label: 'SDM.ItemFeature.coalem' },
  { value: 'combat', label: 'SDM.ItemFeature.combat' },
  { value: 'dark', label: 'SDM.ItemFeature.dark' },
  { value: 'sled', label: 'SDM.ItemFeature.sled' },
  { value: 'flying', label: 'SDM.ItemFeature.flying' },
  { value: 'fuel', label: 'SDM.ItemFeature.fuel' },
  { value: 'golem', label: 'SDM.ItemFeature.golem' },
  { value: 'grazer', label: 'SDM.ItemFeature.grazer' },
  { value: 'pneumavore', label: 'SDM.ItemFeature.pneumavore' },
  { value: 'ride_semi_sentient', label: 'SDM.ItemFeature.ride_semi_sentient' },
  { value: 'sentient', label: 'SDM.ItemFeature.sentient' },
  { value: 'solar', label: 'SDM.ItemFeature.solar' },
  { value: 'ride_vital', label: 'SDM.ItemFeature.ride_vital' },
  { value: 'undead', label: 'SDM.ItemFeature.undead' },
  { value: 'underwater', label: 'SDM.ItemFeature.underwater' },
  { value: 'void', label: 'SDM.ItemFeature.void' },
  { value: 'water', label: 'SDM.ItemFeature.water' }
];

const allFeatures = [
  ...SDM.baseFeatures,
  ...SDM.wardFeatures,
  ...SDM.armorFeatures,
  ...SDM.weaponFeatures,
  ...SDM.transportFeatures
];

SDM.features = new Set(allFeatures.map(f => f.value));

SDM.paths = [
  'wizard',
  'traveler',
  'fighter',
  'barbarian',
  'bluelander',
  'bourgeois',
  'golem',
  'greenlander',
  'holy_fool',
  'manager',
  'noble',
  'noömagus',
  'orangelander',
  'purplelander',
  'redlander',
  'scion',
  'servant',
  'skeleton',
  'soldier',
  'tourist',
  'trickster',
  'weapon',
  'bearer',
  'yellowlander'
];

SDM.categories = [
  'ability',
  'affliction',
  'animal',
  'appearance',
  'armor',
  'attack',
  'aura',
  'blinding',
  'burden',
  'burn',
  'communication',
  'confusion',
  'corruption',
  'daemon',
  'damage',
  'defeat',
  'defense',
  'desintegrate',
  'disguise',
  'drink',
  'drug',
  'food',
  'ghost',
  'glowing',
  'gravity',
  'healing',
  'illusion',
  'imobilization',
  'invisibility',
  'level',
  'levitation',
  'light',
  'machine',
  'magielectronics',
  'mental',
  'mobility',
  'mod',
  'nightmare',
  'noosphere',
  'personality',
  'pet',
  'petrification',
  'poison',
  'power',
  'protection',
  'recharge',
  'regeneration',
  'relife',
  'religion',
  'repair',
  'resistance',
  'rest',
  'save',
  'security',
  'shapeshift',
  'sleep',
  'social',
  'stealth',
  'stun',
  'summon',
  'surveillance',
  'survival',
  'teleport',
  'time',
  'tracking',
  'travel',
  'undead',
  'vampire',
  'vehicle',
  'vision',
  'vome',
  'wealth'
];
