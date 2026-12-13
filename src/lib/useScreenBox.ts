import { useEffect, useState } from "react";

interface Box {
  height: number;
  top: number;
}

/** The visible part of the screen: its height, and how far down the page it starts */
function read(): Box {
  const v = typeof window !== "undefined" ? window.visualViewport : null;
  if (!v) return { height: typeof window !== "undefined" ? window.innerHeight : 0, top: 0 };
  // Always follow where the visible part is. Following it only while the keyboard looked open went wrong on
  // iPhone: with the keyboard open the page can shrink too (so it didn't look open) and the chat was left above
  // the screen, all blank; after the keyboard closed, iPhone sometimes leaves the view moved down a little, and
  // the chat's top bar was cut off under the clock.
  // Zoomed in or out (a pinch): the visible part is no longer the screen, so fill the screen as normal
  if (Math.abs(v.scale - 1) > 0.01) return { height: window.innerHeight, top: 0 };
  return { height: Math.round(v.height), top: Math.max(0, Math.round(v.offsetTop)) };
}

/**
 * The part of the screen you can actually see. On phones, the keyboard covers the bottom of the page without
 * making it shorter; a full-screen chat uses this as its size and position, so the top bar and the message box
 * stay in view and only the messages scroll.
 *
 * It follows the phone and never fights it: moving the page back while iPhone is moving it made the chat jump
 * between two places (it looked doubled and blinking). Changes are applied once per frame, and only when
 * they're more than a pixel. The one time it moves the page back is after the keyboard has fully closed,
 * when nothing else is moving it.
 */
export function useScreenBox() {
  const [box, setBox] = useState<Box>(read);
  useEffect(() => {
    const v = window.visualViewport;
    let frame = 0;
    let settle: ReturnType<typeof setTimeout> | undefined;
    const update = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        const next = read();
        setBox((prev) => (Math.abs(prev.height - next.height) < 2 && Math.abs(prev.top - next.top) < 2 ? prev : next));
      });
    };
    // Keyboard closed (nothing is being typed in): once iPhone has finished, put the page back at the top
    const typingIn = () => {
      const el = document.activeElement;
      return !!el && (el.tagName === "INPUT" || el.tagName === "TEXTAREA" || (el as HTMLElement).isContentEditable);
    };
    const closed = () => {
      clearTimeout(settle);
      settle = setTimeout(() => {
        if (typingIn()) return;
        if (window.scrollY !== 0 || (v && v.offsetTop > 0)) window.scrollTo(0, 0);
        update();
      }, 350);
    };
    v?.addEventListener("resize", update);
    v?.addEventListener("scroll", update);
    window.addEventListener("resize", update);
    document.addEventListener("focusout", closed);
    return () => {
      cancelAnimationFrame(frame);
      clearTimeout(settle);
      v?.removeEventListener("resize", update);
      v?.removeEventListener("scroll", update);
      window.removeEventListener("resize", update);
      document.removeEventListener("focusout", closed);
    };
  }, []);
  return box;
}
