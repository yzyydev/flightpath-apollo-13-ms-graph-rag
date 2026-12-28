import { hosted, type Graph, type Answer, type Mode } from "./model";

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

export function loadGraph(signal: AbortSignal) {
  return requestData<Graph>("/graph.json", { signal }, async (response) => ({
    ...(await response.json()),
    foundry: response.headers.get("X-Flightpath-Search") === "foundry",
  }));
}

function post(body: object, signal?: AbortSignal): RequestInit {
  return {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Accept: "text/event-stream, application/json",
    },
    body: JSON.stringify(body),
    signal,
  };
}

// A cached preview must remain usable after the associated stream closes.
export function keepEvidence(answer: Answer): Answer {
  return answer.synthesis?.status === "pending"
    ? { ...answer, synthesis: { ...answer.synthesis, status: "unavailable" } }
    : answer;
}

export async function query(
  question: string,
  mode: Mode,
  signal: AbortSignal,
  onAnswer: (answer: Answer) => void,
): Promise<Answer> {
  return requestData(
    "/api/ask",
    post({ question, mode }, signal),
    async (response) => {
      if (
        !response.headers.get("content-type")?.startsWith("text/event-stream")
      )
        return response.json();
      let result: Answer | undefined;
      let complete = false;
      try {
        await readResults(response, question, [mode], (_, answer) => {
          if (!answer || complete) return;
          result = keepEvidence(answer);
          complete = answer.synthesis?.status !== "pending";
          onAnswer(answer);
        });
      } catch (reason) {
        if (!result || signal.aborted) throw reason;
      }
      if (!result) throw new Error("Missing search result");
      return result;
    },
  );
}

export type SearchResults = {
  question: string;
  saved: Partial<Record<Mode, Answer>>;
};

// Transfer ownership of an unfinished comparison to the Explorer. Only
// the selected method can update the rail. Other methods may finish in cache.
export type LiveResult = {
  controller: AbortController;
  preview: Answer;
  finish?: (answer: Answer) => void;
};

export async function compareMethods(
  question: string,
  modes: Mode[],
  signal: AbortSignal,
  onResult: (mode: Mode, answer: Answer | null) => void,
) {
  await requestData(
    "/api/compare",
    post({ question, modes }, signal),
    (response) => readResults(response, question, modes, onResult),
  );
}

// Each line is a complete JSON event. A network chunk may end in the middle
// of the line or even a UTF-8 character in a citation.
async function readResults(
  response: Response,
  question: string,
  modes: Mode[],
  onResult: (mode: Mode, answer: Answer | null) => void,
) {
  const unfinished = new Set(modes);
  const reader = response.body!.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) return;
      const lines = (buffer + decoder.decode(value, { stream: true })).split(
        "\n",
      );
      buffer = lines.pop()!;
      for (const line of lines) {
        if (!line.startsWith("data:")) continue;
        const { mode, answer }: { mode: Mode; answer: Answer | null } =
          JSON.parse(line.slice(5));
        if (
          unfinished.has(mode) &&
          (answer === null ||
            (answer?.mode === mode && answer.question === question))
        ) {
          onResult(mode, answer);
          if (answer?.synthesis?.status !== "pending") unfinished.delete(mode);
          // Render immediately, but drain to EOF. Cancelling on the last
          // event can tear down a successful connection before its final
          // chunk. The same deadline still covers a stalled response.
        }
      }
    }
  } finally {
    await reader.cancel().catch(() => {});
  }
}

export async function experiment<T>(
  route: "study" | "draft" | "model-method",
  body: object,
  signal?: AbortSignal,
): Promise<T> {
  const options = {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
    signal,
  };
  // Only the loopback app can run long CPU generation jobs.
  if (hosted) return fetchJSON<T>("/api/" + route, options);
  const response = await fetch("/api/" + route, options);
  if (!response.ok) {
    const message = {
      429: "The local model is still working. Please try again in a moment.",
      403: "Open the demo at its local address to generate text.",
      404: "This server does not have local generation enabled.",
      422: "Try a shorter question that the mission records can answer.",
      503: "The local model couldn’t finish. Try a shorter question.",
    }[response.status];
    throw new Error(message || "The experiment could not run. Try again.");
  }
  return response.json();
}
