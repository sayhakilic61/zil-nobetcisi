'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const N = require('../src/engine.js');

const RATE = 48000;
let seed = 1; const rnd = () => (seed = (seed * 48271) % 2147483647) / 2147483647;
const silence = (sec) => new Float32Array(Math.round(sec * RATE));
function tone(sec, partials, decay) { // partials: [[hz, genlik], ...]
  return Float32Array.from({ length: Math.round(sec * RATE) }, (_, i) => {
    const t = i / RATE, env = Math.min(1, t / 0.004) * (decay ? Math.exp(-t * decay) : Math.min(1, (sec - t) / 0.004));
    return env * partials.reduce((a, [f, g]) => a + g * Math.sin(2 * Math.PI * f * t), 0);
  });
}
const join = (...a) => { const out = new Float32Array(a.reduce((n, x) => n + x.length, 0)); let p = 0; for (const x of a) { out.set(x, p); p += x.length; } return out; };
const mix = (x, noise, gain = 1) => x.map((v) => v * gain + (rnd() * 2 - 1) * noise);
const dingDong = (f1, f2) => join(tone(0.6, [[f1, 0.3], [f1 * 2.7, 0.12], [f1 * 5.2, 0.05]], 5), tone(0.9, [[f2, 0.3], [f2 * 2.7, 0.12], [f2 * 5.2, 0.05]], 4));
const beeps = (hz, on, gap, count, rest) => join(...Array.from({ length: count }, (_, i) => join(tone(on, [[hz, 0.3]]), silence(i < count - 1 ? gap : rest))));

function frames(x) { const out = [], hop = Math.round(N.STEP * RATE); for (let i = 0; i + N.SIZE <= x.length; i += hop) out.push(x.subarray(i, i + N.SIZE)); return out; }
function run(x, sounds = [], opts) { const l = N.createListener(RATE, sounds, opts), ev = [], rows = []; frames(x).forEach((f, i) => { const r = l.push(f, i * N.STEP); rows.push(r.row); ev.push(...r.events); }); return { ev, rows }; }
const teach = (x, noise = 0.002) => N.learn(run(mix(join(silence(1), x, silence(1)), noise)).rows.slice(15));
const hears = (x, template, noise, gain) => run(mix(join(silence(1), x, silence(1)), noise, gain), [{ id: 'zil', template }]).ev.filter((e) => e.type === 'sound').length;

test('FFT: 1 kHz ton doğru yerde tepe yapar', () => {
  const p = N.powerSpectrum(tone(0.1, [[1000, 1]]).subarray(200, 200 + N.SIZE));
  assert.ok(Math.abs(p.indexOf(Math.max(...p)) * RATE / N.SIZE - 1000) < 25);
});

test('öğretilen zil tanınır: aynı seviye, kısık, gürültülü', () => {
  const z = dingDong(660, 520), t = teach(z);
  assert.ok(N.validTemplate(t));
  assert.equal(hears(z, t, 0.002), 1);
  assert.equal(hears(z, t, 0.002, 0.25), 1);
  assert.equal(hears(z, t, 0.02), 1);
});

test('başka zil, tek nota, gürültü ve sessizlik tanınmaz', () => {
  const t = teach(dingDong(660, 520));
  for (const x of [dingDong(880, 1175), dingDong(520, 660), tone(1.5, [[660, 0.3]]), mix(silence(1.5), 0.3), silence(2)]) assert.equal(hears(x, t, 0.002), 0);
});

test('sessiz ortamda öğretme reddedilir', () => { assert.equal(N.learn(run(mix(silence(3), 0.002)).rows), null); });

test('bir çalışta tek uyarı, uzun aradan sonra yeniden uyarı', () => {
  const z = dingDong(660, 520), t = teach(z);
  const ev = run(mix(join(silence(1), z, silence(5), z, silence(1)), 0.002), [{ id: 'a', template: t }]).ev;
  assert.equal(ev.length, 2);
});

test('açılıştaki tam sessizlik ve sürekli gürültü dinlemeyi bozmaz', () => {
  const z = dingDong(660, 520), t = teach(z), sounds = [{ id: 'a', template: t }];
  const acilis = join(silence(0.5), mix(join(silence(3), z, silence(5), z, silence(1)), 0.002));
  assert.equal(run(acilis, sounds).ev.length, 2);
  const supurge = join(mix(silence(2), 0.002), mix(join(silence(8), z, silence(1)), 0.03)); // aniden başlayan sürekli gürültü
  assert.equal(run(supurge, sounds).ev.filter((e) => e.type === 'sound').length, 1);
});

test('iki sesten en benzeyeni seçilir', () => {
  const a = dingDong(660, 520), b = dingDong(980, 740);
  const sounds = [{ id: 'kapi', template: teach(a) }, { id: 'firin', template: teach(b) }];
  assert.deepEqual(run(mix(join(silence(1), b, silence(1)), 0.002), sounds).ev.map((e) => e.id), ['firin']);
});

test('duman alarmı deseni: 3100 Hz ve 520 Hz', () => {
  for (const f of [3100, 520]) assert.ok(run(mix(join(silence(1), beeps(f, 0.5, 0.5, 3, 1.5), beeps(f, 0.5, 0.5, 3, 1.5)), 0.01)).ev.some((e) => e.type === 'smoke'), String(f));
});

test('mikrodalga, tek bip ve sürekli ton duman alarmı sayılmaz', () => {
  for (const x of [beeps(2000, 0.5, 0.5, 3, 1.5), beeps(3100, 1, 1, 3, 2), beeps(3100, 0.1, 0.1, 6, 1.5), beeps(3100, 0.5, 0.5, 5, 1.5), tone(4, [[3100, 0.3]]), beeps(3100, 0.5, 0.5, 1, 3)])
    assert.equal(run(mix(join(silence(1), x, silence(1)), 0.005)).ev.filter((e) => e.type === 'smoke').length, 0);
});

test('yüksek ses uyarısı yalnızca açıksa çalışır', () => {
  const x = mix(join(silence(1), mix(silence(1), 0.6), silence(1)), 0.002);
  assert.equal(run(x).ev.length, 0);
  assert.ok(run(x, [], { loud: true }).ev.some((e) => e.type === 'loud'));
});

test('bozuk kayıtlı veri reddedilir', () => {
  for (const x of [null, [], [[1]], Array(10).fill(Array(32).fill('x')), Array(99).fill(Array(32).fill(0))]) assert.equal(N.validTemplate(x), false);
});

test('sentetik doğruluk: 60 zil, her biri 1 doğru ve 3 yanlış deneme', () => {
  seed = 99; let tp = 0, fp = 0, neg = 0;
  for (let k = 0; k < 60; k++) {
    const f1 = 400 + rnd() * 1200, f2 = 400 + rnd() * 1200, z = dingDong(f1, f2), t = teach(z);
    if (hears(z, t, 0.004 + rnd() * 0.02, 0.4 + rnd() * 0.8)) tp++;
    const others = [dingDong(f1 * 1.35, f2 * 0.72), beeps(700 + rnd() * 1500, 0.2, 0.15, 4, 0.5), join(...Array.from({ length: 12 }, () => mix(tone(0.12, [[150 + rnd() * 250, 0.3], [600 + rnd() * 900, 0.2], [1800 + rnd() * 1200, 0.1]]), 0.02)))];
    for (const o of others) { neg++; if (hears(o, t, 0.01)) fp++; }
  }
  console.log(`dogru=${tp}/60 yanlis_alarm=${fp}/${neg}`);
  assert.ok(tp >= 57 && fp <= neg * 0.03);
});

test('güvenlik: ağ yok, ses kaydı saklanmaz, HTML enjeksiyon kapısı yok', () => {
  const root = path.join(__dirname, '..'), html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
  const js = ['engine.js', 'app.js'].map((f) => fs.readFileSync(path.join(root, 'src', f), 'utf8')).join('\n');
  assert.match(html, /default-src 'none'/); assert.match(html, /connect-src 'none'/);
  assert.doesNotMatch(html, /(src|href)="https?:[^"]+\.(js|css)/);
  assert.doesNotMatch(js, /innerHTML|outerHTML|insertAdjacentHTML|document\.write|eval\(|new Function|fetch\(|XMLHttpRequest|sendBeacon|WebSocket|RTCPeerConnection|MediaRecorder/);
});
