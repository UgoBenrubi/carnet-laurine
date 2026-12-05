/* ==========================================================================
   app.js — Orchestration : vues, progression, photos, mode développeur
   ========================================================================== */
(function () {
  'use strict';

  var CFG = window.HUNT_CONFIG;
  var HS = window.HuntStorage;
  var MG = window.MiniGames;
  var Progress = HS.Progress, Photos = HS.Photos, Session = HS.Session;

  var viewEl = document.getElementById('view');
  var IS_IOS = /iPad|iPhone|iPod/.test(navigator.userAgent) ||
    (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);

  var state = {
    p: Progress.load(),
    cleanups: [],
    justArrived: null,     // id d’étape tout juste atteinte via GPS (bandeau d’arrivée)
    gpsUnlock: null,       // fonction de validation GPS de la vue courante (mode dev)
    challengeSolve: null,  // fonction de résolution de l’épreuve courante (mode dev)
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
     Rendu principal
     ====================================================================== */
  function render() {
    runCleanups();
    var mode = currentMode();
    document.body.setAttribute('data-mode', mode);
    viewEl.innerHTML = '';
    viewEl.classList.remove('is-entering');
    void viewEl.offsetWidth;
    viewEl.classList.add('is-entering');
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
    $('#brand-sub').textContent = CFG.siteSubtitle;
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
      '</section>';

    // Compte à rebours
    var cells = {};
    Array.prototype.forEach.call(viewEl.querySelectorAll('.cd-num'), function (el) { cells[el.getAttribute('data-u')] = el; });
    var pad = function (n) { return n < 10 ? '0' + n : String(n); };
    var tick = function () {
      var diff = Math.max(0, unlockTime() - Date.now());
      var s = Math.floor(diff / 1000);
      cells.d.textContent = pad(Math.floor(s / 86400));
      cells.h.textContent = pad(Math.floor((s % 86400) / 3600));
      cells.m.textContent = pad(Math.floor((s % 3600) / 60));
      cells.s.textContent = pad(s % 60);
      if (diff <= 0 && !Session.get('forceMode')) {
        clearInterval(timer);
        render();
      }
    };
    var timer = setInterval(tick, 1000);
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
      state.p.startedAt = state.p.startedAt || Date.now();
      save();
      render();
    });
  }

  /* ---------------------------- Étapes ---------------------------- */
  function firstPhase(step) {
    if (step.gps) return 'gps';
    if (step.challenge) return 'challenge';
    return 'done';
  }
  function isLastStep(idx) { return idx >= CFG.steps.length - 1; }

  function finishHunt() {
    state.p.finished = true;
    state.p.finishedAt = Date.now();
    save();
    render();
  }

  // Passe à la phase suivante de l’étape courante.
  function advance() {
    var idx = state.p.currentStep;
    var step = CFG.steps[idx];
    var phase = state.p.phase || firstPhase(step);
    if (phase === 'gps') {
      if (step.challenge) state.p.phase = 'challenge';
      else if (isLastStep(idx)) { finishHunt(); return; }
      else state.p.phase = 'done';
    } else if (phase === 'challenge') {
      state.p.solved[step.id] = true;
      if (isLastStep(idx) && !step.success) { finishHunt(); return; }
      state.p.phase = 'done';
    } else {
      if (isLastStep(idx)) { finishHunt(); return; }
      state.p.currentStep = idx + 1;
      state.p.phase = firstPhase(CFG.steps[idx + 1]);
    }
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
    if (phase === 'gps' && !step.gps) phase = step.challenge ? 'challenge' : 'done';
    if (phase === 'challenge' && !step.challenge) phase = 'done';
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

    var openRescue = wireRescue(g.rescueCode, unlock);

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
        input.classList.remove('is-wrong');
        void input.offsetWidth;
        input.classList.add('is-wrong');
        toast('Ce n’est pas le bon code.', 'error');
      }
    });
    return open;
  }

  /* ---------------------------- Phase épreuve ---------------------------- */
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

  function renderChallenge(step, idx) {
    var c = step.challenge;
    var intro = step.gps ? '' : '<div class="prose">' + paras(step.intro) + '</div>' + stepImage(step);
    viewEl.innerHTML =
      '<section class="page page-step">' +
      stepHeader(step, idx) +
      arrivalBanner(step) +
      intro +
      '<div class="card challenge-card" id="challenge"></div>' +
      '<div id="hints"></div>' +
      '</section>';
    var box = $('#challenge');
    state.challengeSolve = solveChallenge;

    if (c.type === 'riddle') renderRiddle(box, step);
    else if (c.type === 'lock') renderLock(box, step);
    else if (c.type === 'puzzle') renderPuzzle(box, step);
    else if (c.type === 'cipher') renderCipher(box, step);
    else box.innerHTML = '<p>Type d’épreuve inconnu : ' + esc(c.type) + '</p>';

    renderHints($('#hints'), step);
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
            input.classList.remove('is-wrong');
            void input.offsetWidth;
            input.classList.add('is-wrong');
            toast('Pas tout à fait… réessaie !', 'error');
          }
        });
      }
    };
  }

  function renderRiddle(box, step) {
    var c = step.challenge;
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

  function renderLock(box, step) {
    var c = step.challenge;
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
      MG.Sound.unlock();
      if (MG.normalize(lock.getValue()) === MG.normalize(c.combination)) {
        lock.open();
        this.disabled = true;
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

  function renderPuzzle(box, step) {
    var c = step.challenge;
    var url = c.imageSrc || MG.buildPuzzleSVG({
      title: c.illustration && c.illustration.title,
      subtitle: c.illustration && c.illustration.subtitle,
      name: CFG.herName
    });
    box.innerHTML =
      '<p class="card-label">Le puzzle</p>' +
      '<div class="prose small">' + paras(c.prompt) + '</div>' +
      '<div class="puzzle-frame"><div id="puzzle"></div></div>' +
      '<div class="reveal" id="puzzle-reveal" hidden>' +
      ornament('ornament-sm') +
      '<p class="kicker">Ta surprise</p>' +
      '<h3 class="h3">' + esc(c.revealTitle) + '</h3>' +
      '<div class="prose">' + paras(c.revealText) + '</div>' +
      '<button type="button" class="btn btn-primary btn-block" id="puzzle-next">Continuer</button>' +
      '</div>';

    function showReveal() {
      var r = $('#puzzle-reveal');
      if (!r) return;
      r.hidden = false;
      setTimeout(function () { r.scrollIntoView({ behavior: 'smooth', block: 'start' }); }, 150);
    }
    var puzzle = new MG.TilePuzzle($('#puzzle'), {
      imageUrl: url,
      size: 3,
      order: state.p.puzzleOrder[step.id],
      onChange: function (order) { state.p.puzzleOrder[step.id] = order; save(); },
      onSolved: function () {
        MG.Sound.success();
        vibrate([20, 40, 20, 40, 80]);
        setTimeout(showReveal, 700);
      }
    });
    onCleanup(function () { puzzle.destroy(); });
    if (puzzle.isSolved()) showReveal();
    $('#puzzle-next').addEventListener('click', function () { advance(); });
    // En mode dev, « résoudre » remet les tuiles en ordre puis révèle.
    state.challengeSolve = function () {
      state.p.puzzleOrder[step.id] = null;
      advance();
    };
  }

  function renderCipher(box, step) {
    var c = step.challenge;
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

  /* ---------------------------- Indices progressifs ---------------------------- */
  function renderHints(container, step) {
    var hints = (step.challenge && step.challenge.hints) || [];
    if (!hints.length) { container.innerHTML = ''; return; }
    var opened = Math.min(state.p.hintsOpened[step.id] || 0, hints.length);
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
          state.p.hintsOpened[step.id] = i + 1;
          save();
          renderHints(container, step);
        });
      });
    }
  }

  /* ---------------------------- Phase réussite + photo ---------------------------- */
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
      '<div class="photo-section">' +
      '<p class="card-label center">Photo souvenir de l’étape</p>' +
      '<div class="photo-slot" id="slot"></div>' +
      '</div>' +
      '<button type="button" class="btn btn-primary btn-block btn-lg" id="next-btn">' + esc(nextLabel) + '</button>' +
      '</section>';
    renderPhotoSlot($('#slot'), { id: step.id, caption: step.polaroidCaption, title: step.title, order: idx });
    $('#next-btn').addEventListener('click', function () { advance(); });
  }

  /* ======================================================================
     Polaroïds
     ====================================================================== */
  function polaroidHTML(url, caption, takenAt, id, extraCls) {
    return '<figure class="polaroid ' + (extraCls || '') + '" style="--rot:' + hashRot(id) + 'deg">' +
      '<div class="polaroid-img"><img src="' + url + '" alt="' + esc(caption) + '"></div>' +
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

  function handlePhoto(slot, file, meta) {
    slot.classList.add('is-developing');
    slot.querySelector('.photo-actions').innerHTML = '<p class="muted small center developing-text">Développement du Polaroïd…</p>';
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
        MG.Sound.success();
        toast('Photo rangée dans le carnet.');
        slot.classList.remove('is-developing');
        return renderPhotoSlot(slot, meta);
      })
      .then(function () { if (meta.onSaved) meta.onSaved(); })
      .catch(function (err) {
        slot.classList.remove('is-developing');
        toast('Impossible d’enregistrer la photo : ' + (err && err.message ? err.message : 'erreur inconnue'), 'error');
        renderPhotoSlot(slot, meta);
      });
  }

  /* ======================================================================
     Page finale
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
      '<div class="card letter">' +
      '<div class="prose">' + paras(F.message) + '</div>' +
      '<p class="signature">' + esc(F.signature) + '</p>' +
      '</div>' +

      '<div class="photo-section">' +
      '<p class="card-label center">' + esc(F.photoPrompt) + '</p>' +
      '<div class="photo-slot" id="slot-finale"></div>' +
      '</div>' +

      '<h3 class="h3 center">' + esc(F.galleryTitle) + '</h3>' +
      ornament('ornament-sm') +
      '<div class="gallery" id="gallery"></div>' +
      '<button type="button" class="btn btn-primary btn-block btn-lg" id="export-btn">' + icon('ico-download') + '<span>' + esc(F.exportLabel) + '</span></button>' +
      '<p class="muted tiny center">Une image PNG regroupant tous les Polaroïds de la journée.</p>' +
      '</section>';

    var gallery = $('#gallery');
    function fillGallery() {
      Photos.getAll().then(function (list) {
        if (!document.body.contains(gallery)) return;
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
        return buildContactSheet(list).then(function (blob) {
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

  /* ======================================================================
     Planche souvenir PNG (assemblée sur <canvas>)
     ====================================================================== */
  function loadBlobImage(blob) {
    return new Promise(function (resolve, reject) {
      var url = URL.createObjectURL(blob);
      var img = new Image();
      img.onload = function () { resolve({ img: img, url: url }); };
      img.onerror = function () { URL.revokeObjectURL(url); reject(new Error('Photo illisible')); };
      img.src = url;
    });
  }

  function buildContactSheet(list) {
    var F = CFG.finale;
    return ensureFonts().then(function () {
      return Promise.all(list.map(function (rec) { return loadBlobImage(rec.blob); }));
    }).then(function (images) {
      var W = 1800, pad = 110, gap = 70;
      var cols = list.length === 1 ? 1 : 2;
      var cardW = cols === 1 ? 900 : (W - pad * 2 - gap) / 2;
      var border = Math.round(cardW * 0.05);
      var imgSize = cardW - border * 2;
      var capH = Math.round(cardW * 0.2);
      var cardH = border + imgSize + capH;
      var rows = Math.ceil(list.length / cols);
      var headerH = 380, footerH = 180;
      var H = headerH + rows * cardH + (rows - 1) * gap + footerH;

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
      for (var i = 0; i < 26000; i++) {
        ctx.fillStyle = rand() > 0.5 ? 'rgba(90,70,50,0.05)' : 'rgba(255,255,255,0.18)';
        ctx.fillRect(rand() * W, rand() * H, 2, 2);
      }
      ctx.strokeStyle = 'rgba(43,42,40,0.25)';
      ctx.lineWidth = 2;
      ctx.strokeRect(40, 40, W - 80, H - 80);

      // En-tête
      ctx.textAlign = 'center';
      ctx.textBaseline = 'alphabetic';
      ctx.fillStyle = '#c4673f';
      ctx.font = '500 30px "DM Sans", system-ui, sans-serif';
      ctx.fillText(F.sheetSubtitle.toUpperCase(), W / 2, 150);
      ctx.fillStyle = '#2b2a28';
      ctx.font = 'italic 600 96px Fraunces, Georgia, serif';
      ctx.fillText(F.sheetTitle, W / 2, 255);
      drawSprig(ctx, W / 2, 305, 1.6);

      // Polaroïds
      list.forEach(function (rec, i) {
        var col = i % cols, row = Math.floor(i / cols);
        var rowCount = Math.min(cols, list.length - row * cols);
        var rowW = rowCount * cardW + (rowCount - 1) * gap;
        var x = (W - rowW) / 2 + col * (cardW + gap);
        var y = headerH + row * (cardH + gap);
        var rot = hashRot(rec.id) * Math.PI / 180;
        ctx.save();
        ctx.translate(x + cardW / 2, y + cardH / 2);
        ctx.rotate(rot);
        ctx.translate(-cardW / 2, -cardH / 2);
        ctx.shadowColor = 'rgba(43,42,40,0.22)';
        ctx.shadowBlur = 30;
        ctx.shadowOffsetY = 12;
        ctx.fillStyle = '#fffdf8';
        ctx.fillRect(0, 0, cardW, cardH);
        ctx.shadowColor = 'transparent';
        // Image recadrée en carré (centre)
        var img = images[i].img;
        var iw = img.naturalWidth, ih = img.naturalHeight;
        var side = Math.min(iw, ih);
        ctx.drawImage(img, (iw - side) / 2, (ih - side) / 2, side, side, border, border, imgSize, imgSize);
        ctx.strokeStyle = 'rgba(43,42,40,0.08)';
        ctx.strokeRect(border, border, imgSize, imgSize);
        // Légende
        ctx.fillStyle = '#2b2a28';
        ctx.textAlign = 'center';
        ctx.font = 'italic 400 ' + Math.round(cardW * 0.052) + 'px Fraunces, Georgia, serif';
        ctx.fillText(fitText(ctx, rec.caption || '', cardW - border * 2), cardW / 2, border + imgSize + capH * 0.48);
        ctx.fillStyle = '#7a736a';
        ctx.font = '500 ' + Math.round(cardW * 0.03) + 'px "DM Sans", system-ui, sans-serif';
        ctx.fillText(formatStamp(rec.takenAt), cardW / 2, border + imgSize + capH * 0.8);
        ctx.restore();
      });

      // Pied de page
      ctx.textAlign = 'center';
      ctx.fillStyle = '#5a554e';
      ctx.font = 'italic 400 34px Fraunces, Georgia, serif';
      ctx.fillText(CFG.finale.signature, W / 2, H - 95);

      images.forEach(function (im) { URL.revokeObjectURL(im.url); });

      return new Promise(function (resolve, reject) {
        canvas.toBlob(function (blob) {
          canvas.width = 0;
          canvas.height = 0;
          if (blob) resolve(blob);
          else reject(new Error('Export PNG impossible'));
        }, 'image/png');
      });
    });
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
    ctx.strokeStyle = '#8fa58a';
    ctx.fillStyle = '#8fa58a';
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
    }
    state.justArrived = null;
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
    var where = currentMode() === 'teasing' ? 'Teasing' :
      p.finished ? 'Page finale' : !p.started ? 'Accueil du samedi' :
        'Étape ' + (p.currentStep + 1) + ' · phase « ' + (p.phase || '?') + ' »';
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
        if (act === 'reset') {
          confirmDialog('Tout réinitialiser ?', '<p>La progression, le grattage et toutes les photos de cet appareil seront effacés.</p>', 'Effacer').then(function (ok) {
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
    renderChrome();
    setupDevAccess();
    render();
    // Retour depuis le cache de navigation (bouton précédent sur iOS).
    window.addEventListener('pageshow', function (e) {
      if (e.persisted) { state.p = Progress.load(); render(); }
    });
    // Un passage de minuit pendant que la page reste ouverte en arrière-plan.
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
