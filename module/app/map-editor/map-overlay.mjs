/**
 * The editing layer above the map canvas: selection box, rotation handle, Bézier anchors and
 * handles, optional grid and the snap ring. None of this is baked; it exists only in the window.
 */

import { isBlob, isPath } from './map-data.mjs';
import { getTheme } from './map-themes.mjs';
import { anchorCoords, bounds, groupBounds } from './map-geometry.mjs';

const SVG_NS = 'http://www.w3.org/2000/svg';

function node(name, attributes = {}) {
  const element = document.createElementNS(SVG_NS, name);
  for (const [key, value] of Object.entries(attributes)) {
    if (value !== undefined && value !== null) element.setAttribute(key, String(value));
  }
  return element;
}

function append(parent, child) {
  parent.append(child);
  return child;
}

export function ensureOverlaySize(svg, doc) {
  if (!svg) return;
  svg.setAttribute('viewBox', `0 0 ${doc.width} ${doc.height}`);
  svg.setAttribute('preserveAspectRatio', 'none');
}

export function renderOverlay(svg, doc, selection, zoom, options = {}) {
  if (!svg) return;
  const theme = getTheme(doc.theme).map;
  const ctx = options.ctx ?? null;
  const elements = Array.isArray(selection) ? selection : selection ? [selection] : [];
  ensureOverlaySize(svg, doc);
  svg.replaceChildren();

  if (doc.grid?.show) append(svg, gridPath(doc, theme, zoom));
  if (options.snapNode) append(svg, snapRing(options.snapNode, theme, zoom));
  if (options.marquee) append(svg, marqueeBox(options.marquee, theme, zoom));
  if (!elements.length) return;

  if (elements.length === 1) {
    const selected = elements[0];
    if (isPath(selected) && options.editBezier) {
      append(svg, bezierUi(selected, theme, zoom, false));
      return;
    }
    if (isBlob(selected) && options.editBezier) {
      append(svg, blobBezierUi(selected, theme, zoom, options.activeHoleId));
      return;
    }
    append(svg, selectionBox(selected, theme, zoom, ctx));
    if (options.pivot) append(svg, rotationPivot(options.pivot, options.angle, theme, zoom));
    return;
  }
  append(svg, multiSelection(elements, theme, zoom, ctx));
  if (options.pivot) append(svg, rotationPivot(options.pivot, options.angle, theme, zoom));
}

function marqueeBox(marquee, theme, zoom) {
  const x = Math.min(marquee.start.x, marquee.current.x);
  const y = Math.min(marquee.start.y, marquee.current.y);
  const width = Math.abs(marquee.current.x - marquee.start.x);
  const height = Math.abs(marquee.current.y - marquee.start.y);
  const color = marquee.subtractive ? theme.handle : theme.selection;
  return node('rect', {
    x,
    y,
    width,
    height,
    fill: color,
    'fill-opacity': 0.08,
    stroke: color,
    'stroke-width': 1 / zoom,
    'stroke-dasharray': `${5 / zoom} ${4 / zoom}`,
    'pointer-events': 'none'
  });
}

function multiSelection(elements, theme, zoom, ctx) {
  const group = node('g', { 'pointer-events': 'none' });
  for (const element of elements) {
    const box = bounds(element, ctx);
    const item = node('g');
    if (!isPath(element) && !isBlob(element) && element.rotation) {
      item.setAttribute('transform', `rotate(${element.rotation} ${element.x} ${element.y})`);
    }
    append(
      item,
      node('rect', {
        x: box.x,
        y: box.y,
        width: box.w,
        height: box.h,
        fill: 'none',
        stroke: theme.selection,
        'stroke-opacity': 0.55,
        'stroke-width': 1 / zoom,
        'stroke-dasharray': `${3 / zoom} ${3 / zoom}`
      })
    );
    append(group, item);
  }
  const box = groupBounds(elements, ctx);
  const padding = 6 / zoom;
  const cx = box.x + box.w / 2;
  const top = box.y - padding;
  const handle = box.y - 32 / zoom;
  append(
    group,
    node('rect', {
      x: box.x - padding,
      y: box.y - padding,
      width: box.w + padding * 2,
      height: box.h + padding * 2,
      fill: 'none',
      stroke: theme.selection,
      'stroke-width': Math.max(1, 1.4 / zoom),
      'stroke-dasharray': `${5 / zoom} ${4 / zoom}`
    })
  );
  append(
    group,
    node('line', {
      x1: cx,
      y1: top,
      x2: cx,
      y2: handle,
      stroke: theme.selection,
      'stroke-width': Math.max(1, 1.1 / zoom)
    })
  );
  append(
    group,
    node('circle', {
      cx,
      cy: handle,
      r: 7 / zoom,
      fill: theme.paper,
      stroke: theme.rotation,
      'stroke-width': 2 / zoom
    })
  );
  return group;
}

function rotationPivot(pivot, angle, theme, zoom) {
  const group = node('g', { 'pointer-events': 'none' });
  append(
    group,
    node('circle', {
      cx: pivot.x,
      cy: pivot.y,
      r: 3 / zoom,
      fill: theme.rotation,
      stroke: theme.paper,
      'stroke-width': 1 / zoom
    })
  );
  if (Number.isFinite(angle)) {
    const label = node('text', {
      x: pivot.x + 10 / zoom,
      y: pivot.y - 10 / zoom,
      fill: theme.rotation,
      stroke: theme.paper,
      'stroke-width': 2 / zoom,
      'paint-order': 'stroke',
      'font-family': 'Arial, sans-serif',
      'font-size': 13 / zoom,
      'font-weight': 700
    });
    label.textContent = `${Math.round(angle)}°`;
    append(group, label);
  }
  return group;
}

function gridPath(doc, theme, zoom) {
  const size = Math.max(8, doc.grid?.size || 100);
  const parts = [];
  const step = size;
  for (let x = step; x < doc.width; x += step) parts.push(`M${x} 0V${doc.height}`);
  for (let y = step; y < doc.height; y += step) parts.push(`M0 ${y}H${doc.width}`);
  return node('path', {
    d: parts.join(''),
    fill: 'none',
    stroke: theme.grid,
    'stroke-width': Math.max(0.5, 1 / zoom),
    'pointer-events': 'none'
  });
}

function snapRing(element, theme, zoom) {
  return node('circle', {
    cx: element.x,
    cy: element.y,
    r: 36,
    fill: 'none',
    stroke: theme.selection,
    'stroke-width': 3 / zoom,
    'pointer-events': 'none'
  });
}

function selectionBox(element, theme, zoom, ctx) {
  const box = bounds(element, ctx);
  const group = node('g', { 'pointer-events': 'none' });
  const rotated = !isPath(element) && !isBlob(element) && element.rotation;
  if (rotated) {
    group.setAttribute('transform', `rotate(${element.rotation} ${element.x} ${element.y})`);
  }
  append(
    group,
    node('rect', {
      x: box.x - 8 / zoom,
      y: box.y - 8 / zoom,
      width: box.w + 16 / zoom,
      height: box.h + 16 / zoom,
      fill: 'none',
      stroke: theme.selection,
      'stroke-width': Math.max(1, 1.3 / zoom),
      'stroke-dasharray': `${5 / zoom} ${4 / zoom}`
    })
  );
  const cx = box.x + box.w / 2;
  const top = box.y - 8 / zoom;
  const handle = box.y - 32 / zoom;
  append(
    group,
    node('line', {
      x1: cx,
      y1: top,
      x2: cx,
      y2: handle,
      stroke: theme.selection,
      'stroke-width': Math.max(1, 1.3 / zoom)
    })
  );
  append(
    group,
    node('circle', {
      cx,
      cy: handle,
      r: 7 / zoom,
      fill: theme.paper,
      stroke: theme.rotation,
      'stroke-width': 2 / zoom
    })
  );
  return group;
}

function closedPathData(points) {
  if (!points?.length) return '';
  const parts = [`M${points[0].x} ${points[0].y}`];
  for (let i = 0; i < points.length; i++) {
    const a = points[i];
    const b = points[(i + 1) % points.length];
    parts.push(
      `C${a.x + (a.ox || 0)} ${a.y + (a.oy || 0)} ${b.x + (b.ix || 0)} ${b.y + (b.iy || 0)} ${b.x} ${b.y}`
    );
  }
  parts.push('Z');
  return parts.join('');
}

function blobBezierUi(element, theme, zoom, activeHoleId = null) {
  const group = node('g', { 'pointer-events': 'none' });
  for (const hole of element.holes ?? []) {
    append(
      group,
      node('path', {
        d: closedPathData(hole.points),
        fill: 'none',
        stroke: theme.selection,
        'stroke-opacity': 0.5,
        'stroke-width': Math.max(0.8, 1.1 / zoom),
        'stroke-dasharray': `${4 / zoom} ${4 / zoom}`
      })
    );
  }
  const hole = activeHoleId
    ? element.holes?.find(item => item.id === activeHoleId) ?? null
    : null;
  if (hole) {
    append(group, bezierUi({ points: hole.points }, theme, zoom, true));
  } else {
    append(group, bezierUi(element, theme, zoom, true));
  }
  return group;
}

function bezierUi(element, theme, zoom, closed = false) {
  const group = node('g', { 'pointer-events': 'none' });
  const points = element.points || [];
  for (let i = 0; i < points.length; i++) {
    const anchor = points[i];
    const incoming = anchorCoords(anchor, 'in');
    const outgoing = anchorCoords(anchor, 'out');
    append(
      group,
      node('line', {
        x1: incoming.x,
        y1: incoming.y,
        x2: outgoing.x,
        y2: outgoing.y,
        stroke: theme.handleLine,
        'stroke-width': Math.max(0.7, 1.3 / zoom)
      })
    );
    for (const handle of [
      { ...incoming, kind: 'in' },
      { ...outgoing, kind: 'out' }
    ]) {
      if (
        (!closed && i === 0 && handle.kind === 'in') ||
        (!closed && i === points.length - 1 && handle.kind === 'out')
      ) {
        continue;
      }
      append(
        group,
        node('circle', {
          cx: handle.x,
          cy: handle.y,
          r: 5 / zoom,
          fill: theme.paper,
          stroke: theme.handle,
          'stroke-width': 1.5 / zoom
        })
      );
    }
    const linked =
      !closed &&
      ((element.startNodeId && i === 0) || (element.endNodeId && i === points.length - 1));
    const size = 6 / zoom;
    append(
      group,
      node('rect', {
        x: anchor.x - size,
        y: anchor.y - size,
        width: size * 2,
        height: size * 2,
        fill: theme.paper,
        stroke: linked ? theme.rotation : theme.selection,
        'stroke-width': 2 / zoom
      })
    );
  }
  return group;
}
