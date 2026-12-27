import { useMemo, useRef, useState } from "react";
import {
  ArrowUpRight,
  ChevronLeft,
  ChevronRight,
  Download,
  FileText,
  Headphones,
  Library,
  Link2,
  Radio,
  Search,
  X,
} from "lucide-react";
import {
  book,
  github,
  locationOf,
  normalized,
  sources,
  speakers,
  useMission,
  type Book,
  type Passage,
} from "./model";
import { Marked, Modal } from "./ui";

const collections = ["A", "F", "B"] as const;
const icons = { A: Radio, F: Headphones, B: FileText };
const examples = [
  ["A2197", "The call"],
  ["F850", "Keep cool"],
  ["A5934", "Gray tape"],
  ["B7367", "The result"],
];
const perPage = 12;
function excerpt(p: Passage, term: string, filter: string) {
  if (p.text) {
    if (filter && p.section !== filter) return;
    const index = normalized(p.text).indexOf(term);
    if (index === -1 && p.id.toLowerCase() !== term) return;
    const start = Math.max(0, index - 70);
    return {
      id: p.id,
      where: p.section + " · Line " + p.id.slice(1),
      value:
        (start > 0 ? "…" : "") +
        p.text.slice(start, start + 275) +
        (p.text.length > start + 275 ? "…" : ""),
    };
  }
  const row =
    (!term && !filter && p.rows?.find((r) => r[2].length > 40)) ||
    p.rows?.find(
      ([time, key, words]) =>
        (!filter || filter === key) &&
        (!term ||
          p.id.toLowerCase() === term ||
          time.includes(term) ||
          normalized(key).includes(term) ||
          normalized(speakers[key] ?? "").includes(term) ||
          normalized(words).includes(term)),
    );
  if (!row) return;
  const start = Math.max(0, normalized(row[2]).indexOf(term) - 60);
  return {
    id: p.id,
    where: (speakers[row[1]] ?? row[1]) + " · " + row[0] + " GET",
    value:
      (start > 0 ? "…" : "") +
      row[2].slice(start, start + 275) +
      (row[2].length > start + 275 ? "…" : ""),
  };
}

export function ArchivePage({ initialTerm = "" }: { initialTerm?: string }) {
  const { archive, units, graph, openSource, retryArchive } = useMission();
  const [search, change] = useState(initialTerm.slice(0, 150));
  const [kind, pick] = useState<Book | "">("");
  const [filter, narrow] = useState("");
  const [cited, only] = useState(false);
  const [page, go] = useState(0);
  const [details, show] = useState(false);
  const section = useRef<HTMLElement>(null);
  const refs = useMemo(
    () => new Set(graph.edges.flatMap((e) => e.refs)),
    [graph],
  );
  const collectionsById = useMemo(
    () =>
      Object.fromEntries(
        collections.map((key) => [
          key,
          archive.filter((p) => book(p.id) === key).length,
        ]),
      ),
    [archive],
  );
  const options = useMemo(() => {
    const values = new Set<string>();
    for (const p of archive) {
      if (kind && kind !== book(p.id)) continue;
      if (p.section && kind === "B") values.add(p.section);
      if (p.rows) for (const [, key] of p.rows) values.add(key);
    }
    return [...values].sort((a, b) =>
      (speakers[a] ?? a).localeCompare(speakers[b] ?? b),
    );
  }, [archive, kind]);
  const term = normalized(search.trim());
  const found = useMemo(() => {
    const all = [];
    for (const p of archive) {
      if ((kind && kind !== book(p.id)) || (cited && !refs.has(p.id))) continue;
      const match = excerpt(p, term, filter);
      if (match) all.push(match);
    }
    return all;
  }, [term, kind, filter, cited, archive, refs]);
  function reset() {
    change("");
    pick("");
    narrow("");
    only(false);
    go(0);
  }
  function turn(n: number) {
    go(n);
    section.current?.scrollIntoView({ block: "start" });
  }
  const pages = Math.ceil(found.length / perPage);
  const pagination = (
    <div className="pagination">
      <button
        className="icon"
        aria-label="Previous results"
        disabled={page === 0}
        onClick={() => turn(page - 1)}
      >
        <ChevronLeft size={17} />
      </button>
      <span>
        {page + 1} / {pages}
      </span>
      <button
        className="icon"
        aria-label="Next results"
        disabled={page + 1 >= pages}
        onClick={() => turn(page + 1)}
      >
        <ChevronRight size={17} />
      </button>
    </div>
  );
  return (
    <main className="page-scroll">
      <div className="page-content archive-page">
        <div className="page-title row">
          <div>
            <span className="eyebrow">
              <Library size={15} /> Apollo 13 · Evidence
            </span>
            <h1>Source archive</h1>
            <p>
              Read the calls as they happened, then check what NASA’s
              investigators found.
            </p>
          </div>
          <button className="button secondary" onClick={() => show(true)}>
            About the records <ArrowUpRight size={15} />
          </button>
        </div>
        <div className="collections" aria-label="Filter by collection">
          {collections.map((key) => {
            const Icon = icons[key];
            const source = sources[key];
            return (
              <button
                key={key}
                className={"surface collection " + key}
                aria-pressed={kind === key}
                onClick={() => {
                  pick(kind === key ? "" : key);
                  narrow("");
                  go(0);
                }}
              >
                <span className="row">
                  <Icon size={20} />
                  <small>
                    {collectionsById[key].toLocaleString("en-US")} passages
                  </small>
                </span>
                <strong>{source.name}</strong>
                <span>{source.detail}</span>
              </button>
            );
          })}
        </div>
        <section className="archive-results" ref={section}>
          <div className="archive-tools">
            <div className="archive-search">
              <Search size={18} />
              <input
                aria-label="Search passages"
                type="text"
                maxLength={150}
                placeholder="Find a phrase, mission time or passage ID…"
                value={search}
                onChange={(e) => {
                  go(0);
                  change(e.target.value);
                }}
              />
              {search && (
                <button
                  className="icon"
                  aria-label="Clear search"
                  onClick={() => {
                    go(0);
                    change("");
                  }}
                >
                  <X size={16} />
                </button>
              )}
            </div>
            <select
              aria-label={kind === "B" ? "Report section" : "Speaker"}
              value={filter}
              onChange={(e) => {
                narrow(e.target.value);
                go(0);
              }}
            >
              <option value="">
                {kind === "B" ? "All sections" : "All speakers"}
              </option>
              {options.map((key) => (
                <option key={key} value={key}>
                  {speakers[key] && speakers[key] !== key
                    ? speakers[key] + " · " + key
                    : key}
                </option>
              ))}
            </select>
            <button
              className="only-cited"
              aria-pressed={cited}
              onClick={() => {
                only(!cited);
                go(0);
              }}
            >
              <Link2 size={16} />
              Cited in graph
            </button>
          </div>
          <div className="results-meta row">
            <span role="status">
              {found.length.toLocaleString("en-US")}{" "}
              {found.length === 1 ? "passage" : "passages"}
              {(term || filter || kind || cited) && (
                <button className="text-button" onClick={reset}>
                  Clear filters
                </button>
              )}
            </span>
            {pages > 1 && pagination}
          </div>
          {found.length > 0 ? (
            <div className="surface result-table">
              {found
                .slice(page * perPage, (page + 1) * perPage)
                .map(({ id, where, value }) => (
                  <button key={id} onClick={() => openSource(id, term)}>
                    <span className={"ref-code " + book(id)}>{id}</span>
                    <span className="result-detail">
                      <span>
                        <b>{sources[book(id)].label}</b>
                        <span>
                          <Marked s={where} term={term} />
                        </span>
                        {refs.has(id) && (
                          <Link2 size={13} aria-label="Cited in graph" />
                        )}
                      </span>
                      <span>
                        <Marked s={value} term={term} />
                      </span>
                    </span>
                    <ArrowUpRight size={16} />
                  </button>
                ))}
            </div>
          ) : (
            <div className="surface no-results">
              <h2>
                {archive.length
                  ? "No matching passages"
                  : retryArchive
                    ? "Source archive unavailable"
                    : "Loading sources…"}
              </h2>
              {archive.length > 0 && (
                <>
                  <p>
                    Search for one continuous phrase, a time like 055:55:35, or
                    a code like A2197.
                  </p>
                  <button className="button secondary" onClick={reset}>
                    Show all passages
                  </button>
                </>
              )}
            </div>
          )}
          {pages > 1 && <div className="bottom-page">{pagination}</div>}
        </section>
        <section className="quick-reads">
          <h2>Four moments to read</h2>
          <div className="quick-links">
            {examples.map(([id, label]) => (
              <button
                key={id}
                onClick={() => openSource(id)}
                className="surface"
              >
                <span className={"ref-code " + book(id)}>{id}</span>
                {label}
                <small>{units[id] && locationOf(units[id])}</small>
              </button>
            ))}
          </div>
        </section>
        {details && (
          <Modal
            title="About the records"
            className="archive-notes"
            onClose={() => show(false)}
          >
            <div className="scroll-dialog">
              <p>
                Each passage has a stable ID. A and F identify the first turn or
                line of a transcript segment. B identifies the first line in the
                Review Board text. GET means ground elapsed time, counted from
                launch in hours, minutes and seconds.
              </p>
              {collections.map((key) => (
                <div key={key}>
                  <h4>
                    <span className={"ref-code " + key}>{key}</span>
                    {sources[key].name}
                  </h4>
                  <p>
                    {sources[key].detail}{" "}
                    {key === "F"
                      ? "This partial, independently transcribed record covers roughly 055:47 to 062:07."
                      : ""}
                  </p>
                  <a target="_blank" rel="noreferrer" href={sources[key].url}>
                    {sources[key].publisher} <ArrowUpRight size={14} />
                  </a>
                </div>
              ))}
              <p>
                Transcripts contain clipped phrases, typos and uncertain speaker
                labels. Times printed in the reports can be rounded. This is an
                independent educational project.
              </p>
              <div className="event-actions">
                <a className="button secondary" href="/archive.json" download>
                  <Download size={15} />
                  Download archive
                </a>
                <a
                  target="_blank"
                  rel="noreferrer"
                  href={github + "/blob/main/data/README.md"}
                >
                  Sources and transformations <ArrowUpRight size={13} />
                </a>
              </div>
            </div>
          </Modal>
        )}
      </div>
    </main>
  );
}
