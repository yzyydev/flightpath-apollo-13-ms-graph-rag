import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type PointerEvent,
  type WheelEvent,
} from "react";
import {
  Aperture,
  BatteryCharging,
  Bolt,
  Box,
  CircleDot,
  Cylinder,
  Earth,
  Expand,
  Flame,
  GitFork,
  Headphones,
  MapPin,
  Maximize,
  Minus,
  Moon,
  Network,
  Orbit,
  Plus,
  RadioTower,
  Rocket,
  Route,
  Satellite,
  Search,
  Shrink,
  SlidersHorizontal,
  Waves,
  Wrench,
  X,
  Zap,
} from "lucide-react";
import {
  categories,
  kinds,
  useMission,
  type Answer,
  type Category,
  type Focus,
  type Node,
} from "./model";
import {
  groupCenters,
  groupColors,
  lineBetween,
  positions,
  sourcePoints,
  stars,
  type Point,
} from "./layout";

type Camera = { x: number; y: number; k: number };
const home: Camera = { x: 0, y: 0, k: 1 };
type Props = {
  focus: Focus;
  answer: Answer | null;
  paths: boolean;
  togglePath: () => void;
  pathNodes: string[];
  pathEdges: string[];
  chooseNode: (id: string) => void;
};
const portraits: Record<string, [number, number, number]> = {
  lovell: [601, 389, 267],
  haise: [284, 365, 286],
  swigert: [841, 392, 238],
};
const symbols: Record<string, typeof Network> = {
  ground: RadioTower,
  apollo: Rocket,
  aquarius: Satellite,
  odyssey: Orbit,
  saturn: Rocket,
  service: Box,
  tank2: Cylinder,
  cells: Bolt,
  accident: Zap,
  moon: Moon,
  earth: Earth,
  landing: Waves,
  batteries: BatteryCharging,
  stir: Aperture,
  board: Search,
  return: GitFork,
  kennedy: MapPin,
  mailbox: Wrench,
  capcom: Headphones,
  launch: Flame,
};
const focusKey = (focus: Focus) => (focus?.kind === "node" ? focus.id : "");
function matching(node: Node, query: string) {
  const text = query.toLowerCase().trim().replaceAll("₂", "2");
  return (node.name + " " + node.aliases)
    .toLowerCase()
    .replaceAll("₂", "2")
    .includes(text);
}
function clamp(n: number, min: number, max: number) {
  return Math.min(max, Math.max(min, n));
}

function DotIcon({ node, r, color }: { node: Node; r: number; color: string }) {
  const Icon = symbols[node.id] ?? CircleDot;
  const portrait = portraits[node.id];
  const badge = node.id === "apollo";
  const big = r >= 14 || positions[node.id][2] >= 15;
  const sw = big ? 1.8 : 1.15;
  return (
    <>
      <circle
        r={r + Math.max(3, r * 0.2)}
        fill={color}
        opacity={big ? ".09" : ".12"}
        stroke={big ? color : "none"}
        strokeWidth=".6"
      />
      {big && (
        <circle
          r={r + 3}
          fill="#090d13"
          stroke={color}
          strokeOpacity=".27"
          strokeWidth=".65"
        />
      )}
      <circle
        r={r}
        fill={big ? "#0e141e" : color}
        stroke={big ? color : "rgba(255,255,255,.44)"}
        strokeWidth={sw}
      />
      {big && <circle r={r - 0.6} fill={color} fillOpacity=".2" />}
      {badge ? (
        <image
          href="/photos/patch.png"
          x={-r * 1.085}
          y={-r * 1.085}
          width={r * 2.17}
          height={r * 2.17}
          clipPath="url(#clip-apollo)"
        />
      ) : portrait ? (
        <g clipPath={"url(#clip-" + node.id + ")"}>
          <image
            href="/photos/crew.jpg"
            x={(-portrait[0] * 2 * r) / portrait[2]}
            y={(-portrait[1] * 2 * r) / portrait[2]}
            width={(2000 * r) / portrait[2]}
            height={(2000 * r) / portrait[2]}
          />
        </g>
      ) : big ? (
        <Icon
          x={-r * 0.56}
          y={-r * 0.56}
          size={r * 1.12}
          color={color}
          strokeWidth={1.85}
          fill={node.id === "moon" ? color : "none"}
        />
      ) : null}
      {badge && (
        <>
          <circle
            r={r + 11}
            fill="none"
            stroke={color}
            strokeOpacity=".47"
            strokeWidth="1.1"
          />
          <circle
            r={r + 17}
            fill="none"
            stroke={color}
            strokeOpacity=".24"
            strokeDasharray="2 5"
          />
        </>
      )}
    </>
  );
}

const compactNames = [
  "Mission plan",
  "Crew & air",
  "Odyssey",
  "Houston",
  "Flight path",
  "Pad tests",
  "Power loss",
];
function CommunityPlot({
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
          const color = groupColors[index];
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
                    stroke="#101720"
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

export function GraphMap({
  focus,
  answer,
  paths,
  togglePath,
  pathNodes,
  pathEdges,
  chooseNode,
}: Props) {
  const { graph, nodes, edges, openSource, select } = useMission();
  const box = useRef<HTMLDivElement>(null);
  const svg = useRef<SVGSVGElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const drag = useRef<{ start: Point; cam: Camera; moving: boolean } | null>(
    null,
  );
  const pointers = useRef(new Map<number, Point>());
  const initialGap = useRef(0);
  const [size, resize] = useState({ w: 1000, h: 800 });
  const [cam, move] = useState<Camera>(home);
  const [hover, setHover] = useState("");
  const [roving, setRoving] = useState("apollo");
  const [popup, setPopup] = useState<"search" | "filters" | null>(null);
  const [search, changeSearch] = useState("");
  const [types, setTypes] = useState<Category[]>(kinds);
  const [showSources, setShowSources] = useState(true);
  const [showLabels, setLabels] = useState(true);
  const [full, expand] = useState(false);
  const [groups, setGroups] = useState(false);
  const sources = useMemo(() => sourcePoints(graph), [graph]);
  const current = focusKey(focus);
  const results = graph.nodes
    .filter((n) => matching(n, search))
    .sort((a, b) => b.degree - a.degree)
    .slice(0, 8);
  const neighborhood = useMemo(() => {
    const strong = new Set<string>(),
      links = new Set<string>(),
      dim = new Set<string>();
    if ((hover && nodes[hover]) || current) {
      const key = hover || current;
      strong.add(key);
      graph.edges.forEach((e) => {
        if ([e.source, e.target].includes(key)) {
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
    return { strong, links, dim };
  }, [
    hover,
    current,
    graph,
    nodes,
    edges,
    focus,
    paths,
    pathNodes,
    pathEdges,
    answer,
  ]);
  const active = neighborhood.strong.size > 0;
  const isVisible = (id: string) => types.includes(nodes[id].type);
  const { w, h } = size;
  const small = w < 640;
  const unit = clamp(Math.sqrt((w * h) / 827000), small ? 0.51 : 0.68, 1.3);
  const top = small ? 47 : 66;
  const bottom = small ? 47 : 62;
  const point = (p: Point) => ({
    x: w * 0.025 + (p.x / 1000) * (w * 0.95 - (small ? 26 : 0)),
    y: top + (p.y / 690) * (h - top - bottom),
  });
  const compact = w < 710 || h < 575;
  const groupUnit = Math.min(
    unit,
    w / 945,
    Math.max(0.24, (h - top - bottom) / (compact ? 682 : 732)),
  );
  const pos = (key: string) =>
    point({ x: positions[key][0], y: positions[key][1] });
  const radius = (id: string) =>
    (positions[id][2] * unit) / Math.pow(cam.k, 0.28);
  const reset = () => move(home);
  function zoom(k: number, cx = w / 2, cy = h / 2) {
    move((prev) => {
      const scale = clamp(prev.k * k, 0.52, 3.8);
      return {
        x: cx - ((cx - prev.x) * scale) / prev.k,
        y: cy - ((cy - prev.y) * scale) / prev.k,
        k: scale,
      };
    });
  }
  function wheel(e: WheelEvent<SVGSVGElement>) {
    const bounds = e.currentTarget.getBoundingClientRect();
    zoom(
      Math.exp(-clamp(e.deltaY, -150, 150) * 0.0025),
      e.clientX - bounds.left,
      e.clientY - bounds.top,
    );
  }
  function down(e: PointerEvent<SVGSVGElement>) {
    setPopup(null);
    if (e.button !== 0) return;
    const start = { x: e.clientX, y: e.clientY };
    pointers.current.set(e.pointerId, start);
    if (pointers.current.size === 2) {
      const [a, b] = [...pointers.current.values()];
      initialGap.current = Math.hypot(a.x - b.x, a.y - b.y);
    }
    drag.current = { start, cam, moving: false };
  }
  function pan(e: PointerEvent<SVGSVGElement>) {
    const d = drag.current;
    if (!d || !pointers.current.has(e.pointerId)) return;
    const dx = e.clientX - d.start.x,
      dy = e.clientY - d.start.y;
    if (!d.moving && Math.hypot(dx, dy) < 4) return;
    if (!d.moving) {
      e.currentTarget.setPointerCapture(e.pointerId);
      d.moving = true;
      setHover("");
    }
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pointers.current.size >= 2) {
      const [a, b] = [...pointers.current.values()];
      const gap = Math.hypot(a.x - b.x, a.y - b.y);
      const bounds = e.currentTarget.getBoundingClientRect();
      zoom(
        gap / Math.max(1, initialGap.current),
        (a.x + b.x) / 2 - bounds.left,
        (a.y + b.y) / 2 - bounds.top,
      );
      initialGap.current = gap;
    } else {
      move({
        ...d.cam,
        x: clamp(d.cam.x + dx, -w * d.cam.k + w * 0.25, w * 0.75),
        y: clamp(d.cam.y + dy, -h * d.cam.k + h * 0.25, h * 0.75),
      });
    }
  }
  function up(e: PointerEvent<SVGSVGElement>) {
    pointers.current.delete(e.pointerId);
    if (e.currentTarget.hasPointerCapture(e.pointerId))
      e.currentTarget.releasePointerCapture(e.pointerId);
    if (pointers.current.size) {
      drag.current = null;
      pointers.current.clear();
    }
  }
  function find(key: string) {
    setTypes(kinds);
    setGroups(false);
    setPopup(null);
    setHover("");
    changeSearch("");
    expand(false);
    const p = pos(key);
    const k = small ? 1.65 : 1.18;
    move({ x: w / 2 - p.x * k, y: h / 2 - p.y * k, k });
    chooseNode(key);
  }
  useEffect(() => {
    const observer = new ResizeObserver(([entry]) => {
      resize({ w: entry.contentRect.width, h: entry.contentRect.height });
      move(home);
    });
    observer.observe(box.current!);
    const el = svg.current!;
    const prevent = (e: globalThis.WheelEvent) => e.preventDefault();
    el.addEventListener("wheel", prevent, { passive: false });
    return () => {
      observer.disconnect();
      el.removeEventListener("wheel", prevent);
    };
  }, []);
  useEffect(() => {
    if (focus?.kind === "group") {
      setGroups(true);
      move(home);
    } else if (focus?.kind === "node") {
      setGroups(false);
    } else if (answer || paths || focus?.kind === "edge") {
      setGroups(false);
      setTypes(kinds);
      move(home);
    }
  }, [answer, paths, focus?.kind]);
  useEffect(() => {
    if (
      !groups &&
      current &&
      nodes[current] &&
      !types.includes(nodes[current].type)
    )
      setTypes(kinds);
  }, [current, groups, nodes]);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (document.querySelector("dialog[open]")) return;
      if (e.key === "Escape" && !(e.target instanceof HTMLTextAreaElement)) {
        if (popup) {
          setPopup(null);
          input.current?.blur();
        } else if (full) {
          expand(false);
        } else {
          select(null);
        }
      }
      if (
        e.key === "/" &&
        !(
          e.target instanceof HTMLInputElement ||
          e.target instanceof HTMLTextAreaElement
        )
      ) {
        e.preventDefault();
        setPopup("search");
        requestAnimationFrame(() => input.current?.focus());
      }
    };
    const onClick = (e: globalThis.PointerEvent) => {
      if (!(e.target as Element).closest(".graph-tools")) setPopup(null);
    };
    window.addEventListener("keydown", onKey);
    window.addEventListener("pointerdown", onClick);
    return () => {
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("pointerdown", onClick);
    };
  }, [popup, full, select]);
  const labels = new Set<string>();
  const taken: { x: number; y: number; h: number; w: number }[] = [];
  const priority = (n: Node) =>
    Number(n.id === hover) * 40 +
    Number(n.id === current) * 25 +
    Number(neighborhood.strong.has(n.id)) * 10 +
    (positions[n.id][3] ?? 0);
  const ordered = [...graph.nodes]
    .filter((n) => isVisible(n.id))
    .sort((a, b) => priority(b) - priority(a));
  // One stop in the Tab order. Move across the map by direction so keyboard
  // users can explore it without stepping through all 65 entities.
  const keyboardTarget = isVisible(roving) ? roving : ordered[0]?.id;
  function moveFocus(id: string, key: string) {
    const from = pos(id);
    const horizontal = key === "ArrowLeft" || key === "ArrowRight";
    const sign = key === "ArrowUp" || key === "ArrowLeft" ? -1 : 1;
    let best = Infinity,
      next = id;
    for (const n of ordered) {
      const p = pos(n.id);
      const dx = p.x - from.x,
        dy = p.y - from.y;
      const forward = (horizontal ? dx : dy) * sign;
      const aside = Math.abs(horizontal ? dy : dx);
      const distance = Math.hypot(forward, aside) + aside;
      if (forward > 0 && distance < best) {
        best = distance;
        next = n.id;
      }
    }
    if (key === "Home") next = isVisible("apollo") ? "apollo" : ordered[0]?.id;
    const p = pos(next);
    const v = p.x * cam.k + cam.x,
      u = p.y * cam.k + cam.y;
    if (v < 34 || v > w - 34 || u < top + 22 || u > h - bottom - 24)
      move({ ...cam, x: w / 2 - p.x * cam.k, y: h / 2 - p.y * cam.k });
    setRoving(next);
    svg.current
      ?.querySelector<SVGGElement>('[data-node="' + next + '"]')
      ?.focus({ preventScroll: true });
  }
  const fontSize = (id: string) =>
    Math.max(
      small ? 10 : 12,
      unit * (id === "apollo" ? 18 : positions[id][2] > 16 ? 14.5 : 13),
    ) / Math.pow(cam.k, 0.64);
  const labelY = (id: string) =>
    radius(id) + fontSize(id) * 1.32 + (id === "apollo" ? 6 : 0);
  for (const node of ordered) {
    const { id, name } = node;
    const p = pos(id);
    const fs = fontSize(id);
    const label = {
      x: p.x,
      y: p.y + labelY(id) - fs * 0.28,
      w: name.length * fs * 0.56 + 6,
      h: fs + 6,
    };
    if (id !== hover && id !== current) {
      if (showLabels && id === "apollo" && !active) {
        taken.push(label);
        labels.add(id);
        continue;
      }
      if (!showLabels) continue;
      if (priority(node) < (cam.k > 1.42 ? 0 : small ? 3 : 1)) continue;
      if (label.x - label.w / 2 < 1 || label.x + label.w / 2 > w - 2) continue;
      if (cam.k < 0.82 && priority(node) < 4) continue;
      if (
        taken.some(
          (l) =>
            Math.abs(label.x - l.x) < (label.w + l.w) / 2 &&
            Math.abs(label.y - l.y) < (label.h + l.h) / 2,
        )
      )
        continue;
      if (
        ordered.some((other) => {
          if (other === node) return false;
          const o = pos(other.id);
          return (
            Math.abs(label.x - o.x) < label.w / 2 + radius(other.id) &&
            Math.abs(label.y - o.y) < label.h / 2 + radius(other.id)
          );
        })
      )
        continue;
    }
    taken.push(label);
    labels.add(id);
  }
  return (
    <div
      ref={box}
      className={"graph-stage" + (full ? " wide-map" : "")}
      aria-label="Interactive knowledge graph"
    >
      <svg className="stars" width="100%" height="100%" aria-hidden="true">
        {stars.map((s, i) => (
          <circle
            key={i}
            cx={s.x + "%"}
            cy={s.y + "%"}
            r={s.r}
            fill="#ccdcff"
            opacity={s.opacity}
          />
        ))}
      </svg>
      <svg
        ref={svg}
        className="map"
        width="100%"
        height="100%"
        onWheel={wheel}
        onPointerDown={down}
        onPointerMove={pan}
        onPointerUp={up}
        onPointerCancel={up}
        onPointerLeave={(e) => {
          if (!e.buttons) {
            pointers.current.clear();
            setHover("");
          }
        }}
        onClick={(e) => {
          if (drag.current?.moving) return;
          if (e.target === svg.current) {
            setHover("");
            if (focus) select(null);
          }
        }}
        role="group"
        aria-label="Apollo 13 knowledge graph"
      >
        <defs>
          {["apollo", ...Object.keys(portraits)].map((id) => (
            <clipPath id={"clip-" + id} key={id}>
              <circle r={radius(id) - 1.4} />
            </clipPath>
          ))}
          {graph.edges.map((e) => (
            <linearGradient
              key={e.id}
              id={"line-" + e.id}
              gradientUnits="userSpaceOnUse"
              x1={pos(e.source).x}
              y1={pos(e.source).y}
              x2={pos(e.target).x}
              y2={pos(e.target).y}
            >
              <stop stopColor={categories[nodes[e.source].type].color} />
              <stop
                offset="1"
                stopColor={categories[nodes[e.target].type].color}
              />
            </linearGradient>
          ))}
          {kinds.map((t) => (
            <radialGradient id={"glow-" + t} key={t}>
              <stop stopColor={categories[t].color} stopOpacity=".33" />
              <stop
                offset="1"
                stopColor={categories[t].color}
                stopOpacity="0"
              />
            </radialGradient>
          ))}
        </defs>
        <g
          transform={
            "translate(" + cam.x + " " + cam.y + ") scale(" + cam.k + ")"
          }
        >
          {groups ? (
            <CommunityPlot
              point={point}
              unit={groupUnit}
              compact={compact}
              zoom={cam.k}
              focus={focus}
              pick={(id) => {
                if (!drag.current?.moving) {
                  select({ kind: "group", id });
                  expand(false);
                }
              }}
            />
          ) : (
            <>
              <g className="link-layer">
                {graph.edges.map((e, i) => {
                  if (!isVisible(e.source) || !isVisible(e.target)) return null;
                  const a = pos(e.source),
                    b = pos(e.target);
                  const on = neighborhood.links.has(e.id);
                  const long = Math.hypot(a.x - b.x, a.y - b.y) > w * 0.37;
                  const opacity = active
                    ? on
                      ? 1
                      : 0.075
                    : (long ? 0.17 : 0.32) + e.weight * 0.012;
                  const d = lineBetween(
                    a,
                    b,
                    ((i % 5) - 2) * 0.054 + (i % 2 ? 0.052 : -0.052),
                  );
                  return (
                    <g
                      key={e.id}
                      className="edge"
                      onClick={() => {
                        if (!drag.current?.moving) {
                          select({ kind: "edge", id: e.id });
                          expand(false);
                        }
                      }}
                    >
                      <title>
                        {nodes[e.source].name +
                          " · " +
                          e.relation +
                          " · " +
                          nodes[e.target].name}
                      </title>
                      <path
                        d={d}
                        stroke="transparent"
                        strokeWidth={8 / cam.k}
                        fill="none"
                      />
                      <path
                        className="edge-line"
                        d={d}
                        stroke={on ? "#ffd0a1" : "url(#line-" + e.id + ")"}
                        opacity={opacity}
                        strokeWidth={
                          (on ? 2.45 : long ? 0.87 : 1.05) /
                          Math.pow(cam.k, 0.4)
                        }
                        fill="none"
                        pointerEvents="none"
                      />
                    </g>
                  );
                })}
              </g>
              {showSources && (
                <g className="source-layer">
                  {sources.map((s, i) => {
                    if (!isVisible(s.parent)) return null;
                    const a = pos(s.parent),
                      p = point(s);
                    const color = categories[s.type].color;
                    const lit =
                      (focus?.kind === "node" &&
                        nodes[focus.id].refs.includes(s.id)) ||
                      answer?.blocks.some((b) => b.refs.includes(s.id));
                    return (
                      <g
                        key={s.id}
                        opacity={!active || lit ? 0.88 : 0.2}
                        className="source-dot"
                        onClick={() => {
                          if (!drag.current?.moving) openSource(s.id);
                        }}
                      >
                        <title>{"Read passage " + s.id}</title>
                        <path
                          d={lineBetween(a, p, ((i % 3) - 1) * 0.067)}
                          stroke={color}
                          strokeWidth=".84"
                          opacity=".43"
                          pointerEvents="none"
                          fill="none"
                        />
                        <circle
                          cx={p.x}
                          cy={p.y}
                          r={Math.max(7, s.r * unit + 4)}
                          fill="transparent"
                        />
                        <circle
                          cx={p.x}
                          cy={p.y}
                          r={lit ? 6 : s.r * unit}
                          fill={color}
                          stroke={lit ? "#fff" : "none"}
                          strokeWidth={1.3}
                        />
                      </g>
                    );
                  })}
                </g>
              )}
              {ordered
                .slice()
                .reverse()
                .map((node) => {
                  const { id, type, name } = node;
                  const p = pos(id),
                    r = radius(id);
                  const chosen =
                    current === id || hover === id || pathNodes.includes(id);
                  const opacity =
                    !active || neighborhood.strong.has(id)
                      ? 1
                      : neighborhood.dim.has(id)
                        ? 0.55
                        : 0.25;
                  const color = categories[type].color;
                  return (
                    <g
                      key={id}
                      transform={"translate(" + p.x + " " + p.y + ")"}
                      opacity={opacity}
                      className="map-node"
                      style={{ "--tone": color } as CSSProperties}
                      role="button"
                      tabIndex={keyboardTarget === id ? 0 : -1}
                      aria-label={"Explore " + name}
                      aria-description="Use arrow keys to navigate, Home to return to the center and Enter to inspect this entity."
                      onFocus={(e) => {
                        if (e.currentTarget.matches(":focus-visible"))
                          setHover(id);
                      }}
                      onBlur={() => setHover("")}
                      data-node={id}
                      onKeyDown={(e) => {
                        if (e.key.startsWith("Arrow") || e.key === "Home") {
                          e.preventDefault();
                          moveFocus(id, e.key);
                        }
                        if (e.key === "Enter" || e.key === " ") {
                          e.preventDefault();
                          chooseNode(id);
                          expand(false);
                        }
                      }}
                      onPointerEnter={(e) => {
                        if (e.pointerType === "mouse" && !e.buttons)
                          setHover(id);
                      }}
                      onPointerLeave={() => setHover("")}
                      onClick={() => {
                        if (!drag.current?.moving) {
                          chooseNode(id);
                          setHover("");
                          expand(false);
                        }
                      }}
                    >
                      <title>
                        {name + " · " + node.degree + " connections"}
                      </title>
                      <circle
                        r={Math.max(r + 5, small ? 11 : 12)}
                        fill="transparent"
                      />
                      <g className="node-glyph" pointerEvents="none">
                        <circle
                          r={r * (id === "apollo" ? 3 : 2.5)}
                          fill={"url(#glow-" + type + ")"}
                        />
                        {chosen && (
                          <circle
                            r={r + 7}
                            fill="none"
                            stroke="white"
                            strokeWidth={1.4}
                            strokeDasharray="3 3"
                          />
                        )}
                        <DotIcon node={node} r={r} color={color} />
                      </g>
                      {labels.has(id) && (
                        <text
                          className={
                            "graph-label" +
                            (id === "apollo" ? " root-label" : "")
                          }
                          fontSize={fontSize(id)}
                          y={labelY(id)}
                        >
                          {name}
                        </text>
                      )}
                    </g>
                  );
                })}
            </>
          )}
        </g>
      </svg>
      <div className="graph-tools">
        <div className="switches">
          <div className="segmented">
            <button
              aria-pressed={!groups}
              onClick={() => {
                if (groups) {
                  select(null);
                  setGroups(false);
                  reset();
                }
              }}
            >
              <Network size={16} />
              Graph
            </button>
            <button
              aria-pressed={groups}
              onClick={() => {
                if (paths) togglePath();
                select(null);
                setGroups(true);
                reset();
              }}
            >
              <Orbit size={16} />
              Communities
            </button>
          </div>
          <button
            className="control path-switch"
            data-tour="path"
            aria-label="Find path"
            aria-pressed={paths}
            onClick={() => {
              setGroups(false);
              setTypes(kinds);
              reset();
              expand(false);
              togglePath();
            }}
          >
            <Route size={16} />
            <span>Find path</span>
          </button>
        </div>
        <div className="tool-right">
          <div
            className={"node-search" + (popup === "search" ? " opened" : "")}
          >
            <button
              className="search-icon"
              aria-label="Search entities"
              onClick={() => {
                setPopup("search");
                requestAnimationFrame(() => input.current?.focus());
              }}
            >
              <Search size={16} />
            </button>
            <input
              ref={input}
              placeholder="Search entities"
              value={search}
              onFocus={() => setPopup("search")}
              aria-label="Search the graph"
              onChange={(e) => {
                changeSearch(e.target.value);
                setPopup("search");
              }}
              onKeyDown={(e) => {
                if (e.key === "Enter" && results[0]) find(results[0].id);
              }}
            />
            {popup === "search" ? (
              <button
                className="search-clear"
                aria-label="Close search"
                onClick={() => {
                  setPopup(null);
                  changeSearch("");
                }}
              >
                <X size={15} />
              </button>
            ) : (
              <kbd>/</kbd>
            )}
          </div>
          <button
            className="control icon filter-switch"
            aria-label="Graph filters"
            aria-expanded={popup === "filters"}
            onClick={() => setPopup(popup === "filters" ? null : "filters")}
          >
            <SlidersHorizontal size={17} />
          </button>
          {popup === "search" && (
            <div className="popover match-list">
              <div className="micro">
                {search ? "Matching entities" : "Most connected"}
              </div>
              {results.map((n) => (
                <button key={n.id} onClick={() => find(n.id)}>
                  <i
                    className="dot"
                    style={{ background: categories[n.type].color }}
                  />
                  {n.name}
                  <small>{categories[n.type].name}</small>
                </button>
              ))}
              {!results.length && (
                <p>No entities match. Try “Apollo” or “oxygen”.</p>
              )}
            </div>
          )}
          {popup === "filters" && (
            <div className="popover filters">
              <div className="row">
                <span className="micro">Display</span>
                <button
                  className="text-button"
                  onClick={() => {
                    setLabels(true);
                    setTypes(kinds);
                    setShowSources(true);
                    setGroups(false);
                  }}
                >
                  Reset
                </button>
              </div>
              {kinds.map((t) => (
                <label key={t}>
                  <i
                    className="dot"
                    style={{ background: categories[t].color }}
                  />
                  {categories[t].name}
                  <input
                    type="checkbox"
                    checked={types.includes(t)}
                    onChange={() => {
                      setGroups(false);
                      setTypes(
                        types.includes(t)
                          ? types.filter((u) => u !== t)
                          : [...types, t],
                      );
                    }}
                  />
                </label>
              ))}
              <hr />
              <label>
                Source passages
                <input
                  type="checkbox"
                  checked={showSources}
                  onChange={() => {
                    setGroups(false);
                    setShowSources(!showSources);
                  }}
                />
              </label>
              <label>
                Entity labels
                <input
                  type="checkbox"
                  checked={showLabels}
                  onChange={() => {
                    setGroups(false);
                    setLabels(!showLabels);
                  }}
                />
              </label>
            </div>
          )}
        </div>
      </div>
      <div className="map-actions">
        <button
          title={full ? "Exit full screen" : "Expand graph"}
          aria-label={full ? "Exit full screen" : "Expand graph"}
          onClick={() => expand(!full)}
        >
          {full ? <Shrink /> : <Expand />}
        </button>
        <div>
          <button
            title="Zoom in"
            aria-label="Zoom in"
            onClick={() => zoom(1.25)}
          >
            <Plus />
          </button>
          <button
            title="Zoom out"
            aria-label="Zoom out"
            onClick={() => zoom(0.8)}
          >
            <Minus />
          </button>
          <button title="Fit graph" aria-label="Fit graph" onClick={reset}>
            <Maximize />
          </button>
        </div>
      </div>
      {!groups ? (
        <div className="legend" aria-label="Entity types">
          {kinds.map((t) => (
            <button
              key={t}
              aria-pressed={types.includes(t)}
              onClick={() =>
                setTypes(
                  types.includes(t)
                    ? types.filter((u) => u !== t)
                    : [...types, t],
                )
              }
            >
              <i className="dot" style={{ background: categories[t].color }} />
              {categories[t].name}
            </button>
          ))}
        </div>
      ) : (
        <div className="legend group-legend">
          {graph.groups.filter((g) => !g.level).length} communities · Select one
          to read its report
        </div>
      )}
      {types.length === 0 && !groups && (
        <button className="control restore" onClick={() => setTypes(kinds)}>
          Show all entities
        </button>
      )}
    </div>
  );
}
