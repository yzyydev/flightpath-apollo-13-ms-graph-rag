import { useState } from "react";
import {
  ArrowDownUp,
  ArrowRight,
  ArrowUpRight,
  ChevronRight,
  CircleDot,
  Network,
  Route,
  Sparkles,
} from "lucide-react";
import { categories, other, useMission, type Edge, type Focus } from "./model";
import { Back, Citation, SourceList } from "./ui";
import { through } from "./layout";

function EntityLink({ id }: { id: string }) {
  const { nodes, select } = useMission();
  const node = nodes[id];
  return (
    <button
      className="entity-link"
      onClick={() => select({ kind: "node", id })}
    >
      <i className="dot" style={{ background: categories[node.type].color }} />
      {node.name}
      <ArrowUpRight size={14} />
    </button>
  );
}

export function Inspector({
  focus,
  back,
  startPath,
  backLabel,
}: {
  focus: NonNullable<Focus>;
  back: () => void;
  startPath: (key: string) => void;
  backLabel: string;
}) {
  const { graph, select, nodes, edges, ask } = useMission();
  const [showAll, show] = useState(false);
  const header = <Back close={back}>{backLabel}</Back>;
  if (focus.kind === "group") {
    const g = graph.groups.find((g) => g.id === focus.id)!;
    const children = graph.groups.filter((v) => v.parent === g.id);
    return (
      <div className="rail-body detail-body">
        {header}
        <div className="eyebrow">
          <Network size={16} />
          Leiden community · Level {g.level}
        </div>
        <h2>{g.title}</h2>
        <p>{g.summary}</p>
        <h3 className="detail-subhead">Report findings</h3>
        <div className="findings">
          {g.highlights.map((r) => (
            <p key={r}>
              {edges[r].description}{" "}
              {edges[r].refs.map((ref) => (
                <Citation key={ref} uid={ref} />
              ))}
            </p>
          ))}
        </div>
        {children.length > 0 && (
          <>
            <h3 className="detail-subhead">Subcommunities</h3>
            {children.map((c) => (
              <button
                key={c.id}
                className="child-group"
                onClick={() => select({ kind: "group", id: c.id })}
              >
                {c.title}
                <ChevronRight size={14} />
              </button>
            ))}
          </>
        )}
        <h3 className="detail-subhead">
          Entities <span>{g.nodes.length}</span>
        </h3>
        <div className="chips">
          {g.nodes.map((n) => (
            <EntityLink key={n} id={n} />
          ))}
        </div>
      </div>
    );
  }
  if (focus.kind === "edge") {
    const e = edges[focus.id];
    return (
      <div className="rail-body detail-body">
        {header}
        <h2 className="eyebrow edge-title">
          <Network size={16} />
          Relationship · {e.id}
        </h2>
        <div className="link-card">
          <EntityLink id={e.source} />
          <small>{e.relation}</small>
          <EntityLink id={e.target} />
        </div>
        <p className="link-description">{e.description}</p>
        <p className="note">
          Graph weight {e.weight}/10. This score sets the link’s importance when
          grouping entities.
        </p>
        <h3 className="detail-subhead">
          Supporting evidence <span>{e.refs.length}</span>
        </h3>
        <SourceList refs={e.refs} />
        <button
          className="button secondary wide"
          onClick={() => startPath(e.source)}
        >
          <Route size={16} />
          Trace another connection
        </button>
      </div>
    );
  }
  const n = nodes[focus.id];
  const cat = categories[n.type];
  const links = graph.edges
    .filter((e) => e.source === n.id || e.target === n.id)
    .sort((a, b) => b.weight - a.weight);
  const g = graph.groups.find((g) => !g.level && g.nodes.includes(n.id))!;
  return (
    <div className="rail-body detail-body node-info">
      {header}
      <div className="eyebrow" style={{ color: cat.color }}>
        <CircleDot size={15} />
        {cat.name} · Entity
      </div>
      <h2>{n.name}</h2>
      <p>{n.description}</p>
      <div className="answer-actions">
        <button
          className="button secondary"
          onClick={() => ask("Tell me about " + n.name, "local")}
        >
          <Sparkles size={16} />
          Ask about this
        </button>
        <button className="button secondary" onClick={() => startPath(n.id)}>
          <Route size={16} />
          Find path
        </button>
      </div>
      <h3 className="detail-subhead">Community</h3>
      <button
        className="child-group"
        onClick={() => select({ kind: "group", id: g.id })}
      >
        <Network size={16} />
        {g.title}
        <ChevronRight size={15} />
      </button>
      <h3 className="detail-subhead">
        Connections <span>{links.length}</span>
      </h3>
      <div className="neighbors">
        {links.slice(0, showAll ? undefined : 5).map((e) => {
          const next = nodes[other(e, n.id)];
          return (
            <div key={e.id}>
              <button onClick={() => select({ kind: "edge", id: e.id })}>
                <i
                  className="dot"
                  style={{ background: categories[next.type].color }}
                />
                <div>
                  <strong>{next.name}</strong>
                  <small>
                    {nodes[e.source].name} {e.relation} {nodes[e.target].name}
                  </small>
                </div>
              </button>
              <button
                className="icon"
                title={"Explore " + next.name}
                aria-label={"Go to " + next.name}
                onClick={() => select({ kind: "node", id: next.id })}
              >
                <ArrowUpRight size={16} />
              </button>
            </div>
          );
        })}
      </div>
      {links.length > 5 && (
        <button className="text-button" onClick={() => show(!showAll)}>
          {showAll ? "Show fewer" : "Show all " + links.length + " connections"}
        </button>
      )}
      <h3 className="detail-subhead">
        Source passages <span>{n.refs.length}</span>
      </h3>
      <SourceList refs={n.refs} />
    </div>
  );
}

export function PathFinder({
  start,
  end,
  path,
  change,
  close,
  selecting,
  setSelecting,
}: {
  start: string;
  end: string;
  path: Edge[];
  change: (a: string, b: string) => void;
  close: () => void;
  selecting: "start" | "end";
  setSelecting: (value: "start" | "end") => void;
}) {
  const { nodes, graph } = useMission();
  const sequence = through(start, path);
  const options = [...graph.nodes]
    .sort((a, b) => a.name.localeCompare(b.name))
    .map((n) => (
      <option key={n.id} value={n.id}>
        {n.name}
      </option>
    ));
  return (
    <div className="rail-body detail-body path-info">
      <Back close={close}>Explorer</Back>
      <div className="eyebrow">
        <Route size={16} />
        Path finder
      </div>
      <h2>Find a connection</h2>
      <p>
        Pick two entities here or on the graph. The shortest path shows how the
        records link them.
      </p>
      <div className="path-selectors">
        <label
          className={selecting === "start" ? "waiting" : ""}
          onClick={() => setSelecting("start")}
        >
          From
          <select
            value={start}
            onChange={(e) => {
              change(e.target.value, end);
              setSelecting("end");
            }}
          >
            {options}
          </select>
        </label>
        <button
          className="icon"
          aria-label="Swap endpoints"
          onClick={() => change(end, start)}
        >
          <ArrowDownUp size={16} />
        </button>
        <label
          className={selecting === "end" ? "waiting" : ""}
          onClick={() => setSelecting("end")}
        >
          To
          <select
            value={end}
            onChange={(e) => {
              change(start, e.target.value);
              setSelecting("start");
            }}
          >
            {options}
          </select>
        </label>
      </div>
      {start === end ? (
        <p className="notice">Pick two different entities to trace a path.</p>
      ) : (
        <>
          <h3 className="detail-subhead">
            {path.length} {path.length === 1 ? "connection" : "connections"}
          </h3>
          <div className="path-steps">
            {path.map((e, i) => (
              <div key={e.id}>
                <strong>
                  {nodes[sequence[i]].name} <ArrowRight size={14} />{" "}
                  {nodes[sequence[i + 1]].name}
                </strong>
                <p>
                  {e.description}{" "}
                  {e.refs.map((r) => (
                    <Citation key={r} uid={r} />
                  ))}
                </p>
                <b className="path-step">{i + 1}</b>
              </div>
            ))}
          </div>
        </>
      )}
      <p className="note">
        A link can describe an association. Following several links doesn’t by
        itself prove cause and effect.
      </p>
    </div>
  );
}
