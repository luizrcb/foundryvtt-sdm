import { featureEnabled } from '../helpers/features.mjs';
import { $l10n } from '../helpers/globalUtils.mjs';
import { canDrawAreas, drawArea } from '../helpers/areas.mjs';
import { newDay, newSession, newWeek } from '../helpers/onceAbilities.mjs';
import { GroupCheckDialog } from './group-check/index.mjs';
import ContentImporter from './content-importer.mjs';
import TableCountersConfig from './table-counters-config.mjs';
import WorldTriggersConfig from './world-triggers-config.mjs';
import { openCarousing } from './carousing/index.mjs';
import { currentWeather, setWeather, weatherChoices, weatherPickerOn } from '../integrations/fxmaster.mjs';

const { HandlebarsApplicationMixin } = foundry.applications.api;
const { AbstractSidebarTab, Sidebar } = foundry.applications.sidebar;

/** The WTF sidebar tab: the system's own buttons. The Referee sees all of them, players the ones they can use. */
export default class WtfTab extends HandlebarsApplicationMixin(AbstractSidebarTab) {
  static DEFAULT_OPTIONS = {
    classes: ['sdm-wtf-tab', 'flexcol'],
    window: { title: 'SDM.WtfTab.Title' },
    actions: {
      newDay: WtfTab.#confirmThen('SDM.Once.NewDay', 'SDM.Once.NewDayConfirm', newDay),
      newWeek: WtfTab.#confirmThen('SDM.Once.NewWeek', 'SDM.Once.NewWeekConfirm', newWeek),
      newSession: WtfTab.#confirmThen('SDM.Once.NewSession', 'SDM.Once.NewSessionConfirm', newSession),
      heroDice: () => game.sdm.api.gm.giveHeroDice(),
      cash: () => game.sdm.api.gm.giveCash(),
      experience: () => game.sdm.api.gm.giveExperience(),
      groupCheck: () => (GroupCheckDialog._instance ?? new GroupCheckDialog()).render(true),
      importContent: () => ContentImporter.open(),
      tableCounters: () => TableCountersConfig.open(),
      worldTriggers: () => WorldTriggersConfig.open(),
      drawArea: () => drawArea(),
      carousing: () => openCarousing(),
      diceOracles: () => game.sdm.api.player.diceOracles()
    }
  };

  static tabName = 'wtf';

  static PARTS = {
    wtf: { template: 'systems/sdm/templates/sidebar/wtf.hbs', root: true }
  };

  static #confirmThen(title, content, run) {
    return async () => {
      const ok = await foundry.applications.api.DialogV2.confirm({
        window: { title: $l10n(title) },
        content: `<p>${foundry.utils.escapeHTML($l10n(content))}</p>`,
        rejectClose: false
      });
      if (ok) await run();
    };
  }

  async _prepareContext(options) {
    const context = await super._prepareContext(options);
    context.isGM = game.user.isGM;
    context.counters = featureEnabled('counters');
    context.canDrawAreas = canDrawAreas();
    // FXMaster's weather for the viewed scene (no Calendaria keeping it)
    context.weather = weatherPickerOn() && canvas?.scene ? { choices: weatherChoices(), current: currentWeather() } : null;
    return context;
  }

  _onRender(context, options) {
    super._onRender?.(context, options);
    this.element.querySelector('select[name="sdmWeather"]')?.addEventListener('change', event => {
      setWeather(event.currentTarget.value).catch(error => console.warn('SDM | Weather change failed', error));
    });
  }

  /** Add the tab to the sidebar, before Settings (call on init). */
  static register() {
    const tabs = {};
    for (const [key, tab] of Object.entries(Sidebar.TABS)) {
      if (key === 'settings') tabs.wtf = { tooltip: 'SDM.WtfTab.Title', icon: 'sdm-wtf-tab-icon' };
      tabs[key] = tab;
    }
    tabs.wtf ??= { tooltip: 'SDM.WtfTab.Title', icon: 'sdm-wtf-tab-icon' };
    Sidebar.TABS = tabs;
    CONFIG.ui.wtf = WtfTab;
  }
}
