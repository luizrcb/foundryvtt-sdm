/**
 * The carousing table. One shared window: the Referee hosts it, players sit down with a character,
 * the active character plays the week and the carousing rules are settled through the app.
 */
import { $fmt, $l10n } from '../../helpers/globalUtils.mjs';
import { RollType } from '../../helpers/constants.mjs';
import { templatePath } from '../../helpers/templates.mjs';
import SDMRoll from '../../rolls/sdmRoll.mjs';
import { CarousingAudio } from './CarousingAudio.mjs';
import CarousingConfig from './CarousingConfig.mjs';
import { builtInCarousingTable } from './default-table.mjs';
import { CarousingSocket } from './CarousingSocket.mjs';
import { CarousingState } from './CarousingState.mjs';
import { PLAY_COST } from './games/common.mjs';
import { GAME_IDS, GAMES } from './games/index.mjs';
import { carousingConfig, costChainText, debtPenaltyFor, resolveTableRow } from './rules.mjs';

const { ApplicationV2, HandlebarsApplicationMixin } = foundry.applications.api;

export default class CarousingApp extends HandlebarsApplicationMixin(ApplicationV2) {
  static DEFAULT_OPTIONS = {
    id: 'sdm-carousing',
    classes: ['sdm', 'sdm-carousing-app'],
    tag: 'form',
    window: { title: 'SDM.Carousing.Title', icon: 'fa-solid fa-martini-glass-citrus', resizable: true },
    position: { width: 1060, height: 780 },
    form: { submitOnChange: false, closeOnSubmit: false },
    actions: {
      openTable: CarousingApp.#onOpenTable,
      closeTable: CarousingApp.#onCloseTable,
      openConfig: CarousingApp.#onOpenConfig,
      toggleSound: CarousingApp.#onToggleSound,
      startWeek: CarousingApp.#onStartWeek,
      rollCheck: CarousingApp.#onRollCheck,
      useHeroDice: CarousingApp.#onUseHeroDice,
      settle: CarousingApp.#onSettle,
      newWeek: CarousingApp.#onNewWeek,
      nextCharacter: CarousingApp.#onNextCharacter,
      setActive: CarousingApp.#onSetActive,
      selectGame: CarousingApp.#onSelectGame,
      gameAction: CarousingApp.#onGameAction,
      resetGame: CarousingApp.#onResetGame
    }
  };

  static PARTS = {
    app: { template: templatePath('app/carousing/app'), scrollable: ['.sdm-carousing'] }
  };

  static open() {
    const app = (CarousingApp._instance ??= new CarousingApp());
    app.render(true);
    return app;
  }

  _lastRoll = null;
  _lastTotal = null;
  _lastRollActor = '';
  _lastRollCost = 0;
  _lastCheckSource = '';
  _spinTicker = null;

  get socket() {
    return CarousingSocket.getInstance();
  }

  get session() {
    return CarousingState.getInstance().data;
  }

  #row(state = this.session) {
    const builtIn = builtInCarousingTable();
    if (state.tableId === builtIn.id) return builtIn;
    const { tables, defaultId } = carousingConfig();
    const valid = tables.filter(table => !!table.uuid);
    return (
      valid.find(table => table.id === state.tableId) ??
      valid.find(table => table.id === defaultId) ??
      valid[0] ??
      builtIn
    );
  }

  async _prepareContext(options) {
    const context = await super._prepareContext(options);
    const state = this.session;
    const isGM = game.user.isGM;
    const isSolo = !game.users.activeGM;
    const activeActor = state.activeActorUuid ? fromUuidSync(state.activeActorUuid) : null;
    const config = carousingConfig();
    const tables = config.tables.filter(table => !!table.uuid);
    const builtIn = builtInCarousingTable();
    const row = this.#row(state);
    const table = row ? await resolveTableRow(row) : null;
    const tableReady = this.socket.isHost() ? !!table : !!row;
    const canAct = isGM
      ? true
      : state.open
        ? !state.activeUserId || state.activeUserId === game.user.id
        : !game.users.activeGM;
    const gameModule = GAMES[state.game] ?? GAMES[GAME_IDS[0]] ?? null;
    const activeGameId = gameModule?.id ?? state.game;
    const gameView = gameModule && state.gameState ? gameModule.view(state.gameState) : null;
    const plays = Number(state.plays) || 0;
    const maxPlays = Number(state.maxPlays) || 3;
    const chips = Number(gameView?.chips ?? 0);
    const exhausted = plays >= maxPlays || chips < PLAY_COST;
    if (gameView) {
      gameView.canAct = canAct;
      gameView.plays = plays;
      gameView.maxPlays = maxPlays;
      gameView.playCost = PLAY_COST;
      gameView.done = state.phase === 'result' || (exhausted && gameView.status !== 'playing');
      if (exhausted) {
        gameView.canStart = false;
        gameView.canDeal = false;
        gameView.canSpin = false;
      }
    }
    const characters = game.actors
      .filter(actor => actor.type === 'character' && (isGM || actor.isOwner))
      .map(actor => ({
        uuid: actor.uuid,
        name: actor.name,
        img: actor.img,
        selected: actor.uuid === state.activeActorUuid
      }));
    const participants = (state.participants ?? []).map(participant => ({
      ...participant,
      active: participant.actorUuid === state.activeActorUuid,
      done: !!participant.done
    }));
    const waitingUser = state.activeUserId ? game.users.get(state.activeUserId) : null;

    context.isGM = isGM;
    context.isSolo = isSolo;
    context.isHost = this.socket.isHost();
    context.soundsOn = CarousingAudio.enabled();
    context.open = state.open;
    context.tableStateLabel = state.open
      ? $l10n('SDM.Carousing.TableOpen')
      : isGM || isSolo
        ? $l10n('SDM.Carousing.Solo')
        : $l10n('SDM.Carousing.TableClosed');
    context.hostName = state.hostId ? game.users.get(state.hostId)?.name ?? '' : '';
    context.showWeek = isGM || state.open || isSolo;
    context.canAct = canAct;
    context.waitingFor =
      state.open && !canAct && waitingUser
        ? $fmt('SDM.Carousing.Waiting', { name: waitingUser.name })
        : '';
    context.phase = state.phase;
    context.characters = characters;
    context.noCharacters = characters.length === 0;
    context.activeActor = activeActor
      ? { uuid: activeActor.uuid, name: activeActor.name, img: activeActor.img }
      : null;
    context.participants = participants;
    context.tables = [
      { ...builtIn, label: builtIn.name, selected: row?.id === builtIn.id },
      ...tables.map(entry => ({
        ...entry,
        label: entry.name || entry.uuid,
        selected: entry.id === row?.id
      }))
    ];
    context.selectedTableId = row?.id ?? '';
    context.tableName = row?.name || table?.name || row?.uuid || '';
    context.tableMissing = !table && this.socket.isHost();
    context.cost = state.cost;
    context.costChainText = costChainText(state.costChain);
    context.costDiceTotal = state.costDiceTotal;
    context.costPerDie = state.costPerDie;
    context.purse = state.purse;
    context.checkTotal = state.checkTotal;
    context.checkPenalty = state.checkPenalty;
    context.result = state.result;
    context.game = activeGameId;
    context.gameOptions = GAME_IDS.map(id => ({
      id,
      label: $l10n(GAMES[id].labelKey),
      icon: GAMES[id].icon,
      selected: id === activeGameId
    }));
    context.gameFlavor = gameModule ? $l10n(gameModule.flavorKey) : '';
    context.gameHelp = gameModule ? $l10n(gameModule.helpKey) : '';
    context.gameView = gameView;
    context.canStartWeek = canAct && !!activeActor && tableReady && state.cost === 0;
    context.canRollCheck =
      canAct && !!activeActor && tableReady && state.cost > 0 && state.checkTotal === null;
    context.canSettle =
      canAct &&
      !!activeActor &&
      tableReady &&
      state.checkTotal !== null &&
      state.phase !== 'result' &&
      state.gameState?.phase !== 'spinning';
    context.canHeroDice =
      canAct &&
      !!this._lastRoll &&
      this._lastRollActor === state.activeActorUuid &&
      this._lastRollCost === state.cost &&
      !state.heroUsed &&
      state.checkTotal !== null &&
      state.phase !== 'result';
    context.plays = plays;
    context.maxPlays = maxPlays;
    context.canGame =
      canAct &&
      state.cost > 0 &&
      state.phase !== 'result' &&
      plays < maxPlays &&
      chips >= PLAY_COST &&
      gameView?.status !== 'playing';
    return context;
  }

  _onFirstRender(context, options) {
    super._onFirstRender?.(context, options);
    this._state = CarousingState.getInstance();
    this._lastSoundId = Number(this.session.sound?.id) || 0;
    this._onStateChange = () => {
      const sound = this.session.sound;
      if (sound?.id && sound.id !== this._lastSoundId) {
        this._lastSoundId = sound.id;
        CarousingAudio.play(sound.key);
      }
      this.#syncSpinTicker();
      if (this.rendered) this.render();
    };
    this._state.onChange(this._onStateChange);
    this._boundSelect = this.#onSelectChange.bind(this);
    this.element.addEventListener('change', this._boundSelect);
    this._boundUnlock = () => CarousingAudio.unlock();
    this.element.addEventListener('pointerdown', this._boundUnlock);
    this.socket.hello();
    this.#syncSpinTicker();
  }

  _onClose(options) {
    super._onClose?.(options);
    this.#stopSpinTicker();
    this._state?.offChange(this._onStateChange);
    if (CarousingApp._instance === this) CarousingApp._instance = null;
  }

  #syncSpinTicker() {
    const spinning =
      this.session.game === 'slots' &&
      this.session.phase !== 'result' &&
      this.session.gameState?.phase === 'spinning';
    if (spinning && !this._spinTicker) {
      this._spinTicker = setInterval(() => CarousingAudio.play('reel'), 150);
    } else if (!spinning) {
      this.#stopSpinTicker();
    }
  }

  #stopSpinTicker() {
    if (!this._spinTicker) return;
    clearInterval(this._spinTicker);
    this._spinTicker = null;
  }

  #onSelectChange(event) {
    const select = event.target.closest('[data-carousing-select]');
    if (!select) return;
    if (select.dataset.carousingSelect === 'actor') {
      if (!select.value) return;
      this.socket.request('join', { actorUuid: select.value });
      return;
    }
    if (select.dataset.carousingSelect === 'table') {
      if (!game.user.isGM) return;
      this.socket.request('setTable', { tableId: select.value });
    }
  }

  static #onOpenTable() {
    this.socket.request('open');
  }

  static #onCloseTable() {
    this.socket.request('close');
  }

  static #onOpenConfig() {
    CarousingConfig.open();
  }

  static async #onToggleSound() {
    await CarousingAudio.toggle();
    this.render();
  }

  static #onStartWeek() {
    this.socket.request('startWeek');
  }

  static #onRollCheck() {
    return this.#rollCheck();
  }

  static #onUseHeroDice() {
    return this.#useHeroDice();
  }

  static #onSettle() {
    this.socket.request('settle');
  }

  static #onNewWeek() {
    this.socket.request('newWeek');
  }

  static #onNextCharacter() {
    this.socket.request('nextCharacter');
  }

  static #onSetActive(event, target) {
    const actorUuid = target.dataset.actorUuid;
    if (actorUuid) this.socket.request('setActive', { actorUuid });
  }

  static #onSelectGame(event, target) {
    const game = target.dataset.game;
    if (game) this.socket.request('setGame', { game });
  }

  static #onResetGame() {
    this.socket.request('resetGame');
  }

  static #onGameAction(event, target) {
    const payload = { action: target.dataset.gameAction };
    if (!payload.action) return;
    if (target.dataset.guess) payload.guess = target.dataset.guess;
    if (target.dataset.index !== undefined) payload.index = Number(target.dataset.index);
    if (target.dataset.color) payload.color = target.dataset.color;
    this.socket.request('gameAction', payload);
  }

  async #rollCheck() {
    const state = this.session;
    const actor = state.activeActorUuid ? fromUuidSync(state.activeActorUuid) : null;
    if (!(actor instanceof Actor)) {
      ui.notifications.warn($l10n('SDM.Carousing.Error.NoActor'));
      return;
    }
    if (!state.cost) {
      ui.notifications.warn($l10n('SDM.Carousing.Error.NoCost'));
      return;
    }
    const row = this.#row(state);
    if (!row) {
      ui.notifications.warn($l10n('SDM.Carousing.Error.NoTable'));
      return;
    }
    const penalty = debtPenaltyFor(actor, state.cost, row.debtPenalty);
    const checkId = foundry.utils.randomID();
    const sdmRoll = new SDMRoll({
      actor,
      type: RollType.ABILITY,
      from: $fmt('SDM.Carousing.CheckFrom', { table: row.name || $l10n('SDM.Carousing.Title') }),
      ability: row.ability || '',
      modifier: penalty ? `${penalty}` : '',
      explodingDice: true,
      extraFlags: { sdm: { noHeroDice: true, carousing: { id: checkId } } }
    });
    try {
      await sdmRoll.evaluate();
    } catch (error) {
      console.error('SDM | Carousing check failed', error);
      ui.notifications.error($l10n('SDM.Carousing.Error.Roll'));
      return;
    }
    this._lastRoll = sdmRoll.roll;
    this._lastTotal = sdmRoll.roll.total;
    this._lastRollActor = actor.uuid;
    this._lastRollCost = state.cost;
    this._lastCheckSource = checkId;
    this.socket.request('setCheck', {
      total: sdmRoll.roll.total,
      penalty,
      ability: row.ability || '',
      source: checkId
    });
  }

  async #useHeroDice() {
    const state = this.session;
    const actor = state.activeActorUuid ? fromUuidSync(state.activeActorUuid) : null;
    if (!(actor instanceof Actor) || !this._lastRoll || state.heroUsed) return;
    if (this._lastRollActor !== state.activeActorUuid || this._lastRollCost !== state.cost) return;
    let _promptHeroOptions;
    let HeroDiceEngine;
    let HeroDiceUI;
    try {
      const modules = await Promise.all([
        import('../../rolls/hero_dice/index.mjs'),
        import('../../rolls/hero_dice/core/HeroDiceEngine.mjs'),
        import('../../rolls/hero_dice/ui/HeroDiceUi.mjs')
      ]);
      _promptHeroOptions = modules[0]._promptHeroOptions;
      HeroDiceEngine = modules[1].HeroDiceEngine;
      HeroDiceUI = modules[2].HeroDiceUI;
    } catch (error) {
      console.error('SDM | Hero dice modules failed', error);
      return;
    }
    const bonusHDPool = game.settings.get('sdm', 'bonusHeroDicePool') || 0;
    const touristDice = actor.system.tourist_dice?.enabled
      ? Number(actor.system.tourist_dice.value) || 0
      : 0;
    const maxDice = (Number(actor.system.hero_dice?.value) || 0) + touristDice;
    if (maxDice < 1 && bonusHDPool < 1) {
      ui.notifications.warn($fmt('SDM.ErrorActorNoHeroDice', { actor: actor.name }));
      return;
    }
    const options = await _promptHeroOptions(actor, bonusHDPool);
    if (!options) return;
    const { heroicQty = 0, heroMode = 'increase' } = options;
    const quantity = parseInt(heroicQty || 0, 10);
    if (quantity > maxDice) return;
    let result;
    try {
      result = await HeroDiceEngine.process(this._lastRoll, quantity, bonusHDPool, actor, {
        mode: heroMode
      });
    } catch (error) {
      console.error('SDM | Carousing hero dice failed', error);
      ui.notifications.error($l10n('SDM.Carousing.Error.Roll'));
      return;
    }
    if (bonusHDPool > 0) {
      const { requestSettingUpdate } = await import('../../settingsSocket.mjs');
      await requestSettingUpdate('bonusHeroDicePool', 0);
    }
    try {
      await HeroDiceUI.renderResultToChat(
        result,
        actor,
        {
          sdm: {
            carousing: { id: this._lastCheckSource },
            sourceMessage: this._lastCheckSource
          }
        },
        bonusHDPool,
        heroMode
      );
    } catch (error) {
      console.error('SDM | Carousing hero dice card failed', error);
      ui.notifications.error($l10n('SDM.Carousing.Error.Roll'));
      return;
    }
    this._lastTotal = result.total;
    this.socket.request('setCheck', {
      total: result.total,
      penalty: state.checkPenalty,
      ability: state.checkAbility,
      source: this._lastCheckSource,
      hero: true
    });
    this._lastRoll = null;
  }
}
