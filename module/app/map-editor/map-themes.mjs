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
      route2: '#a67c8f',
      paleWay: '#d9c39a',
      contourOrange: '#a98455',
      contourPurple: '#8a5a72',
      riverBank: '#6f9aa0',
      riverWater: '#a9cfd2',
      blob: '#e6d6b8',
      label: '#5a2a3f',
      region: '#8a6a3f',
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
      shadow: '0 10px 34px #3b2a1e2e'
    }
  },
  dark: {
    map: {
      paper: '#1b1622',
      frame: '#2c2338',
      frameStripe: '#4b3b5e',
      topLine: '#d46bff',
      route: '#d46bff',
      route2: '#9b7bb5',
      paleWay: '#6b5b7a',
      contourOrange: '#c9a36a',
      contourPurple: '#b07ad0',
      riverBank: '#3f7f8a',
      riverWater: '#7fd4de',
      blob: '#2a2233',
      label: '#f0e6ff',
      region: '#d8c08a',
      regionHalo: '#1b1622',
      riverLabel: '#8fd4dc',
      nodeFill: '#1b1622',
      nodeStroke: '#d46bff',
      nodeText: '#f0e6ff',
      badgeFill: '#1b1622',
      badgeStroke: '#d46bff',
      badgeText: '#f0e6ff',
      diamondFill: '#d46bff',
      diamondStroke: '#d46bff',
      diamondText: '#1b1622',
      timeFill: '#d46bff',
      timeText: '#f0e6ff',
      timeCircle: '#1b1622',
      timeStroke: '#d46bff',
      selection: '#6fb6ff',
      handle: '#ff9a7a',
      handleLine: '#8fb7e8',
      rotation: '#d46bff',
      grid: '#ffffff20'
    },
    ui: {
      paper: '#1b1622',
      viewport: '#141019',
      dot: '#33283f',
      panel: '#221a2b',
      panelAlt: '#261e31',
      line: '#3b3047',
      ink: '#e8def5',
      muted: '#a99ab8',
      accent: '#d46bff',
      accentSoft: '#352542',
      shadow: '0 10px 34px #00000073'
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
    '--sdm-map-shadow': ui.shadow
  };
  for (const [key, value] of Object.entries(variables)) element.style.setProperty(key, value);
}
