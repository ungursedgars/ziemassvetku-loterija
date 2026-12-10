/**
 * Ziemassvētku loterija: aizmugure (Google Apps Script, piesaistīts Google Sheet failam).
 *
 * Kas te glabājas:
 *  - lapā "Dalībnieki" kolonnā A: vārdi (tos raksta organizators), kolonnā B: "✓", ja cilvēks jau izlozējis;
 *  - lapā "Iestatījumi": nosaukums, budžets, datums, piezīme;
 *  - Script Properties: izlozes stāvoklis (JSON). Tur katra rezultāts ir šifrēts ar viņa PIN,
 *    un aizņemto saņēmēju saraksts glabājas alfabētiski, atsevišķi no izlozētājiem,
 *    tāpēc no stāvokļa nevar nolasīt, kurš kuram dāvina.
 *
 * Neviens neizvelk pats sevi, un pēdējam izlozētājam nekad nepaliek tikai viņš pats.
 */

var STATE_KEY = 'LOTERIJA_STATE_V1';
var MAX_FAILS = 5;          // nepareizi PIN mēģinājumi pēc kārtas...
var LOCK_SECONDS = 15 * 60; // ...pēc kuriem vārds uz laiku tiek bloķēts

// ---------- HTTP ----------

function doGet(e) {
  var action = (e && e.parameter && e.parameter.action) || 'state';
  if (action === 'state') return json_(publicState_());
  return json_({ ok: false, error: 'Nezināma darbība.' });
}

function doPost(e) {
  var req;
  try {
    req = JSON.parse((e && e.postData && e.postData.contents) || '{}');
  } catch (err) {
    return json_({ ok: false, error: 'Nederīgs pieprasījums.' });
  }
  try {
    if (req.action === 'draw') return json_(draw_(String(req.name || ''), String(req.pin || '')));
    if (req.action === 'reveal') return json_(reveal_(String(req.name || ''), String(req.pin || '')));
    return json_({ ok: false, error: 'Nezināma darbība.' });
  } catch (err) {
    return json_({ ok: false, error: 'Servera kļūda: ' + err.message, retry: true });
  }
}

function json_(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}

// ---------- Sheet ----------

function sheetNames_() {
  var sh = SpreadsheetApp.getActive().getSheetByName('Dalībnieki');
  if (!sh) return [];
  var last = sh.getLastRow();
  if (last < 2) return [];
  var vals = sh.getRange(2, 1, last - 1, 1).getValues();
  var seen = {};
  var out = [];
  vals.forEach(function (r) {
    var n = String(r[0] || '').trim();
    if (n && !seen[n]) { seen[n] = true; out.push(n); }
  });
  return out;
}

function settings_() {
  var s = { title: 'Ziemassvētku loterija', budget: '', date: '', note: '' };
  var sh = SpreadsheetApp.getActive().getSheetByName('Iestatījumi');
  if (!sh) return s;
  var last = sh.getLastRow();
  if (last < 1) return s;
  var map = { 'Nosaukums': 'title', 'Budžets': 'budget', 'Datums': 'date', 'Piezīme': 'note' };
  sh.getRange(1, 1, last, 2).getDisplayValues().forEach(function (r) {
    var k = map[String(r[0]).trim()];
    if (k && String(r[1]).trim()) s[k] = String(r[1]).trim();
  });
  return s;
}

function markDrawnInSheet_(name) {
  var sh = SpreadsheetApp.getActive().getSheetByName('Dalībnieki');
  if (!sh) return;
  var last = sh.getLastRow();
  if (last < 2) return;
  var vals = sh.getRange(2, 1, last - 1, 1).getValues();
  for (var i = 0; i < vals.length; i++) {
    if (String(vals[i][0]).trim() === name) { sh.getRange(i + 2, 2).setValue('✓'); return; }
  }
}

// ---------- State ----------

function loadState_() {
  var raw = PropertiesService.getScriptProperties().getProperty(STATE_KEY);
  return raw ? JSON.parse(raw) : null;
}

function saveState_(st) {
  PropertiesService.getScriptProperties().setProperty(STATE_KEY, JSON.stringify(st));
}

/** Dalībnieku saraksts: līdz pirmajai izlozei ņem no lapas, pēc tam ir iesaldēts stāvoklī. */
function participants_(st) {
  return st ? st.participants : sheetNames_();
}

function publicState_() {
  var st = loadState_();
  var names = participants_(st);
  var drawn = (st && st.drawn) || {};
  var s = settings_();
  return {
    ok: true,
    title: s.title,
    budget: s.budget,
    date: s.date,
    note: s.note,
    started: !!st,
    participants: names.map(function (n) { return { name: n, drawn: !!drawn[n] }; }),
    drawnCount: Object.keys(drawn).length,
    total: names.length
  };
}

// ---------- Draw ----------

function validPin_(pin) { return /^\d{4}$/.test(pin); }

function draw_(name, pin) {
  if (!validPin_(pin)) return { ok: false, error: 'PIN jābūt tieši 4 cipariem.' };
  var lock = LockService.getScriptLock();
  if (!lock.tryLock(20000)) return { ok: false, error: 'Serveris aizņemts, mēģini vēlreiz.', retry: true };
  try {
    var st = loadState_();
    if (!st) {
      var names = sheetNames_();
      if (names.length < 3) return { ok: false, error: 'Vajag vismaz 3 dalībniekus.' };
      st = { participants: names, drawn: {}, taken: [] };
    }
    if (st.participants.indexOf(name) < 0) return { ok: false, error: 'Šāda vārda nav sarakstā.' };
    if (st.drawn[name]) {
      // Droši atkārtot: ja izloze jau notikusi (piem., atbilde iepriekš nenonāca līdz telefonam)
      // un kods sakrīt, atdodam to pašu rezultātu. Nepareizs kods skaitās kā nepareizs mēģinājums.
      var again = reveal_(name, pin);
      if (again.ok) return { ok: true, recipient: again.recipient, repeated: true };
      again.alreadyDrawn = true;
      return again;
    }

    var recipient = pickRecipient_(st, name);
    if (!recipient) return { ok: false, error: 'Neizdevās izlozēt. Uzraksti organizatoram.' };

    st.drawn[name] = encrypt_(name, pin, recipient);
    st.taken.push(recipient);
    st.taken.sort();
    saveState_(st);
    markDrawnInSheet_(name);
    return { ok: true, recipient: recipient };
  } finally {
    lock.releaseLock();
  }
}

/**
 * Izvēlas nejaušu saņēmēju vārdam `name`, lai:
 *  - tas nav pats `name` un vēl nav aizņemts;
 *  - pēc izvēles atlikušajiem izlozētājiem vienmēr paliek derīgs sadalījums.
 * Ar vienīgo aizliegumu "ne sevi" sadalījums neizdodas tikai tad, ja paliek viens izlozētājs
 * un vienīgais brīvais saņēmējs ir viņš pats, tāpēc pārbaudām tieši to.
 */
function pickRecipient_(st, name) {
  var takenSet = {};
  st.taken.forEach(function (t) { takenSet[t] = true; });
  var available = st.participants.filter(function (p) { return !takenSet[p]; });
  var undrawnOthers = st.participants.filter(function (p) { return p !== name && !st.drawn[p]; });

  var candidates = available.filter(function (r) {
    if (r === name) return false;
    if (undrawnOthers.length === 1) {
      var last = undrawnOthers[0];
      var rest = available.filter(function (a) { return a !== r; });
      if (rest.length === 1 && rest[0] === last) return false;
    }
    return true;
  });
  if (!candidates.length) return null;
  return candidates[randomInt_(candidates.length)];
}

function randomInt_(n) {
  // Math.random Apps Script vidē ir pietiekams draugu loterijai; sajaucam ar UUID entropiju.
  var u = Utilities.getUuid().replace(/-/g, '');
  var x = parseInt(u.slice(0, 8), 16) ^ Math.floor(Math.random() * 0x7fffffff);
  return Math.abs(x) % n;
}

// ---------- Reveal ----------

function reveal_(name, pin) {
  if (!validPin_(pin)) return { ok: false, error: 'PIN jābūt tieši 4 cipariem.' };
  var cache = CacheService.getScriptCache();
  var failKey = 'fail_' + bytesToHex_(sha256_(name)).slice(0, 32);
  var fails = Number(cache.get(failKey) || 0);
  if (fails >= MAX_FAILS) return { ok: false, error: 'Pārāk daudz nepareizu mēģinājumu. Pamēģini vēlreiz pēc 15 minūtēm.' };

  var st = loadState_();
  var entry = st && st.drawn && st.drawn[name];
  if (!entry) return { ok: false, error: 'Šis vārds vēl nav izlozējis.', notDrawn: true };

  var recipient = decrypt_(name, pin, entry);
  if (recipient === null) {
    cache.put(failKey, String(fails + 1), LOCK_SECONDS);
    return { ok: false, error: 'Nepareizs PIN.' };
  }
  cache.remove(failKey);
  return { ok: true, recipient: recipient };
}

// ---------- Šifrēšana ----------
// Atslēga = SHA-256(sāls : vārds : PIN). Atslēgas plūsma = SHA-256(atslēga || skaitītājs), XOR ar tekstu.
// MAC = SHA-256("mac" || atslēga || šifrteksts) pirmie 16 baiti, ar to pārbauda PIN.

function encrypt_(name, pin, plain) {
  var salt = Utilities.getUuid();
  var key = sha256_(salt + ':' + name + ':' + pin);
  var p = utf8_(plain);
  var c = xorStream_(key, p);
  return { s: salt, c: Utilities.base64Encode(toSigned_(c)), m: bytesToHex_(mac_(key, c)) };
}

function decrypt_(name, pin, entry) {
  var key = sha256_(entry.s + ':' + name + ':' + pin);
  var c = toUnsigned_(Utilities.base64Decode(entry.c));
  if (bytesToHex_(mac_(key, c)) !== entry.m) return null;
  var p = xorStream_(key, c);
  return Utilities.newBlob(toSigned_(p)).getDataAsString('UTF-8');
}

function mac_(key, c) {
  return sha256Bytes_(utf8_('mac').concat(key, c)).slice(0, 16);
}

function xorStream_(key, data) {
  var out = [];
  for (var block = 0; out.length < data.length; block++) {
    var ks = sha256Bytes_(key.concat([block & 0xff, (block >> 8) & 0xff]));
    for (var i = 0; i < ks.length && out.length < data.length; i++) {
      out.push(data[out.length] ^ ks[i]);
    }
  }
  return out;
}

function sha256_(str) { return sha256Bytes_(utf8_(str)); }

function sha256Bytes_(bytes) {
  return toUnsigned_(Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, toSigned_(bytes)));
}

function utf8_(str) { return toUnsigned_(Utilities.newBlob(str).getBytes()); }
function toUnsigned_(arr) { return Array.prototype.map.call(arr, function (b) { return b & 0xff; }); }
function toSigned_(arr) { return arr.map(function (b) { return b > 127 ? b - 256 : b; }); }
function bytesToHex_(arr) {
  return arr.map(function (b) { return (b < 16 ? '0' : '') + b.toString(16); }).join('');
}

// ---------- Organizatora izvēlne ----------

function onOpen() {
  SpreadsheetApp.getUi()
    .createMenu('🎄 Loterija')
    .addItem('Sagatavot lapas', 'setupSheets')
    .addItem('Statuss', 'showStatus')
    .addSeparator()
    .addItem('Sākt no jauna (dzēst visu izlozi)', 'resetLottery')
    .addToUi();
}

/** Izveido lapas "Dalībnieki" un "Iestatījumi" ar parauga datiem, ja to vēl nav. */
function setupSheets() {
  var ss = SpreadsheetApp.getActive();
  var d = ss.getSheetByName('Dalībnieki');
  if (!d) {
    d = ss.insertSheet('Dalībnieki');
    var demo = ['Anna', 'Jānis', 'Līga', 'Mārtiņš', 'Ilze', 'Kārlis', 'Zane', 'Roberts', 'Elīna', 'Andris'];
    d.getRange(1, 1, 1, 2).setValues([['Vārds', 'Izlozējis']]).setFontWeight('bold');
    d.getRange(2, 1, demo.length, 1).setValues(demo.map(function (n) { return [n]; }));
    d.setColumnWidth(1, 200);
  }
  var s = ss.getSheetByName('Iestatījumi');
  if (!s) {
    s = ss.insertSheet('Iestatījumi');
    s.getRange(1, 1, 4, 2).setValues([
      ['Nosaukums', 'Ziemassvētku loterija'],
      ['Budžets', '20 EUR'],
      ['Datums', ''],
      ['Piezīme', '']
    ]);
    s.getRange(1, 1, 4, 1).setFontWeight('bold');
    s.setColumnWidth(1, 140);
    s.setColumnWidth(2, 320);
  }
  var first = ss.getSheets()[0];
  if (first.getName() !== 'Dalībnieki' && first.getName() !== 'Iestatījumi' && first.getLastRow() === 0 && ss.getSheets().length > 2) {
    ss.deleteSheet(first);
  }
  SpreadsheetApp.getUi().alert('Gatavs. Ieraksti vārdus lapā "Dalībnieki" un pārbaudi "Iestatījumi".');
}

function showStatus() {
  var p = publicState_();
  var waiting = p.participants.filter(function (x) { return !x.drawn; }).map(function (x) { return x.name; });
  SpreadsheetApp.getUi().alert(
    'Izlozējuši: ' + p.drawnCount + ' no ' + p.total +
    (waiting.length ? '\n\nVēl nav izlozējuši: ' + waiting.join(', ') : '\n\nVisi ir izlozējuši!') +
    (p.started ? '\n\nDalībnieku saraksts ir iesaldēts. Lai to mainītu, vajag "Sākt no jauna".' : '')
  );
}

function resetLottery() {
  var ui = SpreadsheetApp.getUi();
  var r = ui.alert('Sākt no jauna?', 'Visi izlozes rezultāti tiks neatgriezeniski dzēsti, un visiem būs jāizlozē vēlreiz.', ui.ButtonSet.YES_NO);
  if (r !== ui.Button.YES) return;
  PropertiesService.getScriptProperties().deleteProperty(STATE_KEY);
  var d = SpreadsheetApp.getActive().getSheetByName('Dalībnieki');
  if (d && d.getLastRow() >= 2) d.getRange(2, 2, d.getLastRow() - 1, 1).clearContent();
  ui.alert('Izloze dzēsta. Var sākt no jauna.');
}
