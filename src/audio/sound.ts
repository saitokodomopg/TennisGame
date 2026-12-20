import { clamp01, mix } from '../game/math';

export interface Volumes {
  /** 打球音・バウンド・画面操作（0〜1） */
  effects: number;
  /** 観客のざわめきと歓声（0〜1） */
  crowd: number;
  /** 審判の声を読み上げるか */
  umpire: boolean;
}

/**
 * 効果音。音声ファイルは使わず、Web Audio でその場で合成する。
 * ブラウザの決まりで、最初のクリックかキー操作の後（unlock）から鳴る。
 */
export class Sound {
  private ctx: AudioContext | null = null;
  private effects!: GainNode;
  private crowd!: GainNode;
  private ambience!: GainNode;
  private noise!: AudioBuffer;
  private volumes: Volumes;

  constructor(volumes: Volumes) {
    this.volumes = { ...volumes };
  }

  unlock(): void {
    if (this.ctx) {
      if (this.ctx.state === 'suspended' && !document.hidden) void this.ctx.resume();
      return;
    }
    if (typeof AudioContext === 'undefined') return;
    const ctx = new AudioContext();
    this.ctx = ctx;
    const master = ctx.createDynamicsCompressor();
    master.threshold.value = -14;
    master.connect(ctx.destination);
    this.effects = ctx.createGain();
    this.effects.connect(master);
    this.crowd = ctx.createGain();
    this.crowd.connect(master);

    // 3 秒のノイズを使い回す
    const length = ctx.sampleRate * 3;
    this.noise = ctx.createBuffer(1, length, ctx.sampleRate);
    const data = this.noise.getChannelData(0);
    for (let i = 0; i < length; i++) data[i] = Math.random() * 2 - 1;

    this.startAmbience(ctx);
    this.setVolumes(this.volumes);
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) void ctx.suspend();
      else void ctx.resume();
    });
  }

  setVolumes(v: Volumes): void {
    this.volumes = { ...v };
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    this.effects.gain.setTargetAtTime(v.effects ** 1.5, t, 0.03);
    this.crowd.gain.setTargetAtTime(v.crowd ** 1.5, t, 0.03);
    if (!v.umpire && 'speechSynthesis' in window) window.speechSynthesis.cancel();
  }

  /** 観客のざわめき。試合中は静かに、ポイント間は少し大きくする */
  setAmbience(level: number): void {
    if (!this.ctx) return;
    this.ambience.gain.setTargetAtTime(0.11 * level, this.ctx.currentTime, 0.5);
  }

  private startAmbience(ctx: AudioContext): void {
    this.ambience = ctx.createGain();
    this.ambience.gain.value = 0;
    this.ambience.connect(this.crowd);
    for (const [freq, q, gain] of [
      [320, 0.7, 1],
      [700, 0.9, 0.5],
    ] as const) {
      const src = ctx.createBufferSource();
      src.buffer = this.noise;
      src.loop = true;
      src.playbackRate.value = freq === 320 ? 0.8 : 1.1;
      const filter = ctx.createBiquadFilter();
      filter.type = 'bandpass';
      filter.frequency.value = freq;
      filter.Q.value = q;
      const g = ctx.createGain();
      g.gain.value = gain;
      src.connect(filter).connect(g).connect(this.ambience);
      src.start();
    }
  }

  private burst(
    out: AudioNode,
    o: {
      type: BiquadFilterType;
      freq: number;
      to?: number;
      q?: number;
      gain: number;
      attack?: number;
      decay: number;
      at?: number;
    },
  ): void {
    const ctx = this.ctx;
    if (!ctx) return;
    const t = ctx.currentTime + (o.at ?? 0);
    const attack = o.attack ?? 0.001;
    const src = ctx.createBufferSource();
    src.buffer = this.noise;
    const filter = ctx.createBiquadFilter();
    filter.type = o.type;
    filter.frequency.setValueAtTime(o.freq, t);
    if (o.to) filter.frequency.exponentialRampToValueAtTime(o.to, t + attack + o.decay);
    filter.Q.value = o.q ?? 0.8;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(o.gain, t + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, t + attack + o.decay);
    src.connect(filter).connect(g).connect(out);
    src.start(t, Math.random() * 2);
    src.stop(t + attack + o.decay + 0.05);
  }

  private tone(
    out: AudioNode,
    o: {
      type?: OscillatorType;
      freq: number;
      to?: number;
      gain: number;
      attack?: number;
      decay: number;
      at?: number;
    },
  ): void {
    const ctx = this.ctx;
    if (!ctx) return;
    const t = ctx.currentTime + (o.at ?? 0);
    const attack = o.attack ?? 0.002;
    const osc = ctx.createOscillator();
    osc.type = o.type ?? 'sine';
    osc.frequency.setValueAtTime(o.freq, t);
    if (o.to) osc.frequency.exponentialRampToValueAtTime(o.to, t + attack + o.decay);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(o.gain, t + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, t + attack + o.decay);
    osc.connect(g).connect(out);
    osc.start(t);
    osc.stop(t + attack + o.decay + 0.05);
  }

  /** 打球音。速いほど高く鋭く、遠くの選手は小さい */
  hit(speed: number, quality: number, far: boolean, slice: boolean): void {
    if (!this.ctx) return;
    const power = clamp01((speed - 12) / 35);
    const g = (far ? 0.42 : 0.85) * mix(0.55, 1, power);
    const out = this.effects;
    this.tone(out, {
      freq: mix(330, 480, power),
      to: mix(150, 190, power),
      gain: g * 0.75,
      decay: 0.09,
    });
    this.tone(out, {
      type: 'triangle',
      freq: mix(900, 1250, quality),
      to: 520,
      gain: g * 0.22,
      decay: 0.05,
    });
    this.burst(out, {
      type: 'bandpass',
      freq: slice ? 3200 : mix(1500, 2300, power),
      q: 0.9,
      gain: g * (slice ? 0.65 : 0.5),
      decay: slice ? 0.09 : 0.045,
    });
  }

  bounce(speed: number, far: boolean): void {
    if (!this.ctx) return;
    const g = (far ? 0.22 : 0.4) * clamp01(speed / 22 + 0.15);
    this.tone(this.effects, { freq: 210, to: 95, gain: g, decay: 0.07 });
    this.burst(this.effects, { type: 'lowpass', freq: 900, gain: g * 0.6, decay: 0.05 });
  }

  net(): void {
    this.burst(this.effects, {
      type: 'bandpass',
      freq: 480,
      q: 0.6,
      gain: 0.4,
      attack: 0.004,
      decay: 0.16,
    });
    this.tone(this.effects, { freq: 120, to: 70, gain: 0.25, decay: 0.12 });
  }

  whiff(): void {
    this.burst(this.effects, {
      type: 'bandpass',
      freq: 700,
      to: 2200,
      q: 1.4,
      gain: 0.16,
      attack: 0.05,
      decay: 0.14,
    });
  }

  step(): void {
    this.burst(this.effects, {
      type: 'bandpass',
      freq: 1300 + Math.random() * 500,
      q: 2.5,
      gain: 0.035,
      attack: 0.004,
      decay: 0.05,
    });
  }

  /** 拍手。amount（0〜1）で人数と長さが変わる */
  applause(amount: number): void {
    if (!this.ctx) return;
    const n = Math.round(40 + amount * 150);
    const length = 1 + amount * 2.2;
    for (let i = 0; i < n; i++) {
      const u = Math.random() ** 1.3;
      const fade = 1 - u * 0.75;
      this.burst(this.crowd, {
        type: 'bandpass',
        freq: 900 + Math.random() * 1500,
        q: 1.6,
        gain: 0.085 * fade * (0.5 + amount * 0.6),
        decay: 0.03,
        at: 0.12 + u * length,
      });
    }
    this.burst(this.crowd, {
      type: 'bandpass',
      freq: 1100,
      q: 0.5,
      gain: 0.1 * amount,
      attack: 0.25,
      decay: length,
    });
  }

  /** 「おおっ」という歓声 */
  cheer(amount: number): void {
    if (!this.ctx) return;
    for (const [f, g] of [
      [520, 0.36],
      [880, 0.24],
      [1350, 0.1],
    ] as const) {
      this.burst(this.crowd, {
        type: 'bandpass',
        freq: f * 0.85,
        to: f * 1.12,
        q: 2.4,
        gain: g * amount,
        attack: 0.16,
        decay: 0.9 + amount * 1.5,
      });
    }
  }

  /** 惜しいミスのため息 */
  sigh(): void {
    for (const [f, g] of [
      [460, 0.2],
      [760, 0.1],
    ] as const) {
      this.burst(this.crowd, {
        type: 'bandpass',
        freq: f,
        to: f * 0.66,
        q: 3,
        gain: g,
        attack: 0.1,
        decay: 0.9,
      });
    }
  }

  ui(kind: 'move' | 'select' | 'back'): void {
    if (!this.ctx) return;
    if (kind === 'move') {
      this.tone(this.effects, { type: 'triangle', freq: 620, gain: 0.05, decay: 0.05 });
    } else if (kind === 'select') {
      this.tone(this.effects, { type: 'triangle', freq: 660, gain: 0.1, decay: 0.08 });
      this.tone(this.effects, { type: 'triangle', freq: 990, gain: 0.1, decay: 0.14, at: 0.06 });
    } else {
      this.tone(this.effects, { type: 'triangle', freq: 520, to: 390, gain: 0.08, decay: 0.12 });
    }
  }

  jingle(win: boolean): void {
    const notes = win ? [523, 659, 784, 1047, 784, 1047] : [440, 392, 349, 330];
    notes.forEach((f, i) => {
      this.tone(this.effects, {
        type: 'triangle',
        freq: f,
        gain: 0.14,
        decay: i === notes.length - 1 ? 0.9 : 0.22,
        at: 0.1 + i * (win ? 0.13 : 0.24),
      });
      this.tone(this.effects, {
        freq: f / 2,
        gain: 0.1,
        decay: 0.3,
        at: 0.1 + i * (win ? 0.13 : 0.24),
      });
    });
  }

  /** 審判の声（ブラウザの読み上げ機能。使えない環境では何もしない） */
  call(text: string): void {
    if (!this.volumes.umpire || this.volumes.effects === 0) return;
    if (!('speechSynthesis' in window)) return;
    const synth = window.speechSynthesis;
    const voice = synth.getVoices().find((v) => v.lang.startsWith('en') && v.localService);
    if (!voice) return;
    synth.cancel();
    const u = new SpeechSynthesisUtterance(text);
    u.voice = voice;
    u.lang = voice.lang;
    u.rate = 1.02;
    u.pitch = 0.9;
    u.volume = clamp01(this.volumes.effects);
    synth.speak(u);
  }
}
