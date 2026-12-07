/** Carousing settings: the world's table list, kept by the Referee (editors in CarousingConfig). */
import { CAROUSING_SOUNDS_SETTING } from './CarousingAudio.mjs';

export const CAROUSING_SETTING = 'carousing';

export function registerCarousingSettings() {
  game.settings.register('sdm', CAROUSING_SETTING, {
    scope: 'world',
    config: false,
    type: Object,
    default: { seeded: false, tables: [], defaultId: '' },
    onChange: () => {
      import('./CarousingApp.mjs')
        .then(module => {
          const app = module.default?._instance;
          if (app?.rendered) app.render();
        })
        .catch(() => {});
    }
  });

  game.settings.register('sdm', CAROUSING_SOUNDS_SETTING, {
    scope: 'client',
    config: false,
    type: Boolean,
    default: true
  });
}
