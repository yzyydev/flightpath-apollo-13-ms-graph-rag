import {
  clamp,
  type Box,
  type Camera,
  type Point,
  type routeLink,
} from "./layout";

export function overlaps(a: Box, b: Box) {
  return (
    Math.abs(a.x - b.x) < (a.w + b.w) / 2 &&
    Math.abs(a.y - b.y) < (a.h + b.h) / 2
  );
}

type LabelFrame = {
  cam: Camera;
  w: number;
  h: number;
  quiet: boolean;
  obstacles: Box[];
  taken: Box[];
  highlights: ReturnType<typeof routeLink>[];
  circles: (Point & { id: string; r: number })[];
  strong: Set<string>;
  evidenceDots: Point[];
  badgeRadius: number;
  textWidth: (name: string) => number;
};

type Landmark = {
  id: string;
  name: string;
  origin: Point;
  label: Box;
  fontSize: number;
  baseline: number;
  gap: number;
  neighbors: Point[];
};

/**
 * Rank label positions in graph coordinates, without touching the DOM. The
 * caller reserves the winning box before placing the next landmark.
 */
export function placeLabel(frame: LabelFrame, landmark: Landmark) {
  const {
    cam,
    w,
    h,
    quiet,
    obstacles,
    taken,
    highlights,
    circles,
    strong,
    evidenceDots,
    badgeRadius,
    textWidth,
  } = frame;
  const {
    id,
    name,
    origin: p,
    label,
    fontSize: fs,
    baseline,
    gap,
    neighbors,
  } = landmark;
  const weak = (key: string) => !quiet && !strong.has(key);

  function score(
    { penalty, ...offset }: Point & { penalty: number },
    label: Box,
    rows?: string[],
  ) {
    const x = p.x + offset.x,
      y = p.y + offset.y - fs * 0.32;
    const area = { ...label, x, y };
    const outside =
      (x - label.w / 2) * cam.k + cam.x < 3 ||
      (x + label.w / 2) * cam.k + cam.x > w - 3 ||
      (y - label.h / 2) * cam.k + cam.y < 3 ||
      (y + label.h / 2) * cam.k + cam.y > h - 3 ||
      obstacles.some((frame) => overlaps(frame, area));
    const conflicts = taken.filter((other) => overlaps(area, other)).length;
    // All highlighted links matter, including curves between two other
    // landmarks. Keep the lighter direction test for the full map.
    const crosses =
      highlights.some((link) => link.intersects(area)) ||
      neighbors.some((end) => {
        const dx = end.x - p.x,
          dy = end.y - p.y;
        const t = dy ? (y - p.y) / dy : -1;
        const u = dx ? (x - p.x) / dx : -1;
        return (
          (t > 0 && t < 1 && Math.abs(p.x + dx * t - x) < label.w / 2) ||
          (u > 0 && u < 1 && Math.abs(p.y + dy * u - y) < label.h / 2)
        );
      });
    const collisions = circles.reduce((cost, other) => {
      if (other.id === id) return cost;
      if (
        Math.abs(other.x - x) < label.w / 2 + other.r &&
        Math.abs(other.y - y) < label.h / 2 + other.r
      )
        return cost + (weak(other.id) ? 1 : 36);
      return cost;
    }, 0);
    const sourcesUnderLabel = evidenceDots.some(
      (dot) =>
        Math.abs(dot.x - x) < label.w / 2 + badgeRadius / cam.k &&
        Math.abs(dot.y - y) < label.h / 2 + badgeRadius / cam.k,
    );
    return {
      offset: { ...offset, rows },
      area,
      cost:
        180 * Number(outside) +
        48 * conflicts +
        collisions +
        (highlights.length ? 18 : quiet ? 0.04 : 3) * Number(crosses) +
        penalty +
        5 * Number(sourcesUnderLabel),
    };
  }
  // Some long names cannot fit beside the node or directly above it.
  // Slide those to the left or right while keeping one end near the node.
  const options = (
    shifts: number[],
    distances: number[],
    label: Box,
    rows?: string[],
  ) =>
    [
      { x: gap + label.w / 2, y: fs * 0.32, penalty: 0.25 },
      { x: -gap - label.w / 2, y: fs * 0.32, penalty: 0.25 },
      ...distances.flatMap((distance) =>
        shifts.flatMap((fraction) => {
          const extra = (distance + (rows ? 0.56 : 0)) * fs;
          const shift = fraction * label.w;
          const within = clamp(
            shift,
            (4 - cam.x) / cam.k + label.w / 2 - p.x,
            (w - 4 - cam.x) / cam.k - label.w / 2 - p.x,
          );
          const x =
            highlights.length || Math.abs(within - shift) <= fs
              ? within
              : shift;
          const penalty =
            distance * (highlights.length ? 2.4 : 5) + Math.abs(fraction) * 6;
          return [
            { x, y: baseline + extra, penalty },
            { x, y: -gap - fs * 0.1 - extra, penalty: penalty + 0.1 },
          ];
        }),
      ),
    ]
      .map((candidate) => score(candidate, label, rows))
      .reduce((best, candidate) =>
        candidate.cost < best.cost ? candidate : best,
      );
  let best = options([0, -0.4, 0.4], [0, 1], label);
  if (best.cost >= (highlights.length ? 18 : 36)) {
    const place = (box: Box, rows?: string[]) =>
      options(
        [
          0, -0.2, 0.2, -0.34, 0.34, -0.46, 0.46, -0.55, 0.55, -0.65, 0.65,
          -0.75, 0.75,
        ],
        [0, 0.5, 1, 1.5, 2, 2.5, 3, 3.5, 4, 4.5, 5],
        box,
        rows,
      );
    const fallback = highlights.length
      ? place(label)
      : options([0, -0.25, 0.25, -0.46, 0.46], [0, 0.5, 1, 2, 3], label);
    if (fallback.cost < best.cost) best = fallback;
    // Only pay for font metrics when the conservative box doesn't fit.
    if (highlights.length && best.cost >= 18) {
      const measured = place({
        ...label,
        w: textWidth(name) * fs + 4 / cam.k,
      });
      if (measured.cost < best.cost) best = measured;
    }
    // A two-line name is easier to match than one several symbols away.
    if (highlights.length && best.cost >= 18 && name.includes(" ")) {
      const words = name.split(" ");
      const rows = [words[0], words.slice(1).join(" ")];
      const wrapped = place(
        {
          ...label,
          w: Math.max(...rows.map(textWidth)) * fs + 5 / cam.k,
          h: label.h + fs * 1.12,
        },
        rows,
      );
      if (wrapped.cost + 2 < best.cost) best = wrapped;
    }
  }

  return best;
}
