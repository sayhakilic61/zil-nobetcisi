/*
 * Zil Nöbetçisi - ses tanıma motoru
 * Saf fonksiyonlar: mikrofon, DOM ve ağ yok. Tarayıcıda ve Node'da aynı dosya çalışır.
 * Ses kaydı tutulmaz; öğrenilen ses, geri dinlenemeyen küçük bir parmak izi tablosudur.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.Nobetci = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const SIZE = 2048;        // çerçeve uzunluğu (örnek)
  const STEP = 0.05;        // çerçeve aralığı (sn)
  const BANDS = 32;         // 250 Hz - 8 kHz arası logaritmik bant
  const LO = 250, HI = 8000;
  const MIN_LEN = 6, MAX_LEN = 36; // parmak izi 0,3 - 1,8 sn
  const FLOOR_LEN = 120;    // ortam zemini penceresi (6 sn)
  const THRESHOLD = 0.72;   // benzerlik eşiği (-1..1)

  // ---------- FFT ----------
  const HANN = Float64Array.from({ length: SIZE }, (_, i) => 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / (SIZE - 1)));
  const COS = Float64Array.from({ length: SIZE / 2 }, (_, i) => Math.cos((2 * Math.PI * i) / SIZE));
  const SIN = Float64Array.from({ length: SIZE / 2 }, (_, i) => Math.sin((2 * Math.PI * i) / SIZE));

  function powerSpectrum(frame) {
    const re = new Float64Array(SIZE), im = new Float64Array(SIZE);
    for (let i = 0, j = 0; i < SIZE; i++) {
      re[j] = (frame[i] || 0) * HANN[i];
      let m = SIZE >> 1;
      while (m >= 1 && j & m) { j ^= m; m >>= 1; }
      j |= m;
    }
    for (let len = 2; len <= SIZE; len <<= 1) {
      const half = len >> 1, stride = SIZE / len;
      for (let s = 0; s < SIZE; s += len) for (let k = 0; k < half; k++) {
        const c = COS[k * stride], d = -SIN[k * stride], a = s + k, b = a + half;
        const tr = re[b] * c - im[b] * d, ti = re[b] * d + im[b] * c;
        re[b] = re[a] - tr; im[b] = im[a] - ti; re[a] += tr; im[a] += ti;
      }
    }
    const p = new Float64Array(SIZE / 2);
    for (let i = 0; i < p.length; i++) p[i] = re[i] * re[i] + im[i] * im[i];
    return p;
  }

  const db = (x) => 10 * Math.log10(x + 1e-9);

  function bandLevels(power, rate) {
    const out = new Float64Array(BANDS), hz = rate / SIZE;
    for (let b = 0; b < BANDS; b++) {
      const f0 = LO * Math.pow(HI / LO, b / BANDS), f1 = LO * Math.pow(HI / LO, (b + 1) / BANDS);
      const i0 = Math.max(1, Math.floor(f0 / hz)), i1 = Math.min(power.length, Math.max(i0 + 1, Math.ceil(f1 / hz)));
      let e = 0;
      for (let i = i0; i < i1; i++) e += power[i];
      out[b] = db(e / (i1 - i0));
    }
    return out;
  }

  // Tek bir frekansta yoğunlaşan "bip" mi? Duman alarmları 3 kHz civarında, bazı modeller 520 Hz'de öter.
  function beep(power, rate) {
    const hz = rate / SIZE;
    let total = 0, best = 0, at = 0;
    for (let i = Math.ceil(200 / hz); i < power.length; i++) { total += power[i]; if (power[i] > best) { best = power[i]; at = i; } }
    const f = at * hz;
    if (!((f > 2500 && f < 4000) || (f > 460 && f < 580))) return false;
    let near = 0;
    for (let i = Math.max(0, at - 3); i <= at + 3 && i < power.length; i++) near += power[i];
    return near / (total + 1e-12) > 0.45 && db(near) > 0;
  }

  // ---------- parmak izi ----------
  const norm = (rows) => {
    let mean = 0, n = 0;
    for (const r of rows) for (const v of r) { mean += v; n++; }
    mean /= n;
    let e = 0;
    const out = rows.map((r) => Array.from(r, (v) => { const x = v - mean; e += x * x; return x; }));
    e = Math.sqrt(e) || 1;
    return out.map((r) => r.map((x) => x / e));
  };

  function similarity(template, rows) {
    const b = norm(rows);
    let s = 0;
    for (let i = 0; i < template.length; i++) for (let k = 0; k < BANDS; k++) s += template[i][k] * b[i][k];
    return s;
  }

  const activity = (row) => { let s = 0; for (const v of row) s += v; return s / BANDS; };

  /** Öğretme sırasında toplanan satırlardan parmak izi çıkarır. Ses yeterince belirgin değilse null döner. */
  function learn(rows) {
    const act = rows.map(activity), peak = Math.max(0, ...act);
    if (peak < 3) return null;
    const on = Math.max(1.2, peak * 0.2), start = act.findIndex((a) => a > on);
    let end = start;
    for (let i = start; i < act.length && i < start + MAX_LEN; i++) if (act[i] > on) end = i;
    if (end - start + 1 < MIN_LEN) end = Math.min(rows.length - 1, start + MIN_LEN - 1);
    const cut = rows.slice(start, end + 1);
    return cut.length < MIN_LEN ? null : norm(cut).map((r) => r.map((v) => Math.round(v * 1e4) / 1e4));
  }

  const validTemplate = (t) => Array.isArray(t) && t.length >= MIN_LEN && t.length <= MAX_LEN && t.every((r) => Array.isArray(r) && r.length === BANDS && r.every(Number.isFinite));

  // ---------- duman alarmı deseni (ISO 8201 "T3": 3 kısa bip, ara, tekrar) ----------
  function createT3() {
    let on = null, last = null, pulses = [];
    const okDur = (d) => d >= 0.3 && d <= 0.75;
    return function (isBeep, t) {
      if (isBeep) {
        if (on === null) {
          if (last !== null && !okDur(t - last)) pulses = [];
          on = t;
        }
        last = t + STEP;
        return false;
      }
      if (on !== null && t - last >= 0.1) { // 100 ms'den kısa kopmalar aynı biptir
        pulses = okDur(last - on) ? pulses.concat({ a: on, b: last }) : [];
        on = null;
      }
      if (on === null && pulses.length === 3 && t - last >= 0.9) { pulses = []; return true; }
      if (pulses.length > 3) pulses = [];
      return false;
    };
  }

  // ---------- dinleyici ----------
  /**
   * push(frame, t) her 50 ms'de çağrılır. Dönen nesne: { row, level, events:[{type,id,score}] }
   * sounds: [{ id, template }]
   */
  function createListener(rate, sounds, opts) {
    opts = opts || {};
    const cooldown = opts.cooldown || 4, threshold = opts.threshold || THRESHOLD;
    let floor = null, past = [], tick = 0, buf = [], quietUntil = new Map(), loud = 0;
    const t3 = createT3();
    return {
      setSounds(s) { sounds = s; },
      push(frame, t) {
        // Mikrofon açılırken gelen sıfır örnekler ortam sesi değildir; ölçüme katılırsa zemin çok düşük kalır.
        if (!frame.some((v) => v !== 0)) return { row: new Float64Array(BANDS), level: 0, events: [] };
        const power = powerSpectrum(frame), lv = bandLevels(power, rate);
        // Ortam zemini: her bandın son 6 saniyedeki %30'luk dilimi. Kısa sesler zemini yükseltmez, süpürge gibi sürekli sesler birkaç saniyede zemine karışır.
        past.push(lv); if (past.length > FLOOR_LEN) past.shift();
        if (!floor || past.length < 20 || tick++ % 5 === 0) {
          floor = new Float64Array(BANDS);
          for (let b = 0; b < BANDS; b++) floor[b] = past.map((x) => x[b]).sort((x, y) => x - y)[Math.floor((past.length - 1) * 0.3)];
        }
        const row = new Float64Array(BANDS);
        for (let b = 0; b < BANDS; b++) row[b] = Math.min(40, Math.max(0, lv[b] - floor[b] - 6));
        buf.push(row); if (buf.length > MAX_LEN) buf.shift();
        const level = activity(row), events = [];
        const fire = (type, id, score) => {
          const key = type + id;
          if (t < (quietUntil.get(key) || 0)) return;
          quietUntil.set(key, t + cooldown); events.push({ type, id, score });
        };
        if (t3(beep(power, rate), t)) fire('smoke', '', 1);
        let best = null;
        for (const s of sounds) {
          const n = s.template.length;
          if (buf.length < n) continue;
          const w = buf.slice(-n);
          if (Math.max(...w.map(activity)) < 3) continue;
          const score = similarity(s.template, w);
          if (score >= threshold && (!best || score > best.score)) best = { id: s.id, score };
        }
        if (best) fire('sound', best.id, best.score);
        loud = level > 12 ? loud + 1 : 0;
        if (loud === 8 && !best && opts.loud) fire('loud', '', level);
        return { row, level, events };
      }
    };
  }

  return { SIZE, STEP, BANDS, MAX_LEN, THRESHOLD, powerSpectrum, bandLevels, beep, learn, similarity, validTemplate, createT3, createListener };
});
