export type Incidence = {
  records: number;
  pairs: number;
  phrases: string[];
  units: Record<string, number[]>;
};
export type Experiment = {
  turns: Incidence;
  passages: Incidence;
  version: string;
  model: string;
};
export type Scale = "turns" | "passages";
export type Pairing = { name: string; turns: string[]; passages: string[] };

export const sizes: Scale[] = ["turns", "passages"];

// The packed data stores exactly one copy of each phrase per text unit. Its
// inverse is the native FastGraphRAG unnormalized co-occurrence graph.
export function compareScale(lab: Experiment, center: string) {
  const neighbors = new Map<string, Pairing>();
  const appearances: { turns: string[]; passages: string[] } = {
    turns: [],
    passages: [],
  };
  for (const scale of sizes) {
    const { phrases, units } = lab[scale];
    const key = phrases.indexOf(center);
    if (key === -1) continue;
    for (const [id, words] of Object.entries(units)) {
      if (!words.includes(key)) continue;
      appearances[scale].push(id);
      for (const word of words) {
        if (word === key) continue;
        const name = phrases[word];
        if (!neighbors.has(name))
          neighbors.set(name, { name, turns: [], passages: [] });
        neighbors.get(name)![scale].push(id);
      }
    }
  }
  const score = (n: Pairing) => n.passages.length + n.turns.length;
  const all = Array.from(neighbors.values()).sort(
    (a, b) => score(b) - score(a) || a.name.localeCompare(b.name),
  );
  return { all, appearances };
}

export function dictionary(lab: Experiment) {
  const freq = new Map<string, number>();
  for (const scale of sizes) {
    const graph = lab[scale];
    for (const row of Object.values(graph.units)) {
      if (row.length < 2) continue;
      for (const i of row) {
        const name = graph.phrases[i];
        freq.set(name, (freq.get(name) ?? 0) + 1);
      }
    }
  }
  return [...freq.keys()].sort(
    (a, b) => freq.get(b)! - freq.get(a)! || a.localeCompare(b),
  );
}
