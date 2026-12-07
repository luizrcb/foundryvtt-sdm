/**
 * Porcelain Wheel: a 24-pocket wheel of alchemical symbols, colour specters and omens. The player
 * may put several bets on the mat; the mercury ball settles them all in one spin.
 */
import { $fmt, $l10n } from '../../../helpers/globalUtils.mjs';

const SYMBOLS = ['salt', 'sulphur', 'mercury', 'gold', 'lead', 'antimony'];
const COLORS = ['violet', 'black', 'rainbow'];
const OMENS = ['hunger', 'discovery', 'mutation', 'silence', 'plenty', 'rot'];
const ODDS = { exact: 23, symbol: 5, color: 2, omen: 5 };

const symbolLabel = key => $l10n(`SDM.Carousing.Game.RouletteSymbol.${key}`);
const colorLabel = key => $l10n(`SDM.Carousing.Game.RouletteColor.${key}`);
const omenLabel = key => $l10n(`SDM.Carousing.Game.RouletteOmen.${key}`);

const POCKETS = Array.from({ length: 24 }, (_, index) => ({
  index: index + 1,
  symbol: SYMBOLS[index % SYMBOLS.length],
  color: COLORS[index % COLORS.length],
  omen: OMENS[index % OMENS.length]
}));

const message = (state, key, data = {}) => {
  state.messageKey = key;
  state.messageData = data;
};

const copy = state => foundry.utils.deepClone(state);
const totalBet = bets => (bets ?? []).reduce((sum, bet) => sum + (Number(bet.amount) || 0), 0);

function betLabel(bet) {
  if (bet.type === 'exact') return `#${bet.key}`;
  if (bet.type === 'symbol') return symbolLabel(bet.key);
  if (bet.type === 'color') return colorLabel(bet.key);
  if (bet.type === 'omen') return omenLabel(bet.key);
  return bet.key;
}

export const Roulette = {
  id: 'roulette',
  labelKey: 'SDM.Carousing.GameLabel.Roulette',
  flavorKey: 'SDM.Carousing.Game.RouletteFlavor',
  helpKey: 'SDM.Carousing.Game.Help.Roulette',
  icon: 'fa-solid fa-circle-notch',

  start({ purse }) {
    const safePurse = Math.max(1, Math.trunc(Number(purse) || 1));
    return {
      purse: safePurse,
      chips: safePurse,
      bets: [],
      phase: 'betting',
      pocket: null,
      payout: 0,
      messageKey: '',
      messageData: {},
      played: false
    };
  },

  view(state) {
    const selected = state.pocket
      ? {
          ...state.pocket,
          symbolLabel: symbolLabel(state.pocket.symbol),
          colorLabel: colorLabel(state.pocket.color),
          omenLabel: state.pocket.omen ? omenLabel(state.pocket.omen) : ''
        }
      : null;
    const angle = selected ? -((selected.index - 1) * (360 / POCKETS.length)) : 0;
    return {
      ...state,
      pocket: selected,
      pockets: POCKETS.map(pocket => ({
        ...pocket,
        symbolLabel: symbolLabel(pocket.symbol),
        colorLabel: colorLabel(pocket.color),
        omenLabel: pocket.omen ? omenLabel(pocket.omen) : ''
      })),
      bets: (state.bets ?? []).map((bet, index) => ({ ...bet, index, label: betLabel(bet) })),
      totalBet: totalBet(state.bets),
      wheelAngle: angle,
      canSpin: totalBet(state.bets) > 0 && totalBet(state.bets) <= state.chips,
      oddsText: $fmt('SDM.Carousing.Game.Roulette.Odds', ODDS),
      message: state.messageKey ? $fmt(state.messageKey, state.messageData ?? {}) : '',
      symbolChoices: SYMBOLS.map(key => ({ key, label: symbolLabel(key) })),
      colorChoices: COLORS.map(key => ({ key, label: colorLabel(key) })),
      omenChoices: OMENS.map(key => ({ key, label: omenLabel(key) }))
    };
  },

  action(state, action, payload = {}) {
    if (action === 'bet') {
      const next = copy(state);
      if (next.phase !== 'betting') return next;
      const type = `${payload.type ?? ''}`;
      if (!(type in ODDS)) return next;
      const key = type === 'exact' ? Math.trunc(Number(payload.key)) : `${payload.key ?? ''}`;
      const amount = Math.max(1, Math.trunc(Number(payload.amount) || 1));
      if (type === 'exact' && (!Number.isFinite(key) || key < 1 || key > POCKETS.length)) {
        message(next, 'SDM.Carousing.Game.InvalidBet');
        return next;
      }
      if (type === 'symbol' && !SYMBOLS.includes(key)) return next;
      if (type === 'color' && !COLORS.includes(key)) return next;
      if (type === 'omen' && !OMENS.includes(key)) return next;
      if (totalBet(next.bets) + amount > next.chips) {
        message(next, 'SDM.Carousing.Game.NotEnoughChips');
        return next;
      }
      const keyString = `${key}`;
      const existing = next.bets.find(bet => bet.type === type && `${bet.key}` === keyString);
      if (existing) existing.amount += amount;
      else next.bets.push({ type, key, amount });
      next.played = true;
      next.messageKey = '';
      next.messageData = {};
      next.soundKey = 'chip';
      return next;
    }

    if (action === 'removeBet') {
      const next = copy(state);
      if (next.phase !== 'betting') return next;
      const index = Math.trunc(Number(payload.index));
      if (index >= 0 && index < next.bets.length) next.bets.splice(index, 1);
      next.messageKey = '';
      next.messageData = {};
      next.soundKey = 'click';
      return next;
    }

    if (action === 'clear') {
      const next = copy(state);
      next.bets = [];
      next.messageKey = '';
      next.messageData = {};
      next.soundKey = 'click';
      return next;
    }

    if (action === 'spin') {
      const next = copy(state);
      if (next.phase !== 'betting') return next;
      const stake = totalBet(next.bets);
      if (!stake) {
        message(next, 'SDM.Carousing.Game.Roulette.NoBet');
        next.soundKey = 'click';
        return next;
      }
      if (stake > next.chips) {
        message(next, 'SDM.Carousing.Game.NotEnoughChips');
        next.soundKey = 'click';
        return next;
      }
      next.chips -= stake;
      next.played = true;
      const pocket = POCKETS[Math.floor(Math.random() * POCKETS.length)];
      next.pocket = pocket;
      let payout = 0;
      for (const bet of next.bets) {
        let win = false;
        if (bet.type === 'exact') win = Number(bet.key) === pocket.index;
        else if (bet.type === 'symbol') win = bet.key === pocket.symbol;
        else if (bet.type === 'color') win = bet.key === pocket.color;
        else if (bet.type === 'omen') win = !!pocket.omen && bet.key === pocket.omen;
        if (win) payout += bet.amount * (ODDS[bet.type] + 1);
      }
      next.payout = payout;
      next.chips += payout;
      next.phase = 'result';
      message(next, payout > 0 ? 'SDM.Carousing.Game.Roulette.Win' : 'SDM.Carousing.Game.Roulette.Lose', {
        payout
      });
      next.soundKey = payout > 0 ? 'win' : 'roulette';
      return next;
    }

    return state;
  }
};
