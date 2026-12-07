/**
 * Vome-Slots: three rusty reels and five road symbols. Every spin costs ten chips; the result is
 * settled at once and the CSS reels animate on the render that carries it.
 */
import { $fmt, $l10n } from '../../../helpers/globalUtils.mjs';
import { PLAY_COST } from './common.mjs';

const SYMBOLS = [
  { key: 'sack', icon: 'fa-solid fa-sack', pay: 5 },
  { key: 'cat', icon: 'fa-solid fa-cat', pay: 10 },
  { key: 'mushroom', icon: 'fa-solid fa-seedling', pay: 15 },
  { key: 'crystal', icon: 'fa-solid fa-gem', pay: 20 },
  { key: 'skull', icon: 'fa-solid fa-skull', pay: 50 }
];

const symbolLabel = key => $l10n(`SDM.Carousing.Game.SlotSymbol.${key}`);
const symbolView = index => {
  const symbol = SYMBOLS[index] ?? SYMBOLS[0];
  return { ...symbol, label: symbolLabel(symbol.key) };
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
  helpKey: 'SDM.Carousing.Game.Help.Slots',
  icon: 'fa-solid fa-dice',

  start({ purse, chips = purse }) {
    const safePurse = Math.max(1, Math.trunc(Number(purse) || 1));
    return {
      purse: safePurse,
      chips: Math.max(0, Math.trunc(Number(chips ?? safePurse) || 0)),
      reels: [],
      phase: 'idle',
      payout: 0,
      messageKey: '',
      messageData: {},
      soundKey: '',
      started: false,
      played: false,
      spinId: 0
    };
  },

  view(state) {
    return {
      ...state,
      reels: (state.reels ?? []).map(symbolView),
      canSpin: state.chips >= PLAY_COST,
      status: state.phase === 'result' ? 'done' : 'start',
      paytableText: `${SYMBOLS.map(symbol => `${symbolLabel(symbol.key)} ×${symbol.pay}`).join(' · ')} · ${$l10n('SDM.Carousing.Game.Slots.Pair')}`,
      message: state.messageKey ? $fmt(state.messageKey, state.messageData ?? {}) : ''
    };
  },

  action(state, action) {
    if (action !== 'spin') return state;
    const next = copy(state);
    if (next.chips < PLAY_COST) {
      message(next, 'SDM.Carousing.Game.NoChips');
      next.soundKey = 'click';
      return next;
    }
    next.chips -= PLAY_COST;
    next.played = true;
    next.spinId += 1;
    next.reels = [0, 1, 2].map(() => Math.floor(Math.random() * SYMBOLS.length));
    const [a, b, c] = next.reels;
    let payout = 0;
    if (a === b && b === c) payout = SYMBOLS[a].pay * PLAY_COST;
    else if (a === b || a === c || b === c) payout = PLAY_COST;
    next.payout = payout;
    next.chips += payout;
    next.phase = 'result';
    message(next, payout > 0 ? 'SDM.Carousing.Game.Slots.Win' : 'SDM.Carousing.Game.Slots.Lose', {
      payout
    });
    next.soundKey = payout > 0 ? 'win' : 'spin';
    next.started = true;
    return next;
  }
};
