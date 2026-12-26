import { type Edge, type Graph, type Category, other } from "./model";

export type Point = { x: number; y: number };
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
export const groupColors = [
  "#5fa7ff",
  "#4edbb9",
  "#ae8bfd",
  "#fb784a",
  "#f2c56b",
  "#e783b3",
  "#79c6f4",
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
