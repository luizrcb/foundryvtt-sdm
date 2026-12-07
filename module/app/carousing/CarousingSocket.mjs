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

const resetWeek = () => ({
  cost: 0,
  costChain: [],
  costDiceTotal: 0,
  purse: 0,
  gameState: null,
  phase: 'idle',
  checkTotal: null,
  checkPenalty: 0,
  result: null,
  lastGame: null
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
    this.state.onChange(() => this._broadcastState());
    game.socket.on(CHANNEL, message => this._onMessage(message));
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
    if (this.isHost()) return this._handle({ action, payload, userId: game.user.id });
    game.socket.emit(CHANNEL, { action, payload, userId: game.user.id });
    return Promise.resolve();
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
      this.state.replaceState(message.state ?? {});
      this._applyingRemote = false;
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
    const { tables, defaultId } = carousingConfig();
    const valid = tables.filter(table => !!table.uuid);
    return valid.find(table => table.id === state.tableId) ?? valid.find(table => table.id === defaultId) ?? valid[0] ?? null;
  }

  _ownerId(actor) {
    const owner = game.users.find(
      user => !user.isGM && actor.testUserPermission(user, CONST.DOCUMENT_OWNERSHIP_LEVELS.OWNER)
    );
    return owner?.id ?? game.users.activeGM?.id ?? game.user.id;
  }

  _canControl(state, user) {
    if (user.isGM) return true;
    if (!state.open) return true;
    return !state.activeUserId || state.activeUserId === user.id;
  }

  _participant(state, actorUuid) {
    return (state.participants ?? []).find(participant => participant.actorUuid === actorUuid) ?? null;
  }

  _setActive(actorUuid, participants) {
    const participant = participants.find(entry => entry.actorUuid === actorUuid);
    if (!participant) return {};
    const clean = participants.map(entry =>
      entry.actorUuid === actorUuid ? { ...entry, done: false } : entry
    );
    return {
      participants: clean,
      activeActorUuid: participant.actorUuid,
      activeUserId: participant.userId,
      ...resetWeek()
    };
  }

  async _handle({ action, payload = {}, userId }) {
    const user = game.users.get(userId) ?? game.user;
    const state = this.state.data;
    const actor = this._actor(state);
    const row = this._row(state);

    switch (action) {
      case 'open': {
        if (!user.isGM) return this._notify(userId, 'SDM.Carousing.Error.RefereeOnly');
        this.state.update({ open: true, hostId: game.user.id });
        return;
      }

      case 'close': {
        if (!user.isGM) return this._notify(userId, 'SDM.Carousing.Error.RefereeOnly');
        this.state.update({
          open: false,
          hostId: '',
          activeActorUuid: '',
          activeUserId: '',
          participants: [],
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
        if (!state.open || !state.activeActorUuid) {
          Object.assign(patch, this._setActive(joined.uuid, participants));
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
        const patch = { participants };
        if (state.activeActorUuid === leaving.uuid) {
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
        const { tables } = carousingConfig();
        if (!tables.some(table => table.id === payload.tableId && table.uuid)) return;
        this.state.update({ tableId: payload.tableId, ...resetWeek() });
        return;
      }

      case 'setGame': {
        if (!this._canControl(state, user)) return this._notify(userId, 'SDM.Carousing.Error.NotYourTurn');
        const game = GAMES[payload.game];
        if (!game) return;
        this.state.update({
          game: game.id,
          gameState: state.cost ? game.start({ purse: state.purse }) : null
        });
        return;
      }

      case 'startWeek': {
        if (!this._canControl(state, user)) return this._notify(userId, 'SDM.Carousing.Error.NotYourTurn');
        if (!actor) return this._notify(userId, 'SDM.Carousing.Error.NoActor');
        if (!row) return this._notify(userId, 'SDM.Carousing.Error.NoTable');
        const table = await resolveTableRow(row);
        if (!table) return this._notify(userId, 'SDM.Carousing.Error.NoTable');
        const { cost, chain, diceTotal } = await rollCost(row.costPerDie);
        const purse = carousingPurse(cost);
        const game = GAMES[state.game] ?? GAMES[Object.keys(GAMES)[0]];
        const gameState = game ? game.start({ purse }) : null;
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
          result: null,
          lastGame: null
        });
        return;
      }

      case 'setCheck': {
        if (!this._canControl(state, user)) return this._notify(userId, 'SDM.Carousing.Error.NotYourTurn');
        const total = Number(payload.total);
        if (!Number.isFinite(total)) return;
        this.state.update({
          checkTotal: Math.trunc(total),
          checkPenalty: Math.trunc(Number(payload.penalty) || 0),
          checkAbility: `${payload.ability ?? ''}`,
          phase: 'check'
        });
        return;
      }

      case 'settle': {
        if (!this._canControl(state, user)) return this._notify(userId, 'SDM.Carousing.Error.NotYourTurn');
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
          lastGame: state.gameState?.played ? { id: state.game, chips: state.gameState.chips } : null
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
        const participants = (state.participants ?? []).map(participant =>
          participant.actorUuid === state.activeActorUuid ? { ...participant, done: false } : participant
        );
        this.state.update({ participants, ...resetWeek() });
        return;
      }

      case 'nextCharacter': {
        if (!user.isGM) return this._notify(userId, 'SDM.Carousing.Error.RefereeOnly');
        this.state.update({
          activeActorUuid: '',
          activeUserId: '',
          ...resetWeek()
        });
        return;
      }

      case 'resetGame': {
        if (!this._canControl(state, user)) return this._notify(userId, 'SDM.Carousing.Error.NotYourTurn');
        const game = GAMES[state.game];
        if (!game) return;
        this.state.update({ gameState: game.start({ purse: state.purse }) });
        return;
      }

      case 'gameAction': {
        if (!this._canControl(state, user)) return this._notify(userId, 'SDM.Carousing.Error.NotYourTurn');
        const game = GAMES[state.game];
        if (!game) return;
        const current = state.gameState ?? game.start({ purse: state.purse });
        const next = game.action(current, `${payload.action ?? ''}`, payload);
        this.state.update({ gameState: next });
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
