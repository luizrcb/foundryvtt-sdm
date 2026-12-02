/**
 * Table counters: changing them (the Referee), resetting them (each session, each combat) and the
 * bar that shows them to everyone. Storage and @world references: tableCounterStore.mjs.
 */
import {
  COUNTERS_SETTING,
  POSITION_SETTING,
  TRIGGERS_SETTING,
  clampCounter,
  resetValue,
  saveCounters,
  shownOn,
  tableCounters
} from './tableCounterStore.mjs';
import { $fmt, $l10n } from './globalUtils.mjs';
import { onTableCounterChanged } from './worldTriggers.mjs';

const BAR_ID = 'sdm-table-counters';
const esc = text => foundry.utils.escapeHTML(String(text ?? ''));

export function registerTableCounterSettings() {
  game.settings.register('sdm', COUNTERS_SETTING, {
    scope: 'world',
    config: false,
    type: Array,
    default: [],
    onChange: () => renderCounterBar()
  });
  game.settings.register('sdm', TRIGGERS_SETTING, {
    scope: 'world',
    config: false,
    type: Array,
    default: []
  });
  // Where the bar sits on this screen (each user drags their own)
  game.settings.register('sdm', POSITION_SETTING, {
    scope: 'client',
    config: false,
    type: Object,
    default: {}
  });
}

/* ---------- Changing counters ---------- */

/**
 * Set a counter (Referee only): kept between its minimum and maximum; world triggers watching it run
 * after the change. Returns the new value, or null when nothing changed.
 */
export async function setTableCounter(keyOrId, value, { depth = 0 } = {}) {
  if (!game.user.isGM) {
    ui.notifications.warn($l10n('SDM.TableCounterGmOnly'));
    return null;
  }
  const list = tableCounters();
  const counter = list.find(c => c.key === keyOrId || c.id === keyOrId);
  if (!counter) return null;
  const before = counter.value;
  const now = clampCounter(counter, value);
  if (now === before) return null;
  counter.value = now;
  await saveCounters(list);
  await onTableCounterChanged({ counter, before, now, depth });
  return now;
}

export async function stepTableCounter(keyOrId, delta = 1, options = {}) {
  const counter = tableCounters().find(c => c.key === keyOrId || c.id === keyOrId);
  if (!counter) return null;
  return setTableCounter(keyOrId, counter.value + (Math.trunc(Number(delta)) || 0), options);
}

/**
 * Counters that reset each session or each combat go back to their start value (Referee). With a
 * scene, only the counters shown on it (a combat resets those of its scene).
 */
export async function resetTableCounters(each, { scene = undefined } = {}) {
  if (!game.user.isGM) return 0;
  const list = tableCounters();
  const changes = [];
  for (const counter of list) {
    if (counter.reset !== each) continue;
    if (scene !== undefined && !shownOn(counter, scene)) continue;
    const before = counter.value;
    const now = resetValue(counter);
    if (now === before) continue;
    counter.value = now;
    changes.push({ counter, before, now });
  }
  if (!changes.length) return 0;
  await saveCounters(list);
  for (const change of changes) await onTableCounterChanged({ depth: 0, ...change });
  return changes.length;
}

/* ---------- The bar ---------- */

/** The counters this user sees on the viewed scene (those seen by the Referee only, for the Referee). */
function visibleCounters() {
  const scene = canvas?.scene ?? null;
  return tableCounters().filter(counter => shownOn(counter, scene) && (game.user.isGM || counter.visible !== 'gm'));
}

/** "Everywhere" or the names of the scenes it is shown on. */
function whereShown(counter) {
  if (!counter.scenes.length) return $l10n('SDM.TableCounterEverywhere');
  return counter.scenes.map(id => game.scenes.get(id)?.name ?? '?').join(', ');
}

function counterChip(counter) {
  const gm = game.user.isGM;
  const label = counter.name || counter.key;
  const max = counter.max !== null ? `<span class="sdm-table-counter-max">/${counter.max}</span>` : '';
  const icons = [
    counter.scenes.length ? '<i class="fa-solid fa-map" inert></i>' : '',
    counter.visible === 'gm' ? '<i class="fa-solid fa-eye-slash" inert></i>' : ''
  ].join('');
  const tooltip = gm
    ? [`@world.${counter.key}`, whereShown(counter), $l10n('SDM.TableCounterClickHint')].join(' — ')
    : label;
  const style = counter.color ? ` style="--sdm-counter-color: ${counter.color}"` : '';
  return `<div class="sdm-table-counter${gm ? ' editable' : ''}" data-key="${esc(counter.key)}"${style} data-tooltip="${esc(tooltip)}">
    <span class="sdm-table-counter-name">${icons}${esc(label)}</span>
    <span class="sdm-table-counter-value">${counter.value}${max}</span>
  </div>`;
}

/** Draw (or remove) the bar. */
export function renderCounterBar() {
  if (!document.body) return;
  let bar = document.getElementById(BAR_ID);
  const counters = visibleCounters();
  if (!counters.length) {
    bar?.remove();
    return;
  }
  if (!bar) {
    bar = document.createElement('div');
    bar.id = BAR_ID;
    document.body.appendChild(bar);
    placeBar(bar);
    bindBar(bar);
  }
  const gm = game.user.isGM;
  bar.innerHTML = `<div class="sdm-table-counters-handle" data-tooltip="${esc($l10n('SDM.TableCountersDrag'))}"><i class="fa-solid fa-grip-vertical" inert></i></div>
    ${counters.map(counterChip).join('')}
    ${gm ? `<button type="button" class="sdm-table-counters-config" data-tooltip="${esc($l10n('SDM.TableCountersTitle'))}"><i class="fa-solid fa-gear" inert></i></button>` : ''}`;
}

function placeBar(bar) {
  const position = game.settings.get('sdm', POSITION_SETTING) ?? {};
  if (position.top) bar.style.top = position.top;
  if (position.left) {
    bar.style.left = position.left;
    bar.style.transform = 'none';
  }
}

function bindBar(bar) {
  // A click raises a counter, a right-click lowers it, Shift+click asks for a value, Shift+right-click resets it (Referee)
  bar.addEventListener('click', event => {
    if (event.target.closest('.sdm-table-counters-config')) {
      import('../app/table-counters-config.mjs').then(({ default: App }) => App.open());
      return;
    }
    const chip = event.target.closest('.sdm-table-counter.editable');
    if (!chip) return;
    if (event.shiftKey) promptCounterValue(chip.dataset.key);
    else stepTableCounter(chip.dataset.key, 1);
  });
  bar.addEventListener('contextmenu', event => {
    const chip = event.target.closest('.sdm-table-counter.editable');
    if (!chip) return;
    event.preventDefault();
    // Shift+right-click: back to its start value
    if (event.shiftKey) {
      const counter = tableCounters().find(c => c.key === chip.dataset.key);
      if (counter) setTableCounter(counter.key, resetValue(counter));
    } else stepTableCounter(chip.dataset.key, -1);
  });
  dragBy(bar, () => bar.querySelector('.sdm-table-counters-handle'));
}

async function promptCounterValue(key) {
  const counter = tableCounters().find(c => c.key === key);
  if (!counter) return;
  const value = await foundry.applications.api.DialogV2.prompt({
    window: { title: counter.name || counter.key },
    content: `<input type="number" name="value" value="${counter.value}" autofocus>`,
    ok: { callback: (event, button) => button.form.elements.value.valueAsNumber },
    rejectClose: false
  });
  if (Number.isFinite(value)) await setTableCounter(key, value);
}

/** Drag the bar by its handle; the spot is kept for this user. */
function dragBy(bar, handle) {
  bar.addEventListener('pointerdown', event => {
    if (event.button !== 0 || !handle()?.contains(event.target)) return;
    event.preventDefault();
    const rect = bar.getBoundingClientRect();
    const offsetX = event.clientX - rect.left;
    const offsetY = event.clientY - rect.top;
    const move = e => {
      bar.style.transform = 'none';
      bar.style.left = `${Math.max(0, Math.min(window.innerWidth - rect.width, e.clientX - offsetX))}px`;
      bar.style.top = `${Math.max(0, Math.min(window.innerHeight - rect.height, e.clientY - offsetY))}px`;
    };
    const up = () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      game.settings.set('sdm', POSITION_SETTING, { top: bar.style.top, left: bar.style.left });
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
  });
}

/* ---------- Hooks ---------- */

function isActiveGM() {
  return game.user === game.users.activeGM;
}

export function setupTableCounters() {
  Hooks.once('ready', () => renderCounterBar());
  Hooks.on('canvasReady', () => renderCounterBar());
  // Counters that reset each combat: when an encounter is created (those shown on its scene)
  Hooks.on('createCombat', async combat => {
    if (!isActiveGM()) return;
    const count = await resetTableCounters('combat', { scene: combat.scene ?? null });
    if (count) ui.notifications.info($fmt('SDM.TableCountersReset', { count }));
  });
}
