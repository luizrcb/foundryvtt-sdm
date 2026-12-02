/**
 * Table counters: changing them (the Referee), resetting them (each session, each combat) and the
 * bar that shows them to everyone. Storage and @world / @scene references: tableCounterStore.mjs.
 */
import {
  COUNTERS_SETTING,
  CounterScope,
  POSITION_SETTING,
  SCENE_FLAG,
  TRIGGERS_SETTING,
  clampCounter,
  countersOf,
  defaultScene,
  resetValue,
  saveCounters,
  sceneCounters,
  worldCounters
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
export async function setTableCounter(scope, keyOrId, value, { scene = defaultScene(), depth = 0 } = {}) {
  if (!game.user.isGM) {
    ui.notifications.warn($l10n('SDM.TableCounterGmOnly'));
    return null;
  }
  const list = countersOf(scope, scene);
  const counter = list.find(c => c.key === keyOrId || c.id === keyOrId);
  if (!counter) return null;
  const before = counter.value;
  const now = clampCounter(counter, value);
  if (now === before) return null;
  counter.value = now;
  await saveCounters(scope, list, scene);
  await onTableCounterChanged({ scope, counter, before, now, scene, depth });
  return now;
}

export async function stepTableCounter(scope, keyOrId, delta = 1, options = {}) {
  const scene = options.scene ?? defaultScene();
  const counter = countersOf(scope, scene).find(c => c.key === keyOrId || c.id === keyOrId);
  if (!counter) return null;
  return setTableCounter(scope, keyOrId, counter.value + (Math.trunc(Number(delta)) || 0), { ...options, scene });
}

/** Counters that reset each session or each combat go back to their start value (Referee). */
export async function resetTableCounters(each, { scenes = null } = {}) {
  if (!game.user.isGM) return 0;
  let count = 0;
  const resetList = async (scope, list, scene = null) => {
    const changes = [];
    for (const counter of list) {
      if (counter.reset !== each) continue;
      const before = counter.value;
      const now = resetValue(counter);
      if (now === before) continue;
      counter.value = now;
      changes.push({ counter, before, now });
    }
    if (!changes.length) return;
    await saveCounters(scope, list, scene);
    count += changes.length;
    for (const change of changes) await onTableCounterChanged({ scope, scene, depth: 0, ...change });
  };
  await resetList(CounterScope.WORLD, worldCounters());
  for (const scene of scenes ?? game.scenes) await resetList(CounterScope.SCENE, sceneCounters(scene), scene);
  return count;
}

/* ---------- The bar ---------- */

/** The counters this user sees now: the world's, then the viewed scene's (hidden ones for the Referee only). */
function visibleCounters() {
  const scene = canvas?.scene ?? null;
  const visible = counter => game.user.isGM || counter.visible !== 'gm';
  return [
    ...worldCounters().filter(visible).map(counter => ({ ...counter, scope: CounterScope.WORLD })),
    ...(scene ? sceneCounters(scene).filter(visible).map(counter => ({ ...counter, scope: CounterScope.SCENE })) : [])
  ];
}

function counterChip(counter) {
  const gm = game.user.isGM;
  const label = counter.name || counter.key;
  const max = counter.max !== null ? `<span class="sdm-table-counter-max">/${counter.max}</span>` : '';
  const icons = [
    counter.scope === CounterScope.SCENE ? '<i class="fa-solid fa-map" inert></i>' : '',
    counter.visible === 'gm' ? '<i class="fa-solid fa-eye-slash" inert></i>' : ''
  ].join('');
  const tooltip = [
    `@${counter.scope}.${counter.key}`,
    gm ? $l10n('SDM.TableCounterClickHint') : ''
  ].filter(Boolean).join(' — ');
  const style = counter.color ? ` style="--sdm-counter-color: ${counter.color}"` : '';
  return `<div class="sdm-table-counter${gm ? ' editable' : ''}" data-scope="${counter.scope}" data-key="${esc(counter.key)}"${style} data-tooltip="${esc(tooltip)}">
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
  // A click raises a counter, a right-click lowers it, Shift+click asks for a value (Referee)
  bar.addEventListener('click', event => {
    if (event.target.closest('.sdm-table-counters-config')) {
      import('../app/table-counters-config.mjs').then(({ default: App }) => App.open());
      return;
    }
    const chip = event.target.closest('.sdm-table-counter.editable');
    if (!chip) return;
    if (event.shiftKey) promptCounterValue(chip.dataset.scope, chip.dataset.key);
    else stepTableCounter(chip.dataset.scope, chip.dataset.key, 1, { scene: chipScene(chip) });
  });
  bar.addEventListener('contextmenu', event => {
    const chip = event.target.closest('.sdm-table-counter.editable');
    if (!chip) return;
    event.preventDefault();
    stepTableCounter(chip.dataset.scope, chip.dataset.key, -1, { scene: chipScene(chip) });
  });
  dragBy(bar, () => bar.querySelector('.sdm-table-counters-handle'));
}

function chipScene(chip) {
  return chip.dataset.scope === CounterScope.SCENE ? canvas?.scene ?? null : null;
}

async function promptCounterValue(scope, key) {
  const scene = scope === CounterScope.SCENE ? canvas?.scene ?? null : null;
  const counter = countersOf(scope, scene).find(c => c.key === key);
  if (!counter) return;
  const value = await foundry.applications.api.DialogV2.prompt({
    window: { title: counter.name || counter.key },
    content: `<input type="number" name="value" value="${counter.value}" autofocus>`,
    ok: { callback: (event, button) => button.form.elements.value.valueAsNumber },
    rejectClose: false
  });
  if (Number.isFinite(value)) await setTableCounter(scope, key, value, { scene });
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
  Hooks.on('updateScene', (scene, changes) => {
    if (scene === canvas?.scene && foundry.utils.hasProperty(changes, `flags.sdm.${SCENE_FLAG}`)) renderCounterBar();
  });
  // Counters that reset each combat: when an encounter is created (the world's and its scene's)
  Hooks.on('createCombat', async combat => {
    if (!isActiveGM()) return;
    const count = await resetTableCounters('combat', { scenes: combat.scene ? [combat.scene] : [] });
    if (count) ui.notifications.info($fmt('SDM.TableCountersReset', { count }));
  });
}
