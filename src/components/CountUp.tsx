import { useEffect, useState } from "react";

/** Animates the number inside a value (51, "$3,685.20") up from zero once, keeping its format. Still where motion is reduced. */
export default function CountUp({ value, ms = 1100 }: { value: string | number; ms?: number }) {
  const text = String(value);
  const match = text.match(/\d[\d,]*(\.\d+)?/);
  const animate = !!match && typeof window !== "undefined" && !!window.matchMedia && !window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  const [progress, setProgress] = useState(animate ? 0 : 1);

  useEffect(() => {
    if (!animate) return;
    const start = performance.now() + 250;
    let raf = 0;
    const tick = (now: number) => {
      const p = Math.max(0, Math.min(1, (now - start) / ms));
      setProgress(p);
      if (p < 1) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [animate, ms]);

  if (!match || progress >= 1) return <>{text}</>;
  const target = Number(match[0].replace(/,/g, ""));
  const decimals = match[1] ? match[1].length - 1 : 0;
  const shown = (target * (1 - Math.pow(1 - progress, 3))).toLocaleString("en-US", { minimumFractionDigits: decimals, maximumFractionDigits: decimals });
  return (
    <>
      <span aria-hidden="true">{text.slice(0, match.index) + shown + text.slice(match.index! + match[0].length)}</span>
      <span className="sr-only">{text}</span>
    </>
  );
}
