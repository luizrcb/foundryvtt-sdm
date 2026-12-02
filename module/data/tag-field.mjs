/**
 * A creature tag in a list (system.tags, a Use's targets, a trigger's targets…): always saved in lower
 * case, spaces to dashes, whatever was typed or imported ("Undead" → "undead", "Glass Golem" →
 * "glass-golem"). Old data is cleaned the same way when it loads.
 */
export class TagField extends foundry.data.fields.StringField {
  _cleanType(value, options) {
    const clean = super._cleanType(value, options);
    return typeof clean === 'string' ? clean.trim().toLowerCase().replace(/\s+/g, '-') : clean;
  }
}
