/** Small shared helpers for the casino games: bet choices and keeping a bet inside the purse. */

export const CHIP_CHOICES = [1, 2, 5, 10];

export function betOptions(chips, choices = CHIP_CHOICES) {
  const available = Math.max(1, Math.trunc(Number(chips) || 0));
  const options = choices.filter(value => value <= available);
  return (options.length ? options : [1]).sort((a, b) => a - b);
}

export function clampBet(chips, amount, choices = CHIP_CHOICES) {
  const available = Math.max(1, Math.trunc(Number(chips) || 0));
  const top = Math.max(...choices.filter(value => value <= available), 1);
  return Math.max(1, Math.min(top, Math.trunc(Number(amount) || 1)));
}

/** Set a state's bet when the game allows it. */
export function withBet(state, amount, choices = CHIP_CHOICES) {
  state.bet = clampBet(state.chips, amount, choices);
  return state;
}
