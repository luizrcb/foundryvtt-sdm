/**
 * Map editor colour themes.
 *
 * The map itself is drawn on a canvas, so these tokens are the single source of truth for both
 * the editor preview and the baked image. The UI tokens are copied to CSS variables by
 * applyThemeCss() so the window around the canvas follows the same theme.
 *
 * The ultraviolet values are the reference palette and must not drift: they are what makes the
 * default map look like the reference. Sepia, dark and black & white are adaptations that keep
 * the same hierarchy with enough contrast on their own paper.
 */

export const DEFAULT_THEME = 'ultraviolet';

export const THEME_OPTIONS = [
  { id: 'ultraviolet', label: 'SDM.MapEditor.Theme.ultraviolet' },
  { id: 'sepia', label: 'SDM.MapEditor.Theme.sepia' },
  { id: 'dark', label: 'SDM.MapEditor.Theme.dark' },
  { id: 'monochrome', label: 'SDM.MapEditor.Theme.monochrome' }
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
        wine: { fill: '#3d1f3e', shore: '#261029' },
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
      site: '#c9bed2',
      siteStroke: '#b1a3bf',
      siteText: '#a99ab8',
      siteLabel: '#9b8bab',
      grid: '#34243e20',
      markers: {
        node: {
          pale: { fill: '#f4eaf7', stroke: '#c9a7d4', text: '#6b2f7a' },
          ochre: { fill: '#efcf6f', stroke: '#9c6f14', text: '#3a2700' },
          black: { fill: '#241b2c', stroke: '#241b2c', text: '#ffffff' }
        },
        diamond: {
          pale: { fill: '#ead9ee', stroke: '#b98ec6', text: '#5a2a66' },
          ochre: { fill: '#d7a63a', stroke: '#8a5e12', text: '#2b1d00' },
          black: { fill: '#241b2c', stroke: '#241b2c', text: '#ffffff' }
        },
        badge: {
          pale: { fill: '#f4eaf7', stroke: '#c9a7d4', text: '#6b2f7a' },
          ochre: { fill: '#efcf6f', stroke: '#9c6f14', text: '#3a2700' },
          black: { fill: '#241b2c', stroke: '#241b2c', text: '#ffffff' }
        },
        time: {
          pale: { fill: '#f4eaf7', stroke: '#c9a7d4', accent: '#d9bfe4' },
          ochre: { fill: '#f6e2ae', stroke: '#9c6f14', accent: '#efcf6f' },
          black: { fill: '#241b2c', stroke: '#241b2c', accent: '#6c4a7a' }
        },
        site: {
          pale: { fill: '#efe7f4', stroke: '#c9a7d4', text: '#6b2f7a' },
          ochre: { fill: '#e8cf8f', stroke: '#9c6f14', text: '#3a2700' },
          black: { fill: '#241b2c', stroke: '#241b2c', text: '#ffffff' }
        }
      }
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
        wine: { fill: '#45233d', shore: '#2a1226' },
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
      site: '#cbb994',
      siteStroke: '#b29f78',
      siteText: '#a99470',
      siteLabel: '#947d57',
      grid: '#6b2f4f20',
      markers: {
        node: {
          pale: { fill: '#f7ecd7', stroke: '#c3a276', text: '#6b4a2a' },
          ochre: { fill: '#d7b269', stroke: '#8f6a2a', text: '#3b2a14' },
          black: { fill: '#2b211a', stroke: '#2b211a', text: '#f7ecd7' }
        },
        diamond: {
          pale: { fill: '#e9d7b9', stroke: '#b99a6b', text: '#5a3a24' },
          ochre: { fill: '#c8942e', stroke: '#7a5510', text: '#2b1d0e' },
          black: { fill: '#2b211a', stroke: '#2b211a', text: '#f7ecd7' }
        },
        badge: {
          pale: { fill: '#f7ecd7', stroke: '#c3a276', text: '#6b4a2a' },
          ochre: { fill: '#d7b269', stroke: '#8f6a2a', text: '#3b2a14' },
          black: { fill: '#2b211a', stroke: '#2b211a', text: '#f7ecd7' }
        },
        time: {
          pale: { fill: '#f7ecd7', stroke: '#c3a276', accent: '#e3c99b' },
          ochre: { fill: '#efd9a4', stroke: '#8f6a2a', accent: '#d7b269' },
          black: { fill: '#2b211a', stroke: '#2b211a', accent: '#7a5a3a' }
        },
        site: {
          pale: { fill: '#e9d7b9', stroke: '#b99a6b', text: '#5a3a24' },
          ochre: { fill: '#d7b269', stroke: '#8f6a2a', text: '#3b2a14' },
          black: { fill: '#2b211a', stroke: '#2b211a', text: '#f7ecd7' }
        }
      }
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
        wine: { fill: '#522a51', shore: '#c47ac4' },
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
      site: '#6e5f7c',
      siteStroke: '#9a89ab',
      siteText: '#a99ab8',
      siteLabel: '#c9bbd6',
      grid: '#ffffff2e',
      markers: {
        node: {
          pale: { fill: '#332a40', stroke: '#b9a0d0', text: '#f0e9fa' },
          ochre: { fill: '#e0b878', stroke: '#a87830', text: '#2a1f0e' },
          black: { fill: '#0b0810', stroke: '#9a89ab', text: '#ffffff' }
        },
        diamond: {
          pale: { fill: '#d9c6ee', stroke: '#b9a0d0', text: '#2a1f36' },
          ochre: { fill: '#e0b878', stroke: '#a87830', text: '#2a1f0e' },
          black: { fill: '#0b0810', stroke: '#9a89ab', text: '#ffffff' }
        },
        badge: {
          pale: { fill: '#332a40', stroke: '#b9a0d0', text: '#f0e9fa' },
          ochre: { fill: '#e0b878', stroke: '#a87830', text: '#2a1f0e' },
          black: { fill: '#0b0810', stroke: '#9a89ab', text: '#ffffff' }
        },
        time: {
          pale: { fill: '#332a40', stroke: '#b9a0d0', accent: '#6c4a7a' },
          ochre: { fill: '#e0b878', stroke: '#a87830', accent: '#a87830' },
          black: { fill: '#0b0810', stroke: '#9a89ab', accent: '#4a3560' }
        },
        site: {
          pale: { fill: '#2f2739', stroke: '#b9a0d0', text: '#e9e0f5' },
          ochre: { fill: '#e0b878', stroke: '#a87830', text: '#2a1f0e' },
          black: { fill: '#0b0810', stroke: '#9a89ab', text: '#ffffff' }
        }
      }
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
  },
  monochrome: {
    map: {
      paper: '#ffffff',
      frame: '#e6e6e6',
      frameStripe: '#bdbdbd',
      topLine: '#1a1a1a',
      route: '#1f1f1f',
      route2: '#7a7a7a',
      paleWay: '#9a9a9a',
      contourOrange: '#6b6b6b',
      contourPurple: '#4d4d4d',
      riverBank: '#5f5f5f',
      riverWater: '#d2d2d2',
      blob: '#e8e8e8',
      water: {
        lake: { fill: '#d2d2d2', shore: '#5f5f5f' },
        sea: { fill: '#c4c4c4', shore: '#4f4f4f' },
        marsh: { fill: '#dedede', shore: '#777777' },
        pool: { fill: '#e8e8e8', shore: null }
      },
      waterColors: {
        wine: { fill: '#3a3a3a', shore: '#141414' },
        radioactive: { fill: '#bdbdbd', shore: '#555555' },
        lava: { fill: '#8a8a8a', shore: '#333333' },
        frozen: { fill: '#f2f2f2', shore: '#8c8c8c' },
        oil: { fill: '#141414', shore: '#000000' }
      },
      label: '#1a1a1a',
      region: '#4d4d4d',
      regionHalo: '#ffffff',
      riverLabel: '#3a3a3a',
      nodeFill: '#ffffff',
      nodeStroke: '#1a1a1a',
      nodeText: '#1a1a1a',
      badgeFill: '#ffffff',
      badgeStroke: '#1a1a1a',
      badgeText: '#1a1a1a',
      diamondFill: '#1a1a1a',
      diamondStroke: '#1a1a1a',
      diamondText: '#ffffff',
      timeFill: '#1a1a1a',
      timeText: '#1a1a1a',
      timeCircle: '#ffffff',
      timeStroke: '#1a1a1a',
      selection: '#2a2a2a',
      handle: '#6b6b6b',
      handleLine: '#8a8a8a',
      rotation: '#1a1a1a',
      site: '#c9c9c9',
      siteStroke: '#a8a8a8',
      siteText: '#a0a0a0',
      siteLabel: '#8a8a8a',
      grid: '#00000018',
      markers: {
        node: {
          pale: { fill: '#f0f0f0', stroke: '#b0b0b0', text: '#303030' },
          ochre: { fill: '#a8a8a8', stroke: '#4d4d4d', text: '#ffffff' },
          black: { fill: '#141414', stroke: '#141414', text: '#ffffff' }
        },
        diamond: {
          pale: { fill: '#d8d8d8', stroke: '#8a8a8a', text: '#303030' },
          ochre: { fill: '#8a8a8a', stroke: '#333333', text: '#ffffff' },
          black: { fill: '#141414', stroke: '#141414', text: '#ffffff' }
        },
        badge: {
          pale: { fill: '#f0f0f0', stroke: '#b0b0b0', text: '#303030' },
          ochre: { fill: '#a8a8a8', stroke: '#4d4d4d', text: '#ffffff' },
          black: { fill: '#141414', stroke: '#141414', text: '#ffffff' }
        },
        time: {
          pale: { fill: '#f0f0f0', stroke: '#b0b0b0', accent: '#d0d0d0' },
          ochre: { fill: '#a8a8a8', stroke: '#4d4d4d', accent: '#7a7a7a' },
          black: { fill: '#141414', stroke: '#141414', accent: '#4a4a4a' }
        },
        site: {
          pale: { fill: '#d8d8d8', stroke: '#8a8a8a', text: '#303030' },
          ochre: { fill: '#a8a8a8', stroke: '#4d4d4d', text: '#ffffff' },
          black: { fill: '#141414', stroke: '#141414', text: '#ffffff' }
        }
      }
    },
    ui: {
      paper: '#ffffff',
      viewport: '#f3f3f3',
      dot: '#d6d6d6',
      panel: '#ffffff',
      panelAlt: '#fafafa',
      line: '#dcdcdc',
      ink: '#1a1a1a',
      muted: '#666666',
      accent: '#1f1f1f',
      accentSoft: '#e8e8e8',
      accentInk: '#ffffff',
      danger: '#4d4d4d',
      shadow: '0 10px 34px #00000022'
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
