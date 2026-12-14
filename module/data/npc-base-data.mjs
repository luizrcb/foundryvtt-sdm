const fields = foundry.data.fields;

const requiredInteger = { required: true, nullable: false, integer: true };

export function npcBaseFields() {
  return {
    initiative: new fields.StringField({
      required: true,
      initial: '',
      validate: v => foundry.dice.Roll.validate(v),
      validationError: game.i18n.localize('SDM.ErrorValidationRollFormula')
    }),

    level: new fields.NumberField({
      ...requiredInteger,
      initial: 0,
      min: 0
    }),

    life: new fields.SchemaField({
      value: new fields.NumberField({
        ...requiredInteger,
        initial: 1,
        min: 0
      }),
      max: new fields.NumberField({ ...requiredInteger, initial: 1, min: 1 }),
      // Keep even the words of its wound status from the players (helpers/lifeVisibility.mjs): its bar
      // and number are hidden anyway, and with this they get nothing in their place
      hide_band: new fields.BooleanField({ required: true, initial: false })
    }),

    morale: new fields.NumberField({ ...requiredInteger, initial: 2, min: 0 }),

    defense: new fields.NumberField({ ...requiredInteger, initial: 7, min: 1 }),

    bonus: new fields.NumberField({ ...requiredInteger, initial: 1, min: 0 }),

    damage: new fields.StringField({
      required: true,
      initial: '1d4',
      validate: v => foundry.dice.Roll.validate(v),
      validationError: game.i18n.localize('SDM.ErrorValidationRollFormula')
    }),

    // Optional: what its natural damage is (blank: no type, the target's resistances are not used)
    damage_type: new fields.StringField({
      required: true,
      blank: true,
      initial: '',
      choices: ['', ...Object.keys(CONFIG.SDM.damageTypes ?? {})]
    }),

    capacity: new fields.NumberField({ required: true, initial: 1, min: 0 })
  };
}

export default class NPCBaseDataModel extends foundry.abstract.DataModel {
  static defineSchema() {
    return {
      ...npcBaseFields()
    };
  }
}
