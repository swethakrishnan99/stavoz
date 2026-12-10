// Scanner sounds, made on the spot with Web Audio (no files, works offline). Like a shop scanner:
// found → one short high beep; not found → two low beeps; saved → a soft click.

export type ScanSound = "found" | "missing" | "saved";

const KEY = "stavoz.scanSound";
let ctx: AudioContext | null = null;

export function soundOn(): boolean {
  try {
    return localStorage.getItem(KEY) !== "off";
  } catch {
    return true;
  }
}

export function setSoundOn(on: boolean) {
  try {
    localStorage.setItem(KEY, on ? "on" : "off");
  } catch {
    // private browsing: it still changes for now
  }
}

/** Phones only let a page make sound after a tap: call this from a tap so later beeps play */
export function wakeSound() {
  try {
    const Ctor = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Ctor) return;
    ctx ??= new Ctor();
    if (ctx.state === "suspended") void ctx.resume();
  } catch {
    ctx = null;
  }
}

function tone(at: number, freq: number, length: number, volume: number) {
  if (!ctx) return;
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.type = "square";
  osc.frequency.value = freq;
  gain.gain.setValueAtTime(0.0001, at);
  gain.gain.exponentialRampToValueAtTime(volume, at + 0.005);
  gain.gain.exponentialRampToValueAtTime(0.0001, at + length);
  osc.connect(gain).connect(ctx.destination);
  osc.start(at);
  osc.stop(at + length + 0.02);
}

export function playScanSound(kind: ScanSound) {
  if (!soundOn()) return;
  wakeSound();
  if (!ctx) return;
  const now = ctx.currentTime;
  if (kind === "found") tone(now, 2400, 0.09, 0.12);
  else if (kind === "missing") {
    tone(now, 380, 0.12, 0.14);
    tone(now + 0.17, 380, 0.12, 0.14);
  } else tone(now, 1200, 0.03, 0.06);
}
