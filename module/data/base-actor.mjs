import { SizeUnit } from '../helpers/constants.mjs';
import { defineCountersField } from './counters-field.mjs';
import { TagField } from './tag-field.mjs';

export default class SdmActorBase extends foundry.abstract.TypeDataModel {
  static LOCALIZATION_PREFIXES = ['SDM.Actor.base'];

  static defineSchema() {
    const fields = foundry.data.fields;
    const schema = {};

    schema.biography = new fields.HTMLField();
    schema.notes = new fields.HTMLField();

    // Counters the actor keeps; effects read them as @actor.counters.<key>.value
    schema.counters = defineCountersField();

    // What it is (machine, animal, vampire…: helpers/tags.mjs): a consumable's Use can be limited to
    // the targets with one of its tags. Its traits' tags count too.
    schema.tags = new fields.SetField(new TagField({ required: true, blank: false }), {
      label: game.i18n.localize('SDM.Tag.Label'),
      hint: game.i18n.localize('SDM.Tag.AddHint')
    });

    schema.size = new fields.SchemaField({
      value: new foundry.data.fields.NumberField({ required: true, initial: 1, min: 0 }),
      unit: new foundry.data.fields.StringField({
        required: true,
        initial: SizeUnit.SACKS,
        choices: Object.values(SizeUnit).reduce((acc, key) => {
          acc[key] = game.i18n.localize(CONFIG.SDM.sizeUnits[key]);
          return acc;
        }, {})
      })
    });

    return schema;
  }
}
