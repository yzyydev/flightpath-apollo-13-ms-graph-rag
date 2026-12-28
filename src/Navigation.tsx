import { useEffect, useRef, useState, type MouseEvent } from "react";
import { ArrowUpRight, ArrowRight, Menu, X, Route, Star } from "lucide-react";
import { fetchJSON } from "./api";
import { github, type View } from "./model";
import mark from "./mark.svg?inline";

export const destinations = {
  home: "Overview",
  explorer: "Explorer",
  timeline: "Timeline",
  archive: "Sources",
  lab: "Index lab",
  guide: "How it works",
} as const;
export type Page = keyof typeof destinations;
export type Screen = Page | "intro" | "intro/2" | "intro/3";

const shortCount = new Intl.NumberFormat("en-US", {
  notation: "compact",
  maximumFractionDigits: 1,
});

// Reuse the same lookup when the header remounts after the introduction.
let starRequest: Promise<number | undefined> | undefined;

function useRepoStars() {
  const [stars, setStars] = useState<number>();
  useEffect(() => {
    starRequest ??= fetchJSON<{ stars: number | null }>("/api/stars", {
      priority: "low",
    })
      .then(({ stars }) =>
        stars !== null && Number.isSafeInteger(stars) && stars > 50
          ? stars
          : undefined,
      )
      .catch(() => undefined);
    void starRequest.then(setStars);
  }, []);
  return stars;
}

export function screenUrl(target: Screen) {
  return (
    location.pathname +
    location.search +
    (target === "home" ? "" : "#" + target)
  );
}

// Keep native link behavior for opening a section in another tab or window.
function follow(event: MouseEvent<HTMLAnchorElement>, go: () => void) {
  if (
    event.defaultPrevented ||
    event.button !== 0 ||
    event.metaKey ||
    event.ctrlKey ||
    event.altKey ||
    event.shiftKey
  )
    return;
  event.preventDefault();
  go();
}

export function Brand({ home }: { home: () => void }) {
  return (
    <a
      className="brand"
      href={screenUrl("home")}
      onClick={(event) => follow(event, home)}
      aria-label="Flightpath home"
    >
      <img src={mark} width="42" height="42" alt="" />
      <span>Flightpath</span>
    </a>
  );
}

export function Header({
  view,
  go,
  tour,
  touring,
}: {
  view: View | "home";
  go: (page: Page) => void;
  tour?: () => void;
  touring?: boolean;
}) {
  const [open, menu] = useState(false);
  const stars = useRepoStars();
  const starLabel = stars
    ? `${stars.toLocaleString("en-US")} stars`
    : undefined;
  const toggle = useRef<HTMLButtonElement>(null);
  const nav = useRef<HTMLElement>(null);
  function select(target: Page) {
    if (open && target === view) toggle.current?.focus();
    menu(false);
    go(target);
  }
  useEffect(() => {
    menu(false);
  }, [view]);
  useEffect(() => {
    if (!open) return;
    const dismiss = (e: Event) => {
      if (
        e.target instanceof Node &&
        !nav.current?.contains(e.target) &&
        !toggle.current?.contains(e.target)
      )
        menu(false);
    };
    const key = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        menu(false);
        toggle.current?.focus();
      }
    };
    const breakpoint = matchMedia("(min-width: 981px)");
    const close = () => menu(false);
    window.addEventListener("keydown", key, true);
    document.addEventListener("pointerdown", dismiss);
    document.addEventListener("focusin", dismiss);
    breakpoint.addEventListener("change", close);
    return () => {
      window.removeEventListener("keydown", key, true);
      document.removeEventListener("pointerdown", dismiss);
      document.removeEventListener("focusin", dismiss);
      breakpoint.removeEventListener("change", close);
    };
  }, [open]);
  return (
    <header className={"topbar" + (view === "home" ? " on-home" : "")}>
      <Brand home={() => select("home")} />
      <button
        className="menu-toggle icon"
        ref={toggle}
        aria-label="Menu"
        aria-expanded={open}
        aria-controls="site-navigation"
        onClick={() => menu(!open)}
      >
        {open ? <X size={21} /> : <Menu size={21} />}
      </button>
      <nav
        ref={nav}
        aria-label="Main"
        id="site-navigation"
        className={open ? "nav-open" : ""}
      >
        {(Object.keys(destinations) as Page[]).map((id) => (
          <a
            key={id}
            href={screenUrl(id)}
            onClick={(event) => follow(event, () => select(id))}
            aria-current={view === id ? "page" : undefined}
          >
            {destinations[id]}
            {id === view && <ArrowRight className="nav-indicator" size={16} />}
          </a>
        ))}
      </nav>
      <div className="header-end">
        <a
          className="repo-link"
          href={github}
          target="_blank"
          rel="noreferrer"
          aria-label="Flightpath on GitHub"
          aria-description={starLabel}
          title={starLabel}
        >
          <svg
            viewBox="0 0 16 16"
            height="19"
            width="19"
            fill="currentColor"
            aria-hidden="true"
          >
            <path d="M8 0a8 8 0 0 0-2.53 15.59c.4.07.55-.17.55-.38v-1.49c-2.23.49-2.7-1.07-2.7-1.07-.36-.93-.89-1.17-.89-1.17-.73-.5.06-.49.06-.49.8.06 1.22.83 1.22.83.71 1.22 1.87.87 2.33.66.07-.52.28-.87.51-1.07-1.78-.2-3.64-.89-3.64-3.95 0-.88.31-1.59.82-2.15-.08-.2-.35-1.02.08-2.12 0 0 .67-.21 2.2.82A7.6 7.6 0 0 1 8 3.74c.68 0 1.35.09 1.99.27 1.53-1.04 2.2-.82 2.2-.82.43 1.1.16 1.92.08 2.12.51.56.82 1.27.82 2.15 0 3.07-1.87 3.75-3.65 3.95.29.25.54.73.54 1.48v2.32c0 .21.15.46.55.38A8 8 0 0 0 8 0Z" />
          </svg>

          <span className="repo-name">GitHub</span>
          {stars ? (
            <span className="repo-stars" aria-hidden="true">
              <Star size={14} />
              {shortCount.format(stars)}
            </span>
          ) : (
            <ArrowUpRight size={14} />
          )}
        </a>
        {tour && (
          <button
            className="tour-button"
            onClick={() => {
              menu(false);
              tour();
            }}
          >
            {touring ? (
              <>
                <X size={15} /> Exit tour
              </>
            ) : (
              <>
                <Route size={15} /> Guided tour
              </>
            )}
          </button>
        )}
      </div>
    </header>
  );
}
