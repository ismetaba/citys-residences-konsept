// City's Residences v2 · iç mekân motoru: birinci şahıs yürüme, çarpışma, etkileşim, pişmiş ışık malzemesi, mini harita.
//
//   import { kur } from './ic.js';
//   const motor = await kur({ sahne, kamera, renderer, kapsayici, veriYolu: 'veri/daire-2p1/', matris, ilerleme });
//   motor.gir({ konum: [x, y], yaw, sure });   her karede motor.guncelle(dt);   motor.cik();   motor.yokEt();
//   motor.on.cikis / .etkilesim / .oda         dinleyiciler (atanır)
//
// Çizim döngüsü, sahne ve ton eşleme çağırana aittir. Motor `motor.kok` adlı THREE.Group'u verilen sahneye ekler;
// `matris` (THREE.Matrix4) GLB uzayını (Y yukarı; x = daire x, y = daire z, z = −daire y) dünyaya taşır.
// Konumlar daire ekseninde metredir (x sağa, y çizimde yukarı, z yukarı). yaw radyandır: 0 = +y'ye bakar, saat yönünün tersi artı (Blender kamera dönüşü).
import * as THREE from 'three';
import { zeminKur, izle } from './yol.js';
import { GLTFLoader } from '../lib/jsm/loaders/GLTFLoader.js';

const { Vector3: V3, Matrix4: M4 } = THREE;
const GOZ = 1.62, YARICAP = .25, YURU = 1.6, KOS = 3.2, ERISIM = 2.2, EGIM_SINIR = 1.35, FARE = .0032, DOKUN = .0055;
const SURE = { perde: 1.2, kapi: .9, cekmece: .6, ekran: .5, musluk: .25, isik: .9 };
const sinirla = (v, a, b) => Math.max(a, Math.min(b, v));
const ease = (t) => t * t * (3 - 2 * t);
const yerel = (x, y, z, h = new V3()) => h.set(x, z, -y);              // daire ekseni → GLB ekseni
const radyan = (a) => (Math.abs(a) > 6.3 ? a * Math.PI / 180 : a);    // 90 da 1.57 de kabul
const aciFarki = (a, b) => Math.atan2(Math.sin(b - a), Math.cos(b - a));

/* =================================================== malzeme =================================================== */
const VERT = /* glsl */`
#include <common>
#include <color_pars_vertex>
#include <logdepthbuf_pars_vertex>
varying vec2 vUv0; centroid varying vec2 vUv1; varying vec3 vN; varying vec3 vP;         // centroid: çoklu örneklemede ışık haritası adasının dışına taşmasın (kesikli kenar çizgileri)
#ifdef LM
attribute vec2 uv1;
#endif
void main() {
  #include <color_vertex>
  vUv0 = uv;
  #ifdef LM
  vUv1 = uv1;
  #else
  vUv1 = vec2(0.);
  #endif
  vN = inverseTransformDirection(normalMatrix * normal, viewMatrix);
  vec4 w = modelMatrix * vec4(position, 1.); vP = w.xyz;
  gl_Position = projectionMatrix * viewMatrix * w;
  #include <logdepthbuf_vertex>
}`;
const FRAG = /* glsl */`
#include <common>
#include <color_pars_fragment>
#include <logdepthbuf_pars_fragment>
varying vec2 vUv0; centroid varying vec2 vUv1; varying vec3 vN; varying vec3 vP;         // centroid: çoklu örneklemede ışık haritası adasının dışına taşmasın (kesikli kenar çizgileri)
uniform vec3 renk; uniform float opaklik; uniform float puruz; uniform float metal; uniform float parlak; uniform mat3 dokuDonusum;
uniform float gecis; uniform vec2 pozlama; uniform float yansimaVar; uniform float yakaliyor; uniform vec3 ortAcik; uniform vec3 ortKapali;
uniform samplerCube yansimaAcik; uniform samplerCube yansimaKapali; uniform vec3 kutuAlt; uniform vec3 kutuUst; uniform vec3 sonda; uniform mat4 dunyadan;
uniform vec3 isima; uniform float isimaDurum;
#ifdef DOKU
uniform sampler2D doku;
#endif
#ifdef PURUZ_DOKU
uniform sampler2D puruzDoku;
#endif
#ifdef KABARTI
uniform sampler2D kabarti; uniform vec2 kabartiGuc;
#endif
#ifdef ISIMA_DOKU
uniform sampler2D isimaDoku;
#endif
#ifdef LM
uniform sampler2D lmAcik; uniform sampler2D lmKapali; uniform vec2 lmAzami;
vec3 lmCoz(vec4 v, float azami) {
  #if KODLAMA == 1
  return azami * v.rgb * v.rgb;
  #elif KODLAMA == 3
  vec3 k2 = v.rgb * v.rgb; return azami * k2 / max(1. - k2, .004);
  #elif KODLAMA == 2
  return azami * v.rgb * v.a;
  #else
  return azami * v.rgb;
  #endif
}
#endif
vec3 yansit(vec3 r, float lod) {
  // oda kutusuna göre düzeltilmiş küp yansıması (sonda odasının dışında düz yön)
  vec3 p = (dunyadan * vec4(vP, 1.)).xyz, d = mat3(dunyadan) * r;
  vec3 q = clamp(p, kutuAlt + .02, kutuUst - .02), a = (kutuUst - q) / d, b = (kutuAlt - q) / d, m = max(a, b); float t = min(min(m.x, m.y), m.z);
  lod = mix(lod, max(lod, 4.5), smoothstep(.45, 1.2, length(p - q)));  // sondanın odasından uzak yüzeyde ayrıntı okunmasın
  d = q + d * max(t, 0.) - sonda;
  { vec3 n = normalize(d), x = dFdx(n), y = dFdy(n); lod = max(lod, log2(max(1., .5 * float(textureSize(yansimaAcik, 0).x) * sqrt(max(dot(x, x), dot(y, y))))) + 1.); }
  return mix(textureLod(yansimaKapali, d, lod).rgb, textureLod(yansimaAcik, d, lod).rgb, gecis);
}
void main() {
  #include <logdepthbuf_fragment>
  vec4 taban = vec4(renk, opaklik);
  vec2 tuv = (dokuDonusum * vec3(vUv0, 1.)).xy;
  #ifdef DOKU
  taban *= texture2D(doku, tuv);
  #endif
  #if defined(USE_COLOR) || defined(USE_COLOR_ALPHA)
  taban.rgb *= vColor.rgb;
  #endif
  #ifdef ALFA_KES
  if (taban.a < ALFA_KES) discard;
  taban.a = 1.;
  #endif
  vec3 bak = normalize(cameraPosition - vP);
  vec3 N0 = normalize(vN); if (!gl_FrontFacing) N0 = -N0;
  vec3 N = N0; float pz = puruz, mt = metal;
  #ifdef PURUZ_DOKU
  { vec4 pd = texture2D(puruzDoku, tuv); pz *= pd.g; mt *= pd.b; }
  #endif
  #ifdef KABARTI
  { vec3 k = texture2D(kabarti, tuv).xyz * 2. - 1.; k.xy *= kabartiGuc;
    vec3 q0 = dFdx(vP), q1 = dFdy(vP); vec2 s0 = dFdx(tuv), s1 = dFdy(tuv);
    vec3 q1p = cross(q1, N0), q0p = cross(N0, q0), T = q1p * s0.x + q0p * s1.x, B = q1p * s0.y + q0p * s1.y;
    float det = max(dot(T, T), dot(B, B)), o = det == 0. ? 0. : inversesqrt(det);
    N = normalize(T * (k.x * o) + B * (k.y * o) + N0 * k.z); }
  #endif
  { vec3 a = dFdx(N), b = dFdy(N); pz = sqrt(min(1., pz * pz + min(.35, (dot(a, a) + dot(b, b)) * .5))); }   // piksel içinde dönen normal: parıltı yerine geniş, sönük yansıma
  vec3 E;
  #ifdef LM
  E = mix(lmCoz(texture2D(lmKapali, vUv1), lmAzami.y), lmCoz(texture2D(lmAcik, vUv1), lmAzami.x), gecis);
  #else
  E = mix(ortKapali, ortAcik, gecis) * (.8 + .3 * (mat3(dunyadan) * N).y);
  #endif
  #ifdef KABARTI
  E *= clamp(1. + .8 * dot(N - N0, normalize(bak + 1.5 * N0)), .4, 1.6);
  #endif
  float NV = clamp(dot(N, bak), 0., 1.);
  vec3 F0 = mix(vec3(.04 * parlak), taban.rgb, mt), F = F0 + (max(vec3(1. - pz), F0) - F0) * pow(1. - NV, 5.);
  vec3 cikan = taban.rgb * E * (1. - mt);
  #ifdef CAM
  float camF = .016 + .70 * pow(1. - NV, 5.); cikan = taban.rgb * E * taban.a * .25; taban.a = clamp(taban.a * .5 + camF, 0., 1.);        // sonda henüz çekilmediyse de saydam kalır
  #endif
  if (yansimaVar > .5 && yakaliyor < .5) {
    vec3 ort = mix(ortKapali, ortAcik, gecis); float kapanma = 1.;
    #if defined(LM) && !defined(CAM)
    kapanma = clamp(luminance(E) / max(luminance(ort), 1e-4), 0., 1.2);        // karanlık köşe parlamasın
    #endif
    #ifdef CAM
    vec3 Y = yansit(reflect(-bak, N), max(sqrt(pz) * 6.5, 6.4));        // sondanın parlak çizgileri camda yeri anlamsız iz bırakmasın: yalnız geniş, yumuşak parıltı
    #else
    #ifdef CILA
    vec3 NY = normalize(mix(N0, N, .12));
    #else
    vec3 NY = N;
    #endif
    vec3 Y = yansit(reflect(-bak, NY), sqrt(pz) * 6.5) * kapanma;
    #endif
    #ifdef CAM
    Y /= 1. + luminance(Y) / max(luminance(ort) * 2.5, 1e-4); cikan += Y * camF * .6;
    #else
    Y /= 1. + luminance(Y) * (1. - mt) * .25 / max(luminance(ort), 1e-4);        // boya ve lake: lamba yansıması ince pahta kesik çizgi olmasın
    cikan += Y * F * mix(1. - .88 * smoothstep(.45, .95, pz), 1., mt);        // kumaş ve boya parlamasın
    #endif
  }
  #ifdef TUL
  taban.a = clamp(1. - pow(1. - taban.a, 1. / max(NV, .25)), 0., .985);        // kıvrımın yan yüzü daha örtücü
  #endif
  vec3 is = isima * isimaDurum;
  #ifdef ISIMA_DOKU
  is *= texture2D(isimaDoku, vUv0).rgb;
  #endif
  #ifdef EKRAN
  cikan = cikan * mix(pozlama.y, pozlama.x, gecis) + is;                      // ekran parlaklığı pozlamadan bağımsız
  #else
  cikan = (cikan + is) * mix(pozlama.y, pozlama.x, gecis);
  #endif
  #if defined(SAYDAM) && !defined(CAM)
  cikan *= taban.a;
  #endif
  gl_FragColor = vec4(cikan, taban.a);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

/* =================================================== arayüz =================================================== */
const STIL = `
.crIc{position:absolute;inset:0;pointer-events:none;color:#eef0f2;font:400 .875rem/1.45 var(--ic-yazi,Inter,"Helvetica Neue",system-ui,sans-serif);letter-spacing:.01em;opacity:0;visibility:hidden;transition:opacity .45s,visibility .45s;user-select:none;-webkit-user-select:none;z-index:5}
.crIc.acik{opacity:1;visibility:visible}
.crIc .cam{background:rgba(20,23,28,.58);-webkit-backdrop-filter:blur(10px);backdrop-filter:blur(10px);border-radius:7px}
.crIc .ipucu{position:absolute;top:max(18px,env(safe-area-inset-top));left:50%;transform:translateX(-50%);padding:8px 16px;text-align:center;max-width:min(600px,calc(100% - 32px));box-sizing:border-box;width:max-content;transition:opacity 1.6s}
.crIc .ipucu.soluk{opacity:.72}
.crIc .nokta{position:absolute;left:50%;top:50%;width:5px;height:5px;margin:-2.5px;border-radius:50%;background:#fff;opacity:.75;box-shadow:0 0 3px rgba(0,0,0,.6);transition:transform .16s,opacity .16s}
.crIc.hedefli .nokta{transform:scale(1.9);opacity:1;background:#ffeccb}
.crIc .etiket{position:absolute;left:50%;top:calc(50% + 17px);transform:translateX(-50%);padding:4px 10px;white-space:nowrap;opacity:0;transition:opacity .14s;border-radius:5px}
.crIc.hedefli .etiket{opacity:1}
.crIc .harita{position:absolute;right:max(18px,env(safe-area-inset-right));bottom:max(18px,env(safe-area-inset-bottom));padding:9px 9px 6px}
.crIc .harita canvas{display:block}
.crIc .harita span{display:block;text-align:center;font-size:max(12px,.78rem);margin-top:4px;opacity:.9;min-height:1.45em}
/* yürüme çubuğu: dokunmada sol altta hep görünür, yalnız içinden başlayan dokunuş yürütür */
.crIc .cubuk{position:absolute;left:max(18px,env(safe-area-inset-left));bottom:calc(max(18px,env(safe-area-inset-bottom)) + 58px);width:104px;height:104px;box-sizing:border-box;border-radius:50%;border:1px solid rgba(255,255,255,.42);background:rgba(20,23,28,.3);opacity:.6;display:none;transition:opacity .25s}
.crIc .cubuk.var{display:block}.crIc .cubuk.tut{opacity:1}
.crIc .cubuk i{position:absolute;left:50%;top:50%;width:42px;height:42px;margin:-21px;border-radius:50%;background:rgba(255,255,255,.4)}
/* fareyle ve parmakla: ortadaki nokta gizli, etiket imlecin yanında */
.crIc .ipucu.soluk{opacity:.88}.crIc .ipucu.gitti{opacity:0;transition-duration:.3s}
.crIc:not(.klavye) .nokta{opacity:0}
.crIc:not(.klavye) .etiket{left:0;top:0;transform:translate(var(--ex,0),var(--ey,0));opacity:0;z-index:1}
.crIc.klavye.hedefli .etiket,.crIc.ustunde .etiket{opacity:1}
/* kullanılabilir nesnelerin üstünde sessiz noktalar */
.crIc .sicak{position:absolute;left:0;top:0;width:9px;height:9px;margin:-4.5px;border-radius:50%;background:rgba(255,236,203,.92);box-shadow:0 0 0 4px rgba(255,224,170,.20),0 0 9px rgba(20,14,8,.5);opacity:0;transition:opacity .2s}
.crIc .sicak.var{opacity:.82;transition:opacity .7s}
.crIc .harita{pointer-events:auto;touch-action:none;transform-origin:100% 100%}
.crIc .harita.buyuk{background:rgba(20,23,28,.88);z-index:3;animation:crHarita .2s ease}
@keyframes crHarita{from{transform:scale(.72);opacity:.5}}
.crIc .adlar{position:absolute;left:9px;top:9px;width:0;height:0}
.crIc .adlar i{position:absolute;transform:translate(-50%,-50%);width:max-content;text-align:center;font:500 11px/1.12 var(--ic-yazi,Inter,"Helvetica Neue",system-ui,sans-serif);letter-spacing:0;color:#fffaf2;text-shadow:0 0 2px #14171c,0 0 4px #14171c,0 0 7px #14171c}
.crIc .odalar{position:absolute;left:max(18px,env(safe-area-inset-left));bottom:calc(max(18px,env(safe-area-inset-bottom)) + 54px);display:grid;gap:2px;padding:8px;z-index:3;min-width:230px;box-sizing:border-box;pointer-events:auto;background:rgba(20,23,28,.86)}
.crIc .odalar[hidden]{display:none}
.crIc .odalar button:hover{background:rgba(255,255,255,.09)}.crIc .odalar button[aria-current]{color:#ffd9a0}
.crIc .odalar button{min-height:40px;padding:0 14px;text-align:left;border:0;border-radius:5px;background:none;color:inherit;font:inherit;cursor:pointer}
.crIc .odalar button span{white-space:nowrap}
.crIc button:focus-visible{outline:2px solid #f0c88a;outline-offset:1px}
.crIc .arac{position:absolute;left:max(18px,env(safe-area-inset-left));bottom:max(18px,env(safe-area-inset-bottom));display:flex;padding:0;pointer-events:auto}
.crIc .arac button{min-width:44px;height:44px;padding:0 15px;border:0;background:none;color:inherit;font:inherit;cursor:pointer;border-radius:7px 0 0 7px;transition:background .2s,color .2s}
.crIc .arac button+button{border-left:1px solid rgba(255,255,255,.12);border-radius:0}.crIc .arac button:last-child{border-radius:0 7px 7px 0}
.crIc .arac button:hover,.crIc .kalk:hover{background:rgba(255,255,255,.09)}.crIc .arac button[aria-pressed=true],.crIc .arac button[aria-expanded=true]{color:#ffd9a0}
.crIc .kalk{position:absolute;left:50%;bottom:max(18px,env(safe-area-inset-bottom));transform:translateX(-50%);height:46px;padding:0 24px;border:0;color:inherit;font:inherit;font-size:.95rem;white-space:nowrap;cursor:pointer;pointer-events:auto;background:rgba(20,23,28,.72)}
.crIc .kalk[hidden],.crIc .yardim[hidden]{display:none}
.crIc .yardim{position:absolute;left:max(18px,env(safe-area-inset-left));bottom:calc(max(18px,env(safe-area-inset-bottom)) + 54px);width:min(330px,calc(100% - 36px));box-sizing:border-box;padding:15px 17px;pointer-events:auto;background:rgba(20,23,28,.86);z-index:3}
.crIc .yardim b{display:block;font-weight:600;margin-bottom:7px}.crIc .yardim dl{display:grid;grid-template-columns:auto 1fr;gap:5px 14px;margin:0}.crIc .yardim dt{opacity:.76}.crIc .yardim dd{margin:0}.crIc .yardim hr{border:0;border-top:1px solid rgba(255,255,255,.14);margin:11px 0}
.crIc .durakAd{position:absolute;left:50%;bottom:max(84px,14%);transform:translateX(-50%);padding:9px 20px;font-size:1.08rem;white-space:nowrap;opacity:0;transition:opacity .5s}
.crIc .durakAd.var{opacity:1}
.crIc .kararma{position:absolute;inset:0;background:#0b0f15;opacity:0;z-index:-1}
@media (max-width:700px){.crIc .kalk,.crIc .durakAd{bottom:190px}}
@media (max-width:560px){.crIc .ipucu{font-size:13px;padding:7px 12px}.crIc .arac button{padding:0 12px}}
@media (max-width:480px){.crIc .harita{bottom:calc(max(18px,env(safe-area-inset-bottom)) + 54px)}.crIc .kalk,.crIc .durakAd{bottom:calc(max(18px,env(safe-area-inset-bottom)) + 212px)}.crIc .yardim,.crIc .odalar{bottom:calc(max(18px,env(safe-area-inset-bottom)) + 206px)}.crIc .odalar{right:18px;grid-template-columns:1fr 1fr}.crIc .odalar button{padding:0 8px;min-height:44px}}
@media (max-height:480px){.crIc .yardim{padding:10px 14px;bottom:calc(max(18px,env(safe-area-inset-bottom)) + 50px);font-size:12.5px;width:min(400px,calc(100% - 36px))}.crIc .yardim dl{gap:2px 14px}.crIc .yardim hr{margin:6px 0}.crIc .yardim b{margin-bottom:4px}.crIc .odalar{grid-template-columns:repeat(3,auto);bottom:calc(max(18px,env(safe-area-inset-bottom)) + 50px)}.crIc .odalar button{min-height:44px;padding:0 12px}}
@media (prefers-reduced-motion:reduce){.crIc,.crIc *{transition:none!important}}`;
// ipuçları sırayla: yapılan adım geçer; üçü de yapılınca kaybolur, yardım kartında kalır
const DERS = (d) => [['bak', 'Etrafa bakmak için sürükle'], ['yuru', `Yürümek için yere ${d ? 'dokun' : 'tıkla'}`], ['kullan', `Kullanmak için nesneye ${d ? 'dokun' : 'tıkla'}`]];
const IPUCU_KLAVYE = 'W A S D ya da yön tuşları: yürü ve dön · Shift: hızlı · E: kullan · Esc: dışarı çık';
// oda başına durma noktası: [x, y, yaw, egim]; plan değişir de nokta dolarsa odanın ortasına en yakın boş yer kullanılır
const DURAK = { salon: [7.45, 1.35, -.5, -.05], mutfak: [7.75, 7.0, -1.35, -.06], giris_holu: [6.1, 7.7, 2.95, -.1], koridor: [6.1, 4.9, 1.45, -.05], yatak: [4.3, 3.3, -2.75, -.1], ebeveyn_yatak: [2.75, 3.7, 2.45, -.1], ebeveyn_banyo: [1.75, 7.6, 2.25, -.14], banyo: [3.35, 7.5, -2.2, -.12], balkon: [7.7, -.15, -1.9, -.08] };

/** Dikey görüş açısı: dik ekranda büyür, oda daralmasın. */
export const gorusAci = (oran, taban = 53) => Math.min(taban + 20 * sinirla((1.2 - oran) / .7, 0, 1), Math.atan(.93 / oran) * 360 / Math.PI + (oran < 1.2 ? 99 : 0));

/* =================================================== yükleme: ana iş parçacığını tutmadan ===================================================
   Işık haritaları (4096²) işçide çözülür, şeritler hâlinde gelir ve karelere yayılarak ekran kartına yazılır. */
const kareBekle = () => new Promise((c) => { let b = 0; const f = () => { if (!b) { b = 1; c(); } }; if (!document.hidden) requestAnimationFrame(f); setTimeout(f, document.hidden ? 0 : 120); });
const ISCI = `let x, w, h; onmessage = async ({ data: d }) => { try {
  if (d.blob) { const g = await createImageBitmap(d.blob, { colorSpaceConversion: 'none', premultiplyAlpha: 'none' }); w = g.width; h = g.height; x = new OffscreenCanvas(w, h).getContext('2d', { willReadFrequently: true }); x.drawImage(g, 0, 0);
    const k = new OffscreenCanvas(64, 64).getContext('2d', { willReadFrequently: true }); k.drawImage(g, 0, 0, 64, 64); g.close(); postMessage({ w, h, kucuk: k.getImageData(0, 0, 64, 64).data }); }
  else if (d.son) x = null; else { const n = Math.min(d.n, h - d.y), v = x.getImageData(0, d.y, w, n).data; postMessage({ y: d.y, n, v }, [v.buffer]); } } catch (e) { postMessage({ hata: String(e) }); } };`;
function isciHavuzu(n) {
  const adres = URL.createObjectURL(new Blob([ISCI], { type: 'text/javascript' })), bos = Array.from({ length: n }, () => new Worker(adres)), hepsi = [...bos], sirada = [];
  const sor = (i, m) => new Promise((c, red) => { i.onmessage = ({ data }) => (data.hata ? red(new Error(data.hata)) : c(data)); i.onerror = (e) => red(new Error(e.message || 'işçi açılamadı')); i.postMessage(m); });
  return { al: () => (bos.length ? Promise.resolve(bos.pop()) : new Promise((c) => sirada.push(c))), birak: (i) => { const s = sirada.shift(); if (s) s(i); else bos.push(i); }, sor, kapat() { hepsi.forEach((i) => i.terminate()); URL.revokeObjectURL(adres); } };
}

/* =================================================== kurulum =================================================== */
export async function kur(ayar) {
  const birak = []; try { return await kurIc(ayar, birak); } catch (h) { for (const f of birak.splice(0)) try { f(); } catch {} throw h; }      // yarıda kalan yükleme iz bırakmaz, yeniden denenebilir
}
async function kurIc({ sahne, kamera, renderer, kapsayici, veriYolu, matris = null, gorusAcisi = 53, yakin = .05, derlemeHedefi = null, ses = true, manifest = null, ilerleme = () => {} }, birak) {
  const yol = veriYolu.endsWith('/') ? veriYolu : veriYolu + '/';
  const man = manifest ?? await fetch(yol + 'manifest.json').then((r) => { if (!r.ok) throw new Error(`manifest okunamadı: ${yol}manifest.json (${r.status})`); return r.json(); });
  const on = { cikis() {}, etkilesim() {}, oda() {}, kapat: () => false };          // kapat: sayfanın açık kartı varsa kapatıp true döndürür (Esc önce onu kapatır)
  const azHareket = matchMedia('(prefers-reduced-motion: reduce)');
  const kok = new THREE.Group(); kok.name = 'IC_KOK'; kok.matrixAutoUpdate = false; if (matris) kok.matrix.copy(matris);
  let araT = performance.now(), araSira = Promise.resolve(); const ara = (pay = 5) => (araSira = araSira.then(async () => { if (performance.now() - araT > pay) { await kareBekle(); araT = performance.now(); } }));       // uzun kurulum karelere bölünür
  const birakilir = (x) => { birak.push(() => x.dispose()); return x; };

  /* ---------- yükleme ---------- */
  const haritalar = man.isik?.haritalar ?? [], dokuYukle = new THREE.TextureLoader();
  let biten = 0, glbPay = 0; const bildir = () => ilerleme(.7 * glbPay + .3 * biten / (haritalar.length * 2 || 1)), bitti = (v) => { biten++; bildir(); return v; };
  const havuz = isciHavuzu(Math.min(3, Math.max(1, (navigator.hardwareConcurrency || 4) - 2))); birak.push(() => havuz.kapat());
  const hataYap = (ad, kod, h) => Object.assign(new Error(`ışık haritası ${kod === 'bicim' ? 'çözülemedi' : 'alınamadı'}: ${ad}${h ? ` (${h})` : ''}`), { kod });
  let yukleSira = Promise.resolve();
  async function lmDoku(ad) {
    const b = await fetch(yol + ad).then((r) => { if (!r.ok) throw 0; return r.blob(); }).catch(() => { throw hataYap(ad, 'ag'); }), i = await havuz.al(); let ilk;
    try { ilk = await havuz.sor(i, { blob: b }); } catch (h) { // işçi ya da OffscreenCanvas yoksa bildik yol; o da açamıyorsa tarayıcı biçimi (AVIF) tanımıyordur
      havuz.birak(i); const u = URL.createObjectURL(b); try { const t = birakilir(await dokuYukle.loadAsync(u)); t.flipY = false; t.colorSpace = THREE.NoColorSpace; t.generateMipmaps = false; t.minFilter = THREE.LinearFilter; const c = document.createElement('canvas'); c.width = c.height = 64; const x = c.getContext('2d'); x.drawImage(t.image, 0, 0, 64, 64); t.kucuk = x.getImageData(0, 0, 64, 64).data; return bitti(t); } catch { throw hataYap(ad, 'bicim', h.message); } finally { URL.revokeObjectURL(u); }
    }
    const { w, h } = ilk, t = birakilir(new THREE.DataTexture(null, w, h)); t.colorSpace = THREE.NoColorSpace; t.minFilter = t.magFilter = THREE.LinearFilter; t.source.dataReady = false; t.needsUpdate = true; t.kucuk = ilk.kucuk;
    const once = yukleSira; let serbest; yukleSira = new Promise((c) => { serbest = c; });              // yazma tek sırada: karede birkaç şerit
    try { await seritYaz(i, t, w, h, once); } finally { serbest(); havuz.birak(i); } return bitti(t);
  }
  /** İşçideki görüntüyü şerit şerit, karelere yayarak dokuya yazar. */
  async function seritYaz(i, t, w, h, once) {
    const SERIT = Math.max(64, Math.round(5.3e5 / w)); let s = havuz.sor(i, { y: 0, n: SERIT }); await once; await ara(3); renderer.initTexture(t); const yer = new THREE.Vector2(), mip = t.generateMipmaps; t.generateMipmaps = false;
    for (let y = 0; y < h; y += SERIT) { const q = await s, son = y + SERIT >= h; if (!son) s = havuz.sor(i, { y: y + SERIT, n: SERIT }); await ara(4); if (son) t.generateMipmaps = mip; const d = new THREE.DataTexture(q.v, w, q.n); renderer.copyTextureToTexture(d, t, null, yer.set(0, y)); d.image = null; }
    i.postMessage({ son: 1 });
  }
  // GLB'nin görüntüleri ve ağları tek karede açılmasın: her biri sırasını bekler
  const glbOku = new GLTFLoader(); glbOku.pluginCallbacks.unshift((parser) => ({ name: 'CRV_SIRA', loadMesh: (i) => ara(6).then(() => parser.loadMesh(i)), loadTexture: (i) => ara(4).then(() => { const t = parser.json.textures[i]; return parser.loadTextureImage(i, t.extensions?.EXT_texture_webp?.source ?? t.source, parser.textureLoader); }) }));
  const [gltf, lm] = await Promise.all([
    // sıkıştırarak yollayan sunucuda e.total sıkıştırılmış boydur, e.loaded ise açılmış bayt sayar: gerçek boy manifestten alınır
    glbOku.loadAsync(yol + man.glb, (e) => { const tam = Math.max(e.total || 0, man.olcum?.bayt?.glb || 0); if (tam) { glbPay = Math.min(1, e.loaded / tam); bildir(); } }),
    Promise.all(haritalar.map(async (h) => { const [acik, kapali] = await Promise.all([lmDoku(h.acik), lmDoku(h.kapali)]); return { acik, kapali }; })),
  ]); await ara(0);
  const kod = man.isik?.kodlama ?? {}, kodAd = String(typeof kod === 'string' ? kod : kod.tur ?? kod.bicim ?? kod.tip ?? kod.ad ?? '').toLowerCase();
  const KODLAMA = /reinhard/.test(kodAd) ? 3 : /kok|sqrt/.test(kodAd) ? 1 : /rgbm/.test(kodAd) ? 2 : 0;
  // kok: L = lmax·v² · rgbm: L = lmax·v·a · reinhard-karekok: L = k·v²/(1 − v²) · bilinmeyen: L = lmax·v
  // lmax (reinhard'da k) sayı olabilir, {acik, kapali} olabilir, harita başına yazılmış olabilir
  const azami = (i, durum) => { for (const k of [haritalar[i]?.lmax, haritalar[i]?.k, kod.lmax, kod.k, kod.azami, kod.max]) { const v = k && typeof k === 'object' ? (Array.isArray(k) ? k[i] : k[durum]) : k; if (Number.isFinite(v)) return v; if (v && Number.isFinite(v[durum])) return v[durum]; } return 1; };
  const cozumle = (v, m, a = 1) => (KODLAMA === 3 ? m * v * v / Math.max(1 - v * v, .004) : KODLAMA === 1 ? m * v * v : KODLAMA === 2 ? m * v * a : m * v);

  // ışık haritasının ortalaması: ışık haritası olmayan nesnelerin ortam ışığı
  const ortalama = (durum) => {
    const top = [0, 0, 0]; let n = 0;
    lm.forEach((h, i) => { const d = h[durum].kucuk; for (let k = 0; k < d.length; k += 4) if (d[k] + d[k + 1] + d[k + 2] > 9) { n++; for (let j = 0; j < 3; j++) top[j] += cozumle(d[k + j] / 255, azami(i, durum), d[k + 3] / 255); } });
    return n ? new V3(...top.map((v) => v / n)) : durum === 'acik' ? new V3(.8, .62, .45) : new V3(.06, .08, .13);
  };
  const siyahKup = birakilir(new THREE.CubeTexture(Array.from({ length: 6 }, () => { const c = document.createElement('canvas'); c.width = c.height = 1; return c; }))); siyahKup.needsUpdate = true;
  const poz = man.pozlama ?? man.isik?.pozlama ?? 1, pozTaban = typeof poz === 'number' ? [poz, poz] : [poz.acik ?? 1, poz.kapali ?? 1]; let pozCarpan = 1;        // durum başına pozlama
  const ortak = { gecis: { value: 1 }, pozlama: { value: new THREE.Vector2(...pozTaban) }, yakaliyor: { value: 0 }, ortAcik: { value: ortalama('acik') }, ortKapali: { value: ortalama('kapali') }, dunyadan: { value: new M4() } };
  const SABIT = { value: 1 };

  function malzemeYap(m, tur, lmSira, isimaDurum, sondasi) {
    const fon = tur === 'PERDE' && /fon/i.test(m.name), saydam = !fon && (m.transparent || m.opacity < 1 || tur === 'CAM' || tur === 'PERDE'), d = {}, u = { ...ortak, ...sondasi.u, isimaDurum };
    u.renk = { value: m.color?.clone() ?? new THREE.Color(1, 1, 1) }; u.opaklik = { value: m.opacity }; u.puruz = { value: m.roughness ?? .8 }; u.metal = { value: m.metalness ?? 0 }; u.parlak = { value: m.specularIntensity ?? 1 };
    u.isima = { value: (m.emissive ?? new THREE.Color(0)).clone().multiplyScalar(m.emissiveIntensity ?? 1) }; u.dokuDonusum = { value: new THREE.Matrix3() };
    const doku = (ad, tanim, t) => { if (!t) return; d[tanim] = 1; u[ad] = { value: t }; t.anisotropy = Math.min(16, renderer.capabilities.getMaxAnisotropy()); };
    doku('doku', 'DOKU', m.map); doku('puruzDoku', 'PURUZ_DOKU', m.roughnessMap); if (m.normalMap && /ceviz/.test(m.name)) d.CILA = 1;                  // koyu cila: kabartı dokusunun sıkıştırma kareleri yansımada noktalı iz bırakıyordu
    doku('kabarti', 'KABARTI', m.normalMap); doku('isimaDoku', 'ISIMA_DOKU', m.emissiveMap);
    const t = m.map ?? m.normalMap ?? m.roughnessMap; if (t) { t.updateMatrix(); u.dokuDonusum.value.copy(t.matrix); }
    if (m.normalMap) u.kabartiGuc = { value: m.normalScale.clone() };
    if (lm[lmSira]) { d.LM = 1; d.KODLAMA = KODLAMA; u.lmAcik = { value: lm[lmSira].acik }; u.lmKapali = { value: lm[lmSira].kapali }; u.lmAzami = { value: new THREE.Vector2(azami(lmSira, 'acik'), azami(lmSira, 'kapali')) }; }
    if (tur === 'CAM') { d.CAM = 1; u.puruz.value = Math.min(u.puruz.value, .08); if (m.opacity >= .99) u.opaklik.value = .06; }
    if (tur === 'TUL') d.TUL = 1; if (tur === 'EKRAN') d.EKRAN = 1;
    if (tur === 'PERDE') { d.TUL = 1; if (m.opacity >= .99 && !m.map) u.opaklik.value = .74; }
    if (saydam) d.SAYDAM = 1; if (m.alphaTest > 0) d.ALFA_KES = m.alphaTest.toFixed(3);
    const s = new THREE.ShaderMaterial({ name: m.name, vertexShader: VERT, fragmentShader: FRAG, uniforms: u, defines: d, side: tur === 'PERDE' ? THREE.DoubleSide : m.side, transparent: saydam, depthWrite: !saydam, vertexColors: m.vertexColors, fog: false });
    if (saydam) { s.blending = THREE.CustomBlending; s.blendSrc = THREE.OneFactor; s.blendDst = THREE.OneMinusSrcAlphaFactor; s.blendSrcAlpha = THREE.OneFactor; s.blendDstAlpha = THREE.OneMinusSrcAlphaFactor; }
    return birakilir(s);
  }

  /* ---------- odalar ve oda başına yansıma sondası ---------- */
  const odalar = (man.odalar ?? []).map((o) => { const x = o.cokgen.map((p) => p[0]), y = o.cokgen.map((p) => p[1]); return { ad: o.etiket?.tr ?? o.etiket ?? o.ad?.tr ?? o.ad, anahtar: String(o.ad?.tr ?? o.ad ?? ''), m2: o.m2 ?? null, cokgen: o.cokgen, k: [Math.min(...x), Math.min(...y), Math.max(...x), Math.max(...y)] }; });
  const SINIR = odalar.length ? odalar.reduce((a, o) => [Math.min(a[0], o.k[0]), Math.min(a[1], o.k[1]), Math.max(a[2], o.k[2]), Math.max(a[3], o.k[3])], [1e9, 1e9, -1e9, -1e9]) : [-1e9, -1e9, 1e9, 1e9];
  const icinde = (c, x, y) => { let s = false; for (let i = 0, j = c.length - 1; i < c.length; j = i++) if ((c[i][1] > y) !== (c[j][1] > y) && x < (c[j][0] - c[i][0]) * (y - c[i][1]) / (c[j][1] - c[i][1]) + c[i][0]) s = !s; return s; };
  const odaBul = (x, y) => odalar.find((o) => icinde(o.cokgen, x, y)) ?? null;
  const uzakK = (k, x, y) => Math.hypot(Math.max(k[0] - x, 0, x - k[2]), Math.max(k[1] - y, 0, y - k[3]));
  const sondalar = (odalar.length ? odalar : [{ ad: 'oda', anahtar: '', k: SINIR[0] > -1e8 ? SINIR : [-5, -5, 5, 5] }]).map((o) => {
    const k = o.k, v = man.isik?.sonda, p = v && o.cokgen && icinde(o.cokgen, v[0], v[1]) ? v : [(k[0] + k[2]) / 2, (k[1] + k[3]) / 2, 1.5];
    if (o.cokgen && !icinde(o.cokgen, p[0], p[1])) { let en = 1e9; const m = [p[0], p[1]]; for (let x = k[0] + .3; x < k[2]; x += .2) for (let y = k[1] + .3; y < k[3]; y += .2) { const u = Math.hypot(x - m[0], y - m[1]); if (u < en && icinde(o.cokgen, x, y)) { en = u; p[0] = x; p[1] = y; } } }
    return { oda: o, kup: null, yedek: null, u: { yansimaVar: { value: 0 }, yansimaAcik: { value: siyahKup }, yansimaKapali: { value: siyahKup }, kutuAlt: { value: new V3(k[0], 0, -k[3]) }, kutuUst: { value: new V3(k[2], man.tavan ?? 2.8, -k[1]) }, sonda: { value: yerel(p[0], p[1], p[2]) } } };
  });
  // nesnenin sondası: düğüm adındaki oda (S_salon_…), yoksa kutusunun ortasındaki ya da en yakınındaki oda
  const sondaSirali = [...sondalar].sort((a, b) => String(b.oda.anahtar).length - String(a.oda.anahtar).length);
  const sondaBul = (x, y) => sondalar.find((s) => s.oda.cokgen && icinde(s.oda.cokgen, x, y)) ?? sondalar.reduce((a, s) => (/balkon/i.test(s.oda.anahtar) ? a : !a || uzakK(s.oda.k, x, y) < uzakK(a.oda.k, x, y) ? s : a), null) ?? sondalar[0];

  /* ---------- düğümler ---------- */
  const model = gltf.scene; kok.add(model); kok.updateMatrixWorld(true);
  const adaGore = new Map(), agTuru = new Map(); const temiz = (s) => THREE.PropertyBinding.sanitizeNodeName(String(s));
  model.traverse((o) => { for (const a of [o.name, o.userData?.name]) if (a && !adaGore.has(temiz(a))) adaGore.set(temiz(a), o); });
  const onek = (o) => { for (let p = o; p && p !== model.parent; p = p.parent) { const m = /^(S|E|CAM|PERDE|EKRAN|ISIK)_/.exec(p.name); if (m) return m[1]; } return 'S'; };
  const ekranDurum = new Map(), yapilan = new Map(), eskiMalz = new Set(), camlar = [], perdeAglari = [], kureler = [];
  const agKutu = new THREE.Box3(), kokTers = kok.matrixWorld.clone().invert();
  function agSondasi(o) { const s = sondaSirali.find((q) => q.oda.anahtar && o.name.startsWith(`S_${q.oda.anahtar}_`)); if (s) return s; o.geometry.computeBoundingBox(); agKutu.copy(o.geometry.boundingBox).applyMatrix4(new M4().multiplyMatrices(kokTers, o.matrixWorld)); return sondaBul((agKutu.min.x + agKutu.max.x) / 2, -(agKutu.min.z + agKutu.max.z) / 2); }
  const ekranKoku = (o) => { let e = null; for (let p = o; p && p !== model; p = p.parent) if (/^EKRAN_/.test(p.name)) e = p; return e; };
  const aglarHepsi = []; model.traverse((o) => o.isMesh && aglarHepsi.push(o)); await ara();
  for (const o of aglarHepsi) { await ara();
    const tur = onek(o), sondasi = agSondasi(o); agTuru.set(o, tur); birak.push(() => o.geometry.dispose());
    let durum = ortak.gecis; if (tur === 'EKRAN') { const k = ekranKoku(o); if (!ekranDurum.has(k)) ekranDurum.set(k, { value: 0 }); durum = ekranDurum.get(k); }
    const cevir = (m) => {
      const tur = m.transmission > .5 || m.userData.tur === 'cam' ? 'CAM' : m.userData.tur === 'tul' && agTuru.get(o) !== 'PERDE' ? 'TUL' : agTuru.get(o);              // geçirgen Blender camı (duşakabin, balkon kapısı) da cam sayılır
      eskiMalz.add(m); const sira = o.geometry.attributes.uv1 ? m.userData.lm ?? o.userData.lm : undefined, d = m.userData.sabit ? SABIT : durum;
      const an = [m.uuid, tur, sira, tur === 'EKRAN' ? ekranKoku(o).uuid : '', sondalar.indexOf(sondasi)].join(); if (!yapilan.has(an)) yapilan.set(an, malzemeYap(m, tur, sira, d, sondasi)); return yapilan.get(an);
    };
    o.material = Array.isArray(o.material) ? o.material.map(cevir) : cevir(o.material); o.castShadow = o.receiveShadow = false;
    if (tur === 'CAM') camlar.push(o); if (tur === 'PERDE') perdeAglari.push(o); if ([o.material].flat().some((m) => m.name === 'MA_cam_seffaf')) kureler.push(o);
  }
  for (const m of eskiMalz) { for (const k of ['map', 'roughnessMap', 'normalMap', 'emissiveMap', 'metalnessMap', 'aoMap']) if (m[k]) birakilir(m[k]); m.dispose(); }

  /* ---------- tül: önce yalnız derinlik, sonra renk. Toplanmış kıvrımlar üst üste binince üçgen sırası testere dişi yapar; böylece yalnız en öndeki kat görünür ---------- */
  const onGecisler = [];
  for (const o of perdeAglari.filter((q) => [q.material].flat().every((m) => m.transparent))) { const m = birakilir([o.material].flat()[0].clone()); m.uniforms = [o.material].flat()[0].uniforms; m.colorWrite = false; m.depthWrite = true; m.blending = THREE.NoBlending; const a = new THREE.Mesh(o.geometry, m); a.name = 'TUL_DERINLIK'; o.add(a); a.updateMatrixWorld(true); onGecisler.push(a); }

  /* ---------- aynalar: düzlem yansıması, odanın o anki hâli (ışık, kapı, su) ---------- */
  const aynalar = aglarHepsi.filter((o) => [o.material].flat().some((m) => /^AYNA_/.test(m.name))).map((o) => {
    const g = o.geometry, P = g.attributes.position, N = g.attributes.normal, m = new M4().multiplyMatrices(kokTers, o.matrixWorld), k = new THREE.Box3(), v = new V3(), n = new V3(); for (let i = 0; i < P.count; i++) { k.expandByPoint(v.fromBufferAttribute(P, i).applyMatrix4(m)); n.add(v.fromBufferAttribute(N, i).transformDirection(m)); } n.normalize();
    const u = { tA: { value: null }, uM: { value: new M4() }, uVar: { value: 0 }, ...ortak }, mat = birakilir(new THREE.ShaderMaterial({ name: 'AYNA', uniforms: u, side: THREE.DoubleSide, vertexShader: 'uniform mat4 uM; varying vec4 vA; void main(){ vec4 w = modelMatrix * vec4(position, 1.); vA = uM * w; gl_Position = projectionMatrix * viewMatrix * w; }',
      fragmentShader: 'uniform sampler2D tA; uniform float uVar, gecis, yakaliyor; uniform vec2 pozlama; uniform vec3 ortAcik, ortKapali; varying vec4 vA; void main(){ vec3 b = mix(ortKapali, ortAcik, gecis) * mix(pozlama.y, pozlama.x, gecis) * .35; gl_FragColor = vec4(uVar > .5 && yakaliyor < .5 ? texture2DProj(tA, vA).rgb * vec3(.90, .925, .92) : b, 1.); }' }));
    o.material = mat; const c = k.getCenter(new V3()), nokta = [c.clone()]; for (const a of [.1, .9]) for (const b of [.1, .9]) nokta.push(new V3(Math.abs(n.x) > .5 ? c.x : k.min.x + (k.max.x - k.min.x) * a, k.min.y + (k.max.y - k.min.y) * b, Math.abs(n.z) > .5 ? c.z : k.min.z + (k.max.z - k.min.z) * a)); return { o, n, c, k, u, nokta, rt: null, kam: new THREE.PerspectiveCamera(), gor: false, say: 0 };
  });

  const tersKok = new M4(), gm = new M4(), gv = new V3(), gv2 = new V3();
  // düğümün daire eksenindeki köşeleri üzerinde gezer
  const koseler = (o, f) => o.traverse((c) => { if (!c.isMesh) return; const p = c.geometry.attributes.position; gm.multiplyMatrices(tersKok, c.matrixWorld); for (let i = 0; i < p.count; i++) { gv.fromBufferAttribute(p, i).applyMatrix4(gm); f(gv.x, -gv.z, gv.y); } });
  const kutusu = (o) => { const k = [1e9, 1e9, 1e9, -1e9, -1e9, -1e9]; koseler(o, (x, y, z) => { k[0] = Math.min(k[0], x); k[1] = Math.min(k[1], y); k[2] = Math.min(k[2], z); k[3] = Math.max(k[3], x); k[4] = Math.max(k[4], y); k[5] = Math.max(k[5], z); }); return k; };
  tersKok.copy(kok.matrixWorld).invert();

  /* ---------- çarpışma verisi, odalar ---------- */
  const duvarlar = (man.carpisma ?? []).map((c) => [Math.min(c[0], c[2]), Math.min(c[1], c[3]), Math.max(c[0], c[2]), Math.max(c[1], c[3])]);

  /* ---------- görüş engeli: sabit üçgenler 0,25 m'lik ızgarada (birleşik büyük ağda ışın atmak ucuz kalsın) ---------- */
  const izgara = await (async () => {
    const uc = []; const HC = .25;
    for (const c of aglarHepsi) { if (agTuru.get(c) !== 'S') continue; await ara(); const g = c.geometry, p = g.attributes.position, ix = g.index, n = ix ? ix.count : p.count, yer = new Float32Array(p.count * 3); gm.multiplyMatrices(tersKok, c.matrixWorld);
      for (let i = 0; i < p.count; i++) { gv.fromBufferAttribute(p, i).applyMatrix4(gm); yer[i * 3] = gv.x; yer[i * 3 + 1] = -gv.z; yer[i * 3 + 2] = gv.y; } uc.push([yer, ix, n, /_K_|_MA_tas_tugla_/.test(c.name) ? 1 : 0]); }
    let X0 = 1e9, Y0 = 1e9, X1 = -1e9, Y1 = -1e9, say = 0;
    for (const [y, , n] of uc) { say += n / 3; for (let i = 0; i < y.length; i += 3) { X0 = Math.min(X0, y[i]); X1 = Math.max(X1, y[i]); Y0 = Math.min(Y0, y[i + 1]); Y1 = Math.max(Y1, y[i + 1]); } }
    if (!say) return { vur: () => Infinity, uzaklik: (p, r) => r, say: 0 };
    const W = Math.floor((X1 - X0) / HC) + 1, D = Math.floor((Y1 - Y0) / HC) + 1, T = new Float32Array(say * 9), YAPI = new Uint8Array(say); let t = 0, vurulan = -1;
    for (const [y, ix, n, yapi] of uc) { await ara(); if (yapi) YAPI.fill(1, t / 9, t / 9 + n / 3); for (let i = 0; i < n; i++) { const v = (ix ? ix.getX(i) : i) * 3; T[t++] = y[v]; T[t++] = y[v + 1]; T[t++] = y[v + 2]; } }
    const bas = new Uint32Array(W * D + 1), gez = async (f) => { for (let i = 0; i < say; i++) { if (i % 20000 === 0) await ara(); const o = i * 9, a = Math.floor((Math.min(T[o], T[o + 3], T[o + 6]) - X0) / HC), b = Math.floor((Math.max(T[o], T[o + 3], T[o + 6]) - X0) / HC), c = Math.floor((Math.min(T[o + 1], T[o + 4], T[o + 7]) - Y0) / HC), d = Math.floor((Math.max(T[o + 1], T[o + 4], T[o + 7]) - Y0) / HC); for (let y = c; y <= d; y++) for (let x = a; x <= b; x++) f(y * W + x, i); } };
    await gez((h) => bas[h + 1]++); for (let i = 0; i < W * D; i++) bas[i + 1] += bas[i]; const liste = new Uint32Array(bas[W * D]), yaz = bas.slice(); await gez((h, i) => { liste[yaz[h]++] = i; });
    const vur = (o, d, uz) => { // en yakın çarpma uzaklığı
      let en = uz, son = -1; const adim = .05; vurulan = -1;
      for (let s = 0; s <= en + adim; s += adim) { const x = Math.floor((o[0] + d[0] * s - X0) / HC), y = Math.floor((o[1] + d[1] * s - Y0) / HC); if (x < 0 || y < 0 || x >= W || y >= D) continue; const h = y * W + x; if (h === son) continue; son = h;
        for (let k = bas[h]; k < bas[h + 1]; k++) { const q = liste[k] * 9, ax = T[q], ay = T[q + 1], az = T[q + 2], e1x = T[q + 3] - ax, e1y = T[q + 4] - ay, e1z = T[q + 5] - az, e2x = T[q + 6] - ax, e2y = T[q + 7] - ay, e2z = T[q + 8] - az;
          const px = d[1] * e2z - d[2] * e2y, py = d[2] * e2x - d[0] * e2z, pz = d[0] * e2y - d[1] * e2x, det = e1x * px + e1y * py + e1z * pz; if (Math.abs(det) < 1e-10) continue; const f = 1 / det, tx = o[0] - ax, ty = o[1] - ay, tz = o[2] - az, u = (tx * px + ty * py + tz * pz) * f; if (u < 0 || u > 1) continue;
          const qx = ty * e1z - tz * e1y, qy = tz * e1x - tx * e1z, qz = tx * e1y - ty * e1x, v = (d[0] * qx + d[1] * qy + d[2] * qz) * f; if (v < 0 || u + v > 1) continue; const r = (e2x * qx + e2y * qy + e2z * qz) * f; if (r > .01 && r < en) { en = r; vurulan = liste[k]; } } }
      return en < uz ? en : Infinity;
    };
    /** noktanın en yakın sabit yüzeye uzaklığı (en çok r) */
    const uzaklik = (p, r) => { let en = r * r; const a = [0, 0, 0], X = (v) => Math.floor((v - X0) / HC), Yy = (v) => Math.floor((v - Y0) / HC), ic = (u, v) => u[0] * v[0] + u[1] * v[1] + u[2] * v[2];
      for (let y = Math.max(0, Yy(p[1] - r)); y <= Math.min(D - 1, Yy(p[1] + r)); y++) for (let x = Math.max(0, X(p[0] - r)); x <= Math.min(W - 1, X(p[0] + r)); x++) for (let k = bas[y * W + x]; k < bas[y * W + x + 1]; k++) { const q = liste[k] * 9; for (let j = 0; j < 3; j++) a[j] = T[q + j]; const b = [T[q + 3] - a[0], T[q + 4] - a[1], T[q + 5] - a[2]], c = [T[q + 6] - a[0], T[q + 7] - a[1], T[q + 8] - a[2]], d = [p[0] - a[0], p[1] - a[1], p[2] - a[2]];
        const bb = ic(b, b), bc = ic(b, c), cc = ic(c, c), db = ic(d, b), dc = ic(d, c), n = bb * cc - bc * bc; let v = n > 1e-14 ? (cc * db - bc * dc) / n : -1, w = n > 1e-14 ? (bb * dc - bc * db) / n : -1; const u2 = (v, w) => { const e = [d[0] - b[0] * v - c[0] * w, d[1] - b[1] * v - c[1] * w, d[2] - b[2] * v - c[2] * w]; return ic(e, e); };
        if (v >= 0 && w >= 0 && v + w <= 1) en = Math.min(en, u2(v, w)); else { const s = sinirla(db / (bb || 1), 0, 1), t = sinirla(dc / (cc || 1), 0, 1), f = [c[0] - b[0], c[1] - b[1], c[2] - b[2]], g = [d[0] - b[0], d[1] - b[1], d[2] - b[2]], z = sinirla(ic(g, f) / (ic(f, f) || 1), 0, 1); en = Math.min(en, u2(s, 0), u2(0, t), u2(1 - z, z)); } }
      return Math.sqrt(en); };
    return { vur, say, uzaklik, /** son ışının vurduğu yüzey yapı mı (duvar, tavan, döşeme, doğrama), eşya mı */ get yapi() { return vurulan >= 0 && !!YAPI[vurulan]; } };
  })();

  /* ---------- akan su ---------- */
  const suZaman = { value: 0 };
  function suYap(o, s) {
    const dus = o.boy > 1, g = new THREE.Group(), T = { value: 0 }, u = { ...ortak, ...s.u, uZaman: suZaman, uAkis: T, uBoy: { value: o.boy }, uR: { value: dus ? .0011 : .0062 } }; g.userData.akis = T;
    const NOYZ = 'float h1(float p){ p = fract(p * .1031); p *= p + 33.33; return fract(p * (p + p)); } float n1(float x){ float i = floor(x), f = fract(x); return mix(h1(i), h1(i + 1.), f * f * (3. - 2. * f)); }';
    const ORT = 'uniform samplerCube yansimaAcik, yansimaKapali; uniform float gecis; uniform vec2 pozlama; uniform vec3 ortAcik, ortKapali; uniform mat4 dunyadan; vec3 cevre(vec3 d, float l){ d = mat3(dunyadan) * d; return mix(textureLod(yansimaKapali, d, l).rgb, textureLod(yansimaAcik, d, l).rgb, gecis); }';
    const mat = (vs, fs) => birakilir(new THREE.ShaderMaterial({ uniforms: u, vertexShader: vs, fragmentShader: fs, transparent: true, depthWrite: false, fog: false, side: THREE.DoubleSide, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor, blendSrcAlpha: THREE.OneFactor, blendDstAlpha: THREE.OneMinusSrcAlphaFactor }));
    const ekle = (geo, m, ad) => { const a = new THREE.Mesh(birakilir(geo), m); a.name = ad; a.frustumCulled = false; a.renderOrder = 3; g.add(a); return a; };
    const cog = (taban, n, f) => { const q = new THREE.InstancedBufferGeometry(); q.index = taban.index; q.attributes.position = taban.attributes.position; q.instanceCount = n; const v = new Float32Array(n * 3); for (let i = 0; i < n; i++) v.set(f(i), i * 3); q.setAttribute('ofs', new THREE.InstancedBufferAttribute(v, 3)); return q; };
    // tel: aşağı indikçe incelir, yüzeyi kırılır, kenarı çevreyi yansıtır; duşta çok sayıda ince ve damlalara bölünen tel
    ekle(cog(new THREE.CylinderGeometry(1, 1, 1, dus ? 5 : 14, dus ? 10 : 40, true).translate(0, -.5, 0), dus ? 64 : 1, (i) => (dus ? [Math.sqrt((i + .5) / 64) * .092 * Math.cos(i * 2.39996), Math.sqrt((i + .5) / 64) * .092 * Math.sin(i * 2.39996), i * 7.31 + 1] : [0, 0, 1])), mat(
      `attribute vec3 ofs; varying vec3 vN2, vP2; varying float vS, vT, vA; uniform float uZaman, uAkis, uBoy, uR; ${NOYZ}
      void main(){ float s = -position.y, y = s * uBoy * uAkis; vS = y; vT = ofs.z; vA = atan(position.z, position.x); float r = uR * mix(1., .62, sqrt(clamp(y / max(uBoy, .25), 0., 1.)));
        r *= 1. + .16 * smoothstep(.02, .14, y) * (sin(y * 118. - uZaman * 41. + ofs.z) * .6 + sin(y * 61. - uZaman * 27. + vA * 2.) * .7);
        vec2 sal = vec2(n1(uZaman * 7. + ofs.z - y * 5.) - .5, n1(uZaman * 6. + 31. + ofs.z - y * 6.) - .5) * ${dus ? '.004' : '.0022'} * smoothstep(0., .3, y); vec2 yay = ofs.xy * (1. + ${dus ? '.16' : '0.'} * y);
        vec4 w = modelMatrix * vec4(position.x * r + yay.x + sal.x, -y, position.z * r + yay.y + sal.y, 1.); vP2 = w.xyz; vN2 = mat3(modelMatrix) * normalize(vec3(position.x, .10 * sin(y * 118. - uZaman * 41. + ofs.z), position.z)); gl_Position = projectionMatrix * viewMatrix * w; }`,
      `varying vec3 vN2, vP2; varying float vS, vT, vA; uniform float uZaman, uBoy, uAkis; ${NOYZ} ${ORT}
      void main(){ vec3 V = normalize(cameraPosition - vP2), N = normalize(vN2); if (dot(N, V) < 0.) N = -N; float nv = dot(N, V), k = pow(1. - nv, 2.2);
        float par = smoothstep(.62, .95, n1(vS * ${dus ? '34.' : '52.'} - uZaman * ${dus ? '46.' : '34.'} + vT * 3. + floor(vA * 1.6) * 5.7)), op = ${dus ? '(.25 + .75 * smoothstep(.35, .6, n1(vS * 13. - uZaman * 40. + vT * 9.))) * mix(1., .55, vS / uBoy)' : '1.'};
        vec3 I = mix(ortKapali, ortAcik, gecis), c = cevre(reflect(-V, N), 1.5) * (.07 + .75 * k) + cevre(refract(-V, N, .75), 3.) * .10 + I * par * ${dus ? '.9' : '1.25'};
        float a = (${dus ? '.16' : '.30'} + ${dus ? '.34' : '.62'} * k) * op;${dus ? '' : ' a = .30 + .62 * smoothstep(.15, .75, k); c = c * mix(1., .5, smoothstep(.2, .8, k)) + I * .06;'} gl_FragColor = vec4(c * op * mix(pozlama.y, pozlama.x, gecis), a); }`), 'SU_TEL');
    // tabanda halkalar
    const d = ekle(new THREE.CircleGeometry(dus ? .17 : .034, 40).rotateX(-Math.PI / 2), mat(`varying vec2 vQ; varying vec3 vP2; uniform float uBoy; void main(){ vQ = position.xz; vec4 w = modelMatrix * vec4(position, 1.); vP2 = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }`,
      `varying vec2 vQ; varying vec3 vP2; uniform float uZaman, uAkis; ${NOYZ} ${ORT} float hal(vec2 q, float z, float R){ float r = length(q), f = fract(z), c = f * R; return exp(-pow((r - c) / (R * .07), 2.)) * (1. - f) * (1. - f) * step(r, R); }
      void main(){ float R = ${dus ? '.17' : '.034'}, h = 0.; ${dus ? 'for (int i = 0; i < 9; i++) { float s = float(i) * 3.7, z = uZaman * 2.6 + h1(s) * 5., b = floor(z); vec2 m = (vec2(h1(b + s), h1(b + s + 9.)) - .5) * .2; h += hal(vQ - m, z, .05); }' : 'for (int i = 0; i < 3; i++) h += hal(vQ, uZaman * 3.1 + float(i) / 3., R); h *= .75 + .5 * n1(atan(vQ.y, vQ.x) * 3. + uZaman * 9.);'}
        float r = length(vQ), film = (1. - smoothstep(R * .3, R, r)); vec3 V = normalize(cameraPosition - vP2), N = normalize(vec3(vQ.x / R * h * .5, 1., vQ.y / R * h * .5)); vec3 c = cevre(reflect(-V, N), 2.) * (.05 + .30 * h) * film + mix(ortKapali, ortAcik, gecis) * h * ${dus ? '.16' : '.42'}; float t = smoothstep(.9, 1., uAkis); gl_FragColor = vec4(c * t * mix(pozlama.y, pozlama.x, gecis), (${dus ? '.05 * film + .14 * h' : '.10 * film + .30 * h'}) * t); }`), 'SU_HALKA'); d.position.y = -o.boy + .004;
    // sıçrayan damlalar
    const n = dus ? 46 : 9, dm = ekle(cog(new THREE.PlaneGeometry(1, 1), n, (i) => { const a = i * 2.39996, r = dus ? Math.sqrt((i + .5) / n) * .12 : .001; return [Math.cos(a) * r, Math.sin(a) * r, i * 1.618 + .3]; }), mat(
      `attribute vec3 ofs; varying vec2 vQ; uniform float uZaman; ${NOYZ} void main(){ float z = uZaman * (2.4 + h1(ofs.z) * 1.6) + ofs.z * 3., b = floor(z), f = fract(z), a = h1(b + ofs.z * 7.) * 6.283, v = ${dus ? '.05' : '.026'} * (.4 + h1(b + ofs.z)); vQ = position.xy * 2.;
        vec3 p = vec3(ofs.x + cos(a) * v * f, ${dus ? '.05' : '.016'} * (.35 + h1(b * 3. + ofs.z)) * 4. * f * (1. - f), ofs.y + sin(a) * v * f); vec4 w = viewMatrix * modelMatrix * vec4(p, 1.); w.xy += position.xy * ${dus ? '.0034' : '.0021'} * (.5 + h1(b + 5.)) ; gl_Position = projectionMatrix * w; }`,
      `varying vec2 vQ; uniform float uAkis, gecis; uniform vec2 pozlama; uniform vec3 ortAcik, ortKapali; void main(){ float r = dot(vQ, vQ); if (r > 1.) discard; float t = smoothstep(.95, 1., uAkis), h = exp(-dot(vQ - vec2(-.3, .4), vQ - vec2(-.3, .4)) * 9.); gl_FragColor = vec4(mix(ortKapali, ortAcik, gecis) * (.10 + .25 * r + 1.1 * h) * t * mix(pozlama.y, pozlama.x, gecis), .22 * t); }`), 'SU_DAMLA'); dm.position.y = -o.boy + .003;
    return g;
  }

  /* ---------- etkileşimler ---------- */
  // etiket fiili duruma göre döner: "Işıkları kapat" ↔ "Işıkları aç"
  const VARSAYILAN = { otur: 'Otur', isik: 'Işıkları aç', perde: 'Perdeyi aç', ekran: 'Ekranı aç', kapi: 'Kapıyı aç', cekmece: 'Çekmeceyi aç', musluk: 'Musluğu aç' };
  const etiketi = (o) => {
    if (o.kilitli) return o.etiketKilitli ?? 'Kilitli';
    const t = o.etiket, acik = o.tip === 'isik' ? isik.hedef : o.hedef;
    if (Array.isArray(t)) return t[acik ? 1 : 0]; if (o.tip === 'otur' || o.cikis) return t;
    if (/\skaldır$/.test(t)) return acik ? t.replace(/kaldır$/, 'indir') : t;
    return /\s(aç|kapat)$/.test(t) ? t.replace(/(aç|kapat)$/, acik ? 'kapat' : 'aç') : t;
  };
  const isik = { hedef: 1, t: 1 }, ogeler = [];
  for (const e of man.etkilesimler ?? []) { await ara();
    const adlar = [e.dugum].flat().filter(Boolean), dug = adlar.map((a) => adaGore.get(temiz(a))).filter(Boolean);
    if (dug.length < adlar.length) console.warn(`[ic] ${e.kimlik}: düğüm bulunamadı (${adlar.filter((a) => !adaGore.has(temiz(a))).join(', ')})`);
    if (!dug.length && !e.kutu) { console.warn(`[ic] ${e.kimlik}: ne düğüm ne kutu var, atlandı`); continue; }
    const o = { ...e, etiket: e.etiket?.tr ?? (typeof e.etiket === 'string' ? e.etiket : VARSAYILAN[e.tip] ?? e.kimlik), dug, hedef: e.acik ? 1 : 0, t: e.acik ? 1 : 0, aglar: [], k: e.kutu ?? null };
    for (const d of dug) { d.traverse((c) => c.isMesh && o.aglar.push(c)); if (!e.kutu) { let k = kutusu(d); if (k[0] > k[3]) { d.getWorldPosition(gv).applyMatrix4(tersKok); k = [gv.x - .12, -gv.z - .12, gv.y - .12, gv.x + .12, -gv.z + .12, gv.y + .12]; } o.k = o.k ? o.k.map((v, i) => (i < 3 ? Math.min(v, k[i]) : Math.max(v, k[i]))) : k; } }
    o.orta = [0, 1, 2].map((i) => (o.k[i] + o.k[i + 3]) / 2); o.kucuk = Math.hypot(o.k[3] - o.k[0], o.k[4] - o.k[1], o.k[5] - o.k[2]) < .55;
    { const q = e.tip === 'kapi' && odalar.find((d) => e.kimlik === 'kapi_' + d.anahtar); if (q && /^Kapıyı\s/.test(o.etiket)) o.etiket = o.etiket.replace('Kapıyı', q.ad + ' kapısını'); }
    ogeler.push(o);
  }
  const perdeler = ogeler.filter((o) => o.tip === 'perde').flatMap((o) => o.dug.map((d) => ({ d, k: kutusu(d), o })));
  const carpar = (x, y, r = .02) => duvarlar.some((c) => x > c[0] - r && x < c[2] + r && y > c[1] - r && y < c[3] + r);
  for (const o of ogeler) { await ara();
    if (o.tip === 'perde') {
      // her kanat kendi ucuna toplanır: yanında başka kanat varsa ondan uzağa, yoksa oda köşesine yakın uca (manifestte `topla`: 'bas' | 'son' ile zorlanır)
      o.kanat = perdeler.filter((p) => p.o === o).map((p, i) => {
        const e = p.k[3] - p.k[0] >= p.k[4] - p.k[1] ? 0 : 1, a = p.k[e], b = p.k[e + 3], s = 1 - e;
        const komsu = (u) => perdeler.some((q) => q !== p && Math.abs((q.k[s] + q.k[s + 3] - p.k[s] - p.k[s + 3]) / 2) < .4 && (u === a ? Math.abs(q.k[e + 3] - a) : Math.abs(q.k[e] - b)) < .3);
        const od = odaBul((p.k[0] + p.k[3]) / 2, (p.k[1] + p.k[4]) / 2) ?? odalar[0], zor = [o.topla].flat()[i];
        const sonda = zor ? zor === 'son' : komsu(a) !== komsu(b) ? komsu(a) : od ? od.k[e + 2] - b < a - od.k[e] : false;
        const mil = new THREE.Group(), y = [(p.k[0] + p.k[3]) / 2, (p.k[1] + p.k[4]) / 2]; y[e] = sonda ? b : a; yerel(y[0], y[1], 0, mil.position); kok.add(mil); mil.updateMatrixWorld(true); mil.attach(p.d); return { mil, e, k: p.k, sonda, w: (b - a) * (o.olcek_acik ?? .14) };
      });
    }
    if (o.tip === 'ekran') o.durum = [...ekranDurum].filter(([k]) => o.dug.some((d) => { let v = false; d.traverse((c) => { v ||= c === k; }); for (let p = d; p && !v; p = p.parent) v = p === k; return v; })).map(([, u]) => u);
    if (o.tip === 'kapi' || o.tip === 'cekmece') {
      o.aci = radyan(o.aci ?? o.aci_acik ?? (o.kayma || o.tip === 'cekmece' ? 0 : Math.PI / 2)); o.ilk = o.dug.map((d) => ({ q: d.quaternion.clone(), p: d.position.clone(), ata: new M4().multiplyMatrices(tersKok, d.parent.matrixWorld).invert() }));
      const [w, d] = [o.k[3] - o.k[0], o.k[4] - o.k[1]], n = w > d ? [0, 1] : [1, 0], bos = (s) => { const x = o.orta[0] + n[0] * s, y = o.orta[1] + n[1] * s; return !carpar(x, y, .1); };
      // geçiş kapısı: iki yanı da boş olan boy kapısı; dolap kapağından böyle ayrılır (manifestte `gecis` ile zorlanır)
      o.gecisMi = o.tip === 'kapi' && !o.kilitli && !o.cikis && (o.gecis ?? (o.k[5] - o.k[2] > 1.7 && bos(.5) && bos(-.5)));
      o.bolme = o.tip === 'kapi' && !o.cikis && !o.gecisMi && o.eksen !== 'x' && o.k[2] < .4 && o.k[5] > 1.5 && bos(.4) && bos(-.4);                    // duş kapısı: iki yanı boş cam kanat
      if (o.tip === 'kapi' && (o.gecisMi || o.kilitli || o.cikis || o.bolme)) { // kanat kutusu: düğümün kendi ekseninde
        const dn = o.dug[0], b = new THREE.Box3(), ters = dn.matrixWorld.clone().invert(); dn.traverse((c) => { if (c.isMesh) { const p = c.geometry.attributes.position; gm.multiplyMatrices(ters, c.matrixWorld); for (let i = 0; i < p.count; i++) b.expandByPoint(gv.fromBufferAttribute(p, i).applyMatrix4(gm)); } });
        o.kanatK = b; o.kapaliM = new M4().multiplyMatrices(tersKok, dn.matrixWorld); o.simdiM = o.kapaliM.clone(); o.engel = true; o.dar = !!o.kayma && Math.max(w, d) < .8;                        // duş kapısı: 53 cm açıklık, omuz payı küçük
      }
    }
    if (o.tip === 'otur') {
      const v = o.oturma ?? {}; let yaw = v.yaw, k = v.konum;
      if (!Number.isFinite(yaw)) { // sırtlık: yüksekteki köşelerin ağırlık merkezi; oturan ondan uzağa bakar
        let n = 0, sx = 0, sy = 0; const esik = o.k[2] + (o.k[5] - o.k[2]) * .72; for (const d of o.dug) koseler(d, (x, y, z) => { if (z > esik) { n++; sx += x; sy += y; } });
        let dx = n ? o.orta[0] - sx / n : 0, dy = n ? o.orta[1] - sy / n : 0;
        if (Math.hypot(dx, dy) < .05) { const od = odaBul(o.orta[0], o.orta[1]); dx = od ? (od.k[0] + od.k[2]) / 2 - o.orta[0] : 0; dy = od ? (od.k[1] + od.k[3]) / 2 - o.orta[1] : 1; }
        yaw = Math.abs(dx) > Math.abs(dy) * 2.5 ? (dx > 0 ? -Math.PI / 2 : Math.PI / 2) : Math.abs(dy) > Math.abs(dx) * 2.5 ? (dy > 0 ? 0 : Math.PI) : Math.atan2(-dx, dy);
      }
      k ??= [o.orta[0], o.orta[1]]; o.oturma = { konum: [k[0], k[1], k[2] > .8 ? k[2] : 1.12], yaw, egim: Number.isFinite(v.egim) ? v.egim : -.04 };                    // egim: oturunca bakış (balkonda hafif yukarı, manzaraya)
    }
    if (o.tip === 'musluk') {
      const p = o.su ?? [o.orta[0], o.orta[1], o.k[5] - .06]; o.boy ??= .2; o.jet = suYap(o, sondaBul(p[0], p[1])); yerel(p[0], p[1], p[2], o.jet.position); o.jet.visible = false; kok.add(o.jet);
      if (o.aci) { o.aci = radyan(o.aci); o.kol = o.dug.map((d) => d.quaternion.clone()); }
    }
  }
  // oturma hedefi kutu değil, minder ve sırtlıktır: bacak arası ve çevresi zemin sayılır
  for (const o of ogeler) { if (o.tip !== 'otur' || !o.kutu) continue; const [x, y] = o.orta, u = izgara.vur([x, y, .7], [0, 0, -1], .7); let dolu = 0; for (let i = 0; i < 8; i++) { const c = Math.cos(i * Math.PI / 4), q = Math.sin(i * Math.PI / 4); if (izgara.vur([x + c * .8, y + q * .8, .22], [-c, -q, 0], .62) < .62) dolu++; }
    const m = u < .7 ? .7 - u : .42, d = dolu >= 5 && !o.uzan, f = [-Math.sin(o.oturma.yaw), Math.cos(o.oturma.yaw)], g = d ? .32 : .04; o.minder = { z: m, alt: o.uzan ? o.k[2] - .05 : d ? .06 : m - .1, dolu: d, f, k: [o.k[0] - .03 - Math.max(0, f[0]) * g, o.k[1] - .03 - Math.max(0, f[1]) * g, o.k[3] + .03 + Math.max(0, -f[0]) * g, o.k[4] + .03 + Math.max(0, -f[1]) * g] }; }
  const oturur = (o, p) => { const m = o.minder, k = m.k; if (p[2] < m.alt || p[2] > o.k[5] + .06 || p[0] < k[0] || p[0] > k[2] || p[1] < k[1] || p[1] > k[3]) return false; return !!o.uzan || p[2] < m.z + .15 || (p[0] - o.orta[0]) * m.f[0] + (p[1] - o.orta[1]) * m.f[1] < .02; };                    // yüksekteki yüzey yalnız arkadaysa sırtlıktır; önündeki masa kenarı değildir
  // ekran görüntüsü: dokusu yoksa yordamsal alacakaranlık tepeleri
  function ekranResmi() {
    const c = document.createElement('canvas'); c.width = 1024; c.height = 576; const x = c.getContext('2d'), g = x.createLinearGradient(0, 0, 0, 430);
    [[0, '#33456b'], [.45, '#8d7f95'], [.75, '#dc9f74'], [1, '#f3c98d']].forEach((s) => g.addColorStop(...s)); x.fillStyle = g; x.fillRect(0, 0, 1024, 576);
    const p = x.createRadialGradient(700, 330, 4, 700, 330, 260); p.addColorStop(0, 'rgba(255,236,190,.95)'); p.addColorStop(.12, 'rgba(255,214,150,.55)'); p.addColorStop(1, 'rgba(255,200,140,0)'); x.fillStyle = p; x.fillRect(0, 0, 1024, 576);
    ['#c1917d', '#9a7277', '#6f566a', '#483f58', '#2a2a40'].forEach((r, i) => { x.fillStyle = r; x.beginPath(); x.moveTo(0, 576); for (let k = 0; k <= 1024; k += 8) x.lineTo(k, 330 + i * 46 - (34 - i * 2) * Math.sin(k * (.0052 + i * .0011) + i * 2.3) - 13 * Math.sin(k * .017 + i * 5)); x.lineTo(1024, 576); x.fill(); });
    const t = birakilir(new THREE.CanvasTexture(c)); t.colorSpace = THREE.SRGBColorSpace; t.flipY = false; t.anisotropy = 4; return t;
  }
  let ekranDoku = null;
  for (const [dn] of ekranDurum) {
    const aglar = []; dn.traverse((c) => c.isMesh && aglar.push(c)); const hepsi = aglar.flatMap((a) => [a.material].flat()), adli = hepsi.filter((m) => /ekran|panel/i.test(m.name)), panel = new Set(adli.length ? adli : hepsi);
    // panelin uv0'ı güvenilir değildir (dokusuz yüzeyde pişirme yer tutucu yazar): ön yüz odanın ortasına bakacak biçimde düzlemsel uv verilir
    for (const a of aglar) { const m = [a.material].flat()[0]; if (!panel.has(m) || m.defines.DOKU || m.defines.ISIMA_DOKU) continue;
      const k = kutusu(a), e = k[3] - k[0] > k[4] - k[1] ? 0 : 1, c = [(k[0] + k[3]) / 2, (k[1] + k[4]) / 2], od = odaBul(c[0], c[1]) ?? odalar.reduce((x, o) => { const u = Math.hypot((o.k[0] + o.k[2]) / 2 - c[0], (o.k[1] + o.k[3]) / 2 - c[1]); return !x || u < x.u ? { k: o.k, u } : x; }, null), n = [0, 0]; n[1 - e] = od && (od.k[1 - e] + od.k[3 - e]) / 2 < c[1 - e] ? -1 : 1;
      const p = a.geometry.attributes.position, nr = a.geometry.attributes.normal, uv = new Float32Array(p.count * 2); gm.multiplyMatrices(tersKok, a.matrixWorld);
      for (let i = 0; i < p.count; i++) { gv.fromBufferAttribute(p, i).applyMatrix4(gm); gv2.fromBufferAttribute(nr, i).transformDirection(gm); if (gv2.x * n[0] - gv2.z * n[1] < .5) continue; uv[i * 2] = ((gv.x - c[0]) * -n[1] + (-gv.z - c[1]) * n[0]) / (k[e + 3] - k[e]) + .5; uv[i * 2 + 1] = (k[5] - gv.y) / (k[5] - k[2]); }
      a.geometry.setAttribute('uv', new THREE.BufferAttribute(uv, 2)); }
    for (const m of panel) if (!m.defines.ISIMA_DOKU) {
    const u = m.uniforms; m.defines.ISIMA_DOKU = 1; u.isimaDoku = { value: m.defines.DOKU ? u.doku.value : ekranDoku ??= ekranResmi() }; if (m.defines.DOKU) { delete m.defines.DOKU; u.renk.value.setRGB(.01, .01, .012); u.puruz.value = Math.min(u.puruz.value, .15); }
    u.isima.value.setRGB(.95, .95, .95); m.needsUpdate = true;
    }
  }

  /* ---------- yansıma sondası ---------- */
  // Oda başına iki küp (ışık açık/kapalı). Yüzler sırayla çekilir (karede bir yüz); küp bitmeden eskisinin yerine geçmez.
  const kuyruk = [], kupKam = new THREE.CubeCamera(.05, 60, new THREE.WebGLCubeRenderTarget(1)), birim = new M4(), eskiRenk = new THREE.Color(); kupKam.coordinateSystem = renderer.coordinateSystem; kupKam.updateCoordinateSystem(); birak.push(() => kupKam.renderTarget.dispose());
  const kupYap = () => birakilir(new THREE.WebGLCubeRenderTarget(256, { type: THREE.HalfFloatType, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter }));
  function sondaIste(s) { for (let i = kuyruk.length - 1; i >= 0; i--) if (kuyruk[i].s === s) kuyruk.splice(i, 1); for (const ad of ['acik', 'kapali']) for (let yuz = 0; yuz < 6; yuz++) kuyruk.push({ s, ad, yuz }); }
  function yuzCek() {
    const q = kuyruk.shift(); if (!q) return false; const { s, ad, yuz } = q; s.yedek ??= { acik: kupYap(), kapali: kupYap() };
    const eskiM = kok.matrix.clone(), ata = kok.parent, hedef = s.yedek[ad], g = ortak.gecis.value, pz = ortak.pozlama.value.clone(), v = kok.visible, a = renderer.getClearAlpha(), rt = renderer.getRenderTarget(), oto = renderer.autoClear; renderer.getClearColor(eskiRenk);
    kok.removeFromParent(); kok.matrix.copy(birim); kok.updateMatrixWorld(true); ortak.dunyadan.value.identity(); kok.visible = true;             // sonda daire ekseninde çekilir: taşınınca yenilenmez
    ortak.gecis.value = ad === 'acik' ? 1 : 0; ortak.pozlama.value.set(1, 1); ortak.yakaliyor.value = 1; renderer.setClearColor(0x141c2a, 1); renderer.autoClear = true;
    kupKam.position.copy(s.u.sonda.value); kupKam.updateMatrixWorld(true); hedef.texture.generateMipmaps = yuz === 5; renderer.setRenderTarget(hedef, yuz); renderer.render(kok, kupKam.children[yuz]);
    renderer.setRenderTarget(rt); renderer.setClearColor(eskiRenk, a); renderer.autoClear = oto; ortak.yakaliyor.value = 0; ortak.gecis.value = g; ortak.pozlama.value.copy(pz); kok.visible = v; ata?.add(kok); kok.matrix.copy(eskiM); kok.updateWorldMatrix(true, true); ortak.dunyadan.value.copy(tersKok);
    if (ad === 'kapali' && yuz === 5) { [s.kup, s.yedek] = [s.yedek, s.kup]; s.u.yansimaAcik.value = s.kup.acik.texture; s.u.yansimaKapali.value = s.kup.kapali.texture; s.u.yansimaVar.value = 1; }
    return true;
  }
  // perde, ekran ya da geçiş kapısı durunca bulunduğu odaların sondası yenilenir
  const sondaYenile = (o) => { for (const s of sondalar) if (uzakK(s.oda.k, o.orta[0], o.orta[1]) < .35) sondaIste(s); };

  /* ---------- arayüz ---------- */
  const el = document.createElement('div'); el.className = 'crIc'; const dokunmatik = matchMedia('(pointer: coarse)').matches;
  el.innerHTML = '<div class="ipucu cam"></div><div class="nokta"></div><div class="etiket cam" role="status"></div>' + '<i class="sicak"></i>'.repeat(6) + '<div class="kararma"></div><div class="durakAd cam"></div><button type="button" class="kalk cam" hidden>Ayağa kalk</button><div class="arac cam" role="group" aria-label="Araçlar"><button type="button" class="aGez" aria-pressed="false">Gezdir</button><button type="button" class="aOda" aria-expanded="false">Odalar</button><button type="button" class="aIsik" aria-pressed="true">Işıklar</button><button type="button" class="aYardim" aria-expanded="false" aria-label="Yardım">?</button></div><div class="yardim cam" role="region" aria-label="Yardım" hidden></div><div class="odalar cam" role="group" aria-label="Odalar" hidden></div><div class="harita cam"><canvas aria-hidden="true"></canvas><div class="adlar" aria-hidden="true"></div><span></span></div><div class="cubuk"><i></i></div>';
  const stil = document.createElement('style'); stil.textContent = STIL; document.head.appendChild(stil); kapsayici.appendChild(el);
  const $ = (s) => el.querySelector(s), ipucu = $('.ipucu'), etiketEl = $('.etiket'), odaEl = $('.harita span'), harita = $('.harita canvas'), cubuk = $('.cubuk'), topuz = $('.cubuk i'), haritaKap = $('.harita'), gezDugme = $('.aGez'), odaDugme = $('.aOda'), odaListe = $('.odalar'), adlar = $('.adlar'), isikDugme = $('.aIsik'), yardimDugme = $('.aYardim'), yardim = $('.yardim'), durakAd = $('.durakAd'), kararma = $('.kararma'), kalkDugme = $('.kalk'), sicaklar = [...el.querySelectorAll('.sicak')];
  el.classList.toggle('dokunmatik', dokunmatik);
  birak.push(() => { el.remove(); stil.remove(); });

  /* ---------- mini harita ---------- */
  const mini = { taban: document.createElement('canvas'), o: 1, kx: 0, ky: 0, son: '' };
  /** Oda adının yeri: odanın içinde, iki satırlık yazıya en geniş yer bırakan nokta. [x, y, genişlik] */
  function adYeri(o) {
    if (o.adY) return o.adY; const mx = (o.k[0] + o.k[2]) / 2, my = (o.k[1] + o.k[3]) / 2; let en = null; const yan = (x, y, d) => { let u = 0; while (u < 3 && icinde(o.cokgen, x + d * (u + .05), y)) u += .05; return u; };
    for (let y = o.k[1] + .4; y <= o.k[4 - 1] - .4 + 1e-6; y += .1) for (let x = o.k[0] + .2; x <= o.k[2] - .2; x += .1) { if (!icinde(o.cokgen, x, y)) continue; const u = Math.min(...[-.35, 0, .35].flatMap((d) => [yan(x, y + d, -1), yan(x, y + d, 1)])), p = Math.min(u, 1.15) - .12 * Math.hypot(x - mx, y - my); if (!en || p > en[0]) en = [p, x, y, 2 * u]; }
    return (o.adY = en ? en.slice(1) : [mx, my, o.k[2] - o.k[0]]);
  }
  function miniKur() {
    const p = Math.min(devicePixelRatio || 1, 3) * 1.6, en = SINIR[2] - SINIR[0], boy = SINIR[3] - SINIR[1]; if (!odalar.length) return;
    const kw = kapsayici.clientWidth, kh = kapsayici.clientHeight, buyuk = haritaKap.classList.contains('buyuk'), rem = parseFloat(getComputedStyle(document.documentElement).fontSize);
    const W = buyuk ? Math.max(180, Math.min(kw - 56, kh - (kw < 480 ? 250 : 130), 360)) : kw < 560 ? 112 : Math.max(96, dokunmatik ? Math.min(150, kh * .27) : Math.min(Math.max(184, rem * 13.5), kh * .3)), olc = W / Math.max(en, boy), w = Math.ceil(en * olc) + 4, h = Math.ceil(boy * olc) + 4;
    for (const c of [harita, mini.taban]) { c.width = w * p; c.height = h * p; } harita.style.width = w + 'px'; harita.style.height = h + 'px';
    Object.assign(mini, { p, o: olc, w, h, son: '' }); mini.x = (x) => 2 + (x - SINIR[0]) * olc; mini.y = (y) => h - 2 - (y - SINIR[1]) * olc;
    const c = mini.taban.getContext('2d'); c.setTransform(p, 0, 0, p, 0, 0); c.clearRect(0, 0, w, h);
    const dik = (k, f = 0) => [mini.x(k[0] - f), mini.y(k[3] + f), (k[2] - k[0] + 2 * f) * olc, (k[3] - k[1] + 2 * f) * olc];
    c.lineWidth = 1; c.strokeStyle = 'rgba(238,240,242,.8)'; c.fillStyle = 'rgba(238,240,242,.05)'; c.lineJoin = 'round';
    for (const o of odalar) { c.beginPath(); o.cokgen.forEach(([x, y], i) => c[i ? 'lineTo' : 'moveTo'](mini.x(x), mini.y(y))); c.closePath(); c.fill(); c.stroke(); }
    for (const o of ogeler) if (o.gecisMi) { const y = o.k[3] - o.k[0] > o.k[4] - o.k[1], t = [y ? o.k[0] : o.orta[0] - .14, y ? o.orta[1] - .14 : o.k[1], y ? o.k[3] : o.orta[0] + .14, y ? o.orta[1] + .14 : o.k[4]]; c.clearRect(...dik(t)); }     // kapı boşlukları
    c.fillStyle = 'rgba(238,240,242,.26)'; for (const d of duvarlar) if (odaBul((d[0] + d[2]) / 2, (d[1] + d[3]) / 2)) c.fillRect(...dik(d));              // mobilya izleri
    adlar.replaceChildren(...(buyuk ? odalar.map((o) => { const e = document.createElement('i'), m = adYeri(o), en = m[2] * olc - 5; e.textContent = o.ad; c.font = '500 11px Inter,"Helvetica Neue",sans-serif'; const u = Math.max(...o.ad.split(' ').map((q) => c.measureText(q).width)), f = sinirla(11 * en / (u + 1), 8.5, 11); e.style.cssText = `left:${mini.x(m[0]).toFixed(1)}px;top:${mini.y(m[1]).toFixed(1)}px;max-width:${Math.max(30, en).toFixed(0)}px;font-size:${f.toFixed(1)}px`; return e; }) : []));
  }
  function miniCiz() {
    if (!odalar.length) return; const an = [S.x.toFixed(2), S.y.toFixed(2), S.yaw.toFixed(2), mini.oda?.ad].join(); if (an === mini.son) return; mini.son = an;
    const c = harita.getContext('2d'); c.setTransform(1, 0, 0, 1, 0, 0); c.clearRect(0, 0, harita.width, harita.height); c.drawImage(mini.taban, 0, 0); c.setTransform(mini.p, 0, 0, mini.p, 0, 0); if (mini.oda) { c.beginPath(); mini.oda.cokgen.forEach(([x, y], i) => c[i ? 'lineTo' : 'moveTo'](mini.x(x), mini.y(y))); c.closePath(); c.fillStyle = 'rgba(240,200,138,.34)'; c.fill(); c.strokeStyle = '#f0c88a'; c.lineWidth = 1.2; c.stroke(); }
    c.translate(mini.x(S.x), mini.y(S.y)); c.rotate(-S.yaw); const g = c.createLinearGradient(0, 0, 0, -24); g.addColorStop(0, 'rgba(255,208,140,.45)'); g.addColorStop(1, 'rgba(255,208,140,0)');
    c.fillStyle = g; c.beginPath(); c.moveTo(0, 0); c.lineTo(-13, -23); c.lineTo(13, -23); c.fill(); c.fillStyle = '#ffce87'; c.beginPath(); c.moveTo(0, -6); c.lineTo(4.2, 4.6); c.lineTo(0, 2.4); c.lineTo(-4.2, 4.6); c.fill();
  }

  /* ---------- durum ve girdi ---------- */
  const S = { etkin: false, x: 0, y: 0, z: GOZ, yaw: 0, egim: 0, vx: 0, vy: 0, yol: 0, salinim: 0, oturan: null, gecis: null, wy: 0, we: 0, oda: null, hedef: null, sayac: 0, ucus: null, ayna: false, iz: null, bekle: null, karar: null, tur: null, by: 0, be: 0, ufuk: false, uf: 0, uzer: null, uzerYakin: false, zemin: null, durgun: 0, girdi: 'fare', teker: 0, cik: 0, cubukVar: false, son: null };
  const imlec = { var: false, x: 0, y: 0 }, ders = { bak: 0, yuru: 0, kullan: 0, yol0: 0, gecici: 0, no: -1 };
  const tuslar = new Set(), eller = new Map(); let dokunX = 0, dokunY = 0, ipucuSaat = 0, eskiKamera = null;
  const ILERI = { KeyW: 1, ArrowUp: 1, KeyS: -1, ArrowDown: -1 }, YAN = { KeyD: 1, KeyA: -1 }, DON = { ArrowLeft: 1, ArrowRight: -1 }, EGIL = { PageUp: 1, PageDown: -1 };
  const yazida = (e) => /^(INPUT|TEXTAREA|SELECT)$/.test(e.target?.tagName) || e.target?.isContentEditable;
  function tusBas(e) {
    if (e.metaKey || e.ctrlKey || e.key === 'Meta') { hepsiniBirak(); return; }               // Cmd basılıyken macOS tuş bırakmayı bildirmez
    if (yazida(e) || e.altKey || e.code === 'Tab') return; const dugmede = e.target?.tagName === 'BUTTON', onay = /^(Enter|Space)$/.test(e.code), tur = S.tur; if (tur && !(dugmede && onay)) turBitir();
    if (e.target !== window && odaListe.contains(e.target) && /^Arrow(Up|Down)$/.test(e.code)) { e.preventDefault(); const l = [...odaListe.children]; l[(l.indexOf(e.target) + (e.code === 'ArrowDown' ? 1 : l.length - 1)) % l.length].focus(); return; }
    if (e.code === 'Escape') { if (e.repeat) return; e.preventDefault(); if (tur) return; if (!yardim.hidden) { yardimAc(false); yardimDugme.focus(); } else if (haritaKap.classList.contains('buyuk')) haritaBuyu(false); else if (!odaListe.hidden) { odaAc(false); odaDugme.focus(); } else if (on.kapat()); else if (S.cik > 0) { S.cik = 0; on.cikis(); } else { S.cik = 2.5; ipucuYaz('Çıkmak için bir daha Esc', 2.5); } return; }
    if (e.code in ILERI || e.code in YAN || e.code in DON || e.code in EGIL || e.code.startsWith('Shift')) { tuslar.add(e.code); S.son = null; girdiYap('klavye'); if (/^(Arrow|Page)/.test(e.code)) e.preventDefault(); }
    else if ((e.code === 'KeyE' || e.code === 'Enter' || e.code === 'Space') && !e.repeat && !(dugmede && onay)) { e.preventDefault(); if (S.karar || tur) return; if (S.oturan) { calistir(S.oturan); return; } if (S.girdi === 'fare' && S.uzer && S.uzerYakin) { ders.kullan = 1; kullan(S.uzer); return; } girdiYap('klavye'); hedefBul(); if (S.hedef) { ders.kullan = 1; kullan(S.hedef); } else ipucuYaz('Kullanmak için bir nesneye bak', 3); }
    else if (!e.repeat && !(dugmede && onay)) ipucuYaz(IPUCU_KLAVYE);                         // tanınmayan tuş: klavye bilgisi belirir
  }
  const tusBirak = (e) => tuslar.delete(e.code);
  const hepsiniBirak = () => { tuslar.clear(); eller.clear(); cubukBirak(); kapsayici.style.cursor = ''; };
  const gizlendi = () => { if (document.hidden) { hepsiniBirak(); sesB?.c.suspend().catch(() => {}); } else if (sesB && ogeler.some((g) => g.tip === 'musluk' && g.hedef)) sesB.c.resume().catch(() => {}); };
  const cevir = (dx, dy, k) => { S.yaw -= dx * k * (S.ayna ? -1 : 1); S.egim = sinirla(S.egim - dy * k, -EGIM_SINIR, EGIM_SINIR); if (S.gecis) S.gecis.bakis = false; if (S.iz) S.iz.bakis = S.iz.son = null; S.ufuk = false; S.durgun = 0; ders.bak += Math.hypot(dx, dy) * k; };
  const ARAYUZ = 'button,a,input,.harita,.yardim,.odalar';
  function bas(e) {
    if (e.pointerType !== 'mouse') for (const p of eller.values()) if (p.dok) p.yut = true;                    // ikinci parmak (düğmeye bile) inince ilki tıklama sayılmaz
    if (e.target?.closest?.(ARAYUZ) || (e.pointerType === 'mouse' && e.button !== 0)) return;
    const r = kapsayici.getBoundingClientRect(), dok = e.pointerType !== 'mouse', sol = dok && cubukta(e) && ![...eller.values()].some((p) => p.cubuk);
    eller.set(e.pointerId, { x: e.clientX, y: e.clientY, x0: e.clientX, y0: e.clientY, t: performance.now(), yol: 0, cubuk: sol, dok, uzer: S.uzer, yut: sol || !!S.tur || !yardim.hidden || !odaListe.hidden || (dok && haritaKap.classList.contains('buyuk')) }); if (dok && [...eller.values()].filter((p) => p.dok).length > 1) for (const p of eller.values()) p.yut = true;                    // iki parmak tıklama değildir
    if (S.tur) turBitir(); yardimAc(false); odaAc(false); haritaBuyu(false); if (sol) cubuk.classList.add('tut'); if (dok) girdiYap('dokun'); try { kapsayici.setPointerCapture(e.pointerId); } catch {}
    if (dok) e.preventDefault(); else kapsayici.style.cursor = 'grabbing';
  }
  const esik = (p) => (p.dok ? 10 : 6);                                         // bundan az kıpırdayan basış tıklamadır
  function surukle(e) {
    if (e.pointerType === 'mouse') { if (S.son) { const r = kapsayici.getBoundingClientRect(); if (!ayniYer(e.clientX - r.left, e.clientY - r.top)) S.son = null; } if (!imlec.var || Math.hypot(e.clientX - imlec.x, e.clientY - imlec.y) > 2) girdiYap('fare'); imlec.var = !e.target?.closest?.(ARAYUZ); imlec.x = e.clientX; imlec.y = e.clientY; }
    const p = eller.get(e.pointerId); if (!p) return; { const u = Math.hypot(e.clientX - p.x0, e.clientY - p.y0); if (p.yol < esik(p)) { if (u < esik(p)) return; p.yol = u; } } const dx = e.clientX - p.x, dy = e.clientY - p.y; p.x = e.clientX; p.y = e.clientY; p.yol = Math.max(p.yol, Math.hypot(p.x - p.x0, p.y - p.y0));
    if (!p.cubuk) { if (!p.dok || p === [...eller.values()].find((q) => q.dok && !q.cubuk)) cevir(-dx, -dy, p.dok ? DOKUN : FARE); return; } if (!S.cubukVar) return;                 // görüntü tutulup çekilir: sağa sürükleyince sahne sağa gelir (dış sahneyle aynı)
    let x = p.x - p.x0, y = p.y - p.y0; const u = Math.hypot(x, y); if (u < 6) { dokunX = dokunY = 0; return; } const k = Math.min(1, 46 / u); x *= k; y *= k; dokunX = x / 46; dokunY = -y / 46;
    topuz.style.transform = `translate(${x}px,${y}px)`;
  }
  function kaldir(e) {
    const p = eller.get(e.pointerId); if (!p) return; eller.delete(e.pointerId); if (!p.dok) kapsayici.style.cursor = ''; if (p.cubuk) cubukBirak(); else if (p.yol >= 30) ders.bak = 1;                    // gerçek bir bakma sürüklemesi: ilk ipucu tamam
    if (e.type === 'pointerup' && !p.yut && p.yol < esik(p) && performance.now() - p.t < 700) { const r = kapsayici.getBoundingClientRect(); tikla(e.clientX - r.left, e.clientY - r.top, p.uzer); }
  }
  const imlecGitti = () => { imlec.var = false; };
  function tekerlek(e) { if (e.target?.closest?.(ARAYUZ)) return; e.preventDefault(); if (e.ctrlKey || S.oturan || S.gecis || S.ucus) return; if (S.tur) { turBitir(); return; } izBirak(); S.son = null; S.teker = sinirla(S.teker - e.deltaY * (e.deltaMode === 1 ? 18 : 1) * .005, -1.1, 1.1); }                // kısa, yumuşak ileri/geri adım
  function girdiYap(t) { if (S.girdi === t) return; S.girdi = t; el.classList.toggle('klavye', t === 'klavye'); if (t !== 'fare') { S.uzer = S.zemin = null; el.classList.remove('ustunde'); kapsayici.style.cursor = ''; } }
  function cubukBirak() { dokunX = dokunY = 0; topuz.style.transform = ''; cubuk.classList.remove('tut'); }
  const cubukta = (e) => { if (!S.cubukVar) return false; const k = cubuk.getBoundingClientRect(); return Math.hypot(e.clientX - k.left - k.width / 2, e.clientY - k.top - k.height / 2) <= k.width / 2 + 4; };
  /** Çubuk dokunmada, ayaktayken ve üstüne bir şey açılmamışken durur. */
  function cubukGuncelle() { const v = (dokunmatik || S.girdi === 'dokun') && !S.oturan && !S.tur && !S.ucus && yardim.hidden && odaListe.hidden && !haritaKap.classList.contains('buyuk'); if (v === S.cubukVar) return; S.cubukVar = v; cubuk.classList.toggle('var', v); if (!v) cubukBirak(); }
  const menuYok = (e) => e.preventDefault();
  const dinle = (ac) => { const f = ac ? 'addEventListener' : 'removeEventListener'; window[f]('keydown', tusBas); window[f]('keyup', tusBirak); window[f]('blur', hepsiniBirak); document[f]('visibilitychange', gizlendi); kapsayici[f]('pointerdown', bas); kapsayici[f]('pointermove', surukle); kapsayici[f]('pointerup', kaldir); kapsayici[f]('pointercancel', kaldir); kapsayici[f]('pointerleave', imlecGitti); kapsayici[f]('wheel', tekerlek, { passive: false }); kapsayici[f]('contextmenu', menuYok); };

  /* ---------- hedef bulma ---------- */
  const PERDE_PAY = .4, PERDE_ERISIM = 7;                                                  // perde odanın öbür ucundan da tıklanır; elle tutulan nesneler yakından
  const isin = new THREE.Raycaster(); let kesisen = [];
  function kutuVur(o, d, k) { let a = 0, b = Infinity; for (let i = 0; i < 3; i++) { if (Math.abs(d[i]) < 1e-9) { if (o[i] < k[i] || o[i] > k[i + 3]) return Infinity; continue; } let p = (k[i] - o[i]) / d[i], q = (k[i + 3] - o[i]) / d[i]; if (p > q) [p, q] = [q, p]; a = Math.max(a, p); b = Math.min(b, q); } return a <= b ? a : Infinity; }
  /** Toplanmış perde duvar çıkıntısının arkasında kalabilir: yanındaki cam şeridi de ona sayılır (üstünde başka nesne yoksa). */
  function perdePayi(o, d, uz) { let en = uz, sec = null; for (const g of ogeler) if (g.tip === 'perde' && g.t > .5) for (const { k, e, sonda, w } of g.kanat) { const a = [...k]; if (sonda) a[e] = k[e + 3] - w - PERDE_PAY; else a[e + 3] = k[e] + w + PERDE_PAY; const t = kutuVur(o, d, a); if (t < en) { en = t; sec = g; } } return sec && izgara.vur(o, d, en) >= en - .05 ? { oge: sec, t: en } : null; }
  function isinVur(nx, ny) {
    kamera.updateMatrixWorld(); isin.setFromCamera(gv2.set(nx, ny, 0), kamera); isin.near = 0; isin.far = PERDE_ERISIM;
    const o3 = isin.ray.origin.clone().applyMatrix4(tersKok), d3 = isin.ray.direction.clone().transformDirection(tersKok), o = [o3.x, -o3.z, o3.y], d = [d3.x, -d3.z, d3.y];
    let en = PERDE_ERISIM, sec = null; const dur = izgara.vur(o, d, PERDE_ERISIM), yer = o.map((v, i) => v + d[i] * dur);
    for (const g of ogeler) { if (g === S.oturan) continue; let t = Infinity; if (g.minder) t = dur < PERDE_ERISIM && oturur(g, yer) ? dur : Infinity; else if (g.kutu) t = kutuVur(o, d, g.kutu); else { kesisen.length = 0; for (const a of g.aglar) isin.intersectObject(a, false, kesisen); for (const k of kesisen) t = Math.min(t, k.distance); } if (t < en && (t < ERISIM || g.tip === 'perde')) { en = t; sec = g; } }
    if (sec && izgara.vur(o, d, en) < en - .05) sec = null; if (!sec) sec = perdePayi(o, d, PERDE_ERISIM)?.oge ?? null;
    if (!sec) { // anahtar, musluk gibi küçük nesneler: 4 dereceye kadar yakınından bakmak yeter
      let ac = .07; for (const g of ogeler) { if (!g.kucuk || g === S.oturan) continue; const v = g.orta.map((c, i) => c - o[i]), u = Math.hypot(...v); if (u > ERISIM || u < .05) continue; const a = Math.acos(sinirla((v[0] * d[0] + v[1] * d[1] + v[2] * d[2]) / u, -1, 1)); if (a < ac && izgara.vur(o, v.map((c) => c / u), u) >= u - .09) { ac = a; sec = g; } }
    }
    return sec;
  }
  function hedefBul() { S.hedef = S.gecis || S.ucus ? null : isinVur(0, 0); el.classList.toggle('hedefli', !!S.hedef); if (S.hedef && el.classList.contains('klavye')) etiketYaz(S.hedef); }
  const etiketYaz = (o) => { const t = etiketi(o); if (etiketEl.textContent !== t) etiketEl.textContent = t; };

  /* ---------- etkileşim çalıştırma ---------- */
  let sesB = null;
  function suSesi(ac) {
    if (!ses) return; try {
      if (!sesB && ac) { const c = new AudioContext(), b = c.createBuffer(1, c.sampleRate * 2, c.sampleRate), v = b.getChannelData(0); for (let i = 0; i < v.length; i++) v[i] = Math.random() * 2 - 1; const k = c.createBufferSource(); k.buffer = b; k.loop = true; const f = c.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = 2600; f.Q.value = .5; const g = c.createGain(); g.gain.value = 0; k.connect(f).connect(g).connect(c.destination); k.start(); sesB = { c, g }; }
      if (sesB) { if (ac) sesB.c.resume().catch(() => {}); sesB.g.gain.setTargetAtTime(ac ? .025 : 0, sesB.c.currentTime, .12); }
    } catch {}
  }
  function calistir(h) {
    const o = typeof h === 'string' ? ogeler.find((g) => g.kimlik === h) : h; if (!o || o.kilitli) return false;
    if (o.cikis) { on.cikis(); return true; }
    if (o.tip === 'otur') { if (S.oturan === o) kalk(); else otur(o); }
    else if (o.tip === 'isik') isik.hedef = isik.hedef ? 0 : 1;
    else { o.hedef = o.hedef ? 0 : 1; if (o.tip === 'musluk') suSesi(ogeler.some((g) => g.tip === 'musluk' && g.hedef)); }
    S.durgun = 0; if (o.tip === 'isik') isikYaz();
    on.etkilesim({ kimlik: o.kimlik, tip: o.tip, acik: o.tip === 'isik' ? !!isik.hedef : o.tip === 'otur' ? S.oturan === o : !!o.hedef }); hedefBul(); return true;
  }
  const gecisBaslat = (hedef, sure, son) => { S.gecis = { a: [S.x, S.y, S.z, S.yaw, S.egim], b: hedef, t: 0, sure: azHareket.matches ? .01 : sure, bakis: true, son }; S.vx = S.vy = 0; };
  function otur(o) { izBirak(); for (const g of ogeler) g.cekil = null; S.teker = 0; ipucuYaz(dokunmatik ? 'Kalkmak için yere dokun' : 'Kalkmak için yere tıkla'); kalkDugme.hidden = false; if (!S.oturan && !S.gecis) S.ayakta = [S.x, S.y]; S.oturan = o; const { konum: k, yaw, egim } = o.oturma; gecisBaslat([k[0], k[1], k[2], yaw, egim], .95); }
  const ipucuYaz = (t, sn = 6) => { if (ipucu.textContent !== t) ipucu.textContent = t; ipucu.classList.remove('soluk', 'gitti'); ipucuSaat = 0; ders.gecici = sn; ders.no = -1; };
  const adimlar = DERS(dokunmatik);
  function dersAdim(dt) { // sıradaki yapılmamış adım gösterilir; geçici ileti süresi dolunca derse dönülür
    if (ders.bak < .35) { if (S.wy) ders.bak += Math.abs(S.wy) * dt; } if (S.yol - ders.yol0 > .6) ders.yuru = 1;
    if (ders.gecici > 0 && (ders.gecici -= dt) > 0) return; const no = S.oturan ? 3 : adimlar.findIndex(([a]) => ders[a] < (a === 'bak' ? .35 : 1)), n = no < 0 ? 3 : no; if (n === ders.no) return; ders.no = n; if (n > 2) ipucu.classList.add('gitti'); else { ipucu.textContent = adimlar[n][1]; ipucu.classList.remove('soluk', 'gitti'); ipucuSaat = 8; }
  }
  function kalk() { if (!S.oturan) return; S.oturan = null; kalkDugme.hidden = true; ders.gecici = 0; if (/^Kalkmak/.test(ipucu.textContent)) { ipucu.classList.add('gitti'); ipucu.textContent = ''; ders.no = 3; } const [x, y] = serbest(...S.ayakta); gecisBaslat([x, y, GOZ, null, null], .6); }

  /* ---------- çarpışma ---------- */
  const lp = new V3(), lm4 = new M4(), acikMi = (o) => (o.baslangicta_acik ? !o.hedef : !!o.hedef);
  const kanatta = (o, M, x, y) => { lm4.copy(M).invert(); yerel(x, y, 1, lp).applyMatrix4(lm4); const b = o.kanatK; return Math.hypot(lp.x - sinirla(lp.x, b.min.x, b.max.x), lp.z - sinirla(lp.z, b.min.z, b.max.z)) < (o.dar ? .12 : YARICAP) + .01; };
  const yolunda = (o) => S.etkin && !S.oturan && !acikMi(o) && kanatta(o, o.baslangicta_acik ? o.sonM : o.kapaliM, S.x, S.y);                       // kapanan kapının yolunda duran oyuncu: kapı bekler
  let yumusak = false;                                                          // yürürken: üstüne açılan kapak oyuncuyu sıçratmaz, aşağıdaki yumuşak itme çeker
  function kanatlar(p, itis) { // kapı kanatları, düğümün kendi ekseninde kutu
    for (const o of ogeler) { if (!o.kanatK || !o.engel) continue; const M = o.t < .5 ? o.kapaliM : o.simdiM; lm4.copy(M).invert(); yerel(p[0], p[1], 1, lp).applyMatrix4(lm4); const b = o.kanatK, cx = sinirla(lp.x, b.min.x, b.max.x), cz = sinirla(lp.z, b.min.z, b.max.z); let dx = lp.x - cx, dz = lp.z - cz, u = Math.hypot(dx, dz); const Y = o.dar ? .12 : YARICAP; if (u >= Y - 1e-6) continue;
      if (u < 1e-6) { if (b.max.x - b.min.x < b.max.z - b.min.z) { dx = lp.x > (b.min.x + b.max.x) / 2 ? 1 : -1; dz = 0; } else { dx = 0; dz = lp.z > (b.min.z + b.max.z) / 2 ? 1 : -1; } u = 1; }
      itis.kapi = o; if (itis.yokla) return true; lp.x = cx + dx / u * Y; lp.z = cz + dz / u * Y; lp.applyMatrix4(M); p[0] = lp.x; p[1] = -lp.z; }
    // açık dolap kapağı, çekmece, fırın kapağı: açık hâlinin plan izi
    for (const o of ogeler) { if (!o.acikK || !o.hedef || o.gec || (yumusak && o.icte)) continue; const c = o.acikK, x = sinirla(p[0], c[0], c[2]), y = sinirla(p[1], c[1], c[3]); let dx = p[0] - x, dy = p[1] - y, u = Math.hypot(dx, dy); if (u >= YARICAP - (itis.yokla ? 2e-3 : 1e-6)) continue; if (itis.yokla) return true;
      if (u < 1e-6) { const s = [p[0] - c[0], c[2] - p[0], p[1] - c[1], c[3] - p[1]], i = s.indexOf(Math.min(...s)); p[i >> 1] = i === 0 ? c[0] - YARICAP : i === 1 ? c[2] + YARICAP : i === 2 ? c[1] - YARICAP : c[3] + YARICAP; } else { p[0] = x + dx / u * YARICAP; p[1] = y + dy / u * YARICAP; } }
    return false;
  }
  function it(p, itis = {}) {
    for (const c of duvarlar) { const x = sinirla(p[0], c[0], c[2]), y = sinirla(p[1], c[1], c[3]), dx = p[0] - x, dy = p[1] - y, u2 = dx * dx + dy * dy; if (u2 >= YARICAP * YARICAP) continue;
      if (u2 > 1e-10) { const u = Math.sqrt(u2); p[0] = x + dx / u * YARICAP; p[1] = y + dy / u * YARICAP; }
      else { const s = [p[0] - c[0], c[2] - p[0], p[1] - c[1], c[3] - p[1]], i = s.indexOf(Math.min(...s)); if (i === 0) p[0] = c[0] - YARICAP; else if (i === 1) p[0] = c[2] + YARICAP; else if (i === 2) p[1] = c[1] - YARICAP; else p[1] = c[3] + YARICAP; } }
    kanatlar(p, itis); p[0] = sinirla(p[0], SINIR[0] + YARICAP, SINIR[2] - YARICAP); p[1] = sinirla(p[1], SINIR[1] + YARICAP, SINIR[3] - YARICAP);
  }
  const sikisik = (x, y, kapili = true) => x < SINIR[0] + YARICAP - 1e-3 || x > SINIR[2] - YARICAP + 1e-3 || y < SINIR[1] + YARICAP - 1e-3 || y > SINIR[3] - YARICAP + 1e-3 || duvarlar.some((c) => Math.hypot(x - sinirla(x, c[0], c[2]), y - sinirla(y, c[1], c[3])) < YARICAP - 2e-3) || (kapili && kanatlar([x, y], { yokla: true }));
  function serbest(x, y) { if (!sikisik(x, y)) return [x, y]; for (let r = .1; r < 4; r += .1) for (let a = 0; a < 24; a++) { const p = [x + r * Math.cos(a * Math.PI / 12), y + r * Math.sin(a * Math.PI / 12)]; if (!sikisik(...p) && (!odalar.length || odaBul(...p))) return p; } return [x, y]; }
  function tusBakis(dt) { // oklar bakışı çevirir, Page Up/Down eğer; başlangıç ve bitiş yumuşak
    let d = 0, g = 0; for (const t of tuslar) { d += DON[t] ?? 0; g += EGIL[t] ?? 0; } const k = 1 - Math.exp(-dt * 10); S.wy += (d * 1.7 - S.wy) * k; S.we += (g * 1. - S.we) * k; if (!d && Math.abs(S.wy) < .002) S.wy = 0; if (!g && Math.abs(S.we) < .002) S.we = 0;
    if (S.wy || S.we) { S.yaw += S.wy * dt * (S.ayna ? -1 : 1); S.egim = sinirla(S.egim + S.we * dt, -EGIM_SINIR, EGIM_SINIR); if ((d || g) && S.gecis) S.gecis.bakis = false; if (g) S.ufuk = false; }
    // yere tıklayıp yürürken bakış kendiliğinden ufka toplanır; elle bakılınca bırakılır
    if (S.ufuk && !S.gecis && !S.oturan) { if (Math.abs(S.egim) <= .12) { S.ufuk = false; S.uf = 0; } else if (![...eller.values()].some((p) => !p.cubuk && p.yol >= esik(p))) { S.uf += (sinirla((Math.sign(S.egim) * .10 - S.egim) * 2.8, -1, 1) - S.uf) * (1 - Math.exp(-dt * 5)); S.egim += S.uf * dt; } }
  }
  /* ---------- tıkla-yürü ---------- */
  let zemin = null; const kapaliPoz = (o) => (o.baslangicta_acik ? o.sonM : o.kapaliM), acikPoz = (o) => (o.baslangicta_acik ? o.kapaliM : o.sonM), gecilen = (o) => o.gecisMi || o.bolme, kapaliDuruyor = (o) => (o.baslangicta_acik ? o.t > .5 : o.t < .5);
  function kanatIzi(o, M) { const b = o.kanatK, e = M.elements, u = Math.hypot(e[0], e[2]) || 1; lp.set((b.min.x + b.max.x) / 2, 0, (b.min.z + b.max.z) / 2).applyMatrix4(M); return { obb: [lp.x, -lp.z, e[0] / u, -e[2] / u, (b.max.x - b.min.x) / 2 * u, (b.max.z - b.min.z) / 2 * u], r: (o.dar ? .12 : YARICAP) + .004 }; }
  // geçiş kapıları açık duruşlarıyla engeldir (kapalıysa yaklaşınca açılır); dış kapı ve kilitli kapı kapalı duruşuyla
  const zeminHazir = () => (zemin ??= zeminKur({ sinir: SINIR, yaricap: YARICAP, engeller: [...duvarlar.map((k) => ({ k })), ...ogeler.filter((o) => o.kanatK).map((o) => kanatIzi(o, gecilen(o) ? acikPoz(o) : o.kapaliM))] }));
  const ekler = () => ogeler.filter((o) => o.acikK && o.hedef).map((o) => ({ k: o.acikK })), basYer = () => (S.oturan ? serbest(...S.ayakta) : S.gecis ? [S.gecis.b[0], S.gecis.b[1]] : [S.x, S.y]);
  /** Dairenin yürünen ana alanından bir nokta: ondan ulaşılamayan cepler (koltuk arkası, pencere önü) hedef olmaz. */
  const anaYer = (ek) => { const z = zeminHazir(); for (const a of ['salon', 'koridor', 'mutfak']) { const d = DURAK[a]; if (d && z.bos(d[0], d[1], ek)) return [d[0], d[1]]; } const d = durakBul(odalar[0]); return d?.yer ?? basYer(); };
  /** Tıklanan yere en yakın, yürünerek varılan boş nokta, aynı odada: önce r, yoksa 1,2 m içinde. Cepte duran kişi ana alana geçer. */
  function varilir(x, y, r = .5) {
    if (!odalar.length) return null; const od = odaBul(x, y), z = zeminHazir(), ek = ekler(), uygun = (a, b) => { const q = odaBul(a, b); return od ? q === od : !!q; }, b = basYer(), ana = anaYer(ek), l = z.ulasilir(b, ana, ek) ? [b] : [b, ana];
    for (const u of [r, Math.max(r, 1.2)]) for (const q of l) { const v = z.enYakin(x, y, u, { bas: q, ek, uygun }); if (v) return v; } return null;
  }
  function izBirak() { if (S.iz) { hedefHalka.ist = 0; S.iz = null; S.by = S.be = 0; const v = Math.hypot(S.vx, S.vy); if (v > YURU) { S.vx *= YURU / v; S.vy *= YURU / v; } } S.bekle = null; }
  /** Yürüyüşü başlatır. bakis: yol yönüne dön; son: { yaw, egim } varışta bakış; varinca: varınca çalışır. */
  function yuruBaslat(h, sec = {}) {
    if (ogeler.some((o) => o.cekil)) { S.bekle = () => { if (!yuruBaslat(h, sec) && S.tur) turSonraki(); }; return true; }                    // üstümüze açılan kapıdan geri çekiliyoruz: bitince (en çok 1 sn) yürünür
    const { bakis = false, son = null, varinca = null, halka = true } = sec; S.teker = 0;
    if (S.oturan || S.gecis) { if (S.oturan) { const o = S.oturan; kalk(); on.etkilesim({ kimlik: o.kimlik, tip: 'otur', acik: false }); } S.bekle = () => yuruBaslat(h, sec); return true; }
    const atla = () => { izBirak(); S.karar = { t: 0, f: () => { [S.x, S.y] = h; S.yol += .7; S.vx = S.vy = S.salinim = 0; if (son) { S.yaw = son.yaw; S.egim = son.egim ?? 0; } for (const o of ogeler) if (o.kanatK && o.t < .5) o.engel = !kanatta(o, o.kapaliM, S.x, S.y); varinca?.(); } }; return true; }; if (azHareket.matches) return atla();
    const y = zeminHazir().yol([S.x, S.y], h, { ek: ekler() }); if (!y) { const ek = ekler(), z = zeminHazir(); if (z.bos(h[0], h[1], ek) && !z.ulasilir([S.x, S.y], anaYer(ek), ek)) return atla(); izBirak(); return false; }                    // kararma yalnız az harekette ve cepte kalmış kişiyi ana alana çıkarırken
    // kapı üstümüze doğru açılıyorsa kanadın süpürdüğü yerin dışında beklenir; içindeysek önce kısa bir geri adım
    let nokta = y.nokta, geri = 0; const bak = () => { const iz = izle(nokta), kapi = []; for (const o of ogeler) if (o.kanatK && gecilen(o)) { const M = kapaliPoz(o); for (let s = geri; s <= iz.boy; s += .04) if (kanatta(o, M, ...iz.yer(s))) { let q = s; if (o.supur && !acikMi(o)) while (q > geri && supurulen(o, ...iz.yer(q - .04))) q -= .04; kapi.push([o, s, s - q > .15 ? Math.max(0, q) : null]); break; } } return [iz, kapi]; };
    let [iz, kapi] = bak(); { const ic = kapi.find(([, , q]) => q !== null && q < .05); if (ic) { const p = geriYer(ic[0]), a = p && zeminHazir().yol([S.x, S.y], p, { ek: ekler() }), c = a && a.boy < 1.8 && zeminHazir().yol(p, h, { ek: ekler() }); if (c) { nokta = [...a.nokta, ...c.nokta.slice(1)]; geri = a.boy; [iz, kapi] = bak(); } else ic[2] = null; } }
    // hız: kısa yolda yürüyüş; uzadıkça hızlanır, yol 3,4 saniyeyi geçmez (kapı beklemesiyle en çok ~4)
    const L = iz.boy, a = 2.6 + 3.4 * sinirla((L - 3) / 5, 0, 1), T = 3.3, dis = T * T - 4 * L / a, vmax = sinirla(dis > 0 ? (T - Math.sqrt(dis)) * a / 2 : 6, YURU, 6);
    S.iz = { iz, s: 0, v: Math.min(vmax, Math.hypot(S.vx, S.vy)), vmax, a, kapi, geri, bakis, son, varinca, sec, hedef: h, takili: 0, donus: 0 }; S.by = S.be = 0; S.ufuk = !son && !bakis; S.uf = 0; if (halka) hedefHalka.koy(h); else hedefHalka.ist = 0; return true;
  }
  /** Nokta, kapının ya da kapağın açılırken süpürdüğü yerde mi? */
  const supurulen = (o, x, y, pay = YARICAP + .06) => !!o.supur?.some((k) => uzakK(k, x, y) < pay);
  /** Kapı henüz açılmamışken önünden çekilinecek en yakın yer. */
  const ustume = (o) => { const k = o.supur[o.supur.length - 1], e = o.k[3] - o.k[0] > o.k[4] - o.k[1] ? 1 : 0; return ([S.x, S.y][e] - o.orta[e]) * ((k[e] + k[e + 2]) / 2 - o.orta[e]) > 0; };                    // kanat bulunduğumuz yana mı açılıyor
  const geriYer = (o, r = 1.4) => { const z = zeminHazir(), od = odaBul(S.x, S.y); return z.enYakin(S.x, S.y, r, { bas: [S.x, S.y], ek: ekler(), uygun: (x, y) => !supurulen(o, x, y, YARICAP + .08) && odaBul(x, y) === od }); };
  function bakisaDon(yaw, egim, dt) { const k = 1 - Math.exp(-dt * 9), f = aciFarki(S.yaw, yaw), g = egim - S.egim; S.by += (sinirla(f * 3.6, -2.5, 2.5) - S.by) * k; S.be += (sinirla(g * 3.2, -1.2, 1.2) - S.be) * k; S.yaw += S.by * dt; S.egim = sinirla(S.egim + S.be * dt, -EGIM_SINIR, EGIM_SINIR); return Math.abs(f) < .03 && Math.abs(g) < .04; }
  function izIlerle(dt) {
    const I = S.iz, z = I.iz, kal = z.boy - I.s; let sinir = kal;
    for (const [o, s, q] of I.kapi) { if (I.s > s && !kanatta(o, kapaliPoz(o), S.x, S.y)) continue; const dur = q === null ? s - .05 : q; if (!acikMi(o) && dur - I.s < (I.geri > 0 && dur <= I.geri + .05 ? .3 : Math.max(.9, I.v * .9))) calistir(o); if (kapaliDuruyor(o) || (q !== null && I.s <= dur + .02 && o.t < .7)) sinir = Math.min(sinir, Math.max(0, dur - I.s)); }
    if (S.iz !== I) return; const ister = Math.min(I.vmax, Math.sqrt(2 * I.a * sinir), sinir * 7 + .02); I.v += sinirla(ister - I.v, -I.a * 2.5 * dt, I.a * dt); const ds = Math.min(kal, Math.max(0, I.v) * dt), p = z.yer(I.s + ds), k = 1 - Math.exp(-dt * 9);
    if (ds > 1e-6 && sikisik(p[0], p[1])) { I.v = 0; I.takili += dt; } else { S.vx = (p[0] - S.x) / dt; S.vy = (p[1] - S.y) / dt; S.yol += Math.hypot(p[0] - S.x, p[1] - S.y); [S.x, S.y] = p; I.s += ds; if (I.v < .05 && kal > .05) I.takili += dt; else I.takili = 0; }
    S.salinim += (Math.min(1, I.v / YURU, (YURU / Math.max(.1, I.v)) ** 1.5) - S.salinim) * k;                                   // hızlı yürüyüşte baş salınımı azalır
    if (I.takili > 1.6) { if (!I.yeni && yuruBaslat(I.hedef, I.sec)) { if (S.iz) S.iz.yeni = true; } else { const t = S.tur; izBirak(); if (t) turSonraki(); } return; }
    const vardi = z.boy - I.s < .012; let dondu = true; if (I.son && (vardi || kal < 1.1 + I.v * .25)) dondu = bakisaDon(I.son.yaw, I.son.egim ?? 0, dt); else if (I.bakis && I.s >= I.geri) { const q = z.yer(Math.min(z.boy, I.s + .55 + I.v * .3)), dx = q[0] - S.x, dy = q[1] - S.y; if (Math.hypot(dx, dy) > .15) bakisaDon(Math.atan2(-dx, dy), -.05, dt); }
    if (!vardi) return; S.vx = S.vy = 0; I.donus += dt; hedefHalka.ist = 0; S.salinim += (0 - S.salinim) * k; if (dondu || !I.son || I.donus > 2) { S.iz = null; S.by = S.be = 0; I.varinca?.(); }
  }
  /** Nesnenin önünde durulacak yer: yakın, boş, yürünerek varılan, nesneyi gören; açılan kapağın süpürdüğü yerde ve açık kapağın görüşü kestiği yanda durulmaz. */
  function onuBul(g, n) {
    const z = zeminHazir(), ek = ekler(), b = basYer(), T = g.kucuk || g.acikK ? g.orta : n, ana = anaYer(ek), kok = z.ulasilir(b, ana, ek) ? [b] : [b, ana], dolap = boyDolap(g), ist = dolap ? 1.75 : sinirla(Math.abs(T[2] - GOZ) / .93, 1.05, 1.6), acilir = g.tip === 'kapi' && !(g.kanatK ? acikMi(g) : g.hedef);
    for (const [R, kacin] of [[ERISIM - .12, true], [ERISIM - .12, false], [3.4, false]]) { const l = [], G = R > 3 ? 3.2 : 1.9; for (let x = T[0] - G; x <= T[0] + G; x += .1) for (let y = T[1] - G; y <= T[1] + G; y += .1) { const u = Math.hypot(x - T[0], y - T[1], GOZ - T[2]), yer = Math.hypot(x - T[0], y - T[1]); if (u > R || yer < .35 || !odaBul(x, y) || !z.bos(x, y, ek)) continue; if (g.acikK && uzakK(g.acikK, x, y) < YARICAP + .02) continue;
        let bedel = Math.hypot(x - b[0], y - b[1]) + (dolap ? 2 : .5) * Math.abs(yer - ist) + (R > 3 ? 3 * yer : 0); if (acilir && kacin && g.supur) { if (supurulen(g, x, y)) continue; bedel += kesme(g, x, y, T); } l.push([bedel, x, y, u]); }
      l.sort((a, c) => a[0] - c[0]); let yedek = null; for (const [, x, y, u] of l.slice(0, 700)) { if (!kok.some((q) => z.ulasilir(q, [x, y], ek))) continue; yedek ??= [x, y]; const o = [x, y, GOZ], d = [T[0] - x, T[1] - y, T[2] - GOZ].map((v) => v / u); if (izgara.vur(o, d, u) < u - .14) continue; return { yer: [x, y], T }; } if (yedek) return { yer: yedek, T }; }
    return null;
  }
  /** Açılmış kapak bakışın ortasına ne kadar giriyor (0: hiç). */
  function kesme(g, x, y, T) { const k = g.supur[g.supur.length - 1], w = Math.atan2(T[1] - y, T[0] - x); let a = 1e9, b = -1e9; for (const [p, q] of [[k[0], k[1]], [k[0], k[3]], [k[2], k[1]], [k[2], k[3]]]) { const f = aciFarki(w, Math.atan2(q - y, p - x)); a = Math.min(a, f); b = Math.max(b, f); } if (Math.hypot((k[0] + k[2]) / 2 - x, (k[1] + k[3]) / 2 - y) > Math.hypot(T[0] - x, T[1] - y) + .3) return 0; return a < 0 && b > 0 ? 2.5 : Math.max(0, .5 - Math.min(Math.abs(a), Math.abs(b))) * 3; }
  // varışta bakış: boy nesnesinde (kapı, dolap, perde, koltuk) düz, alçaktaki ve yüksektekinde en çok ±0,35
  const boyDolap = (g) => g.tip === 'kapi' && !g.kanatK && !!g.acikK && g.k[5] - g.k[2] > 1.2;                    // içi görünsün diye biraz geriden açılır
  const boylu = (g) => !!g.kanatK || g.tip === 'perde' || g.tip === 'otur' || g.k[5] - g.k[2] > 1.2;
  const bakisYonu = (p, T, g) => { const u = boylu(g) ? .1 : .35; return { yaw: Math.atan2(-(T[0] - p[0]), T[1] - p[1]), egim: sinirla(Math.atan2(T[2] - GOZ, Math.hypot(T[0] - p[0], T[1] - p[1])), -u, u) }; };
  function yaklas(g, n) { const b = onuBul(g, n), acikti = g.kanatK && acikMi(g); if (!b) return false; return yuruBaslat(b.yer, { son: bakisYonu(b.yer, b.T, g), halka: false, varinca: () => { if (!(gecilen(g) && !acikti && acikMi(g))) calistir(g); } }); }       // yolda kendiliğinden açılan kapı yeniden kapatılmaz
  /** Erişimdeki nesneyi kullanır; açılacak kapağın önünde ya da görüşü kapatacağı yanda duruluyorsa önce uygun yere geçilir. */
  function kullan(g) {
    const acik = () => (g.kanatK ? acikMi(g) : !!g.hedef); if (g.tip === 'kapi' && g.supur && !g.kilitli && !g.cikis && !S.oturan && !S.gecis && !acik()) { const T = g.orta, onde = supurulen(g, S.x, S.y, YARICAP), ne = g.kanatK ? 0 : kesme(g, S.x, S.y, T), w = Math.abs(aciFarki(S.yaw, Math.atan2(-(T[0] - S.x), T[1] - S.y))), yan = !g.kanatK && (ne > .7 || w > .6), u0 = Math.hypot(T[0] - S.x, T[1] - S.y), dip = boyDolap(g) && u0 < 1.45;                    // yandan bakılıyorsa kapak görüşün önüne açılır
      if (onde || yan || dip) { const b = g.kanatK ? null : onuBul(g, T), p = b && !supurulen(g, ...b.yer, YARICAP) && (onde || kesme(g, ...b.yer, T) <= Math.max(ne, 1.2)) && (onde || yan || Math.hypot(T[0] - b.yer[0], T[1] - b.yer[1]) > u0 + .2) ? b.yer : onde ? geriYer(g) : null; if (p && yuruBaslat(p, { son: bakisYonu(p, T, g), halka: false, varinca: () => { if (!acik()) calistir(g); } })) return; } }
    calistir(g);
  }

  /** Tıklanan yer: önce nesne, yoksa yürünecek yer. t: nesneye uzaklık. */
  const UZAKTAN = new Set(['perde', 'ekran', 'isik']), hemen = (g, t) => t < ERISIM || UZAKTAN.has(g.tip);            // perde, ışık ve televizyon odanın öbür ucundan da çalışır; ötekilere yürünür
  /** Açık kapı araya girmez: erişim dışındaysa, etiketi görünmüyorsa ya da parmak camına değdiyse tıklama arkasına geçer. */
  function secim(px, py, gorunur) {
    const r = kapsayici, nx = px / r.clientWidth * 2 - 1, ny = 1 - py / r.clientHeight * 2; kamera.updateMatrixWorld(); isin.setFromCamera(gv2.set(nx, ny, 0), kamera); isin.near = 0; isin.far = 16;
    const o3 = isin.ray.origin.clone().applyMatrix4(tersKok), d3 = isin.ray.direction.clone().transformDirection(tersKok), o = [o3.x, -o3.z, o3.y], d = [d3.x, -d3.z, d3.y], dur = Math.min(16, izgara.vur(o, d, 16)); const yapi = izgara.yapi, yer = o.map((v, i) => v + d[i] * dur); let en = dur + .05, sec = null;
    for (const g of ogeler) { if (g === S.oturan) continue; let t = Infinity; if (g.minder) t = dur < 16 && oturur(g, yer) ? dur : Infinity; else if (g.kutu) t = kutuVur(o, d, g.kutu); else { const acik = g.kanatK && gecilen(g) && acikMi(g); if (acik && gorunur !== undefined && gorunur !== g) continue; kesisen.length = 0; for (const a of g.aglar) if (!(acik && S.girdi === 'dokun' && agTuru.get(a) === 'CAM')) isin.intersectObject(a, false, kesisen); for (const k of kesisen) t = Math.min(t, k.distance); if (acik && t >= ERISIM) continue; } if (t < en) { en = t; sec = g; } }
    if (!sec) { let ac = .06; for (const g of ogeler) { if (!g.kucuk || g === S.oturan) continue; const v = g.orta.map((c, i) => c - o[i]), u = Math.hypot(...v); if (u > 4.5 || u < .05) continue; const a = Math.acos(sinirla((v[0] * d[0] + v[1] * d[1] + v[2] * d[2]) / u, -1, 1)) * Math.max(1, u / ERISIM); if (a < ac && izgara.vur(o, v.map((c) => c / u), u) >= u - .09) { ac = a; sec = g; en = u; } } }
    if (!sec) { const q = perdePayi(o, d, Math.min(PERDE_ERISIM, dur + .05)); if (q) { sec = q.oge; en = q.t; } }
    if (sec) return { oge: sec, t: en, nokta: o.map((v, i) => v + d[i] * en) };
    // duvar, tavan, cam ve yüksek eşya yürütmez; zemin ve alçak eşyanın dibi yürütür (halkanın göründüğü yer)
    const hz = yer[2]; if (!(dur < 15) || hz < -.15 || hz > (yapi ? .15 : 1.05)) return {}; const v = varilir(yer[0], yer[1]); return v ? { zemin: v } : {};
  }
  // imleç kıpırdamadan (dokunmada hemen ardından) gelen tıklama: görüntü altından kaymıştır; yeni denk gelen nesne ya da açık kapı çalışmaz
  const ayniYer = (x, y) => !!S.son && Math.hypot(x - S.son.x, y - S.son.y) <= (S.girdi === 'dokun' ? 24 : 6) && (S.girdi !== 'dokun' || performance.now() - S.son.t < 1500);
  function tikla(px, py, uzer) {
    if (S.ucus || S.karar) return; const ayni = ayniYer(px, py), q = secim(px, py, ayni && !S.son.g ? null : S.girdi === 'fare' ? uzer ?? null : undefined), g = q.oge, y = q.zemin; S.durgun = 0;
    if (ayni && g && S.son.g && g !== S.son.g) { S.son.t = performance.now(); return; } S.son = { x: px, y: py, g: g ?? null, t: performance.now() };
    if (g) { if (g.kilitli) return; ders.kullan = 1; if (hemen(g, q.t)) { if (g.tip !== 'isik' && g.tip !== 'ekran' && g.tip !== 'perde') izBirak(); kullan(g); } else if (!yaklas(g, q.nokta)) izBirak(); }
    else if (y) yuruBaslat(y); else if (S.oturan) kalk();
  }
  kalkDugme.addEventListener('click', () => { const o = S.oturan; if (!o) return; kalk(); on.etkilesim({ kimlik: o.kimlik, tip: 'otur', acik: false }); });

  /* ---------- zemindeki halka ---------- */
  const halkaGeo = birakilir(new THREE.PlaneGeometry(.62, .62).rotateX(-Math.PI / 2));
  function halkaYap() {
    const u = { uA: { value: 0 }, uR: { value: .56 }, pozlama: ortak.pozlama, gecis: ortak.gecis }, m = birakilir(new THREE.ShaderMaterial({ uniforms: u, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
      vertexShader: 'varying vec2 vQ; void main(){ vQ = position.xz / .31; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }',
      fragmentShader: 'varying vec2 vQ; uniform float uA, uR; void main(){ float r = length(vQ), w = fwidth(r), c = 1. - smoothstep(.03, .03 + w * 1.5, abs(r - uR)), h = exp(-pow((r - uR) / .11, 2.)) * .22 + (1. - smoothstep(0., uR, r)) * .10; float a = clamp(c * .95 + h, 0., 1.) * uA * (1. - smoothstep(.9, 1., r)); gl_FragColor = vec4(vec3(1., .70, .36) * a * .62, a * .8); }' }));
    const o = new THREE.Mesh(halkaGeo, m); o.name = 'HALKA'; o.renderOrder = 2.5; o.layers.set(1); o.position.y = .022; o.visible = false; kok.add(o);
    return { o, ist: 0, a: 0, vur: 0, koy(p) { yerel(p[0], p[1], .022, o.position); this.ist = 1; this.vur = azHareket.matches ? 0 : 1; }, sil() { this.ist = this.a = 0; u.uA.value = 0; o.visible = false; }, adim(dt) { if (!this.ist && !this.a) return; this.a += (this.ist - this.a) * (1 - Math.exp(-dt * (this.ist > this.a ? 14 : 8))); if (this.a < .01 && !this.ist) this.a = 0; this.vur = Math.max(0, this.vur - dt * 2.6); u.uA.value = this.a; u.uR.value = .56 + .26 * this.vur * this.vur; o.visible = this.a > 0; o.updateMatrixWorld(); } };
  }
  const imlecHalka = halkaYap(), hedefHalka = halkaYap();

  /* ---------- imlecin altındaki hedef, sıcak noktalar ---------- */
  function uzerBul() {
    const f = S.girdi === 'fare' && imlec.var && !eller.size && !S.tur && !S.gecis && !S.ucus && !S.karar; let q = {}; if (f) { const r = kapsayici.getBoundingClientRect(); const x = imlec.x - r.left, y = imlec.y - r.top, ayni = ayniYer(x, y); q = secim(x, y, ayni && !S.son.g ? null : undefined); if (ayni && S.son.g && q.oge && q.oge !== S.son.g) q = {}; }
    S.uzer = q.oge ?? null; S.uzerYakin = !!q.oge && hemen(q.oge, q.t); S.zemin = q.zemin ?? null; el.classList.toggle('ustunde', !!S.uzer); if (S.uzer) { etiketYaz(S.uzer); imlecEtiket(); } if (!eller.size) kapsayici.style.cursor = S.uzer ? 'pointer' : '';
    if (S.zemin) yerel(S.zemin[0], S.zemin[1], .022, imlecHalka.o.position); imlecHalka.ist = S.zemin ? .8 : 0;
  }
  function imlecEtiket() { const r = kapsayici.getBoundingClientRect(), w = etiketEl.offsetWidth, h = etiketEl.offsetHeight; let x = imlec.x - r.left + 16, y = imlec.y - r.top + 18; if (x + w > r.width - 8) x -= w + 28; if (y + h > r.height - 8) y -= h + 30; for (const q of [$('.arac'), haritaKap, kalkDugme]) { const k = q.getBoundingClientRect(), a = k.top - r.top; if (k.width && x < k.right - r.left + 6 && x + w > k.left - r.left - 6 && y < k.bottom - r.top + 4 && y + h > a - 4) y = Math.min(imlec.y - r.top - h - 12, a - h - 6); } el.style.setProperty('--ex', Math.round(x) + 'px'); el.style.setProperty('--ey', Math.round(y) + 'px'); }
  function sicakYer(o) { // noktanın konacağı yer (plan ekseni)
    if (o.kutu) return [o.orta[0], o.orta[1], o.k[5] + .04];
    if (o.tip === 'perde') { const { k, e, sonda, w } = o.kanat[0], p = [(k[0] + k[3]) / 2, (k[1] + k[4]) / 2, 1.35]; if (o.t > .5) p[e] = sonda ? k[e + 3] - w - .04 : k[e] + w + .04; return p; }
    if (o.kanatK) { const b = o.kanatK; gv.set((b.min.x + b.max.x) / 2, 0, (b.min.z + b.max.z) / 2).applyMatrix4(o.simdiM); return [gv.x, -gv.z, 1.05]; } return o.orta;
  }
  function sicakKur() {
    const W = kapsayici.clientWidth, H = kapsayici.clientHeight, g = [S.x, S.y, S.z], l = [], r0 = kapsayici.getBoundingClientRect(), yasak = [haritaKap, $('.arac'), ipucu, kalkDugme, cubuk].map((q) => q.getBoundingClientRect()).filter((q) => q.width);
    for (const o of ogeler) { if (o === S.oturan || o.kilitli) continue; const p = sicakYer(o), d = p.map((c, i) => c - g[i]), u = Math.hypot(...d); if (u > ERISIM + .1 || u < .3) continue;
      yerel(...p, gv).applyMatrix4(kok.matrixWorld).project(kamera); if (gv.z > 1 || Math.abs(gv.x) > .94 || Math.abs(gv.y) > .84) continue; const x = (gv.x * .5 + .5) * W, y = (.5 - gv.y * .5) * H; if (yasak.some((q) => x > q.left - r0.left - 14 && x < q.right - r0.left + 14 && y > q.top - r0.top - 14 && y < q.bottom - r0.top + 14)) continue; if (izgara.vur(g, d.map((c) => c / u), u) < u - .16) continue; l.push([u, x, y, o]); }
    l.sort((a, b) => a[0] - b[0]); const sec = []; for (const q of l) { if (sec.length >= 6) break; if (sec.every((s) => Math.hypot(s[1] - q[1], s[2] - q[2]) > 78)) sec.push(q); }
    sicaklar.forEach((e, i) => { const q = sec[i]; e.classList.toggle('var', !!q); if (q) e.style.transform = `translate(${q[1].toFixed(1)}px,${q[2].toFixed(1)}px)`; }); S.sicak = sec.map((q) => q[3].kimlik);
  }
  function sicakAdim(dt) { const oynuyor = S.iz || S.gecis || S.ucus || S.karar || S.tur || eller.size || tuslar.size || Math.hypot(S.vx, S.vy) > .03 || S.wy; if (oynuyor) S.durgun = 0; else S.durgun += dt; if (S.durgun < .8) { if (S.sicak) { S.sicak = null; for (const e of sicaklar) e.classList.remove('var'); } } else if (!S.sicak) sicakKur(); }

  /* ---------- odalar: durma noktaları, harita, liste ---------- */
  const m2Yaz = (v) => (v < 5 ? v.toFixed(1).replace('.', ',') : String(Math.round(v))), odaMetin = (o) => (o ? o.ad + (o.m2 ? ` · ${m2Yaz(o.m2)}\u00a0m²` : '') : '');
  const durakBul = (o) => { const d = DURAK[o.anahtar], z = zeminHazir(); if (d && z.bos(d[0], d[1]) && icinde(o.cokgen, d[0], d[1])) return { yer: [d[0], d[1]], yaw: d[2], egim: d[3] }; const m = [(o.k[0] + o.k[2]) / 2, (o.k[1] + o.k[3]) / 2], p = z.enYakin(m[0], m[1], 1.6, { uygun: (x, y) => icinde(o.cokgen, x, y) }); return p && { yer: p, yaw: Math.atan2(-(m[0] - p[0]), m[1] - p[1]) || 0, egim: -.05 }; };
  /** Açık kapak ya da çekmece yolu kesiyorsa yalnız kesenleri kapatır. */
  function yolAc(oda, d) {
    const acik = ogeler.filter((o) => o.acikK && o.hedef), z = zeminHazir(), b = basYer(), var_ = (l) => { const ek = l.map((o) => ({ k: o.acikK })), p = z.bos(...d.yer, ek) ? d.yer : z.enYakin(...d.yer, 1, { bas: b, ek, uygun: (x, y) => odaBul(x, y) === oda }); return !!p && !!z.yol(b, p, { ek }); };
    if (!acik.length || !var_([])) return false; const kalan = []; for (const o of acik) if (var_([...kalan, o])) kalan.push(o); for (const o of acik) if (!kalan.includes(o)) calistir(o); return true;
  }
  function odayaGit(o, ek = {}) { const oda = typeof o === 'string' ? odalar.find((q) => q.ad === o || q.anahtar === o) : o, d = oda && durakBul(oda); if (!d) return false; if (ogeler.some((g) => g.cekil)) { S.bekle = () => { if (!odayaGit(oda, ek) && S.tur) turSonraki(); }; return true; }                    // kapıdan geri çekilme bitince
    const dene = () => { const p = zeminHazir().bos(...d.yer, ekler()) ? d.yer : varilir(...d.yer, 1); return !!p && yuruBaslat(p, { bakis: true, son: { yaw: d.yaw, egim: d.egim }, halka: false, ...ek }); }; if (dene() || (yolAc(oda, d) && dene())) return true; if (!S.tur) ipucuYaz('Oraya şu an geçilemiyor', 3); return false; }
  // farede harita hep aynı boydadır: üzerine gelinen oda vurgulanır, tıklanan odaya gidilir. Dokunmada ilk dokunuş büyütür, ikincisi odayı seçer
  function haritaBuyu(v) { if (haritaKap.classList.contains('buyuk') !== v) { haritaKap.classList.toggle('buyuk', v); if (S.etkin) miniKur(); } if (!v) mini.oda = null; odaYaz(); if (S.etkin) miniCiz(); }
  function odaYaz() { const t = haritaKap.classList.contains('buyuk') ? 'Gitmek için bir odaya dokun' : odaMetin(mini.oda ?? S.oda); if (odaEl.textContent !== t) odaEl.textContent = t; }
  const haritaOda = (e) => { const r = harita.getBoundingClientRect(), x = SINIR[0] + ((e.clientX - r.left) / r.width * mini.w - 2) / mini.o, y = SINIR[1] + (mini.h - 2 - (e.clientY - r.top) / r.height * mini.h) / mini.o; return odaBul(x, y) ?? odalar.reduce((a, o) => { const u = uzakK(o.k, x, y); return u < .35 && (!a || u < a.u) ? { o, u } : a; }, null)?.o ?? null; };
  const fareMi = (e) => (e.pointerType || mini.tip) === 'mouse', odaUstu = (o) => { mini.oda = o; haritaKap.style.cursor = o ? 'pointer' : 'default'; odaYaz(); miniCiz(); };
  haritaKap.addEventListener('pointerdown', (e) => { mini.tip = e.pointerType; }); haritaKap.addEventListener('pointerleave', (e) => { if (e.pointerType === 'mouse' && S.etkin) odaUstu(null); });
  haritaKap.addEventListener('pointermove', (e) => { if (e.pointerType === 'mouse' && S.etkin) odaUstu(haritaOda(e)); });
  haritaKap.addEventListener('click', (e) => { if (!S.etkin) return; if (S.tur) { turBitir(); return; } const f = fareMi(e); yardimAc(false); odaAc(false); if (!f && !haritaKap.classList.contains('buyuk')) { haritaBuyu(true); return; } const o = haritaOda(e); if (!o) return; haritaBuyu(false); odayaGit(o); });
  function odaAc(v) { if (v) { turBitir(); yardimAc(false); haritaBuyu(false); [...odaListe.children].forEach((b, i) => (odalar[i] === S.oda ? b.setAttribute('aria-current', 'true') : b.removeAttribute('aria-current'))); } odaListe.hidden = !v; odaDugme.setAttribute('aria-expanded', String(v)); }
  odaDugme.addEventListener('click', (e) => { odaAc(odaListe.hidden); if (!odaListe.hidden && !e.detail) (odaListe.querySelector('[aria-current]') ?? odaListe.firstElementChild)?.focus(); });
  odaListe.addEventListener('focusout', (e) => { if (e.relatedTarget && !odaListe.contains(e.relatedTarget) && e.relatedTarget !== odaDugme) odaAc(false); });
  for (const o of odalar) { const b = document.createElement('button'), ustu = (v) => () => { mini.oda = v; if (S.etkin) { odaYaz(); miniCiz(); } }; b.type = 'button'; { const [ad, m] = odaMetin(o).split(' · '); b.append(ad); if (m) { const e = document.createElement('span'); e.textContent = ' · ' + m; b.append(e); } } b.addEventListener('click', (e) => { odaAc(false); mini.oda = null; if (!e.detail) odaDugme.focus(); odayaGit(o); }); b.addEventListener('focus', ustu(o)); b.addEventListener('pointerenter', ustu(o)); b.addEventListener('blur', ustu(null)); b.addEventListener('pointerleave', ustu(null)); odaListe.append(b); }

  /* ---------- araç çubuğu: gezdir, ışıklar, yardım ---------- */
  const isikYaz = () => isikDugme.setAttribute('aria-pressed', String(!!isik.hedef));
  isikDugme.addEventListener('click', () => { const o = ogeler.find((q) => q.tip === 'isik'); if (o) calistir(o); });
  { const f = dokunmatik ? 'dokun' : 'tıkla', dl = (l) => '<dl>' + l.map(([a, b]) => `<dt>${a}</dt><dd>${b}</dd>`).join('') + '</dl>'; yardim.innerHTML = '<b>Dairede gezinme</b>' + dl([['Yere ' + f, 'yürü'], ['Sürükle', 'etrafa bak'], ['Nesneye ' + f, 'kullan'], ['Haritada odaya ' + f, 'o odaya git']]) + (dokunmatik ? dl([['Soldaki daireyi sürükle', 'yürü']]) : '<hr>' + dl(IPUCU_KLAVYE.split(' · ').map((q) => q.split(': ')))); }
  function yardimAc(v) { yardim.hidden = !v; yardimDugme.setAttribute('aria-expanded', String(v)); }
  yardimDugme.addEventListener('click', () => { const v = yardim.hidden; if (v) { odaAc(false); haritaBuyu(false); } yardimAc(v); });
  const TUR = ['salon', 'mutfak', 'giris_holu', 'banyo', 'yatak', 'ebeveyn_yatak', 'ebeveyn_banyo', 'balkon', 'salon'];
  function turBaslat() { yardimAc(false); odaAc(false); haritaBuyu(false); izBirak(); const l = TUR.map((a) => odalar.find((o) => o.anahtar === a)).filter(Boolean); S.tur = { l: l.length ? l : odalar, i: -1, bekle: 0 }; ders.bak = ders.yuru = 1; gezDugme.textContent = 'Durdur'; gezDugme.setAttribute('aria-pressed', 'true'); turSonraki(); }
  function turSonraki() { const T = S.tur; if (!T) return; T.i++; T.bekle = 0; durakAd.classList.remove('var'); const o = T.l[T.i]; if (!o) { turBitir(); return; } if (!odayaGit(o, { varinca: () => { if (S.tur !== T) return; T.bekle = 1e-6; T.yaw = S.yaw; durakAd.textContent = odaMetin(o); durakAd.classList.add('var'); } })) turSonraki(); }
  function turBitir() { if (!S.tur) return; S.tur = null; izBirak(); S.karar = null; kararma.style.opacity = 0; durakAd.classList.remove('var'); gezDugme.textContent = 'Gezdir'; gezDugme.setAttribute('aria-pressed', 'false'); }
  gezDugme.addEventListener('click', () => { if (S.tur) turBitir(); else turBaslat(); });
  // fareyle basılan düğme odağı tutmasın: boşluk tuşu onu yeniden çalıştırmasın, E ve yürüme hemen işlesin
  el.addEventListener('click', (e) => { if (e.detail) e.target.closest?.('button')?.blur(); });
  function turAdim(dt) { const T = S.tur; if (!T?.bekle) return; T.bekle += dt; const p = Math.min(1, T.bekle / 2.6); if (!azHareket.matches) S.yaw = T.yaw + .42 * Math.sin(2 * Math.PI * p) * Math.sin(Math.PI * p); if (p >= 1) turSonraki(); }

  function yuru(dt) {
    let ile = 0, yan = 0; for (const t of tuslar) { ile += ILERI[t] ?? 0; yan += YAN[t] ?? 0; } ile = sinirla(ile, -1, 1) + dokunY; yan = sinirla(yan, -1, 1) + dokunX; let u = Math.hypot(ile, yan); if (u > 1) { ile /= u; yan /= u; } if (u > .05) S.teker = 0; else if (S.teker) { ile = sinirla(S.teker * 4, -1, 1); u = Math.max(.06, Math.abs(ile)); }
    const ister = u > .05; if (ister && S.oturan && !(S.gecis && S.gecis.t < .5)) { const o = S.oturan; kalk(); on.etkilesim({ kimlik: o.kimlik, tip: 'otur', acik: false }); }
    if ((S.iz || S.bekle) && ((ister && !S.teker) || [...tuslar].some((t) => t in DON || t in EGIL))) izBirak();
    if (S.gecis || S.oturan) return; if (S.bekle && !ogeler.some((o) => o.cekil)) { const f = S.bekle; S.bekle = null; f(); } if (S.iz) { izIlerle(dt); return; } const hiz = tuslar.has('ShiftLeft') || tuslar.has('ShiftRight') || Math.hypot(dokunX, dokunY) > .97 ? KOS : YURU;
    if (ogeler.some((o) => o.cekil)) ile = yan = 0; if (S.ayna) yan = -yan; const s = Math.sin(S.yaw), c = Math.cos(S.yaw), hx = (-s * ile + c * yan) * hiz, hy = (c * ile + s * yan) * hiz, k = 1 - Math.exp(-dt * (ister ? 9 : 12)); S.vx += (hx - S.vx) * k; S.vy += (hy - S.vy) * k;
    // üstümüze açılan kapının dibindeyken kanat bizi bekler, biz bir adım geri çekiliriz
    for (const o of ogeler) if (o.cekil) { const x = o.cekil[0] - S.x, y = o.cekil[1] - S.y, m = Math.hypot(x, y); if (m < .04 || (o.cekilSn -= dt) <= 0 || !acikMi(o)) { o.cekil = null; S.vx = S.vy = 0; continue; } const g = Math.min(1.9, m * 7 + .2) / m, q = 1 - Math.exp(-dt * 14); S.vx += (x * g - S.vx) * q; S.vy += (y * g - S.vy) * q; break; }
    const mesafe = Math.hypot(S.vx, S.vy) * dt; if (mesafe < 1e-5) { S.vx = S.vy = 0; S.salinim += (0 - S.salinim) * k; return; }
    if (ister) { const v = Math.hypot(S.vx, S.vy); if (v > .4) for (const o of ogeler) if (o.kanatK && gecilen(o) && !acikMi(o) && !(o.supur && ustume(o)) && kanatta(o, kapaliPoz(o), S.x + S.vx / v * .45, S.y + S.vy / v * .45) && !kanatta(o, kapaliPoz(o), S.x, S.y)) calistir(o); else if (gecilen(o) && !acikMi(o) && !o.dar && (o.kayma || (o.supur && ustume(o)))) for (let u = .15; u <= 1.5; u += .15) if (kanatta(o, kapaliPoz(o), S.x + S.vx / v * u, S.y + S.vy / v * u)) { if (o.supur && ustume(o) && supurulen(o, S.x, S.y, YARICAP + .04)) { o.cekil = geriYer(o); o.cekilSn = 1; } calistir(o); break; } }       // kapalı kapıya yürüyünce değmeden açılır; üstümüze açılan daha erken
    yumusak = true; const p = [S.x + S.vx * dt, S.y + S.vy * dt], itis = {}; for (const o of ogeler) if (o.supur && o.kanatK && gecilen(o) && acikMi(o) && o.t < .7 && ustume(o) && supurulen(o, ...p, YARICAP + .04)) { const once = Math.min(...o.supur.map((k) => uzakK(k, S.x, S.y))), simdi = Math.min(...o.supur.map((k) => uzakK(k, ...p))); if (simdi < once) { p[0] = S.x; p[1] = S.y; S.vx = S.vy = 0; } }                    // açılan kanadın süpürdüğü yere girilmez
    for (let i = 0; i < 4; i++) { it(p, itis); if (!sikisik(...p)) break; } if (sikisik(...p)) { p[0] = S.x; p[1] = S.y; } yumusak = false;
    if (itis.kapi && (itis.kapi.gecisMi || itis.kapi.bolme) && !acikMi(itis.kapi) && ister) calistir(itis.kapi);
    const gx = p[0] - S.x, gy = p[1] - S.y, g = Math.hypot(gx, gy); S.x = p[0]; S.y = p[1]; S.yol += g; if (dt > 0 && g < mesafe * .98) { S.vx = gx / dt; S.vy = gy / dt; } S.salinim += (Math.min(1, g / dt / YURU) - S.salinim) * k; if (S.teker) { S.teker = g < mesafe * .3 ? 0 : S.teker - Math.sign(S.teker) * Math.min(Math.abs(S.teker), g); if (Math.abs(S.teker) < .015) S.teker = 0; }
  }

  /* ---------- ayna çizimi ---------- */
  const aP = new V3(), aN = new V3(), aG = new V3(), aH = new V3(), aD = new THREE.Plane(), aQ = new THREE.Vector4(), aB = new THREE.Vector2(), aF = new THREE.Frustum(), aK = new THREE.Box3(), aRenk = new THREE.Color();
  function aynaCiz() {
    for (const a of aynalar) {
      const on = aG.copy(kamera.position).applyMatrix4(tersKok).sub(a.c).dot(a.n); let v = on > .02 && on < 9; if (v) { aF.setFromProjectionMatrix(km.multiplyMatrices(kamera.projectionMatrix, kamera.matrixWorldInverse)); v = aF.intersectsBox(aK.copy(a.k).applyMatrix4(kok.matrixWorld)); }
      if (v) { if (a.say-- <= 0) { a.say = 5; const g = [aG.copy(kamera.position).applyMatrix4(tersKok).x, -aG.z, aG.y]; a.gor = a.nokta.some((q) => { const d = [q.x - g[0], -q.z - g[1], q.y - g[2]], u = Math.hypot(...d); return izgara.vur(g, d.map((c) => c / u), u) >= u - .12; }); } } else { a.gor = false; a.say = 0; }
      if (!a.gor) continue; renderer.getDrawingBufferSize(aB); const w = Math.max(2, Math.round(aB.x * .8)), h = Math.max(2, Math.round(aB.y * .8));
      if (!a.rt || a.rt.width !== w || a.rt.height !== h) { a.rt?.dispose(); a.rt = new THREE.WebGLRenderTarget(w, h, { type: THREE.HalfFloatType, samples: 4 }); a.u.tA.value = a.rt.texture; }
      // sanal kamera: göz ve bakış noktası ayna düzleminde yansıtılır
      const K = a.kam; aP.copy(a.c).applyMatrix4(kok.matrixWorld); aN.copy(a.n).transformDirection(kok.matrixWorld); const yans = (p) => p.addScaledVector(aN, -2 * aH.copy(p).sub(aP).dot(aN));
      K.position.copy(yans(aG.copy(kamera.position))); const b = kamera.getWorldDirection(new V3()).add(kamera.position); yans(b); K.up.set(0, 1, 0).applyQuaternion(kamera.quaternion).reflect(aN); K.lookAt(b); K.near = .05; K.far = kamera.far; K.updateMatrixWorld(); K.projectionMatrix.copy(kamera.projectionMatrix);
      a.u.uM.value.set(.5, 0, 0, .5, 0, .5, 0, .5, 0, 0, .5, .5, 0, 0, 0, 1).multiply(K.projectionMatrix).multiply(K.matrixWorldInverse);
      aD.setFromNormalAndCoplanarPoint(aN, aP).applyMatrix4(K.matrixWorldInverse); const c = aQ.set(aD.normal.x, aD.normal.y, aD.normal.z, aD.constant - .002), e = K.projectionMatrix.elements, qx = (Math.sign(c.x) + e[8]) / e[0], qy = (Math.sign(c.y) + e[9]) / e[5], qw = (1 + e[10]) / e[14]; c.multiplyScalar(2 / (c.x * qx + c.y * qy - c.z + c.w * qw)); e[2] = c.x; e[6] = c.y; e[10] = c.z + 1; e[14] = c.w; K.projectionMatrixInverse.copy(K.projectionMatrix).invert();
      const rt = renderer.getRenderTarget(), al = renderer.getClearAlpha(), oto = renderer.autoClear; renderer.getClearColor(aRenk); for (const q of aynalar) q.o.visible = false; renderer.setClearColor(0x141c2a, 1); renderer.autoClear = true; renderer.setRenderTarget(a.rt); renderer.render(kok, K); renderer.setRenderTarget(rt); renderer.setClearColor(aRenk, al); renderer.autoClear = oto; for (const q of aynalar) q.o.visible = true; a.u.uVar.value = 1;
    }
  }
  birak.push(() => aynalar.forEach((a) => a.rt?.dispose()));

  /* ---------- canlandırma ---------- */
  const donme = new THREE.Quaternion(), YUKARI = new V3(0, 1, 0), YATAY = new V3(1, 0, 0); let zaman = 0;
  const yakla = (t, h, dt, sure) => (t < h ? Math.min(h, t + dt / sure) : Math.max(h, t - dt / sure));
  function ogeUygula(o) {
    const t = ease(o.t);
    if (o.tip === 'perde') for (const { mil, e } of o.kanat) mil.scale[e ? 'z' : 'x'] = 1 - t * (1 - (o.olcek_acik ?? .14));
    else if (o.tip === 'ekran') for (const u of o.durum) u.value = t;
    else if (o.tip === 'musluk') { o.jet.visible = o.t > .02; o.jet.userData.akis.value = t; o.kol?.forEach((q, i) => o.dug[i].quaternion.copy(q).multiply(donme.setFromAxisAngle(o.eksen === 'x' ? YATAY : YUKARI, o.aci * t))); }
    else if (o.tip === 'kapi' || o.tip === 'cekmece') o.dug.forEach((d, i) => { const b = o.ilk[i]; d.quaternion.copy(b.q).multiply(donme.setFromAxisAngle(o.eksen === 'x' ? YATAY : YUKARI, o.aci * t)); if (o.kayma || o.tip === 'cekmece') {
      if (!o.kayma) { const [w, h] = [o.k[3] - o.k[0], o.k[4] - o.k[1]], e = w > h ? 1 : 0; o.kayma = [0, 0, 0]; o.kayma[e] = Math.sign([S.x, S.y][e] - o.orta[e]) * .32 || .32; } // yön verilmemişse bakana doğru
      yerel(o.kayma[0] * t, o.kayma[1] * t, (o.kayma[2] ?? 0) * t, gv); d.position.copy(b.p).add(gv.applyMatrix4(lm4.copy(b.ata).setPosition(0, 0, 0))); } });
    if (o.kanatK) { o.dug[0].updateWorldMatrix(true, false); o.simdiM.multiplyMatrices(tersKok, o.dug[0].matrixWorld); }
  }
  const dGoz = new V3(), dHedef = new V3(), dUst = new V3(), kq = new THREE.Quaternion(), km = new M4();
  const aci = () => gorusAci(kamera.aspect, gorusAcisi);
  function kameraKoy() {
    const f = S.yol * Math.PI * 2 / 1.36, sal = azHareket.matches || S.oturan ? 0 : S.salinim, dz = Math.sin(f * 2) * .011 * sal, yanS = Math.sin(f) * .007 * sal, c = Math.cos(S.egim), sx = -Math.sin(S.yaw), sy = Math.cos(S.yaw);
    yerel(S.x + sy * yanS, S.y - sx * yanS, S.z + dz, dGoz); yerel(sx * c, sy * c, Math.sin(S.egim), dHedef).add(dGoz); dGoz.applyMatrix4(kok.matrixWorld); dHedef.applyMatrix4(kok.matrixWorld); dUst.set(0, 1, 0).transformDirection(kok.matrixWorld);
    km.lookAt(dGoz, dHedef, dUst); kq.setFromRotationMatrix(km);
    if (S.ucus) { const t = ease(Math.min(1, S.ucus.t / S.ucus.sure)); dGoz.lerpVectors(S.ucus.p, dGoz, t); kq.slerpQuaternions(S.ucus.q, kq.clone(), t); if (kamera.isPerspectiveCamera) { kamera.fov = S.ucus.f + (aci() - S.ucus.f) * t; kamera.updateProjectionMatrix(); } if (t >= 1) S.ucus = null; }
    kamera.position.copy(dGoz); kamera.quaternion.copy(kq); kamera.updateMatrixWorld();
  }
  function guncelle(dt) {
    dt = Math.min(Math.max(dt || 0, 0), .25); zaman += dt; suZaman.value = zaman % 600; if (kuyruk.length && S.etkin) yuzCek();
    if (isik.t !== isik.hedef) { isik.t = yakla(isik.t, isik.hedef, dt, SURE.isik); ortak.gecis.value = ease(isik.t); }
    for (const o of ogeler) {
      if (o.tip !== 'isik' && o.tip !== 'otur' && o.t !== o.hedef && !(o.kanatK && yolunda(o)) && !(o.cekil && o.t > .06)) { o.t = yakla(o.t, o.hedef, dt, o.sure ?? SURE[o.tip] ?? .8); ogeUygula(o); if (o.kanatK) o.engel = o.t < .5 && !(S.etkin && kanatta(o, o.kapaliM, S.x, S.y)); if (o.t === o.hedef && (o.tip === 'perde' || o.tip === 'ekran' || o.gecisMi)) sondaYenile(o); }
      if (o.kanatK && !o.engel && (o.t === 0 || o.t === 1)) { o.engel = true; if (kanatlar([S.x, S.y], { yokla: true }) && S.etkin) o.engel = false; }     // kanat oyuncunun üstünde bittiyse çekilene dek engel olmaz
    }
    if (!S.etkin) return;
    if (S.cik > 0) S.cik -= dt; if (S.karar) { const K = S.karar; K.t += dt; if (K.t >= .16 && K.f) { const f = K.f; K.f = null; f(); } kararma.style.opacity = K.t < .16 ? K.t / .16 : Math.max(0, 1 - (K.t - .2) / .2); if (K.t > .42 && S.karar === K) { S.karar = null; kararma.style.opacity = 0; } }
    if (!S.oturan && !S.gecis && !S.ucus && !S.iz) for (const o of ogeler) if (o.acikK) { o.icte = false; // kapak üstüne açılıyorsa oyuncu yumuşakça geri çekilir
      if (!o.hedef) { o.gec = false; continue; } if (o.t === 1 && !o.gec) continue; const c = o.acikK, ic = Math.hypot(S.x - sinirla(S.x, c[0], c[2]), S.y - sinirla(S.y, c[1], c[3])) < YARICAP - .003; if (!ic) { o.gec = false; continue; } if (o.gec) continue; o.icte = true;
      const p = [S.x, S.y]; for (let i = 0; i < 4; i++) { it(p); if (!sikisik(...p)) break; } if (sikisik(...p) || Math.hypot(p[0] - S.x, p[1] - S.y) > .9) { o.gec = true; continue; }
      const u = Math.hypot(p[0] - S.x, p[1] - S.y), a = Math.min(1, dt * 1.7 / (u || 1)); S.x += (p[0] - S.x) * a; S.y += (p[1] - S.y) * a; }
    if (S.ucus) S.ucus.t += dt; else { let k = dt; while (k > 1e-6) { const a = Math.min(k, 1 / 60); tusBakis(a); yuru(a); k -= a; } }
    if (S.gecis) { const g = S.gecis; g.t = Math.min(1, g.t + dt / g.sure); const t = ease(g.t), ara = (i) => g.a[i] + (g.b[i] - g.a[i]) * t; S.x = ara(0); S.y = ara(1); S.z = ara(2); if (g.bakis && g.b[3] !== null) { S.yaw = g.a[3] + aciFarki(g.a[3], g.b[3]) * t; S.egim = ara(4); } if (g.t >= 1) S.gecis = null; }
    turAdim(dt); imlecHalka.adim(dt); hedefHalka.adim(dt); kameraKoy(); kureSirala(true); aynaCiz(); sicakAdim(dt); dersAdim(dt); cubukGuncelle();
    { const o = odaBul(S.x, S.y); if (o && o !== S.oda) { S.oda = o; odaYaz(); on.oda(o.ad); } }
    if ((S.sayac += dt) > .066) { S.sayac = 0; hedefBul(); uzerBul(); } else if (S.uzer) imlecEtiket(); miniCiz(); if (ipucuSaat > 0 && (ipucuSaat -= dt) <= 0) ipucu.classList.add('soluk');
  }

  /* ---------- dışa açık işlevler ---------- */
  // sarkıt cam küreler: odadan bakınca tülün önünde (tülden sonra çizilir), dışarıdan ve balkondan bakınca arkasında
  const kureSirala = (icerde) => { let o = 0; if (icerde) { kv.copy(kamera.position).applyMatrix4(tersKok); const q = odaBul(kv.x, -kv.z); if (!q) return; o = q.anahtar === 'balkon' ? 0 : 2.4; } for (const k of kureler) k.renderOrder = o; }, kv = new V3();
  const sirala = (icerde) => { kureSirala(icerde); for (const o of camlar) o.renderOrder = icerde ? 1 : 2; for (const o of perdeAglari) o.renderOrder = icerde ? 2 : 1; for (const o of onGecisler) o.renderOrder = icerde ? 1.5 : .5; };
  function gir({ konum, yaw, egim = 0, sure = 0 } = {}) {
    const b = man.baslangic ?? {}, k = konum ?? b.konum ?? [(SINIR[0] + SINIR[2]) / 2, (SINIR[1] + SINIR[3]) / 2]; [S.x, S.y] = serbest(k[0], k[1]); S.z = GOZ; S.yaw = yaw ?? b.yaw ?? 0; S.egim = egim; S.vx = S.vy = S.salinim = S.wy = S.we = 0; turBitir(); izBirak(); hedefHalka.sil(); imlecHalka.sil(); S.oturan = S.gecis = S.oda = S.karar = S.uzer = S.zemin = null; kalkDugme.hidden = true; kararma.style.opacity = 0; S.by = S.be = S.durgun = S.teker = S.cik = S.uf = 0; S.ufuk = false; S.son = null; for (const o of ogeler) o.cekil = null; ders.yol0 = S.yol; ders.no = -1; ders.gecici = 0;
    if (!S.etkin) { S.etkin = true; eskiKamera = { fov: kamera.fov, near: kamera.near, ta: kapsayici.style.touchAction }; kapsayici.style.touchAction = 'none'; dinle(true); kamera.layers.enable(1); imlec.var = false; S.girdi = dokunmatik ? 'dokun' : 'fare'; el.classList.remove('klavye', 'ustunde'); }
    kamera.updateMatrixWorld(); S.ucus = sure > 0 ? { t: 0, sure, p: kamera.getWorldPosition(new V3()), q: kamera.getWorldQuaternion(new THREE.Quaternion()), f: kamera.fov } : null;
    kamera.near = yakin; if (!S.ucus) kamera.fov = aci(); kamera.updateProjectionMatrix(); kok.updateWorldMatrix(true, true); kok.visible = true; sirala(true);
    miniKur(); el.classList.add('acik'); guncelle(0); hedefBul();
  }
  function cik() {
    if (!S.etkin) return; turBitir(); izBirak(); yardimAc(false); odaAc(false); haritaBuyu(false); kalkDugme.hidden = true; S.karar = null; S.ufuk = false; cubuk.classList.remove('var'); S.cubukVar = false; kararma.style.opacity = 0; imlecHalka.sil(); hedefHalka.sil(); kamera.layers.disable(1); S.etkin = false; dinle(false); hepsiniBirak(); suSesi(false); for (const o of ogeler) if (o.tip === 'musluk') o.hedef = 0;
    S.oturan = S.gecis = S.ucus = S.hedef = null; el.classList.remove('acik', 'hedefli', 'ustunde'); S.uzer = S.zemin = null; kapsayici.style.touchAction = eskiKamera.ta; kamera.fov = eskiKamera.fov; kamera.near = eskiKamera.near; kamera.updateProjectionMatrix(); sirala(false);
  }
  function yerlestir(m) { kok.matrix.copy(m); kok.updateWorldMatrix(true, true); S.ayna = kok.matrixWorld.determinant() < 0; tersKok.copy(kok.matrixWorld).invert(); ortak.dunyadan.value.copy(tersKok); }
  const gozlem = new ResizeObserver(() => { if (S.etkin) { miniKur(); miniCiz(); if (!S.ucus) { kamera.fov = aci(); kamera.updateProjectionMatrix(); } } }); gozlem.observe(kapsayici); birak.push(() => gozlem.disconnect());
  let kapandi = false;
  function yokEt() { kapandi = true; cik(); kok.removeFromParent(); for (const f of birak.splice(0)) f(); sesB?.c.close().catch(() => {}); sesB = null; }

  // açık kapak ve çekmecelerin plan izi (bir kez, açık hâle getirilip ölçülür); baş ve gövde yüksekliğinden geçmeyenler engel değildir
  for (const o of ogeler) if (o.tip === 'kapi' && o.aci && !o.kayma && o.eksen !== 'x' && !o.cikis && o.k[2] < 1.72) { await ara(); const t = o.t; o.supur = []; for (const a of [.2, .3, .4, .5, .6, .7, .8, 1]) { o.t = a; ogeUygula(o); kok.updateMatrixWorld(true); const k = o.dug.map(kutusu).reduce((a, b) => a.map((v, i) => (i < 3 ? Math.min(v, b[i]) : Math.max(v, b[i])))); o.supur.push([k[0], k[1], k[3], k[4]]); } o.t = t; ogeUygula(o); }
  for (const o of ogeler) { if (o.kanatK) { const t = o.t; o.t = 1; ogeUygula(o); o.sonM = o.simdiM.clone(); o.t = t; ogeUygula(o); continue; } if (!(o.tip === 'kapi' || (o.tip === 'cekmece' && o.kayma))) continue; await ara(); const t = o.t; o.t = 1; ogeUygula(o); kok.updateMatrixWorld(true); const k = o.dug.map(kutusu).reduce((a, b) => a.map((v, i) => (i < 3 ? Math.min(v, b[i]) : Math.max(v, b[i])))); if (k[2] < 1.72 && k[5] > .12) o.acikK = [k[0], k[1], k[3], k[4]]; o.t = t; ogeUygula(o); }
  kok.updateMatrixWorld(true);
  sahne.add(kok); yerlestir(kok.matrix); sirala(false); for (const o of ogeler) if (o.t) ogeUygula(o);
  await kareBekle();
  { const eskiH = renderer.getRenderTarget(); renderer.setRenderTarget(derlemeHedefi); const s = renderer.compileAsync(kok, kamera); renderer.setRenderTarget(eskiH); await s; }
  { const l = new Set(); for (const m of yapilan.values()) for (const u of Object.values(m.uniforms)) if (u.value?.isTexture && !u.value.isCubeTexture && !u.value.isRenderTargetTexture) l.add(u.value); const saydam = new Set(); for (const m of yapilan.values()) if (m.transparent || m.defines.ALFA_KES) for (const u of Object.values(m.uniforms)) saydam.add(u.value);
    const buyuk = [], hazirla = async (t) => { const g = t.image, i = await havuz.al(); try { await havuz.sor(i, { blob: g }); t.source.dataReady = false; await seritYaz(i, t, g.width, g.height); } catch { t.source.dataReady = true; t.needsUpdate = true; renderer.initTexture(t); } finally { havuz.birak(i); } };
    for (const t of l) { const g = t.image; if (g instanceof ImageBitmap && g.width * g.height > 2e6 && !saydam.has(t) && !t.flipY) { await ara(4); buyuk.push(hazirla(t)); } } for (const t of l) if (!t.source.dataReady || t.image.width * t.image.height > 2e6 && !saydam.has(t)) continue; else { await ara(4); renderer.initTexture(t); } await Promise.all(buyuk); havuz.kapat(); }
  { // geometriler ve malzemeler birkaçar birkaçar ilk kez çizilir: ilk gerçek karede toplu yükleme olmaz
    const kam = new THREE.PerspectiveCamera(); kam.layers.set(9); let i = 0; const cizim = []; kok.traverse((o) => o.isMesh && cizim.push(o));
    while (i < cizim.length) { await kareBekle(); if (birak.length === 0) break; const grup = []; let nokta = 0; while (i < cizim.length && grup.length < 14 && nokta < 60000) { const o = cizim[i++]; nokta += o.geometry.attributes.position.count; grup.push([o, o.layers.mask, o.frustumCulled, o.visible]); o.layers.set(9); o.frustumCulled = false; }
      const v = kok.visible, rt = renderer.getRenderTarget(); kok.visible = true; renderer.setRenderTarget(derlemeHedefi); renderer.render(kok, kam); renderer.setRenderTarget(rt); kok.visible = v; for (const [o, m, f] of grup) { o.layers.mask = m; o.frustumCulled = f; } } }
  // önce giriş görüşündeki odalar, kalanlar hazır olduktan sonra arka planda; her yüz ayrı görevde
  { const once = sondalar.filter((s) => /salon|mutfak/.test(s.oda.anahtar)); (once.length ? once : [sondalar[0]]).forEach(sondaIste); for (;;) { await kareBekle(); if (!yuzCek()) break; } sondalar.filter((s) => !s.kup).forEach(sondaIste); }
  let arkaVar = false; const arka = () => { if (!kuyruk.length || kapandi) { arkaVar = false; return; } if (!S.etkin) yuzCek(); setTimeout(arka, 30); }; const arkaBaslat = () => { if (!arkaVar && kuyruk.length) { arkaVar = true; setTimeout(arka, 60); } }; arkaBaslat();
  const ilkDurum = ogeler.map((o) => o.hedef); zeminHazir();
  return {
    kok, manifest: man, on, gir, cik, guncelle, yerlestir, yokEt, calistir,
    /** ışıklar: true/false; aninda = geçişsiz */
    isiklar(ac, aninda = false) { isik.hedef = ac ? 1 : 0; isikYaz(); if (aninda) { isik.t = isik.hedef; ortak.gecis.value = isik.t; } },
    /** manifestteki durum başına pozlamanın üstüne genel çarpan */
    set pozlama(v) { pozCarpan = v; ortak.pozlama.value.set(pozTaban[0] * v, pozTaban[1] * v); }, get pozlama() { return pozCarpan; },
    /** perde, kapı, çekmece, ekran: manifestteki açılış durumuna döner (yeni girişte) */
    sifirla() { ogeler.forEach((o, i) => { if (o.tip === 'isik' || o.tip === 'otur') return; const degisti = Math.abs(o.t - ilkDurum[i]) > .01 && (o.tip === 'perde' || o.tip === 'ekran' || o.gecisMi); o.hedef = ilkDurum[i]; o.t = o.hedef; ogeUygula(o); if (o.kanatK) o.engel = true; if (degisti) sondaYenile(o); }); arkaBaslat(); isik.hedef = isik.t = 1; isikYaz(); ortak.gecis.value = 1; suSesi(false); },
    aci,
    /** plan noktasına yürür; oda adıyla odanın durma noktasına gider; gezdirmeyi açar/kapatır */
    git: (x, y) => { const p = varilir(x, y); return !!p && yuruBaslat(p); }, odayaGit: (ad) => odayaGit(ad), gezdir: (v) => (v ? turBaslat() : turBitir()),
    odalar: () => odalar.map((o) => ({ ad: o.ad, anahtar: o.anahtar, m2: o.m2, durak: durakBul(o) })), yardimKapat: () => { yardimAc(false); odaAc(false); haritaBuyu(false); },
    /** kapsayıcının (px, py) noktasına tıklansa ne olur: { oge, t, zemin } */
    sec: (px, py) => { const q = secim(px, py); return { oge: q.oge?.kimlik ?? null, t: q.t ?? null, zemin: q.zemin ?? null }; },
    /** noktanın sabit yüzeylere uzaklığı (en çok r) */
    yakinlik: (x, y, z, r = .5) => izgara.uzaklik([x, y, z], r),
    carpisiyor: (x, y, kapili = false) => sikisik(x, y, kapili),
    sondalar: () => sondalar.map((s) => ({ oda: s.oda.ad, hazir: !!s.kup, sirada: kuyruk.some((q) => q.s === s) })),
    get durum() { return { etkin: S.etkin, konum: [S.x, S.y, S.z], yaw: S.yaw, egim: S.egim, oda: S.oda?.ad ?? null, hedef: S.hedef?.kimlik ?? null, etiket: S.hedef ? etiketi(S.hedef) : null, oturan: S.oturan?.kimlik ?? null, yuruyor: !!(S.iz || S.bekle || S.karar), hedefYer: S.iz?.hedef ?? null, uzerinde: S.uzer?.kimlik ?? null, halka: S.zemin, sicak: S.sicak ?? [], gezdiriyor: !!S.tur, girdi: S.girdi, gecis: !!(S.gecis || S.ucus), isik: isik.t, ogeler: Object.fromEntries(ogeler.map((o) => [o.kimlik, o.tip === 'isik' ? isik.t : o.tip === 'otur' ? +(S.oturan === o) : o.t])), ucgen: izgara.say }; },
  };
}
