/**
 * Content importer: book text → document data. Entry point for the importer app; pure (no Foundry
 * globals), so the parsers can be tested in Node.
 */
import { normalizeText } from './normalize.mjs';
import { parseGear } from './gear.mjs';
import { parsePowers } from './powers.mjs';
import { parseTraits } from './traits.mjs';
import { parseNpcs, parseShorthand } from './npcs.mjs';
import { tableHint } from './rows.mjs';
import { fromEnglish, toEnglish } from './portuguese.mjs';

/** Content types the importer offers: key → document name and the folder type. */
export const IMPORT_TYPES = {
  weapon: 'Item',
  armor: 'Item',
  ward: 'Item',
  gear: 'Item',
  consumable: 'Item',
  augment: 'Item',
  kit: 'Item',
  power: 'Item',
  trait: 'Item',
  burden: 'Item',
  ride: 'Item',
  vehicle: 'Item',
  mount: 'Item',
  npc: 'Actor',
  npcShorthand: 'Actor'
};

/** Gear types a row can be switched between in the preview. */
export const GEAR_TYPES = ['weapon', 'armor', 'ward', 'gear', 'consumable', 'augment'];

/** Ride types a row can be switched between (a ride table holds mounts and vehicles). */
export const RIDE_TYPES = ['vehicle', 'mount'];

/**
 * Parse pasted text. Returns [{ documentName, data, warnings, summary, type }]: data is ready for
 * Item.create / Actor.create (plus a folder).
 */
export function parseImport(text, type, { multiple = true } = {}) {
  const normalized = normalizeText(text);
  if (!normalized) return [];
  // Portuguese is read as the English the parsers know; the written words come back afterwards
  const { text: clean, pairs } = toEnglish(normalized);
  let results;
  switch (type) {
    case 'weapon':
    case 'armor':
    case 'ward':
    case 'gear':
    case 'consumable':
    case 'augment':
    case 'kit':
    case 'ride':
    case 'vehicle':
    case 'mount':
      results = parseGear(clean, type, { multiple });
      break;
    case 'power':
      results = parsePowers(clean, { multiple });
      break;
    case 'trait':
    case 'burden':
      results = parseTraits(clean, type, { multiple });
      break;
    case 'npc':
      results = parseNpcs(clean, { multiple });
      break;
    case 'npcShorthand':
      results = parseShorthand(clean, { multiple });
      break;
    default:
      results = [];
  }
  results = fromEnglish(results, pairs);
  return results.map(r => {
    // The preview's kind is what will actually be created: an armor row that the book prints as only
    // a ward becomes a ward item
    if (RIDE_TYPES.includes(r.data?.type)) return { ...r, type: r.data.type };
    const gearType = r.documentName === 'Item' ? r.data?.system?.type : '';
    if (GEAR_TYPES.includes(gearType)) return { ...r, type: gearType };
    return { ...r, type: GEAR_TYPES.includes(r.kind) ? r.kind : type };
  });
}

/** The content type a "→ Weapons: VLG p68" pointer in the text suggests (blank: none). */
export function suggestedType(text) {
  const hint = tableHint(text);
  return { weapon: 'weapon', armor: 'armor', ride: 'ride', consumable: 'consumable', gear: 'gear', ward: 'ward', trait: 'trait' }[hint] ?? '';
}

export { normalizeText };
