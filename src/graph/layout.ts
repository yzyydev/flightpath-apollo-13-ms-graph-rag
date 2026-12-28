import { type Edge, type Graph, type Category, other } from "../model.ts";

export type Point = { x: number; y: number };
export type Box = Point & { w: number; h: number };
export type Camera = Point & { k: number };
export const home: Camera = { x: 0, y: 0, k: 1 };

export function clamp(n: number, min: number, max: number) {
  return Math.min(max, Math.max(min, n));
}

// A connected first view. Each link adds one landmark to the Apollo 13
// story. Their actual endpoints are read from the index by GraphMap.
export const overviewLinks = [
  "R1",
  "R2",
  "R3",
  "R13",
  "R40",
  "R39",
  "R68",
  "R30",
  "R141",
  "R67",
  "R79",
  "R119",
  "R123",
];

// Leave breathing room for names around the patch. When the map expands
// each landmark eases to its permanent position in the full index.
export const overviewPositions: Record<string, [number, number]> = {
  apollo: [492, 329],
  swigert: [137, 112],
  lovell: [340, 55],
  haise: [539, 84],
  ground: [117, 303],
  aquarius: [172, 532],
  odyssey: [353, 594],
  tank2: [745, 91],
  cells: [896, 211],
  accident: [691, 266],
  moon: [684, 470],
  return: [866, 418],
  earth: [834, 587],
  landing: [549, 613],
};

// Keep a compact investigation in view while retaining the surrounding network.
// The frame is independent of hover and manual pan. Leave the controls clear.
export function framePoints(
  points: Point[],
  width: number,
  height: number,
): Camera {
  if (!points.length || width <= 0 || height <= 0) return home;
  const xs = points.map((p) => p.x),
    ys = points.map((p) => p.y);
  const left = Math.min(...xs),
    right = Math.max(...xs);
  const top = Math.min(...ys),
    bottom = Math.max(...ys);
  const small = width < 640;
  const k = Math.min(
    small ? 2.45 : 2.05,
    (width - (small ? 160 : 245)) / Math.max(1, right - left),
    (height - (small ? 200 : 290)) / Math.max(1, bottom - top),
  );
  if (k < 1.04) return home;
  return {
    x: (width - (left + right) * k) / 2 - (small ? 10 : 0),
    y: (height - (top + bottom) * k) / 2 - 7,
    k,
  };
}

export type Placement = [x: number, y: number, r: number, priority?: number];
// Fixed landmarks keep the map legible and preserve spatial memory when a
// question, selection or filter changes. Connections come from the index.
export const positions: Record<string, Placement> = {
  apollo: [496, 330, 43, 5],
  ground: [195, 208, 27, 5],
  director: [79, 263, 11, 1],
  capcom: [84, 129, 10, 1],
  lovell: [360, 114, 25, 5],
  haise: [349, 246, 21, 4],
  swigert: [222, 58, 22, 4],
  mattingly: [136, 45, 7],
  duke: [55, 72, 5],
  eecom: [88, 201, 6],
  telmu: [154, 306, 7],
  board: [478, 46, 9, 1],
  engineers: [288, 170, 7],
  test: [571, 44, 7],
  heater: [655, 31, 7],
  switches: [710, 86, 6],
  wiring: [778, 38, 10, 1],
  fans: [605, 127, 7],
  gauge: [720, 147, 8],
  stir: [521, 171, 10, 1],
  tank2: [674, 222, 27, 5],
  tank1: [851, 282, 11, 2],
  oxygen: [942, 218, 8],
  alarm: [942, 113, 6],
  bus: [866, 66, 8],
  cells: [834, 162, 20, 4],
  bay: [773, 219, 6],
  power: [929, 338, 7],
  accident: [705, 358, 25, 5],
  abort: [836, 386, 7],
  vent: [421, 205, 6],
  shutdown: [609, 290, 7],
  activation: [253, 314, 6],
  tape: [57, 358, 6],
  mailbox: [151, 372, 12, 2],
  filter: [61, 446, 7],
  co2: [123, 493, 9, 1],
  water: [184, 450, 6],
  aquarius: [304, 407, 29, 5],
  tunnel: [389, 341, 6],
  odyssey: [406, 538, 25, 5],
  service: [222, 558, 15, 3],
  descent: [327, 512, 7],
  docking: [187, 638, 6],
  batteries: [323, 631, 9, 1],
  umbilical: [418, 643, 6],
  rcs: [479, 593, 6],
  guidance: [437, 436, 8],
  saturn: [78, 579, 15, 3],
  sivb: [113, 651, 6],
  separation: [506, 498, 7],
  launch: [509, 662, 7],
  kennedy: [592, 619, 8, 1],
  fra: [681, 592, 6],
  moon: [639, 481, 26, 5],
  earth: [831, 516, 23, 5],
  flyby: [592, 389, 6],
  return: [747, 452, 9, 1],
  burn: [555, 543, 7],
  entry: [747, 543, 7],
  landing: [797, 636, 18, 4],
  pacific: [911, 588, 9, 1],
  indian: [949, 453, 6],
  iwo: [904, 662, 6],
  chutes: [948, 522, 6],
};
export const groupCenters: Point[] = [
  { x: 172, y: 174 },
  { x: 500, y: 100 },
  { x: 830, y: 168 },
  { x: 485, y: 321 },
  { x: 819, y: 468 },
  { x: 174, y: 474 },
  { x: 501, y: 546 },
];

export function pathBetween(edges: Edge[], start: string, end: string): Edge[] {
  const queue: [string, Edge[]][] = [[start, []]];
  const seen = new Set([start]);
  const links = [...edges].sort((a, b) => b.weight - a.weight);
  while (queue.length) {
    const [current, steps] = queue.shift()!;
    if (current === end) return steps;
    for (const edge of links) {
      if (edge.source !== current && edge.target !== current) continue;
      const next = other(edge, current);
      if (!seen.has(next)) {
        seen.add(next);
        queue.push([next, [...steps, edge]]);
      }
    }
  }
  return [];
}

export function through(start: string, path: Edge[]) {
  const result = [start];
  for (const e of path) result.push(other(e, result.at(-1)!));
  return result;
}
export function lineBetween(a: Point, b: Point, bend: number) {
  const x = (a.x + b.x) / 2 + (b.y - a.y) * bend;
  const y = (a.y + b.y) / 2 - (b.x - a.x) * bend;
  return "M" + a.x + " " + a.y + "Q" + x + " " + y + " " + b.x + " " + b.y;
}

// The path bends perpendicular to the chord. Use that same geometry for the
// stroke, its click target and label placement. Only route the few links in an
// answer or selected path. Layout stays independent of DOM/SVG measurements.
function curvedLink(a: Point, b: Point, bend: number) {
  const dx = b.x - a.x,
    dy = b.y - a.y;
  // Split the quadratic into short segments. For n segments the maximum
  // deviation is |bend| * chord length / (2 * n²), below the label padding.
  const n = Math.max(
    1,
    Math.ceil(Math.sqrt(2 * Math.abs(bend) * Math.hypot(dx, dy))),
  );
  const samples = Array.from({ length: n + 1 }, (_, i) => {
    const t = i / n,
      s = 2 * t * (1 - t) * bend;
    return { x: a.x + dx * t + dy * s, y: a.y + dy * t - dx * s };
  });
  function intersects({ x, y, w, h }: Box) {
    for (let i = 1; i < samples.length; i++) {
      const p = samples[i - 1],
        q = samples[i];
      const u = q.x - p.x,
        v = q.y - p.y;
      // Test the rectangle axes and the segment normal (separating axes).
      if (
        Math.abs(p.x + q.x - 2 * x) <= w + Math.abs(u) &&
        Math.abs(p.y + q.y - 2 * y) <= h + Math.abs(v) &&
        2 * Math.abs((p.x - x) * v - (p.y - y) * u) <=
          w * Math.abs(v) + h * Math.abs(u)
      )
        return true;
    }
    return false;
  }
  return { d: lineBetween(a, b, bend), intersects };
}

export function linkBend(index: number) {
  return ((index % 5) - 2) * 0.054 + (index % 2 ? 0.052 : -0.052);
}

export function routeLink(
  a: Point,
  b: Point,
  index: number,
  obstacles: (Box & { weight: number })[],
) {
  // Avoid implying an extra relationship by running through a third node.
  // Prefer the original arc, then shallow detours in either direction.
  let best = curvedLink(a, b, linkBend(index));
  const cost = (curve: typeof best) =>
    obstacles.reduce(
      (n, box) => n + (curve.intersects(box) ? box.weight : 0),
      0,
    );
  let score = cost(best);
  for (const bend of [
    0, 0.1, -0.1, 0.2, -0.2, 0.33, -0.33, 0.48, -0.48, 0.66, -0.66,
  ]) {
    if (!score) break;
    const curve = curvedLink(a, b, bend);
    const next = cost(curve);
    if (next < score) {
      best = curve;
      score = next;
    }
  }
  return best;
}

function randomStream(seed: number) {
  return () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296;
  };
}

export function sourcePoints(graph: Graph) {
  const result: {
    id: string;
    parent: string;
    x: number;
    y: number;
    r: number;
    type: Category;
  }[] = [];
  const random = randomStream(13);
  const nodes = [...graph.nodes].sort(
    (a, b) => positions[b.id][2] - positions[a.id][2],
  );
  const refs = new Set(graph.nodes.flatMap((n) => n.refs));
  // Draw each cited passage once. Assign shared passages to nearby hubs in
  // round-robin order. The node inspector always shows the complete list.
  const attached = new Map<string, number>();
  for (const id of refs) {
    const parents = nodes.filter((n) => n.refs.includes(id));
    const weight = (key: string) =>
      (attached.get(key) ?? 0) / positions[key][2];
    const parent = parents.sort((a, b) => weight(a.id) - weight(b.id))[0];
    attached.set(parent.id, (attached.get(parent.id) ?? 0) + 1);
    const [px, py, pr] = positions[parent.id];
    let best = { x: px, y: py };
    let bestDistance = -Infinity;
    for (let i = 0; i < 80; i++) {
      const angle = random() * Math.PI * 2;
      const dist = pr + 20 + random() * 84;
      const x = px + dist * Math.cos(angle);
      const y = py + dist * Math.sin(angle);
      let nearest = Math.min(x - 6, 994 - x, y - 6, 674 - y);
      for (const n of nodes) {
        const [nx, ny, nr, priority] = positions[n.id];
        nearest = Math.min(
          nearest,
          Math.hypot(x - nx, y - ny) - nr,
          priority
            ? Math.hypot((x - nx) * 0.44, y - ny - nr - 17) - 13
            : Infinity,
        );
      }
      for (const p of result)
        nearest = Math.min(nearest, Math.hypot(x - p.x, y - p.y) - p.r);
      if (nearest > bestDistance) {
        bestDistance = nearest;
        best = { x, y };
      }
      if (nearest > 21 && i >= 3) break;
    }
    result.push({
      ...best,
      parent: parent.id,
      id,
      r: 1.75 + random() * 2.75,
      type: parent.type,
    });
  }
  return result;
}

export const stars = (() => {
  const rand = randomStream(1970);
  return Array.from({ length: 680 }, (_, i) => ({
    x: rand() * 100,
    y: rand() * 100,
    r: i % 59 === 0 ? 1.18 : 0.25 + 0.58 * rand(),
    opacity: 0.1 + 0.48 * rand(),
  }));
})();

// A passage can support several edges. Show it once next to a link used by the
// answer, even when its usual home in the full graph is several hops away.
export function positionCitations(
  ids: string[],
  links: Edge[],
  nodes: (Point & { id: string; r: number })[],
  cam: Camera,
  width: number,
  height: number,
) {
  const placements = new Map<string, Point & { parent: string }>();
  const compact = width < 640;
  const scale = cam.k;
  const selected = new Set(links.flatMap((e) => [e.source, e.target]));
  for (const id of ids) {
    const parents = new Set(
      links
        .filter((e) => e.refs.includes(id))
        .flatMap((e) => [e.source, e.target]),
    );
    let cost = Infinity;
    let best;
    for (const anchor of nodes.filter((n) => parents.has(n.id))) {
      // Prefer space above the entity. The first label candidate is below it.
      for (let i = 0; i < 32; i++) {
        const angle = (((i % 16) - 4) * Math.PI) / 8;
        const distance =
          anchor.r + ((compact ? 30 : 53) + 26 * Math.floor(i / 16)) / scale;
        const x = anchor.x + distance * Math.cos(angle);
        const y = anchor.y + distance * Math.sin(angle);
        const px = x * scale + cam.x,
          py = y * scale + cam.y;
        const outside =
          px < 14 ||
          px > width - (compact ? 55 : 78) ||
          py < (compact ? 64 : 84) ||
          py > height - (compact ? 59 : 82);
        let score =
          (outside ? 500 : 0) + Math.floor(i / 16) * 5 + Math.sin(angle);
        for (const n of nodes) {
          const gap = Math.hypot(n.x - x, n.y - y) * scale - n.r * scale;
          if (gap < 16) score += selected.has(n.id) ? 140 : 7;
          if (
            selected.has(n.id) &&
            Math.abs(n.x - x) * scale < 51 &&
            Math.abs(n.y + n.r + 15 / scale - y) * scale < 22
          )
            score += 12;
        }
        for (const p of placements.values()) {
          const gap = Math.hypot(p.x - x, p.y - y) * scale;
          if (gap < 25) score += 200;
          if (gap < 38) score += 4;
          if (p.parent === anchor.id) score += 2;
        }
        if (score < cost) {
          best = { x, y, parent: anchor.id };
          cost = score;
        }
      }
    }
    if (best) placements.set(id, best);
  }
  return placements;
}
