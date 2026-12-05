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
   - Stickers, InkReveal (encre invisible), LetterDecoder (calque troué),
     Constellation, analyzeColor (mission couleur), DrawingPad,
     MorsePlayer, ShakeDeveloper (secouer), BlowDetector (souffle),
     buildMapSVG (carte qui se dessine)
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

    // Bruit filtré (papier, cire, souffle…) : aucun fichier son nécessaire.
    function noise(dur, freq, q, vol, filterType, shape) {
      var c = getCtx();
      if (!c) return;
      var len = Math.max(1, Math.floor(c.sampleRate * dur));
      var buf = c.createBuffer(1, len, c.sampleRate);
      var d = buf.getChannelData(0);
      for (var i = 0; i < len; i++) {
        var t = i / len;
        d[i] = (Math.random() * 2 - 1) * (shape ? shape(t) : (1 - t));
      }
      var src = c.createBufferSource();
      src.buffer = buf;
      var f = c.createBiquadFilter();
      f.type = filterType || 'bandpass';
      f.frequency.value = freq;
      f.Q.value = q;
      var g = c.createGain();
      g.gain.value = vol;
      src.connect(f);
      f.connect(g);
      g.connect(c.destination);
      src.start();
    }

    return {
      ctx: getCtx,
      unlock: unlock,
      playSequence: playSequence,
      paper: function () {
        noise(0.42, 2400, 0.7, 0.55, 'bandpass', function (t) {
          return Math.pow(1 - t, 1.6) * (0.55 + 0.45 * Math.abs(Math.sin(t * 28)));
        });
      },
      crack: function () {
        noise(0.2, 1100, 1.4, 1, 'lowpass', function (t) { return Math.pow(1 - t, 3); });
        setTimeout(function () {
          noise(0.12, 2200, 2, 0.6, 'bandpass', function (t) { return Math.pow(1 - t, 4); });
        }, 70);
      },
      puff: function () {
        noise(0.5, 700, 0.5, 0.45, 'lowpass', function (t) { return Math.sin(Math.PI * t) * (1 - t); });
      },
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

  // Taille de mise en page (clientWidth) : insensible aux transformations CSS
  // comme l’animation de page tournée.
  function layoutSize(el) { return { width: el.clientWidth, height: el.clientHeight }; }

  ScratchCard.prototype.resize = function () {
    var rect = layoutSize(this.canvas);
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
    g.addColorStop(0, '#eab196');
    g.addColorStop(0.55, '#e29578');
    g.addColorStop(1, '#f0cd8c');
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
    ctx.fillStyle = '#6b4436';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    var fs = Math.round(Math.min(h * 0.2, w * 0.1));
    ctx.font = 'italic 600 ' + fs + 'px Fraunces, Georgia, serif';
    ctx.fillText(this.opts.coverText, w / 2, h / 2 - (this.opts.coverSubtext ? fs * 0.3 : 0));
    if (this.opts.coverSubtext) {
      ctx.font = '500 ' + Math.round(fs * 0.36) + 'px "DM Sans", system-ui, sans-serif';
      ctx.fillStyle = 'rgba(107,68,54,0.75)';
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
    ctx.fillStyle = 'rgba(255,250,243,0.9)';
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
      '<linearGradient id="bg" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#fbefdc"/><stop offset="1" stop-color="#f1d3b8"/></linearGradient>' +
      '<linearGradient id="vase" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#eaa98c"/><stop offset="1" stop-color="#c9785e"/></linearGradient>' +
      '<pattern id="dots" width="22" height="22" patternUnits="userSpaceOnUse"><circle cx="4" cy="4" r="1.7" fill="#2b2a28" opacity=".13"/></pattern>' +
      '<clipPath id="vclip"><path d="M262 205 C262 240 220 255 205 300 C185 360 215 425 255 432 L345 432 C385 425 415 360 395 300 C380 255 338 240 338 205 Z"/></clipPath>' +
      '</defs>' +
      '<rect width="600" height="600" fill="url(#bg)"/>' +
      '<rect width="600" height="600" fill="url(#dots)"/>' +
      // fenêtre en arche
      '<path d="M48 300 V140 a82 82 0 0 1 164 0 V300 Z" fill="#a9c5a6" opacity=".55"/>' +
      '<path d="M130 58 V300 M48 200 H212" stroke="#fbf6ee" stroke-width="7" opacity=".7"/>' +
      // soleil
      '<circle cx="470" cy="130" r="72" fill="#eac07a"/>' +
      '<g stroke="#eac07a" stroke-width="7" stroke-linecap="round">' + rays + '</g>' +
      '<circle cx="470" cy="130" r="40" fill="#f3d39b"/>' +
      // nom
      (name ? '<text x="40" y="44" font-family="Georgia, serif" font-style="italic" font-size="30" fill="#2b2a28">pour ' + name + '</text>' : '') +
      // branches
      '<g fill="none" stroke="#6d8c69" stroke-width="5" stroke-linecap="round">' +
      '<path d="M300 205 C290 150 260 120 236 92"/><path d="M302 205 C310 140 330 100 360 70"/><path d="M304 205 C330 170 370 150 402 150"/>' +
      '</g>' +
      '<g fill="#6d8c69">' +
      '<ellipse cx="236" cy="90" rx="20" ry="9" transform="rotate(-35 236 90)"/>' +
      '<ellipse cx="262" cy="128" rx="18" ry="8" transform="rotate(30 262 128)"/>' +
      '<ellipse cx="360" cy="68" rx="20" ry="9" transform="rotate(-60 360 68)"/>' +
      '<ellipse cx="326" cy="118" rx="17" ry="8" transform="rotate(-20 326 118)"/>' +
      '<ellipse cx="404" cy="150" rx="20" ry="9" transform="rotate(10 404 150)"/>' +
      '<ellipse cx="364" cy="160" rx="16" ry="7" transform="rotate(40 364 160)"/>' +
      '</g>' +
      // table
      '<rect x="0" y="432" width="600" height="168" fill="#6d8c69"/>' +
      '<rect x="0" y="426" width="600" height="12" fill="#2b2a28" opacity=".85"/>' +
      // vase
      '<path d="M262 205 C262 240 220 255 205 300 C185 360 215 425 255 432 L345 432 C385 425 415 360 395 300 C380 255 338 240 338 205 Z" fill="url(#vase)"/>' +
      '<g clip-path="url(#vclip)" fill="none" stroke="#f4ecdf" stroke-width="6" opacity=".85">' +
      '<path d="M180 300 q30 -18 60 0 t60 0 t60 0 t60 0"/><path d="M180 350 q30 18 60 0 t60 0 t60 0 t60 0"/>' +
      '</g>' +
      '<g clip-path="url(#vclip)" fill="#f4ecdf" opacity=".85"><circle cx="270" cy="395" r="7"/><circle cx="300" cy="400" r="7"/><circle cx="330" cy="395" r="7"/></g>' +
      '<ellipse cx="300" cy="205" rx="40" ry="9" fill="#a85e46"/>' +
      // bol à gauche
      '<path d="M66 392 h112 q0 40 -56 40 q-56 0 -56 -40 Z" fill="#e29578"/>' +
      '<path d="M80 404 h84" stroke="#f4ecdf" stroke-width="4" stroke-dasharray="6 7"/>' +
      // tasse à droite
      '<path d="M430 364 h92 v38 a28 28 0 0 1 -28 28 h-36 a28 28 0 0 1 -28 -28 Z" fill="#fbf6ee"/>' +
      '<path d="M522 376 a18 18 0 0 1 0 36" fill="none" stroke="#fbf6ee" stroke-width="8"/>' +
      '<path d="M446 384 h60" stroke="#e29578" stroke-width="5"/>' +
      '<g fill="none" stroke="#2b2a28" stroke-width="4" stroke-linecap="round" opacity=".5">' +
      '<path d="M458 350 q-10 -14 0 -28 t0 -28"/><path d="M484 350 q-10 -14 0 -28 t0 -28"/></g>' +
      // petits cœurs et étoiles
      '<path d="M548 262 c-10 -14 -30 -4 -22 12 l22 20 l22 -20 c8 -16 -12 -26 -22 -12 Z" fill="#e29578"/>' +
      '<path d="M86 340 l6 14 l14 6 l-14 6 l-6 14 l-6 -14 l-14 -6 l14 -6 Z" fill="#eac07a"/>' +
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

  /* ======================================================================
     Utilitaires partagés
     ====================================================================== */
  function seeded(seed) {
    var s = Math.abs(seed | 0) % 2147483647;
    if (s <= 0) s += 2147483646;
    return function () { s = (s * 16807) % 2147483647; return (s - 1) / 2147483646; };
  }

  function hashString(str) {
    var h = 0;
    for (var i = 0; i < str.length; i++) h = (h * 31 + str.charCodeAt(i)) | 0;
    return Math.abs(h) + 1;
  }

  function wrapLines(ctx, text, maxW) {
    var out = [];
    String(text).split('\n').forEach(function (para) {
      var words = para.split(/\s+/);
      var line = '';
      words.forEach(function (w) {
        var test = line ? line + ' ' + w : w;
        if (ctx.measureText(test).width > maxW && line) { out.push(line); line = w; }
        else line = test;
      });
      out.push(line);
    });
    return out;
  }

  function relPos(el, e) {
    var r = el.getBoundingClientRect();
    return [clamp((e.clientX - r.left) / r.width, 0, 1), clamp((e.clientY - r.top) / r.height, 0, 1)];
  }

  function blockTouch(el) {
    var h = function (e) { e.preventDefault(); };
    el.addEventListener('touchstart', h, { passive: false });
    el.addEventListener('touchmove', h, { passive: false });
    return function () {
      el.removeEventListener('touchstart', h);
      el.removeEventListener('touchmove', h);
    };
  }

  /* ======================================================================
     Stickers (SVG « découpés » avec contour blanc)
     ====================================================================== */
  var STICKER_ART = {
    cup: [
      { d: 'M14 80 H76 C74 86 66 88 45 88 C24 88 16 86 14 80 Z', fill: '#a9c5a6' },
      { d: 'M68 44 C80 44 82 62 68 63', stroke: '#e29578', sw: 6 },
      { d: 'M20 38 H68 V58 C68 70 59 78 47 78 H41 C29 78 20 70 20 58 Z', fill: '#e29578' },
      { d: 'M20 48 H68', stroke: '#f4ecdf', sw: 4 },
      { d: 'M36 30 C30 24 42 18 36 10 M50 30 C44 24 56 18 50 10', stroke: '#2b2a28', sw: 3 }
    ],
    lock: [
      { d: 'M32 46 V34 C32 14 68 14 68 34 V46', stroke: '#8c8579', sw: 8 },
      { d: 'M22 44 H78 V80 C78 84 75 86 72 86 H28 C25 86 22 84 22 80 Z', fill: '#eac07a' },
      { d: 'M44 60 a6 6 0 1 0 12 0 a6 6 0 1 0 -12 0 Z M47 64 H53 L54 75 H46 Z', fill: '#2b2a28' }
    ],
    vase: [
      { d: 'M40 14 H60 V22 C60 30 76 36 76 56 C76 74 66 86 50 86 C34 86 24 74 24 56 C24 36 40 30 40 22 Z', fill: '#e29578' },
      { d: 'M26 50 C38 44 62 56 74 50 M27 64 C40 58 60 70 73 64', stroke: '#f4ecdf', sw: 4 },
      { d: 'M37 14 H63', stroke: '#b96a52', sw: 5 }
    ],
    teapot: [
      { d: 'M24 56 C14 54 10 44 6 40 C14 44 18 50 26 50 Z', fill: '#a9c5a6' },
      { d: 'M76 48 C90 48 90 72 74 72', stroke: '#6d8c69', sw: 6 },
      { d: 'M24 50 C24 34 76 34 76 50 V66 C76 78 66 84 50 84 C34 84 24 78 24 66 Z', fill: '#a9c5a6' },
      { d: 'M38 38 C38 28 62 28 62 38 Z M46 26 a4 4 0 1 0 8 0 a4 4 0 1 0 -8 0 Z', fill: '#6d8c69' },
      { d: 'M38 60 a3 3 0 1 0 6 0 a3 3 0 1 0 -6 0 Z M48 64 a3 3 0 1 0 6 0 a3 3 0 1 0 -6 0 Z M58 60 a3 3 0 1 0 6 0 a3 3 0 1 0 -6 0 Z', fill: '#f4ecdf' }
    ],
    heart: [
      { d: 'M50 86 C20 66 10 50 14 34 C18 20 38 16 50 32 C62 16 82 20 86 34 C90 50 80 66 50 86 Z', fill: '#e29578' },
      { d: 'M26 36 C28 29 34 26 40 28', stroke: '#f4ecdf', sw: 4 }
    ],
    star: [
      { d: 'M50 10 L60 38 L90 40 L66 58 L74 88 L50 70 L26 88 L34 58 L10 40 L40 38 Z', fill: '#eac07a' },
      { d: 'M50 30 L54 44 L66 46', stroke: '#f4ecdf', sw: 3 }
    ],
    brush: [
      { d: 'M70 14 L82 26 L46 62 L38 54 Z', fill: '#8c6a4a' },
      { d: 'M38 54 L46 62 C44 74 30 84 16 84 C18 72 26 58 38 54 Z', fill: '#e29578' }
    ]
  };

  // Formes utilitaires pour les stickers dessinés en code.
  function circ(cx, cy, r) {
    return 'M' + (cx - r) + ' ' + cy + ' a' + r + ' ' + r + ' 0 1 0 ' + (2 * r) + ' 0 a' + r + ' ' + r + ' 0 1 0 ' + (-2 * r) + ' 0 Z';
  }
  function spiralArm(offset) {
    var d = '';
    for (var i = 0; i <= 28; i++) {
      var t = i / 28;
      var a = offset + t * Math.PI * 1.55;
      var r = 3 + t * 30;
      var x = 50 + Math.cos(a) * r, y = 50 + Math.sin(a) * r;
      d += (i ? ' L' : 'M') + x.toFixed(1) + ' ' + y.toFixed(1);
    }
    return d;
  }

  STICKER_ART.triskel = [
    { d: circ(50, 50, 42), fill: '#f3d39b' },
    { d: spiralArm(0) + ' ' + spiralArm(Math.PI * 2 / 3) + ' ' + spiralArm(Math.PI * 4 / 3), stroke: '#6d8c69', sw: 6 }
  ];
  STICKER_ART.house = [
    { d: 'M22 50 L50 24 L78 50 V84 H22 Z', fill: '#e29578' },
    { d: 'M14 52 L50 18 L86 52', stroke: '#b96a52', sw: 7 },
    { d: 'M44 84 V64 H56 V84 Z', fill: '#6d8c69' },
    { d: 'M27 57 H39 V69 H27 Z M61 57 H73 V69 H61 Z', fill: '#fffaf3' },
    { d: 'M50 47 C46 42 40 45 43 50 L50 56 L57 50 C60 45 54 42 50 47 Z', fill: '#fffaf3' }
  ];
  STICKER_ART.croissant = [
    { d: 'M12 62 C12 36 38 20 60 24 C82 28 92 48 88 64 C80 54 68 50 60 52 C52 46 38 46 30 54 C24 56 18 59 12 62 Z', fill: '#eac07a' },
    { d: 'M38 30 C43 38 43 46 39 51 M56 27 C57 37 55 44 53 50 M72 33 C69 41 66 48 63 53', stroke: '#b98a3e', sw: 3 }
  ];
  STICKER_ART.balloon = [
    { d: 'M43 74 L45 84 M57 74 L55 84', stroke: '#8c8579', sw: 2 },
    { d: 'M50 8 C74 8 86 26 82 44 C78 58 62 66 58 74 H42 C38 66 22 58 18 44 C14 26 26 8 50 8 Z', fill: '#e29578' },
    { d: 'M50 8 C38 24 38 54 44 74 M50 8 C62 24 62 54 56 74', stroke: '#fffaf3', sw: 4 },
    { d: 'M41 84 H59 V95 H41 Z', fill: '#b96a52' }
  ];
  STICKER_ART.mountain = [
    { d: 'M6 80 L36 32 L50 52 L62 36 L94 80 Z', fill: '#9cc3dd' },
    { d: 'M36 32 L44 45 L38 44 L32 50 L28 45 Z M62 36 L70 47 L64 46 L58 51 L55 46 Z', fill: '#fffaf3' },
    { d: 'M18 90 L62 78 M24 95 L68 83', stroke: '#e29578', sw: 4 }
  ];
  STICKER_ART.ferris = [
    { d: 'M50 46 L28 92 M50 46 L72 92 M22 92 H78', stroke: '#b96a52', sw: 5 },
    { d: circ(50, 46, 32), stroke: '#6d8c69', sw: 5 },
    { d: 'M50 14 V78 M18 46 H82 M27 23 L73 69 M73 23 L27 69', stroke: '#6d8c69', sw: 2.5 },
    { d: circ(50, 14, 5) + ' ' + circ(82, 46, 5) + ' ' + circ(50, 78, 5) + ' ' + circ(18, 46, 5) + ' ' +
         circ(73, 23, 5) + ' ' + circ(27, 23, 5) + ' ' + circ(73, 69, 5) + ' ' + circ(27, 69, 5), fill: '#e29578' },
    { d: circ(50, 46, 5), fill: '#eac07a' }
  ];
  STICKER_ART.pasta = [
    { d: 'M80 18 L66 50', stroke: '#8c8579', sw: 3 },
    { d: 'M8 62 C8 50 92 50 92 62 C92 82 8 82 8 62 Z', fill: '#9cc3dd' },
    { d: 'M18 62 C18 55 82 55 82 62 C82 73 18 73 18 62 Z', fill: '#fffaf3' },
    { d: 'M24 60 C26 40 40 30 50 30 C60 30 74 40 76 60 Z', fill: '#eac07a' },
    { d: 'M32 52 C38 44 44 56 50 46 C56 38 62 52 68 46 M30 58 C38 52 46 60 54 54 C60 50 66 58 72 54', stroke: '#c99a4a', sw: 2.5 },
    { d: circ(50, 38, 5), fill: '#d9604a' },
    { d: 'M54 32 C60 26 66 28 64 32 C60 35 56 35 54 32 Z', fill: '#6d8c69' }
  ];

  function stickerSVG(name) {
    var parts = STICKER_ART[name] || STICKER_ART.star;
    var outline = '', color = '';
    parts.forEach(function (p) {
      var sw = (p.sw || 0) + 10;
      outline += '<path d="' + p.d + '" fill="' + (p.fill ? '#fffdf8' : 'none') + '" stroke="#fffdf8" stroke-width="' + sw + '" stroke-linejoin="round" stroke-linecap="round"/>';
      color += '<path d="' + p.d + '" fill="' + (p.fill || 'none') + '"' +
        (p.stroke ? ' stroke="' + p.stroke + '" stroke-width="' + p.sw + '" stroke-linecap="round" stroke-linejoin="round"' : '') + '/>';
    });
    return '<svg xmlns="http://www.w3.org/2000/svg" viewBox="-4 -4 108 108" width="216" height="216">' + outline + color + '</svg>';
  }

  function stickerURL(name) {
    return 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(stickerSVG(name));
  }

  /* ======================================================================
     Encre invisible : frotter du doigt « réchauffe » le papier et révèle
     un texte écrit au jus de citron.
     ====================================================================== */
  function InkReveal(canvas, opts) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.opts = Object.assign({ text: '', threshold: 0.6, brush: 0.12, onComplete: null }, opts || {});
    this.done = false;
    this.w = 0;
    this.h = 0;
    this.last = null;
    this.drawing = false;
    this.glow = null;
    this.raf = 0;
    this.ink = document.createElement('canvas');
    this.mask = document.createElement('canvas');
    this.tmp = document.createElement('canvas');
    this.onDown = this.onDown.bind(this);
    this.onMove = this.onMove.bind(this);
    this.onUp = this.onUp.bind(this);
    this.resize = this.resize.bind(this);
    canvas.addEventListener('pointerdown', this.onDown);
    canvas.addEventListener('pointermove', this.onMove);
    canvas.addEventListener('pointerup', this.onUp);
    canvas.addEventListener('pointercancel', this.onUp);
    this.unblock = blockTouch(canvas);
    if ('ResizeObserver' in window) { this.ro = new ResizeObserver(this.resize); this.ro.observe(canvas); }
    else window.addEventListener('resize', this.resize);
    this.resize();
  }

  InkReveal.prototype.resize = function () {
    var r = layoutSize(this.canvas);
    if (!r.width || !r.height) return;
    var dpr = Math.min(window.devicePixelRatio || 1, 2);
    var w = Math.round(r.width * dpr), h = Math.round(r.height * dpr);
    if (w === this.w && h === this.h) return;
    this.w = w; this.h = h;
    [this.canvas, this.ink, this.mask, this.tmp].forEach(function (c) { c.width = w; c.height = h; });

    var ictx = this.ink.getContext('2d');
    var fs = w * 0.085;
    var lines, lineH;
    do {
      ictx.font = 'italic 600 ' + Math.round(fs) + 'px Fraunces, Georgia, serif';
      lines = wrapLines(ictx, this.opts.text, w * 0.88);
      lineH = fs * 1.38;
      fs *= 0.92;
    } while (lines.length * lineH > h * 0.84 && fs > 9);
    ictx.fillStyle = '#6b3a1c';
    ictx.textAlign = 'center';
    ictx.textBaseline = 'middle';
    var y0 = h / 2 - ((lines.length - 1) * lineH) / 2;
    lines.forEach(function (l, i) { ictx.fillText(l, w / 2, y0 + i * lineH); });

    // Points d’échantillonnage : uniquement là où il y a de l’encre.
    var data = ictx.getImageData(0, 0, w, h).data;
    var samples = [];
    for (var i = 3; i < data.length; i += 4 * 3) if (data[i] > 120) samples.push(i);
    this.samples = samples;
    if (this.done) this.mask.getContext('2d').fillRect(0, 0, w, h);
    this.compose();
  };

  InkReveal.prototype.compose = function () {
    var ctx = this.ctx, w = this.w, h = this.h;
    ctx.clearRect(0, 0, w, h);
    ctx.globalAlpha = 0.035;
    ctx.drawImage(this.ink, 0, 0);
    ctx.globalAlpha = 1;
    var t = this.tmp.getContext('2d');
    t.globalCompositeOperation = 'source-over';
    t.clearRect(0, 0, w, h);
    t.drawImage(this.ink, 0, 0);
    t.globalCompositeOperation = 'destination-in';
    t.drawImage(this.mask, 0, 0);
    t.globalCompositeOperation = 'source-over';
    ctx.drawImage(this.tmp, 0, 0);
    if (this.glow && !this.done) {
      var g = ctx.createRadialGradient(this.glow[0], this.glow[1], 0, this.glow[0], this.glow[1], w * 0.16);
      g.addColorStop(0, 'rgba(234,192,122,0.28)');
      g.addColorStop(1, 'rgba(234,192,122,0)');
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, w, h);
    }
  };

  InkReveal.prototype.schedule = function () {
    var self = this;
    if (this.raf) return;
    this.raf = requestAnimationFrame(function () { self.raf = 0; self.compose(); });
  };

  InkReveal.prototype.rub = function (p) {
    var m = this.mask.getContext('2d');
    var x = p[0] * this.w, y = p[1] * this.h, r = this.opts.brush * this.w;
    var g = m.createRadialGradient(x, y, 0, x, y, r);
    g.addColorStop(0, 'rgba(0,0,0,0.42)');
    g.addColorStop(1, 'rgba(0,0,0,0)');
    m.fillStyle = g;
    m.fillRect(x - r, y - r, r * 2, r * 2);
    this.glow = [x, y];
  };

  InkReveal.prototype.stroke = function (a, b) {
    var dist = Math.hypot((b[0] - a[0]) * this.w, (b[1] - a[1]) * this.h);
    var step = Math.max(2, this.opts.brush * this.w * 0.3);
    var n = Math.max(1, Math.ceil(dist / step));
    for (var i = 1; i <= n; i++) {
      this.rub([a[0] + (b[0] - a[0]) * i / n, a[1] + (b[1] - a[1]) * i / n]);
    }
  };

  InkReveal.prototype.onDown = function (e) {
    if (this.done) return;
    e.preventDefault();
    try { this.canvas.setPointerCapture(e.pointerId); } catch (err) { /* ignoré */ }
    this.drawing = true;
    this.last = relPos(this.canvas, e);
    this.rub(this.last);
    this.schedule();
  };

  InkReveal.prototype.onMove = function (e) {
    if (!this.drawing) return;
    e.preventDefault();
    var p = relPos(this.canvas, e);
    this.stroke(this.last, p);
    this.last = p;
    this.schedule();
  };

  InkReveal.prototype.onUp = function () {
    if (!this.drawing) return;
    this.drawing = false;
    this.glow = null;
    this.schedule();
    if (this.progress() >= this.opts.threshold) this.reveal();
  };

  InkReveal.prototype.progress = function () {
    if (!this.samples || !this.samples.length) return 1;
    var data = this.mask.getContext('2d').getImageData(0, 0, this.w, this.h).data;
    var ok = 0;
    for (var i = 0; i < this.samples.length; i++) if (data[this.samples[i]] > 150) ok++;
    return ok / this.samples.length;
  };

  InkReveal.prototype.reveal = function () {
    if (this.done) return;
    this.done = true;
    var m = this.mask.getContext('2d');
    m.fillStyle = '#000';
    m.fillRect(0, 0, this.w, this.h);
    this.compose();
    this.canvas.classList.add('is-revealed');
    if (this.opts.onComplete) this.opts.onComplete();
  };

  InkReveal.prototype.destroy = function () {
    cancelAnimationFrame(this.raf);
    var c = this.canvas;
    c.removeEventListener('pointerdown', this.onDown);
    c.removeEventListener('pointermove', this.onMove);
    c.removeEventListener('pointerup', this.onUp);
    c.removeEventListener('pointercancel', this.onUp);
    this.unblock();
    if (this.ro) this.ro.disconnect(); else window.removeEventListener('resize', this.resize);
  };

  /* ======================================================================
     Calque décodeur : une feuille trouée à faire glisser sur une grille
     de lettres. Dans la bonne position, les trous révèlent un mot.
     ====================================================================== */
  function LetterDecoder(root, opts) {
    this.root = root;
    this.word = String(opts.word || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
    this.cols = opts.cols || 8;
    this.rows = opts.rows || 7;
    this.ocols = opts.overlay ? opts.overlay[0] : 4;
    this.orows = opts.overlay ? opts.overlay[1] : 4;
    this.holes = (opts.holes || []).slice().sort(function (a, b) { return a[1] - b[1] || a[0] - b[0]; });
    this.sol = opts.solution || [0, 0];
    this.onMove = opts.onMove || null;
    this.onSolved = opts.onSolved || null;
    var init = opts.initial;
    this.pos = Array.isArray(init) && init.length === 2 ? init.slice() : [0, 0];
    this.solved = false;
    this.drag = null;
    this.down = this.down.bind(this);
    this.move = this.move.bind(this);
    this.up = this.up.bind(this);
    this.build(opts.seed || hashString(this.word));
  }

  LetterDecoder.prototype.build = function (seed) {
    var rand = seeded(seed);
    var A = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';
    var grid = [];
    for (var i = 0; i < this.cols * this.rows; i++) grid.push(A.charAt(Math.floor(rand() * 26)));
    var self = this;
    this.holes.forEach(function (h, k) {
      grid[(h[1] + self.sol[1]) * self.cols + (h[0] + self.sol[0])] = self.word.charAt(k) || '?';
    });
    var root = this.root;
    root.classList.add('decoder');
    root.style.setProperty('--cols', this.cols);
    root.style.setProperty('--rows', this.rows);
    var holeMap = {};
    this.holes.forEach(function (h) { holeMap[h[0] + ',' + h[1]] = true; });
    var ov = '';
    for (var y = 0; y < this.orows; y++) {
      for (var x = 0; x < this.ocols; x++) {
        ov += '<span class="' + (holeMap[x + ',' + y] ? 'decoder-hole' : 'decoder-paper') + '"></span>';
      }
    }
    root.innerHTML =
      '<div class="decoder-grid">' + grid.map(function (ch) { return '<span>' + ch + '</span>'; }).join('') + '</div>' +
      '<div class="decoder-overlay" style="--ocols:' + this.ocols + ';width:' + (this.ocols / this.cols * 100) + '%;height:' +
      (this.orows / this.rows * 100) + '%">' + ov + '<span class="decoder-grip" aria-hidden="true"></span></div>';
    this.overlay = root.querySelector('.decoder-overlay');
    this.overlay.addEventListener('pointerdown', this.down);
    this.overlay.addEventListener('pointermove', this.move);
    this.overlay.addEventListener('pointerup', this.up);
    this.overlay.addEventListener('pointercancel', this.up);
    this.unblock = blockTouch(this.overlay);
    this.place();
    if (this.isAligned()) this.finish(true);
  };

  LetterDecoder.prototype.place = function () {
    this.overlay.style.left = (this.pos[0] / this.cols * 100) + '%';
    this.overlay.style.top = (this.pos[1] / this.rows * 100) + '%';
  };

  LetterDecoder.prototype.isAligned = function () {
    return this.pos[0] === this.sol[0] && this.pos[1] === this.sol[1];
  };

  LetterDecoder.prototype.down = function (e) {
    if (this.solved) return;
    e.preventDefault();
    try { this.overlay.setPointerCapture(e.pointerId); } catch (err) { /* ignoré */ }
    this.drag = { x: e.clientX, y: e.clientY, id: e.pointerId };
    this.overlay.classList.add('is-dragging');
  };

  LetterDecoder.prototype.move = function (e) {
    if (!this.drag || e.pointerId !== this.drag.id) return;
    e.preventDefault();
    this.overlay.style.transform = 'translate(' + (e.clientX - this.drag.x) + 'px,' + (e.clientY - this.drag.y) + 'px)';
  };

  LetterDecoder.prototype.up = function (e) {
    if (!this.drag || e.pointerId !== this.drag.id) return;
    var r = this.root.getBoundingClientRect();
    var cw = r.width / this.cols, ch = r.height / this.rows;
    var nx = Math.round(this.pos[0] + (e.clientX - this.drag.x) / cw);
    var ny = Math.round(this.pos[1] + (e.clientY - this.drag.y) / ch);
    this.drag = null;
    this.overlay.classList.remove('is-dragging');
    this.overlay.style.transform = '';
    this.pos = [clamp(nx, 0, this.cols - this.ocols), clamp(ny, 0, this.rows - this.orows)];
    this.place();
    Sound.click();
    if (this.onMove) this.onMove(this.pos.slice());
    if (this.isAligned()) this.finish(false);
  };

  LetterDecoder.prototype.finish = function (silent) {
    this.solved = true;
    this.root.classList.add('is-solved');
    if (!silent && this.onSolved) this.onSolved();
  };

  LetterDecoder.prototype.destroy = function () {
    this.overlay.removeEventListener('pointerdown', this.down);
    this.overlay.removeEventListener('pointermove', this.move);
    this.overlay.removeEventListener('pointerup', this.up);
    this.overlay.removeEventListener('pointercancel', this.up);
    this.unblock();
  };

  /* ======================================================================
     Constellation : relier les étoiles dans l’ordre (glisser ou toucher)
     ====================================================================== */
  var SVG_NS = 'http://www.w3.org/2000/svg';

  function Constellation(root, opts) {
    this.root = root;
    this.points = opts.points || [];
    this.closed = opts.closed !== false;
    this.progress = clamp(opts.progress || 0, 0, this.points.length);
    this.onProgress = opts.onProgress || null;
    this.onSolved = opts.onSolved || null;
    this.active = false;
    this.down = this.down.bind(this);
    this.move = this.move.bind(this);
    this.up = this.up.bind(this);
    this.build();
  }

  Constellation.prototype.build = function () {
    var rand = seeded(42);
    var bg = '';
    for (var i = 0; i < 70; i++) {
      bg += '<circle cx="' + (rand() * 100).toFixed(1) + '" cy="' + (rand() * 100).toFixed(1) + '" r="' + (0.2 + rand() * 0.5).toFixed(2) +
        '" fill="#f4ecdf" opacity="' + (0.2 + rand() * 0.5).toFixed(2) + '"/>';
    }
    var pts = this.points.map(function (p) { return p[0] + ',' + p[1]; }).join(' ');
    var stars = this.points.map(function (p, i) {
      return '<g class="c-star" data-i="' + i + '"><circle class="c-halo" cx="' + p[0] + '" cy="' + p[1] + '" r="4.2"/>' +
        '<circle class="c-dot" cx="' + p[0] + '" cy="' + p[1] + '" r="1.8"/>' +
        '<text x="' + (p[0] + 3.2) + '" y="' + (p[1] - 2.6) + '">' + (i + 1) + '</text></g>';
    }).join('');
    this.root.classList.add('constellation');
    this.root.innerHTML =
      '<svg viewBox="0 0 100 100" xmlns="' + SVG_NS + '">' + bg +
      '<polygon class="c-fill" points="' + pts + '"/>' +
      '<g class="c-lines"></g>' + stars + '</svg>';
    this.svg = this.root.querySelector('svg');
    this.lines = this.root.querySelector('.c-lines');
    this.svg.addEventListener('pointerdown', this.down);
    this.svg.addEventListener('pointermove', this.move);
    this.svg.addEventListener('pointerup', this.up);
    this.svg.addEventListener('pointercancel', this.up);
    this.unblock = blockTouch(this.svg);
    var restore = this.progress;
    this.progress = 0;
    for (var k = 0; k < restore; k++) this.connect(k, true);
  };

  Constellation.prototype.hit = function (e) {
    var p = relPos(this.svg, e);
    var x = p[0] * 100, y = p[1] * 100;
    var best = -1, bd = 7.5;
    this.points.forEach(function (pt, i) {
      var d = Math.hypot(pt[0] - x, pt[1] - y);
      if (d < bd) { bd = d; best = i; }
    });
    return best;
  };

  Constellation.prototype.line = function (a, b) {
    var l = document.createElementNS(SVG_NS, 'line');
    l.setAttribute('x1', a[0]); l.setAttribute('y1', a[1]);
    l.setAttribute('x2', b[0]); l.setAttribute('y2', b[1]);
    l.setAttribute('class', 'c-line');
    this.lines.appendChild(l);
  };

  Constellation.prototype.connect = function (i, silent) {
    if (this.progress > 0) this.line(this.points[this.progress - 1], this.points[i]);
    var star = this.svg.querySelector('.c-star[data-i="' + i + '"]');
    if (star) star.classList.add('is-lit');
    this.progress++;
    if (!silent) {
      Sound.playSequence([[72 + (this.progress % 8) * 2, 1]], 0.12, 0.5);
      if (this.onProgress) this.onProgress(this.progress);
    }
    if (this.progress === this.points.length) {
      if (this.closed) this.line(this.points[this.points.length - 1], this.points[0]);
      this.root.classList.add('is-solved');
      if (!silent && this.onSolved) this.onSolved();
    }
  };

  Constellation.prototype.tryStar = function (i, isDown) {
    if (i < 0 || this.progress >= this.points.length) return;
    if (i === this.progress) { this.connect(i, false); return; }
    if (isDown && i !== this.progress - 1) {
      var star = this.svg.querySelector('.c-star[data-i="' + i + '"]');
      if (star) {
        star.classList.remove('is-wrong');
        void star.getBoundingClientRect();
        star.classList.add('is-wrong');
      }
    }
  };

  Constellation.prototype.down = function (e) {
    e.preventDefault();
    this.active = true;
    try { this.svg.setPointerCapture(e.pointerId); } catch (err) { /* ignoré */ }
    this.tryStar(this.hit(e), true);
  };
  Constellation.prototype.move = function (e) {
    if (!this.active) return;
    e.preventDefault();
    this.tryStar(this.hit(e), false);
  };
  Constellation.prototype.up = function () { this.active = false; };

  Constellation.prototype.destroy = function () {
    this.svg.removeEventListener('pointerdown', this.down);
    this.svg.removeEventListener('pointermove', this.move);
    this.svg.removeEventListener('pointerup', this.up);
    this.svg.removeEventListener('pointercancel', this.up);
    this.unblock();
  };

  /* ======================================================================
     Analyse de couleur (mission photo) — distance perceptuelle CIE Lab
     ====================================================================== */
  function hexToRgb(hex) {
    var h = String(hex).replace('#', '');
    if (h.length === 3) h = h.split('').map(function (c) { return c + c; }).join('');
    var n = parseInt(h, 16);
    return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
  }

  function rgbToLab(r, g, b) {
    var lin = function (c) { c /= 255; return c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4); };
    var R = lin(r), G = lin(g), B = lin(b);
    var X = (R * 0.4124 + G * 0.3576 + B * 0.1805) / 0.95047;
    var Y = (R * 0.2126 + G * 0.7152 + B * 0.0722);
    var Z = (R * 0.0193 + G * 0.1192 + B * 0.9505) / 1.08883;
    var f = function (t) { return t > 0.008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116; };
    var fx = f(X), fy = f(Y), fz = f(Z);
    return [116 * fy - 16, 500 * (fx - fy), 200 * (fy - fz)];
  }

  function deltaE(a, b) {
    return Math.sqrt((a[0] - b[0]) * (a[0] - b[0]) + (a[1] - b[1]) * (a[1] - b[1]) + (a[2] - b[2]) * (a[2] - b[2]));
  }

  // Renvoie la part de l’image proche de la couleur cible, la couleur
  // moyenne de cette zone et la teinte la plus proche trouvée.
  function analyzeColor(img, targetHex, tolerance) {
    var max = 120;
    var iw = img.naturalWidth || img.width, ih = img.naturalHeight || img.height;
    var s = Math.min(1, max / Math.max(iw, ih));
    var w = Math.max(1, Math.round(iw * s)), h = Math.max(1, Math.round(ih * s));
    var c = document.createElement('canvas');
    c.width = w; c.height = h;
    var ctx = c.getContext('2d', { willReadFrequently: true });
    ctx.drawImage(img, 0, 0, w, h);
    var data = ctx.getImageData(0, 0, w, h).data;
    var target = rgbToLab.apply(null, hexToRgb(targetHex));
    var count = 0, total = 0, sum = [0, 0, 0], nearest = null, nearestDE = Infinity;
    for (var i = 0; i < data.length; i += 4) {
      var r = data[i], g = data[i + 1], b = data[i + 2];
      var dE = deltaE(rgbToLab(r, g, b), target);
      total++;
      if (dE <= tolerance) { count++; sum[0] += r; sum[1] += g; sum[2] += b; }
      if (dE < nearestDE) { nearestDE = dE; nearest = [r, g, b]; }
    }
    c.width = 0; c.height = 0;
    return {
      share: total ? count / total : 0,
      matched: count ? [Math.round(sum[0] / count), Math.round(sum[1] / count), Math.round(sum[2] / count)] : null,
      nearest: nearest,
      nearestDE: nearestDE
    };
  }

  /* ======================================================================
     Carnet de dessin
     ====================================================================== */
  function DrawingPad(canvas, opts) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.bg = (opts && opts.background) || '#fffdf8';
    this.color = (opts && opts.color) || '#2b2a28';
    this.size = (opts && opts.size) || 0.014;
    this.strokes = [];
    this.current = null;
    this.w = 0; this.h = 0;
    this.onChange = (opts && opts.onChange) || null;
    this.down = this.down.bind(this);
    this.move = this.move.bind(this);
    this.up = this.up.bind(this);
    this.resize = this.resize.bind(this);
    canvas.addEventListener('pointerdown', this.down);
    canvas.addEventListener('pointermove', this.move);
    canvas.addEventListener('pointerup', this.up);
    canvas.addEventListener('pointercancel', this.up);
    this.unblock = blockTouch(canvas);
    if ('ResizeObserver' in window) { this.ro = new ResizeObserver(this.resize); this.ro.observe(canvas); }
    else window.addEventListener('resize', this.resize);
    this.resize();
  }

  DrawingPad.prototype.resize = function () {
    var r = layoutSize(this.canvas);
    if (!r.width) return;
    var dpr = Math.min(window.devicePixelRatio || 1, 2.5);
    var w = Math.round(r.width * dpr), h = Math.round(r.height * dpr);
    if (w === this.w && h === this.h) return;
    this.w = this.canvas.width = w;
    this.h = this.canvas.height = h;
    this.redraw();
  };

  DrawingPad.prototype.paintStroke = function (ctx, s, w, h) {
    ctx.strokeStyle = s.c;
    ctx.fillStyle = s.c;
    ctx.lineWidth = s.s * w;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    var p = s.p;
    if (p.length === 1) {
      ctx.beginPath();
      ctx.arc(p[0][0] * w, p[0][1] * h, s.s * w / 2, 0, Math.PI * 2);
      ctx.fill();
      return;
    }
    ctx.beginPath();
    ctx.moveTo(p[0][0] * w, p[0][1] * h);
    for (var i = 1; i < p.length - 1; i++) {
      var mx = (p[i][0] + p[i + 1][0]) / 2, my = (p[i][1] + p[i + 1][1]) / 2;
      ctx.quadraticCurveTo(p[i][0] * w, p[i][1] * h, mx * w, my * h);
    }
    ctx.lineTo(p[p.length - 1][0] * w, p[p.length - 1][1] * h);
    ctx.stroke();
  };

  DrawingPad.prototype.redraw = function () {
    var ctx = this.ctx, self = this;
    ctx.fillStyle = this.bg;
    ctx.fillRect(0, 0, this.w, this.h);
    this.strokes.forEach(function (s) { self.paintStroke(ctx, s, self.w, self.h); });
    if (this.current) this.paintStroke(ctx, this.current, this.w, this.h);
  };

  DrawingPad.prototype.down = function (e) {
    e.preventDefault();
    try { this.canvas.setPointerCapture(e.pointerId); } catch (err) { /* ignoré */ }
    this.current = { c: this.color, s: this.size, p: [relPos(this.canvas, e)] };
    this.redraw();
  };

  DrawingPad.prototype.move = function (e) {
    if (!this.current) return;
    e.preventDefault();
    var evs = (e.getCoalescedEvents && e.getCoalescedEvents().length) ? e.getCoalescedEvents() : [e];
    for (var i = 0; i < evs.length; i++) this.current.p.push(relPos(this.canvas, evs[i]));
    this.redraw();
  };

  DrawingPad.prototype.up = function () {
    if (!this.current) return;
    this.strokes.push(this.current);
    this.current = null;
    this.redraw();
    if (this.onChange) this.onChange(this.strokes.length);
  };

  DrawingPad.prototype.undo = function () { this.strokes.pop(); this.redraw(); if (this.onChange) this.onChange(this.strokes.length); };
  DrawingPad.prototype.clear = function () { this.strokes = []; this.redraw(); if (this.onChange) this.onChange(0); };
  DrawingPad.prototype.isEmpty = function () { return this.strokes.length === 0; };

  DrawingPad.prototype.toBlob = function (size) {
    var self = this;
    size = size || 1080;
    var c = document.createElement('canvas');
    c.width = size;
    c.height = Math.round(size * (this.h / this.w || 1));
    var ctx = c.getContext('2d');
    ctx.fillStyle = this.bg;
    ctx.fillRect(0, 0, c.width, c.height);
    this.strokes.forEach(function (s) { self.paintStroke(ctx, s, c.width, c.height); });
    return new Promise(function (resolve, reject) {
      c.toBlob(function (b) {
        c.width = 0; c.height = 0;
        if (b) resolve(b); else reject(new Error('Dessin impossible à enregistrer'));
      }, 'image/jpeg', 0.88);
    });
  };

  DrawingPad.prototype.destroy = function () {
    var c = this.canvas;
    c.removeEventListener('pointerdown', this.down);
    c.removeEventListener('pointermove', this.move);
    c.removeEventListener('pointerup', this.up);
    c.removeEventListener('pointercancel', this.up);
    this.unblock();
    if (this.ro) this.ro.disconnect(); else window.removeEventListener('resize', this.resize);
  };

  /* ======================================================================
     Morse : bips sonores + clignotements de l’écran
     ====================================================================== */
  var MORSE = {
    A: '.-', B: '-...', C: '-.-.', D: '-..', E: '.', F: '..-.', G: '--.', H: '....', I: '..', J: '.---',
    K: '-.-', L: '.-..', M: '--', N: '-.', O: '---', P: '.--.', Q: '--.-', R: '.-.', S: '...', T: '-',
    U: '..-', V: '...-', W: '.--', X: '-..-', Y: '-.--', Z: '--..',
    '0': '-----', '1': '.----', '2': '..---', '3': '...--', '4': '....-', '5': '.....',
    '6': '-....', '7': '--...', '8': '---..', '9': '----.'
  };

  function MorsePlayer(opts) {
    this.unit = (opts && opts.unit) || 0.16;
    this.lamp = opts && opts.lamp;
    this.onLetter = (opts && opts.onLetter) || null;
    this.onEnd = (opts && opts.onEnd) || null;
    this.timers = [];
    this.osc = null;
    this.playing = false;
  }

  MorsePlayer.prototype.play = function (text) {
    this.stop();
    Sound.unlock();
    var self = this;
    var u = this.unit;
    var events = [];
    var t = 0;
    var letters = String(text).toUpperCase().normalize('NFD').replace(/[̀-ͯ]/g, '').split('');
    letters.forEach(function (ch, li) {
      if (ch === ' ') { t += u * 4; return; }
      var code = MORSE[ch];
      if (!code) return;
      events.push({ letter: li, at: t, kind: 'letter' });
      code.split('').forEach(function (sym) {
        var d = sym === '.' ? u : u * 3;
        events.push({ on: t, off: t + d });
        t += d + u;
      });
      t += u * 2;
    });
    var c = Sound.ctx();
    var start = c ? c.currentTime + 0.1 : 0;
    if (c) {
      var osc = c.createOscillator();
      var g = c.createGain();
      osc.type = 'sine';
      osc.frequency.value = 660;
      g.gain.setValueAtTime(0, start);
      events.forEach(function (ev) {
        if (ev.kind) return;
        g.gain.setTargetAtTime(0.22, start + ev.on, 0.004);
        g.gain.setTargetAtTime(0, start + ev.off, 0.004);
      });
      osc.connect(g);
      g.connect(c.destination);
      osc.start(start);
      osc.stop(start + t + 0.2);
      this.osc = osc;
    }
    this.playing = true;
    var delay = 100;
    events.forEach(function (ev) {
      if (ev.kind) {
        self.timers.push(setTimeout(function () { if (self.onLetter) self.onLetter(ev.letter); }, delay + ev.at * 1000));
        return;
      }
      self.timers.push(setTimeout(function () { if (self.lamp) self.lamp.classList.add('is-on'); }, delay + ev.on * 1000));
      self.timers.push(setTimeout(function () { if (self.lamp) self.lamp.classList.remove('is-on'); }, delay + ev.off * 1000));
    });
    this.timers.push(setTimeout(function () {
      self.playing = false;
      if (self.onEnd) self.onEnd();
    }, delay + t * 1000 + 100));
  };

  MorsePlayer.prototype.stop = function () {
    this.timers.forEach(clearTimeout);
    this.timers = [];
    if (this.osc) { try { this.osc.stop(); } catch (e) { /* déjà arrêté */ } this.osc = null; }
    if (this.lamp) this.lamp.classList.remove('is-on');
    this.playing = false;
  };

  /* ======================================================================
     Développement du Polaroïd en secouant (accéléromètre)
     iOS 13+ exige DeviceMotionEvent.requestPermission() dans un geste.
     ====================================================================== */
  function ShakeDeveloper(opts) {
    this.value = (opts && opts.value) || 0;
    this.onProgress = (opts && opts.onProgress) || null;
    this.onDone = (opts && opts.onDone) || null;
    this.last = null;
    this.listening = false;
    this.done = false;
    this.handler = this.handle.bind(this);
  }

  ShakeDeveloper.needsPermission = function () {
    return typeof window.DeviceMotionEvent !== 'undefined' && typeof window.DeviceMotionEvent.requestPermission === 'function';
  };
  ShakeDeveloper.supported = function () { return 'DeviceMotionEvent' in window; };

  // À appeler directement dans un gestionnaire de clic.
  ShakeDeveloper.prototype.enable = function () {
    var self = this;
    if (!ShakeDeveloper.supported()) return Promise.resolve(false);
    var listen = function () {
      if (!self.listening) {
        window.addEventListener('devicemotion', self.handler);
        self.listening = true;
      }
      return true;
    };
    if (ShakeDeveloper.needsPermission()) {
      return window.DeviceMotionEvent.requestPermission()
        .then(function (state) { return state === 'granted' ? listen() : false; })
        .catch(function () { return false; });
    }
    return Promise.resolve(listen());
  };

  ShakeDeveloper.prototype.handle = function (e) {
    var a = e.accelerationIncludingGravity || e.acceleration;
    if (!a || a.x == null) return;
    var cur = [a.x, a.y, a.z || 0];
    if (this.last) {
      var d = Math.hypot(cur[0] - this.last[0], cur[1] - this.last[1], cur[2] - this.last[2]);
      if (d > 10) this.bump(Math.min(d, 40) / 520);
    }
    this.last = cur;
  };

  ShakeDeveloper.prototype.bump = function (amount) {
    if (this.done) return;
    this.value = Math.min(1, this.value + amount);
    if (this.onProgress) this.onProgress(this.value);
    if (this.value >= 1) {
      this.done = true;
      this.destroy();
      if (this.onDone) this.onDone();
    }
  };

  ShakeDeveloper.prototype.destroy = function () {
    if (this.listening) window.removeEventListener('devicemotion', this.handler);
    this.listening = false;
  };

  /* ======================================================================
     Détecteur de souffle (micro) pour éteindre les bougies
     ====================================================================== */
  function BlowDetector(opts) {
    this.onLevel = (opts && opts.onLevel) || null;
    this.onBlow = (opts && opts.onBlow) || null;
    this.stream = null;
    this.src = null;
    this.analyser = null;
    this.raf = 0;
    this.baseline = 0.02;
    this.startedAt = 0;
  }

  BlowDetector.supported = function () {
    return !!(navigator.mediaDevices && navigator.mediaDevices.getUserMedia);
  };

  // À appeler dans un clic : crée/relance le contexte audio puis ouvre le micro.
  BlowDetector.prototype.start = function () {
    var self = this;
    Sound.unlock();
    var c = Sound.ctx();
    if (!c || !BlowDetector.supported()) return Promise.reject(new Error('Micro non disponible'));
    return navigator.mediaDevices.getUserMedia({
      audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false }
    }).then(function (stream) {
      self.stream = stream;
      self.src = c.createMediaStreamSource(stream);
      self.analyser = c.createAnalyser();
      self.analyser.fftSize = 1024;
      self.src.connect(self.analyser);
      self.buf = new Uint8Array(self.analyser.fftSize);
      self.startedAt = performance.now();
      self.loop();
    });
  };

  BlowDetector.prototype.loop = function () {
    var self = this;
    if (!this.analyser) return;
    this.analyser.getByteTimeDomainData(this.buf);
    var sum = 0;
    for (var i = 0; i < this.buf.length; i++) {
      var v = (this.buf[i] - 128) / 128;
      sum += v * v;
    }
    var rms = Math.sqrt(sum / this.buf.length);
    var elapsed = performance.now() - this.startedAt;
    if (elapsed < 600) {
      this.baseline = Math.max(this.baseline, rms);  // calibrage du bruit ambiant
    } else {
      var threshold = Math.max(0.09, this.baseline * 2.6);
      var level = clamp(rms / (threshold * 2), 0, 1);
      if (this.onLevel) this.onLevel(level);
      if (rms > threshold && this.onBlow) this.onBlow(clamp((rms - threshold) / threshold, 0.1, 1));
    }
    this.raf = requestAnimationFrame(function () { self.loop(); });
  };

  BlowDetector.prototype.stop = function () {
    cancelAnimationFrame(this.raf);
    if (this.src) { try { this.src.disconnect(); } catch (e) { /* ignoré */ } }
    if (this.stream) this.stream.getTracks().forEach(function (t) { t.stop(); });
    this.stream = null;
    this.src = null;
    this.analyser = null;
  };

  /* ======================================================================
     Carte illustrée qui se dessine au fil des étapes
     places : [{ lat, lng, label, num, reached }]
     ====================================================================== */
  function buildMapSVG(opts) {
    var places = opts.places || [];
    var decor = opts.decor || [];
    var W = 400, H = 300, pad = 48;
    var lat0 = places.reduce(function (s, p) { return s + p.lat; }, 0) / Math.max(1, places.length);
    var k = Math.cos(lat0 * Math.PI / 180);
    var xs = places.map(function (p) { return p.lng * k; });
    var ys = places.map(function (p) { return -p.lat; });
    var minX = Math.min.apply(null, xs), maxX = Math.max.apply(null, xs);
    var minY = Math.min.apply(null, ys), maxY = Math.max.apply(null, ys);
    var scale = Math.min((W - pad * 2) / Math.max(maxX - minX, 1e-6), (H - pad * 2) / Math.max(maxY - minY, 1e-6));
    var ox = (W - (maxX - minX) * scale) / 2, oy = (H - (maxY - minY) * scale) / 2;
    var P = function (lat, lng) { return [ox + (lng * k - minX) * scale, oy + (-lat - minY) * scale]; };
    var unitsPerMeter = scale / 111320;
    var f = function (n) { return n.toFixed(1); };
    var uid = 'mp' + Math.floor(Math.random() * 1e9);

    // Rues stylisées (déterministes)
    var rand = seeded(1601);
    var streets = '';
    for (var i = 0; i < 11; i++) {
      var horizontal = i % 2 === 0;
      var a = horizontal ? [-10, rand() * H] : [rand() * W, -10];
      var b = horizontal ? [W + 10, rand() * H] : [rand() * W, H + 10];
      var cpt = [(a[0] + b[0]) / 2 + (rand() - 0.5) * 120, (a[1] + b[1]) / 2 + (rand() - 0.5) * 120];
      streets += '<path d="M' + f(a[0]) + ' ' + f(a[1]) + ' Q' + f(cpt[0]) + ' ' + f(cpt[1]) + ' ' + f(b[0]) + ' ' + f(b[1]) +
        '" fill="none" stroke="#2b2a28" stroke-opacity="' + (0.06 + rand() * 0.06).toFixed(2) + '" stroke-width="' + (1 + rand() * 2.5).toFixed(1) + '"/>';
    }

    var deco = decor.map(function (d) {
      var c = P(d.lat, d.lng);
      var r = Math.max(6, (d.r || 100) * unitsPerMeter);
      var fill = d.type === 'water' ? '#9fbcc2' : '#a9c5a6';
      return '<ellipse cx="' + f(c[0]) + '" cy="' + f(c[1]) + '" rx="' + f(r * 1.25) + '" ry="' + f(r * 0.8) +
        '" fill="' + fill + '" fill-opacity="' + (d.type === 'water' ? 0.55 : 0.35) + '"/>' +
        (d.label ? '<text x="' + f(c[0]) + '" y="' + f(c[1] + 3) + '" text-anchor="middle" font-family="Georgia, serif" font-style="italic" font-size="9" fill="#6d8c69">' + escXml(d.label) + '</text>' : '');
    }).join('');

    var reached = places.filter(function (p) { return p.reached; });
    var pts = reached.map(function (p) { return P(p.lat, p.lng); });
    var seg = function (i) {
      var p0 = pts[i - 1] || pts[i], p1 = pts[i], p2 = pts[i + 1], p3 = pts[i + 2] || p2;
      var c1 = [p1[0] + (p2[0] - p0[0]) / 6, p1[1] + (p2[1] - p0[1]) / 6];
      var c2 = [p2[0] - (p3[0] - p1[0]) / 6, p2[1] - (p3[1] - p1[1]) / 6];
      return ' C' + f(c1[0]) + ' ' + f(c1[1]) + ' ' + f(c2[0]) + ' ' + f(c2[1]) + ' ' + f(p2[0]) + ' ' + f(p2[1]);
    };
    var route = '';
    var defs = '';
    if (pts.length >= 2) {
      var n = pts.length;
      var animate = !!opts.animateLast;
      var lastIndex = animate ? n - 2 : n - 1;
      if (lastIndex > 0) {
        var d = 'M' + f(pts[0][0]) + ' ' + f(pts[0][1]);
        for (var s = 0; s < lastIndex; s++) d += seg(s);
        route += '<path d="' + d + '" fill="none" stroke="#e29578" stroke-width="2.6" stroke-dasharray="6 6" stroke-linecap="round"/>';
      }
      if (animate) {
        var dl = 'M' + f(pts[n - 2][0]) + ' ' + f(pts[n - 2][1]) + seg(n - 2);
        defs = '<mask id="' + uid + '"><path class="map-draw" d="' + dl + '" fill="none" stroke="#fff" stroke-width="8" pathLength="1" stroke-dasharray="1" stroke-dashoffset="1"/></mask>';
        route += '<path d="' + dl + '" fill="none" stroke="#e29578" stroke-width="2.6" stroke-dasharray="6 6" stroke-linecap="round" mask="url(#' + uid + ')"/>';
      }
    }

    var markers = reached.map(function (p, i) {
      var c = P(p.lat, p.lng);
      var isLast = i === reached.length - 1;
      return '<g class="map-pin' + (isLast && opts.animateLast ? ' is-new' : '') + '">' +
        '<circle cx="' + f(c[0]) + '" cy="' + f(c[1]) + '" r="9.5" fill="#fbf6ee" stroke="' + (isLast ? '#e29578' : '#6d8c69') + '" stroke-width="2.2"/>' +
        '<text x="' + f(c[0]) + '" y="' + f(c[1] + 3.6) + '" text-anchor="middle" font-family="Helvetica, Arial, sans-serif" font-weight="700" font-size="10" fill="#2b2a28">' + escXml(p.num) + '</text>' +
        '<text x="' + f(c[0]) + '" y="' + f(c[1] + 22) + '" text-anchor="middle" font-family="Georgia, serif" font-style="italic" font-size="11" fill="#2b2a28" stroke="#f4ecdf" stroke-width="3" paint-order="stroke">' + escXml(p.label) + '</text>' +
        '</g>';
    }).join('');

    var compass = '<g transform="translate(' + (W - 30) + ' 34)" opacity=".7">' +
      '<path d="M0 -16 L4 0 L0 16 L-4 0 Z" fill="#2b2a28"/><path d="M-16 0 L0 -3 L16 0 L0 3 Z" fill="#8c8579"/>' +
      '<text y="-20" text-anchor="middle" font-family="Helvetica, Arial, sans-serif" font-size="9" font-weight="700" fill="#2b2a28">N</text></g>';

    return '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ' + W + ' ' + H + '" width="' + (W * 3) + '" height="' + (H * 3) + '">' +
      '<defs>' + defs + '</defs>' +
      '<rect width="' + W + '" height="' + H + '" fill="#f6eedf"/>' +
      streets + deco + route + markers + compass +
      '<text x="14" y="' + (H - 14) + '" font-family="Georgia, serif" font-style="italic" font-size="13" fill="#5a554e">' + escXml(opts.title || '') + '</text>' +
      '<text x="' + (W - 14) + '" y="' + (H - 14) + '" text-anchor="end" font-family="Helvetica, Arial, sans-serif" font-size="10" letter-spacing="1.5" fill="#8a8277">' +
      reached.length + ' / ' + places.length + '</text>' +
      '<rect x="4" y="4" width="' + (W - 8) + '" height="' + (H - 8) + '" fill="none" stroke="#2b2a28" stroke-opacity=".25"/>' +
      '</svg>';
  }

  /* ======================================================================
     Vraie carte (tuiles OpenStreetMap / CARTO) dessinée sur <canvas>
     - Le cadrage s’adapte aux lieux déjà atteints (pas de spoiler).
     - Sans réseau ou si les tuiles échouent : carte illustrée de secours.
     ====================================================================== */
  function lngToX(lng, z) { return (lng + 180) / 360 * 256 * Math.pow(2, z); }
  function latToY(lat, z) {
    var s = Math.sin(lat * Math.PI / 180);
    return (0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI)) * 256 * Math.pow(2, z);
  }

  function loadTile(url, timeoutMs) {
    return new Promise(function (resolve) {
      var img = new Image();
      var done = false;
      var finish = function (ok) { if (done) return; done = true; resolve(ok ? img : null); };
      img.crossOrigin = 'anonymous';
      img.onload = function () { finish(true); };
      img.onerror = function () { finish(false); };
      setTimeout(function () { finish(false); }, timeoutMs || 7000);
      img.src = url;
    });
  }

  function bezierPoint(p0, c1, c2, p1, t) {
    var u = 1 - t;
    return [
      u * u * u * p0[0] + 3 * u * u * t * c1[0] + 3 * u * t * t * c2[0] + t * t * t * p1[0],
      u * u * u * p0[1] + 3 * u * u * t * c1[1] + 3 * u * t * t * c2[1] + t * t * t * p1[1]
    ];
  }

  // opts : { places, width, height, dpr, tiles, subdomains, attribution, title,
  //          animateLast, fallbackSVG } → Promise<{ mode: 'tiles' | 'fallback' }>
  function renderRealMap(canvas, opts) {
    var W = opts.width, H = opts.height, dpr = opts.dpr || 1, pad = Math.round(Math.min(W, H) * 0.16);
    canvas.width = Math.round(W * dpr);
    canvas.height = Math.round(H * dpr);
    var ctx = canvas.getContext('2d');
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    var reached = opts.places.filter(function (p) { return p.reached; });
    if (!reached.length) reached = opts.places.slice(0, 1);

    // Zoom le plus fort qui contient tous les lieux atteints.
    var z = 16, ext;
    for (z = 16; z >= 10; z--) {
      var xs = reached.map(function (p) { return lngToX(p.lng, z); });
      var ys = reached.map(function (p) { return latToY(p.lat, z); });
      ext = { minX: Math.min.apply(null, xs), maxX: Math.max.apply(null, xs), minY: Math.min.apply(null, ys), maxY: Math.max.apply(null, ys) };
      if (ext.maxX - ext.minX <= W - pad * 2 && ext.maxY - ext.minY <= H - pad * 2) break;
    }
    if (reached.length === 1) z = Math.min(z, 15);
    var cx = (ext.minX + ext.maxX) / 2, cy = (ext.minY + ext.maxY) / 2;
    if (reached.length === 1) { cx = lngToX(reached[0].lng, z); cy = latToY(reached[0].lat, z); }
    var ox = cx - W / 2, oy = cy - H / 2;
    var P = function (p) { return [lngToX(p.lng, z) - ox, latToY(p.lat, z) - oy]; };

    var tiles = [];
    var subs = opts.subdomains || ['a'];
    for (var tx = Math.floor(ox / 256); tx <= Math.floor((ox + W) / 256); tx++) {
      for (var ty = Math.floor(oy / 256); ty <= Math.floor((oy + H) / 256); ty++) {
        var url = String(opts.tiles)
          .replace('{s}', subs[Math.abs(tx + ty) % subs.length])
          .replace('{z}', z).replace('{x}', tx).replace('{y}', ty);
        tiles.push({ x: tx, y: ty, url: url });
      }
    }

    var base = document.createElement('canvas');
    base.width = canvas.width;
    base.height = canvas.height;
    var bctx = base.getContext('2d');
    bctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    return Promise.all(tiles.map(function (t) { return opts.tiles ? loadTile(t.url) : Promise.resolve(null); }))
      .then(function (imgs) {
        var loaded = imgs.filter(Boolean).length;
        bctx.fillStyle = '#f6efe3';
        bctx.fillRect(0, 0, W, H);
        if (!loaded) {
          if (!opts.fallbackSVG) return 'fallback';
          return new Promise(function (resolve) {
            var img = new Image();
            img.onload = function () { bctx.drawImage(img, 0, 0, W, H); resolve('fallback'); };
            img.onerror = function () { resolve('fallback'); };
            img.src = opts.fallbackSVG;
          });
        }
        imgs.forEach(function (img, i) {
          if (img) bctx.drawImage(img, tiles[i].x * 256 - ox, tiles[i].y * 256 - oy, 256, 256);
        });
        // Voile pastel pour coller au carnet.
        bctx.fillStyle = 'rgba(250,244,234,0.32)';
        bctx.fillRect(0, 0, W, H);
        return 'tiles';
      })
      .then(function (mode) {
        var pts = mode === 'tiles' ? reached.map(P) : null;
        var segs = [];
        if (pts && pts.length >= 2) {
          for (var i = 0; i < pts.length - 1; i++) {
            var p0 = pts[i - 1] || pts[i], p1 = pts[i], p2 = pts[i + 1], p3 = pts[i + 2] || p2;
            segs.push([p1, [p1[0] + (p2[0] - p0[0]) / 6, p1[1] + (p2[1] - p0[1]) / 6],
              [p2[0] - (p3[0] - p1[0]) / 6, p2[1] - (p3[1] - p1[1]) / 6], p2]);
          }
        }
        var animate = !!opts.animateLast && segs.length > 0;
        var still = animate ? segs.slice(0, -1) : segs;

        function strokeSegs(c, list, partial) {
          if (!list.length && !partial) return;
          c.save();
          c.lineCap = 'round';
          c.lineJoin = 'round';
          var path = function () {
            c.beginPath();
            list.forEach(function (s) {
              c.moveTo(s[0][0], s[0][1]);
              c.bezierCurveTo(s[1][0], s[1][1], s[2][0], s[2][1], s[3][0], s[3][1]);
            });
            if (partial) {
              c.moveTo(partial[0][0], partial[0][1]);
              for (var k = 1; k < partial.length; k++) c.lineTo(partial[k][0], partial[k][1]);
            }
          };
          path();
          c.strokeStyle = 'rgba(255,255,255,0.85)';
          c.lineWidth = 7;
          c.stroke();
          path();
          c.setLineDash([7, 7]);
          c.strokeStyle = '#c2654a';
          c.lineWidth = 3.4;
          c.stroke();
          c.restore();
        }

        function drawMarkers(c, upto) {
          if (mode !== 'tiles') return;
          reached.slice(0, upto).forEach(function (p, i) {
            var q = P(p);
            var last = i === reached.length - 1;
            c.save();
            c.beginPath();
            c.arc(q[0], q[1], 11, 0, Math.PI * 2);
            c.fillStyle = '#fffaf3';
            c.fill();
            c.lineWidth = 3;
            c.strokeStyle = last ? '#c2654a' : '#6d8c69';
            c.stroke();
            c.fillStyle = '#2b2a28';
            c.textAlign = 'center';
            c.textBaseline = 'middle';
            c.font = '700 11px "DM Sans", Helvetica, Arial, sans-serif';
            c.fillText(String(p.num), q[0], q[1] + 0.5);
            c.font = 'italic 600 13px Fraunces, Georgia, serif';
            c.lineWidth = 4;
            c.strokeStyle = 'rgba(255,250,243,0.95)';
            c.strokeText(p.label, q[0], q[1] + 24);
            c.fillText(p.label, q[0], q[1] + 24);
            c.restore();
          });
        }

        function drawLegend(c) {
          c.save();
          c.font = '500 9px "DM Sans", Helvetica, Arial, sans-serif';
          var a = mode === 'tiles' ? (opts.attribution || '') : '';
          if (a) {
            var tw = c.measureText(a).width;
            c.fillStyle = 'rgba(255,250,243,0.85)';
            c.fillRect(W - tw - 10, H - 16, tw + 10, 16);
            c.fillStyle = '#5a554e';
            c.textAlign = 'right';
            c.textBaseline = 'middle';
            c.fillText(a, W - 5, H - 8);
          }
          if (opts.title && mode === 'tiles') {
            c.font = 'italic 600 15px Fraunces, Georgia, serif';
            c.textAlign = 'left';
            c.textBaseline = 'alphabetic';
            c.lineWidth = 4;
            c.strokeStyle = 'rgba(255,250,243,0.95)';
            c.strokeText(opts.title, 10, 22);
            c.fillStyle = '#2b2a28';
            c.fillText(opts.title, 10, 22);
          }
          c.restore();
        }

        strokeSegs(bctx, still, null);
        ctx.setTransform(1, 0, 0, 1, 0, 0);
        ctx.drawImage(base, 0, 0);
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

        if (!animate || mode !== 'tiles') {
          drawMarkers(ctx, reached.length);
          drawLegend(ctx);
          return { mode: mode };
        }
        var last = segs[segs.length - 1];
        drawMarkers(ctx, reached.length - 1);
        drawLegend(ctx);
        return new Promise(function (resolve) {
          var start = 0;
          var DUR = 2000;
          var frame = function (ts) {
            if (!start) start = ts;
            var t = Math.min(1, (ts - start) / DUR);
            var e = t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2;
            var partial = [];
            for (var k = 0; k <= 40; k++) partial.push(bezierPoint(last[0], last[1], last[2], last[3], e * k / 40));
            ctx.setTransform(1, 0, 0, 1, 0, 0);
            ctx.drawImage(base, 0, 0);
            ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
            strokeSegs(ctx, [], partial);
            drawMarkers(ctx, t >= 1 ? reached.length : reached.length - 1);
            drawLegend(ctx);
            if (t < 1 && document.body.contains(canvas)) requestAnimationFrame(frame);
            else resolve({ mode: mode });
          };
          setTimeout(function () { requestAnimationFrame(frame); }, 400);
        });
      });
  }

  /* ======================================================================
     Galerie secrète : déchiffrement AES-GCM (Web Crypto)
     Format du fichier : 12 octets d’IV + données chiffrées.
     ====================================================================== */
  function b64urlToBytes(s) {
    s = String(s).replace(/-/g, '+').replace(/_/g, '/');
    while (s.length % 4) s += '=';
    var bin = atob(s);
    var out = new Uint8Array(bin.length);
    for (var i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    return out;
  }

  function decryptBundle(keyB64, buffer) {
    if (!window.crypto || !window.crypto.subtle) return Promise.reject(new Error('Chiffrement indisponible'));
    var bytes = new Uint8Array(buffer);
    return window.crypto.subtle.importKey('raw', b64urlToBytes(keyB64), { name: 'AES-GCM' }, false, ['decrypt'])
      .then(function (key) {
        return window.crypto.subtle.decrypt({ name: 'AES-GCM', iv: bytes.slice(0, 12) }, key, bytes.slice(12));
      })
      .then(function (plain) { return JSON.parse(new TextDecoder().decode(plain)); });
  }

  window.MiniGames = {
    renderRealMap: renderRealMap,
    decryptBundle: decryptBundle,
    stickerURL: stickerURL,
    stickerNames: Object.keys(STICKER_ART),
    InkReveal: InkReveal,
    LetterDecoder: LetterDecoder,
    Constellation: Constellation,
    analyzeColor: analyzeColor,
    hexToRgb: hexToRgb,
    DrawingPad: DrawingPad,
    MORSE: MORSE,
    MorsePlayer: MorsePlayer,
    ShakeDeveloper: ShakeDeveloper,
    BlowDetector: BlowDetector,
    buildMapSVG: buildMapSVG,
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
