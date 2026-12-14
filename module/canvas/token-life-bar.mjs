import { ActorType } from '../helpers/constants.mjs';
import { hidesLife, isPlayerOwned, lifeBand } from '../helpers/lifeVisibility.mjs';

const TEMP_LIFE_COLOR = 0x5fb3e8;

/** The temporary life a token's actor has (0: none). */
export function tokenTemporaryLife(actor) {
  if (![ActorType.CHARACTER, ActorType.NPC].includes(actor?.type)) return 0;
  return Math.max(Number(actor.system?.temporary_life?.value) || 0, 0);
}

/**
 * Tokens: the life bar also shows temporary life, as a segment in another color after life.
 * The bar is scaled to max life + temporary life.
 */
export class SdmToken extends foundry.canvas.placeables.Token {
  /**
   * @override A token a player owns shows its name and life bar on hover to the other players too (the
   * party sees each other's); its owner keeps them always visible, as the default mode says. A token
   * with another display mode set (always, none…) keeps that mode.
   */
  _canViewMode(mode) {
    if (mode === CONST.TOKEN_DISPLAY_MODES.OWNER && !this.isOwner && isPlayerOwned(this.actor)) {
      return this.hover || this.layer.highlightObjects;
    }
    return super._canViewMode(mode);
  }

  /**
   * @override The words of its life band, above the token, while hovered: for a foe whose number and
   * bar the viewer doesn't see (the line also carries the elevation and the plane).
   */
  _getTooltipText() {
    const base = super._getTooltipText();
    const band = this.hover || this.layer?.highlightObjects ? lifeBand(this.actor, this.document) : '';
    if (!band) return base;
    const word = game.i18n.localize(`SDM.LifeBand.${band}`);
    return base ? `${base} · ${word}` : word;
  }

  /** @override The band words come and go with the pointer. */
  _onHoverIn(event, options) {
    const result = super._onHoverIn(event, options);
    if (lifeBand(this.actor, this.document)) this.renderFlags.set({ refreshTooltip: true });
    return result;
  }

  /** @override */
  _onHoverOut(event, options) {
    const result = super._onHoverOut(event, options);
    if (lifeBand(this.actor, this.document)) this.renderFlags.set({ refreshTooltip: true });
    return result;
  }

  /** @override */
  _drawBar(index, bar, data) {
    // Foes (a shared screen): no life bar, so the pool stays hidden (a word on hover tells its state)
    if (data?.attribute === 'life' && hidesLife(this.actor, this.document)) {
      bar.clear();
      return;
    }
    const temp = data?.attribute === 'life' ? tokenTemporaryLife(this.actor) : 0;
    if (!temp) return super._drawBar(index, bar, data);

    const max = Math.max(Number(data.max) || 0, 0);
    const val = Math.clamp(Number(data.value) || 0, 0, max);
    const total = Math.max(max + temp, 1);

    const { width, height } = this.document.getSize();
    const s = canvas.dimensions.uiScale;
    const bw = width;
    const bh = 8 * (this.document.height >= 2 ? 1.5 : 1) * s;

    // Life in its usual color (by how full life is), then temporary life
    const colors = this._getBarColors(index, data);
    const color = Color.mix(colors.empty, colors.full, max ? val / max : 0);
    const lifeWidth = (val / total) * bw;
    const tempWidth = (temp / total) * bw;

    bar.clear();
    bar.lineStyle(s, 0x000000, 1.0);
    bar.beginFill(0x000000, 0.5).drawRoundedRect(0, 0, bw, bh, 3 * s);
    if (lifeWidth > 0) bar.beginFill(color, 1.0).drawRoundedRect(0, 0, lifeWidth, bh, 2 * s);
    bar.beginFill(TEMP_LIFE_COLOR, 1.0).drawRoundedRect(lifeWidth, 0, tempWidth, bh, 2 * s);

    const posY = index === 0 ? height - bh : 0;
    bar.position.set(0, posY);
  }
}

/**
 * The words in place of a combatant's hidden life (removed when the life is visible or the actor is
 * intact): the row keeps its name, the bar and the number are gone.
 */
function setTrackerBand(row, actor) {
  const band = lifeBand(actor);
  const tag = row.querySelector('.sdm-life-band');
  if (!band) {
    tag?.remove();
    return;
  }
  const name = row.querySelector('.token-name .name');
  if (!name) return;
  const label = tag ?? document.createElement('span');
  label.className = 'sdm-life-band';
  label.dataset.band = band;
  label.textContent = game.i18n.localize(`SDM.LifeBand.${band}`);
  if (!tag) name.after(label);
}

/** Put the band words on a combatant's row after a life change (no tracker re-render needed). */
function refreshTrackerBand(actor) {
  const app = ui.combat;
  const combat = app?.viewed;
  const combatant = combat?.combatants?.find(entry => entry.actorId === actor?.id);
  const row = combatant
    ? app.element?.querySelector?.(`.combatant[data-combatant-id="${combatant.id}"]`)
    : null;
  if (row) setTrackerBand(row, actor);
}

/** Redraw the bars and the band words when life (or temporary life) changes: core follows only its bar. */
function onActorUpdated(actor, changed) {
  const life = changed?.system?.life;
  const temp = changed?.system?.temporary_life;
  if (life === undefined && temp === undefined) return;
  for (const token of actor.getActiveTokens()) {
    token.renderFlags.set({ refreshBars: true, refreshTooltip: life !== undefined });
  }
  if (life !== undefined) refreshTrackerBand(actor);
  if (temp !== undefined && actor.inCombat) ui.combat?.render();
}

/** Combat tracker: a character's temporary life next to its life ("12 +3"), a foe's band in words. */
function onRenderCombatTracker(app, html) {
  const combat = app.viewed;
  if (!combat) return;
  for (const row of html.querySelectorAll('.combatant[data-combatant-id]')) {
    const combatant = combat.combatants.get(row.dataset.combatantId);
    // Foes (a shared screen): no life bar or number in the tracker either, just the band
    if (hidesLife(combatant?.actor)) {
      row.querySelector('.token-resource')?.remove();
      row.querySelector('.token-bar')?.remove();
      setTrackerBand(row, combatant?.actor);
      continue;
    }
    row.querySelector('.sdm-life-band')?.remove();
    const temp = tokenTemporaryLife(combatant?.actor);
    const resource = row.querySelector('.token-resource .resource');
    if (!temp || !resource || resource.querySelector('.sdm-temp-life')) continue;
    const tag = document.createElement('span');
    tag.className = 'sdm-temp-life';
    tag.dataset.tooltip = game.i18n.localize('SDM.TemporaryLife');
    tag.textContent = ` +${temp}`;
    resource.append(tag);
  }
}

/** The actor can have temporary life (enabled, or some now / a maximum). */
function hasTemporaryLife(actor) {
  if (![ActorType.CHARACTER, ActorType.NPC].includes(actor?.type)) return false;
  const temp = actor.system?.temporary_life;
  return !!temp && (temp.enabled || Number(temp.value) > 0 || Number(temp.max) > 0);
}

/**
 * Token HUD: an input for temporary life next to the life bar's (when the bar shows life), or the
 * band's words in the bar's place when the number is hidden. "4" sets it, "+2" / "-2" changes it.
 */
function onRenderTokenHUD(hud, html) {
  const actor = hud.document?.actor;
  if (!actor) return;
  const root = html instanceof HTMLElement ? html : html?.[0];
  // A hidden life bar shows the band's words where its number would be
  const band = lifeBand(actor, hud.document);
  if (band) {
    for (const barKey of ['bar1', 'bar2']) {
      if (hud.document.getBarAttribute(barKey)?.attribute !== 'life') continue;
      const container = root?.querySelector(`.attribute.${barKey}`);
      if (!container) continue;
      const tag = container.querySelector('.sdm-life-band') ?? document.createElement('span');
      tag.className = 'sdm-life-band';
      tag.dataset.band = band;
      tag.textContent = game.i18n.localize(`SDM.LifeBand.${band}`);
      if (!tag.parentElement) container.append(tag);
    }
  }
  if (hidesLife(actor, hud.document) || !hasTemporaryLife(actor)) return;
  for (const barKey of ['bar1', 'bar2']) {
    if (hud.document.getBarAttribute(barKey)?.attribute !== 'life') continue;
    const container = root?.querySelector(`.attribute.${barKey}`);
    if (!container || container.querySelector('.sdm-temp-life-input')) continue;
    const input = document.createElement('input');
    input.type = 'text';
    input.className = 'sdm-temp-life-input';
    input.value = String(Number(actor.system.temporary_life.value) || 0);
    input.dataset.tooltip = game.i18n.localize('SDM.TemporaryLife');
    input.disabled = !actor.isOwner;
    // Not part of the HUD's form: its own change, so core never reads it
    for (const type of ['change', 'input', 'keydown']) input.addEventListener(type, event => event.stopPropagation());
    input.addEventListener('focus', () => input.select());
    input.addEventListener('change', async event => {
      event.preventDefault();
      const text = input.value.trim();
      const current = Number(actor.system.temporary_life.value) || 0;
      const number = Number(text);
      if (text === '' || !Number.isFinite(number)) {
        input.value = String(current);
        return;
      }
      const next = Math.max(/^[+-]/.test(text) ? current + number : number, 0);
      await actor.update({ 'system.temporary_life.value': next });
    });
    container.classList.add('sdm-has-temp-life');
    container.append(input);
  }
}

/**
 * An effect that hides (or stops hiding) its bearer's wound status: the token's words and the tracker
 * follow it at once (nothing else would render them again).
 */
function onEffectHidesBand(effect, changed) {
  const matters = changed
    ? changed.system?.hideBand !== undefined || changed.disabled !== undefined
    : !!effect.system?.hideBand;
  if (!matters) return;
  const actor = effect.parent?.documentName === 'Actor' ? effect.parent : effect.parent?.actor;
  if (!actor) return;
  for (const token of actor.getActiveTokens()) token.renderFlags.set({ refreshTooltip: true });
  if (actor.inCombat) ui.combat?.render();
  if (canvas?.tokens?.hud?.object?.actor === actor) canvas.tokens.hud.render();
}

export function setupTokenLifeBar() {
  Hooks.on('renderTokenHUD', onRenderTokenHUD);
  CONFIG.Token.objectClass = SdmToken;
  Hooks.on('updateActor', onActorUpdated);
  Hooks.on('createActiveEffect', effect => onEffectHidesBand(effect));
  Hooks.on('updateActiveEffect', onEffectHidesBand);
  Hooks.on('deleteActiveEffect', effect => onEffectHidesBand(effect));
  Hooks.on('renderCombatTracker', onRenderCombatTracker);
}
