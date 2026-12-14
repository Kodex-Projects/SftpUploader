// A help tooltip: hover or focus the marker. The box is drawn on top of
// everything (outside the scrolling screen, so nothing clips it) and kept
// inside the window: below the marker, or above it when there is no room.
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";

/** Space between the marker and the box, and the box and the window edge. */
const GAP = 6;
const MARGIN = 8;

interface Rect {
  left: number;
  top: number;
  width: number;
  height: number;
}

/** Where the box goes: centred under the marker, moved sideways to stay in
 * the window, above the marker when it does not fit below. */
export function place(marker: Rect, box: { width: number; height: number }, view: { width: number; height: number }) {
  const centred = marker.left + marker.width / 2 - box.width / 2;
  const left = Math.max(MARGIN, Math.min(centred, view.width - box.width - MARGIN));
  const below = marker.top + marker.height + GAP;
  const above = marker.top - GAP - box.height;
  let top = below;
  if (below + box.height > view.height - MARGIN) {
    // Above when it fits there; else wherever shows the most of it.
    top = above >= MARGIN ? above : Math.max(MARGIN, view.height - box.height - MARGIN);
  }
  return { left, top };
}

export function Tip({ text }: { text: string }) {
  const marker = useRef<HTMLSpanElement>(null);
  const box = useRef<HTMLSpanElement>(null);
  const [open, setOpen] = useState(false);
  const [pos, setPos] = useState<{ left: number; top: number } | null>(null);
  const show = useCallback(() => setOpen(true), []);
  const hide = useCallback(() => {
    setOpen(false);
    setPos(null);
  }, []);

  useLayoutEffect(() => {
    if (!open || !marker.current || !box.current) return;
    const m = marker.current.getBoundingClientRect();
    const b = box.current.getBoundingClientRect();
    const root = document.documentElement;
    setPos(place(m, b, { width: root.clientWidth, height: root.clientHeight }));
  }, [open, text]);

  // The box does not follow the marker: close it when the page moves.
  useEffect(() => {
    if (!open) return;
    window.addEventListener("scroll", hide, true);
    window.addEventListener("resize", hide);
    return () => {
      window.removeEventListener("scroll", hide, true);
      window.removeEventListener("resize", hide);
    };
  }, [open, hide]);

  return (
    <span
      ref={marker}
      className="tip"
      tabIndex={0}
      aria-label={text}
      role="note"
      onMouseEnter={show}
      onMouseLeave={hide}
      onFocus={show}
      onBlur={hide}
      onKeyDown={(e) => e.key === "Escape" && hide()}
    >
      ⓘ
      {open &&
        createPortal(
          <span
            ref={box}
            className="tipbox"
            aria-hidden="true"
            style={pos ? { left: pos.left, top: pos.top } : { left: 0, top: 0, visibility: "hidden" }}
          >
            {text}
          </span>,
          document.body,
        )}
    </span>
  );
}
