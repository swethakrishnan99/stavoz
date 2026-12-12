import { useEffect, useState } from "react";

/**
 * The part of the screen you can actually see: on phones, the keyboard covers the bottom of the page without
 * making it shorter. A full-screen chat uses this as its size, so the top bar and the message box stay put
 * and only the messages scroll, whether the keyboard is open or not.
 */
export function useScreenBox() {
  const read = () => {
    const v = typeof window !== "undefined" ? window.visualViewport : null;
    return v ? { height: Math.round(v.height), top: Math.round(v.offsetTop) } : { height: typeof window !== "undefined" ? window.innerHeight : 0, top: 0 };
  };
  const [box, setBox] = useState(read);
  useEffect(() => {
    const v = window.visualViewport;
    const update = () => {
      setBox(read());
      // The page itself never scrolls: iPhone sometimes scrolls it to show the box you typed in
      if (window.scrollY !== 0) window.scrollTo(0, 0);
    };
    v?.addEventListener("resize", update);
    v?.addEventListener("scroll", update);
    window.addEventListener("resize", update);
    return () => {
      v?.removeEventListener("resize", update);
      v?.removeEventListener("scroll", update);
      window.removeEventListener("resize", update);
    };
  }, []);
  return box;
}
