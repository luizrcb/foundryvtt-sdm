/**
 * Bake and apply the map image.
 *
 * The canvas comes from map-render.mjs, so the PNG/WebP is exactly the editor preview without the
 * selection overlay. Updates overwrite a single current image (`map.webp`/`map.png`); a versioned
 * copy (`map-v3.webp`) is only written when the user explicitly saves a version.
 */

import { mapSizeProblem } from './map-data.mjs';
import { createBakeCanvas } from './map-render.mjs';

const FilePicker = foundry.applications.apps.FilePicker.implementation;

function bakeError(code, message) {
  const error = new Error(message);
  error.code = code;
  return error;
}

async function ensureDirectory(path) {
  let current = '';
  for (const part of path.split('/').filter(Boolean)) {
    current = current ? `${current}/${part}` : part;
    try {
      await FilePicker.createDirectory('data', current);
    } catch (error) {
      if (!String(error?.message ?? '').toLowerCase().includes('exist')) throw error;
    }
  }
}

export function mapDirectory(doc, scene) {
  const world = game.world?.id ?? game.world?._id ?? 'world';
  return `worlds/${world}/sdm-maps/${scene.id}/${doc.id}`;
}

/**
 * Render the map to a blob and upload it as the current image. With `snapshot`, also upload the
 * same blob as the next numbered version.
 * @returns {Promise<{path: string, src: string, version: number, snapshotPath: string|null, format: string, quality: number, transparent: boolean, theme: string}>}
 */
export async function bakeMap(
  doc,
  scene,
  { format = 'webp', quality = 0.92, scale = 2, transparent = false, snapshot = false } = {}
) {
  const problem = mapSizeProblem(doc, scale);
  if (problem) throw bakeError('too-large', 'The map is too large to bake.');
  if (!scene) throw bakeError('no-scene', 'The scene is missing.');

  const canvas = createBakeCanvas(doc, doc.theme, { transparent, scale });
  const theme = doc.theme;
  const type = format === 'png' ? 'image/png' : 'image/webp';
  const blob = await new Promise((resolve, reject) => {
    canvas.toBlob(result => (result ? resolve(result) : reject(bakeError('blob', 'The canvas could not be exported.'))), type, quality);
  });

  const extension = format === 'png' ? 'png' : 'webp';
  const version = Math.max(0, Math.trunc(Number(doc.bake?.version) || 0)) + (snapshot ? 1 : 0);
  const directory = mapDirectory(doc, scene);
  await ensureDirectory(directory);

  const upload = async name => {
    const file = new File([blob], name, { type });
    const response = await FilePicker.upload('data', directory, file, {}, { notify: false });
    if (!response?.path) throw bakeError('upload', 'The image could not be uploaded.');
    return response.path;
  };

  const path = await upload(`map.${extension}`);
  const snapshotPath = snapshot ? await upload(`map-v${version}.${extension}`) : null;
  const revision = Date.now();

  return {
    path,
    src: `${path}?v=${revision}`,
    version,
    snapshotPath,
    format: format === 'png' ? 'png' : 'webp',
    quality,
    scale,
    transparent,
    theme
  };
}

/**
 * Save a version's editable state as a JSON file next to its image (`map-v3.json`), so the Level
 * keeps only a small index and every client doesn't download every saved version with the scene.
 * @returns {Promise<string>} the file's path
 */
export async function uploadVersionState(doc, scene, version, state) {
  const directory = mapDirectory(doc, scene);
  await ensureDirectory(directory);
  const file = new File([JSON.stringify(state)], `map-v${version}.json`, { type: 'application/json' });
  const response = await FilePicker.upload('data', directory, file, {}, { notify: false });
  if (!response?.path) throw bakeError('upload', 'The version could not be saved.');
  return response.path;
}

/** A version's editable state, read back from its file (null when it can't be read). */
export async function loadVersionState(path) {
  try {
    const response = await fetch(`${path}?v=${Date.now()}`);
    if (!response.ok) return null;
    const state = await response.json();
    return state && typeof state === 'object' ? state : null;
  } catch (error) {
    console.warn('SDM | Map editor: could not read a saved version', error);
    return null;
  }
}

/**
 * Apply a baked image to the scene, a tile or an image popout.
 * @returns {Promise<{target: object|null}>}
 */
export async function applyBakeTarget(doc, scene, result, options = {}) {
  const target = options.target ?? 'none';
  const src = result.src ?? result.path;
  let stored = null;

  if (target === 'background') {
    if (options.resizeScene && (scene.width !== doc.width || scene.height !== doc.height)) {
      await scene.update({ width: doc.width, height: doc.height });
    }
    if (options.useGrid && Number(scene.grid?.size) !== Number(doc.grid.size)) {
      await scene.update({ 'grid.size': doc.grid.size });
    }
    const level =
      (options.levelId && scene.levels?.get?.(options.levelId)) ||
      scene.initialLevel ||
      scene.levels?.first?.() ||
      null;
    if (level) {
      await scene.updateEmbeddedDocuments('Level', [
        {
          _id: level.id,
          background: {
            src,
            alphaThreshold: result.transparent ? 0 : 0.75
          }
        }
      ]);
      stored = { type: 'background', levelId: level.id };
    } else {
      await scene.update({ 'background.src': src });
      stored = { type: 'background', levelId: null };
    }
  } else if (target === 'tile') {
    const existing = options.tileId ? scene.tiles?.get?.(options.tileId) : null;
    if (options.tileId && !existing) throw bakeError('tile-missing', 'The tile was removed.');
    if (existing) {
      await existing.update({ 'texture.src': src });
      stored = { type: 'tile', tileId: existing.id };
    } else {
      const topLeft = options.tilePlacement === 'top-left';
      const [tile] = await scene.createEmbeddedDocuments('Tile', [
        {
          name: doc.title,
          levels: options.levelId ? [options.levelId] : [],
          texture: { src, anchorX: 0.5, anchorY: 0.5 },
          x: Math.round(topLeft ? doc.width / 2 : scene.width / 2),
          y: Math.round(topLeft ? doc.height / 2 : scene.height / 2),
          width: doc.width,
          height: doc.height
        }
      ]);
      stored = { type: 'tile', tileId: tile.id };
    }
  } else if (target === 'share') {
    const popout = new foundry.applications.apps.ImagePopout({
      src,
      window: { title: doc.title }
    });
    popout.render({ force: true });
    popout.shareImage();
    stored = null;
  }

  return { target: stored };
}
