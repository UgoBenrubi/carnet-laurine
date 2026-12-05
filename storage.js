/* ==========================================================================
   storage.js — Persistance locale
   - Progress : progression du jeu dans localStorage (petit JSON)
   - Session  : réglages du mode développeur dans sessionStorage
                (ils ne fuient jamais sur un autre appareil ni un autre onglet)
   - Photos   : clichés compressés dans IndexedDB (stockés en ArrayBuffer,
                plus robuste que les Blob sur les anciennes versions d’iOS)
   - compressImage : redimensionnement + compression JPEG via <canvas>
   ========================================================================== */
(function () {
  'use strict';

  var CFG = window.HUNT_CONFIG;
  var KEY = CFG.storageKey;

  /* ---------- Accès sûr au Web Storage (navigation privée, quotas…) ---------- */
  var memoryFallback = {};

  function storageGet(area, k) {
    try { return window[area].getItem(k); } catch (e) { return memoryFallback[area + k] || null; }
  }
  function storageSet(area, k, v) {
    try { window[area].setItem(k, v); } catch (e) { memoryFallback[area + k] = v; }
  }
  function storageRemove(area, k) {
    try { window[area].removeItem(k); } catch (e) { /* ignoré */ }
    delete memoryFallback[area + k];
  }
  function safeParse(str, fallback) {
    if (!str) return fallback;
    try { return JSON.parse(str); } catch (e) { return fallback; }
  }

  /* ---------- Progression ---------- */
  function defaultProgress() {
    return {
      version: 1,
      started: false,
      finished: false,
      currentStep: 0,
      phase: null,            // "gps" | "challenge" | "done"
      solved: {},             // { idEtape: true }
      hintsOpened: {},        // { idEtape: nombre d’indices ouverts }
      lockValues: {},         // { idEtape: [index des molettes] }
      puzzleOrder: {},        // { idEtape: [ordre des tuiles] }
      scratch: { done: false, strokes: [] },
      challengeIndex: {},     // { idEtape: index de l’épreuve en cours }
      stickers: {},           // { idSticker: { x, y } } positions sur la page
      developed: {},          // { idPhoto: false } tant que le Polaroïd n’est pas développé
      inkDone: {},            // encres invisibles déjà révélées
      decoderPos: {},         // position du calque décodeur
      starsProgress: {},      // étoiles déjà reliées
      colorTries: {},         // essais de la mission couleur
      sealOpened: false,
      candlesOut: false,
      startedAt: null,
      finishedAt: null
    };
  }

  var Progress = {
    load: function () {
      var saved = safeParse(storageGet('localStorage', KEY), {});
      var p = defaultProgress();
      Object.keys(saved || {}).forEach(function (k) { p[k] = saved[k]; });
      if (!p.scratch || typeof p.scratch !== 'object') p.scratch = { done: false, strokes: [] };
      if (!Array.isArray(p.scratch.strokes)) p.scratch.strokes = [];
      ['solved', 'hintsOpened', 'lockValues', 'puzzleOrder', 'challengeIndex', 'stickers', 'developed', 'inkDone', 'decoderPos', 'starsProgress', 'colorTries'].forEach(function (k) {
        if (!p[k] || typeof p[k] !== 'object') p[k] = {};
      });
      return p;
    },
    save: function (p) {
      try {
        storageSet('localStorage', KEY, JSON.stringify(p));
      } catch (e) {
        // Quota dépassé : on sacrifie l’historique du grattage, non essentiel.
        p.scratch.strokes = [];
        storageSet('localStorage', KEY, JSON.stringify(p));
      }
    },
    reset: function () { storageRemove('localStorage', KEY); },
    fresh: defaultProgress
  };

  /* ---------- Session (mode développeur) ---------- */
  var Session = {
    get: function (k) { return safeParse(storageGet('sessionStorage', KEY + ':' + k), null); },
    set: function (k, v) { storageSet('sessionStorage', KEY + ':' + k, JSON.stringify(v)); },
    remove: function (k) { storageRemove('sessionStorage', KEY + ':' + k); }
  };

  /* ---------- Photos dans IndexedDB ---------- */
  var DB_NAME = KEY + '-photos';
  var STORE = 'photos';
  var dbPromise = null;
  var memoryPhotos = new Map();   // repli si IndexedDB est indisponible

  function openDB() {
    if (dbPromise) return dbPromise;
    dbPromise = new Promise(function (resolve) {
      if (!('indexedDB' in window) || !window.indexedDB) { resolve(null); return; }
      var req;
      try { req = window.indexedDB.open(DB_NAME, 1); } catch (e) { resolve(null); return; }
      req.onupgradeneeded = function () {
        var db = req.result;
        if (!db.objectStoreNames.contains(STORE)) db.createObjectStore(STORE, { keyPath: 'id' });
      };
      req.onsuccess = function () {
        var db = req.result;
        db.onversionchange = function () { db.close(); dbPromise = null; };
        resolve(db);
      };
      req.onerror = function () { resolve(null); };
      req.onblocked = function () { resolve(null); };
    });
    return dbPromise;
  }

  function run(mode, fn) {
    return openDB().then(function (db) {
      if (!db) return fn(null);
      return new Promise(function (resolve, reject) {
        var result;
        var t;
        try { t = db.transaction(STORE, mode); } catch (e) { reject(e); return; }
        var store = t.objectStore(STORE);
        var req = fn(store);
        if (req) req.onsuccess = function () { result = req.result; };
        t.oncomplete = function () { resolve(result); };
        t.onerror = function () { reject(t.error); };
        t.onabort = function () { reject(t.error || new Error('Transaction annulée')); };
      });
    });
  }

  function blobToArrayBuffer(blob) {
    if (blob.arrayBuffer) return blob.arrayBuffer();
    return new Promise(function (resolve, reject) {
      var fr = new FileReader();
      fr.onload = function () { resolve(fr.result); };
      fr.onerror = function () { reject(fr.error); };
      fr.readAsArrayBuffer(blob);
    });
  }

  function hydrate(rec) {
    if (!rec) return null;
    return {
      id: rec.id,
      caption: rec.caption,
      title: rec.title,
      takenAt: rec.takenAt,
      order: rec.order,
      width: rec.width,
      height: rec.height,
      blob: rec.blob || new Blob([rec.data], { type: rec.type || 'image/jpeg' })
    };
  }

  var Photos = {
    save: function (id, blob, meta) {
      meta = meta || {};
      return blobToArrayBuffer(blob).then(function (buf) {
        var rec = {
          id: id,
          data: buf,
          type: blob.type || 'image/jpeg',
          caption: meta.caption || '',
          title: meta.title || '',
          takenAt: meta.takenAt || Date.now(),
          order: typeof meta.order === 'number' ? meta.order : 0,
          width: meta.width || 0,
          height: meta.height || 0
        };
        return run('readwrite', function (store) {
          if (!store) { memoryPhotos.set(id, rec); return null; }
          return store.put(rec);
        }).then(function () { return hydrate(rec); });
      });
    },
    get: function (id) {
      return run('readonly', function (store) {
        if (!store) return null;
        return store.get(id);
      }).then(function (rec) {
        return hydrate(rec || memoryPhotos.get(id) || null);
      }).catch(function () { return hydrate(memoryPhotos.get(id) || null); });
    },
    getAll: function () {
      return run('readonly', function (store) {
        if (!store) return null;
        return store.getAll();
      }).then(function (list) {
        var all = (list || []).concat(Array.from(memoryPhotos.values()));
        var seen = {};
        return all.filter(function (r) {
          if (seen[r.id]) return false;
          seen[r.id] = true;
          return true;
        }).map(hydrate).sort(function (a, b) { return a.order - b.order || a.takenAt - b.takenAt; });
      }).catch(function () {
        return Array.from(memoryPhotos.values()).map(hydrate);
      });
    },
    remove: function (id) {
      memoryPhotos.delete(id);
      return run('readwrite', function (store) { return store ? store.delete(id) : null; });
    },
    clear: function () {
      memoryPhotos.clear();
      return run('readwrite', function (store) { return store ? store.clear() : null; });
    },
    isPersistent: function () {
      return openDB().then(function (db) { return !!db; });
    },
    // Demande au navigateur de ne pas purger les données (Chrome Android surtout).
    requestPersistence: function () {
      try {
        if (navigator.storage && navigator.storage.persist) return navigator.storage.persist();
      } catch (e) { /* ignoré */ }
      return Promise.resolve(false);
    }
  };

  /* ---------- Compression d’image côté client ---------- */
  function loadImage(file) {
    return new Promise(function (resolve, reject) {
      var url = URL.createObjectURL(file);
      var img = new Image();
      img.onload = function () { resolve({ img: img, url: url }); };
      img.onerror = function () {
        URL.revokeObjectURL(url);
        reject(new Error('Image illisible'));
      };
      img.src = url;
    });
  }

  function dataURLToBlob(dataURL) {
    var parts = dataURL.split(',');
    var mime = (parts[0].match(/:(.*?);/) || [])[1] || 'image/jpeg';
    var bin = atob(parts[1]);
    var arr = new Uint8Array(bin.length);
    for (var i = 0; i < bin.length; i++) arr[i] = bin.charCodeAt(i);
    return new Blob([arr], { type: mime });
  }

  // Les navigateurs récents appliquent automatiquement l’orientation EXIF
  // lorsqu’une image est dessinée (image-orientation: from-image par défaut).
  function compressImage(file, opts) {
    opts = opts || {};
    var maxWidth = opts.maxWidth || 1080;
    var quality = typeof opts.quality === 'number' ? opts.quality : 0.78;
    return loadImage(file).then(function (res) {
      var img = res.img;
      var sw = img.naturalWidth || img.width;
      var sh = img.naturalHeight || img.height;
      var scale = Math.min(1, maxWidth / sw);
      var w = Math.max(1, Math.round(sw * scale));
      var h = Math.max(1, Math.round(sh * scale));
      var canvas = document.createElement('canvas');
      canvas.width = w;
      canvas.height = h;
      var ctx = canvas.getContext('2d');
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, w, h);
      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = 'high';
      ctx.drawImage(img, 0, 0, w, h);
      URL.revokeObjectURL(res.url);
      return new Promise(function (resolve) {
        if (canvas.toBlob) {
          canvas.toBlob(function (blob) {
            resolve(blob || dataURLToBlob(canvas.toDataURL('image/jpeg', quality)));
          }, 'image/jpeg', quality);
        } else {
          resolve(dataURLToBlob(canvas.toDataURL('image/jpeg', quality)));
        }
      }).then(function (blob) {
        canvas.width = 0;   // libère la mémoire (important sur iOS)
        canvas.height = 0;
        return { blob: blob, width: w, height: h };
      });
    });
  }

  window.HuntStorage = {
    Progress: Progress,
    Session: Session,
    Photos: Photos,
    compressImage: compressImage
  };
})();
