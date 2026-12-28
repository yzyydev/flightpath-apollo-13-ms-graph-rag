import { useEffect, useRef, useState } from "react";
import { reduceMotion } from "../Motion";
import { home, type Camera } from "./layout";

function transform({ x, y, k }: Camera) {
  return "translate(" + x + "px," + y + "px) scale(" + k + ")";
}

/** Compute the layout once at the destination. Only the parent SVG group
 * moves between frames. Touch, mouse and wheel can take over mid-flight. */
export function useCamera() {
  const layer = useRef<SVGGElement>(null);
  const flight = useRef<Animation | null>(null);
  const [cam, move] = useState(home);

  function stop() {
    const running = flight.current;
    if (!running) return;
    const displayed = layer.current?.getCTM();
    flight.current = null;
    running.cancel();
    if (displayed) return { x: displayed.e, y: displayed.f, k: displayed.a };
  }
  function reframe(to: Camera) {
    const from = stop() ?? cam;
    const element = layer.current;
    if (
      element?.animate &&
      !reduceMotion() &&
      (Math.abs(to.x - from.x) > 1 ||
        Math.abs(to.y - from.y) > 1 ||
        Math.abs(to.k - from.k) > 0.01)
    ) {
      const animation = element.animate(
        [{ transform: transform(from) }, { transform: transform(to) }],
        { duration: 540, easing: "cubic-bezier(.22,.72,.16,1)" },
      );
      flight.current = animation;
      animation.onfinish = () => {
        if (flight.current === animation) flight.current = null;
      };
    }
    move(to);
  }
  useEffect(() => {
    const preference = matchMedia("(prefers-reduced-motion: reduce)");
    const cancel = () => {
      flight.current?.cancel();
      flight.current = null;
    };
    preference.addEventListener("change", cancel);
    return () => {
      cancel();
      preference.removeEventListener("change", cancel);
    };
  }, []);
  return { cam, layer, move, reframe, stop };
}
