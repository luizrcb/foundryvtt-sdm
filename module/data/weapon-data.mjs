import { RangeOption } from '../helpers/constants.mjs';
import { capitalizeFirstLetter } from '../helpers/globalUtils.mjs';

export default class WeaponDataModel extends foundry.abstract.DataModel {
  static defineSchema() {
    const fields = foundry.data.fields;
    return {
      damage: new fields.SchemaField({
        base: new fields.StringField({
          required: false,
          blank: true,
          initial: '1d4',
          validate: v => !v || (v && foundry.dice.Roll.validate(v)),
          validationError: game.i18n.localize('SDM.ErrorValidationRollFormula')
        }),
        versatile: new fields.StringField({
          required: false,
          blank: true,
          initial: '1d4',
          validate: v => !v || (v && foundry.dice.Roll.validate(v)),
          validationError: game.i18n.localize('SDM.ErrorValidationRollFormula')
        }),
        bonus: new fields.StringField({
          required: false,
          blank: true,
          initial: '',
          validate: v => !v || (v && foundry.dice.Roll.validate(v)),
          validationError: game.i18n.localize('SDM.ErrorValidationRollFormula')
        }),
        // Optional: what its damage is (blank: no type, the target's resistances are not used)
        type: new fields.StringField({
          required: true,
          blank: true,
          initial: '',
          choices: ['', ...Object.keys(CONFIG.SDM.damageTypes ?? {})]
        }),
        // It goes through the target's resistances / immunities to that type
        ignores: new fields.StringField({
          required: true,
          blank: true,
          initial: '',
          choices: Object.keys(CONFIG.SDM.damageIgnores ?? { '': '' })
        })
      }),

      range: new fields.StringField({
        required: false,
        blank: true,
        initial: '',
        choices: CONFIG.SDM.rangeType,
      }),

      versatile: new fields.BooleanField({ required: true, initial: false }),

      // A versatile weapon held with both hands: it takes two hands and always rolls its versatile
      // damage (helpers/hands.mjs). Set on the actor's item row; unreadying lets it go.
      two_handed: new fields.BooleanField({ required: true, initial: false }),

      // Melee mode (RLD Revolutionary: "works as a club (1d8) in melee"): a melee attack made with it
      // is an ordinary melee attack, with this damage and type; nothing else of the weapon (its range,
      // usage roll, area, splash) is used then
      melee: new fields.SchemaField({
        enabled: new fields.BooleanField({ required: true, initial: false }),
        damage: new fields.StringField({
          required: true,
          blank: true,
          initial: '',
          validate: v => !v || foundry.dice.Roll.validate(v),
          validationError: game.i18n.localize('SDM.ErrorValidationRollFormula')
        }),
        // Blank: no type (the target's resistances are left alone)
        type: new fields.StringField({ required: true, blank: true, initial: '', choices: ['', ...Object.keys(CONFIG.SDM.damageTypes ?? {})] }),
        // What it is used as ("club"): shown on the buttons and the cards
        label: new fields.StringField({ required: true, blank: true, initial: '' })
      }),

      // Splash, once per attack: more creatures than the target, each against its own defense
      // (helpers/areas.mjs, rolls/attackFeatures.mjs). Mouth of the Void: around the target, 1d6.
      splash: new fields.StringField({ required: true, blank: true, initial: '' }),
      // Its damage: the formula above, the weapon's damage, or half of it
      splash_damage: new fields.StringField({ required: true, blank: false, initial: 'formula', choices: ['formula', 'weapon', 'half'] }),
      // Where: around the target (adjacent), a cone from the attacker (placed), or behind the target (a line or a cone)
      splash_shape: new fields.StringField({ required: true, blank: false, initial: 'around', choices: ['around', 'cone', 'behind_line', 'behind_cone'] }),
      splash_size: new fields.StringField({ required: true, blank: false, initial: 'small', choices: ['small', 'medium', 'large'] }),
      splash_across: new fields.NumberField({ required: true, nullable: false, min: 0, initial: 0 }),
      splash_affects: new fields.StringField({ required: true, blank: false, initial: 'everyone', choices: ['everyone', 'enemies', 'allies'] })
    };
  }
}
