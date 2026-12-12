import { useEffect, useState } from "react";

interface Box {
  height: number;
  top: number;
}

/** The visible part of the screen: its height, and how far down it is while the phone's keyboard is open */
function read(): Box {
  const v = typeof window !== "undefined" ? window.visualViewport : null;
  if (!v) return { height: typeof window !== "undefined" ? window.innerHeight : 0, top: 0 };
  // Only follow the keyboard: when it's closed the frame simply sits at the top, with nothing to move
  const keyboard = v.height < window.innerHeight - 80;
  return { height: Math.round(v.height), top: keyboard ? Math.max(0, Math.round(v.offsetTop)) : 0 };
}

/**
 * The part of the screen you can actually see. On phones, the keyboard covers the bottom of the page without
 * making it shorter; a full-screen chat uses this as its size, so the top bar and the message box stay in view
 * and only the messages scroll.
 *
 * It only follows the phone, never pushes back: moving the page back while iPhone is moving it made the two
 * fight, and the chat jumped between two places (it looked doubled and blinking). Changes are applied once
 * per frame, and only when they're more than a pixel.
 */
export function useScreenBox() {
  const [box, setBox] = useState<Box>(read);
  useEffect(() => {
    const v = window.visualViewport;
    let frame = 0;
    const update = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        const next = read();
        setBox((prev) => (Math.abs(prev.height - next.height) < 2 && Math.abs(prev.top - next.top) < 2 ? prev : next));
      });
    };
    v?.addEventListener("resize", update);
    v?.addEventListener("scroll", update);
    window.addEventListener("resize", update);
    return () => {
      cancelAnimationFrame(frame);
      v?.removeEventListener("resize", update);
      v?.removeEventListener("scroll", update);
      window.removeEventListener("resize", update);
    };
  }, []);
  return box;
}
