import { MissionLoader } from "../Motion";
import { useMemo, useRef, useState } from "react";
import {
  ArrowRight,
  ArrowUpRight,
  ChevronLeft,
  ChevronRight,
  Download,
  SlidersHorizontal,
  Link2,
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
} from "../model";
import { Marked, Modal } from "../ui";

const collections = ["A", "F", "B"] as const;
const examples = [
  ["A2197", "The first warning"],
  ["F850", "“Let’s everybody keep cool”"],
  ["A5934", "Houston asks for gray tape"],
  ["B7367", "Did the filter work?"],
];
const perPage = 8;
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
  const [filters, setFilters] = useState(false);
  const [browse, setBrowse] = useState(false);
  const filtersButton = useRef<HTMLButtonElement>(null);
  const searchField = useRef<HTMLInputElement>(null);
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
  const filterCount = [filter, kind, cited].filter(Boolean).length;
  const filtered = Boolean(term || filterCount);
  const suggested = !browse && !filtered && archive.length > 0;
  const found = useMemo(() => {
    if (suggested) return [];
    const all = [];
    for (const p of archive) {
      if ((kind && kind !== book(p.id)) || (cited && !refs.has(p.id))) continue;
      const match = excerpt(p, term, filter);
      if (match) all.push(match);
    }
    return all;
  }, [suggested, term, kind, filter, cited, archive, refs]);
  function reset() {
    setBrowse(true);
    filtersButton.current?.focus();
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
          <h1>Source archive</h1>
          <button className="text-button" onClick={() => show(true)}>
            About the records <ArrowUpRight size={15} />
          </button>
        </div>
        <section className="archive-results" ref={section}>
          <div className="archive-tools">
            <div className="archive-search">
              <Search size={18} />
              <input
                aria-label="Search passages"
                ref={searchField}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && !e.nativeEvent.isComposing)
                    setBrowse(true);
                }}
                type="text"
                maxLength={150}
                placeholder="Phrase, time or ID"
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
                    searchField.current?.focus();
                  }}
                >
                  <X size={16} />
                </button>
              )}
            </div>
            <button
              type="button"
              ref={filtersButton}
              className="button secondary filter-toggle"
              aria-expanded={filters}
              aria-controls="archive-filters"
              onClick={() => setFilters(!filters)}
            >
              <SlidersHorizontal size={16} /> Filters
              {filterCount > 0 && " (" + filterCount + ")"}
            </button>
          </div>
          <div id="archive-filters" hidden={!filters}>
            <div className="archive-tools">
              <div
                className="tab-buttons collections"
                role="group"
                aria-label="Filter by collection"
              >
                {(["", ...collections] as const).map((key) => (
                  <button
                    key={key}
                    className={"collection " + key}
                    aria-pressed={kind === key}
                    onClick={() => {
                      pick(key);
                      narrow("");
                      go(0);
                    }}
                  >
                    {key ? sources[key].label : "All"}
                  </button>
                ))}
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
          </div>
          {suggested ? (
            <section className="quick-reads">
              <h2 className="eyebrow">Selected moments</h2>
              <div className="quick-links">
                {examples.map(([id, label]) => (
                  <button key={id} onClick={() => openSource(id)}>
                    <span className={"ref-code " + book(id)}>{id}</span>
                    <span>{label}</span>
                    <small>{units[id] && locationOf(units[id])}</small>
                    <ArrowUpRight size={16} />
                  </button>
                ))}
              </div>
              <span role="status">
                <button
                  className="text-button"
                  onClick={() => {
                    setBrowse(true);
                    filtersButton.current?.focus();
                  }}
                >
                  Browse all {archive.length.toLocaleString("en-US")} passages{" "}
                  <ArrowRight size={16} />
                </button>
              </span>
            </section>
          ) : (
            <>
              {archive.length > 0 && (
                <div className="results-meta row">
                  <span role="status">
                    {found.length.toLocaleString("en-US")}{" "}
                    {found.length === 1 ? "passage" : "passages"}
                    {filtered ? (
                      <button className="text-button" onClick={reset}>
                        Clear filters
                      </button>
                    ) : (
                      archive.length > 0 && (
                        <button
                          className="text-button"
                          onClick={() => {
                            setBrowse(false);
                            go(0);
                            filtersButton.current?.focus();
                          }}
                        >
                          Selected moments
                        </button>
                      )
                    )}
                  </span>
                  {pages > 1 && pagination}
                </div>
              )}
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
                    {archive.length ? (
                      "No matching passages"
                    ) : retryArchive ? (
                      "Source archive unavailable"
                    ) : (
                      <MissionLoader label="Loading sources…" />
                    )}
                  </h2>
                  {archive.length > 0 && (
                    <>
                      <p>
                        Search for one continuous phrase, a time like 055:55:35,
                        or a code like A2197.
                      </p>
                      <button className="button secondary" onClick={reset}>
                        Show all passages
                      </button>
                    </>
                  )}
                </div>
              )}
              {pages > 1 && <div className="bottom-page">{pagination}</div>}
            </>
          )}
        </section>
        {details && (
          <Modal
            title="About the records"
            className="archive-notes"
            onClose={() => show(false)}
          >
            <div className="scroll-dialog">
              <p>
                Passage IDs start with the record letter and its first line or
                turn. GET counts hours, minutes and seconds from launch.
              </p>
              {collections.map((key) => (
                <div key={key}>
                  <h4>
                    <span className={"ref-code " + key}>{key}</span>
                    {sources[key].name}{" "}
                    <small>
                      {collectionsById[key].toLocaleString("en-US")} passages
                    </small>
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
                {github && (
                  <a
                    target="_blank"
                    rel="noreferrer"
                    href={github + "/blob/main/data/README.md"}
                  >
                    Sources and transformations <ArrowUpRight size={13} />
                  </a>
                )}
              </div>
            </div>
          </Modal>
        )}
      </div>
    </main>
  );
}
