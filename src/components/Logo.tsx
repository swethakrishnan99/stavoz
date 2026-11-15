// Stavoz logo mark: three stacked boxes with a coral tick badge (120x120 viewBox)
const BOXES: [number, number][] = [
  [10, 43.2], // bottom left
  [38, 43.2], // bottom right
  [24, 19.2], // top
];

/** `boxFill` should match the background, so the badge's ring separates it from the boxes */
export default function LogoMark({ className = "w-11 h-11", boxFill = "#0F1E3D", boxStroke = "#FFFFFF" }) {
  return (
    <svg viewBox="0 0 120 120" className={className} role="img" aria-label="Stavoz logo">
      {BOXES.map(([x, y]) => (
        <g key={`${x},${y}`} transform={`translate(${x} ${y}) scale(0.6)`} fill={boxFill} stroke={boxStroke} strokeWidth="7" strokeLinecap="round" strokeLinejoin="round">
          <path d="M38 30 L60 19 L82 30 L60 41 Z" />
          <path d="M38 30 V56 L60 67 V41 Z" />
          <path d="M82 30 V56 L60 67 V41 Z" />
        </g>
      ))}
      <circle cx="92" cy="84" r="17" fill="#F2675A" stroke={boxFill} strokeWidth="5" />
      <polyline points="84,84 90,90 100,78" fill="none" stroke="#FFFFFF" strokeWidth="5.5" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

export function Wordmark({ className = "" }) {
  return (
    <span className={`text-[21px] font-bold tracking-[-0.3px] ${className}`}>
      Stav<span className="text-coral">oz</span>
    </span>
  );
}
