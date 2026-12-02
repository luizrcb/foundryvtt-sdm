/**
 * A natural-looking regional map: a broad river forks through pale uplands, dotted contours
 * wrap the terrain, and a small network of routes links four settlements. Week diamonds mark
 * travel time; the right margin carries the haze-clearing clocks.
 *
 * Everything stays inside the printed frame: the composition is deliberately kept between the
 * two decorated side rails so the demo bakes without any line running off the page.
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
  doc.grid = { size: 68, show: false };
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
  /*  River system                                */
  /* -------------------------------------------- */

  addPath(
    'river',
    64,
    [
      [520, 80],
      [550, 170],
      [620, 320],
      [680, 520],
      [720, 720],
      [760, 950],
      [820, 1200],
      [870, 1450],
      [920, 1700],
      [970, 1950],
      [1010, 2200],
      [1020, 2320]
    ],
    water.id,
    [52, 58, 64, 68, 70, 72, 70, 68, 66, 62, 56, 44]
  );
  addPath(
    'river',
    38,
    [
      [680, 520],
      [610, 720],
      [630, 980],
      [700, 1220],
      [780, 1450],
      [840, 1700],
      [900, 1950],
      [930, 2200],
      [940, 2320]
    ],
    water.id,
    [36, 34, 32, 30, 28, 26, 24, 22, 16]
  );
  addPath(
    'stream',
    10,
    [
      [250, 520],
      [360, 580],
      [470, 590],
      [590, 560],
      [675, 530]
    ],
    water.id,
    [8, 9, 10, 9, 8]
  );
  addPath(
    'stream',
    9,
    [
      [1010, 960],
      [920, 1040],
      [850, 1130],
      [810, 1200]
    ],
    water.id,
    [7, 8, 8, 7]
  );
  addPath(
    'stream',
    9,
    [
      [330, 1470],
      [460, 1570],
      [600, 1660],
      [720, 1720],
      [820, 1730]
    ],
    water.id,
    [7, 8, 8, 7, 6]
  );

  /* -------------------------------------------- */
  /*  Pale uplands and contours                   */
  /* -------------------------------------------- */

  addBlob(
    'pool',
    'natural',
    [[130, 460], [280, 420], [380, 520], [360, 700], [230, 780], [140, 700], [120, 560]],
    terrain.id,
    { shoreWidth: 0 }
  );
  addBlob(
    'pool',
    'natural',
    [[130, 1450], [270, 1400], [390, 1500], [370, 1680], [250, 1760], [140, 1680], [120, 1560]],
    terrain.id,
    { shoreWidth: 0 }
  );
  addBlob(
    'pool',
    'natural',
    [[860, 160], [1000, 120], [1080, 220], [1050, 350], [940, 390], [860, 300]],
    terrain.id,
    { shoreWidth: 0 }
  );
  addBlob(
    'pool',
    'natural',
    [[900, 820], [1020, 780], [1100, 900], [1060, 1030], [950, 1070], [880, 960], [880, 880]],
    terrain.id,
    { shoreWidth: 0 }
  );
  addBlob(
    'pool',
    'natural',
    [[900, 1460], [1010, 1420], [1080, 1530], [1040, 1660], [930, 1700], [870, 1580], [860, 1500]],
    terrain.id,
    { shoreWidth: 0 }
  );
  addBlob(
    'pool',
    'natural',
    [[130, 1840], [260, 1800], [360, 1900], [330, 2040], [210, 2100], [130, 2020], [120, 1920]],
    terrain.id,
    { shoreWidth: 0 }
  );

  const contours = [
    ['contourPurple', 1.5, [[350, 70], [450, 120], [550, 70], [650, 130]]],
    ['contourOrange', 1.4, [[370, 130], [470, 180], [570, 130], [670, 190]]],
    ['contourPurple', 1.5, [[130, 480], [280, 420], [390, 520], [370, 700], [240, 790], [130, 700], [120, 560], [130, 480]]],
    ['contourOrange', 1.4, [[160, 520], [270, 480], [350, 550], [340, 660], [250, 720], [170, 660], [150, 580], [160, 520]]],
    ['contourPurple', 1.6, [[820, 120], [950, 180], [1060, 120], [1150, 200]]],
    ['contourOrange', 1.4, [[840, 180], [960, 240], [1070, 180], [1160, 250]]],
    ['contourPurple', 1.5, [[870, 180], [1010, 140], [1110, 240], [1080, 370], [960, 410], [870, 310], [870, 180]]],
    ['contourOrange', 1.4, [[910, 230], [1010, 200], [1070, 270], [1040, 360], [950, 380], [900, 310], [910, 230]]],
    ['contourPurple', 1.5, [[130, 1410], [270, 1340], [400, 1430], [420, 1600], [340, 1740], [180, 1790], [120, 1660], [120, 1500], [130, 1410]]],
    ['contourOrange', 1.4, [[160, 1470], [270, 1430], [370, 1500], [380, 1640], [300, 1740], [180, 1740], [150, 1640], [160, 1470]]],
    ['contourPurple', 1.4, [[130, 1300], [300, 1250], [440, 1350], [470, 1550], [400, 1760], [230, 1860], [120, 1780]]],
    ['contourOrange', 1.3, [[150, 1350], [300, 1310], [420, 1400], [440, 1560], [370, 1730], [220, 1810], [140, 1740]]],
    ['contourPurple', 1.5, [[910, 820], [1050, 770], [1150, 880], [1120, 1020], [1000, 1080], [900, 970], [900, 880], [910, 820]]],
    ['contourOrange', 1.4, [[950, 870], [1040, 830], [1100, 900], [1080, 990], [1000, 1040], [930, 970], [930, 900], [950, 870]]],
    ['contourPurple', 1.5, [[880, 1400], [1010, 1360], [1100, 1460], [1080, 1600], [970, 1680], [860, 1600], [840, 1480], [880, 1400]]],
    ['contourOrange', 1.4, [[920, 1450], [1000, 1420], [1060, 1490], [1040, 1570], [970, 1630], [900, 1570], [890, 1500], [920, 1450]]],
    ['contourPurple', 1.4, [[760, 2100], [880, 2040], [1000, 2120], [1080, 2070]]],
    ['contourOrange', 1.3, [[780, 2180], [900, 2120], [1020, 2200], [1100, 2140]]],
    ['contourPurple', 1.4, [[130, 1780], [280, 1730], [410, 1830], [420, 1990], [320, 2130], [180, 2170], [120, 2040], [120, 1890], [130, 1780]]],
    ['contourOrange', 1.3, [[160, 1820], [280, 1790], [380, 1880], [390, 1980], [300, 2090], [180, 2110], [140, 2020], [140, 1900], [160, 1820]]],
    ['contourOrange', 1.3, [[700, 2320], [820, 2280], [940, 2340], [1040, 2300]]]
  ];
  for (const [variant, width, points] of contours) {
    addPath(variant, width, points, terrain.id);
  }

  /* -------------------------------------------- */
  /*  Stops and routes                            */
  /* -------------------------------------------- */

  const cinder = addSymbol('node', 830, 390, {
    text: name('CinderRest'),
    roman: '',
    labelPos: 'right',
    scale: 1.15
  });
  const moss = addSymbol('node', 440, 860, {
    text: name('MossHollow'),
    roman: '',
    labelPos: 'right',
    scale: 1.15
  });
  const ford = addSymbol('node', 800, 1350, {
    text: name('LowFord'),
    roman: '',
    labelPos: 'left',
    scale: 1.15
  });
  const west = addSymbol('node', 500, 2100, {
    text: name('Westreach'),
    roman: '',
    labelPos: 'right',
    scale: 1.15
  });

  const addRoute = (points, startId, endId) => {
    const route = addPath('route', 3.5, points, routes.id);
    route.startNodeId = startId;
    route.endNodeId = endId;
    return route;
  };
  addRoute([[830, 390], [700, 500], [560, 650], [440, 860]], cinder.id, moss.id);
  addRoute([[830, 390], [930, 620], [900, 900], [840, 1150], [800, 1350]], cinder.id, ford.id);
  addRoute([[800, 1350], [720, 1600], [640, 1850], [560, 2000], [500, 2100]], ford.id, west.id);
  addRoute([[440, 860], [350, 1050], [290, 1240], [240, 1380]], moss.id, null);
  addRoute([[830, 390], [900, 220], [960, 80]], cinder.id, null);

  // Side trips leave the main route on the pale route tool; the handwritten note gives the travel time.
  addPath('route2', 2.5, [[220, 980], [270, 1005], [310, 1025], [350, 1050]], routes.id);
  addPath('route2', 2.5, [[1000, 1210], [940, 1235], [880, 1258], [825, 1275]], routes.id);
  addSymbol('siteLabel', 330, 1018, { text: name('OneDay'), scale: 0.55, rotation: 18 });
  addSymbol('siteLabel', 895, 1245, { text: name('TwoDays'), scale: 0.55, rotation: 14 });

  const weeks = [
    [650, 600, '2'],
    [930, 760, '2'],
    [660, 1800, '3'],
    [330, 1140, '1'],
    [930, 230, '1']
  ];
  for (const [x, y, text] of weeks) addSymbol('diamond', x, y, { text, scale: 0.7 });

  /* -------------------------------------------- */
  /*  Haze clocks                                 */
  /* -------------------------------------------- */

  const clockTimes = ['07:00', '08:00', '09:00', '10:00', '11:00', '12:00', '13:00', '14:00', '15:00'];
  clockTimes.forEach((time, index) => {
    addSymbol('time', 1130, 300 + index * 220, { text: time, scale: 0.75, fill: 0.3 });
  });
  addSymbol('region', 1120, 215, { text: name('Haze'), scale: 0.5 });

  /* -------------------------------------------- */
  /*  Labels, marks and legend                    */
  /* -------------------------------------------- */

  addSymbol('compass', 190, 230, { scale: 0.6, style: 'arrow' });
  addSymbol('label', 780, 80, { text: name('Cartouche'), scale: 1.1 });
  addSymbol('riverLabel', 690, 430, { text: name('AmberRiver'), scale: 0.8, rotation: 37 });
  addSymbol('riverLabel', 720, 1040, { text: name('LongWater'), scale: 0.7, rotation: 82 });
  addSymbol('region', 240, 650, { text: name('LongLoop'), scale: 0.7, rotation: -12 });
  addSymbol('region', 980, 1600, { text: name('HollowReach'), scale: 0.7, rotation: 10 });
  addSymbol('site', 1000, 1210, { shape: 'triangle' });
  addSymbol('site', 220, 980, { shape: 'square' });
  addSymbol('siteLabel', 1000, 1258, { text: name('DryBasin'), scale: 0.9 });
  addSymbol('siteLabel', 220, 1028, { text: name('Mire'), scale: 0.9 });
  addSymbol('label', 260, 2240, { text: name('LegendWeeks'), scale: 0.65 });
  addSymbol('label', 260, 2300, { text: name('LegendHaze'), scale: 0.6 });
  addSymbol('region', 960, 720, { text: name('Secret'), scale: 0.6 }, gm.id);

  return normalizeMap(doc, scene);
}
