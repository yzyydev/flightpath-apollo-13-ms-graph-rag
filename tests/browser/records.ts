import { readFileSync } from "node:fs";
import type { Graph, Passage } from "../../src/model";

export const graph: Graph = JSON.parse(
  readFileSync("public/graph.json", "utf8"),
);
export const archive: Passage[] = JSON.parse(
  readFileSync("public/archive.json", "utf8"),
);
export const byId = new Map(archive.map((p) => [p.id, p]));
