import { templatePath } from '../helpers/templates.mjs';
import { TILE_SENSES } from '../canvas/detectionModes.mjs';

/**
 * The Tile sheet with a Sentidos tab (canvas/detectionModes, canvas/visibility): a tile can say which
 * senses find it, and it is then drawn only for the clients whose tokens find it with one of them.
 * None ticked: an ordinary tile, drawn for everyone.
 */
const Base = foundry.applications.sheets.TileConfig;
const { footer, ...PARTS } = Base.PARTS;

export class SdmTileConfig extends Base {
  static PARTS = {
    ...PARTS,
    senses: { template: templatePath('app/tile/senses') },
    footer
  };

  static TABS = {
    sheet: {
      ...Base.TABS.sheet,
      tabs: [...Base.TABS.sheet.tabs, { id: 'senses', icon: 'fa-solid fa-eye', label: 'SDM.Tile.SensesTab' }]
    }
  };

  /** @inheritDoc */
  async _preparePartContext(partId, context, options) {
    const partContext = await super._preparePartContext(partId, context, options);
    if (partId === 'senses') {
      const tile = this.document;
      partContext.senses = [...TILE_SENSES]
        .map(id => ({ id, label: CONFIG.Canvas.detectionModes[id]?.label ?? id }))
        .sort((a, b) => game.i18n.localize(a.label).localeCompare(game.i18n.localize(b.label), game.i18n.lang))
        .map(entry => ({ ...entry, checked: !!tile.getFlag('sdm', `senses.${entry.id}`) }));
    }
    return partContext;
  }
}
