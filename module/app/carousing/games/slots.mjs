/**
 * Vome-Slots: three rusty reels and five road symbols. The result is settled at once; the CSS reels
 * animate on the render that carries it.
 */
import { $fmt, $l10n } from '../../../helpers/globalUtils.mjs';

const SYMBOLS = [
  { key: 'sack', icon: 'fa-solid fa-sack', pay: 5 },
  { key: 'cat', icon: 'fa-solid fa-cat', pay: 10 },
  { key: 'mushroom', icon: 'fa-solid fa-seedling', pay: 15 },
  { key: 'crystal', icon: 'fa-solid fa-gem', pay: 20 },
  { key: 'skull', icon: 'fa-solid fa-skull', pay: 50 }
];

const symbolView = index => {
  const symbol = SYMBOLS[index] ?? SYMBOLS[0];
  return { ...symbol, label: $l10n(`SDM.Carousing.Game.SlotSymbol.${symbol.key}`) };
};

const message = (state, key, data = {}) => {
  state.messageKey = key;
  state.messageData = data;
};

const copy = state => foundry.utils.deepClone(state);

export const Slots = {
  id: 'slots',
  labelKey: 'SDM.Carousing.GameLabel.Slots',
  flavorKey: 'SDM.Carousing.Game.SlotsFlavor',
  icon: 'fa-solid fa-dice',

  start({ purse }) {
    return {
      purse,
      chips: purse,
      bet: 1,
      reels: [0, 0, 0],
      phase: 'idle',
      payout: 0,
      messageKey: '',
      messageData: {},
      played: false,
      spinId: 0
    };
  },

  view(state) {
    return {
      ...state,
      reels: (state.reels ?? []).map(symbolView),
      message: state.messageKey ? $fmt(state.messageKey, state.messageData ?? {}) : '',
      canSpin: state.chips >= state.bet
    };
  },

  action(state, action) {
    if (action !== 'spin') return state;
    const next = copy(state);
    if (next.chips < next.bet) {
      message(next, 'SDM.Carousing.Game.NoChips');
      return next;
    }
    next.chips -= next.bet;
    next.played = true;
    next.spinId += 1;
    next.reels = [0, 1, 2].map(() => Math.floor(Math.random() * SYMBOLS.length));
    const [a, b, c] = next.reels;
    let payout = 0;
    if (a === b && b === c) payout = SYMBOLS[a].pay;
    else if (a === b || a === c || b === c) payout = 1;
    next.payout = payout;
    next.chips += payout;
    next.phase = payout > 0 ? 'result' : 'idle';
    message(next, payout > 0 ? 'SDM.Carousing.Game.Slots.Win' : 'SDM.Carousing.Game.Slots.Lose', {
      payout
    });
    return next;
  }
};
