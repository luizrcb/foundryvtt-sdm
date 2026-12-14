/**
 * Movement and range zones (When Time Fades: "Movement and Range").
 *
 * The book measures distance in four zones, close / short / medium / long, and in how many rounds it
 * takes to get from one to the next (short: 1 round, medium: 2, long: 3+ and then it's a chase).
 * How many meters a zone is depends on the scene: a house is not a desert. So:
 *  - zone scales (indoor, city, desert, vehicles…) give where close, short and medium end, in meters;
 *    the GM edits them and picks the world default (Zones menu);
 *  - each scene picks a scale and may change any of the three numbers (Scene config, Grid tab);
 *  - distances on the canvas are converted from the scene's grid units (ft, m, mi…).
 * Speed (−3…+2, like mounts and vehicles) is zones per round: normal 1, fast 2, very fast 3,
 * slow 1 every 2 rounds, very slow 1 every 3 rounds… Slowed lowers it by 1 (conditions.mjs).
 *
 * Optional, each with a setting: the target's zone in the attack/power roll dialog, a reminder of the
 * free attack when a token moves away from an adjacent enemy in combat, the token ruler colored
 * by the rounds the move takes, and a Token HUD button that shows the zones around a token (local).
 */

import { ActorType, AttackTarget, GearType, ItemType, RollMode } from './constants.mjs';
import { bondPartner } from './bonds.mjs';
import { UnarmedDamageItem } from './itemUtils.mjs';
import { meleeMode, meleeModeName } from './damage.mjs';
import { handsFree, isVersatileWeapon, oneHandedGrip, twoHandedGrip } from './hands.mjs';
import { bindingLabel, currentBinding, registerKeybindingSetting } from './keybindingSettings.mjs';

/**
 * Where close, short and medium end, in the world's distance unit (feet or meters, a world setting).
 * Long is anything beyond. Each unit has its own numbers, chosen so the zones cover the same number
 * of squares on the grid each scale is meant for (5 ft = 1.5 m, 30 ft = 10 m…): the game plays the
 * same in feet and in meters, only the numbers on screen differ.
 * A zone is both a range (a short-range weapon hits the short zone) and movement (short is 1 round
 * away), so a scale shrinks for obstacles and tight places but only grows with how fast the fight
 * moves (riding, vehicles, ships, aircraft), never because the place is open: an open desert crossed
 * on foot is On foot, its long sight lines are the long zone, which has no end.
 */
export const ZONE_PRESETS = {
  m: {
    // d20 battlemaps (5 ft squares, 30 ft moves): close = adjacent, short = one move, medium = two
    battlemap: { close: 1.5, short: 9, medium: 18 },
    indoor: { close: 2, short: 6, medium: 15 },
    underground: { close: 2, short: 8, medium: 25 },
    forest: { close: 3, short: 10, medium: 30 },
    // The book's on-foot column
    onFoot: { close: 3, short: 10, medium: 40 },
    mounted: { close: 5, short: 30, medium: 150 },
    // The book's autogolem column
    vehicle: { close: 10, short: 50, medium: 200 },
    ships: { close: 10, short: 30, medium: 150 },
    air: { close: 20, short: 100, medium: 500 }
  },
  ft: {
    battlemap: { close: 5, short: 30, medium: 60 },
    indoor: { close: 5, short: 20, medium: 50 },
    underground: { close: 5, short: 25, medium: 80 },
    forest: { close: 10, short: 30, medium: 100 },
    onFoot: { close: 10, short: 30, medium: 130 },
    mounted: { close: 15, short: 90, medium: 450 },
    vehicle: { close: 30, short: 150, medium: 600 },
    ships: { close: 30, short: 90, medium: 450 },
    air: { close: 60, short: 300, medium: 1500 }
  }
};
export const ZONE_SCALE_KEYS = Object.keys(ZONE_PRESETS.m);
export const DEFAULT_ZONE_SCALE = 'battlemap';
/** Grid size per square each scale is meant for (min, max), per unit: shown and checked in the scene config. */
const SCALE_GRID = {
  m: {
    battlemap: [1.5, 1.5],
    indoor: [1.5, 1.5],
    underground: [1.5, 1.5],
    forest: [1.5, 1.5],
    onFoot: [1.5, 3],
    mounted: [3, 5],
    vehicle: [10, 10],
    ships: [10, 10],
    air: [20, 20]
  },
  ft: {
    battlemap: [5, 5],
    indoor: [5, 5],
    underground: [5, 5],
    forest: [5, 5],
    onFoot: [5, 10],
    mounted: [10, 15],
    vehicle: [30, 30],
    ships: [30, 30],
    air: [60, 60]
  }
};
/** The world's distance unit: 'ft' (default, as the system always set its grid) or 'm'. */
export const DISTANCE_UNITS = ['ft', 'm'];
export function worldUnit() {
  const unit = setting('distanceUnit', 'ft');
  return DISTANCE_UNITS.includes(unit) ? unit : 'ft';
}
const presets = () => ZONE_PRESETS[worldUnit()];
/** A scene's scale "none": a travel map (pointcrawl, region) with no zones at all. */
export const NO_ZONES = 'none';
// Scales renamed before release: city → on foot, open wilds → mounted, sea / air → air
const RENAMED_SCALES = { city: 'onFoot', wilds: 'mounted', sea: 'air' };
const scaleKey = key => RENAMED_SCALES[key] ?? key;
export const ZONE_BANDS = ['close', 'short', 'medium', 'long'];
const LIMITS = ['close', 'short', 'medium'];

const setting = (key, fallback) => {
  try {
    return game.settings.get('sdm', key);
  } catch {
    return fallback;
  }
};
const positive = value => {
  const n = Number(value);
  return value !== null && value !== '' && Number.isFinite(n) && n > 0 ? n : null;
};

/* -------------------------------------------- */
/*  Settings                                    */
/* -------------------------------------------- */

export function registerZoneSettings() {
  game.settings.register('sdm', 'defaultZoneScale', {
    name: 'SDM.Zones.DefaultScale',
    hint: 'SDM.Zones.DefaultScaleHint',
    scope: 'world',
    config: false,
    type: String,
    default: DEFAULT_ZONE_SCALE,
    choices: Object.fromEntries(ZONE_SCALE_KEYS.map(key => [key, `SDM.Zones.Scale.${key}`]))
  });
  // Feet or meters for every zone number, and the grid of new scenes; changing it converts the scenes
  game.settings.register('sdm', 'distanceUnit', {
    name: 'SDM.Zones.Unit',
    hint: 'SDM.Zones.UnitHint',
    scope: 'world',
    config: false,
    type: String,
    default: 'ft',
    choices: { ft: 'SDM.Zones.UnitFt', m: 'SDM.Zones.UnitM' },
    onChange: () => convertWorldUnit()
  });
  // The unit the saved zone numbers (scales table, scene overrides) are written in
  game.settings.register('sdm', 'zoneValuesUnit', {
    scope: 'world',
    config: false,
    type: String,
    default: 'm'
  });
  // Edited in the Zones menu (table of scales, in the world unit); empty: the presets
  game.settings.register('sdm', 'zoneScales', {
    name: 'SDM.Zones.Scales',
    hint: 'SDM.Zones.ScalesHint',
    scope: 'world',
    config: false,
    type: Object,
    default: {}
  });
  game.settings.register('sdm', 'zoneRangeCheck', {
    name: 'SDM.Zones.RangeCheck',
    hint: 'SDM.Zones.RangeCheckHint',
    scope: 'world',
    config: false,
    type: Boolean,
    default: true
  });
  game.settings.register('sdm', 'freeAttackRulerWarning', {
    name: 'SDM.Zones.RulerWarningSetting',
    hint: 'SDM.Zones.RulerWarningSettingHint',
    scope: 'world',
    config: false,
    type: Boolean,
    default: true
  });
  game.settings.register('sdm', 'freeAttackReminder', {
    name: 'SDM.Zones.FreeAttackSetting',
    hint: 'SDM.Zones.FreeAttackSettingHint',
    scope: 'world',
    config: false,
    type: Boolean,
    default: false
  });
  game.settings.register('sdm', 'zoneHighlight', {
    name: 'SDM.Zones.Highlight',
    hint: 'SDM.Zones.HighlightHint',
    scope: 'world',
    config: false,
    type: Boolean,
    default: true
  });
  game.settings.register('sdm', 'zoneRuler', {
    name: 'SDM.Zones.Ruler',
    hint: 'SDM.Zones.RulerHint',
    scope: 'world',
    config: false,
    type: Boolean,
    default: true
  });
  // Each user: hold a key (Z by default) to see the zones of their token; no key = off. Set in the
  // Client Settings menu ("Shift+KeyZ"; blank: no key) or Configure Controls, which stays the source:
  // the menu shows the binding as it is and writes it there
  registerKeybindingSetting('zoneHoldKeyBinding', { name: 'SDM.Zones.HoldKey', hint: 'SDM.Zones.HoldKeyMenuHint', default: 'KeyZ' });
  game.keybindings.register('sdm', 'showZonesHold', {
    name: 'SDM.Zones.HoldKey',
    hint: 'SDM.Zones.HoldKeyHint',
    editable: [{ key: 'KeyZ' }],
    onDown: () => showHeldZones(),
    onUp: () => hideHeldZones()
  });
}

/** A scale as the GM configured it (world setting) over the defaults. */
export function getZoneScale(key) {
  const base = presets()[key] ?? presets()[DEFAULT_ZONE_SCALE];
  const configured = setting('zoneScales', {})?.[key] ?? {};
  return sorted(Object.fromEntries(LIMITS.map(limit => [limit, positive(configured[limit]) ?? base[limit]])));
}

/** Zones never shrink outward: short is at least close, medium at least short. */
function sorted(limits) {
  limits.short = Math.max(limits.short, limits.close);
  limits.medium = Math.max(limits.medium, limits.short);
  return limits;
}

export function worldZoneScale() {
  const key = scaleKey(setting('defaultZoneScale', DEFAULT_ZONE_SCALE));
  return ZONE_PRESETS.m[key] ? key : DEFAULT_ZONE_SCALE;
}

/** False on a travel map (scene scale "none"): no ruler colors, range check, free attack note or HUD zones. */
export function zonesActive(scene = canvas?.scene) {
  return scene?.getFlag?.('sdm', 'zones')?.scale !== NO_ZONES;
}

/** The scene's zone limits in the world unit: its scale (or the world's) and any number the scene changed. */
export function sceneZoneLimits(scene = canvas?.scene) {
  const flags = scene?.getFlag?.('sdm', 'zones') ?? {};
  const key = ZONE_PRESETS.m[scaleKey(flags.scale)] ? scaleKey(flags.scale) : worldZoneScale();
  const scale = getZoneScale(key);
  return { scale: key, ...sorted(Object.fromEntries(LIMITS.map(limit => [limit, positive(flags[limit]) ?? scale[limit]]))) };
}

/* -------------------------------------------- */
/*  Distances                                   */
/* -------------------------------------------- */

// Feet use the game convention (5 ft square = 1.5 m), so feet and meters scenes play alike
const METRIC = /^(m|meters?|metres?|metros?)$/;
const IMPERIAL = /^(ft|feet|foot|pes|pés|pe|pé)$/;
const UNIT_METERS = [
  [METRIC, 1],
  [IMPERIAL, 0.3],
  [/^(yd|yds|yards?|jardas?)$/, 0.9144],
  [/^(km|kilometers?|kilometres?|quilometros?|quilômetros?)$/, 1000],
  [/^(mi|miles?|milhas?)$/, 1609.344]
];

const normalUnits = units => `${units ?? ''}`.trim().toLowerCase().replace(/\.$/, '');
const unitMeters = units => UNIT_METERS.find(([pattern]) => pattern.test(normalUnits(units)))?.[1];

/** World units in one of the scene's grid units (unknown units are taken as the world unit). */
export function metersPerUnit(scene = canvas?.scene) {
  const scene_ = unitMeters(scene?.grid?.units);
  return scene_ ? scene_ / unitMeters(worldUnit()) : 1;
}

/** A size in meters, in the scene's grid units (unknown units are taken as the world unit). */
export function sceneUnitsForMeters(meters, scene = canvas?.scene) {
  const perUnit = unitMeters(scene?.grid?.units) ?? unitMeters(worldUnit());
  return meters / perUnit;
}

/** A size in the world unit (ft or m), in meters. */
export function metersForWorldUnits(value) {
  return (Number(value) || 0) * unitMeters(worldUnit());
}

/** A size in meters, in the world unit (ft or m), rounded for display. */
export function worldUnitsForMeters(meters) {
  const value = meters / unitMeters(worldUnit());
  return value >= 20 ? Math.round(value / 5) * 5 : Math.round(value * 10) / 10;
}

/** Zone index (0 close … 3 long) of a distance in the world unit. */
export function bandForMeters(distance, limits = sceneZoneLimits()) {
  if (distance <= limits.close) return 0;
  if (distance <= limits.short) return 1;
  if (distance <= limits.medium) return 2;
  return 3;
}

/* -------------------------------------------- */
/*  Changing the world unit                     */
/* -------------------------------------------- */

// Grid sizes that mean the same squares in both units (the suggested grids of the scales)
const GRID_PAIRS = [
  [1.5, 5],
  [3, 10],
  [5, 15],
  [10, 30],
  [20, 60]
];
const round = (value, step) => Math.round(value / step) * step;

/** A distance from one unit to the other: the matching grid size, else the convention (1 ft = 0.3 m). */
function convertDistance(value, from, to) {
  if (from === to) return value;
  const pair = GRID_PAIRS.find(([m, ft]) => (from === 'm' ? m : ft) === value);
  if (pair) return to === 'm' ? pair[0] : pair[1];
  return to === 'ft' ? round(value / 0.3, value / 0.3 >= 20 ? 5 : 0.5) : round(value * 0.3, 0.1);
}

/** A zone number: the other unit's preset when it was the preset, else converted. */
function convertLimit(value, key, limit, from, to) {
  const n = positive(value);
  if (n === null) return value;
  if (ZONE_PRESETS[from]?.[key]?.[limit] === n) return ZONE_PRESETS[to][key][limit];
  return convertDistance(n, from, to);
}

/**
 * The world unit changed (or the saved numbers are in another unit): convert the scales table, each
 * scene's zone numbers and (`scenes`) the grid of every scene in feet or meters. The active GM does
 * it, once. Worlds from before the setting only get their zone numbers converted: their scenes are
 * left as they are until the GM changes the unit.
 */
export async function convertWorldUnit({ scenes = true } = {}) {
  if (!game.user?.isGM || game.users.activeGM !== game.user) return;
  const to = worldUnit();
  const from = setting('zoneValuesUnit', 'm');
  const sameUnit = from === to;
  if (!sameUnit) {
    const table = foundry.utils.deepClone(setting('zoneScales', {}) ?? {});
    for (const [key, values] of Object.entries(table)) {
      for (const limit of LIMITS) values[limit] = convertLimit(values?.[limit], scaleKey(key), limit, from, to);
    }
    await game.settings.set('sdm', 'zoneScales', table);
  }
  const pattern = to === 'm' ? IMPERIAL : METRIC;
  const updates = [];
  for (const scene of game.scenes) {
    const update = { _id: scene.id };
    const sceneFrom = scenes && pattern.test(normalUnits(scene.grid?.units)) ? (to === 'm' ? 'ft' : 'm') : null;
    if (sceneFrom) {
      update['grid.distance'] = convertDistance(Number(scene.grid.distance) || 0, sceneFrom, to);
      update['grid.units'] = to;
    }
    const flags = scene.getFlag('sdm', 'zones');
    if (!sameUnit && flags) {
      const key = ZONE_PRESETS.m[scaleKey(flags.scale)] ? scaleKey(flags.scale) : worldZoneScale();
      for (const limit of LIMITS) {
        if (positive(flags[limit]) !== null) update[`flags.sdm.zones.${limit}`] = convertLimit(flags[limit], key, limit, from, to);
      }
    }
    if (Object.keys(update).length > 1) updates.push(update);
  }
  if (updates.length) await Scene.updateDocuments(updates);
  if (!sameUnit) await game.settings.set('sdm', 'zoneValuesUnit', to);
  if (updates.length || !sameUnit) ui.notifications?.info(game.i18n.format('SDM.Zones.UnitConverted', { unit: to, count: updates.length }));
}

/** New scenes take the world unit's grid (1.5 m) when they come with the system's default (5 ft). */
function onPreCreateScene(scene, data) {
  if (worldUnit() !== 'm' || foundry.utils.hasProperty(data, 'grid.units')) return;
  if (IMPERIAL.test(normalUnits(scene.grid?.units))) {
    scene.updateSource({ 'grid.distance': convertDistance(Number(scene.grid.distance) || 5, 'ft', 'm'), 'grid.units': 'm' });
  }
}

function centerOf(doc, x = doc.x, y = doc.y) {
  const grid = canvas.grid;
  return {
    x: x + ((Number(doc.width) || 1) * grid.sizeX) / 2,
    y: y + ((Number(doc.height) || 1) * grid.sizeY) / 2
  };
}

/**
 * The grid spaces a token occupies at a position (default: where it is): its rectangular block on a
 * square grid, or the hex offsets Foundry gives its size and shape. Null on a gridless scene.
 */
function occupiedSpace(doc, position = {}) {
  const grid = canvas.grid;
  if (!grid || grid.isGridless) return null;
  const x = position.x ?? doc.x;
  const y = position.y ?? doc.y;
  const width = Math.max(Math.round((Number(doc.width) || 1) * 2) / 2, 0.5);
  const height = Math.max(Math.round((Number(doc.height) || 1) * 2) / 2, 0.5);
  let origin;
  try {
    origin = doc._positionToGridOffset({ x, y, width, height, shape: doc.shape });
  } catch {
    origin = grid.getOffset(centerOf(doc, x, y));
  }
  const { i: i0, j: j0 } = origin;
  if (grid.isSquare) {
    return { square: { i0, i1: i0 + Math.ceil(height) - 1, j0, j1: j0 + Math.ceil(width) - 1 } };
  }
  const getOffsets = doc.constructor?._getHexagonalOffsets ?? foundry.documents?.BaseToken?._getHexagonalOffsets;
  const offsets = getOffsets?.(width, height, doc.shape ?? CONST.TOKEN_SHAPES?.RECTANGLE_1 ?? 4, grid.columns);
  if (!offsets) return { cells: [{ i: i0, j: j0 }] };
  const isEven = ((grid.columns ? j0 : i0) % 2 === 0) === grid.even;
  const list = isEven ? offsets.even : offsets.odd;
  return { cells: list.map(({ i, j }) => ({ i: i0 + i, j: j0 + j })) };
}

/** Distance in scene units between two grid spaces, by the scene's grid and diagonal rule. */
function cellsDistance(grid, a, b) {
  if (a.i === b.i && a.j === b.j) return 0;
  return grid.measurePath([grid.getCenterPoint(a), grid.getCenterPoint(b)])?.distance ?? 0;
}

/** Distance in scene units from a grid space to a token's occupied space. */
function cellToSpace(grid, offset, space) {
  if (space.square) {
    const { i0, i1, j0, j1 } = space.square;
    const nearest = {
      i: Math.min(Math.max(offset.i, i0), i1),
      j: Math.min(Math.max(offset.j, j0), j1)
    };
    return cellsDistance(grid, offset, nearest);
  }
  let best = Infinity;
  for (const cell of space.cells) {
    if (cell.i === offset.i && cell.j === offset.j) return 0;
    best = Math.min(best, cellsDistance(grid, offset, cell));
  }
  return best;
}

/** A pair of cells, one from each square block, closest to each other. */
function nearestSquareCells(a, b) {
  const pick = (a0, a1, b0, b1) => {
    if (a1 < b0) return [a1, b0];
    if (b1 < a0) return [a0, b1];
    const shared = Math.max(a0, b0);
    return [shared, shared];
  };
  const [ia, ib] = pick(a.i0, a.i1, b.i0, b.i1);
  const [ja, jb] = pick(a.j0, a.j1, b.j0, b.j1);
  return [
    { i: ia, j: ja },
    { i: ib, j: jb }
  ];
}

/** Distance in scene units between two tokens' occupied spaces on a grid. */
function spacesDistance(grid, a, b) {
  if (a.square && b.square) {
    const [cellA, cellB] = nearestSquareCells(a.square, b.square);
    return cellsDistance(grid, cellA, cellB);
  }
  let best = Infinity;
  if (a.square) {
    for (const cell of b.cells) best = Math.min(best, cellToSpace(grid, cell, a));
  } else if (b.square) {
    for (const cell of a.cells) best = Math.min(best, cellToSpace(grid, cell, b));
  } else {
    for (const cellA of a.cells) {
      for (const cellB of b.cells) best = Math.min(best, cellsDistance(grid, cellA, cellB));
    }
  }
  return best;
}

/** A token's bounds in pixels at a position. */
function boundsOf(doc, position = {}) {
  const grid = canvas.grid;
  const x = position.x ?? doc.x;
  const y = position.y ?? doc.y;
  return {
    x,
    y,
    width: (Number(doc.width) || 1) * (grid.sizeX ?? grid.size),
    height: (Number(doc.height) || 1) * (grid.sizeY ?? grid.size)
  };
}

/** Gridless distance in scene units between two tokens' bounds, edge to edge. */
function gridlessGap(a, b) {
  const dx = Math.max(0, a.x - (b.x + b.width), b.x - (a.x + a.width));
  const dy = Math.max(0, a.y - (b.y + b.height), b.y - (a.y + a.height));
  const grid = canvas.grid;
  return (Math.hypot(dx, dy) / (Number(grid.size) || 1)) * (Number(grid.distance) || 0);
}

/**
 * Distance in scene units between two tokens' spaces at the given top-left positions (default: where
 * they are). On a grid it is the distance between their nearest occupied squares (adjacent spaces are
 * one square apart, corners following the scene's Grid Diagonals); gridless, the gap between their
 * edges.
 */
function unitsBetween(docA, docB, posA = {}, posB = {}) {
  const grid = canvas.grid;
  const spaceA = occupiedSpace(docA, posA);
  if (!spaceA) return gridlessGap(boundsOf(docA, posA), boundsOf(docB, posB));
  return spacesDistance(grid, spaceA, occupiedSpace(docB, posB));
}

/** The actor's token on the current scene (a controlled one first). */
export function tokenFor(actor) {
  if (!actor || !canvas?.ready) return null;
  const controlled = canvas.tokens.controlled.find(token => token.actor === actor);
  return controlled ?? actor.getActiveTokens?.(false, false)?.[0] ?? null;
}

/** { band, units, meters } from one token to another on the current scene, or null. */
export function measureTokens(source, target) {
  if (!canvas?.ready || !source?.document || !target?.document) return null;
  if (source.document.parent !== canvas.scene || target.document.parent !== canvas.scene) return null;
  const units = unitsBetween(source.document, target.document);
  const meters = units * metersPerUnit();
  return { band: bandForMeters(meters), units, meters };
}

/**
 * Line of effect between two tokens (a physical attack, helpers/areas' rule): false when a wall that
 * blocks movement (a closed door included) stands between them. The line goes from the nearest point of
 * the attacker's space to the nearest point of the target's, nudged just inside each token (as a pattern
 * leaves its token), so a wall merely touching a side doesn't block and a wall between them does. True
 * when it can't be measured (no scene, no tokens, no wall backend).
 */
export function hasLineOfEffect(source, target) {
  const backend = CONFIG.Canvas.polygonBackends?.move;
  if (!source?.document || !target?.document || !backend?.testCollision) return true;
  const rect = doc => {
    const grid = canvas.grid;
    const width = (Number(doc.width) || 1) * grid.sizeX;
    const height = (Number(doc.height) || 1) * grid.sizeY;
    return { left: doc.x, top: doc.y, right: doc.x + width, bottom: doc.y + height, x: doc.x + width / 2, y: doc.y + height / 2 };
  };
  const a = rect(source.document);
  const b = rect(target.document);
  const clamp = (value, min, max) => Math.min(Math.max(value, min), max);
  // Just inside each token, from the point of its space nearest the other
  const inside = (point, token) => {
    const distance = Math.hypot(token.x - point.x, token.y - point.y);
    const nudge = distance ? 2 / distance : 0;
    return { x: point.x + (token.x - point.x) * nudge, y: point.y + (token.y - point.y) * nudge };
  };
  const from = inside({ x: clamp(b.x, a.left, a.right), y: clamp(b.y, a.top, a.bottom) }, a);
  const to = inside({ x: clamp(a.x, b.left, b.right), y: clamp(a.y, b.top, b.bottom) }, b);
  const level = canvas.level ?? undefined;
  return !backend.testCollision(from, to, { type: 'move', mode: 'any', ...(level ? { level } : {}) });
}

/* -------------------------------------------- */
/*  Speed                                       */
/* -------------------------------------------- */

/** Zones per round for a speed value: 0 → 1, +1 → 2, −1 → ½, −2 → ⅓… */
export function zonesPerRound(speed = 0) {
  const s = Math.round(Number(speed) || 0);
  return s >= 0 ? 1 + s : 1 / (1 - s);
}

/** Rounds to cross into a zone (0 close … 3 long) at a speed. */
export function roundsToBand(band, speed = 0) {
  if (band <= 0) return 0;
  return Math.ceil(band / zonesPerRound(speed) - 1e-9);
}

/**
 * How many zones a distance (world unit) covers, as a fraction: within close 0; the edge of short 1,
 * of medium 2; beyond medium each further medium−short step is one more zone (long has no edge).
 * In between it is proportional, so a slow token (½ zone a round) goes halfway to the edge of short
 * in a round and the whole of it in two — what a normal token does in one.
 */
export function zonesForDistance(distance, limits = sceneZoneLimits()) {
  const { close, short, medium } = limits;
  if (distance <= close) return 0;
  if (distance <= short) return (distance - close) / Math.max(short - close, 1e-9);
  if (distance <= medium) return 1 + (distance - short) / Math.max(medium - short, 1e-9);
  return 2 + (distance - medium) / Math.max(medium - short, 1e-9);
}

/** Rounds a move of that distance takes at a speed (0 within close). */
export function roundsForDistance(distance, speed = 0, limits = sceneZoneLimits()) {
  const zones = zonesForDistance(distance, limits);
  if (zones <= 0) return 0;
  return Math.ceil(zones / zonesPerRound(speed) - 1e-9);
}

/** Speed name (Normal, Slow…) and what it means in zones. */
export function describeSpeed(speed = 0) {
  const s = Math.round(Number(speed) || 0);
  const clamped = Math.min(Math.max(s, -3), 2);
  // "Very Slow (-2)" → "Very Slow": the number is for the select, the sheet shows the name
  const name = game.i18n
    .localize(CONFIG.SDM.reverseSpeedValues?.[`${clamped}`] ?? 'SDM.SpeedStandard')
    .replace(/\s*\([^()]*\)\s*$/, '');
  let zones;
  if (s > 0) zones = game.i18n.format('SDM.Zones.SpeedZones', { zones: 1 + s });
  else if (s === 0) zones = game.i18n.localize('SDM.Zones.SpeedOneZone');
  else zones = game.i18n.format('SDM.Zones.SpeedEvery', { rounds: 1 - s });
  return { value: s, name, zones, hint: `${name}: ${zones}` };
}

/** Context for the speed field on actor sheets (`speed.hbs`). */
export function speedContext(actor) {
  const effective = Math.round(Number(actor.system?.speed) || 0);
  const source = Math.round(Number(actor._source?.system?.speed) || 0);
  const described = describeSpeed(effective);
  return {
    ...described,
    source,
    slowed: effective < source,
    // An array keeps the order by value (object keys like "-1" would sort after "0", "1", "2")
    choices: Object.entries(CONFIG.SDM.reverseSpeedValues ?? {})
      .sort((a, b) => Number(a[0]) - Number(b[0]))
      .map(([value, label]) => ({ value, label }))
  };
}

/* -------------------------------------------- */
/*  Range in the roll dialog                    */
/* -------------------------------------------- */

const esc = text => foundry.utils.escapeHTML(String(text ?? ''));
const bandLabel = index => game.i18n.localize(CONFIG.SDM.rangeType?.[ZONE_BANDS[index]] ?? ZONE_BANDS[index]);

const isWeaponItem = item => item.system?.type === GearType.WEAPON || !!item.system?.features?.has?.('weapon');
const isUnarmed = item =>
  item._stats?.compendiumSource === UnarmedDamageItem || item.getFlag?.('sdm', 'fromCompendium') === UnarmedDamageItem;

/**
 * What the actor has readied and can use, and its range: weapons (no range = close), powers and the
 * selected power of a power album — not broken items, nor run-out ones unless they work run out. Traits are always readied; of them, power traits are listed (traits have no
 * features). Unarmed Damage is always listed and fits any of the four attacks: close in a melee attack,
 * short in the others (`attack` given), no range otherwise.
 */
export function attackItems(actor, attack = '') {
  const entries = [];
  const bandOf = range => {
    const band = ZONE_BANDS.indexOf(`${range ?? ''}`.trim().toLowerCase());
    return band >= 0 ? band : null;
  };
  const has = (item, feature) => !!item.system?.features?.has?.(feature);
  // What the item rolls: a weapon's damage (the versatile one alone while it is held with both hands,
  // else one-handed / two-handed when a hand is free to hold it with), a power's roll
  const weaponRoll = item => {
    const damage = item.system?.weapon?.damage ?? {};
    // Held with both hands: that is what it rolls
    if (twoHandedGrip(item)) return `${damage.versatile || damage.base || ''}`;
    const versatile = isVersatileWeapon(item) && (handsFree(actor) > 0 || oneHandedGrip(item));
    return [damage.base, versatile ? damage.versatile : ''].filter(Boolean).join(' / ');
  };
  for (const item of actor?.items ?? []) {
    // Unarmed Damage: always at hand; fists in melee (close), something thrown, a gesture or a device
    // at hand in the other attacks (short)
    if (isUnarmed(item)) {
      const band = attack ? (attack === 'melee' ? 0 : 1) : null;
      entries.push({ id: item.id, name: item.name, kind: 'weapon', band, unarmed: true, roll: weaponRoll(item), damageType: `${item.system?.weapon?.damage?.type ?? ''}`, img: item.img });
      continue;
    }
    // Gear counts when readied; traits are always readied, and only power traits can be used
    const isTrait = item.type === ItemType.TRAIT;
    if (isTrait ? item.system.type !== GearType.POWER : !item.system?.readied) continue;
    // Like the inventory's roll buttons: a broken item can't be used, and a run-out one only when it
    // works run out (and then not its album's powers)
    const runOut = item.system.resources === 'run_out';
    if (item.system.status === 'broken' || (runOut && !item.system.works_when_run_out)) continue;
    if (item.system.type === GearType.POWER) {
      entries.push({
        id: item.id,
        name: item.name,
        kind: 'power',
        band: bandOf(item.system.power?.range),
        // As written ("touch", "a day's march"): shown, never checked (the Referee rules on it)
        rangeText: `${item.system.power?.range ?? ''}`.trim(),
        fantascience: true,
        roll: item.system.power?.roll_formula ?? '',
        damageType: `${item.system.power?.damage_type ?? ''}`
      });
      continue;
    }
    // Powers held by gear: a power album, or any gear with the album feature (its selected power).
    // Gear that is also a weapon gets a second entry for its power ("<id>:album")
    const albumPowers = item.system.type === GearType.POWER_ALBUM || has(item, 'album') ? item.system.powers ?? [] : [];
    const albumPower = albumPowers[item.system.powers_current_index] ?? albumPowers[0];
    const isAlbum = item.system.type === GearType.POWER_ALBUM;
    if (albumPower && !runOut) {
      entries.push({
        id: isAlbum ? item.id : `${item.id}:album`,
        itemId: item.id,
        name: isAlbum ? albumPower.name || item.name : `${albumPower.name || item.name} (${item.name})`,
        kind: 'album',
        band: bandOf(albumPower.range),
        rangeText: `${albumPower.range ?? ''}`.trim(),
        fantascience: true,
        roll: albumPower.roll_formula ?? '',
        damageType: `${albumPower.damage_type ?? ''}`
      });
    }
    // A weapon with a melee mode, in a melee attack: used that way (a club), close, with that damage
    const melee = attack === 'melee' && isWeaponItem(item) ? meleeMode(item) : null;
    if (!isAlbum && melee) {
      entries.push({ id: item.id, name: meleeModeName(item), kind: 'weapon', band: 0, roll: melee.damage, damageType: melee.type, melee: true });
    } else if (!isAlbum && isWeaponItem(item) && !isUnarmed(item)) {
      entries.push({
        id: item.id,
        name: item.name,
        kind: 'weapon',
        // A weapon without a range is a close-combat weapon
        band: bandOf(item.system.weapon?.range) ?? 0,
        roll: weaponRoll(item),
        damageType: `${item.system.weapon?.damage?.type ?? ''}`,
        throwing: has(item, 'throwing'),
        oldtech: has(item, 'oldtech'),
        fantascience: has(item, 'fantascience')
      });
    }
  }
  // The item behind each entry, and its image (shown next to the attack dialog's selector)
  for (const entry of entries) {
    entry.itemId ??= entry.id;
    entry.img ??= actor.items.get(entry.itemId)?.img ?? '';
  }
  return entries;
}

// What fits each attack (suggestions): fantascience and oldtech weapons are used through those
// attacks, so melee and ranged never suggest them (they can still be picked); oldtech attacks use
// oldtech items and powers too
const ATTACK_FITS = {
  melee: e => e.kind === 'weapon' && e.band === 0 && !e.fantascience && !e.oldtech,
  ranged: e => e.kind === 'weapon' && e.band >= 1 && !e.fantascience && !e.oldtech,
  fantascience: e => e.fantascience,
  oldtech: e => e.oldtech || e.kind !== 'weapon'
};

/**
 * The item an attack is made with, preselected in the attack dialog: the attack's favorite (if it is
 * still readied), else a suggestion — with a target, the first fitting item that reaches it; else the
 * first that fits the attack (melee: a close weapon; ranged: a weapon of short range or more;
 * fantascience: a power or fantascience item; oldtech: an oldtech item or a power), and Unarmed Damage
 * only when nothing else fits. '' = not chosen.
 */
export function suggestAttackItem(actor, attack, entries = attackItems(actor, attack)) {
  // NPCs attack with their own damage by default (items can still be picked)
  if (actor?.type === ActorType.NPC) return '';
  const favorite = actor?.system?.[attack]?.favorite_item;
  if (favorite && entries.some(e => e.id === favorite)) return favorite;
  const fits = ATTACK_FITS[attack] ?? (() => true);
  // Unarmed is the last resort: suggested only when nothing else fits
  const unarmed = entries.find(e => e.unarmed);
  entries = entries.filter(e => !e.unarmed);
  const preferred = entries.filter(fits);
  const target = Array.from(game.user.targets ?? [])[0];
  const source = tokenFor(actor);
  const measured = target && source && target !== source ? measureTokens(source, target) : null;
  if (measured) {
    const reaches = e => e.band === null || e.band >= measured.band;
    // Fantascience and oldtech need an item that fits (its feature, or a power): no plain weapon
    const fallback = ['fantascience', 'oldtech'].includes(attack)
      ? null
      : entries.find(e => reaches(e) && !e.fantascience && !e.oldtech);
    const pick = preferred.find(reaches) ?? fallback;
    if (pick) return pick.id;
  }
  return preferred[0]?.id ?? unarmed?.id ?? '';
}

/**
 * How far a target is beyond a range (0 close … 3 long): 1 zone beyond → disadvantage suggested,
 * 2 or more → it doesn't reach (disadvantage still preselected); a thrown weapon beyond short (within its range) → disadvantage
 * suggested. Returns { beyond, mode, note } or null without a target or a known range.
 */
function rangeAdvice(measuredBand, rangeBand, throwing = false) {
  if (rangeBand === null || rangeBand === undefined || rangeBand < 0) return null;
  const beyond = measuredBand - rangeBand;
  const range = bandLabel(rangeBand);
  // Out of reach: disadvantage is still preselected, in case the Referee lets it be rolled
  if (beyond >= 2) return { beyond, mode: RollMode.DISADVANTAGE, note: game.i18n.format('SDM.Zones.OutOfRangeFar', { range }) };
  if (beyond === 1) return { beyond, mode: RollMode.DISADVANTAGE, note: game.i18n.format('SDM.Zones.OutOfRangeOne', { range }) };
  if (throwing && measuredBand > 1) return { beyond: 0, mode: RollMode.DISADVANTAGE, note: game.i18n.localize('SDM.Zones.ThrowingPenalty') };
  return null;
}

/** The roll mode suggested for attacking the current target with an item entry (attackItems), or null. */
export function attackRangeRollMode(actor, entry, attack = '') {
  if (!entry || !setting('zoneRangeCheck', true) || !zonesActive()) return null;
  const target = Array.from(game.user.targets ?? [])[0];
  const source = tokenFor(actor);
  const measured = target && source && target !== source ? measureTokens(source, target) : null;
  if (!measured) return null;
  // A melee attack reaches close, whatever the item: beyond it the attack is the wrong one (the Roll
  // button warns); disadvantage is still preselected, in case the Referee lets it be rolled
  if (attack === 'melee' && measured.band > 0) return RollMode.DISADVANTAGE;
  return rangeAdvice(measured.band, entry.band, entry.throwing)?.mode ?? null;
}

/**
 * A row for the roll preview: the target's zone and, when the weapon or power has a range, whether
 * it reaches (the attack dialog's With list shows each item's range). No penalty is applied: the book
 * leaves modifiers to the Referee. `melee`: a melee attack, which reaches close whatever the item
 * (a bow swung at someone): beyond close it says so.
 */
export function targetRangeHtml(actor, { range = '', throwing = false, melee = false } = {}) {
  if (!setting('zoneRangeCheck', true) || !zonesActive()) return '';
  const target = Array.from(game.user.targets ?? [])[0];
  const source = tokenFor(actor);
  if (!target || !source || target === source) return '';
  const measured = measureTokens(source, target);
  if (!measured) return '';
  const units = canvas.scene.grid.units ?? '';
  const shown = `${bandLabel(measured.band)} · ~${Math.round(measured.units * 10) / 10}${units ? ` ${units}` : ''}`;
  const max = ZONE_BANDS.indexOf(`${range ?? ''}`.trim().toLowerCase());
  const meleeTooFar = melee && measured.band > 0;
  const note = meleeTooFar
    ? game.i18n.format('SDM.Zones.MeleeOnlyClose', { name: target.name, zone: bandLabel(measured.band) })
    : null;
  const advice = meleeTooFar ? null : rangeAdvice(measured.band, max >= 0 ? max : null, throwing);
  const shownNote = note ?? advice?.note ?? '';
  // A penalty suggested (disadvantage, or the Bonus and Penalty row's -1 / -6 / -1d6 instead)
  const penalty = meleeTooFar || advice?.mode === RollMode.DISADVANTAGE;
  // The attack can't work as it is (it doesn't reach, or melee beyond close): the Roll button warns
  const unreachable = meleeTooFar || (advice?.beyond ?? 0) >= 2;
  return (
    `<div class="sdm-roll-preview-row sdm-range-row${shownNote ? ' warn' : ''}${penalty ? ' penalty' : ''}${unreachable ? ' unreachable' : ''}">` +
    `<span>${esc(game.i18n.format('SDM.Zones.Target', { name: target.name }))}</span> <code>${esc(shown)}</code>` +
    (shownNote ? `<div class="sdm-range-note"><i class="fa-solid fa-triangle-exclamation"></i> ${esc(shownNote)}</div>` : '') +
    `</div>`
  );
}

/**
 * A row for the roll preview when a physical attack has no line of effect (a wall or a closed door
 * between the two tokens). Empty for a mental or social attack (the mind and words go through walls),
 * for an area's attack (helpers/areas checks the area), without a target or when it reaches.
 */
export function targetLineOfEffectHtml(actor, { attackTarget = AttackTarget.PHYSICAL, target = null } = {}) {
  if (attackTarget !== AttackTarget.PHYSICAL) return '';
  const targetToken = target?.document ? target : (tokenFor(target) ?? Array.from(game.user.targets ?? [])[0]);
  const source = tokenFor(actor);
  if (!targetToken || !source || targetToken === source || hasLineOfEffect(source, targetToken)) return '';
  return (
    `<div class="sdm-roll-preview-row sdm-range-row sdm-no-line warn">` +
    `<i class="fa-solid fa-triangle-exclamation"></i> ${esc(game.i18n.localize('SDM.Zones.NoLineOfEffect'))}` +
    `</div>`
  );
}

/* -------------------------------------------- */
/*  Free attack when disengaging                */
/* -------------------------------------------- */

// The adversary can't take the free attack (the conditions' own rules: can't act, unplayable)
const OUT_OF_FIGHT = ['dead', 'unconscious', 'incapacitated', 'sleep', 'paralysis', 'petrified', 'stun', 'mad', 'surprised'];
// The adversary's attacks have disadvantage (blinded, poisoned, prone, confused; nauseated: physical rolls)
const ATTACKS_WITH_DISADVANTAGE = ['blind', 'poison', 'prone', 'confused', 'nauseated'];
// Compendium traits with a rule about it: Springer jumps away after attacking without provoking it;
// Eerie Sense isn't fooled by invisibility
const SPRINGER = { key: 'SDM.NPCTraitSpringer', uuid: 'Compendium.sdm.npc_traits.Item.zjxXwFmJSugiYpCA', names: ['springer', 'saltador'] };
const EERIE_SENSE = { uuid: 'Compendium.sdm.npc_extras.Item.Sovrg4bu8g5PO3X3', names: ['eerie sense', 'sentido estranho'] };

function hasTrait(actor, { key, uuid, names = [] }) {
  return !!actor?.items?.some(
    item =>
      (key && item.getFlag?.('sdm', 'npcTraitKey') === key) ||
      (uuid && item._stats?.compendiumSource === uuid) ||
      names.includes(`${item.name ?? ''}`.trim().toLowerCase())
  );
}

const conditionName = id => game.i18n.localize(`SDM.Condition.${id}.Name`).toLowerCase();

/* -------------------------------------------- */
/*  Reach ("longer, so it attacks first in close combat")                  */
/* -------------------------------------------- */

/** A readied weapon with the reach feature (traits have no features). */
export function hasReach(actor) {
  return !!actor?.items?.some(item => item.system?.readied && item.system?.features?.has?.('reach'));
}

/** Can this actor act (strike first)? Not dead, unconscious, asleep, stunned, paralyzed, petrified or mad. */
const canAct = actor => !OUT_OF_FIGHT.some(id => actor?.statuses?.has(id));

/**
 * Adversaries with reach whose close zone a token enters going from one position to another, in a
 * started combat: they strike first. Not when the token has reach too. Same rules as the free attack.
 */
function reachEntered(doc, from, to) {
  if (!canvas?.ready || doc.parent !== canvas.scene || !zonesActive() || hasReach(doc.actor)) return [];
  const combat = game.combat;
  if (!combat?.started || !combat.combatants.some(c => c.tokenId === doc.id)) return [];
  const limits = sceneZoneLimits();
  const perUnit = metersPerUnit();
  const found = [];
  for (const other of doc.parent.tokens) {
    if (other === doc || other.disposition === doc.disposition || (other.hidden && !game.user.isGM)) continue;
    if (!hasReach(other.actor) || !canAct(other.actor)) continue;
    if (flying(doc) && !flying(other)) continue;
    if (combat.combatants.find(c => c.tokenId === other.id)?.isDefeated) continue;
    const before = unitsBetween(doc, other, from) * perUnit;
    const after = unitsBetween(doc, other, to) * perUnit;
    if (before > limits.close && after <= limits.close) found.push({ token: other, details: [] });
  }
  return found;
}

/**
 * Already in close combat: a melee attack (by an attacker without reach) on an adversary with reach
 * whose turn hasn't come yet this round — the reach wielder strikes first. The note, or ''.
 */
export function reachFirstNote(actor, targetActor, { attack = '', attackerHasReach = null } = {}) {
  if (!actor || !targetActor || attack !== 'melee') return '';
  if (attackerHasReach ?? hasReach(actor)) return '';
  if (!hasReach(targetActor) || !canAct(targetActor)) return '';
  const combat = game.combat;
  if (!combat?.started) return '';
  const combatant = combat.combatants.find(c => c.actor === targetActor || (c.token?.actor ?? null) === targetActor);
  if (!combatant || combatant.isDefeated) return '';
  const index = combat.turns.findIndex(c => c.id === combatant.id);
  if (index < 0 || index <= combat.turn) return '';
  return game.i18n.format('SDM.Zones.ReachFirst', { name: targetActor.name });
}

/**
 * Enemies whose close zone a token leaves going from one position (top-left x, y) to another, in a
 * started combat on the current scene, each as { token, details }. Tokens of the same disposition are
 * allies; any other disposition (friendly, neutral, hostile, secret) is an adversary. Hidden tokens
 * only count for the Referee (a player never learns of them this way); defeated ones and those that
 * can't act are left out, and a flying token gets out of reach of an adversary that doesn't fly.
 * `details` says why the attack is harder: the adversary's conditions with disadvantage, the token
 * invisible (unless the adversary has Eerie Sense), the adversary frightened (it may not attack).
 */
function enemiesLeft(doc, from, to) {
  if (!canvas?.ready || doc.parent !== canvas.scene || !zonesActive()) return [];
  const combat = game.combat;
  if (!combat?.started || !combat.combatants.some(c => c.tokenId === doc.id)) return [];
  const limits = sceneZoneLimits();
  const perUnit = metersPerUnit();
  const enemies = [];
  for (const other of doc.parent.tokens) {
    if (other === doc || other.disposition === doc.disposition || (other.hidden && !game.user.isGM)) continue;
    const statuses = other.actor?.statuses ?? new Set();
    if (OUT_OF_FIGHT.some(id => statuses.has(id))) continue;
    if (combat.combatants.find(c => c.tokenId === other.id)?.isDefeated) continue;
    if (flying(doc) && !flying(other)) continue;
    const before = unitsBetween(doc, other, from) * perUnit;
    const after = unitsBetween(doc, other, to) * perUnit;
    if (before <= limits.close && after > limits.close) {
      const harder = ATTACKS_WITH_DISADVANTAGE.filter(id => statuses.has(id)).map(conditionName);
      if (doc.actor?.statuses?.has('invisible') && !hasTrait(other.actor, EERIE_SENSE)) harder.push(conditionName('invisible'));
      const details = [];
      // The adversary's attack has the disadvantage (its conditions, or the token moving away invisible)
      if (harder.length) details.push(game.i18n.format('SDM.Zones.FreeAttackDisadvantage', { name: other.name, reasons: harder.join(', ') }));
      // Frightened: it may not attack; an NPC tests its morale (characters have no morale)
      if (statuses.has('fear')) {
        details.push(game.i18n.localize(other.actor?.type === ActorType.NPC ? 'SDM.Zones.FreeAttackFrightenedNpc' : 'SDM.Zones.FreeAttackFrightened'));
      }
      enemies.push({ token: other, details });
    }
  }
  return enemies;
}

/** "Bob (disadvantage: blinded), Ana" and, for a Springer, that jumping away after attacking is safe. */
function describeEnemies(doc, enemies) {
  const names = enemies.map(({ token, details }) => (details.length ? `${token.name} (${details.join('; ')})` : token.name));
  let text = new Intl.ListFormat(game.i18n.lang, { type: 'conjunction' }).format(names);
  if (hasTrait(doc.actor, SPRINGER)) text += ` · ${game.i18n.localize('SDM.Zones.FreeAttackSpringer')}`;
  return text;
}

/** Whether a token is flying: the fly condition, or the movement action the token's HUD picks. */
function flying(doc) {
  return !!doc?.actor?.statuses?.has?.('fly') || doc?.movementAction === 'fly';
}

/**
 * A move's cost so far, in the world unit: the path's own, terrain and the movement action included
 * (climbing and difficult terrain cost more; a teleport costs nothing). Falls back to the distance.
 */
function costOf(measurement) {
  return (Number(measurement?.cost ?? measurement?.distance) || 0) * metersPerUnit();
}

/** The cost of a planned move (its waypoints, else the straight line to its destination), in the world unit. */
function moveCost(doc, waypoints, destination) {
  if (Array.isArray(waypoints) && waypoints.length) {
    try {
      return costOf(doc.measureMovementPath(waypoints));
    } catch {
      /* measure it by the straight line */
    }
  }
  const start = centerOf(doc);
  const end = centerOf(doc, destination.x, destination.y);
  return (canvas.grid.measurePath([start, end])?.distance ?? 0) * metersPerUnit();
}

/** The points of a move: where the token stands, then its waypoints (or just the destination). */
function movePoints(doc, waypoints, destination) {
  const points = [{ x: doc.x, y: doc.y }];
  if (Array.isArray(waypoints) && waypoints.length) {
    for (const waypoint of waypoints) points.push({ x: waypoint.x, y: waypoint.y });
  } else points.push({ x: destination.x, y: destination.y });
  // A waypoint on the spot makes no segment
  return points.filter((point, index) => index === 0 || point.x !== points[index - 1].x || point.y !== points[index - 1].y);
}

/** What a finder (enemies left, reach entered) finds along each segment of a move, each token once. */
function foundAlong(points, find) {
  const found = new Map();
  for (let i = 1; i < points.length; i++) {
    for (const entry of find(points[i - 1], points[i])) {
      if (!found.has(entry.token.id)) found.set(entry.token.id, entry);
    }
  }
  return [...found.values()];
}

/** True when a move of that cost takes more than the token's speed in a round (a careful retreat does not). */
function beyondItsSpeed(doc, cost) {
  const speed = Number(doc.actor?.system?.speed) || 0;
  return zonesForDistance(cost) > zonesPerRound(speed) + 1e-9;
}

// Enemies already noted this turn, per moving token: "combat.round.turn.token" → Set of enemy ids
const noted = new Map();

/**
 * Optional (off by default): on the moving token's own turn, a note whispered to the Referee that the
 * enemies it moved away from may make a free attack if it disengaged carelessly; once per enemy per
 * turn. Disengaging (as far as its speed) provokes nothing; fleeing notes the free attack's bonus. The
 * ruler warns the player before the move (see the token ruler below).
 */
function onPreUpdateToken(doc, changes, options, userId) {
  if (userId !== game.user.id || !('x' in changes || 'y' in changes)) return;
  if (!setting('freeAttackReminder', false)) return;
  const combat = game.combat;
  if (!combat?.started || combat.combatant?.tokenId !== doc.id) return;
  const destination = { x: changes.x ?? doc.x, y: changes.y ?? doc.y };
  // The move's waypoints (Foundry v14 keeps them, with their movement actions): a blink or a
  // teleport is not something an enemy can reach into
  const waypoints = options?.movement?.[doc.id]?.waypoints;
  const actions = CONFIG.Token.movement?.actions ?? {};
  if (Array.isArray(waypoints) && waypoints.some(waypoint => actions[waypoint.action]?.teleport)) return;
  const points = movePoints(doc, waypoints, destination);
  // Disengage: a careful retreat, guarding against counterattacks — as far as its speed in a round
  const statuses = doc.actor?.statuses ?? new Set();
  const disengaging =
    !statuses.has('flee') && statuses.has('disengage') && !beyondItsSpeed(doc, moveCost(doc, waypoints, destination));
  // The enemies along the way, not only those at the end (moving away and back counts too)
  const enemies = disengaging ? [] : foundAlong(points, (from, to) => enemiesLeft(doc, from, to));
  // Closing in on an adversary with reach: it strikes first (noted once per turn too)
  const reach = foundAlong(points, (from, to) => reachEntered(doc, from, to));
  const key = `${combat.id}.${combat.round}.${combat.turn}.${doc.id}`;
  if (!noted.has(key)) {
    noted.clear();
    noted.set(key, new Set());
  }
  const seen = noted.get(key);
  const freshReach = reach.filter(({ token }) => !seen.has(`reach.${token.id}`));
  freshReach.forEach(({ token }) => seen.add(`reach.${token.id}`));
  if (freshReach.length) {
    ChatMessage.create({
      speaker: ChatMessage.getSpeaker({ token: doc }),
      whisper: game.users.filter(user => user.isGM).map(user => user.id),
      flags: { sdm: { visibility: 'gm' } },
      content: `<p><i class="fa-solid fa-arrows-left-right-to-line"></i> ${esc(game.i18n.format('SDM.Zones.ReachEntered', { name: doc.name, enemies: describeEnemies(doc, freshReach) }))}</p>`
    });
  }
  const fresh = enemies.filter(({ token }) => !seen.has(token.id));
  if (!fresh.length) return;
  fresh.forEach(({ token }) => seen.add(token.id));
  ChatMessage.create({
    speaker: ChatMessage.getSpeaker({ token: doc }),
    whisper: game.users.filter(user => user.isGM).map(user => user.id),
    flags: { sdm: { visibility: 'gm' } },
    content: `<p><i class="fa-solid fa-person-running"></i> ${esc(game.i18n.format(statuses.has('flee') ? 'SDM.Zones.FreeAttackFlee' : 'SDM.Zones.FreeAttack', { name: doc.name, enemies: describeEnemies(doc, fresh) }))}</p>`
  });
}

/**
 * The ruler's warning at a waypoint of the move being planned: going there leaves an enemy's close
 * zone. Waypoints already walked this turn (stage "passed") get none, and neither do teleports.
 * A disengaging token provokes nothing while it stays within its speed; farther than that it is fleeing.
 */
function freeAttackWarning(token, waypoint) {
  if (!setting('freeAttackRulerWarning', true) || !token?.document || !waypoint) return '';
  if (waypoint.stage === 'passed' || !Number.isFinite(waypoint.x) || !Number.isFinite(waypoint.y)) return '';
  const doc = token.document;
  if (waypoint.x === doc.x && waypoint.y === doc.y) return '';
  if (waypoint.unreachable || waypoint.actionConfig?.teleport) return '';
  const statuses = doc.actor?.statuses ?? new Set();
  if (statuses.has('disengage') && !statuses.has('flee')) {
    if (!beyondItsSpeed(doc, costOf(waypoint.measurement))) return '';
    return game.i18n.localize('SDM.Zones.DisengageFar');
  }
  // The segment walked into this waypoint, its cost and terrain included
  const from = waypoint.previous ?? { x: doc.x, y: doc.y };
  const enemies = enemiesLeft(doc, from, waypoint);
  const reach = reachEntered(doc, from, waypoint);
  return [
    enemies.length
      ? game.i18n.format(statuses.has('flee') ? 'SDM.Zones.RulerWarningFlee' : 'SDM.Zones.RulerWarning', { enemies: describeEnemies(doc, enemies) })
      : '',
    reach.length ? game.i18n.format('SDM.Zones.RulerReach', { enemies: describeEnemies(doc, reach) }) : ''
  ]
    .filter(Boolean)
    .join(' ⚠ ');
}

/* -------------------------------------------- */
/*  Token ruler                                 */
/* -------------------------------------------- */

const RULER_COLORS = [0x3fb950, 0x3fb950, 0xd29922, 0xf85149];

/**
 * Color by the rounds the move takes at the token's speed: this round, next round, 3+ (a chase).
 * The movement's own cost is used, terrain and the action included (climbing costs more); a teleport
 * costs nothing and keeps its own color.
 */
function zoneStyle(token, waypoint, style) {
  if (!style || !setting('zoneRuler', true) || !token?.actor || !zonesActive(token.scene)) return style;
  if (waypoint?.actionConfig?.teleport) return style;
  // Proportional within zones: a slow token covers half of what a normal one does in a round
  const rounds = roundsForDistance(costOf(waypoint?.measurement), token.actor.system?.speed);
  return { ...style, color: RULER_COLORS[Math.min(rounds, 3)] };
}

function registerZoneRuler() {
  const Base = foundry.canvas?.placeables?.tokens?.TokenRuler;
  if (!Base) return;
  class SdmTokenRuler extends Base {
    _getGridHighlightStyle(waypoint, offset) {
      return zoneStyle(this.token, waypoint, super._getGridHighlightStyle(waypoint, offset));
    }

    _getSegmentStyle(waypoint) {
      return zoneStyle(this.token, waypoint, super._getSegmentStyle(waypoint));
    }

    // The label of a waypoint whose path leaves an enemy's close zone carries a warning
    _getWaypointLabelContext(waypoint, state) {
      const context = super._getWaypointLabelContext(waypoint, state);
      if (!context) return context;
      const warning = freeAttackWarning(this.token, waypoint);
      if (warning) {
        // The label prints the cost's units when there is a cost (v14 movement), else the units
        if (context.cost) context.cost = { ...context.cost, units: `${context.cost.units ?? ''} ⚠ ${warning}` };
        else context.units = `${context.units ?? ''} ⚠ ${warning}`;
        context.cssClass = `${context.cssClass ?? ''} sdm-free-attack-warning`.trim();
      }
      return context;
    }
  }
  CONFIG.Token.rulerClass = SdmTokenRuler;
}

/* -------------------------------------------- */
/*  Zones around a token (Token HUD)            */
/* -------------------------------------------- */

/** Close, short, medium; long is left uncolored. */
// Green / amber / orange, bright enough to read over any background (and over the Noosphere tint)
const ZONE_COLORS = [0x2ee85f, 0xffc21a, 0xff6d1f];
const ZONE_ALPHA = 0.32;
// Above this many grid cells the zones are drawn as shapes instead (huge scales, e.g. sea / air)
const MAX_CELLS = 20000;
const shown = new Map(); // token id → PIXI.Graphics | null (grid highlight layer)

const layerName = id => `sdm-zones-${id}`;

function clearZones(id) {
  if (!shown.has(id)) return;
  const graphics = shown.get(id);
  shown.delete(id);
  graphics?.destroy?.();
  try {
    canvas.interface?.grid?.destroyHighlightLayer?.(layerName(id));
  } catch {
    /* the canvas may already be torn down */
  }
}

function clearAllZones() {
  for (const id of [...shown.keys()]) clearZones(id);
}

/** The grid cell's outline (square, hex, …) at its top-left, as points. */
function cellPoints(grid, x, y) {
  const cx = x + grid.sizeX / 2;
  const cy = y + grid.sizeY / 2;
  return grid.getShape().map(point => ({ x: point.x + cx, y: point.y + cy }));
}

/** Draw the zones around a token: grid cells (measured like attacks) or, if too many, shapes. */
function drawZones(token) {
  const id = token.id;
  const previous = shown.get(id);
  previous?.destroy?.();
  canvas.interface.grid.destroyHighlightLayer?.(layerName(id));
  shown.set(id, null);

  const grid = canvas.grid;
  const colors = ZONE_COLORS;
  const alpha = ZONE_ALPHA;
  const limits = sceneZoneLimits();
  const perUnit = metersPerUnit();
  // From the document: the final position, even while the token is still animating there
  const doc = token.document;
  const space = occupiedSpace(doc);
  // Cells up to medium's reach around the token's own space
  const pad = Math.ceil(limits.medium / perUnit / (Number(grid.distance) || 1)) + 1;
  let i0 = 0;
  let i1 = 0;
  let j0 = 0;
  let j1 = 0;
  if (space?.square) {
    ({ i0, i1, j0, j1 } = space.square);
  } else if (space) {
    i0 = Math.min(...space.cells.map(cell => cell.i));
    i1 = Math.max(...space.cells.map(cell => cell.i));
    j0 = Math.min(...space.cells.map(cell => cell.j));
    j1 = Math.max(...space.cells.map(cell => cell.j));
  }
  const rows = i1 - i0 + 1 + 2 * pad;
  const cols = j1 - j0 + 1 + 2 * pad;

  if (space && rows * cols <= MAX_CELLS) {
    // Cells drawn from the document: fills first, borders after, so no fill covers another's edge
    const own = space.square ? null : new Set(space.cells.map(cell => `${cell.i},${cell.j}`));
    const cells = [];
    for (let i = i0 - pad; i <= i1 + pad; i++) {
      for (let j = j0 - pad; j <= j1 + pad; j++) {
        if (space.square) {
          const { i0: si0, i1: si1, j0: sj0, j1: sj1 } = space.square;
          if (i >= si0 && i <= si1 && j >= sj0 && j <= sj1) continue;
        } else if (own.has(`${i},${j}`)) {
          continue;
        }
        const offset = { i, j };
        const units = cellToSpace(grid, offset, space);
        const band = bandForMeters(units * perUnit, limits);
        if (band > 2) continue;
        const { x, y } = grid.getTopLeftPoint(offset);
        cells.push({ i, j, x, y, band });
      }
    }
    if (!cells.length) return;
    const bands = new Map(cells.map(cell => [`${cell.i},${cell.j}`, cell.band]));
    const graphics = new PIXI.Graphics();
    for (const { x, y, band } of cells) {
      graphics.beginFill(colors[band], alpha).drawShape(new PIXI.Polygon(cellPoints(grid, x, y))).endFill();
    }
    // Only the frontier: an edge between two cells of different bands (or the outside)
    const width = Math.max(1, 2 * (canvas.dimensions?.uiScale ?? 1));
    const nudge = grid.size * 0.2;
    graphics.lineStyle(width, 0x000000, 0.9);
    for (const { x, y, band } of cells) {
      const points = cellPoints(grid, x, y);
      const cx = x + grid.sizeX / 2;
      const cy = y + grid.sizeY / 2;
      for (let k = 0; k < points.length; k++) {
        const a = points[k];
        const b = points[(k + 1) % points.length];
        const mx = (a.x + b.x) / 2;
        const my = (a.y + b.y) / 2;
        const length = Math.hypot(mx - cx, my - cy) || 1;
        const neighbor = grid.getOffset({ x: mx + ((mx - cx) / length) * nudge, y: my + ((my - cy) / length) * nudge });
        if (bands.get(`${neighbor.i},${neighbor.j}`) === band) continue;
        graphics.moveTo(a.x, a.y).lineTo(b.x, b.y);
      }
    }
    canvas.interface.addChild(graphics);
    shown.set(id, graphics);
    return;
  }

  // Gridless or huge: rings growing from the token's shape (medium, short, close; each over the larger)
  const pxPerUnit = (Number(grid.size) || 1) / (Number(grid.distance) || 1);
  const tokenBounds = boundsOf(doc);
  const graphics = new PIXI.Graphics();
  const rim = 3 * (canvas.dimensions?.uiScale ?? 1);
  for (let band = 2; band >= 0; band--) {
    const radius = (limits[LIMITS[band]] / perUnit) * pxPerUnit;
    const x = doc.x - radius;
    const y = doc.y - radius;
    const width = tokenBounds.width + radius * 2;
    const height = tokenBounds.height + radius * 2;
    const corner = Math.min(radius, width / 2, height / 2);
    // A black rim under the band's line, so the ring reads over any background
    graphics.lineStyle(rim + 3, 0x000000, 0.9).drawRoundedRect(x, y, width, height, corner);
    graphics.lineStyle(rim, colors[band], 0.9).beginFill(colors[band], alpha / 2);
    graphics.drawRoundedRect(x, y, width, height, corner);
    graphics.endFill();
  }
  canvas.interface.addChild(graphics);
  shown.set(id, graphics);
}

/**
 * Hold to show (keybinding): the zones of the user's single selected token, else of their main
 * character's token on this scene, else of the one paired with it (a weapon and its bearer: the
 * bearer shows them when the weapon itself is not on the scene); released, they go (a token whose
 * zones were turned on from the Token HUD keeps them).
 */
const held = new Set();

function heldZonesToken() {
  const controlled = canvas.tokens?.controlled ?? [];
  if (controlled.length === 1) return controlled[0];
  if (controlled.length > 1) return null;
  const character = game.user?.character;
  if (!character) return null;
  // Tokens on the canvas (this scene) only
  const onScene = actor =>
    actor?.getActiveTokens?.()?.find(token => token.document?.parent === canvas.scene) ?? null;
  return onScene(character) ?? onScene(bondPartner(character));
}

function showHeldZones() {
  if (!setting('zoneHighlight', true) || !canvas?.ready || !zonesActive()) return false;
  const token = heldZonesToken();
  if (!token || shown.has(token.id)) return false;
  drawZones(token);
  held.add(token.id);
  return true;
}

function hideHeldZones() {
  if (!held.size) return false;
  for (const id of held) clearZones(id);
  held.clear();
  return true;
}

function toggleZones(token) {
  // Turned on from the HUD while held: it stays after the key is released
  if (held.delete(token.id)) return true;
  if (shown.has(token.id)) clearZones(token.id);
  else drawZones(token);
  return shown.has(token.id);
}

function onRenderTokenHUDZones(hud, html) {
  if (!setting('zoneHighlight', true) || !zonesActive()) return;
  const token = hud?.object;
  const root = html?.querySelectorAll ? html : html?.[0];
  if (!token || !root || root.querySelector('.sdm-zones-toggle')) return;
  const button = document.createElement('button');
  button.type = 'button';
  button.classList.add('control-icon', 'sdm-zones-toggle');
  if (shown.has(token.id)) button.classList.add('active');
  // The hold key, when there is one: "… · or hold Z"
  const key = bindingLabel(currentBinding('showZonesHold'));
  const label = key
    ? game.i18n.format('SDM.Zones.HighlightButtonHold', { button: game.i18n.localize('SDM.Zones.HighlightButton'), key })
    : game.i18n.localize('SDM.Zones.HighlightButton');
  button.dataset.tooltip = label;
  button.setAttribute('aria-label', label);
  button.innerHTML = '<i class="fa-solid fa-ruler-combined" inert></i>';
  button.addEventListener('click', event => {
    event.preventDefault();
    event.stopPropagation();
    button.classList.toggle('active', toggleZones(token));
  });
  (root.querySelector('.col.left') ?? root).append(button);
}

/** Keep the zones on the token as it moves; drop them when it is released or removed. */
function setupZoneHighlight() {
  Hooks.on('renderTokenHUD', onRenderTokenHUDZones);
  Hooks.on('updateToken', (doc, changes) => {
    if (!shown.has(doc.id) || !['x', 'y', 'width', 'height'].some(key => key in changes)) return;
    const token = doc.object;
    if (!token || doc.parent !== canvas.scene) return clearZones(doc.id);
    drawZones(token);
  });
  Hooks.on('controlToken', (token, controlled) => {
    if (!controlled) clearZones(token.id);
  });
  Hooks.on('deleteToken', doc => clearZones(doc.id));
  Hooks.on('canvasTearDown', () => shown.clear());
  // The scene's zone scale or grid changed: redraw
  Hooks.on('updateScene', (scene, changes) => {
    if (scene !== canvas.scene || !(foundry.utils.hasProperty(changes, 'flags.sdm') || 'grid' in changes)) return;
    for (const id of [...shown.keys()]) {
      const token = canvas.tokens.get(id);
      // A travel map (scale "none") has no zones
      if (token && zonesActive(scene)) drawZones(token);
      else clearZones(id);
    }
  });
}

/* -------------------------------------------- */
/*  Scene config                                */
/* -------------------------------------------- */

/** "Zones" in the scene's Grid tab: the scale and, optionally, each limit in meters. */
function onRenderSceneConfig(app, element) {
  const root = element instanceof HTMLElement ? element : element?.[0];
  const scene = app.document;
  if (!root || !scene || root.querySelector('.sdm-scene-zones')) return;
  const tab = root.querySelector('.tab[data-tab="grid"]') ?? root.querySelector('form') ?? root;
  const flags = scene.getFlag('sdm', 'zones') ?? {};
  const worldKey = worldZoneScale();
  const l = key => game.i18n.localize(key);
  const options = [
    `<option value="">${esc(game.i18n.format('SDM.Zones.WorldDefault', { scale: l(`SDM.Zones.Scale.${worldKey}`) }))}</option>`,
    ...ZONE_SCALE_KEYS.map(
      key => `<option value="${key}"${scaleKey(flags.scale) === key ? ' selected' : ''}>${esc(l(`SDM.Zones.Scale.${key}`))}</option>`
    ),
    `<option value="${NO_ZONES}"${flags.scale === NO_ZONES ? ' selected' : ''}>${esc(l('SDM.Zones.Scale.none'))}</option>`
  ].join('');
  const limitRow = limit => `
    <div class="form-group">
      <label>${esc(game.i18n.format('SDM.Zones.LimitLabel', { zone: l(CONFIG.SDM.rangeType[limit]) }))}</label>
      <div class="form-fields">
        <input type="number" name="flags.sdm.zones.${limit}" value="${positive(flags[limit]) ?? ''}" min="0" step="any" data-limit="${limit}">
        <span class="units">${worldUnit()}</span>
      </div>
    </div>`;
  const fieldset = document.createElement('fieldset');
  fieldset.className = 'sdm-scene-zones';
  fieldset.innerHTML = `
    <legend>${esc(l('SDM.Zones.SceneLegend'))}</legend>
    <div class="form-group">
      <label>${esc(l('SDM.Zones.SceneScale'))}</label>
      <div class="form-fields"><select name="flags.sdm.zones.scale">${options}</select></div>
    </div>
    <p class="hint sdm-zones-about"></p>
    <p class="hint sdm-zones-mismatch"></p>
    <div class="sdm-zones-limits">
      ${LIMITS.map(limitRow).join('')}
      <p class="hint">${esc(l('SDM.Zones.SceneHint'))}</p>
    </div>`;
  tab.append(fieldset);
  // Empty numbers use the selected scale: show its values as placeholders. Under the select: what the
  // scale is for, its grid, how many squares each zone is on this scene's grid, and a warning when the
  // grid doesn't suit it. Follows the grid inputs of the same form as they change.
  const select = fieldset.querySelector('select');
  const about = fieldset.querySelector('.sdm-zones-about');
  const mismatch = fieldset.querySelector('.sdm-zones-mismatch');
  const form = root.querySelector('form') ?? root;
  // A grid size in the world unit, with the other unit beside it ("5 ft (1.5 m)")
  const unit = worldUnit();
  const other = unit === 'm' ? 'ft' : 'm';
  const meters = value => {
    const n = Math.round(value * 100) / 100;
    const o = Math.round(convertDistance(n, unit, other) * 100) / 100;
    return `${n} ${unit} (${o} ${other})`;
  };
  const refresh = () => {
    const none = select.value === NO_ZONES;
    fieldset.querySelector('.sdm-zones-limits').hidden = none;
    mismatch.textContent = '';
    if (none) {
      about.textContent = l('SDM.Zones.ScaleUse.none');
      return app.setPosition?.({ height: 'auto' });
    }
    const key = select.value || worldKey;
    const scale = getZoneScale(key);
    const limits = Object.fromEntries(
      LIMITS.map(limit => {
        const typed = positive(fieldset.querySelector(`input[data-limit="${limit}"]`)?.value);
        return [limit, typed ?? scale[limit]];
      })
    );
    fieldset.querySelectorAll('input[data-limit]').forEach(input => (input.placeholder = `${scale[input.dataset.limit]}`));
    const distance = Number(form.querySelector('[name="grid.distance"]')?.value) || Number(scene.grid?.distance) || 1;
    const units = form.querySelector('[name="grid.units"]')?.value ?? scene.grid?.units;
    const perSquare = distance * metersPerUnit({ grid: { units } });
    const [min, max] = SCALE_GRID[unit][key] ?? [perSquare, perSquare];
    const squares = limit => Math.floor(limits[limit] / perSquare + 1e-9);
    about.textContent = [
      l(`SDM.Zones.ScaleUse.${key}`),
      game.i18n.format('SDM.Zones.SuggestedGrid', { grid: min === max ? meters(min) : `${meters(min)} – ${meters(max)}` }),
      game.i18n.format('SDM.Zones.HereSquares', { close: squares('close'), short: squares('short'), medium: squares('medium') })
    ].join(' ');
    if (perSquare < min * 0.66 || perSquare > max * 1.5 || squares('close') < 1) {
      mismatch.textContent = game.i18n.format('SDM.Zones.GridMismatch', {
        here: meters(perSquare),
        grid: min === max ? meters(min) : `${meters(min)} – ${meters(max)}`
      });
    }
    app.setPosition?.({ height: 'auto' });
  };
  select.addEventListener('change', refresh);
  fieldset.addEventListener('input', event => event.target.matches('input[data-limit]') && refresh());
  form.querySelectorAll('[name="grid.distance"], [name="grid.units"]').forEach(input => input.addEventListener('change', refresh));
  refresh();
  app.setPosition?.({ height: 'auto' });
}

/* -------------------------------------------- */
/*  Setup                                       */
/* -------------------------------------------- */

/* -------------------------------------------- */
/*  Reach badge on combatants                   */
/* -------------------------------------------- */

/**
 * Wherever combatants are drawn (the combat tracker, carousel / dock tracker modules…), each element
 * tagged with a combatant id gets a reach badge when its actor holds a readied reach weapon.
 */
function markReachCombatants(app, html) {
  const root = html instanceof HTMLElement ? html : html?.[0] ?? app?.element;
  const combat = game.combat;
  if (!root?.querySelectorAll || !combat) return;
  for (const element of root.querySelectorAll('[data-combatant-id]')) {
    const combatant = combat.combatants.get(element.dataset.combatantId);
    const reach = hasReach(combatant?.actor);
    const badge = element.querySelector(':scope .sdm-reach-badge');
    if (!reach) {
      badge?.remove();
      continue;
    }
    if (badge) continue;
    const icon = document.createElement('i');
    icon.className = 'fa-solid fa-arrows-left-right-to-line sdm-reach-badge';
    icon.dataset.tooltip = game.i18n.localize('SDM.Zones.ReachBadge');
    icon.setAttribute('aria-label', icon.dataset.tooltip);
    // The core tracker: next to the name; other trackers: a corner of the combatant's card
    const name = element.querySelector('.token-name .name, .token-name h4, .token-name strong, .token-name');
    if (name) name.append(' ', icon);
    else {
      icon.classList.add('sdm-reach-badge-corner');
      if (getComputedStyle(element).position === 'static') element.style.position = 'relative';
      element.append(icon);
    }
  }
}

/** Readying / dropping a reach weapon refreshes the combat tracker(s). */
function refreshReachBadges(item) {
  if (!item?.system?.features?.has?.('reach') || !game.combat) return;
  if (!game.combat.combatants.some(c => c.actor === item.parent)) return;
  ui.combat?.render();
  game.combat.render?.();
}

/** Called at init. */
export function setupZones() {
  Hooks.on('renderCombatTracker', markReachCombatants);
  Hooks.on('renderApplicationV2', markReachCombatants);
  Hooks.on('renderApplication', markReachCombatants);
  Hooks.on('updateItem', refreshReachBadges);
  Hooks.on('createItem', refreshReachBadges);
  Hooks.on('deleteItem', refreshReachBadges);
  registerZoneRuler();
  Hooks.on('preUpdateToken', onPreUpdateToken);
  Hooks.on('renderSceneConfig', onRenderSceneConfig);
  Hooks.on('preCreateScene', onPreCreateScene);
  // Numbers saved in another unit (worlds from before the unit setting): convert them once
  Hooks.once('ready', () => {
    if (setting('zoneValuesUnit', 'm') !== worldUnit()) convertWorldUnit({ scenes: false });
  });
  setupZoneHighlight();
}
