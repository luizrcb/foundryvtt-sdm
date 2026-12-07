import { HighLow } from './high-low.mjs';
import { Slots } from './slots.mjs';
import { Roulette } from './roulette.mjs';
import { Blackjack } from './blackjack.mjs';
import { VideoPoker } from './video-poker.mjs';
import { Mines } from './mines.mjs';

export const GAMES = {
  [HighLow.id]: HighLow,
  [Slots.id]: Slots,
  [Roulette.id]: Roulette,
  [Blackjack.id]: Blackjack,
  [VideoPoker.id]: VideoPoker,
  [Mines.id]: Mines
};

export const GAME_IDS = Object.keys(GAMES);
