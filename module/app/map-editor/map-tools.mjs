/**
 * The tool palette. Labels are i18n keys; icons use Foundry's Font Awesome set for now, while the
 * map itself follows the reference's own drawing rules.
 */

export const TOOLS = [
  { id: 'pointer', kind: 'pointer', label: 'SDM.MapEditor.Tool.pointer', icon: 'fa-solid fa-arrow-pointer' },
  { id: 'route', kind: 'path', variant: 'route', width: 3.5, label: 'SDM.MapEditor.Tool.route', icon: 'fa-solid fa-route' },
  { id: 'route2', kind: 'path', variant: 'route2', width: 2.5, label: 'SDM.MapEditor.Tool.route2', icon: 'fa-solid fa-route' },
  { id: 'river', kind: 'path', variant: 'river', width: 30, label: 'SDM.MapEditor.Tool.river', icon: 'fa-solid fa-water' },
  { id: 'stream', kind: 'path', variant: 'stream', width: 12, label: 'SDM.MapEditor.Tool.stream', icon: 'fa-solid fa-water' },
  { id: 'paleWay', kind: 'path', variant: 'paleWay', width: 7, label: 'SDM.MapEditor.Tool.paleWay', icon: 'fa-solid fa-road' },
  { id: 'contourOrange', kind: 'path', variant: 'contourOrange', width: 1.5, label: 'SDM.MapEditor.Tool.contourOrange', icon: 'fa-solid fa-mountain' },
  { id: 'contourPurple', kind: 'path', variant: 'contourPurple', width: 1.6, label: 'SDM.MapEditor.Tool.contourPurple', icon: 'fa-solid fa-mountain' },
  { id: 'blob', kind: 'blob', label: 'SDM.MapEditor.Tool.blob', icon: 'fa-solid fa-draw-polygon' },
  { id: 'node', kind: 'node', label: 'SDM.MapEditor.Tool.node', icon: 'fa-regular fa-circle' },
  { id: 'badge', kind: 'badge', label: 'SDM.MapEditor.Tool.badge', icon: 'fa-solid fa-circle' },
  { id: 'diamond', kind: 'diamond', label: 'SDM.MapEditor.Tool.diamond', icon: 'fa-regular fa-gem' },
  { id: 'time', kind: 'time', label: 'SDM.MapEditor.Tool.time', icon: 'fa-regular fa-clock' },
  { id: 'label', kind: 'label', label: 'SDM.MapEditor.Tool.label', icon: 'fa-solid fa-font' },
  { id: 'region', kind: 'region', label: 'SDM.MapEditor.Tool.region', icon: 'fa-solid fa-mountain-sun' },
  { id: 'riverLabel', kind: 'riverLabel', label: 'SDM.MapEditor.Tool.riverLabel', icon: 'fa-solid fa-water' }
];

export const DEFAULT_TOOL = 'pointer';

export function toolFor(id) {
  return TOOLS.find(tool => tool.id === id) ?? TOOLS[0];
}

export function isDrawingTool(tool) {
  return tool?.kind === 'path' || tool?.kind === 'blob';
}

export function isPlacementTool(tool) {
  return !['pointer', 'path', 'blob'].includes(tool?.kind);
}
