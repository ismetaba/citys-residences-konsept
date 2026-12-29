// City's Residences v2 · kabuk: yükleme → dış sahne → pencereye uçuş → dairede yürüme → dışarı.
// Tek çizim döngüsü buradadır. Dış sahne (dis.js) önce kendi yakın düzlemiyle çizilir; iç mekân ayrı bir geçişte,
// dışın derinliği yeni izdüşüme çevrilip taşınarak üstüne çizilir (0,05 m ile 9 km aynı karede titreşmez, sıra doğru kalır).
// Son işlem (ışıma, ton eşleme) ortaktır.
//   ?veri=<klasör> (deneme verisi)   #ic → önerilen dairenin içinde başlar   window.CRV2 → sınama arayüzü
import * as THREE from 'three';
import D from './dis.js';
import { kur as icKur, gorusAci } from './ic.js';
import { kurSecim } from './secim.js';

const V3 = THREE.Vector3, M4 = THREE.Matrix4, $ = (k) => document.getElementById(k);
const kap = $('sahne'), geri = $('geri'), perde = $('perde'), yer = $('yer'), yerleske = $('yerleske'), gecDugme = $('gec'), kart = $('kart'), yuk = $('yukleme'), yukYazi = $('yukyazi');
const IC_POZ = .98;                      // iç mekân pozlaması: ic-deneme.html'deki görünümle eş (1,15 / 0,6 / 1,75)
const azHareket = matchMedia('(prefers-reduced-motion: reduce)');
const bekle = (ms) => new Promise((c) => setTimeout(c, ms));

let motor = null, man = null, icHata = null, yerlesim = null, mesgul = false, dongu = 0, son = 0;
const icSahne = new THREE.Scene(); icSahne.matrixWorldAutoUpdate = true;
const IC_ADI = 'Örnek dairenin içi. Yere tıkla, yürü; sürükle, etrafa bak. Klavyede W A S D ile yürü, sol ve sağ okla dön, E ile kullan, iki kez Esc ile dışarı çık.'; let disAdi = null;                    // dışarıdayken tuvalin adı dis.js'indir
const tuval = () => D.cizici()?.domElement, odakla = (e) => (e ?? tuval())?.focus({ preventScroll: true });
const durumla = (d) => {
  document.body.dataset.durum = d; const bekliyor = document.body.classList.contains('bekliyor'), giris = d === 'ucus' && ucus?.yon !== -1 && !ucus?.vazgec && !ucus?.sonraCik; geri.hidden = !(d === 'ic' || bekliyor || giris); geri.textContent = d === 'ic' ? 'Dışarı çık' : 'Vazgeç'; yer.hidden = d !== 'ic'; gecDugme.hidden = !(giris && motor && !ucus?.gecildi); if (d !== 'ic') kartAc(false); $('davet').inert = d !== 'dis';
  yerleske.hidden = d !== 'dis' || !D.durum.odak; const t = tuval(); if (!t) return; disAdi ??= t.getAttribute('aria-label'); if (d === 'ic') t.setAttribute('aria-label', IC_ADI); else if (d === 'dis' && disAdi) t.setAttribute('aria-label', disAdi);
};
const bekliyorla = (v) => { document.body.classList.toggle('bekliyor', v); yuk.classList.remove('hata'); yuk.classList.toggle('gorun', v); durumla(document.body.dataset.durum); if (v) yuzdeYaz(yuzdeYaz.f ?? 0); };
const duyur = (t) => { const e = $('duyuru'); if (e.textContent !== t) e.textContent = t; };        // ekran okuyucu: yüzde her değişimde değil, çeyrekte bir okunur

/* ================================================= yükleme ================================================= */
const yuzdeYaz = (f) => {
  yuzdeYaz.f = f; const y = Math.min(100, Math.round(f * 100)), d = document.body.dataset.durum; if (d !== 'yukleniyor' && !document.body.classList.contains('bekliyor') && !yenileniyor) return; if (yenileniyor && performance.now() < (ileti.kadar ?? 0)) return;          // kısa ileti okunsun, yüzde sonra sürer
  const ne = d === 'yukleniyor' && !man?.crvIcten ? 'Yerleşke hazırlanıyor' : 'Daire hazırlanıyor'; $('yuzde').style.width = y + '%'; yukYazi.textContent = `${ne} · %${y}`; duyur(`${ne}, yüzde ${Math.floor(y / 25) * 25}`);
};
function ileti(yazi, { kalici = false, tur = 'hata', dugme = null } = {}) {
  yuk.classList.remove('hata', 'bilgi'); yuk.classList.add(tur, 'gorun'); yukYazi.textContent = yazi; duyur(yazi); if (dugme) { const b = document.createElement('button'); b.type = 'button'; b.className = 'geri'; b.textContent = dugme[0]; b.addEventListener('click', dugme[1]); yukYazi.append(' ', b); }
  clearTimeout(ileti.s); const sure = tur === 'bilgi' ? 4200 : 7000; ileti.kadar = kalici ? 0 : performance.now() + sure; if (!kalici) ileti.s = setTimeout(() => { if (yenileniyor) { yuk.classList.remove('hata'); yuk.classList.add('gorun', 'bilgi'); yuzdeYaz(yuzdeYaz.f ?? 0); } else yuk.classList.remove('gorun', 'hata', 'bilgi'); }, sure);
}
const BICIM_YOK = 'Bu tarayıcı dairenin görüntülerini (AVIF) açamıyor. Tarayıcınızı güncelleyin ya da güncel Chrome, Safari veya Firefox ile açın.';
const daireYok = () => (icHata?.kod === 'bicim' ? BICIM_YOK : DAIRE_YOK);
const DAIRE_YOK = 'Örnek daire şu an yüklenemiyor. Yerleşkeyi gezebilirsiniz.';
let yenileniyor = false, sirada = null;                                     // sirada: yeniden yüklenirken seçilen daire, hazır olunca girilir
const daireYokYaz = () => ileti(daireYok(), { kalici: true, dugme: ['Yeniden dene', yenidenDene] });
/** Daire yüklenemediyse sayfayı yenilemeden baştan yükler. */
async function yenidenDene() {
  if (yenileniyor || motor) return; yenileniyor = true; icHata = null; CRV2.daireHata = null; clearTimeout(ileti.s); yuk.classList.remove('hata', 'bilgi'); yuk.classList.add('gorun', 'bilgi'); yuzdeYaz(0); odakla();
  try { if (!man) await manifestAl(); } finally { await daireYukle(); yenileniyor = false; } const p = sirada; sirada = null; if (motor && p && document.body.dataset.durum === 'dis') gir(p); else if (motor && document.body.dataset.durum === 'dis') ileti('Örnek daire hazır.', { tur: 'bilgi' });
}
const veriYolu = (() => { const q = new URLSearchParams(location.search).get('veri'); return `veri/${q && /^[\w-]+$/.test(q) ? q : 'daire-2p1'}/`; })();           // deneme verileri yalnız ?veri= ile

/* ================================================= iç katman ================================================= */
const katman = { rt: null, sahne: new THREE.Scene(), kam: new THREE.Camera(), yakin: .4, yumusat: true };
katman.mat = new THREE.ShaderMaterial({
  depthFunc: THREE.AlwaysDepth, blending: THREE.NoBlending,
  uniforms: { tR: { value: null }, tD: { value: null }, uEski: { value: new THREE.Vector2() }, uYeni: { value: new THREE.Vector2() } },
  vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0., 1.); }',
  fragmentShader: `varying vec2 vUv; uniform highp sampler2D tR, tD; uniform vec2 uEski, uYeni;
    void main(){ gl_FragColor = vec4(textureLod(tR, vUv, 0.).rgb, 1.); float d = textureLod(tD, vUv, 0.).r;
      float z = uEski.x * uEski.y / (uEski.y - d * (uEski.y - uEski.x)); gl_FragDepth = d >= 1. ? 1. : clamp(uYeni.y * (z - uYeni.x) / (z * (uYeni.y - uYeni.x)), 0., 1.); }`
});
// parlak ışık kenarları HDR'de çoklu örneklemeyle yumuşamaz: ton eğrisine göre ağırlıklı kenar yumuşatma (FXAA) çözülmüş görüntüye uygulanır
katman.fxaa = new THREE.ShaderMaterial({ depthTest: false, depthWrite: false, blending: THREE.NoBlending, uniforms: { tR: { value: null }, uB: { value: new THREE.Vector2() } },
  vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0., 1.); }',
  fragmentShader: `varying vec2 vUv; uniform sampler2D tR; uniform vec2 uB; vec3 s(vec2 o){ vec3 c = max(textureLod(tR, vUv + o * uB, 0.).rgb, 0.) * 1.75; return c / (1. + max(c.r, max(c.g, c.b))); } float l(vec3 c){ return sqrt(dot(c, vec3(.299, .587, .114))); }
    void main(){ vec3 M = s(vec2(0)); float m = l(M), a = l(s(vec2(-1, -1))), b = l(s(vec2(1, -1))), c = l(s(vec2(-1, 1))), d = l(s(vec2(1, 1))), lo = min(m, min(min(a, b), min(c, d))), hi = max(m, max(max(a, b), max(c, d)));
      if (hi - lo < max(.035, hi * .10)) { gl_FragColor = vec4(textureLod(tR, vUv, 0.).rgb, 1.); return; }
      vec2 y = vec2(-((a + b) - (c + d)), (a + c) - (b + d)); y *= 1. / (min(abs(y.x), abs(y.y)) + max((a + b + c + d) * .03125, .0078)); y = clamp(y, -8., 8.);
      vec3 A = .5 * (s(y * -.16667) + s(y * .16667)), B = A * .5 + .25 * (s(y * -.5) + s(y * .5)); float t = l(B); vec3 r = t < lo || t > hi ? A : B; gl_FragColor = vec4(r / max(1. - max(r.r, max(r.g, r.b)), .002) / 1.75, 1.); }` });
{ const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 3, -1, 0, -1, 3, 0], 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute([0, 0, 2, 0, 0, 2], 2)); const m = new THREE.Mesh(g, katman.mat); m.frustumCulled = false; katman.sahne.add(m); katman.ag = m; }
const yakinla = (n) => { D.kamera.near = n; D.kamera.updateProjectionMatrix(); };

D.ayar.katman = (kaynak, derinlik, w, h) => {
  if (!motor || !motor.kok.visible) return katman.yumusat ? yumusatma(kaynak, w, h) : kaynak;
  const R = D.cizici(), k = D.kamera, eski = k.near;
  if (!katman.rt || katman.rt.width !== w || katman.rt.height !== h) { katman.rt?.dispose(); katman.rt = new THREE.WebGLRenderTarget(w, h, { type: THREE.HalfFloatType, samples: Math.min(8, R.capabilities.maxSamples), depthTexture: null }); }
  const u = katman.mat.uniforms; u.tR.value = kaynak; u.tD.value = derinlik; u.uEski.value.set(eski, k.far); u.uYeni.value.set(.05, k.far);
  R.setRenderTarget(katman.rt); R.clear(); katman.ag.material = katman.mat; R.render(katman.sahne, katman.kam); yakinla(.05); R.render(icSahne, k); yakinla(eski);
  return katman.yumusat ? yumusatma(katman.rt.texture, w, h) : katman.rt.texture;
};
/** HDR görüntüye kenar yumuşatma; dışarıda çatı ışık şeritleri, içeride lamba ve şerit kenarları. */
function yumusatma(kaynak, w, h) {
  const R = D.cizici(); if (!katman.rt2 || katman.rt2.width !== w || katman.rt2.height !== h) { katman.rt2?.dispose(); katman.rt2 = new THREE.WebGLRenderTarget(w, h, { type: THREE.HalfFloatType, depthBuffer: false }); }
  katman.fxaa.uniforms.tR.value = kaynak; katman.fxaa.uniforms.uB.value.set(1 / w, 1 / h); katman.ag.material = katman.fxaa; R.setRenderTarget(katman.rt2); R.render(katman.sahne, katman.kam); return katman.rt2.texture;
}

/* ================================================= yerleşim =================================================
   p.daireYeri kesin dönüşümdür: `kose` plan başlangıcının (0, 0, bitmiş döşeme) dünya konumu, planSag/planYukari planın +x/+y yönü. */
const icinde = (c, x, y) => { let s = false; for (let i = 0, j = c.length - 1; i < c.length; j = i++) if ((c[i][1] > y) !== (c[j][1] > y) && x < (c[j][0] - c[i][0]) * (y - c[i][1]) / (c[j][1] - c[i][1]) + c[i][0]) s = !s; return s; };
const girilir = (p) => !!(p?.girilir && p.daireYeri && p.daireKutu);

/* Giriş manifestin `giris` alanından gelir (plan ekseni): camda geçilen nokta, camın dış yönü, durulan yer ve bakış, giriş camının perdesi. */
function yerlesimBul(p) {
  const dy = p.daireYeri, donus = new M4().makeBasis(dy.planSag, new V3(0, 1, 0), dy.planYukari.clone().negate()), yon = (a, b) => new V3(a, 0, -b).applyMatrix4(donus), o = dy.kose.clone(), pen = man.pencereler;
  const taban = o.y, matris = new M4().makeTranslation(o.x, o.y, o.z).multiply(donus), dunya = (x, y, z = 0) => yon(x, y).add(o).setY(taban + z);
  const g = man.giris, w = pen.find((q) => q.ad === g.pencere), nw = yon(...g.normal), W = dunya(...g.gecis);
  // kesit kutuları (dairenin hacmi, balkon): içlerinde kule kendi camını, sahte odasını, döşemesini çizmez
  const kesit = [p.daireKutu.ana, p.daireKutu.balkon];
  return { p, matris, taban, pencere: w, kesit, W, nw, oda: 'Salon', giris: { konum: g.konum.slice(0, 2), yaw: g.yaw, egim: g.egim } };
}

/* ================================================= uçuş =================================================
   Konum ve bakış baştan zaman çizelgesi olarak kurulur (saniyede 120 örnek), karelerde yalnız okunur.
   Dışarıda: hedef pencerenin çevresinde kutupsal yay; açı, uzaklık ve yükseklik ayrı ayrı yumuşak iner, bakış hep hedeftedir. Son 14 m eksende düz.
   İçeride: camdan girip koltuğun üstünden süzülen tek yay; bakış aynı anda varış yönüne döner. Dönüş hızı sınırı aşılırsa süre uzar. Çıkış aynı çizelgenin tersidir. */
const yum = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); }, hizlan = (t) => (t < .5 ? 4 * t ** 3 - 4 * t ** 4 : t - .25) / .75;                    // yumuşak kalkış (ivme de sıfırdan), sonra düz; duruşu üs yumuşatır
const EKSEN = 14, ORNEK = 120, DONUS_EN = 1.12, icAci = () => gorusAci(D.kamera.aspect);
const _e = new THREE.Euler(), _q = new THREE.Quaternion(), _p = new V3();
const sar = (a) => Math.atan2(Math.sin(a), Math.cos(a)), bakisAci = (q) => { _e.setFromQuaternion(q, 'YXZ'); return [_e.y, _e.x]; };
function kutlede(v, pay) { return D.bloklar.some((b) => { if (v.y > b.yukseklik + pay + 4) return false; const a = (b.aci || 0) * Math.PI / 180, c = Math.cos(a), s = Math.sin(a), x = v.x - b.merkez[0], y = -v.z - b.merkez[1]; return Math.abs(x * c + y * s) < b.yari[0] + pay && Math.abs(-x * s + y * c) < b.yari[1] + pay; }); }
function pozIc(y) {                                                          // iç motorun duracağı yerin dünyadaki kamerası
  const { konum: [x, z], yaw, egim } = y.giris, c = Math.cos(egim), p = new V3(x, 1.62, -z).applyMatrix4(y.matris), h = new V3(x - Math.sin(yaw) * c, 1.62 + Math.sin(egim), -(z + Math.cos(yaw) * c)).applyMatrix4(y.matris);
  return { p, q: new THREE.Quaternion().setFromRotationMatrix(new M4().lookAt(p, h, new V3(0, 1, 0))) };
}
/** Camdan durulan yere: önce eksende içeri, sonra yana; geriye süzülürken oda önünde açılır. */
function icEgri(y, ic) {
  const t = new V3(-y.nw.z, 0, y.nw.x), v = ic.clone().sub(y.W), yan = v.dot(t), derin = -v.dot(y.nw), k = v.length() * .45, a = Math.min(1, Math.abs(yan) / 1.2), p2 = ic.clone().addScaledVector(t, -yan * .8 * a).addScaledVector(y.nw, k * .5 * (1 - a) + derin * .04);
  return new THREE.CubicBezierCurve3(y.W.clone(), y.W.clone().addScaledVector(y.nw, -Math.max(k, derin * .55 * a)), p2, ic.clone());
}
/** Yumuşak kalkış ve duruş, arada sabit hız: aynı sürede smoothstep'ten daha düşük tepe hızı, uçlarda sıfır ivme. */
const yay = (a, b, x) => { const R = .32, g = (z) => (z < R ? R * ((z / R) ** 3 - (z / R) ** 4 / 2) : z - R / 2), t = Math.min(1, Math.max(0, (x - a) / (b - a))); return (t < .5 ? g(t) : 1 - R - g(1 - t)) / (1 - R); };
function yolKur(dis, y, ic) {
  const { nw, W } = y, t = new V3(-nw.z, 0, nw.x), rel = dis.p.clone().sub(W), ro0 = Math.hypot(rel.x, rel.z), fi0 = Math.atan2(rel.dot(t), rel.dot(nw)), egri = icEgri(y, ic.p), Lic = egri.getLength(), L = ro0 + Lic, K = Math.min(Lic + 6, L * .6);
  const [yw0, eg0] = bakisAci(dis.q), [yw1, eg1] = bakisAci(ic.q), yn = Math.atan2(nw.x, nw.z), isr = Math.sign(sar(Math.atan2(nw.x + .01 * t.x, nw.z + .01 * t.z) - yn)), can = (x) => (x > 0 && x < 1 ? (4 * x * (1 - x)) ** 2 : 0), v = new V3();
  const kur = (sure, fi, kabar, kalk) => {
    const c14 = .5 + .17 * Math.min(1, Math.abs(fi) / Math.PI), us = Math.min(5, Math.max(1.2, Math.log(Math.min(.9, EKSEN / L)) / Math.log(1 - hizlan(c14)))), kal = (u) => (L - K) * Math.pow(1 - hizlan(u), us) + K * (1 - yum(.3, 1, u));
    let u14 = c14; while (u14 < 1 && kal(u14) - Lic > EKSEN - 1) u14 += .002; const yer = (u, h) => { const k = kal(u), ro = k - Lic; if (ro <= 0) return egri.getPointAt(Math.min(1, -ro / Lic), h); const x = u / u14, f = fi * (1 - yay(0, 1, x)), R = ro + kabar * can(x); return h.set(0, 0, 0).addScaledVector(nw, Math.cos(f) * R).addScaledVector(t, Math.sin(f) * R).add(W).setY(W.y + (dis.p.y - W.y) * (1 - yay(0, 1, x)) + kalk * can(x)); };
    return { sure, fi, kal, u14, yer };
  };
  let en = null; const yonler = Math.abs(fi0) > 1.6 ? [fi0, fi0 - Math.sign(fi0) * 2 * Math.PI] : [fi0];
  for (const fi of yonler) for (const kabar of [0, 25, 60, 110, 170]) for (const kalk of [0, 25, 60, 110]) {
    const a = kur(6, fi, kabar, kalk); let ceza = kabar * .5 + kalk * 1.1 + Math.abs(fi) * 60, o = dis.p;
    for (let i = 1; i <= 56; i++) { const u = a.u14 * i / 56; a.yer(u, v); const uz = Math.hypot(v.x - W.x, v.z - W.z); if (i > 2 && uz > 20) { if (kutlede(v, 5)) ceza += 900; else if (kutlede(v, 14)) ceza += 40; } if (v.y < 14) ceza += 200; ceza += v.distanceTo(o) * .25; o = v.clone(); }
    if (!en || ceza < en.ceza) en = { ceza, fi, kabar, kalk };
  }
  let sure = Math.min(6.8, 5.7 + L / 260), iz;
  for (let deneme = 0; deneme < 4; deneme++) {
    const a = kur(sure, en.fi, en.kabar, en.kalk), n = Math.round(sure * ORNEK), P = new Float64Array(3 * (n + 1)), Y = new Float64Array(n + 1), G = new Float64Array(n + 1), KA = new Float64Array(n + 1); let uc = 0; while (uc < 1 && a.kal(uc) > Lic) uc += .002;
    const don0 = Math.max(a.u14, uc - .95 / sure), bak0 = yn + isr * a.fi, y0 = bak0 + sar(yw0 - bak0), y1 = yn + sar(yw1 - yn);
    for (let i = 0; i <= n; i++) {
      const u = i / n; a.yer(u, v); P.set([v.x, v.y, v.z], i * 3); KA[i] = a.kal(u); const x = u / a.u14, ro = Math.max(0, KA[i] - Lic) + en.kabar * can(x), bak = yn + isr * a.fi * (1 - yay(0, 1, x)), eg = ro > 0 ? Math.atan2(W.y - v.y, ro + 4) : 0, w0 = yay(0, .34, u), w1 = yay(don0, 1, u);
      Y[i] = (y0 + (bak - y0) * w0) * (1 - w1) + y1 * w1; G[i] = (eg0 + (eg - eg0) * w0) * (1 - w1) + eg1 * w1;
    }
    for (const [A, b0, b1] of [[Y, y0, y1], [G, eg0, eg1]]) { const h = Math.round(.16 * ORNEK); let B = Float64Array.from(A); for (let tur = 0; tur < 3; tur++) { const C = new Float64Array(n + 1); let top = 0; const al = (i) => B[Math.max(0, Math.min(n, i))]; for (let i = -h; i <= h; i++) top += al(i); for (let i = 0; i <= n; i++) { C[i] = top / (2 * h + 1); top += al(i + h + 1) - al(i - h); } B = C; } const d0 = b0 - B[0], d1 = b1 - B[n]; for (let i = 0; i <= n; i++) { const w = yum(0, 1, i / n); A[i] = B[i] + d0 * (1 - w) + d1 * w; } }
    let hiz = 0; for (let i = 1; i <= n; i++) hiz = Math.max(hiz, Math.hypot((Y[i] - Y[i - 1]) * Math.cos(G[i]), G[i] - G[i - 1]) * ORNEK); iz = { n, sure, P, Y, G, KA, Lic, L, hiz, ...en }; if (hiz <= DONUS_EN || sure >= 7.6) break; sure = Math.min(7.6, sure * Math.max(1.03, hiz / DONUS_EN));
  }
  return iz;
}
const izOku = (iz, sn, p, q) => { const x = Math.max(0, Math.min(iz.n, sn * ORNEK)), i = Math.min(iz.n - 1, Math.floor(x)), f = x - i, al = (A) => A[i] + (A[i + 1] - A[i]) * f; p.set(...[0, 1, 2].map((k) => iz.P[i * 3 + k] + (iz.P[i * 3 + 3 + k] - iz.P[i * 3 + k]) * f)); q.setFromEuler(_e.set(al(iz.G), al(iz.Y), 0, 'YXZ')); return al(iz.KA); };
/** yon: +1 içeri, −1 dışarı. kalan = yol boyunca iç uca uzaklık. */
let ucus = null;
function ucusBaslat(y, yon, dis, ic) {
  const iz = yolKur(dis, y, ic); return new Promise((bitti) => { ucus = { y, yon, iz, sn: yon > 0 ? 0 : iz.sure, hiz: 1, kalan: yon > 0 ? iz.L : 0, dis, ic, bitti }; durumla('ucus'); });
}
function ucusIlerle(dt) {
  const f = ucus, k = D.kamera, iz = f.iz, ic = iz.Lic; let son = false;
  if (f.vazgec) { f.t = Math.min(1, f.t + dt / f.sure); const t = f.t, t2 = t * t, t3 = t2 * t; f.sn = Math.max(0, (2 * t3 - 3 * t2 + 1) * f.sn0 + (t3 - 2 * t2 + t) * f.sure * f.hiz); son = t >= 1; }                // hızını koruyarak yavaşlar, geldiği yoldan geri döner
  else if (f.yon > 0) { if (!motor) f.hiz = Math.min(f.hiz, yum(ic + 8, ic + 24, f.kalan)); else f.hiz += (1 - f.hiz) * (1 - Math.exp(-dt * 2.5)); f.sn = Math.min(iz.sure, f.sn + dt * f.hiz); son = f.sn >= iz.sure; }                // daire inmediyse cam önünde yumuşakça bekle
  else { f.sn = Math.max(0, f.sn - dt); son = f.sn <= 0; }
  f.kalan = izOku(iz, f.sn, k.position, k.quaternion); k.fov = icAci() + (f.dis.fov - icAci()) * yum(5, Math.min(60, iz.L * .95), f.kalan);
  const cam = _p.copy(k.position).sub(f.y.W).dot(f.y.nw); k.near = Math.min(2, Math.max(.12, Math.abs(cam) * .2)); if (son && (f.vazgec || f.yon < 0)) { k.position.copy(f.dis.p); k.quaternion.copy(f.dis.q); k.fov = f.dis.fov; k.near = 2; } k.updateProjectionMatrix();
  if (motor && f.yon > 0 && !f.vazgec && !f.kondu) { f.kondu = true; yerlestir(f.y); }
  if (f.yon > 0 && !f.vazgec) { const b = !motor && f.hiz < .15; if (b !== document.body.classList.contains('bekliyor')) bekliyorla(b); }
  if (son) { ucus = null; f.bitti(f.vazgec ? 'vazgec' : true); }
}
/** Girişten vazgeçilir (Q, Esc, düğme, tarayıcının geri tuşu). Cama çok yaklaşıldıysa varınca hemen çıkılır. */
function vazgec() {
  if (bekleyen) { istek = 'dis'; bekleyen(false); return true; }
  const f = ucus; if (!f || f.yon < 0 || f.vazgec) return false; istek = 'dis'; if (f.kalan < f.iz.Lic + 3) { f.sonraCik = true; durumla('ucus'); return true; }
  Object.assign(f, { vazgec: true, sn0: f.sn, t: 0, sure: Math.max(1, Math.min(3, .8 + f.sn * .5)) }); bekliyorla(false); return true;
}

/** Uçuşu atlar: kısa kararmayla doğrudan içeri. */
function gec() {
  const f = ucus; if (!f || f.yon < 0 || f.vazgec || f.gecildi || !motor) return false; f.gecildi = true; durumla('ucus'); perde.classList.add('kapali');
  setTimeout(() => { if (ucus !== f) return; if (f.vazgec) { perde.classList.remove('kapali'); return; } if (!f.kondu) { f.kondu = true; yerlestir(f.y); } bekliyorla(false); ucus = null; f.bitti(true); }, azHareket.matches ? 60 : 420); return true;
}

/* ================================================= akış ================================================= */
const motorla = (f) => { const R = D.cizici(); R.autoClear = true; try { return f(); } finally { R.autoClear = false; } };       // motorun yansıma sondası kendi hedefini temizleyebilsin
const kes = (y) => D.kesKutu(y.kesit[0], y.kesit[1]);
function yerlestir(y) { yerlesim = y; motor.sifirla(); motor.yerlestir(y.matris); motor.kok.visible = true; kes(y); }
let cikiyor = false, disPoz = null, bekleyen = null, odakDugme = false;
const motorBekle = () => (motor || icHata ? Promise.resolve(!!motor) : new Promise((c) => { bekleyen = (v) => { bekleyen = null; bekliyorla(false); c(v); }; bekliyorla(true); }));
const dugme = $('gir');
/* bloğa odaklanınca: başlıkta "← Yerleşke", davette o bloğun adı */
const GEZILIR = (ad) => D.pencereler.some((p) => p.blok === ad && girilir(p)), davetYazi = {};
function odakYaz(ad) {
  const h = $('davetBaslik'), a = $('davetAlt'); davetYazi.h ??= h.innerHTML; davetYazi.a ??= a.innerHTML; const g = ad && GEZILIR(ad);
  h.innerHTML = ad ? `${ad} Blok<span class='tek'>,</span> <br>${g ? 'bir daire seç' : 'yakında'}` : davetYazi.h; a.innerHTML = !ad ? davetYazi.a : g ? '7–16. katlardaki köşe daireler gezilebilir.' : 'Şimdilik B2 ve B4 bloklarındaki 2+1 C daireler gezilebilir.';
  if (!ad && document.activeElement === yerleske) odakla(); document.body.classList.toggle('odakli', !!ad); if (document.body.dataset.durum === 'dis') durumla('dis'); if (ad) duyur(`${ad} Blok, ${g ? 'bir daire seç' : 'yakında'}`);
}
/** Düğmenin girdiği daire: seçili daire; yoksa odaktaki blokta gezilebilir daire varsa onun 14. katı, o da yoksa önerilen. */
const dugmeDairesi = () => D.durum.secili ?? D.durum.oneri ?? D.pencereler.find((p) => p.blok === D.durum.odak && p.kat === 14 && p.planPencere === 'salon_guney' && girilir(p)) ?? oneri();
function yakinda(p) { ileti(p?.tip ? 'Bu daire tipi yakında. Şimdilik örnek daire 2+1 C gezilebilir.' : 'Bu bloktaki daireler yakında. Şimdilik B2 ve B4 bloklarındaki 2+1 C daireler gezilebilir.', { tur: 'bilgi' }); dugme.classList.remove('dikkat'); void dugme.offsetWidth; dugme.classList.add('dikkat'); }
async function gir(p, { aninda = false } = {}) {
  if (mesgul || CRV2.hata || document.body.dataset.durum !== 'dis') return;
  if (!girilir(p)) { yakinda(p); return; }
  if (yenileniyor) { sirada = p; ileti('Daire hazırlanıyor, birazdan içeri gireceksiniz.', { tur: 'bilgi' }); return; } if (icHata || !man) { daireYokYaz(); return; }
  mesgul = true; yuk.classList.remove('gorun', 'hata', 'bilgi'); clearTimeout(ileti.s); odakDugme = document.activeElement === dugme; durumla('ucus'); gecmiseYaz(p); const k = D.kamera, el = D.cizici().domElement;
  try {
    const y = yerlesimBul(p), ic = pozIc(y); disPoz = { p: k.position.clone(), q: k.quaternion.clone(), fov: k.fov }; D.ucusKipi(p); el.style.pointerEvents = 'none'; let oldu = true;                       // içeride girdi yalnız iç motorundur
    if (aninda || azHareket.matches) { oldu = await motorBekle(); if (oldu) { if (!aninda) { perde.classList.add('kapali'); await bekle(60); } yerlestir(y); } else if (!icHata) oldu = 'vazgec'; }
    else oldu = await ucusBaslat(y, 1, disPoz, ic);
    if (oldu === 'vazgec') { disaBirak(); return; } if (oldu !== true) throw new Error('daire yok');
    bekliyorla(false); katman.yakin = .3; motorla(() => motor.gir({ ...y.giris })); perde.classList.remove('kapali');
    yerYaz(p); durumla('ic'); odakla(); duyur(`İçeridesiniz: ${p.blok} Blok, ${p.kat}. kat, 2+1 C daire`);
  } catch (h) { console.error(h); istek = 'dis'; disaBirak(); if (icHata) daireYokYaz(); else ileti('Bu pencere açılamadı. Başka bir pencere deneyin.'); }
  finally { mesgul = false; uzlas(); }
}
/** Her durumda dış sahneye temiz dönüş. */
function disaBirak() {
  const k = D.kamera, icteydi = !!motor?.durum.etkin || !!ucus && ucus.yon < 0 || cikiyor; cikiyor = false; bekliyorla(false); ucus = null; motor?.cik(); kapat(); if (disPoz) { k.position.copy(disPoz.p); k.quaternion.copy(disPoz.q); k.fov = disPoz.fov; } k.near = 2; k.updateProjectionMatrix(); D.ucusKipi(null); D.cizici().domElement.style.pointerEvents = ''; perde.classList.remove('kapali'); durumla('dis');
  if (history.state?.crv === 'ic' && !geriBekle && istek !== 'ic') { istek = null; geriBekle = true; history.back(); } odakla(odakDugme ? dugme : null); if (icteydi) duyur('Dışarıdasınız'); if (icHata) daireYokYaz();
}
/* --- daire kartı: bilgi ve kat değiştirme --- */
const yerYaz = (p) => { yer.innerHTML = `${p.blok} · ${p.kat}. Kat · 2+1 C`; };
const ornekler = () => D.pencereler.filter((p) => girilir(p) && p.planPencere === (yerlesim?.p.planPencere ?? 'salon_guney')); let secili = null;
function kartYaz() {
  const p = yerlesim?.p; if (!p) return; const l = ornekler(), bloklar = [...new Set(l.map((q) => q.blok))].sort(), katlar = l.filter((q) => q.blok === secili.blok).map((q) => q.kat).sort((a, b) => a - b); if (!katlar.includes(secili.kat)) secili.kat = katlar.reduce((a, k) => (Math.abs(k - secili.kat) < Math.abs(a - secili.kat) ? k : a));
  $('kartYer').textContent = `${p.blok} Blok · ${p.kat}. Kat`; const kb = $('kartBlok'); if (kb.childElementCount !== bloklar.length) kb.replaceChildren(...bloklar.map((b) => { const d = document.createElement('button'); d.type = 'button'; d.textContent = b; d.addEventListener('click', () => { secili.blok = b; kartYaz(); }); return d; })); for (const d of kb.children) d.setAttribute('aria-pressed', String(d.textContent === secili.blok));
  $('kartKat').textContent = `${secili.kat}. kat`; $('katEksi').disabled = secili.kat <= katlar[0]; $('katArti').disabled = secili.kat >= katlar[katlar.length - 1]; const ayni = secili.blok === p.blok && secili.kat === p.kat; $('katGec').disabled = ayni; $('katGec').textContent = ayni ? 'Bu dairedesiniz' : 'Bu daireye geç';
  if (!$('kartOda').childElementCount) $('kartOda').replaceChildren(...motor.odalar().filter((o) => o.m2).map((o) => { const e = document.createElement('li'); for (const t of [o.ad, `${o.m2.toLocaleString('tr-TR', { minimumFractionDigits: 1, maximumFractionDigits: 1 })}\u00a0m²`]) { const s = document.createElement('span'); s.textContent = t; e.append(s); } return e; }));
}
/** Kartın altında yarım kalan öğeler (harita, araç çubuğu, yürüme çubuğu…) kart açıkken bütünüyle gizlenir. */
function kartAlti() { const k = kart.hidden ? null : kart.getBoundingClientRect(); for (const e of document.querySelectorAll('.crIc .harita,.crIc .arac,.crIc .kalk,.crIc .cubuk,.crIc .ipucu')) { const q = e.getBoundingClientRect(); e.classList.toggle('altta', !!k && q.width > 0 && q.left < k.right && q.right > k.left && q.top < k.bottom && q.bottom > k.top); } }
function kartAc(v) { if (kart.hidden === !v) return false; if (v) { secili = { blok: yerlesim.p.blok, kat: yerlesim.p.kat }; motor.gezdir(false); motor.yardimKapat(); kartYaz(); } const odakta = kart.contains(document.activeElement); kart.hidden = !v; kartAlti(); yer.setAttribute('aria-expanded', String(v)); if (v) kart.focus({ preventScroll: true }); else if (odakta && !yer.hidden) yer.focus({ preventScroll: true }); return true; }
const katSec = (d) => { secili.kat += d; kartYaz(); };
/** Aynı daire başka kata ya da bloğa yerleşir: kısa kararma, ziyaretçi odadaki yerinde kalır. */
async function kataGec(p) {
  if (mesgul || CRV2.hata || document.body.dataset.durum !== 'ic' || !girilir(p) || p === yerlesim.p) return false; mesgul = true; kartAc(false); odakla(); motor.gezdir(false); perde.classList.add('kapali'); await bekle(azHareket.matches ? 60 : 520);
  try { if (istek === 'dis' || history.state?.crv !== 'ic') return false;                    // bu sırada geri tuşuna ya da "Dışarı çık"a basıldı: kat değişmez, uzlas() çıkarır
    const y = yerlesimBul(p); yerlesim = y; motor.yerlestir(y.matris); kes(y); D.ucusKipi(p); yerYaz(p); history.replaceState({ crv: 'ic', k: p.kimlik, y: [p.blok, p.kat, p.planPencere] }, '', location.pathname + location.search + '#ic'); duyur(`${p.blok} Blok, ${p.kat}. kat`); await bekle(80); }
  finally { perde.classList.remove('kapali'); mesgul = false; uzlas(); } return true;
}
let odaSaat = 0; const odaDuyur = (ad) => { clearTimeout(odaSaat); odaSaat = setTimeout(() => { if (document.body.dataset.durum === 'ic') duyur(ad); }, 900); };           // geçilen her oda değil, durulan oda okunur
function kapat() { D.kesKutu(null); if (motor) { motor.kok.visible = false; motor.sifirla(); } yerlesim = null; }          // yansımalar dışarıdayken, arka planda yenilenir

/** Bulunulan noktadan cama giden yay, odanın içinde ve eşyalardan 0,3 m uzakta mı? */
function acikYol(y, p) {
  const ters = y.matris.clone().invert(), e = icEgri(y, p), v = new V3(), oda = man.odalar.find((o) => { v.copy(p).applyMatrix4(ters); return icinde(o.cokgen, v.x, -v.z); }); if (!oda) return false;
  const W = y.W.clone().applyMatrix4(ters); if (!icinde(oda.cokgen, W.x - .7, -W.z)) return false;
  for (let i = 0; i <= 40; i++) { e.getPoint(i / 40, v).applyMatrix4(ters); if (W.x - v.x < .55) continue; if (!icinde(oda.cokgen, v.x, -v.z) || motor.yakinlik(v.x, -v.z, v.y, .3) < .3) return false; } return true;
}
async function cik() {
  if (CRV2.hata) return;
  if (document.body.dataset.durum === 'ucus') { vazgec(); return; }
  if (document.body.dataset.durum !== 'ic') return; if (mesgul) { istek = 'dis'; return; }                    // kat değişirken istenen çıkış unutulmaz
  mesgul = cikiyor = true; istek = 'dis'; ucus = null;
  try {
    const k = D.kamera, y = yerlesim, acik = !azHareket.matches && acikYol(y, D.kamera.position), ic = pozIc(y), fov = k.fov, perdeId = man.giris.perde;
    motor.cik(); disPoz = D.yorungePozu(); document.body.dataset.durum = 'ucus';                // içerideyken ekran oranı değiştiyse dönüş yeni kadraja uçar
    geri.hidden = yer.hidden = true; k.fov = fov; yakinla(.1); if (perdeId && motor.durum.ogeler[perdeId] < .5) motor.calistir(perdeId);                 // giriş camının perdesi kapatıldıysa açılsın
    if (azHareket.matches) { perde.classList.add('kapali'); await bekle(60); }
    else { if (acik) { ic.p.copy(k.position); ic.q.copy(k.quaternion); } else { perde.classList.add('kapali'); await bekle(320); k.position.copy(ic.p); k.quaternion.copy(ic.q); perde.classList.remove('kapali'); } await ucusBaslat(y, -1, disPoz, ic); }
  } catch (h) { console.error(h); }
  finally { disaBirak(); mesgul = false; uzlas(); }
}

/* ================================================= geçmiş =================================================
   İçeri girince adres #ic olur ve geçmişe bir kayıt eklenir: tarayıcının geri tuşu dışarı çıkarır, ileri tuşu yeniden girer. */
let istek = null, geriBekle = false;                                        // geriBekle: çıkışta kendi istediğimiz geri adımı henüz işlenmedi
function gecmiseYaz(p) { istek = 'ic'; if (geriBekle) { geriBekle = () => gecmiseYaz(p); return; } if (history.state?.crv !== 'ic') history.pushState({ crv: 'ic', k: p.kimlik, y: [p.blok, p.kat, p.planPencere] }, '', location.pathname + location.search + '#ic'); }
function uzlas() { const d = document.body.dataset.durum; if (mesgul || !istek) return; if (istek === 'dis' && d === 'ic') cik(); else if (istek === 'ic' && d === 'dis' && history.state?.crv === 'ic' && !icHata) gir(kayitli()); }
/** Geçmiş kaydındaki daire (yenilemede ve ileri tuşunda aynı daireye dönülür). */
const kayitli = () => { const s = history.state, y = s?.y; return (y && D.pencereler.find((p) => girilir(p) && p.blok === y[0] && p.kat === y[1] && p.planPencere === y[2])) || D.pencereler.find((p) => p.kimlik === s?.k && girilir(p)) || oneri(); };
addEventListener('popstate', () => { if (geriBekle) { const f = geriBekle; geriBekle = false; if (typeof f === 'function' && document.body.dataset.durum !== 'dis') f(); return; } istek = history.state?.crv === 'ic' ? 'ic' : 'dis'; if (istek === 'dis' && document.body.dataset.durum === 'ucus') vazgec(); uzlas(); });

/* ================================================= döngü ================================================= */
function adim(dt) {
  kademele(dt); dt = Math.min(dt, .1); if (ucus) ucusIlerle(dt);
  if (motor?.kok.visible) motorla(() => motor.guncelle(dt)); if (motor?.durum.etkin) yakinla(katman.yakin);                 // iç motor 0,05 ister; dış sahne kendi yakın düzlemiyle çizilir
  D.ciz(dt);
}
/* Çizim oranı: ekranın piksel oranı izlenir; kareler yavaşsa kademeli düşer, rahatlayınca geri çıkar. Uçuşta ve yüklenirken değişmez.
   60 Hz ekranda kare süresi 16,7 ms'nin altına inmez: orada uzun süre düzgün akınca bir üst kademe denenir, tutmazsa bir dakika beklenir. */
const ORAN = { tavan: 0, kademeler: [1.5, 1.25, 1, .85], sira: 0, l: [], iyi: 0, yasak: 0, saat: 0, denendi: -1e9 };
const oranUygula = () => { ORAN.dpr = devicePixelRatio; D.boyutla(); const o = ORAN.tavan = D.durum.tavan; ORAN.liste = [o, ...ORAN.kademeler.filter((k) => k < o - .01)]; ORAN.sira = Math.min(ORAN.sira, ORAN.liste.length - 1); D.durum.oran = ORAN.liste[ORAN.sira]; D.boyutla(); };          // tavanı dis.js ekran oranına ve alana göre verir
function kademele(dt) {
  if ((D.durum.tavan !== ORAN.tavan || devicePixelRatio !== ORAN.dpr) && !ucus) oranUygula(); if (dt > .25 || ucus || !CRV2.daireHazir || mesgul) { ORAN.l.length = 0; return; } ORAN.saat += dt; ORAN.l.push(dt * 1000); if (ORAN.l.length < 40) return; const o = ORAN.l.reduce((a, b) => a + b) / ORAN.l.length; ORAN.l.length = 0;
  if (o > 18) { ORAN.iyi = 0; if (ORAN.sira < ORAN.liste.length - 1) { if (ORAN.saat - ORAN.denendi < 6) ORAN.yasak = ORAN.saat + 60; ORAN.sira++; oranUygula(); } }
  else { ORAN.iyi++; if (ORAN.sira > 0 && (o < 12 || (ORAN.iyi >= 15 && ORAN.saat > ORAN.yasak))) { ORAN.iyi = 0; ORAN.sira--; ORAN.denendi = ORAN.saat; oranUygula(); } }
}
const kare = (t) => { dongu = requestAnimationFrame(kare); const dt = (t - son) / 1000; son = t; if (!CRV2.elle) adim(dt); };
function basla() { cancelAnimationFrame(dongu); son = performance.now(); dongu = requestAnimationFrame(kare); }
document.addEventListener('visibilitychange', () => { if (document.hidden) cancelAnimationFrame(dongu); else if (D.durum.hazir && !CRV2.hata) basla(); });

/* klavye: uçuşta Q ve Esc vazgeçirir. Dış görünüm tuşlarının tek sahibi dis.js'tir */
addEventListener('keydown', (e) => {
  if (e.metaKey || e.ctrlKey || e.altKey) return;
  if (document.body.dataset.durum === 'ucus' && (e.code === 'KeyQ' || e.code === 'Escape')) { e.preventDefault(); vazgec(); return; }
});

const CRV2 = window.CRV2 = { D, gir, cik, vazgec, gec, kataGec, adim, yerlesimBul, girilir, yolKur, pozIc, katman, ORAN, kademele, oranUygula, yenidenDene, dugmeDairesi, elle: false, get motor() { return motor; }, get yerlesim() { return yerlesim; }, get mesgul() { return mesgul; }, get ucus() { return ucus; }, get oneri() { return oneri(); }, hazir: false, daireHazir: false, hata: null };
const oneri = () => { const l = D.pencereler.filter((p) => girilir(p) && p.blok === 'B4' && p.kat === 14); return (girilir(D.oneriPencere) && D.oneriPencere) || l.find((p) => p.yuz === 'G') || l[0] || D.pencereler.find(girilir) || D.oneriPencere; };

async function daireYukle() {
  try {
    if (icHata || !man) throw icHata ?? new Error('manifest yok');
    const m = await icKur({ sahne: icSahne, kamera: D.kamera, renderer: D.cizici(), kapsayici: kap, veriYolu, manifest: man, derlemeHedefi: new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType }), ilerleme: yuzdeYaz });
    m.pozlama = IC_POZ; m.on.cikis = cik; m.on.oda = odaDuyur; m.on.kapat = () => kartAc(false); m.kok.visible = false; motor = m; CRV2.daireHazir = true; bekleyen?.(true); if (ucus) durumla('ucus');
  } catch (h) { console.error(h); icHata = h; CRV2.daireHata = String(h?.message ?? h); if (bekleyen) bekleyen(false); else if (ucus) vazgec(); daireYokYaz(); }
}

/* ekran kartı bağlantısı: tarayıcı geri verince sayfa kaldığı yerden (dışarıda ya da dairede) yeniden kurulur */
function baglamIzle(tuval) {
  const yenile = () => location.reload();
  tuval.addEventListener('webglcontextlost', (e) => { e.preventDefault(); cancelAnimationFrame(dongu); CRV2.hata = 'baglam'; ileti('Ekran kartı bağlantısı koptu. Sahne yeniden kuruluyor.', { kalici: true, dugme: ['Yenile', yenile] }); });
  tuval.addEventListener('webglcontextrestored', () => { let once = 0; try { once = +sessionStorage.getItem('crvBaglam') || 0; sessionStorage.setItem('crvBaglam', Date.now()); } catch {} if (Date.now() - once > 60000) yenile(); else ileti('Ekran kartı bağlantısı sık kopuyor. Sayfayı yenileyin.', { kalici: true, dugme: ['Yenile', yenile] }); });
}

const manifestAl = () => fetch(veriYolu + 'manifest.json').then((r) => { if (!r.ok) throw new Error(`manifest okunamadı: ${veriYolu}manifest.json (${r.status})`); return r.json(); }).then((m) => { man = m; }).catch((h) => { icHata = h; });

(async () => {
  try {
    const manSoz = manifestAl();
    D.ayar.otomatikUcus = false; D.on.ilerleme = yuzdeYaz; D.on.pencere = D.on.yakinda = (p) => gir(p); D.on.odak = odakYaz;
    await D.kur(kap, { otomatik: false }); baglamIzle(tuval()); oranUygula(); await manSoz;
    geri.addEventListener('click', cik); gecDugme.addEventListener('click', gec); yer.addEventListener('click', () => kartAc(kart.hidden)); $('katEksi').addEventListener('click', () => katSec(-1)); $('katArti').addEventListener('click', () => katSec(1)); $('katGec').addEventListener('click', () => kataGec(ornekler().find((p) => p.blok === secili.blok && p.kat === secili.kat)));
    document.addEventListener('pointerdown', (e) => { if (!kart.hidden && !e.target.closest?.('#kart,#yer')) { kartAc(false); if (kap.contains(e.target)) e.stopPropagation(); } }, true);          // dışına basmak yalnız kartı kapatır
    document.addEventListener('focusin', (e) => { if (!kart.hidden && !kart.contains(e.target) && e.target !== yer) kartAc(false); });          // Tab ile kartın dışına çıkılınca kart kapanır
    const kayar = () => kart.classList.toggle('kayar', kart.scrollHeight - kart.clientHeight - kart.scrollTop > 12); kart.addEventListener('scroll', kayar, { passive: true }); new ResizeObserver(() => { kayar(); kartAlti(); }).observe(kart); addEventListener('resize', () => requestAnimationFrame(kartAlti));          // altta görünmeyen satırlar varken solma ve ok
    dugme.addEventListener('click', () => gir(dugmeDairesi())); CRV2.secim = kurSecim({ D, gir }); yerleske.addEventListener('click', () => { D.odakla(null); odakla(); }); const icten = location.hash === '#ic' && !icHata; D.on.ilerleme = () => {}; yuzdeYaz.f = 0;
    if (location.hash === '#ic' && (history.state?.crv !== 'ic' || !icten)) history.replaceState(null, '', location.pathname + location.search);                  // içerideyken yenilenen sayfanın kaydı durur; doğrudan #ic ile açılanda geri tuşu dışarı çıkarsın
    if (!icten) { durumla('dis'); basla(); CRV2.hazir = true; } else { man.crvIcten = true; yuzdeYaz(0); }
    await daireYukle();
    if (icten) { durumla('dis'); basla(); if (!motor) history.replaceState(null, '', location.pathname + location.search); if (motor) { perde.classList.add('kapali'); await gir(history.state?.crv === 'ic' ? kayitli() : oneri(), { aninda: true }); perde.classList.remove('kapali'); } CRV2.hazir = true; }
  } catch (h) {
    console.error(h); CRV2.hata = String(h?.message ?? h); const gl = /webgl|context/i.test(CRV2.hata);
    ileti(gl ? 'Bu tarayıcı üç boyutlu sahneyi açamıyor. Donanım hızlandırmayı açın ya da başka bir tarayıcı deneyin.' : 'Yerleşke yüklenemedi. Bağlantınızı denetleyip sayfayı yenileyin.', { kalici: true });
  }
})();
