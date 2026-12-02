/**
 * Compass rose defaults. The element stores only the labels the user typed; empty entries fall
 * back to the current system language, so switching en/pt-BR relabels an untouched compass.
 */

export const COMPASS_DIRECTIONS = ['north', 'east', 'south', 'west'];

/**
 * Which direction is at each end of the compass, with the drawing kept upright: the one on top
 * (the arrow), then clockwise the right end of the bar, the bottom and the left end. East on top is
 * the default (the book's orientation).
 */
export function compassPlacement(element) {
  const top = COMPASS_DIRECTIONS.includes(element?.top) ? element.top : 'east';
  const at = offset => COMPASS_DIRECTIONS[(COMPASS_DIRECTIONS.indexOf(top) + offset) % 4];
  return { top: at(0), right: at(1), bottom: at(2), left: at(3) };
}

const LABEL_KEYS = {
  north: 'SDM.MapEditor.Compass.North',
  east: 'SDM.MapEditor.Compass.East',
  south: 'SDM.MapEditor.Compass.South',
  west: 'SDM.MapEditor.Compass.West'
};

const FALLBACKS = {
  north: 'N',
  east: 'EAST',
  south: 'S',
  west: 'WEST'
};

export function compassLabels(element) {
  const stored = element?.labels ?? {};
  const i18n = globalThis.game?.i18n;
  const labels = {};
  for (const direction of COMPASS_DIRECTIONS) {
    const custom = String(stored[direction] ?? '').trim();
    labels[direction] = custom || (i18n ? i18n.localize(LABEL_KEYS[direction]) : FALLBACKS[direction]);
  }
  return labels;
}

export function compassPlaceholders() {
  const i18n = globalThis.game?.i18n;
  const labels = {};
  for (const direction of COMPASS_DIRECTIONS) {
    labels[direction] = i18n ? i18n.localize(LABEL_KEYS[direction]) : FALLBACKS[direction];
  }
  return labels;
}
