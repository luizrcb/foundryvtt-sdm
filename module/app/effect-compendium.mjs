import { templatePath } from '../helpers/templates.mjs';

const { Compendium } = foundry.applications.sidebar.apps;

/**
 * The field an effect's index needs to say where the effect applies: its reach (transfer on or off),
 * which the lists show as an icon (helpers/effects.mjs: effectTransferMark).
 */
export const EFFECT_INDEX_FIELDS = ['transfer'];

/**
 * The window that lists an effects pack. Same as the core one, except each entry shows the effect's
 * reach: an effect that follows its item to the bearer (transfer) or one that stays on the item.
 */
export class SdmEffectCompendium extends Compendium {
  /** @override */
  async _prepareDirectoryContext(context, options) {
    // A pack's index only carries what was asked for: ask for the effect's reach before listing it
    await this.collection.getIndex({ fields: EFFECT_INDEX_FIELDS }).catch(() => {});
    const prepared = await super._prepareDirectoryContext(context, options);
    context.entryPartial = templatePath('compendium/effect-index-entry');
    return prepared;
  }
}

/** The effects packs open in the system's own window (before the UI takes the pack's application class). */
export function registerEffectCompendium() {
  for (const pack of game.packs.values()) {
    if (pack.documentName === 'ActiveEffect') pack.applicationClass = SdmEffectCompendium;
  }
}
