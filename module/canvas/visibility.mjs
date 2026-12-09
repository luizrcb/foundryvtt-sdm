/**
 * What the senses show on the canvas (canvas/detectionModes.mjs, canvas/visionModes.mjs):
 *
 *  - Foundry marks a token only when basic sight and light don't reach it (a creature in plain sight is
 *    drawn as it is, with no mark). The senses that have a look of their own — the tremor waves, the sonar
 *    rings, the heat glow — are drawn on every creature they find, in plain sight or not. The senses with
 *    no look of their own (the core's see all, sense all, sense invisibility) keep the core's rule.
 *  - A look shows what its sense finds, not what the eyes would: heat vision doesn't draw a body with no
 *    heat (a construct, a golem…), electromagnetic vision doesn't draw one with no signal (flesh, a
 *    machine that is off), and the tremor look doesn't draw one that feel tremors doesn't find
 *    (flying, hovering, paralyzed, petrified). The token you look through and the ones you control stay.
 *  - One mark per token, picked by how specific the sense is — the rarer it fires, the more it says:
 *    blood (a wound), heat (a temperature), a current (a machine), tremors (on the ground), echolocation
 *    (anything heard), blindsight (anything, sightless), the invisible (a sight that sees it).
 *  - Tremorsense goes through the ground: while that look is on, the area it draws ignores walls and doors,
 *    while the line of sight (what is detected) and the light perception keep them.
 *  - A tile can say which senses find it (its Sentidos tab): it is drawn only for the clients whose tokens
 *    find it with one of them, and hidden for the rest, with the same mark the tokens get (the sense's
 *    outline or glow). The GM, with no token selected, sees every tile (to edit the map) with the mark of
 *    the first sense it declares; with a token selected, sees with that token.
 *  - A normal door can say which senses find it too (its own Sentidos, module/sheets/wall-senses.mjs): the
 *    control is drawn only for the clients whose tokens find it with one of them, and the wall still
 *    blocks for everyone (Foundry has no wall that depends on who looks). A secret door stays the core's.
 *  - A drawing can say which senses find it (its own Sentidos tab) and an aura's area too (the aura's
 *    Sentidos, helpers/auras.mjs): both are drawn only for the clients whose tokens find them with one of
 *    the senses. The aura itself keeps applying to everyone inside; the aura's light is not gated.
 *  - A target this client stops seeing is dropped from its targets, so a hidden body can't be kept
 *    targeted from memory. Another of the client's own tokens that sees it keeps it, and the Referee
 *    keeps every target (the map is theirs to read).
 */
import { TILE_SENSES, emSignatureOf, temperatureOf } from './detectionModes.mjs';
import { thermalColorOf } from './visionModes.mjs';

// The mark's precedence (see the header): the narrowest sense first
const SENSES = ['bloodSense', 'thermalVision', 'emVision', 'feelTremor', 'echolocation', 'blindsight', 'seeInvisibility'];

// The colour a sense marks what it finds with (the tiles' filters, here the drawings' cue)
const SENSE_MARK_COLORS = {
  bloodSense: '#990000',
  thermalVision: '#ff8c00',
  emVision: '#38ffc7',
  feelTremor: '#cc1acc',
  echolocation: '#59d9ff',
  blindsight: '#ffffff',
  seeInvisibility: '#009952'
};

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

/** Is this client looking through the heat vision mode (canvas/visionModes.mjs), the EM one or the core's tremorsense? */
const heatVision = () => canvas?.visibility?.visionModeData?.source?.visionMode?.id === 'thermalVision';
const emVision = () => canvas?.visibility?.visionModeData?.source?.visionMode?.id === 'emVision';
const tremorVision = () => canvas?.visibility?.visionModeData?.source?.visionMode?.id === 'tremorsense';

/** A body with no heat, in that look: nothing to draw. */
const noHeatInView = token => heatVision() && temperatureOf(token.actor) === 'neutral';

/** A body with no current, in the EM look: nothing to draw. */
const noSignalInView = token => emVision() && emSignatureOf(token.actor) === 'none';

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
 * Whether one of the sources' tokens finds the tile with one of the senses it declares, and the mark that
 * sense gives it (the same filter the tokens get). No senses, no gate; and with no token vision on the
 * scene there is no sense to gate it by.
 */
function tileFound(tile, sources) {
  const senses = tileSensesOf(tile.document);
  if (!senses.length || !canvas.visibility?.tokenVision) return { visible: true, filter: null };
  const config = canvas.visibility._createVisibilityTestConfig(tilePoints(tile), { tolerance: 0, object: tile });
  // The mark's precedence, the tokens' (the rarer sense first): one mark per tile
  for (const id of SENSES) {
    if (!senses.includes(id)) continue;
    const detection = CONFIG.Canvas.detectionModes?.[id];
    if (!detection) continue;
    for (const source of sources) {
      if (!source.active) continue;
      const mode = source.object?.document?.detectionModes?.[id];
      if (!mode?.enabled) continue;
      if (detection.testVisibility(source, mode, config) !== true) continue;
      return { visible: true, filter: detection.constructor.getDetectionFilter() ?? null };
    }
  }
  return { visible: false, filter: null };
}

/**
 * The vision sources this client sees through: a player's tokens', and the GM's selected token's (the way
 * the GM reads the map through it). Null for the GM with no token selected, who then sees every tile.
 */
function viewerSources() {
  if (!game.user.isGM) return canvas.effects.visionSources;
  const controlled = canvas.tokens?.controlled ?? [];
  if (!controlled.length) return null;
  return controlled.map(token => token.vision).filter(source => source?.active);
}

/** The mark a tile shows whoever finds it, and the GM's preview: the first sense it declares. */
function tileMark(doc) {
  for (const id of SENSES) {
    if (!doc?.getFlag?.('sdm', `senses.${id}`)) continue;
    const detection = CONFIG.Canvas.detectionModes?.[id];
    if (!detection) continue;
    return detection.constructor.filterOf?.() ?? detection.constructor.getDetectionFilter() ?? null;
  }
  return null;
}

/** Remove a tile's mark from the effects group (it isn't one of the tile's children). */
function clearMark(tile) {
  const mark = tile.detectionFilterMesh;
  tile.detectionFilterMesh = null;
  if (mark && !mark.destroyed) mark.destroy();
}

/** The senses an object declares for itself (its Sentidos: a tile, a door, a drawing, an aura region). */
const objectSensesOf = doc => TILE_SENSES.filter(id => doc?.getFlag?.('sdm', `senses.${id}`));

/**
 * The points an object is found by: a door beside its middle (the wall itself blocks the middle, as the
 * core tests it); a drawing or a region, its bounds (middle and the four corners).
 */
function objectPoints(object) {
  if (object.wall) {
    const ray = object.wall.toRay();
    const [x, y] = object.wall.midpoint;
    const [dx, dy] = [-ray.dy, ray.dx];
    const t = 3 / (Math.abs(dx) + Math.abs(dy));
    return [
      { x: x + t * dx, y: y + t * dy },
      { x: x - t * dx, y: y - t * dy }
    ];
  }
  let bounds;
  try {
    bounds = object.bounds;
  } catch {
    return [];
  }
  if (!bounds || !Number.isFinite(bounds.x)) return [];
  const elevation = object.document?.elevation ?? 0;
  const inset = 1;
  const centerX = bounds.x + bounds.width / 2;
  const centerY = bounds.y + bounds.height / 2;
  return [
    { x: centerX, y: centerY },
    { x: bounds.x + inset, y: bounds.y + inset },
    { x: bounds.right - inset, y: bounds.y + inset },
    { x: bounds.right - inset, y: bounds.bottom - inset },
    { x: bounds.x + inset, y: bounds.bottom - inset }
  ].map(point => ({ ...point, elevation }));
}

/**
 * The sense (in the mark's precedence) that one of the sources' tokens finds the object with, or '' when
 * none does. No senses, or no token vision on the scene: nothing to find it by.
 */
function foundSense(object, sources) {
  const senses = objectSensesOf(object.document ?? object.wall?.document);
  if (!senses.length || !canvas.visibility?.tokenVision) return '';
  const points = objectPoints(object);
  if (!points.length) return '';
  const config = canvas.visibility._createVisibilityTestConfig(points, { tolerance: 0, object });
  for (const id of SENSES) {
    if (!senses.includes(id)) continue;
    const detection = CONFIG.Canvas.detectionModes?.[id];
    if (!detection) continue;
    for (const source of sources) {
      if (!source?.active) continue;
      const mode = source.object?.document?.detectionModes?.[id];
      if (!mode?.enabled) continue;
      if (detection.testVisibility(source, mode, config) === true) return id;
    }
  }
  return '';
}

/**
 * Whether one of the sources' tokens finds the object with one of the senses it declares, the same test
 * the tiles get. No senses: no gate; no token vision on the scene: no sense to gate it by.
 */
function objectFound(object, sources) {
  const senses = objectSensesOf(object.document ?? object.wall?.document);
  if (!senses.length || !canvas.visibility?.tokenVision) return true;
  return !!foundSense(object, sources);
}

/**
 * The cue that a door is there because of a sense: a ring in the sense's colour around its control (the
 * Referee's preview, with no token selected, wears the first sense it declares). No sense: no ring.
 */
function markDoor(door, sense) {
  const color = sense ? SENSE_MARK_COLORS[sense] ?? '#ffffff' : '';
  if (!sense) {
    if (!door.senseRing) return;
    door.senseRing.clear();
    door.senseRing.visible = false;
    return;
  }
  const s = canvas.dimensions.uiScale;
  const ring = (door.senseRing ??= door.addChild(new PIXI.Graphics()));
  ring.eventMode = 'none';
  ring.clear();
  ring.lineStyle({ color, width: 6 * s, alpha: 0.18, alignment: 0.5 });
  ring.drawCircle(20 * s, 20 * s, 26 * s);
  ring.lineStyle({ color, width: 1.5 * s, alpha: 0.95, alignment: 0.5 });
  ring.drawCircle(20 * s, 20 * s, 26 * s);
  ring.visible = true;
}

/**
 * A normal door that declares senses is drawn only for whoever finds it (its control; the wall still
 * blocks for everyone), with a ring in the sense's colour. A secret door stays the core's; the Referee
 * with no token selected sees every door, and with one sees through it, as with the tiles.
 */
function applyDoorSenses() {
  const doors = canvas.controls?.doors?.children ?? [];
  if (!doors.length) return;
  const sources = viewerSources();
  for (const door of doors) {
    const doc = door.wall?.document;
    if (!doc || doc.door !== CONST.WALL_DOOR_TYPES.DOOR) continue;
    const senses = objectSensesOf(doc);
    if (!senses.length) {
      markDoor(door, '');
      continue;
    }
    const sense = sources ? foundSense(door, sources) : SENSES.find(id => senses.includes(id)) ?? '';
    door.visible = sources ? !!sense : true;
    markDoor(door, sense);
  }
}

/**
 * A target this client no longer sees is dropped: a look that hides it (flesh in the electromagnetic
 * one), a wall, the dark. Another of the client's tokens that sees it keeps it — the test is the same
 * the canvas uses to draw it — and the Referee keeps every target: the map is theirs to read.
 */
function dropUnseenTargets() {
  const targets = game.user?.targets;
  if (!targets?.size || game.user.isGM || !canvas?.ready) return;
  for (const token of [...targets]) {
    if (!token || token.isVisible) continue;
    token.setTarget(false);
  }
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
      return !noHeatInView(this) && !noSignalInView(this) && !offGroundInTremor(this);
    }
  };

  // A tile with senses of its own (the tile config's Sentidos tab): found by them only, for this client,
  // and drawn with the same mark the tokens get
  const BaseTile = CONFIG.Tile.objectClass;
  CONFIG.Tile.objectClass = class SdmSensedTile extends BaseTile {
    /** Whether one of this client's tokens finds the tile (set on refresh). */
    sensed = true;

    /** The mark of the sense that finds it, or null (the modes' own filters, as on the tokens). */
    detectionFilter = null;

    /** @override */
    get isVisible() {
      return super.isVisible && this.sensed;
    }

    /** @override The senses decide both the visibility and the mark, on this client. */
    _refreshVisibility() {
      const sources = viewerSources();
      if (!sources) {
        // The GM, no token selected: every tile, with the mark of the sense it declares (a preview)
        this.sensed = true;
        this.detectionFilter = tileMark(this.document);
      } else {
        const found = tileFound(this, sources);
        this.sensed = found.visible;
        this.detectionFilter = found.filter;
      }
      super._refreshVisibility();
    }

    /** @override */
    async _draw(options) {
      await super._draw(options);
      // The mark is drawn over the tile itself, as the tokens do. It goes in the effects group, which always
      // renders: a tile's own children go with its layer, hidden while another layer is active.
      this.detectionFilterMesh = canvas.effects.addChild(new PIXI.Container());
      this.detectionFilterMesh.eventMode = 'none';
      this.detectionFilterMesh.updateTransform = () => {};
      this.detectionFilterMesh.render = renderer => {
        if (this.detectionFilter) this._renderDetectionFilter(renderer);
      };
    }

    /** @override */
    _clear() {
      clearMark(this);
      super._clear();
    }

    /** @override */
    _destroy(options) {
      clearMark(this);
      super._destroy(options);
    }

    /** Render the tile's mesh again with the sense's filter (canvas/detectionModes), the token's way. */
    _renderDetectionFilter(renderer) {
      if (!this.mesh) return;
      const originalFilters = this.mesh.filters;
      const originalTint = this.mesh.tint;
      const originalAlpha = this.mesh.worldAlpha;
      this.mesh.filters = [this.detectionFilter];
      this.mesh.tint = 0xFFFFFF;
      this.mesh.worldAlpha = 1;
      this.mesh.pluginName = foundry.canvas.rendering.shaders.BaseSamplerShader.classPluginName;
      this.mesh.render(renderer);
      this.mesh.filters = originalFilters;
      this.mesh.tint = originalTint;
      this.mesh.worldAlpha = originalAlpha;
      this.mesh.pluginName = null;
    }
  };
  // A tile's senses are asked again when the vision changes or the GM selects another token
  const refreshSensedTiles = () => {
    for (const tile of canvas.tiles?.placeables ?? []) {
      if (tileSensesOf(tile.document).length) tile.renderFlags.set({ refreshVisibility: true });
    }
  };
  Hooks.on('sightRefresh', refreshSensedTiles);
  Hooks.on('controlToken', refreshSensedTiles);

  // A drawing with senses of its own (its Sentidos tab): drawn only for whoever finds it with one of
  // them, with a mark in that sense's colour over its bounds (the cue that it is there because of a
  // sense). As with the tiles: the Referee with no token selected sees every one, and with a token sees
  // through it
  const BaseDrawing = CONFIG.Drawing.objectClass;
  CONFIG.Drawing.objectClass = class SdmSensedDrawing extends BaseDrawing {
    /** The sense mark over the drawing's bounds (in the effects group), or null. */
    senseMark = null;

    /** @override */
    get isVisible() {
      if (!super.isVisible) return false;
      if (this.isPreview || this.controlled) return true;
      const sources = viewerSources();
      return !sources || objectFound(this, sources);
    }

    /** The sense this client finds the drawing with; the Referee's preview (no token) shows its first. */
    #markSense() {
      const senses = objectSensesOf(this.document);
      if (!senses.length) return '';
      const sources = viewerSources();
      if (!sources) return SENSES.find(id => senses.includes(id)) ?? '';
      return foundSense(this, sources);
    }

    /** The cue: a soft box in the sense's colour over the drawing's bounds, or nothing. */
    #refreshMark() {
      const sense = this.isVisible ? this.#markSense() : '';
      if (!sense) {
        this.#clearMark();
        return;
      }
      const { x, y, rotation } = this.document;
      const { width, height } = this.document.shape;
      if (!(width > 0 && height > 0)) {
        this.#clearMark();
        return;
      }
      const color = SENSE_MARK_COLORS[sense] ?? '#ffffff';
      const mark = (this.senseMark ??= new PIXI.Graphics());
      if (!mark.parent) canvas.effects.addChild(mark);
      mark.position.set(x + width / 2, y + height / 2);
      mark.pivot.set(width / 2, height / 2);
      mark.angle = rotation ?? 0;
      const radius = Math.min(8, width / 4, height / 4);
      mark.clear();
      mark.beginFill(color, 0.1);
      mark.drawRoundedRect(0, 0, width, height, radius);
      mark.endFill();
      // A soft halo, then the crisp contour
      mark.lineStyle({ color, width: 6, alpha: 0.18, alignment: 0.5 });
      mark.drawRoundedRect(0, 0, width, height, radius);
      mark.lineStyle({ color, width: 1.5, alpha: 0.9, alignment: 0.5 });
      mark.drawRoundedRect(0, 0, width, height, radius);
    }

    #clearMark() {
      const mark = this.senseMark;
      if (!mark) return;
      mark.parent?.removeChild(mark);
      mark.destroy();
      this.senseMark = null;
    }

    /** @override */
    _refreshVisibility() {
      super._refreshVisibility();
      this.#refreshMark();
    }

    /** @override */
    _refreshPosition() {
      super._refreshPosition();
      this.#refreshMark();
    }

    /** @override */
    _refreshRotation() {
      super._refreshRotation();
      this.#refreshMark();
    }

    /** @override */
    _refreshShape() {
      super._refreshShape();
      this.#refreshMark();
    }

    /** @override */
    _clear() {
      this.#clearMark();
      super._clear();
    }

    /** @override */
    _destroy(options) {
      this.#clearMark();
      super._destroy(options);
    }
  };

  // An aura's region with senses of its own (helpers/auras.mjs): its area is drawn only for whoever
  // finds it; the aura itself keeps applying to everyone inside. The Referee follows the tiles' rule.
  const BaseRegion = CONFIG.Region.objectClass;
  CONFIG.Region.objectClass = class SdmSensedRegion extends BaseRegion {
    /** @override */
    get isVisible() {
      if (!super.isVisible) return false;
      if (this.isPreview || this.controlled) return true;
      const sources = viewerSources();
      return !sources || objectFound(this, sources);
    }
  };

  // The gated drawings and aura regions are asked again when the vision changes or the GM picks a token
  const refreshSensedObjects = () => {
    for (const drawing of canvas.drawings?.placeables ?? []) {
      if (objectSensesOf(drawing.document).length) drawing.renderFlags.set({ refreshVisibility: true });
    }
    for (const region of canvas.regions?.placeables ?? []) {
      if (objectSensesOf(region.document).length) region.renderFlags.set({ refreshVisibility: true });
    }
  };
  Hooks.on('sightRefresh', refreshSensedObjects);
  Hooks.on('controlToken', refreshSensedObjects);

  // A gated object whose Sentidos were just edited asks again at once (a flag update sets no render flag)
  Hooks.on('updateTile', (doc, changes) => {
    if (!foundry.utils.hasProperty(changes ?? {}, 'flags.sdm')) return;
    canvas.tiles?.get(doc.id)?.renderFlags.set({ refreshVisibility: true });
  });
  Hooks.on('updateDrawing', (doc, changes) => {
    if (!foundry.utils.hasProperty(changes ?? {}, 'flags.sdm')) return;
    canvas.drawings?.get(doc.id)?.renderFlags.set({ refreshVisibility: true });
  });
  Hooks.on('updateWall', (doc, changes) => {
    if (!foundry.utils.hasProperty(changes ?? {}, 'flags.sdm')) return;
    applyDoorSenses();
  });

  // A door's control follows the senses it declares, after the core has shown or hidden it
  Hooks.on('sightRefresh', applyDoorSenses);
  // A target that stops being seen goes (the Referee keeps theirs)
  Hooks.on('sightRefresh', dropUnseenTargets);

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
