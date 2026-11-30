/**
 * Entry points for the scene map editor.
 *
 * The editor is scene-bound: it reads and writes flags.sdm.mapEditor on the Scene it was opened
 * for. Only one window is kept per client; opening another scene replaces it.
 */

import { MapEditor } from './map-editor.mjs';

let instance = null;

export { MapEditor };

export async function openMapEditor(scene = canvas?.scene) {
  if (!game.user.isGM) {
    ui.notifications.warn(game.i18n.localize('SDM.MapEditor.GMOnly'));
    return null;
  }
  if (!scene) {
    ui.notifications.warn(game.i18n.localize('SDM.MapEditor.NoScene'));
    return null;
  }
  if (instance) {
    if (instance.scene?.id === scene.id) {
      instance.render({ force: true });
      instance.bringToTop?.();
      return instance;
    }
    await instance.close();
    instance = null;
  }
  instance = new MapEditor({ scene });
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
    button.addEventListener('click', () => openMapEditor(scene));
    if (group) group.insertAdjacentElement('afterend', button);
    else host.append(button);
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
