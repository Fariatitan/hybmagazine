/**
 * Procedural Web Audio API foley synthesizer for tactile paper page-turns
 * and silk ribbon bookmark sounds. Zero external audio dependencies.
 */

class PaperSoundEngine {
  private ctx: AudioContext | null = null;
  private noiseBuffer: AudioBuffer | null = null;

  private ensureContext(): AudioContext | null {
    if (typeof window === 'undefined') return null;
    if (!this.ctx) {
      const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return null;
      this.ctx = new AudioCtx();
    }
    if (this.ctx.state === 'suspended') {
      void this.ctx.resume().catch(() => {});
    }
    if (!this.noiseBuffer && this.ctx) {
      const length = Math.floor(this.ctx.sampleRate * 1.2);
      const buffer = this.ctx.createBuffer(2, length, this.ctx.sampleRate);
      for (let ch = 0; ch < 2; ch++) {
        const data = buffer.getChannelData(ch);
        let b0 = 0;
        let b1 = 0;
        let b2 = 0;
        // Soft pink-ish filtered noise ideal for paper fiber friction
        for (let i = 0; i < length; i++) {
          const white = Math.random() * 2 - 1;
          b0 = 0.997 * b0 + white * 0.029;
          b1 = 0.985 * b1 + white * 0.032;
          b2 = 0.950 * b2 + white * 0.048;
          data[i] = (b0 + b1 + b2 + white * 0.12) * 0.65;
        }
      }
      this.noiseBuffer = buffer;
    }
    return this.ctx;
  }

  public playPageFlip(kind: 'soft' | 'cover' = 'soft'): void {
    try {
      const ctx = this.ensureContext();
      if (!ctx || !this.noiseBuffer) return;

      const now = ctx.currentTime;
      const jitter = 0.92 + Math.random() * 0.16;
      const duration = (kind === 'cover' ? 0.34 : 0.27) * jitter;

      // Layer 1: Crisp paper sweep across air (bandpass sweep)
      const sweepSrc = ctx.createBufferSource();
      sweepSrc.buffer = this.noiseBuffer;

      const sweepFilter = ctx.createBiquadFilter();
      sweepFilter.type = 'bandpass';
      sweepFilter.Q.value = kind === 'cover' ? 1.15 : 1.5;
      const startFreq = (kind === 'cover' ? 680 : 1050) * jitter;
      const peakFreq = (kind === 'cover' ? 1700 : 2550) * jitter;
      sweepFilter.frequency.setValueAtTime(startFreq, now);
      sweepFilter.frequency.exponentialRampToValueAtTime(peakFreq, now + duration * 0.42);
      sweepFilter.frequency.exponentialRampToValueAtTime(620 * jitter, now + duration);

      const sweepGain = ctx.createGain();
      sweepGain.gain.setValueAtTime(0.0001, now);
      sweepGain.gain.linearRampToValueAtTime(kind === 'cover' ? 0.16 : 0.13, now + 0.038);
      sweepGain.gain.exponentialRampToValueAtTime(0.045, now + duration * 0.65);
      sweepGain.gain.exponentialRampToValueAtTime(0.0001, now + duration);

      sweepSrc.connect(sweepFilter);
      sweepFilter.connect(sweepGain);
      sweepGain.connect(ctx.destination);

      const offset = Math.random() * 0.4;
      sweepSrc.start(now, offset, duration + 0.05);

      // Layer 2: Soft settling thump as the page lands flat against the opposite stack
      const settleSrc = ctx.createBufferSource();
      settleSrc.buffer = this.noiseBuffer;

      const settleFilter = ctx.createBiquadFilter();
      settleFilter.type = 'lowpass';
      settleFilter.frequency.setValueAtTime(kind === 'cover' ? 320 : 420, now + duration * 0.62);

      const settleGain = ctx.createGain();
      const settleTime = now + duration * 0.62;
      settleGain.gain.setValueAtTime(0.0001, settleTime);
      settleGain.gain.linearRampToValueAtTime(kind === 'cover' ? 0.14 : 0.07, settleTime + 0.02);
      settleGain.gain.exponentialRampToValueAtTime(0.0001, settleTime + 0.11);

      settleSrc.connect(settleFilter);
      settleFilter.connect(settleGain);
      settleGain.connect(ctx.destination);
      settleSrc.start(settleTime, 0.1, 0.14);
    } catch {
      // Ignore audio errors on restricted devices
    }
  }

  public playRibbonToggle(): void {
    try {
      const ctx = this.ensureContext();
      if (!ctx || !this.noiseBuffer) return;
      const now = ctx.currentTime;
      const src = ctx.createBufferSource();
      src.buffer = this.noiseBuffer;

      const filter = ctx.createBiquadFilter();
      filter.type = 'highpass';
      filter.frequency.setValueAtTime(2200, now);

      const gain = ctx.createGain();
      gain.gain.setValueAtTime(0.0001, now);
      gain.gain.linearRampToValueAtTime(0.06, now + 0.015);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.095);

      src.connect(filter);
      filter.connect(gain);
      gain.connect(ctx.destination);
      src.start(now, 0.2, 0.12);
    } catch {
      // ignore
    }
  }
}

export const paperSound = new PaperSoundEngine();
