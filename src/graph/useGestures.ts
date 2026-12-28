import {
  useRef,
  type MouseEvent,
  type PointerEvent,
  type WheelEvent,
} from "react";
import { clamp, type Camera, type Point } from "./layout";
import type { useCamera } from "./useCamera";

/** Drag, pinch and wheel take over at the camera's displayed position.
 * Distinguish a tap on a landmark from the click after a drag. */
export function useGestures(
  { cam, move, stop }: ReturnType<typeof useCamera>,
  { w, h }: { w: number; h: number },
  closePopup: () => void,
  clearHover: () => void,
) {
  const drag = useRef<{ start: Point; cam: Camera; moving: boolean } | null>(
    null,
  );
  const pointers = useRef(new Map<number, Point>());
  const initialGap = useRef(0);
  function zoom(k: number, cx = w / 2, cy = h / 2) {
    const displayed = stop();
    move((last) => {
      const prev = displayed ?? last;
      const scale = clamp(prev.k * k, 0.52, 3.8);
      return {
        x: cx - ((cx - prev.x) * scale) / prev.k,
        y: cy - ((cy - prev.y) * scale) / prev.k,
        k: scale,
      };
    });
  }
  function wheel(e: WheelEvent<SVGSVGElement>) {
    const bounds = e.currentTarget.getBoundingClientRect();
    zoom(
      Math.exp(-clamp(e.deltaY, -150, 150) * 0.0025),
      e.clientX - bounds.left,
      e.clientY - bounds.top,
    );
  }
  function down(e: PointerEvent<SVGSVGElement>) {
    closePopup();
    if (e.button !== 0) return;
    const start = { x: e.clientX, y: e.clientY };
    pointers.current.set(e.pointerId, start);
    if (pointers.current.size === 2) {
      const [a, b] = [...pointers.current.values()];
      initialGap.current = Math.hypot(a.x - b.x, a.y - b.y);
    }
    const displayed = stop();
    if (displayed) move(displayed);
    drag.current = { start, cam: displayed ?? cam, moving: false };
  }
  function pan(e: PointerEvent<SVGSVGElement>) {
    const d = drag.current;
    if (!d || !pointers.current.has(e.pointerId)) return;
    const dx = e.clientX - d.start.x,
      dy = e.clientY - d.start.y;
    if (!d.moving && Math.hypot(dx, dy) < 4) return;
    if (!d.moving) {
      e.currentTarget.setPointerCapture(e.pointerId);
      d.moving = true;
      clearHover();
    }
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pointers.current.size >= 2) {
      const [a, b] = [...pointers.current.values()];
      const gap = Math.hypot(a.x - b.x, a.y - b.y);
      const bounds = e.currentTarget.getBoundingClientRect();
      zoom(
        gap / Math.max(1, initialGap.current),
        (a.x + b.x) / 2 - bounds.left,
        (a.y + b.y) / 2 - bounds.top,
      );
      initialGap.current = gap;
    } else {
      move({
        ...d.cam,
        x: clamp(d.cam.x + dx, -w * d.cam.k + w * 0.25, w * 0.75),
        y: clamp(d.cam.y + dy, -h * d.cam.k + h * 0.25, h * 0.75),
      });
    }
  }
  function up(e: PointerEvent<SVGSVGElement>) {
    pointers.current.delete(e.pointerId);
    if (e.currentTarget.hasPointerCapture(e.pointerId))
      e.currentTarget.releasePointerCapture(e.pointerId);
    if (pointers.current.size) {
      drag.current = null;
      pointers.current.clear();
    }
  }

  function leave(e: PointerEvent<SVGSVGElement>) {
    if (!e.buttons) {
      pointers.current.clear();
      clearHover();
    }
  }

  function afterDrag(e: MouseEvent<SVGSVGElement>) {
    // Keyboard and assistive activations must still open the selection.
    if (e.detail && drag.current?.moving) e.stopPropagation();
  }

  return { zoom, wheel, down, pan, up, leave, afterDrag };
}
