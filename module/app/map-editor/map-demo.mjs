/**
 * A tall travel map in the spirit of the reference: a single westward road, numbered stops,
 * week diamonds between stops, and a column of clocks showing when the purple haze clears.
 * All names and geography are original.
 */

import { defaultMap, newElement, newId, normalizeMap } from './map-data.mjs';
import { softenAnchors } from './map-geometry.mjs';

const name = key =>
  globalThis.game?.i18n?.localize?.(`SDM.MapEditor.Demo.${key}`) ?? key;

export function createDemoMap(scene = null) {
  const doc = defaultMap({ width: 1360, height: 2400, grid: { size: 68 } });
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
  const gm = layer('LayerGM');
  gm.visible = false;
  doc.layers = [terrain, water, routes, labels, gm];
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
  const addSymbol = (type, x, y, options = {}, layerId = labels.id) => {
    const element = newElement(type, type, x, y, { layerId, ...options });
    Object.assign(element, options);
    doc.elements.push(element);
    return element;
  };

  /* -------------------------------------------- */
  /*  Geography                                   */
  /* -------------------------------------------- */

  addBlob(
    'sea',
    'natural',
    [[0, 60], [360, 60], [420, 220], [320, 320], [120, 300], [0, 240]],
    water.id,
    { shoreWidth: 7 }
  );
  addPath(
    'river',
    24,
    [[260, 1200], [330, 1050], [420, 850], [500, 650], [440, 450], [360, 320]],
    water.id,
    [16, 18, 20, 22, 26, 30]
  );
  addBlob(
    'lake',
    'natural',
    [[150, 1200], [350, 1180], [380, 1360], [300, 1440], [170, 1400], [120, 1300]],
    water.id,
    {
      shoreWidth: 6,
      holes: [[[240, 1280], [300, 1260], [310, 1330], [250, 1350]]]
    }
  );
  addBlob(
    'marsh',
    'natural',
    [[140, 1560], [320, 1540], [360, 1720], [220, 1800], [120, 1700]],
    water.id,
    { shoreWidth: 4 }
  );
  addBlob(
    'pool',
    'natural',
    [[880, 880], [1120, 850], [1160, 1120], [980, 1220], [860, 1100]],
    terrain.id,
    { shoreWidth: 0 }
  );
  addPath('contourOrange', 2, [[80, 500], [200, 450], [300, 520], [380, 470]], terrain.id);
  addPath('contourPurple', 1.8, [[70, 560], [190, 510], [290, 580], [370, 530]], terrain.id);
  addPath('contourOrange', 1.8, [[80, 1980], [200, 1920], [320, 2000], [430, 1940]], terrain.id);
  addPath('contourPurple', 1.6, [[70, 2040], [190, 1980], [310, 2060], [420, 2000]], terrain.id);

  /* -------------------------------------------- */
  /*  Road and stops                              */
  /* -------------------------------------------- */

  const stops = [
    { key: 'AmberGate', x: 480, y: 220, labelPos: 'right', roman: 'I' },
    { key: 'Thornwatch', x: 800, y: 380, labelPos: 'left', roman: 'II' },
    { key: 'Saltbridge', x: 500, y: 620, labelPos: 'right', roman: 'III' },
    { key: 'HollowSpire', x: 860, y: 800, labelPos: 'left', roman: 'IV' },
    { key: 'MothMarket', x: 520, y: 1020, labelPos: 'right', roman: 'V' },
    { key: 'Greywater', x: 400, y: 1280, labelPos: 'left', roman: 'VI' },
    { key: 'SunkenSteps', x: 820, y: 1480, labelPos: 'right', roman: 'VII' },
    { key: 'CopperFlats', x: 500, y: 1680, labelPos: 'left', roman: 'VIII' },
    { key: 'LongKiln', x: 860, y: 1880, labelPos: 'right', roman: 'IX' },
    { key: 'Westreach', x: 600, y: 2120, labelPos: 'left', roman: 'X' }
  ];
  const nodes = stops.map(stop =>
    addSymbol('node', stop.x, stop.y, {
      text: name(stop.key),
      roman: stop.roman,
      labelPos: stop.labelPos,
      scale: 0.9
    })
  );
  const road = addPath(
    'route',
    3.5,
    stops.map(stop => [stop.x, stop.y]),
    routes.id
  );
  road.startNodeId = nodes[0].id;
  road.endNodeId = nodes[nodes.length - 1].id;

  const weeks = [
    [640, 300, '1'],
    [650, 500, '2'],
    [680, 710, '1'],
    [690, 910, '2'],
    [460, 1150, '1'],
    [610, 1380, '2'],
    [660, 1580, '1'],
    [680, 1780, '2'],
    [730, 2000, '3']
  ];
  for (const [x, y, text] of weeks) addSymbol('diamond', x, y, { text, scale: 0.7 });

  /* -------------------------------------------- */
  /*  Haze clocks                                 */
  /* -------------------------------------------- */

  const clockTimes = ['07:00', '08:00', '09:00', '10:00', '11:00', '12:00', '13:00', '14:00', '15:00'];
  clockTimes.forEach((time, index) => {
    addSymbol('time', 1260, 240 + index * 240, { text: time, scale: 0.75, fill: 0.3 });
  });

  /* -------------------------------------------- */
  /*  Labels, legend and compass                  */
  /* -------------------------------------------- */

  addSymbol('compass', 1080, 140, { scale: 0.6, style: 'arrow' });
  addSymbol('label', 680, 90, { text: name('Cartouche'), scale: 1.15 });
  addSymbol('region', 200, 180, { text: name('PaleSea'), scale: 0.6 });
  addSymbol('region', 220, 420, { text: name('IronHills'), scale: 0.6 });
  addSymbol('region', 1000, 1040, { text: name('DryBasin'), scale: 0.65 });
  addSymbol('region', 240, 1650, { text: name('Mire'), scale: 0.65 });
  addSymbol('riverLabel', 430, 850, { text: name('RiverSable'), scale: 0.7, rotation: -55 });
  addSymbol('label', 180, 2240, { text: name('LegendWeeks'), scale: 0.65 });
  addSymbol('label', 180, 2300, { text: name('LegendHaze'), scale: 0.6 });
  addSymbol('region', 980, 1120, { text: name('Secret'), scale: 0.6 }, gm.id);
  addSymbol('site', 1080, 980, { shape: 'triangle' });
  addSymbol('site', 340, 1760, { shape: 'square' });

  return normalizeMap(doc, scene);
}
