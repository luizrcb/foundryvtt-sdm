/**
 * The SSE sound for each sound rule, when the SSE library supplies the defaults.
 *
 * `soundRules.mjs` asks for `SSE_CUES[key]` and resolves it through the SSE catalogue; a rule with no
 * entry (a melee swing, a cut or a thrust SSE has no sound for) keeps its PSFX default. `group` names
 * one exact SSE group; the other cues are facets, so the module picks the group, and the variant
 * comes from the SSE database. A one-shot category cue says `role` so it never lands on a loop.
 *
 * Data only: no Foundry globals, so the table can be checked outside the game.
 */

export const SSE_CUES = {
  // Damage taken. Slashing and piercing stay with PSFX: SSE has no swing or cut.
  'damage.blunt': { group: 'impact.blast_low' },
  'damage.fire': { group: 'fire.burst' },
  'damage.cold': { group: 'ice.shatter' },
  'damage.electric': { group: 'lightning.strike' },
  'damage.acid': { group: 'misc.slime' },
  'damage.radiant': { group: 'laser.heavy' },
  'damage.necrotic': { group: 'aura.drain' },
  'damage.poison': { group: 'misc.slime' },
  'damage.psychic': { group: 'psychedelic.reality' },
  'damage.sonic': { group: 'ambience.thunder' },
  'damage.stuckforce': { group: 'fantasy.blast' },

  // Weapons: only what SSE knows. Melee swings, the bow and the thrown stone stay with PSFX.
  'weapon.melee.energy': { group: 'energy.charge' },
  'weapon.ranged.gun': { category: 'firearm', role: 'shot' },
  'weapon.ranged.laser': { category: 'laser', role: 'shot', tech: 'fantascience' },
  'weapon.ranged.oldtech': { category: 'laser', role: 'shot', tech: 'oldtech' },
  'weapon.ranged.bomb': { category: 'explosive', role: 'impact' },
  'weapon.ranged.flask': { group: 'glass.break' },

  // A theme's cast and its impact
  'theme.fire.cast': { group: 'fantasy.fire' },
  'theme.fire.impact': { group: 'fire.burst' },
  'theme.cold.cast': { group: 'ice.freeze' },
  'theme.cold.impact': { group: 'ice.shatter' },
  'theme.acid.cast': { group: 'misc.slime' },
  'theme.acid.impact': { group: 'misc.slime' },
  'theme.poison.cast': { group: 'fantasy.enchant' },
  'theme.poison.impact': { group: 'misc.slime' },
  'theme.electric.cast': { group: 'lightning.charge' },
  'theme.electric.impact': { group: 'lightning.strike' },
  'theme.radiant.cast': { group: 'angelic.light' },
  'theme.radiant.impact': { group: 'laser.beam' },
  'theme.necrotic.cast': { group: 'undead.ghost' },
  'theme.necrotic.impact': { group: 'aura.drain' },
  'theme.psychic.cast': { group: 'psychedelic.swirl' },
  'theme.psychic.impact': { group: 'psychedelic.reality' },
  'theme.void.cast': { group: 'dream.nightmare' },
  'theme.void.impact': { group: 'ufo.warp' },
  'theme.healing.cast': { group: 'angelic.light' },
  'theme.healing.impact': { group: 'potion.drink' },
  'theme.physical.cast': { group: 'fantasy.cast' },
  'theme.physical.impact': { group: 'impact.blast_low' },
  'theme.tech.cast': { group: 'energy.charge' },
  'theme.tech.impact': { group: 'energy.zap' },
  'theme.nature.cast': { group: 'nature.druid' },
  'theme.nature.impact': { group: 'nature.vines' },

  // The moments no item drives
  'moment.splash': { group: 'water.splash' },
  'moment.deploy': { group: 'fantasy.portal' },
  'moment.recall': { group: 'technomagic.teleport' },
  'moment.deployRide': { group: 'footsteps.grass' },
  'moment.recallRide': { group: 'footsteps.grass' },
  'moment.deployVehicle': { group: 'vehicle.thruster' },
  'moment.recallVehicle': { group: 'door.close' },
  'moment.light': { group: 'light.ignite' },
  'moment.sparkle': { group: 'aura.shimmer' },
  'moment.heal': { group: 'angelic.light' },
  'moment.noosphereEnter': { group: 'dream.ambient' },
  'moment.noosphereLeave': { group: 'dream.lucid' },
  'moment.formTake': { group: 'shapeshift.morph' },
  'moment.formEnd': { group: 'shapeshift.morph' },
  'moment.summon': { group: 'fantasy.portal' },
  'moment.raise': { group: 'undead.skeleton' },
  'moment.dismiss': { group: 'ufo.warp' },
  'moment.dismissRaised': { group: 'undead.ghost' }
};
