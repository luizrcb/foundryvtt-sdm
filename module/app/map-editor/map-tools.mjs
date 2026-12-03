/**
 * The tool palette. Labels are i18n keys. The tool grid uses small inline SVG icons that follow
 * the reference's line style; the object list keeps a Font Awesome icon for compact rows.
 */

const svg = paths =>
  `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round">${paths}</svg>`;

const RIVER_PATH = 'M3 17C8 12 8 7 14 7s4 10 7 1';
const CONTOUR_PATH = 'M2 18Q9 5 16 10T22 6';

export const TOOLS = [
  {
    id: 'pointer',
    kind: 'pointer',
    label: 'SDM.MapEditor.Tool.pointer',
    icon: 'fa-solid fa-arrow-pointer',
    svg: svg('<path d="M5 3l14 7-6 2-2 6z"/>')
  },
  {
    id: 'route',
    kind: 'path',
    variant: 'route',
    width: 3.5,
    label: 'SDM.MapEditor.Tool.route',
    icon: 'fa-solid fa-route',
    svg: svg('<path d="M3 19Q9 4 14 11T21 5" stroke-dasharray="1 4" stroke-width="3"/>')
  },
  {
    id: 'route2',
    kind: 'path',
    variant: 'route2',
    width: 2.5,
    label: 'SDM.MapEditor.Tool.route2',
    icon: 'fa-solid fa-route',
    svg: svg('<path d="M3 19Q9 4 14 11T21 5" stroke-dasharray="1 5" stroke-width="2"/>')
  },
  {
    id: 'river',
    kind: 'path',
    variant: 'river',
    width: 30,
    label: 'SDM.MapEditor.Tool.river',
    icon: 'fa-solid fa-water',
    svg: svg(
      `<path d="${RIVER_PATH}" stroke-width="8" stroke-opacity=".45"/><path d="${RIVER_PATH}" stroke-width="4"/>`
    )
  },
  {
    id: 'stream',
    kind: 'path',
    variant: 'stream',
    width: 12,
    label: 'SDM.MapEditor.Tool.stream',
    icon: 'fa-solid fa-water',
    svg: svg(
      `<path d="${RIVER_PATH}" stroke-width="5" stroke-opacity=".45"/><path d="${RIVER_PATH}" stroke-width="2.5"/>`
    )
  },
  {
    id: 'paleWay',
    kind: 'path',
    variant: 'paleWay',
    width: 7,
    label: 'SDM.MapEditor.Tool.paleWay',
    icon: 'fa-solid fa-road',
    svg: svg('<path d="M3 20Q13 13 12 7T21 3" stroke-width="5" stroke-opacity=".55"/>')
  },
  {
    id: 'contourOrange',
    kind: 'path',
    variant: 'contourOrange',
    width: 1.5,
    label: 'SDM.MapEditor.Tool.contourOrange',
    icon: 'fa-solid fa-mountain',
    svg: svg(`<path d="${CONTOUR_PATH}" stroke-dasharray="3 4"/>`)
  },
  {
    id: 'contourPurple',
    kind: 'path',
    variant: 'contourPurple',
    width: 1.6,
    label: 'SDM.MapEditor.Tool.contourPurple',
    icon: 'fa-solid fa-mountain',
    svg: svg(`<path d="${CONTOUR_PATH}" stroke-dasharray="1 4"/>`)
  },
  {
    id: 'blob',
    kind: 'blob',
    label: 'SDM.MapEditor.Tool.blob',
    icon: 'fa-solid fa-draw-polygon',
    svg: svg('<path d="M4 8Q1 3 9 2T18 8Q23 14 15 20T4 8Z" fill="currentColor" stroke="none" opacity=".45"/>')
  },
  {
    id: 'lake',
    kind: 'blob',
    variant: 'lake',
    label: 'SDM.MapEditor.Tool.lake',
    icon: 'fa-solid fa-water',
    svg: svg(
      '<path d="M4 8Q1 3 9 2T18 8Q23 14 15 20T4 8Z" stroke-width="1.4"/><path d="M7 10q2-2 4 0t4 0M7 14q2-2 4 0t4 0" stroke-width="1.2"/>'
    )
  },
  {
    id: 'sea',
    kind: 'blob',
    variant: 'sea',
    label: 'SDM.MapEditor.Tool.sea',
    icon: 'fa-solid fa-water',
    svg: svg(
      '<path d="M2 9q3-3 5 0t5 0 5 0 5 0M2 15q3-3 5 0t5 0 5 0 5 0" stroke-width="1.5"/>'
    )
  },
  {
    id: 'marsh',
    kind: 'blob',
    variant: 'marsh',
    label: 'SDM.MapEditor.Tool.marsh',
    icon: 'fa-solid fa-seedling',
    svg: svg(
      '<path d="M3 18q4-2 4-6t4-6M21 18q-4-2-4-6t-4-6" stroke-width="1.4"/><path d="M8 8l-3 1M16 8l3 1" stroke-width="1.2"/>'
    )
  },
  {
    id: 'island',
    kind: 'island',
    label: 'SDM.MapEditor.Tool.island',
    icon: 'fa-solid fa-umbrella-beach',
    svg: svg(
      '<path d="M3 17q4-6 9-6t9 6q-9 3-18 0Z" stroke-width="1.3"/><path d="M12 11V4M8 5l4-1 4 1" stroke-width="1.2"/>'
    )
  },
  {
    id: 'node',
    kind: 'node',
    label: 'SDM.MapEditor.Tool.node',
    icon: 'fa-regular fa-circle',
    svg: svg('<circle cx="12" cy="12" r="8"/><circle cx="12" cy="12" r="2" fill="currentColor" stroke="none"/>')
  },
  {
    id: 'badge',
    kind: 'badge',
    label: 'SDM.MapEditor.Tool.badge',
    icon: 'fa-solid fa-circle',
    svg: svg('<circle cx="12" cy="12" r="8"/><path d="M8 12h8"/>')
  },
  {
    id: 'diamond',
    kind: 'diamond',
    label: 'SDM.MapEditor.Tool.diamond',
    icon: 'fa-regular fa-gem',
    svg: svg('<path d="M12 3l9 9-9 9-9-9z"/>')
  },
  {
    id: 'time',
    kind: 'time',
    label: 'SDM.MapEditor.Tool.time',
    icon: 'fa-regular fa-clock',
    svg: svg('<circle cx="12" cy="12" r="8"/><path d="M12 7v5l4 2"/>')
  },
  {
    id: 'adventure',
    kind: 'site',
    shape: 'triangle',
    label: 'SDM.MapEditor.Tool.adventure',
    icon: 'fa-solid fa-caret-up',
    svg: svg('<path d="M12 4l9 16H3z" fill="currentColor" fill-opacity=".18"/><path d="M12 4l9 16H3z"/>')
  },
  {
    id: 'adventureSquare',
    kind: 'site',
    shape: 'square',
    label: 'SDM.MapEditor.Tool.adventureSquare',
    icon: 'fa-regular fa-square',
    svg: svg('<rect x="4" y="4" width="16" height="16" rx="1" fill="currentColor" fill-opacity=".18"/><rect x="4" y="4" width="16" height="16" rx="1"/>')
  },
  {
    id: 'label',
    kind: 'label',
    label: 'SDM.MapEditor.Tool.label',
    icon: 'fa-solid fa-font',
    svg: svg('<path d="M4 6h16M12 6v13M9 19h6"/>')
  },
  {
    id: 'region',
    kind: 'region',
    label: 'SDM.MapEditor.Tool.region',
    icon: 'fa-solid fa-mountain-sun',
    svg: svg('<path d="M3 18l5-12 5 12M5 14h6M16 18V6h5"/>')
  },
  {
    id: 'riverLabel',
    kind: 'riverLabel',
    label: 'SDM.MapEditor.Tool.riverLabel',
    icon: 'fa-solid fa-water',
    svg: svg('<path d="M2 15q6-8 10 0t10 0M5 5h14"/>')
  },
  {
    id: 'siteLabel',
    kind: 'siteLabel',
    label: 'SDM.MapEditor.Tool.siteLabel',
    icon: 'fa-solid fa-signature',
    svg: svg('<path d="M4 17c3 0 4-11 7-11s-2 9 1 9 4-6 7-6 2 5 1 8"/>')
  },
  {
    id: 'compass',
    kind: 'compass',
    label: 'SDM.MapEditor.Tool.compass',
    icon: 'fa-regular fa-compass',
    svg: svg(
      '<path d="M12 2v20M5 8h14"/><path d="M9 5l3-3 3 3M9 19l3 3 3-3"/><path d="M5 4v8M19 4v8"/>'
    )
  }
];

export const DEFAULT_TOOL = 'pointer';

/** The palette groups, in the order they are shown. The pointer stays above them. */
export const TOOL_GROUPS = [
  {
    id: 'draw',
    label: 'SDM.MapEditor.ToolGroup.draw',
    ids: ['route', 'route2', 'river', 'stream', 'paleWay', 'contourOrange', 'contourPurple', 'blob', 'lake', 'sea', 'marsh', 'island']
  },
  {
    id: 'symbols',
    label: 'SDM.MapEditor.ToolGroup.symbols',
    ids: ['node', 'badge', 'diamond', 'time', 'adventure', 'adventureSquare']
  },
  {
    id: 'labels',
    label: 'SDM.MapEditor.ToolGroup.labels',
    ids: ['label', 'region', 'riverLabel', 'siteLabel']
  },
  { id: 'map', label: 'SDM.MapEditor.ToolGroup.map', ids: ['compass'] }
];

/** The groups with their tools resolved (unknown ids are left out). */
export function groupedTools() {
  return TOOL_GROUPS.map(group => ({
    ...group,
    tools: group.ids.map(id => TOOLS.find(tool => tool.id === id)).filter(Boolean)
  }));
}

export function toolFor(id) {
  return TOOLS.find(tool => tool.id === id) ?? TOOLS[0];
}

export function isDrawingTool(tool) {
  return tool?.kind === 'path' || tool?.kind === 'blob' || tool?.kind === 'island';
}

export function isPlacementTool(tool) {
  return !['pointer', 'path', 'blob', 'island'].includes(tool?.kind);
}
