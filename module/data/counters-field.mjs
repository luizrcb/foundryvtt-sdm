/** Counters (kills, skulls, hits…) kept by items and actors, keyed by a slug of their name. */
export function defineCountersField() {
  const fields = foundry.data.fields;
  return new fields.TypedObjectField(
    new fields.SchemaField({
      label: new fields.StringField({ required: true, blank: false, initial: 'Counter' }),
      value: new fields.NumberField({ required: true, nullable: false, integer: true, initial: 0, min: 0 }),
      // A number, or a formula read on the item/actor that holds the counter (@item.skill.rank,
      // @actor.level…); blank: no maximum
      max: new fields.StringField({ required: false, nullable: true, blank: true, initial: null }),
      // A number, or a formula read on the item/actor that holds the counter (@item.skill.rank…)
      reset_value: new fields.StringField({ required: false, nullable: true, blank: true, initial: '0' }),
      reset_on_combat_end: new fields.BooleanField({ initial: false }),
      // Also reset at the start of each combat round, at the start of its owner's turn, when its
      // owner rests, when the game date changes (a new day) or when the Referee starts a new session
      reset_each: new fields.StringField({ required: true, blank: true, initial: '', choices: ['', 'round', 'turn', 'rest', 'day', 'session'] }),
      // Can be reset by spending a hero die (Second Chance, Recast: "recharge with a hero die")
      hero_die: new fields.BooleanField({ initial: false }),
      // Cooldown: back to its reset value N rounds (or its owner's turns) after each use, or after it ran
      // out (blank: none); cooldown_left counts down in combat
      // A number, or a formula read on the holder (@item.skill.rank…)
      cooldown: new fields.StringField({ required: false, nullable: true, blank: true, initial: null }),
      cooldown_unit: new fields.StringField({ required: true, blank: false, initial: 'round', choices: ['round', 'turn'] }),
      cooldown_from: new fields.StringField({ required: true, blank: false, initial: 'use', choices: ['use', 'empty'] }),
      cooldown_left: new fields.NumberField({ required: true, nullable: false, integer: true, initial: 0, min: 0 })
    })
  );
}
