/* El Semáforo Chapín — app.js
 * Interfaz: carga de datos, controles, tooltip, contadores, frases, temas,
 * pantalla completa, modo presentación, exportación PNG y compartir.
 */
(function () {
  'use strict';

  const AUDIO_SRC = 'assets/audio/semaforo-chapin.mp3';
  const FRASES = [
    'Guatemala en modo aleatorio.',
    'El semáforo que nadie pidió.',
    '340 municipios intentando ponerse de acuerdo.',
    'No sabemos qué estamos midiendo, pero se ve bonito.',
    'Cuando el grupo de WhatsApp se sale de control.',
  ];
  const NOMBRES = { v: 'Todo tranquilo', a: 'Ahí vamos', r: 'Se puso intenso' };

  const $ = (id) => document.getElementById(id);
  const root = document.documentElement;
  const body = document.body;
  const params = new URLSearchParams(location.search);

  const store = {
    get(k) { try { return localStorage.getItem('sc:' + k); } catch (e) { return null; } },
    set(k, v) { try { localStorage.setItem('sc:' + k, v); } catch (e) { /* sin almacenamiento */ } },
  };

  function fmt(t) {
    t = Math.max(0, t);
    const m = Math.floor(t / 60), s = Math.floor(t % 60);
    return m + ':' + String(s).padStart(2, '0');
  }

  let toastTimer = 0;
  function toast(msg) {
    const el = $('toast');
    el.textContent = msg;
    el.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => (el.hidden = true), 2400);
  }

  function setPressed(btn, on) { btn.setAttribute('aria-pressed', on ? 'true' : 'false'); }
  function fillRange(input) {
    const p = ((input.value - input.min) / (input.max - input.min)) * 100;
    input.style.setProperty('--fill', p + '%');
  }

  // ---------------------------------------------------------------- tema
  function applyTheme(theme) {
    root.dataset.theme = theme;
    document.querySelector('meta[name=theme-color]').setAttribute('content', theme === 'light' ? '#f6f4ef' : '#0f1115');
  }
  const initialTheme = params.get('tema') || store.get('tema') ||
    (matchMedia('(prefers-color-scheme: light)').matches ? 'light' : 'dark');
  applyTheme(initialTheme === 'claro' ? 'light' : initialTheme === 'oscuro' ? 'dark' : initialTheme);

  // ---------------------------------------------------------------- frases
  let fraseIdx = 0, fraseTimer = 0;
  function nextFrase() {
    const el = $('phrase');
    el.classList.add('hide');
    setTimeout(() => {
      el.textContent = FRASES[fraseIdx++ % FRASES.length];
      el.classList.remove('hide');
    }, 500);
  }
  function setPhrases(on) {
    body.classList.toggle('no-phrases', !on);
    setPressed($('btnPhrases'), on);
    clearInterval(fraseTimer);
    if (on) { nextFrase(); fraseTimer = setInterval(nextFrase, 7000); }
    store.set('frases', on ? '1' : '0');
  }

  // ---------------------------------------------------------------- arranque
  async function main() {
    let geo, tl;
    try {
      [geo, tl] = await Promise.all([
        fetch('data/municipios.geojson').then((r) => { if (!r.ok) throw new Error(r.status); return r.json(); }),
        fetch('data/timeline.json').then((r) => { if (!r.ok) throw new Error(r.status); return r.json(); }),
      ]);
    } catch (e) {
      $('loading').textContent = 'No se pudieron cargar los datos del mapa.';
      console.error(e);
      return;
    }

    SCMap.init($('map'), geo);
    SCAudio.init();
    const audioOk = await SCAudio.load(AUDIO_SRC);
    if (!audioOk) $('audioLocal').hidden = false;

    const anim = SCAnim.init(tl, SCAudio, SCMap);
    $('loading').remove();
    $('tDur').textContent = fmt(anim.duration);

    const tipEl = $('tooltip');
    const tip = { el: null, x: 0, y: 0 };

    // contadores + lámpara
    const lamp = document.querySelector('.lamp');
    anim.onStep = (k, state) => {
      const c = SCMap.count(state);
      $('nV').textContent = c.v; $('nA').textContent = c.a; $('nR').textContent = c.r;
      const top = c.r >= c.a && c.r >= c.v ? 'r' : c.a >= c.v ? 'a' : 'v';
      lamp.className = 'lamp on-' + top;
      if (tip.el) showTip(tip.el, tip.x, tip.y);
    };
    let dragging = false;
    const prog = $('progress');
    anim.onTick = (t) => {
      $('tCur').textContent = fmt(t);
      if (!dragging) { prog.value = Math.round((t / anim.duration) * 1000); fillRange(prog); }
      if (anim.party && anim.playing) {
        const p = SCAudio.pulse();
        $('map').style.setProperty('--pulse', p.toFixed(3));
      }
    };
    anim.onEnd = () => body.classList.remove('playing');
    anim.render(0, true);

    // ------------------------------------------------ reproducción
    const startBtn = $('btnStart');
    const syncPlaying = () => body.classList.toggle('playing', anim.playing);
    async function togglePlay() {
      startBtn.hidden = true;
      if (anim.party) SCAudio.ensureAnalyser();
      await anim.toggle();
      syncPlaying();
    }
    $('btnPlay').addEventListener('click', togglePlay);
    startBtn.addEventListener('click', togglePlay);
    $('btnRestart').addEventListener('click', async () => { startBtn.hidden = true; await anim.restart(); syncPlaying(); });

    prog.addEventListener('input', () => {
      dragging = true;
      fillRange(prog);
      const t = (prog.value / 1000) * anim.duration;
      $('tCur').textContent = fmt(t);
      anim.seek(t);
    });
    prog.addEventListener('change', () => { dragging = false; });

    // volumen / silencio
    const vol = $('volume');
    const savedVol = parseFloat(store.get('vol'));
    if (!isNaN(savedVol)) vol.value = savedVol;
    SCAudio.volume = +vol.value; fillRange(vol);
    vol.addEventListener('input', () => {
      SCAudio.volume = +vol.value; fillRange(vol); store.set('vol', vol.value);
      if (SCAudio.muted && +vol.value > 0) setMuted(false);
    });
    function setMuted(m) { SCAudio.muted = m; body.classList.toggle('muted', m); }
    $('btnMute').addEventListener('click', () => setMuted(!SCAudio.muted));
    // iOS ignora audio.volume: el botón de silencio sí funciona.

    // audio local
    $('audioFile').addEventListener('change', async (e) => {
      const f = e.target.files && e.target.files[0];
      if (!f) return;
      const wasPlaying = anim.playing;
      const t = anim.time();
      anim.pause();
      const ok = await SCAudio.loadFile(f);
      if (ok) {
        $('audioLocal').hidden = true;
        toast('Música cargada: ' + f.name);
        anim.seek(t);
        if (wasPlaying) { await anim.play(); syncPlaying(); }
      } else {
        toast('No se pudo leer ese archivo de audio.');
      }
    });

    // modos
    const loopBtn = $('btnLoop');
    loopBtn.addEventListener('click', () => { anim.loop = !anim.loop; setPressed(loopBtn, anim.loop); });

    const partyBtn = $('btnParty');
    function setParty(on) {
      anim.setParty(on);
      body.classList.toggle('party', on);
      setPressed(partyBtn, on);
      if (on) SCAudio.ensureAnalyser();
      if (!on) $('map').style.removeProperty('--pulse');
    }
    partyBtn.addEventListener('click', () => setParty(!anim.party));

    $('btnPhrases').addEventListener('click', () => setPhrases(body.classList.contains('no-phrases')));
    $('btnTheme').addEventListener('click', () => {
      const t = root.dataset.theme === 'light' ? 'dark' : 'light';
      applyTheme(t); store.set('tema', t);
    });

    // pantalla completa / presentación
    const canFS = !!(document.documentElement.requestFullscreen || document.documentElement.webkitRequestFullscreen);
    function toggleFullscreen() {
      const d = document;
      if (d.fullscreenElement || d.webkitFullscreenElement) {
        (d.exitFullscreen || d.webkitExitFullscreen).call(d);
      } else if (canFS) {
        const el = document.documentElement;
        (el.requestFullscreen || el.webkitRequestFullscreen).call(el);
      } else {
        // iPhone no permite pantalla completa de la página: usar modo presentación.
        setPresentation(true);
        toast('Tu navegador no permite pantalla completa; activé el modo presentación.');
      }
    }
    $('btnFull').addEventListener('click', toggleFullscreen);

    let exitTimer = 0;
    function setPresentation(on) {
      body.classList.toggle('presentacion', on);
      hideTip();
      if (on) flashExit();
    }
    function flashExit() {
      body.classList.add('show-exit');
      clearTimeout(exitTimer);
      exitTimer = setTimeout(() => body.classList.remove('show-exit'), 2200);
    }
    $('btnPres').addEventListener('click', () => {
      setPresentation(true);
      if (!anim.playing) togglePlay();
    });
    $('btnExitPres').addEventListener('click', () => setPresentation(false));
    document.addEventListener('pointermove', () => { if (body.classList.contains('presentacion')) flashExit(); });
    document.addEventListener('pointerdown', () => { if (body.classList.contains('presentacion')) flashExit(); });

    // exportar PNG
    $('btnPng').addEventListener('click', async () => {
      toast('Generando PNG…');
      try {
        const blob = await SCMap.exportPNG({
          width: 3840,
          title: 'El Semáforo Chapín',
          subtitle: 'Guatemala, 340 municipios y cero explicaciones. · ' + fmt(anim.time()),
          footer: 'Proyecto artístico y humorístico. No representa alertas oficiales ni información epidemiológica vigente.',
          dark: root.dataset.theme !== 'light',
        });
        const a = document.createElement('a');
        a.href = URL.createObjectURL(blob);
        a.download = 'semaforo-chapin-' + Math.floor(anim.time()) + 's.png';
        document.body.appendChild(a);
        a.click();
        setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
        toast('PNG listo (3840 px)');
      } catch (e) {
        console.error(e);
        toast('No se pudo exportar el PNG.');
      }
    });

    // compartir
    $('btnShare').addEventListener('click', async () => {
      const u = new URL(location.href);
      u.search = '';
      const t = Math.floor(anim.time());
      if (t > 0) u.searchParams.set('t', t);
      if (anim.party) u.searchParams.set('fiesta', '1');
      const url = u.toString();
      const data = { title: 'El Semáforo Chapín', text: 'Guatemala, 340 municipios y cero explicaciones.', url };
      try {
        if (navigator.share) { await navigator.share(data); return; }
      } catch (e) { if (e && e.name === 'AbortError') return; }
      try {
        await navigator.clipboard.writeText(url);
        toast('Enlace copiado');
      } catch (e) {
        prompt('Copia este enlace:', url);
      }
    });

    // ------------------------------------------------ tooltip
    const colorVar = { v: 'var(--c-v)', a: 'var(--c-a)', r: 'var(--c-r)' };
    function showTip(el, x, y) {
      if (tip.el && tip.el !== el) tip.el.classList.remove('hover');
      tip.el = el; tip.x = x; tip.y = y;
      SCMap.hovered = el;
      el.classList.add('hover');
      const c = SCMap.colorOf(el);
      tipEl.innerHTML = '';
      const b = document.createElement('b'); b.textContent = el.dataset.municipio;
      const s = document.createElement('small'); s.textContent = el.dataset.departamento + ' · cód. ' + el.dataset.codigo;
      tipEl.append(b, s);
      if (c) {
        const st = document.createElement('div'); st.className = 'st';
        const i = document.createElement('i'); i.style.background = colorVar[c];
        st.append(i, document.createTextNode(NOMBRES[c]));
        tipEl.append(st);
      }
      tipEl.hidden = false;
      const r = tipEl.getBoundingClientRect();
      let left = x + 14, top = y + 14;
      if (left + r.width > innerWidth - 8) left = x - r.width - 14;
      if (top + r.height > innerHeight - 8) top = y - r.height - 14;
      tipEl.style.left = Math.max(8, left) + 'px';
      tipEl.style.top = Math.max(8, top) + 'px';
    }
    function hideTip() {
      if (tip.el) tip.el.classList.remove('hover');
      tip.el = null; SCMap.hovered = null;
      tipEl.hidden = true;
    }
    const svg = $('map');
    svg.addEventListener('pointermove', (e) => {
      if (e.pointerType === 'touch') return;
      const el = e.target.closest('path.m');
      if (el) showTip(el, e.clientX, e.clientY); else hideTip();
    });
    svg.addEventListener('pointerleave', (e) => { if (e.pointerType !== 'touch') hideTip(); });
    svg.addEventListener('click', (e) => {
      const el = e.target.closest('path.m');
      if (el && tip.el !== el) showTip(el, e.clientX, e.clientY); else hideTip();
    });
    document.addEventListener('pointerdown', (e) => { if (!e.target.closest('#map')) hideTip(); });

    // ------------------------------------------------ teclado
    document.addEventListener('keydown', (e) => {
      if (e.target.tagName === 'INPUT' && e.target.type !== 'range') return;
      if (e.altKey || e.ctrlKey || e.metaKey) return;
      switch (e.key) {
        case ' ': case 'k': e.preventDefault(); togglePlay(); break;
        case 'r': case 'R': $('btnRestart').click(); break;
        case 'm': case 'M': $('btnMute').click(); break;
        case 'f': case 'F': toggleFullscreen(); break;
        case 'p': case 'P': setPresentation(!body.classList.contains('presentacion')); break;
        case 'Escape': setPresentation(false); break;
        case 'ArrowRight': if (e.target !== prog) { anim.seek(anim.time() + 5); } break;
        case 'ArrowLeft': if (e.target !== prog) { anim.seek(anim.time() - 5); } break;
        default: break;
      }
    });

    document.addEventListener('visibilitychange', () => {
      if (!document.hidden && anim.playing) anim.render(anim.time(), true);
    });

    // ------------------------------------------------ parámetros de URL
    setPhrases(params.get('frases') ? params.get('frases') !== '0' : store.get('frases') !== '0');
    if (params.get('fiesta') === '1') setParty(true);
    if (params.get('bucle') === '0') { anim.loop = false; setPressed(loopBtn, false); }
    const t0 = parseFloat(params.get('t'));
    if (!isNaN(t0)) anim.seek(t0);
    if (params.get('presentacion') === '1') setPresentation(true);

    // Los navegadores bloquean el audio sin un gesto: mostrar botón de inicio.
    startBtn.hidden = false;

    // depuración / pruebas
    window.SC = { anim, map: SCMap, audio: SCAudio, tl };
  }

  main();
})();
