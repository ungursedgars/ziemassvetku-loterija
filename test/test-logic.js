// Pārbauda izlozes loģiku: derīgs sadalījums, neviens nevelk sevi, šifrēšana, PIN bloķēšana.
const assert = require('assert');
const { makeGas } = require('./gas-shim');

const NAMES = ['Anna', 'Jānis', 'Līga', 'Mārtiņš', 'Ilze', 'Kārlis', 'Zane', 'Roberts', 'Elīna', 'Andris'];
const post = (g, body) => JSON.parse(g.ctx.doPost({ postData: { contents: JSON.stringify(body) } }).body);
const get = (g) => JSON.parse(g.ctx.doGet({ parameter: { action: 'state' } }).body);
const shuffle = (a) => { a = a.slice(); for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };

// 1) Daudz pilnu izložu nejaušā secībā un ar dažādu dalībnieku skaitu
let runs = 0;
const pairCount = {};
for (const n of [3, 4, 5, 10]) {
  for (let k = 0; k < 2000; k++) {
    const names = NAMES.slice(0, n);
    const g = makeGas(names, {});
    const result = {};
    for (const name of shuffle(names)) {
      const r = post(g, { action: 'draw', name, pin: '1234' });
      assert.ok(r.ok, `izloze neizdevās (${n}): ${JSON.stringify(r)}`);
      result[name] = r.recipient;
      if (n === 10 && name === 'Anna') pairCount[r.recipient] = (pairCount[r.recipient] || 0) + 1;
    }
    const recips = Object.values(result);
    assert.strictEqual(new Set(recips).size, n, 'saņēmēji atkārtojas');
    for (const [a, b] of Object.entries(result)) assert.notStrictEqual(a, b, 'kāds izvilka sevi');
    runs++;
  }
}
console.log(`✓ ${runs} pilnas izlozes: visi saņēmēji dažādi, neviens nevelk sevi`);
console.log('  Annas saņēmēju sadalījums (10 dalībn.):', pairCount);

// 2) Atkārtota izloze, reveal, nepareizs PIN, bloķēšana, stāvoklī nav atklāta teksta
const g = makeGas(NAMES, { 'Budžets': '20 EUR' });
let s = get(g);
assert.strictEqual(s.total, 10); assert.strictEqual(s.budget, '20 EUR'); assert.strictEqual(s.started, false);

const d = post(g, { action: 'draw', name: 'Mārtiņš', pin: '0420' });
assert.ok(d.ok);
// atkārtota izloze ar to pašu kodu atdod to pašu rezultātu (droši atkārtot pēc tīkla kļūdas)
const again = post(g, { action: 'draw', name: 'Mārtiņš', pin: '0420' });
assert.ok(again.ok && again.repeated && again.recipient === d.recipient, 'atkārtota izloze: ' + JSON.stringify(again));
// ar citu kodu: atteikums un skaitās kā nepareizs mēģinājums
const wrong = post(g, { action: 'draw', name: 'Mārtiņš', pin: '1111' });
assert.ok(!wrong.ok && wrong.alreadyDrawn && wrong.error === 'Nepareizs PIN.', JSON.stringify(wrong));
g.cache[Object.keys(g.cache)[0]] = '0';
assert.strictEqual(JSON.parse(Object.values(g.props)[0]).taken.length, 1, 'atkārtota izloze neaizņēma otru saņēmēju');
console.log('✓ atkārtota izloze ar to pašu kodu atdod to pašu rezultātu, ar citu kodu atsaka');
assert.strictEqual(post(g, { action: 'reveal', name: 'Mārtiņš', pin: '0420' }).recipient, d.recipient);
assert.strictEqual(post(g, { action: 'reveal', name: 'Anna', pin: '0420' }).notDrawn, true);
assert.strictEqual(post(g, { action: 'draw', name: 'Nav', pin: '1111' }).ok, false);
assert.strictEqual(post(g, { action: 'draw', name: 'Anna', pin: '12a4' }).ok, false);

const stored = Object.values(g.props)[0];
const st = JSON.parse(stored);
assert.ok(!JSON.stringify(st.drawn).includes(d.recipient), 'rezultāts glabājas atklātā tekstā!');
console.log('✓ stāvoklī rezultāts ir šifrēts:', JSON.stringify(st.drawn));

for (let i = 0; i < 5; i++) assert.strictEqual(post(g, { action: 'reveal', name: 'Mārtiņš', pin: '9999' }).error, 'Nepareizs PIN.');
assert.ok(/Pārāk daudz/.test(post(g, { action: 'reveal', name: 'Mārtiņš', pin: '0420' }).error));
console.log('✓ pēc 5 nepareiziem PIN vārds tiek bloķēts');

assert.strictEqual(g.sheets['Dalībnieki'].find(r => r[0] === 'Mārtiņš')[1], '✓');
s = get(g);
assert.strictEqual(s.drawnCount, 1); assert.strictEqual(s.started, true);
console.log('✓ lapā atzīmēts "✓", statuss rāda 1/10');
console.log('\nVISI TESTI IZIET');
