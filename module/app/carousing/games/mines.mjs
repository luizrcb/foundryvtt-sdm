/**
 * Flesh-Mines: a pulsating 5×5 patch of the flesh forest. Every safe cut raises the multiplier;
 * a cyst or bone trap takes the stake. Cash out before the flesh notices you.
 */
import { $fmt } from '../../../helpers/globalUtils.mjs';
import { betOptions, clampBet, withBet } from './common.mjs';

const SIZE = 5;
const MINES = 5;
const CELLS = SIZE * SIZE;
const SAFE = CELLS - MINES;
const LADDER = [1.2, 1.5, 2, 2.5, 3, 4, 5, 6, 8, 10, 12, 15, 20, 25, 30, 40, 50, 75, 100, 200];

const message = (state, key, data = {}) => {
  state.messageKey = key;
  state.messageData = data;
};

const copy = state => foundry.utils.deepClone(state);

const emptyCells = () => Array.from({ length: CELLS }, () => ({ mine: false, revealed: false }));

function placeMines(cells) {
  const indexes = Array.from({ length: CELLS }, (_, index) => index);
  for (let index = indexes.length - 1; index > 0; index--) {
    const other = Math.floor(Math.random() * (index + 1));
    [indexes[index], indexes[other]] = [indexes[other], indexes[index]];
  }
  for (const index of indexes.slice(0, MINES)) cells[index].mine = true;
  return cells;
}

const multiplierFor = safe => (safe > 0 ? LADDER[Math.min(safe - 1, LADDER.length - 1)] : 1);

export const Mines = {
  id: 'mines',
  labelKey: 'SDM.Carousing.GameLabel.Mines',
  flavorKey: 'SDM.Carousing.Game.MinesFlavor',
  helpKey: 'SDM.Carousing.Game.Help.Mines',
  icon: 'fa-solid fa-virus',

  start({ purse, bet = 1 }) {
    const safePurse = Math.max(1, Math.trunc(Number(purse) || 1));
    return {
      purse: safePurse,
      chips: safePurse,
      bet: clampBet(safePurse, bet),
      size: SIZE,
      cells: emptyCells(),
      phase: 'ready',
      safeCount: 0,
      multiplier: 1,
      payout: 0,
      messageKey: '',
      messageData: {},
      soundKey: '',
      played: false
    };
  },

  view(state) {
    const safeCount = Number(state.safeCount) || 0;
    const result = state.phase === 'result';
    return {
      ...state,
      cells: (state.cells ?? []).map((cell, index) => ({
        ...cell,
        index,
        showMine: !!cell.mine && result
      })),
      multiplier: Number(state.multiplier) || 1,
      nextMultiplier: multiplierFor(Math.min(safeCount + 1, SAFE)),
      minesLeft: MINES,
      betOptions: betOptions(state.chips),
      canBet: state.phase === 'ready',
      canStart: state.phase === 'ready' && state.chips >= state.bet,
      canReveal: state.phase === 'playing',
      canCashOut: state.phase === 'playing' && safeCount > 0,
      message: state.messageKey ? $fmt(state.messageKey, state.messageData ?? {}) : ''
    };
  },

  action(state, action, payload = {}) {
    if (action === 'bet') {
      const next = copy(state);
      if (next.phase !== 'ready') return next;
      withBet(next, payload.amount);
      next.soundKey = 'chip';
      return next;
    }

    if (action === 'start') {
      const next = copy(state);
      if (next.phase !== 'ready' || next.chips < next.bet) {
        message(next, 'SDM.Carousing.Game.NoChips');
        next.soundKey = 'click';
        return next;
      }
      next.chips -= next.bet;
      next.cells = placeMines(emptyCells());
      next.phase = 'playing';
      next.safeCount = 0;
      next.multiplier = 1;
      next.payout = 0;
      next.played = true;
      next.messageKey = '';
      next.messageData = {};
      next.soundKey = 'click';
      return next;
    }

    if (action === 'reveal') {
      const next = copy(state);
      if (next.phase !== 'playing') return next;
      const index = Math.trunc(Number(payload.index));
      const cell = next.cells?.[index];
      if (!cell || cell.revealed) return next;
      next.played = true;
      if (cell.mine) {
        next.phase = 'result';
        message(next, 'SDM.Carousing.Game.Mines.Bust');
        next.soundKey = 'mine';
        return next;
      }
      cell.revealed = true;
      next.safeCount = (Number(next.safeCount) || 0) + 1;
      next.multiplier = multiplierFor(next.safeCount);
      message(next, 'SDM.Carousing.Game.Mines.Safe', { multiplier: next.multiplier });
      next.soundKey = 'safe';
      return next;
    }

    if (action === 'cashout') {
      const next = copy(state);
      if (next.phase !== 'playing' || !next.safeCount) return next;
      const payout = Math.round(next.bet * next.multiplier);
      next.chips += payout;
      next.payout = payout;
      next.phase = 'result';
      message(next, 'SDM.Carousing.Game.Mines.CashOut', { payout });
      next.soundKey = 'cashout';
      return next;
    }

    return state;
  }
};
