/* Arayüz. Kullanıcının yazdığı adlar textContent ile basılır; HTML olarak yorumlanmaz. */
(function () {
  'use strict';
  const N = window.Nobetci, $ = (id) => document.getElementById(id), KEY = 'zil-nobetcisi-v1';
  let sounds = [], ctx = null, stream = null, analyser = null, timer = null, listener = null, lock = null, collecting = null, alertTimer = null, history = [], started = 0;

  function el(tag, cls, txt) { const e = document.createElement(tag); if (cls) e.className = cls; if (txt) e.textContent = txt; return e; }

  // ---------- saklama (yalnızca parmak izi) ----------
  try {
    const d = JSON.parse(localStorage.getItem(KEY) || '{}');
    sounds = (Array.isArray(d.sounds) ? d.sounds : []).filter((s) => s && typeof s.name === 'string' && N.validTemplate(s.template)).slice(0, 12).map((s, i) => ({ id: String(i) + s.name, name: s.name.slice(0, 24), template: s.template }));
    for (const k of ['flash', 'vib', 'loud']) if (typeof d[k] === 'boolean') $('o-' + k).checked = d[k];
  } catch (e) { sounds = []; }
  function save() {
    try { localStorage.setItem(KEY, JSON.stringify({ sounds: sounds.map(({ name, template }) => ({ name, template })), flash: $('o-flash').checked, vib: $('o-vib').checked, loud: $('o-loud').checked })); return true; } catch (e) { return false; }
  }

  // ---------- görünüm ----------
  function idle() {
    const on = !!timer;
    document.body.dataset.state = on ? 'on' : 'off'; document.body.classList.remove('flash');
    $('title').textContent = on ? 'Dinliyorum' : 'Zil Nöbetçisi';
    $('sub').textContent = on ? (sounds.length ? sounds.map((s) => s.name).join(', ') + ' ve duman alarmı' : 'Şimdilik yalnızca duman alarmı desenini tanıyorum. Aşağıdan zilini öğret.') : 'Kapı zilini öğret. Çaldığında ekran renk değiştirir, telefon titrer.';
    $('main').textContent = on ? 'Durdur' : 'Dinlemeye başla';
  }
  function drawSounds() {
    $('sounds').replaceChildren(...(sounds.length ? sounds.map((s) => {
      const li = el('li'), b = el('button', 'quiet', 'Sil');
      b.type = 'button'; b.setAttribute('aria-label', s.name + ' sesini sil');
      b.addEventListener('click', () => { sounds = sounds.filter((x) => x !== s); if (listener) listener.setSounds(sounds); save(); drawSounds(); if (!alertTimer) idle(); });
      li.append(el('span', '', s.name), b); return li;
    }) : [el('li', 'empty', 'Henüz ses öğretmedin.')]));
  }
  const cv = $('wave'), g = cv.getContext('2d');
  function draw(row) { // kayan ses haritası: yukarı tiz, aşağı pes
    g.globalCompositeOperation = 'copy'; g.drawImage(cv, -4, 0); g.globalCompositeOperation = 'source-over'; // 'copy': eski kare altta birikmesin
    g.fillStyle = getComputedStyle(document.body).color;
    const h = cv.height / N.BANDS;
    row.forEach((v, b) => { if (v > 0.5) { g.globalAlpha = Math.min(1, v / 24); g.fillRect(cv.width - 4, cv.height - (b + 1) * h, 4, h - 0.6); } });
    g.globalAlpha = 1;
  }

  // ---------- uyarı ----------
  function alarm(type, name) {
    clearTimeout(alertTimer);
    document.body.dataset.state = type === 'smoke' ? 'smoke' : 'ring';
    document.body.classList.toggle('flash', $('o-flash').checked);
    $('title').textContent = name;
    $('sub').textContent = type === 'smoke' ? 'Duman alarmına benzeyen ses duydum. Hemen kontrol et.' : 'Az önce duydum: ' + new Date().toLocaleTimeString('tr-TR', { hour: '2-digit', minute: '2-digit' });
    $('main').textContent = 'Gördüm';
    if ($('o-vib').checked && navigator.vibrate) navigator.vibrate(type === 'smoke' ? [900, 200, 900, 200, 900, 200, 900] : [400, 150, 400, 150, 400]);
    history.unshift({ name, t: new Date() }); history = history.slice(0, 10);
    $('log').replaceChildren(...history.map((h) => el('li', '', h.t.toLocaleTimeString('tr-TR') + '  ' + h.name)));
    window.scrollTo({ top: 0 });
    alertTimer = setTimeout(dismiss, type === 'smoke' ? 60000 : 20000);
  }
  function dismiss() { clearTimeout(alertTimer); alertTimer = null; if (navigator.vibrate) navigator.vibrate(0); idle(); }

  // ---------- mikrofon ----------
  const wake = async () => { try { if (navigator.wakeLock && timer) lock = await navigator.wakeLock.request('screen'); } catch (e) { lock = null; } };
  async function start() {
    $('err').textContent = '';
    try {
      if (!navigator.mediaDevices) throw new Error('Bu tarayıcı mikrofona izin vermiyor. Sayfayı https adresinden aç.');
      // Tarayıcının konuşma için yaptığı temizlik zil sesini siler; hepsini kapat.
      stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false } });
      ctx = new (window.AudioContext || window.webkitAudioContext)(); await ctx.resume();
      analyser = ctx.createAnalyser(); analyser.fftSize = N.SIZE;
      ctx.createMediaStreamSource(stream).connect(analyser);
    } catch (e) {
      stop();
      $('err').textContent = e.name === 'NotAllowedError' ? 'Mikrofon izni verilmedi. Tarayıcı ayarlarından izin verip tekrar dene.' : e.name === 'NotFoundError' ? 'Mikrofon bulunamadı.' : e.message;
      return false;
    }
    stream.getAudioTracks()[0].addEventListener('ended', () => { stop(); $('err').textContent = 'Mikrofon bağlantısı kesildi, dinleme durdu.'; });
    listener = N.createListener(ctx.sampleRate, sounds, { get loud() { return $('o-loud').checked; } });
    const frame = new Float32Array(N.SIZE); started = ctx.currentTime;
    let n = 0;
    timer = setInterval(() => {
      const t = ctx.currentTime - started;
      if (t < n * N.STEP) return; // aynı pencereyi iki kez işleme
      n = Math.max(n + 1, Math.floor(t / N.STEP));
      analyser.getFloatTimeDomainData(frame);
      const r = listener.push(frame, t);
      draw(r.row);
      if (collecting) { collecting.push(r.row); return; }
      if (t < 1) return;
      for (const e of r.events) alarm(e.type, e.type === 'smoke' ? 'DUMAN ALARMI' : e.type === 'loud' ? 'Yüksek ses' : (sounds.find((s) => s.id === e.id) || { name: 'Ses' }).name);
    }, N.STEP * 500);
    wake(); idle(); return true;
  }
  function stop() {
    clearInterval(timer); timer = null; listener = null;
    if (stream) stream.getTracks().forEach((t) => t.stop());
    if (ctx) ctx.close();
    if (lock) lock.release().catch(() => {});
    stream = ctx = lock = null; dismiss();
  }

  // ---------- öğretme ----------
  $('teach').addEventListener('submit', async (e) => {
    e.preventDefault();
    if (collecting) return;
    const name = $('name').value.trim() || 'Kapı zili';
    if (sounds.length >= 12) { $('hint').textContent = 'En fazla 12 ses öğretebilirsin. Önce birini sil.'; return; }
    if (!timer) { if (!(await start())) return; $('hint').textContent = 'Ortamı dinliyorum, bir saniye bekle.'; await new Promise((r) => setTimeout(r, 1000)); }
    if (!timer) return;
    $('learn').disabled = true; collecting = [];
    for (let s = 4; s > 0; s--) { $('hint').textContent = `Şimdi zili bir kez çaldır. ${s}`; await new Promise((r) => setTimeout(r, 1000)); }
    const template = N.learn(collecting); collecting = null; $('learn').disabled = false;
    if (!timer) { $('hint').textContent = 'Dinleme durduğu için öğrenemedim.'; return; }
    if (!template) { $('hint').textContent = 'Belirgin bir ses duyamadım. Telefonu zile yaklaştırıp tekrar dene.'; return; }
    sounds.push({ id: Date.now() + name, name, template }); listener.setSounds(sounds);
    $('hint').textContent = save() ? `"${name}" öğrenildi. Zili bir daha çaldırıp dene.` : `"${name}" öğrenildi ama bu tarayıcı kaydedemedi; sayfayı kapatırsan silinir.`;
    $('name').value = ''; drawSounds(); idle();
  });

  $('main').addEventListener('click', () => { if (alertTimer) dismiss(); else if (timer) stop(); else start(); });
  $('try').addEventListener('click', () => alarm('sound', sounds[0] ? sounds[0].name : 'Kapı zili'));
  ['o-flash', 'o-vib', 'o-loud'].forEach((id) => $(id).addEventListener('change', save));
  if (!navigator.vibrate) { $('vib-no').hidden = false; $('o-vib').disabled = true; }
  document.addEventListener('visibilitychange', () => {
    if (!timer) return;
    if (document.hidden) $('err').textContent = 'Sayfa arka plandayken güvenilir dinleyemem. Açık bırak.';
    else { $('err').textContent = ''; wake(); }
  });
  drawSounds(); idle();
})();
