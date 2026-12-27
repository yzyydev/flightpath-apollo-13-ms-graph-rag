import { DotIcon } from "./GraphGlyph";
import { Starfield } from "./Starfield";
import { useCamera } from "./useCamera";
import { reduceMotion } from "./Motion";
import { EntityMark } from "./EntityMark";
import {
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useTransition,
  type CSSProperties,
  type PointerEvent,
  type WheelEvent,
} from "react";
import {
  Expand,
  Layers3,
  LocateFixed,
  Maximize,
  Minus,
  Network,
  Orbit,
  Plus,
  Route,
  Search,
  Shrink,
  SlidersHorizontal,
  X,
} from "lucide-react";
import {
  categories,
  kinds,
  unique,
  useMission,
  type Answer,
  type Category,
  type Focus,
  type Node,
} from "./model";
import {
  groupCenters,
  framePoints,
  home,
  overviewLinks,
  overviewPositions,
  lineBetween,
  linkBend,
  routeLink,
  positions,
  positionCitations,
  type sourcePoints,
  type Point,
  type Camera,
} from "./layout";

// Vite embeds only the static positions in the lazy Explorer bundle.
// The numbered results are placed against the live camera below.
declare const __SOURCE_LAYOUT__: ReturnType<typeof sourcePoints>;
const sources = __SOURCE_LAYOUT__;

type Props = {
  focus: Focus;
  answer: Answer | null;
  paths: boolean;
  togglePath: () => void;
  pathNodes: string[];
  pathEdges: string[];
  chooseNode: (id: string) => void;
};
type Area = Point & { w: number; h: number };
function overlaps(a: Area, b: Area) {
  return (
    Math.abs(a.x - b.x) < (a.w + b.w) / 2 &&
    Math.abs(a.y - b.y) < (a.h + b.h) / 2
  );
}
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

/** Let the button respond while React builds the extra SVG paths. */
function DensityToggle({
  overview,
  count,
  toggle,
}: {
  overview: boolean;
  count: number;
  toggle: () => void;
}) {
  const [pending, startTransition] = useTransition();
  return (
    <button
      className="density-toggle"
      aria-busy={pending}
      onClick={() => {
        if (reduceMotion()) toggle();
        else startTransition(toggle);
      }}
    >
      <Layers3 size={15} />
      <span>{overview ? "Show all " + count : "Show highlights"}</span>
    </button>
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
  const { graph, nodes, edges, openSource, select, activeSource, markSource } =
    useMission();
  const box = useRef<HTMLDivElement>(null);
  const svg = useRef<SVGSVGElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const drag = useRef<{ start: Point; cam: Camera; moving: boolean } | null>(
    null,
  );
  const pointers = useRef(new Map<number, Point>());
  const initialGap = useRef(0);
  const [size, resize] = useState({ w: 0, h: 0 });
  const [tools, reserve] = useState<Area[]>([]);
  const { cam, layer, move, reframe, stop } = useCamera();
  const [hover, setHover] = useState("");
  const [roving, setRoving] = useState("apollo");
  const [popup, setPopup] = useState<"search" | "filters" | null>(null);
  const [search, changeSearch] = useState("");
  const [types, setTypes] = useState<Category[]>(kinds);
  const [all, setAll] = useState(false);
  const [sourceSetting, setShowSources] = useState<boolean | null>(null);
  const landmarks = useMemo(
    () =>
      new Set(
        overviewLinks.flatMap((id) => [edges[id].source, edges[id].target]),
      ),
    [edges],
  );
  const overview = !all && !paths;
  const showSources = sourceSetting ?? (!overview || !!focus || !!answer);
  const [showLabels, setLabels] = useState(true);
  const [full, expand] = useState(false);
  const expandButton = useRef<HTMLButtonElement>(null);
  const [groups, setGroups] = useState(false);
  const current = focusKey(focus);
  // A pointer passing over the graph (or a resize moving it underneath the
  // pointer) must not replace the connections that explain a pinned result.
  const preview = !focus && !paths && !answer?.blocks.some((b) => b.edge);
  const subject = preview ? hover : current;
  const results = graph.nodes
    .filter((n) => matching(n, search))
    .sort((a, b) => b.degree - a.degree)
    .slice(0, 8);
  const neighborhood = useMemo(() => {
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
    return { strong, links, dim };
  }, [subject, graph, edges, focus, paths, pathNodes, pathEdges, answer]);
  const active = neighborhood.strong.size > 0;
  // Hover only lights up what is already visible. A committed selection
  // brings in its real neighbors, including entities outside the overview.
  const pinned = active && !preview;
  const isVisible = (id: string) =>
    types.includes(nodes[id].type) &&
    (!overview || landmarks.has(id) || (pinned && neighborhood.strong.has(id)));
  const { w, h } = size;
  // Start the reveal at the measured positions, especially on phones.
  // An assumed desktop size would animate the patch in from off screen.
  const measured = w > 0 && h > 0;
  const small = w < 640 || h < 450;
  const unit = clamp(Math.sqrt((w * h) / 827000), small ? 0.51 : 0.68, 1.3);
  const top = small
    ? overview && !pinned && h < 390 && w >= 380
      ? 60
      : 47
    : 66;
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
  const quiet = overview && !pinned;
  const atHome = cam.k === 1 && cam.x === 0 && cam.y === 0;
  const pos = (key: string, full = false) => {
    const [x, y] = (quiet && !full && overviewPositions[key]) || positions[key];
    return point({ x, y });
  };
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
  const framed = framePoints(
    framedNodes.map((id) => pos(id)),
    w,
    h,
  );
  const citationIds =
    answer && !paths && !focus && framedNodes.length
      ? unique(answer.blocks.flatMap((block) => block.refs))
      : [];
  const badgeRadius = small ? 7.5 : 9.5;
  const centerSelection = () => {
    setHover("");
    setTypes(kinds);
    reframe(framed);
  };
  const evidence = new Set(
    focus?.kind === "edge"
      ? edges[focus.id].refs
      : focus?.kind === "node"
        ? nodes[focus.id].refs
        : paths
          ? pathEdges.flatMap((id) => edges[id].refs)
          : answer?.blocks.flatMap((b) => b.refs),
  );
  const radius = (id: string) => {
    const base = positions[id][2];
    const r =
      ((quiet ? Math.max(16, base * 1.12) : base) * unit) /
      Math.pow(cam.k, 0.28);
    // In a focused answer, show the same symbols as the tour wherever
    // there's room. Keep labels and numbered citations clear of the shape.
    if (!overview || !pinned || !neighborhood.strong.has(id) || cam.k < 1.4)
      return r;
    const c = pos(id);
    const space = Math.min(
      ...[...neighborhood.strong]
        .filter((key) => key !== id)
        .map((key) => {
          const p = pos(key);
          return (Math.hypot(p.x - c.x, p.y - c.y) - 10 / cam.k) / 2;
        }),
    );
    return Math.max(r, Math.min(space, 17 * unit));
  };
  const reset = () => reframe(home);
  function zoom(k: number, cx = w / 2, cy = h / 2) {
    const displayed = stop();
    move((last) => {
      const prev = displayed ?? last;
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
    const displayed = stop();
    if (displayed) move(displayed);
    drag.current = { start, cam: displayed ?? cam, moving: false };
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
    const p = pos(key, true);
    const k = small ? 1.65 : 1.18;
    reframe({ x: w / 2 - p.x * k, y: h / 2 - p.y * k, k });
    chooseNode(key);
  }
  useLayoutEffect(() => {
    if (!full) return;
    const stage = box.current!;
    const button = expandButton.current!;
    const background = document.querySelectorAll<HTMLElement>(
      "#root > .topbar, #root > .service-error, .workspace > :not(.graph-stage)",
    );
    for (const element of background) element.inert = true;
    button.focus({ preventScroll: true });
    const cycle = (event: KeyboardEvent) => {
      if (event.key !== "Tab") return;
      const items = [
        ...stage.querySelectorAll<HTMLElement | SVGElement>(
          'button:enabled,input:enabled,[tabindex="0"]',
        ),
      ].filter((el) => el.getClientRects().length);
      const first = items.at(0),
        last = items.at(-1);
      if (!first || !last) return;
      if (document.activeElement === (event.shiftKey ? first : last)) {
        event.preventDefault();
        (event.shiftKey ? last : first).focus();
      }
    };
    stage.addEventListener("keydown", cycle);
    return () => {
      stage.removeEventListener("keydown", cycle);
      for (const element of background) element.inert = false;
      // React restores the previously focused element during the DOM update.
      // Return to Expand only after it has finished and the stage is still here.
      queueMicrotask(() => {
        if (stage.isConnected && stage.contains(document.activeElement))
          button.focus({ preventScroll: true });
      });
    };
  }, [full]);
  useEffect(() => {
    // Measure the actual toolbar, legend and zoom buttons. Their sizes vary
    // with fonts, breakpoints, the active selection and full-screen mode.
    const stage = box.current!;
    const elements = [
      ...stage.querySelectorAll(".graph-tools,.map-actions,.legend"),
    ];
    const observer = new ResizeObserver(() => {
      const bounds = stage.getBoundingClientRect();
      reserve(
        elements.map((element) => {
          const { left, top, width, height } = element.getBoundingClientRect();
          return {
            x: left - bounds.left + width / 2,
            y: top - bounds.top + height / 2,
            w: width + 10,
            h: height + 10,
          };
        }),
      );
    });
    observer.observe(stage);
    for (const element of elements) observer.observe(element);
    return () => observer.disconnect();
  }, [groups]);
  useEffect(() => {
    const observer = new ResizeObserver(([entry]) => {
      stop();
      resize({ w: entry.contentRect.width, h: entry.contentRect.height });
      setHover("");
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
  useLayoutEffect(() => {
    if (focus?.kind === "group") {
      setGroups(true);
      move(home);
    } else if (focus?.kind === "node") {
      setGroups(false);
    } else if (answer || paths || focus?.kind === "edge") {
      setGroups(false);
      setTypes(kinds);
      if (paths) reframe(home);
    }
  }, [answer, paths, focus?.kind]);
  const previousSize = useRef(size);
  useLayoutEffect(() => {
    if (!groups && !paths && focus?.kind !== "node") {
      if (previousSize.current === size) reframe(framed);
      else move(framed);
    }
    previousSize.current = size;
  }, [answer, paths, focus?.kind, focus?.id, w, h, groups]);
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
          box.current
            ?.querySelector<HTMLButtonElement>(
              popup === "search" ? ".search-icon" : ".filter-switch",
            )
            ?.focus({ preventScroll: true });
        } else if (full) {
          expand(false);
        } else {
          select(null);
        }
      }
      if (
        e.key === "/" &&
        !e.altKey &&
        !e.ctrlKey &&
        !e.metaKey &&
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
  // A fixed character width can displace a short, narrow name onto another
  // link on a phone. Measure at a constant size without reading SVG layout.
  const textWidth = useMemo(() => {
    const ctx = document.createElement("canvas").getContext("2d");
    if (ctx) ctx.font = "510 100px Inter, Arial, sans-serif";
    return (text: string) =>
      ctx ? ctx.measureText(text).width / 100 : text.length * 0.56;
  }, []);
  const labels = new Set<string>();
  const labelOffsets = new Map<string, Point & { rows?: string[] }>();
  const markers =
    measured && showSources && citationIds.length
      ? positionCitations(
          citationIds,
          answer!.blocks.flatMap((b) => (b.edge ? [edges[b.edge]] : [])),
          graph.nodes
            .filter((n) => isVisible(n.id))
            .map((n) => ({ ...pos(n.id), id: n.id, r: radius(n.id) })),
          cam,
          w,
          h,
        )
      : new Map<string, Point & { parent: string }>();
  const diameter = (badgeRadius * 2 + 5) / cam.k;
  const obstacles = tools.map(({ x, y, w, h }) => ({
    x: (x - cam.x) / cam.k,
    y: (y - cam.y) / cam.k,
    w: w / cam.k,
    h: h / cam.k,
  }));
  const taken = [...markers.values()].map(({ x, y }) => ({
    x,
    y,
    h: diameter,
    w: diameter,
  }));
  // Introduce secondary labels as people zoom in. A selected answer keeps
  // its evidence readable even at zoom levels that show the entire graph.
  const minimumLabelPriority = quiet
    ? 0
    : cam.k > 1.42
      ? 0
      : cam.k > 1.12
        ? 2
        : small
          ? 5
          : 4;
  const priority = (n: Node) => {
    const base = positions[n.id][3] ?? 0;
    // Hover should light a path without moving the label under the pointer.
    if (quiet) return base;
    return (
      Number(n.id === subject) * 25 +
      Number(neighborhood.strong.has(n.id)) * 10 +
      Number(n.id === hover && !neighborhood.strong.has(n.id)) * 4 +
      base
    );
  };
  const ordered = graph.nodes
    .filter((n) => measured && isVisible(n.id))
    .sort(
      (a, b) =>
        priority(b) - priority(a) ||
        (!quiet && neighborhood.strong.has(a.id)
          ? positions[a.id][1] - positions[b.id][1]
          : 0),
    );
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
    radius(id) + fontSize(id) * 1.32 + (id === "apollo" ? (quiet ? 13 : 6) : 0);
  // All label candidates share the same node geometry for this frame.
  const circles = ordered.map(({ id }) => ({
    id,
    ...pos(id),
    r: radius(id) + (quiet && id === "apollo" ? 13 : 0),
  }));
  const routed = new Map<string, ReturnType<typeof routeLink>>();
  if (measured && framedNodes.length) {
    graph.edges.forEach((edge, index) => {
      if (
        !neighborhood.links.has(edge.id) ||
        !isVisible(edge.source) ||
        !isVisible(edge.target)
      )
        return;
      const avoid = circles
        .filter(
          (n) =>
            n.id !== edge.source &&
            n.id !== edge.target &&
            (overview || neighborhood.strong.has(n.id)),
        )
        .map((n) => {
          const size = 2 * (n.r + 4 / cam.k);
          return {
            ...n,
            w: size,
            h: size,
            weight: neighborhood.strong.has(n.id) ? 100 : 1,
          };
        });
      const badges = taken.map((box) => ({ ...box, weight: 20 }));
      routed.set(
        edge.id,
        routeLink(pos(edge.source), pos(edge.target), index, [
          ...avoid,
          ...badges,
        ]),
      );
    });
  }
  const highlights = [...routed.values()];
  for (const node of ordered) {
    const { id, name } = node;
    const p = pos(id);
    // When panning, a label belongs to its visible landmark. Do not try
    // to fit labels for objects that have already left the screen.
    if (
      quiet &&
      (p.x * cam.k + cam.x < 0 ||
        p.x * cam.k + cam.x > w ||
        p.y * cam.k + cam.y < 0 ||
        p.y * cam.k + cam.y > h)
    )
      continue;
    const fs = fontSize(id);
    const label = {
      x: p.x,
      y: p.y + labelY(id) - fs * 0.28,
      // Pad in screen pixels so neighboring labels still fit at high zoom.
      w: name.length * fs * 0.56 + 5 / cam.k,
      h: fs * 1.24 + 3 / cam.k,
    };
    if (
      (quiet || neighborhood.strong.has(id) || id === hover) &&
      (showLabels || id === hover || id === current)
    ) {
      const gap = radius(id) + 6 / cam.k + (quiet && id === "apollo" ? 10 : 0);
      const weak = (key: string) => !quiet && !neighborhood.strong.has(key);
      // Try cardinal positions first, then diagonals for dense answers.
      // A faded neighbor should never suppress a selected entity's label.
      const neighbors = highlights.length
        ? []
        : graph.edges.flatMap((e) => {
            if (
              quiet
                ? !overviewLinks.includes(e.id)
                : !neighborhood.links.has(e.id)
            )
              return [];
            if (e.source === id) return [pos(e.target)];
            if (e.target === id) return [pos(e.source)];
            return [];
          });
      // Some long names cannot fit beside the node or directly above it.
      // Slide those to the left or right while keeping one end near the node.
      const options = (
        shifts: number[],
        distances: number[],
        label: Area,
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
                distance * (highlights.length ? 2.4 : 5) +
                Math.abs(fraction) * 6;
              return [
                { x, y: labelY(id) + extra, penalty },
                { x, y: -gap - fs * 0.1 - extra, penalty: penalty + 0.1 },
              ];
            }),
          ),
        ]
          .map(({ penalty, ...offset }) => {
            const x = p.x + offset.x,
              y = p.y + offset.y - fs * 0.32;
            const area = { ...label, x, y };
            const outside =
              (x - label.w / 2) * cam.k + cam.x < 3 ||
              (x + label.w / 2) * cam.k + cam.x > w - 3 ||
              (y - label.h / 2) * cam.k + cam.y < 3 ||
              (y + label.h / 2) * cam.k + cam.y > h - 3 ||
              obstacles.some((frame) => overlaps(frame, area));
            const conflicts = taken.filter((other) =>
              overlaps(area, other),
            ).length;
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
                  (t > 0 &&
                    t < 1 &&
                    Math.abs(p.x + dx * t - x) < label.w / 2) ||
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
            const sourcesUnderLabel =
              showSources &&
              sources.some((s) => {
                if (!evidence.has(s.id) || markers.has(s.id)) return false;
                const dot = point(s);
                return (
                  Math.abs(dot.x - x) < label.w / 2 + badgeRadius / cam.k &&
                  Math.abs(dot.y - y) < label.h / 2 + badgeRadius / cam.k
                );
              });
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
          })
          .sort((a, b) => a.cost - b.cost)[0];
      let best = options([0, -0.4, 0.4], [0, 1], label);
      if (best.cost >= (highlights.length ? 18 : 36)) {
        const place = (box: Area, rows?: string[]) =>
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
      // The opening layout reserves a place for every landmark. After a
      // manual move, omit names that would overlap a control or neighbor.
      if (quiet && !atHome && best.cost >= 36 && id !== hover) continue;
      taken.push(best.area);
      labels.add(id);
      labelOffsets.set(id, best.offset);
      continue;
    }
    if (id !== hover && id !== current) {
      if (showLabels && id === "apollo" && !active) {
        taken.push(label);
        labels.add(id);
        continue;
      }
      if (!showLabels || active || priority(node) < minimumLabelPriority)
        continue;
      if (
        (label.x - label.w / 2) * cam.k + cam.x < 1 ||
        (label.x + label.w / 2) * cam.k + cam.x > w - 2
      )
        continue;
      if (
        obstacles.some((frame) => overlaps(frame, label)) ||
        taken.some((other) => overlaps(other, label))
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
  const plottedSources = showSources
    ? sources.flatMap((s, i) => {
        const marker = markers.get(s.id);
        const parent = marker?.parent ?? s.parent;
        if (!isVisible(parent)) return [];
        const a = pos(parent),
          p = marker ?? point(s);
        const lit = evidence.has(s.id);
        if (overview && !lit && sourceSetting !== true) return [];
        return [
          {
            s,
            p,
            lit,
            color: lit ? "#fff" : "#aaa",
            number: marker ? citationIds.indexOf(s.id) + 1 : 0,
            opacity: lit ? 1 : active ? 0.12 : cam.k > 1.3 ? 0.8 : 0.42,
            d: lineBetween(a, p, ((i % 3) - 1) * 0.067),
          },
        ];
      })
    : [];
  // Ordinary dots go behind the nodes. Numbered citations keep their hit
  // targets on top, clear of the transparent area around each node icon.
  function drawSources(numbered: boolean) {
    if (!showSources || (numbered && !markers.size)) return null;
    return (
      <g className="source-layer">
        {plottedSources.map(({ s, p, lit, color, number, opacity }) => {
          if (Boolean(number) !== numbered) return null;
          const read = () => openSource(s.id);
          if (!number) {
            // A transparent stroke gives each small dot its full hit area
            // without a second circle and wrapper for every passage.
            const r =
              (lit ? (small ? 4.5 : 6) : s.r * unit) / Math.pow(cam.k, 0.53) +
              (lit ? 0.65 : 0);
            return (
              <circle
                key={s.id}
                data-source={s.id}
                className="source-dot"
                cx={p.x}
                cy={p.y}
                r={r}
                opacity={opacity}
                fill={color}
                stroke="transparent"
                strokeWidth={2 * Math.max(0, Math.max(7, s.r * unit + 4) - r)}
                onClick={read}
              >
                <title>Read passage {s.id}</title>
              </circle>
            );
          }
          const highlighted = activeSource === s.id;
          return (
            <g
              key={s.id}
              data-source={s.id}
              data-citation={number}
              opacity={opacity}
              className={"source-dot" + (highlighted ? " matched" : "")}
              onMouseEnter={() => markSource(s.id)}
              onMouseLeave={() => markSource("")}
              onClick={read}
            >
              <title>
                Citation {number} · Read passage {s.id}
              </title>
              <circle cx={p.x} cy={p.y} r={12 / cam.k} fill="transparent" />
              <circle
                cx={p.x}
                cy={p.y}
                r={badgeRadius / cam.k}
                fill="#fff"
                stroke="#151515"
                strokeWidth={1.15 / cam.k}
              />
              <text
                x={p.x}
                y={p.y + (small ? 3.25 : 4) / cam.k}
                fill="#0b0b0b"
                textAnchor="middle"
                fontSize={(small ? 9 : 11) / cam.k}
                fontWeight={650}
                pointerEvents="none"
              >
                {number}
              </text>
            </g>
          );
        })}
      </g>
    );
  }
  return (
    <div
      ref={box}
      className={"graph-stage" + (full ? " wide-map" : "")}
      data-density={overview ? "highlights" : "all"}
      data-overview={quiet || undefined}
      role={full ? "dialog" : "region"}
      aria-modal={full || undefined}
      aria-label="Interactive knowledge graph"
    >
      <Starfield />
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
        onClickCapture={(e) => {
          // Suppress only the pointer click generated at the end of a drag.
          // Keyboard and assistive activations must still open the selection.
          if (e.detail && drag.current?.moving) e.stopPropagation();
        }}
        onClick={(e) => {
          if (e.target === svg.current) {
            setHover("");
            if (focus) select(null);
          }
        }}
        role="group"
        aria-label="Apollo 13 knowledge graph"
      >
        {measured && (
          <g
            ref={layer}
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
                  select({ kind: "group", id });
                  expand(false);
                }}
              />
            ) : (
              <>
                <g className="link-layer">
                  {graph.edges.map((e, i) => {
                    if (!isVisible(e.source) || !isVisible(e.target))
                      return null;
                    const on = neighborhood.links.has(e.id);
                    const index = overviewLinks.indexOf(e.id);
                    if (overview && index < 0 && !(pinned && on)) return null;
                    const reverse =
                      index >= 0 &&
                      (e.target === "apollo" ||
                        e.target === "accident" ||
                        e.target === "moon");
                    const a = pos(reverse ? e.target : e.source),
                      b = pos(reverse ? e.source : e.target);
                    const long = Math.hypot(a.x - b.x, a.y - b.y) > w * 0.37;
                    const opacity = active
                      ? on
                        ? 1
                        : quiet
                          ? 0.2
                          : 0.055
                      : overview
                        ? 0.5
                        : (long ? 0.1 : 0.22) + e.weight * 0.009;
                    const d =
                      routed.get(e.id)?.d ?? lineBetween(a, b, linkBend(i));
                    return (
                      <g
                        key={e.id}
                        className="edge"
                        data-edge={e.id}
                        style={
                          {
                            "--lag":
                              (index >= 0
                                ? 90 + index * 39
                                : 70 + (i % 17) * 17) + "ms",
                          } as CSSProperties
                        }
                        onClick={() => {
                          select({ kind: "edge", id: e.id });
                          expand(false);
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
                          pathLength={1}
                          d={d}
                          stroke={on ? "#fff" : "#bababa"}
                          opacity={opacity}
                          strokeWidth={
                            (on ? 2.45 : long ? 0.87 : 1.05) /
                            Math.pow(cam.k, 0.4)
                          }
                          fill="none"
                          pointerEvents="none"
                        />
                        {(pinned ? on : overview) && (
                          <path
                            className="link-light"
                            pathLength={1}
                            d={d}
                            stroke="white"
                            strokeWidth={2 / cam.k}
                            fill="none"
                            pointerEvents="none"
                          />
                        )}
                      </g>
                    );
                  })}
                </g>
                <g
                  className="source-links"
                  pointerEvents="none"
                  fill="none"
                  strokeWidth=".84"
                >
                  {plottedSources.map(({ s, d, color, number, opacity }) => (
                    <path
                      key={s.id}
                      d={d}
                      stroke={color}
                      opacity={opacity * (number ? 0.78 : 0.38)}
                      strokeDasharray={number ? "4 3" : undefined}
                    />
                  ))}
                </g>
                {drawSources(false)}
                {ordered
                  .slice()
                  .reverse()
                  .map((node) => {
                    const { id, type, name } = node;
                    const p = pos(id),
                      r = radius(id);
                    const chosen =
                      current === id || hover === id || pathNodes.includes(id);
                    const offset = labelOffsets.get(id);
                    const fs = fontSize(id);
                    const y = (offset?.y ?? labelY(id)) - fs * 0.32;
                    const extra = offset?.rows ? 0.56 : 0;
                    const opacity =
                      !active || neighborhood.strong.has(id)
                        ? 1
                        : quiet || neighborhood.dim.has(id)
                          ? 0.55
                          : 0.25;

                    return (
                      <g
                        key={id}
                        transform={"translate(" + p.x + " " + p.y + ")"}
                        opacity={opacity}
                        className="map-node"
                        style={
                          {
                            "--lag":
                              (id === "apollo"
                                ? 0
                                : pinned
                                  ? 100
                                  : Math.min(
                                      710,
                                      100 +
                                        Math.hypot(
                                          positions[id][0] - 496,
                                          positions[id][1] - 330,
                                        ) *
                                          1.12,
                                    )) + "ms",
                          } as CSSProperties
                        }
                        data-kind={type}
                        role="button"
                        tabIndex={keyboardTarget === id ? 0 : -1}
                        aria-label={"Explore " + name}
                        aria-description={
                          categories[type].name +
                          ". Use arrow keys to navigate, Home to return to the center and Enter to inspect this entity."
                        }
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
                        onPointerMove={(e) => {
                          if (
                            e.pointerType === "mouse" &&
                            !e.buttons &&
                            hover !== id
                          )
                            setHover(id);
                        }}
                        onPointerLeave={() => setHover("")}
                        onClick={() => {
                          chooseNode(id);
                          setHover("");
                          expand(false);
                        }}
                      >
                        <title>
                          {name + " · " + node.degree + " connections"}
                        </title>
                        <circle
                          r={
                            quiet && id === "apollo"
                              ? r + 13
                              : Math.max(r + 5, small ? 11 : 12)
                          }
                          fill="transparent"
                        />
                        {/* A displaced name can be closer to another landmark
                            on a phone. Keep its anchor unambiguous. */}
                        {offset &&
                          highlights.length > 0 &&
                          Math.abs(y) > r + fs * (2 + extra) && (
                            <line
                              x2={offset.x}
                              y2={y - Math.sign(y) * fs * (0.85 + extra)}
                              stroke="#939393"
                              strokeWidth="1"
                              vectorEffect="non-scaling-stroke"
                              pointerEvents="none"
                            />
                          )}
                        <g className="node-glyph" pointerEvents="none">
                          {chosen && (
                            <circle
                              r={r + 7}
                              fill="none"
                              stroke="white"
                              strokeWidth={1.4}
                              strokeDasharray="3 3"
                            />
                          )}
                          <DotIcon
                            node={node}
                            r={r}
                            large={
                              positions[id][2] >= 15 ||
                              (r * cam.k >= 13 &&
                                (quiet ||
                                  (pinned && neighborhood.strong.has(id))))
                            }
                          />
                        </g>
                        {labels.has(id) && (
                          <text
                            className={
                              "graph-label" +
                              (id === "apollo" ? " root-label" : "")
                            }
                            fontSize={fs}
                            x={offset?.x ?? 0}
                            y={offset?.y ?? labelY(id)}
                          >
                            {offset?.rows
                              ? offset.rows.map((row, i) => (
                                  <tspan
                                    key={i}
                                    x={offset.x}
                                    dy={i ? fs * 1.12 : -fs * 0.56}
                                  >
                                    {i ? " " + row : row}
                                  </tspan>
                                ))
                              : name}
                          </text>
                        )}
                      </g>
                    );
                  })}
                {drawSources(true)}
              </>
            )}
          </g>
        )}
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
              aria-expanded={popup === "search"}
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
                if (e.key === "Enter" && results[0]) {
                  // Returning focus from an expanded search must not let
                  // this same Enter key activate the Expand button.
                  e.preventDefault();
                  find(results[0].id);
                }
              }}
            />
            {popup === "search" ? (
              <button
                className="search-clear"
                aria-label="Close search"
                onClick={() => {
                  setPopup(null);
                  changeSearch("");
                  box.current
                    ?.querySelector<HTMLButtonElement>(".search-icon")
                    ?.focus({ preventScroll: true });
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
                  <EntityMark type={n.type} />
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
                    setShowSources(null);
                    setAll(false);
                    setGroups(false);
                  }}
                >
                  Reset
                </button>
              </div>
              {kinds.map((t) => (
                <label key={t}>
                  <EntityMark type={t} />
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
        {!groups && framedNodes.length > 0 && (
          <button
            title="Focus selection"
            aria-label="Focus selection"
            onClick={centerSelection}
          >
            <LocateFixed />
          </button>
        )}
        <button
          ref={expandButton}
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
          {!paths && (
            <DensityToggle
              overview={overview}
              count={graph.nodes.length}
              toggle={() => {
                setAll(!all);
                setTypes(kinds);
                setHover("");
                if (overview) reset();
                else reframe(framed);
              }}
            />
          )}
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
              <EntityMark type={t} />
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
