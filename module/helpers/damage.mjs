/**
 * Optional damage types (SDM.damageTypes): a damage roll's type comes from its item — a weapon's
 * damage, a power's — or, for the NPC's own damage, from the actor (system.damage_type). Blank: no
 * type, and the target's resistances are left alone (the behaviour before types existed).
 */

/** The power an item rolls: an album's current one, else the item's own. */
export function currentPowerOf(item) {
  if (!item) return null;
  const powers = item.system?.powers;
  if (Array.isArray(powers) && powers.length) return powers[item.system.powers_current_index || 0] ?? powers[0];
  return item.system?.power ?? null;
}

/**
 * What an item's damage is: its weapon's, or its power's (`power`: the roll is the power, not the
 * weapon). `{ type: '', ignores: '' }` when it has none.
 */
export function damageKindOfItem(item, { power = false } = {}) {
  if (!item) return { type: '', ignores: '' };
  const weapon = power ? null : item.system?.weapon?.damage;
  const source = weapon ?? currentPowerOf(item);
  return {
    type: `${source?.type ?? source?.damage_type ?? ''}`,
    ignores: `${source?.ignores ?? ''}`
  };
}

/** The type, and what it ignores, of a roll (SdmRoll): its item's, else the NPC's own damage. */
export function damageKindOfRoll(roll) {
  if (roll?.item) return damageKindOfItem(roll.item, { power: roll.type === 'power' || roll.type === 'power_album' });
  if (roll?.actor?.type === 'npc') return { type: `${roll.actor.system?.damage_type ?? ''}`, ignores: '' };
  return { type: '', ignores: '' };
}
