(function () {
  'use strict';

  var LEVELS = ['HSK2', 'HSK3', 'HSK4', 'HSK5', 'HSK6'];
  var loaded = {};
  var settled = {};
  var pending = {};
  var waiters = {};
  var allWaiters = [];
  var allSettled = false;
  var urgent = false;
  var chainStarted = false;
  var utf8State = 'none';
  var utf8Waiters = [];

  LEVELS.forEach(function (lv) { loaded[lv] = false; settled[lv] = false; });

  function idle(fn) {
    if (window.requestIdleCallback) window.requestIdleCallback(fn, { timeout: 2000 });
    else setTimeout(fn, 0);
  }

  function inject(src) {
    return new Promise(function (resolve, reject) {
      var attempts = 0;
      function attempt() {
        var s = document.createElement('script');
        s.src = src;
        s.onload = function () { resolve(); };
        s.onerror = function () {
          attempts++;
          if (attempts < 2) setTimeout(attempt, 600);
          else reject(new Error(src));
        };
        document.head.appendChild(s);
      }
      attempt();
    });
  }

  function refreshHskCaches() {
    if (typeof window.loadHSKData === 'function') window.loadHSKData();
    window.displayPyState = null;
    try { _hskMap = null; } catch (e) {}
  }

  function flushAll() {
    if (allSettled) return;
    if (!LEVELS.every(function (lv) { return settled[lv]; })) return;
    allSettled = true;
    var ws = allWaiters; allWaiters = [];
    ws.forEach(function (r) { r(); });
  }

  function settle(lv, ok) {
    settled[lv] = true;
    loaded[lv] = ok;
    if (ok) refreshHskCaches();
    var ws = waiters[lv] || []; waiters[lv] = [];
    ws.forEach(function (r) { r(); });
    flushAll();
  }

  function loadLevel(lv) {
    if (settled[lv] && loaded[lv]) return Promise.resolve();
    if (pending[lv]) return pending[lv];
    pending[lv] = inject('Model/' + lv + '.js').then(function () {
      pending[lv] = null;
      settle(lv, true);
    }, function (err) {
      pending[lv] = null;
      settle(lv, false);
      throw err;
    });
    return pending[lv];
  }

  function chainStep(i) {
    if (i >= LEVELS.length) return;
    var lv = LEVELS[i];
    var next = function () { chainStep(i + 1); };
    if (settled[lv]) { next(); return; }
    var run = function () { loadLevel(lv).then(next, next); };
    if (urgent) run();
    else idle(run);
  }

  function startChain() {
    if (chainStarted) return;
    chainStarted = true;
    chainStep(0);
  }

  function levelName(lv) {
    var s = String(lv);
    if (/^[1-6]$/.test(s)) return 'HSK' + s;
    if (/^HSK[1-6]$/.test(s)) return s;
    return null;
  }

  function ensureUTF8() {
    if (utf8State === 'ok' || utf8State === 'fail') return Promise.resolve();
    if (utf8State === 'none') {
      utf8State = 'loading';
      inject('Model/UTF8.js').then(function () {
        utf8State = 'ok';
        try { utf8LookupOnlyHashes = undefined; } catch (e) {}
        var ws = utf8Waiters; utf8Waiters = [];
        ws.forEach(function (r) { r(); });
      }, function () {
        utf8State = 'fail';
        var ws = utf8Waiters; utf8Waiters = [];
        ws.forEach(function (r) { r(); });
      });
    }
    return new Promise(function (r) { utf8Waiters.push(r); });
  }

  window.__quizLazy = {
    ensureLevel: function (lv) {
      var name = levelName(lv);
      if (!name || name === 'HSK1') return Promise.resolve();
      if (settled[name] && loaded[name]) return Promise.resolve();
      urgent = true;
      startChain();
      return loadLevel(name).catch(function () {});
    },
    ensureAll: function () {
      if (allSettled) return Promise.resolve();
      urgent = true;
      startChain();
      LEVELS.forEach(function (lv) { if (!settled[lv]) loadLevel(lv).catch(function () {}); });
      if (LEVELS.every(function (lv) { return settled[lv]; })) return Promise.resolve();
      return new Promise(function (r) { allWaiters.push(r); });
    },
    ensureUTF8: ensureUTF8,
    isAllReady: function () { return allSettled; },
    isLevelReady: function (lv) {
      var name = levelName(lv);
      if (!name) return true;
      if (name === 'HSK1') return true;
      return !!loaded[name];
    },
    isUTF8Ready: function () { return utf8State === 'ok' || utf8State === 'fail'; },
    injectScript: inject
  };

  function isSatisfied(need) {
    if (need.hsk === 'all' && !window.__quizLazy.isAllReady()) return false;
    if (need.hsk && need.hsk !== 'all' && !window.__quizLazy.isLevelReady(need.hsk)) return false;
    if (need.utf8 && utf8State !== 'ok' && utf8State !== 'fail') return false;
    return true;
  }

  function resolveNeed(need) {
    var ps = [];
    if (need.hsk) ps.push(need.hsk === 'all' ? window.__quizLazy.ensureAll() : window.__quizLazy.ensureLevel(need.hsk));
    if (need.utf8) ps.push(ensureUTF8());
    return Promise.all(ps);
  }

  var overlay = null;
  function showOverlay() {
    if (overlay || !document.body) return;
    overlay = document.createElement('div');
    overlay.id = 'lazy-loading-pill';
    overlay.textContent = '⏳ Đang tải…';
    overlay.setAttribute('aria-live', 'polite');
    overlay.style.cssText = 'position:fixed;left:50%;bottom:14%;transform:translateX(-50%);z-index:2147483000;background:rgba(20,20,30,.96);color:#fff;border:1px solid rgba(255,255,255,.2);padding:11px 20px;border-radius:999px;font:700 14px/1.2 system-ui,-apple-system,sans-serif;box-shadow:0 8px 28px rgba(0,0,0,.5);pointer-events:none;white-space:nowrap;';
    document.body.appendChild(overlay);
  }
  function hideOverlay() { if (overlay) { overlay.remove(); overlay = null; } }

  function setPlaceholder(id) {
    var el = document.getElementById(id);
    if (!el) return;
    el.innerHTML = '<div class="dict-empty">⏳ Đang tải…</div>';
    if (id === 'dict-results' || id === 'quiz-dict-results') el.classList.add('active');
  }

  function clickNeed(el) {
    if (el.id === 'btn-hub-mode' || el.id === 'btn-order-mode' || el.id === 'btn-write-mode' || el.id === 'btn-pinyin-mode') {
      return { hsk: 'all' };
    }
    if (el.hasAttribute('data-d')) {
      return el.getAttribute('data-d') === 'validate' ? { hsk: 'all', utf8: true } : null;
    }
    var name = el.getAttribute('data-click');
    if (!name) return null;
    var raw = el.getAttribute('data-args');
    var a0 = raw ? raw.split('|')[0] : '';
    switch (name) {
      case 'filterHSKLevel':
        if (!a0 || a0 === 'HSK1') return null;
        return { hsk: a0 };
      case 'openHSKQuiz':
      case 'openStats':
      case 'startSRSGame':
      case 'startDueReview':
      case 'startNativeFlash':
      case 'beginBattle':
      case 'startListenGame':
      case 'startMatchGame':
        return { hsk: 'all' };
      case 'openVocabHub': {
        var tab = a0;
        if (!tab || ['hsk', 'data', 'native', 'hanviet'].indexOf(tab) === -1) {
          tab = (typeof vocabTabMem !== 'undefined' && vocabTabMem) || null;
          if (!tab) { try { tab = JSON.parse(localStorage.getItem('cn_vocab_tab')); } catch (e) { tab = null; } }
        }
        if (tab === 'hanviet') return { utf8: true };
        if (tab === 'data') return { hsk: 'all' };
        return null;
      }
      case 'openTranslate':
      case 'openDictWord':
        return { hsk: 'all', utf8: true };
      default:
        return null;
    }
  }

  function inputNeed(t) {
    if (t.id === 'dict-search') return { hsk: 'all', utf8: true, results: 'dict-results' };
    if (t.id === 'quiz-dict-search') return { hsk: 'all', utf8: true, results: 'quiz-dict-results' };
    return null;
  }

  function gateEvent(e, need, placeholderId, target) {
    if (!need) return false;
    if (target.__lazyBypass) { target.__lazyBypass = false; return false; }
    if (isSatisfied(need)) return false;
    e.stopPropagation();
    e.preventDefault();
    if (target.__lazyWait) return true;
    target.__lazyWait = true;
    if (placeholderId) setPlaceholder(placeholderId);
    else showOverlay();
    resolveNeed(need).then(function () {
      target.__lazyWait = false;
      target.__lazyBypass = true;
      hideOverlay();
      try {
        if (e.type === 'input') target.dispatchEvent(new Event('input', { bubbles: true }));
        else if (e.type === 'compositionend') target.dispatchEvent(new Event('compositionend', { bubbles: true }));
        else if (e.type === 'change') target.dispatchEvent(new Event('change', { bubbles: true }));
        else target.click();
      } catch (err) {}
    });
    return true;
  }

  document.addEventListener('click', function (e) {
    var t = e.target;
    if (!t || !t.closest) return;
    var el = t.closest('[data-click],[data-d],#btn-hub-mode,#btn-order-mode,#btn-write-mode,#btn-pinyin-mode');
    if (!el) return;
    gateEvent(e, clickNeed(el), el.getAttribute('data-click') === 'filterHSKLevel' ? 'hsk-list' : null, el);
  }, true);

  document.addEventListener('input', function (e) {
    var t = e.target;
    if (!t || !t.id) return;
    var need = inputNeed(t);
    if (!need) return;
    gateEvent(e, need, need.results, t);
  }, true);

  document.addEventListener('change', function (e) {
    var t = e.target;
    if (!t || t.id !== 'txt-upload') return;
    gateEvent(e, { utf8: true }, null, t);
  }, true);

  document.addEventListener('compositionend', function (e) {
    var t = e.target;
    if (!t || t.id !== 'dict-search') return;
    gateEvent(e, { hsk: 'all', utf8: true, results: 'dict-results' }, 'dict-results', t);
  }, true);

  startChain();

  if ('serviceWorker' in navigator && /^https?:$/.test(location.protocol)) {
    window.addEventListener('load', function () {
      navigator.serviceWorker.register('sw.js').catch(function () {});
    });
  }
})();
