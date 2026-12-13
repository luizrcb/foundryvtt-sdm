#!/usr/bin/env node
/**
 * Builds the Automated Animations preset pack from the compendium: every weapon, power, consumable
 * and acting gadget gets an autorec entry pointing at a JB2A free animation (validated by name in
 * the theme table). Hand-picked animations live in tools/animation-presets.json and win over the
 * generated ones.
 *
 * Writes module/integrations/presets/wtf-autorec.json. Rerun it after compendium changes:
 *   node tools/build-animations.mjs
 *
 * Translated names (sdm-pt-br) are added as their own entries when that repository is next to
 * this one (SDM_PT_BR overrides the path).
 */

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import {
  damageTheme,
  guessVisualTheme,
  themeAssets,
  WEAPON_ASSETS,
  weaponAnimationScale,
  weaponDamageType,
  weaponEnergy,
  weaponKind
} from '../module/helpers/visualThemes.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SOURCE = path.join(ROOT, 'packs-source', 'v14');
const OUT = path.join(ROOT, 'module', 'integrations', 'presets', 'wtf-autorec.json');
const SOUND_OUT = path.join(ROOT, 'module', 'integrations', 'presets', 'wtf-sounds.json');
const OVERRIDES = JSON.parse(
  fs.readFileSync(path.join(ROOT, 'tools', 'animation-presets.json'), 'utf8')
);
const PT_BR =
  process.env.SDM_PT_BR ||
  path.join(os.homedir(), 'Documents', 'projects', 'sdm-pt-br', 'compendium');

const PACKS = ['weapons', 'powers', 'consumables', 'gadgets', 'trait_items'];
// NPC attacks with no weapon or power item (the attack dialog's own damage) get these generic look.
const GENERIC_NPC = [
  ['Generic Melee Attack', 'melee', 'jb2a.unarmed_strike.physical.01.blue'],
  ['Generic Ranged Attack', 'range', 'jb2a.ranged.01.projectile.01.dark_orange.30ft'],
  ['Generic Fantascience Attack', 'range', 'jb2a.energy_beam.normal.blue.01.30ft'],
  ['Generic Oldtech Attack', 'range', WEAPON_ASSETS.ranged.oldtech],
  ['Generic Magitech Attack', 'range', 'jb2a.lasershot.green.30ft']
];
const PACK_FILES = {
  weapons: 'sdm.weapons.json',
  powers: 'sdm.powers.json',
  consumables: 'sdm.consumables.json',
  gadgets: 'sdm.gadgets.json',
  trait_items: 'sdm.trait_items.json'
};

const DB_SECTION = { melee: 'melee', range: 'range', ontoken: 'static', templatefx: 'templatefx' };

function readItems(pack) {
  const dir = path.join(SOURCE, pack);
  if (!fs.existsSync(dir)) return [];
  return fs
    .readdirSync(dir)
    .filter(file => file.endsWith('.json'))
    .map(file => JSON.parse(fs.readFileSync(path.join(dir, file), 'utf8')))
    .filter(item => `${item._key ?? ''}`.startsWith('!items!'));
}

function readTranslations(pack) {
  const file = PACK_FILES[pack];
  const pathToFile = file ? path.join(PT_BR, file) : '';
  if (!pathToFile || !fs.existsSync(pathToFile)) return new Map();
  try {
    const data = JSON.parse(fs.readFileSync(pathToFile, 'utf8'));
    return new Map(
      Object.entries(data.entries ?? {})
        .map(([name, entry]) => [name, entry.name])
        .filter(([, translated]) => !!translated)
    );
  } catch {
    return new Map();
  }
}

const features = item => [...(item.system?.features ?? [])];
const has = (item, feature) => features(item).includes(feature);
const isPower = item => item.system?.type === 'power';
const isWeapon = item => item.system?.type === 'weapon' || has(item, 'weapon');
const area = item => {
  const power = isPower(item) ? item.system?.power : null;
  if (power?.area) return { shape: power.area_shape || 'circle', linger: !!power.area_linger };
  const gear = item.system?.area;
  if (gear?.value && has(item, 'area'))
    return { shape: gear.shape || 'circle', linger: !!gear.linger };
  return null;
};

function menuTypeFor(menu, item, shape = 'circle') {
  if (menu === 'templatefx') return shape === 'square' ? 'rectangle' : shape;
  if (menu === 'melee') return 'weapon';
  if (menu === 'range') return isWeapon(item) ? 'weapon' : 'spell';
  return 'spell';
}

function primaryOptions(menu, playOn = 'target', scale = 1) {
  if (menu === 'templatefx') return { scale: '1', isMasked: true };
  if (menu === 'ontoken') return { playOn, size: 1 };
  if (menu === 'melee') return { size: scale };
  return {};
}

/** One autorec entry: label, menu, custom JB2A path (AA fills the rest of its schema on import). */
function entry(item, label, menu, pathToAnimation, { playOn = 'target', shape = 'circle' } = {}) {
  const kind = menu === 'melee' ? weaponKind(label, features(item)) : 'custom';
  const scale = menu === 'melee' ? weaponAnimationScale(kind, features(item)) : 1;
  const data = {
    label,
    menu,
    path: pathToAnimation,
    primary: {
      video: {
        dbSection: DB_SECTION[menu],
        menuType: menuTypeFor(menu, item, shape),
        animation: kind === 'unarmed' || kind === 'slash' ? 'club' : kind,
        variant: '01',
        color: 'white',
        enableCustom: true,
        customPath: pathToAnimation
      },
      options: primaryOptions(menu, playOn, scale)
    }
  };
  // Melee: never switch to a range animation (the path is custom and has no return file)
  if (menu === 'melee') data.meleeSwitch = { options: { switchType: 'off' } };
  return data;
}

/** The override (hand-picked) or the generated animation for an item. */
function animationFor(item) {
  const override =
    OVERRIDES.items?.[item.name] ?? (isPower(item) ? OVERRIDES.powers?.[item.name] : null);
  const shape = area(item)?.shape ?? 'circle';
  if (override)
    return { menu: override.menu, path: override.path, playOn: override.playOn ?? 'target', shape };
  const zone = area(item);
  const theme = guessVisualTheme(
    item.name,
    item.system?.description ?? '',
    [...(item.system?.categories ?? [])],
    {
      fallback: isPower(item) ? 'psychic' : 'physical',
      // Its damage type decides when it has a look of its own (a gun typed radiant is a laser)
      hint: weaponDamageType(item)
    }
  );
  const assets = themeAssets(theme);
  if (zone) return { menu: 'templatefx', path: assets.burst, playOn: 'target', shape: zone.shape };

  if (isPower(item)) {
    const power = item.system?.power ?? {};
    const roll = `${power.roll_formula ?? ''}`.trim();
    const target = `${power.target ?? ''}`.toLowerCase();
    const self = /\bself\b|yourself|caster|you\b/.test(target);
    if (roll)
      return { menu: 'range', path: assets.projectile, playOn: self ? 'source' : 'target', shape };
    return { menu: 'ontoken', path: assets.cast, playOn: self ? 'source' : 'target', shape };
  }

  if (isWeapon(item)) {
    const range = `${item.system?.weapon?.range ?? ''}`.trim().toLowerCase();
    const kind = weaponKind(item.name, features(item));
    const magitech = [...(item.system?.categories ?? [])].includes('magielectronics');
    if (magitech) {
      if (!range || range === 'close') {
        return { menu: 'melee', path: 'jb2a.energy_attack.01.blue.0', playOn: 'target', shape };
      }
      return { menu: 'range', path: 'jb2a.lasershot.green.30ft', playOn: 'target', shape };
    }
    const energy = weaponEnergy(item);
    const typed = damageTheme(weaponDamageType(item));
    // A gun, a blaster or a bow shoots even at close range: it never swings
    const shooter = ['gun', 'laser', 'arrow'].includes(kind);
    if ((!range || range === 'close') && !shooter) {
      if (has(item, 'throwing') && kind !== 'unarmed')
        return { menu: 'range', path: WEAPON_ASSETS.ranged.thrown, playOn: 'target', shape };
      // An energy blade or a shock mace: a burst of energy, not a steel swing
      if (energy) return { menu: 'melee', path: WEAPON_ASSETS.melee.energy, playOn: 'target', shape };
      return {
        menu: 'melee',
        path: WEAPON_ASSETS.melee[kind] ?? WEAPON_ASSETS.melee.slash,
        playOn: 'target',
        shape
      };
    }
    if (has(item, 'throwing'))
      return { menu: 'range', path: WEAPON_ASSETS.ranged.thrown, playOn: 'target', shape };
    // Typed (a radiant gun, a flamethrower, a mind ray): its damage's projectile; an energy weapon
    // without a look of its own: a bolt of light, never a bullet
    if (typed) return { menu: 'range', path: themeAssets(typed).projectile, playOn: 'target', shape };
    if (energy)
      return {
        menu: 'range',
        path: WEAPON_ASSETS.ranged[energy === 'tech' ? 'oldtech' : 'laser'],
        playOn: 'target',
        shape
      };
    return {
      menu: 'range',
      path: WEAPON_ASSETS.ranged[kind] ?? WEAPON_ASSETS.ranged.generic,
      playOn: 'target',
      shape
    };
  }

  // Consumables and gadgets: healing lands on the targets, a thrown / harmful one bursts on them
  const use = item.system?.use ?? {};
  const harmful = !!`${use.harm ?? ''}`.trim() || !!use.actions;
  if (harmful) return { menu: 'ontoken', path: assets.cast, playOn: 'target', shape };
  return {
    menu: 'ontoken',
    path: themeAssets('healing').cast,
    playOn: use.self ? 'source' : 'target',
    shape
  };
}

/** Whether an item gets a preset at all (the compendium has far more than it needs animations for). */
function wantsPreset(item, pack) {
  if (isWeapon(item) || isPower(item)) return true;
  if (area(item)) return true;
  if (item.system?.powers?.length) return true;
  if (pack === 'consumables') return has(item, 'consumable');
  const use = item.system?.use ?? {};
  return !!(
    has(item, 'consumable') ||
    use.actions ||
    `${use.harm ?? ''}`.trim() ||
    `${use.life ?? ''}`.trim() ||
    `${use.ability ?? ''}`.trim()
  );
}

const entries = {};
const added = new Set();
const review = [];
function add(item, label, pack, translations) {
  const key = `${pack}|${item.name}`;
  if (added.has(key)) return;
  const animation = animationFor(item);
  const menus = entries[animation.menu] ?? (entries[animation.menu] = []);
  menus.push(
    entry(item, label, animation.menu, animation.path, {
      playOn: animation.playOn,
      shape: animation.shape
    })
  );
  review.push({
    pack,
    item: item.name,
    label,
    menu: animation.menu,
    animation: animation.path,
    playOn: animation.playOn ?? '',
    translated: false
  });
  added.add(key);
  const translated = translations.get(item.name);
  if (translated && translated !== label) {
    menus.push(
      entry(item, translated, animation.menu, animation.path, {
        playOn: animation.playOn,
        shape: animation.shape
      })
    );
    review.push({
      pack,
      item: item.name,
      label: translated,
      menu: animation.menu,
      animation: animation.path,
      playOn: animation.playOn ?? '',
      translated: true
    });
  }
}

/** An album's powers are entries inside an item: each one gets its own preset by name. */
function addAlbumPower(item, power, pack) {
  const label = `${power?.name ?? ''}`.trim();
  if (!label) return;
  const key = `${pack}|album|${item.name}|${label}`;
  if (added.has(key)) return;
  const fake = {
    name: label,
    system: {
      type: 'power',
      power,
      description: power.description ?? item.system?.description ?? '',
      categories: item.system?.categories ?? []
    },
    features: []
  };
  const animation = animationFor(fake);
  const menus = entries[animation.menu] ?? (entries[animation.menu] = []);
  menus.push(
    entry(fake, label, animation.menu, animation.path, {
      playOn: animation.playOn,
      shape: animation.shape
    })
  );
  review.push({
    pack,
    item: `${item.name}: ${label}`,
    label,
    menu: animation.menu,
    animation: animation.path,
    playOn: animation.playOn ?? '',
    translated: false
  });
  added.add(key);
}

for (const pack of PACKS) {
  const items = readItems(pack);
  const translations = readTranslations(pack);
  for (const item of items) {
    if (!wantsPreset(item, pack)) continue;
    add(item, item.name, pack, translations);
    for (const power of item.system?.powers ?? []) addAlbumPower(item, power, pack);
  }
}

for (const [label, menu, animationPath] of GENERIC_NPC) {
  const fake = { name: label, system: { features: [] }, flags: {} };
  const list = entries[menu] ?? (entries[menu] = []);
  list.push(entry(fake, label, menu, animationPath, {}));
  review.push({
    pack: 'npcs',
    item: label,
    label,
    menu,
    animation: animationPath,
    playOn: menu === 'melee' ? '' : 'target',
    translated: false
  });
}

for (const list of Object.values(entries)) list.sort((a, b) => a.label.localeCompare(b.label));

// Per-item sound overrides: an item name to a PSFX path (used by the runtime actions)
const sounds = {};
for (const group of ['items', 'powers']) {
  for (const [name, value] of Object.entries(OVERRIDES[group] ?? {})) {
    if (value?.sound) sounds[name] = value.sound;
  }
}

const body = JSON.stringify({ entries });
const hash = crypto.createHash('sha1').update(body).digest('hex').slice(0, 8);
const version = `${new Date().toISOString().slice(0, 10)}-${hash}`;
const pack = { version, generated: new Date().toISOString(), entries };

fs.mkdirSync(path.dirname(OUT), { recursive: true });
fs.writeFileSync(OUT, `${JSON.stringify(pack, null, 2)}\n`);
fs.writeFileSync(SOUND_OUT, `${JSON.stringify({ version, sounds }, null, 2)}\n`);

// Review list for the owner (a spreadsheet opens the CSV): item, label, menu, animation, target
const REVIEW_OUT = path.join(ROOT, 'tools', 'animation-review.csv');
const csvLine = values =>
  values.map(value => `"${`${value ?? ''}`.replaceAll('"', '""')}"`).join(',');
const reviewRows = review
  .sort(
    (a, b) =>
      a.pack.localeCompare(b.pack) || a.item.localeCompare(b.item) || a.label.localeCompare(b.label)
  )
  .map(row =>
    csvLine([
      row.pack,
      row.item,
      row.label,
      row.menu,
      row.animation,
      row.playOn,
      row.translated ? 'pt-BR' : ''
    ])
  );
fs.writeFileSync(
  REVIEW_OUT,
  ['pack,item,label,menu,animation,play_on,translated', ...reviewRows].join('\n') + '\n'
);

const counts = Object.entries(entries).map(([menu, list]) => `${menu}: ${list.length}`);
console.log(`Wrote ${OUT}`);
console.log(`Version ${version}`);
console.log(counts.join(' · '));
