/**
 * Caravan Crash (High-Low): the caravan crosses the prairie one card at a time. Guess whether the
 * next card is higher or lower; cash out before the road turns. The deck never repeats a card.
 */
import { $fmt } from '../../../helpers/globalUtils.mjs';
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
  icon: 'fa-solid fa-road',

  start({ purse }) {
    const deck = createDeck();
    return {
      purse,
      chips: Math.max(0, purse - 1),
      bet: 1,
      deck,
      current: draw(deck),
      next: null,
      streak: 0,
      multiplier: 1,
      phase: 'guess',
      messageKey: '',
      messageData: {},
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
      canGuess: state.phase === 'guess',
      canCashOut: state.phase === 'guess' && state.streak > 0,
      message: state.messageKey ? $fmt(state.messageKey, state.messageData ?? {}) : ''
    };
  },

  action(state, action, payload = {}) {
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
      } else {
        next.phase = 'bust';
        message(next, 'SDM.Carousing.Game.HighLow.Wrong', { card: cardView(revealed).label });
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
      return next;
    }

    return state;
  }
};
