/* ==========================================================================
   app.js — Orchestration : vues, progression, photos, stickers, carte,
   page finale (sceau, bougies), planche souvenir et mode développeur
   ========================================================================== */
(function () {
  'use strict';

  var CFG = window.HUNT_CONFIG;
  var HS = window.HuntStorage;
  var MG = window.MiniGames;
  var Progress = HS.Progress, Photos = HS.Photos, Session = HS.Session;
  var UI = CFG.ui || {};

  var viewEl = document.getElementById('view');
  var IS_IOS = /iPad|iPhone|iPod/.test(navigator.userAgent) ||
    (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);

  var state = {
    p: Progress.load(),
    cleanups: [],
    justArrived: null,     // id d’étape tout juste atteinte via GPS (bandeau d’arrivée)
    gpsUnlock: null,       // validation GPS de la vue courante (mode dev)
    challengeSolve: null,  // résolution de l’épreuve courante (mode dev)
    turn: false,           // animation « page tournée » au prochain rendu
    devOpen: false
  };
  if (state.p.currentStep >= CFG.steps.length) state.p.currentStep = CFG.steps.length - 1;
  if (state.p.currentStep < 0) state.p.currentStep = 0;

  /* ======================================================================
     Utilitaires
     ====================================================================== */
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function paras(text) {
    if (!text) return '';
    return String(text).split(/\n{2,}/).map(function (p) {
      return '<p>' + esc(p).replace(/\n/g, '<br>') + '</p>';
    }).join('');
  }
  function icon(name, cls) {
    return '<svg class="icon ' + (cls || '') + '" aria-hidden="true"><use href="#' + name + '"></use></svg>';
  }
  function ornament(cls) {
    return '<svg class="ornament ' + (cls || '') + '" viewBox="0 0 120 24" aria-hidden="true"><use href="#orn-sprig"></use></svg>';
  }
  function capitalize(s) { return s ? s.charAt(0).toUpperCase() + s.slice(1) : s; }
  function $(sel, root) { return (root || document).querySelector(sel); }
  function save() { Progress.save(state.p); }
  function onCleanup(fn) { state.cleanups.push(fn); }
  function runCleanups() {
    var list = state.cleanups;
    state.cleanups = [];
    list.forEach(function (fn) { try { fn(); } catch (e) { /* ignoré */ } });
    state.gpsUnlock = null;
    state.challengeSolve = null;
  }
  function vibrate(p) {
    if (navigator.vibrate) { try { navigator.vibrate(p); } catch (e) { /* ignoré */ } }
  }
  function hashRot(id) {
    var h = 0;
    for (var i = 0; i < id.length; i++) h = (h * 31 + id.charCodeAt(i)) | 0;
    return ((Math.abs(h) % 7) - 3) * 0.6; // entre -1,8° et +1,8°
  }
  function stickerRot(id) { return hashRot(id + '-sticker') * 5; }
  function formatDistance(d) {
    if (d < 1000) return Math.round(d) + ' m';
    return (d / 1000).toFixed(1).replace('.', ',') + ' km';
  }
  function formatUnlock() {
    try {
      return new Intl.DateTimeFormat('fr-BE', {
        timeZone: CFG.timeZone, weekday: 'long', day: 'numeric', month: 'long',
        hour: '2-digit', minute: '2-digit'
      }).format(new Date(CFG.unlockAt));
    } catch (e) {
      return new Date(CFG.unlockAt).toLocaleString('fr-BE');
    }
  }
  function formatStamp(ts) {
    var d = new Date(ts);
    try {
      var date = new Intl.DateTimeFormat('fr-BE', { timeZone: CFG.timeZone, day: '2-digit', month: '2-digit', year: 'numeric' }).format(d);
      var time = new Intl.DateTimeFormat('fr-BE', { timeZone: CFG.timeZone, hour: '2-digit', minute: '2-digit' }).format(d);
      return date.replace(/\//g, '.') + ' · ' + time;
    } catch (e) {
      return d.toLocaleString('fr-BE');
    }
  }
  function ensureFonts() {
    if (!document.fonts || !document.fonts.load) return Promise.resolve();
    var p = Promise.all([
      document.fonts.load('italic 600 40px Fraunces'),
      document.fonts.load('500 16px "DM Sans"')
    ]).catch(function () {});
    var timeout = new Promise(function (r) { setTimeout(r, 1500); });
    return Promise.race([p, timeout]);
  }
  function loadImage(src) {
    return new Promise(function (resolve, reject) {
      var img = new Image();
      img.onload = function () { resolve(img); };
      img.onerror = function () { reject(new Error('Image illisible')); };
      img.src = src;
    });
  }
  function loadBlobImage(blob) {
    var url = URL.createObjectURL(blob);
    return loadImage(url).then(function (img) {
      return { img: img, url: url };
    }, function (err) {
      URL.revokeObjectURL(url);
      throw err;
    });
  }
  function svgDataURL(svg) { return 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg); }
  function shakeEl(el) {
    el.classList.remove('is-wrong');
    void el.offsetWidth;
    el.classList.add('is-wrong');
  }

  /* ======================================================================
     Toast et fenêtres modales
     ====================================================================== */
  var toastTimer = 0;
  function toast(msg, type) {
    var el = document.getElementById('toast');
    el.textContent = msg;
    el.className = 'toast is-visible' + (type ? ' is-' + type : '');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { el.className = 'toast'; }, 2800);
  }

  // actions : [{ label, value, primary, danger, onClick }]
  // onClick est appelé SYNCHRONEMENT dans le clic (indispensable pour navigator.share sur iOS).
  function modal(opts) {
    return new Promise(function (resolve) {
      var root = document.getElementById('modal-root');
      var wrap = document.createElement('div');
      wrap.className = 'modal';
      wrap.innerHTML =
        '<div class="modal-backdrop"></div>' +
        '<div class="modal-card" role="dialog" aria-modal="true" aria-labelledby="modal-title">' +
        ornament('ornament-sm') +
        '<h3 class="modal-title" id="modal-title">' + esc(opts.title || '') + '</h3>' +
        (opts.html ? '<div class="modal-body">' + opts.html + '</div>' : '') +
        (opts.input ? '<input class="field" id="modal-input" ' + (opts.input.attrs || '') + ' placeholder="' + esc(opts.input.placeholder || '') + '">' : '') +
        '<div class="modal-actions"></div>' +
        '</div>';
      var actionsEl = wrap.querySelector('.modal-actions');
      var inputEl = wrap.querySelector('#modal-input');
      var closed = false;
      function close(value) {
        if (closed) return;
        closed = true;
        wrap.classList.remove('is-open');
        document.removeEventListener('keydown', onKey);
        setTimeout(function () { wrap.remove(); }, 220);
        resolve({ value: value, input: inputEl ? inputEl.value : null });
      }
      function onKey(e) { if (e.key === 'Escape') close(null); }
      var primaryBtn = null;
      (opts.actions || [{ label: 'OK', value: true, primary: true }]).forEach(function (a) {
        var b = document.createElement('button');
        b.type = 'button';
        b.className = 'btn ' + (a.primary ? 'btn-primary' : a.danger ? 'btn-danger' : 'btn-ghost');
        b.textContent = a.label;
        b.addEventListener('click', function () {
          if (a.onClick) a.onClick();
          close(a.value);
        });
        if (a.primary) primaryBtn = b;
        actionsEl.appendChild(b);
      });
      if (!opts.persistent) wrap.querySelector('.modal-backdrop').addEventListener('click', function () { close(null); });
      if (inputEl && primaryBtn) {
        inputEl.addEventListener('keydown', function (e) {
          if (e.key === 'Enter') { e.preventDefault(); primaryBtn.click(); }
        });
      }
      document.addEventListener('keydown', onKey);
      root.appendChild(wrap);
      requestAnimationFrame(function () {
        wrap.classList.add('is-open');
        if (inputEl) inputEl.focus();
      });
    });
  }

  function confirmDialog(title, html, okLabel) {
    return modal({
      title: title,
      html: html,
      actions: [
        { label: 'Annuler', value: false },
        { label: okLabel || 'Confirmer', value: true, primary: true }
      ]
    }).then(function (r) { return r.value === true; });
  }

  /* ======================================================================
     Téléchargement / partage de fichiers
     - iOS : feuille de partage (« Enregistrer l’image » → Photos)
     - Android / ordinateur : téléchargement direct
     ====================================================================== */
  function downloadBlob(blob, filename) {
    var url = URL.createObjectURL(blob);
    var a = document.createElement('a');
    a.href = url;
    a.download = filename;
    a.rel = 'noopener';
    a.style.display = 'none';
    document.body.appendChild(a);
    a.click();
    setTimeout(function () { a.remove(); URL.revokeObjectURL(url); }, 4000);
  }

  // Renvoie une promesse : 'shared' | 'downloaded' | 'aborted' | 'needs-gesture'
  function shareOrDownload(blob, filename, title) {
    if (IS_IOS && navigator.share && navigator.canShare && window.File) {
      var file;
      try { file = new File([blob], filename, { type: blob.type }); } catch (e) { file = null; }
      if (file && navigator.canShare({ files: [file] })) {
        return navigator.share({ files: [file], title: title || filename })
          .then(function () { return 'shared'; })
          .catch(function (err) {
            if (err && err.name === 'AbortError') return 'aborted';
            if (err && err.name === 'NotAllowedError') return 'needs-gesture';
            downloadBlob(blob, filename);
            return 'downloaded';
          });
      }
    }
    downloadBlob(blob, filename);
    return Promise.resolve('downloaded');
  }

  // Si le partage a perdu le « geste utilisateur » (traitement trop long),
  // on propose un second bouton qui relance le partage immédiatement.
  function deliverFile(blob, filename, title) {
    return shareOrDownload(blob, filename, title).then(function (res) {
      if (res !== 'needs-gesture') return res;
      return modal({
        title: 'C’est prêt',
        html: '<p>Appuie sur le bouton pour enregistrer le fichier sur ton téléphone.</p>',
        actions: [
          { label: 'Plus tard', value: 'aborted' },
          { label: 'Enregistrer', value: 'shared', primary: true, onClick: function () { shareOrDownload(blob, filename, title); } }
        ]
      }).then(function (r) { return r.value || 'aborted'; });
    });
  }

  function photoFileName(id) {
    return (CFG.photo.fileNamePrefix || 'carnet') + '-' + id + '.jpg';
  }

  /* ======================================================================
     Mode : teasing (vendredi) ou jeu (samedi)
     ====================================================================== */
  function unlockTime() { return Date.parse(CFG.unlockAt); }
  function currentMode() {
    var forced = Session.get('forceMode');
    if (forced === 'teasing' || forced === 'hunt') return forced;
    return Date.now() >= unlockTime() ? 'hunt' : 'teasing';
  }

  /* ======================================================================
     Rendu principal (avec animation de page tournée)
     ====================================================================== */
  function render() {
    runCleanups();
    var mode = currentMode();
    document.body.setAttribute('data-mode', mode);
    viewEl.innerHTML = '';
    viewEl.classList.remove('is-entering', 'is-turning');
    void viewEl.offsetWidth;
    if (state.turn) {
      viewEl.classList.add('is-turning');
      MG.Sound.paper();
    } else {
      viewEl.classList.add('is-entering');
    }
    state.turn = false;
    window.scrollTo(0, 0);

    if (mode === 'teasing') {
      renderTeasing();
    } else if (state.p.finished) {
      renderFinale();
    } else if (!state.p.started) {
      renderWelcome();
    } else {
      renderStep(state.p.currentStep);
    }
    refreshDevPanel();
  }

  function renderChrome() {
    $('#brand').textContent = CFG.siteTitle;
    $('#brand-sub').textContent = CFG.siteSubtitle || '';
    $('#brand-sub').hidden = !CFG.siteSubtitle;
    document.title = CFG.siteTitle;
    $('#foot').innerHTML = ornament('ornament-sm') + '<p>' + esc(CFG.footerText) + '</p>';
  }

  /* ---------------------------- Vendredi : Teasing ---------------------------- */
  function renderTeasing() {
    var T = CFG.teasing;
    var S = T.scratch;
    var done = !!state.p.scratch.done;
    var items = S.items.map(function (it) {
      return '<li>' + icon('ico-' + (it.icon || 'star'), 'list-icon') + '<span>' + esc(it.text) + '</span></li>';
    }).join('');
    var units = [['d', 'jours'], ['h', 'heures'], ['m', 'minutes'], ['s', 'secondes']];

    viewEl.innerHTML =
      '<section class="page page-teasing">' +
      '<p class="kicker">' + esc(T.kicker) + '</p>' +
      '<h2 class="display">' + esc(T.title) + '</h2>' +
      ornament() +
      '<div class="prose">' + paras(T.message) + '</div>' +

      '<div class="card countdown-card">' +
      '<p class="card-label">' + esc(T.countdownLabel) + '</p>' +
      '<div class="countdown" id="countdown">' +
      units.map(function (u) {
        return '<div class="cd-cell"><span class="cd-num" data-u="' + u[0] + '">--</span><span class="cd-unit">' + u[1] + '</span></div>';
      }).join('') +
      '</div>' +
      '<p class="card-foot">' + esc(capitalize(formatUnlock())) + '</p>' +
      '</div>' +

      '<div class="card scratch-wrap">' +
      '<p class="kicker">' + esc(S.kicker) + '</p>' +
      '<h3 class="h3">' + esc(S.title) + '</h3>' +
      '<p class="muted small">' + esc(S.instruction) + '</p>' +
      '<div class="scratch' + (done ? ' is-done' : '') + '" id="scratch">' +
      '<ul class="scratch-list">' + items + '</ul>' +
      (done ? '' : '<canvas class="scratch-canvas" id="scratch-canvas" aria-label="Carte à gratter"></canvas>') +
      '</div>' +
      '<p class="scratch-note" id="scratch-note"' + (done ? '' : ' hidden') + '>' + icon('ico-heart', 'inline-icon') + esc(S.revealedNote) + '</p>' +
      '</div>' +
      '<div class="card gallery-secret" id="secret-gallery" hidden></div>' +
      '</section>';
    renderSecretGallery($('#secret-gallery'));

    // Compte à rebours
    var cells = {};
    Array.prototype.forEach.call(viewEl.querySelectorAll('.cd-num'), function (el) { cells[el.getAttribute('data-u')] = el; });
    var pad = function (n) { return n < 10 ? '0' + n : String(n); };
    var timer = 0;
    var tick = function () {
      var diff = Math.max(0, unlockTime() - Date.now());
      var s = Math.floor(diff / 1000);
      cells.d.textContent = pad(Math.floor(s / 86400));
      cells.h.textContent = pad(Math.floor((s % 86400) / 3600));
      cells.m.textContent = pad(Math.floor((s % 3600) / 60));
      cells.s.textContent = pad(s % 60);
      if (diff <= 0 && !Session.get('forceMode')) {
        clearInterval(timer);
        state.turn = true;
        render();
      }
    };
    timer = setInterval(tick, 1000);
    tick();
    onCleanup(function () { clearInterval(timer); });

    // Carte à gratter
    if (!done) {
      var canvas = $('#scratch-canvas');
      var card = null;
      var alive = true;
      onCleanup(function () { alive = false; if (card) card.destroy(); });
      ensureFonts().then(function () {
        if (!alive || !document.body.contains(canvas)) return;
        card = new MG.ScratchCard(canvas, {
          coverText: S.coverText,
          coverSubtext: S.coverSubtext,
          strokes: state.p.scratch.strokes,
          onStrokeEnd: function (strokes) {
            state.p.scratch.strokes = strokes;
            save();
          },
          onComplete: function () {
            state.p.scratch.done = true;
            state.p.scratch.strokes = [];
            save();
            MG.Sound.success();
            vibrate([20, 40, 20]);
            $('#scratch').classList.add('is-done');
            var note = $('#scratch-note');
            if (note) note.hidden = false;
            setTimeout(function () { if (canvas.parentNode) canvas.remove(); }, 900);
          }
        });
      });
    }
  }

  /* ---------------------------- Samedi : accueil ---------------------------- */
  function renderWelcome() {
    var W = CFG.welcome;
    viewEl.innerHTML =
      '<section class="page page-welcome">' +
      '<p class="kicker">' + esc(W.kicker) + '</p>' +
      '<h2 class="display">' + esc(W.title) + '</h2>' +
      ornament() +
      '<div class="prose">' + paras(W.text) + '</div>' +
      '<div class="card">' +
      '<p class="card-label">Avant de partir</p>' +
      '<ul class="tips">' + W.tips.map(function (t) {
        return '<li>' + icon('ico-star', 'list-icon') + '<span>' + esc(t) + '</span></li>';
      }).join('') + '</ul>' +
      '</div>' +
      '<button type="button" class="btn btn-primary btn-block btn-lg" id="start-btn">' + esc(W.startLabel) + '</button>' +
      '</section>';
    $('#start-btn').addEventListener('click', function () {
      MG.Sound.unlock();
      Photos.requestPersistence();
      state.p.started = true;
      state.p.finished = false;
      state.p.currentStep = 0;
      state.p.phase = firstPhase(CFG.steps[0]);
      state.p.challengeIndex[CFG.steps[0].id] = 0;
      state.p.startedAt = state.p.startedAt || Date.now();
      state.turn = true;
      save();
      render();
    });
  }

  /* ======================================================================
     Étapes : phases « gps » → « challenge » (une ou plusieurs épreuves) → « done »
     ====================================================================== */
  function challengesOf(step) {
    if (!step || !step.challenge) return [];
    return Array.isArray(step.challenge) ? step.challenge : [step.challenge];
  }
  function firstPhase(step) {
    if (step.gps) return 'gps';
    if (challengesOf(step).length) return 'challenge';
    return 'done';
  }
  function chIndex(step) {
    var n = challengesOf(step).length;
    return Math.min(Math.max(0, state.p.challengeIndex[step.id] || 0), Math.max(0, n - 1));
  }
  function isLastStep(idx) { return idx >= CFG.steps.length - 1; }

  function finishHunt() {
    state.p.finished = true;
    state.p.finishedAt = Date.now();
    state.turn = true;
    save();
    render();
  }

  // Passe à la phase (ou à l’épreuve) suivante de l’étape courante.
  function advance() {
    var idx = state.p.currentStep;
    var step = CFG.steps[idx];
    var list = challengesOf(step);
    var phase = state.p.phase || firstPhase(step);
    if (phase === 'gps') {
      if (list.length) {
        state.p.phase = 'challenge';
        state.p.challengeIndex[step.id] = 0;
      } else if (isLastStep(idx)) { finishHunt(); return; }
      else state.p.phase = 'done';
    } else if (phase === 'challenge') {
      var next = chIndex(step) + 1;
      if (next < list.length) {
        state.p.challengeIndex[step.id] = next;
      } else {
        state.p.solved[step.id] = true;
        if (isLastStep(idx) && !step.success) { finishHunt(); return; }
        state.p.phase = 'done';
      }
    } else {
      if (isLastStep(idx)) { finishHunt(); return; }
      state.p.currentStep = idx + 1;
      state.p.phase = firstPhase(CFG.steps[idx + 1]);
      state.p.challengeIndex[CFG.steps[idx + 1].id] = 0;
    }
    state.turn = true;
    save();
    render();
  }

  function stepHeader(step, idx) {
    var dots = CFG.steps.map(function (s, i) {
      var cls = i < idx ? 'is-past' : i === idx ? 'is-current' : '';
      return '<li class="' + cls + '"><span>' + (i + 1) + '</span></li>';
    }).join('');
    return '<ol class="steps-dots" aria-label="Étape ' + (idx + 1) + ' sur ' + CFG.steps.length + '">' + dots + '</ol>' +
      '<p class="kicker">' + esc(step.kicker) + '</p>' +
      '<h2 class="display display-sm">' + esc(step.title) + '</h2>' +
      ornament();
  }

  function stepImage(step) {
    return step.image ? '<figure class="step-image"><img src="' + esc(step.image) + '" alt="" loading="lazy"></figure>' : '';
  }

  function renderStep(idx) {
    var step = CFG.steps[idx];
    if (!step) { finishHunt(); return; }
    var phase = state.p.phase || firstPhase(step);
    if (phase === 'gps' && !step.gps) phase = challengesOf(step).length ? 'challenge' : 'done';
    if (phase === 'challenge' && !challengesOf(step).length) phase = 'done';
    state.p.phase = phase;

    if (phase === 'gps') renderGps(step, idx);
    else if (phase === 'challenge') renderChallenge(step, idx);
    else renderDone(step, idx);
  }

  /* ---------------------------- Phase GPS ---------------------------- */
  var Wake = {
    lock: null,
    request: function () {
      if (!('wakeLock' in navigator)) return;
      navigator.wakeLock.request('screen').then(function (l) { Wake.lock = l; }).catch(function () {});
    },
    release: function () {
      if (Wake.lock) { try { Wake.lock.release(); } catch (e) { /* ignoré */ } }
      Wake.lock = null;
    }
  };

  function geoErrorMessage(err) {
    var code = err && err.code;
    if (code === 'unsupported') return 'Ce navigateur ne propose pas la géolocalisation. Utilise le code de secours ci-dessous.';
    if (code === 'insecure') return 'La géolocalisation exige une connexion sécurisée (https). Utilise le code de secours.';
    if (code === 1) {
      return IS_IOS
        ? 'Accès à la position refusé. Va dans Réglages › Confidentialité et sécurité › Service de localisation › Sites web Safari (ou Safari), choisis « Lorsque l’app est active » et active « Position exacte ». Puis recharge la page.'
        : 'Accès à la position refusé. Touche le cadenas à gauche de l’adresse › Autorisations › Position › Autoriser, puis réessaie.';
    }
    if (code === 2) return 'Position introuvable pour le moment. Avance à découvert, loin des grands immeubles.';
    if (code === 3) return 'Le signal GPS est lent à arriver… Le radar continue de chercher.';
    return 'Le GPS fait des siennes. Réessaie ou utilise le code de secours.';
  }

  function renderGps(step, idx) {
    var g = step.gps;
    var radius = g.radius || CFG.gps.defaultRadius;
    viewEl.innerHTML =
      '<section class="page page-step">' +
      stepHeader(step, idx) +
      '<div class="prose">' + paras(step.intro) + '</div>' +
      stepImage(step) +
      '<div class="card radar-card">' +
      '<p class="card-label">' + icon('ico-pin', 'inline-icon') + 'Destination : ' + (g.revealPlaceName ? esc(g.placeName) : 'mystère') + '</p>' +
      '<div class="radar" id="radar" data-active="false">' +
      '<div class="radar-rings"><span></span><span></span><span></span></div>' +
      '<div class="radar-pulse"></div><div class="radar-pulse radar-pulse-2"></div>' +
      '<div class="radar-core">' +
      '<span class="radar-level" id="radar-level">Radar éteint</span>' +
      '<span class="radar-dist" id="radar-dist">—</span>' +
      '</div>' +
      '</div>' +
      '<div class="thermo" aria-hidden="true"><div class="thermo-fill" id="thermo-fill"></div></div>' +
      '<div class="thermo-scale" aria-hidden="true"><span>Glacial</span><span>Froid</span><span>Tiède</span><span>Chaud</span><span>Brûlant</span></div>' +
      '<p class="radar-msg" id="radar-msg">' + esc(g.hint || '') + '</p>' +
      '<dl class="radar-stats">' +
      '<div><dt>Distance</dt><dd id="st-dist">—</dd></div>' +
      '<div><dt>Signal GPS</dt><dd id="st-acc">—</dd></div>' +
      '<div><dt>Tendance</dt><dd id="st-trend">—</dd></div>' +
      '</dl>' +
      '<p class="alert" id="radar-warn" hidden></p>' +
      '<button type="button" class="btn btn-primary btn-block" id="radar-start">' + icon('ico-pin') + '<span>Activer le radar</span></button>' +
      '<p class="muted tiny center">Déblocage automatique à moins de ' + radius + ' m du lieu.</p>' +
      '</div>' +
      transitBlock(g) +
      rescueBlock() +
      '</section>';

    var radarEl = $('#radar');
    var startBtn = $('#radar-start');
    var warnEl = $('#radar-warn');
    var radar = null;
    var unlocked = false;

    function setWarn(msg) {
      warnEl.textContent = msg || '';
      warnEl.hidden = !msg;
    }

    function unlock() {
      if (unlocked) return;
      unlocked = true;
      if (radar) radar.stop();
      Wake.release();
      MG.Sound.arrive();
      vibrate([30, 60, 30, 60, 120]);
      state.justArrived = step.id;
      advance();
    }
    state.gpsUnlock = unlock;

    function update(info) {
      var lvl = info.level;
      radarEl.style.setProperty('--heat', info.heat.toFixed(3));
      radarEl.style.setProperty('--heat-color', lvl.color);
      radarEl.style.setProperty('--pulse', (2.6 - info.heat * 2).toFixed(2) + 's');
      $('#thermo-fill').style.transform = 'scaleX(' + Math.max(0.04, info.heat).toFixed(3) + ')';
      $('#thermo-fill').style.backgroundColor = lvl.color;
      $('#radar-level').textContent = lvl.label;
      $('#radar-level').style.color = lvl.color;
      $('#radar-dist').textContent = '≈ ' + formatDistance(info.distance);
      $('#radar-msg').textContent = lvl.message;
      $('#st-dist').textContent = formatDistance(info.distance);
      $('#st-acc').textContent = '± ' + Math.round(info.accuracy) + ' m';
      $('#st-trend').textContent = info.trend > 0 ? 'Tu te rapproches' : info.trend < 0 ? 'Tu t’éloignes' : 'Stable';
      setWarn(info.accuracy > CFG.gps.weakAccuracy
        ? 'Signal faible (± ' + Math.round(info.accuracy) + ' m). Avance à découvert, la mesure va s’affiner.'
        : '');
    }

    var openRescue = function () {};

    function start() {
      MG.Sound.unlock();
      if (!window.isSecureContext && location.hostname !== 'localhost') {
        setWarn(geoErrorMessage({ code: 'insecure' }));
        openRescue();
        return;
      }
      if (!radar) {
        radar = new MG.HotColdRadar({
          target: { lat: g.lat, lng: g.lng },
          radius: radius,
          levels: CFG.gps.levels,
          farDistance: CFG.gps.farDistance,
          timeoutMs: CFG.gps.timeoutMs,
          onUpdate: update,
          onUnlock: unlock,
          onError: function (err) {
            setWarn(geoErrorMessage(err));
            if (err && (err.code === 1 || err.code === 'unsupported')) {
              radarEl.setAttribute('data-active', 'false');
              startBtn.disabled = false;
              startBtn.querySelector('span').textContent = 'Réessayer';
              if (radar) radar.stop();
            }
          }
        });
      }
      setWarn('');
      if (radar.start()) {
        radarEl.setAttribute('data-active', 'true');
        $('#radar-level').textContent = 'Recherche…';
        startBtn.disabled = true;
        startBtn.querySelector('span').textContent = 'Radar actif';
        Wake.request();
      }
    }
    startBtn.addEventListener('click', start);

    // iOS suspend la géolocalisation quand la page passe en arrière-plan.
    function onVisibility() {
      if (document.visibilityState === 'visible' && radar && radar.watchId !== null) {
        radar.restart();
        Wake.request();
      }
    }
    document.addEventListener('visibilitychange', onVisibility);

    openRescue = wireRescue(g.rescueCode, unlock);
    wireTransit(g);

    onCleanup(function () {
      document.removeEventListener('visibilitychange', onVisibility);
      if (radar) radar.stop();
      Wake.release();
    });
  }

  function rescueBlock() {
    return '<div class="rescue">' +
      '<button type="button" class="link-discreet" id="rescue-toggle">' + icon('ico-key', 'inline-icon') + 'Le GPS fait des siennes ? Saisir un code de secours</button>' +
      '<form class="rescue-form" id="rescue-form" hidden autocomplete="off">' +
      '<label class="small muted" for="rescue-input">Code de secours (demande-le si besoin)</label>' +
      '<div class="field-row">' +
      '<input class="field" id="rescue-input" type="text" autocapitalize="characters" autocorrect="off" spellcheck="false" enterkeyhint="go">' +
      '<button type="submit" class="btn btn-ghost">Valider</button>' +
      '</div>' +
      '</form>' +
      '</div>';
  }

  function wireRescue(code, onOk) {
    var toggle = $('#rescue-toggle');
    var form = $('#rescue-form');
    var input = $('#rescue-input');
    function open() {
      form.hidden = false;
      toggle.setAttribute('aria-expanded', 'true');
      setTimeout(function () { input.focus(); }, 50);
    }
    toggle.addEventListener('click', function () {
      if (form.hidden) open();
      else { form.hidden = true; toggle.setAttribute('aria-expanded', 'false'); }
    });
    form.addEventListener('submit', function (e) {
      e.preventDefault();
      if (MG.canonical(input.value) && MG.canonical(input.value) === MG.canonical(code)) {
        input.blur();
        onOk();
      } else {
        MG.Sound.error();
        vibrate(80);
        shakeEl(input);
        toast('Ce n’est pas le bon code.', 'error');
      }
    });
    return open;
  }

  /* ---------------------------- Phase épreuve(s) ---------------------------- */
  function arrivalBanner(step) {
    if (state.justArrived !== step.id) return '';
    state.justArrived = null;
    return '<div class="arrival">' + icon('ico-pin', 'arrival-icon') +
      '<div><p class="arrival-title">Tu es arrivée !</p><p>' + esc(step.gps && step.gps.arrivalText) + '</p></div></div>';
  }

  function solveChallenge() {
    MG.Sound.success();
    vibrate([20, 50, 20]);
    advance();
  }

  // Bloc « révélation » + bouton Continuer, partagé par plusieurs épreuves.
  function revealBlock(id, title, text, label) {
    return '<div class="reveal" id="' + id + '" hidden>' +
      ornament('ornament-sm') +
      (title ? '<h3 class="h3">' + esc(title) + '</h3>' : '') +
      (text ? '<div class="prose">' + paras(text) + '</div>' : '') +
      '<button type="button" class="btn btn-primary btn-block reveal-next">' + esc(label || 'Continuer') + '</button>' +
      '</div>';
  }
  function showReveal(el) {
    if (!el) return;
    el.hidden = false;
    setTimeout(function () { el.scrollIntoView({ behavior: 'smooth', block: 'center' }); }, 150);
  }
  function wireReveal(el) {
    el.querySelector('.reveal-next').addEventListener('click', function () { advance(); });
  }

  function renderChallenge(step, idx) {
    var list = challengesOf(step);
    var ci = chIndex(step);
    var ch = list[ci];
    var key = step.id + ':' + ci;
    var intro = (!step.gps && ci === 0) ? '<div class="prose">' + paras(step.intro) + '</div>' + stepImage(step) : '';
    var counter = list.length > 1
      ? '<p class="challenge-counter">' + esc(UI.challengeCounter || 'Épreuve') + ' ' + (ci + 1) + ' / ' + list.length + '</p>'
      : '';
    viewEl.innerHTML =
      '<section class="page page-step">' +
      stepHeader(step, idx) +
      (ci === 0 ? arrivalBanner(step) : '') +
      intro +
      counter +
      '<div class="card challenge-card" id="challenge"></div>' +
      '<div id="hints"></div>' +
      '</section>';
    state.justArrived = null;
    var box = $('#challenge');
    state.challengeSolve = solveChallenge;

    var renderers = {
      riddle: renderRiddle, lock: renderLock, puzzle: renderPuzzle, cipher: renderCipher,
      ink: renderInk, color: renderColor, drawing: renderDrawing, decoder: renderDecoder,
      stars: renderStars, morse: renderMorse
    };
    if (renderers[ch.type]) renderers[ch.type](box, step, ch, key, idx);
    else box.innerHTML = '<p>Type d’épreuve inconnu : ' + esc(ch.type) + '</p>';

    renderHints($('#hints'), ch, key);
  }

  function answerForm(placeholder, onSubmit) {
    return {
      html: '<form class="answer-form" id="answer-form" autocomplete="off">' +
        '<input class="field" id="answer-input" type="text" placeholder="' + esc(placeholder || 'Ta réponse…') + '" autocapitalize="off" autocorrect="off" spellcheck="false" enterkeyhint="done">' +
        '<button type="submit" class="btn btn-primary btn-block">Valider</button>' +
        '</form>',
      wire: function () {
        var form = $('#answer-form');
        var input = $('#answer-input');
        form.addEventListener('submit', function (e) {
          e.preventDefault();
          MG.Sound.unlock();
          if (onSubmit(input.value)) {
            input.blur();
            input.classList.add('is-right');
            setTimeout(solveChallenge, 350);
          } else {
            MG.Sound.error();
            vibrate(80);
            shakeEl(input);
            toast('Pas tout à fait… réessaie !', 'error');
          }
        });
      }
    };
  }

  /* --- Énigme texte + audio --- */
  function renderRiddle(box, step, c) {
    var form = answerForm(c.placeholder, function (v) { return MG.matchesAnswer(v, c.answers); });
    box.innerHTML =
      (c.audio ? '<div id="player"></div>' + (c.audio.note ? '<p class="muted tiny">' + esc(c.audio.note) + '</p>' : '') : '') +
      '<p class="card-label">L’énigme</p>' +
      '<blockquote class="riddle">' + paras(c.prompt) + '</blockquote>' +
      form.html;
    form.wire();
    if (c.audio) {
      var player = new MG.MessagePlayer($('#player'), { src: c.audio.src, label: c.audio.label });
      onCleanup(function () { player.destroy(); });
    }
  }

  /* --- Cadenas --- */
  function renderLock(box, step, c) {
    var len = String(c.combination).length;
    box.innerHTML =
      '<p class="card-label">' + icon('ico-lock', 'inline-icon') + 'Le cadenas</p>' +
      '<div class="prose small">' + paras(c.prompt) + '</div>' +
      '<div id="lock"></div>' +
      '<p class="muted tiny center">Fais tourner les molettes en glissant ou avec les flèches.</p>' +
      '<button type="button" class="btn btn-primary btn-block" id="lock-open">Ouvrir le cadenas</button>';
    var lock = new MG.RotaryLock($('#lock'), {
      charset: c.charset,
      length: len,
      initial: state.p.lockValues[step.id],
      onChange: function (vals) { state.p.lockValues[step.id] = vals; save(); }
    });
    onCleanup(function () { lock.destroy(); });
    $('#lock-open').addEventListener('click', function () {
      var btn = this;
      MG.Sound.unlock();
      if (MG.normalize(lock.getValue()) === MG.normalize(c.combination)) {
        lock.open();
        btn.disabled = true;
        MG.Sound.success();
        vibrate([20, 40, 60]);
        setTimeout(advance, 1000);
      } else {
        lock.shake();
        MG.Sound.error();
        vibrate(120);
        toast('Ce n’est pas la bonne combinaison.', 'error');
      }
    });
  }

  /* --- Puzzle --- */
  function renderPuzzle(box, step, c) {
    var url = c.imageSrc || MG.buildPuzzleSVG({
      title: c.illustration && c.illustration.title,
      subtitle: c.illustration && c.illustration.subtitle,
      name: CFG.herName
    });
    box.innerHTML =
      '<p class="card-label">Le puzzle</p>' +
      '<div class="prose small">' + paras(c.prompt) + '</div>' +
      '<div class="puzzle-frame"><div id="puzzle"></div></div>' +
      revealBlock('puzzle-reveal', c.revealTitle, c.revealText, 'Continuer');
    var reveal = $('#puzzle-reveal');
    wireReveal(reveal);
    var puzzle = new MG.TilePuzzle($('#puzzle'), {
      imageUrl: url,
      size: 3,
      order: state.p.puzzleOrder[step.id],
      onChange: function (order) { state.p.puzzleOrder[step.id] = order; save(); },
      onSolved: function () {
        MG.Sound.success();
        vibrate([20, 40, 20, 40, 80]);
        setTimeout(function () { showReveal(reveal); }, 700);
      }
    });
    onCleanup(function () { puzzle.destroy(); });
    if (puzzle.isSolved()) showReveal(reveal);
  }

  /* --- Message chiffré (César) --- */
  function renderCipher(box, step, c) {
    var cipherText = MG.caesar(c.plainText, c.shift);
    var answers = (c.answers && c.answers.length) ? c.answers : [c.plainText];
    var form = answerForm(c.placeholder, function (v) { return MG.matchesAnswer(v, answers); });
    box.innerHTML =
      '<p class="card-label">Le message codé</p>' +
      '<div class="prose small">' + paras(c.prompt) + '</div>' +
      '<div class="cipher" aria-label="Message chiffré">' +
      cipherText.split('').map(function (ch) {
        return ch === ' ' ? '<span class="cipher-gap"></span>' : '<span class="cipher-char">' + esc(ch) + '</span>';
      }).join('') +
      '</div>' +
      form.html;
    form.wire();
  }

  /* --- Encre invisible --- */
  function renderInk(box, step, c, key) {
    var done = !!state.p.inkDone[key];
    box.innerHTML =
      '<p class="card-label">Page à l’encre invisible</p>' +
      '<div class="prose small">' + paras(c.prompt) + '</div>' +
      '<div class="ink-paper' + (done ? ' is-done' : '') + '">' +
      (done
        ? '<p class="ink-text">' + esc(c.text).replace(/\n/g, '<br>') + '</p>'
        : '<canvas class="ink-canvas" id="ink-canvas" aria-label="Page à frotter"></canvas>') +
      '</div>' +
      '<button type="button" class="btn btn-primary btn-block" id="ink-next"' + (done ? '' : ' hidden') + '>' + esc(c.continueLabel || 'Continuer') + '</button>';
    $('#ink-next').addEventListener('click', function () { solveChallenge(); });
    if (done) return;
    var alive = true;
    var ink = null;
    onCleanup(function () { alive = false; if (ink) ink.destroy(); });
    ensureFonts().then(function () {
      if (!alive) return;
      ink = new MG.InkReveal($('#ink-canvas'), {
        text: c.text,
        onComplete: function () {
          state.p.inkDone[key] = true;
          save();
          MG.Sound.success();
          vibrate([20, 40, 20]);
          $('#ink-next').hidden = false;
        }
      });
    });
    state.challengeSolve = function () { state.p.inkDone[key] = true; solveChallenge(); };
  }

  /* --- Mission couleur --- */
  function rgbCss(rgb) { return rgb ? 'rgb(' + rgb.join(',') + ')' : 'transparent'; }

  function renderColor(box, step, c, key, idx) {
    var photoId = step.id + '-couleur';
    box.innerHTML =
      '<p class="card-label">Mission photo</p>' +
      '<div class="prose small">' + paras(c.prompt) + '</div>' +
      '<div class="swatches">' +
      '<div class="swatch"><span class="swatch-chip" style="background:' + esc(c.targetColor) + '"></span><span>À trouver<br><strong>' + esc(c.colorName) + '</strong></span></div>' +
      '<div class="swatch" id="found-swatch" hidden><span class="swatch-chip" id="found-chip"></span><span>Trouvé<br><strong id="found-label"></strong></span></div>' +
      '</div>' +
      '<div class="color-result" id="color-result"></div>' +
      '<div class="photo-actions" id="color-actions">' + cameraLabel('Photographier') + '</div>' +
      '<div id="color-skip"></div>' +
      '<button type="button" class="btn btn-primary btn-block" id="color-next" hidden>Continuer</button>';

    var resultEl = $('#color-result');
    var tries = state.p.colorTries[key] || 0;

    function showSkip() {
      if (tries < (c.skipAfter || 3)) return;
      $('#color-skip').innerHTML = '<button type="button" class="link-discreet" id="color-skip-btn">La couleur est capricieuse ? Valider quand même</button>';
      $('#color-skip-btn').addEventListener('click', function () { solveChallenge(); });
    }
    showSkip();

    $('#color-next').addEventListener('click', function () { solveChallenge(); });

    var input = box.querySelector('.photo-input');
    input.addEventListener('change', function () {
      var file = input.files && input.files[0];
      input.value = '';
      if (!file) return;
      resultEl.innerHTML = '<p class="muted small center">Analyse des couleurs…</p>';
      var compressed;
      HS.compressImage(file, { maxWidth: CFG.photo.maxWidth, quality: CFG.photo.quality })
        .then(function (res) {
          compressed = res;
          return loadBlobImage(res.blob);
        })
        .then(function (loaded) {
          var a = MG.analyzeColor(loaded.img, c.targetColor, c.tolerance || 24);
          URL.revokeObjectURL(loaded.url);
          var ok = a.share >= (c.minShare || 0.05);
          var shown = a.matched || a.nearest;
          $('#found-swatch').hidden = false;
          $('#found-chip').style.background = rgbCss(shown);
          $('#found-label').textContent = Math.round(a.share * 100) + ' % de la photo';
          var preview = URL.createObjectURL(compressed.blob);
          onCleanup(function () { URL.revokeObjectURL(preview); });
          if (ok) {
            resultEl.innerHTML = '<img class="color-preview" src="' + preview + '" alt="">' +
              '<p class="color-verdict is-ok">' + icon('ico-check', 'inline-icon') + 'Parfait, c’est la bonne couleur : ' + esc(c.colorName) + ' !</p>';
            MG.Sound.success();
            vibrate([20, 40, 20]);
            $('#color-actions').hidden = true;
            $('#color-skip').innerHTML = '';
            $('#color-next').hidden = false;
            return Photos.save(photoId, compressed.blob, {
              caption: c.photoCaption || 'Mission couleur',
              title: step.title,
              order: idx + 0.1,
              takenAt: Date.now(),
              width: compressed.width,
              height: compressed.height
            });
          }
          tries++;
          state.p.colorTries[key] = tries;
          save();
          resultEl.innerHTML = '<img class="color-preview" src="' + preview + '" alt="">' +
            '<p class="color-verdict">Presque… pas assez de couleur « ' + esc(c.colorName) + ' » sur cette photo. Approche-toi de l’objet !</p>';
          MG.Sound.error();
          vibrate(80);
          showSkip();
        })
        .catch(function (err) {
          resultEl.innerHTML = '';
          toast('Photo illisible : ' + (err && err.message ? err.message : 'erreur'), 'error');
        });
    });
  }

  /* --- Dessin libre --- */
  function renderDrawing(box, step, c, key, idx) {
    var colors = c.colors && c.colors.length ? c.colors : ['#2b2a28', '#e29578', '#a9c5a6', '#eac07a'];
    var sizes = [['Fin', 0.008], ['Moyen', 0.016], ['Épais', 0.032]];
    box.innerHTML =
      '<p class="card-label">' + icon('ico-spark', 'inline-icon') + 'Page à dessiner</p>' +
      '<div class="prose small">' + paras(c.prompt) + '</div>' +
      '<div class="draw-tools">' +
      '<div class="draw-colors">' + colors.map(function (col, i) {
        return '<button type="button" class="draw-color' + (i === 0 ? ' is-active' : '') + '" data-color="' + esc(col) + '" style="background:' + esc(col) + '" aria-label="Couleur ' + (i + 1) + '"></button>';
      }).join('') + '</div>' +
      '<div class="draw-sizes">' + sizes.map(function (s, i) {
        return '<button type="button" class="draw-size' + (i === 1 ? ' is-active' : '') + '" data-size="' + s[1] + '" aria-label="' + s[0] + '"><span style="width:' + (6 + i * 5) + 'px;height:' + (6 + i * 5) + 'px"></span></button>';
      }).join('') + '</div>' +
      '</div>' +
      '<canvas class="draw-canvas" id="draw-canvas" aria-label="Zone de dessin"></canvas>' +
      '<div class="draw-actions">' +
      '<button type="button" class="btn btn-ghost btn-sm" id="draw-undo">' + icon('ico-refresh') + '<span>Annuler</span></button>' +
      '<button type="button" class="btn btn-ghost btn-sm" id="draw-clear">Effacer</button>' +
      '</div>' +
      '<button type="button" class="btn btn-primary btn-block" id="draw-save">' + esc(c.saveLabel || 'Ranger le dessin') + '</button>' +
      '<button type="button" class="link-discreet center-block" id="draw-skip">' + esc(c.skipLabel || 'Passer') + '</button>';

    var pad = new MG.DrawingPad($('#draw-canvas'), { color: colors[0], size: 0.016 });
    onCleanup(function () { pad.destroy(); });
    Array.prototype.forEach.call(box.querySelectorAll('.draw-color'), function (b) {
      b.addEventListener('click', function () {
        pad.color = b.getAttribute('data-color');
        box.querySelectorAll('.draw-color').forEach(function (x) { x.classList.toggle('is-active', x === b); });
      });
    });
    Array.prototype.forEach.call(box.querySelectorAll('.draw-size'), function (b) {
      b.addEventListener('click', function () {
        pad.size = parseFloat(b.getAttribute('data-size'));
        box.querySelectorAll('.draw-size').forEach(function (x) { x.classList.toggle('is-active', x === b); });
      });
    });
    $('#draw-undo').addEventListener('click', function () { pad.undo(); });
    $('#draw-clear').addEventListener('click', function () { pad.clear(); });
    $('#draw-skip').addEventListener('click', function () { advance(); });
    $('#draw-save').addEventListener('click', function () {
      var btn = this;
      if (pad.isEmpty()) { toast('Dessine au moins un petit trait !', 'error'); return; }
      btn.disabled = true;
      pad.toBlob(1080).then(function (blob) {
        return Photos.save(step.id + '-dessin', blob, {
          caption: c.caption || 'Mon dessin',
          title: step.title,
          order: idx + 0.2,
          takenAt: Date.now()
        });
      }).then(function () {
        toast('Dessin rangé dans le carnet.');
        solveChallenge();
      }).catch(function (err) {
        btn.disabled = false;
        toast('Impossible d’enregistrer le dessin : ' + (err && err.message ? err.message : 'erreur'), 'error');
      });
    });
  }

  /* --- Calque décodeur --- */
  function renderDecoder(box, step, c, key) {
    box.innerHTML =
      '<p class="card-label">Le calque troué</p>' +
      '<div class="prose small">' + paras(c.prompt) + '</div>' +
      '<div class="decoder-frame"><div id="decoder"></div></div>' +
      revealBlock('decoder-reveal', null, c.revealText, 'Continuer');
    var reveal = $('#decoder-reveal');
    wireReveal(reveal);
    var dec = new MG.LetterDecoder($('#decoder'), {
      word: c.word,
      cols: c.cols,
      rows: c.rows,
      overlay: c.overlay,
      holes: c.holes,
      solution: c.solution,
      initial: state.p.decoderPos[key],
      onMove: function (pos) { state.p.decoderPos[key] = pos; save(); },
      onSolved: function () {
        MG.Sound.success();
        vibrate([20, 40, 20]);
        setTimeout(function () { showReveal(reveal); }, 600);
      }
    });
    onCleanup(function () { dec.destroy(); });
    if (dec.solved) showReveal(reveal);
  }

  /* --- Constellation --- */
  function renderStars(box, step, c, key) {
    box.innerHTML =
      '<p class="card-label">' + icon('ico-star', 'inline-icon') + 'Le ciel du soir</p>' +
      '<div class="prose small">' + paras(c.prompt) + '</div>' +
      '<div id="stars"></div>' +
      revealBlock('stars-reveal', c.revealTitle, c.revealText, 'Continuer');
    var reveal = $('#stars-reveal');
    wireReveal(reveal);
    var con = new MG.Constellation($('#stars'), {
      points: c.points,
      closed: c.closed,
      progress: state.p.starsProgress[key] || 0,
      onProgress: function (n) { state.p.starsProgress[key] = n; save(); },
      onSolved: function () {
        MG.Sound.success();
        vibrate([20, 40, 20, 40, 80]);
        setTimeout(function () { showReveal(reveal); }, 700);
      }
    });
    onCleanup(function () { con.destroy(); });
    if ((state.p.starsProgress[key] || 0) >= c.points.length) showReveal(reveal);
  }

  /* --- Morse --- */
  function renderMorse(box, step, c) {
    var answers = (c.answers && c.answers.length) ? c.answers : [c.word];
    var form = answerForm(c.placeholder, function (v) { return MG.matchesAnswer(v, answers); });
    var table = Object.keys(MG.MORSE).filter(function (k) { return /[A-Z]/.test(k); }).map(function (k) {
      return '<span><strong>' + k + '</strong> ' + MG.MORSE[k].replace(/\./g, '·').replace(/-/g, '−') + '</span>';
    }).join('');
    box.innerHTML =
      '<p class="card-label">Message en morse</p>' +
      '<div class="prose small">' + paras(c.prompt) + '</div>' +
      '<div class="morse-lamp" id="morse-lamp"><span class="morse-letter" id="morse-letter"></span></div>' +
      '<button type="button" class="btn btn-ghost btn-block" id="morse-play">' + icon('ico-play') + '<span>Recevoir le message</span></button>' +
      '<details class="morse-table"><summary>Afficher l’alphabet morse</summary><div class="morse-grid">' + table + '</div></details>' +
      form.html;
    form.wire();
    var lamp = $('#morse-lamp');
    var letterEl = $('#morse-letter');
    var playBtn = $('#morse-play');
    var player = new MG.MorsePlayer({
      unit: c.unit,
      lamp: lamp,
      onLetter: function (i) { letterEl.textContent = 'lettre ' + (i + 1); },
      onEnd: function () {
        letterEl.textContent = '';
        playBtn.querySelector('span').textContent = 'Réécouter le message';
        playBtn.disabled = false;
      }
    });
    onCleanup(function () { player.stop(); });
    playBtn.addEventListener('click', function () {
      playBtn.disabled = true;
      playBtn.querySelector('span').textContent = 'Transmission en cours…';
      player.play(c.word);
    });
  }

  /* ---------------------------- Indices progressifs ---------------------------- */
  function renderHints(container, ch, key) {
    var hints = (ch && ch.hints) || [];
    if (!hints.length) { container.innerHTML = ''; return; }
    var opened = Math.min(state.p.hintsOpened[key] || 0, hints.length);
    var html = '<div class="card hints-card"><p class="card-label">Indices (' + opened + '/' + hints.length + ')</p><ol class="hints">';
    hints.forEach(function (h, i) {
      if (i < opened) {
        html += '<li class="hint is-open"><span class="hint-num">' + (i + 1) + '</span><p>' + esc(h) + '</p></li>';
      } else if (i === opened) {
        html += '<li class="hint is-next"><span class="hint-num">' + (i + 1) + '</span>' +
          '<button type="button" class="btn btn-ghost btn-sm" data-hint="' + i + '">Débloquer l’indice ' + (i + 1) + '</button></li>';
      } else {
        html += '<li class="hint is-locked"><span class="hint-num">' + (i + 1) + '</span><p>' + icon('ico-lock', 'inline-icon') + 'Verrouillé</p></li>';
      }
    });
    html += '</ol></div>';
    container.innerHTML = html;
    var btn = container.querySelector('[data-hint]');
    if (btn) {
      btn.addEventListener('click', function () {
        var i = parseInt(btn.getAttribute('data-hint'), 10);
        confirmDialog(
          'Ouvrir l’indice ' + (i + 1) + ' ?',
          '<p>' + (i === hints.length - 1 ? 'C’est le dernier indice, il en dit beaucoup.' : 'Tu peux encore chercher un peu… mais l’indice est là si tu en as besoin.') + '</p>',
          'Oui, montre-le'
        ).then(function (ok) {
          if (!ok) return;
          state.p.hintsOpened[key] = i + 1;
          save();
          renderHints(container, ch, key);
        });
      });
    }
  }

  /* ---------------------------- Phase réussite ---------------------------- */
  function renderDone(step, idx) {
    var s = step.success || { title: 'Bravo !', text: '' };
    var nextLabel = isLastStep(idx) ? 'Vers la page finale' : 'Page suivante';
    viewEl.innerHTML =
      '<section class="page page-step">' +
      stepHeader(step, idx) +
      '<div class="card success-card">' +
      icon('ico-check', 'success-icon') +
      '<h3 class="h3">' + esc(s.title) + '</h3>' +
      '<div class="prose">' + paras(s.text) + '</div>' +
      '</div>' +
      '<div class="card sticker-card" id="stickers"></div>' +
      '<div class="photo-section">' +
      '<p class="card-label center">Photo souvenir de l’étape</p>' +
      '<div class="photo-slot" id="slot"></div>' +
      '</div>' +
      '<div class="card map-card" id="map"></div>' +
      '<button type="button" class="btn btn-primary btn-block btn-lg" id="next-btn">' + esc(nextLabel) + '</button>' +
      '</section>';
    renderStickerBoard($('#stickers'), step.id);
    renderPhotoSlot($('#slot'), { id: step.id, caption: step.polaroidCaption, title: step.title, order: idx });
    renderMap($('#map'), !!step.gps);
    $('#next-btn').addEventListener('click', function () { advance(); });
  }

  /* ======================================================================
     Carte qui se dessine au fil des étapes
     ====================================================================== */
  function stepReached(i) {
    var p = state.p;
    if (p.finished) return true;
    if (!p.started) return false;
    if (i < p.currentStep) return true;
    return i === p.currentStep && p.phase !== 'gps';
  }

  function mapPlaces() {
    var M = CFG.map;
    var places = [{ lat: M.start.lat, lng: M.start.lng, label: M.start.label, num: M.start.num || 'D', reached: !!state.p.started }];
    CFG.steps.forEach(function (s, i) {
      if (!s.gps) return;
      places.push({ lat: s.gps.lat, lng: s.gps.lng, label: s.mapLabel || s.title, num: String(i + 1), reached: stepReached(i) });
    });
    return places;
  }

  function mapSVG(animateLast) {
    return MG.buildMapSVG({ places: mapPlaces(), decor: CFG.map.decor, title: CFG.map.title, animateLast: animateLast });
  }

  // Dessine la vraie carte dans un canvas (repli : carte illustrée).
  function drawMap(canvas, width, height, dpr, animateLast) {
    return MG.renderRealMap(canvas, {
      places: mapPlaces(),
      width: width,
      height: height,
      dpr: dpr,
      tiles: CFG.map.tiles,
      subdomains: CFG.map.subdomains,
      attribution: CFG.map.attribution,
      title: CFG.map.title,
      animateLast: animateLast,
      fallbackSVG: svgDataURL(mapSVG(false))
    });
  }

  function renderMap(container, animateLast) {
    if (!CFG.map) { container.remove(); return; }
    container.innerHTML =
      '<p class="card-label">' + icon('ico-pin', 'inline-icon') + esc(UI.mapTitle || 'La carte') + '</p>' +
      '<div class="map-frame"><canvas class="map-canvas" aria-label="Carte de la journée"></canvas></div>';
    var canvas = container.querySelector('canvas');
    var w = canvas.clientWidth || 320;
    drawMap(canvas, w, Math.round(w * 0.75), Math.min(window.devicePixelRatio || 1, 2), animateLast)
      .catch(function () { container.querySelector('.map-frame').innerHTML = mapSVG(false); });
  }

  /* ======================================================================
     Itinéraire en transports
     ====================================================================== */
  function transitBlock(g) {
    var T = CFG.transit;
    if (!T) return '';
    return '<div class="card transit-card">' +
      '<p class="card-label">' + icon('ico-pin', 'inline-icon') + esc(T.title) + '</p>' +
      (g.transitNote ? '<p class="small">' + esc(g.transitNote) + '</p>' : '') +
      '<button type="button" class="btn btn-ghost btn-block" id="transit-btn">' + esc(T.buttonLabel) + '</button>' +
      '</div>';
  }

  function transitURL(g) {
    return IS_IOS
      ? 'https://maps.apple.com/?daddr=' + g.lat + ',' + g.lng + '&dirflg=r'
      : 'https://www.google.com/maps/dir/?api=1&destination=' + g.lat + ',' + g.lng + '&travelmode=transit';
  }

  function wireTransit(g) {
    var btn = $('#transit-btn');
    if (!btn) return;
    btn.addEventListener('click', function () {
      modal({
        title: CFG.transit.title,
        html: '<p>' + esc(CFG.transit.confirmText) + '</p>',
        actions: [
          { label: 'Non, je cherche', value: false },
          // Ouverture dans le même geste que le clic (sinon bloquée par Safari).
          { label: 'Ouvrir', value: true, primary: true, onClick: function () { window.open(transitURL(g), '_blank', 'noopener'); } }
        ]
      });
    });
  }

  /* ======================================================================
     Galerie secrète (photos chiffrées, clé dans le lien du QR code)
     ====================================================================== */
  var GALLERY_KEY = CFG.storageKey + ':gallery-key';

  function captureGalleryKey() {
    var m = /[#&]k=([A-Za-z0-9_-]+)/.exec(location.hash || '');
    if (!m) return;
    try { localStorage.setItem(GALLERY_KEY, m[1]); } catch (e) { /* ignoré */ }
    try { history.replaceState(null, '', location.pathname + location.search); } catch (e) { /* ignoré */ }
  }

  function galleryKey() {
    try { return localStorage.getItem(GALLERY_KEY); } catch (e) { return null; }
  }

  var galleryCache = null;
  function loadGallery() {
    var G = CFG.secretGallery;
    var key = galleryKey();
    if (!G || !G.file || !key) return Promise.resolve(null);
    if (galleryCache) return galleryCache;
    galleryCache = fetch(G.file, { cache: 'no-cache' })
      .then(function (r) { if (!r.ok) throw new Error('absent'); return r.arrayBuffer(); })
      .then(function (buf) { return MG.decryptBundle(key, buf); })
      .catch(function () { galleryCache = null; return null; });
    return galleryCache;
  }

  function renderSecretGallery(box) {
    loadGallery().then(function (bundle) {
      if (!bundle || !bundle.photos || !bundle.photos.length || !document.body.contains(box)) return;
      var G = CFG.secretGallery;
      var photos = bundle.photos;
      box.hidden = false;
      box.innerHTML =
        '<p class="kicker">Rien que pour toi</p>' +
        '<h3 class="h3">' + esc(G.title) + '</h3>' +
        '<p class="muted small">' + esc(G.intro) + '</p>' +
        '<div class="slides" id="slides">' + photos.map(function (ph, i) {
          return '<figure class="slide"><div class="polaroid" style="--rot:' + hashRot('g' + i) + 'deg">' +
            '<div class="polaroid-img"><img src="data:' + esc(ph.type || 'image/jpeg') + ';base64,' + ph.data + '" alt="' + esc(ph.caption || '') + '" loading="lazy"></div>' +
            '<figcaption><span class="polaroid-caption">' + esc(ph.caption || '') + '</span></figcaption></div></figure>';
        }).join('') + '</div>' +
        '<div class="slides-nav"><button type="button" class="btn btn-ghost btn-sm" id="slide-prev" aria-label="Photo précédente">' + icon('ico-chevron-up', 'rot-left') + '</button>' +
        '<span class="slides-count" id="slides-count">1 / ' + photos.length + '</span>' +
        '<button type="button" class="btn btn-ghost btn-sm" id="slide-next" aria-label="Photo suivante">' + icon('ico-chevron-up', 'rot-right') + '</button></div>';
      var track = $('#slides');
      var count = $('#slides-count');
      var current = function () { return Math.round(track.scrollLeft / track.clientWidth); };
      var go = function (d) {
        var i = Math.max(0, Math.min(photos.length - 1, current() + d));
        track.scrollTo({ left: i * track.clientWidth, behavior: 'smooth' });
      };
      track.addEventListener('scroll', function () { count.textContent = (current() + 1) + ' / ' + photos.length; }, { passive: true });
      $('#slide-prev').addEventListener('click', function () { go(-1); });
      $('#slide-next').addEventListener('click', function () { go(1); });
    });
  }

  /* ======================================================================
     Stickers : gagnés à chaque étape, à coller librement sur une page
     ====================================================================== */
  function earnedStickers() {
    var list = [];
    CFG.steps.forEach(function (s, i) {
      var arts = s.stickers || (s.sticker ? [s.sticker] : []);
      var done = state.p.finished || i < state.p.currentStep || (i === state.p.currentStep && state.p.phase === 'done');
      if (!done) return;
      arts.forEach(function (art) { list.push({ id: s.id + ':' + art, art: art, step: s.id }); });
    });
    if (state.p.candlesOut && CFG.finale.cake && CFG.finale.cake.sticker) list.push({ id: 'bougies', art: CFG.finale.cake.sticker });
    return list;
  }

  function renderStickerBoard(container, highlightId) {
    var earned = earnedStickers();
    var placed = earned.filter(function (s) { return state.p.stickers[s.id]; });
    var tray = earned.filter(function (s) { return !state.p.stickers[s.id]; });
    container.innerHTML =
      '<p class="card-label">' + icon('ico-heart', 'inline-icon') + esc(UI.stickerBoardTitle || 'Stickers') + '</p>' +
      '<div class="sticker-board" id="sticker-board">' +
      (earned.length ? '' : '<p class="sticker-empty">' + esc(UI.stickerEmpty || '') + '</p>') +
      placed.map(function (s) {
        var pos = state.p.stickers[s.id];
        return '<img class="sticker" draggable="false" data-id="' + s.id + '" src="' + MG.stickerURL(s.art) + '" alt="" ' +
          'style="left:' + (pos.x * 100) + '%;top:' + (pos.y * 100) + '%;--rot:' + stickerRot(s.id) + 'deg">';
      }).join('') +
      '</div>' +
      (tray.length
        ? '<div class="sticker-tray"><p class="small muted">' + esc(UI.stickerHint || '') + '</p><div class="sticker-tray-items">' +
          tray.map(function (s) {
            return '<img class="sticker sticker-new' + (s.step === highlightId || s.id === highlightId ? ' is-fresh' : '') + '" draggable="false" data-id="' + s.id +
              '" src="' + MG.stickerURL(s.art) + '" alt="Nouveau sticker" style="--rot:' + stickerRot(s.id) + 'deg">';
          }).join('') + '</div></div>'
        : '');
    var board = container.querySelector('#sticker-board');
    Array.prototype.forEach.call(container.querySelectorAll('.sticker'), function (el) {
      wireStickerDrag(el, board, function () { renderStickerBoard(container, null); });
    });
  }

  function wireStickerDrag(el, board, rerender) {
    var unblock = (function () {
      var h = function (e) { e.preventDefault(); };
      el.addEventListener('touchstart', h, { passive: false });
      return function () { el.removeEventListener('touchstart', h); };
    })();
    onCleanup(unblock);
    el.addEventListener('pointerdown', function (e) {
      e.preventDefault();
      var r = el.getBoundingClientRect();
      var offX = e.clientX - r.left, offY = e.clientY - r.top;
      var ghost = el.cloneNode(true);
      ghost.classList.add('sticker-ghost');
      ghost.classList.remove('is-fresh');
      ghost.style.width = r.width + 'px';
      ghost.style.height = r.height + 'px';
      ghost.style.left = r.left + 'px';
      ghost.style.top = r.top + 'px';
      document.body.appendChild(ghost);
      el.style.opacity = '0.25';
      try { el.setPointerCapture(e.pointerId); } catch (err) { /* ignoré */ }
      MG.Sound.click();
      function move(ev) {
        ev.preventDefault();
        ghost.style.left = (ev.clientX - offX) + 'px';
        ghost.style.top = (ev.clientY - offY) + 'px';
      }
      function up(ev) {
        el.removeEventListener('pointermove', move);
        el.removeEventListener('pointerup', up);
        el.removeEventListener('pointercancel', up);
        ghost.remove();
        el.style.opacity = '';
        var br = board.getBoundingClientRect();
        var cx = ev.clientX - offX + r.width / 2;
        var cy = ev.clientY - offY + r.height / 2;
        if (ev.type === 'pointerup' && cx >= br.left && cx <= br.right && cy >= br.top && cy <= br.bottom) {
          state.p.stickers[el.getAttribute('data-id')] = {
            x: Math.min(0.92, Math.max(0.08, (cx - br.left) / br.width)),
            y: Math.min(0.9, Math.max(0.1, (cy - br.top) / br.height))
          };
          save();
          MG.Sound.playSequence([[76, 1], [83, 1.5]], 0.08, 0.6);
          vibrate(15);
          rerender();
        }
      }
      el.addEventListener('pointermove', move);
      el.addEventListener('pointerup', up);
      el.addEventListener('pointercancel', up);
    });
  }

  /* ======================================================================
     Polaroïds (avec développement en secouant le téléphone)
     ====================================================================== */
  function polaroidHTML(url, caption, takenAt, id, extraCls) {
    return '<figure class="polaroid ' + (extraCls || '') + '" style="--rot:' + hashRot(id) + 'deg">' +
      '<div class="polaroid-img"><img src="' + url + '" alt="' + esc(caption) + '"><div class="polaroid-latent"></div></div>' +
      '<figcaption><span class="polaroid-caption">' + esc(caption) + '</span>' +
      '<span class="polaroid-date">' + esc(formatStamp(takenAt)) + '</span></figcaption>' +
      '</figure>';
  }

  function trackUrl(blob) {
    var url = URL.createObjectURL(blob);
    onCleanup(function () { URL.revokeObjectURL(url); });
    return url;
  }

  function cameraLabel(text, cls) {
    return '<label class="btn ' + (cls || 'btn-primary') + '">' + icon('ico-camera') + '<span>' + esc(text) + '</span>' +
      '<input type="file" accept="image/*" capture="environment" class="visually-hidden photo-input"></label>';
  }

  // meta : { id, caption, title, order, onSaved }
  function renderPhotoSlot(slot, meta) {
    var token = {};
    slot._token = token;
    return Photos.get(meta.id).then(function (rec) {
      if (slot._token !== token || !document.body.contains(slot)) return;
      if (rec && state.p.developed[meta.id] === false) {
        renderLatent(slot, rec, meta);
        return;
      }
      if (rec) {
        var url = trackUrl(rec.blob);
        slot.innerHTML =
          polaroidHTML(url, rec.caption || meta.caption, rec.takenAt, meta.id) +
          '<div class="photo-actions">' +
          '<button type="button" class="btn btn-ghost btn-sm photo-dl">' + icon('ico-download') + '<span>Enregistrer</span></button>' +
          cameraLabel('Reprendre', 'btn-ghost btn-sm') +
          '</div>';
        slot.querySelector('.photo-dl').addEventListener('click', function () {
          // Le blob est déjà en mémoire : le partage part dans le même geste (iOS).
          deliverFile(rec.blob, photoFileName(meta.id), meta.caption).then(function (res) {
            if (res === 'downloaded') toast('Photo téléchargée.');
          });
        });
      } else {
        slot.innerHTML =
          '<figure class="polaroid polaroid-empty" style="--rot:' + hashRot(meta.id) + 'deg">' +
          '<div class="polaroid-img">' + icon('ico-camera', 'empty-icon') + '<span>Pas encore de photo</span></div>' +
          '<figcaption><span class="polaroid-caption">' + esc(meta.caption) + '</span></figcaption>' +
          '</figure>' +
          '<div class="photo-actions">' + cameraLabel('Prendre une photo souvenir') + '</div>';
      }
      var input = slot.querySelector('.photo-input');
      input.addEventListener('change', function () {
        var file = input.files && input.files[0];
        input.value = '';
        if (!file) return;
        handlePhoto(slot, file, meta);
      });
    });
  }

  // Polaroïd tout juste pris : encore pâle, à développer en secouant ou en tapotant.
  function renderLatent(slot, rec, meta) {
    var url = trackUrl(rec.blob);
    slot.innerHTML =
      polaroidHTML(url, rec.caption || meta.caption, rec.takenAt, meta.id, 'is-latent') +
      '<p class="develop-hint">' + esc(UI.developHint || 'Secoue ton téléphone pour développer la photo.') + '</p>' +
      '<div class="develop-meter"><div class="develop-fill"></div></div>' +
      '<div class="photo-actions">' +
      (CFG.photo.developMode === 'shake' && MG.ShakeDeveloper.supported() ? '<button type="button" class="btn btn-primary btn-sm" id="shake-btn-' + meta.id + '">' + esc(UI.developButton || 'Secouer') + '</button>' : '') +
      '</div>' +
      '<p class="muted tiny center">' + esc(UI.developTap || 'ou tapote la photo') + '</p>';
    var pol = slot.querySelector('.polaroid');
    var fill = slot.querySelector('.develop-fill');
    var dev = new MG.ShakeDeveloper({
      value: 0,
      onProgress: function (v) {
        pol.style.setProperty('--dev', v.toFixed(3));
        fill.style.transform = 'scaleX(' + v.toFixed(3) + ')';
      },
      onDone: function () {
        state.p.developed[meta.id] = true;
        save();
        MG.Sound.success();
        vibrate([20, 40, 20]);
        pol.classList.add('is-developed');
        setTimeout(function () {
          renderPhotoSlot(slot, meta).then(function () { if (meta.onSaved) meta.onSaved(); });
        }, 900);
      }
    });
    onCleanup(function () { dev.destroy(); });
    pol.addEventListener('click', function () {
      dev.bump(0.12);
      pol.classList.remove('is-tapped');
      void pol.offsetWidth;
      pol.classList.add('is-tapped');
    });
    var btn = slot.querySelector('#shake-btn-' + meta.id);
    if (btn) {
      btn.addEventListener('click', function () {
        dev.enable().then(function (ok) {
          if (ok) {
            btn.textContent = 'Secoue ton téléphone !';
            btn.disabled = true;
          } else {
            btn.hidden = true;
            toast('Mouvement non autorisé : tapote la photo pour la développer.');
          }
        });
      });
    }
  }

  function handlePhoto(slot, file, meta) {
    slot.classList.add('is-developing');
    slot.querySelector('.photo-actions').innerHTML = '<p class="muted small center developing-text">Le Polaroïd sort de l’appareil…</p>';
    HS.compressImage(file, { maxWidth: CFG.photo.maxWidth, quality: CFG.photo.quality })
      .then(function (res) {
        return Photos.save(meta.id, res.blob, {
          caption: meta.caption,
          title: meta.title,
          order: meta.order,
          takenAt: Date.now(),
          width: res.width,
          height: res.height
        });
      })
      .then(function () {
        state.p.developed[meta.id] = false;
        save();
        MG.Sound.paper();
        slot.classList.remove('is-developing');
        return renderPhotoSlot(slot, meta);
      })
      .catch(function (err) {
        slot.classList.remove('is-developing');
        toast('Impossible d’enregistrer la photo : ' + (err && err.message ? err.message : 'erreur inconnue'), 'error');
        renderPhotoSlot(slot, meta);
      });
  }

  /* ======================================================================
     Page finale : sceau de cire, bougies, carte, carnet, stickers, planche
     ====================================================================== */
  function renderFinale() {
    var F = CFG.finale;
    var sparkles = '';
    for (var i = 0; i < 18; i++) {
      sparkles += '<span style="--x:' + Math.round(Math.random() * 100) + '%;--d:' + (Math.random() * 2.5).toFixed(2) +
        's;--s:' + (0.6 + Math.random() * 0.8).toFixed(2) + '">' + icon(i % 3 === 0 ? 'ico-heart' : 'ico-star') + '</span>';
    }
    viewEl.innerHTML =
      '<div class="sparkles" aria-hidden="true">' + sparkles + '</div>' +
      '<section class="page page-finale">' +
      '<p class="kicker">' + esc(F.kicker) + '</p>' +
      '<h2 class="display">' + esc(F.title) + '</h2>' +
      ornament() +
      '<div id="letter-zone"></div>' +
      '<div class="card cake-card" id="cake-card"></div>' +
      '<div class="card map-card" id="map"></div>' +
      '<div class="photo-section">' +
      '<p class="card-label center">' + esc(F.photoPrompt) + '</p>' +
      '<div class="photo-slot" id="slot-finale"></div>' +
      '</div>' +
      '<h3 class="h3 center">' + esc(F.galleryTitle) + '</h3>' +
      ornament('ornament-sm') +
      '<div class="gallery" id="gallery"></div>' +
      '<div class="card sticker-card" id="stickers"></div>' +
      '<button type="button" class="btn btn-primary btn-block btn-lg" id="export-btn">' + icon('ico-download') + '<span>' + esc(F.exportLabel) + '</span></button>' +
      '<p class="muted tiny center">Une image PNG avec ta carte, tous tes Polaroïds et tes stickers.</p>' +
      '</section>';

    renderLetter($('#letter-zone'));
    renderCake($('#cake-card'));
    renderMap($('#map'), false);
    renderStickerBoard($('#stickers'), null);

    var gallery = $('#gallery');
    function fillGallery() {
      Photos.getAll().then(function (list) {
        if (!document.body.contains(gallery)) return;
        list = list.filter(function (r) { return state.p.developed[r.id] !== false; });
        if (!list.length) {
          gallery.innerHTML = '<p class="muted center small">Aucune photo pour l’instant. Il n’est pas trop tard pour en prendre une !</p>';
          return;
        }
        gallery.innerHTML = '';
        list.forEach(function (rec) {
          var cell = document.createElement('div');
          cell.className = 'gallery-item';
          cell.innerHTML = polaroidHTML(trackUrl(rec.blob), rec.caption, rec.takenAt, rec.id, 'polaroid-sm') +
            '<button type="button" class="btn btn-ghost btn-sm">' + icon('ico-download') + '<span>Enregistrer</span></button>';
          cell.querySelector('button').addEventListener('click', function () {
            deliverFile(rec.blob, photoFileName(rec.id), rec.caption).then(function (res) {
              if (res === 'downloaded') toast('Photo téléchargée.');
            });
          });
          gallery.appendChild(cell);
        });
      });
    }
    fillGallery();
    renderPhotoSlot($('#slot-finale'), {
      id: 'finale', caption: F.photoCaption, title: F.title, order: 999, onSaved: fillGallery
    });

    $('#export-btn').addEventListener('click', function () {
      var btn = this;
      var label = btn.querySelector('span');
      Photos.getAll().then(function (list) {
        if (!list.length) { toast('Prends au moins une photo d’abord.', 'error'); return; }
        btn.disabled = true;
        label.textContent = 'Assemblage de la planche…';
        return buildContactSheet(list).catch(function () {
          return buildContactSheet(list, { noMap: true });
        }).then(function (blob) {
          return deliverFile(blob, (CFG.photo.fileNamePrefix || 'carnet') + '-planche-souvenir.png', F.sheetTitle);
        }).then(function (res) {
          if (res === 'downloaded') toast('Planche souvenir téléchargée.');
        });
      }).catch(function (err) {
        toast('La planche n’a pas pu être générée : ' + (err && err.message ? err.message : 'erreur'), 'error');
      }).then(function () {
        btn.disabled = false;
        label.textContent = F.exportLabel;
      });
    });
  }

  /* --- Lettre scellée (appui long sur le cachet de cire) --- */
  function letterHTML() {
    var F = CFG.finale;
    return '<div class="card letter">' +
      '<div class="prose">' + paras(F.message) + '</div>' +
      '<p class="signature">' + esc(F.signature) + '</p>' +
      '</div>';
  }

  function renderLetter(zone) {
    var F = CFG.finale;
    var S = F.seal || {};
    if (state.p.sealOpened) { zone.innerHTML = letterHTML(); return; }
    var R = 46, C = 2 * Math.PI * R;
    zone.innerHTML =
      '<div class="envelope" id="envelope">' +
      '<div class="env-back"></div>' +
      '<div class="env-paper"></div>' +
      '<div class="env-front"></div>' +
      '<div class="env-flap"></div>' +
      '<button type="button" class="seal" id="seal" aria-label="Maintenir pour briser le cachet">' +
      '<svg viewBox="0 0 120 120" aria-hidden="true">' +
      '<circle class="seal-ring" cx="60" cy="60" r="' + R + '" stroke-dasharray="' + C.toFixed(1) + '" stroke-dashoffset="' + C.toFixed(1) + '"/>' +
      '<path class="seal-wax" d="M60 18 C72 16 80 24 90 26 C98 34 102 44 102 56 C104 68 98 78 92 88 C82 96 72 102 60 102 C48 104 38 98 28 92 C20 82 16 72 18 60 C16 48 22 38 28 28 C38 20 48 18 60 18 Z"/>' +
      '<circle cx="60" cy="60" r="28" fill="none" stroke="rgba(255,240,225,.35)" stroke-width="2"/>' +
      '<text x="60" y="71" text-anchor="middle">' + esc(S.monogram || CFG.herName.charAt(0)) + '</text>' +
      '<path class="seal-crack" d="M46 24 L56 46 L48 58 L62 72 L54 98"/>' +
      '</svg>' +
      '</button>' +
      '</div>' +
      '<p class="seal-hint">' + esc(S.hint || 'Maintiens le doigt sur le cachet.') + '</p>';

    var seal = $('#seal');
    var ring = seal.querySelector('.seal-ring');
    var env = $('#envelope');
    var raf = 0, start = 0, opened = false;
    var DURATION = 1400;

    function frame() {
      var t = Math.min(1, (performance.now() - start) / DURATION);
      ring.setAttribute('stroke-dashoffset', (C * (1 - t)).toFixed(1));
      if (t >= 1) { open(); return; }
      raf = requestAnimationFrame(frame);
    }
    function cancel() {
      if (opened) return;
      cancelAnimationFrame(raf);
      seal.classList.remove('is-pressing');
      ring.setAttribute('stroke-dashoffset', C.toFixed(1));
    }
    function open() {
      if (opened) return;
      opened = true;
      cancelAnimationFrame(raf);
      MG.Sound.crack();
      vibrate([40, 30, 80]);
      seal.classList.add('is-cracked');
      env.classList.add('is-opening');
      state.p.sealOpened = true;
      save();
      setTimeout(function () {
        if (!document.body.contains(zone)) return;
        zone.innerHTML = letterHTML();
        zone.firstChild.classList.add('is-unfolding');
        MG.Sound.paper();
      }, 1500);
    }
    seal.addEventListener('pointerdown', function (e) {
      e.preventDefault();
      MG.Sound.unlock();
      try { seal.setPointerCapture(e.pointerId); } catch (err) { /* ignoré */ }
      seal.classList.add('is-pressing');
      start = performance.now();
      raf = requestAnimationFrame(frame);
    });
    seal.addEventListener('pointerup', cancel);
    seal.addEventListener('pointercancel', cancel);
    seal.addEventListener('contextmenu', function (e) { e.preventDefault(); });
    seal.addEventListener('keydown', function (e) {
      if ((e.key === 'Enter' || e.key === ' ') && !e.repeat) { e.preventDefault(); seal.dispatchEvent(new PointerEvent('pointerdown')); }
    });
    seal.addEventListener('keyup', function (e) { if (e.key === 'Enter' || e.key === ' ') cancel(); });
    onCleanup(function () { cancelAnimationFrame(raf); });
  }

  /* --- Gâteau : souffler les bougies (micro) ou les toucher --- */
  function renderCake(card) {
    var K = CFG.finale.cake;
    if (!K) { card.remove(); return; }
    var n = K.candles || 5;
    var out = !!state.p.candlesOut;
    var candles = '';
    for (var i = 0; i < n; i++) {
      candles += '<div class="candle' + (out ? ' is-out' : '') + '" data-i="' + i + '" style="--h:' + (54 + (i % 2) * 8) + 'px">' +
        '<button type="button" class="flame" aria-label="Flamme ' + (i + 1) + '"></button><span class="smoke"></span></div>';
    }
    card.innerHTML =
      '<p class="card-label">' + icon('ico-star', 'inline-icon') + esc(K.title) + '</p>' +
      '<div class="cake' + (out ? ' is-done' : ' is-unlit') + '" id="cake">' +
      '<div class="candles">' + candles + '</div>' +
      '<svg class="cake-body" viewBox="0 0 300 150" aria-hidden="true">' +
      '<ellipse cx="150" cy="138" rx="140" ry="10" fill="#2b2a28" opacity=".08"/>' +
      '<rect x="40" y="70" width="220" height="64" rx="10" fill="#e29578"/>' +
      '<path d="M40 86 C60 100 80 76 100 92 C120 106 140 78 160 94 C180 108 200 80 220 94 C238 104 250 86 260 88 V78 H40 Z" fill="#fbf6ee"/>' +
      '<rect x="60" y="20" width="180" height="56" rx="10" fill="#f3d39b"/>' +
      '<path d="M60 32 C80 46 100 22 120 38 C140 52 160 24 180 40 C200 54 220 26 240 36 V28 H60 Z" fill="#fbf6ee"/>' +
      '<g fill="#a9c5a6"><circle cx="90" cy="58" r="4"/><circle cx="150" cy="60" r="4"/><circle cx="210" cy="58" r="4"/></g>' +
      (K.age
        ? '<g fill="#fffaf3"><circle cx="80" cy="112" r="4"/><circle cx="220" cy="112" r="4"/></g>'
        : '<g fill="#fffaf3"><circle cx="80" cy="112" r="4"/><circle cx="130" cy="116" r="4"/><circle cx="180" cy="112" r="4"/><circle cx="230" cy="116" r="4"/></g>') +
      '<rect x="20" y="132" width="260" height="8" rx="4" fill="#8c8579"/>' +
      (K.age ? '<text x="150" y="128" text-anchor="middle" class="cake-age">' + esc(K.age) + '</text>' : '') +
      '</svg>' +
      '</div>' +
      '<div class="blow-meter" id="blow-meter" hidden><div class="blow-fill" id="blow-fill"></div></div>' +
      '<p class="prose small center" id="cake-intro"' + (out ? ' hidden' : '') + '>' + esc(K.intro) + '</p>' +
      '<button type="button" class="btn btn-primary btn-block" id="cake-start"' + (out ? ' hidden' : '') + '>' + esc(K.startLabel) + '</button>' +
      '<button type="button" class="link-discreet center-block" id="cake-tap"' + (out ? ' hidden' : '') + '>' + esc(K.fallbackLabel) + '</button>' +
      '<p class="wish" id="wish"' + (out ? '' : ' hidden') + '>' + esc(K.wish) + '</p>';

    if (out) return;
    var cake = $('#cake');
    var candleEls = card.querySelectorAll('.candle');
    var energy = 0;
    var detector = null;
    var lit = false;

    function remaining() { return card.querySelectorAll('.candle:not(.is-out)').length; }
    function blowOut(el) {
      if (!el || el.classList.contains('is-out')) return;
      el.classList.add('is-out');
      MG.Sound.puff();
      vibrate(20);
      if (remaining() === 0) finish();
    }
    function finish() {
      if (detector) { detector.stop(); detector = null; }
      state.p.candlesOut = true;
      save();
      cake.classList.add('is-done');
      $('#blow-meter').hidden = true;
      $('#cake-start').hidden = true;
      $('#cake-tap').hidden = true;
      $('#cake-intro').hidden = true;
      setTimeout(function () {
        MG.Sound.playSequence([[72, 1], [76, 1], [79, 1], [84, 1], [79, 1], [84, 3]], 0.14, 0.9);
        $('#wish').hidden = false;
        var board = $('#stickers');
        if (board) renderStickerBoard(board, 'bougies');
      }, 500);
    }
    function light() {
      if (lit) return;
      lit = true;
      cake.classList.remove('is-unlit');
      MG.Sound.playSequence([[84, 0.5], [88, 0.5], [91, 1]], 0.09, 0.5);
    }

    Array.prototype.forEach.call(candleEls, function (el) {
      el.querySelector('.flame').addEventListener('click', function () {
        if (!lit) return;
        blowOut(el);
      });
    });

    $('#cake-start').addEventListener('click', function () {
      var btn = this;
      light();
      if (!MG.BlowDetector.supported()) {
        toast('Micro indisponible : touche les flammes.', 'error');
        cake.classList.add('tap-mode');
        btn.hidden = true;
        return;
      }
      btn.disabled = true;
      btn.textContent = 'Le micro t’écoute… souffle !';
      detector = new MG.BlowDetector({
        onLevel: function (lv) { $('#blow-fill').style.transform = 'scaleX(' + lv.toFixed(3) + ')'; },
        onBlow: function (strength) {
          energy += strength * 0.06;
          Array.prototype.forEach.call(card.querySelectorAll('.candle:not(.is-out)'), function (c) { c.classList.add('is-flicker'); });
          if (energy >= 0.35) {
            energy = 0;
            blowOut(card.querySelector('.candle:not(.is-out)'));
          }
        }
      });
      detector.start().then(function () {
        $('#blow-meter').hidden = false;
      }).catch(function () {
        detector = null;
        btn.hidden = true;
        cake.classList.add('tap-mode');
        toast('Micro refusé : touche les flammes pour les éteindre.');
      });
    });
    $('#cake-tap').addEventListener('click', function () {
      light();
      cake.classList.add('tap-mode');
      $('#cake-start').hidden = true;
      this.hidden = true;
    });
    onCleanup(function () { if (detector) detector.stop(); });
  }

  /* ======================================================================
     Planche souvenir PNG (assemblée sur <canvas>)
     ====================================================================== */
  function buildContactSheet(list, opts) {
    opts = opts || {};
    var F = CFG.finale;
    list = list.filter(function (r) { return state.p.developed[r.id] !== false; });
    var earned = earnedStickers();
    var stickerImgs = earned.map(function (s) { return loadImage(MG.stickerURL(s.art)).catch(function () { return null; }); });
    var mapPromise = CFG.map && !opts.noMap
      ? (function () {
          var c = document.createElement('canvas');
          return drawMap(c, 650, 488, 2, false).then(function () { return c; }).catch(function () { return null; });
        })()
      : Promise.resolve(null);
    return ensureFonts().then(function () {
      return Promise.all([
        Promise.all(list.map(function (rec) { return loadBlobImage(rec.blob); })),
        mapPromise,
        Promise.all(stickerImgs)
      ]);
    }).then(function (res) {
      var images = res[0], mapImg = res[1], stImgs = res[2];
      var W = 1800, pad = 110, gap = 70;
      var cols = list.length === 1 ? 1 : 2;
      var cardW = cols === 1 ? 900 : (W - pad * 2 - gap) / 2;
      var border = Math.round(cardW * 0.05);
      var imgSize = cardW - border * 2;
      var capH = Math.round(cardW * 0.2);
      var cardH = border + imgSize + capH;
      var rows = Math.ceil(list.length / cols);
      var headerH = 380, footerH = 180;
      var mapW = 1300, mapH = mapImg ? Math.round(mapW * 0.75) : 0;
      var mapBlock = mapImg ? mapH + 110 : 0;
      var boardW = 1300, boardH = earned.length ? Math.round(boardW * 0.62) : 0;
      var boardBlock = earned.length ? boardH + 170 : 0;
      var photosH = rows ? rows * cardH + (rows - 1) * gap : 0;
      var H = headerH + mapBlock + photosH + boardBlock + footerH;

      // iOS limite la surface d’un canvas (~16,7 Mpx) : on réduit si besoin.
      var scale = Math.min(1, Math.sqrt(16000000 / (W * H)));
      var canvas = document.createElement('canvas');
      canvas.width = Math.round(W * scale);
      canvas.height = Math.round(H * scale);
      var ctx = canvas.getContext('2d');
      ctx.scale(scale, scale);

      // Fond papier
      ctx.fillStyle = '#f4ecdf';
      ctx.fillRect(0, 0, W, H);
      var seed = 11;
      var rand = function () { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
      for (var i = 0; i < 30000; i++) {
        ctx.fillStyle = rand() > 0.5 ? 'rgba(90,70,50,0.05)' : 'rgba(255,255,255,0.18)';
        ctx.fillRect(rand() * W, rand() * H, 2, 2);
      }
      ctx.strokeStyle = 'rgba(43,42,40,0.25)';
      ctx.lineWidth = 2;
      ctx.strokeRect(40, 40, W - 80, H - 80);

      // En-tête
      ctx.textAlign = 'center';
      ctx.textBaseline = 'alphabetic';
      ctx.fillStyle = '#e29578';
      ctx.font = '500 30px "DM Sans", system-ui, sans-serif';
      ctx.fillText(F.sheetSubtitle.toUpperCase(), W / 2, 150);
      ctx.fillStyle = '#2b2a28';
      ctx.font = 'italic 600 96px Fraunces, Georgia, serif';
      ctx.fillText(F.sheetTitle, W / 2, 255);
      drawSprig(ctx, W / 2, 305, 1.6);

      var y = headerH;

      // Carte
      if (mapImg) {
        var mx = (W - mapW) / 2;
        ctx.save();
        ctx.translate(W / 2, y + mapH / 2);
        ctx.rotate(-0.6 * Math.PI / 180);
        ctx.translate(-W / 2, -(y + mapH / 2));
        ctx.shadowColor = 'rgba(43,42,40,0.2)';
        ctx.shadowBlur = 26;
        ctx.shadowOffsetY = 10;
        ctx.fillStyle = '#fffdf8';
        ctx.fillRect(mx - 18, y - 18, mapW + 36, mapH + 36);
        ctx.shadowColor = 'transparent';
        ctx.drawImage(mapImg, mx, y, mapW, mapH);
        ctx.restore();
        drawTape(ctx, mx + 40, y - 26, -8);
        drawTape(ctx, mx + mapW - 170, y - 26, 7);
        y += mapBlock;
      }

      // Polaroïds
      list.forEach(function (rec, i) {
        var col = i % cols, row = Math.floor(i / cols);
        var rowCount = Math.min(cols, list.length - row * cols);
        var rowW = rowCount * cardW + (rowCount - 1) * gap;
        var x = (W - rowW) / 2 + col * (cardW + gap);
        var py = y + row * (cardH + gap);
        var rot = hashRot(rec.id) * Math.PI / 180;
        ctx.save();
        ctx.translate(x + cardW / 2, py + cardH / 2);
        ctx.rotate(rot);
        ctx.translate(-cardW / 2, -cardH / 2);
        ctx.shadowColor = 'rgba(43,42,40,0.22)';
        ctx.shadowBlur = 30;
        ctx.shadowOffsetY = 12;
        ctx.fillStyle = '#fffdf8';
        ctx.fillRect(0, 0, cardW, cardH);
        ctx.shadowColor = 'transparent';
        var img = images[i].img;
        var iw = img.naturalWidth, ih = img.naturalHeight;
        var side = Math.min(iw, ih);
        ctx.drawImage(img, (iw - side) / 2, (ih - side) / 2, side, side, border, border, imgSize, imgSize);
        ctx.strokeStyle = 'rgba(43,42,40,0.08)';
        ctx.strokeRect(border, border, imgSize, imgSize);
        ctx.fillStyle = '#2b2a28';
        ctx.textAlign = 'center';
        ctx.font = 'italic 400 ' + Math.round(cardW * 0.052) + 'px Fraunces, Georgia, serif';
        ctx.fillText(fitText(ctx, rec.caption || '', cardW - border * 2), cardW / 2, border + imgSize + capH * 0.48);
        ctx.fillStyle = '#7a736a';
        ctx.font = '500 ' + Math.round(cardW * 0.03) + 'px "DM Sans", system-ui, sans-serif';
        ctx.fillText(formatStamp(rec.takenAt), cardW / 2, border + imgSize + capH * 0.8);
        ctx.restore();
      });
      y += photosH;

      // Page de stickers
      if (earned.length) {
        y += 110;
        var bx = (W - boardW) / 2;
        ctx.fillStyle = '#6d8c69';
        ctx.textAlign = 'center';
        ctx.font = '700 26px "DM Sans", system-ui, sans-serif';
        ctx.fillText((UI.stickerBoardTitle || 'Stickers').toUpperCase(), W / 2, y - 24);
        ctx.fillStyle = '#fbf6ee';
        ctx.strokeStyle = 'rgba(43,42,40,0.18)';
        ctx.lineWidth = 2;
        roundRect(ctx, bx, y, boardW, boardH, 24);
        ctx.fill();
        ctx.stroke();
        ctx.fillStyle = 'rgba(43,42,40,0.12)';
        for (var dx = bx + 30; dx < bx + boardW; dx += 40) {
          for (var dy = y + 30; dy < y + boardH; dy += 40) ctx.fillRect(dx, dy, 3, 3);
        }
        var size = boardW * 0.17;
        var loose = 0;  // stickers pas encore collés : rangés en bas de la page
        earned.forEach(function (s, k) {
          var im = stImgs[k];
          if (!im) return;
          var pos = state.p.stickers[s.id];
          if (!pos) { pos = { x: 0.13 + (loose % 6) * 0.15, y: 0.8 }; loose++; }
          ctx.save();
          ctx.translate(bx + pos.x * boardW, y + pos.y * boardH);
          ctx.rotate(stickerRot(s.id) * Math.PI / 180);
          ctx.shadowColor = 'rgba(43,42,40,0.25)';
          ctx.shadowBlur = 14;
          ctx.shadowOffsetY = 6;
          ctx.drawImage(im, -size / 2, -size / 2, size, size);
          ctx.restore();
        });
        y += boardH + 60;
      }

      // Pied de page
      ctx.textAlign = 'center';
      ctx.fillStyle = '#5a554e';
      ctx.font = 'italic 400 34px Fraunces, Georgia, serif';
      ctx.fillText(CFG.finale.signature, W / 2, H - 95);

      images.forEach(function (im) { URL.revokeObjectURL(im.url); });

      return new Promise(function (resolve, reject) {
        try {
          canvas.toBlob(function (blob) {
            canvas.width = 0;
            canvas.height = 0;
            if (blob) resolve(blob);
            else reject(new Error('Export PNG impossible'));
          }, 'image/png');
        } catch (err) {
          reject(err);   // canvas « contaminé » : on réessaiera sans la carte
        }
      });
    });
  }

  function roundRect(ctx, x, y, w, h, r) {
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + w, y, x + w, y + h, r);
    ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r);
    ctx.arcTo(x, y, x + w, y, r);
    ctx.closePath();
  }

  function drawTape(ctx, x, y, deg) {
    ctx.save();
    ctx.translate(x + 65, y + 18);
    ctx.rotate(deg * Math.PI / 180);
    ctx.fillStyle = 'rgba(234,192,122,0.45)';
    ctx.fillRect(-65, -18, 130, 36);
    ctx.restore();
  }

  function fitText(ctx, text, maxW) {
    if (ctx.measureText(text).width <= maxW) return text;
    var t = text;
    while (t.length > 1 && ctx.measureText(t + '…').width > maxW) t = t.slice(0, -1);
    return t + '…';
  }

  function drawSprig(ctx, cx, cy, s) {
    ctx.save();
    ctx.translate(cx, cy);
    ctx.scale(s, s);
    ctx.strokeStyle = '#a9c5a6';
    ctx.fillStyle = '#a9c5a6';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(-90, 0); ctx.lineTo(-20, 0);
    ctx.moveTo(20, 0); ctx.lineTo(90, 0);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(0, -10);
    ctx.bezierCurveTo(-7, -3, -7, 4, 0, 10);
    ctx.bezierCurveTo(7, 4, 7, -3, 0, -10);
    ctx.fill();
    ctx.restore();
  }

  /* ======================================================================
     Mode développeur
     ====================================================================== */
  function isDev() { return Session.get('dev') === true; }

  function enableDev() {
    Session.set('dev', true);
    $('#dev-fab').hidden = false;
  }

  function openDevPanel() {
    state.devOpen = true;
    var panel = $('#dev-panel');
    panel.hidden = false;
    refreshDevPanel();
    requestAnimationFrame(function () { panel.classList.add('is-open'); });
  }

  function closeDevPanel() {
    state.devOpen = false;
    var panel = $('#dev-panel');
    panel.classList.remove('is-open');
    setTimeout(function () { if (!state.devOpen) panel.hidden = true; }, 250);
  }

  function goTo(target) {
    if (target === 'teasing') {
      Session.set('forceMode', 'teasing');
    } else if (target === 'welcome') {
      Session.set('forceMode', 'hunt');
      state.p.started = false;
      state.p.finished = false;
      state.p.currentStep = 0;
      state.p.phase = null;
    } else if (target === 'finale') {
      Session.set('forceMode', 'hunt');
      state.p.started = true;
      state.p.finished = true;
    } else if (target === 'real') {
      Session.remove('forceMode');
    } else {
      var i = parseInt(target, 10);
      Session.set('forceMode', 'hunt');
      state.p.started = true;
      state.p.finished = false;
      state.p.currentStep = i;
      state.p.phase = firstPhase(CFG.steps[i]);
      state.p.challengeIndex[CFG.steps[i].id] = 0;
    }
    state.justArrived = null;
    state.turn = true;
    save();
    closeDevPanel();
    render();
  }

  function refreshDevPanel() {
    var panel = $('#dev-panel');
    if (!state.devOpen) return;
    var forced = Session.get('forceMode');
    var realMode = Date.now() >= unlockTime() ? 'samedi (jeu)' : 'vendredi (teasing)';
    var p = state.p;
    var where = 'Teasing';
    if (currentMode() !== 'teasing') {
      if (p.finished) where = 'Page finale';
      else if (!p.started) where = 'Accueil du samedi';
      else {
        var st = CFG.steps[p.currentStep];
        where = 'Étape ' + (p.currentStep + 1) + ' · « ' + (p.phase || '?') + ' »' +
          (p.phase === 'challenge' ? ' ' + (chIndex(st) + 1) + '/' + challengesOf(st).length : '');
      }
    }
    var stepBtns = CFG.steps.map(function (s, i) {
      return '<button type="button" class="btn btn-ghost btn-sm" data-go="' + i + '">Étape ' + (i + 1) + '</button>';
    }).join('');

    panel.innerHTML =
      '<div class="sheet-backdrop" data-close></div>' +
      '<div class="sheet-card" role="dialog" aria-label="Panneau développeur">' +
      '<div class="sheet-handle"></div>' +
      '<div class="sheet-head"><h3 class="h3">Panneau développeur</h3>' +
      '<button type="button" class="btn btn-ghost btn-sm" data-close>Fermer</button></div>' +
      '<dl class="dev-info">' +
      '<div><dt>Vue actuelle</dt><dd>' + esc(where) + '</dd></div>' +
      '<div><dt>Mode forcé</dt><dd>' + (forced ? esc(forced) : 'non (heure réelle)') + '</dd></div>' +
      '<div><dt>Heure réelle</dt><dd>' + realMode + '</dd></div>' +
      '<div><dt>Ouverture</dt><dd>' + esc(formatUnlock()) + '</dd></div>' +
      '</dl>' +
      '<p class="card-label">Codes de secours</p>' +
      '<div class="dev-codes">' + CFG.steps.filter(function (s) { return s.gps; }).map(function (s) {
        return '<div><span>' + esc(s.mapLabel || s.title) + '</span><strong>' + esc(s.gps.rescueCode) + '</strong></div>';
      }).join('') + '</div>' +
      '<p class="muted tiny">Galerie secrète : ' + (galleryKey() ? 'clé présente sur cet appareil' : 'aucune clé (ouvrir le lien du QR code)') + '</p>' +
      '<p class="card-label">Aller à</p>' +
      '<div class="dev-grid">' +
      '<button type="button" class="btn btn-ghost btn-sm" data-go="teasing">Teasing (vendredi)</button>' +
      '<button type="button" class="btn btn-ghost btn-sm" data-go="welcome">Accueil samedi</button>' +
      stepBtns +
      '<button type="button" class="btn btn-ghost btn-sm" data-go="finale">Page finale</button>' +
      '<button type="button" class="btn btn-ghost btn-sm" data-go="real">Heure réelle</button>' +
      '</div>' +
      '<p class="card-label">Actions</p>' +
      '<div class="dev-grid">' +
      '<button type="button" class="btn btn-primary btn-sm" data-act="gps"' + (state.gpsUnlock ? '' : ' disabled') + '>Simuler la validation GPS</button>' +
      '<button type="button" class="btn btn-primary btn-sm" data-act="solve"' + (state.challengeSolve ? '' : ' disabled') + '>Résoudre l’épreuve</button>' +
      '<button type="button" class="btn btn-ghost btn-sm" data-act="scratch">Réinitialiser le grattage</button>' +
      '<button type="button" class="btn btn-ghost btn-sm" data-act="finale-fx">Refermer lettre et bougies</button>' +
      '<button type="button" class="btn btn-danger btn-sm" data-act="reset">Tout réinitialiser</button>' +
      '<button type="button" class="btn btn-ghost btn-sm" data-act="quit">Quitter le mode dev</button>' +
      '</div>' +
      '<p class="muted tiny">Les réglages « forcés » ne valent que pour cet onglet (sessionStorage). La progression et les photos, elles, sont enregistrées sur cet appareil.</p>' +
      '</div>';

    Array.prototype.forEach.call(panel.querySelectorAll('[data-close]'), function (el) {
      el.addEventListener('click', closeDevPanel);
    });
    Array.prototype.forEach.call(panel.querySelectorAll('[data-go]'), function (el) {
      el.addEventListener('click', function () { goTo(el.getAttribute('data-go')); });
    });
    Array.prototype.forEach.call(panel.querySelectorAll('[data-act]'), function (el) {
      el.addEventListener('click', function () {
        var act = el.getAttribute('data-act');
        if (act === 'gps' && state.gpsUnlock) { closeDevPanel(); state.gpsUnlock(); }
        if (act === 'solve' && state.challengeSolve) { closeDevPanel(); state.challengeSolve(); }
        if (act === 'scratch') {
          state.p.scratch = { done: false, strokes: [] };
          save();
          closeDevPanel();
          render();
        }
        if (act === 'finale-fx') {
          state.p.sealOpened = false;
          state.p.candlesOut = false;
          delete state.p.stickers.bougies;
          save();
          closeDevPanel();
          render();
        }
        if (act === 'reset') {
          confirmDialog('Tout réinitialiser ?', '<p>La progression, le grattage, les stickers et toutes les photos de cet appareil seront effacés.</p>', 'Effacer').then(function (ok) {
            if (!ok) return;
            Progress.reset();
            state.p = Progress.load();
            state.justArrived = null;
            Photos.clear().then(function () {
              toast('Progression réinitialisée.');
              closeDevPanel();
              render();
            });
          });
        }
        if (act === 'quit') {
          Session.remove('dev');
          Session.remove('forceMode');
          $('#dev-fab').hidden = true;
          closeDevPanel();
          render();
        }
      });
    });
  }

  function setupDevAccess() {
    var params = new URLSearchParams(location.search);
    if (params.get('dev') === '1') enableDev();
    if (isDev()) $('#dev-fab').hidden = false;

    $('#dev-fab').addEventListener('click', openDevPanel);

    // 5 tapes rapides sur le titre, puis code PIN.
    var taps = [];
    $('#brand').addEventListener('click', function () {
      var now = Date.now();
      taps = taps.filter(function (t) { return now - t < CFG.dev.tapWindowMs; });
      taps.push(now);
      if (taps.length < CFG.dev.tapCount) return;
      taps = [];
      if (isDev()) { openDevPanel(); return; }
      modal({
        title: 'Code développeur',
        input: { placeholder: 'PIN', attrs: 'type="password" inputmode="numeric" autocomplete="off" maxlength="12"' },
        actions: [{ label: 'Annuler', value: false }, { label: 'Entrer', value: true, primary: true }]
      }).then(function (r) {
        if (!r.value) return;
        if (String(r.input).trim() === String(CFG.dev.pin)) {
          enableDev();
          openDevPanel();
        } else {
          toast('Code incorrect.', 'error');
        }
      });
    });
  }

  /* ======================================================================
     Démarrage
     ====================================================================== */
  function init() {
    captureGalleryKey();
    renderChrome();
    setupDevAccess();
    render();
    // Retour depuis le cache de navigation (bouton précédent sur iOS).
    window.addEventListener('pageshow', function (e) {
      if (e.persisted) { state.p = Progress.load(); render(); }
    });
    // Le passage à samedi pendant que la page reste ouverte en arrière-plan.
    document.addEventListener('visibilitychange', function () {
      if (document.visibilityState === 'visible' && !Session.get('forceMode')) {
        var mode = currentMode();
        if (document.body.getAttribute('data-mode') !== mode) render();
      }
    });
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
