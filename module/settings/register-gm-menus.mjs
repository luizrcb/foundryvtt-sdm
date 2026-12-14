import SoundConfig from '../app/sound-config.mjs';
import {
  SDMClientSettingsConfig,
  SDMWorldSettingsConfig
} from './sdm-gm-group-configs.mjs';

export function registerSDMGMSettingMenus() {
  game.settings.registerMenu('sdm', '00-client', {
    name: 'SDM.Menu.Client.Name',
    hint: 'SDM.Menu.Client.Hint',
    label: 'SDM.Menu.Client.Label',
    icon: 'fa-solid fa-user rust',
    type: SDMClientSettingsConfig,
    restricted: false
  });

  game.settings.registerMenu('sdm', '01-world', {
    name: 'SDM.Menu.World.Name',
    label: 'SDM.Menu.World.Label',
    icon: 'fa-solid fa-gears',
    type: SDMWorldSettingsConfig,
    restricted: true
  });

  // What plays at each moment: the Referee's overrides for the default sound tables.
  game.settings.register('sdm', 'soundRules', {
    name: 'SDM.SoundConfigTitle',
    scope: 'world',
    config: false,
    type: Object,
    default: {}
  });

  // Which library supplies the defaults: PSFX (default; the selector is hidden for now) or SSE.
  game.settings.register('sdm', 'soundLibrary', {
    name: 'SDM.SoundLibrary',
    scope: 'world',
    config: false,
    type: String,
    default: 'psfx'
  });

  game.settings.registerMenu('sdm', '02-sound', {
    name: 'SDM.SoundConfigName',
    label: 'SDM.SoundConfigLabel',
    hint: 'SDM.SoundConfigHint',
    icon: 'fa-solid fa-volume-high',
    type: SoundConfig,
    restricted: true
  });
}
