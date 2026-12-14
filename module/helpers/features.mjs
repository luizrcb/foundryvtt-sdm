/**
 * Optional system the GM can turn off (Core Rules settings, on by default): token light from items.
 * Off hides its sections and skips its automation; the data stays on items and actors and comes
 * back when turned on again. Roll triggers, counters and damage boost are always on.
 */
export const FEATURE_SETTINGS = {
  lights: 'enableItemLights'
};

export function featureEnabled(name) {
  const key = FEATURE_SETTINGS[name];
  if (!key) return true;
  try {
    return game.settings.get('sdm', key) !== false;
  } catch {
    return true;
  }
}
