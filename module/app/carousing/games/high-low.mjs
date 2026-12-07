/**
 * Caravan Crash (High-Low): the caravan crosses the prairie one card at a time. Every run costs the
 * same ten chips; guess whether the next card is higher or lower and cash out before the road turns.
 */
import { $fmt } from '../../../helpers/globalUtils.mjs';
import { PLAY_COST } from './common.mjs';
import { cardView, createDeck, draw } from './deck.mjs';

const MULTIPLIERS = [1.2, 1.5, 2, 3, 4.5, 6, 8, 12, 18, 25];
const MAX_GUESSES = 5;
const message = (state, key, data = {}) => {
  state.messageKey = key;
  state.messageData = data;
};

const copy = state => foundry.utils.deepClone(state);

function nextMultiplier(streak) {
  return MULTIPLIERS[Math.min(Math.max(streak, 0), MULTIPLIERS.length - 1)];
}

export const HighLow = {
  id: 'high-low',
  labelKey: 'SDM.Carousing.GameLabel.HighLow',
  flavorKey: 'SDM.Carousing.Game.HighLowFlavor',
  helpKey: 'SDM.Carousing.Game.Help.HighLow',
  icon: 'fa-solid fa-road',

  start({ purse, chips = purse }) {
    const safePurse = Math.max(1, Math.trunc(Number(purse) || 1));
    const deck = createDeck();
    return {
      purse: safePurse,
      chips: Math.max(0, Math.trunc(Number(chips ?? safePurse) || 0)),
      deck,
      current: draw(deck),
      next: null,
      streak: 0,
      multiplier: 1,
      phase: 'bet',
      messageKey: '',
      messageData: {},
      soundKey: '',
      started: false,
      played: false
    };
  },

  view(state) {
    return {
      ...state,
      currentCard: cardView(state.current),
      nextCard: cardView(state.next),
      multiplier: state.multiplier,
      nextMultiplier: nextMultiplier(state.streak),
      potential: state.streak ? Math.round(PLAY_COST * state.multiplier) : 0,
      canStart: state.phase === 'bet' && state.chips >= PLAY_COST,
      canGuess: state.phase === 'guess',
      canCashOut: state.phase === 'guess' && state.streak > 0,
      status: state.phase === 'bet' ? 'start' : state.phase === 'guess' ? 'playing' : 'done',
      message: state.messageKey ? $fmt(state.messageKey, state.messageData ?? {}) : ''
    };
  },

  action(state, action, payload = {}) {
    if (action === 'start') {
      const next = copy(state);
      if (next.phase !== 'bet') return next;
      if (next.chips < PLAY_COST) {
        message(next, 'SDM.Carousing.Game.NoChips');
        next.soundKey = 'click';
        return next;
      }
      next.chips -= PLAY_COST;
      next.phase = 'guess';
      next.played = true;
      next.messageKey = '';
      next.messageData = {};
      next.soundKey = 'card';
      next.started = true;
      return next;
    }

    if (action === 'guess') {
      const next = copy(state);
      if (next.phase !== 'guess') return next;
      if (!next.deck?.length) next.deck = createDeck();
      const revealed = draw(next.deck);
      if (!revealed) return next;
      next.played = true;
      next.next = revealed;

      const currentOrder = Number(next.current?.order) || 0;
      const revealedOrder = Number(revealed.order) || 0;
      if (revealedOrder === currentOrder) {
        message(next, 'SDM.Carousing.Game.HighLow.Tie');
        next.soundKey = 'card';
      } else if (
        (payload.guess === 'higher' && revealedOrder > currentOrder) ||
        (payload.guess === 'lower' && revealedOrder < currentOrder)
      ) {
        next.streak += 1;
        next.multiplier = nextMultiplier(next.streak - 1);
        message(next, 'SDM.Carousing.Game.HighLow.Correct', {
          card: cardView(revealed).label,
          multiplier: next.multiplier
        });
        next.soundKey = 'card';
        if (next.streak >= MAX_GUESSES) {
          const payout = Math.round(PLAY_COST * next.multiplier);
          next.chips += payout;
          next.phase = 'cashout';
          message(next, 'SDM.Carousing.Game.HighLow.CashOut', { payout });
          next.soundKey = 'cashout';
        }
      } else {
        next.phase = 'bust';
        message(next, 'SDM.Carousing.Game.HighLow.Wrong', { card: cardView(revealed).label });
        next.soundKey = 'lose';
      }
      next.current = revealed;
      next.next = null;
      return next;
    }

    if (action === 'cashout') {
      const next = copy(state);
      if (next.phase !== 'guess' || next.streak < 1) return next;
      const payout = Math.round(PLAY_COST * next.multiplier);
      next.chips += payout;
      next.phase = 'cashout';
      message(next, 'SDM.Carousing.Game.HighLow.CashOut', { payout });
      next.soundKey = 'cashout';
      return next;
    }

    return state;
  }
};
