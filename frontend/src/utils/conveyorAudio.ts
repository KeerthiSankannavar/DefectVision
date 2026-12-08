/**
 * Web Audio API high-output 3-pulse industrial alarm synthesizer for DefectVision.
 * Routes dual sawtooth/triangle siren oscillators through a DynamicsCompressorNode
 * so defect warnings are loud and clear even on silent conveyor videos.
 */

let sharedAudioCtx: AudioContext | null = null;

function getAudioContextConstructor(): typeof AudioContext | null {
  if (typeof window === 'undefined') return null;
  const w = window as unknown as {
    AudioContext?: typeof AudioContext;
    webkitAudioContext?: typeof AudioContext;
  };
  return w.AudioContext || w.webkitAudioContext || null;
}

/**
 * Lazily initializes and resumes AudioContext inside user gesture handlers
 * (`Upload Video`, `Play / Pause`, `Start Camera`, `Test Beep`).
 */
export async function ensureDefectAudioReady(): Promise<AudioContext | null> {
  const Ctor = getAudioContextConstructor();
  if (!Ctor) return null;

  if (!sharedAudioCtx || sharedAudioCtx.state === 'closed') {
    sharedAudioCtx = new Ctor();
  }

  if (sharedAudioCtx.state === 'suspended') {
    try {
      await sharedAudioCtx.resume();
    } catch {
      return sharedAudioCtx;
    }
  }
  return sharedAudioCtx;
}

/**
 * Fires a loud 3-pulse dual-oscillator siren (960 Hz -> 720 Hz -> 960 Hz + harmonic octave layer)
 * compressed through a DynamicsCompressorNode (-12 dB threshold, 8:1 ratio).
 */
export function playDefectAlarm(isSoundEnabled = true): void {
  if (!isSoundEnabled) return;
  const Ctor = getAudioContextConstructor();
  if (!Ctor) return;

  if (!sharedAudioCtx || sharedAudioCtx.state === 'closed') {
    sharedAudioCtx = new Ctor();
  }
  const ctx = sharedAudioCtx;
  if (ctx.state === 'suspended') {
    void ctx.resume().catch(() => {});
  }

  const now = ctx.currentTime;

  const compressor = ctx.createDynamicsCompressor();
  compressor.threshold.setValueAtTime(-12, now);
  compressor.knee.setValueAtTime(12, now);
  compressor.ratio.setValueAtTime(8, now);
  compressor.attack.setValueAtTime(0.003, now);
  compressor.release.setValueAtTime(0.12, now);
  compressor.connect(ctx.destination);

  const masterGain = ctx.createGain();
  masterGain.gain.setValueAtTime(0.92, now);
  masterGain.connect(compressor);

  const pulses: Array<{ startSec: number; durSec: number; fMain: number; fHarmonic: number }> = [
    { startSec: 0.0, durSec: 0.12, fMain: 960, fHarmonic: 1440 },
    { startSec: 0.17, durSec: 0.12, fMain: 720, fHarmonic: 1080 },
    { startSec: 0.34, durSec: 0.18, fMain: 960, fHarmonic: 1440 },
  ];

  for (const pulse of pulses) {
    const tStart = now + pulse.startSec;
    const tEnd = tStart + pulse.durSec;

    // Oscillator 1: Sawtooth industrial buzzer
    const osc1 = ctx.createOscillator();
    const g1 = ctx.createGain();
    osc1.type = 'sawtooth';
    osc1.frequency.setValueAtTime(pulse.fMain, tStart);

    g1.gain.setValueAtTime(0.0001, tStart);
    g1.gain.exponentialRampToValueAtTime(0.6, tStart + 0.008);
    g1.gain.setValueAtTime(0.6, Math.max(tStart + 0.01, tEnd - 0.014));
    g1.gain.exponentialRampToValueAtTime(0.0001, tEnd);

    osc1.connect(g1);
    g1.connect(masterGain);
    osc1.start(tStart);
    osc1.stop(tEnd + 0.006);

    // Oscillator 2: High-frequency harmonic cut-through layer
    const osc2 = ctx.createOscillator();
    const g2 = ctx.createGain();
    osc2.type = 'triangle';
    osc2.frequency.setValueAtTime(pulse.fHarmonic, tStart);

    g2.gain.setValueAtTime(0.0001, tStart);
    g2.gain.exponentialRampToValueAtTime(0.28, tStart + 0.008);
    g2.gain.setValueAtTime(0.28, Math.max(tStart + 0.01, tEnd - 0.014));
    g2.gain.exponentialRampToValueAtTime(0.0001, tEnd);

    osc2.connect(g2);
    g2.connect(masterGain);
    osc2.start(tStart);
    osc2.stop(tEnd + 0.006);
  }
}
