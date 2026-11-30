/**
 * A cohesive regional demo: the Vell Coast. Mountains feed a frozen tarn and the River Vell,
 * which crosses a lake with an island before splitting into a delta and a coastal marsh.
 * Roads connect the inland town, the river crossing and the port.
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

  /* -------------------------------------------- */
  /*  Terrain                                     */
  /* -------------------------------------------- */

  addPath('contourOrange', 2, [[70, 190], [220, 120], [360, 170], [500, 110], [590, 150]], terrain.id);
  addPath('contourPurple', 1.8, [[60, 240], [200, 180], [340, 230], [480, 170], [580, 210]], terrain.id);
  addPath('contourOrange', 1.6, [[80, 300], [220, 250], [360, 290], [500, 230], [600, 270]], terrain.id);
  addPath('paleWay', 6, [[90, 380], [210, 340], [310, 300]], terrain.id);
  addBlob(
    'pool',
    'natural',
    [[700, 230], [880, 210], [950, 360], [880, 460], [720, 470], [640, 350]],
    terrain.id,
    { shoreWidth: 0 }
  );

  /* -------------------------------------------- */
  /*  Water                                       */
  /* -------------------------------------------- */

  addBlob(
    'lake',
    'frozen',
    [[150, 260], [270, 250], [290, 330], [190, 370], [130, 330]],
    water.id,
    { shoreWidth: 4 }
  );
  addPath('river', 28, [[240, 330], [320, 430], [440, 520]], water.id, [18, 24, 30]);
  addBlob(
    'lake',
    'natural',
    [[300, 540], [540, 500], [650, 620], [600, 760], [380, 800], [240, 700]],
    water.id,
    {
      shoreWidth: 6,
      holes: [[[410, 620], [500, 600], [520, 680], [430, 700]]]
    }
  );
  addPath('river', 26, [[600, 720], [700, 780], [800, 840]], water.id, [30, 26, 20]);
  addBlob(
    'sea',
    'natural',
    [[980, 380], [1280, 360], [1330, 650], [1300, 1000], [1050, 1080], [940, 900], [960, 680]],
    water.id,
    { shoreWidth: 9 }
  );
  addPath('river', 16, [[800, 840], [900, 800], [1000, 760]], water.id, [18, 12, 6]);
  addPath('river', 14, [[800, 840], [930, 850], [1040, 850]], water.id, [16, 10, 5]);
  addPath('river', 12, [[800, 840], [960, 920], [1060, 940]], water.id, [14, 9, 4]);
  addBlob(
    'marsh',
    'natural',
    [[660, 980], [860, 960], [940, 1040], [800, 1090], [680, 1050]],
    water.id,
    { shoreWidth: 4 }
  );

  /* -------------------------------------------- */
  /*  Roads and settlements                       */
  /* -------------------------------------------- */

  const dunhollow = addSymbol('node', 180, 820, {
    text: name('Dunhollow'),
    roman: 'I',
    labelPos: 'below',
    scale: 0.9
  });
  const greyford = addSymbol('node', 660, 760, {
    text: name('Greyford'),
    roman: 'II',
    labelPos: 'below',
    scale: 0.9
  });
  const portVale = addSymbol('node', 940, 560, {
    text: name('PortVale'),
    roman: 'III',
    labelPos: 'left',
    scale: 0.9
  });
  const shrine = addSymbol('node', 820, 420, {
    text: name('ShrineOfTheBell'),
    roman: 'IV',
    labelPos: 'above',
    scale: 0.85
  });

  const mainRoad = addPath(
    'route',
    3.5,
    [[180, 820], [330, 850], [520, 820], [660, 760], [800, 720], [900, 660], [940, 560]],
    routes.id
  );
  mainRoad.startNodeId = dunhollow.id;
  mainRoad.endNodeId = portVale.id;
  const shrineRoad = addPath(
    'route2',
    2.5,
    [[660, 760], [720, 620], [780, 500], [820, 420]],
    routes.id
  );
  shrineRoad.startNodeId = greyford.id;
  shrineRoad.endNodeId = shrine.id;

  addSymbol('badge', 880, 700, { text: '1', scale: 0.8 });
  addSymbol('region', 880, 745, { text: name('Watchtower'), scale: 0.5 });
  addSymbol('diamond', 720, 320, { text: 'R', scale: 0.8 });
  addSymbol('region', 720, 370, { text: name('Ruins'), scale: 0.5 });
  addSymbol('time', 420, 870, { text: name('TwoDays'), scale: 0.8, fill: 0.3 });

  /* -------------------------------------------- */
  /*  Labels and compass                          */
  /* -------------------------------------------- */

  addSymbol('compass', 1180, 180, { scale: 0.8, style: 'arrow' });
  addSymbol('label', 680, 70, { text: name('Cartouche'), scale: 1.3 });
  addSymbol('region', 280, 120, { text: name('IronTeeth'), scale: 0.8 });
  addSymbol('region', 790, 260, { text: name('AshenWaste'), scale: 0.7 });
  addSymbol('region', 1150, 700, { text: name('SeaOfGlass'), scale: 0.8 });
  addSymbol('region', 400, 735, { text: name('LakeOfWhispers'), scale: 0.65 });
  addSymbol('riverLabel', 310, 430, { text: name('RiverVell'), scale: 0.8, rotation: 30 });
  addSymbol('riverLabel', 930, 820, { text: name('BrokenDelta'), scale: 0.65 });
  addSymbol('region', 800, 1000, { text: name('Mirefen'), scale: 0.65 });
  addSymbol('region', 200, 390, { text: name('FrostMere'), scale: 0.6 });

  return normalizeMap(doc, scene);
}
