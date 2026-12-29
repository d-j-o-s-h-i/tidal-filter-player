'use strict';
/*
 * TIDAL Filter Player
 *
 * Makes playback of a filtered track list follow the rows that are actually
 * displayed. In the TIDAL desktop app, filtering a track list (for example
 * "My Collection -> Tracks") and then playing a row used to continue with the
 * next row of the unfiltered list. This hook patches the app's media-table
 * chunk on the fly so that, while a filter is active, playing a row queues the
 * filtered items in displayed order starting at the clicked row.
 *
 * Main-process hook. Loaded by a small loader in app/main.js (see apply_patch.py).
 * No user data leaves the machine; the hook only rewrites a JavaScript asset
 * served to the TIDAL web app before it is executed.
 */

const path = require('path');
const fs = require('fs');
const os = require('os');
const { app } = require('electron');

const ROOT = path.join(
  process.env.APPDATA || path.join(os.homedir(), 'AppData', 'Roaming'),
  'TIDAL',
  'tidal-filter-player',
);
const LOG_FILE = path.join(ROOT, 'filter-player.log');
const SELFTEST_FILTER = process.env.TFP_SELFTEST_FILTER || '';
const LOG_MAX_BYTES = 1024 * 1024;
let installed = false;

function log(...args) {
  try {
    fs.mkdirSync(ROOT, { recursive: true });
    try {
      const st = fs.statSync(LOG_FILE);
      if (st.size > LOG_MAX_BYTES) fs.truncateSync(LOG_FILE, 0);
    } catch (e) {}
    const line =
      '[' + new Date().toISOString() + '] ' +
      args.map((a) => (typeof a === 'string' ? a : JSON.stringify(a))).join(' ') +
      '\n';
    fs.appendFileSync(LOG_FILE, line);
  } catch (e) {}
}

/* ------------------------------------------------------------------ */
/* Shared CDP broker (identical in Tidal Personal Search and Tidal      */
/* Filter Player; lets both tools be installed at the same time).       */
/* ------------------------------------------------------------------ */

function installBroker(app, tool, logFn) {
  const g = globalThis;
  let broker = g.__tidalToolsBroker;
  if (!broker || broker.version !== 1) {
    broker = {
      version: 1,
      tools: [],
      windows: new WeakMap(),
      wcs: new Set(),
      logger: null,
      log: function () {},
      installed: false,
    };
    broker.register = function (t) {
      broker.tools.push(t);
      for (const wc of broker.wcs) broker.enableAll(wc).catch(() => {});
    };
    broker.send = function (wc, method, params) {
      return wc.debugger.sendCommand(method, params);
    };
    broker.enableAll = async function (wc) {
      const patterns = [];
      const seen = new Set();
      for (const t of broker.tools) {
        for (const p of t.patterns || []) {
          const k = String(p.requestStage) + '|' + p.urlPattern;
          if (seen.has(k)) continue;
          seen.add(k);
          patterns.push(p);
        }
      }
      if (patterns.length) await broker.send(wc, 'Fetch.enable', { patterns });
    };
    broker.ensureAttached = async function (wc) {
      if (!wc || (wc.isDestroyed && wc.isDestroyed())) return;
      let st = broker.windows.get(wc);
      if (st && (st.attached || st.attaching)) return;
      if (!st) {
        st = { attached: false, attaching: false };
        broker.windows.set(wc, st);
      }
      st.attaching = true;
      try {
        try {
          wc.debugger.attach('1.3');
        } catch (e) {
          const msg = String((e && e.message) || e);
          if (!/already attached/i.test(msg)) throw e;
        }
        st.attached = true;
        broker.wcs.add(wc);
        try {
          await broker.send(wc, 'Network.enable');
        } catch (e) {
          broker.log('Network.enable failed', (e && e.message) || String(e));
        }
        try {
          await broker.send(wc, 'Network.setBypassServiceWorker', { bypass: true });
        } catch (e) {
          broker.log('setBypassServiceWorker failed', (e && e.message) || String(e));
        }
        await broker.enableAll(wc);
        broker.log('debugger attached', (() => { try { return wc.getURL(); } catch (e) { return ''; } })());
      } catch (e) {
        st.attached = false;
        broker.wcs.delete(wc);
        broker.log('debugger attach failed', (e && e.message) || String(e));
      } finally {
        st.attaching = false;
      }
    };
    broker.handlePaused = async function (wc, params) {
      const isResponse = typeof params.responseStatusCode === 'number';
      const url = (params.request && params.request.url) || '';
      const method = (params.request && params.request.method) || 'GET';
      const fallback = async () => {
        try {
          if (isResponse) await broker.send(wc, 'Fetch.continueResponse', { requestId: params.requestId });
          else await broker.send(wc, 'Fetch.continueRequest', { requestId: params.requestId });
        } catch (e) {
          try {
            await broker.send(wc, 'Fetch.continueRequest', { requestId: params.requestId });
          } catch (e2) {}
        }
      };
      let owner = null;
      for (const t of broker.tools) {
        try {
          if (t.match && t.match(url, isResponse, method)) {
            owner = t;
            break;
          }
        } catch (e) {}
      }
      if (!owner || typeof owner.onPaused !== 'function') return fallback();
      try {
        await owner.onPaused(wc, params, isResponse);
      } catch (e) {
        broker.log(owner.name || 'tool', 'paused handler error', (e && e.message) || String(e));
        await fallback();
      }
    };
    broker.handleMessage = function (wc, method, params) {
      if (!params) return;
      if (method.indexOf('Network.') === 0) {
        for (const t of broker.tools) {
          if (typeof t.onNetwork === 'function') {
            try {
              t.onNetwork(method, params);
            } catch (e) {
              broker.log(t.name || 'tool', 'network handler error', (e && e.message) || String(e));
            }
          }
        }
        return;
      }
      if (method === 'Fetch.requestPaused') broker.handlePaused(wc, params).catch(() => {});
    };
    g.__tidalToolsBroker = broker;
  }
  if (typeof logFn === 'function' && !broker.logger) {
    broker.logger = logFn;
    broker.log = function () {
      try {
        logFn.apply(null, arguments);
      } catch (e) {}
    };
  }
  broker.register(tool);
  if (!broker.installed) {
    broker.installed = true;
    app.on('browser-window-created', function (event, win) {
      try {
        if (!win || !win.webContents) return;
        const wc = win.webContents;
        wc.debugger.on('message', function (ev, method, params) {
          broker.handleMessage(wc, method, params);
        });
        wc.debugger.on('detach', function (ev, reason) {
          const st = broker.windows.get(wc);
          if (st) st.attached = false;
          broker.wcs.delete(wc);
          broker.log('debugger detached', String(reason || ''));
        });
        wc.once('destroyed', function () {
          broker.wcs.delete(wc);
        });
        const maybeAttach = function (url) {
          if (typeof url === 'string' && url.indexOf('https://desktop.tidal.com') === 0) {
            broker.ensureAttached(wc).catch(function () {});
          }
        };
        wc.on('did-start-navigation', function (ev, url, isInPlace, isMainFrame) {
          if (isMainFrame) maybeAttach(url);
        });
        wc.on('did-finish-load', function () {
          maybeAttach(wc.getURL());
          const st = broker.windows.get(wc);
          if (!st || !st.attached) setTimeout(function () { maybeAttach(wc.getURL()); }, 1500);
        });
        wc.on('dom-ready', function () {
          maybeAttach(wc.getURL());
        });
        maybeAttach(wc.getURL());
      } catch (e) {
        broker.log('window hook error', (e && e.message) || String(e));
      }
    });
  }
  return broker;
}

/* ------------------------------------------------------------------ */
/* Playback of filtered track lists                                    */
/* ------------------------------------------------------------------ */

function filterResponseHeaders(headers, contentType) {
  const skip = new Set([
    'content-length', 'content-encoding', 'transfer-encoding', 'connection', 'keep-alive', 'content-type',
  ]);
  const out = [];
  for (const h of headers || []) {
    const n = String((h && h.name) || '').toLowerCase();
    if (!n || skip.has(n)) continue;
    out.push({ name: h.name, value: String(h.value) });
  }
  out.push({ name: 'content-type', value: contentType || 'application/javascript; charset=utf-8' });
  return out;
}

// Patch the lazy-loaded mediaTable chunk. While a list filter is active, row
// play dispatches TIDAL's own playQueue/ADD_ALREADY_LOADED_ITEMS_TO_QUEUE action
// with the filtered item ids (displayed order), the clicked row's position in
// the filtered list and clearActives:true, instead of starting playback from
// the unfiltered list at the row's original index.
// Pattern-based: if the web bundle changes and the patterns don't match, the
// original chunk is served unchanged (native full-list playback, no breakage).
function patchMediaTableChunk(src) {
  try {
    if (typeof src !== 'string' || src.indexOf('filteredIndices') === -1) return null;
    if (src.indexOf('__tfpDispatch') !== -1) return null;
    const filterM = src.match(/filter:([A-Za-z_$][\w$]*),filterComponent:[A-Za-z_$][\w$]*,filteredIds:([A-Za-z_$][\w$]*),filteredIndices:([A-Za-z_$][\w$]*),isFilterActive:([A-Za-z_$][\w$]*)\}=/);
    if (!filterM) return null;
    const fFilter = filterM[1];
    const fIds = filterM[2];
    const fIdx = filterM[3];
    const fActive = filterM[4];

    const mdRe = /sortBy:([A-Za-z_$][\w$]*)\(([A-Za-z_$][\w$]*),([A-Za-z_$][\w$]*)\)\}\)/;
    const mdM = src.match(mdRe);
    if (!mdM) return null;
    const dispatchVar = mdM[2];
    let out =
      src.slice(0, mdM.index) +
      mdM[0].slice(0, -2) + ',__tfpDispatch:a=>' + dispatchVar + '(a)})' +
      src.slice(mdM.index + mdM[0].length);

    const cbRe = /(useCallback\)\(\((\w+),(\w+),(\w+),(\w+),(\w+)\)=>\{if\(([A-Za-z_$][\w$]*)\.onPlayItem&&)/;
    const cbM = out.match(cbRe);
    if (!cbM) return null;
    const indexVar = cbM[2];
    const ctxVar = cbM[3];
    const videoVar = cbM[4];
    const cbEnd = out.indexOf('},[', cbM.index + cbM[0].length);
    if (cbEnd < 0) return null;
    const body = out.slice(cbM.index, cbEnd);
    const retMatch = body.match(/return [A-Za-z_$][\w$]*\([^)]*e\.sortOrder,e\.sortDirection\)$/);
    if (!retMatch) return null;

    const inject =
      'if(' + fActive + '&&' + fFilter + '!==``&&' + fIds + '.length>0&&!' + videoVar + '&&e.__tfpDispatch){' +
      'e.__tfpDispatch({type:`playQueue/ADD_ALREADY_LOADED_ITEMS_TO_QUEUE`,payload:{items:' + fIds +
      ',fromIndex:Math.max(0,' + fIdx + '.indexOf(' + indexVar + ')),context:' + ctxVar +
      ',position:`now`,clearActives:!0}});return}';
    const newBody = body.slice(0, body.length - retMatch[0].length) + inject + retMatch[0];

    let rest = out.slice(cbEnd);
    const close = rest.indexOf('])');
    if (close < 0) return null;
    rest = rest.slice(0, close) + ',' + fActive + ',' + fFilter + ',' + fIds + ',' + fIdx + ',e.__tfpDispatch' + rest.slice(close);
    const patched = out.slice(0, cbM.index) + newBody + rest;
    return patched === out ? null : patched;
  } catch (e) {
    log('patchMediaTableChunk error', (e && e.message) || String(e));
    return null;
  }
}

async function onPaused(wc, p, isResponse) {
  const req = p.request || {};
  const urlStr = req.url || '';
  let done = false;
  const send = async (method, params) => wc.debugger.sendCommand(method, params);
  const continueRequest = async () => {
    if (done) return;
    done = true;
    try {
      await send('Fetch.continueRequest', { requestId: p.requestId });
    } catch (e) {}
  };
  const continueResponse = async () => {
    if (done) return;
    done = true;
    try {
      await send('Fetch.continueResponse', { requestId: p.requestId });
    } catch (e) {
      try {
        await send('Fetch.continueRequest', { requestId: p.requestId });
      } catch (e2) {}
    }
  };
  if (!isResponse) return continueRequest();
  if (p.responseStatusCode !== 200) return continueResponse();
  try {
    let bodyRes;
    try {
      bodyRes = await send('Fetch.getResponseBody', { requestId: p.requestId });
    } catch (e) {
      log('getResponseBody failed', (e && e.message) || String(e));
      return continueResponse();
    }
    const text = bodyRes.base64Encoded
      ? Buffer.from(bodyRes.body || '', 'base64').toString('utf8')
      : bodyRes.body || '';
    const patched = patchMediaTableChunk(text);
    log('mediaTable chunk seen', { url: urlStr.slice(0, 110), bytes: text.length, patched: !!patched });
    if (!patched) return continueResponse();
    const body = Buffer.from(patched, 'utf8').toString('base64');
    try {
      await send('Fetch.fulfillRequest', {
        requestId: p.requestId,
        responseCode: p.responseStatusCode,
        responsePhrase: p.responseStatusText || 'OK',
        responseHeaders: filterResponseHeaders(p.responseHeaders, 'application/javascript; charset=utf-8'),
        body,
      });
      done = true;
    } catch (e) {
      log('fulfill failed', (e && e.message) || String(e));
      done = false;
      await continueResponse();
    }
  } catch (e) {
    log('paused handler error', (e && e.message) || String(e));
    await continueResponse();
  }
}

/* ------------------------------------------------------------------ */
/* Optional self test: TFP_SELFTEST_FILTER="<filter>"                    */
/* Navigates to My Collection -> Tracks, types the filter, plays a row,  */
/* logs the following titles and quits. For local debugging only.        */
/* ------------------------------------------------------------------ */

function setupSelfTest() {
  if (!SELFTEST_FILTER) return;
  const { BrowserWindow } = require('electron');
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  let phase = 0;
  const findWc = () => {
    const win = BrowserWindow.getAllWindows().find((w) => {
      try {
        return w.webContents && w.webContents.getURL().indexOf('https://desktop.tidal.com') === 0;
      } catch (e) {
        return false;
      }
    });
    return win ? win.webContents : null;
  };
  const run = async () => {
    if (phase) return;
    const wc = findWc();
    if (!wc || wc.isLoading()) return;
    phase = 1;
    try {
      log('SELFTEST start');
      await wait(6000);
      await wc.executeJavaScript(
        `(function(){history.pushState({},'','/my-collection/tracks');window.dispatchEvent(new PopStateEvent('popstate'));return location.href;})()`,
        true,
      );
      await wait(4500);
      const typed = await wc.executeJavaScript(
        `(function(){var inp=document.querySelector('[data-test="playlist-filter-input"]');if(!inp)return {err:'no filter input'};inp.focus();var setter=Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype,'value').set;setter.call(inp,${JSON.stringify(SELFTEST_FILTER)});inp.dispatchEvent(new Event('input',{bubbles:true}));return {ok:true,url:location.href};})()`,
        true,
      );
      log('SELFTEST filter typed', typed);
      await wait(9000);
      const rows = await wc.executeJavaScript(
        `(function(){return Array.prototype.slice.call(document.querySelectorAll('[data-test="tracklist-row"]')).slice(0,15).map(function(r){return {idx:r.getAttribute('data-index'),txt:(r.innerText||'').replace(/\\n/g,' | ').slice(0,110)};});})()`,
        true,
      );
      log('SELFTEST filter rows', rows);
      const clicked = await wc.executeJavaScript(
        `(function(){var raw=Array.prototype.slice.call(document.querySelectorAll('[data-test="tracklist-row"]'));var target=raw[4]||raw[0];if(!target)return {err:'no rows'};var btn=target.querySelector('[data-test="play-button"]');if(!btn)return {err:'no play button'};btn.click();return {ok:true,txt:(target.innerText||'').replace(/\\n/g,' | ').slice(0,110)};})()`,
        true,
      );
      log('SELFTEST filter click', clicked);
      await wait(2500);
      for (let k = 0; k < 4; k++) {
        const now = await wc.executeJavaScript(
          `(function(){var e=document.querySelector('[data-test="footer-track-title"]');return e?e.innerText:null;})()`,
          true,
        );
        log('SELFTEST filter now', String(k), now);
        await wc.executeJavaScript(`(function(){var b=document.querySelector('[data-test="next"]');if(b)b.click();})()`, true);
        await wait(2000);
      }
      const img = await wc.capturePage();
      fs.writeFileSync(path.join(ROOT, 'selftest.png'), img.toPNG());
    } catch (e) {
      log('SELFTEST error', (e && e.message) || String(e));
    }
    setTimeout(() => {
      try {
        app.quit();
      } catch (e) {}
    }, 800);
  };
  app.whenReady().then(() => {
    const t = setInterval(() => {
      if (findWc()) {
        clearInterval(t);
        run();
      }
    }, 1500);
  });
}

/* ------------------------------------------------------------------ */
/* Install                                                             */
/* ------------------------------------------------------------------ */

function install() {
  if (installed) return;
  installed = true;
  try {
    fs.mkdirSync(ROOT, { recursive: true });
  } catch (e) {}
  log('hook installed', { selftest: !!SELFTEST_FILTER });
  try {
    installBroker(app, {
      name: 'tidal-filter-player',
      patterns: [{ urlPattern: '*desktop.tidal.com/assets/mediaTable-*.js*', requestStage: 'Response' }],
      match: (url, isResponse) => {
        try {
          const u = new URL(url);
          return u.hostname === 'desktop.tidal.com' && /^\/assets\/mediaTable-[^/]+\.js$/.test(u.pathname);
        } catch (e) {
          return false;
        }
      },
      onPaused,
    }, log);
  } catch (e) {
    log('broker install failed', (e && e.message) || String(e));
  }
  setupSelfTest();
}

module.exports = {
  install,
  _internal: { patchMediaTableChunk },
};
