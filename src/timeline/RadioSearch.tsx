import { fetchJSON } from "../api";
import { useEffect, useMemo, useState } from "react";
import {
  ArrowUpRight,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Pencil,
  Radio,
  RotateCcw,
  Search,
  SkipBack,
  SkipForward,
  X,
} from "lucide-react";
import {
  book,
  clock,
  normalized,
  seconds,
  sources,
  speakers,
  useMission,
  type Row,
} from "../model";
import type { Experiment, Incidence } from "../lab/phrases";
import { Marked, Modal, PassageBody } from "../ui";

// Each shortcut starts before the first matching call. The time limit applies
// to the evidence below, never to the Explorer's retrospective search.
const clues = [
  ["Alarm", "MAIN B BUS UNDERVOLT", "055:54:54", "Who reported the problem?"],
  ["Venting", "venting something", "056:08:57", "What was venting into space?"],
  ["Lifeboat", "lifeboat", "056:10:45", "Why was Aquarius a lifeboat?"],
  ["Air filter", "form an arch", "090:09:17", "How did duct tape save lives?"],
  [
    "Taxes",
    "an extension",
    "024:18:24",
    "Why did Swigert ask for a tax extension?",
  ],
] as const;
const end = seconds("142:55:12");

type Call = { id: string; key: string; row: Row; time: number; words: string };
type Result = { id: string; rows: Row[]; score: number };
type WindowData = {
  calls: number;
  passages: number;
  clipped: number;
  excluded: number;
  results: Result[];
};

function useRadio(question: string, until: number, channel: string) {
  const request = JSON.stringify({ question, until, channel });
  const [reply, setReply] = useState<{
    key: string;
    value: WindowData | null;
  }>();
  const [attempt, retry] = useState(0);
  useEffect(() => {
    if (!question) return;
    const controller = new AbortController();
    const timer = setTimeout(async () => {
      try {
        const value = await fetchJSON<WindowData>("/api/radio", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: request,
          signal: controller.signal,
        });
        if (!controller.signal.aborted) setReply({ key: request, value });
      } catch {
        if (!controller.signal.aborted) setReply({ key: request, value: null });
      }
    }, 140);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [request, question, attempt]);
  // Never flash a later set of results while the user rewinds the clock.
  return {
    result: reply?.key === request ? reply.value : undefined,
    again: () => {
      setReply(undefined);
      retry(attempt + 1);
    },
  };
}

function ShortCall({ call, term }: { call: Call; term: string }) {
  const [stamp, speaker, line] = call.row;
  return (
    <article className="radio-call">
      <div className="call-info">
        <time>{stamp}</time>
        <strong>{speakers[speaker] ?? speaker}</strong>
        <span className={"ref-code " + book(call.id)}>{call.id}</span>
      </div>
      <p>
        <Marked s={line} term={term} />
      </p>
    </article>
  );
}

function ExtractedPhrases({
  call,
  search,
}: {
  call: Call;
  search: (term: string) => void;
}) {
  const [index, setIndex] = useState<Incidence>();
  useEffect(() => {
    const controller = new AbortController();
    fetchJSON<Experiment>("/phrases.json", { signal: controller.signal })
      .then(({ turns }) => setIndex(turns))
      .catch(() => {
        /* An optional layer. Transcript searches remain usable. */
      });
    return () => controller.abort();
  }, []);
  const tags = index?.units[call.key]
    ?.map((i) => index.phrases[i])
    .filter((name) => call.words.includes(normalized(name)))
    .slice(0, 5);
  if (!tags?.length) return null;
  return (
    <div className="radio-phrases">
      <small>Search phrases from the latest call</small>
      <div className="radio-tags">
        {tags.map((tag) => (
          <button key={tag} onClick={() => search(tag)}>
            <Search size={12} /> {tag}
          </button>
        ))}
      </div>
    </div>
  );
}

function contains(row: Row, term: string) {
  return normalized(row[2]).includes(normalized(term));
}

function RelatedPassage({ record, term }: { record: Result; term: string }) {
  const { id, rows, score } = record;
  // The model scores whole passages. Pick just one of their lines as a
  // preview, preferring a literal match. Opening the row shows the full input.
  const words = normalized(term)
    .split(/\s+/)
    .filter((w) => w.length > 2);
  const hits = (r: Row) => words.filter((w) => contains(r, w)).length;
  const preview =
    rows.find((r) => contains(r, term)) ??
    [...rows].sort((a, b) => hits(b) - hits(a) || b[2].length - a[2].length)[0];
  return (
    <details className="radio-hit">
      <summary>
        <span className="call-info">
          <span className={"ref-code " + book(id)}>{id}</span>
          <time>{preview[0]}</time>
          <span className="radio-score">{score.toFixed(3)}</span>
          <ChevronDown size={15} />
        </span>
        <span className="radio-preview">
          <Marked s={preview[2]} term={term} />
        </span>
        <span className="sr-only">
          Read {rows.length} available {rows.length === 1 ? "line" : "lines"}{" "}
          from {sources[book(id)].label}
        </span>
      </summary>
      <PassageBody passage={record} highlight={term} />
    </details>
  );
}

function RadioClock({
  at,
  set,
  start,
}: {
  at: number;
  set: (n: number) => void;
  start: number;
}) {
  const [stamp, edit] = useState<string | null>(null);
  const valid = (t: string) =>
    /^\d{1,3}:[0-5]\d:[0-5]\d$/.test(t) && seconds(t) <= end;
  const invalid = stamp !== null && !valid(stamp);
  return (
    <>
      <div className="radio-clock">
        <label>
          <small className="micro">
            Elapsed time <Pencil size={11} />
          </small>
          <input
            type="text"
            value={stamp ?? clock(at)}
            maxLength={9}
            autoComplete="off"
            spellCheck={false}
            aria-invalid={invalid}
            aria-describedby={invalid ? "stamp-hint" : undefined}
            onFocus={(e) => e.currentTarget.select()}
            onChange={(e) => {
              const value = e.target.value;
              edit(value);
              if (valid(value)) set(seconds(value));
            }}
            onBlur={() => edit(null)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !invalid) e.currentTarget.blur();
            }}
          />
        </label>
        <div className="radio-slider">
          <button
            className="icon"
            aria-label="One second earlier"
            disabled={!at}
            onClick={() => set(at - 1)}
          >
            <ChevronLeft size={17} />
          </button>
          <input
            type="range"
            min="0"
            max={end}
            value={at}
            aria-label="Radio cutoff"
            aria-valuetext={clock(at)}
            onChange={(e) => set(+e.target.value)}
          />
          <button
            className="icon"
            aria-label="One second later"
            disabled={at === end}
            onClick={() => set(at + 1)}
          >
            <ChevronRight size={17} />
          </button>
        </div>
        <button
          className="text-button"
          onClick={() => set(start)}
          disabled={at === start}
        >
          <RotateCcw size={14} /> Event time
        </button>
      </div>
      {invalid && (
        <p className="note" id="stamp-hint" role="status">
          Enter a time from 000:00:00 to {clock(end)}. Showing calls through{" "}
          {clock(at)}.
        </p>
      )}
    </>
  );
}

export function RadioSearch({
  initialTime,
  close,
}: {
  initialTime: number;
  close: () => void;
}) {
  const { archive, ask, retryArchive } = useMission();
  const [at, setAt] = useState(initialTime);
  const [channel, setChannel] = useState("both");
  const [text, search] = useState<string>(() => {
    const previous = clues
      .filter((c) => seconds(c[2]) <= initialTime)
      .sort((a, b) => seconds(b[2]) - seconds(a[2]));
    return (previous[0] ?? clues[0])[1];
  });
  const term = text.trim();
  const lower = normalized(term);
  const clue = clues.find((c) => normalized(c[1]) === lower);
  const all = useMemo(
    () =>
      archive
        .flatMap(({ id, rows }) =>
          (rows ?? []).map((row, i) => ({
            id,
            key: id + "." + i,
            row,
            time: seconds(row[0]),
            words: normalized(row[2]),
          })),
        )
        .sort((a, b) => a.time - b.time),
    [archive],
  );
  const matches = useMemo(
    () =>
      lower
        ? all.filter(
            (call) =>
              (channel === "both" || channel === book(call.id)) &&
              call.words.includes(lower),
          )
        : [],
    [all, lower, channel],
  );
  const next = matches.find((m) => m.time > at);
  const previous = matches.filter((m) => m.time < at).at(-1);
  const known = matches.filter((m) => m.time <= at);
  const newest = known.slice(-3).reverse();
  const gap = newest.length > 1 ? newest[0].time - newest[1].time : 0;
  const { result, again } = useRadio(term, at, channel);
  const shared = result?.results.filter((r) =>
    r.rows.some((row) => contains(row, term)),
  ).length;
  return (
    <Modal title="Radio search" onClose={close} className="radio-search">
      <div className="scroll-dialog">
        <p>Move the clock to search only calls that had started by then.</p>
        <div className="radio-tags shortcuts">
          {clues.map(([label, words, start]) => (
            <button
              key={label}
              aria-pressed={clue?.[0] === label}
              onClick={() => {
                search(words);
                setChannel("both");
                setAt(seconds(start));
              }}
            >
              {label}
            </button>
          ))}
        </div>
        <div className="radio-tools">
          <div className="radio-field">
            <Search size={16} />
            <input
              aria-label="Search spoken words"
              placeholder="Search spoken words"
              autoComplete="off"
              maxLength={400}
              value={text}
              onChange={(e) => search(e.target.value)}
            />
            {text && (
              <button
                className="icon"
                aria-label="Clear radio search"
                onClick={() => search("")}
              >
                <X size={15} />
              </button>
            )}
          </div>
          <select
            aria-label="Radio channel"
            value={channel}
            onChange={(e) => setChannel(e.target.value)}
          >
            <option value="both">Both channels</option>
            <option value="A">Air to ground</option>
            <option value="F">Mission Control</option>
          </select>
        </div>
        <RadioClock at={at} set={setAt} start={initialTime} />
        <div className="radio-nav">
          <span className="note">
            {result ? (
              <>
                {result.calls.toLocaleString("en-US")} calls ·{" "}
                {result.passages.toLocaleString("en-US")} passages
              </>
            ) : (
              <>Times mark the start of each call.</>
            )}
          </span>
          <div>
            <button
              className="button secondary"
              onClick={() => previous && setAt(previous.time)}
              disabled={!previous}
            >
              <SkipBack size={14} /> Previous mention
            </button>
            <button
              className="button primary"
              onClick={() => next && setAt(next.time)}
              disabled={!next}
            >
              Next mention <SkipForward size={14} />
            </button>
          </div>
        </div>
        {!term ? (
          <p className="radio-hint">Enter a phrase or choose a shortcut.</p>
        ) : (
          <div className="radio-comparison">
            <section aria-label="Exact wording">
              <h3>
                Exact wording{" "}
                <small>
                  {known.length.toLocaleString("en-US")}{" "}
                  {known.length === 1 ? "call" : "calls"}
                </small>
              </h3>
              <p className="note" role="status">
                {retryArchive
                  ? "Transcript unavailable."
                  : !all.length
                    ? "Loading transcript…"
                    : known.length > 3
                      ? "Showing the latest three matches."
                      : gap > 0 && gap <= 90
                        ? "The last two matches are " +
                          gap +
                          (gap === 1 ? " second" : " seconds") +
                          " apart."
                        : known.length
                          ? known.length === 1
                            ? "First mention."
                            : "Newest first."
                          : next
                            ? "No match by " + clock(at) + "."
                            : "Try fewer words or both channels."}
              </p>
              {newest.map((m) => (
                <ShortCall key={m.key} call={m} term={term} />
              ))}
              {newest.length > 0 ? (
                <ExtractedPhrases call={newest[0]} search={search} />
              ) : (
                <div className="radio-empty">
                  <Radio size={29} strokeWidth={1.4} />
                  {retryArchive ? (
                    <button className="button secondary" onClick={retryArchive}>
                      Retry archive
                    </button>
                  ) : (
                    <p>
                      {!all.length
                        ? "Fetching radio calls…"
                        : next
                          ? "Next mention jumps to the first match."
                          : "No matching call so far."}
                    </p>
                  )}
                </div>
              )}
            </section>
            <section aria-label="Related passages">
              <h3>
                Related passages <small>GraphRAG · Basic</small>
              </h3>
              {!result ? (
                result === null ? (
                  <p role="alert">
                    Related search unavailable.{" "}
                    <button className="text-button" onClick={again}>
                      Retry
                    </button>
                  </p>
                ) : (
                  <p className="note" role="status">
                    Finding similar passages…
                  </p>
                )
              ) : !result.results.length ? (
                <p className="note">No calls on this channel yet.</p>
              ) : (
                <>
                  <p className="note" role="status">
                    {shared} of {result.results.length}{" "}
                    {shared === 1 ? "contains" : "contain"} the exact words.
                  </p>
                  {result.results.map((record) => (
                    <RelatedPassage
                      key={JSON.stringify([record.id, at, term])}
                      record={record}
                      term={term}
                    />
                  ))}
                </>
              )}
            </section>
          </div>
        )}
        <div className="radio-method note">
          {result && result.clipped > 0 && (
            <span>
              Excluded {result.excluded} later{" "}
              {result.excluded === 1 ? "line" : "lines"} from {result.clipped}{" "}
              {result.clipped === 1 ? "passage" : "passages"} before ranking.
            </span>
          )}
          <details>
            <summary>
              How these searches work <ChevronDown size={15} />
            </summary>
            <p>
              Both searches use radio transcripts up to the time shown. Times
              mark the start of each call. The Mission Control record is
              partial.
            </p>
            <p>
              FastGraphRAG supplies the phrase suggestions. Basic ranks passages
              by cosine similarity. Open a passage to check the match.
            </p>
          </details>
        </div>
        {term && (
          <div className="radio-more">
            <small>Search all records with Local</small>
            <button
              className="text-button"
              onClick={() => ask(clue?.[3] ?? term, "local")}
            >
              {clue?.[3] ?? term} <ArrowUpRight size={15} />
            </button>
          </div>
        )}
      </div>
    </Modal>
  );
}
