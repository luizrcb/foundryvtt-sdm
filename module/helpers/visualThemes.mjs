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
    projectile: 'jb2a.guiding_bolt.01.blueyellow.30ft',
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
    slash: 'jb2a.melee_generic.slash.01.orange.0'
  },
  ranged: {
    gun: 'jb2a.bullet.01.orange.30ft',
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

const HTML = /<[^>]*>/g;

/** The item's text, without HTML tags. */
export function plainText(value) {
  return `${value ?? ''}`.replace(HTML, ' ').replace(/\s+/g, ' ').trim();
}

// Keywords, strongest first. The first theme whose word appears wins; categories are checked before
// the free text (a power filed under "healing" is healing even when its text mentions fire).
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
      'vampire'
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
      'scorch'
    ]
  ],
  ['cold', ['ice', 'frost', 'cold', 'snow', 'freeze', 'glacial', 'cryo', 'chill']],
  ['electric', ['lightning', 'thunder', 'electric', 'shock', 'spark', 'voltaic', 'storm']],
  ['acid', ['acid', 'corrosive', 'corrode', 'dissolve', 'melt']],
  ['poison', ['poison', 'venom', 'toxic', 'gas', 'fume', 'miasma', 'plague', 'blight', 'rot']],
  ['radiant', ['radiant', 'holy', 'sacred', 'divine', 'light', 'glow', 'dawn', 'sunbeam']],
  ['psychic', ['psychic', 'mind', 'mental', 'dream', 'illusion', 'brain', 'thought', 'nightmare']],
  ['void', ['void', 'daemon', 'abyss', 'dimensional', 'gate', 'gravity', 'nothing']],
  ['healing', ['heal', 'cure', 'mend', 'restorative', 'regeneration', 'regen', 'salve', 'bandage']],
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
      'circuit'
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
      'root'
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
  light: 'radiant',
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
 * Guess a theme from an item's name, description and categories. `fallback` is returned when
 * nothing matches (weapons default to physical, powers to their arcane look).
 */
export function guessVisualTheme(
  name = '',
  description = '',
  categories = [],
  { fallback = 'physical' } = {}
) {
  for (const category of categories ?? []) {
    const theme = CATEGORY_THEMES[`${category ?? ''}`.trim().toLowerCase()];
    if (theme) return theme;
  }
  const text = `${name} ${plainText(description)}`.toLowerCase();
  for (const [theme, words] of THEME_WORDS) {
    if (words.some(word => new RegExp(`\\b${word}`, 'i').test(text))) return theme;
  }
  return fallback;
}

/** What a weapon is, from its name and features: 'sword', 'gun', 'unarmed'… */
export function weaponKind(name = '', features = []) {
  const text = `${name} ${(features ?? []).join(' ')}`.toLowerCase();
  const has = word => new RegExp(`\\b${word}`, 'i').test(text);
  if (has('unarmed') || has('fist')) return 'unarmed';
  if (has('claw') || has('pincer')) return 'claw';
  if (has('bite') || has('jaw') || has('teeth')) return 'claw';
  if (
    has('pistol') ||
    has('rifle') ||
    has('revolver') ||
    has('shotgun') ||
    has('smg') ||
    has('musket') ||
    has('carbine') ||
    has('machine gun')
  )
    return 'gun';
  if (has('bow')) return 'arrow';
  if (has('laser') || has('beam') || has('ray') || has('blaster')) return 'laser';
  if (has('grenade') || has('bomb') || has('explosive') || has('mine')) return 'bomb';
  if (has('flask') || has('vial') || has('bottle')) return 'flask';
  if (has('dagger') || has('knife') || has('shiv')) return 'dagger';
  if (
    has('sword') ||
    has('blade') ||
    has('saber') ||
    has('sabre') ||
    has('katana') ||
    has('machete')
  )
    return 'sword';
  if (has('axe')) return 'axe';
  if (has('hammer') || has('maul') || has('mallet')) return 'hammer';
  if (has('mace') || has('flail') || has('morningstar')) return 'mace';
  if (has('spear') || has('lance') || has('javelin') || has('pike') || has('harpoon'))
    return 'spear';
  if (has('staff') || has('quarterstaff') || has('rod')) return 'staff';
  if (has('whip') || has('chain') || has('flail')) return 'slash';
  if (has('club') || has('cudgel') || has('baton')) return 'club';
  return 'slash';
}

/** The theme's assets (a known theme, else physical). */
export function themeAssets(theme) {
  return THEME_ASSETS[theme] ?? THEME_ASSETS.physical;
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
