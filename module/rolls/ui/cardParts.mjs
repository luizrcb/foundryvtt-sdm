/**
 * Pieces of the chat cards (attack, damage, power, save, hero dice, defeat…), one look for all:
 *  - a title with an icon and chips (ability, skill, roll mode, boosts…) instead of a bracket line;
 *  - a roll box: the total large, the formula and the dice faces next to it (dropped dice faded,
 *    a die's maximum marked); click shows Foundry's roll tooltip as before;
 *  - a result strip: who or what the roll is against, and the outcome (HIT / MISS / SAVED…) on the
 *    right with its margin, its left edge colored by tone (good, bad, crit, mid);
 *  - tags for notes (last ammo, cost paid, what a trigger did), and a footer (hero dice).
 * Returns HTML strings; the card is wrapped in `.sdm-card` so the styles don't leak.
 */

import { damageTypeIcon, damageTypeLabel, resistanceSign } from '../../helpers/damage.mjs';

const esc = text => foundry.utils.escapeHTML(String(text ?? ''));

/** The card's outer box: `.sdm-card` (with a tone class for the whole card when given). */
export function cardWrap(inner, { kind = '' } = {}) {
  return `<div class="sdm-card${kind ? ` sdm-card-${kind}` : ''}">${inner}</div>`;
}

/**
 * Title line with an icon, and chips under it. chips: [{ text, color?, tooltip?, sensitive? }] or
 * strings; color is an ability color class (rust, amber…) or a tone. A sensitive chip carries a
 * modifier: a card with hidden modifiers leaves it out.
 */
/** Card titles read "Kind · Name" everywhere: an old "[Kind] Name" label becomes that. */
export function cardTitleText(title) {
  const match = `${title ?? ''}`.trim().match(/^\[([^\]]+)\]\s*(.*)$/s);
  if (!match) return `${title ?? ''}`;
  return match[2] ? `${match[1]} · ${match[2]}` : match[1];
}

export function cardHeader({ icon = '', color = '', title = '', badge = '', chips = [] } = {}) {
  title = cardTitleText(title);
  const chipHtml = (chips ?? [])
    .filter(Boolean)
    .map(chip => (typeof chip === 'string' ? { text: chip } : chip))
    .filter(chip => chip.text !== '' && chip.text !== null && chip.text !== undefined)
    .map(
      chip =>
        `<span class="sdm-chip${chip.color ? ` sdm-chip-${esc(chip.color)}` : ''}${chip.sensitive ? ' sdm-chip-sensitive' : ''}"${chip.tooltip ? ` data-tooltip="${esc(chip.tooltip)}"` : ''}>${esc(chip.text)}</span>`
    )
    .join('');
  return (
    `<div class="sdm-card-title">${icon ? `<i class="${esc(icon)} ${esc(color)}"></i>` : ''}<span>${esc(title)}</span>` +
    `${badge ? `<span class="sdm-card-badge">${esc(badge)}</span>` : ''}</div>` +
    (chipHtml ? `<div class="sdm-card-chips">${chipHtml}</div>` : '')
  );
}

/**
 * Dice faces of a roll: every die result, dropped ones faded, a maximum marked. `masked` renders the
 * same dice as "?" (a card whose modifiers are hidden from the viewer).
 */
function diceFaces(roll, { masked = false } = {}) {
  const faces = [];
  for (const die of roll?.dice ?? []) {
    for (const result of die.results ?? []) {
      if (result.rerolled) continue;
      const classes = ['sdm-die'];
      if (masked) {
        classes.push('sdm-die-masked');
        faces.push(`<span class="${classes.join(' ')}" data-faces="${die.faces}">?</span>`);
      } else {
        if (result.discarded || result.active === false) classes.push('dropped');
        if (result.result === die.faces && die.faces > 1) classes.push('max');
        if (die.faces === 20 && result.result === 1) classes.push('min');
        faces.push(`<span class="${classes.join(' ')}" data-faces="${die.faces}">${esc(result.result)}</span>`);
      }
      if (faces.length >= 12) break;
    }
  }
  return faces.join('');
}

/**
 * The formula as a masked card shows it: the dice it rolls, then "??" for its flat modifiers — always,
 * with one, several or none, and with no sign either, so the card says nothing about them (a "2d6"
 * beside a "2d6 + ??" would tell the players which creature has a bonus). "1d20 + ??", "??" for a roll
 * with no dice.
 */
export function maskedFormula(roll) {
  if (!roll?.terms?.length) return '';
  const terms = foundry.dice.terms;
  const plain = (roll.terms ?? []).filter(
    term => !(term instanceof terms.NumericTerm) && !(term instanceof terms.OperatorTerm)
  );
  const dice = plain.map(term => term.formula).join(' + ');
  return dice ? `${dice} + ??` : '??';
}

/**
 * The roll: total, formula, dice. `tone` colors the total (crit, fumble, force…). The roll's own
 * tooltip is kept (hidden) so clicking the box expands it, like Foundry's cards. The masked formula
 * and dice are always rendered, hidden unless the card is `.sdm-mods-hidden` (helpers/modifierVisibility).
 */
export async function rollBox(roll, { tone = '', formula = null, note = '', type = '' } = {}) {
  const tooltip = roll ? await roll.getTooltip() : '';
  const damageType = `${type ?? ''}`.trim();
  return (
    `<div class="sdm-roll-box dice-roll${damageType ? ` sdm-dmg-${esc(damageType)}` : ''}" data-action="expandRoll">` +
    `<div class="sdm-roll-total ${esc(tone)}">${esc(roll?.total ?? '')}</div>` +
    `<div class="sdm-roll-detail"><div class="sdm-roll-line">` +
    `<div class="sdm-roll-formula">` +
    `<span class="sdm-formula-shown">${esc(formula ?? roll?.formula ?? '')}</span>` +
    `<span class="sdm-formula-masked">${esc(maskedFormula(roll))}</span></div>` +
    (damageType ? damageTypeCorner(damageType) : '') +
    `</div>` +
    `<div class="sdm-roll-dice">${diceFaces(roll)}${diceFaces(roll, { masked: true })}${note ? `<span class="sdm-roll-note">${esc(note)}</span>` : ''}</div></div>` +
    `<div class="dice-tooltip sdm-roll-tooltip">${tooltip}</div>` +
    `</div>`
  );
}

/**
 * The outcome strip. tone: good | bad | crit | mid. who: { name, img } (a target) or a title line;
 * sub: a second line (defense, save target, what it's against); outcome: the big word; margin: small.
 * actor: the target's uuid, for the owner's own view of its defense (helpers/attackVisibility.mjs).
 */
export function resultStrip({ tone = 'good', img = '', name = '', sub = '', outcome = '', margin = '', outcomeHtml = '', foe = false, actor = '' } = {}) {
  return (
    `<div class="sdm-result-strip ${esc(tone)}"${foe ? ' data-foe="1"' : ''}${actor ? ` data-actor-uuid="${esc(actor)}"` : ''}>` +
    (img ? `<img class="sdm-result-img" src="${esc(img)}" alt="" />` : '') +
    `<div class="sdm-result-who"><b>${esc(name)}</b>${sub ? `<span>${sub}</span>` : ''}</div>` +
    `<div class="sdm-result-word${String(outcome).length > 12 ? ' long' : ''}">${outcomeHtml || esc(outcome)}${margin ? `<small>${esc(margin)}</small>` : ''}</div>` +
    `</div>`
  );
}

/** A note tag: tone warn (amber), info (blue), good, bad. */
export function cardTag(text, { tone = 'warn', icon = '' } = {}) {
  return `<div class="sdm-card-tag ${esc(tone)}">${icon ? `<i class="${esc(icon)}"></i> ` : ''}${esc(text)}</div>`;
}

/** A tag whose content is HTML the caller built (the resistance icons, for one). */
export function cardTagHtml(html, { tone = 'info' } = {}) {
  return `<div class="sdm-card-tag ${esc(tone)}">${html ?? ''}</div>`;
}

/**
 * Resistance: the damage type's icon in its color, with the mode's sign beside it; the name and the
 * mode show on hover, so "½ fire" reads as one small icon instead of words. entries are
 * `{ type, mode, hazards }` (helpers/damage.mjs#resistanceTypes).
 */
export function resistanceTag(entries = [], { label = '' } = {}) {
  const icons = (entries ?? []).map(({ type, mode, hazards }) => {
    const name = `${resistanceSign(mode)} ${damageTypeLabel(type)}`;
    const text = hazards ? `${name} (${game.i18n.localize('SDM.Resistance.hazardsShort')})` : name;
    return (
      `<span class="sdm-resist sdm-dmg-${esc(type)}" data-tooltip="${esc(text)}">` +
      `<i class="${esc(damageTypeIcon(type))}" inert></i>` +
      `<span class="sdm-resist-sign">${esc(resistanceSign(mode))}</span>` +
      `</span>`
    );
  });
  if (!icons.length) return '';
  return cardTagHtml(`${label ? `${esc(label)} ` : ''}${icons.join('')}`);
}

/** A damage type's corner badge: its icon and name, in the type's own color (see _damageTypes.scss). */
export function damageTypeCorner(type) {
  const value = `${type ?? ''}`.trim();
  if (!value) return '';
  return (
    `<span class="sdm-damage-corner sdm-dmg-${esc(value)}">` +
    `<i class="${esc(damageTypeIcon(value))}"></i> ${esc(damageTypeLabel(value))}</span>`
  );
}

/** Margin text: "by 8". */
export function marginText(amount) {
  const n = Math.abs(Number(amount) || 0);
  return game.i18n.format('SDM.Card.By', { amount: n });
}
