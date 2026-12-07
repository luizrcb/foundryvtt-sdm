/**
 * The original example carousing table. It is code, not a compendium document: the app always has a
 * table to roll, and the Referee can point the carousing setting at their own RollTables.
 */
import { $l10n } from '../../helpers/globalUtils.mjs';

export const BUILTIN_TABLE_ID = 'builtin';

const DEFAULT_ROWS = [
  { range: [1, 1], textKey: 'SDM.Carousing.Default.1' },
  { range: [2, 3], textKey: 'SDM.Carousing.Default.2-3' },
  { range: [4, 5], textKey: 'SDM.Carousing.Default.4-5' },
  { range: [6, 8], textKey: 'SDM.Carousing.Default.6-8' },
  { range: [9, 12], textKey: 'SDM.Carousing.Default.9-12' },
  { range: [13, 16], textKey: 'SDM.Carousing.Default.13-16' },
  { range: [17, 19], textKey: 'SDM.Carousing.Default.17-19' },
  { range: [20, 24], textKey: 'SDM.Carousing.Default.20-24' },
  { range: [25, 999], textKey: 'SDM.Carousing.Default.25' }
];

/** A table-like object, so the app and the socket can draw from it without a RollTable document. */
export function builtInCarousingTable() {
  return {
    id: BUILTIN_TABLE_ID,
    uuid: '',
    virtual: true,
    name: $l10n('SDM.Carousing.Default.Name'),
    ability: 'cha',
    costPerDie: 100,
    debtPenalty: -2,
    results: DEFAULT_ROWS.map(row => ({
      range: [...row.range],
      description: $l10n(row.textKey),
      name: '',
      img: null,
      type: 'text',
      weight: 1,
      drawn: false,
      flags: {}
    }))
  };
}
