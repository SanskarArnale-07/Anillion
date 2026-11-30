/* =========================================================================
   WEB AUDIO API 16-BIT CHIPTUNE SFX SYNTHESIZER
   ========================================================================= */

let ctx = null;
let enabled = true;

function ensureContext() {
  if (!enabled) return null;
  if (!ctx) {
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (AudioCtx) ctx = new AudioCtx();
  }
  if (ctx && ctx.state === 'suspended') {
    ctx.resume().catch(() => {});
  }
  return ctx;
}

function playTone(freq, duration, type = 'square', volume = 0.08, delay = 0) {
  const audio = ensureContext();
  if (!audio) return;
  const now = audio.currentTime + delay;
  const osc = audio.createOscillator();
  const gain = audio.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(freq, now);
  gain.gain.setValueAtTime(volume, now);
  gain.gain.exponentialRampToValueAtTime(0.001, now + duration);
  osc.connect(gain);
  gain.connect(audio.destination);
  osc.start(now);
  osc.stop(now + duration);
}

const RANK_CHORDS = {
  E: [330, 392],
  D: [392, 494, 587],
  C: [440, 554, 659],
  B: [494, 622, 740, 988],
  A: [523, 659, 784, 1046],
  S: [587, 740, 880, 1175, 1480]
};

export const AUDIO_SYNTH = {
  isEnabled: () => enabled,

  toggle() {
    enabled = !enabled;
    if (enabled) this.click();
    return enabled;
  },

  click() {
    playTone(520, 0.06, 'square', 0.06);
  },

  tick(urgent = false) {
    playTone(urgent ? 880 : 440, 0.05, 'triangle', 0.06);
  },

  go() {
    playTone(523.25, 0.08, 'square', 0.08, 0);
    playTone(783.99, 0.14, 'square', 0.08, 0.08);
  },

  invalid() {
    playTone(170, 0.1, 'sawtooth', 0.08, 0);
    playTone(130, 0.14, 'sawtooth', 0.08, 0.09);
  },

  step(altitudeRatio) {
    const base = 260 + altitudeRatio * 360;
    playTone(base, 0.04, 'square', 0.035);
  },

  rankUp(tier) {
    const notes = RANK_CHORDS[tier] || RANK_CHORDS.C;
    notes.forEach((freq, idx) => {
      playTone(freq, 0.14, 'square', 0.075, idx * 0.065);
    });
  },

  timeUp() {
    playTone(330, 0.14, 'sawtooth', 0.07, 0);
    playTone(262, 0.14, 'sawtooth', 0.07, 0.14);
    playTone(196, 0.25, 'sawtooth', 0.07, 0.28);
  },

  fanfare() {
    const notes = [523, 659, 784, 1046, 784, 1046];
    const times = [0, 0.1, 0.2, 0.32, 0.48, 0.6];
    notes.forEach((n, i) => playTone(n, 0.18, 'square', 0.08, times[i]));
  }
};
