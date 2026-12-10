// Minimāla Google Apps Script vides imitācija, lai Code.gs varētu palaist Node.js testos un lokālajā serverī.
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const crypto = require('crypto');

function makeGas(names, settings) {
  const props = {};
  const cache = {};
  const sheets = {
    'Dalībnieki': [['Vārds', 'Izlozējis'], ...names.map(n => [n, ''])],
    'Iestatījumi': Object.entries(settings || {}).map(([k, v]) => [k, v])
  };
  const sheetObj = (name) => {
    const rows = sheets[name];
    if (!rows) return null;
    return {
      getLastRow: () => rows.length,
      getRange: (r, c, nr = 1, nc = 1) => ({
        getValues: () => rows.slice(r - 1, r - 1 + nr).map(row => row.slice(c - 1, c - 1 + nc)),
        getDisplayValues: () => rows.slice(r - 1, r - 1 + nr).map(row => row.slice(c - 1, c - 1 + nc).map(String)),
        setValue: (v) => { rows[r - 1][c - 1] = v; },
        clearContent: () => { for (let i = r - 1; i < r - 1 + nr; i++) rows[i][c - 1] = ''; }
      })
    };
  };
  const toSigned = (buf) => Array.from(buf).map(b => (b > 127 ? b - 256 : b));
  const ctx = {
    console,
    Math,
    JSON,
    ContentService: {
      MimeType: { JSON: 'json' },
      createTextOutput: (s) => ({ body: s, setMimeType() { return this; } })
    },
    SpreadsheetApp: { getActive: () => ({ getSheetByName: sheetObj }) },
    PropertiesService: {
      getScriptProperties: () => ({
        getProperty: (k) => (k in props ? props[k] : null),
        setProperty: (k, v) => { props[k] = String(v); },
        deleteProperty: (k) => { delete props[k]; }
      })
    },
    CacheService: {
      getScriptCache: () => ({
        get: (k) => (k in cache ? cache[k] : null),
        put: (k, v) => { cache[k] = String(v); },
        remove: (k) => { delete cache[k]; }
      })
    },
    LockService: { getScriptLock: () => ({ waitLock() {}, tryLock() { return true; }, releaseLock() {} }) },
    Utilities: {
      DigestAlgorithm: { SHA_256: 'sha256' },
      getUuid: () => crypto.randomUUID(),
      computeDigest: (alg, bytes) => toSigned(crypto.createHash('sha256').update(Buffer.from(bytes.map(b => b & 0xff))).digest()),
      base64Encode: (bytes) => Buffer.from(bytes.map(b => b & 0xff)).toString('base64'),
      base64Decode: (s) => toSigned(Buffer.from(s, 'base64')),
      newBlob: (x) => ({
        getBytes: () => toSigned(Buffer.from(String(x), 'utf8')),
        getDataAsString: () => Buffer.from(x.map(b => b & 0xff)).toString('utf8')
      })
    }
  };
  vm.createContext(ctx);
  vm.runInContext(fs.readFileSync(path.join(__dirname, '..', 'apps-script', 'Code.gs'), 'utf8'), ctx);
  return { ctx, props, cache, sheets };
}

module.exports = { makeGas };
