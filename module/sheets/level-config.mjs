import { templatePath } from '../helpers/templates.mjs';
import { isNoosphereLevel } from '../helpers/noosphere.mjs';
import { openMapEditor } from '../app/map-editor/index.mjs';

/**
 * The Level sheet with the Noosphere checkbox (H14, helpers/noosphere.mjs): a level marked as a
 * mental echo, over the floor it mirrors (or over any floor, when none is picked). Its own background
 * (a tinted copy of that floor's, by default), walls, lights and regions are its own.
 */
const Base = foundry.applications.sheets.LevelConfig;

export class SdmLevelConfig extends Base {
  static DEFAULT_OPTIONS = {
    ...Base.DEFAULT_OPTIONS,
    actions: {
      ...(Base.DEFAULT_OPTIONS.actions ?? {}),
      editMap: SdmLevelConfig.#onEditMap
    }
  };

  static #onEditMap(event, target) {
    event.preventDefault();
    const level = this.document;
    const scene = level?.parent;
    if (scene) openMapEditor(scene, level);
  }

  static PARTS = {
    body: Base.PARTS.body,
    noosphere: { template: templatePath('app/level/noosphere') },
    footer: Base.PARTS.footer
  };

  /** @inheritDoc */
  async _prepareContext(options) {
    const context = await super._prepareContext(options);
    const document = this.document;
    const scene = document.parent;
    const noosphere = !!document.getFlag('sdm', 'noosphere');
    const stored = document.getFlag('sdm', 'noosphereFrom');
    const viewed = canvas?.scene === scene && canvas?.level && !isNoosphereLevel(canvas.level) ? canvas.level.id : '';
    context.buttons = [
      {
        type: 'button',
        icon: 'fa-solid fa-pen-ruler',
        label: 'SDM.MapEditor.Open',
        action: 'editMap'
      },
      ...(context.buttons ?? [])
    ];
    return Object.assign(context, {
      noosphere,
      materialLevels: Object.fromEntries(
        (scene?.levels?.filter(level => !isNoosphereLevel(level)) ?? []).map(level => [level.id, level.name])
      ),
      mirroredLevel: stored ?? viewed
    });
  }
}
