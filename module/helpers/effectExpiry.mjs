/**
 * Effects that expire at the end of a round or turn (v14) while combat starts.
 *
 * Starting a combat goes from round 0 to round 1, so core fires "roundEnd" for round 0. Core doesn't
 * refresh durations on end events, and an effect made before the combat still has no remaining time
 * (Infinity): it is taken as spent and expires right when the combat starts (a form ends, a
 * 3-rounds effect goes). Start events refresh first, which is why "round start" worked.
 *
 * While core handles an end event, an expiry (the update that marks it expired, or the delete,
 * following the Expiry action setting) is checked against a fresh duration and dropped when there
 * is time left; the effect is tracked again.
 */

let handling = null;

/** An end event's expiry that the fresh duration doesn't support: the effect still has time. */
function stillHasTime(effect) {
  if (!handling || !['roundEnd', 'turnEnd'].includes(handling.event)) return false;
  const { remaining } = effect.updateDuration(handling.context);
  if (!Number.isFinite(remaining) || remaining <= 0) return false;
  effect.constructor.registry.add(effect);
  return true;
}

export function setupEffectExpiry() {
  const registry = foundry.documents.ActiveEffect.registry;
  const refresh = registry.refresh;
  registry.refresh = async function (event, context) {
    handling = { event, context };
    try {
      return await refresh.call(this, event, context);
    } finally {
      handling = null;
    }
  };
  Hooks.on('preUpdateActiveEffect', (effect, changes) => {
    if (changes?.duration?.expired === true && stillHasTime(effect)) return false;
  });
  Hooks.on('preDeleteActiveEffect', effect => {
    if (stillHasTime(effect)) return false;
  });
}
