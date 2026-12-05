/* ==========================================================================
   minigames.js — Mécaniques interactives réutilisables
   - Text      : normalisation tolérante des réponses
   - Geo       : distance de Haversine
   - Sound     : sons synthétiques (Web Audio API)
   - MessagePlayer : lecteur audio (fichier MP3 ou mélodie synthétique)
   - ScratchCard   : carte à gratter sur <canvas>
   - RotaryLock    : cadenas à molettes
   - TilePuzzle    : puzzle 3×3 à tuiles permutables
   - buildPuzzleSVG: illustration générée pour le puzzle
   - HotColdRadar  : radar chaud/froid basé sur watchPosition
   ========================================================================== */
(function () {
  'use strict';

  /* ======================================================================
     Texte
     ====================================================================== */
  var ARTICLE_RE = /^(de la|de l|les|le|la|une|un|des|du|l)\s+/;

  function normalize(str) {
    return String(str == null ? '' : str)
      .normalize('NFD').replace(/[̀-ͯ]/g, '')
      .toLowerCase()
      .replace(/œ/g, 'oe').replace(/æ/g, 'ae')
      .replace(/[^a-z0-9]+/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
  }

  function canonical(str) {
    return normalize(str).replace(ARTICLE_RE, '').replace(/ /g, '');
  }

  function matchesAnswer(input, answers) {
    var c = canonical(input);
    if (!c) return false;
    return (answers || []).some(function (a) { return canonical(a) === c; });
  }

  function caesar(text, shift) {
    var s = ((shift % 26) + 26) % 26;
    return String(text).toUpperCase().normalize('NFD').replace(/[̀-ͯ]/g, '')
      .replace(/[A-Z]/g, function (ch) {
        return String.fromCharCode(((ch.charCodeAt(0) - 65 + s) % 26) + 65);
      });
  }

  /* ======================================================================
     Géographie
     ====================================================================== */
  function haversine(lat1, lon1, lat2, lon2) {
    var R = 6371008.8; // rayon terrestre moyen en mètres
    var toRad = function (d) { return d * Math.PI / 180; };
    var dLat = toRad(lat2 - lat1);
    var dLon = toRad(lon2 - lon1);
    var a = Math.sin(dLat / 2) * Math.sin(dLat / 2) +
      Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) *
      Math.sin(dLon / 2) * Math.sin(dLon / 2);
    return 2 * R * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  }

  function clamp(v, min, max) { return Math.min(max, Math.max(min, v)); }

  /* ======================================================================
     Son (Web Audio API)
     iOS exige que le contexte audio soit créé/relancé pendant un geste.
     ====================================================================== */
  var Sound = (function () {
    var ctx = null;

    function getCtx() {
      if (!ctx) {
        var AC = window.AudioContext || window.webkitAudioContext;
        if (!AC) return null;
        try { ctx = new AC(); } catch (e) { return null; }
      }
      if (ctx.state === 'suspended' && ctx.resume) ctx.resume();
      return ctx;
    }

    // À appeler dans un gestionnaire de clic : débloque l’audio sur iOS.
    function unlock() {
      var c = getCtx();
      if (!c) return;
      try {
        var buffer = c.createBuffer(1, 1, 22050);
        var src = c.createBufferSource();
        src.buffer = buffer;
        src.connect(c.destination);
        src.start(0);
      } catch (e) { /* ignoré */ }
    }

    function midiToFreq(m) { return 440 * Math.pow(2, (m - 69) / 12); }

    function tone(c, dest, freq, start, dur, type, vol) {
      var o = c.createOscillator();
      var g = c.createGain();
      o.type = type || 'triangle';
      o.frequency.setValueAtTime(freq, start);
      g.gain.setValueAtTime(0.0001, start);
      g.gain.exponentialRampToValueAtTime(vol || 0.2, start + 0.015);
      g.gain.exponentialRampToValueAtTime(0.0001, start + Math.max(0.1, dur));
      o.connect(g);
      g.connect(dest);
      o.start(start);
      o.stop(start + dur + 0.05);
      return o;
    }

    // Joue une suite de notes [midi, temps]. Renvoie { stop, duration, done }.
    function playSequence(notes, beat, volume) {
      var c = getCtx();
      if (!c) return null;
      beat = beat || 0.4;
      var master = c.createGain();
      master.gain.value = volume == null ? 1 : volume;
      master.connect(c.destination);
      var t = c.currentTime + 0.06;
      var oscs = [];
      notes.forEach(function (n) {
        var d = n[1] * beat;
        if (n[0] > 0) {
          oscs.push(tone(c, master, midiToFreq(n[0]), t, d * 0.95, 'triangle', 0.2));
          oscs.push(tone(c, master, midiToFreq(n[0] + 12), t, d * 0.55, 'sine', 0.045));
        }
        t += d;
      });
      var duration = t - c.currentTime;
      var resolveDone;
      var done = new Promise(function (r) { resolveDone = r; });
      var timer = setTimeout(function () { resolveDone(); master.disconnect(); }, duration * 1000 + 120);
      return {
        duration: duration,
        done: done,
        stop: function () {
          clearTimeout(timer);
          try {
            master.gain.cancelScheduledValues(c.currentTime);
            master.gain.setValueAtTime(master.gain.value, c.currentTime);
            master.gain.linearRampToValueAtTime(0, c.currentTime + 0.08);
          } catch (e) { /* ignoré */ }
          setTimeout(function () {
            oscs.forEach(function (o) { try { o.stop(); } catch (e) { /* déjà arrêté */ } });
            try { master.disconnect(); } catch (e) { /* ignoré */ }
          }, 140);
          resolveDone();
        }
      };
    }

    return {
      unlock: unlock,
      playSequence: playSequence,
      success: function () { playSequence([[72, 1], [76, 1], [79, 1], [84, 2.5]], 0.11, 0.9); },
      error: function () { playSequence([[57, 1], [53, 2]], 0.13, 0.6); },
      arrive: function () { playSequence([[79, 1], [84, 1], [88, 1], [91, 3]], 0.13, 0.9); },
      click: function () {
        var c = getCtx();
        if (!c) return;
        tone(c, c.destination, 1800, c.currentTime, 0.03, 'square', 0.025);
      }
    };
  })();

  // « Joyeux anniversaire » (mélodie traditionnelle du domaine public), en sol majeur.
  var BIRTHDAY_MELODY = [
    [67, 0.75], [67, 0.25], [69, 1], [67, 1], [72, 1], [71, 2],
    [67, 0.75], [67, 0.25], [69, 1], [67, 1], [74, 1], [72, 2],
    [67, 0.75], [67, 0.25], [79, 1], [76, 1], [72, 1], [71, 1], [69, 2],
    [77, 0.75], [77, 0.25], [76, 1], [72, 1], [74, 1], [72, 3]
  ];

  /* ======================================================================
     Lecteur audio personnalisé
     ====================================================================== */
  function MessagePlayer(root, opts) {
    this.root = root;
    this.src = (opts && opts.src) || '';
    this.label = (opts && opts.label) || 'Écouter';
    this.fallback = !this.src;
    this.playing = false;
    this.audio = null;
    this.seq = null;
    this.raf = 0;
    this.build();
  }

  MessagePlayer.prototype.build = function () {
    this.root.classList.add('player');
    this.root.innerHTML =
      '<button type="button" class="player-btn" aria-label="' + this.label + '">' +
      '<svg class="icon player-icon" aria-hidden="true"><use href="#ico-play"></use></svg>' +
      '</button>' +
      '<div class="player-body">' +
      '<span class="player-label">' + this.label + '</span>' +
      '<div class="player-track"><div class="player-progress"></div></div>' +
      '</div>';
    this.btn = this.root.querySelector('.player-btn');
    this.icon = this.root.querySelector('.player-icon use');
    this.bar = this.root.querySelector('.player-progress');
    var self = this;
    this.onClick = function () { self.playing ? self.stop() : self.play(); };
    this.btn.addEventListener('click', this.onClick);
  };

  MessagePlayer.prototype.setPlaying = function (on) {
    this.playing = on;
    this.root.classList.toggle('is-playing', on);
    this.icon.setAttribute('href', on ? '#ico-pause' : '#ico-play');
    if (!on) this.bar.style.transform = 'scaleX(0)';
  };

  MessagePlayer.prototype.play = function () {
    var self = this;
    Sound.unlock();
    if (!this.fallback) {
      if (!this.audio) {
        this.audio = new Audio();
        this.audio.preload = 'auto';
        this.audio.setAttribute('playsinline', '');
        this.audio.addEventListener('ended', function () { self.setPlaying(false); });
        this.audio.addEventListener('timeupdate', function () {
          if (self.audio.duration) {
            self.bar.style.transform = 'scaleX(' + (self.audio.currentTime / self.audio.duration) + ')';
          }
        });
        this.audio.addEventListener('error', function () {
          self.fallback = true;
          if (self.playing) self.playSynth();
        });
        this.audio.src = this.src;
      }
      this.setPlaying(true);
      var p = this.audio.play();
      if (p && p.catch) {
        p.catch(function () {
          self.fallback = true;
          self.playSynth();
        });
      }
      return;
    }
    this.playSynth();
  };

  MessagePlayer.prototype.playSynth = function () {
    var self = this;
    if (this.seq) this.seq.stop();
    var seq = Sound.playSequence(BIRTHDAY_MELODY, 0.42, 1);
    if (!seq) { this.setPlaying(false); return; }
    this.seq = seq;
    this.setPlaying(true);
    var start = performance.now();
    var tick = function () {
      if (!self.playing || self.seq !== seq) return;
      var r = Math.min(1, (performance.now() - start) / (seq.duration * 1000));
      self.bar.style.transform = 'scaleX(' + r + ')';
      if (r < 1) self.raf = requestAnimationFrame(tick);
    };
    this.raf = requestAnimationFrame(tick);
    seq.done.then(function () {
      if (self.seq === seq) { self.seq = null; self.setPlaying(false); }
    });
  };

  MessagePlayer.prototype.stop = function () {
    cancelAnimationFrame(this.raf);
    if (this.audio) { this.audio.pause(); try { this.audio.currentTime = 0; } catch (e) { /* ignoré */ } }
    if (this.seq) { var s = this.seq; this.seq = null; s.stop(); }
    this.setPlaying(false);
  };

  MessagePlayer.prototype.destroy = function () {
    this.stop();
    this.btn.removeEventListener('click', this.onClick);
    if (this.audio) { this.audio.removeAttribute('src'); this.audio.load(); this.audio = null; }
  };

  /* ======================================================================
     Carte à gratter
     Les traits sont mémorisés en coordonnées normalisées (0–1) pour pouvoir
     restaurer l’état exact du grattage après un rechargement.
     ====================================================================== */
  function ScratchCard(canvas, opts) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d', { willReadFrequently: true });
    this.opts = Object.assign({
      brush: 0.11,             // largeur du trait, en proportion de la largeur
      threshold: 0.55,         // proportion grattée déclenchant la révélation
      coverText: 'Grattez ici',
      coverSubtext: '',
      strokes: [],
      onStrokeEnd: null,
      onComplete: null
    }, opts || {});
    this.strokes = Array.isArray(this.opts.strokes) ? this.opts.strokes.slice() : [];
    this.drawing = false;
    this.last = null;
    this.done = false;
    this.w = 0;
    this.h = 0;

    this.onDown = this.onDown.bind(this);
    this.onMove = this.onMove.bind(this);
    this.onUp = this.onUp.bind(this);
    this.resize = this.resize.bind(this);

    canvas.addEventListener('pointerdown', this.onDown);
    canvas.addEventListener('pointermove', this.onMove);
    canvas.addEventListener('pointerup', this.onUp);
    canvas.addEventListener('pointercancel', this.onUp);
    // Empêche les gestes système (loupe, défilement) sur iOS ancien.
    this.preventTouch = function (e) { e.preventDefault(); };
    canvas.addEventListener('touchstart', this.preventTouch, { passive: false });
    canvas.addEventListener('touchmove', this.preventTouch, { passive: false });

    if ('ResizeObserver' in window) {
      this.ro = new ResizeObserver(this.resize);
      this.ro.observe(canvas);
    } else {
      window.addEventListener('resize', this.resize);
    }
    this.resize();
  }

  ScratchCard.prototype.resize = function () {
    var rect = this.canvas.getBoundingClientRect();
    if (!rect.width || !rect.height) return;
    var dpr = Math.min(window.devicePixelRatio || 1, 2.5);
    var w = Math.round(rect.width * dpr);
    var h = Math.round(rect.height * dpr);
    if (w === this.w && h === this.h) return;
    this.w = this.canvas.width = w;
    this.h = this.canvas.height = h;
    this.drawCover();
    this.replay();
  };

  ScratchCard.prototype.drawCover = function () {
    var ctx = this.ctx, w = this.w, h = this.h;
    ctx.globalCompositeOperation = 'source-over';
    var g = ctx.createLinearGradient(0, 0, w, h);
    g.addColorStop(0, '#c9744c');
    g.addColorStop(0.55, '#b8603a');
    g.addColorStop(1, '#cf9a3e');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, w, h);

    // Grain : points pseudo-aléatoires déterministes.
    var seed = 7;
    var rand = function () { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
    var dots = Math.round((w * h) / 260);
    for (var i = 0; i < dots; i++) {
      ctx.fillStyle = rand() > 0.5 ? 'rgba(255,240,220,0.10)' : 'rgba(60,30,15,0.10)';
      ctx.fillRect(rand() * w, rand() * h, 1.6, 1.6);
    }

    // Bordure pointillée intérieure.
    var m = Math.round(Math.min(w, h) * 0.06);
    ctx.setLineDash([Math.max(4, w * 0.012), Math.max(4, w * 0.012)]);
    ctx.lineWidth = Math.max(1.5, w * 0.003);
    ctx.strokeStyle = 'rgba(251,246,238,0.65)';
    ctx.strokeRect(m, m, w - m * 2, h - m * 2);
    ctx.setLineDash([]);

    // Textes.
    ctx.fillStyle = '#fbf6ee';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    var fs = Math.round(Math.min(h * 0.2, w * 0.1));
    ctx.font = 'italic 600 ' + fs + 'px Fraunces, Georgia, serif';
    ctx.fillText(this.opts.coverText, w / 2, h / 2 - (this.opts.coverSubtext ? fs * 0.3 : 0));
    if (this.opts.coverSubtext) {
      ctx.font = '500 ' + Math.round(fs * 0.36) + 'px "DM Sans", system-ui, sans-serif';
      ctx.fillStyle = 'rgba(251,246,238,0.85)';
      ctx.fillText(this.opts.coverSubtext.toUpperCase(), w / 2, h / 2 + fs * 0.62);
    }
    // Petites étoiles décoratives.
    var star = function (x, y, r) {
      ctx.beginPath();
      for (var k = 0; k < 8; k++) {
        var ang = (Math.PI / 4) * k;
        var rr = k % 2 === 0 ? r : r * 0.35;
        ctx.lineTo(x + Math.cos(ang) * rr, y + Math.sin(ang) * rr);
      }
      ctx.closePath();
      ctx.fill();
    };
    ctx.fillStyle = 'rgba(251,246,238,0.8)';
    star(w * 0.16, h * 0.28, fs * 0.22);
    star(w * 0.84, h * 0.72, fs * 0.18);
    star(w * 0.8, h * 0.26, fs * 0.12);
  };

  ScratchCard.prototype.line = function (a, b) {
    var ctx = this.ctx;
    ctx.globalCompositeOperation = 'destination-out';
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.lineWidth = this.opts.brush * this.w;
    ctx.beginPath();
    ctx.moveTo(a[0] * this.w, a[1] * this.h);
    ctx.lineTo(b[0] * this.w + 0.01, b[1] * this.h);
    ctx.stroke();
  };

  ScratchCard.prototype.replay = function () {
    var last = null;
    for (var i = 0; i < this.strokes.length; i++) {
      var pt = this.strokes[i];
      if (!pt) { last = null; continue; }
      this.line(last || pt, pt);
      last = pt;
    }
  };

  ScratchCard.prototype.pos = function (e) {
    var r = this.canvas.getBoundingClientRect();
    return [
      Math.round(clamp((e.clientX - r.left) / r.width, 0, 1) * 1000) / 1000,
      Math.round(clamp((e.clientY - r.top) / r.height, 0, 1) * 1000) / 1000
    ];
  };

  ScratchCard.prototype.record = function (p) {
    if (this.strokes.length < 6000) this.strokes.push(p);
  };

  ScratchCard.prototype.onDown = function (e) {
    if (this.done) return;
    e.preventDefault();
    try { this.canvas.setPointerCapture(e.pointerId); } catch (err) { /* ignoré */ }
    this.drawing = true;
    var p = this.pos(e);
    this.record(p);
    this.line(p, p);
    this.last = p;
  };

  ScratchCard.prototype.onMove = function (e) {
    if (!this.drawing) return;
    e.preventDefault();
    var events = (e.getCoalescedEvents && e.getCoalescedEvents().length) ? e.getCoalescedEvents() : [e];
    for (var i = 0; i < events.length; i++) {
      var p = this.pos(events[i]);
      this.line(this.last, p);
      this.record(p);
      this.last = p;
    }
  };

  ScratchCard.prototype.onUp = function () {
    if (!this.drawing) return;
    this.drawing = false;
    this.last = null;
    this.record(null);
    if (this.opts.onStrokeEnd) this.opts.onStrokeEnd(this.strokes.slice());
    if (this.percent() >= this.opts.threshold) this.reveal();
  };

  ScratchCard.prototype.percent = function () {
    if (!this.w || !this.h) return 0;
    var data = this.ctx.getImageData(0, 0, this.w, this.h).data;
    var clear = 0, total = 0;
    for (var i = 3; i < data.length; i += 4 * 7) {
      total++;
      if (data[i] < 40) clear++;
    }
    return total ? clear / total : 0;
  };

  ScratchCard.prototype.reveal = function () {
    if (this.done) return;
    this.done = true;
    this.canvas.classList.add('is-revealed');
    if (this.opts.onComplete) this.opts.onComplete();
  };

  ScratchCard.prototype.destroy = function () {
    var c = this.canvas;
    c.removeEventListener('pointerdown', this.onDown);
    c.removeEventListener('pointermove', this.onMove);
    c.removeEventListener('pointerup', this.onUp);
    c.removeEventListener('pointercancel', this.onUp);
    c.removeEventListener('touchstart', this.preventTouch);
    c.removeEventListener('touchmove', this.preventTouch);
    if (this.ro) this.ro.disconnect();
    else window.removeEventListener('resize', this.resize);
  };

  /* ======================================================================
     Cadenas rotatif
     ====================================================================== */
  var WHEEL_STEP_PX = 26;

  function RotaryLock(root, opts) {
    this.root = root;
    this.charset = Array.from(opts.charset || '0123456789');
    this.length = opts.length || 4;
    this.onChange = opts.onChange || null;
    var init = Array.isArray(opts.initial) && opts.initial.length === this.length ? opts.initial : null;
    var n = this.charset.length;
    this.values = [];
    for (var i = 0; i < this.length; i++) {
      var v = init ? init[i] : 0;
      this.values.push(typeof v === 'number' && v >= 0 && v < n ? v : 0);
    }
    this.cleanups = [];
    this.build();
  }

  RotaryLock.prototype.charAt = function (idx) {
    var n = this.charset.length;
    return this.charset[((idx % n) + n) % n];
  };

  RotaryLock.prototype.build = function () {
    var self = this;
    var root = this.root;
    root.classList.add('lock');
    root.innerHTML =
      '<svg class="lock-shackle" viewBox="0 0 200 120" aria-hidden="true">' +
      '<path d="M45 120 V70 a55 55 0 0 1 110 0 V120" fill="none" stroke="currentColor" stroke-width="18" stroke-linecap="round"/>' +
      '</svg>' +
      '<div class="lock-body"><div class="lock-wheels"></div>' +
      '<div class="lock-plate" aria-hidden="true"></div></div>';
    var wheels = root.querySelector('.lock-wheels');
    this.wheelEls = [];

    for (var i = 0; i < this.length; i++) {
      (function (i) {
        var wheel = document.createElement('div');
        wheel.className = 'wheel';
        wheel.innerHTML =
          '<button type="button" class="wheel-btn" data-dir="1" aria-label="Molette ' + (i + 1) + ' : suivant">' +
          '<svg class="icon" aria-hidden="true"><use href="#ico-chevron-up"></use></svg></button>' +
          '<div class="wheel-window" tabindex="0" role="spinbutton" aria-label="Molette ' + (i + 1) + '">' +
          '<div class="wheel-strip">' +
          '<span class="wheel-char is-prev"></span><span class="wheel-char is-cur"></span><span class="wheel-char is-next"></span>' +
          '</div></div>' +
          '<button type="button" class="wheel-btn" data-dir="-1" aria-label="Molette ' + (i + 1) + ' : précédent">' +
          '<svg class="icon" aria-hidden="true"><use href="#ico-chevron-down"></use></svg></button>';
        wheels.appendChild(wheel);
        self.wheelEls.push(wheel);

        var btns = wheel.querySelectorAll('.wheel-btn');
        Array.prototype.forEach.call(btns, function (b) {
          var h = function () { self.step(i, parseInt(b.getAttribute('data-dir'), 10)); };
          b.addEventListener('click', h);
          self.cleanups.push(function () { b.removeEventListener('click', h); });
        });

        var win = wheel.querySelector('.wheel-window');
        var lastY = 0, acc = 0, active = false;
        var down = function (e) {
          e.preventDefault();
          active = true; lastY = e.clientY; acc = 0;
          try { win.setPointerCapture(e.pointerId); } catch (err) { /* ignoré */ }
          wheel.classList.add('is-grabbed');
        };
        var move = function (e) {
          if (!active) return;
          e.preventDefault();
          acc += e.clientY - lastY;
          lastY = e.clientY;
          // Glisser vers le bas fait descendre le caractère du haut au centre.
          while (acc >= WHEEL_STEP_PX) { self.step(i, 1); acc -= WHEEL_STEP_PX; }
          while (acc <= -WHEEL_STEP_PX) { self.step(i, -1); acc += WHEEL_STEP_PX; }
        };
        var up = function () { active = false; wheel.classList.remove('is-grabbed'); };
        var key = function (e) {
          if (e.key === 'ArrowUp') { e.preventDefault(); self.step(i, 1); }
          if (e.key === 'ArrowDown') { e.preventDefault(); self.step(i, -1); }
        };
        win.addEventListener('pointerdown', down);
        win.addEventListener('pointermove', move);
        win.addEventListener('pointerup', up);
        win.addEventListener('pointercancel', up);
        win.addEventListener('keydown', key);
        self.cleanups.push(function () {
          win.removeEventListener('pointerdown', down);
          win.removeEventListener('pointermove', move);
          win.removeEventListener('pointerup', up);
          win.removeEventListener('pointercancel', up);
          win.removeEventListener('keydown', key);
        });
        self.renderWheel(i, 0);
      })(i);
    }
  };

  RotaryLock.prototype.renderWheel = function (i, dir) {
    var wheel = this.wheelEls[i];
    var v = this.values[i];
    var chars = wheel.querySelectorAll('.wheel-char');
    chars[0].textContent = this.charAt(v + 1);
    chars[1].textContent = this.charAt(v);
    chars[2].textContent = this.charAt(v - 1);
    var win = wheel.querySelector('.wheel-window');
    win.setAttribute('aria-valuetext', this.charAt(v));
    if (dir) {
      var strip = wheel.querySelector('.wheel-strip');
      strip.classList.remove('roll-up', 'roll-down');
      void strip.offsetWidth; // relance l’animation
      strip.classList.add(dir > 0 ? 'roll-up' : 'roll-down');
    }
  };

  RotaryLock.prototype.step = function (i, delta) {
    if (this.root.classList.contains('is-open')) return;
    var n = this.charset.length;
    this.values[i] = (this.values[i] + delta + n) % n;
    this.renderWheel(i, delta);
    Sound.click();
    if (navigator.vibrate) { try { navigator.vibrate(6); } catch (e) { /* ignoré */ } }
    if (this.onChange) this.onChange(this.values.slice());
  };

  RotaryLock.prototype.getValue = function () {
    var self = this;
    return this.values.map(function (v) { return self.charAt(v); }).join('');
  };

  RotaryLock.prototype.shake = function () {
    this.root.classList.remove('is-wrong');
    void this.root.offsetWidth;
    this.root.classList.add('is-wrong');
  };

  RotaryLock.prototype.open = function () { this.root.classList.add('is-open'); };

  RotaryLock.prototype.destroy = function () {
    this.cleanups.forEach(function (fn) { fn(); });
    this.cleanups = [];
  };

  /* ======================================================================
     Puzzle à tuiles (permutations par toucher ou glisser-déposer)
     ====================================================================== */
  function TilePuzzle(root, opts) {
    this.root = root;
    this.size = opts.size || 3;
    this.n = this.size * this.size;
    this.imageUrl = opts.imageUrl;
    this.onChange = opts.onChange || null;
    this.onSolved = opts.onSolved || null;
    this.order = this.isValidOrder(opts.order) ? opts.order.slice() : this.shuffled();
    this.selected = null;
    this.drag = null;
    this.locked = false;
    this.onDown = this.onDown.bind(this);
    this.onMove = this.onMove.bind(this);
    this.onUp = this.onUp.bind(this);
    this.build();
    if (this.isSolved()) this.finish(true);
  }

  TilePuzzle.prototype.isValidOrder = function (o) {
    if (!Array.isArray(o) || o.length !== this.n) return false;
    var sorted = o.slice().sort(function (a, b) { return a - b; });
    for (var i = 0; i < this.n; i++) if (sorted[i] !== i) return false;
    return true;
  };

  TilePuzzle.prototype.shuffled = function () {
    var o, misplaced;
    do {
      o = [];
      for (var i = 0; i < this.n; i++) o.push(i);
      for (var j = o.length - 1; j > 0; j--) {
        var k = Math.floor(Math.random() * (j + 1));
        var t = o[j]; o[j] = o[k]; o[k] = t;
      }
      misplaced = o.filter(function (v, idx) { return v !== idx; }).length;
    } while (misplaced < this.n - 2);
    return o;
  };

  TilePuzzle.prototype.build = function () {
    var root = this.root;
    root.classList.add('puzzle');
    root.style.setProperty('--size', this.size);
    root.innerHTML = '';
    this.tiles = [];
    for (var pos = 0; pos < this.n; pos++) {
      var b = document.createElement('button');
      b.type = 'button';
      b.className = 'tile';
      b.setAttribute('data-pos', pos);
      b.style.backgroundImage = 'url("' + this.imageUrl + '")';
      b.style.backgroundSize = (this.size * 100) + '% ' + (this.size * 100) + '%';
      root.appendChild(b);
      this.tiles.push(b);
    }
    root.addEventListener('pointerdown', this.onDown);
    root.addEventListener('pointermove', this.onMove);
    root.addEventListener('pointerup', this.onUp);
    root.addEventListener('pointercancel', this.onUp);
    this.paint();
  };

  TilePuzzle.prototype.paint = function () {
    var s = this.size;
    for (var pos = 0; pos < this.n; pos++) {
      var idx = this.order[pos];
      var col = idx % s, row = Math.floor(idx / s);
      var tile = this.tiles[pos];
      tile.style.backgroundPosition = (col * 100 / (s - 1)) + '% ' + (row * 100 / (s - 1)) + '%';
      tile.classList.toggle('is-correct', idx === pos);
      tile.classList.toggle('is-selected', this.selected === pos);
      tile.setAttribute('aria-label', 'Tuile ' + (pos + 1) + (idx === pos ? ', bien placée' : ''));
    }
  };

  TilePuzzle.prototype.tileFromEvent = function (e) {
    var el = e.target && e.target.closest ? e.target.closest('.tile') : null;
    return el && this.root.contains(el) ? parseInt(el.getAttribute('data-pos'), 10) : null;
  };

  TilePuzzle.prototype.onDown = function (e) {
    if (this.locked) return;
    var pos = this.tileFromEvent(e);
    if (pos === null) return;
    e.preventDefault();
    var tile = this.tiles[pos];
    try { tile.setPointerCapture(e.pointerId); } catch (err) { /* ignoré */ }
    this.drag = { from: pos, x: e.clientX, y: e.clientY, moved: false, id: e.pointerId };
    tile.classList.add('is-lifted');
  };

  TilePuzzle.prototype.onMove = function (e) {
    if (!this.drag || e.pointerId !== this.drag.id) return;
    e.preventDefault();
    var dx = e.clientX - this.drag.x, dy = e.clientY - this.drag.y;
    if (!this.drag.moved && Math.hypot(dx, dy) > 10) this.drag.moved = true;
    if (this.drag.moved) {
      this.tiles[this.drag.from].style.transform = 'translate(' + dx + 'px,' + dy + 'px) scale(1.06)';
    }
  };

  TilePuzzle.prototype.onUp = function (e) {
    if (!this.drag || e.pointerId !== this.drag.id) return;
    var d = this.drag;
    this.drag = null;
    var tile = this.tiles[d.from];
    tile.classList.remove('is-lifted');
    tile.style.transform = '';
    if (d.moved) {
      var under = document.elementFromPoint(e.clientX, e.clientY);
      var target = under && under.closest ? under.closest('.tile') : null;
      var to = target && this.root.contains(target) ? parseInt(target.getAttribute('data-pos'), 10) : null;
      this.selected = null;
      if (to !== null && to !== d.from) this.swap(d.from, to);
      else this.paint();
      return;
    }
    // Simple toucher : sélection puis échange.
    if (this.selected === null) {
      this.selected = d.from;
      Sound.click();
      this.paint();
    } else if (this.selected === d.from) {
      this.selected = null;
      this.paint();
    } else {
      var a = this.selected;
      this.selected = null;
      this.swap(a, d.from);
    }
  };

  TilePuzzle.prototype.swap = function (a, b) {
    var t = this.order[a];
    this.order[a] = this.order[b];
    this.order[b] = t;
    this.paint();
    Sound.click();
    if (navigator.vibrate) { try { navigator.vibrate(8); } catch (e) { /* ignoré */ } }
    if (this.onChange) this.onChange(this.order.slice());
    if (this.isSolved()) this.finish(false);
  };

  TilePuzzle.prototype.isSolved = function () {
    return this.order.every(function (v, i) { return v === i; });
  };

  TilePuzzle.prototype.finish = function (silent) {
    this.locked = true;
    this.root.classList.add('is-solved');
    if (!silent && this.onSolved) this.onSolved();
  };

  TilePuzzle.prototype.destroy = function () {
    this.root.removeEventListener('pointerdown', this.onDown);
    this.root.removeEventListener('pointermove', this.onMove);
    this.root.removeEventListener('pointerup', this.onUp);
    this.root.removeEventListener('pointercancel', this.onUp);
  };

  /* ======================================================================
     Illustration SVG du puzzle (générée dynamiquement)
     Chaque zone de la grille 3×3 contient un motif distinct pour que le
     puzzle reste lisible.
     ====================================================================== */
  function escXml(s) {
    return String(s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;' }[c];
    });
  }

  function buildPuzzleSVG(opts) {
    opts = opts || {};
    var title = escXml(opts.title || 'Surprise');
    var subtitle = escXml((opts.subtitle || '').toUpperCase());
    var name = escXml(opts.name || '');
    var rays = '';
    for (var i = 0; i < 12; i++) {
      var a = (Math.PI * 2 / 12) * i;
      rays += '<line x1="' + (470 + Math.cos(a) * 92).toFixed(1) + '" y1="' + (130 + Math.sin(a) * 92).toFixed(1) +
        '" x2="' + (470 + Math.cos(a) * 118).toFixed(1) + '" y2="' + (130 + Math.sin(a) * 118).toFixed(1) + '"/>';
    }
    var svg =
      '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 600 600" width="600" height="600">' +
      '<defs>' +
      '<linearGradient id="bg" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#f6e7cc"/><stop offset="1" stop-color="#e6b98e"/></linearGradient>' +
      '<linearGradient id="vase" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#d9835a"/><stop offset="1" stop-color="#9f4d2c"/></linearGradient>' +
      '<pattern id="dots" width="22" height="22" patternUnits="userSpaceOnUse"><circle cx="4" cy="4" r="1.7" fill="#2b2a28" opacity=".13"/></pattern>' +
      '<clipPath id="vclip"><path d="M262 205 C262 240 220 255 205 300 C185 360 215 425 255 432 L345 432 C385 425 415 360 395 300 C380 255 338 240 338 205 Z"/></clipPath>' +
      '</defs>' +
      '<rect width="600" height="600" fill="url(#bg)"/>' +
      '<rect width="600" height="600" fill="url(#dots)"/>' +
      // fenêtre en arche
      '<path d="M48 300 V140 a82 82 0 0 1 164 0 V300 Z" fill="#8fa58a" opacity=".55"/>' +
      '<path d="M130 58 V300 M48 200 H212" stroke="#fbf6ee" stroke-width="7" opacity=".7"/>' +
      // soleil
      '<circle cx="470" cy="130" r="72" fill="#d39b3a"/>' +
      '<g stroke="#d39b3a" stroke-width="7" stroke-linecap="round">' + rays + '</g>' +
      '<circle cx="470" cy="130" r="40" fill="#e8b85c"/>' +
      // nom
      (name ? '<text x="40" y="44" font-family="Georgia, serif" font-style="italic" font-size="30" fill="#2b2a28">pour ' + name + '</text>' : '') +
      // branches
      '<g fill="none" stroke="#5f7a5c" stroke-width="5" stroke-linecap="round">' +
      '<path d="M300 205 C290 150 260 120 236 92"/><path d="M302 205 C310 140 330 100 360 70"/><path d="M304 205 C330 170 370 150 402 150"/>' +
      '</g>' +
      '<g fill="#5f7a5c">' +
      '<ellipse cx="236" cy="90" rx="20" ry="9" transform="rotate(-35 236 90)"/>' +
      '<ellipse cx="262" cy="128" rx="18" ry="8" transform="rotate(30 262 128)"/>' +
      '<ellipse cx="360" cy="68" rx="20" ry="9" transform="rotate(-60 360 68)"/>' +
      '<ellipse cx="326" cy="118" rx="17" ry="8" transform="rotate(-20 326 118)"/>' +
      '<ellipse cx="404" cy="150" rx="20" ry="9" transform="rotate(10 404 150)"/>' +
      '<ellipse cx="364" cy="160" rx="16" ry="7" transform="rotate(40 364 160)"/>' +
      '</g>' +
      // table
      '<rect x="0" y="432" width="600" height="168" fill="#5f7a5c"/>' +
      '<rect x="0" y="426" width="600" height="12" fill="#2b2a28" opacity=".85"/>' +
      // vase
      '<path d="M262 205 C262 240 220 255 205 300 C185 360 215 425 255 432 L345 432 C385 425 415 360 395 300 C380 255 338 240 338 205 Z" fill="url(#vase)"/>' +
      '<g clip-path="url(#vclip)" fill="none" stroke="#f4ecdf" stroke-width="6" opacity=".85">' +
      '<path d="M180 300 q30 -18 60 0 t60 0 t60 0 t60 0"/><path d="M180 350 q30 18 60 0 t60 0 t60 0 t60 0"/>' +
      '</g>' +
      '<g clip-path="url(#vclip)" fill="#f4ecdf" opacity=".85"><circle cx="270" cy="395" r="7"/><circle cx="300" cy="400" r="7"/><circle cx="330" cy="395" r="7"/></g>' +
      '<ellipse cx="300" cy="205" rx="40" ry="9" fill="#7f3a20"/>' +
      // bol à gauche
      '<path d="M66 392 h112 q0 40 -56 40 q-56 0 -56 -40 Z" fill="#c4673f"/>' +
      '<path d="M80 404 h84" stroke="#f4ecdf" stroke-width="4" stroke-dasharray="6 7"/>' +
      // tasse à droite
      '<path d="M430 364 h92 v38 a28 28 0 0 1 -28 28 h-36 a28 28 0 0 1 -28 -28 Z" fill="#fbf6ee"/>' +
      '<path d="M522 376 a18 18 0 0 1 0 36" fill="none" stroke="#fbf6ee" stroke-width="8"/>' +
      '<path d="M446 384 h60" stroke="#c4673f" stroke-width="5"/>' +
      '<g fill="none" stroke="#2b2a28" stroke-width="4" stroke-linecap="round" opacity=".5">' +
      '<path d="M458 350 q-10 -14 0 -28 t0 -28"/><path d="M484 350 q-10 -14 0 -28 t0 -28"/></g>' +
      // petits cœurs et étoiles
      '<path d="M548 262 c-10 -14 -30 -4 -22 12 l22 20 l22 -20 c8 -16 -12 -26 -22 -12 Z" fill="#c4673f"/>' +
      '<path d="M86 340 l6 14 l14 6 l-14 6 l-6 14 l-6 -14 l-14 -6 l14 -6 Z" fill="#d39b3a"/>' +
      '<path d="M418 252 l4 9 l9 4 l-9 4 l-4 9 l-4 -9 l-9 -4 l9 -4 Z" fill="#2b2a28" opacity=".6"/>' +
      // titre
      '<text x="300" y="518" text-anchor="middle" font-family="Georgia, serif" font-style="italic" font-size="54" fill="#fbf6ee">' + title + '</text>' +
      (subtitle ? '<text x="300" y="566" text-anchor="middle" font-family="Helvetica, Arial, sans-serif" font-size="20" letter-spacing="7" fill="#f4ecdf">' + subtitle + '</text>' : '') +
      '<rect x="10" y="10" width="580" height="580" fill="none" stroke="#2b2a28" stroke-width="3" opacity=".25"/>' +
      '</svg>';
    return 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg);
  }

  /* ======================================================================
     Radar chaud/froid (sans magnétomètre)
     ====================================================================== */
  function HotColdRadar(opts) {
    this.target = opts.target;
    this.radius = opts.radius || 45;
    this.levels = opts.levels;
    this.farDistance = opts.farDistance || 3000;
    this.timeoutMs = opts.timeoutMs || 20000;
    this.onUpdate = opts.onUpdate || function () {};
    this.onUnlock = opts.onUnlock || function () {};
    this.onError = opts.onError || function () {};
    this.watchId = null;
    this.unlocked = false;
    this.prevDistance = null;
  }

  HotColdRadar.prototype.levelFor = function (d) {
    for (var i = 0; i < this.levels.length; i++) {
      if (d <= this.levels[i].max) return this.levels[i];
    }
    return this.levels[this.levels.length - 1];
  };

  // 0 = glacial, 1 = sur place (échelle logarithmique, plus parlante à pied).
  HotColdRadar.prototype.heat = function (d) {
    var r = Math.max(1, this.radius);
    var v = Math.log(Math.max(d, r) / r) / Math.log(this.farDistance / r);
    return 1 - clamp(v, 0, 1);
  };

  HotColdRadar.prototype.start = function () {
    var self = this;
    if (!('geolocation' in navigator)) {
      this.onError({ code: 'unsupported' });
      return false;
    }
    if (this.watchId !== null) return true;
    this.watchId = navigator.geolocation.watchPosition(
      function (pos) { self.handle(pos); },
      function (err) { self.onError(err); },
      { enableHighAccuracy: true, maximumAge: 0, timeout: this.timeoutMs }
    );
    return true;
  };

  HotColdRadar.prototype.handle = function (pos) {
    if (this.unlocked) return;
    var c = pos.coords;
    var d = haversine(c.latitude, c.longitude, this.target.lat, this.target.lng);
    var trend = 0;
    if (this.prevDistance !== null) {
      var delta = this.prevDistance - d;
      if (delta > 6) trend = 1;
      else if (delta < -6) trend = -1;
    }
    if (this.prevDistance === null || Math.abs(this.prevDistance - d) > 6) this.prevDistance = d;
    this.onUpdate({
      distance: d,
      accuracy: c.accuracy,
      level: this.levelFor(d),
      heat: this.heat(d),
      trend: trend,
      timestamp: pos.timestamp
    });
    if (d <= this.radius) this.unlock();
  };

  HotColdRadar.prototype.unlock = function () {
    if (this.unlocked) return;
    this.unlocked = true;
    this.stop();
    this.onUnlock();
  };

  HotColdRadar.prototype.stop = function () {
    if (this.watchId !== null && navigator.geolocation) {
      navigator.geolocation.clearWatch(this.watchId);
    }
    this.watchId = null;
  };

  HotColdRadar.prototype.restart = function () {
    if (this.unlocked) return;
    this.stop();
    this.start();
  };

  window.MiniGames = {
    normalize: normalize,
    canonical: canonical,
    matchesAnswer: matchesAnswer,
    caesar: caesar,
    haversine: haversine,
    clamp: clamp,
    Sound: Sound,
    MessagePlayer: MessagePlayer,
    ScratchCard: ScratchCard,
    RotaryLock: RotaryLock,
    TilePuzzle: TilePuzzle,
    buildPuzzleSVG: buildPuzzleSVG,
    HotColdRadar: HotColdRadar
  };
})();
