import { test, expect } from "@playwright/test";
import { events } from "../../src/timeline/events";
import { suggestions } from "../../src/explorer/questions";
import type { Answer } from "../../src/model";

// Keep the demo's visible starting points useful even when search weights change.
// Each check requires a citation as well as wording that addresses the question.
type Target = [source: string, wording: string];
const explorer: Target[] = [
  ["B5623", "electrical arcs"],
  ["B4032", "Odyssey"],
  ["B7367", "7.5"],
  ["A2197", "Jim Lovell"],
  ["B4490", "Jack Swigert replaced"],
  ["B7284", "lifeboat"],
  ["B7681", "ignition sources"],
  ["B4041", "Pacific"],
  ["B7296", "cooling water"],
  ["B3534", "generate electricity"],
  ["B4465", "Fra Mauro"],
  ["B3907", "Kennedy Space Center"],
];
const timeline: Target[] = [
  explorer[11],
  explorer[10],
  ["A829", "filed"],
  ["B3993", "free-return"],
  ["B4581", "100 percent"],
  ["B5794", "mixed the oxygen"],
  explorer[0],
  explorer[3],
  ["A2239", "gas"],
  ["F850", "fuel cell"],
  explorer[5],
  explorer[8],
  ["B3993", "descent engine"],
  ["B4547", "seismometer"],
  ["B4002", "nine hours"],
  explorer[2],
  ["A5995", "cardboard cue card"],
  ["B7474", "hour 128"],
  ["A9795", "sleep"],
  ["A10256", "side was missing"],
  ["B4032", "atmosphere"],
  explorer[7],
];
for (const [section, questions, targets] of [
  ["Explorer", suggestions.map((s) => s.q), explorer],
  ["Timeline", events.map((e) => e.question), timeline],
] as const) {
  test(
    section + " suggestions find the related facts and citations",
    async ({ request }) => {
      expect(questions).toHaveLength(targets.length);
      for (const [i, question] of questions.entries()) {
        const result = await request.post("/api/ask", {
          data: { question, mode: "local" },
        });
        expect(result.ok(), question).toBe(true);
        const answer = (await result.json()) as Answer;
        const [id, words] = targets[i];
        expect(
          answer.blocks.flatMap((b) => b.refs),
          question,
        ).toContain(id);
        expect(answer.blocks.map((b) => b.text).join(" "), question).toContain(
          words,
        );
      }
    },
  );
}
