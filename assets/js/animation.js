/* El Semáforo Chapín — animation.js
 * Reproduce la cronología extraída del video original (data/timeline.json).
 *
 * Reloj maestro: audio.currentTime. El video original dura ~186 s pero su
 * música termina a los ~172 s; los últimos segundos del video siguen cambiando
 * colores en silencio. Para conservar esa duración, al terminar la música el
 * reloj continúa con performance.now() hasta el final de la cronología y, en
 * modo bucle, vuelve a 0 y reinicia la música. Sin audio, todo el reloj es
 * performance.now().
 */
(function (global) {
  'use strict';

  const SCAnim = {
    tl: null,
    duration: 0,
    audio: null,
    map: null,
    playing: false,
    loop: true,
    party: false,
    step: -1,
    // reloj de respaldo (cola silenciosa o sin audio)
    _fallbackBase: 0,
    _fallbackStart: 0,
    _useFallback: false,
    _raf: 0,
    _partyState: null,
    onStep: null,   // callback(stepIndex, state)
    onTick: null,   // callback(time)
    onEnd: null,

    init(timeline, audio, map) {
      this.tl = timeline;
      this.audio = audio;
      this.map = map;
      this.duration = timeline.duracion_video;
      this.offset = timeline.desfase_audio || 0;
      map.setOrder(timeline.ids);
      this.render(0, true);
      return this;
    },

    get audioEnd() {
      return this.audio && this.audio.ready ? this.audio.duration + this.offset : 0;
    },

    /** Tiempo actual de la cronología (segundos). */
    time() {
      if (!this._useFallback && this.audio && this.audio.ready) {
        return this.audio.currentTime + this.offset;
      }
      if (!this.playing) return this._fallbackBase;
      return this._fallbackBase + (performance.now() - this._fallbackStart) / 1000;
    },

    stepAt(t) {
      // búsqueda binaria del último cambio con tiempo <= t
      const ts = this.tl.t;
      let lo = 0, hi = ts.length - 1;
      if (t < ts[0]) return 0;
      while (lo < hi) {
        const mid = (lo + hi + 1) >> 1;
        if (ts[mid] <= t) lo = mid; else hi = mid - 1;
      }
      return lo;
    },

    stateFor(step) {
      return this.tl.mapas[this.tl.seq[step]];
    },

    randomState() {
      const n = this.tl.ids.length, c = 'var';
      let s = '';
      for (let i = 0; i < n; i++) s += c[(Math.random() * 3) | 0];
      return s;
    },

    render(t, force) {
      const k = this.stepAt(t);
      if (k !== this.step || force) {
        const changed = k !== this.step;
        this.step = k;
        let state;
        if (this.party) {
          // Modo fiesta: colores aleatorios en cada golpe del ritmo original.
          if (changed || !this._partyState) this._partyState = this.randomState();
          state = this._partyState;
        } else {
          state = this.stateFor(k);
        }
        this.map.apply(state);
        if (this.onStep) this.onStep(k, state);
      }
      if (this.onTick) this.onTick(t);
    },

    _loop() {
      this._raf = 0;
      if (!this.playing) return;
      let t = this.time();

      // ¿terminó la música? continuar en silencio hasta el final del video
      if (!this._useFallback && this.audio.ready && (this.audio.el.ended || t >= this.audioEnd - 0.03) && this.audioEnd < this.duration) {
        this._startFallback(Math.max(t, this.audioEnd));
        t = this.time();
      }
      if (t >= this.duration) {
        if (this.loop) {
          this.seek(0);
          this._playAudioFrom(0);
          t = 0;
        } else {
          this.pause();
          this.seek(this.duration - 0.001);
          if (this.onEnd) this.onEnd();
          return;
        }
      }
      this.render(t);
      this._raf = requestAnimationFrame(() => this._loop());
    },

    _startFallback(base) {
      this._useFallback = true;
      this._fallbackBase = base;
      this._fallbackStart = performance.now();
    },

    _playAudioFrom(t) {
      if (!this.audio.ready) return Promise.resolve();
      const at = t - this.offset;
      if (at >= 0 && at < this.audio.duration - 0.05) {
        this._useFallback = false;
        this.audio.currentTime = at;
        return this.audio.play().catch((e) => { console.warn(e); this._startFallback(t); });
      }
      this.audio.pause();
      this._startFallback(t);
      return Promise.resolve();
    },

    play() {
      if (this.playing) return Promise.resolve();
      this.playing = true;
      const t = this._useFallback || !this.audio.ready ? this._fallbackBase : this.time();
      const p = this.audio.ready ? this._playAudioFrom(t) : (this._startFallback(t), Promise.resolve());
      if (!this._raf) this._raf = requestAnimationFrame(() => this._loop());
      return p;
    },

    pause() {
      if (!this.playing) return;
      const t = this.time();
      this.playing = false;
      this.audio.pause();
      this._fallbackBase = t;
      if (this._raf) cancelAnimationFrame(this._raf), (this._raf = 0);
      this.render(t);
    },

    toggle() { return this.playing ? (this.pause(), Promise.resolve()) : this.play(); },

    seek(t) {
      t = Math.max(0, Math.min(this.duration - 0.001, t));
      this._fallbackBase = t;
      this._fallbackStart = performance.now();
      if (this.audio.ready) {
        const at = t - this.offset;
        if (at >= 0 && at < this.audio.duration - 0.05) {
          this._useFallback = false;
          this.audio.currentTime = at;
          if (this.playing && this.audio.el.paused) this.audio.play().catch(() => {});
        } else {
          this.audio.pause();
          this._useFallback = true;
        }
      } else {
        this._useFallback = true;
      }
      this.render(t, true);
    },

    restart() {
      this.seek(0);
      if (!this.playing) return this.play();
      return Promise.resolve();
    },

    setParty(on) {
      this.party = !!on;
      this._partyState = null;
      this.render(this.time(), true);
    },
  };

  global.SCAnim = SCAnim;
})(window);
