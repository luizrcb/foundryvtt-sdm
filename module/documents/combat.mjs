import { GROUP_KEYS, groupKeyOfCombatant } from '../helpers/initiativeGroups.mjs';

/** Group order used to break initiative ties: the party first, then the other sides. */
const GROUP_ORDER = new Map(GROUP_KEYS.map((key, index) => [key, index]));
const UNKNOWN_GROUP = GROUP_KEYS.length;

/** A combatant carrying a readied `slow` weapon (a siege rod, a uranium rod): it goes after the rest. */
const isSlow = combatant => {
  const actor = combatant?.actor;
  return !!actor?.items?.some(
    item => item.type === 'gear' && item.system?.readied && item.system?.features?.has?.('slow')
  );
};

/**
 * Ties are broken by initiative group, not by combatant id: without tie-break decimals two sides
 * can roll the same number, and sorting those by id would interleave their rows in the tracker
 * (and in the turn order) under each other's group band.
 */
export class SdmCombat extends Combat {
  /** @override */
  _sortCombatants(a, b) {
    // Slow gear (the "slow" weapon feature): after the usual order
    const slowA = isSlow(a);
    const slowB = isSlow(b);
    if (slowA !== slowB) return slowA ? 1 : -1;

    const initiativeA = Number.isNumeric(a.initiative) ? a.initiative : -Infinity;
    const initiativeB = Number.isNumeric(b.initiative) ? b.initiative : -Infinity;
    if (initiativeA !== initiativeB) return initiativeB - initiativeA;

    const groupA = GROUP_ORDER.get(groupKeyOfCombatant(a)) ?? UNKNOWN_GROUP;
    const groupB = GROUP_ORDER.get(groupKeyOfCombatant(b)) ?? UNKNOWN_GROUP;
    if (groupA !== groupB) return groupA - groupB;

    return a.id > b.id ? 1 : -1;
  }
}
