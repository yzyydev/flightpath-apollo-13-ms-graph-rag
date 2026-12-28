import { useMission, type Focus } from "../model";
import { groupCenters, lineBetween, type Point } from "./layout";

const compactNames = [
  "Mission plan",
  "Crew & air",
  "Odyssey",
  "Houston",
  "Flight path",
  "Pad tests",
  "Power loss",
];
export function CommunityPlot({
  point,
  unit,
  zoom,
  focus,
  compact,
  pick,
}: {
  point: (p: Point) => Point;
  unit: number;
  zoom: number;
  focus: Focus;
  compact: boolean;
  pick: (id: number) => void;
}) {
  const { graph, nodes } = useMission();
  return (
    <>
      {graph.groups
        .filter((g) => g.level === 0)
        .map((g, index) => {
          const center = point(groupCenters[index]);
          const color = "#d3d3d3";
          const r = (53 + g.nodes.length * 2) * unit;
          const theta = (i: number) =>
            (i * 2 * Math.PI) / g.nodes.length + index;
          const location = (id: string) => {
            const i = g.nodes.indexOf(id);
            const d = r * (i % 3 === 0 ? 0.48 : 0.86);
            return { x: d * Math.cos(theta(i)), y: d * Math.sin(theta(i)) };
          };
          const selected =
            focus?.kind === "group" &&
            (focus.id === g.id ||
              graph.groups.some((c) => c.id === focus.id && c.parent === g.id));
          return (
            <g
              key={g.id}
              transform={"translate(" + center.x + "," + center.y + ")"}
              className="cluster"
              role="button"
              tabIndex={0}
              aria-label={g.title + ", " + g.nodes.length + " entities"}
              onClick={() => pick(g.id)}
              onKeyDown={(e) => {
                if (e.key === "Enter" || e.key === " ") {
                  e.preventDefault();
                  pick(g.id);
                }
              }}
            >
              <circle
                r={r + 13 * unit}
                stroke={color}
                strokeDasharray={selected ? "0" : "3 4"}
                strokeOpacity={selected ? 1 : 0.6}
                fill={color}
                fillOpacity={selected ? 0.16 : 0.06}
              />
              {graph.edges
                .filter((e) => g.edges.includes(e.id))
                .map((e) => (
                  <path
                    key={e.id}
                    d={lineBetween(
                      location(e.source),
                      location(e.target),
                      0.09,
                    )}
                    stroke={color}
                    fill="none"
                    opacity=".53"
                  />
                ))}
              {g.nodes.map((id) => {
                const p = location(id);
                return (
                  <circle
                    key={id}
                    cx={p.x}
                    cy={p.y}
                    r={(4 + Math.min(nodes[id].degree * 0.65, 7)) * unit}
                    fill={color}
                    stroke="#121212"
                    strokeWidth={1.7}
                  >
                    <title>{nodes[id].name}</title>
                  </circle>
                );
              })}
              <text
                className="graph-label"
                y={r + 13 * unit + Math.max(13, 17 * unit)}
                fontSize={Math.max(11, 14 * unit)}
              >
                {compact ? compactNames[index] : g.title}
              </text>
              {!compact && (
                <text
                  y={r + 13 * unit + Math.max(27, 35 * unit)}
                  fill={color}
                  fontSize={Math.max(10, 11 * unit)}
                  textAnchor="middle"
                >
                  {g.nodes.length} entities · {g.edges.length} links
                </text>
              )}
              {zoom > 1.5 &&
                g.nodes.map((id) => {
                  const p = location(id);
                  return (
                    <text
                      key={id}
                      x={p.x}
                      y={p.y + 15 * unit}
                      className="graph-label"
                      fontSize={7.6 * unit}
                    >
                      {nodes[id].name}
                    </text>
                  );
                })}
            </g>
          );
        })}
    </>
  );
}
