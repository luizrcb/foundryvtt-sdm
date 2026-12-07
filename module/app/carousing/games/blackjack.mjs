/**
 * Oldtech 21: charge the old capacitor against the preserved merchant brain. Every hand costs ten
 * chips. Aces are unstable relics worth 1 or 11; the dealer draws to 17.
 */
import { $fmt } from '../../../helpers/globalUtils.mjs';
import { PLAY_COST } from './common.mjs';
import { cardView, createDeck, draw, handValue, isBlackjack } from './deck.mjs';

const message = (state, key, data = {}) => {
  state.messageKey = key;
  state.messageData = data;
};

const copy = state => foundry.utils.deepClone(state);

function ensureDeck(state) {
  if (!Array.isArray(state.deck) || state.deck.length < 15) state.deck = createDeck();
}

function settle(state) {
  state.hideDealer = false;
  const player = handValue(state.player).total;
  const dealer = handValue(state.dealer).total;
  let payout = 0;
  let sound = 'lose';
  if (player > 21) {
    message(state, 'SDM.Carousing.Game.Blackjack.Bust');
    sound = 'bust';
  } else if (isBlackjack(state.dealer) && !isBlackjack(state.player)) {
    message(state, 'SDM.Carousing.Game.Blackjack.Lose');
  } else if (isBlackjack(state.player) && !isBlackjack(state.dealer)) {
    payout = Math.round(PLAY_COST * 2.5);
    message(state, 'SDM.Carousing.Game.Blackjack.BlackjackWin', { payout });
    sound = 'blackjack';
  } else if (dealer > 21 || player > dealer) {
    payout = PLAY_COST * 2;
    message(state, 'SDM.Carousing.Game.Blackjack.Win', { payout });
    sound = 'win';
  } else if (player === dealer) {
    payout = PLAY_COST;
    message(state, 'SDM.Carousing.Game.Blackjack.Push', { payout });
    sound = 'push';
  } else {
    message(state, 'SDM.Carousing.Game.Blackjack.Lose');
  }
  state.payout = payout;
  state.chips += payout;
  state.phase = 'result';
  state.soundKey = sound;
}

export const Blackjack = {
  id: 'blackjack',
  labelKey: 'SDM.Carousing.GameLabel.Blackjack',
  flavorKey: 'SDM.Carousing.Game.BlackjackFlavor',
  helpKey: 'SDM.Carousing.Game.Help.Blackjack',
  icon: 'fa-solid fa-bolt',

  start({ purse, chips = purse }) {
    const safePurse = Math.max(1, Math.trunc(Number(purse) || 1));
    return {
      purse: safePurse,
      chips: Math.max(0, Math.trunc(Number(chips ?? safePurse) || 0)),
      deck: createDeck(),
      player: [],
      dealer: [],
      phase: 'bet',
      hideDealer: true,
      payout: 0,
      messageKey: '',
      messageData: {},
      soundKey: '',
      started: false,
      played: false
    };
  },

  view(state) {
    const player = handValue(state.player ?? []).total;
    const dealer = handValue(state.dealer ?? []).total;
    return {
      ...state,
      playerCards: (state.player ?? []).map(cardView),
      dealerCards: (state.dealer ?? []).map((card, index) => ({
        ...cardView(card),
        hidden: state.hideDealer && index === 1
      })),
      playerTotal: player,
      dealerTotal: state.hideDealer ? '?' : dealer,
      message: state.messageKey ? $fmt(state.messageKey, state.messageData ?? {}) : '',
      canDeal: state.phase === 'bet' && state.chips >= PLAY_COST,
      canHit: state.phase === 'player',
      canStand: state.phase === 'player',
      status: state.phase === 'bet' ? 'start' : state.phase === 'player' ? 'playing' : 'done'
    };
  },

  action(state, action) {
    if (action === 'deal') {
      const next = copy(state);
      if (next.phase !== 'bet' || next.chips < PLAY_COST) {
        message(next, 'SDM.Carousing.Game.NoChips');
        next.soundKey = 'click';
        return next;
      }
      next.chips -= PLAY_COST;
      ensureDeck(next);
      next.player = [draw(next.deck), draw(next.deck)].filter(Boolean);
      next.dealer = [draw(next.deck), draw(next.deck)].filter(Boolean);
      next.payout = 0;
      next.played = true;
      next.hideDealer = true;
      next.messageKey = '';
      next.messageData = {};
      next.phase = 'player';
      next.soundKey = 'card';
      next.started = true;
      if (isBlackjack(next.player) || isBlackjack(next.dealer)) settle(next);
      return next;
    }

    if (action === 'hit') {
      const next = copy(state);
      if (next.phase !== 'player') return next;
      ensureDeck(next);
      const card = draw(next.deck);
      if (card) next.player.push(card);
      next.played = true;
      next.soundKey = 'card';
      if (handValue(next.player).total > 21) settle(next);
      else if (handValue(next.player).total === 21) {
        while (handValue(next.dealer).total < 17) {
          const dealerCard = draw(next.deck);
          if (dealerCard) next.dealer.push(dealerCard);
        }
        settle(next);
      }
      return next;
    }

    if (action === 'stand') {
      const next = copy(state);
      if (next.phase !== 'player') return next;
      ensureDeck(next);
      while (handValue(next.dealer).total < 17) {
        const card = draw(next.deck);
        if (card) next.dealer.push(card);
      }
      settle(next);
      return next;
    }

    return state;
  }
};
