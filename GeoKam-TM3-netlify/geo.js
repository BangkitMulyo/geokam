/* GeoKam — konversi koordinat WGS84 / UTM / TM-3° (BPN) */
(function (root) {
  const a = 6378137, f = 1 / 298.257223563;
  const e2 = f * (2 - f), ep2 = e2 / (1 - e2), e4 = e2 * e2, e6 = e4 * e2;
  const D2R = Math.PI / 180, R2D = 180 / Math.PI;

  function merid(p) {
    return a * ((1 - e2 / 4 - 3 * e4 / 64 - 5 * e6 / 256) * p
      - (3 * e2 / 8 + 3 * e4 / 32 + 45 * e6 / 1024) * Math.sin(2 * p)
      + (15 * e4 / 256 + 45 * e6 / 1024) * Math.sin(4 * p)
      - (35 * e6 / 3072) * Math.sin(6 * p));
  }

  // Transverse Mercator maju (Snyder). Hasil: x,y tanpa false easting/northing
  function tmFwd(lat, lon, lon0, k0) {
    const p = lat * D2R, sp = Math.sin(p), cp = Math.cos(p), tp = Math.tan(p);
    const N = a / Math.sqrt(1 - e2 * sp * sp), T = tp * tp, C = ep2 * cp * cp;
    const A = (lon - lon0) * D2R * cp, M = merid(p);
    const x = k0 * N * (A + (1 - T + C) * A ** 3 / 6 + (5 - 18 * T + T * T + 72 * C - 58 * ep2) * A ** 5 / 120);
    const y = k0 * (M + N * tp * (A * A / 2 + (5 - T + 9 * C + 4 * C * C) * A ** 4 / 24
      + (61 - 58 * T + T * T + 600 * C - 330 * ep2) * A ** 6 / 720));
    // konvergensi grid & faktor skala titik
    const conv = Math.atan(Math.tan((lon - lon0) * D2R) * sp) * R2D;
    const k = k0 * (1 + (1 + C) * A * A / 2 + (5 - 4 * T + 42 * C + 13 * C * C - 28 * ep2) * A ** 4 / 24);
    return { x, y, conv, k };
  }

  function tmInv(x, y, lon0, k0) {
    const M = y / k0, mu = M / (a * (1 - e2 / 4 - 3 * e4 / 64 - 5 * e6 / 256));
    const e1 = (1 - Math.sqrt(1 - e2)) / (1 + Math.sqrt(1 - e2));
    const p1 = mu + (3 * e1 / 2 - 27 * e1 ** 3 / 32) * Math.sin(2 * mu)
      + (21 * e1 ** 2 / 16 - 55 * e1 ** 4 / 32) * Math.sin(4 * mu)
      + (151 * e1 ** 3 / 96) * Math.sin(6 * mu) + (1097 * e1 ** 4 / 512) * Math.sin(8 * mu);
    const s1 = Math.sin(p1), c1 = Math.cos(p1), t1 = Math.tan(p1);
    const C1 = ep2 * c1 * c1, T1 = t1 * t1, N1 = a / Math.sqrt(1 - e2 * s1 * s1);
    const R1 = a * (1 - e2) / Math.pow(1 - e2 * s1 * s1, 1.5), D = x / (N1 * k0);
    const lat = p1 - (N1 * t1 / R1) * (D * D / 2 - (5 + 3 * T1 + 10 * C1 - 4 * C1 * C1 - 9 * ep2) * D ** 4 / 24
      + (61 + 90 * T1 + 298 * C1 + 45 * T1 * T1 - 252 * ep2 - 3 * C1 * C1) * D ** 6 / 720);
    const lon = lon0 * D2R + (D - (1 + 2 * T1 + C1) * D ** 3 / 6
      + (5 - 2 * C1 + 28 * T1 - 3 * C1 * C1 + 8 * ep2 + 24 * T1 * T1) * D ** 5 / 120) / c1;
    return { lat: lat * R2D, lon: lon * R2D };
  }

  const utmZoneOf = lon => Math.min(60, Math.max(1, Math.floor((lon + 180) / 6) + 1));
  const utmCM = z => -183 + 6 * z;

  function toUTM(lat, lon, zone) {
    zone = zone || utmZoneOf(lon);
    const r = tmFwd(lat, lon, utmCM(zone), 0.9996);
    const south = lat < 0;
    return { zone, hemi: south ? 'S' : 'N', E: r.x + 500000, N: r.y + (south ? 10000000 : 0), conv: r.conv, k: r.k };
  }
  function fromUTM(zone, hemi, E, N) {
    return tmInv(E - 500000, N - (hemi === 'S' ? 10000000 : 0), utmCM(zone), 0.9996);
  }

  // TM-3°: zona 3° (BPN), k0 = 0.9999, FE 200.000 m, FN 1.500.000 m
  function tm3ZoneOf(lon) {
    const z = utmZoneOf(lon), cm = utmCM(z);
    return lon < cm ? z + '.1' : z + '.2';
  }
  function tm3CM(zs) {
    const [z, s] = String(zs).split('.').map(Number);
    return utmCM(z) + (s === 1 ? -1.5 : 1.5);
  }
  function toTM3(lat, lon, zs) {
    zs = zs || tm3ZoneOf(lon);
    const r = tmFwd(lat, lon, tm3CM(zs), 0.9999);
    return { zone: zs, X: r.x + 200000, Y: r.y + 1500000, conv: r.conv, k: r.k, cm: tm3CM(zs) };
  }
  function fromTM3(zs, X, Y) { return tmInv(X - 200000, Y - 1500000, tm3CM(zs), 0.9999); }

  const TM3_ZONES = [];
  for (let z = 46; z <= 54; z++) for (const s of [1, 2]) if (!(z === 46 && s === 1)) TM3_ZONES.push(z + '.' + s);

  function dms(v, isLat) {
    const h = isLat ? (v < 0 ? 'S' : 'U') : (v < 0 ? 'B' : 'T'); // U/S/T/B
    v = Math.abs(v);
    let d = Math.floor(v), m = Math.floor((v - d) * 60), s = ((v - d) * 60 - m) * 60;
    if (s >= 59.995) { s = 0; m++; } if (m >= 60) { m = 0; d++; }
    return `${d}°${String(m).padStart(2, '0')}'${s.toFixed(2).padStart(5, '0')}"${h}`;
  }

  function distBearing(lat1, lon1, lat2, lon2) {
    const R = 6371008.8, p1 = lat1 * D2R, p2 = lat2 * D2R, dp = (lat2 - lat1) * D2R, dl = (lon2 - lon1) * D2R;
    const h = Math.sin(dp / 2) ** 2 + Math.cos(p1) * Math.cos(p2) * Math.sin(dl / 2) ** 2;
    const d = 2 * R * Math.asin(Math.min(1, Math.sqrt(h)));
    const b = (Math.atan2(Math.sin(dl) * Math.cos(p2), Math.cos(p1) * Math.sin(p2) - Math.sin(p1) * Math.cos(p2) * Math.cos(dl)) * R2D + 360) % 360;
    return { d, b };
  }

  const cardinal = h => ['U', 'TL', 'T', 'TG', 'S', 'BD', 'B', 'BL'][Math.round(((h % 360) + 360) % 360 / 45) % 8];

  root.Geo = { toUTM, fromUTM, toTM3, fromTM3, tm3ZoneOf, tm3CM, utmZoneOf, TM3_ZONES, dms, distBearing, cardinal };
})(typeof window !== 'undefined' ? window : globalThis);
