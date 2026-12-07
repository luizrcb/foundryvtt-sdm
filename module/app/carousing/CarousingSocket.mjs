/**
 * The carousing table's socket. The active Referee is the authority: players send actions, the host
 * validates them, updates the shared state and broadcasts it. With no active Referee the app is a
 * private, local table (no broadcast).
 */
import { $fmt, $l10n } from '../../helpers/globalUtils.mjs';
import { createChatMessage } from '../../helpers/chatUtils.mjs';
import { templatePath } from '../../helpers/templates.mjs';
import { giveExperience } from '../../macros/gm/giveExperience.mjs';
import { CarousingState } from './CarousingState.mjs';
import { BUILTIN_TABLE_ID, builtInCarousingTable } from './default-table.mjs';
import { GAMES } from './games/index.mjs';
import {
  carousingConfig,
  carousingPurse,
  costChainText,
  drawTableEntries,
  payCarousingCost,
  resolveTableRow,
  rollCost
} from './rules.mjs';

const CHANNEL = 'system.sdm.carousing';

/** The action that starts one play, per game. The whole week gets only a few of these. */
const STARTS_PLAY = {
  'high-low': 'start',
  slots: 'spin',
  roulette: 'spin',
  blackjack: 'deal',
  'video-poker': 'deal',
  mines: 'start'
};

const resetWeek = () => ({
  cost: 0,
  costChain: [],
  costDiceTotal: 0,
  purse: 0,
  gameState: null,
  phase: 'idle',
  checkTotal: null,
  checkPenalty: 0,
  checkAbility: 'cha',
  checkSource: '',
  heroUsed: false,
  result: null,
  lastGame: null,
  plays: 0,
  maxPlays: 3
});

export class CarousingSocket {
  static #instance = null;

  static getInstance() {
    if (!this.#instance) this.#instance = new CarousingSocket();
    return this.#instance;
  }

  constructor() {
    this.state = CarousingState.getInstance();
    this._applyingRemote = false;
    this._spinTimer = null;
    this.state.onChange(() => this._broadcastState());
    game.socket.on(CHANNEL, message => this._onMessage(message));
    Hooks.on('createChatMessage', message => this._onChatMessage(message));
  }

  /** A hero dice result made from a carousing check keeps the shared total in step. */
  _onChatMessage(message) {
    if (!message?.getFlag?.('sdm', 'isHeroResult')) return;
    const carousing = message.getFlag('sdm', 'heroFlags')?.sdm?.carousing;
    if (!carousing) return;
    const actor = message.actor;
    const state = this.state.data;
    if (!actor || actor.uuid !== state.activeActorUuid) return;
    if (state.phase === 'result' || state.result) return;
    const source = message.getFlag('sdm', 'heroOf') ?? '';
    if (source && state.checkSource && source !== state.checkSource) return;
    const total = message.rolls?.[0]?.total;
    if (!Number.isFinite(Number(total))) return;
    if (this.isHost()) {
      this.state.update({ checkTotal: Math.trunc(Number(total)), phase: 'check', heroUsed: true });
      return;
    }
    if (game.user.id === state.activeUserId) {
      this.request('setCheck', {
        total: Math.trunc(Number(total)),
        penalty: state.checkPenalty,
        ability: state.checkAbility,
        source: state.checkSource,
        hero: true
      });
    }
  }

  isSolo() {
    return !game.users.activeGM;
  }

  isHost() {
    const gm = game.users.activeGM;
    if (gm) return game.user === gm;
    return true;
  }

  request(action, payload = {}) {
    if (this.isHost()) {
      return this._handle({ action, payload, userId: game.user.id }).catch(error => {
        console.error('SDM | Carousing action failed', error);
        this._notify(game.user.id, 'SDM.Carousing.Error.Settle');
      });
    }
    game.socket.emit(CHANNEL, { action, payload, userId: game.user.id });
    return Promise.resolve();
  }

  /** Ask the host for the current table (a client that opens the app after the table started). */
  hello() {
    if (!this.isHost()) game.socket.emit(CHANNEL, { action: 'hello', userId: game.user.id });
  }

  _broadcastState() {
    if (!this.isHost() || this._applyingRemote || !game.users.activeGM) return;
    game.socket.emit(CHANNEL, { action: 'state', state: this.state.data, hostId: game.user.id });
  }

  _onMessage(message) {
    if (!message || typeof message !== 'object') return;
    if (message.action === 'state') {
      if (this.isHost()) return;
      this._applyingRemote = true;
      try {
        this.state.replaceState(message.state ?? {});
      } finally {
        this._applyingRemote = false;
      }
      return;
    }
    if (message.action === 'error') {
      if (message.userId === game.user.id) ui.notifications.warn($fmt(message.key, message.data ?? {}));
      return;
    }
    if (!this.isHost()) return;
    this._handle(message).catch(error => {
      console.error('SDM | Carousing action failed', error);
      this._notify(message.userId, 'SDM.Carousing.Error.Settle');
    });
  }

  _notify(userId, key, data = {}) {
    if (!userId || userId === game.user.id) {
      ui.notifications.warn($fmt(key, data));
      return;
    }
    game.socket.emit(CHANNEL, { action: 'error', userId, key, data });
  }

  _actor(state) {
    if (!state.activeActorUuid) return null;
    const document = fromUuidSync(state.activeActorUuid);
    return document instanceof Actor ? document : null;
  }

  _row(state) {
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

  _ownerId(actor) {
    const owner = game.users.find(
      user => !user.isGM && actor.testUserPermission(user, CONST.DOCUMENT_OWNERSHIP_LEVELS.OWNER)
    );
    return owner?.id ?? game.users.activeGM?.id ?? game.user.id;
  }

  _canControl(state, user) {
    if (user.isGM) return true;
    // A closed table is the Referee's private week (or a GM-less solo week).
    if (!state.open) return !game.users.activeGM;
    return !state.activeUserId || state.activeUserId === user.id;
  }

  _participant(state, actorUuid) {
    return (state.participants ?? []).find(participant => participant.actorUuid === actorUuid) ?? null;
  }

  /** Every broadcast carries the sound of the action; clients play it if they have the app open. */
  _nextSound(key = 'click') {
    return { id: (Number(this.state.data.sound?.id) || 0) + 1, key };
  }

  _clearSpinTimer() {
    if (this._spinTimer) {
      clearTimeout(this._spinTimer);
      this._spinTimer = null;
    }
  }

  /** The slots hold their result for a moment; then the reels stop and the payout lands. */
  _resolveSlotSpin() {
    this._spinTimer = null;
    const state = this.state.data;
    if (state.game !== 'slots' || state.phase === 'result') return;
    const current = state.gameState;
    if (!current || current.phase !== 'spinning') return;
    const next = GAMES.slots.action(current, 'reveal');
    this.state.update({
      gameState: next,
      sound: this._nextSound(next.soundKey || 'click')
    });
  }

  _setActive(actorUuid, participants) {
    this._clearSpinTimer();
    const participant = participants.find(entry => entry.actorUuid === actorUuid);
    if (!participant) return {};
    const clean = participants.map(entry =>
      entry.actorUuid === actorUuid ? { ...entry, done: false } : entry
    );
    return {
      participants: clean,
      activeActorUuid: participant.actorUuid,
      activeUserId: participant.userId,
      sound: this._nextSound('click'),
      ...resetWeek()
    };
  }

  async _handle({ action, payload = {}, userId }) {
    const user = game.users.get(userId) ?? game.user;
    const state = this.state.data;
    const actor = this._actor(state);
    const row = this._row(state);

    switch (action) {
      case 'hello': {
        if (!this.isHost()) return;
        this._broadcastState();
        return;
      }

      case 'open': {
        if (!user.isGM) return this._notify(userId, 'SDM.Carousing.Error.RefereeOnly');
        this.state.update({ open: true, hostId: game.user.id, sound: this._nextSound('click') });
        return;
      }

      case 'close': {
        if (!user.isGM) return this._notify(userId, 'SDM.Carousing.Error.RefereeOnly');
        this._clearSpinTimer();
        this.state.update({
          open: false,
          hostId: '',
          activeActorUuid: '',
          activeUserId: '',
          participants: [],
          sound: this._nextSound('click'),
          ...resetWeek()
        });
        return;
      }

      case 'join': {
        const joined = payload.actorUuid ? fromUuidSync(payload.actorUuid) : null;
        if (!(joined instanceof Actor) || joined.type !== 'character') {
          this._notify(userId, 'SDM.Carousing.Error.NoActor');
          return;
        }
        if (!user.isGM && !joined.testUserPermission(user, CONST.DOCUMENT_OWNERSHIP_LEVELS.OWNER)) {
          this._notify(userId, 'SDM.Carousing.Error.NotYours');
          return;
        }
        if (!state.open && !user.isGM && game.users.activeGM) {
          this._notify(userId, 'SDM.Carousing.Error.TableClosed');
          return;
        }
        const ownerId = this._ownerId(joined);
        const participants = [...(state.participants ?? [])];
        const existing = participants.find(entry => entry.actorUuid === joined.uuid);
        if (existing) {
          existing.name = joined.name;
          existing.img = joined.img;
          existing.userId = ownerId;
        } else {
          participants.push({
            actorUuid: joined.uuid,
            userId: ownerId,
            name: joined.name,
            img: joined.img,
            done: false
          });
        }
        const patch = { participants };
        if (!state.open || !state.activeActorUuid || user.isGM || state.activeUserId === user.id) {
          Object.assign(patch, this._setActive(joined.uuid, participants));
        } else {
          patch.sound = this._nextSound('click');
        }
        this.state.update(patch);
        return;
      }

      case 'leave': {
        const leaving = payload.actorUuid ? fromUuidSync(payload.actorUuid) : null;
        if (!leaving) return;
        if (!user.isGM && !leaving.testUserPermission(user, CONST.DOCUMENT_OWNERSHIP_LEVELS.OWNER)) {
          this._notify(userId, 'SDM.Carousing.Error.NotYours');
          return;
        }
        const participants = (state.participants ?? []).filter(entry => entry.actorUuid !== leaving.uuid);
        const patch = { participants, sound: this._nextSound('click') };
        if (state.activeActorUuid === leaving.uuid) {
          this._clearSpinTimer();
          Object.assign(patch, {
            activeActorUuid: '',
            activeUserId: '',
            ...resetWeek()
          });
        }
        this.state.update(patch);
        return;
      }

      case 'setActive': {
        if (!user.isGM) return this._notify(userId, 'SDM.Carousing.Error.RefereeOnly');
        const participant = this._participant(state, payload.actorUuid);
        if (!participant) return;
        this.state.update(this._setActive(participant.actorUuid, state.participants ?? []));
        return;
      }

      case 'setTable': {
        if (!user.isGM) return this._notify(userId, 'SDM.Carousing.Error.RefereeOnly');
        this._clearSpinTimer();
        const { tables } = carousingConfig();
        if (payload.tableId !== BUILTIN_TABLE_ID && !tables.some(table => table.id === payload.tableId && table.uuid)) {
          return;
        }
        this.state.update({
          tableId: payload.tableId,
          sound: this._nextSound('click'),
          ...resetWeek()
        });
        return;
      }

      case 'setGame': {
        if (!this._canControl(state, user)) return this._notify(userId, 'SDM.Carousing.Error.NotYourTurn');
        this._clearSpinTimer();
        const game = GAMES[payload.game];
        if (!game) return;
        this.state.update({
          game: game.id,
          gameState: state.cost ? game.start({ purse: state.purse, chips: state.gameState?.chips ?? state.purse }) : null,
          sound: this._nextSound('click')
        });
        return;
      }

      case 'startWeek': {
        if (!this._canControl(state, user)) return this._notify(userId, 'SDM.Carousing.Error.NotYourTurn');
        this._clearSpinTimer();
        if (!actor) return this._notify(userId, 'SDM.Carousing.Error.NoActor');
        if (!row) return this._notify(userId, 'SDM.Carousing.Error.NoTable');
        const table = await resolveTableRow(row);
        if (!table) return this._notify(userId, 'SDM.Carousing.Error.NoTable');
        const { cost, chain, diceTotal } = await rollCost(row.costPerDie);
        const purse = carousingPurse(cost);
        const game = GAMES[state.game] ?? GAMES[Object.keys(GAMES)[0]];
        const gameState = game ? game.start({ purse, chips: purse }) : null;
        this.state.update({
          tableId: row.id,
          cost,
          costChain: chain,
          costDiceTotal: diceTotal,
          costPerDie: row.costPerDie,
          purse,
          gameState,
          phase: 'week',
          checkTotal: null,
          checkPenalty: 0,
          checkAbility: row.ability,
          checkSource: '',
          heroUsed: false,
          result: null,
          lastGame: null,
          plays: 0,
          sound: this._nextSound('dice')
        });
        return;
      }

      case 'setCheck': {
        if (!this._canControl(state, user)) return this._notify(userId, 'SDM.Carousing.Error.NotYourTurn');
        if (state.phase === 'result' || state.result) return;
        const total = Number(payload.total);
        if (!Number.isFinite(total)) return;
        this.state.update({
          checkTotal: Math.trunc(total),
          checkPenalty: Math.trunc(Number(payload.penalty) || 0),
          checkAbility: `${payload.ability ?? ''}`,
          checkSource: `${payload.source ?? ''}`,
          heroUsed: !!payload.hero || !!state.heroUsed,
          phase: 'check'
        });
        return;
      }

      case 'settle': {
        if (!this._canControl(state, user)) return this._notify(userId, 'SDM.Carousing.Error.NotYourTurn');
        if (state.gameState?.phase === 'spinning') {
          return this._notify(userId, 'SDM.Carousing.Error.Spinning');
        }
        this._clearSpinTimer();
        if (state.phase === 'result') return;
        if (!actor) return this._notify(userId, 'SDM.Carousing.Error.NoActor');
        if (!row) return this._notify(userId, 'SDM.Carousing.Error.NoTable');
        if (!state.cost) return this._notify(userId, 'SDM.Carousing.Error.NoCost');
        if (state.checkTotal === null || state.checkTotal === undefined) {
          return this._notify(userId, 'SDM.Carousing.Error.NoCheck');
        }
        const table = await resolveTableRow(row);
        if (!table) return this._notify(userId, 'SDM.Carousing.Error.NoTable');

        const payment = await payCarousingCost(actor, state.cost);
        await giveExperience({
          actor,
          amount: state.cost,
          displayChatSummary: false,
          notify: false,
          updateOptions: { sdmInvestXp: true }
        });
        const entries = await drawTableEntries(table, state.checkTotal, actor);
        const game = GAMES[state.game];
        const gameLine =
          state.gameState?.played && game
            ? $fmt('SDM.Carousing.Card.GameLine', {
                game: $l10n(game.labelKey),
                chips: state.gameState.chips
              })
            : '';
        const result = {
          cost: state.cost,
          cash: payment.cash,
          debt: payment.debt,
          xp: state.cost,
          total: state.checkTotal,
          penalty: state.checkPenalty,
          entries,
          tableName: row.name || table.name,
          gameLine,
          costChain: [...state.costChain],
          costDiceTotal: state.costDiceTotal,
          costPerDie: state.costPerDie
        };
        const participants = (state.participants ?? []).map(participant =>
          participant.actorUuid === actor.uuid ? { ...participant, done: true } : participant
        );
        this.state.update({
          participants,
          result,
          phase: 'result',
          lastGame: state.gameState?.played ? { id: state.game, chips: state.gameState.chips } : null,
          sound: this._nextSound('cashout')
        });

        const { renderTemplate } = foundry.applications.handlebars;
        const content = await renderTemplate(templatePath('chat/carousing-result'), {
          actorName: actor.name,
          actorImg: actor.img,
          tableName: result.tableName,
          cost: result.cost,
          costChainText: costChainText(result.costChain),
          costDiceTotal: result.costDiceTotal,
          costPerDie: result.costPerDie,
          cash: result.cash,
          debt: result.debt,
          xp: result.xp,
          total: result.total,
          penalty: result.penalty,
          entries: result.entries,
          gameLine: result.gameLine
        });
        await createChatMessage({
          actor,
          content,
          flags: { sdm: { carousing: true } }
        });
        return;
      }

      case 'newWeek': {
        if (!this._canControl(state, user)) return this._notify(userId, 'SDM.Carousing.Error.NotYourTurn');
        this._clearSpinTimer();
        const participants = (state.participants ?? []).map(participant =>
          participant.actorUuid === state.activeActorUuid ? { ...participant, done: false } : participant
        );
        this.state.update({
          participants,
          sound: this._nextSound('click'),
          ...resetWeek()
        });
        return;
      }

      case 'nextCharacter': {
        if (!user.isGM) return this._notify(userId, 'SDM.Carousing.Error.RefereeOnly');
        this._clearSpinTimer();
        this.state.update({
          activeActorUuid: '',
          activeUserId: '',
          sound: this._nextSound('click'),
          ...resetWeek()
        });
        return;
      }

      case 'resetGame': {
        if (!this._canControl(state, user)) return this._notify(userId, 'SDM.Carousing.Error.NotYourTurn');
        this._clearSpinTimer();
        if (state.phase === 'result' || state.result) {
          return this._notify(userId, 'SDM.Carousing.Game.Done');
        }
        if ((Number(state.plays) || 0) >= (Number(state.maxPlays) || 3)) {
          return this._notify(userId, 'SDM.Carousing.Game.Done');
        }
        const game = GAMES[state.game];
        if (!game) return;
        this.state.update({
          gameState: game.start({ purse: state.purse, chips: state.gameState?.chips ?? state.purse }),
          sound: this._nextSound('click')
        });
        return;
      }

      case 'gameAction': {
        if (!this._canControl(state, user)) return this._notify(userId, 'SDM.Carousing.Error.NotYourTurn');
        if (state.phase === 'result' || state.result) {
          return this._notify(userId, 'SDM.Carousing.Game.Done');
        }
        const game = GAMES[state.game];
        if (!game) return;
        const action = `${payload.action ?? ''}`;
        const plays = Number(state.plays) || 0;
        const maxPlays = Number(state.maxPlays) || 3;
        if (STARTS_PLAY[state.game] === action && plays >= maxPlays) {
          return this._notify(userId, 'SDM.Carousing.Game.Done');
        }
        const current = state.gameState ?? game.start({ purse: state.purse, chips: state.purse });
        const next = game.action(current, action, payload);
        const started = !!next?.started;
        if (started) next.started = false;
        this.state.update({
          gameState: next,
          plays: plays + (started ? 1 : 0),
          sound: this._nextSound(next?.soundKey || 'click')
        });
        if (started && state.game === 'slots' && next?.phase === 'spinning') {
          this._clearSpinTimer();
          this._spinTimer = setTimeout(() => this._resolveSlotSpin(), 2300);
        }
        return;
      }

      default:
        return;
    }
  }
}

export function setupCarousingSocket() {
  CarousingSocket.getInstance();
}
