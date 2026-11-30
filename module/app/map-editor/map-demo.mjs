/**
 * A hand-built demo map that exercises the editor's tools: routes, contours, a lake with an
 * island, rivers merging into a sea, delta branches, compass, labels and all water colours.
 */

import { defaultMap, newElement, newId, normalizeMap } from './map-data.mjs';
import { softenAnchors } from './map-geometry.mjs';

const name = key =>
  globalThis.game?.i18n?.localize?.(`SDM.MapEditor.Demo.${key}`) ?? key;

export function createDemoMap(scene = null) {
  const doc = defaultMap({ width: 1360, height: 1100, grid: { size: 68 } });
  doc.title = name('Title');
  doc.theme = 'ultraviolet';
  doc.frame = true;
  doc.topLine = true;
  doc.grid = { size: 68, show: true };
  doc.settings = { snapNodes: true, snapGrid: false, snapAnchors: false, clickDraw: false };

  const layer = key => ({ id: newId(), name: name(key), visible: true, locked: false });
  const terrain = layer('LayerTerrain');
  const water = layer('LayerWater');
  const routes = layer('LayerRoutes');
  const labels = layer('LayerLabels');
  doc.layers = [terrain, water, routes, labels];
  doc.activeLayerId = terrain.id;

  const P = ([x, y]) => ({ x, y });
  const addPath = (variant, width, points, layerId, widths = null) => {
    const element = newElement('path', variant, 0, 0, { width, layerId });
    element.points = softenAnchors(points.map(P));
    element.widths = widths;
    doc.elements.push(element);
    return element;
  };

  const addBlob = (variant, color, points, layerId, { shoreWidth, holes = [] } = {}) => {
    const element = newElement('blob', variant, 0, 0, { layerId });
    element.variant = variant;
    element.color = color;
    element.shoreWidth = shoreWidth ?? (variant === 'pool' ? 0 : 4);
    element.points = softenAnchors(points.map(P), true);
    element.holes = holes.map(points => ({
      id: newId(),
      points: softenAnchors(points.map(P), true)
    }));
    doc.elements.push(element);
    return element;
  };

  const addSymbol = (type, x, y, options = {}) => {
    const element = newElement(type, type, x, y, { layerId: labels.id, ...options });
    Object.assign(element, options);
    doc.elements.push(element);
    return element;
  };

  // Mountains, old road and a highland pool.
  addPath('contourOrange', 2, [[70, 110], [230, 80], [390, 140], [520, 100]], terrain.id);
  addPath('contourPurple', 2, [[60, 160], [220, 130], [380, 190], [510, 150]], terrain.id);
  addPath('paleWay', 7, [[80, 260], [260, 280], [470, 300], [650, 280]], terrain.id);
  addBlob('pool', 'natural', [[660, 120], [860, 110], [900, 260], [760, 330], [640, 280]], terrain.id, {
    shoreWidth: 0
  });

  // Lake with an island.
  addBlob(
    'lake',
    'natural',
    [[120, 420], [380, 370], [560, 480], [500, 650], [260, 700], [100, 590]],
    water.id,
    {
      shoreWidth: 7,
      holes: [[[300, 480], [390, 460], [410, 540], [330, 570]]]
    }
  );

  // River into the lake, river out, then a delta into the sea.
  addPath('river', 30, [[60, 300], [180, 340], [300, 450]], water.id, [36, 28, 20]);
  addPath('river', 24, [[520, 610], [650, 700], [760, 780]], water.id, [28, 22, 16]);
  addBlob('sea', 'natural', [[1000, 600], [1300, 590], [1320, 1020], [1020, 1040]], water.id, {
    shoreWidth: 9
  });
  addPath('river', 14, [[760, 780], [900, 700], [1040, 740]], water.id, [16, 10, 5]);
  addPath('river', 12, [[760, 780], [920, 760], [1060, 800]], water.id, [14, 9, 4]);
  addPath('river', 10, [[760, 780], [940, 840], [1060, 900]], water.id, [12, 7, 3]);
  addBlob('marsh', 'natural', [[860, 500], [980, 490], [990, 570], [870, 580]], water.id, {
    shoreWidth: 4
  });

  // Colour showcase row.
  const swatches = [
    { color: 'wine', variant: 'lake', x: 80, label: 'Wine' },
    { color: 'lava', variant: 'lake', x: 220, label: 'Lava' },
    { color: 'frozen', variant: 'lake', x: 360, label: 'Frozen' },
    { color: 'radioactive', variant: 'lake', x: 500, label: 'Radiation' },
    { color: 'oil', variant: 'pool', x: 640, label: 'Oil' }
  ];
  for (const swatch of swatches) {
    addBlob(
      swatch.variant,
      swatch.color,
      [
        [swatch.x, 820],
        [swatch.x + 120, 820],
        [swatch.x + 120, 950],
        [swatch.x, 950]
      ],
      water.id,
      { shoreWidth: 5 }
    );
    addSymbol('region', swatch.x + 60, 990, {
      text: name(swatch.label),
      scale: 0.6
    });
  }

  // Routes and locations.
  const waystation = addSymbol('node', 520, 250, {
    text: name('Waystation'),
    roman: 'I',
    labelPos: 'right',
    scale: 0.9
  });
  const port = addSymbol('node', 980, 450, {
    text: name('Port'),
    roman: 'II',
    labelPos: 'right',
    scale: 0.9
  });
  const route = addPath('route', 3.5, [[520, 250], [680, 300], [800, 370], [980, 450]], routes.id);
  route.startNodeId = waystation.id;
  route.endNodeId = port.id;
  const pale = addPath('route2', 2.5, [[180, 230], [340, 230], [520, 250]], routes.id);
  pale.endNodeId = waystation.id;

  addSymbol('node', 700, 600, {
    text: name('Shrine'),
    roman: 'III',
    labelPos: 'below',
    scale: 0.8
  });
  addSymbol('compass', 1120, 220, { scale: 0.9, style: 'arrow' });
  addSymbol('label', 680, 70, { text: name('AtlasTitle'), scale: 1.35 });
  addSymbol('label', 320, 760, { text: name('VioletCoast'), scale: 1 });
  addSymbol('region', 260, 60, { text: name('AshenPeaks'), scale: 0.8 });
  addSymbol('region', 1140, 650, { text: name('SunkenSea'), scale: 0.8 });  addSymbol('badge', 700, 430, { text: '3', scale: 0.9 });
  addSymbol('diamond', 760, 470, { text: '4', scale: 0.9 });
  addSymbol('time', 1040, 500, { text: '07:15', scale: 0.9, fill: 0.35 });
  addSymbol('riverLabel', 210, 380, { text: name('Vell'), scale: 0.9, rotation: 15 });
  addSymbol('riverLabel', 1110, 870, { text: name('Delta'), scale: 0.8 });

  return normalizeMap(doc, scene);
}
