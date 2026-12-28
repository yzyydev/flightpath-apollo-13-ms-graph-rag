import { memo } from "react";
import { stars } from "./graph/layout";

// Keep hundreds of decorative points outside the interactive SVG tree.
// Percentages spread them across the frame while radii stay in CSS pixels.
export const Starfield = memo(function Starfield({
  count = stars.length,
  story = false,
}: {
  count?: number;
  story?: boolean;
}) {
  const circles = stars
    .slice(0, count)
    .map(
      ({ x, y, r, opacity }) =>
        `<circle cx="${x}%" cy="${y}%" r="${r}" opacity="${opacity}"/>`,
    )
    .join("");
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="100%" height="100%" fill="${story ? "white" : "#ddd"}">${circles}</svg>`;
  return (
    <img
      className={story ? "story-stars" : "stars"}
      draggable={false}
      alt=""
      src={"data:image/svg+xml," + encodeURIComponent(svg)}
    />
  );
});
