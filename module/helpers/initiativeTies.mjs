/**
 * Random order for tied initiatives. Without tie-break decimals, sides that rolled the same value
 * are mixed together in a random order (and the order inside each group is random too).
 *
 * The order comes from a seed stored on the combat, so every client and every re-render sorts the
 * same way. A full round roll draws a new seed; a round that keeps its initiatives keeps the seed.
 */

export const INITIATIVE_TIE_SEED = 'initiativeTieSeed';

/** The combat's seed; a combat that never had a group roll falls back to its id. */
export function tieSeedOf(combat) {
  const seed = combat?.getFlag?.('sdm', INITIATIVE_TIE_SEED);
  return typeof seed === 'string' && seed ? seed : `${combat?.id ?? ''}`;
}

/** A new seed for a full round roll. */
export function newTieSeed() {
  return foundry.utils.randomID(16);
}

/** FNV-1a 32-bit hash of the seed and combatant id. */
function hash(text) {
  let value = 0x811c9dc5;
  for (let index = 0; index < text.length; index++) {
    value ^= text.charCodeAt(index);
    value = Math.imul(value, 0x01000193);
  }
  return value >>> 0;
}

/** The stable random sort key of a combatant within its combat's tied initiatives. */
export function tieKeyOf(combat, combatant) {
  return hash(`${tieSeedOf(combat)}:${combatant?.id ?? ''}`);
}
