/**
 * What an actor takes less or more of, and what it can't get, consolidated for the NPC sheet: its
 * traits, its readied gear and its effects (helpers/damage.mjs, helpers/conditions.mjs), which are
 * otherwise only read one item at a time.
 *
 * Each damage type is said once, with the most protective mode it has (immune > minimum > half >
 * double), as an attack applies it. A resistance marked "only against hazards" that says something
 * the general one doesn't (a suit immune to fire in a hazard, where its bearer takes half) gets its
 * own entry, marked as such. Every entry names the items and effects it comes from.
 */
import { collectResistances, damageTypeIcon, damageTypeLabel, resistanceSign } from './damage.mjs';
import { immunitySources } from './conditions.mjs';

/** The modes in the order a sheet lists them. */
const MODE_ORDER = ['immune', 'minimum', 'half', 'double'];

const MODE_HINTS = {
  immune: 'SDM.Resistance.immuneHint',
  minimum: 'SDM.Resistance.minimumHint',
  half: 'SDM.Resistance.halfHint',
  double: 'SDM.Resistance.doubleHint'
};

/** A condition's name in the current language (its status effect's), else its id. */
function conditionLabel(id) {
  const status = CONFIG.statusEffects?.find(entry => entry.id === id);
  return game.i18n.localize(status?.name ?? status?.label ?? id);
}

/** How a card says a type and its sources, for a tooltip: "½ fire · Half · Scaly hide". */
function hintOf(mode, label, source) {
  const what = game.i18n.localize(MODE_HINTS[mode] ?? '');
  return [label, what, source].filter(Boolean).join(' · ');
}

/**
 * `{ types: [{ type, mode, hazards, sign, label, icon, source, hint }], conditions: [{ id, label,
 * source }], hasAny }` for an actor (empty lists when it has none).
 */
export function defensesSummary(actor) {
  const { byType } = collectResistances(actor);
  const hazardTypes = collectResistances(actor, { hazard: true }).byType;
  const chip = (type, mode, list, hazards = false) => {
    const sources = [...new Set(list.filter(entry => entry.mode === mode).map(entry => entry.source).filter(Boolean))];
    const label = damageTypeLabel(type);
    const source = sources.join(', ');
    return {
      type,
      mode,
      hazards,
      sign: resistanceSign(mode),
      label,
      icon: damageTypeIcon(type),
      source,
      hint: hintOf(mode, label, source)
    };
  };
  const types = [];
  for (const [type, list] of byType) types.push(chip(type, list[0].mode, list));
  // A hazards-only resistance that isn't already what the type takes everywhere
  for (const [type, list] of hazardTypes) {
    const mode = list[0].mode;
    if (byType.get(type)?.some(entry => entry.mode === mode)) continue;
    types.push(chip(type, mode, list, true));
  }
  types.sort(
    (a, b) => MODE_ORDER.indexOf(a.mode) - MODE_ORDER.indexOf(b.mode) || a.label.localeCompare(b.label, game.i18n.lang)
  );
  const conditions = [...immunitySources(actor)]
    .map(([id, item]) => ({ id, label: conditionLabel(id), source: item?.name ?? '' }))
    .sort((a, b) => a.label.localeCompare(b.label, game.i18n.lang));
  return { types, conditions, hasAny: types.length > 0 || conditions.length > 0 };
}
