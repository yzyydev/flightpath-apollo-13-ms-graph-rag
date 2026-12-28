import { type Answer, type Data, type Focus, unique } from "../model";

type Selection = {
  subject: string;
  focus: Focus;
  paths: boolean;
  pathNodes: string[];
  pathEdges: string[];
  answer: Answer | null;
};

/**
 * A committed selection takes precedence over path and answer highlights.
 * Keep context nodes separate from the links that support an answer.
 */
export function selectNeighborhood(
  { graph, nodes, edges }: Pick<Data, "graph" | "nodes" | "edges">,
  { subject, focus, paths, pathNodes, pathEdges, answer }: Selection,
) {
  const strong = new Set<string>(),
    links = new Set<string>(),
    dim = new Set<string>();
  if (subject) {
    strong.add(subject);
    graph.edges.forEach((e) => {
      if ([e.source, e.target].includes(subject)) {
        strong.add(e.source);
        strong.add(e.target);
        links.add(e.id);
      }
    });
  } else if (focus?.kind === "edge") {
    const e = edges[focus.id];
    strong.add(e.source);
    strong.add(e.target);
    links.add(e.id);
  } else if (focus?.kind === "group") {
    const g = graph.groups.find((g) => g.id === focus.id)!;
    g.nodes.forEach((n) => strong.add(n));
    g.edges.forEach((e) => links.add(e));
  } else if (paths) {
    pathNodes.forEach((n) => strong.add(n));
    pathEdges.forEach((e) => links.add(e));
  } else if (answer) {
    for (const b of answer.blocks)
      if (b.edge) {
        const e = edges[b.edge];
        strong.add(e.source);
        strong.add(e.target);
        links.add(e.id);
      }
    answer.trace.nodes.forEach((n) => dim.add(n));
  }
  const framedNodes =
    focus?.kind === "edge"
      ? [edges[focus.id].source, edges[focus.id].target]
      : focus
        ? []
        : paths
          ? pathNodes
          : (answer?.blocks.flatMap((b) =>
              b.edge ? [edges[b.edge].source, edges[b.edge].target] : [],
            ) ?? []);
  const citationIds =
    answer && !paths && !focus && framedNodes.length
      ? unique(answer.blocks.flatMap((block) => block.refs))
      : [];
  const evidence = new Set(
    focus?.kind === "edge"
      ? edges[focus.id].refs
      : focus?.kind === "node"
        ? nodes[focus.id].refs
        : paths
          ? pathEdges.flatMap((id) => edges[id].refs)
          : answer?.blocks.flatMap((b) => b.refs),
  );

  return { strong, links, dim, framedNodes, citationIds, evidence };
}
