import { defineTriggerSchema, defineTriggersField } from './triggers-field.mjs';
import { defineLightField } from './light-field.mjs';
import { getDefaultAbility } from '../helpers/globalUtils.mjs';
import SdmItemBase from './base-item.mjs';
import PowerDataModel from './power-data.mjs';
import SkillDataModel from './skill-data.mjs';
import { TagField } from './tag-field.mjs';

export default class SdmTrait extends SdmItemBase {
  static LOCALIZATION_PREFIXES = ['SDM.Item.base', 'SDM.Item.Trait'];

  static defineSchema() {
    const fields = foundry.data.fields;

    const schema = super.defineSchema();

    schema.default_ability = getDefaultAbility();

    // What it makes its bearer (skeleton, vampire, machine…): a consumable can be meant for them
    // (helpers/tags.mjs). The actor's own tags and its traits' are taken together.
    schema.tags = new fields.SetField(new TagField({ required: true, blank: false }), {
      label: game.i18n.localize('SDM.Tag.Label'),
      hint: game.i18n.localize('SDM.Tag.AddHint')
    });

    schema.type = new fields.StringField({
      required: false,
      blank: true,
      initial: '',
      choices: Object.entries({
        ...CONFIG.SDM.traitType,
        '': 'TYPE.Trait'
      }).reduce((acc, [key, value]) => {
        acc[key] = game.i18n.localize(value);
        return acc;
      }, {})
    });

    schema.learning = new fields.SchemaField(
      {
        sources: new fields.NumberField({
          required: true,
          initial: 0,
          min: 0
        }),
        required_successes: new fields.NumberField({
          required: true,
          initial: 0,
          min: 0,
          max: 20
        })
      },
      { nullable: false }
    );

    schema.skill = new fields.EmbeddedDataField(SkillDataModel);

    schema.power = new fields.EmbeddedDataField(PowerDataModel);

    schema.cure_steps = new fields.SchemaField(
      {
        completed: new fields.NumberField({
          required: true,
          initial: 0,
          min: 0
        }),
        required: new fields.NumberField({
          required: true,
          initial: 0,
          min: 0,
          max: 20
        })
      },
      { nullable: false }
    );

    schema.pet = new fields.DocumentUUIDField({ required: true, blank: true, initial: '' });

    // Roll triggers (traits and burdens are always active)
    schema.triggers = defineTriggersField();
    // Conditions its bearer can't get (a skeleton doesn't bleed)
    schema.immunities = new fields.ArrayField(new fields.StringField({ blank: false }), { initial: [] });
    // Conditions it saves against with advantage (Hardened: stun, paralysis…), gear only while readied
    schema.save_advantage = new fields.ArrayField(new fields.StringField({ blank: false }), { initial: [] });
    // Damage multiplied against a target with these conditions (Stabber: ×2 against surprised)
    schema.damage_vs = new fields.SchemaField({
      statuses: new fields.ArrayField(new fields.StringField({ blank: false }), { initial: [] }),
      // … or with one of these creature tags (Stakehammer: ×2 against vampires)
      tags: new fields.SetField(new TagField({ blank: false })),
      multiplier: new fields.NumberField({ required: true, nullable: false, integer: true, initial: 2, min: 1 })
    });
    // A trait can light its bearer's token (lit and put out by the player, free); none by default
    schema.light = defineLightField({ preset: 'none' });
    // A Use (Fleshburn, Vome Birth): it costs its bearer's own resources (life, hero dice, an ability)
    // and, with the item's uses counter, it can be limited; a trait is never used up
    schema.use = new fields.SchemaField({
      enabled: new fields.BooleanField({ required: true, initial: false }),
      // What it costs, paid first (formulas): you can't pay what you don't have
      cost_life: new fields.StringField({ required: true, blank: true, initial: '' }),
      cost_hero_dice: new fields.StringField({ required: true, blank: true, initial: '' }),
      cost_ability: new fields.StringField({ required: true, blank: true, initial: '', choices: ['', 'str', 'end', 'agi', 'cha', 'aur', 'tho'] }),
      cost_ability_amount: new fields.StringField({ required: true, blank: true, initial: '' }),
      // …or this ability instead (Demolisher: 1 strength or endurance), the same amount
      cost_ability_or: new fields.StringField({ required: true, blank: true, initial: '', choices: ['', 'str', 'end', 'agi', 'cha', 'aur', 'tho'] }),
      // Pays one of its costs, not all of them: the bearer picks (Cleanser: 1 charisma or 1d6 life)
      cost_either: new fields.BooleanField({ required: true, initial: false }),
      // On its bearer only; otherwise its targets (the targeted tokens)
      self: new fields.BooleanField({ required: true, initial: true }),
      tags: new fields.SetField(new TagField({ required: true, blank: false })),
      except_tags: new fields.SetField(new TagField({ required: true, blank: false })),
      // What it does: the trigger actions, and its effects that are not passive (not transferred)
      actions: defineTriggerSchema(),
      duration: new fields.SchemaField({
        value: new fields.NumberField({ required: true, nullable: true, integer: true, initial: null, min: 0 }),
        units: new fields.StringField({ required: true, blank: true, initial: '', choices: ['', 'rounds', 'minutes', 'hours', 'days', 'weeks'] })
      })
    });
    return schema;
  }

  prepareDerivedData() {
    const defaultModifierStep = game.settings.get('sdm', 'skillModifierStep');
    const shouldUseCustomModifiers = this.skill.custom_modifiers;

    const skillStep = shouldUseCustomModifiers ? this.skill.modifier_step : defaultModifierStep;

    this.skill.modifier_final = this.skill.rank * skillStep + this.skill.modifier_bonus;
  }

  static migrateData(source) {
    this._migrateData(source);
    return super.migrateData(source);
  }

  /** @inheritDoc */
  static _migrateData(source) {
    SdmTrait.#migrateFeatures(source);
  }

  static #migrateFeatures(source) {
    if (typeof source.features === 'string') {
      source.features = [];
    }

    if (source.features && source.features.length) {
      source.features = [...source.features].filter(f => f && f.trim() !== '').sort();
    }
  }

  static get compendiumBrowserFilters() {
    const filters = new Map();
    SdmItemBase.addCommonFilters(filters);

    filters.set('subtype', {
      label: 'SDM.FILTERS.Subtype',
      type: 'set',
      config: {
        keyPath: 'system.type',
        blank: true,
        sort: false,
        choices: Object.entries({
          ...CONFIG.SDM.traitType,
          '': 'TYPE.Trait'
        }).reduce((acc, [key, value]) => {
          acc[key] = game.i18n.localize(value);
          return acc;
        }, {})
      }
    });

    return filters;
  }
}
