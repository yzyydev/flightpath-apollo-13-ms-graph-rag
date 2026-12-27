import type { Category } from "./model";

// Shared geometry keeps the map, legend, results and inspectors consistent.
// The origin is at the center so the map can reuse the paths at any zoom.
const outlines: Record<Category, string> = {
  people: "M0-10a10 10 0 1 1 0 20 10 10 0 1 1 0-20Z",
  craft: "M-7-9H7Q9-9 9-7V7Q9 9 7 9H-7Q-9 9-9 7V-7Q-9-9-7-9Z",
  system: "M0-10 9-5V5L0 10-9 5V-5Z",
  event: "M0-11 11 0 0 11-11 0Z",
  place: "M0-11 10 8H-10Z",
};

export function EntityShape({
  type,
  r,
  large = false,
}: {
  type: Category;
  r: number;
  large?: boolean;
}) {
  const hollow = type === "system";
  return (
    <path
      d={outlines[type]}
      transform={"scale(" + r / 10 + ")"}
      fill={large || hollow ? "var(--entity-fill, #171717)" : "currentColor"}
      stroke="currentColor"
      strokeWidth={large ? 14 / r : hollow ? 2.6 : 1}
      strokeLinejoin="round"
    />
  );
}

export function EntityMark({ type }: { type: Category }) {
  return (
    <svg
      className="entity-mark"
      width="13"
      height="13"
      viewBox="-12 -12 24 24"
      aria-hidden="true"
    >
      <EntityShape type={type} r={10} />
    </svg>
  );
}

/** Keep the three symbols from the introduction familiar during the search. */
export function RepairMark({
  id,
  size = 1,
}: {
  id: "tape" | "mailbox" | "co2";
  size?: number;
}) {
  return (
    <g
      transform={"scale(" + size + ")"}
      fill="none"
      stroke="currentColor"
      strokeWidth={1.8}
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      {id === "tape" ? (
        <>
          <ellipse rx={16} ry={9} cy={-5} />
          <ellipse rx={7} ry={3.5} cy={-5} />
          <path d="M-16-5V6c0 12 32 12 32 0V-5M4 4l14 7v-9l-5-2" />
        </>
      ) : id === "mailbox" ? (
        <path d="M0-18-16-9V9L0 18 16 9V-9ZM-16-9 0 0 16-9M0 0V18M-8-13.5 8-4.5v8" />
      ) : (
        <>
          <circle r="8" />
          <circle cx={-17} r={6} />
          <circle cx={17} r={6} />
          <path d="M-11 0h3m16 0h3" />
        </>
      )}
    </g>
  );
}
