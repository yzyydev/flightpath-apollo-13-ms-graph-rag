import { test, expect } from "@playwright/test";
import { events } from "../../src/timeline/events";
import {
  methodQuestions,
  suggestions,
  tourQuestion as tape,
} from "../../src/explorer/questions";
import {
  framePoints,
  home,
  pathBetween,
  through,
  positions,
  sourcePoints,
  positionCitations,
} from "../../src/graph/layout";
import { overlaps, placeLabel } from "../../src/graph/labels";
import { selectNeighborhood } from "../../src/graph/selection";
import { indexBy, seconds, type Answer } from "../../src/model";
import { ask, returningVisitor } from "./helpers";
import { byId, graph } from "./records";

test("a label avoids an evidence dot and leaves earlier placements intact", () => {
  const landmark = {
    id: "apollo",
    name: "Apollo 13",
    origin: { x: 120, y: 120 },
    label: { x: 120, y: 136, w: 60, h: 12 },
    fontSize: 10,
    baseline: 20,
    gap: 14,
    neighbors: [],
  };
  const frame = {
    cam: home,
    w: 240,
    h: 240,
    quiet: false,
    obstacles: [],
    taken: [],
    highlights: [],
    circles: [],
    strong: new Set(["apollo"]),
    evidenceDots: [],
    badgeRadius: 8,
    textWidth: (text: string) => text.length * 0.56,
  };
  const below = placeLabel(frame, landmark);
  expect(below.area.y).toBeGreaterThan(landmark.origin.y);
  const dot = { x: below.area.x, y: below.area.y };
  const above = placeLabel({ ...frame, evidenceDots: [dot] }, landmark);
  expect(above.area.y).toBeLessThan(landmark.origin.y);
  const next = placeLabel(
    { ...frame, evidenceDots: [dot], taken: [above.area] },
    landmark,
  );
  expect(overlaps(next.area, above.area)).toBe(false);
  expect(overlaps(next.area, { ...dot, w: 16, h: 16 })).toBe(false);
  expect(placeLabel(frame, landmark)).toEqual(below);
});

test("inspecting a relationship takes precedence over path highlights and citations", () => {
  const data = {
    graph,
    nodes: indexBy(graph.nodes),
    edges: indexBy(graph.edges),
  };
  const path = graph.edges[0];
  const selected = graph.edges.find((edge) => edge.id === "R115")!;
  const result = selectNeighborhood(data, {
    subject: "",
    focus: { kind: "edge", id: selected.id },
    paths: true,
    pathNodes: [path.source, path.target],
    pathEdges: [path.id],
    answer: null,
  });
  expect(result.links).toEqual(new Set([selected.id]));
  expect(result.framedNodes).toEqual([selected.source, selected.target]);
  expect(result.strong).toEqual(new Set(result.framedNodes));
  expect(result.evidence).toEqual(new Set(selected.refs));
  expect(result.citationIds).toEqual([]);
});

test("all dates, timeline quotations and plotted records resolve", () => {
  expect(events).toHaveLength(22);
  let prior = -1;
  for (const e of events) {
    expect(seconds(e.time)).toBeGreaterThan(prior);
    prior = seconds(e.time);
    expect(graph.nodes.some((n) => n.id === e.node)).toBe(true);
    for (const uid of e.refs) expect(byId.has(uid)).toBe(true);
    if (e.quote) {
      const [id, t] = e.quote;
      expect(e.refs).toContain(id);
      expect(byId.get(id)?.rows?.find(([clock]) => t === clock)).toBeDefined();
    }
  }
  expect(Object.keys(positions).sort()).toEqual(
    graph.nodes.map((n) => n.id).sort(),
  );
  const dots = sourcePoints(graph);
  expect(new Set(dots.map((d) => d.id))).toEqual(
    new Set(graph.edges.flatMap((e) => e.refs)),
  );
  for (const dot of dots)
    expect(graph.nodes.find((n) => n.id === dot.parent)?.refs).toContain(
      dot.id,
    );
});

test("selection framing and source anchors are valid for every graph edge", () => {
  expect(framePoints([], 390, 400)).toEqual(home);
  expect(framePoints([{ x: 0, y: 0 }], 0, 0)).toEqual(home);
  const nodes = graph.nodes.map(({ id }) => {
    const [x, y, r] = positions[id];
    return { id, x, y: y + 72, r };
  });
  for (const edge of graph.edges) {
    const endpoints = nodes.filter((n) =>
      [edge.source, edge.target].includes(n.id),
    );
    const cam = framePoints(endpoints, 1000, 840);
    const markers = positionCitations(edge.refs, [edge], nodes, cam, 1000, 840);
    expect([...markers.keys()]).toEqual(edge.refs);
    for (const point of [...endpoints, ...markers.values()]) {
      const x = cam.x + point.x * cam.k,
        y = cam.y + point.y * cam.k;
      if (x < 0 || x > 1000 || y < 0 || y > 840 || !Number.isFinite(x + y))
        throw new Error("Unreachable selection " + edge.id);
    }
    for (const { parent } of markers.values())
      expect([edge.source, edge.target]).toContain(parent);
  }
});

test("all 4,225 path selections form valid shortest undirected paths", () => {
  const keys = graph.nodes.map((n) => n.id);
  const distances = keys.map((a) =>
    keys.map((b) =>
      a === b
        ? 0
        : graph.edges.some(
              (e) =>
                [e.source, e.target].includes(a) &&
                [e.source, e.target].includes(b),
            )
          ? 1
          : Infinity,
    ),
  );
  for (let k = 0; k < keys.length; k++)
    for (let i = 0; i < keys.length; i++)
      for (let j = 0; j < keys.length; j++)
        distances[i][j] = Math.min(
          distances[i][j],
          distances[i][k] + distances[k][j],
        );
  for (const [i, a] of keys.entries())
    for (const [j, b] of keys.entries()) {
      const path = pathBetween(graph.edges, a, b);
      const steps = through(a, path);
      if (
        path.length !== distances[i][j] ||
        steps.at(-1) !== b ||
        path.some((e, k) => ![e.source, e.target].includes(steps[k]))
      )
        throw new Error("Broken route from " + a + " to " + b);
    }
});

test.describe("map geometry", () => {
  test.beforeEach(returningVisitor);

  // The reviewed links stay anchored when labels have to move. These questions
  // leave very little room between selected entities, passage numbers and tools.
  const full = process.env.FLIGHTPATH_LAYOUT_AUDIT === "1";
  for (const mode of full ? ["local", "global", "drift"] : ["local"]) {
    test(
      mode +
        " answer labels stay clear of links, passages, selected entities and map controls",
      async ({ page }) => {
        test.setTimeout(full ? 360000 : 100000);
        await page.goto("/#explorer");
        await page.mouse.move(1, 1);
        await page.evaluate(() => document.fonts.ready);
        if (mode !== "local") {
          await page.locator(".mode-trigger").click();
          await page
            .locator(".mode-list button")
            .filter({ hasText: new RegExp(mode + " search", "i") })
            .click();
        }
        const prompts = full
          ? new Set([
              ...suggestions.map(({ q }) => q),
              ...Object.values(methodQuestions),
              ...events.map(({ question }) => question),
            ])
          : [
              tape,
              "What was venting into space?",
              "How did the crew get home?",
              "How did oxygen loss affect power?",
              "What happened during launch?",
            ];
        for (const q of prompts) {
          const [response] = await Promise.all([
            page.waitForResponse((r) => r.url().endsWith("/api/ask")),
            ask(page, q),
          ]);
          const result: Answer = await response.json();
          expect(result.question).toBe(q);
          expect(result.mode).toBe(mode);
          const edgeIds = result.blocks.map((b) => b.edge).filter(Boolean);
          const curves = page.locator('.edge-line[stroke="#fff"][opacity="1"]');
          await expect(curves).toHaveCount(new Set(edgeIds).size);
          // Some searches return only a quotation or explicitly abstain.
          if (!edgeIds.length && mode !== "local") continue;
          if (edgeIds.length)
            await expect(
              page.locator(".source-dot[data-citation]").first(),
            ).toBeVisible();
          for (const [width, height] of [
            [320, 568],
            [360, 720],
            [375, 667],
            [390, 844],
            [414, 896],
            [844, 390],
            ...(full
              ? [
                  [610, 960],
                  [1180, 720],
                  [1440, 900],
                ]
              : []),
            [1344, 1100],
            [1920, 1080],
          ]) {
            await page.setViewportSize({ width, height });
            // ResizeObserver measures the map and its controls before reframing.
            await page.evaluate(async () => {
              for (let i = 0; i < 4; i++)
                await new Promise(requestAnimationFrame);
            });
            const overlaps = await page.locator(".graph-stage").evaluate(
              (stage, endpoints) => {
                const targets = Array.from(
                  stage.querySelectorAll('.map-node[opacity="1"]'),
                );
                const boxes = Array.from(
                  stage.querySelectorAll(
                    ".map-actions,.legend,.graph-tools,.source-dot[data-citation] circle:last-of-type",
                  ),
                );
                const area = stage.getBoundingClientRect();
                const errors: string[] = [];
                for (const node of targets) {
                  const label = node.querySelector("text")!;
                  const a = label.getBoundingClientRect();
                  if (
                    a.left < area.left - 1 ||
                    a.right > area.right + 1 ||
                    a.top < area.top ||
                    a.bottom > area.bottom
                  )
                    errors.push(label.textContent + " clipped");
                  for (const el of [
                    ...boxes,
                    ...targets
                      .filter((other) => other !== node)
                      .map((n) =>
                        n.querySelector(".node-glyph >:first-child")!,
                      ),
                  ]) {
                    const b = el.getBoundingClientRect();
                    if (
                      Math.min(a.right, b.right) - Math.max(a.left, b.left) >
                        1 &&
                      Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 1
                    )
                      errors.push(
                        label.textContent +
                          " overlaps " +
                          (el
                            .closest("[data-node]")
                            ?.getAttribute("data-node") ?? el.tagName),
                      );
                  }
                  boxes.push(label);
                }
                // Use the browser's SVG geometry, independently of the layout code.
                // The labels of unrelated nodes can sit across a long bent link.
                const curves = Array.from(
                  stage.querySelectorAll<SVGPathElement>(
                    '.edge-line[stroke="#fff"][opacity="1"]',
                  ),
                );
                for (const curve of curves) {
                  const id = curve
                    .closest("[data-edge]")!
                    .getAttribute("data-edge")!;
                  const length = curve.getTotalLength(),
                    matrix = curve.getScreenCTM()!;
                  const samples = Math.ceil((length * matrix.a) / 2);
                  const points = Array.from({ length: samples + 1 }, (_, i) =>
                    curve
                      .getPointAtLength((length * i) / samples)
                      .matrixTransform(matrix),
                  );
                  for (const node of targets) {
                    const key = node.getAttribute("data-node")!;
                    const label = node
                      .querySelector("text")!
                      .getBoundingClientRect();
                    if (
                      points.some(
                        (p) =>
                          p.x > label.left &&
                          p.x < label.right &&
                          p.y > label.top &&
                          p.y < label.bottom,
                      )
                    )
                      errors.push(id + " crosses label " + key);
                    if (endpoints[id].includes(key)) continue;
                    const glyph = node
                      .querySelector(".node-glyph >:first-child")!
                      .getBoundingClientRect();
                    if (
                      points.some(
                        (p) =>
                          Math.hypot(
                            p.x - glyph.x - glyph.width / 2,
                            p.y - glyph.y - glyph.height / 2,
                          ) <
                          Math.min(glyph.width, glyph.height) * 0.46,
                      )
                    )
                      errors.push(id + " crosses node " + key);
                  }
                }
                return errors;
              },
              Object.fromEntries(
                graph.edges.map((e) => [e.id, [e.source, e.target]]),
              ),
            );
            expect(overlaps, q + " at " + width + " × " + height).toEqual([]);
          }
        }
      },
    );
  }
});
