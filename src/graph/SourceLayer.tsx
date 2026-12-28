import { useMission } from "../model";
import type { Point, sourcePoints } from "./layout";

type PlottedSource = {
  s: ReturnType<typeof sourcePoints>[number];
  p: Point;
  lit: boolean;
  color: string;
  number: number;
  opacity: number;
};

type Props = {
  plottedSources: PlottedSource[];
  numbered?: boolean;
  unit: number;
  zoom: number;
  small: boolean;
  badgeRadius: number;
};

// Ordinary dots go behind nodes. Numbered citations keep their hit
// targets above the transparent area around each node icon.
export function SourceLayer({
  plottedSources,
  numbered = false,
  unit,
  zoom,
  small,
  badgeRadius,
}: Props) {
  const { openSource, activeSource, markSource } = useMission();
  return (
    <g className="source-layer">
      {plottedSources.map(({ s, p, lit, color, number, opacity }) => {
        if (Boolean(number) !== numbered) return null;
        const read = () => openSource(s.id);
        if (!number) {
          // A transparent stroke gives each small dot its full hit area
          // without a second circle and wrapper for every passage.
          const r =
            (lit ? (small ? 4.5 : 6) : s.r * unit) / Math.pow(zoom, 0.53) +
            (lit ? 0.65 : 0);
          return (
            <circle
              key={s.id}
              data-source={s.id}
              className="source-dot"
              cx={p.x}
              cy={p.y}
              r={r}
              opacity={opacity}
              fill={color}
              stroke="transparent"
              strokeWidth={2 * Math.max(0, Math.max(7, s.r * unit + 4) - r)}
              onClick={read}
            >
              <title>Read passage {s.id}</title>
            </circle>
          );
        }
        const highlighted = activeSource === s.id;
        return (
          <g
            key={s.id}
            data-source={s.id}
            data-citation={number}
            opacity={opacity}
            className={"source-dot" + (highlighted ? " matched" : "")}
            onMouseEnter={() => markSource(s.id)}
            onMouseLeave={() => markSource("")}
            onClick={read}
          >
            <title>
              Citation {number} · Read passage {s.id}
            </title>
            <circle cx={p.x} cy={p.y} r={12 / zoom} fill="transparent" />
            <circle
              cx={p.x}
              cy={p.y}
              r={badgeRadius / zoom}
              fill="#fff"
              stroke="#151515"
              strokeWidth={1.15 / zoom}
            />
            <text
              x={p.x}
              y={p.y + (small ? 3.25 : 4) / zoom}
              fill="#0b0b0b"
              textAnchor="middle"
              fontSize={(small ? 9 : 11) / zoom}
              fontWeight={650}
              pointerEvents="none"
            >
              {number}
            </text>
          </g>
        );
      })}
    </g>
  );
}
