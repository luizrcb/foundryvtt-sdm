/**
 * Hold a key (M by default) to measure from the selected token (or the main character's token) to
 * each targeted token: a straight line from center to center, with the distance the ruler gives for
 * those two points (the grid's own diagonal rule). No targets, no lines. The key is a client
 * setting ("Measure to targets (hold)"), stored in Configure Controls like the other hold keys.
 */
import { registerKeybindingSetting } from './keybindingSettings.mjs';
import { bondPartner } from './bonds.mjs';

let layer = null; // PIXI.Container on canvas.interface
let active = false; // the key is held

/**
 * The token measured from: the selected one, else the main character's on this scene, else the
 * token of the one paired with it (a weapon and its bearer: the bearer measures when the weapon
 * itself is not on the scene).
 */
function sourceToken() {
  const controlled = canvas.tokens?.controlled ?? [];
  if (controlled.length) return controlled[0];
  const character = game.user?.character;
  if (!character) return null;
  const onScene = actor =>
    actor?.getActiveTokens?.()?.find(token => token.document?.parent === canvas.scene) ?? null;
  return onScene(character) ?? onScene(bondPartner(character));
}

function targetTokens(source) {
  return [...(game.user?.targets ?? [])].filter(
    target => target && target !== source && target.document?.parent === canvas.scene
  );
}

function clearLines() {
  if (!layer) return;
  for (const child of [...layer.children]) child.destroy?.({ texture: true, baseTexture: true });
  layer.destroy?.();
  layer = null;
}

/** The distance the ruler shows between the two token centers (per square, with the grid's diagonal rule). */
function distanceUnits(a, b) {
  const grid = canvas.grid;
  if (grid?.measurePath) return grid.measurePath([a, b])?.distance ?? 0;
  // No grid API at all: a straight line in the scene's units
  const sizeX = Number(grid?.sizeX) || Number(grid?.size) || 1;
  const sizeY = Number(grid?.sizeY) || Number(grid?.size) || 1;
  return Math.hypot((b.x - a.x) / sizeX, (b.y - a.y) / sizeY) * (Number(grid?.distance) || 0);
}

/** The number and unit as the ruler writes them (0.01, in the user's language). */
function distanceLabel(units) {
  const rounded = units.toNearest?.(0.01) ?? Math.round(units * 100) / 100;
  const shown = Number(rounded).toLocaleString(game.i18n.lang);
  const label = canvas.scene?.grid?.units ?? '';
  return `${shown}${label ? ` ${label}` : ''}`;
}

function textStyle() {
  const style = CONFIG.canvasTextStyle.clone();
  style.fontSize = Math.round(30 * (canvas.dimensions?.uiScale ?? 1));
  style.strokeThickness = 4;
  return style;
}

function drawLines() {
  clearLines();
  if (!active || !canvas?.ready || !canvas.controls) return false;
  const source = sourceToken();
  if (!source) return false;
  const targets = targetTokens(source);
  if (!targets.length) return false;

  // The controls layer (top of the interface group): over the grid, tokens, lighting and drawings
  layer = new PIXI.Container();
  layer.eventMode = 'none';
  canvas.controls.addChild(layer);
  const graphics = new PIXI.Graphics();
  layer.addChild(graphics);
  const color = game.user?.color?.rgb ?? 0xffffff;
  const width = Math.max(1, 2 * (canvas.dimensions?.uiScale ?? 1));
  const offset = 16 * (canvas.dimensions?.uiScale ?? 1);
  for (const target of targets) {
    const from = source.center;
    const to = target.center;
    if (!from || !to) continue;
    // A black rim under the line, so it reads over any background
    graphics.lineStyle(width + 2, 0x000000, 0.8).moveTo(from.x, from.y).lineTo(to.x, to.y);
    graphics.lineStyle(width, color, 0.9).moveTo(from.x, from.y).lineTo(to.x, to.y);

    const text = new foundry.canvas.containers.PreciseText(distanceLabel(distanceUnits(from, to)), textStyle());
    text.anchor.set(0.5);
    // Beside the middle of the line, on its normal
    const dx = to.x - from.x;
    const dy = to.y - from.y;
    const length = Math.hypot(dx, dy) || 1;
    text.position.set((from.x + to.x) / 2 - (dy / length) * offset, (from.y + to.y) / 2 + (dx / length) * offset);
    layer.addChild(text);
  }
  return true;
}

function showMeasure() {
  active = true;
  return drawLines();
}

function hideMeasure() {
  active = false;
  clearLines();
  return true;
}

export function registerMeasureSettings() {
  registerKeybindingSetting('measureHoldKeyBinding', {
    name: 'SDM.Measure.HoldKey',
    hint: 'SDM.Measure.HoldKeyMenuHint',
    default: 'KeyM'
  });
  game.keybindings.register('sdm', 'measureHold', {
    name: 'SDM.Measure.HoldKey',
    hint: 'SDM.Measure.HoldKeyHint',
    editable: [{ key: 'KeyM' }],
    onDown: showMeasure,
    onUp: hideMeasure
  });
}

/** Keep the lines right while held: targets, selection and the tokens' positions. */
export function setupMeasure() {
  Hooks.on('targetToken', () => {
    if (active) drawLines();
  });
  Hooks.on('controlToken', () => {
    if (active) drawLines();
  });
  Hooks.on('updateToken', (doc, changes) => {
    if (active && ['x', 'y', 'width', 'height'].some(key => key in changes)) drawLines();
  });
  Hooks.on('deleteToken', () => {
    if (active) drawLines();
  });
  Hooks.on('canvasReady', () => {
    if (active) drawLines();
  });
  Hooks.on('canvasTearDown', () => {
    active = false;
    clearLines();
  });
}
