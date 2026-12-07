/**
 * Porcelain Wheel, kept simple: pick one of the three colour specters and spin. A matching colour
 * pays 2:1 on the ten-chip play.
 */
import { $fmt, $l10n } from '../../../helpers/globalUtils.mjs';
import { PLAY_COST } from './common.mjs';

const COLORS = ['violet', 'black', 'rainbow'];
const colorLabel = key => $l10n(`SDM.Carousing.Game.RouletteColor.${key}`);

const POCKETS = Array.from({ length: 24 }, (_, index) => ({
  index: index + 1,
  color: COLORS[index % COLORS.length]
}));

const message = (state, key, data = {}) => {
  state.messageKey = key;
  state.messageData = data;
};

const copy = state => foundry.utils.deepClone(state);

export const Roulette = {
  id: 'roulette',
  labelKey: 'SDM.Carousing.GameLabel.Roulette',
  flavorKey: 'SDM.Carousing.Game.RouletteFlavor',
  helpKey: 'SDM.Carousing.Game.Help.Roulette',
  icon: 'fa-solid fa-circle-notch',

  start({ purse, chips = purse }) {
    const safePurse = Math.max(1, Math.trunc(Number(purse) || 1));
    return {
      purse: safePurse,
      chips: Math.max(0, Math.trunc(Number(chips ?? safePurse) || 0)),
      color: 'violet',
      phase: 'betting',
      pocket: null,
      payout: 0,
      messageKey: '',
      messageData: {},
      soundKey: '',
      started: false,
      played: false
    };
  },

  view(state) {
    const selected = state.pocket
      ? { ...state.pocket, colorLabel: colorLabel(state.pocket.color) }
      : null;
    const angle = selected ? -((selected.index - 1) * (360 / POCKETS.length)) : 0;
    return {
      ...state,
      pocket: selected,
      pockets: POCKETS.map(pocket => ({ ...pocket, colorLabel: colorLabel(pocket.color) })),
      colors: COLORS.map(key => ({
        key,
        label: colorLabel(key),
        selected: key === state.color
      })),
      wheelAngle: angle,
      canSpin: state.chips >= PLAY_COST,
      status: state.phase === 'result' ? 'done' : 'start',
      message: state.messageKey ? $fmt(state.messageKey, state.messageData ?? {}) : ''
    };
  },

  action(state, action, payload = {}) {
    if (action === 'choose') {
      const next = copy(state);
      if (next.phase !== 'betting') return next;
      const color = `${payload.color ?? ''}`;
      if (!COLORS.includes(color)) return next;
      next.color = color;
      next.soundKey = 'chip';
      return next;
    }

    if (action !== 'spin') return state;
    const next = copy(state);
    if (next.phase !== 'betting') return next;
    if (next.chips < PLAY_COST) {
      message(next, 'SDM.Carousing.Game.NoChips');
      next.soundKey = 'click';
      return next;
    }
    next.chips -= PLAY_COST;
    next.played = true;
    const pocket = POCKETS[Math.floor(Math.random() * POCKETS.length)];
    next.pocket = pocket;
    const payout = pocket.color === next.color ? PLAY_COST * 3 : 0;
    next.payout = payout;
    next.chips += payout;
    next.phase = 'result';
    message(next, payout > 0 ? 'SDM.Carousing.Game.Roulette.Win' : 'SDM.Carousing.Game.Roulette.Lose', {
      payout
    });
    next.soundKey = payout > 0 ? 'win' : 'roulette';
    next.started = true;
    return next;
  }
};
