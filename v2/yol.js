// City's Residences v2 · yol bulma: plan düzleminde ızgara, A*, yumuşatma. Saf modül: three.js ve sayfa gerekmez (tools/test/yol_test.mjs node'da koşar).
//
//   const z = zeminKur({ sinir: [x0, y0, x1, y1], engeller: [{ k: [x0, y0, x1, y1] } | { obb: [cx, cy, ux, uy, hx, hy], r }], yaricap: .25 });
//   z.yol([x, y], [x, y], { ek: [...engeller] })  → { nokta: [[x, y], …], boy } ya da null
//   z.enYakin(x, y, r, { bas, ek, uygun })        → yakındaki, `bas` noktasından yürünebilen boş nokta ya da null
//   z.bos(x, y, ek)                               → gövde oraya sığar mı
//   izle(nokta)                                   → { boy, yer(s), yon(s) }  yay uzunluğuyla okunan çizgi
//
// Engel gövdeye `r` kadar yaklaşabilir (varsayılan yaricap). `ek` o anki geçici engellerdir (açık dolap kapağı gibi). Kapalı geçiş kapıları engel sayılmaz: çağıran bildirmez.
const sinirla = (v, a, b) => Math.max(a, Math.min(b, v)), PAY = 1e-3;

/** Noktanın engele uzaklığı. */
export function uzaklik(e, x, y) {
  if (e.k) return Math.hypot(x - sinirla(x, e.k[0], e.k[2]), y - sinirla(y, e.k[1], e.k[3]));
  const [cx, cy, ux, uy, hx, hy] = e.obb, a = (x - cx) * ux + (y - cy) * uy, b = -(x - cx) * uy + (y - cy) * ux; return Math.hypot(Math.max(0, Math.abs(a) - hx), Math.max(0, Math.abs(b) - hy));
}
const kapsam = (e) => { if (e.k) return e.k; const [cx, cy, ux, uy, hx, hy] = e.obb, w = Math.abs(ux) * hx + Math.abs(uy) * hy, h = Math.abs(uy) * hx + Math.abs(ux) * hy; return [cx - w, cy - h, cx + w, cy + h]; };

/** Yumuşatılmış çizgi üzerinde yay uzunluğuyla gezinme. */
export function izle(nokta) {
  const S = [0]; for (let i = 1; i < nokta.length; i++) S.push(S[i - 1] + Math.hypot(nokta[i][0] - nokta[i - 1][0], nokta[i][1] - nokta[i - 1][1])); const boy = S[S.length - 1];
  const yer = (s) => { s = sinirla(s, 0, boy); let a = 0, b = S.length - 1; while (b - a > 1) { const m = (a + b) >> 1; if (S[m] <= s) a = m; else b = m; } const u = S[b] - S[a], f = u > 1e-9 ? (s - S[a]) / u : 0; return [nokta[a][0] + (nokta[b][0] - nokta[a][0]) * f, nokta[a][1] + (nokta[b][1] - nokta[a][1]) * f]; };
  return { boy, yer, yon: (s) => { const p = yer(Math.max(0, s - .05)), q = yer(Math.min(boy, s + .05)), u = Math.hypot(q[0] - p[0], q[1] - p[1]) || 1; return [(q[0] - p[0]) / u, (q[1] - p[1]) / u]; } };
}

export function zeminKur({ sinir, engeller, yaricap = .25, adim = .025, ferah = .12 }) {
  const X0 = sinir[0], Y0 = sinir[1], W = Math.floor((sinir[2] - X0) / adim + 1e-6) + 1, H = Math.floor((sinir[3] - Y0) / adim + 1e-6) + 1, N = W * H;
  const hx = (x) => Math.round((x - X0) / adim), hy = (y) => Math.round((y - Y0) / adim), mx = (h) => X0 + (h % W) * adim, my = (h) => Y0 + ((h / W) | 0) * adim;
  // 0: ferah, 1: geçilir ama dar (pahalı), 2: dolu
  const basla = (dizi, e) => { const r = e.r ?? yaricap, k = kapsam(e), R = r + ferah; for (let j = Math.max(0, hy(k[1] - R) - 1); j <= Math.min(H - 1, hy(k[3] + R) + 1); j++) for (let i = Math.max(0, hx(k[0] - R) - 1); i <= Math.min(W - 1, hx(k[2] + R) + 1); i++) { const h = j * W + i; if (dizi[h] === 2) continue; const u = uzaklik(e, X0 + i * adim, Y0 + j * adim); if (u < r + PAY) dizi[h] = 2; else if (u < R) dizi[h] = 1; } };
  const taban = new Uint8Array(N); for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) { const u = Math.min(i, W - 1 - i, j, H - 1 - j) * adim; if (u < yaricap + PAY) taban[j * W + i] = 2; } for (const e of engeller) basla(taban, e);
  let son = null;                                                                       // son geçici engel kümesi: üzerine gelirken her seferinde yeniden kurulmaz
  const kat = (ek = []) => { const an = JSON.stringify(ek); if (son?.an === an) return son; const d = ek.length ? taban.slice() : taban; for (const e of ek) basla(d, e); return (son = { an, d, ek, bolge: null }); };
  const sigar = (x, y, ek) => { if (x < X0 + yaricap || y < Y0 + yaricap || x > sinir[2] - yaricap || y > sinir[3] - yaricap) return false; for (const e of engeller) if (uzaklik(e, x, y) < (e.r ?? yaricap)) return false; for (const e of ek) if (uzaklik(e, x, y) < (e.r ?? yaricap)) return false; return true; };
  /** Birbirinden yürünerek ulaşılan hücreler aynı numarayı taşır. */
  function bolgeler(k) { if (k.bolge) return k.bolge; const b = new Int32Array(N), yig = new Int32Array(N); let no = 0; for (let h = 0; h < N; h++) { if (b[h] || k.d[h] === 2) continue; no++; let n = 0; yig[n++] = h; b[h] = no; while (n) { const q = yig[--n], x = q % W; for (const [v, ok] of [[q - 1, x > 0], [q + 1, x < W - 1], [q - W, q >= W], [q + W, q < N - W]]) if (ok && !b[v] && k.d[v] !== 2) { b[v] = no; yig[n++] = v; } } } return (k.bolge = b); }
  function yakinHucre(k, x, y, r, f = () => true) { const ci = hx(x), cj = hy(y), R = Math.ceil(r / adim); let en = Infinity, sec = -1; for (let j = Math.max(0, cj - R); j <= Math.min(H - 1, cj + R); j++) for (let i = Math.max(0, ci - R); i <= Math.min(W - 1, ci + R); i++) { const h = j * W + i; if (k.d[h] === 2) continue; const u = Math.hypot(X0 + i * adim - x, Y0 + j * adim - y); if (u <= r + adim * .75 && u < en && f(h)) { en = u; sec = h; } } return sec; }
  const basHucre = (k, a) => yakinHucre(k, a[0], a[1], .45);
  function enYakin(x, y, r = .5, { bas = null, ek = [], uygun = null } = {}) {
    const k = kat(ek), b = bas && bolgeler(k), no = bas ? b[basHucre(k, bas)] : 0; if (bas && !no) return null;
    const c = [x, y], h0 = yakinHucre(k, x, y, adim); if (h0 >= 0 && sigar(x, y, ek) && (!bas || b[h0] === no) && (!uygun || uygun(x, y))) return c;
    const h = yakinHucre(k, x, y, r, (q) => (!bas || b[q] === no) && (!uygun || uygun(mx(q), my(q)))); return h < 0 ? null : [mx(h), my(h)];
  }

  /* --- A* (8 komşu; köşe kesilmez) --- */
  const G = new Float32Array(N), T = new Uint32Array(N), ata = new Int32Array(N), kapali = new Uint32Array(N); let tur = 0;
  function ara(d, s, t) {
    tur++; const tx = t % W, ty = (t / W) | 0, kes = (h) => { const a = Math.abs(h % W - tx), b = Math.abs(((h / W) | 0) - ty); return Math.max(a, b) + .41421 * Math.min(a, b); };
    const yg = [], yf = []; const koy = (h, f) => { let i = yg.length; yg.push(h); yf.push(f); while (i) { const p = (i - 1) >> 1; if (yf[p] <= f) break; yg[i] = yg[p]; yf[i] = yf[p]; i = p; } yg[i] = h; yf[i] = f; };
    const al = () => { const r = yg[0], h = yg.pop(), f = yf.pop(), n = yg.length; if (n) { let i = 0; for (;;) { let c = 2 * i + 1; if (c >= n) break; if (c + 1 < n && yf[c + 1] < yf[c]) c++; if (yf[c] >= f) break; yg[i] = yg[c]; yf[i] = yf[c]; i = c; } yg[i] = h; yf[i] = f; } return r; };
    G[s] = 0; T[s] = tur; ata[s] = -1; koy(s, kes(s));
    while (yg.length) { const h = al(); if (kapali[h] === tur) continue; kapali[h] = tur; if (h === t) { const l = []; for (let q = t; q >= 0; q = ata[q]) l.push(q); return l.reverse(); }
      const x = h % W, y = (h / W) | 0; for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) { if (!i && !j) continue; const a = x + i, b = y + j; if (a < 0 || b < 0 || a >= W || b >= H) continue; const v = b * W + a; if (d[v] === 2 || kapali[v] === tur || (i && j && (d[y * W + a] === 2 || d[b * W + x] === 2))) continue;
        const g = G[h] + (i && j ? 1.41421 : 1) * (d[v] === 1 ? 2.2 : 1); if (T[v] === tur && g >= G[v]) continue; T[v] = tur; G[v] = g; ata[v] = h; koy(v, g + kes(v)); } }
    return null;
  }
  /** Doğru parçası boş mu; dar kısmının uzunluğu da döner (boş değilse −1). */
  function duz(k, a, b) { const u = Math.hypot(b[0] - a[0], b[1] - a[1]), n = Math.max(1, Math.ceil(u / (adim * .6))); let dar = 0; for (let i = 0; i <= n; i++) { const x = a[0] + (b[0] - a[0]) * i / n, y = a[1] + (b[1] - a[1]) * i / n; if (!sigar(x, y, k.ek)) return -1; if (k.d[hy(y) * W + hx(x)]) dar++; } return dar / (n + 1) * u; }
  function yol(a, b, { ek = [] } = {}) {
    const k = kat(ek), s = basHucre(k, a), t = yakinHucre(k, b[0], b[1], adim * 2); if (s < 0 || t < 0) return null; const bl = bolgeler(k); if (bl[s] !== bl[t]) return null; const l = ara(k.d, s, t); if (!l) return null;
    // ip germe: görüş hattı boşsa ve daha çok sürtünmüyorsa aradaki hücreler atlanır
    const P = l.map((h) => [mx(h), my(h)]), dar = [0]; for (let i = 1; i < l.length; i++) dar.push(dar[i - 1] + (k.d[l[i]] ? Math.hypot(P[i][0] - P[i - 1][0], P[i][1] - P[i - 1][1]) : 0)); if (sigar(b[0], b[1], ek)) P[P.length - 1] = [...b]; if (sigar(a[0], a[1], ek)) P[0] = [...a];
    const kose = [P[0]]; let i = 0; while (i < P.length - 1) { let j = i + 1; for (let ad = 1 << 9; ad; ad >>= 1) while (j + ad < P.length) { const u = duz(k, P[i], P[j + ad]); if (u < 0 || u > dar[j + ad] - dar[i] + .06) break; j += ad; } kose.push(P[j]); i = j; }
    // köşeler ikinci derece eğriyle yuvarlanır; eğri engele değerse yarıçap küçülür
    const c = [kose[0]]; for (let q = 1; q < kose.length - 1; q++) { const A = kose[q - 1], K = kose[q], B = kose[q + 1], ua = Math.hypot(K[0] - A[0], K[1] - A[1]), ub = Math.hypot(B[0] - K[0], B[1] - K[1]); let yay = null;
      for (let r = Math.min(.55, ua * .48, ub * .48); r > .03 && !yay; r *= .6) { const p = [K[0] + (A[0] - K[0]) * r / ua, K[1] + (A[1] - K[1]) * r / ua], w = [K[0] + (B[0] - K[0]) * r / ub, K[1] + (B[1] - K[1]) * r / ub], y = []; for (let m = 0; m <= 8; m++) { const f = m / 8, g = 1 - f; y.push([g * g * p[0] + 2 * g * f * K[0] + f * f * w[0], g * g * p[1] + 2 * g * f * K[1] + f * f * w[1]]); } if (y.every((v, m) => !m || duz(k, y[m - 1], v) >= 0)) yay = y; }
      c.push(...(yay ?? [K])); }
    c.push(kose[kose.length - 1]); const z = c.filter((p, m) => !m || Math.hypot(p[0] - c[m - 1][0], p[1] - c[m - 1][1]) > 1e-6); if (z.length < 2) z.push([...z[0]]); return { nokta: z, boy: izle(z).boy };
  }
  return { yol, enYakin, bos: (x, y, ek = []) => sigar(x, y, ek), ulasilir: (a, b, ek = []) => { const k = kat(ek), s = basHucre(k, a), t = yakinHucre(k, b[0], b[1], adim * 2), l = bolgeler(k); return s >= 0 && t >= 0 && l[s] === l[t]; }, W, H };
}
