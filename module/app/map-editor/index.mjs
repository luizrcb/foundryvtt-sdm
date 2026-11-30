/**
 * Entry points for the scene map editor.
 *
 * The editor is scene-bound but map-bound to a Level: it reads and writes
 * flags.sdm.mapEditor on the Level it was opened for, so every scene level has its own map.
 * Only one window is kept per client; opening another scene or level replaces it.
 */

import { MapEditor } from './map-editor.mjs';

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
