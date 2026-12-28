import { useState } from "react";
import {
  Aperture,
  BatteryCharging,
  Bolt,
  Box,
  CircleDot,
  Cylinder,
  Earth,
  Flame,
  GitFork,
  Headphones,
  MapPin,
  Moon,
  Network,
  Orbit,
  RadioTower,
  Rocket,
  Satellite,
  Search,
  Waves,
  Zap,
  Filter,
  UserRound,
  Users,
} from "lucide-react";
import { EntityShape, RepairMark } from "../EntityMark";
import type { Node } from "../model";
import { positions } from "./layout";
import { portraits } from "../portraits";

const symbols: Record<string, typeof Network> = {
  ground: RadioTower,
  apollo: Rocket,
  aquarius: Satellite,
  odyssey: Orbit,
  saturn: Rocket,
  service: Box,
  tank2: Cylinder,
  cells: Bolt,
  accident: Zap,
  moon: Moon,
  earth: Earth,
  landing: Waves,
  batteries: BatteryCharging,
  stir: Aperture,
  board: Search,
  return: GitFork,
  kennedy: MapPin,
  capcom: Headphones,
  launch: Flame,
  filter: Filter,
  mattingly: UserRound,
  duke: UserRound,
  engineers: Users,
};
// The SVG bounds match the hit area. Keep a symbol in the circle until
// the photo is ready, including when images are blocked or offline.
function Portrait({ id, r }: { id: string; r: number }) {
  const [ready, loaded] = useState(false);
  const Fallback = id === "apollo" ? Rocket : UserRound;
  return (
    <g>
      <clipPath id={"crop-" + id}>
        <circle r={r} />
      </clipPath>
      {!ready && (
        <Fallback x={-r * 0.52} y={-r * 0.52} size={r * 1.04} color="#fff" />
      )}
      <image
        className="portrait"
        href={portraits[id]}
        x={-r}
        y={-r}
        width={2 * r}
        height={2 * r}
        clipPath={"url(#crop-" + id + ")"}
        opacity={ready ? 1 : 0}
        onLoad={() => loaded(true)}
      />
    </g>
  );
}

export function DotIcon({
  node,
  r,
  large = positions[node.id][2] >= 15,
}: {
  node: Node;
  r: number;
  large?: boolean;
}) {
  const Icon = symbols[node.id] ?? CircleDot;
  const portrait = portraits[node.id];
  const badge = node.id === "apollo";
  const iconSize =
    r * (node.type === "place" ? 0.85 : node.type === "event" ? 0.94 : 1.07);
  return (
    <>
      {badge ? (
        <circle r={r} fill="#090909" stroke="white" strokeWidth={1.5} />
      ) : (
        <EntityShape type={node.type} r={r} large={large} />
      )}
      {portrait ? (
        <Portrait id={node.id} r={r - 1.4} />
      ) : large &&
        (node.id === "mailbox" || node.id === "tape" || node.id === "co2") ? (
        <RepairMark id={node.id} size={r / 38} />
      ) : large ? (
        <Icon
          x={-iconSize / 2}
          y={-iconSize / 2 + (node.type === "place" ? r * 0.18 : 0)}
          size={iconSize}
          color="#fff"
          strokeWidth={1.85}
          fill={node.id === "moon" ? "currentColor" : "none"}
        />
      ) : null}
      {badge && (
        <>
          <circle
            r={r + 7}
            fill="none"
            stroke="white"
            strokeOpacity=".47"
            strokeWidth="1.1"
          />
          <circle
            r={r + 13}
            fill="none"
            stroke="white"
            strokeOpacity=".24"
            strokeDasharray="2 5"
          />
        </>
      )}
    </>
  );
}
