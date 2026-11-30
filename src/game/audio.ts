class RetroAudioEngine {
  private ctx: AudioContext | null = null;
  private muted = false;
  private musicTimer: number | null = null;
  private musicStep = 0;
  private characterSelectMusic: HTMLAudioElement | null = null;
  private characterSelectMusicRequested = false;

  private ensureContext(): AudioContext | null {
    if (this.muted || typeof window === 'undefined') return null;
    if (!this.ctx) {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return null;
      this.ctx = new AudioCtx();
    }
    if (this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
    return this.ctx;
  }

  private getCharacterSelectMusic(): HTMLAudioElement | null {
    if (typeof window === 'undefined') return null;
    if (!this.characterSelectMusic) {
      const music = new Audio('/audio/character-select.mp3');
      music.loop = true;
      music.preload = 'auto';
      music.volume = 0.35;
      this.characterSelectMusic = music;
    }
    return this.characterSelectMusic;
  }

  public startCharacterSelectMusic(): void {
    if (typeof window === 'undefined') return;
    // Remember the request even while muted so unmuting can resume the menu track.
    this.characterSelectMusicRequested = true;
    if (this.muted) return;

    const music = this.getCharacterSelectMusic();
    if (!music || !music.paused) return;
    music.play().catch(() => {
      // Browsers may block playback until the next user interaction.
    });
  }

  public stopCharacterSelectMusic(): void {
    this.characterSelectMusicRequested = false;
    if (!this.characterSelectMusic) return;
    this.characterSelectMusic.pause();
    this.characterSelectMusic.currentTime = 0;
  }

  public setMuted(mute: boolean): void {
    this.muted = mute;
    if (mute) {
      this.stopBattleMusic();
      this.characterSelectMusic?.pause();
      if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
        try {
          window.speechSynthesis.cancel();
        } catch {
          // Ignore speech synthesis errors
        }
      }
    } else if (this.characterSelectMusicRequested) {
      this.startCharacterSelectMusic();
    }
  }

  public isMuted(): boolean {
    return this.muted;
  }

  public playTone(
    freq: number,
    duration: number,
    type: OscillatorType = 'square',
    volume = 0.08,
    slideTo?: number
  ): void {
    const ctx = this.ensureContext();
    if (!ctx) return;

    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type;
    const jitter = 1 + (Math.random() - 0.5) * 0.04;
    osc.frequency.setValueAtTime(freq * jitter, now);
    if (slideTo) {
      osc.frequency.exponentialRampToValueAtTime(Math.max(28, slideTo), now + duration);
    }
    gain.gain.setValueAtTime(volume, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + duration);

    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + duration);
  }

  public playTransitionRiser(): void {
    const ctx = this.ensureContext();
    if (!ctx) return;
    // Dramatic dark tension swell leading into the battle
    this.playTone(65, 1.35, 'sawtooth', 0.07, 196);
    setTimeout(() => this.playTone(130.81, 1.0, 'triangle', 0.055, 261.63), 180);
    setTimeout(() => this.playTone(220, 0.55, 'sine', 0.05, 440), 650);
  }

  public playFightVoice(): void {
    if (this.muted || typeof window === 'undefined') return;
    // Crisp arcade voice synthesizer ("FIGHT!")
    if ('speechSynthesis' in window) {
      try {
        window.speechSynthesis.cancel();
        const utter = new SpeechSynthesisUtterance('FIGHT!');
        utter.rate = 0.96;
        utter.pitch = 0.68;
        utter.volume = 1.0;
        window.speechSynthesis.speak(utter);
      } catch {
        // Ignore if unavailable in browser
      }
    }
    // Layered dramatic brass/drum stab so FIGHT always packs punch
    this.playTone(110, 0.34, 'sawtooth', 0.13, 52);
    this.playTone(220, 0.24, 'square', 0.08, 196);
    setTimeout(() => this.playTone(440, 0.26, 'triangle', 0.1, 392), 45);
    setTimeout(() => this.playTone(587.33, 0.32, 'sawtooth', 0.075, 523.25), 90);
  }

  public startBattleMusic(): void {
    if (this.muted || typeof window === 'undefined' || this.musicTimer !== null) return;
    this.ensureContext();
    const bassPattern = [73.42, 0, 73.42, 87.31, 98.0, 0, 87.31, 82.41, 73.42, 0, 110.0, 98.0, 87.31, 0, 82.41, 65.41];
    const leadPattern = [293.66, 0, 349.23, 0, 440.0, 392.0, 349.23, 0, 329.63, 0, 392.0, 440.0, 523.25, 0, 440.0, 349.23];

    this.musicTimer = window.setInterval(() => {
      if (this.muted) return;
      const step = this.musicStep % 16;
      this.musicStep += 1;

      const bass = bassPattern[step];
      if (bass > 0) {
        this.playTone(bass, 0.16, 'sawtooth', 0.032, bass * 0.94);
      }
      const lead = leadPattern[step];
      if (lead > 0 && step % 2 === 0) {
        this.playTone(lead, 0.14, 'triangle', 0.024);
      }
      if (step % 4 === 0) {
        this.playTone(58, 0.09, 'sine', 0.045, 32);
      } else if (step % 4 === 2) {
        this.playTone(210, 0.045, 'square', 0.015, 95);
      }
    }, 175);
  }

  public stopBattleMusic(): void {
    if (this.musicTimer !== null && typeof window !== 'undefined') {
      window.clearInterval(this.musicTimer);
      this.musicTimer = null;
    }
  }

  public playStrike(weight: 'light' | 'medium' | 'heavy'): void {
    if (weight === 'light') {
      this.playTone(340, 0.065, 'triangle', 0.07, 135);
    } else if (weight === 'medium') {
      this.playTone(250, 0.095, 'triangle', 0.09, 95);
    } else {
      this.playTone(185, 0.15, 'sawtooth', 0.1, 52);
      setTimeout(() => this.playTone(320, 0.07, 'triangle', 0.05, 110), 25);
    }
  }

  public playHit(weight: 'light' | 'medium' | 'heavy'): void {
    if (weight === 'light') {
      this.playTone(205, 0.085, 'sawtooth', 0.095, 72);
    } else if (weight === 'medium') {
      this.playTone(155, 0.13, 'sawtooth', 0.11, 52);
      setTimeout(() => this.playTone(320, 0.06, 'square', 0.04, 140), 15);
    } else {
      this.playTone(108, 0.22, 'sawtooth', 0.14, 34);
      setTimeout(() => this.playTone(480, 0.09, 'square', 0.075, 180), 20);
    }
  }

  public playBlock(): void {
    this.playTone(560, 0.065, 'square', 0.075, 310);
  }

  public playParry(): void {
    this.playTone(880, 0.08, 'square', 0.105, 1360);
    setTimeout(() => this.playTone(1360, 0.16, 'triangle', 0.095, 1860), 42);
  }

  public playGuardBreak(): void {
    this.playTone(260, 0.13, 'sawtooth', 0.12, 82);
    setTimeout(() => this.playTone(680, 0.18, 'square', 0.095, 175), 38);
  }

  public playThrow(): void {
    this.playTone(220, 0.12, 'triangle', 0.09, 440);
    setTimeout(() => this.playTone(115, 0.18, 'sawtooth', 0.12, 42), 110);
  }

  public playDash(): void {
    this.playTone(260, 0.08, 'triangle', 0.07, 470);
  }

  public playJump(): void {
    this.playTone(240, 0.11, 'triangle', 0.07, 520);
  }

  public playLand(): void {
    this.playTone(120, 0.06, 'triangle', 0.07, 65);
  }

  public playKnockdown(): void {
    this.playTone(98, 0.2, 'sawtooth', 0.12, 34);
  }

  public playTaunt(): void {
    this.playTone(520, 0.08, 'square', 0.06, 680);
    setTimeout(() => this.playTone(720, 0.1, 'square', 0.06), 90);
  }

  public playSuperThunder(): void {
    [440, 660, 880, 1320, 1760].forEach((freq, i) => {
      setTimeout(() => this.playTone(freq, 0.14, 'sawtooth', 0.095, freq * 0.52), i * 80);
    });
  }

  public playSuperVoid(): void {
    this.playTone(130, 0.42, 'sine', 0.13, 44);
    setTimeout(() => this.playTone(270, 0.5, 'triangle', 0.09, 88), 80);
    setTimeout(() => this.playTone(640, 0.25, 'sine', 0.055, 290), 170);
  }

  public playSuperMoon(): void {
    this.playTone(392, 0.26, 'sine', 0.095, 587);
    setTimeout(() => this.playTone(220, 0.28, 'triangle', 0.11, 78), 460);
    setTimeout(() => this.playTone(72, 0.42, 'sawtooth', 0.15, 28), 750);
  }

  public playSuperSmash(): void {
    this.playTone(155, 0.26, 'triangle', 0.115, 340);
    setTimeout(() => this.playTone(86, 0.42, 'sawtooth', 0.155, 26), 340);
    setTimeout(() => this.playTone(145, 0.28, 'square', 0.105, 42), 370);
  }

  public playSuperAnime(): void {
    // Dramatic anime transformation chord & rising chakra power surge
    this.playTone(110, 0.38, 'sawtooth', 0.12, 55);
    this.playTone(220, 0.34, 'triangle', 0.1, 880);
    setTimeout(() => this.playTone(523.25, 0.22, 'square', 0.08, 1046.5), 95);
    setTimeout(() => this.playTone(783.99, 0.28, 'triangle', 0.09, 1567.98), 185);
    setTimeout(() => this.playTone(1174.66, 0.34, 'sine', 0.085, 880), 270);
  }

  public playNinjaSlash(): void {
    // Razor-fast anime blade slash whoosh + crisp metallic ring
    this.playTone(980, 0.06, 'sawtooth', 0.085, 220);
    setTimeout(() => this.playTone(1760, 0.08, 'triangle', 0.06, 920), 18);
  }

  private speakLine(text: string, pitch = 1.25, rate = 1.05): void {
    if (this.muted || typeof window === 'undefined' || !('speechSynthesis' in window)) return;
    try {
      window.speechSynthesis.cancel();
      const utter = new SpeechSynthesisUtterance(text);
      utter.pitch = pitch;
      utter.rate = rate;
      utter.volume = 0.95;
      window.speechSynthesis.speak(utter);
    } catch {
      // Ignore if speech synthesis is unavailable
    }
  }

  public playManuTaunt(): void {
    this.playTone(587.33, 0.08, 'triangle', 0.075, 783.99);
    setTimeout(() => this.playTone(880, 0.12, 'triangle', 0.075), 85);
    this.speakLine('Come on!', 1.28, 1.08);
  }

  public playManuByeBye(victory: boolean): void {
    if (victory) {
      this.playVictory();
      setTimeout(() => this.speakLine('Bye bye!', 1.3, 1.02), 180);
    } else {
      this.playDefeat();
      setTimeout(() => this.speakLine('Bye bye...', 1.12, 0.9), 180);
    }
  }

  public playPikuTaunt(): void {
    this.playTone(440, 0.07, 'square', 0.065, 587.33);
    setTimeout(() => this.playTone(659.25, 0.1, 'square', 0.065), 80);
    this.speakLine('Keep studying, fool!', 1.12, 1.02);
  }

  public playPikuVictory(victory: boolean): void {
    if (victory) {
      this.playVictory();
      setTimeout(() => this.speakLine('Keep studying, fool!', 1.1, 1.0), 190);
    } else {
      this.playDefeat();
    }
  }

  public playSuperBrainCutscene(): void {
    // Rising cranial pressure & dramatic painful heartbeat throbs
    this.playTone(92, 1.55, 'sawtooth', 0.095, 420);
    this.playTone(185, 1.45, 'triangle', 0.07, 680);
    const throbs = [
      { delay: 240, freq: 110 },
      { delay: 600, freq: 138 },
      { delay: 940, freq: 175 },
      { delay: 1240, freq: 220 },
      { delay: 1470, freq: 280 },
    ];
    throbs.forEach((t, idx) => {
      setTimeout(() => {
        this.playTone(t.freq, 0.16, 'sine', 0.11 + idx * 0.01, t.freq * 0.45);
        this.playTone(t.freq * 2.1, 0.11, 'square', 0.055, t.freq * 1.4);
      }, t.delay);
    });

    // Head blow-up & wet green slime blast at ~1.64s
    setTimeout(() => {
      this.playTone(210, 0.28, 'sawtooth', 0.16, 36);
      this.playTone(540, 0.22, 'square', 0.11, 92);
      setTimeout(() => this.playTone(310, 0.18, 'triangle', 0.1, 120), 65);
      setTimeout(() => this.playTone(460, 0.16, 'sine', 0.09, 190), 140);
      setTimeout(() => this.speakLine('Keep studying, fool!', 1.1, 1.02), 180);
    }, 1640);
  }

  public playPinkuTaunt(): void {
    this.playTone(392, 0.08, 'triangle', 0.075, 523.25);
    setTimeout(() => this.playTone(587.33, 0.11, 'triangle', 0.075), 85);
    this.speakLine('Ladkibaaz!', 0.92, 1.02);
  }

  public playPinkuVictory(victory: boolean): void {
    if (victory) {
      this.playVictory();
      setTimeout(() => this.speakLine('Ladkibaaz!', 0.9, 1.0), 190);
    } else {
      this.playDefeat();
    }
  }

  public playSuperLadkibaazCall(): void {
    // Quick phone keypad DTMF dial beeps + classic ringback chime
    const dtmf = [697, 770, 852, 941];
    dtmf.forEach((freq, idx) => {
      setTimeout(() => {
        this.playTone(freq, 0.07, 'sine', 0.07);
        this.playTone(freq * 1.75, 0.07, 'sine', 0.045);
      }, idx * 85);
    });
    setTimeout(() => {
      this.playTone(440, 0.24, 'sine', 0.075);
      this.playTone(480, 0.24, 'sine', 0.06);
    }, 420);
    setTimeout(() => this.speakLine('Ladkibaaz!', 0.9, 1.04), 520);

    // 10 rapid cartoon slap/smack hits during the 10-girl swarm phase (~1.12s - 2.45s)
    for (let i = 0; i < 10; i++) {
      const delayMs = 1120 + i * 138;
      setTimeout(() => {
        const pitch = 240 + (i % 4) * 55;
        this.playTone(pitch, 0.08, 'sawtooth', 0.09, 82);
        this.playTone(pitch * 2.2, 0.055, 'square', 0.055, 160);
      }, delayMs);
    }
  }

  public playAlert(): void {
    this.playTone(620, 0.09, 'square', 0.07);
    setTimeout(() => this.playTone(480, 0.11, 'square', 0.07), 95);
  }

  public playVictory(): void {
    this.stopBattleMusic();
    const notes = [392, 493.88, 587.33, 783.99];
    notes.forEach((n, idx) => {
      setTimeout(() => this.playTone(n, 0.18, 'triangle', 0.095), idx * 90);
    });
  }

  public playDefeat(): void {
    this.stopBattleMusic();
    const notes = [293.66, 261.63, 220, 164.81];
    notes.forEach((n, idx) => {
      setTimeout(() => this.playTone(n, 0.22, 'sawtooth', 0.085), idx * 115);
    });
  }
}

export const audio = new RetroAudioEngine();
