import { conditionTooltip } from '../helpers/conditions.mjs';
import { auraSourceName, isAura, isAuraCopy, listedEffects } from '../helpers/auras.mjs';
import { leaveNoosphere, noospherePanelEntry } from '../helpers/noosphere.mjs';
import { formatNumber } from '../helpers/globalUtils.mjs';
import { templatePath } from '../helpers/templates.mjs';
import { isSummonedEffect, summonedLabel } from '../helpers/summons.mjs';

const { ApplicationV2, HandlebarsApplicationMixin } = foundry.applications.api;

const EXCERPT_LENGTH = 140;

/** The first characters of a description, as plain text (escaped), "…" when cut. */
function excerpt(html) {
  const div = document.createElement('div');
  div.innerHTML = `${html ?? ''}`;
  const text = div.textContent.replace(/\s+/g, ' ').trim();
  if (!text) return '';
  const cut = text.length > EXCERPT_LENGTH ? `${text.slice(0, EXCERPT_LENGTH).replace(/\s+\S*$/, '')}…` : text;
  return `<em>${foundry.utils.escapeHTML(cut)}</em>`;
}

/** A number with its sign, for a change's total. */
function signedNumber(value) {
  return `${value > 0 ? '+' : ''}${formatNumber(value)}`;
}

/** A short label for a change key: its own label when short, else the key itself. */
function changeLabel(key) {
  const actorKey = `SDM.ActorEffectsLabel.${key}`;
  const itemKey = `SDM.ItemEffectsLabel.${key}`;
  let label = game.i18n.localize(actorKey);
  if (!label || label === actorKey) {
    label = game.i18n.localize(itemKey);
    if (!label || label === itemKey) label = '';
  }
  if (label && label.length <= 32) return label;
  return (key.replace(/^system\./, '').replace(/[._]+/g, ' ').trim() || key).replace(/\b\w/g, letter => letter.toUpperCase());
}

/**
 * A small HUD next to the sidebar listing the temporary effects and conditions of the
 * controlled token's actor (or the user's assigned character), with their remaining duration, and
 * its auras: those it radiates (marked) and those it receives ("Aura from …"). The Referee removes an
 * effect with a right-click (not a received aura: it comes back while the token is inside).
 */
export default class SdmEffectsPanel extends HandlebarsApplicationMixin(ApplicationV2) {
  static DEFAULT_OPTIONS = {
    id: 'sdm-effects-panel',
    classes: ['sdm-effects-panel'],
    tag: 'aside',
    window: { frame: false, positioned: false },
    actions: {
      openEffect: SdmEffectsPanel.#onOpenEffect
    }
  };

  static PARTS = {
    panel: { template: templatePath('app/effects-panel/panel') }
  };

  /** Debounced re-render, shared by every hook that can change the panel contents. */
  refresh = foundry.utils.debounce(() => this.render({ force: true }), 100);

  /** The actor whose effects are displayed. */
  get actor() {
    const controlled = canvas?.tokens?.controlled ?? [];
    if (controlled.length) return controlled[0].actor ?? null;
    return game.user.character ?? null;
  }

  /** Whether an effect belongs in the panel. */
  static isDisplayed(effect) {
    if (effect.disabled) return false;
    return (
      isAura(effect) ||
      isAuraCopy(effect) ||
      isSummonedEffect(effect) ||
      !!effect.system?.form?.enabled ||
      effect.isTemporary ||
      !!effect.getFlag?.('sdm', 'temporary') ||
      effect.statuses?.size > 0 ||
      !!effect.duration?.expired
    );
  }

  async _prepareContext(options) {
    const context = await super._prepareContext(options);
    const actor = this.actor;
    context.actor = actor;
    context.effects = [];
    if (!actor || !game.settings.get('sdm', 'showEffectsPanel')) return context;

    // Its own auras too (they don't apply to it, so allApplicableEffects leaves them out)
    const entries = [];
    for (const effect of listedEffects(actor)) {
      if (!SdmEffectsPanel.isDisplayed(effect)) continue;
      entries.push({ effect, entry: SdmEffectsPanel.effectEntry(effect, actor) });
    }
    context.effects.push(...SdmEffectsPanel.groupEntries(entries));
    context.effects.push(...SdmEffectsPanel.coolingDown(actor));
    // The plane the controlled token is in (H14)
    const plane = noospherePanelEntry();
    if (plane) context.effects.push(plane);
    return context;
  }

  /** The panel entry for one effect. */
  static effectEntry(effect, actor) {
    const duration = effect.duration ?? {};
    const expired = !!duration.expired;
    const remaining = expired
      ? game.i18n.localize('SDM.Effect.Expired')
      : Number.isFinite(duration.remaining) && duration.label
        ? duration.label
        : '';
    // Conditions show their summary
    const status = [...(effect.statuses ?? [])].map(id => conditionTooltip(id)).find(Boolean);
    // A received aura says where from; its own aura says it's an aura
    const copy = isAuraCopy(effect);
    // Its own aura: whether it also applies to the actor (solid border) or only to the others (dashed)
    const onSelf = isAura(effect) && !!effect.system?.aura?.applyToSelf;
    const from = copy
      ? game.i18n.format('SDM.Aura.From', { name: auraSourceName(effect) })
      : isSummonedEffect(effect)
        ? summonedLabel(actor, { short: true })
        : isAura(effect)
        ? `${game.i18n.localize('SDM.Aura.Title')} — ${game.i18n.localize(onSelf ? 'SDM.Aura.OnSelf' : 'SDM.Aura.NotOnSelf')}`
        : '';
    // An aura: the start of its description too, on its own line
    const about = from ? excerpt(effect.description) : '';
    const tooltip = status
      ? [status, from, remaining, about].filter(Boolean).join('<br>')
      : [
          [effect.name, from, remaining, !copy && effect.sourceName && effect.parent !== actor ? effect.sourceName : ''].filter(Boolean).join(' — '),
          about
        ]
          .filter(Boolean)
          .join('<br>');
    return {
      uuid: effect.uuid,
      name: effect.name,
      img: effect.img || 'icons/svg/aura.svg',
      remaining,
      expired,
      tooltip,
      values: [],
      aura: isAura(effect) && !copy,
      auraSelf: onSelf && !copy,
      // The Referee's right-click: effects stored on the actor, not received auras
      canDelete: game.user.isGM && effect.parent === actor && !copy
    };
  }

  /** Join the copies of the same effect: one entry, with how many there are and their total value. */
  static groupEntries(entries) {
    const groups = new Map();
    for (const item of entries) {
      const key = SdmEffectsPanel.groupKey(item.effect);
      const group = groups.get(key);
      if (group) group.push(item);
      else groups.set(key, [item]);
    }
    return [...groups.values()].map(group => SdmEffectsPanel.groupEntry(group));
  }

  /** One entry for a group of copies (a single one shows its totals on hover too). */
  static groupEntry(group) {
    if (group.length === 1) {
      const item = group[0];
      const values = item.entry.expired ? [] : SdmEffectsPanel.changeTotals([item.effect]);
      const extras = values
        .map(change => game.i18n.format('SDM.EffectsPanel.ChangeTotal', { label: change.label, value: change.value }))
        .join('<br>');
      return {
        ...item.entry,
        values,
        tooltip: [item.entry.tooltip, extras].filter(Boolean).join('<br>')
      };
    }
    // The longest-lasting copy says how long the whole group lasts: copies run at the same time,
    // so their durations are not added up (three one-day effects are not three days)
    const display = group.reduce((best, item) =>
      SdmEffectsPanel.remainingRank(item.effect) > SdmEffectsPanel.remainingRank(best.effect) ? item : best
    );
    // Click and right-click act on one copy: the first the Referee may remove, else the first
    const action = group.find(item => item.entry.canDelete) ?? group[0];
    // An expired effect no longer applies: its copies show how many there are, not a value
    const values = display.entry.expired ? [] : SdmEffectsPanel.changeTotals(group.map(item => item.effect));
    const extras = [
      game.i18n.format('SDM.EffectsPanel.Copies', { count: group.length }),
      ...values.map(change => game.i18n.format('SDM.EffectsPanel.ChangeTotal', { label: change.label, value: change.value }))
    ]
      .filter(Boolean)
      .join('<br>');
    return {
      ...display.entry,
      uuid: action.entry.uuid,
      canDelete: action.entry.canDelete,
      countLabel: game.i18n.format('SDM.EffectsPanel.Count', { count: group.length }),
      values,
      tooltip: [display.entry.tooltip, extras].filter(Boolean).join('<br>')
    };
  }

  /**
   * What makes two effects the same for the panel: name, icon, statuses and what they do (their
   * changes' keys, types, phases and priorities, not their values), their duration settings, and
   * whether they expired. Copies that rolled different values still group.
   */
  static groupKey(effect) {
    const source = effect._source?.system ?? effect.system ?? {};
    const system = foundry.utils.deepClone(source);
    if (Array.isArray(system.changes)) {
      system.changes = system.changes.map(change => ({ ...change, value: null }));
    }
    const statuses = [...(effect.statuses ?? [])].sort();
    const duration = effect.duration ?? {};
    return JSON.stringify([
      effect.name,
      effect.img ?? '',
      effect.type ?? '',
      statuses,
      system,
      duration.value ?? null,
      duration.units ?? '',
      duration.expiry ?? '',
      !!duration.expired
    ]);
  }

  /** How much time an effect has left, to keep the longest-lasting copy's label for the group. */
  static remainingRank(effect) {
    const duration = effect.duration ?? {};
    if (duration.expired) return -1;
    return Number.isFinite(duration.remaining) ? duration.remaining : Infinity;
  }

  /** The copies' total for each distinct change key (a sum of its numeric additions). */
  static changeTotals(effects) {
    const totals = new Map();
    for (const effect of effects) {
      for (const change of effect.system?.changes ?? []) {
        const key = change.key ?? '';
        const entry = totals.get(key) ?? { key, label: changeLabel(key), value: 0, valid: true };
        if ((change.type ?? 'add') !== 'add' || change.value === null || change.value === undefined || change.value === '') {
          entry.valid = false;
        } else {
          const value = Number(change.value);
          if (!Number.isFinite(value)) entry.valid = false;
          else entry.value += value;
        }
        totals.set(key, entry);
      }
    }
    return [...totals.values()]
      .filter(entry => entry.valid && entry.value !== 0)
      .map(entry => ({ key: entry.key, label: entry.label, value: signedNumber(entry.value) }));
  }

  /** Counters cooling down (the actor's and its items'): what is back in how many rounds or turns. */
  static coolingDown(actor) {
    const entries = [];
    for (const doc of [actor, ...(actor.items?.contents ?? [])]) {
      for (const counter of Object.values(doc.system?.counters ?? {})) {
        const left = Number(counter?.cooldown_left) || 0;
        if (left <= 0) continue;
        const turns = counter.cooldown_unit === 'turn';
        const rule = game.i18n.pluralRules.select(left);
        const remaining = game.i18n.format(`EFFECT.DURATION.${turns ? 'TURNS' : 'ROUNDS'}.${rule}`, turns ? { turns: left } : { rounds: left });
        const name = doc === actor ? counter.label : `${doc.name}: ${counter.label}`;
        entries.push({
          uuid: doc.uuid,
          name,
          img: doc.img || 'icons/svg/clockwork.svg',
          remaining,
          cooldown: true,
          tooltip: [game.i18n.format('SDM.Counter.CoolingDown', { name }), remaining].join(' — ')
        });
      }
    }
    return entries;
  }

  async _onRender(context, options) {
    await super._onRender(context, options);
    this.element.classList.toggle('empty', !context.effects.length);
    this.setPosition();

    // Right-click removes the effect (the Referee; only effects stored directly on the actor)
    for (const li of this.element.querySelectorAll('[data-uuid][data-can-delete]')) {
      li.addEventListener('contextmenu', async event => {
        event.preventDefault();
        const effect = await fromUuid(li.dataset.uuid);
        await effect?.delete();
      });
    }
    // Right-click the plane entry: leave the Noosphere with every selected token
    for (const li of this.element.querySelectorAll('[data-noosphere]')) {
      li.addEventListener('contextmenu', async event => {
        event.preventDefault();
        event.stopPropagation();
        const tokens = (canvas?.tokens?.controlled ?? []).map(object => object.document);
        await leaveNoosphere(tokens);
        this.refresh();
      });
    }
  }

  /** Keep the panel just to the left of the sidebar. Returns the sidebar's left edge. */
  setPosition() {
    const sidebar = document.getElementById('sidebar');
    const left = sidebar?.getBoundingClientRect().left ?? window.innerWidth;
    if (this.element) this.element.style.right = `${Math.max(window.innerWidth - left + 8, 8)}px`;
    return left;
  }

  /**
   * Follow the sidebar while it moves (expanding / collapsing animates its width): reposition every
   * frame until its edge has stayed put for a few frames, so the panel slides along with it.
   */
  follow() {
    this._followUntil = performance.now() + 1500;
    if (this._following) return;
    this._following = true;
    let last = null;
    let still = 0;
    const step = () => {
      const left = this.setPosition();
      still = left === last ? still + 1 : 0;
      last = left;
      if (still < 8 && performance.now() < this._followUntil) requestAnimationFrame(step);
      else this._following = false;
    };
    requestAnimationFrame(step);
  }

  static async #onOpenEffect(event, target) {
    // An effect, or the item (or actor) whose counter is cooling down
    const effect = await fromUuid(target.closest('[data-uuid]')?.dataset.uuid);
    if (effect?.isOwner) effect.sheet.render(true);
  }

  /** Create the panel and register the hooks that keep it up to date. */
  static initialize() {
    const panel = new SdmEffectsPanel();
    game.sdm.effectsPanel = panel;
    const refresh = () => panel.refresh();
    const refreshIfRelevant = doc => {
      const actor = panel.actor;
      if (!actor) return;
      const owner = doc?.parent instanceof Item ? doc.parent.parent : doc?.parent;
      if (owner === actor) refresh();
    };

    for (const hook of ['controlToken', 'canvasReady', 'updateCombat', 'deleteCombat', 'updateWorldTime']) {
      Hooks.on(hook, refresh);
    }
    // A token entering or leaving the Noosphere (a level change) changes what the panel shows
    Hooks.on('updateToken', (token, changes) => {
      if ('level' in changes) refresh();
    });
    for (const hook of ['createActiveEffect', 'updateActiveEffect', 'deleteActiveEffect']) {
      Hooks.on(hook, refreshIfRelevant);
    }
    Hooks.on('updateItem', (item, changes) => {
      if (item.parent === panel.actor && (item.effects.size || foundry.utils.hasProperty(changes, 'system.counters'))) refresh();
    });
    // Counters cooling down
    Hooks.on('updateActor', (actor, changes) => {
      if (actor === panel.actor && foundry.utils.hasProperty(changes, 'system.counters')) refresh();
    });
    Hooks.on('updateUser', (user, changes) => {
      if (user.isSelf && 'character' in changes) refresh();
    });
    // Slide along with the sidebar: on collapse / expand, on any of its transitions, and whenever its
    // size changes (resizing the sidebar, the window, popping tabs in and out)
    Hooks.on('collapseSidebar', () => panel.follow());
    Hooks.on('changeSidebarTab', () => panel.follow());
    window.addEventListener('resize', () => panel.follow());
    const sidebar = document.getElementById('sidebar');
    if (sidebar) {
      sidebar.addEventListener('transitionrun', () => panel.follow());
      sidebar.addEventListener('transitionend', () => panel.follow());
      new ResizeObserver(() => panel.follow()).observe(sidebar);
    }

    panel.render({ force: true });
  }
}
