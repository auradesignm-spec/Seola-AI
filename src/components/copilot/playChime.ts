/**
 * Pure Web Audio API chime (C5 523.25Hz -> G5 783.99Hz over 0.15s, fade out 0.25s, gain 0.07).
 * Zero external audio asset files required.
 */
let sharedCtx: AudioContext | null = null;

export function playChime(muted: boolean): void {
  if (muted || typeof window === 'undefined') return;
  const AudioCtx =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!AudioCtx) return;

  try {
    if (!sharedCtx) {
      sharedCtx = new AudioCtx();
    }
    if (sharedCtx.state === 'suspended') {
      sharedCtx.resume().catch(() => undefined);
    }

    const now = sharedCtx.currentTime;
    const osc = sharedCtx.createOscillator();
    const gain = sharedCtx.createGain();

    osc.type = 'sine';
    osc.frequency.setValueAtTime(523.25, now); // C5
    osc.frequency.exponentialRampToValueAtTime(783.99, now + 0.15); // G5

    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(0.07, now + 0.03);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.4); // 0.15s rise + 0.25s fade

    osc.connect(gain);
    gain.connect(sharedCtx.destination);

    osc.start(now);
    osc.stop(now + 0.42);
  } catch {
    // Ignore autoplay restrictions cleanly
  }
}
