/**
 * Video Poker: five-card draw, Jacks or Better. Hold the plates you want to keep, draw the rest,
 * and the old terminal pays the hand. The evaluator covers every standard combination.
 */
import { $fmt, $l10n } from '../../../helpers/globalUtils.mjs';
import { betOptions, clampBet, withBet } from './common.mjs';
import { cardView, createDeck, draw, pokerRank } from './deck.mjs';

const PAYTABLE = {
  royalFlush: 250,
  straightFlush: 50,
  four: 25,
  fullHouse: 9,
  flush: 6,
  straight: 4,
  three: 3,
  twoPair: 2,
  jacks: 1,
  none: 0
};

const POKER_BETS = [1, 2, 3, 4, 5];

const message = (state, key, data = {}) => {
  state.messageKey = key;
  state.messageData = data;
};

const copy = state => foundry.utils.deepClone(state);

export function evaluateHand(cards = []) {
  const ranks = cards.map(card => pokerRank(card.rank)).sort((a, b) => b - a);
  const suits = cards.map(card => card.suit);
  const counts = new Map();
  for (const rank of ranks) counts.set(rank, (counts.get(rank) ?? 0) + 1);
  const groups = [...counts.values()].sort((a, b) => b - a);
  const flush = suits.length === 5 && suits.every(suit => suit === suits[0]);
  const unique = [...new Set(ranks)].sort((a, b) => a - b);
  const wheel =
    unique.length === 5 &&
    unique[0] === 2 &&
    unique[1] === 3 &&
    unique[2] === 4 &&
    unique[3] === 5 &&
    unique[4] === 14;
  const straight = unique.length === 5 && (unique[4] - unique[0] === 4 || wheel);
  const royal = flush && unique.length === 5 && unique[0] === 10 && unique[4] === 14;

  if (royal) return 'royalFlush';
  if (flush && straight) return 'straightFlush';
  if (groups[0] === 4) return 'four';
  if (groups[0] === 3 && groups[1] === 2) return 'fullHouse';
  if (flush) return 'flush';
  if (straight) return 'straight';
  if (groups[0] === 3) return 'three';
  if (groups[0] === 2 && groups[1] === 2) return 'twoPair';
  const pairRanks = [...counts.entries()].filter(([, count]) => count === 2).map(([rank]) => rank);
  if (pairRanks.some(rank => rank >= 11)) return 'jacks';
  return 'none';
}

const rankLabel = key => $l10n(`SDM.Carousing.Game.Poker.Rank.${key}`);

export const VideoPoker = {
  id: 'video-poker',
  labelKey: 'SDM.Carousing.GameLabel.VideoPoker',
  flavorKey: 'SDM.Carousing.Game.VideoPokerFlavor',
  helpKey: 'SDM.Carousing.Game.Help.VideoPoker',
  icon: 'fa-solid fa-display',

  start({ purse, bet = 1 }) {
    const safePurse = Math.max(1, Math.trunc(Number(purse) || 1));
    return {
      purse: safePurse,
      chips: safePurse,
      bet: clampBet(safePurse, bet, POKER_BETS),
      deck: createDeck(),
      hand: [],
      holds: [],
      phase: 'deal',
      payout: 0,
      rank: 'none',
      messageKey: '',
      messageData: {},
      soundKey: '',
      played: false
    };
  },

  view(state) {
    return {
      ...state,
      hand: (state.hand ?? []).map((card, index) => ({
        ...cardView(card),
        index,
        held: !!state.holds?.[index]
      })),
      rankLabel: rankLabel(state.rank ?? 'none'),
      betOptions: betOptions(state.chips, POKER_BETS),
      canBet: state.phase === 'deal',
      canDeal: state.phase === 'deal' && state.chips >= state.bet,
      canHold: state.phase === 'draw',
      canDraw: state.phase === 'draw',
      paytableText: Object.entries(PAYTABLE)
        .filter(([, pay]) => pay > 0)
        .map(([rank, pay]) => `${rankLabel(rank)} ${pay}`)
        .join(' · '),
      message: state.messageKey ? $fmt(state.messageKey, state.messageData ?? {}) : ''
    };
  },

  action(state, action, payload = {}) {
    if (action === 'bet') {
      const next = copy(state);
      if (next.phase !== 'deal') return next;
      withBet(next, payload.amount, POKER_BETS);
      next.soundKey = 'chip';
      return next;
    }

    if (action === 'deal') {
      const next = copy(state);
      if (next.phase !== 'deal' || next.chips < next.bet) {
        message(next, 'SDM.Carousing.Game.NoChips');
        next.soundKey = 'click';
        return next;
      }
      next.chips -= next.bet;
      next.deck = createDeck();
      next.hand = Array.from({ length: 5 }, () => draw(next.deck)).filter(Boolean);
      next.holds = [false, false, false, false, false];
      next.payout = 0;
      next.rank = 'none';
      next.phase = 'draw';
      next.played = true;
      next.messageKey = '';
      next.messageData = {};
      next.soundKey = 'card';
      return next;
    }

    if (action === 'hold') {
      const next = copy(state);
      if (next.phase !== 'draw') return next;
      const index = Math.trunc(Number(payload.index));
      if (index < 0 || index >= next.hand.length) return next;
      next.holds[index] = !next.holds[index];
      next.soundKey = 'click';
      return next;
    }

    if (action === 'draw') {
      const next = copy(state);
      if (next.phase !== 'draw') return next;
      next.hand = next.hand.map((card, index) => (next.holds[index] ? card : draw(next.deck)));
      next.hand = next.hand.filter(Boolean);
      next.rank = evaluateHand(next.hand);
      next.payout = (PAYTABLE[next.rank] ?? 0) * next.bet;
      next.chips += next.payout;
      next.phase = 'result';
      next.holds = [false, false, false, false, false];
      message(next, next.payout > 0 ? 'SDM.Carousing.Game.Poker.Win' : 'SDM.Carousing.Game.Poker.Lose', {
        rank: rankLabel(next.rank),
        payout: next.payout
      });
      next.soundKey = next.payout > 0 ? 'win' : 'lose';
      return next;
    }

    return state;
  }
};
