/**
 * What resists a damage type (SDM.damageTypes, SDM.damageGroups): on an item (gear while readied,
 * traits) and on an active effect. An actor's own resistances are the sum of the two
 * (helpers/damage.mjs): it has no field of its own.
 */

/** The modes, most protective first: a target with more than one for the same type keeps this one. */
export const RESISTANCE_MODES = ['immune', 'minimum', 'half', 'double'];

export function defineResistancesField() {
  const fields = foundry.data.fields;
  const modes = (label, hint) =>
    new fields.SetField(new fields.StringField({ required: true, blank: false }), {
      label: game.i18n.localize(label),
      hint: game.i18n.localize(hint)
    });
  return new fields.SchemaField({
    immune: modes('SDM.ResistanceMode.immune', 'SDM.Resistance.immuneHint'),
    minimum: modes('SDM.ResistanceMode.minimum', 'SDM.Resistance.minimumHint'),
    half: modes('SDM.ResistanceMode.half', 'SDM.Resistance.halfHint'),
    double: modes('SDM.ResistanceMode.double', 'SDM.Resistance.doubleHint'),
    // Only against hazards (a hazard region, a lingering area, an aura's damage each round): a sealed
    // suit ignores radiation and gas around it, not a laser shot
    hazards: new fields.BooleanField({
      required: true,
      initial: false,
      label: game.i18n.localize('SDM.Resistance.hazards'),
      hint: game.i18n.localize('SDM.Resistance.hazardsHint')
    })
  });
}
