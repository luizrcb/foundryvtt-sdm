/**
 * What the senses show on the canvas (canvas/detectionModes.mjs, canvas/visionModes.mjs):
 *
 *  - Foundry marks a token only when basic sight and light don't reach it (a creature in plain sight is
 *    drawn as it is, with no mark). The senses that have a look of their own — the tremor waves, the sonar
 *    rings, the heat glow — are drawn on every creature they find, in plain sight or not. The senses with
 *    no look of their own (the core's see all, sense all, sense invisibility) keep the core's rule.
 *  - A look shows what its sense finds, not what the eyes would: heat vision doesn't draw a body with no
 *    heat (a construct, a golem…), and the tremor look doesn't draw one that feel tremors doesn't find
 *    (flying, hovering, paralyzed, petrified). The token you look through and the ones you control stay.
 *  - One mark per token, picked by how specific the sense is — the rarer it fires, the more it says:
 *    blood (a wound), heat (a temperature), tremors (on the ground), echolocation (anything heard),
 *    blindsight (anything, sightless).
 *  - Tremorsense goes through the ground: while that look is on, the area it draws ignores walls and doors,
 *    while the line of sight (what is detected) and the light perception keep them.
 *  - A tile can say which senses find it (its Sentidos tab): it is drawn only for the clients whose tokens
 *    find it with one of them, and hidden for the rest. The GM always sees it (to edit the map).
 */
import { TILE_SENSES, temperatureOf } from './detectionModes.mjs';
import { thermalColorOf } from './visionModes.mjs';

// The mark's precedence (see the header): the narrowest sense first
const SENSES = ['bloodSense', 'thermalVision', 'feelTremor', 'echolocation', 'blindsight'];

export class SdmCanvasVisibility extends foundry.canvas.groups.CanvasVisibility {
  /** @override */
  testVisibility(points, options = {}) {
    const visible = super.testVisibility(points, options);
    const object = options.object;
    if (!visible || !(object instanceof foundry.canvas.placeables.Token)) return visible;
    // The mark is ours to pick for every token drawn (the core takes the first mode in the token's own
    // order, which says nothing); a filter of a mode we don't know stays as it was
    const core = object.detectionFilter ?? null;
    object.detectionFilter = null;
    const config = this._createVisibilityTestConfig(points, options);
    const modes = CONFIG.Canvas.detectionModes;
    for (const id of SENSES) {
      const dm = modes?.[id];
      if (!dm) continue;
      for (const source of canvas.effects.visionSources) {
        if (!source.active) continue;
        const mode = source.object.document.detectionModes?.[id];
        if (!mode?.enabled) continue;
        if (dm.testVisibility(source, mode, config) !== true) continue;
        object.detectionFilter = dm.constructor.getDetectionFilter();
        return visible;
      }
    }
    object.detectionFilter = core;
    return visible;
  }
}

/** Is this client looking through the heat vision mode (canvas/visionModes.mjs) or the core's tremorsense? */
const heatVision = () => canvas?.visibility?.visionModeData?.source?.visionMode?.id === 'thermalVision';
const tremorVision = () => canvas?.visibility?.visionModeData?.source?.visionMode?.id === 'tremorsense';

/** A body with no heat, in that look: nothing to draw. */
const noHeatInView = token => heatVision() && temperatureOf(token.actor) === 'neutral';

/**
 * Whether the sense finds this token, the same test the canvas does for its mark: true, false, or null
 * when the look's token has no such sense (nothing to hide by).
 */
function foundBy(token, id) {
  const source = canvas?.visibility?.visionModeData?.source;
  const mode = source?.object?.document?.detectionModes?.[id];
  const detection = CONFIG.Canvas?.detectionModes?.[id];
  if (!source?.active || !mode?.enabled || !detection) return null;
  const config = canvas.visibility._createVisibilityTestConfig(token.document.getVisibilityTestPoints(), { tolerance: 0, object: token });
  return detection.testVisibility(source, mode, config) === true;
}

/** A flying, hovering, paralyzed or petrified creature isn't shaking the ground for the tremor look: nothing to draw. */
const offGroundInTremor = token => tremorVision() && foundBy(token, 'feelTremor') === false;

/** The senses a tile declares for itself (the tile config's Sentidos tab, canvas/detectionModes). */
const tileSensesOf = doc => TILE_SENSES.filter(id => doc?.getFlag?.('sdm', `senses.${id}`));

/** The points a tile is found by: its center and four corners, turned as it is drawn. */
function tilePoints(tile) {
  const { x, y, width, height, anchorX = 0.5, anchorY = 0.5, rotation = 0 } = tile.document.shape;
  const rad = Math.toRadians(rotation);
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);
  const left = -anchorX * width;
  const right = (1 - anchorX) * width;
  const top = -anchorY * height;
  const bottom = (1 - anchorY) * height;
  const elevation = tile.document.elevation;
  return [
    [0, 0],
    [left, top],
    [right, top],
    [right, bottom],
    [left, bottom]
  ].map(([lx, ly]) => ({ x: x + lx * cos - ly * sin, y: y + lx * sin + ly * cos, elevation }));
}

/**
 * Whether one of this client's tokens finds the tile with one of the senses it declares: it shows only to
 * them. No senses, no gate; and with no token vision on the scene there is no sense to gate it by.
 */
function tileFound(tile) {
  const senses = tileSensesOf(tile.document);
  if (!senses.length || !canvas.visibility?.tokenVision) return true;
  const config = canvas.visibility._createVisibilityTestConfig(tilePoints(tile), { tolerance: 0, object: tile });
  for (const source of canvas.effects.visionSources) {
    if (!source.active) continue;
    const modes = source.object?.document?.detectionModes ?? {};
    for (const id of senses) {
      const mode = modes[id];
      const detection = CONFIG.Canvas.detectionModes?.[id];
      if (mode?.enabled && detection?.testVisibility(source, mode, config) === true) return true;
    }
  }
  return false;
}

/** Init: the canvas visibility and the token class (the canvas builds its groups from CONFIG.Canvas). */
export function setupVisibility() {
  const visibility = CONFIG.Canvas?.groups?.visibility;
  if (visibility) visibility.groupClass = SdmCanvasVisibility;
  // The other token classes are under this one: it is registered last (documents/token.mjs, canvas/token-life-bar.mjs)
  const BaseToken = CONFIG.Token.objectClass;
  CONFIG.Token.objectClass = class SdmVisionToken extends BaseToken {
    /** @override */
    get isVisible() {
      if (!super.isVisible) return false;
      if (this.controlled || this.isPreview || this.vision?.active) return true;
      return !noHeatInView(this) && !offGroundInTremor(this);
    }
  };

  // A tile with senses of its own (the tile config's Sentidos tab): found by them only, for this client
  const BaseTile = CONFIG.Tile.objectClass;
  CONFIG.Tile.objectClass = class SdmSensedTile extends BaseTile {
    /** @override */
    get isVisible() {
      return super.isVisible && (game.user.isGM || tileFound(this));
    }
  };
  Hooks.on('sightRefresh', () => {
    for (const tile of canvas.tiles?.placeables ?? []) {
      if (tileSensesOf(tile.document).length) tile.renderFlags.set({ refreshVisibility: true });
    }
  });

  // The tremor look goes through the ground: the area it draws ignores walls and doors, but the line of
  // sight (detection) and the light perception are built as for any other mode and keep them
  const BaseSource = CONFIG.Canvas.visionSourceClass;
  CONFIG.Canvas.visionSourceClass = class SdmVisionSource extends BaseSource {
    /** @override The scene may give the heat look a tone of its own (Scene config, Vision tab). */
    _updateVisionMode() {
      super._updateVisionMode();
      if (this.visionMode?.id !== 'thermalVision') return;
      const color = thermalColorOf(canvas?.scene);
      if (color) this.visionModeOverrides.colorRGB = Color.from(color).rgb;
    }

    /** @override */
    _createShapes() {
      super._createShapes();
      if (this.data.visionMode !== 'tremorsense') return;
      const config = this._getPolygonConfiguration();
      const area = this._getPolygonBackend().create(this.origin, { ...config, edgeTypes: { ...config.edgeTypes, wall: false } });
      const radius = this.radius || this.data.externalRadius;
      this.shape = radius < area.config.radius ? area.applyConstraint(new PIXI.Circle(this.data.x, this.data.y, radius)) : area;
    }
  };
}
