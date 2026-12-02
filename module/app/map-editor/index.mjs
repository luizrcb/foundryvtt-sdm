/**
 * Entry points for the scene map editor.
 *
 * The editor is scene-bound but map-bound to a Level: it reads and writes
 * flags.sdm.mapEditor on the Level it was opened for, so every scene level has its own map.
 * Only one window is kept per client; opening another scene or level replaces it.
 */

import { MapEditor } from './map-editor.mjs';
import { defaultMap, newElement } from './map-data.mjs';
import { softenAnchors } from './map-geometry.mjs';
import { createBakeCanvas } from './map-render.mjs';

let instance = null;

export { MapEditor };

export async function openMapEditor(scene = canvas?.scene, level = null) {
  if (!game.user.isGM) {
    ui.notifications.warn(game.i18n.localize('SDM.MapEditor.GMOnly'));
    return null;
  }
  const resolvedScene = scene ?? canvas?.scene ?? null;
  if (!resolvedScene) {
    ui.notifications.warn(game.i18n.localize('SDM.MapEditor.NoScene'));
    return null;
  }
  const resolvedLevel =
    level ??
    (canvas?.scene?.id === resolvedScene.id ? canvas.level : null) ??
    resolvedScene.initialLevel ??
    null;
  if (!resolvedLevel) {
    ui.notifications.warn(game.i18n.localize('SDM.MapEditor.NoLevel'));
    return null;
  }
  if (instance) {
    if (instance.scene?.id === resolvedScene.id && instance.level?.id === resolvedLevel.id) {
      instance.render({ force: true });
      instance.bringToTop?.();
      return instance;
    }
    await instance.close();
    instance = null;
  }
  instance = new MapEditor({ scene: resolvedScene, level: resolvedLevel });
  instance.render({ force: true });
  return instance;
}

/** Add the Scene Configuration button and close the editor with its scene. */
/**
 * Render a small sample with one of every tool, for a side-by-side look against the reference.
 * It does not touch the scene or the map flags.
 */
export function openReferenceSample() {
  if (!game.user.isGM) return null;
  const doc = defaultMap({ width: 960, height: 600, grid: { size: 48 } });
  doc.title = 'REFERENCE SAMPLE';
  doc.frame = true;
  doc.topLine = true;
  const layerId = doc.layers[0].id;
  const addPath = (variant, width, points) => {
    const element = newElement('path', variant, 0, 0, { width, layerId });
    element.points = softenAnchors(points);
    doc.elements.push(element);
  };
  addPath('route', 3.5, [
    { x: 100, y: 120 },
    { x: 260, y: 80 },
    { x: 430, y: 160 }
  ]);
  addPath('route2', 2.5, [
    { x: 120, y: 220 },
    { x: 300, y: 200 },
    { x: 480, y: 240 }
  ]);
  addPath('river', 30, [
    { x: 80, y: 320 },
    { x: 260, y: 300 },
    { x: 440, y: 360 },
    { x: 620, y: 320 }
  ]);
  addPath('stream', 12, [
    { x: 100, y: 420 },
    { x: 260, y: 400 },
    { x: 420, y: 440 }
  ]);
  addPath('paleWay', 7, [
    { x: 120, y: 500 },
    { x: 320, y: 460 },
    { x: 520, y: 500 }
  ]);
  addPath('contourOrange', 1.5, [
    { x: 600, y: 100 },
    { x: 700, y: 140 },
    { x: 820, y: 120 }
  ]);
  addPath('contourPurple', 1.6, [
    { x: 600, y: 180 },
    { x: 700, y: 200 },
    { x: 820, y: 180 }
  ]);
  const blob = newElement('blob', 'blob', 0, 0, { layerId });
  blob.points = softenAnchors(
    [
      { x: 700, y: 300 },
      { x: 780, y: 280 },
      { x: 840, y: 340 },
      { x: 760, y: 380 }
    ],
    true
  );
  doc.elements.push(blob);
  const node = newElement('node', 'node', 520, 160, {
    layerId,
    text: 'LOCATION',
    labelPos: 'right'
  });
  node.roman = 'I';
  doc.elements.push(node);
  doc.elements.push(newElement('badge', 'badge', 620, 300, { layerId, text: '2' }));
  doc.elements.push(newElement('diamond', 'diamond', 680, 340, { layerId, text: '3' }));
  doc.elements.push(newElement('time', 'time', 740, 400, { layerId, text: '09:30' }));
  doc.elements.push(newElement('label', 'label', 480, 560, { layerId, text: 'VIOLET LABEL' }));
  doc.elements.push(newElement('region', 'region', 680, 500, { layerId, text: 'REGION' }));
  doc.elements.push(newElement('riverLabel', 'riverLabel', 300, 320, { layerId, text: 'RIVER' }));

  const canvas = createBakeCanvas(doc, 'ultraviolet');
  const popout = new foundry.applications.apps.ImagePopout({
    src: canvas.toDataURL('image/png'),
    window: { title: game.i18n.localize('SDM.MapEditor.ReferenceSample') }
  });
  popout.render({ force: true });
  return popout;
}

export function setupMapEditor() {
  Hooks.on('renderSceneConfig', (app, element) => {
    const root = element instanceof HTMLElement ? element : element?.[0];
    const scene = app.document;
    if (!root || !scene || root.querySelector('.sdm-map-editor-open')) return;
    const background = root.querySelector('[name="background.src"]');
    const group = background?.closest('.form-group');
    const host = group ?? root.querySelector('.tab[data-tab="basics"]') ?? root.querySelector('form') ?? root;
    if (!host) return;
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'sdm-map-editor-open';
    button.innerHTML = `<i class="fa-solid fa-pen-ruler"></i> ${game.i18n.localize('SDM.MapEditor.Open')}`;
    button.addEventListener('click', () =>
      openMapEditor(scene, app.defaultLevel ?? scene.initialLevel ?? null)
    );
    if (group) group.insertAdjacentElement('afterend', button);
    else host.append(button);
  });

  Hooks.on('deleteLevel', level => {
    if (instance?.level?.id !== level.id) return;
    instance.close();
    instance = null;
  });

  Hooks.on('deleteScene', scene => {
    if (instance?.scene?.id !== scene.id) return;
    instance.close();
    instance = null;
  });

  Hooks.on('closeApplication', app => {
    if (app === instance) instance = null;
  });
}
