/**
 * Ultra-lightweight procedural Web Audio SFX (zero external assets).
 */
export class SoundFX {
  private ctx: AudioContext | null = null;
  public muted = false;

  unlock(): void {
    if (this.muted) return;
    if (!this.ctx) {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext })
          .webkitAudioContext;
      if (AudioCtx) {
        this.ctx = new AudioCtx();
      }
    }
    if (this.ctx && this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
  }

  /** Soft hand-drawn "pon!" when a mochi loop closes */
  playMochiSpawn(isKinako: boolean): void {
    if (this.muted || !this.ctx) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = isKinako ? 'triangle' : 'sine';
    const startFreq = isKinako ? 360 : 460;
    osc.frequency.setValueAtTime(startFreq, now);
    osc.frequency.exponentialRampToValueAtTime(startFreq * 1.45, now + 0.08);
    gain.gain.setValueAtTime(0.08, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.1);
    osc.connect(gain);
    gain.connect(this.ctx.destination);
    osc.start(now);
    osc.stop(now + 0.11);
  }

  /** Soft "gulping / plop" when mochi drops into stomach */
  playSwallow(): void {
    if (this.muted || !this.ctx) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(240, now);
    osc.frequency.exponentialRampToValueAtTime(125, now + 0.11);
    gain.gain.setValueAtTime(0.09, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.12);
    osc.connect(gain);
    gain.connect(this.ctx.destination);
    osc.start(now);
    osc.stop(now + 0.13);
  }

  /** Short dry click/bloop when tea bubbles */
  playTeaTick(): void {
    if (this.muted || !this.ctx) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'sine';
    const f = 520 + Math.random() * 260;
    osc.frequency.setValueAtTime(f, now);
    osc.frequency.exponentialRampToValueAtTime(f * 1.3, now + 0.045);
    gain.gain.setValueAtTime(0.025, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.05);
    osc.connect(gain);
    gain.connect(this.ctx.destination);
    osc.start(now);
    osc.stop(now + 0.055);
  }

  /**
   * Hip-hop style DJ record-scratch + punchy rejection hit when a mochi is rejected (フードロス！)
   */
  playFoodLoss(): void {
    if (this.muted || !this.ctx) return;
    const ctx = this.ctx;
    const now = ctx.currentTime;

    // 1. Gritty waveshaper for vinyl/hip-hop crunch
    const shaper = ctx.createWaveShaper();
    const curve = new Float32Array(256);
    for (let i = 0; i < 256; i++) {
      const x = (i * 2) / 256 - 1;
      curve[i] = Math.tanh(x * 3.2);
    }
    shaper.curve = curve;

    // 2. Vinyl DJ scratch ("wikka-zzrrp!")
    const scratchOsc = ctx.createOscillator();
    scratchOsc.type = 'sawtooth';
    scratchOsc.frequency.setValueAtTime(210, now);
    scratchOsc.frequency.exponentialRampToValueAtTime(680, now + 0.045);
    scratchOsc.frequency.exponentialRampToValueAtTime(145, now + 0.095);
    scratchOsc.frequency.exponentialRampToValueAtTime(540, now + 0.145);
    scratchOsc.frequency.exponentialRampToValueAtTime(82, now + 0.25);

    const scratchFilter = ctx.createBiquadFilter();
    scratchFilter.type = 'bandpass';
    scratchFilter.Q.setValueAtTime(4.5, now);
    scratchFilter.frequency.setValueAtTime(950, now);
    scratchFilter.frequency.exponentialRampToValueAtTime(2500, now + 0.05);
    scratchFilter.frequency.exponentialRampToValueAtTime(700, now + 0.11);
    scratchFilter.frequency.exponentialRampToValueAtTime(2100, now + 0.15);
    scratchFilter.frequency.exponentialRampToValueAtTime(420, now + 0.26);

    const scratchGain = ctx.createGain();
    scratchGain.gain.setValueAtTime(0.001, now);
    scratchGain.gain.linearRampToValueAtTime(0.14, now + 0.012);
    scratchGain.gain.setValueAtTime(0.12, now + 0.16);
    scratchGain.gain.exponentialRampToValueAtTime(0.001, now + 0.27);

    scratchOsc.connect(scratchFilter);
    scratchFilter.connect(shaper);
    shaper.connect(scratchGain);
    scratchGain.connect(ctx.destination);
    scratchOsc.start(now);
    scratchOsc.stop(now + 0.28);

    // 3. Vinyl crackle/noise friction burst synced to scratch
    const bufLen = Math.floor(ctx.sampleRate * 0.24);
    const noiseBuf = ctx.createBuffer(1, bufLen, ctx.sampleRate);
    const ch = noiseBuf.getChannelData(0);
    for (let i = 0; i < bufLen; i++) {
      ch[i] = (Math.random() * 2 - 1) * (i % 7 === 0 ? 1 : 0.45);
    }
    const noise = ctx.createBufferSource();
    noise.buffer = noiseBuf;
    const noiseFilter = ctx.createBiquadFilter();
    noiseFilter.type = 'bandpass';
    noiseFilter.Q.setValueAtTime(3.0, now);
    noiseFilter.frequency.setValueAtTime(1600, now);
    noiseFilter.frequency.exponentialRampToValueAtTime(3200, now + 0.06);
    noiseFilter.frequency.exponentialRampToValueAtTime(900, now + 0.22);

    const noiseGain = ctx.createGain();
    noiseGain.gain.setValueAtTime(0.075, now);
    noiseGain.gain.exponentialRampToValueAtTime(0.001, now + 0.24);

    noise.connect(noiseFilter);
    noiseFilter.connect(noiseGain);
    noiseGain.connect(ctx.destination);
    noise.start(now);

    // 4. Low hip-hop brass/sub rejection stab ("BZZT / NOPE!")
    for (const freq of [122, 130]) {
      const stabOsc = ctx.createOscillator();
      stabOsc.type = 'sawtooth';
      stabOsc.frequency.setValueAtTime(freq, now);
      stabOsc.frequency.exponentialRampToValueAtTime(freq * 0.56, now + 0.19);

      const stabFilter = ctx.createBiquadFilter();
      stabFilter.type = 'lowpass';
      stabFilter.frequency.setValueAtTime(1100, now);
      stabFilter.frequency.exponentialRampToValueAtTime(220, now + 0.19);

      const stabGain = ctx.createGain();
      stabGain.gain.setValueAtTime(0.075, now);
      stabGain.gain.exponentialRampToValueAtTime(0.001, now + 0.2);

      stabOsc.connect(stabFilter);
      stabFilter.connect(stabGain);
      stabGain.connect(ctx.destination);
      stabOsc.start(now);
      stabOsc.stop(now + 0.21);
    }
  }

  /** End jingle */
  playEnd(clear: boolean): void {
    if (this.muted || !this.ctx) return;
    const now = this.ctx.currentTime;
    const notes = clear ? [392, 523.25, 659.25] : [300, 235, 165];
    notes.forEach((freq, i) => {
      if (!this.ctx) return;
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = clear ? 'triangle' : 'sawtooth';
      const t = now + i * 0.12;
      osc.frequency.setValueAtTime(freq, t);
      gain.gain.setValueAtTime(0.06, t);
      gain.gain.exponentialRampToValueAtTime(0.001, t + 0.22);
      osc.connect(gain);
      gain.connect(this.ctx.destination);
      osc.start(t);
      osc.stop(t + 0.23);
    });
  }
}
