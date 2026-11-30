/**
 * Map editor colour themes.
 *
 * The map itself is drawn on a canvas, so these tokens are the single source of truth for both
 * the editor preview and the baked image. The UI tokens are copied to CSS variables by
 * applyThemeCss() so the window around the canvas follows the same theme.
 *
 * The ultraviolet values are the reference palette and must not drift: they are what makes the
 * default map look like the reference. Sepia and dark are adaptations that keep the same
 * hierarchy with enough contrast on their own paper.
 */

export const DEFAULT_THEME = 'ultraviolet';

export const THEME_OPTIONS = [
  { id: 'ultraviolet', label: 'SDM.MapEditor.Theme.ultraviolet' },
  { id: 'sepia', label: 'SDM.MapEditor.Theme.sepia' },
  { id: 'dark', label: 'SDM.MapEditor.Theme.dark' }
];

export const THEMES = {
  ultraviolet: {
    map: {
      paper: '#ffffff',
      frame: '#e8dceb',
      frameStripe: '#b695c1',
      topLine: '#86008b',
      route: '#86008b',
      route2: '#ac8abc',
      paleWay: '#e7dfe9',
      contourOrange: '#c5b99a',
      contourPurple: '#a66db0',
      riverBank: '#99b4b4',
      riverWater: '#d1ebeb',
      blob: '#e8e2e8',
      water: {
        lake: { fill: '#d1ebeb', shore: '#99b4b4' },
        sea: { fill: '#bfe3ea', shore: '#6f9aa0' },
        marsh: { fill: '#dbe6cf', shore: '#8a9a72' },
        pool: { fill: '#e8e2e8', shore: null }
      },
      waterColors: {
        wine: { fill: '#5f1c2d', shore: '#3b0e19' },
        radioactive: { fill: '#a8e33a', shore: '#527a12' },
        lava: { fill: '#e86a2a', shore: '#89290d' },
        frozen: { fill: '#e4f7ff', shore: '#8fc7d8' },
        oil: { fill: '#1b2327', shore: '#0a0f12' }
      },
      label: '#86008b',
      region: '#c5b99a',
      regionHalo: '#ffffff',
      riverLabel: '#6c999f',
      nodeFill: '#ffffff',
      nodeStroke: '#86008b',
      nodeText: '#86008b',
      badgeFill: '#ffffff',
      badgeStroke: '#86008b',
      badgeText: '#86008b',
      diamondFill: '#86008b',
      diamondStroke: '#86008b',
      diamondText: '#ffffff',
      timeFill: '#86008b',
      timeText: '#86008b',
      timeCircle: '#ffffff',
      timeStroke: '#86008b',
      selection: '#1675e7',
      handle: '#e47556',
      handleLine: '#6d90c7',
      rotation: '#86008b',
      grid: '#34243e20'
    },
    ui: {
      paper: '#ffffff',
      viewport: '#f7f4f9',
      dot: '#d8cadd',
      panel: '#ffffff',
      panelAlt: '#fdfbfe',
      line: '#e8dfee',
      ink: '#34243e',
      muted: '#826d91',
      accent: '#86008b',
      accentSoft: '#f5e9f8',
      accentInk: '#ffffff',
      danger: '#a23e62',
      shadow: '0 10px 34px #3d20421a'
    }
  },
  sepia: {
    map: {
      paper: '#f1e3c6',
      frame: '#e4d3b4',
      frameStripe: '#b99a6b',
      topLine: '#6b2f4f',
      route: '#6b2f4f',
      route2: '#94647a',
      paleWay: '#b28a55',
      contourOrange: '#8f6a3a',
      contourPurple: '#7d4f66',
      riverBank: '#5d8a91',
      riverWater: '#9ecbd0',
      blob: '#d6bf93',
      water: {
        lake: { fill: '#9ecbd0', shore: '#5d8a91' },
        sea: { fill: '#8fbfc9', shore: '#4f7f88' },
        marsh: { fill: '#c3cfa8', shore: '#7b8a5a' },
        pool: { fill: '#d6bf93', shore: null }
      },
      waterColors: {
        wine: { fill: '#6f2536', shore: '#42121f' },
        radioactive: { fill: '#b7d94a', shore: '#5e7320' },
        lava: { fill: '#d9652b', shore: '#7c2a10' },
        frozen: { fill: '#dff2f6', shore: '#7fa9b4' },
        oil: { fill: '#2b2622', shore: '#14110f' }
      },
      label: '#5a2a3f',
      region: '#7b5c33',
      regionHalo: '#f1e3c6',
      riverLabel: '#3f6f75',
      nodeFill: '#f8efdc',
      nodeStroke: '#6b2f4f',
      nodeText: '#5a2a3f',
      badgeFill: '#f8efdc',
      badgeStroke: '#6b2f4f',
      badgeText: '#5a2a3f',
      diamondFill: '#6b2f4f',
      diamondStroke: '#4a1f36',
      diamondText: '#f8efdc',
      timeFill: '#6b2f4f',
      timeText: '#5a2a3f',
      timeCircle: '#f8efdc',
      timeStroke: '#6b2f4f',
      selection: '#1f6fb2',
      handle: '#c25b3a',
      handleLine: '#5f7fa8',
      rotation: '#6b2f4f',
      grid: '#6b2f4f20'
    },
    ui: {
      paper: '#f1e3c6',
      viewport: '#efe2c6',
      dot: '#d8c5a2',
      panel: '#f6ecd8',
      panelAlt: '#fbf3e2',
      line: '#dfceb0',
      ink: '#3b2a1e',
      muted: '#7d6a55',
      accent: '#6b2f4f',
      accentSoft: '#ead7bc',
      accentInk: '#ffffff',
      danger: '#8f2f3f',
      shadow: '0 10px 34px #3b2a1e2e'
    }
  },
  dark: {
    map: {
      paper: '#1e1826',
      frame: '#3a2f4a',
      frameStripe: '#5c4974',
      topLine: '#e07bff',
      route: '#e07bff',
      route2: '#b9a0d0',
      paleWay: '#8f7fa6',
      contourOrange: '#e0b878',
      contourPurple: '#c79ae0',
      riverBank: '#4f97a3',
      riverWater: '#8fe3ec',
      blob: '#332a40',
      water: {
        lake: { fill: '#8fe3ec', shore: '#4f97a3' },
        sea: { fill: '#7cc9e8', shore: '#3d7f9a' },
        marsh: { fill: '#a8c49a', shore: '#6b8a5a' },
        pool: { fill: '#332a40', shore: null }
      },
      waterColors: {
        wine: { fill: '#6e1f38', shore: '#d06085' },
        radioactive: { fill: '#7fe000', shore: '#b6ff4d' },
        lava: { fill: '#ff7a2f', shore: '#ffc46b' },
        frozen: { fill: '#bfefff', shore: '#5fa8c7' },
        oil: { fill: '#0b1114', shore: '#3c5a66' }
      },
      label: '#f5efff',
      region: '#e8cf96',
      regionHalo: '#1e1826',
      riverLabel: '#a5e6ee',
      nodeFill: '#1e1826',
      nodeStroke: '#e07bff',
      nodeText: '#f5efff',
      badgeFill: '#1e1826',
      badgeStroke: '#e07bff',
      badgeText: '#f5efff',
      diamondFill: '#e07bff',
      diamondStroke: '#e07bff',
      diamondText: '#1e1826',
      timeFill: '#e07bff',
      timeText: '#f5efff',
      timeCircle: '#1e1826',
      timeStroke: '#e07bff',
      selection: '#7cc4ff',
      handle: '#ffb199',
      handleLine: '#a3c7f0',
      rotation: '#e07bff',
      grid: '#ffffff2e'
    },
    ui: {
      paper: '#1e1826',
      viewport: '#16111d',
      dot: '#3b3047',
      panel: '#241c30',
      panelAlt: '#2a2136',
      line: '#443653',
      ink: '#f0e9fa',
      muted: '#b8a8ca',
      accent: '#e07bff',
      accentSoft: '#3b2a4a',
      accentInk: '#1e1826',
      danger: '#ff9cb2',
      shadow: '0 10px 34px #00000080'
    }
  }
};

/** The theme for an id, falling back to the reference palette. */
export function getTheme(id) {
  return THEMES[id] ?? THEMES[DEFAULT_THEME];
}

/** Whether an id is one of the known themes. */
export function isTheme(id) {
  return Object.prototype.hasOwnProperty.call(THEMES, id);
}

/** Copy the UI colours to CSS variables on the editor root. */
export function applyThemeCss(element, id) {
  if (!element) return;
  const { ui } = getTheme(id);
  element.dataset.sdmMapTheme = id;
  const variables = {
    '--sdm-map-paper': ui.paper,
    '--sdm-map-viewport': ui.viewport,
    '--sdm-map-dot': ui.dot,
    '--sdm-map-panel': ui.panel,
    '--sdm-map-panel-alt': ui.panelAlt,
    '--sdm-map-line': ui.line,
    '--sdm-map-ink': ui.ink,
    '--sdm-map-muted': ui.muted,
    '--sdm-map-accent': ui.accent,
    '--sdm-map-accent-soft': ui.accentSoft,
    '--sdm-map-accent-ink': ui.accentInk,
    '--sdm-map-danger': ui.danger,
    '--sdm-map-shadow': ui.shadow
  };
  for (const [key, value] of Object.entries(variables)) element.style.setProperty(key, value);
}
