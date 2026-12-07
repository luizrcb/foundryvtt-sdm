/** Carousing settings: the world's table list, kept by the Referee (editors in CarousingConfig). */

export const CAROUSING_SETTING = 'carousing';

export function registerCarousingSettings() {
  game.settings.register('sdm', CAROUSING_SETTING, {
    scope: 'world',
    config: false,
    type: Object,
    default: { seeded: false, tables: [], defaultId: '' }
  });
}
