import { fetchJSON } from "../api";
import { MissionLoader } from "../Motion";
import { useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowDownToLine,
  ArrowLeft,
  ArrowRight,
  ArrowUpRight,
  ChevronLeft,
  ChevronRight,
  Crosshair,
  FileText,
  ChevronDown,
  GitCompareArrows,
  Radio,
  ScanEye,
  Search,
  X,
} from "lucide-react";
import {
  book,
  github,
  normalized,
  sources,
  speakers,
  useMission,
  type Row,
} from "../model";
import {
  compareScale,
  dictionary,
  sizes,
  type Experiment,
  type Pairing,
  type Scale,
} from "./phrases";

import { ModelAudit } from "./ModelAudit";
import { ModelReplay } from "./ModelReplay";

const presets = ["HOUSTON", "AQUARIUS", "GRAY TAPE"];
const count = (n: number) => n.toLocaleString("en-US");
const scaleNames = { turns: "One transmission", passages: "Whole passage" };
function label(s: string) {
  return s
    .split(" ")
    .map((w) =>
      w.length <= 2 ||
      /\d/.test(w) ||
      [
        "EECOM",
        "TELMU",
        "CAPCOM",
        "CSM",
        "GNC",
        "INCO",
        "DPS",
        "GUIDO",
        "IMU",
        "RCS",
        "DROGUE",
        "LM",
        "PC",
      ].includes(w)
        ? w
        : w[0] + w.slice(1).toLowerCase(),
    )
    .join(" ");
}

function PhraseChooser({
  words,
  current,
  set,
}: {
  words: string[];
  current: string;
  set: (s: string) => void;
}) {
  const [term, type] = useState("");
  const [open, show] = useState(false);
  const matches = useMemo(() => {
    const q = term.toUpperCase().trim();
    const found = words
      .filter((w) => w.includes(q))
      .sort(
        (a, b) =>
          Number(b === q) - Number(a === q) ||
          Number(b.startsWith(q)) - Number(a.startsWith(q)),
      );
    return found.slice(0, 8);
  }, [words, term]);
  function choose(s: string) {
    show(false);
    type("");
    set(s);
  }
  return (
    <div className="lab-tools">
      <div
        className="phrase-finder"
        onBlur={(e) => {
          if (!e.currentTarget.contains(e.relatedTarget)) show(false);
        }}
      >
        <Search size={16} />
        <input
          aria-label="Find an extracted phrase"
          placeholder="Find an extracted phrase…"
          value={term}
          onChange={(e) => {
            type(e.target.value);
            show(true);
          }}
          onClick={() => show(true)}
          onFocus={() => show(true)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && matches.length) choose(matches[0]);
            if (e.key === "Escape") show(false);
          }}
        />
        {term && (
          <button
            className="icon"
            aria-label="Clear phrase search"
            onClick={() => {
              type("");
              show(false);
            }}
          >
            <X size={15} />
          </button>
        )}
        {open && (
          <div className="popover phrase-list">
            <span className="micro">
              {term ? "Matching phrases" : "Frequent phrases"}
            </span>
            {matches.map((w) => (
              <button key={w} onClick={() => choose(w)}>
                {label(w)}
                <ArrowRight size={14} />
              </button>
            ))}
            {!matches.length && (
              <p>No linked phrases found. Try “fuel” or “Jack”.</p>
            )}
          </div>
        )}
      </div>
      <div className="chips">
        {presets
          .filter((s) => words.includes(s))
          .map((s) => (
            <button
              key={s}
              onClick={() => choose(s)}
              aria-pressed={s === current}
            >
              {label(s)}
            </button>
          ))}
      </div>
    </div>
  );
}

function Pairs({
  rows,
  chosen,
  pick,
}: {
  rows: Pairing[];
  chosen: string;
  pick: (row: Pairing) => void;
}) {
  const anchors = [7, 93];
  const starts = [24, 76];
  return (
    <div className="pair-plot">
      <svg
        viewBox="0 0 100 100"
        preserveAspectRatio="none"
        width="100%"
        height="100%"
        aria-hidden="true"
      >
        {rows.map((n, i) =>
          sizes.map((scale, j) => {
            const weight = n[scale].length;
            const lit = n.name === chosen;
            const y = ((i + 0.5) * 100) / rows.length;
            return (
              weight > 0 && (
                <path
                  key={scale + n.name}
                  d={
                    "M" +
                    anchors[j] +
                    ",50 C" +
                    (anchors[j] + starts[j]) / 2 +
                    ",50 " +
                    (anchors[j] + starts[j]) / 2 +
                    "," +
                    y +
                    " " +
                    starts[j] +
                    "," +
                    y
                  }
                  fill="none"
                  stroke={j ? "var(--action)" : "var(--ink)"}
                  strokeDasharray={j ? "6 3" : undefined}
                  opacity={lit ? 1 : 0.5}
                  vectorEffect="non-scaling-stroke"
                  strokeWidth={(lit ? 1.35 : 0.5) + Math.log1p(weight) * 0.75}
                />
              )
            );
          }),
        )}
      </svg>
      <span className="plot-origin left">
        <Radio size={20} />
      </span>
      <span className="plot-origin right">
        <FileText size={20} />
      </span>
      {rows.map((r) => (
        <button
          key={r.name}
          aria-pressed={r.name === chosen}
          onClick={() => pick(r)}
          title={"Inspect " + label(r.name)}
        >
          <b>{count(r.turns.length)}</b>
          <span>{label(r.name)}</span>
          <b>{count(r.passages.length)}</b>
        </button>
      ))}
    </div>
  );
}

function HighlightPair({ line, phrases }: { line: string; phrases: string[] }) {
  const ranges = phrases
    .map((phrase) => {
      const start = normalized(line).indexOf(normalized(phrase));
      return { start, end: start + phrase.length };
    })
    .filter((r) => r.start >= 0)
    .sort((a, b) => a.start - b.start);
  if (!ranges.length) return <>{line}</>;
  const [a, b] = ranges;
  if (!b || b.start < a.end) {
    const end = Math.max(a.end, b?.end ?? 0);
    return (
      <>
        {line.slice(0, a.start)}
        <mark>{line.slice(a.start, end)}</mark>
        {line.slice(end)}
      </>
    );
  }
  return (
    <>
      {line.slice(0, a.start)}
      <mark>{line.slice(a.start, a.end)}</mark>
      {line.slice(a.end, b.start)}
      <mark>{line.slice(b.start, b.end)}</mark>
      {line.slice(b.end)}
    </>
  );
}
function linePreview(lines: Row[], a: string, b: string) {
  const contains = (s: string, w: string) =>
    normalized(s).includes(normalized(w));
  const second = lines.find((r) => contains(r[2], b));
  const first = lines.find((r) => contains(r[2], a));
  if (!first && !second) return [lines[0]];
  return lines.filter((r) => r === first || r === second);
}
function PairEvidence({
  pair,
  center,
  refocus,
  back,
}: {
  pair: Pairing;
  center: string;
  refocus: (k: string) => void;
  back: () => void;
}) {
  const { units, openSource } = useMission();
  const [scope, setScope] = useState<Scale>(
    pair.turns.length ? "turns" : "passages",
  );
  const [index, show] = useState(0);
  const records = pair[scope];
  const [uid, turn] = records[index].split(".");
  const passage = units[uid];
  const visible =
    passage?.rows &&
    (turn !== undefined
      ? [passage.rows[+turn]]
      : linePreview(passage.rows, center, pair.name));
  return (
    <article className="surface pair-detail" aria-label="Phrase evidence">
      <button className="back-button pair-back" onClick={back}>
        <ArrowLeft size={15} /> Back to phrases
      </button>
      <div className="pair-name">
        <h2>
          {label(center)} <span>+</span> {label(pair.name)}
        </h2>
        <button
          className="icon"
          title={"Start from " + label(pair.name)}
          aria-label={"Start from " + label(pair.name)}
          onClick={() => refocus(pair.name)}
        >
          <Crosshair size={18} />
        </button>
      </div>
      <div className="tab-buttons">
        {sizes.map((k) => (
          <button
            key={k}
            aria-pressed={k === scope}
            disabled={!pair[k].length}
            onClick={() => {
              setScope(k);
              show(0);
            }}
          >
            {k === "turns" ? "Transmissions" : "Passages"} (
            {count(pair[k].length)})
          </button>
        ))}
      </div>
      <div className="row sample-nav">
        <span>
          <span className={"ref-code " + book(uid)}>{uid}</span>
          {sources[book(uid)].label}
        </span>
        <div className="pagination">
          <button
            className="icon"
            aria-label="Previous occurrence"
            disabled={index === 0}
            onClick={() => show(index - 1)}
          >
            <ChevronLeft size={16} />
          </button>
          <span>
            {index + 1} / {records.length}
          </span>
          <button
            className="icon"
            aria-label="Next occurrence"
            disabled={index === records.length - 1}
            onClick={() => show(index + 1)}
          >
            <ChevronRight size={16} />
          </button>
        </div>
      </div>
      <div key={records[index]} className="call-sample">
        {visible?.map(([clock, speaker, line], i) => (
          <div key={i}>
            <div className="micro">
              {speakers[speaker] ?? speaker} · {clock}
            </div>
            <p>
              <HighlightPair line={line} phrases={[center, pair.name]} />
            </p>
          </div>
        ))}
      </div>
      <button
        className="text-button"
        onClick={() => openSource(uid, pair.name)}
      >
        Read the full passage <ArrowUpRight size={14} />
      </button>
      <div className="pair-takeaway">
        <strong>
          {!pair.turns.length
            ? "Only in grouped passages"
            : !pair.passages.length
              ? "Only in single transmissions"
              : "Found at both sizes"}
        </strong>
        <p>
          {!pair.turns.length
            ? "Grouping calls can link phrases spoken by different people."
            : !pair.passages.length
              ? "Grouping changed which phrases the parser recognized."
              : pair.name === "ROGER" || center === "ROGER"
                ? "“Roger” often acknowledges a message. The parser can mistake it for a name."
                : "Read the exchange. Is the connection meaningful?"}
        </p>
      </div>
    </article>
  );
}

const perPage = 5;
function ExperimentView({ lab }: { lab: Experiment }) {
  const choices = useMemo(() => dictionary(lab), [lab]);
  const [center, set] = useState("HOUSTON");
  const [selected, pick] = useState("");
  const [only, filter] = useState(false);
  const [page, go] = useState(0);
  const [neighbor, narrow] = useState("");
  const focus = useRef<HTMLDivElement>(null);
  const [filterOpen, setFilterOpen] = useState(false);
  const filterInput = useRef<HTMLInputElement>(null);
  const filterButton = useRef<HTMLButtonElement>(null);
  const { all, appearances } = useMemo(
    () => compareScale(lab, center),
    [center, lab],
  );
  const different = all.filter((n) => !n.turns.length);
  const shown = (only ? different : all).filter((row) =>
    row.name.includes(neighbor.trim().toUpperCase()),
  );
  const rows = shown.slice(page * perPage, (page + 1) * perPage);
  const chosen = rows.find((n) => n.name === selected) ?? rows[0];
  const pages = Math.ceil(shown.length / perPage);
  function choosePair(row: Pairing) {
    pick(row.name);
    if (window.innerWidth > 930) return;
    requestAnimationFrame(() => {
      const evidence =
        focus.current?.querySelector<HTMLElement>(".pair-detail");
      evidence?.scrollIntoView({ block: "start" });
      evidence
        ?.querySelector<HTMLButtonElement>(".pair-back")
        ?.focus({ preventScroll: true });
    });
  }
  function backToPairs() {
    focus.current?.scrollIntoView({ block: "start" });
    focus.current
      ?.querySelector<HTMLButtonElement>(".pair-plot [aria-pressed=true]")
      ?.focus({ preventScroll: true });
  }
  function showFilter(show: boolean) {
    setFilterOpen(show);
    if (!show) {
      narrow("");
      go(0);
      filterButton.current?.focus();
    } else requestAnimationFrame(() => filterInput.current?.focus());
  }
  function update(s: string) {
    set(s);
    pick("");
    go(0);
    filter(false);
    narrow("");
    setFilterOpen(false);
    if (window.innerWidth <= 930) focus.current?.scrollIntoView();
  }
  return (
    <>
      <PhraseChooser words={choices} current={center} set={update} />
      <div className="lab-layout" ref={focus}>
        <section className="surface lab-plot">
          <div className="row">
            <h2>{label(center)}</h2>
            <div className="plot-actions">
              <button
                className="control"
                disabled={!different.length}
                aria-pressed={only}
                onClick={() => {
                  filter(!only);
                  narrow("");
                  go(0);
                  pick("");
                }}
              >
                Only in passages
              </button>
              <button
                className="icon"
                ref={filterButton}
                aria-label="Find a linked phrase"
                title="Find a linked phrase"
                aria-expanded={filterOpen}
                aria-controls="phrase-filter"
                onClick={() => showFilter(!filterOpen)}
              >
                {filterOpen ? <X size={16} /> : <Search size={16} />}
              </button>
            </div>
          </div>
          <p>
            Counts show how often each phrase appears with “{label(center)}”.
          </p>
          <div id="phrase-filter" hidden={!filterOpen}>
            <div className="neighbor-field">
              <Search size={15} />
              <input
                ref={filterInput}
                onKeyDown={(e) => {
                  if (e.key === "Escape") showFilter(false);
                }}
                aria-label="Filter linked phrases"
                value={neighbor}
                placeholder="Filter linked phrases…"
                onChange={(e) => {
                  narrow(e.target.value);
                  go(0);
                  pick("");
                }}
              />
              {neighbor && (
                <button
                  className="icon"
                  aria-label="Clear phrase filter"
                  onClick={() => {
                    narrow("");
                    go(0);
                    filterInput.current?.focus();
                  }}
                >
                  <X size={15} />
                </button>
              )}
            </div>
          </div>
          <div className="scale-labels">
            {sizes.map((k) => (
              <div key={k}>
                <b>{scaleNames[k]}</b>
                <span>
                  {count(appearances[k].length)} with “{label(center)}”
                </span>
              </div>
            ))}
          </div>
          {chosen ? (
            <Pairs rows={rows} chosen={chosen.name} pick={choosePair} />
          ) : (
            <p className="no-pairs" role="status">
              No matching phrases here. Try a shorter word or clear the filter.
            </p>
          )}
          <div className="row plot-footer">
            <span>
              {count(shown.length)} linked{" "}
              {shown.length === 1 ? "phrase" : "phrases"}
            </span>
            <div className="pagination">
              <button
                className="icon"
                aria-label="Previous phrases"
                disabled={page === 0}
                onClick={() => go(page - 1)}
              >
                <ChevronLeft size={16} />
              </button>
              <span>
                {pages ? page + 1 : 0} / {pages}
              </span>
              <button
                className="icon"
                aria-label="More phrases"
                disabled={page + 1 >= pages}
                onClick={() => go(page + 1)}
              >
                <ChevronRight size={16} />
              </button>
            </div>
          </div>
        </section>
        {chosen && (
          <PairEvidence
            key={JSON.stringify([center, chosen.name])}
            pair={chosen}
            center={center}
            refocus={update}
            back={backToPairs}
          />
        )}
      </div>
      <details className="lab-fold">
        <summary>
          How FastGraphRAG built these indexes <ChevronDown size={16} />
        </summary>
        <section className="lab-notes surface">
          <div>
            <h2>One call or a whole passage?</h2>
            <p>
              Microsoft GraphRAG {lab.version} used spaCy to extract phrases
              from the same radio traffic twice, without timestamps or speaker
              labels. Each pair counts once per call or grouped passage.
            </p>
            <p>
              Grouping changes what the parser recognizes and which words appear
              together. We rank pairs by their combined counts. The Explorer
              uses a separate, reviewed graph.
            </p>
            <div className="event-actions">
              {github && (
                <a
                  className="text-button"
                  target="_blank"
                  rel="noreferrer"
                  href={github + "/blob/main/atlas/lab.py"}
                >
                  View extraction code <ArrowUpRight size={14} />
                </a>
              )}
              <a className="text-button" href="/phrases.json" download>
                <ArrowDownToLine size={14} />
                Download both indexes
              </a>
            </div>
          </div>
          <table>
            <thead>
              <tr>
                <th>Index</th>
                <th>Single calls</th>
                <th>Passages</th>
              </tr>
            </thead>
            <tbody>
              {(["records", "phrases", "pairs"] as const).map((field, i) => (
                <tr key={field}>
                  <th>{["Units", "Phrases", "Pairs"][i]}</th>
                  {sizes.map((k) => (
                    <td key={k}>
                      {count(
                        field === "phrases"
                          ? lab[k].phrases.length
                          : lab[k][field],
                      )}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      </details>
    </>
  );
}

export function IndexLab() {
  const [tab, select] = useState<"phrases" | "audit" | "replay">("phrases");
  const [lab, load] = useState<Experiment | null>(null);
  const [error, fail] = useState(false);
  useEffect(() => {
    fetchJSON<Experiment>("/phrases.json")
      .then(load)
      .catch(() => fail(true));
  }, []);
  return (
    <main className="page-scroll">
      <div className="page-content index-lab">
        <div className="page-title row lab-caption">
          <h1>Index lab</h1>
          <div className="tab-buttons" role="group" aria-label="Experiment">
            <button
              aria-pressed={tab === "phrases"}
              onClick={() => select("phrases")}
            >
              <Radio size={15} /> Phrase pairs
            </button>
            <button
              aria-pressed={tab === "audit"}
              onClick={() => select("audit")}
            >
              <ScanEye size={15} /> Model audit
            </button>
            <button
              aria-pressed={tab === "replay"}
              onClick={() => select("replay")}
            >
              <GitCompareArrows size={15} /> Search replay
            </button>
          </div>
        </div>
        {tab === "replay" ? (
          <ModelReplay />
        ) : tab === "audit" ? (
          <ModelAudit />
        ) : lab ? (
          <ExperimentView lab={lab} />
        ) : error ? (
          <p role="status">The phrase indexes could not be loaded.</p>
        ) : (
          <MissionLoader compact label="Loading both indexes…" />
        )}
      </div>
    </main>
  );
}
