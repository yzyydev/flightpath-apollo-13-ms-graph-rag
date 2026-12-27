import { MissionLoader } from "./Motion";
import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import {
  ArrowLeft,
  ArrowUpRight,
  Check,
  ChevronLeft,
  ChevronRight,
  Copy,
  ExternalLink,
  X,
} from "lucide-react";
import {
  book,
  locationOf,
  normalized,
  sources,
  speakers,
  useMission,
  type Passage,
} from "./model";

export function Modal({
  title,
  onClose,
  children,
  className = "",
}: {
  title: string;
  onClose: () => void;
  children: ReactNode;
  className?: string;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  // Close while the element is still mounted so native focus restoration
  // works even when a source reader sits above another dialog.
  useLayoutEffect(() => {
    const el = ref.current!;
    el.showModal();
    return () => el.close();
  }, []);
  return (
    <dialog
      ref={ref}
      aria-label={title}
      className={className}
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
      onClick={(e) => {
        if (e.target === ref.current) onClose();
      }}
    >
      <div className="dialog-frame">
        <div className="row dialog-title">
          <h2>{title}</h2>
          <button className="icon" aria-label="Close dialog" onClick={onClose}>
            <X size={19} />
          </button>
        </div>
        {children}
      </div>
    </dialog>
  );
}

export function CopyButton({
  value,
  label = "Copy",
}: {
  value: string;
  label?: string;
}) {
  const [state, change] = useState<"idle" | "success" | "fail">("idle");
  async function copy() {
    try {
      await navigator.clipboard.writeText(value);
      change("success");
    } catch {
      change("fail");
    }
    setTimeout(() => change("idle"), 2300);
  }
  return (
    <button className="button secondary" onClick={copy}>
      {state === "success" ? <Check size={15} /> : <Copy size={15} />}
      {state === "success"
        ? "Copied"
        : state === "fail"
          ? "Copy unavailable"
          : label}
    </button>
  );
}

export function Back({
  children,
  close,
}: {
  children: ReactNode;
  close: () => void;
}) {
  return (
    <button className="back-button" onClick={close}>
      <ArrowLeft size={16} />
      {children}
    </button>
  );
}

export function Citation({
  uid,
  number,
  highlight = "",
}: {
  uid: string;
  number?: number;
  highlight?: string;
}) {
  const { openSource, units, activeSource, markSource } = useMission();
  const p = units[uid];
  const info = sources[book(uid)];
  return (
    <button
      className={
        "citation" + (number && activeSource === uid ? " matched" : "")
      }
      onMouseEnter={() => number && markSource(uid)}
      onMouseLeave={() => number && markSource("")}
      onFocus={() => number && markSource(uid)}
      onBlur={() => number && markSource("")}
      data-citation={number}
      aria-label={
        "Open source " + uid + (number ? " · citation " + number : "")
      }
      title={info.name + " · " + (p ? locationOf(p) : uid)}
      onClick={() => openSource(uid, highlight)}
    >
      {number ?? uid}
    </button>
  );
}
export function SourceList({
  refs,
  limit = 3,
}: {
  refs: string[];
  limit?: number;
}) {
  const [expanded, show] = useState(false);
  const { units, openSource } = useMission();
  return (
    <div className="source-list">
      {refs.slice(0, expanded ? undefined : limit).map((id) => (
        <button key={id} onClick={() => openSource(id)}>
          <span className={"ref-code " + book(id)}>{id}</span>
          <div>
            <strong>{sources[book(id)].label}</strong>
            <small>{units[id] ? locationOf(units[id]) : id}</small>
          </div>
          <ArrowUpRight size={15} />
        </button>
      ))}
      {refs.length > limit && (
        <button className="text-button" onClick={() => show(!expanded)}>
          {expanded ? "Show fewer" : "Show " + (refs.length - limit) + " more"}
        </button>
      )}
    </div>
  );
}

export function Marked({ s, term }: { s: string; term: string }) {
  if (!term) return <>{s}</>;
  const source = normalized(s),
    needle = normalized(term);
  const parts: ReactNode[] = [];
  let start = 0;
  for (
    let i = source.indexOf(needle);
    i >= 0;
    i = source.indexOf(needle, start)
  ) {
    parts.push(s.slice(start, i));
    start = i + needle.length;
    parts.push(<mark key={i}>{s.slice(i, start)}</mark>);
  }
  return (
    <>
      {parts}
      {s.slice(start)}
    </>
  );
}

export function PassageBody({
  passage,
  highlight = "",
}: {
  passage: Passage;
  highlight?: string;
}) {
  function mark(s: string) {
    return <Marked s={s} term={highlight} />;
  }
  return "text" in passage ? (
    <div className="report-text">{mark(passage.text ?? "")}</div>
  ) : (
    <div className="transcript">
      {passage.rows?.map(([t, s, line], i) => (
        <div className="turn" key={i}>
          <time>{mark(t)}</time>
          <div>
            <b className={s === "CC" || s === "FLIGHT" ? "ground-voice" : ""}>
              {mark(speakers[s] ?? s)}
            </b>
            {speakers[s] && <small> · {s}</small>}
            <p>{mark(line)}</p>
          </div>
        </div>
      ))}
    </div>
  );
}

export function SourceReader({
  uid,
  highlight,
  change,
  close,
}: {
  uid: string;
  highlight: string;
  change: (id: string) => void;
  close: () => void;
}) {
  const { archive, units, graph, select, nodes, retryArchive } = useMission();
  const i = archive.findIndex((p) => p.id === uid);
  const current = units[uid],
    source = sources[book(uid)];
  const body = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!current || !highlight) return;
    const frame = requestAnimationFrame(() => {
      const el = body.current;
      const match = el?.querySelector("mark");
      if (el && match) {
        const top =
          match.getBoundingClientRect().top - el.getBoundingClientRect().top;
        if (top + match.getBoundingClientRect().height > el.clientHeight - 24)
          el.scrollTop = Math.max(0, top - 75);
      }
    });
    return () => cancelAnimationFrame(frame);
  }, [current, highlight]);
  const links = graph.edges.filter((e) => e.refs.includes(uid));
  const href =
    book(uid) === "B"
      ? "https://github.com/abeljgeorge/Mission-Lessons-RAG/blob/6b712cd7544dcacdc9f7afdaa5b9f7ee12cfe207/data/REPORT%20OF%20APOLLO%2013%20REVIEW%20BOARD.txt#L" +
        uid.slice(1)
      : source.url + (book(uid) === "F" ? "#L" + uid.slice(1) : "");
  const prev = archive[i - 1],
    next = archive[i + 1];
  return (
    <Modal title="Source passage" onClose={close} className="reader">
      {current ? (
        <>
          <div className="scroll-dialog" ref={body} key={uid}>
            <div className="source-heading">
              <span className={"ref-code " + book(uid)}>{uid}</span>
              <span className="micro">{source.publisher}</span>
              <h3>{source.title}</h3>
              <p>
                {current.section
                  ? current.section + " · Line " + uid.slice(1)
                  : locationOf(current) + " · Ground elapsed time"}
              </p>
            </div>
            <PassageBody passage={current} highlight={highlight} />
            <div className="source-note">
              Original wording and transcription errors are preserved.{" "}
              {book(uid) === "F"
                ? "Resumed turns share their original start time."
                : ""}{" "}
              <a href={href} target="_blank" rel="noreferrer">
                View original record <ExternalLink size={12} />
              </a>
            </div>
            {!!links.length && (
              <div className="used-by">
                <h4>Connections citing this passage</h4>
                {links.map((e) => (
                  <button
                    key={e.id}
                    onClick={() => {
                      select({ kind: "edge", id: e.id });
                      close();
                    }}
                  >
                    {nodes[e.source].name} · {nodes[e.target].name}
                    <ArrowUpRight size={14} />
                  </button>
                ))}
              </div>
            )}
          </div>
          <div className="dialog-actions">
            <button
              className="button secondary"
              disabled={!prev || book(prev.id) !== book(uid)}
              onClick={() => change(prev.id)}
            >
              <ChevronLeft size={14} />
              Previous
            </button>
            <CopyButton
              label="Copy source"
              value={
                source.title +
                " · " +
                uid +
                " · " +
                locationOf(current) +
                "\n" +
                (current.text ??
                  current.rows?.map((r) => r.join(" ")).join("\n")) +
                "\n" +
                href
              }
            />
            <button
              className="button secondary"
              disabled={!next || book(next.id) !== book(uid)}
              onClick={() => change(next.id)}
            >
              Next
              <ChevronRight size={14} />
            </button>
          </div>
        </>
      ) : retryArchive || archive.length ? (
        <div className="scroll-dialog">
          <p role="alert">Couldn’t load passage {uid} from the archive.</p>
          <div className="event-actions">
            {retryArchive && (
              <button className="button primary" onClick={retryArchive}>
                Retry archive
              </button>
            )}
            <a
              className="source-link"
              href={href}
              target="_blank"
              rel="noreferrer"
            >
              View original record <ExternalLink size={14} />
            </a>
          </div>
        </div>
      ) : (
        <div className="padded">
          <MissionLoader compact label="Loading source…" />
        </div>
      )}
    </Modal>
  );
}
