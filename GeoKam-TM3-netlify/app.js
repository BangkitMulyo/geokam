/* GeoKam TM-3 — kamera geotag, galeri, dokumen PDF, pelacak lokasi foto */
(() => {
'use strict';
const $ = s => document.querySelector(s), $$ = s => [...document.querySelectorAll(s)];
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const nf = (v, d = 0) => Number(v).toLocaleString('id-ID', { minimumFractionDigits: d, maximumFractionDigits: d });
const pad = n => String(n).padStart(2, '0');
let toastT;
function toast(m, ms = 2200) { const t = $('#toast'); t.textContent = m; t.style.display = 'block'; clearTimeout(toastT); toastT = setTimeout(() => t.style.display = 'none', ms); }

/* ---------- Pengaturan ---------- */
const DEF = { proj: '', note: '', by: '', north: 'T', decl: 0, fmt: 'dd', tm3: true, utm: true, qr: true, cmp: true, exif: true, aud: true, res: 1920, galMode: 'grid' };
let S = { ...DEF };
try { S = { ...DEF, ...JSON.parse(localStorage.getItem('geokam.set') || '{}') }; } catch (e) {}
const saveS = () => { try { localStorage.setItem('geokam.set', JSON.stringify(S)); } catch (e) {} };

/* ---------- Penyimpanan (IndexedDB) ---------- */
let idb = null, memStore = [];
function openDB() {
  return new Promise(res => {
    try {
      const r = indexedDB.open('geokam', 1);
      r.onupgradeneeded = () => r.result.createObjectStore('media', { keyPath: 'id' });
      r.onsuccess = () => { idb = r.result; res(); };
      r.onerror = () => res();
    } catch (e) { res(); }
  });
}
const tx = (mode, fn) => new Promise((res, rej) => {
  const t = idb.transaction('media', mode), st = t.objectStore('media'); const out = fn(st);
  t.oncomplete = () => res(out && out.result); t.onerror = () => rej(t.error);
});
async function dbPut(rec) { if (!idb) { memStore.push(rec); return; } await tx('readwrite', s => s.put(rec)); }
async function dbAll() { if (!idb) return [...memStore]; return (await tx('readonly', s => s.getAll())) || []; }
async function dbDel(id) { if (!idb) { memStore = memStore.filter(r => r.id !== id); return; } await tx('readwrite', s => s.delete(id)); }
async function dbGet(id) { if (!idb) return memStore.find(r => r.id === id); return tx('readonly', s => s.get(id)); }
let media = [];
async function reloadMedia() { media = (await dbAll()).sort((a, b) => b.id.localeCompare(a.id)); updateLastThumb(); }

/* ---------- Waktu ---------- */
function tzLabel(d) {
  const o = -d.getTimezoneOffset();
  return o === 420 ? 'WIB' : o === 480 ? 'WITA' : o === 540 ? 'WIT' : 'GMT' + (o >= 0 ? '+' : '-') + Math.abs(o / 60);
}
const HARI = ['Minggu', 'Senin', 'Selasa', 'Rabu', 'Kamis', 'Jumat', 'Sabtu'];
const BLN = ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des'];
const fmtTime = d => `${HARI[d.getDay()]}, ${d.getDate()} ${BLN[d.getMonth()]} ${d.getFullYear()} ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())} ${tzLabel(d)}`;
const stamp = d => `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}_${pad(d.getHours())}${pad(d.getMinutes())}${pad(d.getSeconds())}`;
const localDate = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

/* ---------- Lokasi ---------- */
let pos = null, geoErr = null, geoWatch = null;
function startGeo() {
  if (!('geolocation' in navigator)) { geoErr = 'Perangkat tidak mendukung GPS'; return; }
  if (geoWatch != null) return;
  geoWatch = navigator.geolocation.watchPosition(p => {
    const c = p.coords;
    pos = { lat: c.latitude, lon: c.longitude, acc: c.accuracy, alt: c.altitude, altAcc: c.altitudeAccuracy, t: p.timestamp };
    geoErr = null; onPos();
  }, e => { geoErr = e.code === 1 ? 'Izin lokasi ditolak' : 'GPS tidak tersedia'; onPos(); },
  { enableHighAccuracy: true, maximumAge: 0, timeout: 30000 });
}
function onPos() {
  const dot = $('#gpsDot'), t = $('#gpsTxt');
  if (!pos) { dot.className = 'dot'; t.textContent = geoErr || 'Mencari GPS…'; }
  else { dot.className = 'dot ' + (pos.acc <= 10 ? 'ok' : pos.acc <= 30 ? 'mid' : ''); t.textContent = `GPS ±${nf(pos.acc, 0)} m`; }
  if (curView === 'crd') renderLive();
  if (curView === 'trk') renderTrackNav();
}
function coordSet(lat, lon) {
  return { tm3: Geo.toTM3(lat, lon), utm: Geo.toUTM(lat, lon) };
}
const latlonStr = (lat, lon) => S.fmt === 'dms' ? `${Geo.dms(lat, true)} ${Geo.dms(lon, false)}` : `${lat.toFixed(6)}, ${lon.toFixed(6)}`;
const mapUrl = (lat, lon) => `https://www.google.com/maps/search/?api=1&query=${lat.toFixed(6)},${lon.toFixed(6)}`;

/* ---------- Kompas ---------- */
let magHdg = null, hx = 0, hy = 0;
const scrAngle = () => (screen.orientation && screen.orientation.angle) || window.orientation || 0;
function feedHeading(h) {
  const r = h * Math.PI / 180; hx = hx * 0.8 + Math.cos(r) * 0.2; hy = hy * 0.8 + Math.sin(r) * 0.2;
  magHdg = (Math.atan2(hy, hx) * 180 / Math.PI + 360) % 360;
}
let orientOn = false;
async function startOrientation() {
  if (orientOn) return;
  try {
    if (typeof DeviceOrientationEvent !== 'undefined' && typeof DeviceOrientationEvent.requestPermission === 'function') {
      const r = await DeviceOrientationEvent.requestPermission(); if (r !== 'granted') return;
    }
  } catch (e) { return; }
  orientOn = true;
  if ('ondeviceorientationabsolute' in window) {
    addEventListener('deviceorientationabsolute', e => { if (e.alpha != null) feedHeading((360 - e.alpha + scrAngle()) % 360); });
  } else {
    addEventListener('deviceorientation', e => {
      if (e.webkitCompassHeading != null) feedHeading((e.webkitCompassHeading + scrAngle()) % 360);
      else if (e.absolute && e.alpha != null) feedHeading((360 - e.alpha + scrAngle()) % 360);
    });
  }
}
function heading() {
  if (magHdg == null) return null;
  const h = S.north === 'T' ? magHdg + Number(S.decl || 0) : magHdg;
  return ((h % 360) + 360) % 360;
}
setInterval(() => { const h = heading(); $('#hdgChip').textContent = h == null ? 'Arah –' : `${nf(h, 0)}° ${Geo.cardinal(h)} (${S.north === 'T' ? 'US' : 'UM'})`; }, 250);

/* ---------- Watermark ---------- */
const qrCache = { key: '', cv: null };
function qrCanvas(text) {
  if (qrCache.key === text) return qrCache.cv;
  const q = qrcode(0, 'M'); q.addData(text); q.make();
  const n = q.getModuleCount(), m = 4, sc = 6, cv = document.createElement('canvas');
  cv.width = cv.height = (n + m * 2) * sc; const c = cv.getContext('2d');
  c.fillStyle = '#fff'; c.fillRect(0, 0, cv.width, cv.height); c.fillStyle = '#000';
  for (let r = 0; r < n; r++) for (let k = 0; k < n; k++) if (q.isDark(r, k)) c.fillRect((k + m) * sc, (r + m) * sc, sc, sc);
  qrCache.key = text; qrCache.cv = cv; return cv;
}
function snapshotMeta(d = new Date(), p = pos) {
  const m = { t: d.toISOString(), tl: fmtTime(d), proj: S.proj, note: S.note, by: S.by, hdg: heading(), ref: S.north, decl: Number(S.decl || 0) };
  if (p) { Object.assign(m, { lat: p.lat, lon: p.lon, acc: p.acc, alt: p.alt }); Object.assign(m, coordSet(p.lat, p.lon)); }
  return m;
}
function wmLines(m) {
  const L = [];
  L.push({ t: m.proj || 'GeoKam TM-3', b: 1, c: '#ffc83d' });
  L.push({ t: m.tl });
  if (m.lat != null) {
    L.push({ t: `WGS84  ${latlonStr(m.lat, m.lon)}` });
    if (S.tm3) L.push({ t: `TM-3° Zona ${m.tm3.zone}  X ${nf(m.tm3.X, 2)}  Y ${nf(m.tm3.Y, 2)}` });
    if (S.utm) L.push({ t: `UTM ${m.utm.zone}${m.utm.hemi}  E ${nf(m.utm.E, 2)}  N ${nf(m.utm.N, 2)}` });
    const ex = m.acc != null ? [`Akurasi ±${nf(m.acc, 1)} m`] : [];
    if (m.alt != null) ex.push(`Elev ${nf(m.alt, 1)} m`);
    if (m.hdg != null) ex.push(`Arah ${nf(m.hdg, 0)}° ${Geo.cardinal(m.hdg)} (${m.ref === 'T' ? 'U. Sejati' : 'U. Magnetis'})`);
    L.push({ t: ex.join('  ·  ') });
  } else L.push({ t: 'Lokasi GPS belum tersedia', c: '#ff8a8a' });
  if (m.note) L.push({ t: m.note });
  if (m.by) L.push({ t: 'Petugas: ' + m.by });
  return L;
}
function drawCompass(c, cx, cy, r, h) {
  c.save(); c.translate(cx, cy);
  c.fillStyle = 'rgba(255,255,255,.1)'; c.strokeStyle = 'rgba(255,255,255,.85)'; c.lineWidth = r * 0.06;
  c.beginPath(); c.arc(0, 0, r, 0, Math.PI * 2); c.fill(); c.stroke();
  c.rotate(-(h || 0) * Math.PI / 180); // dial berputar: U menunjuk utara
  c.font = `700 ${r * 0.34}px system-ui,sans-serif`; c.textAlign = 'center'; c.textBaseline = 'middle';
  [['U', 0, '#ff5a5a'], ['T', 90, '#fff'], ['S', 180, '#fff'], ['B', 270, '#fff']].forEach(([s, a, col]) => {
    const rr = a * Math.PI / 180; c.fillStyle = col; c.fillText(s, Math.sin(rr) * r * 0.72, -Math.cos(rr) * r * 0.72);
  });
  c.beginPath(); c.moveTo(0, -r * 0.5); c.lineTo(r * 0.13, 0); c.lineTo(-r * 0.13, 0); c.closePath(); c.fillStyle = '#ff5a5a'; c.fill();
  c.beginPath(); c.moveTo(0, r * 0.5); c.lineTo(r * 0.13, 0); c.lineTo(-r * 0.13, 0); c.closePath(); c.fillStyle = '#fff'; c.fill();
  c.restore();
  // penanda arah kamera (selalu ke atas)
  c.save(); c.fillStyle = '#ffc83d'; c.beginPath(); c.moveTo(cx, cy - r * 1.12); c.lineTo(cx - r * 0.12, cy - r * 0.92); c.lineTo(cx + r * 0.12, cy - r * 0.92); c.closePath(); c.fill(); c.restore();
}
function drawWM(c, W, H, m) {
  const s = Math.min(W, H) / 1000, fs = 25 * s, lh = fs * 1.38, p = 18 * s;
  const L = wmLines(m), ph = L.length * lh + p * 2, y0 = H - ph;
  c.fillStyle = 'rgba(5,18,38,.62)'; c.fillRect(0, y0, W, ph);
  c.fillStyle = '#ffc83d'; c.fillRect(0, y0, W, Math.max(2, 4 * s));
  const box = ph - p * 2; let right = W - p;
  const hasLoc = m.lat != null;
  if (S.qr && hasLoc) { c.drawImage(qrCanvas(mapUrl(m.lat, m.lon)), right - box, y0 + p, box, box); right -= box + p; }
  if (S.cmp && m.hdg != null) { const r = Math.min(box / 2 - 6 * s, 110 * s); drawCompass(c, right - r, y0 + ph / 2 + r * 0.06, r, m.hdg); right -= r * 2 + p; }
  const maxW = right - p; c.textBaseline = 'top'; c.textAlign = 'left';
  c.shadowColor = 'rgba(0,0,0,.6)'; c.shadowBlur = 3 * s;
  L.forEach((l, i) => {
    let f = l.b ? fs * 1.12 : fs;
    c.font = `${l.b ? 700 : 500} ${f}px system-ui,-apple-system,Roboto,sans-serif`;
    const w = c.measureText(l.t).width;
    if (w > maxW) { f *= maxW / w; c.font = `${l.b ? 700 : 500} ${f}px system-ui,-apple-system,Roboto,sans-serif`; }
    c.fillStyle = l.c || '#fff'; c.fillText(l.t, p, y0 + p + i * lh + (lh - f) / 2 - fs * 0.1);
  });
  c.shadowBlur = 0;
}

/* ---------- Kamera ---------- */
const cv = $('#cv'), ctx = cv.getContext('2d');
const vid = document.createElement('video'); vid.playsInline = true; vid.muted = true; vid.setAttribute('playsinline', '');
let stream = null, facing = 'environment', camMode = 'photo', rec = null, recStart = 0, torch = false, gridOn = false;
async function startCam() {
  startGeo(); startOrientation();
  if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) { camMsg('Browser ini tidak mendukung kamera langsung. Gunakan kamera bawaan di bawah.'); return; }
  try {
    if (stream) stream.getTracks().forEach(t => t.stop());
    const w = Number(S.res);
    stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: facing }, width: { ideal: w }, height: { ideal: Math.round(w * 9 / 16) } }, audio: false });
    vid.srcObject = stream; await vid.play();
    $('#camMsg').style.display = 'none'; torch = false; $('#btnTorch').classList.remove('on');
  } catch (e) {
    camMsg(e.name === 'NotAllowedError' ? 'Izin kamera ditolak. Izinkan di pengaturan browser, atau gunakan kamera bawaan.' : 'Kamera tidak dapat dibuka: ' + e.message);
  }
}
function camMsg(t) { $('#camMsgTxt').textContent = t; $('#camMsg').style.display = 'flex'; }
let lastDims = '';
function loop() {
  requestAnimationFrame(loop);
  if (curView !== 'cam' || !stream || vid.readyState < 2) return;
  const W = vid.videoWidth, H = vid.videoHeight; if (!W) return;
  if (cv.width !== W || cv.height !== H) { cv.width = W; cv.height = H; }
  const dk = W + 'x' + H + innerWidth + 'x' + innerHeight; if (dk !== lastDims) { lastDims = dk; placeGrid(); }
  ctx.drawImage(vid, 0, 0, W, H);
  drawWM(ctx, W, H, snapshotMeta());
}
function placeGrid() {
  const r = cv.getBoundingClientRect(), st = $('#stage').getBoundingClientRect(), g = $('#gridov');
  Object.assign(g.style, { left: r.left - st.left + 'px', top: r.top - st.top + 'px', width: r.width + 'px', height: r.height + 'px', backgroundSize: `${r.width / 3}px ${r.height / 3}px`, display: gridOn ? 'block' : 'none' });
}
addEventListener('resize', () => { lastDims = ''; });

function exifGps(dataUrl, m, w, h) {
  if (!S.exif || typeof piexif === 'undefined') return dataUrl;
  try {
    const d = new Date(m.t), dt = `${d.getFullYear()}:${pad(d.getMonth() + 1)}:${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
    const z = { '0th': {}, Exif: {}, GPS: {} };
    z['0th'][piexif.ImageIFD.Software] = 'GeoKam TM-3';
    z['0th'][piexif.ImageIFD.ImageDescription] = [m.proj, m.note].filter(Boolean).join(' - ') || 'GeoKam';
    z['0th'][piexif.ImageIFD.DateTime] = dt;
    z.Exif[piexif.ExifIFD.DateTimeOriginal] = dt;
    z.Exif[piexif.ExifIFD.PixelXDimension] = w; z.Exif[piexif.ExifIFD.PixelYDimension] = h;
    if (m.lat != null) {
      const r = v => { v = Math.abs(v); const dd = Math.floor(v), mm = Math.floor((v - dd) * 60), ss = Math.round(((v - dd) * 60 - mm) * 60 * 10000); return [[dd, 1], [mm, 1], [ss, 10000]]; };
      const G = piexif.GPSIFD;
      z.GPS[G.GPSVersionID] = [2, 3, 0, 0];
      z.GPS[G.GPSLatitudeRef] = m.lat < 0 ? 'S' : 'N'; z.GPS[G.GPSLatitude] = r(m.lat);
      z.GPS[G.GPSLongitudeRef] = m.lon < 0 ? 'W' : 'E'; z.GPS[G.GPSLongitude] = r(m.lon);
      if (m.alt != null) { z.GPS[G.GPSAltitudeRef] = m.alt < 0 ? 1 : 0; z.GPS[G.GPSAltitude] = [Math.round(Math.abs(m.alt) * 100), 100]; }
      if (m.hdg != null) { z.GPS[G.GPSImgDirectionRef] = m.ref; z.GPS[G.GPSImgDirection] = [Math.round(m.hdg * 100), 100]; }
      z.GPS[G.GPSHPositioningError] = [Math.round(m.acc * 100), 100];
      z.GPS[G.GPSMapDatum] = 'WGS-84';
      const u = new Date(m.t);
      z.GPS[G.GPSDateStamp] = `${u.getUTCFullYear()}:${pad(u.getUTCMonth() + 1)}:${pad(u.getUTCDate())}`;
      z.GPS[G.GPSTimeStamp] = [[u.getUTCHours(), 1], [u.getUTCMinutes(), 1], [u.getUTCSeconds(), 1]];
    }
    return piexif.insert(piexif.dump(z), dataUrl);
  } catch (e) { console.warn('EXIF gagal', e); return dataUrl; }
}
const dataUrlToBlob = u => fetch(u).then(r => r.blob());
function thumbOf(src, w, h, max = 360) {
  const k = Math.min(1, max / Math.max(w, h)), t = document.createElement('canvas');
  t.width = Math.round(w * k); t.height = Math.round(h * k); t.getContext('2d').drawImage(src, 0, 0, t.width, t.height);
  return t.toDataURL('image/jpeg', 0.75);
}
async function savePhotoFromCanvas(c, m) {
  const url = exifGps(c.toDataURL('image/jpeg', 0.92), m, c.width, c.height);
  const blob = await dataUrlToBlob(url), d = new Date(m.t);
  const rec = { id: stamp(d) + '_' + Math.random().toString(36).slice(2, 6), type: 'photo', mime: 'image/jpeg', blob, thumb: thumbOf(c, c.width, c.height), w: c.width, h: c.height, meta: m };
  await dbPut(rec); await reloadMedia(); return rec;
}
async function takePhoto() {
  if (!stream || !cv.width) return toast('Kamera belum siap');
  const f = $('#flash'); f.style.opacity = .8; setTimeout(() => f.style.opacity = 0, 90);
  const m = snapshotMeta();
  const c = document.createElement('canvas'); c.width = cv.width; c.height = cv.height;
  const x = c.getContext('2d'); x.drawImage(vid, 0, 0, c.width, c.height); drawWM(x, c.width, c.height, m);
  await savePhotoFromCanvas(c, m);
  toast(m.lat != null ? 'Foto tersimpan' : 'Foto tersimpan (tanpa lokasi GPS)');
}
async function toggleRec() {
  if (rec) { rec.stop(); return; }
  if (!stream || !cv.width) return toast('Kamera belum siap');
  if (typeof MediaRecorder === 'undefined' || !cv.captureStream) return toast('Perekaman video tidak didukung browser ini');
  const out = cv.captureStream(30); let aud = null;
  if (S.aud) { try { aud = await navigator.mediaDevices.getUserMedia({ audio: true }); aud.getAudioTracks().forEach(t => out.addTrack(t)); } catch (e) { toast('Merekam tanpa suara'); } }
  const types = ['video/mp4;codecs=avc1,mp4a', 'video/mp4', 'video/webm;codecs=vp9,opus', 'video/webm;codecs=vp8,opus', 'video/webm'];
  const mime = types.find(t => MediaRecorder.isTypeSupported(t)) || '';
  const chunks = [], m = snapshotMeta(), thumb = thumbOf(cv, cv.width, cv.height), w = cv.width, h = cv.height;
  rec = new MediaRecorder(out, mime ? { mimeType: mime, videoBitsPerSecond: 8e6 } : undefined);
  rec.ondataavailable = e => e.data.size && chunks.push(e.data);
  rec.onstop = async () => {
    if (aud) aud.getTracks().forEach(t => t.stop());
    const type = (rec.mimeType || mime || 'video/webm').split(';')[0], blob = new Blob(chunks, { type });
    m.dur = (Date.now() - recStart) / 1000; m.end = pos ? { lat: pos.lat, lon: pos.lon } : null;
    await dbPut({ id: stamp(new Date(m.t)) + '_' + Math.random().toString(36).slice(2, 6), type: 'video', mime: type, blob, thumb, w, h, meta: m });
    rec = null; $('#shutter').classList.remove('rec'); $('#recTime').style.display = 'none';
    await reloadMedia(); toast('Video tersimpan');
  };
  rec.start(1000); recStart = Date.now();
  $('#shutter').classList.add('rec'); $('#recTime').style.display = 'block';
}
setInterval(() => { if (rec) { const s = Math.floor((Date.now() - recStart) / 1000); $('#recTime').textContent = `${pad(Math.floor(s / 60))}:${pad(s % 60)}`; } }, 500);

// Foto dari kamera bawaan (cadangan) → diberi watermark
async function loadImg(blob) {
  const u = URL.createObjectURL(blob);
  try { const im = new Image(); im.src = u; await im.decode(); return im; } finally { setTimeout(() => URL.revokeObjectURL(u), 1000); }
}
$('#nativeCap').addEventListener('change', async e => {
  const f = e.target.files[0]; e.target.value = ''; if (!f) return;
  startGeo();
  const im = await loadImg(f), max = 3840, k = Math.min(1, max / Math.max(im.naturalWidth, im.naturalHeight));
  const c = document.createElement('canvas'); c.width = Math.round(im.naturalWidth * k); c.height = Math.round(im.naturalHeight * k);
  const x = c.getContext('2d'); x.drawImage(im, 0, 0, c.width, c.height);
  const m = snapshotMeta(); drawWM(x, c.width, c.height, m); await savePhotoFromCanvas(c, m); toast('Foto tersimpan di galeri');
});

$('#btnStartCam').onclick = startCam;
$('#shutter').onclick = () => camMode === 'photo' ? takePhoto() : toggleRec();
$$('.modeseg button').forEach(b => b.onclick = () => {
  if (rec) return; camMode = b.dataset.mode; $$('.modeseg button').forEach(x => x.classList.toggle('on', x === b));
  $('#shutter').classList.toggle('vid', camMode === 'video'); $('#shutter').setAttribute('aria-label', camMode === 'photo' ? 'Ambil foto' : 'Rekam video');
});
$('#btnFlip').onclick = () => { if (rec) return; facing = facing === 'environment' ? 'user' : 'environment'; startCam(); };
$('#btnGrid').onclick = () => { gridOn = !gridOn; $('#btnGrid').classList.toggle('on', gridOn); placeGrid(); };
$('#btnTorch').onclick = async () => {
  const t = stream && stream.getVideoTracks()[0]; if (!t) return;
  const cap = t.getCapabilities ? t.getCapabilities() : {};
  if (!cap.torch) return toast('Senter tidak didukung kamera ini');
  torch = !torch; try { await t.applyConstraints({ advanced: [{ torch }] }); $('#btnTorch').classList.toggle('on', torch); } catch (e) { toast('Senter gagal'); }
};
$('#lastthumb').onclick = () => go('gal');
function updateLastThumb() { const r = media[0]; $('#lastthumb').style.backgroundImage = r ? `url(${r.thumb})` : 'none'; }

/* ---------- Galeri ---------- */
function renderGallery() {
  const g = $('#gal'); g.className = 'gal ' + (S.galMode === 'grid' ? '' : S.galMode);
  $$('#galMode button').forEach(b => b.classList.toggle('on', b.dataset.m === S.galMode));
  $('#galCount').textContent = media.length ? `${media.length} berkas · ${media.filter(r => r.type === 'photo').length} foto, ${media.filter(r => r.type === 'video').length} video` : '';
  if (!media.length) { g.innerHTML = '<div class="empty">Belum ada foto. Ambil foto dari tab Kamera.</div>'; return; }
  g.innerHTML = media.map(r => {
    const m = r.meta || {}, loc = m.lat != null ? (m.tm3 ? `TM-3 ${m.tm3.zone} · ${nf(m.tm3.X, 1)} / ${nf(m.tm3.Y, 1)}` : latlonStr(m.lat, m.lon)) : 'Tanpa lokasi';
    const vb = r.type === 'video' ? `<span class="vb">▶ ${m.dur ? Math.round(m.dur) + ' dtk' : 'Video'}</span>` : '';
    return S.galMode === 'list'
      ? `<button class="gi" data-id="${esc(r.id)}"><span class="th" style="background-image:url(${r.thumb})"></span><span class="meta"><b>${esc(m.proj || (r.type === 'video' ? 'Video' : 'Foto'))}</b>${esc(m.tl || '')}<br>${esc(loc)}</span>${vb}</button>`
      : `<button class="gi" data-id="${esc(r.id)}" style="background-image:url(${r.thumb})" aria-label="Buka">${vb}</button>`;
  }).join('');
}
$('#galMode').onclick = e => { const b = e.target.closest('button'); if (!b) return; S.galMode = b.dataset.m; saveS(); renderGallery(); };
$('#gal').onclick = e => { const b = e.target.closest('.gi'); if (b) openViewer(b.dataset.id); };

let vwRec = null, vwUrl = null;
async function openViewer(id) {
  const r = await dbGet(id); if (!r) return; vwRec = r;
  if (vwUrl) URL.revokeObjectURL(vwUrl); vwUrl = URL.createObjectURL(r.blob);
  const w = $('#vwWrap'); w.classList.remove('zoomed');
  w.innerHTML = r.type === 'video' ? `<video src="${vwUrl}" controls playsinline></video>` : `<img src="${vwUrl}" alt="">`;
  const m = r.meta || {}; $('#vwTitle').textContent = m.tl || r.id;
  $('#vwInfo').innerHTML = infoKV(m, r);
  const ma = $('#vwMap'); if (m.lat != null) { ma.href = mapUrl(m.lat, m.lon); ma.style.display = ''; } else ma.style.display = 'none';
  $('#viewer').classList.add('on');
}
function infoKV(m, r) {
  const rows = [];
  if (m.proj) rows.push(['Kegiatan', m.proj]);
  rows.push(['Waktu', m.tl || '-']);
  if (m.lat != null) {
    rows.push(['Lintang, bujur', `${m.lat.toFixed(7)}, ${m.lon.toFixed(7)}`], ['DMS', `${Geo.dms(m.lat, true)} ${Geo.dms(m.lon, false)}`],
      [`TM-3° ${m.tm3.zone}`, `X ${nf(m.tm3.X, 3)} · Y ${nf(m.tm3.Y, 3)}`], [`UTM ${m.utm.zone}${m.utm.hemi}`, `E ${nf(m.utm.E, 3)} · N ${nf(m.utm.N, 3)}`],
    );
    if (m.acc != null) rows.push(['Akurasi GPS', `±${nf(m.acc, 1)} m`]);
    if (m.alt != null) rows.push(['Elevasi', `${nf(m.alt, 1)} m`]);
  } else rows.push(['Lokasi', 'Tidak tersedia']);
  if (m.hdg != null) rows.push(['Arah', `${nf(m.hdg, 1)}° ${Geo.cardinal(m.hdg)} (${m.ref === 'T' ? 'utara sejati' : 'utara magnetis'})`]);
  if (m.note) rows.push(['Catatan', m.note]);
  if (r) rows.push(['Ukuran', `${r.w}×${r.h} · ${nf(r.blob.size / 1048576, 1)} MB`]);
  return `<dl class="kv">${rows.map(([k, v]) => `<dt>${esc(k)}</dt><dd class="num">${esc(v)}</dd>`).join('')}</dl>`;
}
const fileName = r => `GeoKam_${r.id.slice(0, 15)}.${r.type === 'video' ? (r.mime.includes('mp4') ? 'mp4' : 'webm') : 'jpg'}`;
function download(blob, name) {
  const u = URL.createObjectURL(blob), a = document.createElement('a'); a.href = u; a.download = name;
  document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(u), 4000);
}
async function share(blob, name, text) {
  const f = new File([blob], name, { type: blob.type });
  if (navigator.canShare && navigator.canShare({ files: [f] })) { try { await navigator.share({ files: [f], text }); } catch (e) {} }
  else { download(blob, name); toast('Berbagi tidak didukung, berkas diunduh'); }
}
$('#vwClose').onclick = () => { $('#viewer').classList.remove('on'); $('#vwWrap').innerHTML = ''; };
$('#vwZoom').onclick = () => { const w = $('#vwWrap'), im = w.querySelector('img'); if (!im) return; const z = w.classList.toggle('zoomed'); im.style.width = z ? (im.naturalWidth > innerWidth * 2 ? innerWidth * 2.5 + 'px' : im.naturalWidth + 'px') : ''; };
$('#vwWrap').addEventListener('dblclick', () => $('#vwZoom').click());
$('#vwSave').onclick = () => vwRec && download(vwRec.blob, fileName(vwRec));
$('#vwShare').onclick = () => { if (!vwRec) return; const m = vwRec.meta || {}; share(vwRec.blob, fileName(vwRec), m.lat != null ? `${m.proj || 'Lokasi'}: ${mapUrl(m.lat, m.lon)}` : ''); };
let delArm = 0;
$('#vwDel').onclick = async () => {
  if (Date.now() - delArm > 3000) { delArm = Date.now(); toast('Ketuk Hapus sekali lagi untuk konfirmasi'); return; }
  delArm = 0; await dbDel(vwRec.id); docSel = docSel.filter(k => k !== 'g:' + vwRec.id);
  $('#vwClose').click(); await reloadMedia(); renderGallery(); toast('Dihapus');
};

/* ---------- Dokumen PDF ---------- */
let docSel = [], devFiles = {}, devN = 0, caps = {}, dMode = 'cap', dPer = 4;
function itemOf(k) {
  if (k.startsWith('g:')) { const r = media.find(x => x.id === k.slice(2)); return r && { thumb: r.thumb, blob: r.blob, meta: r.meta || {} }; }
  return devFiles[k];
}
function defCap(m) {
  const a = [];
  if (m.tl) a.push(m.tl);
  if (m.lat != null) { a.push(`${m.lat.toFixed(6)}, ${m.lon.toFixed(6)}`); if (m.tm3) a.push(`TM-3° ${m.tm3.zone}: X ${nf(m.tm3.X, 2)}  Y ${nf(m.tm3.Y, 2)}`); }
  if (m.note) a.push(m.note);
  return a.join('\n');
}
function renderPick() {
  const photos = media.filter(r => r.type === 'photo').map(r => ({ k: 'g:' + r.id, thumb: r.thumb }));
  const dev = Object.entries(devFiles).map(([k, v]) => ({ k, thumb: v.thumb }));
  const all = [...dev, ...photos];
  $('#dPick').innerHTML = all.length ? all.map(o => { const i = docSel.indexOf(o.k); return `<button data-k="${esc(o.k)}" class="${i >= 0 ? 'sel' : ''}" style="background-image:url(${o.thumb})"><span>${i + 1}</span></button>`; }).join('')
    : '<p class="muted" style="grid-column:1/-1">Belum ada foto di galeri. Tambahkan dari perangkat.</p>';
  $('#dSelCount').textContent = docSel.length ? `· ${docSel.length} dipilih` : '';
  renderCaps();
}
function renderCaps() {
  const box = $('#dCaps');
  if (dMode !== 'cap' || !docSel.length) { box.innerHTML = ''; return; }
  box.innerHTML = '<h2>Keterangan foto</h2>' + docSel.map((k, i) => {
    const it = itemOf(k); if (!it) return ''; if (caps[k] == null) caps[k] = defCap(it.meta);
    return `<div class="caprow"><span class="th" style="background-image:url(${it.thumb})"></span><div><label class="f" style="margin-top:0" for="cap${i}">Foto ${i + 1}</label><textarea id="cap${i}" data-k="${esc(k)}">${esc(caps[k])}</textarea></div></div>`;
  }).join('');
}
$('#dCaps').addEventListener('input', e => { if (e.target.dataset.k) caps[e.target.dataset.k] = e.target.value; });
$('#dPick').onclick = e => {
  const b = e.target.closest('button[data-k]'); if (!b) return; const k = b.dataset.k, i = docSel.indexOf(k);
  i >= 0 ? docSel.splice(i, 1) : docSel.push(k); renderPick();
};
$('#dAll').onclick = () => { const ks = [...Object.keys(devFiles), ...media.filter(r => r.type === 'photo').map(r => 'g:' + r.id)]; ks.forEach(k => docSel.includes(k) || docSel.push(k)); renderPick(); };
$('#dNone').onclick = () => { docSel = []; renderPick(); $('#dPreview').innerHTML = ''; };
$('#dFiles').addEventListener('change', async e => {
  for (const f of e.target.files) {
    const im = await loadImg(f), meta = { tl: '' };
    try {
      const x = await exifr.parse(f, { gps: true, exif: true, tiff: true });
      if (x) {
        if (x.latitude != null) { Object.assign(meta, { lat: x.latitude, lon: x.longitude }, coordSet(x.latitude, x.longitude)); }
        const dt = x.DateTimeOriginal || x.CreateDate; if (dt instanceof Date) meta.tl = fmtTime(dt);
      }
    } catch (err) {}
    const k = 'f:' + (++devN); devFiles[k] = { blob: f, thumb: thumbOf(im, im.naturalWidth, im.naturalHeight), meta }; docSel.push(k);
  }
  e.target.value = ''; renderPick();
});
$('#dType').onchange = () => { $('#dTypeOther').style.display = $('#dType').value === '__other' ? 'block' : 'none'; };
const segPick = (sel, fn) => $(sel).onclick = e => { const b = e.target.closest('button'); if (!b) return; $$(sel + ' button').forEach(x => x.classList.toggle('on', x === b)); fn(b.dataset.v); };
segPick('#dMode', v => { dMode = v; renderCaps(); });
segPick('#dPer', v => { dPer = Number(v); });
$('#dDate').value = localDate(new Date());
function docInfo() {
  const type = $('#dType').value === '__other' ? ($('#dTypeOther').value.trim() || 'Lainnya') : $('#dType').value;
  const dv = $('#dDate').value; let dateTxt = '';
  if (dv) { const [y, mo, d] = dv.split('-').map(Number); dateTxt = `${d} ${BLN[mo - 1]} ${y}`; }
  return { title: $('#dTitle').value.trim() || type, type, loc: $('#dLoc').value.trim(), date: dateTxt, by: $('#dBy').value.trim() };
}
const chunk = (a, n) => a.reduce((o, x, i) => (i % n ? o[o.length - 1].push(x) : o.push([x]), o), []);
const gridOf = n => n === 1 ? [1, 1] : n === 2 ? [1, 2] : [2, 2];
function preview() {
  if (!docSel.length) return toast('Pilih foto terlebih dahulu');
  const I = docInfo(), pages = chunk(docSel, dPer), [c, r] = gridOf(dPer);
  $('#dPreview').innerHTML = `<h2>Pratinjau · ${pages.length} halaman A4</h2><div class="pages">` + pages.map((pg, pi) => `
    <div class="page"><div class="hd"><b>${esc(I.title)}</b>${esc([I.type, I.loc, I.date].filter(Boolean).join(' · '))}${I.by ? '<br>Petugas: ' + esc(I.by) : ''}</div>
    <div class="cells" style="grid-template-columns:repeat(${c},1fr);grid-template-rows:repeat(${r},minmax(0,1fr))">${pg.map(k => { const it = itemOf(k); const n = docSel.indexOf(k) + 1;
      return `<div class="cell"><div class="im" style="background-image:url(${it.thumb})"></div>${dMode === 'cap' ? `<p><b>Foto ${n}.</b> ${esc(caps[k] || '')}</p>` : ''}</div>`; }).join('')}</div>
    <div class="ft">Halaman ${pi + 1} dari ${pages.length}</div></div>`).join('') + '</div>';
  $('#dPreview').scrollIntoView({ behavior: 'smooth' });
}
async function imgData(blob) {
  const im = await loadImg(blob), k = Math.min(1, 1600 / Math.max(im.naturalWidth, im.naturalHeight));
  const c = document.createElement('canvas'); c.width = Math.round(im.naturalWidth * k); c.height = Math.round(im.naturalHeight * k);
  c.getContext('2d').drawImage(im, 0, 0, c.width, c.height); return { url: c.toDataURL('image/jpeg', 0.85), w: c.width, h: c.height };
}
async function buildPdf() {
  if (!docSel.length) return toast('Pilih foto terlebih dahulu');
  const btn = $('#dSave'); btn.disabled = true; btn.textContent = 'Menyusun PDF…';
  try {
    const { jsPDF } = window.jspdf, doc = new jsPDF({ unit: 'mm', format: 'a4' });
    const I = docInfo(), PW = 210, PH = 297, M = 14, pages = chunk(docSel, dPer), [cols, rows] = gridOf(dPer);
    const capH = dMode === 'cap' ? (dPer === 1 ? 34 : dPer === 2 ? 24 : 20) : 0, gap = 6;
    for (let pi = 0; pi < pages.length; pi++) {
      if (pi) doc.addPage();
      doc.setDrawColor(11, 47, 91); doc.setFillColor(11, 47, 91); doc.rect(0, 0, PW, 4, 'F');
      doc.setFont('helvetica', 'bold'); doc.setFontSize(14); doc.setTextColor(11, 47, 91);
      doc.text(doc.splitTextToSize(I.title, PW - 2 * M)[0], M, M + 4);
      doc.setFont('helvetica', 'normal'); doc.setFontSize(9); doc.setTextColor(60);
      const sub = [`Jenis kegiatan: ${I.type}`, I.loc && `Lokasi: ${I.loc}`, I.date && `Tanggal: ${I.date}`].filter(Boolean).join('   |   ');
      doc.text(doc.splitTextToSize(sub, PW - 2 * M)[0], M, M + 10);
      if (I.by) doc.text(`Petugas: ${I.by}`, M, M + 15);
      const top = M + 19; doc.setLineWidth(0.4); doc.line(M, top, PW - M, top);
      const areaT = top + 5, areaB = PH - M - 6, cw = (PW - 2 * M - gap * (cols - 1)) / cols, ch = (areaB - areaT - gap * (rows - 1)) / rows;
      for (let i = 0; i < pages[pi].length; i++) {
        const k = pages[pi][i], it = itemOf(k), cx = M + (i % cols) * (cw + gap), cy = areaT + Math.floor(i / cols) * (ch + gap);
        const ih = ch - capH, d = await imgData(it.blob), s = Math.min(cw / d.w, ih / d.h), w = d.w * s, h = d.h * s;
        doc.setFillColor(242, 244, 248); doc.rect(cx, cy, cw, ih, 'F');
        doc.addImage(d.url, 'JPEG', cx + (cw - w) / 2, cy + (ih - h) / 2, w, h);
        doc.setDrawColor(200); doc.setLineWidth(0.2); doc.rect(cx, cy, cw, ih);
        if (capH) {
          doc.setFontSize(dPer === 4 ? 7.5 : 8.5); doc.setTextColor(30);
          const n = docSel.indexOf(k) + 1, lines = doc.splitTextToSize(`Foto ${n}. ${caps[k] || ''}`, cw);
          const lhmm = (dPer === 4 ? 7.5 : 8.5) * 0.3528 * 1.25, maxL = Math.floor((capH - 2) / lhmm);
          doc.text(lines.slice(0, maxL), cx, cy + ih + 4);
        }
      }
      doc.setFontSize(8); doc.setTextColor(120);
      doc.text('Dibuat dengan GeoKam TM-3', M, PH - M + 2);
      doc.text(`Halaman ${pi + 1} dari ${pages.length}`, PW - M, PH - M + 2, { align: 'right' });
    }
    const blob = doc.output('blob'), name = `Dokumen_${I.type.replace(/[^\w]+/g, '_')}_${stamp(new Date())}.pdf`;
    download(blob, name); toast('PDF tersimpan: ' + name, 3500);
  } catch (e) { console.error(e); toast('Gagal membuat PDF: ' + e.message, 4000); }
  btn.disabled = false; btn.textContent = 'Simpan PDF';
}
$('#dPrev').onclick = preview;
$('#dSave').onclick = buildPdf;

/* ---------- Lacak foto ---------- */
let trk = null;
$('#tFile').addEventListener('change', async e => {
  const f = e.target.files[0]; e.target.value = ''; if (!f) return;
  startGeo(); startOrientation();
  const im = $('#tImg'); if (im.src) URL.revokeObjectURL(im.src); im.src = URL.createObjectURL(f); im.style.display = 'block';
  let x = null; try { x = await exifr.parse(f, { gps: true, exif: true, tiff: true }); } catch (err) {}
  if (!x || x.latitude == null) { trk = null; $('#tOut').innerHTML = `<div class="warn" style="margin-top:12px">Foto ini tidak memiliki data GPS. Pastikan foto diambil dengan lokasi aktif dan dikirim sebagai berkas asli (bukan lewat aplikasi chat yang menghapus metadata).</div>`; return; }
  const m = { lat: x.latitude, lon: x.longitude, acc: x.GPSHPositioningError ?? null, alt: x.GPSAltitude != null ? (x.GPSAltitudeRef === 1 ? -x.GPSAltitude : x.GPSAltitude) : null, ...coordSet(x.latitude, x.longitude) };
  const dt = x.DateTimeOriginal || x.CreateDate; if (dt instanceof Date) m.tl = fmtTime(dt);
  if (x.GPSImgDirection != null) { m.hdg = x.GPSImgDirection; m.ref = x.GPSImgDirectionRef || 'T'; }
  trk = m;
  const dev = [x.Make, x.Model].filter(Boolean).join(' ');
  $('#tOut').innerHTML = `<div class="card" style="margin-top:12px">${infoKV(m)}${dev ? `<p class="muted" style="margin:8px 0 0">Perangkat: ${esc(dev)}</p>` : ''}
    <div class="row" style="margin-top:12px"><a class="btn pri" style="text-decoration:none" href="${mapUrl(m.lat, m.lon)}" target="_blank" rel="noopener">Buka di Google Maps</a><button class="btn" id="tCopy">Salin koordinat</button></div></div>
    <h2>Panduan menuju lokasi</h2><div class="card" id="tNav"></div>
    <div class="warn">Data lokasi dari foto luar belum tentu terverifikasi: bisa berasal dari GPS yang kurang akurat atau telah diubah. Gunakan sebagai petunjuk, bukan bukti.</div>`;
  $('#tCopy').onclick = () => copy(`${m.lat.toFixed(7)}, ${m.lon.toFixed(7)}`);
  renderTrackNav();
});
function renderTrackNav() {
  const b = $('#tNav'); if (!b || !trk) return;
  if (!pos) { b.innerHTML = `<p class="muted">${esc(geoErr || 'Menunggu posisi GPS Anda…')}</p>`; return; }
  const { d, b: br } = Geo.distBearing(pos.lat, pos.lon, trk.lat, trk.lon), h = heading();
  const rot = h == null ? br : br - h;
  b.innerHTML = `<div id="arrowBox"><svg viewBox="0 0 100 100" style="transform:rotate(${rot}deg)"><circle cx="50" cy="50" r="46" fill="none" stroke="#1f4a80" stroke-width="3"/><path d="M50 10 66 60 50 50 34 60z" fill="#ffc83d"/></svg></div>
    <div class="big num">${d < 1000 ? nf(d, 0) + ' m' : nf(d / 1000, 2) + ' km'}</div>
    <p class="muted" style="text-align:center;margin:4px 0 0">Azimut ${nf(br, 0)}° ${Geo.cardinal(br)} · akurasi Anda ±${nf(pos.acc, 0)} m<br>${h == null ? 'Kompas tidak aktif: panah menunjuk azimut dari utara (atas).' : 'Panah menunjuk arah lokasi relatif terhadap hadapan Anda.'}</p>`;
}
setInterval(() => { if (curView === 'trk' && trk) renderTrackNav(); }, 400);

/* ---------- Koordinat ---------- */
async function copy(t) { try { await navigator.clipboard.writeText(t); toast('Disalin'); } catch (e) { toast(t, 4000); } }
function coordTable(lat, lon, alt) {
  const t = Geo.toTM3(lat, lon), u = Geo.toUTM(lat, lon);
  const rows = [['Lintang', lat.toFixed(7)], ['Bujur', lon.toFixed(7)], ['DMS', `${Geo.dms(lat, true)} ${Geo.dms(lon, false)}`],
    ['Zona TM-3°', `${t.zone} (MS ${nf(t.cm, 1)}°)`], ['TM-3° X', nf(t.X, 3) + ' m'], ['TM-3° Y', nf(t.Y, 3) + ' m'],
    ['Konvergensi grid', nf(t.conv, 4) + '°'], ['Faktor skala TM-3°', t.k.toFixed(8)],
    ['Zona UTM', u.zone + u.hemi], ['UTM Easting', nf(u.E, 3) + ' m'], ['UTM Northing', nf(u.N, 3) + ' m']];
  if (alt != null) rows.push(['Elevasi', nf(alt, 1) + ' m (elipsoid)']);
  return `<dl class="kv">${rows.map(([k, v]) => `<dt>${esc(k)}</dt><dd class="num">${esc(v)}</dd>`).join('')}</dl>`;
}
function renderLive() {
  const c = $('#liveCard');
  if (!pos) { c.innerHTML = `<p class="muted">${esc(geoErr || 'Menunggu posisi GPS…')}</p><button class="btn pri" id="liveStart">Aktifkan lokasi</button>`; $('#liveStart').onclick = () => { startGeo(); startOrientation(); }; return; }
  const h = heading();
  c.innerHTML = `<div class="row" style="justify-content:space-between;margin-bottom:8px"><b>Posisi saat ini</b><span class="muted">±${nf(pos.acc, 1)} m${h != null ? ` · ${nf(h, 0)}° ${Geo.cardinal(h)}` : ''}</span></div>${coordTable(pos.lat, pos.lon, pos.alt)}
    <div class="row" style="margin-top:12px"><button class="btn sm" id="lcCopy">Salin</button><a class="btn sm" style="text-decoration:none;display:inline-flex;align-items:center" href="${mapUrl(pos.lat, pos.lon)}" target="_blank" rel="noopener">Buka peta</a></div>`;
  $('#lcCopy').onclick = () => { const t = Geo.toTM3(pos.lat, pos.lon); copy(`${pos.lat.toFixed(7)}, ${pos.lon.toFixed(7)}\nTM-3° ${t.zone}: X ${t.X.toFixed(3)} Y ${t.Y.toFixed(3)}`); };
}
let cSys = 'wgs';
function renderCIn() {
  const zones = Geo.TM3_ZONES.map(z => `<option ${z === '48.2' ? 'selected' : ''}>${z}</option>`).join('');
  $('#cIn').innerHTML = cSys === 'wgs'
    ? `<div class="row"><div class="grow"><label class="f" for="iLat">Lintang (desimal, selatan negatif)</label><input type="number" step="any" id="iLat" inputmode="decimal" placeholder="-6.175392"></div><div class="grow"><label class="f" for="iLon">Bujur</label><input type="number" step="any" id="iLon" inputmode="decimal" placeholder="106.827153"></div></div>`
    : cSys === 'utm'
    ? `<div class="row"><div class="grow"><label class="f" for="iZ">Zona</label><input type="number" id="iZ" min="1" max="60" value="48"></div><div class="grow"><label class="f" for="iH">Belahan</label><select id="iH"><option value="S">Selatan (S)</option><option value="N">Utara (N)</option></select></div></div>
       <div class="row"><div class="grow"><label class="f" for="iE">Easting (m)</label><input type="number" step="any" id="iE"></div><div class="grow"><label class="f" for="iN">Northing (m)</label><input type="number" step="any" id="iN"></div></div>`
    : `<label class="f" for="iZ">Zona TM-3°</label><select id="iZ">${zones}</select>
       <div class="row"><div class="grow"><label class="f" for="iX">X (m)</label><input type="number" step="any" id="iX"></div><div class="grow"><label class="f" for="iY">Y (m)</label><input type="number" step="any" id="iY"></div></div>`;
}
segPick('#cSys', v => { cSys = v; renderCIn(); $('#cOut').innerHTML = ''; });
$('#cGo').onclick = () => {
  const v = id => parseFloat(String($(id).value).replace(',', '.'));
  let lat, lon;
  if (cSys === 'wgs') { lat = v('#iLat'); lon = v('#iLon'); }
  else if (cSys === 'utm') { const r = Geo.fromUTM(Number($('#iZ').value), $('#iH').value, v('#iE'), v('#iN')); lat = r.lat; lon = r.lon; }
  else { const r = Geo.fromTM3($('#iZ').value, v('#iX'), v('#iY')); lat = r.lat; lon = r.lon; }
  if (!isFinite(lat) || !isFinite(lon) || Math.abs(lat) > 90 || Math.abs(lon) > 180) { $('#cOut').innerHTML = '<p class="warn">Masukan tidak valid. Periksa angka dan zona.</p>'; return; }
  $('#cOut').innerHTML = coordTable(lat, lon) + `<div class="row" style="margin-top:10px"><a class="btn sm" style="text-decoration:none;display:inline-flex;align-items:center" href="${mapUrl(lat, lon)}" target="_blank" rel="noopener">Buka peta</a></div>`;
};
$('#cHere').onclick = () => {
  if (!pos) { startGeo(); return toast('Posisi belum tersedia'); }
  $$('#cSys button').forEach(b => b.classList.toggle('on', b.dataset.v === 'wgs')); cSys = 'wgs'; renderCIn();
  $('#iLat').value = pos.lat.toFixed(7); $('#iLon').value = pos.lon.toFixed(7); $('#cGo').click();
};

/* ---------- Pengaturan UI ---------- */
function openSettings() {
  $('#sProj').value = S.proj; $('#sNote').value = S.note; $('#sBy').value = S.by; $('#sDecl').value = S.decl; $('#sRes').value = String(S.res);
  ['tm3', 'utm', 'qr', 'cmp', 'exif', 'aud'].forEach(k => $('#s' + k[0].toUpperCase() + k.slice(1)).checked = !!S[k]);
  $$('#sNorth button').forEach(b => b.classList.toggle('on', b.dataset.v === S.north));
  $$('#sFmt button').forEach(b => b.classList.toggle('on', b.dataset.v === S.fmt));
  $('#settings').classList.add('on');
}
$('#btnSet').onclick = openSettings;
$('#setClose').onclick = () => {
  const oldRes = S.res;
  Object.assign(S, { proj: $('#sProj').value.trim(), note: $('#sNote').value.trim(), by: $('#sBy').value.trim(), decl: parseFloat($('#sDecl').value) || 0, res: Number($('#sRes').value) });
  ['tm3', 'utm', 'qr', 'cmp', 'exif', 'aud'].forEach(k => S[k] = $('#s' + k[0].toUpperCase() + k.slice(1)).checked);
  saveS(); $('#settings').classList.remove('on');
  if (!$('#dBy').value) $('#dBy').value = S.by;
  if (oldRes !== S.res && stream && !rec) startCam();
};
segPick('#sNorth', v => S.north = v);
segPick('#sFmt', v => S.fmt = v);

/* ---------- Navigasi ---------- */
let curView = 'cam';
function go(v) {
  curView = v; $$('.view').forEach(s => s.classList.toggle('on', s.id === 'v-' + v));
  $$('#nav button').forEach(b => b.classList.toggle('on', b.dataset.v === v));
  if (v === 'gal') renderGallery();
  if (v === 'doc') renderPick();
  if (v === 'crd') renderLive();
  if (v === 'cam' && !stream) camMsg('Kamera belum aktif.');
}
$('#nav').onclick = e => { const b = e.target.closest('button'); if (b) go(b.dataset.v); };

/* ---------- Mulai ---------- */
(async () => {
  await openDB(); await reloadMedia(); renderCIn();
  $('#dBy').value = S.by;
  camMsg('Izinkan akses kamera dan lokasi untuk mulai memotret dengan watermark koordinat.');
  // Jika izin sudah pernah diberikan, langsung jalan
  try {
    const p = navigator.permissions && await navigator.permissions.query({ name: 'camera' });
    if (p && p.state === 'granted') startCam();
    const g = navigator.permissions && await navigator.permissions.query({ name: 'geolocation' });
    if (g && g.state === 'granted') startGeo();
  } catch (e) {}
  requestAnimationFrame(loop);
  if ('serviceWorker' in navigator && location.protocol !== 'file:') navigator.serviceWorker.register('sw.js').catch(() => {});
})();
})();
