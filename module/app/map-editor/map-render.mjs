/**
 * The map painter. The editor preview and the baked image call the same functions, so what the
 * Referee sees while drawing is exactly what the scene receives.
 *
 * The drawing rules, widths, dashes, font sizes and draw order are the reference's. Only the
 * colours are indirected through map-themes.mjs.
 */

import { isBlob, isPath } from './map-data.mjs';
import { getTheme } from './map-themes.mjs';
import { appendClosedPath, bounds, clamp, cubicSample, pointInBlobShape, syncLinked, traceBlobPath } from './map-geometry.mjs';
import { compassLabels, compassPlacement } from './map-compass.mjs';

export function drawPaper(ctx, doc, theme) {
  ctx.save();
  ctx.fillStyle = theme.paper;
  ctx.fillRect(0, 0, doc.width, doc.height);
  ctx.restore();
}

/** The reference's framed layout: decorated side rails and the violet top border. */
export function drawFrame(ctx, doc, theme) {
  if (doc.topLine) {
    ctx.save();
    ctx.fillStyle = theme.topLine;
    ctx.fillRect(0, 0, doc.width, 4);
    ctx.restore();
  }
  if (doc.frame) {
    const left = doc.width * 0.064;
    const right = doc.width * 0.9;
    const width = 14;
    ctx.save();
    ctx.fillStyle = theme.frame;
    ctx.fillRect(left, 0, width, doc.height);
    ctx.fillRect(right, 0, width, doc.height);
    ctx.fillStyle = theme.frameStripe;
    for (let y = 0; y < doc.height; y += 76) {
      ctx.fillRect(left, y, width, 38);
      ctx.fillRect(right, y, width, 38);
    }
    ctx.restore();
  }
}

export function drawBlob(ctx, element, theme) {
  drawBlobFill(ctx, element, theme);
  drawBlobShore(ctx, element, theme, 1);
}

function blobWater(element, theme) {
  const variant = ['lake', 'sea', 'marsh', 'pool'].includes(element.variant)
    ? element.variant
    : 'pool';
  const custom = element.color && element.color !== 'natural'
    ? theme.waterColors?.[element.color]
    : null;
  return custom ?? theme.water?.[variant] ?? { fill: theme.blob, shore: null };
}

function drawBlobFill(ctx, element, theme) {
  if ((element.points?.length ?? 0) < 3) return;
  const water = blobWater(element, theme);
  ctx.save();
  traceBlobPath(ctx, element);
  ctx.fillStyle = water.fill;
  ctx.fill('evenodd');
  ctx.restore();
}

function drawBlobShore(ctx, element, theme, widthScale = 1) {
  if ((element.points?.length ?? 0) < 3) return;
  const water = blobWater(element, theme);
  const width = Number(element.shoreWidth) || 0;
  if (!water.shore || width <= 0) return;
  ctx.save();
  ctx.strokeStyle = water.shore;
  ctx.lineWidth = width * widthScale;
  ctx.beginPath();
  appendClosedPath(ctx, element.points);
  ctx.stroke();
  for (const hole of element.holes ?? []) {
    if ((hole.points?.length ?? 0) < 3) continue;
    ctx.beginPath();
    appendClosedPath(ctx, hole.points);
    ctx.stroke();
  }
  ctx.restore();
}

function blobBox(element) {
  const box = bounds(element);
  const pad = Math.max(50, (Number(element.shoreWidth) || 0) * 2);
  return { x: box.x - pad, y: box.y - pad, w: box.w + pad * 2, h: box.h + pad * 2 };
}

function boxesOverlap(a, b) {
  return a.x <= b.x + b.w && a.x + a.w >= b.x && a.y <= b.y + b.h && a.y + a.h >= b.y;
}

function blobGroups(elements) {
  const boxes = elements.map(blobBox);
  const used = new Set();
  const groups = [];
  for (let i = 0; i < elements.length; i++) {
    if (used.has(i)) continue;
    const group = [elements[i]];
    used.add(i);
    const queue = [i];
    while (queue.length) {
      const current = queue.pop();
      for (let j = 0; j < elements.length; j++) {
        if (used.has(j) || !boxesOverlap(boxes[current], boxes[j])) continue;
        used.add(j);
        group.push(elements[j]);
        queue.push(j);
      }
    }
    groups.push(group);
  }
  return groups;
}

/** Overlapping water bodies are painted as one rim: strokes first, then all fills. */
export function drawBlobs(ctx, elements, theme) {
  for (const group of blobGroups(elements)) {
    if (group.length === 1) {
      drawBlobFill(ctx, group[0], theme);
      drawBlobShore(ctx, group[0], theme, 1);
      continue;
    }
    for (const element of group) drawBlobShore(ctx, element, theme, 2);
    for (const element of group) drawBlobFill(ctx, element, theme);
  }
}

function riverSamples(element) {
  const points = element.points ?? [];
  if (points.length < 2) return [];
  const widths =
    Array.isArray(element.widths) && element.widths.length === points.length
      ? element.widths
      : null;
  const samples = [];
  for (let i = 0; i < points.length - 1; i++) {
    const a = points[i];
    const b = points[i + 1];
    for (let step = i === 0 ? 0 : 1; step <= 24; step++) {
      const t = step / 24;
      const p = cubicSample(a, b, t);
      samples.push({
        x: p.x,
        y: p.y,
        width: widths ? widths[i] + (widths[i + 1] - widths[i]) * t : element.width || 20
      });
    }
  }
  return samples;
}

function riverColors(element, theme) {
  const custom =
    element.color && element.color !== 'natural' ? theme.waterColors?.[element.color] : null;
  return {
    bank: custom?.shore ?? theme.riverBank,
    water: custom?.fill ?? theme.riverWater
  };
}

function strokeShoreGap(ctx, from, to, width, blob, theme) {
  const water = blobWater(blob, theme);
  ctx.save();
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.strokeStyle = water.fill;
  ctx.lineWidth = Math.max(6, (width || 20) + 2);
  ctx.beginPath();
  ctx.moveTo(from.x, from.y);
  ctx.lineTo(to.x, to.y);
  ctx.stroke();
  ctx.restore();
}

/** Cut a gap in the water-body rim where a river crosses it, so the mouth is open. */
export function drawRiverMouths(ctx, rivers, blobs, theme) {
  const candidates = blobs.map(blob => ({ blob, box: bounds(blob) }));
  if (!candidates.length) return;
  const blobAt = p => {
    let found = null;
    for (const { blob, box } of candidates) {
      if (p.x < box.x || p.x > box.x + box.w || p.y < box.y || p.y > box.y + box.h) {
        continue;
      }
      if (pointInBlobShape(blob, p, ctx)) found = blob;
    }
    return found;
  };
  for (const river of rivers) {
    const samples = riverSamples(river);
    if (samples.length < 2) continue;
    let previous = blobAt(samples[0]);
    for (let i = 1; i < samples.length; i++) {
      const current = blobAt(samples[i]);
      if (current === previous) continue;
      if (previous && current) {
        previous = current;
        continue;
      }
      const blob = current ?? previous;
      const a = samples[i - 1];
      const b = samples[i];
      const dx = b.x - a.x;
      const dy = b.y - a.y;
      const length = Math.hypot(dx, dy) || 1;
      const ux = dx / length;
      const uy = dy / length;
      const cross = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
      const reach = Math.max(14, (Number(blob.shoreWidth) || 4) * 2 + 8);
      const half = reach / 2;
      strokeShoreGap(
        ctx,
        { x: cross.x - ux * half, y: cross.y - uy * half },
        { x: cross.x + ux * half, y: cross.y + uy * half },
        (a.width + b.width) / 2,
        blob,
        theme
      );
      previous = current;
    }
  }
}

export function drawLine(ctx, element, theme) {
  if ((element.points || []).length < 2) return;
  ctx.save();
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  switch (element.variant) {
    case 'route':
      ctx.strokeStyle = theme.route;
      ctx.lineWidth = element.width || 3.5;
      ctx.setLineDash([1, 7]);
      break;
    case 'route2':
      ctx.strokeStyle = theme.route2;
      ctx.lineWidth = element.width || 2.5;
      ctx.setLineDash([1, 6]);
      break;
    case 'paleWay':
      ctx.strokeStyle = theme.paleWay;
      ctx.lineWidth = element.width || 7;
      break;
    case 'contourOrange':
      ctx.strokeStyle = theme.contourOrange;
      ctx.lineWidth = element.width || 1.5;
      ctx.setLineDash([3, 5]);
      break;
    case 'contourPurple':
      ctx.strokeStyle = theme.contourPurple;
      ctx.lineWidth = element.width || 1.6;
      ctx.setLineDash([1, 6]);
      break;
    default:
      ctx.restore();
      return;
  }
  pathShape(ctx, element);
  ctx.stroke();
  ctx.restore();
}

export function drawRivers(ctx, rivers, theme) {
  for (const element of rivers) drawRiverStroke(ctx, element, theme, 'bank', 4);
  for (const element of rivers) drawRiverStroke(ctx, element, theme, 'water', 0);
}

/** A constant stroke for old rivers, or a tapered stroke sampled along the Bézier. */
function drawRiverStroke(ctx, element, theme, part, widthOffset) {
  if (element.points.length < 2) return;
  const points = element.points;
  const widths =
    Array.isArray(element.widths) && element.widths.length === points.length ? element.widths : null;
  const colors = riverColors(element, theme);
  ctx.save();
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.strokeStyle = part === 'bank' ? colors.bank : colors.water;
  if (!widths) {
    ctx.lineWidth = (element.width || 20) + widthOffset;
    pathShape(ctx, element);
    ctx.stroke();
    ctx.restore();
    return;
  }
  for (let i = 0; i < points.length - 1; i++) {
    const a = points[i];
    const b = points[i + 1];
    const widthA = widths[i] + widthOffset;
    const widthB = widths[i + 1] + widthOffset;
    let previous = cubicSample(a, b, 0);
    for (let step = 1; step <= 16; step++) {
      const t = step / 16;
      const current = cubicSample(a, b, t);
      ctx.lineWidth = widthA + (widthB - widthA) * t;
      ctx.beginPath();
      ctx.moveTo(previous.x, previous.y);
      ctx.lineTo(current.x, current.y);
      ctx.stroke();
      previous = current;
    }
  }
  ctx.restore();
}

function drawNodeLabel(ctx, element, radius, theme) {
  const lines = (element.text || '').split('\n').filter(Boolean);
  if (!lines.length) return;
  const size = Math.round(25 * (element.scale || 1));
  ctx.save();
  ctx.fillStyle = theme.nodeText;
  ctx.textBaseline = 'middle';
  ctx.font = `800 ${size}px Arial, sans-serif`;
  ctx.textAlign = 'center';
  let x = element.x;
  let y = element.y + radius + 22;
  const lineHeight = size * 1.04;
  if (element.labelPos === 'above') y = element.y - radius - size - 10 - (lines.length - 1) * lineHeight;
  if (element.labelPos === 'left') {
    x = element.x - radius - 14;
    y = element.y - ((lines.length - 1) * lineHeight) / 2;
    ctx.textAlign = 'right';
  }
  if (element.labelPos === 'right') {
    x = element.x + radius + 12;
    y = element.y - ((lines.length - 1) * lineHeight) / 2;
    ctx.textAlign = 'left';
  }
  lines.forEach((line, index) => ctx.fillText(line, x, y + index * lineHeight));
  ctx.restore();
}

/** The colours of a marker: its theme variant, else the theme's own defaults for that symbol. */
export function markerStyle(theme, type, color) {
  const variant = color ? theme.markers?.[type]?.[color] : null;
  if (variant) return variant;
  if (type === 'badge') {
    return { fill: theme.badgeFill, stroke: theme.badgeStroke, text: theme.badgeText };
  }
  if (type === 'time') {
    return {
      fill: theme.timeCircle,
      stroke: theme.timeStroke,
      text: theme.timeText,
      accent: theme.timeFill
    };
  }
  if (type === 'site') {
    return { fill: theme.site, stroke: theme.siteStroke, text: theme.siteText };
  }
  return {
    fill: theme[`${type}Fill`],
    stroke: theme[`${type}Stroke`] ?? theme[`${type}Fill`],
    text: theme[`${type}Text`]
  };
}

function drawNode(ctx, element, theme) {
  const radius = 26 * (element.scale || 1);
  const style = markerStyle(theme, 'node', element.color);
  ctx.save();
  ctx.fillStyle = style.fill;
  ctx.strokeStyle = style.stroke;
  ctx.lineWidth = 5;
  ctx.beginPath();
  ctx.arc(element.x, element.y, radius, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();
  if (element.roman) {
    ctx.fillStyle = style.text;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = `800 ${Math.max(13, radius * 0.65)}px Arial`;
    ctx.fillText(element.roman, element.x, element.y + 1);
  }
  ctx.restore();
  drawNodeLabel(ctx, element, radius, theme);
}

function drawBadge(ctx, element, theme) {
  const radius = 15 * (element.scale || 1);
  const style = markerStyle(theme, 'badge', element.color);
  ctx.save();
  ctx.fillStyle = style.fill;
  ctx.strokeStyle = style.stroke;
  ctx.lineWidth = 1.8;
  ctx.beginPath();
  ctx.arc(element.x, element.y, radius, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = style.text;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = `800 ${Math.max(11, 17 * (element.scale || 1))}px Arial`;
  ctx.fillText(element.text || '1', element.x, element.y + 1);
  ctx.restore();
}

function drawDiamond(ctx, element, theme) {
  const radius = 17 * (element.scale || 1);
  const style = markerStyle(theme, 'diamond', element.color);
  ctx.save();
  ctx.beginPath();
  ctx.moveTo(element.x, element.y - radius);
  ctx.lineTo(element.x + radius, element.y);
  ctx.lineTo(element.x, element.y + radius);
  ctx.lineTo(element.x - radius, element.y);
  ctx.closePath();
  ctx.fillStyle = style.fill;
  ctx.fill();
  if (style.stroke && style.stroke !== style.fill) {
    ctx.strokeStyle = style.stroke;
    ctx.lineWidth = 1.5;
    ctx.stroke();
  }
  ctx.font = `800 ${Math.max(12, 16 * (element.scale || 1))}px Arial`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = style.text;
  ctx.fillText(element.text || '1', element.x, element.y + 1);
  ctx.restore();
}

function drawSite(ctx, element, theme) {
  const scale = element.scale || 1;
  const radius = 16 * scale;
  const square = element.shape === 'square';
  const style = markerStyle(theme, 'site', element.color);
  ctx.save();
  ctx.fillStyle = style.fill;
  ctx.strokeStyle = style.stroke;
  ctx.lineWidth = Math.max(1, 1.4 * scale);
  ctx.lineJoin = 'round';
  ctx.beginPath();
  if (square) {
    const half = radius * 0.82;
    ctx.rect(element.x - half, element.y - half, half * 2, half * 2);
  } else {
    ctx.moveTo(element.x, element.y - radius);
    ctx.lineTo(element.x + radius * 0.9, element.y + radius * 0.68);
    ctx.lineTo(element.x - radius * 0.9, element.y + radius * 0.68);
    ctx.closePath();
  }
  ctx.fill();
  ctx.stroke();
  const lines = (element.text || '').split('\n').filter(Boolean);
  if (lines.length) {
    ctx.fillStyle = style.text;
    ctx.font = `700 ${Math.max(9, 12 * scale)}px Arial, sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'top';
    lines.forEach((line, index) => {
      ctx.fillText(line, element.x, element.y + radius + 4 + index * 13 * scale);
    });
  }
  ctx.restore();
}

function drawTime(ctx, element, theme) {
  const scale = element.scale || 1;
  const radius = 15 * scale;
  const style = markerStyle(theme, 'time', element.color);
  ctx.save();
  ctx.fillStyle = theme.timeText;
  ctx.font = `800 ${20 * scale}px Arial`;
  ctx.textAlign = 'right';
  ctx.textBaseline = 'middle';
  ctx.fillText(element.text || '09:30', element.x - 24 * scale, element.y);
  ctx.fillStyle = style.fill;
  ctx.strokeStyle = style.stroke;
  ctx.lineWidth = 2.5;
  ctx.beginPath();
  ctx.arc(element.x, element.y, radius, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = style.accent ?? style.fill;
  ctx.beginPath();
  ctx.moveTo(element.x, element.y);
  ctx.arc(
    element.x,
    element.y,
    radius - 1,
    -Math.PI / 2,
    -Math.PI / 2 + Math.PI * 2 * clamp(element.fill ?? 0.25, 0, 1)
  );
  ctx.closePath();
  ctx.fill();
  ctx.restore();
}

function labelText(element, fallback) {
  const raw = element.text || fallback;
  const upper = element.uppercase ? raw.toUpperCase() : raw;
  return upper.split('\n');
}

function applyLabelSpacing(ctx, element, scale) {
  if (typeof ctx.letterSpacing === 'string') {
    ctx.letterSpacing = `${Math.max(0, element.letterSpacing || 0) * scale}px`;
  }
}

function drawSiteLabel(ctx, element, theme) {
  const lines = labelText(element, '');
  const scale = element.scale || 1;
  const size = 32 * scale;
  const lineHeight = size * 1.05;
  ctx.save();
  applyLabelSpacing(ctx, element, size / 32);
  ctx.fillStyle = theme.siteLabel ?? theme.siteText;
  ctx.strokeStyle = theme.regionHalo;
  ctx.lineWidth = Math.max(2, 2 * scale);
  ctx.lineJoin = 'round';
  ctx.font = `400 ${size}px "Patrick Hand", "Segoe Print", "Comic Sans MS", cursive`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.translate(element.x, element.y);
  lines.forEach((line, index) => {
    const y = (index - (lines.length - 1) / 2) * lineHeight;
    if (element.halo) ctx.strokeText(line, 0, y);
    ctx.fillText(line, 0, y);
  });
  ctx.restore();
}

function drawLabel(ctx, element, theme) {
  const kind = element.type;
  if (kind === 'siteLabel') {
    drawSiteLabel(ctx, element, theme);
    return;
  }
  const lines = labelText(element, 'LABEL');
  const scale = element.scale || 1;
  ctx.save();
  ctx.fillStyle =
    kind === 'riverLabel' ? theme.riverLabel : kind === 'region' ? theme.region : theme.label;
  const size = kind === 'region' ? 22 * scale : kind === 'riverLabel' ? 19 * scale : 26 * scale;
  applyLabelSpacing(ctx, element, scale);
  ctx.font = `${kind === 'region' ? 600 : 800} ${size}px Arial, sans-serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.translate(element.x, element.y);
  lines.forEach((line, index) => {
    const y = (index - (lines.length - 1) / 2) * size * 1.15;
    if (element.halo) {
      ctx.strokeStyle = theme.regionHalo;
      ctx.lineWidth = kind === 'riverLabel' ? Math.max(3, 3.4 * scale) : 3;
      ctx.lineJoin = 'round';
      ctx.strokeText(line, 0, y);
    }
    ctx.fillText(line, 0, y);
  });
  ctx.restore();
}

/**
 * The compass rose: the drawing stays upright and the directions go around it (east at the top by
 * default, then south right, west at the bottom and north left; element.top picks the top one).
 */
function drawCompass(ctx, element, theme) {
  const scale = element.scale || 1;
  const labels = compassLabels(element);
  const place = compassPlacement(element);
  const x = element.x;
  const y = element.y;
  const top = y - 72 * scale;
  const bottom = y + 72 * scale;
  const barY = y - 16 * scale;
  const halfBar = 34 * scale;
  const ring = element.style === 'ring';
  const ringRadius = 9 * scale;
  ctx.save();
  ctx.strokeStyle = theme.label;
  ctx.fillStyle = theme.label;
  ctx.lineWidth = Math.max(1.2, 2.4 * scale);
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  const shaftTop = ring ? top + ringRadius * 2 : top;
  ctx.beginPath();
  ctx.moveTo(x, shaftTop);
  ctx.lineTo(x, bottom);
  ctx.stroke();

  ctx.beginPath();
  ctx.moveTo(x - halfBar, barY);
  ctx.lineTo(x + halfBar, barY);
  ctx.stroke();
  for (const side of [-1, 1]) {
    ctx.beginPath();
    ctx.moveTo(x + side * halfBar, barY - 6 * scale);
    ctx.lineTo(x + side * halfBar, barY + 6 * scale);
    ctx.stroke();
  }

  if (ring) {
    ctx.beginPath();
    ctx.arc(x, top + ringRadius, ringRadius, 0, Math.PI * 2);
    ctx.stroke();
  } else {
    ctx.beginPath();
    ctx.moveTo(x - 12 * scale, top + 15 * scale);
    ctx.lineTo(x, top);
    ctx.lineTo(x + 12 * scale, top + 15 * scale);
    ctx.stroke();
  }
  ctx.beginPath();
  ctx.moveTo(x - 12 * scale, bottom - 15 * scale);
  ctx.lineTo(x, bottom);
  ctx.lineTo(x + 12 * scale, bottom - 15 * scale);
  ctx.stroke();

  const size = 20 * scale;
  ctx.font = `800 ${size}px Arial, sans-serif`;
  ctx.textBaseline = 'middle';
  ctx.textAlign = 'center';
  ctx.fillText(labels[place.top], x, y - 98 * scale);
  ctx.fillText(labels[place.bottom], x, y + 100 * scale);
  ctx.textAlign = 'right';
  ctx.fillText(labels[place.left], x - halfBar - 10 * scale, barY);
  ctx.textAlign = 'left';
  ctx.fillText(labels[place.right], x + halfBar + 10 * scale, barY);
  ctx.restore();
}

function drawSymbol(ctx, element, theme) {
  ctx.save();
  if (element.rotation) {
    ctx.translate(element.x, element.y);
    ctx.rotate((element.rotation * Math.PI) / 180);
    ctx.translate(-element.x, -element.y);
  }
  if (element.type === 'node') drawNode(ctx, element, theme);
  else if (element.type === 'badge') drawBadge(ctx, element, theme);
  else if (element.type === 'diamond') drawDiamond(ctx, element, theme);
  else if (element.type === 'time') drawTime(ctx, element, theme);
  else if (element.type === 'site') drawSite(ctx, element, theme);
  else if (element.type === 'compass') drawCompass(ctx, element, theme);
  else if (['label', 'region', 'riverLabel', 'siteLabel'].includes(element.type)) drawLabel(ctx, element, theme);
  ctx.restore();
}

/** The reference's path builder: open curves, closed only for terrain pools. */
function pathShape(ctx, element) {
  const points = element.points;
  if (!points?.length) return;
  ctx.beginPath();
  ctx.moveTo(points[0].x, points[0].y);
  for (let i = 0; i < points.length - 1; i++) {
    const a = points[i];
    const b = points[i + 1];
    ctx.bezierCurveTo(
      a.x + (a.ox || 0),
      a.y + (a.oy || 0),
      b.x + (b.ix || 0),
      b.y + (b.iy || 0),
      b.x,
      b.y
    );
  }
  if (element.type === 'blob' && points.length > 2) {
    const a = points[points.length - 1];
    const b = points[0];
    ctx.bezierCurveTo(
      a.x + (a.ox || 0),
      a.y + (a.oy || 0),
      b.x + (b.ix || 0),
      b.y + (b.iy || 0),
      b.x,
      b.y
    );
    ctx.closePath();
  }
}

/** The whole map, in the reference's draw order. */
export function drawDocument(ctx, doc, themeId, options = {}) {
  const theme = getTheme(themeId).map;
  const visible = element => {
    if (element.hidden) return false;
    if (!doc.layers?.length) return true;
    const layer = doc.layers.find(item => item.id === element.layerId);
    return !layer || layer.visible !== false;
  };
  syncLinked(doc.elements);
  if (options.paper !== false) drawPaper(ctx, doc, theme);
  drawFrame(ctx, doc, theme);
  for (const element of doc.elements) {
    if (
      visible(element) &&
      isPath(element) &&
      !['river', 'stream', 'route', 'route2'].includes(element.variant)
    ) {
      drawLine(ctx, element, theme);
    }
  }
  drawRivers(
    ctx,
    doc.elements.filter(
      element => visible(element) && isPath(element) && ['river', 'stream'].includes(element.variant)
    ),
    theme
  );
  const blobs = doc.elements.filter(element => visible(element) && isBlob(element));
  drawBlobs(ctx, blobs, theme);
  drawRiverMouths(
    ctx,
    doc.elements.filter(
      element => visible(element) && isPath(element) && ['river', 'stream'].includes(element.variant)
    ),
    blobs,
    theme
  );
  for (const element of doc.elements) {
    if (visible(element) && isPath(element) && ['route', 'route2'].includes(element.variant)) {
      drawLine(ctx, element, theme);
    }
  }
  for (const element of doc.elements) {
    if (visible(element) && !isPath(element) && !isBlob(element)) drawSymbol(ctx, element, theme);
  }
}

export function drawDraft(ctx, draft, themeId) {
  if (!draft) return;
  const theme = getTheme(themeId).map;
  if (draft.type === 'island') {
    ctx.save();
    ctx.beginPath();
    appendClosedPath(ctx, draft.points);
    ctx.strokeStyle = theme.selection;
    ctx.lineWidth = 2;
    ctx.setLineDash([6, 4]);
    ctx.stroke();
    ctx.restore();
  } else if (draft.type === 'blob') drawBlob(ctx, draft, theme);
  else if (['river', 'stream'].includes(draft.variant)) drawRivers(ctx, [draft], theme);
  else drawLine(ctx, draft, theme);
}

export function drawSnapRing(ctx, node, zoom, themeId) {
  if (!node) return;
  const theme = getTheme(themeId).map;
  ctx.save();
  ctx.strokeStyle = theme.selection;
  ctx.lineWidth = 3 / zoom;
  ctx.beginPath();
  ctx.arc(node.x, node.y, 36, 0, Math.PI * 2);
  ctx.stroke();
  ctx.restore();
}

export function renderMap(canvas, doc, themeId, draft = null, snapNode = null, zoom = 1) {
  if (!canvas) return null;
  if (canvas.width !== doc.width) canvas.width = doc.width;
  if (canvas.height !== doc.height) canvas.height = doc.height;
  const ctx = canvas.getContext('2d');
  ctx.clearRect(0, 0, doc.width, doc.height);
  drawDocument(ctx, doc, themeId);
  drawDraft(ctx, draft, themeId);
  drawSnapRing(ctx, snapNode, zoom, themeId);
  return ctx;
}

export function createBakeCanvas(doc, themeId, { transparent = false, scale = 1 } = {}) {
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(doc.width * scale));
  canvas.height = Math.max(1, Math.round(doc.height * scale));
  const ctx = canvas.getContext('2d');
  if (scale !== 1) ctx.scale(scale, scale);
  drawDocument(ctx, doc, themeId, { paper: !transparent });
  return canvas;
}
