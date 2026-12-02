/**
 * Geometry for the map editor: the reference's simplification, Bézier handles, bounds and hit
 * testing. Keeping these functions independent from the canvas makes the renderer and the
 * overlay agree on what is where.
 */

import { isBlob, isPath, number, point } from './map-data.mjs';
import { compassLabels } from './map-compass.mjs';

export function clamp(value, low, high) {
  return Math.max(low, Math.min(high, value));
}

export function lerp(a, b, t) {
  return { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t };
}

export function distance(a, b) {
  return Math.hypot(a.x - b.x, a.y - b.y);
}

/** Ramer–Douglas–Peucker, as in the reference. */
export function simplification(points, epsilon) {
  if (points.length < 3) return points;
  let best = -1;
  let bestIndex = 0;
  const a = points[0];
  const b = points[points.length - 1];
  const length = (b.x - a.x) ** 2 + (b.y - a.y) ** 2;
  for (let i = 1; i < points.length - 1; i++) {
    const t = length
      ? clamp(((points[i].x - a.x) * (b.x - a.x) + (points[i].y - a.y) * (b.y - a.y)) / length, 0, 1)
      : 0;
    const x = a.x + t * (b.x - a.x);
    const y = a.y + t * (b.y - a.y);
    const d = Math.hypot(points[i].x - x, points[i].y - y);
    if (d > best) {
      best = d;
      bestIndex = i;
    }
  }
  if (best > epsilon) {
    const left = simplification(points.slice(0, bestIndex + 1), epsilon);
    const right = simplification(points.slice(bestIndex), epsilon);
    return left.slice(0, -1).concat(right);
  }
  return [a, b];
}

/** Give every point a pair of symmetric handles (the reference's k = 0.165). */
export function softenAnchors(points, closed = false) {
  const result = points.map(p => point(p.x, p.y));
  if (result.length < 2) return result;
  for (let i = 0; i < result.length; i++) {
    const before = result[i - 1] || result[i];
    const after = result[i + 1] || result[i];
    const k = 0.165;
    result[i].ox = (after.x - before.x) * k;
    result[i].oy = (after.y - before.y) * k;
    result[i].ix = -result[i].ox;
    result[i].iy = -result[i].oy;
  }
  if (!closed) {
    result[0].ix = 0;
    result[0].iy = 0;
    result[result.length - 1].ox = 0;
    result[result.length - 1].oy = 0;
  }
  return result;
}

export function anchorCoords(p, kind) {
  if (kind === 'in') return { x: p.x + number(p.ix), y: p.y + number(p.iy) };
  if (kind === 'out') return { x: p.x + number(p.ox), y: p.y + number(p.oy) };
  return { x: p.x, y: p.y };
}

export function cubicSample(a, b, t) {
  const p0 = { x: a.x, y: a.y };
  const p1 = anchorCoords(a, 'out');
  const p2 = anchorCoords(b, 'in');
  const p3 = { x: b.x, y: b.y };
  const mt = 1 - t;
  return {
    x: mt ** 3 * p0.x + 3 * mt * mt * t * p1.x + 3 * mt * t * t * p2.x + t ** 3 * p3.x,
    y: mt ** 3 * p0.y + 3 * mt * mt * t * p1.y + 3 * mt * t * t * p2.y + t ** 3 * p3.y
  };
}

/** Append a closed cubic loop to the current canvas path. */
export function appendClosedPath(ctx, points) {
  if (!points?.length) return;
  ctx.moveTo(points[0].x, points[0].y);
  for (let i = 0; i < points.length; i++) {
    const a = points[i];
    const b = points[(i + 1) % points.length];
    ctx.bezierCurveTo(
      a.x + (a.ox || 0),
      a.y + (a.oy || 0),
      b.x + (b.ix || 0),
      b.y + (b.iy || 0),
      b.x,
      b.y
    );
  }
  ctx.closePath();
}

/** Build a blob path, including any island holes, for hit testing or painting. */
export function traceBlobPath(ctx, element) {
  ctx.beginPath();
  appendClosedPath(ctx, element.points);
  for (const hole of element.holes ?? []) {
    if ((hole.points?.length ?? 0) >= 3) appendClosedPath(ctx, hole.points);
  }
}

export function pointInBlobShape(element, p, ctx) {
  if (!ctx) return true;
  traceBlobPath(ctx, element);
  const matrix = typeof ctx.getTransform === 'function' ? ctx.getTransform() : null;
  const x = matrix ? matrix.a * p.x + matrix.c * p.y + matrix.e : p.x;
  const y = matrix ? matrix.b * p.x + matrix.d * p.y + matrix.f : p.y;
  return ctx.isPointInPath(x, y, 'evenodd');
}

/** Scale a closed shape's points and Bézier handles around a centre. */
export function scalePoints(points, center, factor) {
  return (points ?? []).map(p => ({
    x: center.x + (p.x - center.x) * factor,
    y: center.y + (p.y - center.y) * factor,
    ix: (p.ix || 0) * factor,
    iy: (p.iy || 0) * factor,
    ox: (p.ox || 0) * factor,
    oy: (p.oy || 0) * factor
  }));
}

/** The closest sampled point of a path, used for hit testing and adding anchors. */
export function nearestSegment(p, element, closed = false) {
  let best = Infinity;
  let where = null;
  const points = element.points || [];
  const limit = closed ? points.length : points.length - 1;
  for (let j = 0; j < limit; j++) {
    const a = points[j];
    const b = points[(j + 1) % points.length];
    if (!a || !b) continue;
    let previous = cubicSample(a, b, 0);
    for (let k = 1; k <= 24; k++) {
      const current = cubicSample(a, b, k / 24);
      const vx = current.x - previous.x;
      const vy = current.y - previous.y;
      const length2 = vx * vx + vy * vy;
      const fraction = length2
        ? clamp(((p.x - previous.x) * vx + (p.y - previous.y) * vy) / length2, 0, 1)
        : 0;
      const x = previous.x + fraction * vx;
      const y = previous.y + fraction * vy;
      const d = Math.hypot(p.x - x, p.y - y);
      if (d < best) {
        best = d;
        where = { segment: j, t: (k - 1 + fraction) / 24, d };
      }
      previous = current;
    }
  }
  return where;
}

/** Split a cubic at t, keeping the curve's shape and adding one anchor. */
export function splitSegment(element, part, t, closed = false) {
  const points = element.points;
  const a = points[part];
  const b = closed ? points[(part + 1) % points.length] : points[part + 1];
  if (!a || !b) return;
  const p0 = { x: a.x, y: a.y };
  const p1 = anchorCoords(a, 'out');
  const p2 = anchorCoords(b, 'in');
  const p3 = { x: b.x, y: b.y };
  const q0 = lerp(p0, p1, t);
  const q1 = lerp(p1, p2, t);
  const q2 = lerp(p2, p3, t);
  const r0 = lerp(q0, q1, t);
  const r1 = lerp(q1, q2, t);
  const s = lerp(r0, r1, t);
  a.ox = q0.x - a.x;
  a.oy = q0.y - a.y;
  b.ix = q2.x - b.x;
  b.iy = q2.y - b.y;
  const middle = point(s.x, s.y);
  middle.ix = r0.x - s.x;
  middle.iy = r0.y - s.y;
  middle.ox = r1.x - s.x;
  middle.oy = r1.y - s.y;
  if (closed && part === points.length - 1) {
    points.push(middle);
  } else {
    points.splice(part + 1, 0, middle);
  }
  if (Array.isArray(element.widths)) {
    const start = number(element.widths[part]);
    const end = number(element.widths[(part + 1) % element.widths.length], start);
    element.widths.splice(part + 1, 0, start + (end - start) * t);
  }
}

export function rotateAround(p, element, direction = 1) {
  const radians = (direction * (element.rotation || 0) * Math.PI) / 180;
  const cos = Math.cos(radians);
  const sin = Math.sin(radians);
  const dx = p.x - element.x;
  const dy = p.y - element.y;
  return {
    x: element.x + dx * cos - dy * sin,
    y: element.y + dx * sin + dy * cos
  };
}

/** Approximate bounds, matching the reference (anchor bounds for paths, measured text for labels). */
export function bounds(element, ctx = null) {
  if (isPath(element) || isBlob(element)) {
    const points = element.points || [];
    if (!points.length) return { x: 0, y: 0, w: 0, h: 0 };
    const xs = points.map(p => p.x);
    const ys = points.map(p => p.y);
    const x = Math.min(...xs);
    const y = Math.min(...ys);
    return { x, y, w: Math.max(...xs) - x, h: Math.max(...ys) - y };
  }

  const scale = element.scale || 1;
  const text = (element.text || '').split('\n');
  const longest = Math.max(...text.map(line => line.length), 2);

  if (element.type === 'node') {
    const radius = 26 * scale;
    const fontSize = 25 * scale;
    const lineHeight = fontSize * 1.04;
    const textWidth = Math.min(900, longest * fontSize * 0.68);
    if (element.labelPos === 'right') {
      return {
        x: element.x - radius - 8,
        y: element.y - radius - 8,
        w: textWidth + 2 * radius + 45,
        h: Math.max(2 * radius + 16, text.length * lineHeight + 20)
      };
    }
    if (element.labelPos === 'left') {
      return {
        x: element.x - radius - textWidth - 30,
        y: element.y - radius - 8,
        w: textWidth + 2 * radius + 45,
        h: Math.max(2 * radius + 16, text.length * lineHeight + 20)
      };
    }
    if (element.labelPos === 'above') {
      return {
        x: element.x - textWidth / 2 - 8,
        y: element.y - radius - text.length * lineHeight - 30,
        w: textWidth + 16,
        h: 2 * radius + text.length * lineHeight + 38
      };
    }
    return {
      x: element.x - textWidth / 2 - 8,
      y: element.y - radius - 8,
      w: textWidth + 16,
      h: 2 * radius + text.length * lineHeight + 35
    };
  }

  if (element.type === 'badge' || element.type === 'diamond') {
    const radius = 20 * scale;
    return { x: element.x - radius, y: element.y - radius, w: 2 * radius, h: 2 * radius };
  }

  if (element.type === 'time') {
    return { x: element.x - 140 * scale, y: element.y - 18 * scale, w: 160 * scale, h: 36 * scale };
  }

  if (element.type === 'site') {
    const radius = 18 * scale;
    const lines = (element.text || '').split('\n').filter(Boolean);
    let halfWidth = radius;
    if (ctx && lines.length) {
      ctx.save();
      ctx.font = `700 ${Math.max(9, 12 * scale)}px Arial, sans-serif`;
      halfWidth = Math.max(
        radius,
        ...lines.map(line => ctx.measureText(line).width / 2 + 6 * scale)
      );
      ctx.restore();
    }
    const textHeight = lines.length ? 6 + lines.length * 13 * scale : 0;
    return {
      x: element.x - halfWidth,
      y: element.y - radius,
      w: halfWidth * 2,
      h: radius * 2 + textHeight
    };
  }

  if (['label', 'region', 'riverLabel', 'siteLabel'].includes(element.type)) {
    const handwritten = element.type === 'siteLabel';
    const fontSize = (handwritten ? 32 : element.type === 'region' ? 22 : element.type === 'riverLabel' ? 19 : 26) * scale;
    const weight = handwritten ? 400 : element.type === 'region' ? 600 : 800;
    const family = handwritten ? '"Patrick Hand", "Segoe Print", "Comic Sans MS", cursive' : 'Arial, sans-serif';
    let width = 8;
    if (ctx) {
      ctx.save();
      ctx.font = `${weight} ${fontSize}px ${family}`;
      width = Math.max(8, ...text.map(line => ctx.measureText(line).width));
      ctx.restore();
    } else {
      width = Math.max(8, longest * fontSize * (handwritten ? 0.48 : 0.62));
    }
    const lineHeight = fontSize * (handwritten ? 1.02 : 1.15);
    const height = (text.length - 1) * lineHeight + fontSize;
    return {
      x: element.x - width / 2 - 2,
      y: element.y - height / 2 - 2,
      w: width + 4,
      h: height + 4
    };
  }

  if (element.type === 'compass') {
    const fontSize = 20 * scale;
    let halfWidth = 80 * scale;
    if (ctx) {
      ctx.save();
      ctx.font = `800 ${fontSize}px Arial, sans-serif`;
      halfWidth = Math.max(
        halfWidth,
        ...Object.values(compassLabels(element)).map(
          label => ctx.measureText(label).width / 2 + 46 * scale
        )
      );
      ctx.restore();
    }
    return {
      x: element.x - halfWidth,
      y: element.y - 125 * scale,
      w: halfWidth * 2,
      h: 250 * scale
    };
  }

  const width = longest * 18 * scale;
  return { x: element.x - width / 2, y: element.y - 20 * scale, w: width, h: text.length * 31 * scale };
}

export function rotationHandlePos(element, zoom, ctx = null) {
  const box = bounds(element, ctx);
  return rotateAround({ x: box.x + box.w / 2, y: box.y - 32 / zoom }, element);
}

/** Union of the bounds of several elements. */
export function groupBounds(elements, ctx = null) {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const element of elements) {
    const box = bounds(element, ctx);
    minX = Math.min(minX, box.x);
    minY = Math.min(minY, box.y);
    maxX = Math.max(maxX, box.x + box.w);
    maxY = Math.max(maxY, box.y + box.h);
  }
  if (!Number.isFinite(minX)) return { x: 0, y: 0, w: 0, h: 0 };
  return { x: minX, y: minY, w: maxX - minX, h: maxY - minY };
}

export function groupRotationHandle(elements, zoom, ctx = null) {
  const box = groupBounds(elements, ctx);
  return { x: box.x + box.w / 2, y: box.y - 32 / zoom };
}

export function hitBezier(p, element, zoom, closed = false) {
  const tolerance = 10 / zoom;
  const points = element.points || [];
  for (let i = 0; i < points.length; i++) {
    const anchor = points[i];
    if (distance(p, anchor) < tolerance) return { kind: 'anchor', index: i };
    const incoming = anchorCoords(anchor, 'in');
    const outgoing = anchorCoords(anchor, 'out');
    if ((closed || i > 0) && distance(p, incoming) < tolerance) return { kind: 'in', index: i };
    if ((closed || i < points.length - 1) && distance(p, outgoing) < tolerance) {
      return { kind: 'out', index: i };
    }
  }
  return null;
}

/** Topmost symbol/label first, then paths, exactly as the reference. */
export function hitTest(p, elements, zoom, ctx = null) {
  for (let i = elements.length - 1; i >= 0; i--) {
    const element = elements[i];
    if (isPath(element) || isBlob(element)) continue;
    const local = rotateAround(p, element, -1);
    if (['node', 'badge', 'diamond', 'time', 'site'].includes(element.type)) {
      const radius =
        element.type === 'node'
          ? 26 * (element.scale || 1)
          : element.type === 'time'
            ? 15 * (element.scale || 1)
            : 18 * (element.scale || 1);
      if (distance(local, element) < radius + 7 / zoom) return element;
    }
    const box = bounds(element, ctx);
    if (
      local.x >= box.x - 6 / zoom &&
      local.x <= box.x + box.w + 6 / zoom &&
      local.y >= box.y - 6 / zoom &&
      local.y <= box.y + box.h + 6 / zoom
    ) {
      return element;
    }
  }
  for (let i = elements.length - 1; i >= 0; i--) {
    const element = elements[i];
    if (isPath(element)) {
      const segment = nearestSegment(p, element);
      if (segment && segment.d < Math.max(9 / zoom, (element.width || 4) / 2 + 7 / zoom)) return element;
    } else if (isBlob(element)) {
      const box = bounds(element);
      if (
        p.x >= box.x &&
        p.x <= box.x + box.w &&
        p.y >= box.y &&
        p.y <= box.y + box.h &&
        pointInBlobShape(element, p, ctx)
      ) {
        return element;
      }
    }
  }
  return null;
}

/** A route endpoint follows its location node when the node moves. */
export function syncLinked(elements) {
  const nodes = new Map(elements.filter(e => e.type === 'node').map(e => [e.id, e]));
  for (const element of elements) {
    if (!isPath(element) || !element.points?.length) continue;
    if (element.startNodeId) {
      const node = nodes.get(element.startNodeId);
      if (node) {
        element.points[0].x = node.x;
        element.points[0].y = node.y;
      } else {
        delete element.startNodeId;
      }
    }
    if (element.endNodeId) {
      const node = nodes.get(element.endNodeId);
      if (node) {
        const last = element.points[element.points.length - 1];
        last.x = node.x;
        last.y = node.y;
      } else {
        delete element.endNodeId;
      }
    }
  }
}

export function nearestNode(elements, p, zoom, enabled = true, exclude = null) {
  if (!enabled) return null;
  let best = null;
  let minimum = Math.max(24, 15 / zoom);
  for (const element of elements) {
    if (element.type !== 'node' || element.id === exclude) continue;
    const d = distance(p, element);
    if (d < minimum) {
      minimum = d;
      best = element;
    }
  }
  return best;
}

/** The nearest path/blob anchor or location node, for the generic anchor snap. */
export function nearestAnchor(elements, p, zoom, excludeIds = null) {
  let best = null;
  let minimum = Math.max(8, 12 / zoom);
  for (const element of elements) {
    if (excludeIds?.has?.(element.id)) continue;
    if (isPath(element) || isBlob(element)) {
      for (const point of element.points ?? []) {
        const d = distance(p, point);
        if (d < minimum) {
          minimum = d;
          best = { x: point.x, y: point.y };
        }
      }
    } else if (element.type === 'node') {
      const d = distance(p, element);
      if (d < minimum) {
        minimum = d;
        best = { x: element.x, y: element.y };
      }
    }
  }
  return best;
}

export function moveElement(element, origin, dx, dy) {
  const move = p => ({ ...p, x: p.x + dx, y: p.y + dy });
  if (isPath(element) || isBlob(element)) {
    element.points = origin.points.map(move);
    if (isBlob(element)) {
      element.holes = (origin.holes ?? []).map(hole => ({
        ...hole,
        points: hole.points.map(move)
      }));
    }
    if (isPath(element)) {
      delete element.startNodeId;
      delete element.endNodeId;
    }
  } else {
    element.x = origin.x + dx;
    element.y = origin.y + dy;
  }
}

export function removeAnchor(element, index) {
  const closed = isBlob(element);
  const minimum = closed ? 3 : 2;
  if ((!isPath(element) && !closed) || element.points.length <= minimum) return false;
  element.points.splice(index, 1);
  if (Array.isArray(element.widths)) element.widths.splice(index, 1);
  if (isPath(element)) {
    delete element.startNodeId;
    delete element.endNodeId;
  }
  return true;
}

/** Linearly interpolated per-anchor widths for a tapered river. */
export function taperWidths(count, start, end) {
  if (count <= 0) return null;
  const first = number(start);
  const last = number(end);
  if (count === 1) return [first];
  return Array.from({ length: count }, (_, i) => first + (last - first) * (i / (count - 1)));
}
