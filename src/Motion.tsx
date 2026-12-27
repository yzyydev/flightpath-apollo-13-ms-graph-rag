import { flushSync } from "react-dom";

export function reduceMotion() {
  return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

/** Dissolve the outgoing page over the live destination. The update never
 * waits for the animation or a network response. Native navigation, hidden
 * tabs and reduced-motion sessions use the same synchronous route. */
export function changePage(update: () => void) {
  if (!document.startViewTransition || document.hidden || reduceMotion()) {
    update();
    return;
  }
  document.startViewTransition(() => flushSync(update));
}

/** The same small signal marks graph, search and archive requests. */
export function MissionLoader({
  label,
  compact = false,
}: {
  label: string;
  compact?: boolean;
}) {
  return (
    <span
      role="status"
      className={"mission-loader" + (compact ? " compact" : "")}
    >
      <svg viewBox="0 0 96 64" aria-hidden="true">
        <path className="signal-track" d="M12 43 48 18 84 43" />
        <path className="signal-sweep" pathLength={1} d="M12 43 48 18 84 43" />
        <circle cx="12" cy="43" r="4" />
        <circle cx="48" cy="18" r="5.5" />
        <circle cx="84" cy="43" r="4" />
      </svg>
      <span>{label}</span>
    </span>
  );
}
