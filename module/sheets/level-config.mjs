import { templatePath } from '../helpers/templates.mjs';

/**
 * The Level sheet with the Noosphere checkbox (H14, helpers/noosphere.mjs): a level marked as the
 * mental plane of the scene. Its own background (a tinted copy of the material one, by default for a
 * Noosphere) is the color filter that sets the plane apart; its walls, lights and regions are its own.
 */
const Base = foundry.applications.sheets.LevelConfig;

export class SdmLevelConfig extends Base {
  static PARTS = {
    body: Base.PARTS.body,
    noosphere: { template: templatePath('app/level/noosphere') },
    footer: Base.PARTS.footer
  };

  /** @inheritDoc */
  async _prepareContext(options) {
    const context = await super._prepareContext(options);
    return Object.assign(context, { noosphere: !!this.document.getFlag('sdm', 'noosphere') });
  }
}
