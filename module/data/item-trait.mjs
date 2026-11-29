import { defineTriggersField } from './triggers-field.mjs';
import { defineLightField } from './light-field.mjs';
import { getDefaultAbility } from '../helpers/globalUtils.mjs';
import SdmItemBase from './base-item.mjs';
import PowerDataModel from './power-data.mjs';
import SkillDataModel from './skill-data.mjs';

export default class SdmTrait extends SdmItemBase {
  static LOCALIZATION_PREFIXES = ['SDM.Item.base', 'SDM.Item.Trait'];

  static defineSchema() {
    const fields = foundry.data.fields;

    const schema = super.defineSchema();

    schema.default_ability = getDefaultAbility();

    // What it makes its bearer (skeleton, vampire, machine…): a consumable can be meant for them
    // (helpers/tags.mjs). The actor's own tags and its traits' are taken together.
    schema.tags = new fields.SetField(new fields.StringField({ required: true, blank: false }), {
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
    // Damage multiplied against a target with these conditions (Stabber: ×2 against surprised)
    schema.damage_vs = new fields.SchemaField({
      statuses: new fields.ArrayField(new fields.StringField({ blank: false }), { initial: [] }),
      // … or with one of these creature tags (Stakehammer: ×2 against vampires)
      tags: new fields.SetField(new fields.StringField({ blank: false })),
      multiplier: new fields.NumberField({ required: true, nullable: false, integer: true, initial: 2, min: 1 })
    });
    // A trait can light its bearer's token (lit and put out by the player, free); none by default
    schema.light = defineLightField({ preset: 'none' });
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
