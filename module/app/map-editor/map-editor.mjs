/**
 * The map editor window.
 *
 * The map is a canvas painted by map-render.mjs (the same painter used by the bake); the SVG
 * overlay only carries the editing handles. The editable document lives in
 * flags.sdm.mapEditor on the Level being edited, so scene levels have distinct maps.
 */

import {
  cleanLabel,
  cleanNote,
  cleanTitle,
  clone,
  isBlob,
  isPath,
  LABEL_TYPES,
  mapSizeProblem,
  newElement,
  newId,
  normalizeMap,
  number,
  pruneVersionStates,
  restoreSnapshot,
  snapshot,
  PATH_VARIANTS,
  MARKER_COLORS,
  WATER_COLORS,
  WATER_STYLES
} from './map-data.mjs';
import {
  bounds,
  distance,
  groupBounds,
  groupRotationHandle,
  hitBezier,
  hitTest,
  moveElement,
  nearestAnchor,
  nearestNode,
  nearestSegment,
  pointInBlobShape,
  removeAnchor,
  rotationHandlePos,
  scalePoints,
  simplification,
  softenAnchors,
  splitSegment,
  syncLinked,
  taperWidths
} from './map-geometry.mjs';
import { applyThemeCss, getTheme, isTheme, THEME_OPTIONS } from './map-themes.mjs';
import { COMPASS_DIRECTIONS, compassPlaceholders } from './map-compass.mjs';
import { TOOLS, DEFAULT_TOOL, groupedTools, isDrawingTool, toolFor } from './map-tools.mjs';
import { renderMap, createBakeCanvas, markerStyle } from './map-render.mjs';
import { renderOverlay } from './map-overlay.mjs';
import { bakeMap, applyBakeTarget, mapDirectory, loadVersionState, uploadVersionState } from './map-bake.mjs';
import { createDemoMap } from './map-demo.mjs';

const { ApplicationV2, HandlebarsApplicationMixin } = foundry.applications.api;

const MAX_HISTORY = 60;
const MIN_ZOOM = 0.08;
const MAX_ZOOM = 3;

export class MapEditor extends HandlebarsApplicationMixin(ApplicationV2) {
  static DEFAULT_OPTIONS = {
    id: 'sdm-map-editor',
    tag: 'div',
    classes: ['sdm-map-editor-app'],
    window: {
      title: 'SDM.MapEditor.Title',
      icon: 'fa-solid fa-pen-ruler',
      resizable: true,
      minimizable: true
    },
    position: { width: 1220, height: 820 }
  };

  static PARTS = {
    main: { template: 'systems/sdm/templates/app/map-editor.hbs' }
  };

  constructor(options = {}) {
    super(options);
    this.scene = options.scene ?? canvas?.scene ?? null;
    this.level =
      options.level ??
      (canvas?.scene?.id === this.scene?.id ? canvas.level : null) ??
      this.scene?.initialLevel ??
      null;
    this.doc = null;
    this.tool = toolFor(DEFAULT_TOOL);
    this.selectedIds = new Set();
    this.editBezier = false;
    this.activeHoleId = null;
    this.islandTargetId = null;
    this.blobResize = null;
    this.zoom = 1;
    this.history = [];
    this.future = [];
    this.drawSession = null;
    this.manipulation = null;
    this.marquee = null;
    this.pan = null;
    this.hoverPoint = null;
    this.inspectorBefore = null;
    this.objectListSignature = '';
    this.layerListSignature = '';
    this.objectQuery = '';
    this.layerIsolation = null;
    this.minimapTimer = null;
    this.minimapDrag = false;
    this.saveState = 'saved';
    this.touchPointers = new Map();
    this.pinch = null;
    this.renderFrame = null;
    this.saveTimer = null;
    this.abortController = null;
    this.dirtyImage = false;
    this.busy = false;
    this.revision = 0;
    this.firstRender = true;
  }

  _initializeApplicationOptions(options) {
    const initialized = super._initializeApplicationOptions(options);
    const scene = options.scene ?? canvas?.scene ?? null;
    const level =
      options.level ??
      (canvas?.scene?.id === scene?.id ? canvas.level : null) ??
      scene?.initialLevel ??
      null;
    const titleKey =
      (scene?.levels?.size ?? 0) > 1 && level?.name
        ? 'SDM.MapEditor.TitleSceneLevel'
        : 'SDM.MapEditor.TitleScene';
    initialized.window.title = game.i18n.format(titleKey, {
      scene: scene?.name ?? '',
      level: level?.name ?? ''
    });
    return initialized;
  }

  _prepareContext() {
    return {
      sceneName: this.scene?.name ?? '',
      levelName: this.level?.name ?? '',
      pointerTool: toolFor(DEFAULT_TOOL),
      toolGroups: groupedTools(),
      themes: THEME_OPTIONS
    };
  }

  async _onRender(context, options) {
    super._onRender?.(context, options);
    if (!game.user.isGM) {
      ui.notifications.warn(game.i18n.localize('SDM.MapEditor.GMOnly'));
      return this.close();
    }
    if (!this.scene) {
      ui.notifications.warn(game.i18n.localize('SDM.MapEditor.NoScene'));
      return this.close();
    }
    if (!this.level) {
      ui.notifications.warn(game.i18n.localize('SDM.MapEditor.NoLevel'));
      return this.close();
    }

    this.root = this.element.querySelector('.sdm-map-editor');
    this.canvas = this.element.querySelector('#sdm-map-canvas');
    this.overlay = this.element.querySelector('#sdm-map-overlay');
    this.paper = this.element.querySelector('#sdm-map-paper');
    this.viewport = this.element.querySelector('#sdm-map-viewport');
    if (!this.root || !this.canvas || !this.overlay || !this.paper || !this.viewport) return;

    if (!this.doc) {
      const levelRaw = this.level.getFlag('sdm', 'mapEditor');
      let raw = levelRaw;
      let migrated = false;
      const sceneRaw = this.scene.getFlag('sdm', 'mapEditor');
      // Older maps lived on the Scene. Move the one map to the initial level the first time it
      // is opened; other levels start with their own blank map.
      if (!raw && sceneRaw && (!this.scene.initialLevel || this.scene.initialLevel.id === this.level.id)) {
        raw = sceneRaw;
        migrated = true;
      }
      this.doc = normalizeMap(raw, this.scene);
      if (this.doc.bake.target?.type === 'background') this.doc.bake.target.levelId = this.level.id;
      if (migrated) {
        this._saveNow().then(saved => {
          if (saved) this.scene.unsetFlag('sdm', 'mapEditor').catch(() => {});
        });
      } else if (!levelRaw || typeof levelRaw !== 'object') {
        // Persist the id and defaults immediately so a bake path has a stable namespace.
        this._saveNow();
      }
    }

    applyThemeCss(this.root, this.doc.theme);
    this._syncFromDoc();
    this._bindEvents();
    this._updateToolUi();
    this._syncInspector();
    this._render();
    this._setSaveState('saved');
    this._syncMinimap();

    if (this.firstRender) {
      this.firstRender = false;
      requestAnimationFrame(() => {
        this._fitWidth();
        this.canvas.focus({ preventScroll: true });
      });
    } else {
      this._applyZoom();
    }
  }

  async close(options = {}) {
    // Escape (Foundry's dismiss key) must never close the editor: only the window's X, or a flow
    // that closes it on purpose, may do that.
    if (options.closeKey) return this;
    this.abortController?.abort();
    this.abortController = null;
    if (this.renderFrame) {
      cancelAnimationFrame(this.renderFrame);
      this.renderFrame = null;
    }
    this._finishInspectorEdit();
    clearTimeout(this.saveTimer);
    this.saveTimer = null;
    await this._saveNow();
    return super.close(options);
  }

  /* -------------------------------------------- */
  /*  Document and persistence                    */
  /* -------------------------------------------- */

  _selected() {
    if (this.selectedIds.size !== 1) return null;
    const [id] = this.selectedIds;
    return this.doc?.elements.find(element => element.id === id) ?? null;
  }

  _activeHole(element = this._selected()) {
    if (!isBlob(element) || !this.activeHoleId) return null;
    return element.holes?.find(hole => hole.id === this.activeHoleId) ?? null;
  }

  _canEditShape(element) {
    return !!element && (element.type === 'path' || element.type === 'blob');
  }

  _selectedElements() {
    return (this.doc?.elements ?? []).filter(element => this.selectedIds.has(element.id));
  }

  _activeLayer() {
    return (
      this.doc?.layers?.find(layer => layer.id === this.doc.activeLayerId) ??
      this.doc?.layers?.[0] ??
      null
    );
  }

  _layerOf(element) {
    return this.doc?.layers?.find(layer => layer.id === element.layerId) ?? null;
  }

  _isElementVisible(element) {
    const layer = this._layerOf(element);
    return !layer || layer.visible !== false;
  }

  _isElementLocked(element) {
    return !!this._layerOf(element)?.locked;
  }

  _selectableElements() {
    return (this.doc?.elements ?? []).filter(
      element =>
        !element.hidden &&
        !element.locked &&
        this._isElementVisible(element) &&
        !this._isElementLocked(element)
    );
  }

  _canDraw() {
    const layer = this._activeLayer();
    return !!layer && layer.visible !== false && !layer.locked;
  }

  _clearSelectedLayer(layerId) {
    for (const element of this.doc.elements) {
      if (element.layerId === layerId) this.selectedIds.delete(element.id);
    }
  }

  _nextUsableLayer() {
    return this.doc.layers.find(layer => layer.visible !== false && !layer.locked) ?? null;
  }

  async _saveNow() {
    if (!this.doc || !this.scene || !this.level || !game.user.isGM) return false;
    if (this.scene.levels && !this.scene.levels.has(this.level.id)) return false;
    this._setSaveState('saving');
    try {
      await this.level.setFlag('sdm', 'mapEditor', this.doc);
      this._setSaveState('saved');
      return true;
    } catch (error) {
      console.error('SDM | Map editor: could not save the level map', error);
      this._setSaveState('failed');
      ui.notifications.error(game.i18n.localize('SDM.MapEditor.SaveFailed'));
      return false;
    }
  }

  _scheduleSave() {
    clearTimeout(this.saveTimer);
    this._setSaveState('dirty');
    this.saveTimer = setTimeout(() => {
      this.saveTimer = null;
      this._saveNow();
    }, 800);
  }

  _exportMapJson() {
    const map = JSON.parse(snapshot(this.doc));
    const payload = {
      format: 'sdm-map',
      formatVersion: 1,
      exportedAt: new Date().toISOString(),
      system: game.system.id,
      systemVersion: game.system.version,
      meta: {
        scene: this.scene?.name ?? '',
        level: this.level?.name ?? ''
      },
      map
    };
    const slug =
      String(this.doc.title || 'map')
        .toLowerCase()
        .normalize('NFKD')
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-+|-+$/g, '')
        .slice(0, 60) || 'map';
    foundry.utils.saveDataToFile(
      JSON.stringify(payload, null, 2),
      'application/json',
      `${slug}.sdm-map.json`
    );
    ui.notifications.info(game.i18n.localize('SDM.MapEditor.ExportDone'));
  }

  async _importMapJson(event) {
    const input = event.target;
    const file = input?.files?.[0] ?? null;
    if (input) input.value = '';
    if (!file) return;
    if (file.size > 16 * 1024 * 1024) {
      ui.notifications.warn(game.i18n.localize('SDM.MapEditor.ImportTooLarge'));
      return;
    }
    let payload = null;
    try {
      payload = JSON.parse(await file.text());
    } catch (error) {
      console.error('SDM | Map editor: could not parse the imported map', error);
      ui.notifications.error(game.i18n.localize('SDM.MapEditor.ImportInvalid'));
      return;
    }
    const raw = payload?.map ?? payload?.doc ?? payload;
    // Ultraviolet Atlas files have no layers; normalizeMap puts their elements on one layer.
    if (
      !raw ||
      typeof raw !== 'object' ||
      Array.isArray(raw) ||
      (raw.layers !== undefined && !Array.isArray(raw.layers)) ||
      !Array.isArray(raw.elements)
    ) {
      ui.notifications.error(game.i18n.localize('SDM.MapEditor.ImportInvalid'));
      return;
    }
    if (raw.elements.length > 5000) {
      ui.notifications.warn(game.i18n.localize('SDM.MapEditor.ImportTooMany'));
      return;
    }
    // Ultraviolet Atlas has one closed shape, its terrain pool: always import it as our terrain pool.
    const elements = Array.isArray(raw.layers)
      ? raw.elements
      : raw.elements.map(element =>
          element?.type === 'blob' ? { ...element, variant: 'pool', color: 'natural', shoreWidth: 0 } : element
        );
    const next = normalizeMap(
      { ...raw, elements, id: newId(), bake: undefined, versionStates: {} },
      this.scene
    );
    return this._replaceDocument(
      next,
      'SDM.MapEditor.ImportConfirmTitle',
      'SDM.MapEditor.ImportConfirm',
      'SDM.MapEditor.ImportDone'
    );
  }

  async _loadDemoMap() {
    const next = createDemoMap(this.scene);
    return this._replaceDocument(
      next,
      'SDM.MapEditor.Demo.Load',
      'SDM.MapEditor.Demo.Confirm',
      'SDM.MapEditor.Demo.Loaded'
    );
  }

  async _replaceDocument(next, titleKey, confirmKey, doneKey) {
    if (!next) return;
    const confirmed = await foundry.applications.api.DialogV2.confirm({
      window: {
        title: game.i18n.localize(titleKey),
        icon: 'fa-solid fa-file-import'
      },
      content: `<p>${game.i18n.format(confirmKey, {
        title: foundry.utils.escapeHTML(next.title),
        count: next.elements.length
      })}</p>`,
      yes: {
        label: game.i18n.localize('SDM.MapEditor.ImportReplace'),
        icon: 'fa-solid fa-file-import'
      },
      no: { label: game.i18n.localize('SDM.MapEditor.Cancel') },
      rejectClose: false
    });
    if (!confirmed) return;
    this._finishInspectorEdit();
    const before = snapshot(this.doc);
    this.doc = next;
    this.selectedIds.clear();
    this.editBezier = false;
    this.activeHoleId = null;
    this.islandTargetId = null;
    this.blobResize = null;
    this.drawSession = null;
    this.manipulation = null;
    this.marquee = null;
    this.inspectorBefore = null;
    this.objectListSignature = '';
    this.layerListSignature = '';
    this._commitBefore(before);
    this._markDirtyImage();
    this.tool = toolFor(DEFAULT_TOOL);
    this._updateToolUi();
    this._syncFromDoc();
    this._syncLayerList();
    this._syncObjectList();
    this._syncInspector();
    this._updateBezierButton();
    this._render();
    this._fitWidth();
    await this._saveNow();
    ui.notifications.info(game.i18n.localize(doneKey));
  }

  _markDirtyImage() {
    this.dirtyImage = true;
    this.revision += 1;
    if (this.doc?.bake) this.doc.bake.dirty = true;
    this._updateImageStatus();
  }

  _commitBefore(before, label = null) {
    if (!before) return;
    this.history.push({ snapshot: before, label: label ?? 'SDM.MapEditor.History.edit' });
    if (this.history.length > MAX_HISTORY) this.history.shift();
    this.future = [];
    this._updateStatus();
  }

  _commitAction(fn, label = null) {
    const before = snapshot(this.doc);
    fn();
    this._commitBefore(before, label);
    this._markDirtyImage();
    this._render();
    this._scheduleSave();
  }

  _undo() {
    this._finishInspectorEdit();
    if (!this.history.length) return;
    const entry = this.history.pop();
    this.future.push({ snapshot: snapshot(this.doc), label: entry.label });
    const state = restoreSnapshot(entry.snapshot);
    Object.assign(this.doc, state);
    this.selectedIds.clear();
    this.editBezier = false;
    this.activeHoleId = null;
    this.drawSession = null;
    this.manipulation = null;
    this.marquee = null;
    this.layerIsolation = null;
    this._markDirtyImage();
    this._syncFromDoc();
    this._syncInspector();
    this._render();
    this._scheduleSave();
    this._updateStatus();
  }

  _redo() {
    this._finishInspectorEdit();
    if (!this.future.length) return;
    const entry = this.future.pop();
    this.history.push({ snapshot: snapshot(this.doc), label: entry.label });
    const state = restoreSnapshot(entry.snapshot);
    Object.assign(this.doc, state);
    this.selectedIds.clear();
    this.editBezier = false;
    this.activeHoleId = null;
    this.drawSession = null;
    this.manipulation = null;
    this.marquee = null;
    this.layerIsolation = null;
    this._markDirtyImage();
    this._syncFromDoc();
    this._syncInspector();
    this._render();
    this._scheduleSave();
    this._updateStatus();
  }

  _bringSelection(direction) {
    const selected = this._selectedElements();
    if (!selected.length) return;
    const ids = new Set(selected.map(element => element.id));
    const chosen = this.doc.elements.filter(element => ids.has(element.id));
    const rest = this.doc.elements.filter(element => !ids.has(element.id));
    const next = direction === 'front' ? [...rest, ...chosen] : [...chosen, ...rest];
    if (next.every((element, index) => element === this.doc.elements[index])) return;
    this._commitAction(() => {
      this.doc.elements = next;
    }, 'SDM.MapEditor.History.reorder');
  }

  _nudgeSelection(dx, dy) {
    const selected = this._selectedElements();
    if (!selected.length) return;
    const before = snapshot(this.doc);
    for (const element of selected) moveElement(element, clone(element), dx, dy);
    syncLinked(this.doc.elements);
    this._commitBefore(before, 'SDM.MapEditor.History.move');
    this._markDirtyImage();
    this._render();
    this._scheduleSave();
  }

  /** Line up the selected elements on one edge or centre of their joint bounds. */
  _alignSelection(mode) {
    const elements = this._selectedElements();
    if (elements.length < 2) return;
    const ctx = this.canvas.getContext('2d');
    const box = groupBounds(elements, ctx);
    const before = snapshot(this.doc);
    for (const element of elements) {
      const b = bounds(element, ctx);
      let dx = 0;
      let dy = 0;
      if (mode === 'left') dx = box.x - b.x;
      else if (mode === 'centerX') dx = box.x + box.w / 2 - (b.x + b.w / 2);
      else if (mode === 'right') dx = box.x + box.w - (b.x + b.w);
      else if (mode === 'top') dy = box.y - b.y;
      else if (mode === 'centerY') dy = box.y + box.h / 2 - (b.y + b.h / 2);
      else if (mode === 'bottom') dy = box.y + box.h - (b.y + b.h);
      if (dx || dy) moveElement(element, clone(element), dx, dy);
    }
    syncLinked(this.doc.elements);
    this._commitBefore(before, 'SDM.MapEditor.History.align');
    this._markDirtyImage();
    this._render();
    this._scheduleSave();
  }

  /** Spread three or more elements evenly between the outermost two (by centre). */
  _distributeSelection(axis) {
    const elements = this._selectedElements();
    if (elements.length < 3) return;
    const ctx = this.canvas.getContext('2d');
    const items = elements.map(element => {
      const b = bounds(element, ctx);
      return { element, x: b.x, y: b.y, cx: b.x + b.w / 2, cy: b.y + b.h / 2 };
    });
    items.sort((a, b) => (axis === 'x' ? a.cx - b.cx : a.cy - b.cy));
    const first = items[0];
    const last = items.at(-1);
    const step = axis === 'x' ? (last.cx - first.cx) / (items.length - 1) : (last.cy - first.cy) / (items.length - 1);
    const before = snapshot(this.doc);
    items.forEach((item, index) => {
      if (index === 0 || index === items.length - 1) return;
      const target = axis === 'x' ? first.cx + step * index : first.cy + step * index;
      const dx = axis === 'x' ? target - item.cx : 0;
      const dy = axis === 'x' ? 0 : target - item.cy;
      if (dx || dy) moveElement(item.element, clone(item.element), dx, dy);
    });
    syncLinked(this.doc.elements);
    this._commitBefore(before, 'SDM.MapEditor.History.distribute');
    this._markDirtyImage();
    this._render();
    this._scheduleSave();
  }

  _removeSelected() {
    this._finishInspectorEdit();
    const selected = this._selected();
    if (this.activeHoleId && isBlob(selected)) {
      const hole = this._activeHole(selected);
      if (hole) {
        this._commitAction(() => {
          selected.holes = (selected.holes ?? []).filter(item => item.id !== hole.id);
          this.activeHoleId = null;
        }, 'SDM.MapEditor.History.delete');
        this._syncInspector();
        this._updateBezierButton();
        ui.notifications.info(game.i18n.localize('SDM.MapEditor.IslandRemoved'));
        return;
      }
    }
    const elements = this._selectedElements();
    if (!elements.length) return;
    const ids = new Set(elements.map(element => element.id));
    const nodes = new Set(elements.filter(element => element.type === 'node').map(element => element.id));
    this._commitAction(() => {
      this.doc.elements = this.doc.elements.filter(element => !ids.has(element.id));
      if (nodes.size) {
        for (const path of this.doc.elements) {
          if (nodes.has(path.startNodeId)) delete path.startNodeId;
          if (nodes.has(path.endNodeId)) delete path.endNodeId;
        }
      }
      this.selectedIds.clear();
      this.editBezier = false;
      this.activeHoleId = null;
    }, 'SDM.MapEditor.History.delete');
    this._syncInspector();
    this._updateBezierButton();
  }

  _duplicateSelected() {
    this._finishInspectorEdit();
    const elements = this._selectedElements();
    if (!elements.length) return;
    this._commitAction(() => {
      const copyIds = [];
      for (const element of elements) {
        const copy = clone(element);
        copy.id = newId();
        if (copy.points) {
          copy.points.forEach(point => {
            point.x += 28;
            point.y += 28;
          });
          if (copy.holes) {
            copy.holes = copy.holes.map(hole => ({
              ...hole,
              id: newId(),
              points: hole.points.map(point => ({
                ...point,
                x: point.x + 28,
                y: point.y + 28
              }))
            }));
          }
          delete copy.startNodeId;
          delete copy.endNodeId;
        } else {
          copy.x += 28;
          copy.y += 28;
        }
        this.doc.elements.push(copy);
        copyIds.push(copy.id);
      }
      this.selectedIds = new Set(copyIds);
      this.editBezier = false;
      this.activeHoleId = null;
    }, 'SDM.MapEditor.History.duplicate');
    this._syncInspector();
    this._updateBezierButton();
  }

  _simplifyPath() {
    const element = this._selected();
    if (!element || element.type !== 'path' || !element.points || element.points.length < 3) return;
    const widths = Array.isArray(element.widths) ? element.widths : null;
    const source = element.points.map((point, index) => ({
      x: point.x,
      y: point.y,
      w: widths ? widths[index] : undefined
    }));
    const kept = simplification(source, Math.max(4, 8 / this.zoom));
    if (kept.length < 2 || kept.length >= element.points.length) return;
    const before = snapshot(this.doc);
    element.points = softenAnchors(kept);
    if (widths) element.widths = kept.map(point => point.w ?? element.width);
    syncLinked(this.doc.elements);
    this._commitBefore(before, 'SDM.MapEditor.History.edit');
    this._markDirtyImage();
    this._render();
    this._scheduleSave();
    ui.notifications.info(game.i18n.localize('SDM.MapEditor.Simplified'));
  }

  async _clearMap() {
    const confirmed = await foundry.applications.api.DialogV2.confirm({
      window: {
        title: game.i18n.localize('SDM.MapEditor.ClearTitle'),
        icon: 'fa-solid fa-trash'
      },
      content: `<p>${game.i18n.localize('SDM.MapEditor.ClearConfirm')}</p>`,
      yes: {
        label: game.i18n.localize('SDM.MapEditor.Clear'),
        icon: 'fa-solid fa-trash'
      },
      no: { label: game.i18n.localize('SDM.MapEditor.Cancel') },
      rejectClose: false
    });
    if (!confirmed) return;
    this._finishInspectorEdit();
    const before = snapshot(this.doc);
    this.doc.elements = [];
    this.selectedIds.clear();
    this.editBezier = false;
    this.activeHoleId = null;
    this.drawSession = null;
    this.manipulation = null;
    this.marquee = null;
    this._commitBefore(before, 'SDM.MapEditor.History.clear');
    this._markDirtyImage();
    this._syncInspector();
    this._updateBezierButton();
    this._render();
    this._scheduleSave();
    ui.notifications.info(game.i18n.localize('SDM.MapEditor.Cleared'));
  }

  /* -------------------------------------------- */
  /*  Canvas and overlay                          */
  /* -------------------------------------------- */

  _syncFromDoc() {
    if (!this.doc || !this.element) return;
    const el = id => this.element.querySelector(`#${id}`);
    const title = el('sdm-map-title');
    if (title) title.value = this.doc.title;
    const width = el('sdm-map-width');
    const height = el('sdm-map-height');
    if (width) width.value = this.doc.width;
    if (height) height.value = this.doc.height;
    const gridSize = el('sdm-map-grid-size');
    if (gridSize) gridSize.value = this.doc.grid.size;
    const gridShow = el('sdm-map-grid-show');
    if (gridShow) gridShow.checked = !!this.doc.grid.show;
    const frame = el('sdm-map-frame');
    if (frame) frame.checked = !!this.doc.frame;
    const topLine = el('sdm-map-top-line');
    if (topLine) topLine.checked = !!this.doc.topLine;
    const snap = el('sdm-map-snap');
    if (snap) snap.checked = this.doc.settings.snapNodes !== false;
    const snapGrid = el('sdm-map-snap-grid');
    if (snapGrid) snapGrid.checked = !!this.doc.settings.snapGrid;
    const snapAnchors = el('sdm-map-snap-anchors');
    if (snapAnchors) snapAnchors.checked = !!this.doc.settings.snapAnchors;
    const clickDraw = el('sdm-map-click-draw');
    if (clickDraw) clickDraw.checked = !!this.doc.settings.clickDraw;
    const autoUpdate = el('sdm-map-auto-update');
    if (autoUpdate) autoUpdate.checked = this.doc.bake.autoUpdate !== false;
    const preset = el('sdm-map-preset');
    if (preset) {
      const value = `${this.doc.width}x${this.doc.height}`;
      const exists = [...preset.options].some(option => option.value === value);
      preset.value = exists ? value : 'custom';
    }
    const resizeScene = el('sdm-map-resize-scene');
    if (resizeScene) {
      resizeScene.disabled =
        this.scene?.width === this.doc.width && this.scene?.height === this.doc.height;
    }
    applyThemeCss(this.root, this.doc.theme);
    this._updateThemeButtons();
    this._syncCanvasSize();
    this._updateStatus();
    this._updateImageStatus();
  }

  _syncCanvasSize() {
    if (!this.doc) return;
    this.overlay?.setAttribute('viewBox', `0 0 ${this.doc.width} ${this.doc.height}`);
    this._applyZoom();
  }

  _applyZoom() {
    if (!this.doc || !this.paper || !this.canvas) return;
    this.zoom = Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, Math.round(this.zoom * 1000) / 1000));
    const width = Math.round(this.doc.width * this.zoom);
    const height = Math.round(this.doc.height * this.zoom);
    this.paper.style.width = `${width}px`;
    this.paper.style.height = `${height}px`;
    this.canvas.style.width = `${width}px`;
    this.canvas.style.height = `${height}px`;
    const zoomStatus = this.element?.querySelector('#sdm-map-zoom-status');
    if (zoomStatus) zoomStatus.textContent = `${Math.round(this.zoom * 100)}%`;
    this._renderOverlay();
    this._syncMinimapWindow();
  }

  _fitWidth() {
    if (!this.doc || !this.viewport) return;
    const width = Math.max(100, this.viewport.clientWidth - 60);
    this.zoom = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, width / this.doc.width));
    this._applyZoom();
    this.viewport.scrollLeft = 0;
  }

  _fitMap() {
    if (!this.doc || !this.viewport) return;
    const width = Math.max(100, this.viewport.clientWidth - 60);
    const height = Math.max(100, this.viewport.clientHeight - 60);
    this.zoom = Math.min(
      MAX_ZOOM,
      Math.max(MIN_ZOOM, Math.min(width / this.doc.width, height / this.doc.height))
    );
    this._applyZoom();
    this._centerOnMapPoint(this.doc.width / 2, this.doc.height / 2);
  }

  /** Zoom and pan so the selected elements (or the whole map) fill the viewport. */
  _frameSelection() {
    if (!this.doc || !this.viewport || !this.canvas) return;
    const elements = this._selectedElements();
    if (!elements.length) return this._fitMap();
    const box = groupBounds(elements, this.canvas.getContext('2d'));
    const width = Math.max(100, this.viewport.clientWidth - 100);
    const height = Math.max(100, this.viewport.clientHeight - 100);
    this.zoom = Math.min(
      MAX_ZOOM,
      Math.max(
        MIN_ZOOM,
        Math.min(width / Math.max(1, box.w), height / Math.max(1, box.h))
      )
    );
    this._applyZoom();
    this._centerOnMapPoint(box.x + box.w / 2, box.y + box.h / 2);
  }

  _centerOnElement(id) {
    const element = this.doc?.elements.find(item => item.id === id);
    if (!element) return;
    const box = bounds(element, this.canvas.getContext('2d'));
    this._centerOnMapPoint(box.x + box.w / 2, box.y + box.h / 2);
  }

  _centerOnMapPoint(x, y) {
    if (!this.canvas || !this.viewport) return;
    const rect = this.canvas.getBoundingClientRect();
    const view = this.viewport.getBoundingClientRect();
    this.viewport.scrollLeft += rect.left + x * this.zoom - (view.left + view.width / 2);
    this.viewport.scrollTop += rect.top + y * this.zoom - (view.top + view.height / 2);
    this._syncMinimapWindow();
  }

  _scheduleMinimap() {
    if (this.minimapTimer) return;
    this.minimapTimer = setTimeout(() => {
      this.minimapTimer = null;
      this._syncMinimap();
    }, 120);
  }

  /** A small thumbnail of the whole map; the overlay rectangle shows what the viewport sees. */
  _syncMinimap() {
    const canvas = this.element?.querySelector('#sdm-map-minimap-canvas');
    if (!canvas || !this.doc) return;
    const scale = Math.min(130 / this.doc.width, 170 / this.doc.height);
    const width = Math.max(28, Math.round(this.doc.width * scale));
    const height = Math.max(28, Math.round(this.doc.height * scale));
    if (canvas.width !== width) canvas.width = width;
    if (canvas.height !== height) canvas.height = height;
    canvas.style.width = `${width}px`;
    canvas.style.height = `${height}px`;
    const thumb = createBakeCanvas(this.doc, this.doc.theme, {
      scale: width / this.doc.width,
      transparent: false
    });
    const ctx = canvas.getContext('2d');
    ctx.clearRect(0, 0, width, height);
    ctx.drawImage(thumb, 0, 0, width, height);
    this._syncMinimapWindow();
  }

  _syncMinimapWindow() {
    const viewportWindow = this.element?.querySelector('#sdm-map-minimap-window');
    const canvas = this.element?.querySelector('#sdm-map-minimap-canvas');
    if (!viewportWindow || !canvas || !this.canvas || !this.viewport || !this.doc) return;
    const map = this.canvas.getBoundingClientRect();
    const view = this.viewport.getBoundingClientRect();
    if (map.width < 1 || map.height < 1) return;
    const left = Math.max(map.left, view.left);
    const top = Math.max(map.top, view.top);
    const right = Math.min(map.right, view.right);
    const bottom = Math.min(map.bottom, view.bottom);
    const visibleWidth = Math.max(0, right - left);
    const visibleHeight = Math.max(0, bottom - top);
    if (!visibleWidth || !visibleHeight) {
      viewportWindow.style.display = 'none';
      return;
    }
    viewportWindow.style.display = '';
    viewportWindow.style.left = `${((left - map.left) / map.width) * 100}%`;
    viewportWindow.style.top = `${((top - map.top) / map.height) * 100}%`;
    viewportWindow.style.width = `${(visibleWidth / map.width) * 100}%`;
    viewportWindow.style.height = `${(visibleHeight / map.height) * 100}%`;
  }

  _updateCursor(point = null) {
    const cursor = this.element?.querySelector('#sdm-map-cursor');
    if (!cursor) return;
    cursor.textContent = point ? `${Math.round(point.x)}, ${Math.round(point.y)}` : '';
  }

  _setSaveState(state) {
    this.saveState = state;
    const status = this.element?.querySelector('#sdm-map-save-status');
    if (!status) return;
    status.textContent = game.i18n.localize(`SDM.MapEditor.SaveState.${state}`);
    status.dataset.state = state;
  }

  _viewportCenter() {
    const rect = this.viewport?.getBoundingClientRect();
    if (!rect) return { x: window.innerWidth / 2, y: window.innerHeight / 2 };
    return { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 };
  }

  /** Zoom keeping the map point under the cursor (or the viewport centre) in place. */
  _zoomAt(nextZoom, clientX, clientY) {
    if (!this.doc || !this.canvas || !this.viewport) return;
    const target = Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, Math.round(nextZoom * 1000) / 1000));
    if (Math.abs(target - this.zoom) < 0.0001) return;
    const before = this.canvas.getBoundingClientRect();
    const mapX = (clientX - before.left) / this.zoom;
    const mapY = (clientY - before.top) / this.zoom;
    this.zoom = target;
    this._applyZoom();
    const after = this.canvas.getBoundingClientRect();
    this.viewport.scrollLeft += after.left + mapX * this.zoom - clientX;
    this.viewport.scrollTop += after.top + mapY * this.zoom - clientY;
  }

  _onWheel(event) {
    if (!this.doc || !this.canvas || !this.viewport) return;
    event.preventDefault();
    const unit = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? this.viewport.clientHeight : 1;
    const delta = event.deltaY * unit;
    if (!delta) return;
    const factor = Math.exp(-delta * (event.ctrlKey ? 0.003 : 0.0015));
    this._zoomAt(this.zoom * factor, event.clientX, event.clientY);
  }

  _beginPinch() {
    const points = [...this.touchPointers.values()];
    if (points.length !== 2) return;
    if (this.manipulation?.before) {
      Object.assign(this.doc, restoreSnapshot(this.manipulation.before));
    }
    this.drawSession = null;
    this.marquee = null;
    this.manipulation = null;
    this.pan = null;
    this.canvas.classList.remove('sdm-map-panning');
    const center = {
      x: (points[0].x + points[1].x) / 2,
      y: (points[0].y + points[1].y) / 2
    };
    const rect = this.canvas.getBoundingClientRect();
    this.pinch = {
      distance: Math.max(1, Math.hypot(points[0].x - points[1].x, points[0].y - points[1].y)),
      zoom: this.zoom,
      mapPoint: {
        x: (center.x - rect.left) / this.zoom,
        y: (center.y - rect.top) / this.zoom
      }
    };
    this._render();
  }

  _render() {
    if (this.renderFrame) {
      cancelAnimationFrame(this.renderFrame);
      this.renderFrame = null;
    }
    if (!this.doc || !this.canvas || !this.overlay) return;
    renderMap(this.canvas, this.doc, this.doc.theme, this._makeDraft(), null, this.zoom);
    this._renderOverlay();
    this._updateStatus();
    this._syncObjectList();
    this._syncLayerList();
    this._scheduleMinimap();
  }

  _requestRender() {
    if (this.renderFrame) return;
    this.renderFrame = requestAnimationFrame(() => {
      this.renderFrame = null;
      this._render();
    });
  }

  _renderSelection() {
    this._renderOverlay();
    this._updateStatus();
    this._syncObjectList();
    this._syncLayerList();
    this._scheduleMinimap();
  }

  _syncLayerList() {
    const host = this.element?.querySelector('#sdm-map-layer-list');
    if (!host || !this.doc) return;
    const signature =
      this.doc.layers.map(layer => `${layer.id}:${layer.name}:${layer.visible}:${layer.locked}`).join('|') +
      `#${this.doc.activeLayerId}`;
    if (signature === this.layerListSignature) return;
    this.layerListSignature = signature;
    host.replaceChildren();
    for (const layer of this.doc.layers) {
      const row = document.createElement('div');
      row.className = 'sdm-map-layer-row';
      row.classList.toggle('active', layer.id === this.doc.activeLayerId);
      row.dataset.layerId = layer.id;
      const name = document.createElement('button');
      name.type = 'button';
      name.className = 'sdm-map-layer-name';
      name.dataset.action = 'select';
      name.textContent = layer.name;
      const visible = document.createElement('button');
      visible.type = 'button';
      visible.className = 'sdm-map-layer-toggle';
      visible.dataset.action = 'visible';
      visible.title = game.i18n.localize(layer.visible ? 'SDM.MapEditor.HideLayer' : 'SDM.MapEditor.ShowLayer');
      visible.innerHTML = `<i class="fa-solid ${layer.visible ? 'fa-eye' : 'fa-eye-slash'}"></i>`;
      const lock = document.createElement('button');
      lock.type = 'button';
      lock.className = 'sdm-map-layer-toggle';
      lock.dataset.action = 'lock';
      lock.title = game.i18n.localize(layer.locked ? 'SDM.MapEditor.UnlockLayer' : 'SDM.MapEditor.LockLayer');
      lock.innerHTML = `<i class="fa-solid ${layer.locked ? 'fa-lock' : 'fa-lock-open'}"></i>`;
      const up = document.createElement('button');
      up.type = 'button';
      up.className = 'sdm-map-layer-toggle';
      up.dataset.action = 'up';
      up.title = game.i18n.localize('SDM.MapEditor.LayerUp');
      up.innerHTML = '<i class="fa-solid fa-arrow-up"></i>';
      up.disabled = this.doc.layers.indexOf(layer) === 0;
      const down = document.createElement('button');
      down.type = 'button';
      down.className = 'sdm-map-layer-toggle';
      down.dataset.action = 'down';
      down.title = game.i18n.localize('SDM.MapEditor.LayerDown');
      down.innerHTML = '<i class="fa-solid fa-arrow-down"></i>';
      down.disabled = this.doc.layers.indexOf(layer) === this.doc.layers.length - 1;
      const isolate = document.createElement('button');
      isolate.type = 'button';
      isolate.className = 'sdm-map-layer-toggle';
      isolate.dataset.action = 'isolate';
      isolate.title = game.i18n.localize('SDM.MapEditor.IsolateLayer');
      isolate.innerHTML = '<i class="fa-solid fa-crosshairs"></i>';
      const remove = document.createElement('button');
      remove.type = 'button';
      remove.className = 'sdm-map-layer-toggle danger';
      remove.dataset.action = 'delete';
      remove.title = game.i18n.localize('SDM.MapEditor.DeleteLayer');
      remove.innerHTML = '<i class="fa-solid fa-trash"></i>';
      row.append(name, visible, lock, isolate, up, down, remove);
      host.append(row);
    }
  }

  _syncObjectList() {
    const host = this.element?.querySelector('#sdm-map-object-list');
    if (!host || !this.doc) return;
    const search = this.element?.querySelector('#sdm-map-object-search');
    if (search && search.value !== this.objectQuery) search.value = this.objectQuery;
    const query = (this.objectQuery ?? '').trim().toLowerCase();
    const elements = (this.doc?.elements ?? [])
      .filter(element => this._isElementVisible(element))
      .filter(element => {
        if (!query) return true;
        return `${this._typeLabel(element)} ${element.text ?? ''}`.toLowerCase().includes(query);
      });
    // Selection is deliberately left out of the signature: choosing a row must not rebuild the
    // list, or a double-click loses its row and the sidebar jumps back to the tools.
    const signature =
      `${query}#` +
      elements
        .map(
          element =>
            `${element.id}:${element.type}:${element.variant ?? ''}:${element.color ?? ''}:${element.text ?? ''}:${element.hidden}:${element.locked}`
        )
        .join('|') +
      `#${this.doc.layers.map(layer => `${layer.id}:${layer.name}`).join(',')}`;
    if (signature !== this.objectListSignature) {
      const scrollTop = host.scrollTop;
      this.objectListSignature = signature;
      host.replaceChildren();
      if (!elements.length) {
        const empty = document.createElement('p');
        empty.className = 'sdm-map-note';
        empty.textContent = game.i18n.localize(
          query ? 'SDM.MapEditor.NoMatches' : 'SDM.MapEditor.NoObjects'
        );
        host.append(empty);
      } else {
        this._fillObjectList(host, elements);
      }
      host.scrollTop = scrollTop;
    }
    this._syncObjectSelection();
  }

  _fillObjectList(host, elements) {
    const layers = [
      ...this.doc.layers,
      { id: null, name: game.i18n.localize('SDM.MapEditor.NoLayer') }
    ];
    const knownLayers = new Set(this.doc.layers.map(layer => layer.id));
    for (const layer of layers) {
      const group =
        layer.id === null
          ? elements.filter(element => !knownLayers.has(element.layerId ?? null))
          : elements.filter(element => element.layerId === layer.id);
      if (!group.length) continue;
      const head = document.createElement('div');
      head.className = 'sdm-map-object-group';
      head.textContent = layer.name;
      host.append(head);
      for (const element of [...group].reverse()) {
        const tool =
          TOOLS.find(item => item.variant && item.variant === element.variant) ??
          TOOLS.find(item => item.shape && item.shape === element.shape) ??
          TOOLS.find(item => item.kind === element.type);
        const row = document.createElement('button');
        row.type = 'button';
        row.className = 'sdm-map-object-row';
        row.dataset.objectId = element.id;
        row.classList.toggle('selected', this.selectedIds.has(element.id));
        row.classList.toggle('muted', element.hidden || element.locked);
        const icon = document.createElement('i');
        icon.className = tool?.icon ?? 'fa-solid fa-shapes';
        const name = document.createElement('span');
        name.className = 'sdm-map-object-name';
        const text = element.text ? ` · ${element.text.replace(/\n/g, ' ')}` : '';
        name.textContent = `${this._typeLabel(element)}${text}`;
        const eye = document.createElement('span');
        eye.className = 'sdm-map-object-toggle';
        eye.dataset.objectAction = 'hidden';
        eye.title = game.i18n.localize(
          element.hidden ? 'SDM.MapEditor.ShowElement' : 'SDM.MapEditor.HideElement'
        );
        eye.innerHTML = `<i class="fa-regular ${element.hidden ? 'fa-eye-slash' : 'fa-eye'}"></i>`;
        const lock = document.createElement('span');
        lock.className = 'sdm-map-object-toggle';
        lock.dataset.objectAction = 'locked';
        lock.title = game.i18n.localize(
          element.locked ? 'SDM.MapEditor.UnlockElement' : 'SDM.MapEditor.LockElement'
        );
        lock.innerHTML = `<i class="fa-solid ${element.locked ? 'fa-lock' : 'fa-lock-open'}"></i>`;
        row.append(icon, name, eye, lock);
        host.append(row);
      }
    }
  }

  _syncObjectSelection() {
    const host = this.element?.querySelector('#sdm-map-object-list');
    if (!host) return;
    for (const row of host.querySelectorAll('[data-object-id]')) {
      row.classList.toggle('selected', this.selectedIds.has(row.dataset.objectId));
    }
  }

  _renderOverlay() {
    if (!this.doc || !this.overlay) return;
    const ctx = this.canvas?.getContext?.('2d') ?? null;
    const rotating = this.manipulation?.kind === 'rotate-group';
    renderOverlay(this.overlay, this.doc, this._selectedElements(), this.zoom, {
      editBezier: this.editBezier,
      activeHoleId: this.activeHoleId,
      ctx,
      snapNode: this._snapNode(),
      marquee: this.marquee,
      pivot: rotating ? this.manipulation.center : null,
      angle: rotating ? this.manipulation.angle ?? 0 : null
    });
  }

  _snapNode() {
    if (!this.doc?.settings.snapNodes || !this.hoverPoint || !isDrawingTool(this.tool)) return null;
    return nearestNode(this.doc.elements, this.hoverPoint, this.zoom, true);
  }

  _snapPoint(point, excludeIds = null) {
    if (!this.doc) return { x: point.x, y: point.y };
    if (this.doc.settings.snapAnchors) {
      const anchor = nearestAnchor(this.doc.elements, point, this.zoom, excludeIds);
      if (anchor) return anchor;
    }
    if (this.doc.settings.snapGrid) {
      const size = Math.max(8, this.doc.grid?.size || 100);
      return {
        x: Math.round(point.x / size) * size,
        y: Math.round(point.y / size) * size
      };
    }
    return { x: point.x, y: point.y };
  }

  _pointerPosition(event) {
    const rect = this.canvas.getBoundingClientRect();
    return { x: (event.clientX - rect.left) / this.zoom, y: (event.clientY - rect.top) / this.zoom };
  }

  /* -------------------------------------------- */
  /*  Drawing and manipulation                    */
  /* -------------------------------------------- */

  _currentText() {
    const value = this.element.querySelector('#sdm-map-element-text')?.value;
    return this.tool?.kind === 'siteLabel' ? cleanNote(value) : cleanLabel(value);
  }

  _currentScale() {
    return number(this.element.querySelector('#sdm-map-element-size')?.value, 1);
  }

  _currentWidth() {
    return number(this.element.querySelector('#sdm-map-path-width')?.value, 3.5);
  }

  _currentLabelPos() {
    return this.element.querySelector('#sdm-map-label-pos')?.value ?? 'right';
  }

  _currentFill() {
    return number(this.element.querySelector('#sdm-map-time-fill')?.value, 0.25);
  }

  _makeDraft() {
    if (!this.drawSession?.points.length) return null;
    const points = this.drawSession.points.slice();
    if (this.drawSession.mode === 'click' && this.hoverPoint) points.push(this._snapPoint(this.hoverPoint));
    const simplified = simplification(points, Math.max(3, 4 / this.zoom));
    if (simplified.length < 2) return null;
    if (this.drawSession.kind === 'island') {
      return { type: 'island', points: softenAnchors(simplified, true) };
    }
    const closed = this.drawSession.kind === 'blob';
    const variant = closed ? this.drawSession.variant ?? 'pool' : this.drawSession.variant;
    return {
      type: closed ? 'blob' : 'path',
      variant,
      color: closed ? 'natural' : undefined,
      shoreWidth: closed && variant !== 'pool' ? 4 : 0,
      width: this.drawSession.width,
      points: softenAnchors(simplified, closed)
    };
  }

  _islandTarget(p) {
    const remembered = this.islandTargetId
      ? this._selectableElements().find(
          element => element.id === this.islandTargetId && isBlob(element)
        )
      : null;
    if (remembered) return remembered;
    const hit = hitTest(
      p,
      this._selectableElements(),
      this.zoom,
      this.canvas.getContext('2d')
    );
    return isBlob(hit) ? hit : null;
  }

  _beginDrawing(p) {
    const kind = this.tool.kind;
    if (kind !== 'island' && !this._canDraw()) {
      ui.notifications.warn(game.i18n.localize('SDM.MapEditor.LayerUnavailable'));
      return;
    }
    const mode = this.doc.settings.clickDraw ? 'click' : 'freehand';
    let position = this._snapPoint(p);
    const first = nearestNode(this.doc.elements, p, this.zoom, this.doc.settings.snapNodes);
    if (kind === 'path' && ['route', 'route2', 'paleWay'].includes(this.tool.variant) && first) {
      position = { x: first.x, y: first.y };
    }
    if (kind === 'island') {
      const target = this._islandTarget(p);
      if (!target) {
        ui.notifications.warn(game.i18n.localize('SDM.MapEditor.IslandTarget'));
        return;
      }
      this.islandTargetId = target.id;
      this.drawSession = {
        kind,
        mode,
        variant: 'island',
        width: 0,
        layerId: target.layerId,
        targetId: target.id,
        points: [position],
        startNodeId: null
      };
      this.hoverPoint = null;
      return;
    }
    this.drawSession = {
      kind,
      mode,
      variant: this.tool.variant,
      width: this._currentWidth(),
      layerId: this._activeLayer()?.id ?? null,
      points: [position],
      startNodeId: first?.id ?? null
    };
    this.hoverPoint = null;
  }

  _addPointToDrawing(p) {
    if (!this.drawSession) return;
    let position = this.drawSession.mode === 'click' ? this._snapPoint(p) : { ...p };
    if (
      this.drawSession.kind === 'path' &&
      ['route', 'route2', 'paleWay'].includes(this.drawSession.variant)
    ) {
      const at = nearestNode(this.doc.elements, p, this.zoom, this.doc.settings.snapNodes);
      if (at) position = { x: at.x, y: at.y };
    }
    const points = this.drawSession.points;
    if (!points.length || distance(position, points[points.length - 1]) > 1.5) points.push(position);
  }

  _endDrawing() {
    const session = this.drawSession;
    if (!session) return;
    const simplified = simplification(session.points, Math.max(2.5, 4 / this.zoom));
    this.drawSession = null;
    if (session.kind === 'island') {
      if (simplified.length < 3) {
        this.hoverPoint = null;
        this._render();
        return;
      }
      const points = softenAnchors(simplified, true);
      const target = this._selectableElements().find(
        element => element.id === session.targetId && isBlob(element)
      );
      if (!target) {
        ui.notifications.warn(game.i18n.localize('SDM.MapEditor.IslandTarget'));
        this.hoverPoint = null;
        this._render();
        return;
      }
      const ctx = this.canvas.getContext('2d');
      const inside = points.every(point => pointInBlobShape(target, point, ctx));
      if (!inside) {
        ui.notifications.warn(game.i18n.localize('SDM.MapEditor.IslandOutside'));
        this.hoverPoint = null;
        this._render();
        return;
      }
      const hole = { id: newId(), points };
      this._commitAction(() => {
        target.holes ??= [];
        target.holes.push(hole);
        this.selectedIds = new Set([target.id]);
        this.activeHoleId = hole.id;
        this.editBezier = true;
      }, 'SDM.MapEditor.History.edit');
      this._syncInspector();
      this._updateBezierButton();
      this.hoverPoint = null;
      ui.notifications.info(game.i18n.localize('SDM.MapEditor.IslandAdded'));
      return;
    }
    if (simplified.length < 2 || (session.kind === 'blob' && simplified.length < 3)) {
      this.hoverPoint = null;
      this._render();
      return;
    }
    if (this.doc.settings.snapGrid || this.doc.settings.snapAnchors) {
      simplified[0] = this._snapPoint(simplified[0]);
      simplified[simplified.length - 1] = this._snapPoint(simplified[simplified.length - 1]);
    }
    const closed = session.kind === 'blob';
    const variant = closed ? session.variant ?? 'pool' : session.variant;
    const points = softenAnchors(simplified, closed);
    const layer = this.doc.layers.find(item => item.id === session.layerId);
    if (!layer || layer.visible === false || layer.locked) {
      this.hoverPoint = null;
      this._render();
      return;
    }
    const element = {
      id: newId(),
      type: closed ? 'blob' : 'path',
      layerId: layer.id,
      variant,
      width: session.width,
      points,
      color: 'natural',
      ...(closed ? { shoreWidth: variant === 'pool' ? 0 : 4, holes: [] } : {})
    };
    if (
      element.type === 'path' &&
      this.doc.settings.snapNodes &&
      ['route', 'route2', 'paleWay'].includes(session.variant)
    ) {
      const start = nearestNode(this.doc.elements, points[0], this.zoom, true);
      if (start) {
        points[0].x = start.x;
        points[0].y = start.y;
        element.startNodeId = start.id;
      }
      const end = nearestNode(this.doc.elements, points[points.length - 1], this.zoom, true);
      if (end) {
        const last = points[points.length - 1];
        last.x = end.x;
        last.y = end.y;
        element.endNodeId = end.id;
      }
    }
    this._commitAction(() => {
      this.doc.elements.push(element);
      this.selectedIds = new Set([element.id]);
    }, 'SDM.MapEditor.History.draw');
    this._syncInspector();
    this.hoverPoint = null;
    if (session.mode === 'click') ui.notifications.info(game.i18n.localize('SDM.MapEditor.PathCompleted'));
  }

  _placeElement(tool, p) {
    if (!this._canDraw()) {
      ui.notifications.warn(game.i18n.localize('SDM.MapEditor.LayerUnavailable'));
      return;
    }
    const snapped = this._snapPoint(p);
    const element = newElement(tool.kind, tool.id, snapped.x, snapped.y, {
      layerId: this._activeLayer()?.id ?? null,
      text: this._currentText(),
      scale: this._currentScale(),
      width: this._currentWidth(),
      labelPos: this._currentLabelPos(),
      fill: this._currentFill(),
      shape: tool.shape
    });
    this._commitAction(() => {
      this.doc.elements.push(element);
      this.selectedIds = new Set([element.id]);
    }, 'SDM.MapEditor.History.place');
    this._syncInspector();
  }

  _beginHandleManipulation(p, event) {
    this._finishInspectorEdit();
    const elements = this._selectedElements();
    if (
      elements.length === 1 &&
      !this.editBezier &&
      (isPath(elements[0]) || isBlob(elements[0]))
    ) {
      const ctx = this.canvas.getContext('2d');
      const handle = groupRotationHandle(elements, this.zoom, ctx);
      if (distance(p, handle) <= 14 / this.zoom) {
        const box = groupBounds(elements, ctx);
        const center = { x: box.x + box.w / 2, y: box.y + box.h / 2 };
        const angle = (Math.atan2(p.y - center.y, p.x - center.x) * 180) / Math.PI;
        this.manipulation = {
          kind: 'rotate-group',
          ids: [elements[0].id],
          origins: [clone(elements[0])],
          center,
          startAngle: angle,
          before: snapshot(this.doc),
          moved: false
        };
        return true;
      }
    }
    if (elements.length > 1) {
      const ctx = this.canvas.getContext('2d');
      const handle = groupRotationHandle(elements, this.zoom, ctx);
      if (distance(p, handle) <= 14 / this.zoom) {
        const box = groupBounds(elements, ctx);
        const center = { x: box.x + box.w / 2, y: box.y + box.h / 2 };
        const angle = (Math.atan2(p.y - center.y, p.x - center.x) * 180) / Math.PI;
        this.manipulation = {
          kind: 'rotate-group',
          ids: elements.map(element => element.id),
          origins: elements.map(element => clone(element)),
          center,
          startAngle: angle,
          before: snapshot(this.doc),
          moved: false
        };
        return true;
      }
    }
    const single = this._selected();
    if (
      single &&
      !isPath(single) &&
      !isBlob(single) &&
      distance(p, rotationHandlePos(single, this.zoom, this.canvas.getContext('2d'))) <= 14 / this.zoom
    ) {
      const angle = (Math.atan2(p.y - single.y, p.x - single.x) * 180) / Math.PI;
      this.manipulation = {
        kind: 'rotate',
        id: single.id,
        origin: clone(single),
        startAngle: angle,
        before: snapshot(this.doc),
        moved: false
      };
      return true;
    }

    if (this.editBezier && single && this._canEditShape(single)) {
      const hole = isBlob(single) ? this._activeHole(single) : null;
      const shape = hole ? { type: 'blob', points: hole.points } : single;
      const closed = isBlob(single);
      const handle = hitBezier(p, shape, this.zoom, closed);
      if (handle) {
        if (event.altKey && handle.kind === 'anchor') {
          const minimum = closed ? 3 : 2;
          if (shape.points.length > minimum) {
            const before = snapshot(this.doc);
            removeAnchor(shape, handle.index);
            shape.points = softenAnchors(shape.points, closed);
            if (hole) hole.points = shape.points;
            else single.points = shape.points;
            this._commitBefore(before);
            this._markDirtyImage();
            this._scheduleSave();
            this._render();
          } else {
            ui.notifications.warn(game.i18n.localize('SDM.MapEditor.MinAnchors'));
          }
          return true;
        }
        this.manipulation = {
          kind: 'handle',
          id: single.id,
          holeId: hole?.id ?? null,
          handle,
          originPoints: clone(shape.points),
          before: snapshot(this.doc),
          moved: false
        };
        return true;
      }
    }
    return false;
  }

  _beginMoveManipulation(p) {
    this._finishInspectorEdit();
    const selected = this._selectedElements();
    if (!selected.length) return false;
    this.manipulation = {
      kind: 'move',
      ids: selected.map(element => element.id),
      origins: selected.map(element => clone(element)),
      start: p,
      snapIds: new Set(selected.map(element => element.id)),
      before: snapshot(this.doc),
      moved: false
    };
    return true;
  }

  _startMarquee(p, event) {
    this._finishInspectorEdit();
    this.marquee = {
      start: { ...p },
      current: { ...p },
      additive: event.shiftKey && !event.altKey,
      subtractive: event.altKey && !event.shiftKey
    };
    this._renderOverlay();
  }

  _finishMarquee(marquee) {
    const x1 = Math.min(marquee.start.x, marquee.current.x);
    const y1 = Math.min(marquee.start.y, marquee.current.y);
    const x2 = Math.max(marquee.start.x, marquee.current.x);
    const y2 = Math.max(marquee.start.y, marquee.current.y);
    const tiny = x2 - x1 < 4 / this.zoom && y2 - y1 < 4 / this.zoom;
    if (tiny) {
      if (!marquee.additive && !marquee.subtractive) this._setSelection([]);
      return;
    }
    const ctx = this.canvas.getContext('2d');
    const hits = this._selectableElements()
      .filter(element => {
        const box = bounds(element, ctx);
        return box.x <= x2 && box.x + box.w >= x1 && box.y <= y2 && box.y + box.h >= y1;
      })
      .map(element => element.id);
    if (marquee.subtractive) {
      for (const id of hits) this.selectedIds.delete(id);
      if (!this._canEditShape(this._selected())) {
        this.editBezier = false;
        this.activeHoleId = null;
      }
      this._syncInspector();
      this._updateBezierButton();
      this._renderSelection();
    } else if (marquee.additive) {
      for (const id of hits) this.selectedIds.add(id);
      if (!this._canEditShape(this._selected())) {
        this.editBezier = false;
        this.activeHoleId = null;
      }
      this._syncInspector();
      this._updateBezierButton();
      this._renderSelection();
    } else {
      this._setSelection(hits);
    }
  }

  _transformHandle(manipulation, p, event) {
    const element = this._selected();
    if (!element) return;
    const hole = manipulation.holeId
      ? element.holes?.find(item => item.id === manipulation.holeId) ?? null
      : null;
    const points = hole ? hole.points : element.points;
    const { kind, index } = manipulation.handle;
    const anchor = points[index];
    if (!anchor) return;
    if (kind === 'anchor') {
      const origin = manipulation.originPoints[index];
      const dx = p.x - origin.x;
      const dy = p.y - origin.y;
      anchor.x = origin.x + dx;
      anchor.y = origin.y + dy;
      if (
        !hole &&
        isPath(element) &&
        ((index === 0 && element.startNodeId) || (index === points.length - 1 && element.endNodeId))
      ) {
        delete element.startNodeId;
        delete element.endNodeId;
      }
      const near = nearestNode(this.doc.elements, anchor, this.zoom, this.doc.settings.snapNodes);
      if (near) {
        anchor.x = near.x;
        anchor.y = near.y;
        if (!hole && isPath(element)) {
          if (index === 0) element.startNodeId = near.id;
          if (index === points.length - 1) element.endNodeId = near.id;
        }
      } else if (this.doc.settings.snapGrid || this.doc.settings.snapAnchors) {
        const snapped = this._snapPoint(anchor, new Set([element.id]));
        anchor.x = snapped.x;
        anchor.y = snapped.y;
      }
    } else {
      const dx = p.x - anchor.x;
      const dy = p.y - anchor.y;
      anchor[kind === 'in' ? 'ix' : 'ox'] = dx;
      anchor[kind === 'in' ? 'iy' : 'oy'] = dy;
      if (!event.altKey) {
        anchor[kind === 'in' ? 'ox' : 'ix'] = -dx;
        anchor[kind === 'in' ? 'oy' : 'iy'] = -dy;
      }
    }
    manipulation.moved = true;
    syncLinked(this.doc.elements);
  }

  /* -------------------------------------------- */
  /*  Pointer and keyboard                        */
  /* -------------------------------------------- */

  _onPointerDown(event) {
    if (![0, 1, 2].includes(event.button)) return;
    this.canvas.focus({ preventScroll: true });
    if (event.pointerType === 'touch') {
      this.touchPointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
      if (this.touchPointers.size === 2) {
        this._beginPinch();
        this.canvas.setPointerCapture(event.pointerId);
        event.preventDefault();
        return;
      }
      if (this.touchPointers.size > 2) return;
    }
    const p = this._pointerPosition(event);

    if (event.button === 1 || event.button === 2) {
      this.pan = {
        screenX: event.clientX,
        screenY: event.clientY,
        left: this.viewport.scrollLeft,
        top: this.viewport.scrollTop
      };
      this.canvas.classList.add('sdm-map-panning');
      this.canvas.setPointerCapture(event.pointerId);
      event.preventDefault();
      return;
    }

    if (!isDrawingTool(this.tool) && this._beginHandleManipulation(p, event)) {
      this.canvas.setPointerCapture(event.pointerId);
      return;
    }

    const hit = hitTest(p, this._selectableElements(), this.zoom, this.canvas.getContext('2d'));
    if (this.tool.kind === 'pointer' || (!isDrawingTool(this.tool) && hit)) {
      if (this.tool.kind !== 'pointer') this._setTool('pointer');
      if (!hit) {
        this._startMarquee(p, event);
        this.canvas.setPointerCapture(event.pointerId);
        return;
      }
      if (event.shiftKey) {
        this._toggleSelection(hit.id);
        if (!this.selectedIds.has(hit.id)) return;
      } else if (!this.selectedIds.has(hit.id)) {
        this._setSelection([hit.id]);
      }
      if (this._beginMoveManipulation(p)) this.canvas.setPointerCapture(event.pointerId);
      return;
    }

    if (isDrawingTool(this.tool)) {
      if (!this.doc.settings.clickDraw) {
        if (this.drawSession) this._endDrawing();
        this._beginDrawing(p);
        this.canvas.setPointerCapture(event.pointerId);
      } else if (!this.drawSession) {
        this._beginDrawing(p);
      } else {
        this._addPointToDrawing(p);
      }
      this._render();
      return;
    }

    const repeat = event.shiftKey;
    this._placeElement(this.tool, p);
    if (!repeat) {
      this._setTool('pointer');
      this._focusInspectorText();
    }
    this._render();
  }

  /** After a one-off placement, put the caret in the label field so typing names it. */
  _focusInspectorText() {
    const element = this._selected();
    if (!element || !LABEL_TYPES.includes(element.type)) return;
    const field = this.element.querySelector('#sdm-map-edit-text');
    if (!field || field.closest('.hidden')) return;
    field.focus({ preventScroll: true });
    field.select();
  }

  _onPointerMove(event) {
    if (event.pointerType === 'touch' && this.touchPointers.has(event.pointerId)) {
      this.touchPointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
    }
    if (this.pinch && this.touchPointers.size >= 2) {
      const points = [...this.touchPointers.values()].slice(0, 2);
      const center = {
        x: (points[0].x + points[1].x) / 2,
        y: (points[0].y + points[1].y) / 2
      };
      const distanceNow = Math.max(1, Math.hypot(points[0].x - points[1].x, points[0].y - points[1].y));
      this.zoom = this.pinch.zoom * (distanceNow / this.pinch.distance);
      this._applyZoom();
      const after = this.canvas.getBoundingClientRect();
      this.viewport.scrollLeft += after.left + this.pinch.mapPoint.x * this.zoom - center.x;
      this.viewport.scrollTop += after.top + this.pinch.mapPoint.y * this.zoom - center.y;
      event.preventDefault();
      return;
    }
    const p = this._pointerPosition(event);
    this.hoverPoint = p;
    this._updateCursor(p);

    if (this.pan) {
      this.viewport.scrollLeft = this.pan.left - (event.clientX - this.pan.screenX);
      this.viewport.scrollTop = this.pan.top - (event.clientY - this.pan.screenY);
      return;
    }

    if (this.marquee) {
      this.marquee.current = p;
      this._renderOverlay();
      return;
    }

    if (this.manipulation) {
      if (this.manipulation.kind === 'handle') {
        this._transformHandle(this.manipulation, p, event);
      } else if (this.manipulation.kind === 'rotate') {
        const element = this._selected();
        if (!element) return;
        const angle = (Math.atan2(p.y - element.y, p.x - element.x) * 180) / Math.PI;
        const change = angle - this.manipulation.startAngle;
        if (Math.abs(change) > 0.6) this.manipulation.moved = true;
        element.rotation = Math.round(Math.max(-360, Math.min(360, (this.manipulation.origin.rotation || 0) + change)));
        const slider = this.element.querySelector('#sdm-map-rotation-slider');
        const field = this.element.querySelector('#sdm-map-rotation-number');
        if (slider) slider.value = Math.max(-180, Math.min(180, element.rotation));
        if (field) field.value = element.rotation;
      } else if (this.manipulation.kind === 'rotate-group') {
        const { center, startAngle, origins } = this.manipulation;
        const angle = (Math.atan2(p.y - center.y, p.x - center.x) * 180) / Math.PI;
        const rawDelta = angle - startAngle;
        const delta = event.shiftKey ? Math.round(rawDelta / 15) * 15 : rawDelta;
        if (Math.abs(delta) > 0.6) this.manipulation.moved = true;
        this.manipulation.angle = delta;
        const selectedIds = new Set(this.manipulation.ids);
        const radians = (delta * Math.PI) / 180;
        const cos = Math.cos(radians);
        const sin = Math.sin(radians);
        const rotatePoint = (x, y) => ({
          x: center.x + (x - center.x) * cos - (y - center.y) * sin,
          y: center.y + (x - center.x) * sin + (y - center.y) * cos
        });
        const rotateVector = (x, y) => ({ x: x * cos - y * sin, y: x * sin + y * cos });
        const rotatePoints = points =>
          points.map(point => {
            const position = rotatePoint(point.x, point.y);
            const incoming = rotateVector(point.ix, point.iy);
            const outgoing = rotateVector(point.ox, point.oy);
            return {
              x: position.x,
              y: position.y,
              ix: incoming.x,
              iy: incoming.y,
              ox: outgoing.x,
              oy: outgoing.y
            };
          });
        for (const origin of origins) {
          const element = this.doc.elements.find(item => item.id === origin.id);
          if (!element) continue;
          if (isPath(element) || isBlob(element)) {
            element.points = rotatePoints(origin.points);
            if (isBlob(element)) {
              element.holes = (origin.holes ?? []).map(hole => ({
                ...hole,
                points: rotatePoints(hole.points)
              }));
            }
            if (isPath(element)) {
              if (element.startNodeId && !selectedIds.has(element.startNodeId)) {
                delete element.startNodeId;
              }
              if (element.endNodeId && !selectedIds.has(element.endNodeId)) {
                delete element.endNodeId;
              }
            }
          } else {
            const position = rotatePoint(origin.x, origin.y);
            element.x = position.x;
            element.y = position.y;
            element.rotation = Math.round(
              Math.max(-360, Math.min(360, (origin.rotation || 0) + delta))
            );
          }
        }
        syncLinked(this.doc.elements);
      } else {
        let dx = p.x - this.manipulation.start.x;
        let dy = p.y - this.manipulation.start.y;
        if (this.doc.settings.snapGrid || this.doc.settings.snapAnchors) {
          const snapped = this._snapPoint(p, this.manipulation.snapIds);
          dx += snapped.x - p.x;
          dy += snapped.y - p.y;
        }
        if (Math.abs(dx) + Math.abs(dy) > 0.8) this.manipulation.moved = true;
        for (const origin of this.manipulation.origins) {
          const element = this.doc.elements.find(item => item.id === origin.id);
          if (element) moveElement(element, origin, dx, dy);
        }
        syncLinked(this.doc.elements);
      }
      this._requestRender();
      return;
    }

    if (this.drawSession) {
      if (this.drawSession.mode === 'freehand') this._addPointToDrawing(p);
      this._requestRender();
    }
  }

  _onPointerUp(event = null) {
    if (event?.pointerType === 'touch') {
      this.touchPointers.delete(event.pointerId);
      if (this.pinch && this.touchPointers.size < 2) {
        this.pinch = null;
        return;
      }
    }
    if (this.pan) {
      this.pan = null;
      this.canvas.classList.remove('sdm-map-panning');
      return;
    }
    if (this.marquee) {
      const marquee = this.marquee;
      this.marquee = null;
      this._finishMarquee(marquee);
      this._renderOverlay();
      return;
    }
    if (this.manipulation) {
      if (this.manipulation.moved) {
        const label =
          this.manipulation.kind === 'rotate' || this.manipulation.kind === 'rotate-group'
            ? 'SDM.MapEditor.History.rotate'
            : 'SDM.MapEditor.History.move';
        this._commitBefore(this.manipulation.before, label);
        this._markDirtyImage();
        this._scheduleSave();
      }
      this.manipulation = null;
      this._render();
    }
    if (this.drawSession?.mode === 'freehand') this._endDrawing();
  }

  _onDoubleClick(event) {
    if (isDrawingTool(this.tool)) {
      if (this.drawSession?.mode === 'click') {
        this._endDrawing();
        event.preventDefault();
      }
      return;
    }
    const selected = this._selected();
    if (selected && !isPath(selected) && !isBlob(selected)) {
      const hit = hitTest(this._pointerPosition(event), this._selectableElements(), this.zoom, this.canvas.getContext('2d'));
      if (hit?.id === selected.id) {
        const text = this.element.querySelector('#sdm-map-edit-text');
        text?.focus();
        text?.select();
      }
      return;
    }
    if (!this.editBezier || !selected || !this._canEditShape(selected)) return;
    const hole = isBlob(selected) ? this._activeHole(selected) : null;
    const shape = hole ? { type: 'blob', points: hole.points } : selected;
    const closed = isBlob(selected);
    const p = this._pointerPosition(event);
    const segment = nearestSegment(p, shape, closed);
    if (
      segment &&
      segment.d < Math.max(10 / this.zoom, (selected.width || 4) / 2 + 8 / this.zoom)
    ) {
      const before = snapshot(this.doc);
      splitSegment(shape, segment.segment, Math.max(0.04, Math.min(0.96, segment.t)), closed);
      if (hole) hole.points = shape.points;
      this._commitBefore(before);
      this._markDirtyImage();
      this._scheduleSave();
      this._render();
      ui.notifications.info(game.i18n.localize('SDM.MapEditor.AnchorAdded'));
    }
  }

  /** Keys the map editor owns; Foundry's global keyboard manager must not see them. */
  _ownsKey(event) {
    const key = event.key;
    if (
      [
        'Delete',
        'Backspace',
        'Enter',
        'Escape',
        'Space',
        'ArrowUp',
        'ArrowDown',
        'ArrowLeft',
        'ArrowRight'
      ].includes(key)
    ) {
      return true;
    }
    if (event.ctrlKey || event.metaKey) return ['z', 'y', 'd', 'a'].includes(key.toLowerCase());
    return key.length === 1;
  }

  _onKeyDown(event) {
    const active = document.activeElement;
    const inside =
      this.element?.contains(event.target) ||
      this.element?.contains(active);
    // Escape must never close the editor (only the window's X does). Keep capturing it when the
    // focus fell back to the page itself; other windows and dialogs keep their own Escape.
    const lostFocus = !active || active === document.body || active === document.documentElement;
    if (!inside && !lostFocus) return;
    if (this._ownsKey(event)) event.stopImmediatePropagation();
    const isField =
      ['INPUT', 'TEXTAREA', 'SELECT'].includes(event.target?.tagName) ||
      !!event.target?.isContentEditable;
    const command = event.ctrlKey || event.metaKey;
    if (command && event.key.toLowerCase() === 'd') {
      event.preventDefault();
      if (!isField) this._duplicateSelected();
      return;
    }
    if (isField) return;
    if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'a') {
      event.preventDefault();
      this._setSelection(this._selectableElements().map(element => element.id));
      return;
    }
    if (event.altKey && !event.ctrlKey && !event.metaKey && ['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(event.key)) {
      if (this.selectedIds.size) {
        const step = event.shiftKey ? 10 : 1;
        const dx = event.key === 'ArrowLeft' ? -step : event.key === 'ArrowRight' ? step : 0;
        const dy = event.key === 'ArrowUp' ? -step : event.key === 'ArrowDown' ? step : 0;
        this._nudgeSelection(dx, dy);
      }
      event.preventDefault();
      return;
    }
    if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(event.key)) {
      const step = event.shiftKey ? 160 : 48;
      if (event.key === 'ArrowUp') this.viewport.scrollTop -= step;
      if (event.key === 'ArrowDown') this.viewport.scrollTop += step;
      if (event.key === 'ArrowLeft') this.viewport.scrollLeft -= step;
      if (event.key === 'ArrowRight') this.viewport.scrollLeft += step;
      event.preventDefault();
      return;
    }
    if (event.key === 'Enter' && this.drawSession) {
      this._endDrawing();
      event.preventDefault();
    }
    if (event.key === 'Escape') {
      if (this.drawSession) {
        this.drawSession = null;
        this.hoverPoint = null;
        this._render();
      } else if (this.selectedIds.size) {
        this._changeSelection(null);
      } else if (this.tool.kind !== 'pointer') {
        this._setTool('pointer');
      }
      event.preventDefault();
    }
    if (['Delete', 'Backspace'].includes(event.key) && this.selectedIds.size) {
      this._removeSelected();
      event.preventDefault();
    }
    if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'z') {
      event.preventDefault();
      if (event.shiftKey) this._redo();
      else this._undo();
    }
    if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'y') {
      event.preventDefault();
      this._redo();
    }

    const noCommand = !event.ctrlKey && !event.metaKey && !event.altKey;
    if (noCommand && ['+', '='].includes(event.key)) {
      const center = this._viewportCenter();
      this._zoomAt(this.zoom * 1.2, center.x, center.y);
      event.preventDefault();
      return;
    }
    if (noCommand && ['-', '_'].includes(event.key)) {
      const center = this._viewportCenter();
      this._zoomAt(this.zoom / 1.2, center.x, center.y);
      event.preventDefault();
      return;
    }
    if (noCommand && event.key === '0') {
      this._fitWidth();
      event.preventDefault();
      return;
    }
    if (noCommand && event.key === '1') {
      const center = this._viewportCenter();
      this._zoomAt(1, center.x, center.y);
      event.preventDefault();
    }
  }

  /* -------------------------------------------- */
  /*  Selection and inspector                     */
  /* -------------------------------------------- */

  _changeSelection(id) {
    this._setSelection(id ? [id] : []);
  }

  _setSelection(ids) {
    const allowed = new Set(this._selectableElements().map(element => element.id));
    this._finishInspectorEdit();
    this.activeHoleId = null;
    this.selectedIds = new Set(ids.filter(id => allowed.has(id)));
    if (!this._canEditShape(this._selected())) {
      this.editBezier = false;
      this.activeHoleId = null;
    }
    this._syncInspector();
    this._updateBezierButton();
    this._renderSelection();
  }

  _toggleSelection(id) {
    if (!this._selectableElements().some(element => element.id === id)) return;
    this._finishInspectorEdit();
    this.activeHoleId = null;
    if (this.selectedIds.has(id)) this.selectedIds.delete(id);
    else this.selectedIds.add(id);
    if (!this._canEditShape(this._selected())) {
      this.editBezier = false;
      this.activeHoleId = null;
    }
    this._syncInspector();
    this._updateBezierButton();
    this._renderSelection();
  }

  _typeLabel(element) {
    if (!element) return game.i18n.localize('SDM.MapEditor.NoSelection');
    if (element.type === 'path') {
      const base = game.i18n.localize(
        PATH_VARIANTS[element.variant]?.label ?? 'SDM.MapEditor.Tool.route'
      );
      const color =
        ['river', 'stream'].includes(element.variant) &&
        element.color &&
        element.color !== 'natural'
          ? ` · ${game.i18n.localize(`SDM.MapEditor.WaterColor.${element.color}`)}`
          : '';
      return `${base}${color}`;
    }
    if (element.type === 'blob') {
      const label = {
        lake: 'SDM.MapEditor.Tool.lake',
        sea: 'SDM.MapEditor.Tool.sea',
        marsh: 'SDM.MapEditor.Tool.marsh',
        pool: 'SDM.MapEditor.Tool.blob'
      }[element.variant ?? 'pool'] ?? 'SDM.MapEditor.Tool.blob';
      const color =
        element.color && element.color !== 'natural'
          ? ` · ${game.i18n.localize(`SDM.MapEditor.WaterColor.${element.color}`)}`
          : '';
      return `${game.i18n.localize(label)}${color}`;
    }
    if (['node', 'diamond', 'badge', 'time', 'site'].includes(element.type)) {
      const base = game.i18n.localize(`SDM.MapEditor.Type.${element.type}`);
      const color = element.color
        ? ` · ${game.i18n.localize(`SDM.MapEditor.MarkerColor.${element.color}`)}`
        : '';
      return `${base}${color}`;
    }
    return game.i18n.localize(`SDM.MapEditor.Type.${element.type}`);
  }

  /** Paint the palette swatches with the colours the current theme gives each choice. */
  _syncSwatches(element) {
    if (!this.doc) return;
    const theme = getTheme(this.doc.theme).map;
    const type = element.type;
    for (const button of this.element.querySelectorAll('[data-marker-color]')) {
      const color = button.dataset.markerColor;
      const style = markerStyle(theme, type, color);
      button.style.setProperty('--sdm-swatch-fill', style?.fill ?? 'transparent');
      button.style.setProperty('--sdm-swatch-stroke', style?.stroke ?? style?.fill ?? 'currentColor');
      button.classList.toggle('active', (element.color ?? '') === color);
    }
    const natural =
      isPath(element) && ['river', 'stream'].includes(element.variant)
        ? { fill: theme.riverWater, shore: theme.riverBank }
        : theme.water?.[element.variant] ?? theme.water?.lake;
    for (const button of this.element.querySelectorAll('[data-water-color]')) {
      const color = button.dataset.waterColor;
      const style = color === 'natural' ? natural : theme.waterColors?.[color];
      button.style.setProperty('--sdm-swatch-fill', style?.fill ?? 'transparent');
      button.style.setProperty('--sdm-swatch-stroke', style?.shore ?? style?.fill ?? 'currentColor');
      button.classList.toggle('active', (element.color ?? 'natural') === color);
    }
  }

  _syncInspector() {
    if (!this.element) return;
    const elements = this._selectedElements();
    const element = this._selected();
    const panel = this.element.querySelector('#sdm-map-selection-editor');
    if (!panel) return;
    // Showing or hiding the inspector changes the height of the scroll pane below it. Keep the
    // pane where it was so selecting something never throws the sidebar back to the tools.
    const scroller = this.element.querySelector('.sdm-map-scroller');
    const scrollerTop = scroller?.scrollTop ?? 0;
    const restoreScroll = () => {
      if (scroller && scroller.scrollTop !== scrollerTop) scroller.scrollTop = scrollerTop;
    };
    panel.classList.toggle('hidden', !elements.length);
    if (!elements.length) {
      restoreScroll();
      return;
    }

    const show = (id, visible) => {
      const row = this.element.querySelector(`#${id}`);
      if (row) row.classList.toggle('hidden', !visible);
    };
    const field = id => this.element.querySelector(`#${id}`);
    const editing = field('sdm-map-editing-type');
    const layerSelect = field('sdm-map-edit-layer');
    if (layerSelect) {
      layerSelect.replaceChildren();
      const mixed = document.createElement('option');
      mixed.value = '';
      mixed.textContent = game.i18n.localize('SDM.MapEditor.MixedLayers');
      layerSelect.append(mixed);
      for (const layer of this.doc.layers) {
        const option = document.createElement('option');
        option.value = layer.id;
        option.textContent = layer.name;
        layerSelect.append(option);
      }
      const layerIds = new Set(elements.map(item => item.layerId));
      layerSelect.value = layerIds.size === 1 ? [...layerIds][0] : '';
    }

    if (elements.length > 1) {
      for (const id of [
        'sdm-map-inspector-type-row',
        'sdm-map-inspector-text-row',
        'sdm-map-inspector-site-row',
        'sdm-map-inspector-marker-color-row',
        'sdm-map-inspector-label-design-row',
        'sdm-map-inspector-scale-row',
        'sdm-map-inspector-width-row',
        'sdm-map-inspector-taper-row',
        'sdm-map-inspector-label-row',
        'sdm-map-inspector-fill-row',
        'sdm-map-inspector-compass-row',
        'sdm-map-inspector-blob-style-row',
        'sdm-map-inspector-blob-color-row',
        'sdm-map-inspector-blob-shore-row',
        'sdm-map-inspector-blob-size-row',
        'sdm-map-inspector-islands-row',
        'sdm-map-rotation-group'
      ]) {
        show(id, false);
      }
      field('sdm-map-simplify')?.classList.add('hidden');
      show('sdm-map-inspector-align-row', true);
      for (const button of this.element.querySelectorAll('[data-distribute]')) {
        button.disabled = elements.length < 3;
      }
      if (editing) editing.textContent = game.i18n.format('SDM.MapEditor.SelectedCount', { count: elements.length });
      restoreScroll();
      return;
    }

    field('sdm-map-simplify')?.classList.toggle('hidden', !isPath(element));
    show('sdm-map-inspector-align-row', false);
    const curve = isPath(element) || isBlob(element);
    const river = isPath(element) && ['river', 'stream'].includes(element.variant);
    const compass = element.type === 'compass';
    const site = element.type === 'site';
    const blob = isBlob(element);
    if (editing) editing.textContent = `${game.i18n.localize('SDM.MapEditor.Editing')} · ${this._typeLabel(element)}`;

    show('sdm-map-inspector-type-row', !curve);
    show('sdm-map-inspector-text-row', !curve && !compass);
    show('sdm-map-inspector-scale-row', !curve);
    show('sdm-map-inspector-width-row', isPath(element) && !river);
    show('sdm-map-inspector-taper-row', river);
    show('sdm-map-inspector-label-row', element.type === 'node');
    show('sdm-map-inspector-fill-row', element.type === 'time');
    show('sdm-map-inspector-compass-row', compass);
    show('sdm-map-inspector-site-row', site);
    show(
      'sdm-map-inspector-marker-color-row',
      ['node', 'diamond', 'badge', 'time', 'site'].includes(element.type)
    );
    show('sdm-map-inspector-label-design-row', LABEL_TYPES.includes(element.type));
    show('sdm-map-inspector-blob-style-row', blob);
    show('sdm-map-inspector-blob-color-row', blob || river);
    show(
      'sdm-map-inspector-blob-shore-row',
      blob && (element.variant !== 'pool' || element.color !== 'natural')
    );
    show('sdm-map-inspector-blob-size-row', blob);
    show('sdm-map-inspector-islands-row', blob);
    show('sdm-map-rotation-group', !curve);

    const type = field('sdm-map-edit-type');
    if (type && !curve) type.value = element.type;
    const text = field('sdm-map-edit-text');
    if (text) text.value = element.text ?? '';
    const scale = field('sdm-map-edit-scale');
    if (scale) scale.value = element.scale ?? 1;
    if (LABEL_TYPES.includes(element.type)) {
      const tracking = field('sdm-map-edit-tracking');
      if (tracking) tracking.value = element.letterSpacing ?? 0;
      const uppercase = field('sdm-map-edit-uppercase');
      if (uppercase) uppercase.checked = !!element.uppercase;
      const halo = field('sdm-map-edit-halo');
      if (halo) halo.checked = element.halo !== false;
    }
    if (blob || river) {
      this._syncSwatches(element);
    }
    if (blob) {
      const style = field('sdm-map-blob-style');
      if (style) style.value = element.variant ?? 'pool';
      const shore = field('sdm-map-blob-shore');
      if (shore) shore.value = element.shoreWidth ?? (element.variant === 'pool' ? 0 : 4);
      const size = field('sdm-map-blob-size');
      if (size && !this.blobResize) size.value = 100;
      this._syncIslandList(element);
    }
    if (site) {
      const shape = field('sdm-map-edit-site-shape');
      if (shape) shape.value = element.shape === 'square' ? 'square' : 'triangle';
    }
    if (compass) {
      const labels = compassPlaceholders();
      for (const direction of COMPASS_DIRECTIONS) {
        const input = field(`sdm-map-compass-${direction}`);
        if (!input) continue;
        input.value = element.labels?.[direction] ?? '';
        input.placeholder = labels[direction];
      }
      const style = field('sdm-map-compass-style');
      if (style) style.value = element.style === 'ring' ? 'ring' : 'arrow';
      const top = field('sdm-map-compass-top');
      if (top) top.value = COMPASS_DIRECTIONS.includes(element.top) ? element.top : 'east';
    }
    const width = field('sdm-map-edit-width');
    if (width) width.value = element.width ?? 3.5;
    const startWidth = field('sdm-map-edit-width-start');
    if (startWidth) startWidth.value = element.widths?.[0] ?? element.width ?? 3.5;
    const endWidth = field('sdm-map-edit-width-end');
    if (endWidth) endWidth.value = element.widths?.[element.widths.length - 1] ?? element.width ?? 3.5;
    const labelPos = field('sdm-map-edit-label-pos');
    if (labelPos) labelPos.value = element.labelPos ?? 'right';
    if (['node', 'diamond', 'badge', 'time', 'site'].includes(element.type)) {
      this._syncSwatches(element);
    }
    const fill = field('sdm-map-edit-fill');
    if (fill) fill.value = element.fill ?? 0.25;
    const slider = field('sdm-map-rotation-slider');
    const rotation = field('sdm-map-rotation-number');
    if (slider) slider.value = Math.max(-180, Math.min(180, element.rotation || 0));
    if (rotation) rotation.value = element.rotation || 0;
    restoreScroll();
  }

  _syncIslandList(element) {
    const host = this.element?.querySelector('#sdm-map-island-list');
    if (!host) return;
    host.replaceChildren();
    const holes = element.holes ?? [];
    if (!holes.length) {
      const empty = document.createElement('p');
      empty.className = 'sdm-map-note';
      empty.textContent = game.i18n.localize('SDM.MapEditor.NoIslands');
      host.append(empty);
      return;
    }
    holes.forEach((hole, index) => {
      const row = document.createElement('div');
      row.className = 'sdm-map-island-row';
      row.classList.toggle('active', hole.id === this.activeHoleId);
      const name = document.createElement('span');
      name.className = 'sdm-map-island-name';
      name.textContent = game.i18n.format('SDM.MapEditor.IslandName', { number: index + 1 });
      const actions = document.createElement('span');
      actions.className = 'sdm-map-island-actions';
      const edit = document.createElement('button');
      edit.type = 'button';
      edit.className = 'sdm-map-btn tiny';
      edit.dataset.islandAction = 'edit';
      edit.dataset.holeId = hole.id;
      edit.textContent = game.i18n.localize('SDM.MapEditor.EditIsland');
      const remove = document.createElement('button');
      remove.type = 'button';
      remove.className = 'sdm-map-btn tiny';
      remove.dataset.islandAction = 'remove';
      remove.dataset.holeId = hole.id;
      remove.textContent = game.i18n.localize('SDM.MapEditor.RemoveIsland');
      actions.append(edit, remove);
      row.append(name, actions);
      host.append(row);
    });
  }

  _startIslandDrawing() {
    const element = this._selected();
    if (!isBlob(element)) return;
    this.islandTargetId = element.id;
    this.activeHoleId = null;
    this.editBezier = false;
    this._setTool('island');
    ui.notifications.info(game.i18n.localize('SDM.MapEditor.IslandDrawHint'));
  }

  _beginInspectorEdit() {
    if (!this.inspectorBefore) this.inspectorBefore = snapshot(this.doc);
  }

  _finishInspectorEdit() {
    if (!this.inspectorBefore) return;
    if (this.inspectorBefore !== snapshot(this.doc)) {
      this._commitBefore(this.inspectorBefore, 'SDM.MapEditor.History.edit');
      this._markDirtyImage();
      this._scheduleSave();
    }
    this.inspectorBefore = null;
  }

  _modifySelected(fn) {
    const element = this._selected();
    if (!element) return;
    this._beginInspectorEdit();
    fn(element);
    this._markDirtyImage();
    this._render();
    this._scheduleSave();
  }

  _setRotation(value) {
    this._modifySelected(element => {
      element.rotation = Math.round(Math.max(-360, Math.min(360, value)));
    });
    const slider = this.element.querySelector('#sdm-map-rotation-slider');
    const field = this.element.querySelector('#sdm-map-rotation-number');
    if (slider) slider.value = Math.max(-180, Math.min(180, value));
    if (field) field.value = Math.round(value);
  }

  /* -------------------------------------------- */
  /*  Tool and map settings                       */
  /* -------------------------------------------- */

  _setTool(id) {
    this._finishInspectorEdit();
    const selected = this._selected();
    if (id === 'island') {
      this.islandTargetId = isBlob(selected) ? selected.id : null;
    } else {
      this.islandTargetId = null;
    }
    this.tool = toolFor(id);
    if (this.tool.kind === 'path') {
      const width = this.element.querySelector('#sdm-map-path-width');
      if (width) width.value = this.tool.width;
    }
    if (id !== 'pointer') {
      this.selectedIds.clear();
      this.editBezier = false;
      this.activeHoleId = null;
    }
    this._updateToolUi();
    this._syncInspector();
    this._updateBezierButton();
    this._renderSelection();
  }

  _updateToolUi() {
    if (!this.element) return;
    for (const button of this.element.querySelectorAll('[data-tool]')) {
      const active = button.dataset.tool === this.tool.id;
      button.classList.toggle('active', active);
      button.setAttribute('aria-pressed', String(active));
    }
    const status = this.element.querySelector('#sdm-map-tool-status');
    if (status) status.textContent = game.i18n.localize(this.tool.label);
  }

  _updateBezierButton() {
    if (!this.element) return;
    const button = this.element.querySelector('#sdm-map-bezier');
    if (!button) return;
    const selected = this._selected();
    const canEdit = this.selectedIds.size === 1 && this._canEditShape(selected);
    button.disabled = !canEdit;
    button.setAttribute('aria-pressed', String(this.editBezier));
    button.textContent = game.i18n.format('SDM.MapEditor.BezierState', {
      state: game.i18n.localize(this.editBezier ? 'SDM.MapEditor.On' : 'SDM.MapEditor.Off')
    });
    const unlink = this.element.querySelector('#sdm-map-unlink');
    if (unlink) unlink.disabled = !canEdit || selected?.type !== 'path';
  }

  _updateStatus() {
    if (!this.element) return;
    const count = this.selectedIds.size;
    const selected = this._selected();
    const selectionStatus = this.element.querySelector('#sdm-map-selection-status');
    if (selectionStatus) {
      selectionStatus.textContent =
        count === 0
          ? game.i18n.localize('SDM.MapEditor.NoSelection')
          : count === 1
            ? this._typeLabel(selected)
            : game.i18n.format('SDM.MapEditor.SelectedCount', { count });
    }
    const stats = this.element.querySelector('#sdm-map-stats');
    if (stats) {
      stats.textContent = `${this.doc?.elements.length ?? 0} ${game.i18n.localize('SDM.MapEditor.Elements')} · ${this.doc?.width ?? 0} × ${this.doc?.height ?? 0} px`;
    }
    const undo = this.element.querySelector('#sdm-map-undo');
    const redo = this.element.querySelector('#sdm-map-redo');
    if (undo) {
      undo.disabled = !this.history.length;
      undo.title = this.history.length
        ? game.i18n.format('SDM.MapEditor.UndoAction', { action: this._historyLabel(this.history.at(-1)) })
        : game.i18n.localize('SDM.MapEditor.Undo');
    }
    if (redo) {
      redo.disabled = !this.future.length;
      redo.title = this.future.length
        ? game.i18n.format('SDM.MapEditor.RedoAction', { action: this._historyLabel(this.future.at(-1)) })
        : game.i18n.localize('SDM.MapEditor.Redo');
    }
    const duplicate = this.element.querySelector('#sdm-map-duplicate');
    const remove = this.element.querySelector('#sdm-map-delete');
    if (duplicate) duplicate.disabled = count === 0;
    if (remove) remove.disabled = count === 0;
    const clear = this.element.querySelector('#sdm-map-clear');
    if (clear) clear.disabled = !(this.doc?.elements.length);
    this._updateBezierButton();
  }

  _historyLabel(entry) {
    return game.i18n.localize(entry?.label ?? 'SDM.MapEditor.History.edit');
  }

  _updateThemeButtons() {
    if (!this.element) return;
    for (const button of this.element.querySelectorAll('[data-theme]')) {
      button.classList.toggle('active', button.dataset.theme === this.doc.theme);
    }
  }

  _setTheme(id) {
    if (!isTheme(id) || id === this.doc.theme) return;
    const before = snapshot(this.doc);
    this.doc.theme = id;
    this._commitBefore(before, 'SDM.MapEditor.History.theme');
    applyThemeCss(this.root, id);
    this._updateThemeButtons();
    this._syncInspector();
    this._markDirtyImage();
    this._render();
    this._scheduleSave();
  }

  _applySize() {
    const width = Math.round(number(this.element.querySelector('#sdm-map-width')?.value, this.doc.width));
    const height = Math.round(number(this.element.querySelector('#sdm-map-height')?.value, this.doc.height));
    if (width < 400 || height < 400 || width > 8192 || height > 8192) {
      ui.notifications.warn(game.i18n.localize('SDM.MapEditor.SizeRange'));
      return;
    }
    if (mapSizeProblem({ width, height })) {
      ui.notifications.warn(game.i18n.localize('SDM.MapEditor.SizeTooLarge'));
      return;
    }
    const before = snapshot(this.doc);
    this.doc.width = width;
    this.doc.height = height;
    this._commitBefore(before, 'SDM.MapEditor.History.size');
    this._markDirtyImage();
    this._syncFromDoc();
    this._fitWidth();
    this._render();
    this._scheduleSave();
    ui.notifications.info(
      game.i18n.format('SDM.MapEditor.SizeChanged', { width: width.toLocaleString(), height: height.toLocaleString() })
    );
  }

  /* -------------------------------------------- */
  /*  Layers                                      */
  /* -------------------------------------------- */

  _commitLayerChange(fn, dirty = false) {
    const before = snapshot(this.doc);
    fn();
    this._commitBefore(before, 'SDM.MapEditor.History.layer');
    if (dirty) this._markDirtyImage();
    this._syncInspector();
    this._render();
    this._scheduleSave();
  }

  _setActiveLayer(layerId) {
    if (!this.doc.layers.some(layer => layer.id === layerId)) return;
    this.doc.activeLayerId = layerId;
    this._scheduleSave();
    this._syncLayerList();
    this._syncInspector();
    this._render();
  }

  _toggleLayerVisible(layer) {
    this._commitLayerChange(() => {
      layer.visible = !layer.visible;
      if (!layer.visible) {
        this._clearSelectedLayer(layer.id);
        if (this.doc.activeLayerId === layer.id) {
          const next = this._nextUsableLayer();
          if (next) this.doc.activeLayerId = next.id;
        }
      }
    }, true);
  }

  _toggleLayerLock(layer) {
    this._commitLayerChange(() => {
      layer.locked = !layer.locked;
      if (layer.locked) {
        this._clearSelectedLayer(layer.id);
        if (this.doc.activeLayerId === layer.id) {
          const next = this._nextUsableLayer();
          if (next) this.doc.activeLayerId = next.id;
        }
      }
    });
  }

  _moveLayer(layerId, offset) {
    const index = this.doc.layers.findIndex(layer => layer.id === layerId);
    const next = index + offset;
    if (index < 0 || next < 0 || next >= this.doc.layers.length) return;
    this._commitLayerChange(() => {
      const [layer] = this.doc.layers.splice(index, 1);
      this.doc.layers.splice(next, 0, layer);
    });
  }

  /** Hide or lock a single element from the object list. */
  _toggleElementFlag(id, key) {
    if (!['hidden', 'locked'].includes(key)) return;
    const element = this.doc?.elements.find(item => item.id === id);
    if (!element) return;
    this._commitAction(() => {
      element[key] = !element[key];
      if (element[key]) this.selectedIds.delete(element.id);
    }, 'SDM.MapEditor.History.edit');
    this._syncInspector();
    this._updateBezierButton();
  }

  /** Show a single layer; a second click (or clicking another) restores what was visible. */
  _isolateLayer(layerId) {
    const layer = this.doc.layers.find(item => item.id === layerId);
    if (!layer) return;
    if (this.layerIsolation) {
      const saved = this.layerIsolation;
      this.layerIsolation = null;
      this._commitLayerChange(() => {
        for (const item of this.doc.layers) {
          const entry = saved.find(savedItem => savedItem.id === item.id);
          if (entry) item.visible = entry.visible;
        }
      }, true);
      return;
    }
    this.layerIsolation = this.doc.layers.map(item => ({ id: item.id, visible: item.visible !== false }));
    this._commitLayerChange(() => {
      for (const item of this.doc.layers) item.visible = item.id === layerId;
      this.doc.activeLayerId = layerId;
      for (const element of this.doc.elements) {
        if (element.layerId !== layerId) this.selectedIds.delete(element.id);
      }
    }, true);
  }

  async _addLayer() {
    const defaultName = game.i18n.format('SDM.MapEditor.LayerName', { number: this.doc.layers.length + 1 });
    const name = await foundry.applications.api.DialogV2.prompt({
      window: { title: game.i18n.localize('SDM.MapEditor.AddLayer'), icon: 'fa-solid fa-layer-group' },
      content: `
        <div class="form-group">
          <label>${game.i18n.localize('SDM.MapEditor.Field.LayerName')}</label>
          <div class="form-fields"><input name="name" type="text" value="${foundry.utils.escapeHTML(defaultName)}"></div>
        </div>`,
      ok: {
        label: game.i18n.localize('SDM.MapEditor.AddLayer'),
        icon: 'fa-solid fa-plus',
        callback: (event, button) => button.form.elements.name.value.trim()
      },
      rejectClose: false
    });
    if (!name) return;
    const layer = {
      id: newId(),
      name: name.slice(0, 80) || defaultName,
      visible: true,
      locked: false
    };
    this._commitLayerChange(() => {
      this.doc.layers.push(layer);
      this.doc.activeLayerId = layer.id;
    });
  }

  async _renameLayer(layerId) {
    const layer = this.doc.layers.find(item => item.id === layerId);
    if (!layer) return;
    const name = await foundry.applications.api.DialogV2.prompt({
      window: { title: game.i18n.localize('SDM.MapEditor.RenameLayer'), icon: 'fa-solid fa-pen' },
      content: `
        <div class="form-group">
          <label>${game.i18n.localize('SDM.MapEditor.Field.LayerName')}</label>
          <div class="form-fields"><input name="name" type="text" value="${foundry.utils.escapeHTML(layer.name)}"></div>
        </div>`,
      ok: {
        label: game.i18n.localize('SDM.MapEditor.RenameLayer'),
        icon: 'fa-solid fa-check',
        callback: (event, button) => button.form.elements.name.value.trim()
      },
      rejectClose: false
    });
    if (!name) return;
    this._commitLayerChange(() => {
      layer.name = name.slice(0, 80) || layer.name;
    });
  }

  async _deleteLayer(layerId) {
    if (this.doc.layers.length <= 1) {
      ui.notifications.warn(game.i18n.localize('SDM.MapEditor.LayerLast'));
      return;
    }
    const layer = this.doc.layers.find(item => item.id === layerId);
    if (!layer) return;
    const fallback = this.doc.layers.find(item => item.id !== layer.id);
    const count = this.doc.elements.filter(element => element.layerId === layer.id).length;
    const choice = await foundry.applications.api.DialogV2.wait({
      window: { title: game.i18n.localize('SDM.MapEditor.DeleteLayerTitle'), icon: 'fa-solid fa-trash' },
      content: `<p>${game.i18n.format('SDM.MapEditor.DeleteLayerChoice', { count })}</p>`,
      buttons: [
        {
          action: 'move',
          label: game.i18n.format('SDM.MapEditor.MoveToLayer', {
            name: foundry.utils.escapeHTML(fallback.name)
          }),
          icon: 'fa-solid fa-arrow-right',
          default: true
        },
        {
          action: 'delete-all',
          label: game.i18n.localize('SDM.MapEditor.DeleteLayerElements'),
          icon: 'fa-solid fa-trash'
        },
        {
          action: 'cancel',
          label: game.i18n.localize('SDM.MapEditor.Cancel'),
          icon: 'fa-solid fa-xmark'
        }
      ],
      rejectClose: false
    });
    if (!choice || choice === 'cancel') return;
    this._commitLayerChange(() => {
      this._clearSelectedLayer(layer.id);
      if (choice === 'delete-all') {
        this.doc.elements = this.doc.elements.filter(element => element.layerId !== layer.id);
      } else {
        for (const element of this.doc.elements) {
          if (element.layerId === layer.id) element.layerId = fallback.id;
        }
      }
      this.doc.layers = this.doc.layers.filter(item => item.id !== layer.id);
      if (this.doc.activeLayerId === layer.id) this.doc.activeLayerId = fallback.id;
    }, true);
  }

  /* -------------------------------------------- */
  /*  Baked image                                 */
  /* -------------------------------------------- */

  _updateImageStatus() {
    const status = this.element?.querySelector('#sdm-map-image-status');
    if (!status) return;
    if (this.busy) {
      status.textContent = game.i18n.localize('SDM.MapEditor.Baking');
      return;
    }
    if (!this.doc?.bake?.path) {
      status.textContent = game.i18n.localize('SDM.MapEditor.ImageNotBaked');
      return;
    }
    if (this.dirtyImage || this.doc.bake.dirty || this.doc.bake.theme !== this.doc.theme) {
      status.textContent = game.i18n.localize('SDM.MapEditor.ImageOutOfDate');
      return;
    }
    status.textContent = game.i18n.localize('SDM.MapEditor.ImageUpToDate');
  }

  _setBaking(busy) {
    this.busy = busy;
    for (const id of ['sdm-map-bake', 'sdm-map-update-image', 'sdm-map-save-version', 'sdm-map-save']) {
      const button = this.element?.querySelector(`#${id}`);
      if (button) button.disabled = busy;
    }
    this._updateImageStatus();
  }

  async _onSave() {
    await this._saveNow();
    if (
      this.doc.bake.autoUpdate &&
      this.doc.bake.target &&
      (this.dirtyImage || this.doc.bake.dirty || this.doc.bake.theme !== this.doc.theme)
    ) {
      await this._updateImage();
      return;
    }
    ui.notifications.info(game.i18n.localize('SDM.MapEditor.Saved'));
  }

  async _updateImage() {
    const target = this.doc.bake?.target;
    if (!target) return this._openBakeDialog();
    return this._bakeAndApply({
      target: target.type,
      format: this.doc.bake.format,
      quality: this.doc.bake.quality,
      scale: this.doc.bake.scale,
      transparent: this.doc.bake.transparent,
      resizeScene: false,
      useGrid: false,
      autoUpdate: this.doc.bake.autoUpdate
    });
  }

  /** Explicitly keep a numbered copy; ordinary saves only overwrite the current image. */
  async _saveVersion() {
    if (this.busy || !this.doc) return;
    const type = this.doc.bake?.target?.type;
    return this._bakeAndApply({
      target: ['background', 'tile'].includes(type) ? type : 'none',
      format: this.doc.bake.format,
      quality: this.doc.bake.quality,
      scale: this.doc.bake.scale,
      transparent: this.doc.bake.transparent,
      resizeScene: false,
      useGrid: false,
      autoUpdate: this.doc.bake.autoUpdate,
      snapshot: true
    });
  }

  async _resizeSceneToMap() {
    if (!this.scene || !this.doc) return;
    if (this.scene.width === this.doc.width && this.scene.height === this.doc.height) return;
    const l = key => game.i18n.localize(`SDM.MapEditor.${key}`);
    const confirmed = await foundry.applications.api.DialogV2.confirm({
      window: {
        title: l('ResizeSceneTitle'),
        icon: 'fa-solid fa-expand'
      },
      content: `<p>${game.i18n.format('SDM.MapEditor.ResizeSceneConfirm', {
        sceneWidth: this.scene.width,
        sceneHeight: this.scene.height,
        mapWidth: this.doc.width,
        mapHeight: this.doc.height
      })}</p><p class="hint">${l('ResizeSceneHint')}</p>`,
      yes: {
        label: l('ResizeScene'),
        icon: 'fa-solid fa-expand'
      },
      no: { label: l('Cancel') },
      rejectClose: false
    });
    if (!confirmed) return;
    try {
      await this.scene.update({
        width: this.doc.width,
        height: this.doc.height,
        'grid.size': this.doc.grid.size
      });
      this._syncFromDoc();
      this._render();
      this._updateImageStatus();
      ui.notifications.info(l('ResizeSceneDone'));
    } catch (error) {
      console.error('SDM | Map editor: could not resize the scene', error);
      ui.notifications.error(
        game.i18n.format('SDM.MapEditor.ResizeSceneFailed', {
          error: error?.message ?? String(error)
        })
      );
    }
  }

  async _openBakeDialog() {
    const l = key => game.i18n.localize(`SDM.MapEditor.${key}`);
    const target = this.doc.bake?.target?.type ?? 'background';
    const sceneWidth = this.scene?.width ?? this.doc.width;
    const sceneHeight = this.scene?.height ?? this.doc.height;
    const sizeMismatch = sceneWidth !== this.doc.width || sceneHeight !== this.doc.height;
    const resizeHint = sizeMismatch
      ? `<p class="hint" id="sdm-map-bake-aspect-hint">${game.i18n.format(
          'SDM.MapEditor.BakeAspectWarning',
          {
            sceneWidth,
            sceneHeight,
            mapWidth: this.doc.width,
            mapHeight: this.doc.height
          }
        )}</p>`
      : '';
    let preview = '';
    try {
      const scale = Math.min(1, 360 / this.doc.width, 240 / this.doc.height);
      const canvas = createBakeCanvas(this.doc, this.doc.theme, {
        transparent: this.doc.bake.transparent,
        scale
      });
      preview = canvas.toDataURL('image/webp', 0.85);
    } catch (error) {
      console.warn('SDM | Map editor: could not render the bake preview', error);
    }
    const content = `
      ${preview ? `<img class="sdm-map-bake-preview" src="${preview}" alt="">` : ''}
      <div class="form-group">
        <label>${l('BakeUseAs')}</label>
        <div class="form-fields">
          <select name="target">
            <option value="background" ${target === 'background' ? 'selected' : ''}>${l('BakeTarget.background')}</option>
            <option value="tile" ${target === 'tile' ? 'selected' : ''}>${l('BakeTarget.tile')}</option>
            <option value="share">${l('BakeTarget.share')}</option>
            <option value="none">${l('BakeTarget.none')}</option>
          </select>
        </div>
      </div>
      <div class="form-group">
        <label>${l('BakeTilePlacement')}</label>
        <div class="form-fields">
          <select name="tilePlacement">
            <option value="center">${l('TileCenter')}</option>
            <option value="top-left">${l('TileTopLeft')}</option>
          </select>
        </div>
      </div>
      <div class="form-group">
        <label>${l('BakeFormat')}</label>
        <div class="form-fields">
          <select name="format">
            <option value="webp" ${this.doc.bake.format !== 'png' ? 'selected' : ''}>WebP</option>
            <option value="png" ${this.doc.bake.format === 'png' ? 'selected' : ''}>PNG</option>
          </select>
        </div>
      </div>
      <div class="form-group">
        <label>${l('BakeQuality')}</label>
        <div class="form-fields">
          <input type="range" name="quality" min="0.5" max="1" step="0.01" value="${this.doc.bake.quality}">
        </div>
      </div>
      <div class="form-group">
        <label>${l('BakeScale')}</label>
        <div class="form-fields">
          <select name="scale">
            <option value="1" ${this.doc.bake.scale === 1 ? 'selected' : ''}>${l('BakeScale1')}</option>
            <option value="2" ${this.doc.bake.scale !== 1 && this.doc.bake.scale !== 3 ? 'selected' : ''}>${l('BakeScale2')}</option>
            <option value="3" ${this.doc.bake.scale === 3 ? 'selected' : ''}>${l('BakeScale3')}</option>
          </select>
        </div>
      </div>
      <label class="checkbox"><input type="checkbox" name="transparent" ${this.doc.bake.transparent ? 'checked' : ''}> ${l('BakeTransparent')}</label>
      <label class="checkbox"><input type="checkbox" name="resize" ${sizeMismatch ? 'checked' : ''}> ${l('BakeResize')}</label>
      <label class="checkbox"><input type="checkbox" name="grid" ${Number(this.scene.grid?.size) !== Number(this.doc.grid.size) ? 'checked' : ''}> ${l('BakeGrid')}</label>
      <label class="checkbox"><input type="checkbox" name="autoUpdate" ${this.doc.bake.autoUpdate ? 'checked' : ''}> ${l('AutoUpdate')}</label>
      <label class="checkbox"><input type="checkbox" name="snapshot"> ${l('BakeSnapshot')}</label>
      <p class="hint">${l('BakeScaleHint')}</p>
      <p class="hint">${l('BakeHint')}</p>
      <p class="hint">${l('BakeVersionHint')}</p>
      <p class="hint">${l('BakeResizeHint')}</p>
      ${resizeHint}`;
    const data = await foundry.applications.api.DialogV2.prompt({
      window: { title: l('BakeTitle'), icon: 'fa-solid fa-image' },
      position: { width: 520 },
      content,
      modal: true,
      rejectClose: false,
      render: (event, dialog) => {
        const root = dialog?.element ?? event?.target?.element;
        const select = root?.querySelector('[name="target"]');
        if (!select) return;
        const hint = root.querySelector('#sdm-map-bake-aspect-hint');
        const resize = root.querySelector('[name="resize"]');
        const update = () => {
          const background = select.value === 'background';
          if (hint) hint.style.display = background ? '' : 'none';
          if (resize) resize.disabled = !background;
        };
        select.addEventListener('change', update);
        update();
      },
      ok: {
        label: l('Bake'),
        icon: 'fa-solid fa-image',
        callback: (event, button) => {
          const form = button.form;
          return {
            target: form.elements.target.value,
            format: form.elements.format.value,
            quality: Number(form.elements.quality.value),
            scale: Number(form.elements.scale.value),
            tilePlacement: form.elements.tilePlacement.value,
            transparent: form.elements.transparent.checked,
            resizeScene: form.elements.resize.checked,
            useGrid: form.elements.grid.checked,
            autoUpdate: form.elements.autoUpdate.checked,
            snapshot: form.elements.snapshot.checked
          };
        }
      }
    });
    if (!data) return;
    return this._bakeAndApply(data);
  }

  async _openBakeVersions() {
    const l = key => game.i18n.localize(`SDM.MapEditor.${key}`);
    const escape = foundry.utils.escapeHTML;
    const directory = mapDirectory(this.doc, this.scene);
    const currentPath = this.doc.bake?.path ?? null;
    let files = [];
    try {
      const listing = await foundry.applications.apps.FilePicker.implementation.browse('data', directory);
      const versionOf = file => Number(file.match(/map-v(\d+)\./i)?.[1] ?? 0);
      files = (listing?.files ?? [])
        .filter(file => /map-v\d+\.(webp|png)$/i.test(file))
        .sort((a, b) => versionOf(b) - versionOf(a));
    } catch (error) {
      console.warn('SDM | Map editor: could not list the baked versions', error);
    }
    const versions = files.filter(file => file !== currentPath);
    const hasState = path => {
      const version = path.match(/map-v(\d+)\./i)?.[1];
      return !!(version && this.doc.versionStates?.[version]);
    };
    const row = (path, withRestore) => {
      const badge = withRestore
        ? `<span class="sdm-map-version-state ${hasState(path) ? 'has-state' : 'image-only'}">${l(hasState(path) ? 'VersionHasState' : 'VersionImageOnly')}</span>`
        : '';
      return `<li class="sdm-map-version-row">
        <span class="sdm-map-version-name">${escape(path.split('/').pop())} ${badge}</span>
        <span class="sdm-map-version-actions">
          <button type="button" data-version-action="preview" data-version-path="${escape(path)}">${l('VersionPreview')}</button>
          ${withRestore ? `<button type="button" data-version-action="restore" data-version-path="${escape(path)}">${l('VersionRestore')}</button>` : ''}
        </span>
      </li>`;
    };
    const rows = versions.map(path => row(path, true)).join('');
    await foundry.applications.api.DialogV2.wait({
      window: { title: l('Versions'), icon: 'fa-solid fa-clock-rotate-left' },
      classes: ['sdm-map-versions-dialog'],
      position: { width: 520 },
      content: `<p>${l('VersionsHint')}</p><p class="notes">${escape(directory)}</p>
        <h3>${l('CurrentImage')}</h3>
        ${currentPath ? `<ul>${row(currentPath, false)}</ul>` : `<p>${l('ImageNotBaked')}</p>`}
        <h3>${l('SavedVersions')}</h3>
        ${versions.length ? `<ul>${rows}</ul>` : `<p>${l('NoSavedVersions')}</p>`}`,
      buttons: [{ action: 'close', label: l('Close'), icon: 'fa-solid fa-check', default: true }],
      rejectClose: false,
      render: (event, dialog) => {
        const root = dialog?.element ?? event?.target?.element;
        if (!root) return;
        for (const button of root.querySelectorAll('[data-version-action]')) {
          button.addEventListener('click', async () => {
            const path = button.dataset.versionPath;
            if (button.dataset.versionAction === 'preview') this._previewVersion(path);
            else {
              button.disabled = true;
              try {
                await this._restoreVersion(path, dialog);
              } finally {
                button.disabled = false;
              }
            }
          });
        }
      }
    });
  }

  _previewVersion(path) {
    const popout = new foundry.applications.apps.ImagePopout({
      src: path,
      window: { title: path.split('/').pop() }
    });
    popout.render({ force: true });
  }

  async _restoreVersion(path, dialog) {
    if (this.busy) return;
    const target = ['background', 'tile'].includes(this.doc.bake?.target?.type)
      ? this.doc.bake.target.type
      : null;
    if (!target) {
      ui.notifications.warn(game.i18n.localize('SDM.MapEditor.VersionNoTarget'));
      return;
    }
    const version = path.match(/map-v(\d+)\./i)?.[1] ?? null;
    const saved = version ? this.doc.versionStates?.[version] : null;
    // Its editable state: from its file, or kept in the Level by older maps (none: image only)
    const state = saved ? saved.state ?? (saved.file ? await loadVersionState(saved.file) : null) : null;
    if (saved && !state) ui.notifications.warn(game.i18n.localize('SDM.MapEditor.VersionStateMissing'));
    const entry = state ? { ...saved, state } : null;
    if (entry) {
      const confirmed = await foundry.applications.api.DialogV2.confirm({
        window: {
          title: game.i18n.localize('SDM.MapEditor.VersionRestore'),
          icon: 'fa-solid fa-clock-rotate-left'
        },
        content: `<p>${game.i18n.format('SDM.MapEditor.VersionRestoreConfirm', {
          name: foundry.utils.escapeHTML(path.split('/').pop())
        })}</p>`,
        yes: {
          label: game.i18n.localize('SDM.MapEditor.VersionRestore'),
          icon: 'fa-solid fa-rotate-left'
        },
        no: { label: game.i18n.localize('SDM.MapEditor.Cancel') },
        rejectClose: false
      });
      if (!confirmed) return;
    }
    this._setBaking(true);
    try {
      const extension = path.split('.').pop().toLowerCase() === 'png' ? 'png' : 'webp';
      const response = await fetch(path);
      if (!response.ok) throw new Error(`${response.status} ${response.statusText}`);
      const blob = await response.blob();
      const mime = extension === 'png' ? 'image/png' : 'image/webp';
      const file = new File([blob], `map.${extension}`, { type: mime });
      const upload = await foundry.applications.apps.FilePicker.implementation.upload(
        'data',
        mapDirectory(this.doc, this.scene),
        file,
        {},
        { notify: false }
      );
      if (!upload?.path) throw new Error('upload failed');
      const result = {
        path: upload.path,
        src: `${upload.path}?v=${Date.now()}`,
        format: entry?.bake?.format ?? extension,
        quality: entry?.bake?.quality ?? this.doc.bake.quality,
        scale: entry?.bake?.scale ?? this.doc.bake.scale,
        transparent: entry?.bake?.transparent ?? this.doc.bake.transparent,
        theme:
          entry?.bake?.theme ?? entry?.state?.theme ?? this.doc.bake.theme ?? this.doc.theme
      };
      const applied = await applyBakeTarget(this.doc, this.scene, result, {
        target,
        levelId: this.level?.id ?? this.scene.initialLevel?.id ?? null,
        tileId: this.doc.bake?.target?.tileId ?? null
      });
      const bake = {
        ...this.doc.bake,
        path: result.path,
        format: result.format,
        quality: result.quality,
        scale: result.scale,
        transparent: result.transparent,
        theme: result.theme,
        dirty: false,
        target: applied.target ?? this.doc.bake.target
      };
      if (entry) {
        this._commitBefore(snapshot(this.doc), 'SDM.MapEditor.History.restore');
        this.doc = normalizeMap(
          { ...entry.state, bake, versionStates: this.doc.versionStates ?? {} },
          this.scene
        );
        this.selectedIds.clear();
        this.editBezier = false;
        this.drawSession = null;
        this.manipulation = null;
        this.marquee = null;
        this.pan = null;
        this.inspectorBefore = null;
        this.objectListSignature = null;
        this.dirtyImage = false;
        this._syncFromDoc();
        this._syncLayerList();
        this._syncObjectList();
        this._syncInspector();
        this._updateBezierButton();
        this._render();
        this._fitWidth();
        await this._saveNow();
        ui.notifications.info(game.i18n.localize('SDM.MapEditor.VersionRestored'));
      } else {
        this.doc.bake = bake;
        this.dirtyImage = false;
        await this._saveNow();
        this._syncFromDoc();
        this._updateImageStatus();
        ui.notifications.warn(game.i18n.localize('SDM.MapEditor.VersionImageOnlyRestored'));
      }
      dialog?.close?.();
    } catch (error) {
      console.error('SDM | Map editor: could not restore the version', error);
      ui.notifications.error(
        game.i18n.format('SDM.MapEditor.VersionRestoreFailed', {
          error: error?.message ?? String(error)
        })
      );
    } finally {
      this._setBaking(false);
    }
  }

  async _bakeAndApply(options) {
    if (this.busy) return;
    const scale = [1, 2, 3].includes(Number(options.scale))
      ? Number(options.scale)
      : (this.doc.bake?.scale ?? 2);
    const problem = mapSizeProblem(this.doc, scale);
    if (problem) {
      ui.notifications.error(game.i18n.localize('SDM.MapEditor.BakeTooLarge'));
      return;
    }
    if (options.target === 'background') {
      const existing = this.level?.background?.src?.split('?')[0];
      const ownImage =
        this.doc.bake?.target?.type === 'background' &&
        existing &&
        existing === this.doc.bake.path?.split('?')[0];
      if (existing && !ownImage) {
        const confirmed = await foundry.applications.api.DialogV2.confirm({
          window: {
            title: game.i18n.localize('SDM.MapEditor.ReplaceBackgroundTitle'),
            icon: 'fa-solid fa-image'
          },
          content: `<p>${game.i18n.localize('SDM.MapEditor.ReplaceBackgroundConfirm')}</p>`,
          yes: {
            label: game.i18n.localize('SDM.MapEditor.ReplaceBackground'),
            icon: 'fa-solid fa-image'
          },
          no: { label: game.i18n.localize('SDM.MapEditor.Cancel') },
          rejectClose: false
        });
        if (!confirmed) return;
      }
    }
    this._setBaking(true);
    const revision = this.revision;
    try {
      const result = await bakeMap(this.doc, this.scene, {
        format: options.format,
        quality: options.quality,
        scale,
        transparent: options.transparent,
        snapshot: !!options.snapshot
      });
      const applied = await applyBakeTarget(this.doc, this.scene, result, {
        target: options.target,
        resizeScene: options.resizeScene,
        useGrid: options.useGrid,
        tilePlacement: options.tilePlacement,
        levelId: this.level?.id ?? this.scene.initialLevel?.id ?? null,
        tileId: this.doc.bake?.target?.tileId ?? null
      });
      if (options.snapshot && result.snapshotPath) {
        // The editable state goes in a file next to the image; the Level keeps only where it is
        const file = await uploadVersionState(this.doc, this.scene, result.version, JSON.parse(snapshot(this.doc)));
        this.doc.versionStates = pruneVersionStates({
          ...(this.doc.versionStates ?? {}),
          [String(result.version)]: {
            savedAt: Date.now(),
            bake: {
              format: result.format,
              quality: result.quality,
              scale: result.scale,
              transparent: result.transparent,
              theme: result.theme
            },
            file
          }
        });
      }
      this.doc.bake = {
        version: result.version,
        path: result.path,
        theme: result.theme,
        format: result.format,
        quality: result.quality,
        scale: result.scale,
        transparent: result.transparent,
        autoUpdate: !!options.autoUpdate,
        dirty: this.revision !== revision,
        target: applied.target
      };
      this.dirtyImage = this.revision !== revision;
      await this._saveNow();
      this._syncFromDoc();
      this._updateImageStatus();
      ui.notifications.info(
        game.i18n.localize(options.snapshot ? 'SDM.MapEditor.VersionSaved' : 'SDM.MapEditor.Baked')
      );
    } catch (error) {
      console.error('SDM | Map editor: bake failed', error);
      if (error?.code === 'tile-missing') {
        this.doc.bake.target = null;
        await this._saveNow();
        this._updateImageStatus();
        ui.notifications.warn(game.i18n.localize('SDM.MapEditor.TileMissing'));
      } else {
        ui.notifications.error(
          game.i18n.format('SDM.MapEditor.BakeFailed', { error: error?.message ?? String(error) })
        );
      }
    } finally {
      this._setBaking(false);
    }
  }

  /* -------------------------------------------- */
  /*  Events                                      */
  /* -------------------------------------------- */

  _bindEvents() {
    this.abortController?.abort();
    this.abortController = new AbortController();
    const signal = this.abortController.signal;
    const on = (element, event, handler, options = {}) =>
      element?.addEventListener(event, handler, { signal, ...options });
    const field = id => this.element.querySelector(`#${id}`);

    on(this.canvas, 'pointerdown', event => this._onPointerDown(event));
    on(this.canvas, 'pointermove', event => this._onPointerMove(event));
    on(this.canvas, 'pointerup', event => this._onPointerUp(event));
    on(this.canvas, 'pointercancel', event => this._onPointerUp(event));
    on(this.canvas, 'dblclick', event => this._onDoubleClick(event));
    on(this.canvas, 'contextmenu', event => event.preventDefault());
    on(this.canvas, 'wheel', event => this._onWheel(event), { passive: false });
    on(window, 'keydown', event => this._onKeyDown(event), { capture: true });

    on(this.element.querySelector('#sdm-map-tool-palette'), 'click', event => {
      const button = event.target.closest('[data-tool]');
      if (button) this._setTool(button.dataset.tool);
    });

    on(this.element.querySelector('.sdm-map-theme-row'), 'click', event => {
      const button = event.target.closest('[data-theme]');
      if (button) this._setTheme(button.dataset.theme);
    });

    on(this.element.querySelector('#sdm-map-object-list'), 'click', event => {
      const row = event.target.closest('[data-object-id]');
      if (!row) return;
      const action = event.target.closest('[data-object-action]');
      if (action) {
        event.preventDefault();
        event.stopPropagation();
        this._toggleElementFlag(row.dataset.objectId, action.dataset.objectAction);
        return;
      }
      if (event.shiftKey) this._toggleSelection(row.dataset.objectId);
      else this._setSelection([row.dataset.objectId]);
      row.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    });
    on(this.element.querySelector('#sdm-map-object-list'), 'dblclick', event => {
      const row = event.target.closest('[data-object-id]');
      if (!row) return;
      this._setSelection([row.dataset.objectId]);
      row.scrollIntoView({ block: 'nearest', inline: 'nearest' });
      this._centerOnElement(row.dataset.objectId);
    });
    on(field('sdm-map-object-search'), 'input', event => {
      this.objectQuery = event.target.value ?? '';
      this._syncObjectList();
    });
    on(field('sdm-map-frame-selection'), 'click', () => this._frameSelection());
    on(this.viewport, 'scroll', () => this._syncMinimapWindow());
    on(this.canvas, 'pointerleave', () => this._updateCursor(null));
    const minimap = field('sdm-map-minimap-canvas');
    if (minimap) {
      const jump = event => {
        const rect = minimap.getBoundingClientRect();
        if (!rect.width || !rect.height || !this.doc) return;
        const fx = Math.max(0, Math.min(1, (event.clientX - rect.left) / rect.width));
        const fy = Math.max(0, Math.min(1, (event.clientY - rect.top) / rect.height));
        this._centerOnMapPoint(fx * this.doc.width, fy * this.doc.height);
      };
      on(minimap, 'pointerdown', event => {
        this.minimapDrag = true;
        minimap.setPointerCapture(event.pointerId);
        jump(event);
        event.preventDefault();
      });
      on(minimap, 'pointermove', event => {
        if (this.minimapDrag) jump(event);
      });
      on(minimap, 'pointerup', () => {
        this.minimapDrag = false;
      });
      on(minimap, 'pointercancel', () => {
        this.minimapDrag = false;
      });
    }

    on(field('sdm-map-layer-add'), 'click', () => this._addLayer());
    on(this.element.querySelector('#sdm-map-layer-list'), 'click', event => {
      const button = event.target.closest('[data-action]');
      const row = event.target.closest('[data-layer-id]');
      if (!button || !row) return;
      const layer = this.doc.layers.find(item => item.id === row.dataset.layerId);
      if (!layer) return;
      if (button.dataset.action === 'select') this._setActiveLayer(layer.id);
      else if (button.dataset.action === 'visible') this._toggleLayerVisible(layer);
      else if (button.dataset.action === 'lock') this._toggleLayerLock(layer);
      else if (button.dataset.action === 'up') this._moveLayer(layer.id, -1);
      else if (button.dataset.action === 'down') this._moveLayer(layer.id, 1);
      else if (button.dataset.action === 'isolate') this._isolateLayer(layer.id);
      else if (button.dataset.action === 'delete') this._deleteLayer(layer.id);
    });
    on(this.element.querySelector('#sdm-map-layer-list'), 'dblclick', event => {
      const name = event.target.closest('[data-action="select"]');
      const row = name?.closest('[data-layer-id]');
      if (row) this._renameLayer(row.dataset.layerId);
    });
    on(field('sdm-map-edit-layer'), 'change', event => {
      const layerId = event.target.value;
      if (!layerId) return;
      const elements = this._selectedElements();
      if (!elements.length) return;
      this._commitAction(() => {
        for (const element of elements) element.layerId = layerId;
      }, 'SDM.MapEditor.History.layer');
      this._setSelection([...this.selectedIds]);
    });

    on(field('sdm-map-undo'), 'click', () => this._undo());
    on(field('sdm-map-redo'), 'click', () => this._redo());
    on(field('sdm-map-duplicate'), 'click', () => this._duplicateSelected());
    on(field('sdm-map-delete'), 'click', () => this._removeSelected());
    on(field('sdm-map-clear'), 'click', () => this._clearMap());
    on(field('sdm-map-save'), 'click', () => this._onSave());
    on(field('sdm-map-export-json'), 'click', () => this._exportMapJson());
    on(field('sdm-map-import-json'), 'click', () => field('sdm-map-import-file')?.click());
    on(field('sdm-map-import-file'), 'change', event => this._importMapJson(event));
    on(field('sdm-map-load-demo'), 'click', () => this._loadDemoMap());
    on(field('sdm-map-update-image'), 'click', () => this._updateImage());
    on(field('sdm-map-resize-scene'), 'click', () => this._resizeSceneToMap());
    on(field('sdm-map-bake'), 'click', () => this._openBakeDialog());
    on(field('sdm-map-save-version'), 'click', () => this._saveVersion());
    on(field('sdm-map-versions'), 'click', () => this._openBakeVersions());
    on(field('sdm-map-auto-update'), 'change', event => {
      this.doc.bake.autoUpdate = !!event.target.checked;
      this._scheduleSave();
      this._updateImageStatus();
    });
    on(field('sdm-map-zoom-out'), 'click', () => {
      const center = this._viewportCenter();
      this._zoomAt(this.zoom / 1.2, center.x, center.y);
    });
    on(field('sdm-map-zoom-in'), 'click', () => {
      const center = this._viewportCenter();
      this._zoomAt(this.zoom * 1.2, center.x, center.y);
    });
    on(field('sdm-map-fit'), 'click', () => this._fitWidth());

    on(field('sdm-map-bezier'), 'click', () => {
      if (!this._canEditShape(this._selected())) return;
      this.editBezier = !this.editBezier;
      this._updateBezierButton();
      this._render();
    });
    on(field('sdm-map-unlink'), 'click', () => {
      const element = this._selected();
      if (!element || element.type !== 'path') return;
      this._commitAction(() => {
        delete element.startNodeId;
        delete element.endNodeId;
      }, 'SDM.MapEditor.History.edit');
      ui.notifications.info(game.i18n.localize('SDM.MapEditor.Unlinked'));
    });
    on(field('sdm-map-finish'), 'click', () => this._endDrawing());
    on(field('sdm-map-cancel'), 'click', () => {
      this.drawSession = null;
      this.hoverPoint = null;
      this._render();
    });

    on(field('sdm-map-snap'), 'change', event => {
      this.doc.settings.snapNodes = !!event.target.checked;
      this._scheduleSave();
      this._render();
    });
    on(field('sdm-map-snap-grid'), 'change', event => {
      this.doc.settings.snapGrid = !!event.target.checked;
      this._scheduleSave();
    });
    on(field('sdm-map-snap-anchors'), 'change', event => {
      this.doc.settings.snapAnchors = !!event.target.checked;
      this._scheduleSave();
    });
    on(field('sdm-map-click-draw'), 'change', event => {
      this.doc.settings.clickDraw = !!event.target.checked;
      this._scheduleSave();
    });

    on(field('sdm-map-apply-size'), 'click', () => this._applySize());
    on(field('sdm-map-preset'), 'change', event => {
      if (event.target.value === 'custom') return;
      const [width, height] = event.target.value.split('x').map(Number);
      const widthField = field('sdm-map-width');
      const heightField = field('sdm-map-height');
      if (widthField) widthField.value = width;
      if (heightField) heightField.value = height;
    });
    on(field('sdm-map-grid-size'), 'change', event => {
      const size = Math.max(8, Math.min(1000, number(event.target.value, this.doc.grid.size)));
      this.doc.grid.size = size;
      this._scheduleSave();
      this._renderOverlay();
    });
    on(field('sdm-map-grid-show'), 'change', event => {
      this.doc.grid.show = !!event.target.checked;
      this._scheduleSave();
      this._renderOverlay();
    });
    on(field('sdm-map-frame'), 'change', event => {
      this._commitAction(() => {
        this.doc.frame = !!event.target.checked;
      }, 'SDM.MapEditor.History.edit');
    });
    on(field('sdm-map-top-line'), 'change', event => {
      this._commitAction(() => {
        this.doc.topLine = !!event.target.checked;
      }, 'SDM.MapEditor.History.edit');
    });
    on(field('sdm-map-title'), 'change', event => {
      const before = snapshot(this.doc);
      this.doc.title = cleanTitle(event.target.value);
      this._commitBefore(before, 'SDM.MapEditor.History.edit');
      this._scheduleSave();
      event.target.value = this.doc.title;
    });

    on(field('sdm-map-deselect'), 'click', () => this._changeSelection(null));
    on(field('sdm-map-inspector-duplicate'), 'click', () => this._duplicateSelected());
    on(field('sdm-map-inspector-delete'), 'click', () => this._removeSelected());
    on(field('sdm-map-simplify'), 'click', () => this._simplifyPath());
    on(field('sdm-map-bring-front'), 'click', () => this._bringSelection('front'));
    on(field('sdm-map-send-back'), 'click', () => this._bringSelection('back'));
    on(field('sdm-map-edit-type'), 'change', event => {
      const type = event.target.value;
      this._modifySelected(element => {
        element.type = type;
        if (type === 'node') {
          element.labelPos = element.labelPos || 'right';
          element.roman = element.roman ?? '';
        }
        if (type === 'time') element.fill = element.fill ?? 0.25;
        if (type === 'compass') {
          element.style = element.style === 'ring' ? 'ring' : 'arrow';
          element.top = COMPASS_DIRECTIONS.includes(element.top) ? element.top : 'east';
          element.labels ??= { north: '', east: '', south: '', west: '' };
        }
        if (type === 'site') {
          element.shape = element.shape === 'square' ? 'square' : 'triangle';
        }
      });
      this._finishInspectorEdit();
      this._syncInspector();
    });
    for (const id of ['sdm-map-edit-text', 'sdm-map-edit-scale', 'sdm-map-edit-width', 'sdm-map-edit-fill']) {
      on(field(id), 'input', event => {
        const value = event.target.value;
        this._modifySelected(element => {
          if (id === 'sdm-map-edit-text') {
            element.text =
              element.type === 'siteLabel' ? cleanNote(value, element.text) : cleanLabel(value, element.text);
          } else if (id === 'sdm-map-edit-scale') element.scale = Math.max(0.5, Math.min(3, number(value, 1)));
          else if (id === 'sdm-map-edit-width') element.width = Math.max(1, Math.min(150, number(value, 3)));
          else element.fill = Math.max(0, Math.min(1, number(value, 0.25)));
        });
      });
      on(field(id), 'change', () => this._finishInspectorEdit());
    }
    on(field('sdm-map-edit-tracking'), 'input', event => {
      const value = Math.max(0, Math.min(20, number(event.target.value, 0)));
      this._modifySelected(element => {
        if (LABEL_TYPES.includes(element.type)) element.letterSpacing = value;
      });
    });
    on(field('sdm-map-edit-tracking'), 'change', () => this._finishInspectorEdit());
    for (const [id, key] of [
      ['sdm-map-edit-uppercase', 'uppercase'],
      ['sdm-map-edit-halo', 'halo']
    ]) {
      on(field(id), 'change', event => {
        this._modifySelected(element => {
          if (LABEL_TYPES.includes(element.type)) element[key] = !!event.target.checked;
        });
        this._finishInspectorEdit();
      });
    }
    on(field('sdm-map-edit-label-pos'), 'change', event => {
      this._modifySelected(element => {
        element.labelPos = event.target.value;
      });
      this._finishInspectorEdit();
    });
    on(this.element.querySelector('#sdm-map-marker-swatches'), 'click', event => {
      const button = event.target.closest('[data-marker-color]');
      if (!button) return;
      const color = MARKER_COLORS.includes(button.dataset.markerColor) ? button.dataset.markerColor : '';
      this._modifySelected(element => {
        if (['node', 'diamond', 'badge', 'time', 'site'].includes(element.type)) element.color = color;
      });
      this._finishInspectorEdit();
      this._syncInspector();
    });
    for (const direction of COMPASS_DIRECTIONS) {
      const id = `sdm-map-compass-${direction}`;
      on(field(id), 'input', event => {
        this._modifySelected(element => {
          if (element.type !== 'compass') return;
          element.labels = { ...(element.labels ?? {}), [direction]: cleanLabel(event.target.value, '') };
        });
      });
      on(field(id), 'change', () => this._finishInspectorEdit());
    }
    on(field('sdm-map-compass-top'), 'change', event => {
      this._modifySelected(element => {
        if (element.type === 'compass') element.top = COMPASS_DIRECTIONS.includes(event.target.value) ? event.target.value : 'east';
      });
      this._finishInspectorEdit();
    });
    on(field('sdm-map-compass-style'), 'change', event => {
      this._modifySelected(element => {
        if (element.type === 'compass') element.style = event.target.value === 'ring' ? 'ring' : 'arrow';
      });
      this._finishInspectorEdit();
    });
    on(field('sdm-map-edit-site-shape'), 'change', event => {
      this._modifySelected(element => {
        if (element.type === 'site') {
          element.shape = event.target.value === 'square' ? 'square' : 'triangle';
        }
      });
      this._finishInspectorEdit();
      this._syncInspector();
    });
    for (const id of ['sdm-map-edit-width-start', 'sdm-map-edit-width-end']) {
      on(field(id), 'input', () => {
        const start = Math.max(0.5, Math.min(150, number(field('sdm-map-edit-width-start')?.value, 3)));
        const end = Math.max(0.5, Math.min(150, number(field('sdm-map-edit-width-end')?.value, 3)));
        this._modifySelected(element => {
          if (element.type !== 'path') return;
          element.widths = taperWidths(element.points.length, start, end);
        });
      });
      on(field(id), 'change', () => this._finishInspectorEdit());
    }
    on(field('sdm-map-blob-style'), 'change', event => {
      const style = event.target.value;
      if (!WATER_STYLES.includes(style)) return;
      this._modifySelected(element => {
        if (!isBlob(element)) return;
        element.variant = style;
        if (style === 'pool' && element.color === 'natural') element.shoreWidth = 0;
        else if (!element.shoreWidth) element.shoreWidth = 4;
      });
      this._finishInspectorEdit();
      this._syncInspector();
    });
    on(this.element.querySelector('#sdm-map-water-swatches'), 'click', event => {
      const button = event.target.closest('[data-water-color]');
      if (!button) return;
      const color = button.dataset.waterColor;
      if (!WATER_COLORS.includes(color)) return;
      this._modifySelected(element => {
        if (isBlob(element)) {
          element.color = color;
          if (color !== 'natural' && !element.shoreWidth) element.shoreWidth = 4;
          if (color === 'natural' && element.variant === 'pool') element.shoreWidth = 0;
        } else if (isPath(element) && ['river', 'stream'].includes(element.variant)) {
          element.color = color;
        }
      });
      this._finishInspectorEdit();
      this._syncInspector();
    });
    on(field('sdm-map-blob-shore'), 'input', event => {
      const value = Math.max(0, Math.min(24, number(event.target.value, 0)));
      this._modifySelected(element => {
        if (isBlob(element)) element.shoreWidth = value;
      });
    });
    on(field('sdm-map-blob-shore'), 'change', () => this._finishInspectorEdit());
    on(field('sdm-map-blob-size'), 'input', event => {
      const element = this._selected();
      if (!isBlob(element)) return;
      const factor = Math.max(0.5, Math.min(2, number(event.target.value, 100) / 100));
      if (!this.blobResize || this.blobResize.id !== element.id) {
        const ctx = this.canvas.getContext('2d');
        const box = bounds(element, ctx);
        this.blobResize = {
          id: element.id,
          before: snapshot(this.doc),
          center: { x: box.x + box.w / 2, y: box.y + box.h / 2 },
          origin: clone(element)
        };
      }
      const { center, origin } = this.blobResize;
      element.points = scalePoints(origin.points, center, factor);
      element.holes = (origin.holes ?? []).map(hole => ({
        ...hole,
        points: scalePoints(hole.points, center, factor)
      }));
      this._requestRender();
    });
    on(field('sdm-map-blob-size'), 'change', event => {
      const resize = this.blobResize;
      this.blobResize = null;
      if (resize && snapshot(this.doc) !== resize.before) {
        this._commitBefore(resize.before);
        this._markDirtyImage();
        this._scheduleSave();
      }
      event.target.value = 100;
      this._syncInspector();
    });
    on(field('sdm-map-add-island'), 'click', () => this._startIslandDrawing());
    on(field('sdm-map-main-shape'), 'click', () => {
      const element = this._selected();
      if (!isBlob(element)) return;
      this.activeHoleId = null;
      this.editBezier = true;
      this._syncInspector();
      this._updateBezierButton();
      this._render();
    });
    on(field('sdm-map-island-list'), 'click', event => {
      const button = event.target.closest('[data-island-action]');
      if (!button) return;
      const element = this._selected();
      if (!isBlob(element)) return;
      const holeId = button.dataset.holeId;
      if (button.dataset.islandAction === 'edit') {
        this.activeHoleId = holeId;
        this.editBezier = true;
        this._syncInspector();
        this._updateBezierButton();
        this._render();
        return;
      }
      if (button.dataset.islandAction === 'remove') {
        const hole = element.holes?.find(item => item.id === holeId);
        if (!hole) return;
        this._commitAction(() => {
          element.holes = (element.holes ?? []).filter(item => item.id !== holeId);
          if (this.activeHoleId === holeId) this.activeHoleId = null;
        }, 'SDM.MapEditor.History.delete');
        this._syncInspector();
        this._updateBezierButton();
        ui.notifications.info(game.i18n.localize('SDM.MapEditor.IslandRemoved'));
      }
    });
    on(field('sdm-map-inspector-align-row'), 'click', event => {
      const button = event.target.closest('button');
      if (!button) return;
      if (button.dataset.align) this._alignSelection(button.dataset.align);
      else if (button.dataset.distribute) this._distributeSelection(button.dataset.distribute);
    });
    on(field('sdm-map-rotation-slider'), 'input', event => this._setRotation(number(event.target.value, 0)));
    on(field('sdm-map-rotation-number'), 'input', event => this._setRotation(number(event.target.value, 0)));
    for (const id of ['sdm-map-rotation-slider', 'sdm-map-rotation-number']) {
      on(field(id), 'change', () => this._finishInspectorEdit());
    }
    on(field('sdm-map-rotate-left'), 'click', () => {
      this._setRotation((this._selected()?.rotation || 0) - 15);
      this._finishInspectorEdit();
    });
    on(field('sdm-map-rotate-right'), 'click', () => {
      this._setRotation((this._selected()?.rotation || 0) + 15);
      this._finishInspectorEdit();
    });
    on(field('sdm-map-rotate-reset'), 'click', () => {
      this._setRotation(0);
      this._finishInspectorEdit();
    });
  }
}
