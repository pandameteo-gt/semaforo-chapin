/* El Semáforo Chapín — audio.js
 * Envoltura del elemento <audio>. audio.currentTime es el reloj maestro de la
 * animación (ver animation.js). Permite cargar el audio publicado o un archivo
 * local elegido por la persona usuaria (sin subirlo a ningún servidor).
 */
(function (global) {
  'use strict';

  const SCAudio = {
    el: null,
    ready: false,
    duration: 0,
    ctx: null,
    analyser: null,
    freq: null,
    localUrl: null,
    _energyAvg: 0,

    init() {
      this.el = new Audio();
      this.el.preload = 'auto';
      this.el.loop = false; // el bucle lo gestiona animation.js (el video dura más que la música)
      this.el.setAttribute('playsinline', '');
      return this;
    },

    /** Intenta cargar una URL. Resuelve true si el audio es reproducible. */
    load(src) {
      return new Promise((resolve) => {
        const el = this.el;
        const done = (ok) => {
          el.removeEventListener('loadedmetadata', onOk);
          el.removeEventListener('error', onErr);
          this.ready = ok;
          this.duration = ok ? el.duration : 0;
          resolve(ok);
        };
        const onOk = () => done(true);
        const onErr = () => done(false);
        el.addEventListener('loadedmetadata', onOk);
        el.addEventListener('error', onErr);
        el.src = src;
        el.load();
      });
    },

    /** Carga un archivo de audio local (File) mediante un object URL. */
    async loadFile(file) {
      if (this.localUrl) URL.revokeObjectURL(this.localUrl);
      this.localUrl = URL.createObjectURL(file);
      return this.load(this.localUrl);
    },

    /** WebAudio para el modo fiesta (pulso visual según la energía de graves). */
    ensureAnalyser() {
      if (this.analyser || !this.ready) return;
      try {
        const AC = global.AudioContext || global.webkitAudioContext;
        if (!AC) return;
        this.ctx = new AC();
        const src = this.ctx.createMediaElementSource(this.el);
        this.analyser = this.ctx.createAnalyser();
        this.analyser.fftSize = 512;
        this.analyser.smoothingTimeConstant = 0.6;
        src.connect(this.analyser);
        this.analyser.connect(this.ctx.destination);
        this.freq = new Uint8Array(this.analyser.frequencyBinCount);
      } catch (e) {
        console.warn('WebAudio no disponible:', e);
        this.analyser = null;
      }
    },

    resumeContext() {
      if (this.ctx && this.ctx.state === 'suspended') this.ctx.resume().catch(() => {});
    },

    /** Pulso 0..1 basado en la energía de graves respecto a su media móvil. */
    pulse() {
      if (!this.analyser) return 0;
      this.analyser.getByteFrequencyData(this.freq);
      let s = 0;
      const n = 12; // ~0-1100 Hz con fftSize 512 a 48 kHz
      for (let i = 1; i <= n; i++) s += this.freq[i];
      const e = s / (n * 255);
      this._energyAvg = this._energyAvg * 0.92 + e * 0.08;
      return Math.max(0, Math.min(1, (e - this._energyAvg) * 6));
    },

    get playing() { return this.ready && !this.el.paused && !this.el.ended; },
    get currentTime() { return this.el.currentTime; },
    set currentTime(t) { try { this.el.currentTime = t; } catch (e) { /* aún sin metadatos */ } },
    play() { if (!this.ready) return Promise.resolve(); this.resumeContext(); return this.el.play(); },
    pause() { if (this.ready) this.el.pause(); },
    set volume(v) { this.el.volume = v; },
    get volume() { return this.el.volume; },
    set muted(m) { this.el.muted = m; },
    get muted() { return this.el.muted; },
  };

  global.SCAudio = SCAudio;
})(window);
