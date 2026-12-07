/**
 * Caravan Crash (High-Low): the caravan crosses the prairie one card at a time. Choose a bet and
 * start the run, then guess whether the next card is higher or lower; cash out before the road turns.
 */
import { $fmt } from '../../../helpers/globalUtils.mjs';
import { betOptions, clampBet, withBet } from './common.mjs';
import { cardView, createDeck, draw } from './deck.mjs';

const MULTIPLIERS = [1.2, 1.5, 2, 3, 4.5, 6, 8, 12, 18, 25];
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

  start({ purse, bet = 1 }) {
    const deck = createDeck();
    const safePurse = Math.max(1, Math.trunc(Number(purse) || 1));
    return {
      purse: safePurse,
      chips: safePurse,
      bet: clampBet(safePurse, bet),
      deck,
      current: draw(deck),
      next: null,
      streak: 0,
      multiplier: 1,
      phase: 'bet',
      messageKey: '',
      messageData: {},
      soundKey: '',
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
      potential: state.streak ? Math.round(state.bet * state.multiplier) : 0,
      betOptions: betOptions(state.chips),
      canBet: state.phase === 'bet',
      canStart: state.phase === 'bet' && state.chips >= state.bet,
      canGuess: state.phase === 'guess',
      canCashOut: state.phase === 'guess' && state.streak > 0,
      message: state.messageKey ? $fmt(state.messageKey, state.messageData ?? {}) : ''
    };
  },

  action(state, action, payload = {}) {
    if (action === 'bet') {
      const next = copy(state);
      if (next.phase !== 'bet') return next;
      withBet(next, payload.amount);
      next.messageKey = '';
      next.messageData = {};
      next.soundKey = 'chip';
      return next;
    }

    if (action === 'start') {
      const next = copy(state);
      if (next.phase !== 'bet' || next.chips < next.bet) return next;
      next.chips -= next.bet;
      next.phase = 'guess';
      next.played = true;
      next.messageKey = '';
      next.messageData = {};
      next.soundKey = 'card';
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
      const payout = Math.round(next.bet * next.multiplier);
      next.chips += payout;
      next.phase = 'cashout';
      message(next, 'SDM.Carousing.Game.HighLow.CashOut', { payout });
      next.soundKey = 'cashout';
      return next;
    }

    return state;
  }
};
