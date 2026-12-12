import { registerNpcExtraSettings } from './helpers/npcExtras.mjs';
import { registerAuraSettings } from './helpers/auras.mjs';
import { onCurrencyChanged } from './helpers/currency.mjs';
import { LIGHT_PRESETS, putOutAllLights } from './helpers/lights.mjs';
import { registerZoneSettings } from './helpers/zones.mjs';
import { registerMeasureSettings } from './helpers/measure.mjs';
import { registerKeybindingSetting } from './helpers/keybindingSettings.mjs';
import CompendiumBrowser from './app/compendium-browser.mjs';
import { DEFAULT_CASH_ICON, DiceType } from './helpers/constants.mjs';
import { $fmt, $l10n } from './helpers/globalUtils.mjs';
import { handleHeroDice } from './rolls/hero_dice/index.mjs';
import { canSpendOnInitiative, initiativeData, INITIATIVE_HERO_CLASS } from './helpers/initiativeHeroDice.mjs';
import { refreshLifeHiding } from './helpers/lifeVisibility.mjs';
import { toggleBearerSheet } from './helpers/bonds.mjs';
import { refreshPetBadges } from './helpers/petVisuals.mjs';

export const BASE_REACTION_FORMULA = '2d6';
export const BASE_DEFEAT_FORMULA = '2d6';
export const BASE_CORRUPTION_FORMULA = '2d6';
export const BASE_GROUP_CHASE_FORMULA = '1d20x';
export const BASE_RELIFE_FORMULA = '1d20x';
export const CHARACTER_DEFAULT_INITIATIVE = '2d6 + @abilities.agi.current + @initiative_bonus';
export const NPC_DEFAULT_INITIATIVE = '2d6 + @bonus';
export const NPC_DEFAULT_MORALE_FORMULA = '2d6';
export const SAVING_THROW_BASE_FORMULA = '1d20x';
export const DEFAULT_LEVEL_UP_SOUND =
  'systems/sdm/assets/audio/sound_effects/single_church_bell.mp3';
export const DEFAULT_MAX_POWERS = 12;
export const DEFAULT_HARD_LIMIT = 13;
export const DEFAULT_SAVE_VALUE = 13;

export function registerSystemSettings() {
  /* -------------------------------------------- */
  /*  System settings registration                */
  /* -------------------------------------------- */

  /** qol settings */

  // Also set in the Client Settings menu (Control is Cmd on a Mac)
  registerKeybindingSetting('compendiumBrowserKeyBinding', {
    name: 'SDM.CompendiumBrowser.Open',
    hint: 'SDM.CompendiumBrowser.KeyMenuHint',
    default: 'Shift+KeyB'
  });
  game.keybindings.register('sdm', 'openCompendiumBrowser', {
    name: 'SDM.CompendiumBrowser.Open',
    hint: 'SDM.CompendiumBrowser.OpenHint',
    editable: [
      {
        key: 'KeyB',
        modifiers: ['Shift']
      }
    ],
    onDown: () => {
      CompendiumBrowser.open();
    }
  });

  // Opens the bearer's sheet when the character played is a weapon paired with one
  registerKeybindingSetting('bearerKeyBinding', {
    name: 'SDM.Bond.OpenBearer',
    hint: 'SDM.Bond.OpenBearerHint',
    default: 'KeyB'
  });
  game.keybindings.register('sdm', 'openBearerSheet', {
    name: 'SDM.Bond.OpenBearer',
    hint: 'SDM.Bond.OpenBearerHint',
    editable: [
      {
        key: 'KeyB'
      }
    ],
    onDown: () => toggleBearerSheet()
  });

  game.settings.register('sdm', 'chromatype', {
    name: 'SDM.SettingsChromatype',
    hint: 'SDM.SettingsChromatypeHint',
    scope: 'client', // or "world"
    requiresReload: true,
    choices: CONFIG.SDM.accentColorOptions,
    type: String,
    default: 'teal'
  });

  game.settings.register('sdm', 'diceSoNiceChromatype', {
    name: 'SDM.SettingsDiceSoNiceChromatype',
    hint: 'SDM.SettingsDiceSoNiceChromatypeHint',
    scope: 'client', // or "world"
    requiresReload: true,
    choices: {
      same: 'SDM.DSNChromatypeSame',
      ...CONFIG.SDM.accentColorOptions
    },
    type: String,
    default: 'same'
  });

  game.settings.register('sdm', 'hero_dice_style', {
    name: 'SDM.SettingsHeroDiceStyle',
    hint: 'SDM.SettingsHeroDiceStyleHint',
    scope: 'client', // or "world"
    requiresReload: true,
    type: String,
    choices: CONFIG.SDM.diceThemeOptions,
    default: 'sdm-black'
  });

  game.settings.register('sdm', 'blood_dice_style', {
    name: 'SDM.SettingsBloodDiceStyle',
    hint: 'SDM.SettingsBloodDiceStyleHint',
    scope: 'client', // or "world"
    requiresReload: true,
    type: String,
    choices: CONFIG.SDM.diceThemeOptions,
    default: 'sdm-crimson'
  });

  game.settings.register('sdm', 'tourist_dice_style', {
    name: 'SDM.SettingsTouristDiceStyle',
    hint: 'SDM.SettingsTouristDiceStyleHint',
    scope: 'client', // or "world"
    requiresReload: true,
    type: String,
    choices: CONFIG.SDM.diceThemeOptions,
    default: 'sdm-green'
  });

  game.settings.register('sdm', 'oracle_dice_style', {
    name: 'SDM.SettingsOracleDiceStyle',
    hint: 'SDM.SettingsOracleDiceStyleHint',
    scope: 'client', // or "world"
    requiresReload: true,
    type: String,
    choices: CONFIG.SDM.diceThemeOptions,
    default: 'sdm-oracle'
  });

  game.settings.register('sdm', 'initiativeTieBreak', {
    name: 'SDM.SettingsInitiativeTiebreak',
    hint: 'SDM.SettingsInitiativeTiebreakHint',
    scope: 'world',
    restricted: true,
    type: Boolean,
    default: false
  });

  game.settings.register('sdm', 'groupPlayersToFriendlyTokens', {
    name: 'SDM.SettingsGroupPlayersToFriendlyTokens',
    hint: 'SDM.SettingsGroupPlayersToFriendlyTokensHint',
    scope: 'world',
    restricted: true,
    type: Boolean,
    default: true
  });

  game.settings.register('sdm', 'rerollInitiativeEveryRound', {
    name: 'SDM.SettingsRerollInitiativeEveryRound',
    hint: 'SDM.SettingsRerollInitiativeEveryRoundHint',
    scope: 'world',
    restricted: true,
    type: Boolean,
    default: true
  });

  game.settings.register('sdm', 'effectExpiryAction', {
    name: 'SDM.SettingsEffectExpiryAction',
    hint: 'SDM.SettingsEffectExpiryActionHint',
    scope: 'world',
    restricted: true,
    type: String,
    choices: {
      update: 'SDM.SettingsEffectExpiryActionUpdate',
      delete: 'SDM.SettingsEffectExpiryActionDelete'
    },
    default: 'update',
    onChange: value => (CONFIG.ActiveEffect.expiryAction = value)
  });

  game.settings.register('sdm', 'showEffectsPanel', {
    name: 'SDM.SettingsShowEffectsPanel',
    hint: 'SDM.SettingsShowEffectsPanelHint',
    scope: 'client',
    type: Boolean,
    default: true,
    onChange: () => game.sdm.effectsPanel?.render({ force: true })
  });

  // A paw on the tokens of pets (their sheets, title, directory row and HUD always show it)
  game.settings.register('sdm', 'petTokenBadge', {
    name: 'SDM.Pet.TokenBadge',
    hint: 'SDM.Pet.TokenBadgeHint',
    scope: 'client',
    type: Boolean,
    default: true,
    onChange: () => refreshPetBadges()
  });

  // The life bar and number of actors no player owns are hidden from players (set in the Referee's
  // NPC settings tab); the Referee still sees them
  game.settings.register('sdm', 'hideUnownedLife', {
    name: 'SDM.SettingsHideUnownedLife',
    hint: 'SDM.SettingsHideUnownedLifeHint',
    scope: 'world',
    config: false,
    type: Boolean,
    default: false,
    onChange: () => refreshLifeHiding()
  });

  // Attack cards against non-allies leave out the target's defense and the hit/miss margin
  game.settings.register('sdm', 'hideFoeDefense', {
    name: 'SDM.SettingsHideFoeDefense',
    hint: 'SDM.SettingsHideFoeDefenseHint',
    scope: 'world',
    config: false,
    type: Boolean,
    default: false
  });

  // A non-friendly NPC's attack, ability and save cards hide their modifiers from players
  game.settings.register('sdm', 'hideFoeRollModifiers', {
    name: 'SDM.SettingsHideFoeRollModifiers',
    hint: 'SDM.SettingsHideFoeRollModifiersHint',
    scope: 'world',
    config: false,
    type: Boolean,
    default: false
  });

  // The Referee's own screen can follow the same hiding while it is shared with the table
  game.settings.register('sdm', 'tableView', {
    name: 'SDM.SettingsTableView',
    hint: 'SDM.SettingsTableViewHint',
    scope: 'client',
    config: false,
    type: Boolean,
    default: false,
    onChange: () => refreshLifeHiding()
  });
  game.keybindings.register('sdm', 'toggleTableView', {
    name: 'SDM.SettingsTableView',
    hint: 'SDM.SettingsTableViewHint',
    editable: [],
    onDown: async () => {
      if (!game.user.isGM) return true;
      await game.settings.set('sdm', 'tableView', !game.settings.get('sdm', 'tableView'));
      return true;
    }
  });

  game.settings.register('sdm', 'reverseShiftKey', {
    name: 'SDM.SettingsReverseShiftKey',
    hint: 'SDM.SettingsReverseShiftKeyHint',
    scope: 'client',
    type: Boolean,
    default: false
  });

  /** Player Permissions */

  game.settings.register('sdm', 'canPlayerRerollCharacter', {
    name: 'SDM.SettingsCanPlayerRerollCharacter',
    hint: 'SDM.SettingsCanPlayerRerollCharacterHint',
    scope: 'world',
    restricted: true,
    requiresReload: true,
    type: Boolean,
    default: true
  });

  game.settings.register('sdm', 'canPlayerDropPetOnCanvas', {
    name: 'SDM.SettingsCanPlayerDropPetOnCanvas',
    hint: 'SDM.SettingsCanPlayerDropPetOnCanvasHint',
    scope: 'world',
    restricted: true,
    type: Boolean,
    default: true
  });

  game.settings.register('sdm', 'canPlayerDrawAreas', {
    name: 'SDM.SettingsCanPlayerDrawAreas',
    hint: 'SDM.SettingsCanPlayerDrawAreasHint',
    scope: 'world',
    restricted: true,
    type: Boolean,
    default: true,
    // Hide (or show) the buttons now: the WTF tab and the token controls
    onChange: () => {
      globalThis.ui?.wtf?.render();
      if (globalThis.ui?.controls) globalThis.ui.controls.render({ reset: true });
    }
  });

  /** game world settings */

  game.settings.register('sdm', 'currencyName', {
    name: 'SDM.SettingsCurrencyName',
    hint: 'SDM.SettingsCurrencyNameHint',
    scope: 'world', // "world" = GM only, "client" = per user
    restricted: true,
    type: String, // Data type: String, Number, Boolean, etc
    default: 'cash',
    // Money in inventories and Item Piles' currency follow it
    onChange: () => onCurrencyChanged()
  });

  game.settings.register('sdm', 'currencyImage', {
    name: 'SDM.SettingsCurrencyImg',
    hint: 'SDM.SettingsCurrencyImgHint',
    scope: 'world',
    restricted: true,
    type: new foundry.data.fields.FilePathField({
      categories: ['IMAGE'],
      default: DEFAULT_CASH_ICON
    }),
    default: DEFAULT_CASH_ICON,
    // Money in inventories and Item Piles' currency follow it
    onChange: () => onCurrencyChanged()
  });

  game.settings.register('sdm', 'currencyWeight', {
    name: 'SDM.SettingsCurrencyWeight',
    hint: 'SDM.SettingsCurrencyWeightHint',
    scope: 'world',
    restricted: true,
    type: String,
    choices: {
      standard: 'SDM.CurrencyWeigth.Standard',
      weightless: 'SDM.CurrencyWeigth.Weightless',
      single_stone: 'SDM.CurrencyWeigth.SingleStone'
    },
    default: 'standard',
    requiresReload: true
  });

  game.settings.register('sdm', 'shouldPlayLevelUpSoundFx', {
    name: 'SDM.SettingsShouldPlayLevelUpSoundFx',
    hint: 'SDM.SettingsShouldPlayLevelUpSoundFxHint',
    scope: 'client',
    type: Boolean,
    default: false,
    requiresReload: false
  });

  game.settings.register('sdm', 'levelUpSoundFx', {
    name: 'SDM.SettingsLevelUpSoundFx',
    hint: 'SDM.SettingsLevelUpSoundFxHint',
    scope: 'world',
    restricted: true,
    type: new foundry.data.fields.FilePathField({
      categories: ['AUDIO'],
      default: DEFAULT_LEVEL_UP_SOUND
    }),
    default: DEFAULT_LEVEL_UP_SOUND,
    onChange: value => {
      if (!value) {
        game.settings.set('sdm', 'levelUpSoundFx', DEFAULT_LEVEL_UP_SOUND);
      }
    }
  });

  /** sdm rules settings */

  game.settings.register('sdm', 'useHardLimitRule', {
    name: 'SDM.SettingsUseHardLimitRule',
    hint: 'SDM.SettingsUseHardLimitRuleHint',
    scope: 'world',
    restricted: true,
    type: Boolean,
    default: true,
    requiresReload: true
  });

  game.settings.register('sdm', 'defaultHardLimitValue', {
    name: 'SDM.SettingsDefaultHardLimitValue',
    hint: 'SDM.SettingsDefaultHardLimitValueHint',
    scope: 'world',
    restricted: true,
    type: Number,
    default: DEFAULT_HARD_LIMIT,
    onChange: value => {
      if (!value || value <= 0) {
        game.settings.set('sdm', 'defaultHardLimitValue', DEFAULT_HARD_LIMIT);
      }
    },
    requiresReload: true
  });

  game.settings.register('sdm', 'heroDieOnNat20', {
    name: 'SDM.SettingsHeroDieOnNat20',
    hint: 'SDM.SettingsHeroDieOnNat20Hint',
    scope: 'world',
    restricted: true,
    type: String,
    choices: {
      '': 'SDM.HeroDieNat20.Off',
      roller: 'SDM.HeroDieNat20.Roller',
      all: 'SDM.HeroDieNat20.All'
    },
    default: '',
    requiresReload: false
  });

  game.settings.register('sdm', 'luckySevenRule', {
    name: 'SDM.SettingsLuckySevenRule',
    hint: 'SDM.SettingsLuckySevenRuleHint',
    scope: 'world',
    restricted: true,
    type: Boolean,
    default: false,
    requiresReload: false
  });

  game.settings.register('sdm', 'defaultMaxPowers', {
    name: 'SDM.SettingsDefaultMaxPowers',
    hint: 'SDM.SettingsDefaultMaxPowersHint',
    scope: 'world',
    restricted: true,
    type: Number,
    default: DEFAULT_MAX_POWERS,
    onChange: value => {
      if (!value || value <= 0) {
        game.settings.set('sdm', 'defaultMaxPowers', DEFAULT_MAX_POWERS);
      }
    },
    requiresReload: true
  });

  /** rules customization settings */

  game.settings.register('sdm', 'skillModifierStep', {
    name: 'SDM.SettingsSkillModifierStep',
    hint: 'SDM.SettingsSkillModifierStepHint',
    scope: 'world',
    restricted: true,
    type: Number,
    default: 3,
    onChange: value => {
      if (!value || value < 0 || value > 4) {
        game.settings.set('sdm', 'skillModifierStep', 3);
      }
    },
    requiresReload: true
  });

  game.settings.register('sdm', 'extendedSkillRanks', {
    name: 'SDM.SettingsExtendedSkillRanks',
    hint: 'SDM.SettingsExtendedSkillRanksHint',
    scope: 'world',
    restricted: true,
    type: Boolean,
    default: false,
    requiresReload: true
  });

  game.settings.register('sdm', 'escalatorDie', {
    scope: 'world', // "world" = GM only, "client" = per user
    restricted: true,
    config: false, // Show in configuration view
    type: Number, // Data type: String, Number, Boolean, etc
    default: 0,
    onChange: value => {
      // This will now be called automatically
      updateEscalatorDisplay();
    }
  });

  game.settings.register('sdm', 'initialSettingsConfigured', {
    scope: 'world', // "world" = GM only, "client" = per user
    restricted: true,
    config: false, // Show in configuration view
    type: Boolean, // Data type: String, Number, Boolean, etc
    default: false
  });

  game.settings.register('sdm', 'oracleDice', {
    scope: 'client', // "world" = GM only, "client" = per user
    config: false, // Show in configuration view
    type: String, // Data type: String, Number, Boolean, etc
    default: 'quick-d6',
    choices: ['quick-d6', 'bell-2d6', 'd10-oracle', 'bell-2d10', 'skilled-d20']
  });

  game.settings.register('sdm', 'bonusHeroDicePool', {
    scope: 'world',
    config: false,
    type: Number,
    default: 0,
    onChange: value => {
      updateBonusHeroDiceDisplay();
    }
  });

  game.settings.register('sdm', 'initialMessageSent-v2', {
    scope: 'world', // "world" = GM only, "client" = per user
    config: false, // Show in configuration view
    type: Boolean, // Data type: String, Number, Boolean, etc
    restricted: true,
    default: false
  });

  game.settings.register('sdm', 'escalatorPosition', {
    scope: 'world',
    config: false,
    type: Object,
    default: { top: '20px', left: '50%' },
    onChange: value => {
      // This will now be called automatically
      updateEscalatorDisplay();
    }
  });

  game.settings.register('sdm', 'defaultSaveValue', {
    name: 'SDM.SettingsDefaultSaveValue',
    hint: 'SDM.SettingsDefaultSaveValueHint',
    scope: 'world', // "world" = GM only, "client" = per user
    restricted: true,
    requiresReload: true,
    type: Number, // Data type: String, Number, Boolean, etc
    default: DEFAULT_SAVE_VALUE
  });

  game.settings.register('sdm', 'baseDefense', {
    name: 'SDM.SettingsBaseDefense',
    hint: 'SDM.SettingsBaseDefenseHint',
    scope: 'world', // "world" = GM only, "client" = per user
    restricted: true,
    requiresReload: true,
    type: Number, // Data type: String, Number, Boolean, etc
    default: 7
  });

  game.settings.register('sdm', 'baseMentalDefense', {
    name: 'SDM.SettingsBaseMentalDefense',
    hint: 'SDM.SettingsBaseMentalDefenseHint',
    scope: 'world', // "world" = GM only, "client" = per user
    restricted: true,
    requiresReload: true,
    type: Number, // Data type: String, Number, Boolean, etc
    default: 7
  });

  game.settings.register('sdm', 'baseSocialDefense', {
    name: 'SDM.SettingsBaseSocialDefense',
    hint: 'SDM.SettingsBaseSocialDefenseHint',
    scope: 'world', // "world" = GM only, "client" = per user
    restricted: true,
    requiresReload: true,
    type: Number, // Data type: String, Number, Boolean, etc
    default: 7
  });

  game.settings.register('sdm', 'baseTraitSlots', {
    name: 'SDM.SettingsBaseTraitSlots',
    hint: 'SDM.SettingsBaseTraitSlotsHint',
    scope: 'world', // "world" = GM only, "client" = per user
    restricted: true,
    requiresReload: true,
    type: Number, // Data type: String, Number, Boolean, etc
    default: 7
  });

  game.settings.register('sdm', 'baseItemSlots', {
    name: 'SDM.SettingsBaseItemSlots',
    hint: 'SDM.SettingsBaseItemSlotsHint',
    scope: 'world', // "world" = GM only, "client" = per user
    restricted: true,
    requiresReload: true,
    type: Number, // Data type: String, Number, Boolean, etc
    default: 7
  });

  game.settings.register('sdm', 'baseBurdenSlots', {
    name: 'SDM.SettingsBaseBurdenSlots',
    hint: 'SDM.SettingsBaseBurdenSlotsHint',
    scope: 'world', // "world" = GM only, "client" = per user
    restricted: true,
    requiresReload: true,
    type: Number, // Data type: String, Number, Boolean, etc
    default: 20
  });

  // Movement and range zones (scales, range check, free attack reminder, ruler); edited in the Zones menu
  registerZoneSettings();

  // Measuring from a token to its targets (hold key); edited in the Client Settings menu
  registerMeasureSettings();

  // Token light presets (torch, lantern, candle, glow) for light items and powers; edited in the Baselines menu
  game.settings.register('sdm', 'lightPresets', {
    name: 'SDM.SettingsLightPresets',
    hint: 'SDM.SettingsLightPresetsHint',
    scope: 'world',
    restricted: true,
    config: false,
    type: Object,
    default: foundry.utils.deepClone(LIGHT_PRESETS)
  });

  game.settings.register('sdm', 'baseMoraleFormula', {
    name: 'SDM.SettingsBaseMoraleFormula',
    hint: 'SDM.SettingsBaseMoraleFormulaHint',
    scope: 'world', // "world" = GM only, "client" = per user
    restricted: true,
    requiresReload: true,
    type: String, // Data type: String, Number, Boolean, etc
    default: NPC_DEFAULT_MORALE_FORMULA
  });

  game.settings.register('sdm', 'baseGroupChaseFormula', {
    name: 'SDM.SettingsBaseGroupChaseFormula',
    hint: 'SDM.SettingsBaseGroupChaseFormulaHint',
    scope: 'world', // "world" = GM only, "client" = per user
    restricted: true,
    requiresReload: true,
    type: String, // Data type: String, Number, Boolean, etc
    default: BASE_GROUP_CHASE_FORMULA
  });

  game.settings.register('sdm', 'baseReactionFormula', {
    name: 'SDM.SettingsBaseReactionFormula',
    hint: 'SDM.SettingsBaseReactionFormulaHint',
    scope: 'world', // "world" = GM only, "client" = per user
    restricted: true,
    requiresReload: true,
    type: String, // Data type: String, Number, Boolean, etc
    default: BASE_REACTION_FORMULA
  });

  game.settings.register('sdm', 'baseCorruptionFormula', {
    name: 'SDM.SettingsBaseCorruptionFormula',
    hint: 'SDM.SettingsBaseCorruptionFormulaHint',
    scope: 'world', // "world" = GM only, "client" = per user
    restricted: true,
    requiresReload: true,
    type: String, // Data type: String, Number, Boolean, etc
    default: BASE_CORRUPTION_FORMULA
  });

  game.settings.register('sdm', 'baseDefeatFormula', {
    name: 'SDM.SettingsBaseDefeatFormula',
    hint: 'SDM.SettingsBaseDefeatFormulaHint',
    scope: 'world', // "world" = GM only, "client" = per user
    restricted: true,
    requiresReload: true,
    type: String, // Data type: String, Number, Boolean, etc
    default: BASE_DEFEAT_FORMULA
  });

  game.settings.register('sdm', 'baseRelifeFormula', {
    name: 'SDM.SettingsBaseRelifeFormula',
    hint: 'SDM.SettingsBaseRelifeFormulaHint',
    scope: 'world', // "world" = GM only, "client" = per user
    restricted: true,
    requiresReload: true,
    type: String, // Data type: String, Number, Boolean, etc
    default: BASE_RELIFE_FORMULA
  });

  game.settings.register('sdm', 'defaultHeroDiceType', {
    name: 'SDM.SettingsDefaultHeroDiceType',
    hint: 'SDM.SettingsDefaultHeroDiceTypeHint',
    scope: 'world', // "world" = GM only, "client" = per user
    restricted: true,
    type: String, // Data type: String, Number, Boolean, etc
    default: 'd6',
    choices: DiceType,
    requiresReload: true
  });

  game.settings.register('sdm', 'savingThrowBaseRollFormula', {
    name: 'SDM.SettingsSavingThrowBaseRollFormula',
    hint: 'SDM.SettingsSavingThrowBaseRollFormulaHint',
    scope: 'world', // "world" = GM only, "client" = per user
    restricted: true,
    type: String, // Data type: String, Number, Boolean, etc
    default: SAVING_THROW_BASE_FORMULA,
    requiresReload: true,
    onChange: value => {
      if (!foundry.dice.Roll.validate(value)) {
        ui.notifications.error(
          $fmt('SDM.SettingsInvalidChange', { settings: 'saving throw base formula' })
        );
        game.settings.set('sdm', 'savingThrowBaseRollFormula', SAVING_THROW_BASE_FORMULA);
      }
    }
  });

  game.settings.register('sdm', 'initiativeFormula', {
    name: 'SDM.SettingsInitiativeFormula',
    hint: 'SDM.SettingsInitiativeFormulaHint',
    scope: 'world', // "world" = GM only, "client" = per user
    restricted: true,
    type: String, // Data type: String, Number, Boolean, etc
    default: CHARACTER_DEFAULT_INITIATIVE,
    requiresReload: true,
    onChange: value => {
      if (!foundry.dice.Roll.validate(value)) {
        ui.notifications.error(
          $fmt('SDM.SettingsInvalidChange', { settings: 'initiative formula' })
        );
        game.settings.set('sdm', 'initiativeFormula', CHARACTER_DEFAULT_INITIATIVE);
      }
    }
  });

  game.settings.register('sdm', 'npcInitiativeFormula', {
    name: 'SDM.SettingsNPCInitiativeFormula',
    hint: 'SDM.SettingsNPCInitiativeFormulaHint',
    scope: 'world', // "world" = GM only, "client" = per user
    restricted: true,
    type: String, // Data type: String, Number, Boolean, etc
    default: NPC_DEFAULT_INITIATIVE,
    requiresReload: true,
    onChange: value => {
      if (!foundry.dice.Roll.validate(value)) {
        ui.notifications.error(
          $fmt('SDM.SettingsInvalidChange', { settings: 'npc initiative formula' })
        );
        game.settings.set('sdm', 'npcInitiativeFormula', NPC_DEFAULT_INITIATIVE);
      }
    }
  });

  // Optional systems (on by default): roll triggers, counters, damage boost, token light from items
  for (const [key, label] of [
    ['enableTriggers', 'SDM.SettingsEnableTriggers'],
    ['enableCounters', 'SDM.SettingsEnableCounters'],
    ['enableDamageBoost', 'SDM.SettingsEnableDamageBoost'],
    ['enableItemLights', 'SDM.SettingsEnableItemLights']
  ]) {
    game.settings.register('sdm', key, {
      name: label,
      hint: `${label}Hint`,
      scope: 'world',
      restricted: true,
      type: Boolean,
      default: true,
      // Redraw open sheets so their sections show or hide
      onChange: value => {
        for (const app of foundry.applications.instances.values()) {
          if (app.document && app.rendered) app.render();
        }
        // Item lights off: the lights that are on go out
        if (key === 'enableItemLights' && !value) putOutAllLights();
      }
    });
  }

  // NPC extras: the roll tables the generator draws special attacks, oddities and powers from
  registerNpcExtraSettings();

  // Auras (on by default; off while the Aura Effects module is active)
  registerAuraSettings();

  // Conditions: damage over time, lost turns, roll modes… (beyond what the game's texts say, so off by default)
  game.settings.register('sdm', 'automateConditions', {
    name: 'SDM.SettingsAutomateConditions',
    hint: 'SDM.SettingsAutomateConditionsHint',
    scope: 'world',
    restricted: true,
    type: Boolean,
    default: false
  });

  // Damage rolled with a target (or from the card of an attack that hit one) is applied to it at once
  game.settings.register('sdm', 'autoApplyDamage', {
    name: 'SDM.SettingsAutoApplyDamage',
    hint: 'SDM.SettingsAutoApplyDamageHint',
    scope: 'world',
    restricted: true,
    type: Boolean,
    default: false
  });

  // Automations that can each be turned off (Optional Automations)
  for (const [key, label] of [
    ['enableNpcExtras', 'SDM.SettingsEnableNpcExtras'],
    ['npcNaturalLight', 'SDM.SettingsNpcNaturalLight'],
    // A dead character can go on: relife, or as a remnant (helpers/afterDeath.mjs)
    ['continueAfterDeath', 'SDM.SettingsContinueAfterDeath']
  ]) {
    game.settings.register('sdm', key, {
      name: label,
      hint: `${label}Hint`,
      scope: 'world',
      restricted: true,
      type: Boolean,
      default: true
    });
  }

  // Optional NPC variability: the generator's default, and unlinked tokens when placed
  const variabilityChoices = {
    none: 'SDM.NpcProfile.Variability.none',
    low: 'SDM.NpcProfile.Variability.low',
    high: 'SDM.NpcProfile.Variability.high'
  };
  game.settings.register('sdm', 'npcVariability', {
    name: 'SDM.SettingsNpcVariability',
    hint: 'SDM.SettingsNpcVariabilityHint',
    scope: 'world',
    restricted: true,
    type: String,
    choices: variabilityChoices,
    default: 'none'
  });
  game.settings.register('sdm', 'npcTokenVariability', {
    name: 'SDM.SettingsNpcTokenVariability',
    hint: 'SDM.SettingsNpcTokenVariabilityHint',
    scope: 'world',
    restricted: true,
    type: String,
    choices: variabilityChoices,
    default: 'none'
  });
  game.settings.register('sdm', 'npcTokenArchetype', {
    name: 'SDM.SettingsNpcTokenArchetype',
    hint: 'SDM.SettingsNpcTokenArchetypeHint',
    scope: 'world',
    restricted: true,
    type: Boolean,
    default: false
  });

  game.settings.register('sdm', 'automatePowerCost', {
    name: 'SDM.SettingsAutomatePowerCost',
    hint: 'SDM.SettingsAutomatePowerCostHint',
    scope: 'world',
    restricted: true,
    type: Boolean,
    default: true
  });

  game.settings.register('sdm', 'healingHouseRule', {
    name: 'SDM.SettingsHealingHouseRule',
    hint: 'SDM.SettingsHealingHouseRuleHint',
    scope: 'world', // "world" = GM only, "client" = per user
    restricted: true,
    type: Boolean, // Data type: String, Number, Boolean, etc
    default: false
  });

  game.settings.register('sdm', 'countCrewWeight', {
    name: 'SDM.SettingCountCrewWeight',
    hint: 'SDM.SettingCountCrewWeightHint',
    scope: 'world',
    restricted: true,
    requiresReload: true,
    type: Boolean,
    default: true
  });

  game.settings.register('sdm', 'automateCaravanTransport', {
    name: 'SDM.SettingsAutomateCaravanTransport',
    hint: 'SDM.SettingsAutomateCaravanTransportHint',
    scope: 'world',
    restricted: true,
    type: Boolean,
    default: true,
    onChange: () => {
      // derived capacity/speed live in prepareDerivedData; re-prepare open caravans
      for (const actor of game.actors ?? []) {
        if (actor.type !== 'caravan') continue;
        actor.reset();
        if (actor.sheet?.rendered) actor.sheet.render(false);
      }
    }
  });

  game.settings.register('sdm', 'displayItemCategoriesTab', {
    name: 'SDM.SettingDisplayItemCategoriesTab',
    hint: 'SDM.SettingDisplayItemCategoriesTabHint',
    scope: 'world',
    restricted: true,
    requiresReload: true,
    type: Boolean,
    default: false
  });

  // The GM-only notes tab of item sheets (off by default: shown only when a Referee asks for it)
  game.settings.register('sdm', 'showGmNotesTab', {
    name: 'SDM.SettingShowGmNotesTab',
    hint: 'SDM.SettingShowGmNotesTabHint',
    scope: 'world',
    restricted: true,
    requiresReload: true,
    type: Boolean,
    default: false
  });

  // Advanced: the Look & sound tab on item sheets (theme, animation and the item's own sounds)
  game.settings.register('sdm', 'displayVisualSound', {
    name: 'SDM.SettingDisplayVisualSound',
    hint: 'SDM.SettingDisplayVisualSoundHint',
    scope: 'world',
    restricted: true,
    type: Boolean,
    default: true
  });

  // Days passed one by one (a week is 7): shown on the caravan sheet while the calendar integration is on.
  game.settings.register('sdm', 'dayTally', {
    scope: 'world',
    config: false,
    restricted: true,
    type: Number,
    default: 0
  });

  // The caravan sheet's date, weeks and month come from Calendaria while this is on.
  game.settings.register('sdm', 'calendarIntegration', {
    name: 'SDM.SettingsCalendarIntegration',
    hint: 'SDM.SettingsCalendarIntegrationHint',
    scope: 'world',
    restricted: true,
    type: Boolean,
    default: false,
    onChange: value => {
      if (!value) return;
      if (!globalThis.CALENDARIA) {
        ui.notifications.error($l10n('SDM.calendariaIntegrationError'));
        game.settings.set('sdm', 'calendarIntegration', false);
        return;
      }
      const calendar = globalThis.CALENDARIA.api.getActiveCalendar();
      if (calendar.metadata.id !== 'rainbowlands') {
        ui.notifications.error($l10n('SDM.calendariaIntegrationError'));
        game.settings.set('sdm', 'calendarIntegration', false);
      }
    }
  });
}

export function updateEscalatorDisplay() {
  const value = game.settings.get('sdm', 'escalatorDie');
  const container = document.getElementById('escalator-die');
  const display = document.getElementById('escalator-value');

  if (!container || !display) return;

  display.textContent = value;
  container.style.display = value > 0 ? 'block' : 'none';

  // Optional: Change icon color when active
  const img = container.querySelector('img');
  img.style.filter =
    value > 0 ? 'drop-shadow(0 0 4px #FF0000)' : 'drop-shadow(0 0 4px rgba(0,0,0,0.5))';
}

export function createEscalatorDieDisplay() {
  const savedPosition = game.settings.get('sdm', 'escalatorPosition') || {
    top: '20px',
    left: '50%'
  };

  const escalatorContainer = document.createElement('div');
  escalatorContainer.id = 'escalator-die';
  escalatorContainer.style.cssText = `
    position: fixed;
    top: ${savedPosition.top};
    left: ${savedPosition.left};
    transform: translateX(-50%);
    z-index: 100;
    display: none;
    flex-direction: column;
    align-items: center;
    gap: 5px;
    cursor: grab;
  `;

  // Create header element
  const headerText = document.createElement('div');
  headerText.textContent = $l10n('SDM.EscalatorDie');
  headerText.style.cssText = `
    color: white;
    font-weight: bold;
    text-shadow: 1px 1px 2px black;
    font-size: 0.9em;
    white-space: nowrap;
    background: rgba(0,0,0,0.7);
    padding: 2px 8px;
    border-radius: 3px;
    margin-bottom: 5px;
    text-align: center;
  `;

  // Create image container
  const imageContainer = document.createElement('div');
  imageContainer.style.cssText = `
    position: relative;
    width: 50px;
    height: 50px;
    margin: 0 auto;
  `;

  // Create d20 image element
  const diceImage = document.createElement('img');
  diceImage.src = 'icons/svg/d20-grey.svg';
  diceImage.style.cssText = `
    width: 100%;
    height: 100%;
    filter: drop-shadow(0 0 4px rgba(0,0,0,0.5));
    position: absolute;
    left: 0;
    top: 0;
  `;

  // Create value display element
  const valueDisplay = document.createElement('div');
  valueDisplay.id = 'escalator-value';
  valueDisplay.style.cssText = `
    position: absolute;
    top: 50%;
    left: 50%;
    transform: translate(-50%, -50%);
    color: white;
    font-weight: bold;
    font-size: 1.4em;
    text-shadow: 1px 1px 2px black;
    pointer-events: none;
  `;

  // Assemble elements
  imageContainer.append(diceImage, valueDisplay);
  escalatorContainer.append(headerText, imageContainer);
  document.body.appendChild(escalatorContainer);

  if (game.user.isGM) {
    makeDraggable(escalatorContainer, headerText);
  }

  updateEscalatorDisplay();
}

function makeDraggable(element, handle) {
  let isDragging = false;
  let offsetX = 0;
  let offsetY = 0;

  element.addEventListener('mousedown', event => {
    isDragging = true;
    offsetX = event.clientX - element.offsetLeft;
    offsetY = event.clientY - element.offsetTop;
    element.style.cursor = 'grabbing';
    document.body.style.userSelect = 'none'; // prevent text selection
  });

  document.addEventListener('mousemove', event => {
    if (!isDragging) return;
    element.style.left = event.clientX - offsetX + 'px';
    element.style.top = event.clientY - offsetY + 'px';
    element.style.right = 'auto';
    element.style.bottom = 'auto';
    element.style.transform = 'none'; // disable centering once user moves it
  });

  document.addEventListener('mouseup', () => {
    if (isDragging) {
      isDragging = false;
      element.style.cursor = 'grab';
      document.body.style.userSelect = '';
      if (game.user.isGM) {
        // Save new position in settings
        game.settings.set('sdm', 'escalatorPosition', {
          left: element.style.left,
          top: element.style.top
        });

        // Broadcast to other clients so they update immediately
        game.socket.emit('system.sdm', {
          type: 'updateEscalatorPosition',
          position: {
            left: element.style.left,
            top: element.style.top
          }
        });
      }
    }
  });
}

export function setupEscalatorDiePositionBroadcast() {
  game.socket.on('system.sdm', data => {
    if (data.type === 'updateEscalatorPosition' && !game.user.isGM) {
      const container = document.getElementById('escalator-die');
      if (container) {
        container.style.top = data.position.top;
        container.style.left = data.position.left;
        container.style.transform = 'none';
      }
    }
  });
}

export function configureUseHeroDiceButton(message, html, data) {
  if (!message) return;

  // Guards — keep the original exclusions
  const isHeroResult = !!message?.getFlag('sdm', 'isHeroResult');
  const isRollTableMessage = !!message?.getFlag('core', 'RollTable');
  const isAbilityScoreRoll = !!message?.getFlag('sdm', 'isAbilityScoreRoll');
  const noHeroDice = !!message?.getFlag('sdm', 'noHeroDice');
  const flags = message.flags;
  if (isRollTableMessage || isAbilityScoreRoll || noHeroDice) return;

  // Every card that rolls something keeps its own button: an attack and the use that follows it are
  // changed on their own, each with its own result card. A card that merely says something (a
  // condition, an area's list) has nothing to change; and a hero dice result that can't be spent on
  // again (a save, a morale… it re-rendered) keeps it on the result card.
  if (!message.getFlag('sdm', 'heroRoll') && !(message.isRoll && !isHeroResult)) return;

  // Initiative cards: while the roll's round lasts
  const initiative = !!initiativeData(message);
  if (initiative && !canSpendOnInitiative(message)) return;
  // Its dice were already changed: the result card is the one to change from now on (one outcome per roll)
  if (game.messages.contents.some(other => other.getFlag?.('sdm', 'heroOf') === message.id)) return;

  // Get Actor from selected token, or default character for the Actor if none is.
  const actor = game.user?.character || canvas?.tokens?.controlled[0]?.actor;
  const isGM = game.user.isGM;
  if (!actor && !isGM) return;

  // Do not show for fumbles (preserve original early return)
  if (message.content.includes('fumble')) return;

  // --- HERO DICE BUTTON (original behaviour) ---
  // Create hero-dice button element
  const heroBtn = document.createElement('button');
  heroBtn.classList.add('hero-dice-btn');
  if (initiative) heroBtn.classList.add(INITIATIVE_HERO_CLASS);
  heroBtn.dataset.messageId = message.id;

  const heroIcon = document.createElement('i');
  const defaultHeroDiceType = game.settings.get('sdm', 'defaultHeroDiceType');
  const actorHeroDice = actor?.system?.hero_dice?.dice_type || defaultHeroDiceType;
  heroIcon.classList.add('fa-solid', `fa-dice-${actorHeroDice}`);
  heroBtn.appendChild(heroIcon);

  const heroLabel = $l10n('SDM.RollUseHeroDice');
  heroBtn.dataset.tooltip = heroLabel;
  heroBtn.setAttribute('aria-label', heroLabel);

  // New cards: a small icon button in the footer (the label on hover), centered alone or on the right
  // beside something else; other messages: centered under the content
  const cardFoot = html.querySelector('.sdm-card .sdm-card-foot');
  if (cardFoot) {
    heroBtn.classList.add('hero-dice-compact');
    cardFoot.appendChild(heroBtn);
  } else {
    heroBtn.append(` ${heroLabel}`);
    const heroContainer = document.createElement('div');
    heroContainer.classList.add('flex', 'flex-group-center');
    heroContainer.appendChild(heroBtn);
    const messageContent = html.querySelector('.message-content');
    if (messageContent) messageContent.appendChild(heroContainer);
  }

  // Hero button handler (unchanged call site)
  heroBtn.addEventListener('click', ev => {
    ev.preventDefault();
    ev.stopPropagation();
    // existing function assumed to exist
    handleHeroDice(ev, message, flags);
  });
}

/**
 * Settings are registered on init, before the translations load, so the accent color and dice theme
 * lists keep the order of their keys (English). Once translations are in (i18nInit), order them by their translated
 * names in the user's language; "same as the accent color" stays first. Stored values don't change.
 */
/**
 * "Same as the chromatype" in the hero, blood, tourist and oracle dice lists used to be stored as
 * "sdm-chomatype" (a typo: no such dice theme, so those dice fell back to Dice So Nice's default).
 * Fix the stored value once; diceStyle() also reads it right in the meantime.
 */
export const DICE_STYLE_KEYS = ['hero_dice_style', 'blood_dice_style', 'tourist_dice_style', 'oracle_dice_style'];

export function diceStyle(key) {
  const value = game.settings.get('sdm', key);
  return value === 'sdm-chomatype' ? 'sdm-chromatype' : value;
}

export async function fixDiceStyleTypo() {
  for (const key of DICE_STYLE_KEYS) {
    try {
      if (game.settings.get('sdm', key) === 'sdm-chomatype') await game.settings.set('sdm', key, 'sdm-chromatype');
    } catch (error) {
      console.warn(`SDM | Could not fix the ${key} setting`, error);
    }
  }
}

export function sortChromatypeChoices() {
  const sorted = choices =>
    Object.fromEntries(
      Object.entries(choices).sort(([, a], [, b]) =>
        game.i18n.localize(a).localeCompare(game.i18n.localize(b), game.i18n.lang)
      )
    );
  try {
    // Dice themes (hero, blood, tourist, oracle dice): "same as the chromatype" first, then the
    // list's own default style (hero / oracle), then the rest alphabetically
    const themes = sorted(CONFIG.SDM.diceThemeOptions);
    const pinned = (...keys) => {
      const first = Object.fromEntries(keys.filter(key => themes[key]).map(key => [key, themes[key]]));
      return { ...first, ...themes };
    };
    for (const [key, own] of [
      ['hero_dice_style', 'sdm-hero'],
      ['blood_dice_style', null],
      ['tourist_dice_style', null],
      ['oracle_dice_style', 'sdm-oracle']
    ]) {
      const setting = game.settings.settings.get(`sdm.${key}`);
      if (setting) setting.choices = pinned('sdm-chromatype', ...(own ? [own] : []));
    }
    const colors = sorted(CONFIG.SDM.accentColorOptions);
    const chromatype = game.settings.settings.get('sdm.chromatype');
    if (chromatype) chromatype.choices = colors;
    const dsn = game.settings.settings.get('sdm.diceSoNiceChromatype');
    if (dsn) dsn.choices = { same: 'SDM.DSNChromatypeSame', ...colors };
  } catch (error) {
    console.warn('SDM | Could not sort the accent colors', error);
  }
}

/** Chromatype colours: interface accent (hex / rgb) and their Dice So Nice theme (sdm-<colour>). */
export const CHROMATYPE_COLORS = {
  aqua: {
    hex: '#07cfcfd0',
    rgb: 'rgba(0, 255, 255, 0.2)',
    dice: {
      foreground: '#301B3F',
      background: '#07cfcfe0',
      edge: '#301B3F'
    }
  },
  red: {
    hex: '#E25C65',
    rgb: 'rgba(226, 92, 101, 0.2)',
    dice: {
      foreground: '#177a74ff',
      background: '#E25C65'
    }
  },
  orange: {
    hex: '#EC843D',
    rgb: 'rgba(236, 132, 61, 0.2)',
    dice: {
      foreground: '#0075DB',
      background: '#EC843D'
    }
  },
  yellow: {
    hex: '#D5CC63',
    rgb: 'rgba(213, 204, 99, 0.3)',
    dice: {
      foreground: '#48C5C7',
      background: '#D5CC63'
    }
  },
  green: {
    hex: '#688B75',
    rgb: 'rgba(104, 139, 117, 0.3)',
    dice: {
      foreground: '#463629',
      background: '#688B75'
    }
  },
  blue: {
    hex: '#497DAD',
    rgb: 'rgba(73, 125, 173, 0.25)',
    dice: {
      foreground: '#D27F23',
      background: '#497DAD'
    }
  },
  purple: {
    hex: '#785DAA',
    rgb: 'rgba(120, 93, 170, 0.2)',
    dice: {
      foreground: '#8faa5d',
      background: '#785DAA'
    }
  },
  violet: {
    hex: '#B10FD4',
    rgb: 'rgba(177, 15, 212, 0.2)',
    dice: {
      foreground: '#000000',
      background: '#B10FD4',
      edge: '#000000'
    }
  },
  pink: {
    hex: '#CF6188',
    rgb: 'rgba(207, 97, 136, 0.2)',
    dice: {
      foreground: '#362e63ff',
      background: '#CF6188',
      edge: '#362e63ff'
    }
  },
  ultraviolet: {
    hex: '#7A00FF',
    rgb: 'rgba(122, 0, 255, 0.2)',
    dice: {
      foreground: '#E5CCFF',
      background: '#7A00FF',
      edge: '#E5CCFF'
    }
  },
  teal: {
    hex: '#00817F',
    rgb: 'rgba(0, 129, 127, 0.15)',
    dice: {
      foreground: '#FFFF99',
      background: '#00817F'
    }
  },
  brown: {
    hex: '#8b4513',
    rgb: 'rgba(139, 69, 19, 0.1)',
    dice: {
      foreground: '#3098E3',
      background: '#8b4513',
      edge: '#3098E3'
    }
  },
  black: {
    hex: '#000000',
    rgb: 'rgba(0, 0, 0, 0.25)',
    dice: {
      foreground: '#f0f0f0ff',
      background: '#000000',
      edge: '#f0f0f0ff'
    }
  },
  white: {
    hex: 'rgba(255, 255, 255, 0.5)',
    rgb: 'rgba(255, 255, 255, 0.5)',
    dice: {
      foreground: '#462A8F',
      background: '#ffffff8c',
      edge: '#462A8F'
    }
  },
  gold: {
    hex: '#AD8C3F',
    rgb: 'rgba(173, 140, 63, 0.2)',
    dice: {
      foreground: '#0E245A',
      background: '#AD8C3F',
      edge: '#0E245A'
    }
  },
  silver: {
    hex: '#6e6e6e',
    rgb: 'rgba(192, 192, 192, 0.15)',
    dice: {
      foreground: '#f8f8f8ff',
      background: '#6e6e6e',
      edge: '#f8f8f8ff'
    }
  },
  crimson: {
    hex: '#660000',
    rgb: 'rgba(153, 0, 0, 0.15)',
    dice: {
      foreground: '#CFFCF7',
      background: '#660000',
      edge: '#CFFCF7'
    }
  },
  emerald: {
    hex: '#1e7d43',
    rgb: 'rgba(80, 200, 120, 0.15)',
    dice: {
      foreground: '#FADADD',
      background: '#1e7d43',
      edge: '#FADADD'
    }
  },
  olive: {
    hex: '#4a4a00',
    rgb: 'rgba(128, 128, 0, 0.15)',
    dice: {
      foreground: '#EAF0B1',
      background: '#4a4a00',
      edge: '#EAF0B1'
    }
  },
  lime: {
    hex: '#39FF14',
    rgb: 'rgba(57, 255, 20, 0.2)',
    dice: {
      foreground: '#462A8F',
      background: '#39FF14',
      edge: '#462A8F'
    }
  },
  neonPurple: {
    hex: '#FF02FF',
    rgb: 'rgba(255, 2, 255, 0.3)',
    dice: {
      foreground: '#000000',
      background: '#FF02FF',
      edge: '#000000'
    }
  },
  neonYellow: {
    hex: '#FFFF33',
    rgb: 'rgba(255, 255, 51, 0.3)',
    dice: {
      foreground: '#202040',
      background: '#FFFF33',
      edge: '#202040'
    }
  },
  neonRose: {
    hex: '#FF007F',
    rgb: 'rgba(255, 0, 127, 0.25)',
    dice: {
      foreground: '#000000',
      background: '#FF007F',
      edge: '#000000'
    }
  },
  mint: {
    hex: '#3FFFBF',
    rgb: 'rgba(63, 255, 191, 0.25)',
    dice: {
      foreground: '#102020',
      background: '#3FFFBF',
      edge: '#102020'
    }
  },
  electricBlue: {
    hex: '#00BFFF',
    rgb: 'rgba(0, 191, 255, 0.25)',
    dice: {
      foreground: '#101010',
      background: '#00BFFF',
      edge: '#101010'
    }
  },
  tangerine: {
    hex: '#FF7E00',
    rgb: 'rgba(255, 126, 0, 0.25)',
    dice: {
      foreground: '#002244',
      background: '#FF7E00',
      edge: '#002244'
    }
  },
  ice: {
    hex: '#AFFFFF',
    rgb: 'rgba(175, 255, 255, 0.25)',
    dice: {
      foreground: '#003344',
      background: '#AFFFFF',
      edge: '#003344'
    }
  },
  sky: {
    hex: '#87CEFA',
    rgb: 'rgba(135, 206, 250, 0.25)',
    dice: {
      foreground: '#103050',
      background: '#87CEFA',
      edge: '#103050'
    }
  },
  roseGold: {
    hex: '#B76E79',
    rgb: 'rgba(183, 110, 121, 0.25)',
    dice: {
      foreground: '#2C0E10',
      background: '#B76E79',
      edge: '#2C0E10'
    }
  }
};

let chromatypeAccent = null;
let chromatypeAccentHook = false;

/** Put the chosen chromatype on a themed scope (inline wins over the theme's own values). */
function setChromatypeVars(element, { hex, rgb }, important = true) {
  if (!element?.style) return;
  const priority = important ? 'important' : '';
  element.style.setProperty('--sdm-c-accent', hex, priority);
  element.style.setProperty('--sdm-c-highlight', hex, priority);
  element.style.setProperty('--sdm-scrollbar-thumb', hex, priority);
  element.style.setProperty('--sdm-item-hover', rgb, priority);
  element.style.setProperty('--button-focus-outline-color', rgb, priority);
  element.style.setProperty('--button-hover-background-color', rgb, priority);
}

/** Apply the chosen chromatype to every dark scope below `root` (and `root` itself when themed). */
function applyChromatypeScopes(root, accent) {
  if (!root) return;
  const scopes = new Set();
  if (root.nodeType === 1 && root.classList?.contains('theme-dark')) scopes.add(root);
  for (const scope of root.querySelectorAll?.('.theme-dark') ?? []) scopes.add(scope);
  for (const scope of scopes) setChromatypeVars(scope, accent, true);
}

/** Re-apply the chromatype when a new application brings its own dark scope. */
function setupChromatypeAccentHook() {
  if (chromatypeAccentHook) return;
  chromatypeAccentHook = true;
  const apply = element => {
    if (chromatypeAccent) applyChromatypeScopes(element, chromatypeAccent);
  };
  Hooks.on('renderApplicationV2', (_app, element) => apply(element));
  Hooks.on('renderApplicationV1', (_app, html) => apply(html?.[0] ?? html));
}

export function configurePlayerChromatype() {
  const color = game.settings.get('sdm', 'chromatype');
  const dsnColor = game.settings.get('sdm', 'diceSoNiceChromatype');

  const dsnFinalColor = dsnColor === 'same' ? color : dsnColor;

  const DICE_SCALE = {
    d2: 1,
    d4: 0.8,
    d6: 1.25,
    d8: 0.75,
    d10: 0.75,
    d12: 1,
    d20: 0.75,
    d3: 1,
    d5: 0.75,
    df: 2,
    d100: 0.6
  };

  const colorMapping = CHROMATYPE_COLORS;

  const selectedColor = colorMapping[color];
  const dice3DColor = colorMapping[dsnFinalColor].dice;
  const { foreground, background, edge } = dice3DColor;

  const rainbow = ['purple', 'red', 'orange', 'yellow', 'green', 'blue'];
  const foregroundRainbow = rainbow.map(color => colorMapping[color].dice.foreground);
  const backgroundRainbow = rainbow.map(color => colorMapping[color].dice.background);

  const neon = [
    'neonPurple',
    'lime',
    'ultraviolet',
    'aqua',
    'tangerine',
    'neonRose',
    'neonYellow',
    'mint',
    'electricBlue'
  ];
  const foregroundNeon = neon.map(color => colorMapping[color].dice.foreground);
  const backgroundNeon = neon.map(color => colorMapping[color].dice.background);

  const luxury = ['olive', 'emerald', 'crimson', 'silver', 'gold', 'roseGold'];
  const foregroundLuxury = luxury.map(color => colorMapping[color].dice.foreground);
  const backgroundLuxury = luxury.map(color => colorMapping[color].dice.background);

  // 1) pastel: soft, gentle tones
  const pastel = ['mint', 'ice', 'sky', 'pink', 'roseGold', 'aqua'];
  const foregroundPastel = pastel.map(color => colorMapping[color].dice.foreground);
  const backgroundPastel = pastel.map(color => colorMapping[color].dice.background);

  // 2) earth: grounded, natural tones
  const earth = ['brown', 'olive', 'green', 'emerald', 'gold'];
  const foregroundEarth = earth.map(color => colorMapping[color].dice.foreground);
  const backgroundEarth = earth.map(color => colorMapping[color].dice.background);

  // 3) warm: fire / sun palette
  const warm = ['red', 'crimson', 'orange', 'tangerine', 'gold', 'yellow'];
  const foregroundWarm = warm.map(color => colorMapping[color].dice.foreground);
  const backgroundWarm = warm.map(color => colorMapping[color].dice.background);

  // 4) cool: water / sky / futuristic
  const cool = ['aqua', 'electricBlue', 'ice', 'teal', 'ultraviolet'];
  const foregroundCool = cool.map(color => colorMapping[color].dice.foreground);
  const backgroundCool = cool.map(color => colorMapping[color].dice.background);

  // 5) dark: moody, deep tones
  const dark = ['black', 'brown', 'crimson', 'olive', 'purple', 'violet'];
  const foregroundDark = dark.map(color => colorMapping[color].dice.foreground);
  const backgroundDark = dark.map(color => colorMapping[color].dice.background);

  // 6) light: bright / near-white highlights
  const light = ['white', 'ice', 'mint', 'sky', 'aqua', 'yellow'];
  const foregroundLight = light.map(color => colorMapping[color].dice.foreground);
  const backgroundLight = light.map(color => colorMapping[color].dice.background);

  // 7) romantic: soft warm/purple/pink mix
  const romantic = ['pink', 'roseGold', 'neonRose', 'purple', 'violet', 'gold'];
  const foregroundRomantic = romantic.map(color => colorMapping[color].dice.foreground);
  const backgroundRomantic = romantic.map(color => colorMapping[color].dice.background);

  // 8) metallic: shiny / reflective tones
  const metallic = ['silver', 'gold', 'roseGold'];
  const foregroundMetallic = metallic.map(color => colorMapping[color].dice.foreground);
  const backgroundMetallic = metallic.map(color => colorMapping[color].dice.background);

  // 9) bright: high-visibility lively colors
  const bright = ['yellow', 'lime', 'tangerine', 'pink', 'electricBlue'];
  const foregroundBright = bright.map(color => colorMapping[color].dice.foreground);
  const backgroundBright = bright.map(color => colorMapping[color].dice.background);

  // 10) royal: rich, regal tones
  const royal = ['emerald', 'crimson', 'violet', 'gold', 'purple'];
  const foregroundRoyal = royal.map(color => colorMapping[color].dice.foreground);
  const backgroundRoyal = royal.map(color => colorMapping[color].dice.background);

  Hooks.once('diceSoNiceReady', dice3d => {
    if (dice3d) {
      const colorData = {
        name: 'sdm-chromatype',
        description: $l10n('SDM.DiceTheme.Chromatype'),
        category: 'WTF: Chromatype Dice',
        foreground: [foreground],
        background: [background],
        outline: 'black',
        texture: 'none',
        material: 'plastic',
        font: 'Our Golden Age',
        fontScale: DICE_SCALE
      };

      if (edge) {
        colorData.edge = [edge];
      }
      dice3d.addColorset(colorData);

      const rainbowData = {
        name: 'sdm-rainbowlands',
        description: $l10n('SDM.DiceTheme.Rainbowlands'),
        category: 'SDM: Theme',
        foreground: foregroundRainbow,
        background: backgroundRainbow,
        outline: 'black',
        texture: 'none',
        material: 'plastic',
        font: 'Our Golden Age',
        fontScale: DICE_SCALE
      };
      dice3d.addColorset(rainbowData);

      const neonData = {
        name: 'sdm-neon',
        description: $l10n('SDM.DiceTheme.Neon'),
        category: 'SDM: Theme',
        foreground: foregroundNeon,
        background: backgroundNeon,
        outline: 'black',
        texture: 'none',
        material: 'plastic',
        font: 'Bitcount Single',
        fontScale: DICE_SCALE
      };
      dice3d.addColorset(neonData);

      const luxuryData = {
        name: 'sdm-luxury',
        description: $l10n('SDM.DiceTheme.Luxury'),
        category: 'SDM: Theme',
        foreground: foregroundLuxury,
        background: backgroundLuxury,
        outline: 'black',
        texture: 'none',
        material: 'plastic',
        font: 'Bonheur Royale'
      };
      dice3d.addColorset(luxuryData);

      // const pastelData = {
      //   name: 'sdm-pastel',
      //   description: 'SDM Pastel Dice',
      //   category: 'Colors',
      //   foreground: foregroundPastel,
      //   background: backgroundPastel,
      //   outline: 'black',
      //   texture: 'none',
      //   material: 'plastic',
      //   font: 'Our Golden Age',
      //   fontScale: DICE_SCALE
      // };
      // dice3d.addColorset(pastelData);

      // const earthData = {
      //   name: 'sdm-earth',
      //   description: 'SDM Earth Dice',
      //   category: 'Colors',
      //   foreground: foregroundEarth,
      //   background: backgroundEarth,
      //   outline: 'black',
      //   texture: 'none',
      //   material: 'plastic',
      //   font: 'Our Golden Age',
      //   fontScale: DICE_SCALE
      // };
      // dice3d.addColorset(earthData);

      for (let colorValue of Object.keys(colorMapping)) {
        const diceData = {
          name: `sdm-${colorValue}`,
          description: $l10n(CONFIG.SDM.accentColorOptions[colorValue]),
          category: 'SDM: Color',
          foreground: colorMapping[colorValue].dice.foreground,
          background: colorMapping[colorValue].dice.background,
          outline: 'black',
          texture: 'none',
          material: 'plastic',
          font: 'Our Golden Age',
          fontScale: DICE_SCALE
        };

        if (colorMapping[colorValue].dice.edge) {
          diceData['edge'] = colorMapping[colorValue].dice.edge;
        }

        dice3d.addColorset(diceData);
      }

      const warmData = {
        name: 'sdm-warm',
        description: $l10n('SDM.DiceTheme.Warm'),
        category: 'SDM: Theme',
        foreground: foregroundWarm,
        background: backgroundWarm,
        outline: 'black',
        texture: 'none',
        material: 'plastic',
        font: 'Our Golden Age',
        fontScale: DICE_SCALE
      };
      dice3d.addColorset(warmData);

      const coolData = {
        name: 'sdm-cool',
        description: $l10n('SDM.DiceTheme.Cool'),
        category: 'SDM: Theme',
        foreground: foregroundCool,
        background: backgroundCool,
        outline: 'black',
        texture: 'none',
        material: 'plastic',
        font: 'Our Golden Age',
        fontScale: DICE_SCALE
      };
      dice3d.addColorset(coolData);

      const darkData = {
        name: 'sdm-dark',
        description: $l10n('SDM.DiceTheme.Dark'),
        category: 'SDM: Theme',
        foreground: foregroundDark,
        background: backgroundDark,
        outline: 'black',
        texture: 'none',
        material: 'plastic',
        font: 'Our Golden Age',
        fontScale: DICE_SCALE
      };
      dice3d.addColorset(darkData);

      const lightData = {
        name: 'sdm-light',
        description: $l10n('SDM.DiceTheme.Light'),
        category: 'SDM: Theme',
        foreground: foregroundLight,
        background: backgroundLight,
        outline: 'black',
        texture: 'none',
        material: 'plastic',
        font: 'Our Golden Age',
        fontScale: DICE_SCALE
      };
      dice3d.addColorset(lightData);

      const romanticData = {
        name: 'sdm-romantic',
        description: $l10n('SDM.DiceTheme.Romantic'),
        category: 'SDM: Theme',
        foreground: foregroundRomantic,
        background: backgroundRomantic,
        outline: 'black',
        texture: 'none',
        material: 'plastic',
        font: 'Bonheur Royale'
      };
      dice3d.addColorset(romanticData);

      const mysticOracle = {
        name: 'sdm-oracle',
        description: $l10n('SDM.DiceOracles'),
        category: 'SDM: Oracle Dice',
        foreground: ['#D4AF37', '#FDB827', '#FDB827'],
        background: ['#4B0082', '#460752', '#483D8B'],
        outline: '#000000',
        edge: '#D4AF37',
        texture: 'stars',
        material: 'metal',
        font: 'Medieval Sharp',
        fontColor: '#FDB827',
        shadow: 'rgba(212, 175, 55, 0.5)'
      };
      dice3d.addColorset(mysticOracle);

      const heroDice = {
        name: 'sdm-hero',
        description: $l10n('SDM.FieldHeroDice'),
        category: 'SDM: Hero Dice',
        foreground: ['#99fcde'],
        background: ['#2c5679'],
        outline: '#000000',
        edge: '#99fcde',
        font: 'Bitcount Single',
        shadow: 'rgba(71, 182, 247, 0.5)',
        material: 'wood'
      };

      dice3d.addColorset(heroDice);
    }
  });

  const { hex: hexColor, rgb: rgbColor } = selectedColor;

  document.documentElement.style.setProperty('--sdm-c-accent', hexColor);
  document.documentElement.style.setProperty('--sdm-c-highlight', hexColor);
  document.documentElement.style.setProperty('--sdm-scrollbar-thumb', hexColor);
  document.documentElement.style.setProperty('--sdm-item-hover', rgbColor);
  document.documentElement.style.setProperty('--button-focus-outline-color', rgbColor, 'important');
  document.documentElement.style.setProperty('--button-hover-background-color', rgbColor, 'important');
  document.documentElement.style.setProperty('--color-warm-2', rgbColor, 'important');
  document.documentElement.style.setProperty(
    'scrollbar-color',
    `${hexColor} transparent`,
    'important'
  );

  // The theme's own dark scopes would otherwise win over :root. Put the chosen accent on the body
  // (so theme switches keep it) and on every dark scope, including the ones rendered later.
  chromatypeAccent = { hex: hexColor, rgb: rgbColor };
  if (document.body) setChromatypeVars(document.body, chromatypeAccent, true);
  applyChromatypeScopes(document, chromatypeAccent);
  setupChromatypeAccentHook();
}

export function updateBonusHeroDiceDisplay() {
  const value = game.settings.get('sdm', 'bonusHeroDicePool') || 0;
  const container = document.getElementById('bonus-hero-dice');
  const display = document.getElementById('bonus-hero-value');

  if (!container || !display) return;

  display.textContent = value;
  container.style.display = value > 0 ? 'flex' : 'none';

  // Optional: visual pulse when active
  container.style.boxShadow = value > 0 ? '0 0 8px var(--sdm-c-accent)' : 'none';
}

export function createBonusHeroDiceDisplay() {
  const savedPos = { top: '80px', left: '50%' }; // default position; adjust as you like

  const container = document.createElement('div');
  container.id = 'bonus-hero-dice';
  container.style.cssText = `
    position: fixed;
    top: ${savedPos.top};
    left: ${savedPos.left};
    transform: translateX(-50%);
    z-index: 100;
    display: none;
    gap: 6px;
    align-items: center;
    padding: 6px 8px;
    border-radius: 8px;
    background: rgba(0,0,0,0.55);
    color: white;
    font-weight: 600;
    font-size: 0.9em;
    pointer-events: auto;
  `;

  // header / label
  const label = document.createElement('div');
  label.textContent = $l10n('SDM.BonusHeroDice') || 'Bonus Hero Dice';
  label.style.cssText = `
    white-space: nowrap;
    text-shadow: 1px 1px 2px black;
    margin-right: 8px;
    font-family: var(--sdm-font-secondary);
  `;

  // icon
  const icon = document.createElement('i');
  icon.classList.add('fa-solid', 'fa-dice-d6');
  icon.style.cssText = `
    font-size: 20px;
    width: 20px;
    height: 20px;
    line-height: 20px;
    margin-right: 6px;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    text-shadow: 1px 1px 2px rgba(0,0,0,0.7);
  `;

  // value display
  const valueEl = document.createElement('div');
  valueEl.id = 'bonus-hero-value';
  valueEl.style.cssText = `
    min-width: 18px;
    text-align: center;
    font-size: 1.1em;
    text-shadow: 1px 1px 2px black;
    border: 1px solid rgba(255,255,255,0.15);
    padding: 4px 4px;
    font-size: 14px;
    font-family: var(--sdm-font-dice);
  `;

  // Make it look interactive for GMs
  if (game?.user?.isGM) {
    valueEl.style.cursor = 'pointer';
    valueEl.setAttribute('data-tooltip', $l10n('SDM.DoubleClickToEdit'));

    // Double-click to change value (GM only) — using DialogV2.input (Foundry v13)
    valueEl.addEventListener('dblclick', async ev => {
      ev.preventDefault();
      ev.stopPropagation();
      if (!game.user.isGM) return;

      const current = game.settings.get('sdm', 'bonusHeroDicePool') || 0;

      try {
        // DialogV2.input returns an object with the form values (or throws if closed when rejectClose=true)
        const data = await foundry.applications.api.DialogV2.input({
          window: { title: $l10n('SDM.SetBonusHeroDice') || 'Set Bonus Hero Dice' },
          // the input name must be "value" so we can read data.value
          content: `<input name="value" type="number" min="0" step="1" value="${Number(current)}" autofocus style="width:100%;">`,
          ok: { label: $l10n('SDM.ButtonSave') || 'Save' },
          // rejectClose:false by default in v13; using try/catch below handles cancel
          rejectClose: false,
          // modal optional: false so it doesn't block entire UI
          modal: true
        });

        if (!data || typeof data.value === 'undefined') return; // cancelled

        const parsed = parseInt(String(data.value).trim(), 10);
        if (Number.isNaN(parsed) || parsed < 0) {
          const warnMsg = $l10n('SDM.InvalidNumber') || 'Please enter a non-negative integer.';
          ui.notifications?.warn(warnMsg);
          return;
        }

        // persist and broadcast
        await game.settings.set('sdm', 'bonusHeroDicePool', parsed);
        game.socket.emit('system.sdm', {
          type: 'updateBonusHeroDice',
          value: parsed
        });

        // refresh local display
        updateBonusHeroDiceDisplay();
      } catch (err) {
        // user dismissed dialog or an unexpected error occurred — ignore cancel quietly
        console.debug('Set Bonus Hero Dice cancelled or failed', err);
      }
    });
  }

  // GM-only reset button (created only for GMs)
  let resetBtn = null;
  if (game?.user?.isGM) {
    resetBtn = document.createElement('button');
    resetBtn.classList.add('bonus-hero-reset');
    const resetTooltip = $l10n('SDM.ResetBonusHeroDice') || 'Reset';
    resetBtn.setAttribute('data-tooltip', resetTooltip);
    resetBtn.style.cssText = `
      margin-left: 8px;
      background: transparent;
      border: 1px solid rgba(255,255,255,0.15);
      color: white;
      padding: 4px 6px;
      border-radius: 4px;
      cursor: pointer;
    `;
    resetBtn.textContent = '⟲';

    resetBtn.addEventListener('click', async ev => {
      ev.preventDefault();
      ev.stopPropagation();

      // set to zero
      await game.settings.set('sdm', 'bonusHeroDicePool', 0);

      // broadcast so other clients update
      game.socket.emit('system.sdm', {
        type: 'updateBonusHeroDice',
        value: 0
      });

      updateBonusHeroDiceDisplay();
    });
  }

  // assemble
  const inner = document.createElement('div');
  inner.style.cssText = 'display:flex; align-items:center; gap:6px;';
  inner.append(icon, label, valueEl);
  if (resetBtn) inner.appendChild(resetBtn);

  container.appendChild(inner);
  document.body.appendChild(container);

  // allow GMs to drag it like the escalator (optional), using same draggable helper if available
  if (typeof makeDraggable === 'function') {
    makeDraggable(container, label);
  }

  // initial update
  updateBonusHeroDiceDisplay();
}

/* ----------------------------
   Broadcast listener for sync
   ---------------------------- */

export function setupBonusHeroDiceBroadcast() {
  game.socket.on('system.sdm', data => {
    if (!data) return;
    if (data.type === 'updateBonusHeroDice') {
      // Some other client changed the value -> update local settings if a value is present
      if (typeof data.value !== 'undefined') {
        // If the change came from GM via socket but this client didn't receive setting
        // (race conditions), force a settings read & UI update
        updateBonusHeroDiceDisplay();
      }
    }
  });
}

/** The calendar integration setting was named after Seasons & Stars before it became Calendaria-only. */
async function migrateCalendarIntegrationSetting() {
  const world = game.settings.storage.get('world');
  const legacy = world?.getSetting?.('sdm.seasonsStarsIntegration');
  if (!legacy) return;
  if (!world.getSetting('sdm.calendarIntegration')) {
    await game.settings.set('sdm', 'calendarIntegration', legacy.value === true || legacy.value === 'true');
  }
  await legacy.delete();
}

export function setupInitialSettings() {
  if (!game.user.isGM) return;
  migrateCalendarIntegrationSetting().catch(error => console.error('SDM | Calendar integration setting migration failed', error));

  const initialSettingsConfigured = game.settings.get('sdm', 'initialSettingsConfigured');

  if (initialSettingsConfigured) return;

  const combatConfig = game.settings.get('core', 'combatTrackerConfig');
  combatConfig.resource = 'life.value';
  combatConfig.skipDefeated = true;
  combatConfig.turnMarker.enabled = true;
  combatConfig.turnMarker.disposition = true;
  combatConfig.turnMarker.animation = 'spin';
  game.settings.set('core', 'combatTrackerConfig', combatConfig);

  game.settings.set('core', 'leftClickRelease', true);
  game.settings.set('core', 'chatBubblesPan', false);
  game.settings.set('core', 'tokenAutoRotate', false);

  game.settings.set('sdm', 'initialSettingsConfigured', true);
}

/**
 * While a preview rolls, keep the Dice So Nice board above every window: clicking a window brings it
 * to the front, which would otherwise hide the dice. Back to normal once the dice are hidden again.
 * Returns the function that releases it (several previews in a row share one raise).
 */
let diceBoardRaises = 0;
let diceBoardZ = null;
function raiseDiceBoard() {
  const board =
    document.getElementById('dice-box-canvas') ??
    (game.dice3d?.canvas instanceof HTMLElement ? game.dice3d.canvas : game.dice3d?.canvas?.[0]);
  if (!board) return () => {};
  if (diceBoardRaises++ === 0) {
    diceBoardZ = board.style.zIndex;
    const windows = document.querySelectorAll('.application, .app, .window-app');
    const top = Math.max(0, ...Array.from(windows, el => parseInt(getComputedStyle(el).zIndex, 10) || 0));
    // Room for the clicks that bring windows forward meanwhile
    board.style.zIndex = String(top + 1000);
  }
  let released = false;
  return () => {
    if (released) return;
    released = true;
    // The dice stay on screen a moment after the roll ends (Dice So Nice "time before hide")
    let hideDelay = 2000;
    try {
      hideDelay = Number(game.settings.get('dice-so-nice', 'timeBeforeHide')) || hideDelay;
    } catch {
      /* setting not available */
    }
    setTimeout(() => {
      if (--diceBoardRaises === 0) board.style.zIndex = diceBoardZ ?? '';
    }, hideDelay + 1500);
  };
}

/**
 * Client settings (the system's menu and Foundry's window): a swatch of the chosen accent colour, and (with Dice So Nice) a button next to each
 * dice colour list (chromatype, Dice So Nice chromatype, hero, blood, tourist, oracle) that rolls a d20
 * and a d6 in the chosen theme, only on this screen (no chat), before saving.
 */
export function addChromatypePreview(app, html) {
  const root = html instanceof HTMLElement ? html : html?.[0];
  // The system's client settings menu names them "chromatype"; Foundry's own window "sdm.chromatype"
  const accent = root?.querySelector('select[name="chromatype"], select[name="sdm.chromatype"]');
  if (!accent || accent.parentElement?.querySelector('.sdm-chromatype-swatch')) return;
  const dsnSelect = root.querySelector('select[name="diceSoNiceChromatype"], select[name="sdm.diceSoNiceChromatype"]');

  const swatch = document.createElement('span');
  swatch.className = 'sdm-chromatype-swatch';
  const paint = () => (swatch.style.background = CHROMATYPE_COLORS[accent.value]?.hex ?? 'transparent');
  paint();
  accent.addEventListener('change', paint);
  accent.after(swatch);

  if (!game.dice3d) return;
  // The dice colour picked in this window right now (not yet saved)
  const chromatypeTheme = () => {
    const color = dsnSelect && dsnSelect.value !== 'same' ? dsnSelect.value : accent.value;
    return CHROMATYPE_COLORS[color] ? `sdm-${color}` : null;
  };
  // Default preview: a d20 and a d6; hero, blood and tourist dice are d6s, so just a d6
  const addDiceButton = (select, themeOf, dice = ['1d20', '1d6']) => {
    const hint = game.i18n.localize(dice.length === 1 ? 'SDM.ChromatypePreviewD6' : 'SDM.ChromatypePreview');
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'sdm-chromatype-dice';
    button.dataset.tooltip = hint;
    button.setAttribute('aria-label', hint);
    button.innerHTML = '<i class="fa-solid fa-dice-d20"></i>';
    button.addEventListener('click', async event => {
      event.preventDefault();
      const theme = themeOf();
      if (!theme) return;
      const roll = await new Roll(dice.map(die => `${die}[${theme}]`).join(' + ')).evaluate();
      const release = raiseDiceBoard();
      try {
        await game.dice3d.showForRoll(roll);
      } finally {
        release();
      }
    });
    (select.nextElementSibling?.classList.contains('sdm-chromatype-swatch') ? select.nextElementSibling : select).after(button);
  };
  addDiceButton(accent, () => (CHROMATYPE_COLORS[accent.value] ? `sdm-${accent.value}` : null));
  if (dsnSelect) addDiceButton(dsnSelect, chromatypeTheme);
  // Hero, blood, tourist and oracle dice: their value is the theme; "same as the chromatype" previews
  // the chromatype picked above
  for (const key of DICE_STYLE_KEYS) {
    const select = root.querySelector(`select[name="${key}"], select[name="sdm.${key}"]`);
    if (!select) continue;
    addDiceButton(
      select,
      () => (['sdm-chromatype', 'sdm-chomatype'].includes(select.value) ? chromatypeTheme() : select.value || null),
      key === 'oracle_dice_style' ? ['1d20', '1d6'] : ['1d6']
    );
  }
}
