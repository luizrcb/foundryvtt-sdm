/**
 * The editable map document stored in flags.sdm.mapEditor.
 *
 * The shape follows the reference editor closely (elements, relative Bézier handles, variants),
 * with the additions the Foundry integration needs: theme, grid, settings and bake metadata.
 * Colours are deliberately absent from elements: they come from map-themes.mjs so switching a
 * theme recolours the whole map and the baked image stays consistent.
 */

import { DEFAULT_THEME, isTheme } from './map-themes.mjs';

export const MAP_VERSION = 1;
export const MAX_VERSION_STATES = 20;
export const MAP_MAX_SIDE = 8192;
export const MAP_BAKE_MAX_SIDE = 10000;
export const MAP_MAX_PIXELS = 64 * 1024 * 1024;

export const PATH_VARIANTS = {
  route: { width: 3.5, label: 'SDM.MapEditor.Tool.route' },
  route2: { width: 2.5, label: 'SDM.MapEditor.Tool.route2' },
  river: { width: 30, label: 'SDM.MapEditor.Tool.river' },
  stream: { width: 12, label: 'SDM.MapEditor.Tool.stream' },
  paleWay: { width: 7, label: 'SDM.MapEditor.Tool.paleWay' },
  contourOrange: { width: 1.5, label: 'SDM.MapEditor.Tool.contourOrange' },
  contourPurple: { width: 1.6, label: 'SDM.MapEditor.Tool.contourPurple' }
};

export const SYMBOL_TYPES = ['node', 'badge', 'diamond', 'time', 'compass', 'site'];
export const LABEL_TYPES = ['label', 'region', 'riverLabel', 'siteLabel'];
export const LABEL_POSITIONS = ['right', 'below', 'above', 'left'];
export const WATER_STYLES = ['lake', 'sea', 'marsh', 'pool'];
export const WATER_COLORS = ['natural', 'wine', 'radioactive', 'lava', 'frozen', 'oil'];
/** Colour variants of the map symbols (the theme supplies the actual colours). */
export const MARKER_COLORS = ['pale', 'ochre', 'black'];

const DEFAULT_TEXT = {
  node: 'LOCATION',
  badge: '1',
  diamond: '1',
  time: '09:30',
  label: 'LABEL',
  region: 'REGION',
  riverLabel: 'LABEL',
  siteLabel: 'Site name',
  site: ''
};

export function newId() {
  return globalThis.foundry?.utils?.randomID?.() ?? `m${Math.random().toString(36).slice(2, 12)}`;
}

/** Uppercase, trimmed, at most 160 characters — the reference's label rule. */
export function cleanLabel(value, fallback = '') {
  const text = String(value ?? '')
    .slice(0, 160)
    .split('\n')
    .map(line => line.trim())
    .join('\n')
    .toUpperCase();
  return text || fallback;
}

export function cleanTitle(value, fallback = 'UNTITLED ATLAS') {
  return String(value ?? '')
    .slice(0, 100)
    .trim()
    .toUpperCase() || fallback;
}

/** Handwritten site notes keep their case: the handwriting face only looks right in mixed case. */
export function cleanNote(value, fallback = '') {
  const text = String(value ?? '')
    .slice(0, 160)
    .split('\n')
    .map(line => line.trim())
    .join('\n');
  return text || fallback;
}

export function isPath(element) {
  return element?.type === 'path';
}

export function isBlob(element) {
  return element?.type === 'blob';
}

export function isSymbol(element) {
  return SYMBOL_TYPES.includes(element?.type) || LABEL_TYPES.includes(element?.type);
}

export function isTextLike(element) {
  return SYMBOL_TYPES.includes(element?.type) || LABEL_TYPES.includes(element?.type);
}

export function number(value, fallback = 0) {
  const n = Number(value);
  return Number.isFinite(n) ? n : fallback;
}

export function clamp(value, low, high) {
  return Math.max(low, Math.min(high, value));
}

export function point(x = 0, y = 0) {
  return { x: number(x), y: number(y), ix: 0, iy: 0, ox: 0, oy: 0 };
}

/** A localized default name for a new layer. */
function defaultLayerName(index) {
  return globalThis.game?.i18n?.format?.('SDM.MapEditor.LayerName', { number: index }) ?? `Layer ${index}`;
}

/** The map of a scene that has never been edited. */
export function defaultMap(scene = null) {
  const width = clamp(number(scene?.width, 1360), 400, MAP_MAX_SIDE);
  const height = clamp(number(scene?.height, 756), 400, MAP_MAX_SIDE);
  const layerId = newId();
  return {
    version: MAP_VERSION,
    id: newId(),
    theme: DEFAULT_THEME,
    title: cleanTitle(scene?.name),
    width,
    height,
    frame: false,
    topLine: false,
    grid: {
      size: clamp(number(scene?.grid?.size, 100), 8, 1000),
      show: false
    },
    settings: { snapNodes: true, snapGrid: false, snapAnchors: false, clickDraw: false },
    layers: [{ id: layerId, name: defaultLayerName(1), visible: true, locked: false }],
    activeLayerId: layerId,
    elements: [],
    bake: {
      version: 0,
      path: null,
      theme: null,
      format: 'webp',
      quality: 0.92,
      scale: 2,
      transparent: false,
      autoUpdate: true,
      dirty: false,
      target: null
    },
    versionStates: {}
  };
}

/** A complete, safe document from whatever is in the flag. */
export function normalizeMap(raw, scene = null) {
  const fallback = defaultMap(scene);
  if (!raw || typeof raw !== 'object') return fallback;

  const width = clamp(number(raw.width, fallback.width), 400, MAP_MAX_SIDE);
  const height = clamp(number(raw.height, fallback.height), 400, MAP_MAX_SIDE);
  const elements = Array.isArray(raw.elements)
    ? raw.elements.map(normalizeElement).filter(Boolean)
    : [];
  const grid = raw.grid && typeof raw.grid === 'object' ? raw.grid : {};
  const settings = raw.settings && typeof raw.settings === 'object' ? raw.settings : {};
  const bake = raw.bake && typeof raw.bake === 'object' ? raw.bake : {};

  const rawLayers = Array.isArray(raw.layers) ? raw.layers : [];
  const layerIds = new Set();
  const layers = [];
  for (const entry of rawLayers) {
    if (!entry || typeof entry !== 'object') continue;
    const id = typeof entry.id === 'string' && entry.id ? entry.id : newId();
    if (layerIds.has(id)) continue;
    layerIds.add(id);
    layers.push({
      id,
      name: String(entry.name || '').slice(0, 80) || defaultLayerName(layers.length + 1),
      visible: entry.visible !== false,
      locked: !!entry.locked
    });
  }
  if (!layers.length) {
    const id = newId();
    layerIds.add(id);
    layers.push({ id, name: defaultLayerName(1), visible: true, locked: false });
  }
  const activeLayerId = layerIds.has(raw.activeLayerId) ? raw.activeLayerId : layers[0].id;
  for (const element of elements) {
    if (!layerIds.has(element.layerId)) element.layerId = layers[0].id;
  }

  return {
    version: MAP_VERSION,
    id: typeof raw.id === 'string' && raw.id ? raw.id : newId(),
    theme: isTheme(raw.theme) ? raw.theme : DEFAULT_THEME,
    title: cleanTitle(raw.title, fallback.title),
    width,
    height,
    frame: !!raw.frame,
    topLine: !!raw.topLine,
    grid: {
      size: clamp(number(grid.size, fallback.grid.size), 8, 1000),
      show: !!grid.show
    },
    settings: {
      snapNodes: settings.snapNodes !== false,
      snapGrid: !!settings.snapGrid,
      snapAnchors: !!settings.snapAnchors,
      clickDraw: !!settings.clickDraw
    },
    layers,
    activeLayerId,
    elements,
    bake: {
      version: Math.max(0, Math.trunc(number(bake.version, 0))),
      path: typeof bake.path === 'string' && bake.path ? bake.path : null,
      theme: isTheme(bake.theme) ? bake.theme : null,
      format: bake.format === 'png' ? 'png' : 'webp',
      quality: clamp(number(bake.quality, 0.92), 0.1, 1),
      scale: [1, 2, 3].includes(Number(bake.scale)) ? Number(bake.scale) : 2,
      transparent: !!bake.transparent,
      autoUpdate: bake.autoUpdate !== false,
      dirty: !!bake.dirty,
      target: normalizeTarget(bake.target)
    },
    versionStates: normalizeVersionStates(raw.versionStates)
  };
}

/** Keep only the newest editable states; saved images are not removed. */
export function pruneVersionStates(states) {
  const entries = Object.entries(states)
    .filter(([key, value]) => /^\d+$/.test(key) && (value?.state || value?.file))
    .sort((a, b) => Number(b[0]) - Number(a[0]))
    .slice(0, MAX_VERSION_STATES);
  return Object.fromEntries(entries);
}

function normalizeVersionStates(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
  const out = {};
  for (const [key, value] of Object.entries(raw)) {
    if (!/^\d+$/.test(key) || !value || typeof value !== 'object') continue;
    // The state lives in a file next to the image (`file`); older maps kept it here (`state`)
    const file = typeof value.file === 'string' && value.file ? value.file : null;
    const state = value.state && typeof value.state === 'object' ? value.state : null;
    if (!file && !state) continue;
    out[key] = {
      savedAt: Math.max(0, Math.trunc(number(value.savedAt, 0))),
      bake:
        value.bake && typeof value.bake === 'object'
          ? {
              format: value.bake.format === 'png' ? 'png' : 'webp',
              quality: clamp(number(value.bake.quality, 0.92), 0.1, 1),
              scale: [1, 2, 3].includes(Number(value.bake.scale)) ? Number(value.bake.scale) : 2,
              transparent: !!value.bake.transparent,
              theme: isTheme(value.bake.theme) ? value.bake.theme : null
            }
          : null,
      ...(file ? { file } : { state })
    };
  }
  return pruneVersionStates(out);
}

function normalizeTarget(target) {
  if (!target || typeof target !== 'object') return null;
  if (target.type === 'background') {
    return { type: 'background', levelId: typeof target.levelId === 'string' ? target.levelId : null };
  }
  if (target.type === 'tile' && typeof target.tileId === 'string' && target.tileId) {
    return { type: 'tile', tileId: target.tileId };
  }
  return null;
}

export function normalizeElement(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const type = String(raw.type ?? '');
  let element = null;
  if (type === 'path') element = normalizePath(raw);
  else if (type === 'blob') element = normalizeBlob(raw);
  else if (SYMBOL_TYPES.includes(type) || LABEL_TYPES.includes(type)) element = normalizeSymbol(raw, type);
  if (!element) return null;
  element.hidden = !!raw.hidden;
  element.locked = !!raw.locked;
  return element;
}

function normalizePoints(points, minimum) {
  if (!Array.isArray(points)) return [];
  const out = points
    .filter(p => p && Number.isFinite(Number(p.x)) && Number.isFinite(Number(p.y)))
    .map(p => ({
      x: number(p.x),
      y: number(p.y),
      ix: number(p.ix, 0),
      iy: number(p.iy, 0),
      ox: number(p.ox, 0),
      oy: number(p.oy, 0)
    }));
  return out.length >= minimum ? out : [];
}

function normalizePath(raw) {
  const variant = Object.prototype.hasOwnProperty.call(PATH_VARIANTS, raw.variant) ? raw.variant : 'route';
  const points = normalizePoints(raw.points, 2);
  if (!points.length) return null;
  const links = ['route', 'route2', 'paleWay'].includes(variant);
  const width = clamp(number(raw.width, PATH_VARIANTS[variant].width), 0.5, 150);
  let widths = null;
  if (Array.isArray(raw.widths)) {
    widths = raw.widths
      .slice(0, points.length)
      .map(value => clamp(number(value, width), 0.5, 150));
    while (widths.length < points.length) widths.push(widths[widths.length - 1] ?? width);
  }
  return {
    id: typeof raw.id === 'string' && raw.id ? raw.id : newId(),
    type: 'path',
    layerId: typeof raw.layerId === 'string' && raw.layerId ? raw.layerId : null,
    variant,
    color: WATER_COLORS.includes(raw.color) ? raw.color : 'natural',
    width,
    widths,
    points,
    startNodeId: links && typeof raw.startNodeId === 'string' ? raw.startNodeId : null,
    endNodeId: links && typeof raw.endNodeId === 'string' ? raw.endNodeId : null
  };
}

function normalizeBlob(raw) {
  const points = normalizePoints(raw.points, 3);
  if (!points.length) return null;
  const variant = WATER_STYLES.includes(raw.variant) ? raw.variant : 'pool';
  const holes = Array.isArray(raw.holes)
    ? raw.holes
        .map(hole => {
          const holePoints = normalizePoints(hole?.points, 3);
          if (!holePoints.length) return null;
          return {
            id: typeof hole.id === 'string' && hole.id ? hole.id : newId(),
            points: holePoints
          };
        })
        .filter(Boolean)
    : [];
  return {
    id: typeof raw.id === 'string' && raw.id ? raw.id : newId(),
    type: 'blob',
    layerId: typeof raw.layerId === 'string' && raw.layerId ? raw.layerId : null,
    variant,
    color: WATER_COLORS.includes(raw.color) ? raw.color : 'natural',
    shoreWidth: clamp(number(raw.shoreWidth, variant === 'pool' ? 0 : 4), 0, 24),
    points,
    holes
  };
}

function normalizeSymbol(raw, type) {
  const element = {
    id: typeof raw.id === 'string' && raw.id ? raw.id : newId(),
    type,
    layerId: typeof raw.layerId === 'string' && raw.layerId ? raw.layerId : null,
    x: number(raw.x),
    y: number(raw.y),
    scale: clamp(number(raw.scale, 1), 0.2, 4),
    rotation: clamp(number(raw.rotation, 0), -360, 360),
    text:
      type === 'siteLabel'
        ? cleanNote(raw.text, DEFAULT_TEXT[type] ?? '')
        : cleanLabel(raw.text, DEFAULT_TEXT[type] ?? '')
  };
  if (type === 'node') {
    element.roman = String(raw.roman ?? '').slice(0, 12);
    element.labelPos = LABEL_POSITIONS.includes(raw.labelPos) ? raw.labelPos : 'right';
  }
  if (['node', 'diamond', 'badge', 'time', 'site'].includes(type)) {
    element.color = MARKER_COLORS.includes(raw.color) ? raw.color : '';
  }
  if (LABEL_TYPES.includes(type)) {
    element.letterSpacing = clamp(number(raw.letterSpacing, 0), 0, 30);
    element.uppercase = !!raw.uppercase;
    element.halo = raw.halo !== undefined ? !!raw.halo : type !== 'label';
  }
  if (type === 'time') element.fill = clamp(number(raw.fill, 0.25), 0, 1);
  if (type === 'compass') {
    element.style = raw.style === 'ring' ? 'ring' : 'arrow';
    element.top = ['north', 'east', 'south', 'west'].includes(raw.top) ? raw.top : 'east';
    element.labels = {
      north: cleanLabel(raw.labels?.north, ''),
      east: cleanLabel(raw.labels?.east, ''),
      south: cleanLabel(raw.labels?.south, ''),
      west: cleanLabel(raw.labels?.west, '')
    };
  }
  if (type === 'site') element.shape = raw.shape === 'square' ? 'square' : 'triangle';
  return element;
}

/** The first version of an element placed by a tool. */
export function newElement(type, variant, x, y, options = {}) {
  const scale = clamp(number(options.scale, 1), 0.2, 4);
  if (type === 'path') {
    return {
      id: newId(),
      type: 'path',
      layerId: options.layerId ?? null,
      variant: Object.prototype.hasOwnProperty.call(PATH_VARIANTS, variant) ? variant : 'route',
      color: 'natural',
      width: clamp(number(options.width, PATH_VARIANTS[variant]?.width ?? 3.5), 0.5, 150),
      widths: null,
      points: [point(x, y)],
      startNodeId: options.startNodeId ?? null,
      endNodeId: null
    };
  }
  if (type === 'blob') {
    const water = WATER_STYLES.includes(variant) ? variant : 'pool';
    return {
      id: newId(),
      type: 'blob',
      layerId: options.layerId ?? null,
      variant: water,
      color: 'natural',
      shoreWidth: water === 'pool' ? 0 : 4,
      points: [point(x, y)],
      holes: []
    };
  }
  if (type === 'compass') {
    return {
      id: newId(),
      type: 'compass',
      layerId: options.layerId ?? null,
      x: number(x),
      y: number(y),
      scale,
      rotation: 0,
      style: 'arrow',
      top: 'east',
      labels: { north: '', east: '', south: '', west: '' }
    };
  }
  const element = {
    id: newId(),
    type,
    layerId: options.layerId ?? null,
    x: number(x),
    y: number(y),
    scale: ['badge', 'diamond'].includes(type) ? scale * 0.8 : scale,
    rotation: 0,
    text:
      type === 'siteLabel'
        ? cleanNote(options.text, DEFAULT_TEXT[type] ?? '')
        : cleanLabel(options.text, DEFAULT_TEXT[type] ?? '')
  };
  if (type === 'node') {
    element.roman = '';
    element.labelPos = LABEL_POSITIONS.includes(options.labelPos) ? options.labelPos : 'right';
  }
  if (['node', 'diamond', 'badge', 'time', 'site'].includes(type)) {
    element.color = MARKER_COLORS.includes(options.color) ? options.color : '';
  }
  if (LABEL_TYPES.includes(type)) {
    element.letterSpacing = 0;
    element.uppercase = false;
    element.halo = type !== 'label';
  }
  if (type === 'time') element.fill = clamp(number(options.fill, 0.25), 0, 1);
  if (type === 'site') element.shape = options.shape === 'square' ? 'square' : 'triangle';
  return element;
}

/** History snapshots exclude bake metadata: undo should never roll back a baked file. */
export function snapshot(doc) {
  return JSON.stringify({
    version: MAP_VERSION,
    id: doc.id,
    theme: doc.theme,
    title: doc.title,
    width: doc.width,
    height: doc.height,
    frame: doc.frame,
    topLine: doc.topLine,
    grid: doc.grid,
    settings: doc.settings,
    layers: doc.layers,
    activeLayerId: doc.activeLayerId,
    elements: doc.elements
  });
}

export function restoreSnapshot(json) {
  return JSON.parse(json);
}

export function clone(value) {
  return JSON.parse(JSON.stringify(value));
}

/** The map size fits a canvas: warn early instead of failing inside toBlob. */
export function mapSizeProblem(doc, scale = 1) {
  const width = doc.width * scale;
  const height = doc.height * scale;
  const maxSide = scale > 1 ? MAP_BAKE_MAX_SIDE : MAP_MAX_SIDE;
  if (width > maxSide || height > maxSide) {
    return { code: 'side', max: maxSide };
  }
  if (width * height > MAP_MAX_PIXELS) {
    return { code: 'pixels', max: MAP_MAX_PIXELS };
  }
  return null;
}
