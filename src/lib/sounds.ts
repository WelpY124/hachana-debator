// Time's-up sounds: synthesized presets (no audio files needed) plus an optional uploaded file.
// All presets go through a compressor so the volume slider can push them loud without clipping.

import type { SoundPreset } from './types';

export interface SoundSpec {
  sound: SoundPreset;
  volume: number;
  customId?: string | null;
}

type Out = { c: BaseAudioContext; out: AudioNode; t0: number };

/** One decaying sine partial. */
function partial({ c, out }: Out, freq: number, at: number, peak: number, attack: number, decay: number) {
  const o = c.createOscillator();
  o.type = 'sine';
  o.frequency.value = freq;
  const g = c.createGain();
  g.gain.setValueAtTime(0.0001, at);
  g.gain.linearRampToValueAtTime(peak, at + attack);
  g.gain.exponentialRampToValueAtTime(0.0001, at + attack + decay);
  o.connect(g);
  g.connect(out);
  o.start(at);
  o.stop(at + attack + decay + 0.05);
}

/** Bright ring bell (boxing / school bell): three quick strikes. */
function bell(o: Out) {
  const f0 = 740;
  const parts: [number, number, number][] = [
    [1, 1, 1.5],
    [2.0, 0.55, 1.1],
    [2.76, 0.45, 0.9],
    [5.4, 0.25, 0.45],
    [8.9, 0.12, 0.25],
  ];
  for (const strike of [0, 0.3, 0.6]) {
    for (const [mult, amp, decay] of parts) partial(o, f0 * mult, o.t0 + strike, 0.42 * amp, 0.003, decay);
  }
}

/** Sports timer: three short beeps and a long one. */
function beeps(o: Out) {
  const beep = (at: number, freq: number, len: number) => {
    for (const [mult, amp] of [
      [1, 1],
      [2, 0.25],
    ] as const) {
      const osc = o.c.createOscillator();
      osc.type = 'sine';
      osc.frequency.value = freq * mult;
      const g = o.c.createGain();
      g.gain.setValueAtTime(0.0001, at);
      g.gain.linearRampToValueAtTime(0.5 * amp, at + 0.008);
      g.gain.setValueAtTime(0.5 * amp, at + len - 0.03);
      g.gain.linearRampToValueAtTime(0.0001, at + len);
      osc.connect(g);
      g.connect(o.out);
      osc.start(at);
      osc.stop(at + len + 0.02);
    }
  };
  beep(o.t0, 880, 0.16);
  beep(o.t0 + 0.45, 880, 0.16);
  beep(o.t0 + 0.9, 880, 0.16);
  beep(o.t0 + 1.35, 1175, 0.8);
}

/** Deep gong with a long shimmer. */
function gong(o: Out) {
  const f0 = 98;
  const parts: [number, number, number][] = [
    [1, 1, 4.5],
    [1.47, 0.7, 3.8],
    [2.09, 0.55, 3.2],
    [2.56, 0.4, 2.6],
    [3.37, 0.28, 2.0],
    [4.1, 0.2, 1.6],
    [6.3, 0.1, 1.0],
  ];
  for (const [mult, amp, decay] of parts) partial(o, f0 * mult, o.t0, 0.55 * amp, 0.03, decay);
}

/** Rounded sports horn: a major-third chord on filtered sawtooth waves. */
function horn(o: Out) {
  const filter = o.c.createBiquadFilter();
  filter.type = 'lowpass';
  filter.frequency.value = 1400;
  filter.Q.value = 0.7;
  const g = o.c.createGain();
  const at = o.t0;
  g.gain.setValueAtTime(0.0001, at);
  g.gain.linearRampToValueAtTime(0.22, at + 0.05);
  g.gain.setValueAtTime(0.22, at + 1.15);
  g.gain.exponentialRampToValueAtTime(0.0001, at + 1.45);
  filter.connect(g);
  g.connect(o.out);
  for (const f of [196, 246.9, 293.7]) {
    const osc = o.c.createOscillator();
    osc.type = 'sawtooth';
    osc.frequency.value = f;
    osc.connect(filter);
    osc.start(at);
    osc.stop(at + 1.5);
  }
}

/** The original gentle chime: C5 → E5 → G5 → C6. */
function chime(o: Out) {
  const note = (freq: number, at: number, dur: number, level: number) => {
    for (const [mult, amp] of [
      [1, 1],
      [2, 0.25],
      [3.01, 0.08],
    ] as const)
      partial(o, freq * mult, at, level * amp, 0.015, dur / mult ** 0.5);
  };
  note(523.25, o.t0, 1.1, 0.32);
  note(659.25, o.t0 + 0.18, 1.1, 0.32);
  note(783.99, o.t0 + 0.36, 1.2, 0.32);
  note(1046.5, o.t0 + 0.6, 2.0, 0.28);
}

export const PRESETS: Record<Exclude<SoundPreset, 'custom'>, (o: Out) => void> = { bell, beeps, gong, horn, chime };

/** Per-preset loudness trim, so all presets sound about equally loud at the same volume setting. */
const TRIM: Record<Exclude<SoundPreset, 'custom'>, number> = { bell: 2.0, beeps: 0.9, gong: 1.5, horn: 1.1, chime: 1.7 };

/**
 * Build the output chain (trim × volume → limiter → output gain → speakers) and play a preset.
 * The compressor is set up as a limiter so loud settings stay clean instead of clipping.
 */
export function renderPreset(c: BaseAudioContext, preset: Exclude<SoundPreset, 'custom'>, volume: number, t0: number) {
  const v = Math.max(0, Math.min(1, volume));
  const input = c.createGain();
  input.gain.value = TRIM[preset] * (0.3 + 1.7 * v);
  const limiter = c.createDynamicsCompressor();
  limiter.threshold.value = -14;
  limiter.knee.value = 3;
  limiter.ratio.value = 20;
  limiter.attack.value = 0.002;
  limiter.release.value = 0.2;
  const out = c.createGain();
  out.gain.value = OUTPUT_GAIN;
  input.connect(limiter);
  limiter.connect(out);
  out.connect(c.destination);
  PRESETS[preset]({ c, out: input, t0 });
}

/** Final level after the limiter (it adds make-up gain); tuned so peaks stay just under full scale. */
export const OUTPUT_GAIN = 1.15;
