/**
 * Vome-Slots: three rusty reels and five road symbols. Every spin costs ten chips. The host holds
 * the result while the reels spin, then reveals it with a staggered stop and the payout.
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

const payoutFor = reels => {
  const [a, b, c] = reels;
  if (a === b && b === c) return SYMBOLS[a].pay * PLAY_COST;
  if (a === b || a === c || b === c) return PLAY_COST;
  return 0;
};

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
      pendingReels: null,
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
      spinningReels: [0, 1, 2].map(() => SYMBOLS.map((_, index) => symbolView(index))),
      canSpin: state.phase !== 'spinning' && state.chips >= PLAY_COST,
      status: state.phase === 'spinning' ? 'playing' : state.phase === 'result' ? 'done' : 'start',
      paytableText: `${SYMBOLS.map(symbol => `${symbolLabel(symbol.key)} ×${symbol.pay}`).join(' · ')} · ${$l10n('SDM.Carousing.Game.Slots.Pair')}`,
      message: state.messageKey ? $fmt(state.messageKey, state.messageData ?? {}) : ''
    };
  },

  action(state, action) {
    if (action === 'spin') {
      const next = copy(state);
      if (next.phase === 'spinning') return next;
      if (next.chips < PLAY_COST) {
        message(next, 'SDM.Carousing.Game.NoChips');
        next.soundKey = 'click';
        return next;
      }
      next.chips -= PLAY_COST;
      next.played = true;
      next.spinId += 1;
      next.reels = [];
      next.pendingReels = [0, 1, 2].map(() => Math.floor(Math.random() * SYMBOLS.length));
      next.payout = 0;
      next.phase = 'spinning';
      next.messageKey = '';
      next.messageData = {};
      next.soundKey = 'spin';
      next.started = true;
      return next;
    }

    if (action === 'reveal') {
      const next = copy(state);
      if (next.phase !== 'spinning') return next;
      const reels = next.pendingReels ?? [0, 0, 0];
      const payout = payoutFor(reels);
      next.reels = reels;
      next.pendingReels = null;
      next.payout = payout;
      next.chips += payout;
      next.phase = 'result';
      message(next, payout > 0 ? 'SDM.Carousing.Game.Slots.Win' : 'SDM.Carousing.Game.Slots.Lose', {
        payout
      });
      next.soundKey = payout > 0 ? 'win' : 'lose';
      return next;
    }

    return state;
  }
};
