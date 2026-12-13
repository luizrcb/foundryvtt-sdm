/**
 * Visual themes: the small table that turns a damage or effect kind (fire, cold, healing…) into
 * JB2A animations, and guesses an item's theme from its name, description and categories.
 *
 * Every path below is a JB2A free entry (validated against JB2A 0.9.4): with the free module alone
 * they all exist; with the Patreon module they are still there. The animations are played through
 * Sequencer or through Automated Animations' custom paths (integrations/).
 *
 * No Foundry globals here: tools/build-animations.mjs imports this file too.
 */

/** Theme keys, in the order the sheets offer them ('' first: guess from the text). */
export const VISUAL_THEMES = [
  'fire',
  'cold',
  'acid',
  'poison',
  'electric',
  'radiant',
  'necrotic',
  'psychic',
  'void',
  'healing',
  'physical',
  'tech',
  'nature'
];

/**
 * Per theme: the looping effect (lasting areas, aura rings), the burst (area, a hit), the projectile,
 * the small impact (damage taken, hazard) and the cast on the token (buffs). `tint` colors assets that
 * are drawn in greys/whites, so one asset serves several themes.
 */
export const THEME_ASSETS = {
  fire: {
    loop: 'jb2a.fireball.loop_no_debris.orange',
    burst: 'jb2a.fireball.explosion.orange',
    projectile: 'jb2a.fireball.beam.orange.30ft',
    impact: 'jb2a.impact.010.orange',
    cast: 'jb2a.cast_generic.fire.01.orange.0',
    tint: '#ff7a1a'
  },
  cold: {
    loop: 'jb2a.ice_spikes.radial.loop.white',
    burst: 'jb2a.ice_spikes.radial.burst.white',
    projectile: 'jb2a.spell_projectile.ice_shard.blue.30ft',
    impact: 'jb2a.impact.001.blue',
    cast: 'jb2a.cast_generic.02.blue.0',
    tint: '#9fe8ff'
  },
  acid: {
    loop: 'jb2a.fumes.04.loop.grey.0',
    burst: 'jb2a.liquid.splash02.red',
    projectile: 'jb2a.liquid.blob.blue',
    impact: 'jb2a.impact.006.yellow',
    cast: 'jb2a.cast_generic.earth.01.browngreen.0',
    tint: '#a8d92b'
  },
  poison: {
    loop: 'jb2a.fumes.04.loop.grey.0',
    burst: 'jb2a.fog_cloud.01.white',
    projectile: 'jb2a.liquid.blob.blue',
    impact: 'jb2a.impact.006.yellow',
    cast: 'jb2a.cast_generic.earth.01.browngreen.0',
    tint: '#7fbf3f'
  },
  electric: {
    loop: 'jb2a.static_electricity.03.blue',
    burst: 'jb2a.lightning_strike.blue.0',
    projectile: 'jb2a.energy_beam.normal.blue.01.30ft',
    impact: 'jb2a.impact.002.blue',
    cast: 'jb2a.cast_generic.03.blue.0',
    tint: '#7fd4ff'
  },
  radiant: {
    loop: 'jb2a.twinkling_stars.points08.orange',
    burst: 'jb2a.sacred_flame.target.yellow',
    // Radiant is light, lasers and radiation: a laser shot, not a holy bolt
    projectile: 'jb2a.lasershot.green.30ft',
    impact: 'jb2a.impact.006.yellow',
    cast: 'jb2a.cast_generic.01.yellow.0',
    tint: '#ffe08a'
  },
  necrotic: {
    loop: 'jb2a.fumes.04.loop.grey.0',
    burst: 'jb2a.toll_the_dead.green.shockwave',
    projectile: 'jb2a.eldritch_blast.purple.30ft',
    impact: 'jb2a.impact.003.blue',
    cast: 'jb2a.cast_generic.03.blue.0',
    tint: '#9a6bb5'
  },
  psychic: {
    loop: 'jb2a.particle_burst.01.circle.bluepurple',
    burst: 'jb2a.shatter.blue',
    projectile: 'jb2a.energy_strands.range.standard.purple.01.30ft',
    impact: 'jb2a.impact.002.blue',
    cast: 'jb2a.cast_generic.03.blue.0',
    tint: '#c68cff'
  },
  void: {
    loop: 'jb2a.fog_cloud.01.white',
    burst: 'jb2a.explosion.04.blue',
    projectile: 'jb2a.eldritch_blast.purple.30ft',
    impact: 'jb2a.impact.003.blue',
    cast: 'jb2a.cast_generic.03.blue.0',
    tint: '#5b3a8c'
  },
  healing: {
    loop: 'jb2a.healing_generic.loop.greenorange',
    burst: 'jb2a.healing_generic.200px.green',
    projectile: 'jb2a.guiding_bolt.01.blueyellow.30ft',
    impact: 'jb2a.healing_generic.200px.green',
    cast: 'jb2a.healing_generic.400px.green',
    tint: '#7dffa8'
  },
  physical: {
    loop: 'jb2a.smoke.plumes_loop.01.grey.0',
    burst: 'jb2a.impact.005.orange',
    projectile: 'jb2a.ranged.01.projectile.01.dark_orange.30ft',
    impact: 'jb2a.impact.005.orange',
    cast: 'jb2a.cast_generic.01.yellow.0',
    tint: '#e8d6b0'
  },
  tech: {
    loop: 'jb2a.energy_field.01.blue',
    burst: 'jb2a.explosion.03.blueyellow',
    projectile: 'jb2a.lasershot.green.30ft',
    impact: 'jb2a.impact.001.blue',
    cast: 'jb2a.static_electricity.01.blue',
    tint: '#63e0ff'
  },
  nature: {
    loop: 'jb2a.swirling_leaves.loop.01.green.0',
    burst: 'jb2a.entangle.green',
    projectile: 'jb2a.swirling_leaves.ranged.greenorange.30ft',
    impact: 'jb2a.impact.006.yellow',
    cast: 'jb2a.cast_generic.earth.01.browngreen.0',
    tint: '#9ed36a'
  }
};

/** Melee and ranged weapon animations by what the weapon is (name and features). */
export const WEAPON_ASSETS = {
  melee: {
    sword: 'jb2a.shortsword.melee.01.white.0',
    axe: 'jb2a.greataxe.melee.standard.white',
    blade: 'jb2a.falchion.melee.01.white.0',
    club: 'jb2a.club.melee.01.white.0',
    hammer: 'jb2a.hammer.melee.01.white.0',
    mace: 'jb2a.mace.melee.01.white.0',
    spear: 'jb2a.spear.melee.01.white.0',
    dagger: 'jb2a.dagger.melee.02.white',
    staff: 'jb2a.quarterstaff.melee.01.white.0',
    unarmed: 'jb2a.unarmed_strike.physical.01.blue',
    claw: 'jb2a.melee_generic.creature_attack.claw.001.red.0',
    fist: 'jb2a.melee_generic.creature_attack.fist.001.red.0',
    slash: 'jb2a.melee_generic.slash.01.orange.0',
    // An energy blade, a beam-lance, a shock mace
    energy: 'jb2a.energy_attack.01.blue.0'
  },
  ranged: {
    gun: 'jb2a.bullet.01.orange.30ft',
    // Oldtech and fantascience: Long Ago machinery that looks almost magical — a bolt of light, never a bullet
    oldtech: 'jb2a.guiding_bolt.01.blueyellow.30ft',
    arrow: 'jb2a.arrow.physical.white.01.30ft',
    laser: 'jb2a.lasershot.green.30ft',
    bomb: 'jb2a.throwable.throw.bomb.01.black.30ft',
    flask: 'jb2a.throwable.throw.flask.01.orange.30ft',
    thrown: 'jb2a.throwable.throw.flask.01.orange.30ft',
    generic: 'jb2a.ranged.01.projectile.01.dark_orange.30ft'
  }
};

/** Sequencer paths for the moments no item drives (deploy, recall, a light, a sparkle). */
export const MOMENT_ASSETS = {
  deploy: 'jb2a.smoke.puff.centered.grey.0',
  recall: 'jb2a.teleport.01.blue',
  light: 'jb2a.twinkling_stars.points05.orange',
  sparkle: 'jb2a.twinkling_stars.points05.white',
  ring: 'jb2a.aura_themed.01.outward.loop.nature.01.green'
};

/**
 * PSFX (Peri's Sound Effects, free) paths, by theme: the cast (a spell leaving the hand), the impact
 * (a burst or a hit) and the weapon sounds. PSFX registers its files as Sequencer entries, so these
 * paths pick a random variant of the recorded group. Empty when PSFX isn't installed: the visual
 * integrations only add sounds then (visualThemes has no Foundry dependency).
 */
export const THEME_SOUNDS = {
  fire: { cast: 'psfx.casting.fire.001', impact: 'psfx.impacts.magicaleffects.fire' },
  cold: { cast: 'psfx.casting.water.001', impact: 'psfx.impacts.magicaleffects.cold' },
  acid: {
    cast: 'psfx.casting.earth.001',
    impact: 'psfx.impacts.magicaleffects.generic.002.001'
  },
  poison: {
    cast: 'psfx.casting.earth.001',
    impact: 'psfx.impacts.magicaleffects.generic.002.001'
  },
  electric: {
    cast: 'psfx.3rd-level-spells.call-lightning.v1.cast',
    impact: 'psfx.impacts.magicaleffects.lightning'
  },
  radiant: {
    cast: 'psfx.casting.generic.001',
    impact: 'psfx.impacts.magicaleffects.generic.002.001'
  },
  necrotic: {
    cast: 'psfx.casting.generic.002.001',
    impact: 'psfx.impacts.magicaleffects.necrotic'
  },
  psychic: {
    cast: 'psfx.casting.generic-v2.001.01',
    impact: 'psfx.impacts.magicaleffects.psychic'
  },
  void: { cast: 'psfx.casting.generic.001', impact: 'psfx.impacts.magicaleffects.necrotic' },
  healing: { cast: 'psfx.1st-level-spells.bless.v1.003', impact: 'psfx.1st-level-spells.cure-wounds.v1.001' },
  physical: { cast: 'psfx.casting.generic.001', impact: 'psfx.impacts.bludgeoning.v1' },
  tech: {
    cast: 'psfx.casting.sound.001',
    impact: 'psfx.impacts.magicaleffects.lightning'
  },
  nature: { cast: 'psfx.casting.earth.001', impact: 'psfx.impacts.slashing.v1' }
};

/**
 * Each damage type's hit (PSFX), first choice first: so types that share a theme (acid, poison and
 * radiant; psychic and sonic; necrotic and stuckforce) or have none (the physical ones) still sound
 * apart. Fire, cold, electric and psychic keep their theme's impact. Radiant (lasers, radiation) is a
 * crackling beam; stuckforce, solid force shards, the hard thud of a force bolt.
 */
export const DAMAGE_SOUNDS = {
  blunt: ['psfx.impacts.bludgeoning.v1'],
  slashing: ['psfx.impacts.slashing.v1'],
  piercing: ['psfx.weapon-attacks.spear.v1'],
  acid: ['psfx.cantrips.acid-splash.v1.05ft'],
  poison: ['psfx.cantrips.poison-spray.v1'],
  // A cold, ghostly touch (five takes), else PSFX's necrotic hit
  necrotic: ['psfx.cantrips.chill-touch.v1.001', 'psfx.cantrips.chill-touch.v1.001.01', 'psfx.impacts.magicaleffects.necrotic'],
  sonic: ['psfx.cantrips.thunderclap.v1'],
  radiant: ['psfx.cantrips.eldritch-blast.v1'],
  stuckforce: ['psfx.1st-level-spells.magic-missile.v1', 'psfx.1st-level-spells.magic-missile']
};

/** A damage type's hit sounds, best first ([] for a type without its own: its theme's then). */
export function damageSounds(type) {
  return DAMAGE_SOUNDS[`${type ?? ''}`.trim()] ?? [];
}

/** Weapon sounds by what the weapon is; melee swings and ranged shots. */
export const WEAPON_SOUNDS = {
  melee: {
    sword: 'psfx.weapon-attacks.sword.v1',
    spear: 'psfx.weapon-attacks.spear.v1',
    dagger: 'psfx.weapon-attacks.sword.v1',
    axe: 'psfx.weapon-swooshes.heavy.v1.group01',
    hammer: 'psfx.weapon-swooshes.heavy.v1.group01',
    mace: 'psfx.weapon-swooshes.heavy.v1.group01',
    club: 'psfx.weapon-swooshes.heavy.v1.group01',
    staff: 'psfx.weapon-swooshes.light.v1.group01',
    unarmed: 'psfx.weapon-swooshes.light.v1.group01',
    claw: 'psfx.weapon-swooshes.light.v1.group01',
    fist: 'psfx.weapon-swooshes.light.v1.group01',
    slash: 'psfx.weapon-swooshes.light.v1.group01',
    energy: 'psfx.impacts.magicaleffects.lightning'
  },
  ranged: {
    gun: 'psfx.ranged-weapons.guns.single-fire.revolver',
    arrow: 'psfx.ranged-weapons.longbow.v1.30ft',
    // Energy shots hum and crackle; only powder guns go bang. Fantascience (lasers) hums; oldtech,
    // Long Ago machinery, crackles
    laser: 'psfx.casting.sound.001',
    oldtech: 'psfx.cantrips.shocking-grasp.v1',
    bomb: 'psfx.weapon-swooshes.heavy.v1.group01',
    flask: 'psfx.weapon-swooshes.light.v1.group01',
    thrown: 'psfx.weapon-swooshes.light.v1.group01',
    generic: 'psfx.weapon-swooshes.light.v1.group01'
  }
};

/** The PSFX moments no item drives: a splash, deploy, recall, a light, an aura sparkle. */
export const MOMENT_SOUNDS = {
  splash: 'psfx.impacts.bludgeoning.v1',
  deploy: 'psfx.casting.generic.001',
  recall: 'psfx.casting.generic.001',
  deployRide: 'psfx.creature.movement.footsteps.outdoors.001.single',
  recallRide: 'psfx.creature.movement.footsteps.outdoors.001.single',
  deployVehicle: 'psfx.ranged-weapons.guns.prepare.revolver',
  recallVehicle: 'psfx.ranged-weapons.guns.prepare.revolver',
  light: 'psfx.casting.on-token.001',
  lightOn: '',
  lightOff: '',
  sparkle: 'psfx.casting.on-token.001',
  heal: 'psfx.1st-level-spells.cure-wounds.v1.001',
  noosphereEnter: 'psfx.casting.generic-v2.001.01',
  noosphereLeave: 'psfx.casting.generic.001',
  formTake: 'psfx.casting.generic-v2.001.01',
  formEnd: 'psfx.casting.generic.001',
  summon: 'psfx.casting.on-token.001',
  raise: 'psfx.impacts.magicaleffects.necrotic',
  dismiss: 'psfx.casting.generic.002.001',
  dismissRaised: 'psfx.impacts.magicaleffects.necrotic',
  // The moments the rules could already name, now with a fixed row too (empty: no sound)
  attack: '',
  cast: '',
  use: '',
  area: '',
  aura: '',
  ambient: '',
  hazard: '',
  // Newer moments: no sound until the Referee gives them one (Sound rules or the item's Sound tab)
  recharge: '',
  repair: '',
  break: '',
  notch: '',
  runningLow: '',
  runOut: '',
  rest: '',
  levelUp: '',
  upgrade: '',
  consumeSupply: '',
  equip: ''
};

/** A moment's key for an item's wear (its Sound tab and the fixed rows share the names). */
export const WEAR_MOMENTS = {
  recharge: 'recharge',
  repair: 'repair',
  repair_full: 'repair',
  notch: 'notch',
  break: 'break',
  running_low: 'runningLow',
  run_out: 'runOut'
};

/**
 * Hand-picked effects with a lasting visual: auras that show their reach and effects that damage or
 * heal each round (Radiant Bones, Burning Aura, Bad Air…). `loop` is a Sequencer path; `sound` plays
 * once when the effect is applied.
 */
export const EFFECT_ASSETS = {
  "Warden's Pall": {
    loop: 'jb2a.aura_themed.01.outward.loop.metal.01.grey',
    tint: '#6b4fbf',
    sound: 'psfx.casting.generic.001'
  },
  'Empathy Link': {
    loop: 'jb2a.aura_themed.01.outward.loop.nature.01.green',
    sound: 'psfx.casting.on-token.001'
  },
  'Ally Defense Bonus': { sound: 'psfx.casting.on-token.001' },
  'Bad Air': {
    loop: 'jb2a.fumes.04.loop.grey.0',
    tint: '#7c9a3a',
    sound: 'psfx.casting.earth.001'
  },
  'Burning Aura': {
    loop: 'jb2a.fireball.loop_no_debris.orange',
    sound: 'psfx.casting.fire.001'
  },
  'Radiant Bones (unclothed)': {
    loop: 'jb2a.fumes.04.loop.grey.0',
    tint: '#cfe8a8',
    sound: 'psfx.casting.generic.001'
  },
  Irresistible: {
    loop: 'jb2a.energy_field.01.blue',
    sound: 'psfx.casting.generic-v2.001.01'
  },
  Regenerates: {
    loop: 'jb2a.healing_generic.loop.greenorange',
    sound: 'psfx.casting.on-token.001'
  },
  'Hive Link': { loop: 'jb2a.energy_strands.overlay.blue.01', sound: 'psfx.casting.generic.001' }
};

/** A named effect's hand-picked visual and sound, or null. */
export function effectAsset(name) {
  return EFFECT_ASSETS[`${name ?? ''}`.trim()] ?? null;
}

/** A theme's sounds (a known theme, else physical). */
export function themeSounds(theme) {
  return THEME_SOUNDS[theme] ?? THEME_SOUNDS.physical;
}

/**
 * The damage type an item declares (its weapon's, else its power's, an album's current one). The
 * same as helpers/damage.mjs#declaredDamageType, kept here so this file needs no other module.
 */
function itemDamageType(item) {
  const powers = item?.system?.powers;
  const power =
    Array.isArray(powers) && powers.length ? powers[item.system.powers_current_index || 0] ?? powers[0] : item?.system?.power;
  return `${item?.system?.weapon?.damage?.type || power?.damage_type || ''}`;
}

/** An item's own sound for a moment: its new `sounds` flag, else the older field it replaced. */
export function itemSoundValue(item, key, legacy = '') {
  const sounds = item?.getFlag?.('sdm', 'sounds') ?? {};
  return `${sounds?.[key] ?? ''}`.trim() || `${legacy ? item?.getFlag?.('sdm', legacy) ?? '' : ''}`.trim();
}

/** What an item brings to a life change's sound: its name, its theme, its own Sound, and its damage. */
export function itemEffectSource(item) {
  if (!item) return '';
  const damageType = itemDamageType(item);
  return {
    name: `${item.name ?? ''}`.trim(),
    // Its own theme; else, for a power with no damage type to go by, the one its name, text and
    // categories say (an older copy of a fire power still burns). Not a weapon's: its text can name
    // every kind of attack (Unarmed Damage), and its sound comes from its type or name
    theme: `${item.system?.visualTheme ?? ''}`.trim() || (damageType || !isPowerItem(item) ? '' : itemTextTheme(item)),
    sound: itemSoundValue(item, 'attack', 'visualSound'),
    // Its own damage sound (empty: the Sound above is used)
    damageSound: itemSoundValue(item, 'damage', 'visualSoundDamage'),
    // What its damage is: the look of the impact it causes
    damageType,
    // What the item is, for the sound rules (a natural weapon strikes like a claw)
    kind: itemKind(item),
    features: [...(item.system?.features ?? [])].map(String)
  };
}

/** A power, or an album of them (what a power's damage roll comes from). */
function isPowerItem(item) {
  const powers = item?.system?.powers;
  return item?.system?.type === 'power' || (Array.isArray(powers) && powers.length > 0);
}

/** The English name a translated (Babele) copy still carries, or ''. */
export function itemOriginalName(item) {
  return `${item?.flags?.babele?.originalName ?? ''}`.trim();
}

/** An item's name with the original English one (a translated copy), for the word lists. */
export function nameWithOriginal(item) {
  const name = `${item?.name ?? ''}`.trim();
  const original = itemOriginalName(item);
  return original && original !== name ? `${name} ${original}` : name;
}

/** The theme an item's name, description (its power's) and categories point to, or ''. */
function itemTextTheme(item) {
  const powers = item?.system?.powers;
  const power =
    Array.isArray(powers) && powers.length ? powers[item.system.powers_current_index || 0] ?? powers[0] : item?.system?.power;
  return guessVisualTheme(
    `${nameWithOriginal(item)} ${power?.name ?? ''}`,
    `${item?.system?.description ?? ''} ${power?.description ?? ''}`,
    [...(item?.system?.categories ?? [])],
    { fallback: '' }
  );
}

/**
 * The theme an item plays with: its own Visual theme, else what its damage, categories and text say
 * (its name, the original English one Babele keeps, its description and its power's). `hint` is the
 * actor's own damage type, for an attack with no weapon (an NPC's bite).
 */
export function itemVisualTheme(item, { kind = '', hint = '' } = {}) {
  if (!item) return '';
  const chosen = `${item.system?.visualTheme ?? ''}`.trim();
  if (chosen) return chosen;
  const power =
    kind === 'album'
      ? (item.system?.powers?.[item.system?.powers_current_index] ?? item.system?.powers?.[0])
      : null;
  return guessVisualTheme(
    `${nameWithOriginal(item)} ${power?.name ?? ''}`,
    `${item.system?.description ?? ''} ${power?.description ?? ''}`,
    [...(item.system?.categories ?? [])],
    {
      hint: itemDamageType(item) || hint,
      fallback:
        item.system?.type === 'power' || kind === 'power' || kind === 'album'
          ? 'psychic'
          : 'physical'
    }
  );
}

/** What the guesser takes an item for: 'sword', 'claw', 'gun'… (name, original name, features). */
export function itemKind(item) {
  return weaponKind(nameWithOriginal(item), [...(item?.system?.features ?? [])]);
}

/** A weapon's PSFX path, melee or ranged, by what it is. */
export function weaponSound(kind, ranged = false) {
  const table = ranged ? WEAPON_SOUNDS.ranged : WEAPON_SOUNDS.melee;
  return table[kind] ?? table[ranged ? 'generic' : 'slash'];
}

const HTML = /<[^>]*>/g;

/** The item's text, without HTML tags. */
export function plainText(value) {
  return `${value ?? ''}`.replace(HTML, ' ').replace(/\s+/g, ' ').trim();
}

/** Lowercase without accents: the keyword lists carry the en and pt-BR names. */
function matchText(value) {
  return `${value ?? ''}`
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();
}

// Keywords, strongest first. The first theme whose word appears wins; categories are checked before
// the free text (a power filed under "healing" is healing even when its text mentions fire). Words
// are matched without accents, so the pt-BR names the compendium brings ("Bola de Fogo") match too.
const THEME_WORDS = [
  [
    'necrotic',
    [
      'necro',
      'undead',
      'death',
      'dead',
      'corpse',
      'bone',
      'skeleton',
      'grave',
      'ghost',
      'wraith',
      'soul',
      'vampire',
      'morte',
      'morto',
      // A whole word: a prefix would catch "Mortar"
      'morta\\b',
      'cadaver',
      'osso',
      'ossos',
      'esqueleto',
      'tumulo',
      'tumba',
      'fantasma',
      'espectro',
      'alma',
      'vampiro',
      'vampirico',
      'vampirica',
      'putrefacao',
      'podridao',
      'podridoes',
      'podre',
      'podres',
      'decomposicao',
      'decomposicoes'
    ]
  ],
  [
    'fire',
    [
      'fire',
      'flame',
      'pyre',
      'burn',
      'ember',
      'inferno',
      'blaze',
      'lava',
      'magma',
      'furnace',
      'solar',
      'scorch',
      'fogo',
      'chama',
      'chamas',
      'chamejante',
      'incendio',
      'queimar',
      'queimadura',
      'brasa',
      'brasas',
      'fornalha',
      'arder',
      'piro'
    ]
  ],
  [
    'cold',
    [
      'ice',
      'frost',
      'cold',
      'snow',
      'freeze',
      'glacial',
      'cryo',
      'chill',
      'gelo',
      'frio',
      'gelado',
      'gelada',
      'gelido',
      'gelida',
      'neve',
      'congelar',
      'congelante',
      'geada',
      'nevasca',
      'criogenico',
      'inverno'
    ]
  ],
  [
    'electric',
    [
      'lightning',
      'thunder',
      'electric',
      'shock',
      'spark',
      'voltaic',
      'storm',
      'raio',
      'raios',
      'relampago',
      'trovao',
      'eletrico',
      'eletricidade',
      'choque',
      'faisca',
      'tempestade'
    ]
  ],
  [
    'acid',
    ['acid', 'corrosive', 'corrode', 'dissolve', 'melt', 'acido', 'acida', 'corrosivo', 'corroer', 'derreter']
  ],
  [
    'poison',
    [
      'poison',
      'venom',
      'toxic',
      'gas',
      'fume',
      'miasma',
      'plague',
      'blight',
      'rot',
      'veneno',
      'venenoso',
      'venenosa',
      'toxico',
      'toxina',
      'gases',
      'fumaca',
      'peste',
      'praga'
    ]
  ],
  [
    'radiant',
    ['radiant', 'radiante']
  ],
  [
    'psychic',
    [
      'psychic',
      'mind',
      'mental',
      'dream',
      'illusion',
      'brain',
      'thought',
      'nightmare',
      'psiquico',
      'psiquica',
      'mente',
      'sonho',
      'ilusao',
      'cerebro',
      'pensamento',
      'pesadelo',
      'telepatia'
    ]
  ],
  [
    'void',
    [
      'void',
      'daemon',
      'abyss',
      'dimensional',
      'gate',
      'gravity',
      'nothing',
      'vazio',
      'vazia',
      'abismo',
      'portal',
      'gravidade',
      'demonio'
    ]
  ],
  [
    'healing',
    [
      'heal',
      'cure',
      'mend',
      'restorative',
      'regeneration',
      'regen',
      'salve',
      'bandage',
      'cura',
      'curar',
      'sarar',
      'restaurador',
      'restauradora',
      'regeneracao',
      'regenerar',
      'bandagem',
      'atadura',
      'vitalidade'
    ]
  ],
  [
    'tech',
    [
      'tech',
      'machine',
      'laser',
      'cyber',
      'plasma',
      'robot',
      'mech',
      'electronic',
      'magielectronic',
      'circuit',
      'tecnologia',
      'tecnologico',
      'maquina',
      'cibernetico',
      'ciber',
      'robo',
      'mecanico',
      'eletronico',
      'circuito',
      'magieletronico'
    ]
  ],
  [
    'nature',
    [
      'nature',
      'plant',
      'leaf',
      'leaves',
      'vine',
      'thorn',
      'wood',
      'forest',
      'moss',
      'earth',
      'stone',
      'rock',
      'root',
      'natureza',
      'planta',
      'plantas',
      'folha',
      'folhas',
      'vinha',
      'videira',
      'espinho',
      'espinhos',
      'madeira',
      'floresta',
      'musgo',
      'terra',
      'pedra',
      'rocha',
      'raiz',
      'raizes',
      'cipo',
      'selvagem'
    ]
  ]
];

const CATEGORY_THEMES = {
  burn: 'fire',
  poison: 'poison',
  undead: 'necrotic',
  ghost: 'necrotic',
  vampire: 'necrotic',
  healing: 'healing',
  regeneration: 'healing',
  relife: 'healing',
  machine: 'tech',
  magielectronics: 'tech',
  glowing: 'radiant',
  void: 'void',
  vome: 'void',
  daemon: 'void',
  gravity: 'void',
  time: 'void',
  illusion: 'psychic',
  nightmare: 'psychic',
  confusion: 'psychic',
  plant: 'nature',
  animal: 'nature',
  frost: 'cold',
  ice: 'cold'
};

/**
 * Damage types that are a look of their own (SDM.damageTypes). The physical ones are not: a mace
 * and a sword look like what they are, the theme of the weapon itself.
 */
export const DAMAGE_THEMES = {
  fire: 'fire',
  cold: 'cold',
  electric: 'electric',
  acid: 'acid',
  radiant: 'radiant',
  necrotic: 'necrotic',
  poison: 'poison',
  psychic: 'psychic',
  sonic: 'psychic',
  stuckforce: 'void'
};

/** The theme a damage type asks for ('' for a physical one, or none). */
export function damageTheme(type) {
  return DAMAGE_THEMES[`${type ?? ''}`.trim()] ?? '';
}

/**
 * Categories that make a weapon energy by themselves (the sheet's Categories).
 */
const ENERGY_CATEGORIES = ['magielectronics', 'glowing', 'light', 'desintegrate', 'gravity', 'stun'];

/**
 * How a weapon's attack looks and sounds when it is not a plain blade, bow or powder gun: 'energy' (a
 * beam, a blade of light, fantascience or magielectronics), 'tech' (oldtech machinery), or ''.
 * What it deals never decides: a necrotic axe is still an axe (its damage only gives the impact).
 */
export function weaponEnergy(item) {
  if (!item) return '';
  // A blaster, a beam, a ray: the name already says what it is
  if (itemKind(item) === 'laser') return 'energy';
  if (/\b(?:energ|plasma|shock|choque)/.test(matchText(nameWithOriginal(item)))) return 'energy';
  const categories = [...(item?.system?.categories ?? [])].map(String);
  if (categories.some(category => ENERGY_CATEGORIES.includes(category))) return 'energy';
  const features = item?.system?.features;
  const has = feature => (features?.has ? features.has(feature) : [...(features ?? [])].includes(feature));
  // Fantascience is high magic (a spell's hum), not machinery; only Long Ago machinery crackles
  return has('oldtech') ? 'tech' : has('fantascience') ? 'energy' : '';
}

/**
 * The kind a weapon's attack sounds as: an energy weapon hums (machinery crackles, oldtech), the others
 * sound as what they are (a sword's swing, a gun's shot). Shared by the sound and its explanation.
 */
export function weaponAttackKind(item, ranged = false) {
  const energy = weaponEnergy(item);
  if (energy) return ranged ? (energy === 'tech' ? 'oldtech' : 'laser') : 'energy';
  return itemKind(item);
}

/** How big a weapon's animation plays on its token: a greataxe or a spear reaches further than a dagger. */
const WEAPON_SCALES = {
  unarmed: 1.15,
  fist: 1.15,
  claw: 1.15,
  dagger: 1.2,
  slash: 1.25,
  sword: 1.4,
  blade: 1.4,
  club: 1.4,
  mace: 1.4,
  staff: 1.4,
  hammer: 1.45,
  axe: 1.5,
  spear: 1.65
};

/**
 * The size a weapon's animation plays at, as a multiple of its token: heavier and longer weapons reach
 * further, and a two-handed or reaching one a little more. Nothing plays smaller than 1.5 (a swing
 * that barely covers its token reads as a tiny effect) and never more than twice the token.
 */
const MIN_WEAPON_SCALE = 1.5;
const MAX_WEAPON_SCALE = 2;

export function weaponAnimationScale(kind = '', features = []) {
  const list = [...(features ?? [])];
  let scale = WEAPON_SCALES[kind] ?? 1.35;
  if (list.includes('two_handed')) scale += 0.1;
  if (list.includes('reach')) scale += 0.2;
  return Math.min(MAX_WEAPON_SCALE, Math.max(MIN_WEAPON_SCALE, Math.round(scale * 100) / 100));
}

/** A weapon's damage type (its weapon's, else its power's). */
export function weaponDamageType(item) {
  return itemDamageType(item);
}

/**
 * Guess a theme from an item's name, description and categories. `hint` is the damage type the item
 * declares (a gun typed radiant, a mace typed electric): it decides when it has a look of its own.
 * `fallback` is returned when nothing matches (weapons default to physical, powers to their arcane
 * look).
 */
export function guessVisualTheme(
  name = '',
  description = '',
  categories = [],
  { fallback = 'physical', hint = '' } = {}
) {
  const fromDamage = damageTheme(hint);
  if (fromDamage) return fromDamage;
  for (const category of categories ?? []) {
    const theme = CATEGORY_THEMES[matchText(category).trim()];
    if (theme) return theme;
  }
  const text = matchText(`${name} ${plainText(description)}`);
  for (const [theme, words] of THEME_WORDS) {
    if (words.some(word => new RegExp(`\\b${matchText(word)}`, 'i').test(text))) return theme;
  }
  return fallback;
}

/** What a weapon is, from its name and features: 'sword', 'gun', 'unarmed'… */
export function weaponKind(name = '', features = []) {
  const text = matchText(`${name} ${(features ?? []).join(' ')}`);
  const has = word => new RegExp(`\\b${word}`, 'i').test(text);
  if (has('unarmed') || has('fist') || has('punho') || has('manopla') || has('gauntlet')) return 'unarmed';
  if (has('claw') || has('pincer') || has('garra') || has('presa')) return 'claw';
  if (has('bite') || has('jaw') || has('teeth') || has('mandibula') || has('dentada')) return 'claw';
  // Launchers are guns, not spears: "lança-chamas" would otherwise read as "lança" (a spear)
  if (
    has('lanca-chamas') ||
    has('lanca-granadas') ||
    has('lanca-misseis') ||
    has('lanca-foguetes') ||
    has('flamethrower') ||
    has('launcher')
  )
    return 'gun';
  if (
    has('pistol') ||
    has('rifle') ||
    has('revolver') ||
    has('shotgun') ||
    has('smg') ||
    has('musket') ||
    has('carbine') ||
    has('machine gun') ||
    has('pistola') ||
    has('espingarda') ||
    has('metralhadora') ||
    has('mosquete') ||
    has('carabina') ||
    has('submetralhadora') ||
    has('bacamarte') ||
    has('bolter') ||
    has('disparador')
  )
    return 'gun';
  if (
    has('bow') ||
    has('longbow') ||
    has('crossbow') ||
    has('arco') ||
    has('besta') ||
    has('flecha') ||
    has('zarabatana') ||
    has('blowgun') ||
    has('funda') ||
    has('sling') ||
    has('dardo') ||
    has('dart')
  )
    return 'arrow';
  if (
    has('laser') ||
    has('wandgun') ||
    has('wandpistol') ||
    has('beam') ||
    has('ray') ||
    has('blaster') ||
    has('feixe') ||
    has('raio')
  )
    return 'laser';
  if (
    has('grenade') ||
    has('bomb') ||
    has('explosive') ||
    has('mine') ||
    has('granada') ||
    has('bomba') ||
    has('explosivo')
  )
    return 'bomb';
  if (has('flask') || has('vial') || has('bottle') || has('frasco') || has('garrafa')) return 'flask';
  if (
    has('dagger') ||
    has('knife') ||
    has('shiv') ||
    has('adaga') ||
    has('faca') ||
    has('facao') ||
    has('facoes') ||
    has('punhal') ||
    has('canivete')
  )
    return 'dagger';
  if (
    has('sword') ||
    has('blade') ||
    has('saber') ||
    has('sabre') ||
    has('katana') ||
    has('machete') ||
    has('scimitar') ||
    has('espada') ||
    has('lamina') ||
    has('montante') ||
    has('florete') ||
    has('rapieira') ||
    has('cimitarra')
  )
    return 'sword';
  if (
    has('axe') ||
    has('machado') ||
    has('machadinha') ||
    has('foice') ||
    has('scythe') ||
    has('cutelo') ||
    has('cleaver') ||
    has('podao') ||
    has('podoes') ||
    has('picareta') ||
    has('pickaxe')
  )
    return 'axe';
  if (
    has('hammer') ||
    has('maul') ||
    has('mallet') ||
    has('sledgehammer') ||
    has('martelo') ||
    has('malho') ||
    has('marreta')
  )
    return 'hammer';
  if (has('mace') || has('flail') || has('morningstar') || has('maca') || has('mangual')) return 'mace';
  if (
    has('spear') ||
    has('lance') ||
    has('javelin') ||
    has('pike') ||
    has('harpoon') ||
    has('halberd') ||
    has('glaive') ||
    has('trident') ||
    has('lanca') ||
    has('arpao') ||
    has('arpoes') ||
    has('azagaia') ||
    has('pique') ||
    has('alabarda') ||
    has('tridente')
  )
    return 'spear';
  if (
    has('staff') ||
    has('quarterstaff') ||
    has('rod') ||
    has('cajado') ||
    has('bastao') ||
    has('bastoes') ||
    has('bordao') ||
    has('bordoes') ||
    has('vara')
  )
    return 'staff';
  if (has('whip') || has('chain') || has('flail') || has('chicote') || has('corrente')) return 'slash';
  // A net or anything the features call throwing, when nothing more precise matched (a thrown dagger is a dagger)
  if (has('throwing') || has('arremesso') || has('rede')) return 'thrown';
  if (
    has('club') ||
    has('cudgel') ||
    has('baton') ||
    has('cassetete') ||
    has('porrete') ||
    has('clava')
  )
    return 'club';
  return 'slash';
}

/** The theme's assets (a known theme, else physical). */
export function themeAssets(theme) {
  return THEME_ASSETS[theme] ?? THEME_ASSETS.physical;
}

/** Every animation path the system uses, for the sheets' Animation suggestions. */
export function animationPaths() {
  const paths = new Set();
  const add = value => {
    const path = `${value ?? ''}`.trim();
    if (path) paths.add(path);
  };
  for (const assets of Object.values(THEME_ASSETS)) {
    for (const [key, value] of Object.entries(assets)) if (key !== 'tint') add(value);
  }
  for (const table of Object.values(WEAPON_ASSETS)) {
    for (const path of Object.values(table)) add(path);
  }
  for (const path of Object.values(MOMENT_ASSETS)) add(path);
  for (const asset of Object.values(EFFECT_ASSETS)) add(asset?.loop);
  return [...paths].sort();
}

/** The select's options for the item and effect sheets ('' = guess from the name). */
export function visualThemeChoices() {
  return Object.fromEntries([
    ['', ''],
    ...VISUAL_THEMES.map(theme => [
      theme,
      `SDM.VisualTheme${theme.charAt(0).toUpperCase()}${theme.slice(1)}`
    ])
  ]);
}
