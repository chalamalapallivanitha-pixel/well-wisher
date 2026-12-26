let audioCtx: AudioContext | null = null;
let alarmLoopTimer: number | null = null;

function getAudioContext(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!AudioCtx) return null;
  if (!audioCtx) {
    audioCtx = new AudioCtx();
  }
  if (audioCtx.state === 'suspended') {
    audioCtx.resume().catch(() => {});
  }
  return audioCtx;
}

/** Play a single crisp two-tone emergency alert chime (no external audio files needed). */
export function playAlarmPulse(): void {
  const ctx = getAudioContext();
  if (!ctx) return;

  const now = ctx.currentTime;
  const tones: Array<{ freq: number; start: number; duration: number }> = [
    { freq: 880, start: 0, duration: 0.16 },
    { freq: 660, start: 0.19, duration: 0.16 },
    { freq: 880, start: 0.38, duration: 0.22 },
  ];

  for (const t of tones) {
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(t.freq, now + t.start);

    gain.gain.setValueAtTime(0.0001, now + t.start);
    gain.gain.exponentialRampToValueAtTime(0.22, now + t.start + 0.02);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + t.start + t.duration);

    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now + t.start);
    osc.stop(now + t.start + t.duration + 0.02);
  }
}

/** Unlock browser audio context on user interaction. */
export function unlockAlarmAudio(): void {
  getAudioContext();
}

/** Start repeating emergency alert sound up to maxPulses times (default 6 pulses). */
export function startAlarmSound(maxPulses = 6, onFinished?: () => void): void {
  stopAlarmSound();
  playAlarmPulse();

  let played = 1;
  alarmLoopTimer = window.setInterval(() => {
    if (played >= maxPulses) {
      stopAlarmSound();
      if (onFinished) onFinished();
      return;
    }
    played += 1;
    playAlarmPulse();
  }, 1600);
}

/** Immediately stop any repeating emergency alert sound. */
export function stopAlarmSound(): void {
  if (alarmLoopTimer !== null) {
    window.clearInterval(alarmLoopTimer);
    alarmLoopTimer = null;
  }
}
