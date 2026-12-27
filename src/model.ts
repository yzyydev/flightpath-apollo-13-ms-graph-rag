import { createContext, useContext } from "react";
import {
  Orbit,
  Network,
  ScanSearch,
  BookOpenText,
  type LucideIcon,
} from "lucide-react";

export const categories = {
  people: { name: "People" },
  craft: { name: "Spacecraft" },
  system: { name: "Systems" },
  event: { name: "Events" },
  place: { name: "Places" },
} as const;
export type Category = keyof typeof categories;
export const kinds = Object.keys(categories) as Category[];
export type Node = {
  id: string;
  name: string;
  type: Category;
  description: string;
  degree: number;
  aliases: string;
  refs: string[];
};
export type Edge = {
  id: string;
  source: string;
  target: string;
  description: string;
  relation: string;
  weight: number;
  refs: string[];
};
export type Group = {
  id: number;
  parent: number;
  level: number;
  nodes: string[];
  edges: string[];
  refs: string[];
  title: string;
  summary: string;
  highlights: string[];
};
export type Graph = {
  version: string;
  units: number;
  nodes: Node[];
  edges: Edge[];
  groups: Group[];
};
export type Row = [string, string, string];
export type Passage = {
  id: string;
  text?: string;
  section?: string;
  rows?: Row[];
};
export type View = "explorer" | "timeline" | "archive" | "lab" | "guide";
export type Focus =
  { kind: "node" | "edge"; id: string } | { kind: "group"; id: number } | null;
export const modes = {
  local: {
    title: "Local",
    subtitle: "Search near specific people, systems or events.",
    icon: Network,
  },
  global: {
    title: "Global",
    subtitle: "Combine findings across community reports.",
    icon: Orbit,
  },
  drift: {
    title: "DRIFT",
    subtitle: "Start with reports, then ask follow-up questions.",
    icon: ScanSearch,
  },
  basic: {
    title: "Basic",
    subtitle: "Find similar passages without using the graph.",
    icon: BookOpenText,
  },
} satisfies Record<
  string,
  { title: string; subtitle: string; icon: LucideIcon }
>;
export type Mode = keyof typeof modes;
export const modeKeys = Object.keys(modes) as Mode[];
export type Answer = {
  question: string;
  mode: Mode;
  engine: Mode;
  elapsed: number;
  example?: boolean;
  blocks: { text: string; edge?: string; quote?: string; refs: string[] }[];
  trace: {
    scope?: { reason: string; lookup: string } | null;
    speech?: { words: string; roles: string[] } | null;
    topics: string[];
    path: string[];
    nodes: string[];
    edges: string[];
    units: string[];
    groups: number[];
    followups: string[];
    tokens: number;
    steps: {
      phase: string;
      question?: string;
      relationships: number;
      reports: number;
      passages: number;
      edgeIds?: string[];
      groupIds?: number[];
      passageIds?: string[];
    }[];
  };
};
export type Investigation = { question: string; mode: Mode };
// Vite's Node-side layout calculation also imports this module before env exists.
export const hosted = import.meta.env?.MODE === "hosted";
// Only people running their own checkout can follow private repository links.
export const github = hosted
  ? ""
  : "https://github.com/yzyydev/ms-graph-rag-demo";
export const microsoft = "https://github.com/microsoft/graphrag";
export const sources = {
  A: {
    name: "Air-to-ground transcript",
    label: "Air to ground",
    title: "Technical Air-to-Ground Voice Transcription",
    publisher: "NASA · April 1970",
    url: "https://github.com/paddyredbeard/apollo-13.json/tree/420525c168d4109131f5a39b8126ef9e95cdf56f",
    detail:
      "10,876 transmissions between the crew and Houston, from launch to splashdown.",
  },
  F: {
    name: "Flight director loop",
    label: "Mission Control",
    title: "Flight Director’s Loop",
    publisher: "Apollo 13 Real-time · CC0",
    url: "https://github.com/issa-tseng/apollo13rt/blob/84173fdcd83fab47f4be482737776cd11f69f0b5/script/flight-director-loop.txt",
    detail:
      "4,267 lines of internal discussions between controllers during the emergency.",
  },
  B: {
    name: "Review Board report",
    label: "Review Board",
    title: "Report of Apollo 13 Review Board",
    publisher: "NASA · June 15, 1970",
    url: "https://ntrs.nasa.gov/citations/20170000913",
    detail:
      "Chapters 3–5 on the spacecraft, accident, recovery, findings and recommendations.",
  },
} as const;
export type Book = keyof typeof sources;
export function book(uid: string) {
  return uid[0] as Book;
}
export function locationOf(p: Passage) {
  return p.rows
    ? p.rows[0][0] + " GET"
    : (p.section ?? "Report").split(" · ")[0] + " · Line " + p.id.slice(1);
}
export const speakers: Record<string, string> = {
  CDR: "Jim Lovell",
  CMP: "Jack Swigert",
  LMP: "Fred Haise",
  CC: "Houston",
  CAPCOM: "CAPCOM",
  FLIGHT: "Flight director",
  F: "Flight director",
  IWO: "USS Iwo Jima",
  SC: "Crew",
  R: "Recovery",
};
export function normalized(s: string) {
  return s.toLowerCase().replaceAll("₂", "2").replaceAll("’", "'");
}
export function seconds(t: string) {
  const [h, m, s] = t.split(":").map(Number);
  return h * 3600 + m * 60 + s;
}
export function clock(n: number) {
  return [Math.floor(n / 3600), Math.floor(n / 60) % 60, n % 60]
    .map((x, i) => String(x).padStart(i === 0 ? 3 : 2, "0"))
    .join(":");
}
export function other(edge: Edge, id: string) {
  return id === edge.source ? edge.target : edge.source;
}
export function unique<T>(xs: T[]) {
  return [...new Set(xs)];
}
export function saveJSON(data: unknown, filename: string) {
  const url = URL.createObjectURL(
    new Blob([JSON.stringify(data, null, 2)], { type: "application/json" }),
  );
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}
export function indexBy<T extends { id: string }>(xs: T[]): Record<string, T> {
  return Object.fromEntries(xs.map((x) => [x.id, x]));
}
export type Data = {
  graph: Graph;
  nodes: Record<string, Node>;
  edges: Record<string, Edge>;
  units: Record<string, Passage>;
  archive: Passage[];
  retryArchive?: () => void;
  openSource: (ref: string, term?: string) => void;
  activeSource: string;
  markSource: (ref: string) => void;
  languageModel: string | null;
  select: (focus: Focus) => void;
  ask: (question: string, mode?: Mode) => void;
  go: (view: View, term?: string) => void;
  compare: (question: string) => void;
};
export const Mission = createContext<Data | null>(null);
export function useMission() {
  const value = useContext(Mission);
  if (!value) throw new Error("Missing mission data");
  return value;
}
export function queryTime(answer: Answer) {
  return answer.example ? "Saved GraphRAG run" : answer.elapsed + " ms";
}

// The deadline includes reading the body. A connection can stall after its
// headers (or the first row of a comparison) have already arrived.
async function requestData<T>(
  url: string,
  options: RequestInit,
  read: (response: Response) => Promise<T>,
): Promise<T> {
  const parent = options.signal;
  const controller = new AbortController();
  const cancel = () => controller.abort();
  parent?.throwIfAborted();
  parent?.addEventListener("abort", cancel, { once: true });
  const timer = setTimeout(
    () =>
      controller.abort(new DOMException("Search timed out", "TimeoutError")),
    22000,
  );
  try {
    const response = await fetch(url, {
      ...options,
      signal: controller.signal,
    });
    if (hosted && response.status === 401) location.reload();
    if (!response.ok)
      throw new Error(
        "The data service did not respond (" + response.status + ").",
      );
    return await read(response);
  } finally {
    clearTimeout(timer);
    parent?.removeEventListener("abort", cancel);
  }
}

export function fetchJSON<T>(url: string, options: RequestInit = {}) {
  return requestData<T>(url, options, (response) => response.json());
}

function post(body: object, signal?: AbortSignal): RequestInit {
  return {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
    signal,
  };
}

export function query(question: string, mode: Mode, signal: AbortSignal) {
  return fetchJSON<Answer>("/api/ask", post({ question, mode }, signal));
}

export type SearchResults = {
  question: string;
  saved: Partial<Record<Mode, Answer>>;
};

export async function compareMethods(
  question: string,
  modes: Mode[],
  signal: AbortSignal,
  onResult: (mode: Mode, answer: Answer | null) => void,
) {
  // The endpoint emits one JSON data line per method, in completion order.
  // Chunks may split a line or even a UTF-8 character in a citation.
  await requestData(
    "/api/compare",
    post({ question, modes }, signal),
    async (response) => {
      const reader = response.body!.getReader();
      const decoder = new TextDecoder();
      let buffer = "";
      try {
        while (true) {
          const { value, done } = await reader.read();
          if (done) return;
          const lines = (
            buffer + decoder.decode(value, { stream: true })
          ).split("\n");
          buffer = lines.pop()!;
          for (const line of lines) {
            if (!line.startsWith("data:")) continue;
            const { mode, answer }: { mode: Mode; answer: Answer | null } =
              JSON.parse(line.slice(5));
            if (
              modes.includes(mode) &&
              (answer === null ||
                (answer?.mode === mode && answer.question === question))
            )
              onResult(mode, answer);
          }
        }
      } finally {
        await reader.cancel().catch(() => {});
      }
    },
  );
}
