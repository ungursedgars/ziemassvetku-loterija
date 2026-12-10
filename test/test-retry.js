// Pārbauda lapas atkārtošanas loģiku (api/apiOnce no docs/index.html) ar viltotu, kļūdainu tīklu
// un īsto Code.gs loģiku (caur gas-shim). Scenārijs, kas jānovērš: serveris izlozi saglabā,
// bet atbilde līdz telefonam nenonāk.
const fs = require('fs');
const path = require('path');
const assert = require('assert');
const { makeGas } = require('./gas-shim');

const html = fs.readFileSync(path.join(__dirname, '..', 'docs', 'index.html'), 'utf8');
const js = html.match(/<script>([\s\S]*?)<\/script>/)[1];
const apiCode = js.slice(js.indexOf('  var TRIES'), js.indexOf('  // ---------- DEMO:'));

function makePage(g, plan) {
  // plan: masīvs ar katra mēģinājuma likteni: 'ok' | 'lost-before' | 'lost-after' | 'html-error'
  let n = 0;
  const calls = [];
  const fetch = (url, opts) => {
    const fate = plan[n++] || 'ok';
    calls.push(fate);
    if (fate === 'lost-before') return Promise.reject(new TypeError('Failed to fetch'));
    if (fate === 'html-error') return Promise.resolve({ json: () => Promise.reject(new SyntaxError('Unexpected token <')) });
    const out = opts && opts.method === 'POST'
      ? g.ctx.doPost({ postData: { contents: opts.body } })
      : g.ctx.doGet({ parameter: { action: 'state' } });
    if (fate === 'lost-after') return Promise.reject(new TypeError('Failed to fetch')); // serveris izpildīja, atbilde pazuda
    return Promise.resolve({ json: () => Promise.resolve(JSON.parse(out.body)) });
  };
  const fakeSetTimeout = (fn) => { Promise.resolve().then(fn); return 0; };
  const factory = new Function('fetch', 'setTimeout', 'clearTimeout', 'DEMO', 'API', 'window',
    apiCode + '; return { api: api };');
  const page = factory(fetch, fakeSetTimeout, () => {}, false, 'https://x/exec', {});
  return { api: page.api, calls };
}

(async () => {
  const NAMES = ['Anna', 'Jānis', 'Līga', 'Mārtiņš'];

  // 1) Bīstamākais: serveris izlozē, atbilde pazūd, nākamais mēģinājums atdod to pašu rezultātu
  let g = makeGas(NAMES, {});
  let p = makePage(g, ['lost-after', 'ok']);
  let retries = 0;
  let r = await p.api({ action: 'draw', name: 'Anna', pin: '1234' }, () => retries++);
  assert.ok(r.ok && r.repeated, JSON.stringify(r));
  assert.strictEqual(retries, 1);
  const st = JSON.parse(Object.values(g.props)[0]);
  assert.strictEqual(st.taken.length, 1, 'izloze notika tikai vienreiz');
  console.log('✓ atbilde pazuda pēc izlozes → otrais mēģinājums atdod to pašu rezultātu (' + p.calls.join(' → ') + ')');

  // 2) Tīkls krīt 2x pirms servera, tad HTML kļūdas lapa, tad izdodas
  g = makeGas(NAMES, {});
  p = makePage(g, ['lost-before', 'lost-before', 'html-error', 'ok']);
  r = await p.api({ action: 'draw', name: 'Jānis', pin: '5555' });
  assert.ok(r.ok && !r.repeated, JSON.stringify(r));
  console.log('✓ 3 kļūdas pēc kārtas, 4. mēģinājums izdodas (' + p.calls.join(' → ') + ')');

  // 3) Visi 4 mēģinājumi neizdodas → kļūda lapai (rāda "spied vēlreiz, kods paliek tas pats")
  g = makeGas(NAMES, {});
  p = makePage(g, ['lost-after', 'lost-before', 'lost-before', 'lost-before']);
  await assert.rejects(p.api({ action: 'draw', name: 'Līga', pin: '7777' }));
  // ... un cilvēks spiež vēlreiz ar to pašu kodu
  p = makePage(g, ['ok']);
  r = await p.api({ action: 'draw', name: 'Līga', pin: '7777' });
  assert.ok(r.ok && r.repeated, JSON.stringify(r));
  console.log('✓ 4 neveiksmes → kļūda; atkārtota "Izlozēt" ar to pašu kodu atdod saglabāto rezultātu');

  // 4) Serveris atbild { retry: true } (aizņemts) → mēģina vēlreiz
  g = makeGas(NAMES, {});
  let busyOnce = true;
  const orig = g.ctx.doPost;
  g.ctx.doPost = (e) => busyOnce ? (busyOnce = false, { body: JSON.stringify({ ok: false, error: 'Serveris aizņemts', retry: true }) }) : orig(e);
  p = makePage(g, []);
  r = await p.api({ action: 'draw', name: 'Mārtiņš', pin: '9999' });
  assert.ok(r.ok, JSON.stringify(r));
  console.log('✓ "serveris aizņemts" → automātiski mēģina vēlreiz');

  console.log('\nVISI ATKĀRTOŠANAS TESTI IZIET');
})().catch((e) => { console.error(e); process.exit(1); });
