// City's Residences v2 · DIŞ sahne: sisli alacakaranlıkta yerleşke (three.js r180, gerçek zamanlı).
// Veri: v2/veri/dis/ (üreteçler: tools/model3d/v2_dis_aktar.py ve oda_atlas.py). Harita verisi © OpenStreetMap katkıda bulunanlar.
//
// Eksen: sahne ekseni three ekseni, metre. YERLEŞKE (X, Y, kot) → sahne (X, kot, -Y); bkz. yerleskeden/yerleskeye.
//   import { kur, on, ucPencereye, disaDon, kameraAyarla, ciz } from './dis.js'   (aynı nesne: window.CRV2_DIS)
import * as THREE from '../lib/three.module.js';

const V3 = THREE.Vector3, V2 = THREE.Vector2;
const sinirla = (v, a, b) => Math.max(a, Math.min(b, v)), lerp = (a, b, t) => a + (b - a) * t;
const yumusak = t => t * t * t * (t * (t * 6 - 15) + 10);
const KOK = new URL('./veri/dis/', import.meta.url).href;
const LM = 1400;                                                  // lamba/yükseklik haritalarının yarı kenarı (m)

export const on = { pencere() {}, yakinda() {}, odak() {}, uzerinde() {}, secim() {}, hazir() {}, ilerleme() {}, varis() {}, disarida() {} };
export const sahne = new THREE.Scene();
export const kamera = new THREE.PerspectiveCamera(42, 16 / 9, 2, 9000);
export const yerleskeden = (X, Y, kot = 0, v = new V3()) => v.set(X, kot, -Y);
export const yerleskeye = v => ({ X: v.x, Y: -v.z, kot: v.y });
export const durum = { hazir: false, mod: 'dis', kare: 0, ms: 0, oran: 1, secilebilir: true, odak: null, daire: null, secili: null, oneri: null, tavan: 1 };
export let pencereler = [], digerPencereler = [], bloklar = [], oneriPencere = null;      // digerPencereler: A ve C blokları (yalnız etiket; tip bilinmiyor)

let R, kap, tuval, etiket, J, disGrup, kahraman = {}, saat = 0;
const U = {                                                       // bütün gölgelendiricilerin paylaştığı değerler
  uZaman: { value: 0 }, uGok: { value: null }, uYans: { value: null }, uLamba: { value: null }, uYuk: { value: null }, uPix: { value: .001 },
  uSecili: { value: -10 }, uSeciliGuc: { value: 0 }, uSecKat: { value: -10 }, uAcik: { value: -10 }, uOdaGec: { value: 1 }, uVurgu: { value: 1 }, uSecYer: { value: new THREE.Vector4(0, -999, 0, 1) }, uKes0: { value: new V3(1e6, 1e6, 1e6) }, uKes1: { value: new V3(1e6, 1e6, 1e6) }, uKes2: { value: new V3(1e6, 1e6, 1e6) }, uKes3: { value: new V3(1e6, 1e6, 1e6) }, uOda: { value: null }, uAlan: { value: null }, uAlanAc: { value: 1 }, uAcikSon: { value: new THREE.Vector2(-10, 0) }
};

/* ================================================= ortak GLSL ================================================= */
const ORTAK = /* glsl */`
uniform float uZaman, uPix; uniform samplerCube uGok, uYans; uniform sampler2D uLamba, uYuk;
float h11(float p){ p = fract(p * .1031); p *= p + 33.33; p *= p + p; return fract(p); }
float h21(vec2 p){ vec3 q = fract(vec3(p.xyx) * .1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
float h31(vec3 p){ p = fract(p * .1031); p += dot(p, p.zyx + 31.32); return fract((p.x + p.y) * p.z); }
float gur(vec2 p){ vec2 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f); return mix(mix(h21(i), h21(i + vec2(1, 0)), f.x), mix(h21(i + vec2(0, 1)), h21(i + vec2(1, 1)), f.x), f.y); }
float gur3(vec3 p){ vec3 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f);
  return mix(mix(mix(h31(i), h31(i + vec3(1,0,0)), f.x), mix(h31(i + vec3(0,1,0)), h31(i + vec3(1,1,0)), f.x), f.y), mix(mix(h31(i + vec3(0,0,1)), h31(i + vec3(1,0,1)), f.x), mix(h31(i + vec3(0,1,1)), h31(i + vec3(1,1,1)), f.x), f.y), f.z); }
vec2 lmUv(vec2 xz){ return vec2(xz.x, -xz.y) / ${(2 * LM).toFixed(1)} + .5; }
vec3 lambaAl(vec2 xz, float lod){ return textureLod(uLamba, lmUv(xz), lod).rgb; }
// gökyüzünün görünürlüğü: üstten yükseklik haritasının üç ölçekte bulanığı
float gokAcik(vec3 p, vec3 n){
  vec2 q = p.xz + n.xz * 3.; float a = 1.;
  a *= 1. / (1. + max(textureLod(uYuk, lmUv(q), 2.).r - p.y, 0.) * .055);
  a *= 1. / (1. + max(textureLod(uYuk, lmUv(q + n.xz * 9.), 4.).r - p.y, 0.) * .035);
  a *= 1. / (1. + max(textureLod(uYuk, lmUv(q + n.xz * 40.), 6.).r - p.y, 0.) * .02);
  return a; }
vec3 ortam(vec3 n){ return textureLod(uGok, vec3(n.x, max(n.y, -.05) + .25, n.z), 7.).rgb * (.62 + .38 * n.y); }
// sokak ışığının yüzeye vuran payı
vec3 sokak(vec3 p, vec3 n){
  float y = max(p.y, 0.); vec4 l0 = textureLod(uLamba, lmUv(p.xz + n.xz * 2.5), 1.); vec3 l = l0.rgb * exp(-y / 5.) + vec3(1., .50, .20) * 1.7 * l0.a * step(9., y) * exp(-abs(y - 12.4) / 2.2) +lambaAl(p.xz + n.xz * 14., 4.) * .8 * exp(-y / 16.) + lambaAl(p.xz + n.xz * 40., 6.) * .35 * exp(-y / 45.);
  return l * (.62 - .38 * n.y * step(6., y) + .3 * max(n.y, 0.) * step(y, 6.)); }
vec3 ufukRengi(vec3 d){ return textureLod(uGok, normalize(vec3(d.x, max(d.y, .02) + .015, d.z)), 5.).rgb; }
vec3 sis(vec3 c, vec3 p){
  vec3 v = p - cameraPosition; float L = length(v); vec3 d = v / L; float a = max(cameraPosition.y, 0.) / 46., b = max(p.y, 0.) / 46., k = b - a;
  float F = abs(k) < .01 ? exp(-a) : (exp(-a) - exp(-b)) / k; float od = (L - 25. * (1. - exp(-L / 25.))) * (.00040 + .00195 * F); float T = exp(-od);
  vec3 f = ufukRengi(d) * mix(.8, 1., smoothstep(-.25, .05, d.y)); f += lambaAl(p.xz, 6.) * vec3(1., .62, .36) * .10 * exp(-max(p.y, 0.) / 38.);
  return mix(f, c, T); }
float sisT(vec3 p){ vec3 v = p - cameraPosition; float L = length(v), a = max(cameraPosition.y, 0.) / 46., b = max(p.y, 0.) / 46., k = b - a; float F = abs(k) < .01 ? exp(-a) : (exp(-a) - exp(-b)) / k; return exp(-L * (.00040 + .00195 * F)); }
float schlick(float c, float f0){ return f0 + (1. - f0) * pow(1. - clamp(c, 0., 1.), 5.); }
vec3 sinirli(vec3 c){ if (!(c.r + c.g + c.b < 1e5)) return vec3(0.); c = max(c, vec3(0.)); float m = max(c.r, max(c.g, c.b)); return c / max(1., m / 9.); }
`;
const KES = `uniform vec3 uKes0, uKes1, uKes2, uKes3; void kesKontrol(vec3 p){ if ((all(greaterThan(p, uKes0)) && all(lessThan(p, uKes1))) || (all(greaterThan(p, uKes2)) && all(lessThan(p, uKes3)))) discard; }`;
const smat = (vs, fs, ek = {}, uni = {}) => new THREE.ShaderMaterial({ vertexShader: vs, fragmentShader: ORTAK + fs, uniforms: { ...U, ...uni }, ...ek });

/* ================================================= gökyüzü ================================================= */
const GOK_FS = /* glsl */`varying vec3 vD;
float h21(vec2 p){ vec3 q = fract(vec3(p.xyx) * .1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
float g(vec2 p){ vec2 i = floor(p), f = fract(p); f = f*f*f*(f*(f*6.-15.)+10.); return mix(mix(h21(i), h21(i+vec2(1,0)), f.x), mix(h21(i+vec2(0,1)), h21(i+vec2(1,1)), f.x), f.y); }
float fbm(vec2 p){ float a = .5, s = 0.; mat2 m = mat2(.8,.6,-.6,.8); for (int i = 0; i < 7; i++){ s += a * g(p); p = m * p * 2.03 + 11.3; a *= .5; } return s; }
void main(){ vec3 d = normalize(vD); float h = max(d.y, 0.);
  vec2 p = d.xz / (h + .16) * .85 + vec2(3.7, 1.2);
  vec2 w = vec2(fbm(p * .7 + 4.), fbm(p * .7 + 19.)); float n = fbm(p * .75 + w * 1.7), n2 = fbm(p * 1.9 + w * 2.4 + 7.), n3 = fbm(vec2(p.x * 1.2 + p.y * .5, p.y * 3.) + w * 3.);
  float az = dot(normalize(d.xz + 1e-5), normalize(vec2(.62, -.78)));                            // aydınlık yarık: yerleşkenin arkası (KD)
  vec3 ufuk = vec3(.082, .112, .156), orta = vec3(.112, .160, .218), acik = vec3(.262, .372, .442), koyu = vec3(.034, .052, .076);
  vec3 c = mix(ufuk, orta, smoothstep(0., .30, h));
  float parlak = smoothstep(.40, .70, n * .74 + n2 * .34) * smoothstep(.03, .32, h) * (.55 + .45 * smoothstep(-.6, .9, az));
  c = mix(c, acik, parlak * .8);
  c = mix(c, koyu, smoothstep(.50, .80, n2 * .62 + (1. - n) * .5) * smoothstep(.07, .4, h) * .72);
  c *= .72 + .56 * n3; c = mix(c, c * (.55 + .9 * smoothstep(.3, .72, fbm(p * .42 + w * .9 + 31.))), smoothstep(.05, .3, h));
  c = mix(c, ufuk * (1.02 + .16 * az), exp(-h * 11.));
  c += vec3(.030, .017, .009) * exp(-h * 9.);                                                       // şehir parıltısı
  c = mix(c, vec3(.040, .050, .066), smoothstep(0., -.25, d.y));
  gl_FragColor = vec4(c, 1.); }`;

function gokKur() {
  const g = new THREE.SphereGeometry(100, 64, 32), s = new THREE.Scene();
  s.add(new THREE.Mesh(g, new THREE.ShaderMaterial({ side: THREE.BackSide, depthWrite: false, vertexShader: 'varying vec3 vD; void main(){ vD = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }', fragmentShader: GOK_FS })));
  const rt = new THREE.WebGLCubeRenderTarget(1024, { type: THREE.HalfFloatType, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter });
  new THREE.CubeCamera(1, 200, rt).update(R, s); U.uGok.value = rt.texture;
  const kubbe = new THREE.Mesh(g, smat('varying vec3 vD; void main(){ vD = position; vec4 p = projectionMatrix * mat4(mat3(viewMatrix)) * vec4(position, 1.); gl_Position = p.xyww; }',
    `varying vec3 vD; void main(){ vec3 d = normalize(vD); float az = uZaman * .0016; vec3 d2 = vec3(d.x * cos(az) - d.z * sin(az), d.y, d.x * sin(az) + d.z * cos(az)); gl_FragColor = vec4(mix(textureLod(uGok, d2, 0.).rgb, ufukRengi(d), exp(-max(d.y, 0.) * 22.)), 1.); }`, { side: THREE.BackSide, depthWrite: false, depthFunc: THREE.LessEqualDepth }));
  kubbe.frustumCulled = false; kubbe.renderOrder = -10; kubbe.name = 'GOK'; sahne.add(kubbe);
}

/* ================================================= yükleme ================================================= */
async function indir(url, f) {
  const r = await fetch(url); if (!r.ok) throw new Error(url + ' ' + r.status); if (!r.body) return r.arrayBuffer();
  // Sunucu gövdeyi sıkıştırarak yollarsa (GitHub Pages gibi) content-length sıkıştırılmış boydur, akıştan ise açılmış veri gelir:
  // o boya güvenip yer ayırmak taşar. Parçalar toplanır, boy bilinmiyorsa ilerleme yumuşak bir eğriyle gösterilir.
  const s = r.headers.get('content-encoding'), n = s && s !== 'identity' ? 0 : +r.headers.get('content-length') || 0, p = [], rd = r.body.getReader(); let k = 0;
  for (;;) { const { done, value } = await rd.read(); if (done) break; p.push(value); k += value.length; f(n ? Math.min(1, k / n) : 1 - Math.exp(-k / 7e6)); }
  const o = new Uint8Array(k); let i = 0; for (const v of p) { o.set(v, i); i += v.length; } return o.buffer;
}
// sıkı biçim (sürüm 2): u16 konum, "yüksek su" dizin farkları, aynı ağın yinelenen örnekleri tek parça; açılışta tam geometriye açılır
const DIZI = { 1: Uint8Array, 2: Uint16Array, 4: Uint32Array };
function dq(b, q, n) { const d = q.b; if (!q.mi) return new Float32Array(b.slice(q.k, q.k + n * d * 4)); const a = new Uint16Array(b, q.k, n * d), c = new Float32Array(n * d); for (let i = 0; i < c.length; i++) c[i] = q.mi[i % d] + a[i] * q.ol[i % d]; return c; }
function di(b, q) { const a = new DIZI[q.t](b, q.k, q.n), c = new Uint32Array(q.n); let h = 0; for (let i = 0; i < a.length; i++) { c[i] = h - a[i]; if (!a[i]) h++; } return c; }
function kurGeo(p, nr, i, uv, ub, ek) {
  const g = new THREE.BufferGeometry(), A = (a, n) => new THREE.BufferAttribute(a, n); g.setAttribute('position', A(p, 3)); if (nr) g.setAttribute('nrm', A(nr, 4)); if (uv) g.setAttribute('puv', A(uv, ub)); if (ek) g.setAttribute('ek', A(ek, 3)); g.setIndex(A(i, 1)); g.computeBoundingSphere(); return g;
}
const geo = (b, p) => kurGeo(dq(b, p.p, p.n), p.nr !== undefined && new Int8Array(b, p.nr, p.n * 4), di(b, p.i), dq(b, p.uv, p.n), p.uv.b, dq(b, p.ek, p.n));
// ışık şeritleri: birbirine bağlı her parçanın ince eksenlerinde (< 45 cm) işaretli yarı kalınlık → 'ince' özniteliği
function inceEkle(g) {
  const M = J.malzemeler.map(m => /^c_sacak$|^cerceve_isik$/.test(m.ad) ? 1 : m.ad === 'doseme' ? 2 : 0), p = g.attributes.position.array, n = g.attributes.nrm.array, ix = g.index.array, nv = p.length / 3, sec = i => { const t = M[n[i * 4 + 3]]; return t === 1 || (t === 2 && p[i * 3 + 1] > 63); };
  const kok = new Map(), ata = [], bul = a => { while (ata[a] !== a) a = ata[a] = ata[ata[a]]; return a; }, no = new Int32Array(nv).fill(-1); let var_ = false;
  for (let i = 0; i < nv; i++) if (sec(i)) { var_ = true; const k = n[i * 4 + 3] + ':' + Math.round(p[i * 3] * 400) + ',' + Math.round(p[i * 3 + 1] * 400) + ',' + Math.round(p[i * 3 + 2] * 400); let q = kok.get(k); if (q === undefined) { q = ata.length; ata.push(q); kok.set(k, q); } no[i] = q; }
  if (!var_) return; for (let i = 0; i < ix.length; i += 3) { const a = no[ix[i]]; if (a < 0) continue; for (const j of [1, 2]) { const b = no[ix[i + j]]; if (b >= 0) ata[bul(b)] = bul(a); } }
  const kutu = new Map(); for (let i = 0; i < nv; i++) if (no[i] >= 0) { const k = bul(no[i]); let q = kutu.get(k); if (!q) kutu.set(k, q = [1e9, 1e9, 1e9, -1e9, -1e9, -1e9]); for (let c = 0; c < 3; c++) { const v = p[i * 3 + c]; if (v < q[c]) q[c] = v; if (v > q[c + 3]) q[c + 3] = v; } }
  // C kulelerinin eğrisel saçağı (altı eğik, üstü ışıklı bant): yalnız bandın yüksekliği korunur, eğik alt onunla birlikte kayar. 1 m'den yüksek parçalar şerit değil (C2 direk kaidesi): ışımaz.
  const orta = new Map(), koyu = J.malzemeler.findIndex(m => m.ad === 'c_ahsap_k'); for (let i = 0; i < nv; i++) if (no[i] >= 0 && M[n[i * 4 + 3]] === 1) { const k = bul(no[i]), q = kutu.get(k), y = q[4] - q[1]; if (y > 1 && J.malzemeler[n[i * 4 + 3]].ad === 'c_sacak' && koyu >= 0) { n[i * 4 + 3] = koyu; no[i] = -1; } else if (y > .45 && y < .7 && Math.abs(n[i * 4 + 1]) < 80) orta.set(k, Math.min(orta.get(k) ?? 1e9, p[i * 3 + 1])); }
  const e = new Float32Array(nv * 3); for (let i = 0; i < nv; i++) if (no[i] >= 0) { const k = bul(no[i]), q = kutu.get(k); if (orta.has(k)) { const h = (q[4] - orta.get(k)) / 2; if (h > .001 && h < .225) e[i * 3 + 1] = p[i * 3 + 1] > q[4] - h ? h : -h; continue; } for (let c = 0; c < 3; c++) { const h = (q[c + 3] - q[c]) / 2; if (h > .001 && h < .225) e[i * 3 + c] = p[i * 3 + c] > q[c] + h ? h : -h; } } g.setAttribute('ince', new THREE.BufferAttribute(e, 3));
}
// yalnız konut blokları: (1) ışıklı cam kutularının katı ağda kalan 10 cm'lik kenar yüzleri ışımaz, koyu cam olur; (2) göğe bakan dar taş çıkmalar 'tas_kenar' malzemesine geçer (piksel altına düşünce duvar tonuna karışır)
function kenarAyikla(g) {
  const no = a => J.malzemeler.findIndex(m => m.ad === a), I = no('cam_isik'), C = no('cam'), T = no('tas'), K = no('tas_kenar'), p = g.attributes.position.array, n = g.attributes.nrm.array, ix = g.index.array;
  for (let i = 3; i < n.length; i += 4) if (n[i] === I) n[i] = C;
  for (let i = 0; i < ix.length; i += 3) { const t = [ix[i], ix[i + 1], ix[i + 2]]; if (n[t[0] * 4 + 3] !== T || n[t[0] * 4 + 1] < 100) continue; const en = c => Math.max(...t.map(j => p[j * 3 + c])) - Math.min(...t.map(j => p[j * 3 + c])); if (Math.min(en(0), en(2)) < .32) for (const j of t) n[j * 4 + 3] = K; }
}
// gölge derzleri: birbirine bakan ve arası 7 cm'den dar iki yüz (pano araları, kat silmesi fugaları) gökyüzü görmez → 'derz' malzemesi; düşey derzin dibine de koyu taban konur
function derzAyikla(g) {
  const no = a => J.malzemeler.findIndex(m => m.ad === a), D = no('derz'), atla = new Set([no('cerceve_isik'), no('cam'), no('cam_isik')]), p = g.attributes.position.array, n = g.attributes.nrm.array, ix = g.index.array, yuz = [new Map(), new Map(), new Map(), new Map(), new Map(), new Map()];
  for (let i = 0; i < ix.length; i += 3) {
    const t = [ix[i], ix[i + 1], ix[i + 2]], q = t[0] * 4; if (atla.has(n[q + 3])) continue; const e = [0, 1, 2].findIndex(c => Math.abs(n[q + c]) > 125); if (e < 0) continue; const k = [e, 0, 0, 0, 0, 0, 0, t]; for (let c = 0; c < 3; c++) { k[c + 1] = Math.min(p[t[0] * 3 + c], p[t[1] * 3 + c], p[t[2] * 3 + c]); k[c + 4] = Math.max(p[t[0] * 3 + c], p[t[1] * 3 + c], p[t[2] * 3 + c]); }
    const m = yuz[e * 2 + (n[q + e] < 0 ? 1 : 0)], a = Math.floor(k[e + 1] / .07); let l = m.get(a); if (!l) m.set(a, l = []); l.push(k); }
  const koyu = new Set(), taban = new Map(), ek = new Map(), dar = (F, u, v) => Math.min(F[u + 4] - F[u + 1], F[v + 4] - F[v + 1]) < .45;      // dar yüz bütünüyle, geniş yüzün (balkon tavanı, döşeme) yalnız yarık içindeki parçası koyulaşır
  for (let e = 0; e < 3; e++) { const u = (e + 1) % 3, v = (e + 2) % 3; for (const [a, l] of yuz[e * 2]) { const kars = [...(yuz[e * 2 + 1].get(a) || []), ...(yuz[e * 2 + 1].get(a + 1) || [])]; if (!kars.length) continue; for (const A of l) for (const B of kars) { const d = B[e + 1] - A[e + 1]; if (d < .006 || d > .0705) continue; const u0 = Math.max(A[u + 1], B[u + 1]), u1 = Math.min(A[u + 4], B[u + 4]), v0 = Math.max(A[v + 1], B[v + 1]), v1 = Math.min(A[v + 4], B[v + 4]); if (u1 - u0 < .02 || v1 - v0 < .02) continue;
    for (const [F, y] of [[A, 1], [B, -1]]) if (dar(F, u, v)) for (const j of F[7]) koyu.add(j); else ek.set([e, y, F[e + 1], u0, u1, v0, v1].map(z => z.toFixed(3)).join(), [e, y, F[e + 1] + y * .002, u0, u1, v0, v1]); if (e !== 1) { const w = 2 - e, y = Math.max(A[2], B[2]), K = [0, 0, 0, 0]; K[e] = A[e + 1]; K[e + 1] = B[e + 1]; K[w] = Math.max(A[w + 1], B[w + 1]); K[w + 1] = Math.min(A[w + 4], B[w + 4]); taban.set([K[0], K[1], K[2], K[3], y].map(z => z.toFixed(3)).join(), [e, A[e + 1], B[e + 1], Math.max(A[w + 1], B[w + 1]), Math.min(A[w + 4], B[w + 4]), y + .003]); } } } }
  if (!koyu.size && !ek.size) return g; for (const j of koyu) n[j * 4 + 3] = D;
  const b = [...taban.values(), ...ek.values()], nv = p.length / 3, P2 = new Float32Array(p.length + b.length * 12), N2 = new Int8Array(n.length + b.length * 16), I2 = new Uint32Array(ix.length + b.length * 6); P2.set(p); N2.set(n); I2.set(ix);
  b.forEach((q, i) => { const o = nv + i * 4; I2.set([o, o + 1, o + 2, o, o + 2, o + 3], ix.length + i * 6); if (q.length === 7) { const [e, yon, c, u0, u1, v0, v1] = q, N = [0, 0, 0, D]; N[e] = 127 * yon; [[u0, v0], [u1, v0], [u1, v1], [u0, v1]].forEach(([u, v], j) => { const t = [0, 0, 0]; t[e] = c; t[(e + 1) % 3] = u; t[(e + 2) % 3] = v; P2.set(t, (o + j) * 3); N2.set(N, (o + j) * 4); }); return; } const [e, a0, a1, w0, w1, y] = q; [[a0, w0], [a1, w0], [a1, w1], [a0, w1]].forEach(([a, w], j) => { P2.set(e === 0 ? [a, y, w] : [w, y, a], (o + j) * 3); N2.set([0, 127, 0, D], (o + j) * 4); }); });
  return kurGeo(P2, N2, I2);
}
/** Bir yapının tepe noktası (en üst kottaki köşelerin ortası): ikaz ışığı buraya oturur. */
function tepeBul(g, cx = 0, cz = 0, r = 1e9) {
  const q = g.attributes.position.array; let e = -1; for (let i = 0; i < q.length; i += 3) if (q[i + 1] > e && Math.hypot(q[i] - cx, q[i + 2] - cz) < r) e = q[i + 1]; let x0 = 1e9, x1 = -1e9, z0 = 1e9, z1 = -1e9, ilk = null;
  for (let i = 0; i < q.length; i += 3) if (q[i + 1] > e - .05 && Math.hypot(q[i] - cx, q[i + 2] - cz) < r) { if (!ilk) ilk = [q[i], q[i + 2]]; if (Math.hypot(q[i] - ilk[0], q[i + 2] - ilk[1]) > 26) continue; x0 = Math.min(x0, q[i]); x1 = Math.max(x1, q[i]); z0 = Math.min(z0, q[i + 2]); z1 = Math.max(z1, q[i + 2]); }
  return e < 0 ? null : [(x0 + x1) / 2, e + .4, (z0 + z1) / 2];
}
function parcaGeo(b, liste, ek) {                                              // liste: [parça, x, y, z]…; ek (cam): yüz başına tohum, ışık, pencere kimliği
  const P = J.parcalar; let nv = 0, ni = 0; for (const [k] of liste) { nv += P[k].n; ni += P[k].i.n; }
  const p = new Float32Array(nv * 3), nr = new Int8Array(nv * 4), ix = new Uint32Array(ni), uv = ek && new Float32Array(nv * 4), e = ek && new Float32Array(nv * 3), E = ek && new Uint16Array(b, ek.ek, ek.n * 3); let v = 0, t = 0, y = 0;
  for (const [k, X, Y, Z] of liste) { const q = P[k], a = q.a || (q.a = { p: dq(b, q.p, q.n), i: di(b, q.i), uv: q.uv && dq(b, q.uv, q.n) });
    for (let i = 0; i < q.n; i++) { p[(v + i) * 3] = a.p[i * 3] + X; p[(v + i) * 3 + 1] = a.p[i * 3 + 1] + Y; p[(v + i) * 3 + 2] = a.p[i * 3 + 2] + Z; } nr.set(new Int8Array(b, q.nr, q.n * 4), v * 4); for (let i = 0; i < a.i.length; i++) ix[t + i] = a.i[i] + v;
    if (ek) { uv.set(a.uv, v * 4); const yk = q.yk !== undefined && new Uint8Array(b, q.yk, q.yn); for (let j = 0, w = v; j < q.yn; j++, y++) for (let s = yk ? yk[j] : 4; s--; w++) { e[w * 3] = E[y * 3] / 65535; e[w * 3 + 1] = E[y * 3 + 1] / 65535; e[w * 3 + 2] = E[y * 3 + 2] === 65535 ? -1 : E[y * 3 + 2]; } }
    v += q.n; t += a.i.length; }
  return kurGeo(p, nr, ix, uv, 4, e);
}

/* ================================================= malzemeler ================================================= */
const PAL = {                                                       // ad: [renk, pürüz, metal, ışıma rengi, ışıma gücü]
  tas: ['#9c836d', .8, 0], tas_kenar: ['#9c836d', .8, 0], derz: ['#5e5145', 1, 0], tas_gri: ['#8d8782', .75, 0], bronz: ['#67452c', .60, .12], bronz_k: ['#3d2a1d', .55, .25], sagir: ['#8f877b', .85, 0], cerceve_isik: ['#1a1410', .6, 0], kahve: ['#241a14', .55, .15], ic: ['#17120f', .8, 0], doseme: ['#948478', .8, 0], cati: ['#2b2b2c', .9, 0],
  yesil: ['#171f13', .95, 0], yesil_a: ['#1f2817', .95, 0], yesil_k: ['#11190d', .95, 0], cim: ['#1b2115', .95, 0], cim_sari: ['#2a2a1a', .95, 0], lavanta: ['#24262e', .95, 0], kirmizi_yaprak: ['#4a1f18', .9, 0],
  kaldirim: ['#54514c', .8, 0], patika: ['#45423e', .85, 0], asfalt_acik: ['#2a2b2e', .55, 0], yol: ['#2a2b2d', .6, 0], bordur: ['#6b6964', .8, 0], beton: ['#6f6d69', .85, 0], su: ['#0c1a20', .05, 0], beyaz: ['#7b7871', .65, 0],
  koyu: ['#171514', .4, .4], flama: ['#b9b4a8', .5, 0, '#ffe2bd', .42], pano_mavi: ['#4a4d50', .5, 0, '#ffe9cf', .035], sari_cizgi: ['#4d4736', .8, 0], harf: ['#d8d2c6', .5, 0, '#ffe8c8', .85], bayrak: ['#8c0f15', .7, 0, '#a01018', .25], cam_isik: ['#ffd9a0', .5, 0, '#ffb870', 3.2],
  cam: ['#0d1418', .06, 0], c_ahsap: ['#7a4c2a', .5, .15], c_ahsap_k: ['#4b2f1c', .5, .2], c_bant: ['#bda892', .65, 0], c_bant_k: ['#9b7650', .55, .1], c_sacak: ['#38251a', .45, .3, '#ffa85a', .001], c_kafes: ['#6b4724', .6, 0], cati_ahsap: ['#4c3828', .7, 0], ahsap_k: ['#3f2b1a', .65, 0], ahsap: ['#6d4a2a', .6, 0],
  panel: ['#6f4d30', .6, 0], hardal: ['#574420', .6, 0], gri_lamel: ['#6b7076', .45, .5], koru: ['#1a2615', .95, 0], otopark: ['#26272a', .6, 0], lacivert: ['#0c1018', .3, .3],
  allianz_bronz: ['#54422c', .4, .5], allianz_tepe: ['#4a5862', .15, .3], palladium_sari: ['#80632a', .45, .2], palladium_gri: ['#54585c', .5, .3], flora_beyaz: ['#8b8a86', .7, 0], marriott_bej: ['#8d8577', .75, 0]
};
const EKRAN = ['#8c2f28', '#c57e6a', '#f1e2d8', '#d5e6f5', '#8fc3f0', '#5aa2e8', '#2f7ad8', '#1c5cc0', '#1348a4'];
const dogr = h => { const c = new THREE.Color(h); return [c.r, c.g, c.b]; };

// uKay: çakışık yüzeylerde hangi malzemenin öne geçeceği (mm düzeyinde, normal boyunca). ince: ışık şeritlerinin işaretli yarı kalınlığı; uzakta en az ~1,6 piksel kalır, vG parlaklığı aynı oranda azaltır.
const KATI_VS = n => `attribute vec4 nrm; attribute vec3 ince; uniform float uPix, uKay[${n}], uSeciliGuc; uniform vec4 uSecYer; varying float vG; varying vec3 vP, vN; flat out int vM; void main(){ vN = nrm.xyz / 127.; vM = int(nrm.w + .5); vP = position + vN * uKay[vM]; vG = 1.;
  vec3 h = abs(ince); float g = distance(vP, cameraPosition) * uPix * .8 * (1. + 1.1 * uSeciliGuc * step(abs(vP.y - uSecYer.y), 1.62) * step(abs(vP.x - uSecYer.x), 40.) * step(0., uSecYer.w));      // seçili dairenin çerçevesi bilerek iki kat kalın: telefonda hangi dairenin seçili olduğu bir bakışta görünsün
  for (int i = 0; i < 3; i++) if (h[i] > 1e-4) { vP[i] += sign(ince[i]) * max(g - h[i], 0.); vG = min(vG, h[i] / max(g, h[i])); } gl_Position = projectionMatrix * viewMatrix * vec4(vP, 1.); }`;
const KORK_VS = `attribute vec4 nrm; varying vec3 vP, vN; flat out int vM; void main(){ vP = position; vN = nrm.xyz / 127.; vM = int(nrm.w + .5); gl_Position = projectionMatrix * viewMatrix * vec4(position, 1.); }`;
const KATI_FS = n => /* glsl */`${KES} varying vec3 vP, vN; varying float vG; flat in int vM; uniform vec4 uA[${n}], uB[${n}]; uniform float uTur[${n}], uVurgu, uSeciliGuc; uniform vec4 uSecYer;
void main(){ kesKontrol(vP); vec3 V = normalize(cameraPosition - vP), N = normalize(vN); if (dot(N, V) < 0.) N = -N;
  vec4 a = uA[vM], b = uB[vM]; float tur = uTur[vM]; vec3 alb = a.rgb; float pr = a.a, met = b.a, L = length(cameraPosition - vP);
  vec2 q = abs(N.y) > .7 ? vP.xz : abs(N.x) > abs(N.z) ? vP.zy : vP.xy; float yakin = exp(-L / 160.);
  float n1 = gur(q * .35) * .6 + gur(q * 1.7) * .4, n2 = gur(q * 9.), islak = 0.; vec2 fzz = fwidth(vP.xz), fq = max(fwidth(q), vec2(1e-3)); float fz = max(fzz.x, fzz.y);
  alb *= 1. + (n1 - .5) * .28 + (n2 - .5) * .22 * yakin; pr = clamp(pr + (n1 - .5) * .18, .04, 1.);
  if (abs(N.y) < .4) alb *= 1. - .22 * smoothstep(.45, .8, gur(vec2(q.x * 1.3, q.y * .12)));                         // yağmur izi
  if (tur > .5 && tur < 1.5) {                                                                                            // bitki örtüsü
    float y = gur3(vP * 1.9) * .55 + gur3(vP * 5.3) * .45; alb *= .35 + 1.35 * y; if (N.y > .8) { float bi = gur(vP.xz * .22) * .6 + gur(vP.xz * .8) * .4, cz = gur(vP.xz * vec2(7., 9.)), yk = exp(-L / 90.); alb *= vec3(1.35, 1.45, 1.05) * (.62 + .85 * bi) * (1. + (cz - .5) * 1.1 * yk); } N = normalize(N + (vec3(gur3(vP * 3.1), gur3(vP * 3.1 + 9.), gur3(vP * 3.1 + 21.)) - .5) * 1.5); }
  else if (tur > 1.5 && tur < 2.5) {                                                                                     // taş/levha: ince derzler
    if (abs(N.y) > .7) {                                                                                                  // döşeme: şaşırtmalı taş plaklar, geniş koyu bantlar, nemli parıltı
      vec2 s = vec2(1.2, .6), r = vP.xz; float si = floor(r.y / s.y); r.x += mod(si, 2.) * .6; vec2 id = floor(r / s), f = fract(r / s), e = min(f, 1. - f) * s; float ton = h21(id), yk = smoothstep(1.1, .25, fz);
      alb *= mix(1., .66 + .62 * ton, yk) * (.86 + .28 * h21(floor(vP.xz / 9.6) + 7.)); alb *= 1. - .55 * smoothstep(.010 + fz, .004, min(e.x, e.y)) * min(1., .03 / max(fz, .01));
      vec2 bb = 4.8 - abs(fract(vP.xz / 9.6) - .5) * 9.6; alb *= 1. - .26 * smoothstep(.32 + fz, .30 - fz * .3, min(bb.x, bb.y)); pr = mix(.62, .30, smoothstep(.45, .7, gur(vP.xz * .09))) + .12 * ton; islak = .5; }
    bool bk = abs(vP.x) < 140. && vP.z < 1. && vP.z > -52. && vP.y > 5.; if (bk) { q.y -= 5.; float ya = smoothstep(.02, .003, fq.x); vec2 id = floor(q / vec2(1.35, 1.1)); alb *= 1. + (h21(id) - .5) * .16;   // B kuleleri: derzler kat çizgisine oturur, traverten damarı
      float dm = gur(vec2(q.x * 1.3 + h21(id) * 30., q.y * 26.)) * .6 + gur(vec2(q.x * 5., q.y * 90.)) * .4; alb *= 1. + (dm - .5) * .24 * ya; float yd = smoothstep(7., 3., L); alb *= 1. - .16 * smoothstep(.74, .90, gur(vec2(q.x * 22., q.y * 130.))) * ya * (1. - yd);
      if (yd > 0.) {                                                                                                      // pencereden girerken (son 7 m): iri gözenek lekeleri yerini ince damar, kum dokusu ve küçük keskin gözeneklere bırakır; her katman piksel boyuna göre süzülür
        float ps = max(fq.x, fq.y), ka = h21(id + 3.) * 40.; alb /= 1. + ((n2 - .5) * .16 * yakin + (dm - .5) * .15 * ya) * yd;
        float da = (gur(vec2(q.x * 2.2 + ka, q.y * 110. + gur(q * vec2(3., 2.)) * 5.)) - .5) * .10 * smoothstep(.006, .002, fq.y) + (gur(vec2(q.x * 7. + ka, q.y * 390.)) - .5) * .09 * smoothstep(.0018, .0006, fq.y);
        float ku = (gur(q * 520.) - .5) * .10 * smoothstep(.0014, .0005, ps) + (gur(q * 210.) - .5) * .07 * smoothstep(.0035, .0012, ps);
        vec2 gh = vec2(.021, .0065), gi = floor(q / gh), gc = (fract(q / gh) - .5) * gh; float gr = h21(gi + 17.), gb = mix(.0003, .0013, pow(h21(gi + 41.), 2.)) * (.55 + .9 * gur(q * vec2(330., 700.))); gc -= (vec2(h21(gi + 5.), h21(gi + 9.)) - .5) * gh * vec2(.45, .4);
        float gz = step(.84, gr) * (1. - smoothstep(gb - ps * .6, gb + ps * .6, length(gc * vec2(.30, 1.)))) * smoothstep(.0022, .0009, ps);
        alb *= 1. + (da + ku) * yd; alb *= 1. - .30 * gz * yd; pr = clamp(pr + (ku * .8 + gz * .2) * yd, .04, 1.); } }
    vec2 w = fwidth(q) * 1.2, j = abs(fract(q / vec2(1.35, 1.1)) - .5) * vec2(1.35, 1.1); vec2 d = smoothstep(vec2(.675, .55) - .012 - w, vec2(.675, .55) - .004, j); float de = .4 * max(d.x, d.y) * exp(-L / 60.);
    if (bk && L < 7.) { vec2 k = vec2(.675, .55) - j, kd = 1. - smoothstep(vec2(.004) - fq * .6, vec2(.004) + fq * .6, k), pa = (1. - smoothstep(vec2(.0065) - fq * .6, vec2(.0065) + fq * .6, k)) * (1. - kd); de = mix(de, .62 * max(kd.x, kd.y) - .10 * max(pa.x, pa.y), smoothstep(7., 3., L)); }      // yakında derz: 8 mm net oluk, ince açık pah
    alb *= 1. - de; }
  else if (tur > 9.5) { float ne = .5 + .5 * sin(uZaman * .75 + floor(vP.y / 3.3) * .55); alb = abs(N.z) > .5 ? vec3(.22, .165, .125) : vec3(.085, .045, .022); vec3 g = vP - uSecYer.xyz; float se = uSeciliGuc * step(abs(g.y), 1.62) * step(abs(g.x), 40.) * step(0., uSecYer.w); b.rgb = vec3(1., .60, .28) * ((.16 + .30 * ne) * uVurgu * (.45 + .55 * exp(-L / 70.)) + se * 2.6) * pow(vG, .42) * 1.25; }      // girilebilen dairelerin çerçeve ışığı: yavaş nefes
  else if (tur > 8.5) {                                                                                                   // çatı havuzu: kıpırtı, dipten turkuaz ışık
    float z = uZaman; vec2 h = vec2(gur(vP.xz * 1.6 + z * .35), gur(vP.xz * 1.6 - z * .3 + 9.)) + .5 * vec2(gur(vP.xz * 5. - z * .8), gur(vP.xz * 5. + z * .7 + 4.)) - .75; if (N.y > .5) N = normalize(N + vec3(h.x, 0., h.y) * .10);
    float kos = pow(1. - abs(gur(vP.xz * 1.1 + h * .9 + z * .1) * 2. - 1.), 7.); b.rgb = vec3(.012, .040, .046) * (.45 + 1.3 * kos * exp(-L / 140.)); islak = 1.; }
  else if (tur > 7.5) {                                                                                                   // asfalt: agrega, yama, nemli leke
    float le = smoothstep(.42, .72, gur(vP.xz * .07) * .65 + gur(vP.xz * .31) * .35); alb *= (.72 + .5 * gur(vP.xz * .16)) * (1. - .3 * le) * (1. + (h21(floor(vP.xz * 14.)) - .5) * .5 * smoothstep(.12, .03, fz)); pr = mix(.74, .46, le); islak = .35 + .65 * le; }
  else if (tur > 6.5) {                                                                                                   // koyu çekirdek: ince derzli metal levha, alttan sıcak yıkama
    vec2 s = vec2(1.4, 3.3), id = floor(q / s), f = fract(q / s), e = min(f, 1. - f) * s; vec2 de = (1. - smoothstep(fq * .5, fq * 1.5 + .012, e)) * min(vec2(1.), .035 / fq + .12); float yan = 1. - abs(N.y);
    alb *= 2.7 * (.78 + .5 * h21(id)); alb *= 1. - .75 * max(de.x, de.y) * yan; pr = .30 + .16 * h21(id + 5.) + .08 * n1; met = .45; N = normalize(N + (vec3(h21(id + 3.), h21(id + 11.), h21(id + 17.)) - .5) * .022 * yan);
    if (abs(vP.x) < 140. && vP.z < 1. && vP.z > -52.) { float y = max(vP.y - 5., 0.), hu = pow(abs(fract(q.x / 2.8) * 2. - 1.), 1.5); b.rgb = vec3(1., .54, .24) * yan * (.75 + .5 * h21(id)) * (1. - .5 * max(de.x, de.y)) * (.10 * exp(-y / 9.) * (1.25 - .7 * hu) + .034 * exp(-y / 34.)); } }
  else if (tur > .2 && tur < .4) { if (vP.y > 76.3 && length(vP.xz - vec2(-165., 86.4)) < 11.) b.rgb = vec3(1., .86, .66) * 1.5; }      // C1 çatı tabelası ışıklı
  else if (tur > 4.5) { if (tur > 5.5 && N.y > .5 && vP.y > 60.) alb *= .28; float ke = abs(N.y) < .42 ? 1. : 0.; b.rgb = tur > 5.5 ? vec3(1., .60, .28) * .55 * ke * step(64., vP.y) * pow(vG, .8) : vec3(1., .60, .28) * 2.1 * ke * pow(vG, .45); }
  else if (tur > 3.5) {                                                                                                   // totem ekranı: kısık ılık zemin, ağır dönen taç yaprağı deseni
    float bati = step(vP.x, 40.); vec2 u = bati > .5 ? vec2((atan(vP.x + 119., vP.z - 150.) + .69) * 4.35, vP.y - 16.) : vec2(abs(N.x) > .5 ? vP.z - 158.4 : vP.x - 184., vP.y - 14.); float pe = 9.11; if (bati > .5) u.x = (fract(u.x / pe + .5) - .5) * pe;
    float rh = length(u), th = atan(u.y, u.x) + uZaman * .03, ya = abs(fract(th / 6.2832 * 18.) - .5) * 2., w = max(fq.y * 1.3, .05), hal = smoothstep(.75 - w, .75 + w, rh) * smoothstep(1.75 + .35 * (1. - ya) + w, 1.75 + .35 * (1. - ya) - w, rh), pet = smoothstep(.86, .60, ya) * hal;
    float yy = clamp((vP.y - 9.4) / 13.2, 0., 1.), yu = gur(u * .16 + vec2(uZaman * .04, 0.)); vec3 e = mix(vec3(.30, .20, .145), vec3(.225, .235, .25), smoothstep(0., .9, yy)) * (.72 + .5 * yu); e *= 1. - .35 * smoothstep(.25, .5, abs(yy - .5)); e = mix(e, vec3(.33, .045, .028), pet); alb = vec3(.02); b.rgb = e * .80; }
  else if (tur > 2.5) {                                                                                                   // ahşap kaplama: 14 cm tahtalar, ince derz, süzülmüş damar (yakında keskin, uzakta düz ton)
    vec2 w = q, fw2 = fq; if (abs(vP.x) < 140. && vP.z < 1. && vP.z > -52. && vP.y > 5. && abs(N.y) < .3) { float yk = fract((vP.y - 5.) / 3.3) * 3.3; if (yk < .44 || yk > 3.1) { w = q.yx + vec2(.31, 0.); fw2 = fq.yx; } } if (abs(N.y) > .7) w = q.yx;
    float ti = floor(w.x / .14), tf = fract(w.x / .14), ton = h11(ti * 1.37 + 3.), boyu = w.y + ton * 7.; float par = floor(boyu / 2.4); ton = h21(vec2(ti, par));
    float ef = smoothstep(.05, .012, fw2.x), dz = min(tf, 1. - tf) * .14, d1 = (1. - smoothstep(.0016, .0040 + fw2.x, dz)) * min(1., .004 / fw2.x);
    float kv = (gur(vec2(w.x * 9. + ton * 40., boyu * .55)) - .5) * .055, g1 = gur(vec2((w.x + kv) * 95. + ton * 60., boyu * 1.6)), g2 = gur(vec2((w.x + kv) * 420., boyu * 9. + ton * 30.)); float dam = (smoothstep(.25, .8, g1) - .5) * .42 * smoothstep(.010, .003, fw2.x) + (g2 - .5) * .30 * smoothstep(.0024, .0007, fw2.x);
    alb *= (1. + (ton - .5) * .34 * ef) * (1. + dam); alb = mix(alb, alb * vec3(1.06, .98, .90), ton * ef); alb *= 1. - .72 * d1; pr = clamp(pr + dam * .3, .3, 1.); N = normalize(N + dFdx(vP) * 0.); }
  if (tur > 2.1 && tur < 2.4) N = normalize(mix(vec3(V.x, .02, V.z), N, smoothstep(.8, 2.4, .1 * abs(V.y) / (L * uPix))));      // dar çıkma: ~1,5 pikselden ince görününce duvarla aynı ışığı alır, kesik parlak çizgi olmaz
  float ac = gokAcik(vP, N); vec3 I = ortam(N) * ac * 3.1 + sokak(vP, N);
  if (N.y < -.2) I = I * .45 + lambaAl(vP.xz, 5.) * .25 * exp(-vP.y / 30.);
  vec3 F0 = mix(vec3(.04), alb, met), Rr = reflect(-V, N); float nv = max(dot(N, V), 0.); vec3 F = F0 + (max(vec3(1. - pr), F0) - F0) * pow(clamp(1. - nv, 0., 1.), 5.);
  vec3 sp = textureLod(uYans, Rr, pr * 7.5).rgb * F * mix(ac, 1., .25);
  vec3 c = alb * (1. - met * .7) * I + sp * 1.25 + b.rgb; if (islak > 0. && vP.y < 2.) c += lambaAl(vP.xz - normalize(V.xz + 1e-4) * 6., 2.) * F.g * islak * .9;   // nemli zeminde uzayan ışık
  gl_FragColor = vec4(sinirli(sis(c, vP)), 1.); }`;

const ONCE = { bronz: .004, bronz_k: .0055, koyu: .007, kahve: .0025, tas: .0015, tas_kenar: .0015, derz: .002, tas_gri: .005, patika: .008, cam_isik: .001, cati: .001, a_bant: .002, a_bronz_k: .005, a_bronz: .0035, a_koyu: .0015, lacivert: .001, c_bant: .0015, c_bant_k: .004, cerceve_isik: .003 };
function katiMat(mats) {
  const A = [], B = [], T = [];
  for (const m of mats) {
    let p = PAL[m.ad]; const e = /^ekran_(\d)/.exec(m.ad); if (e) p = [EKRAN[+e[1]], .3, 0, EKRAN[+e[1]], 2.1];
    if (!p) { const c = new THREE.Color().setRGB(m.renk[0] * .42, m.renk[1] * .42, m.renk[2] * .42); p = ['#' + c.getHexString(), m.puruz, m.metal]; }
    const c = dogr(p[0]), k = p[3] ? dogr(p[3]).map(v => v * p[4]) : [0, 0, 0]; A.push(new THREE.Vector4(...c, p[1])); B.push(new THREE.Vector4(...k, p[2]));
    T.push(m.ad === 'cerceve_isik' ? 10 : m.ad === 'tas_kenar' ? 2.25 : m.ad === 'beyaz' ? .3 : /^c_sacak/.test(m.ad) ? 5 : m.ad === 'doseme' ? 6 : /^ekran/.test(m.ad) ? 4 : m.ad === 'su' ? 9 : /^(asfalt_acik|otopark|yol)$/.test(m.ad) ? 8 : m.ad === 'kahve' ? 7 : /yesil|cim|koru|lavanta|yaprak/.test(m.ad) ? 1 : /^tas|kaldirim|patika|beton|bordur|kahve/.test(m.ad) ? 2 : /ahsap|bronz|panel|kafes/.test(m.ad) ? 3 : 0);
  }
  return smat(KATI_VS(mats.length), KATI_FS(mats.length), { side: THREE.DoubleSide }, { uKay: { value: mats.map(m => ONCE[m.ad] || 0) }, uA: { value: A }, uB: { value: B }, uTur: { value: T } });
}

/* cam: gökyüzü/şehir yansıması + ardında derinlikli döşeli oda (atlas: renk + derinlik, kabartma izleme) */
const CAM_VS = `attribute vec4 nrm; attribute vec4 puv; attribute vec3 ek; varying vec3 vP, vN; varying vec4 vU; flat out vec3 vE; flat out int vK;
void main(){ vP = position; vN = nrm.xyz / 127.; vU = puv; vE = ek; vK = int(nrm.w + .5); gl_Position = projectionMatrix * viewMatrix * vec4(position, 1.); }`;
const CAM_FS = /* glsl */`${KES} precision highp sampler2DArray; uniform sampler2DArray uOda, uAlan; uniform vec2 uAcikSon; uniform float uAlanAc, uSecKat, uSecili, uSeciliGuc, uAcik, uOdaGec; varying vec3 vP, vN; varying vec4 vU; flat in vec3 vE; flat in int vK;
vec3 odaRenk(vec2 u, float k, float lod){ vec3 c = textureLod(uOda, vec3(u, k), lod).rgb; return c * c * (c * .25 + .85); }
// ışık alanı: cam düzleminde P noktasından geçen, 42 yönden biriyle çekilmiş kesit (rgb: renk, a: derinlik). Bkz. tools/model3d/oda_alan.js
vec4 alan(vec2 P, float k, float lod){ return textureLod(uAlan, vec3(clamp((P - vec2(-2.16, -.56)) / vec2(4.32, 3.84), .004, .996), k), lod); }
// derinlik yumuşatılmadan okunur: eşya kenarında eşya ile duvar arasında sahte rampa oluşmaz
float alanD(vec2 P, float k, int m){ ivec2 b = ivec2(256, 224) >> m; float d = texelFetch(uAlan, ivec3(clamp(ivec2((P - vec2(-2.16, -.56)) / vec2(4.32, 3.84) * vec2(b)), ivec2(0), b - 1), int(k + .5)), m).a; return 9. * d * d; }
const vec3 TUL = vec3(.435, .298, .160);      // gerçek dairenin kapalı tülünün camdaki parlaklığı (ölçü: tools/test/v2_tul_test.js). Yalnız dairenin tül rengine, tül ışık haritasına ve iç pozlamaya bağlıdır; alan_* yenilenince değişmez
const float AEL[6] = float[6](-66., -42., -22., -6., 8., 26.);
// oda kutusu: eğik bakışta ışın odanın duvar, tavan ve döşemesine (plan.py ölçüleri) kesiştirilir; renk o noktayı gerçekten gören kesitlerden alınır. Oda köşeleri keskin kalır, eşya duvara yapışmaz.
const vec3 ODA_K[5] = vec3[5](vec3(-1.55, 1.58, 5.51), vec3(-1.56, 1.49, 3.58), vec3(-1.73, 2.20, 5.84), vec3(-2.01, 3.73, 4.04), vec3(-4.62, 1.12, 4.04));
vec3 kutuRenk(vec2 p, vec2 e, float k0, float lod){
  vec3 o = ODA_K[int(k0 / 42. + .5)]; float tx = ((e.x > 0. ? o.y : o.x) - p.x) / (abs(e.x) < 1e-4 ? 1e-4 : e.x), ty = ((e.y > 0. ? 2.66 : .0) - p.y) / (abs(e.y) < 1e-4 ? 1e-4 : e.y), z = clamp(min(min(tx, ty), o.z), 0., 9.); vec2 q = p + e * z;
  float ey = atan(e.y) * 57.29578, gy = 0.; for (int i = 0; i < 5; i++) if (ey > AEL[i]) gy = float(i) + min((ey - AEL[i]) / (AEL[i + 1] - AEL[i]), .999); float ax = clamp(atan(e.x) * 57.29578, -69., 69.); vec4 t = vec4(0.);
  for (int j = 0; j < 2; j++) for (int i = 0; i < 7; i++) { float az = float(i) * 23. - 69., el = min(floor(gy) + float(j), 5.); vec2 P = q - tan(vec2(az, AEL[int(el)]) * .01745329) * z, di = abs(P - vec2(0., 1.36)) - vec2(2.13, 1.89); if (max(di.x, di.y) > 0.) continue;
    float f = alanD(P, k0 + el * 7. + float(i), 1) - z, w = (exp(-f * f * 14.) + .004) * exp(-abs(az - ax) / 26.) * (j == 0 ? 1.05 - fract(gy) : fract(gy) + .05); vec3 a = alan(P, k0 + el * 7. + float(i), lod).rgb; t += vec4(a * a * (a * .25 + .85), 1.) * w; }
  return t.rgb / max(t.a, 1e-6); }
vec3 alanRenk(vec2 p, vec2 e, float k0, float lod, float L, float egik){
  vec2 ac = atan(e) * 57.29578, g = vec2(clamp((ac.x + 69.) / 23., 0., 5.999), 0.); for (int i = 0; i < 5; i++) if (ac.y > AEL[i]) g.y = float(i) + min((ac.y - AEL[i]) / (AEL[i + 1] - AEL[i]), .999);
  vec2 b = floor(g), f = g - b; f = f * f * (3. - 2. * f); vec4 t = vec4(0.), yed = vec4(0.); float n = L < 80. ? 16. : 8., ld = min(lod, 2.); int md = int(ld);
  for (int j = 0; j < 4; j++) { vec2 o = vec2(float(j & 1), float(j >> 1)), c = b + o; float w = mix(1. - f.x, f.x, o.x) * mix(1. - f.y, f.y, o.y); if (L > 130.) w = step(.5, mix(1. - f.x, f.x, o.x)) * step(.5, mix(1. - f.y, f.y, o.y)); else w = max(w - .07, 0.); if (w <= 0.) continue;      // az pay alan kesit atlanır (geçiş sürekli kalır); uzakta tek kesit
    vec2 de = e - tan(vec2(c.x * 23. - 69., AEL[int(c.y)]) * .01745329); float k = k0 + c.y * 7. + c.x, z0 = 0., z1 = 9., guven = 0.; bool arkada = false;
    if (egik < .98)     for (float i = 1.; i <= n; i++) { float z = 9. * (i / n) * (i / n), d = alanD(p + de * z, k, md);
      if (z > d + .01) { if (!arkada) { float x0 = z0, x1 = z; for (int m = 0; m < 6; m++) { float y = (x0 + x1) * .5, q = alanD(p + de * y, k, md); if (y > q + .01) x1 = y; else x0 = y; } guven = smoothstep(.16 + .05 * x1, .06 + .025 * x1, x1 - alanD(p + de * x1, k, md)); if (guven > .1) { z1 = x1; break; } arkada = true; } }      // eşyanın arkasından geçen ışın aramayı sürdürür
      else { arkada = false; if (i == n) guven = 1.; } z0 = z; }
    vec2 q = p + de * z1, di = abs(q - vec2(0., 1.36)) - vec2(2.13, 1.89); if (max(di.x, di.y) > 0.) guven = 0.;
    if (guven > .1) { vec3 a = alan(q, k, lod).rgb; t += vec4(a * a * (a * .25 + .85), 1.) * w * guven; }
    vec3 y = alan(p + de * 1.6, k, max(lod, 4.6)).rgb; yed += vec4(y * y * (y * .25 + .85), 1.) * w; }
  t += vec4(yed.rgb / max(yed.a, 1e-5), 1.) * .012;                                                                     // hiçbir kesitin görmediği nokta: yumuşak oda tonu
  return egik > .01 ? mix(t.rgb / max(t.a, 1e-5), kutuRenk(p, e, k0, ld + .7), egik) : t.rgb / max(t.a, 1e-5); }
void main(){ kesKontrol(vP); vec3 I = normalize(vP - cameraPosition), N = normalize(vN); if (dot(N, I) > 0.) N = -N; float L = length(vP - cameraPosition), cs = max(-dot(I, N), .02);
  vec3 T = normalize(cross(vec3(0, 1, 0), normalize(vN))); vec2 fw = vec2(L * uPix / cs, L * uPix);
  float W = vU.z, H = vU.w, n = W > 5.6 ? floor(W / 4.4 + .5) : 1., cw = W / n, cell = min(floor(vU.x / cw), n - 1.), u = vU.x - cell * cw, v = vU.y; float s = fract(vE.x * 17.31 + cell * .618);
  float katNo = floor((vP.y - vU.y) / 3.3 + .5), katKod = katNo + step(0., vP.x) * 100.; bool secili = vK > 4 ? abs(katKod - uSecKat) < .5 : abs(vE.z - uSecili) < .5, acik = abs(vE.z - uAcik) < .5; float isik = n > 1.5 ? fract(vE.y * .5 + h11(cell + vE.x * 91.) * .75) : vE.y;
  vec3 ic = vec3(0.); vec3 d = vec3(dot(I, T), I.y, max(-dot(I, N), .02));
  float ac = gokAcik(vP, N); vec3 gun = ortam(N) * ac;
  if (vK > 4) {                                                                                           // girilebilen 2+1 C: dairenin kendi içi (ışık alanı). Seçilmeyen katlarda ışık düzeyi ve perde değişir; seçilince (sg) gerçek hâline açılır.
    float sg = max(abs(katKod - uAcikSon.x) < .5 ? uAcikSon.y : 0., secili ? uSeciliGuc : 0.), dr = h21(vec2(katNo, step(0., vP.x) * 7. + 3.)), dp = h21(vec2(dr * 97., float(vK))), lod = clamp(log2(fw.y / 3.84 * 256.) - .4, 0., 6.);
    float egik = smoothstep(.85, .67, cs);                                                                  // 32°'den sonra ayrıntı yumuşar, 48°'den sonra yalnız ışık ve kaba kütle (gerçek camda da içerisi seçilmez)
    ic = uAlanAc > .5 ? alanRenk(vec2(u - cw * .5, v + .01), clamp(d.xy / d.z, -6., 6.), float(vK - 5) * 42., lod, L, egik) * 3. : vec3(.2, .15, .1);
    float duz = dr < .12 ? .42 : mix(.88, 1.42, fract(dr * 7.3)), ilik = fract(dr * 23.7); vec3 kt = mix(vec3(1.22, .96, .70), vec3(1.08, 1., .88), ilik); ic *= mix(kt * duz * 1.12, vec3(1.), sg);
    float kapali = vK == 9 ? mix(dp < .34 ? 1.02 : dp < .58 ? .10 : .30 + .38 * fract(dp * 13.), 1.02, sg) : (dp < .45 ? 0. : dp < .85 ? .16 + .30 * fract(dp * 13.) : 1.02) * (1. - sg), x = fract(dp * 31.) > .5 ? u / cw : 1. - u / cw, ort = smoothstep(kapali + .008, kapali - .008, x) * step(.01, kapali), kiv = mix(.5 + .5 * sin(u * 52. + 2. * sin(u * 6. + dp * 40.)), .5, smoothstep(.02, .08, fw.x));
    vec3 arka = textureLod(uAlan, vec3(.5, .5, float(vK - 5) * 42. + 24.), 7.).rgb; arka = arka * arka * 3. * vec3(1.2, .98, .76) * duz; ic = mix(ic, vec3(.95, .90, .82) * (.5 + .5 * kiv) * (arka * (1.35 + .5 * v / H) + gun * .35), ort * .84 * (vK == 9 ? 0. : 1.));
    if (vK == 9) ic = mix(ic, mix(vec3(.344, .277, .184) * kt * duz * (.72 + .56 * kiv) * (.85 + .3 * v / H), TUL * (.86 + .28 * kiv), sg), mix(.76, .78, sg) * ort);
  } else if (vK == 0 || vK > 2) {
    float RW = max(cw, 4.0), RH = H + .1, RD = 5.5; vec3 p = vec3((u + (RW - cw) * h11(s * 77.)) / RW, (v + .04) / RH * .945, 0.), q = d / vec3(RW, RH, RD); bool ay = h11(s * 31.) > .5; if (ay) { p.x = 1. - p.x; q.x = -q.x; }
    vec3 t3 = (step(vec3(0.), q) - p) / (abs(q) + 1e-5) * sign(q + 1e-9); t3.z = (1. - p.z) / q.z; float t = min(t3.x, min(t3.y, t3.z)); vec3 e = p + q * t; float k = vK == 4 ? 4. + step(.5, h11(s * 13.7)) : floor(h11(s * 13.7) * (vK == 3 ? 6. : 8.)); if (vK == 3 && k > 3.5) k += 2.; float lod = clamp(log2(fw.y / RW * 1024.) - .3, 0., 8.);
    #define ODA(P) (.5 + (P.xy - .5) * 4.4 / (4.4 + P.z * 5.5))
    vec2 uu = ODA(e);
    if (L < 130.) { vec3 on = p; float adim = 1. / 22.; for (int i = 1; i <= 22; i++) { vec3 z = p + q * t * float(i) * adim; vec2 g = ODA(z); float dr = textureLod(uOda, vec3(g, k), min(lod, 3.)).a; if (z.z > dr + .012) { vec3 a = on, b = z; for (int j = 0; j < 5; j++) { vec3 m = (a + b) * .5; if (m.z > textureLod(uOda, vec3(ODA(m), k), min(lod, 3.)).a + .008) b = m; else a = m; } e = b; uu = ODA(b); break; } on = z; } }
    // yakında oda görüntüsü yumuşakça bulanıp kısılır: kabartma kusurları görünmez, gerçek iç mekân devralır
    float gec = smoothstep(17., 5.5, L) * uOdaGec; vec3 o = odaRenk(clamp(uu, .004, .996), k, max(lod, gec * 3.4));
    if (gec > .01) { vec3 es = p + q * t; vec2 u0 = ODA(es), yc = vec2(.030, .048) * gec; vec3 bu = vec3(0.); for (int i = 0; i < 12; i++) { float a = float(i) * 2.39996, r = sqrt((float(i) + .5) / 12.); bu += odaRenk(clamp(mix(uu, u0, gec) + vec2(cos(a), sin(a)) * r * yc * 1.6, .01, .99), k, 1. + gec * 3.2); } o = mix(o, bu / 12., smoothstep(0., .35, gec)) * (1. - .45 * gec); }
    float g = dot(o, vec3(.3, .5, .2));
    float yan = acik ? 1. : smoothstep(.455, .445, isik), sic = h11(s * 5.1); if (secili) yan = max(yan, uSeciliGuc); vec3 ton = sic < .72 ? vec3(1., .86, .66) : sic < .9 ? vec3(1., .95, .86) : vec3(.86, .95, 1.); float guc = mix(.75, 1.9, h11(s * 9.3)); if (acik) { ton = vec3(1., .93, .82); guc = .95; }
    ic = o * ton * guc * 2.4 * yan + vec3(g) * gun * 1.1 * exp(-e.z * 2.2) * (1. - yan * .7);
    // perde: açık / kenarda / tül / kapalı
    float pt = acik ? 0. : h11(s * 3.3), x = (u + .0) / cw, kapali = pt < .38 ? 0. : pt < .66 ? .22 + .5 * h11(s * 8.) : 1.; float yn = h11(s * 21.) > .5 ? x : 1. - x; float ort = smoothstep(kapali + .01, kapali - .01, yn) * step(.01, kapali);
    float kiv = .5 + .5 * sin(u * 46. + 2.5 * sin(u * 5. + s * 40.)); kiv = mix(kiv, .5, smoothstep(.02, .09, fw.x)); bool tul = pt < .86; vec3 pr = tul ? vec3(.92, .88, .8) : vec3(.62, .55, .46);
    vec3 arka = textureLod(uOda, vec3(clamp(ODA(vec3(p.xy, .5)), .1, .9), k), 6.).rgb; arka *= arka; vec3 perde = pr * (.42 + .58 * kiv) * (arka * ton * guc * yan * (tul ? 2.6 : 1.1) * (.75 + .5 * p.y) + gun * .95);
    ic = mix(ic, tul ? mix(ic, perde, .78) : perde, ort);
  } else if (vK == 1) {                                                                                 // dükkân / lobi: aydınlık, raflı, spotlu
    float RD = 7., RH = H + .1; vec3 p = vec3(u, v, 0.), t3 = vec3(((d.x > 0. ? cw + 2. : -2.) - p.x) / (d.x + 1e-5 * sign(d.x + 1e-9)), ((d.y > 0. ? RH : -.05) - p.y) / (d.y + 1e-5 * sign(d.y + 1e-9)), RD / d.z); float t = min(t3.x, min(t3.y, t3.z)); vec3 e = p + d * t;
    vec3 w = vec3(1., .64, .33) * mix(.75, 1.45, h11(s * 7.)); float dl = exp(-L / 90.); vec3 c;
    if (t == t3.y) c = d.y > 0. ? w * (.55 + 5. * smoothstep(.16, .05, length(fract(e.xz / 1.7) - .5)) * dl + .4 * (1. - dl)) : w * .42 * (.8 + .3 * gur(e.xz * 2.)) * vec3(1., .88, .72);
    else { vec2 z = t == t3.z ? e.xy : e.zy; float raf = smoothstep(.06, .03, abs(fract(z.y / .55) - .1) * .55), ur = h21(floor(vec2(z.x / .28, z.y / .55)) + floor(s * 99.)); c = w * (.62 + .5 * smoothstep(0., RH, z.y)); vec3 urun = mix(vec3(.9, .7, .5), vec3(.35 + .5 * h11(ur * 9.), .35 + .3 * h11(ur * 5.), .3), .65); c *= mix(vec3(1.), urun * mix(.55, 1.05, ur), step(z.y, 2.6) * step(.25, ur) * dl); c += w * raf * .8 * step(z.y, 2.7) * dl; }
    float yan = smoothstep(.62, .55, isik); ic = c * vec3(1.02, .92, .78) * 1.12 * yan + c * gun * .5;
  } else {                                                                                                 // ofis katı
    vec3 p = vec3(u, v, 0.); float RH = H + .2, t = min((d.y > 0. ? RH - p.y : -p.y - .05) / (d.y + 1e-5 * sign(d.y + 1e-9)), 9. / d.z); vec3 e = p + d * t; float yan = smoothstep(.27, .25, fract(vE.y * .6 + h11(floor(vP.y / 3.9) * 3.7 + cell * .13) * .5)); vec3 w = mix(vec3(1., .84, .62), vec3(.9, .95, 1.), step(.55, h11(s * 4.)));
    float pan = d.y > 0. && e.z < 9. ? step(abs(fract(e.x / 1.8) - .5), .33) * step(abs(fract(e.z / 2.4) - .5), .12) : 0.; pan = mix(pan, .16, smoothstep(60., 400., L)); ic = w * vec3(1., .86, .68) * (.12 + 1.5 * pan) * yan * .9 + gun * .05;
  }
  // cam: sakin yansıma
  vec3 Nw = normalize(N + T * ((h11(s * 61.) - .5) * .016 + (u / cw - .5) * .005) + vec3(0, 1, 0) * ((h11(s * 67.) - .5) * .012 + (v / H - .5) * .004));      // her cam tek parça, hafif bombeli: dalga yok
  vec3 Rr = reflect(I, Nw); float F = schlick(cs, vK > 4 ? .06 : .105); if (vK > 4) F = max(F, .62 * smoothstep(.66, .22, cs)); vec3 yns = textureLod(uYans, Rr, 2.4).rgb; yns = mix(vec3(dot(yns, vec3(.3, .5, .2))), yns, .72); yns /= 1. + max(yns.r, max(yns.g, yns.b)) * .8; float ay2 = mix(ac, 1., .55);
  vec3 c = ic * (1. - F) * (vK > 4 ? 1. : .9) + yns * F * 1.7 * ay2 + gun * .03;
  // doğrama
  float ke = min(min(u, cw - u), min(v, H - v)), kal = vK != 1 && vK != 2 ? .055 : .045, m = smoothstep(kal + fw.x, kal - fw.x * .5, ke); if (cw > 2.1) m = max(m, smoothstep(.035 + fw.x, .035 - fw.x * .5, abs(u - cw * .5))); if (vK == 0 && H > 2.4) m = max(m, smoothstep(.03 + fw.y, .03 - fw.y * .5, abs(v - (H - .52))) * step(.5, h11(floor(vP.y / 3.3))) * 0.);
  if (vK > 4) m = smoothstep(.055, .045, min(min(u, cw - u), min(v, H - v)));                                                                                     // bu pencerelerin doğraması gerçek geometri
  vec3 dg = vec3(.022, .019, .017) * (ortam(N) * ac * 3. + sokak(vP, N)) * 2. + yns * .05 * ay2; c = mix(c, dg, m);
  if (secili) { float ce = vK > 4 ? 0. : smoothstep(.10 + fw.x * 1.6, .06, ke) * .5; float gu = vK > 4 ? .06 : .35; c = mix(c * (1. + gu * uSeciliGuc), vec3(3.4, 2.7, 1.9), ce * uSeciliGuc); if (vK < 5) c += vec3(.05, .03, .012) * uSeciliGuc; }
  gl_FragColor = vec4(sinirli(sis(c, vP)), 1.); }`;

const KOR_FS = /* glsl */`${KES} varying vec3 vP, vN; flat in int vM; void main(){ kesKontrol(vP); vec3 I = normalize(vP - cameraPosition), N = normalize(vN); if (dot(N, I) > 0.) N = -N; float cs = max(-dot(I, N), .02), F = schlick(cs, .07), ac = mix(gokAcik(vP, N), 1., .4);
  float a = clamp(F + .07, 0., 1.); vec3 c = textureLod(uYans, reflect(I, N), .4).rgb * F * 1.4 * ac + vec3(.55, .75, .72) * ortam(N) * ac * .10; float T = sisT(vP); gl_FragColor = vec4(mix(ufukRengi(I) * a, c, T), a); }`;

/* şehir: koyu kütle + yordamsal pencere ızgarası */
const SEHIR_VS = `attribute vec4 nrm; attribute vec2 puv; attribute vec3 ek; varying vec3 vP, vN; varying vec2 vU; flat out vec3 vE; flat out int vK; void main(){ vP = position; vN = nrm.xyz / 127.; vU = puv; vE = ek; vK = int(nrm.w + .5); gl_Position = projectionMatrix * viewMatrix * vec4(position, 1.); }`;
const SEHIR_FS = /* glsl */`varying vec3 vP, vN; varying vec2 vU; flat in vec3 vE; flat in int vK;
float kut(float x, float a, float b, float w){ w = max(w, 1e-4); return clamp((min(x + w * .5, b) - max(x - w * .5, a)) / w, 0., 1.); }     // [a,b] kutusunun süzülmüş örtüsü
void main(){ vec3 V = normalize(cameraPosition - vP), N = normalize(vN); if (dot(N, V) < 0.) N = -N; float L = length(cameraPosition - vP), th = vE.y; float t1 = h11(th * 91.7), t2 = h11(th * 37.1), t3 = h11(th * 53.9);
  vec3 alb = mix(mix(vec3(.17, .16, .15), vec3(.24, .22, .19), t1), mix(vec3(.12, .135, .15), vec3(.19, .13, .10), t2), step(.62, t3)); float ac = gokAcik(vP, N); vec3 I = ortam(N) * ac * 3.1 + sokak(vP, N) * 1.1; vec3 c;
  if (vK == 0) {
    vec2 fw = max(fwidth(vU), vec2(1e-4)); bool ofis = vE.z > .5 && vE.z < 1.5, sanayi = vE.z > 1.5; float kat = ofis ? 3.7 : 3.05, aks = ofis ? 1.55 : mix(2.5, 3.5, t1), zem = sanayi ? 0. : 3.9; float y = vU.y - zem, H = vE.x - zem;
    vec2 g = vec2(vU.x / aks, y / kat), id = floor(g), f = fract(g), w = fw / vec2(aks, kat); float sut = h21(vec2(id.x, floor(th * 999.))); bool balkon = !ofis && sut < .34;
    vec4 k = ofis ? vec4(.05, .95, .26, .97) : balkon ? vec4(.06, .94, .30, .92) : vec4(mix(.16, .26, t2), mix(.84, .74, t2), .30, .82); float cam = kut(f.x, k.x, k.y, w.x) * kut(f.y, k.z, k.w, w.y); if (sanayi) cam *= step(.8, h21(id)) * .7;
    float ust = step(y, H - 1.) * step(0., y) * step(1.8, H); cam *= ust;
    float uz = smoothstep(.45, 1.3, max(w.x, w.y)); float r = h21(id + floor(th * 1733.)), kr = h21(vec2(id.y, floor(id.x / 3.)) + floor(th * 511.)); float oran = (ofis ? .11 : .10) * mix(.4, 1.7, t2) * mix(1., 3.4, smoothstep(240., 380., vP.z)); float yan = step(mix(r, kr, ofis ? .7 : .25), oran); yan = mix(yan, oran * .9, uz);
    vec3 isk = mix(vec3(1., .56, .22), vec3(1., .74, .42), h21(id * 1.7 + 3.)); isk = mix(isk, vec3(.62, .82, 1.), step(ofis ? .62 : .88, h21(id * 2.3 + 8.))); isk = mix(isk, vec3(1., .66, .34), uz); float gu = mix(.35, 1.9, h21(id * 3.1 + 5.)); gu = mix(gu, 1., uz); float ic = mix(.6 + .55 * smoothstep(.2, .9, f.y), 1., uz);
    if (!ofis) { float dik = kut(f.x, .485, .515, w.x); ic *= 1. - .75 * dik * (1. - uz); }
    vec3 duv = alb * (1. + (gur(vU * .4 + th * 50.) - .5) * .35); float bant = kut(f.y, ofis ? .0 : -.01, ofis ? .05 : .085, w.y); duv *= 1. + bant * (ofis ? .25 : .55); if (balkon) { duv *= mix(1., .62, kut(f.x, .03, .97, w.x)); duv += alb * .5 * kut(f.y, .085, .3, w.y) * kut(f.x, .03, .97, w.x); }
    float golge = 1. - .5 * kut(f.y, k.w, min(k.w + .06, 1.), w.y) * kut(f.x, k.x, k.y, w.x); c = duv * I * golge;
    vec3 Rr = reflect(-V, N); vec3 y1 = textureLod(uYans, Rr, 1.5).rgb * schlick(max(dot(N, V), 0.), .06) * mix(ac, 1., .3) * 1.3; vec3 camr = y1 + alb * I * .05 + isk * yan * gu * ic * (ofis ? .9 : 1.15);
    c = mix(c, camr, cam);
    if (!sanayi && vU.y < 3.9) {                                                                          // zemin kat dükkânları
      float d = vU.x / 5.2, di = floor(d), dw = fw.x / 5.2, vit = kut(fract(d), .07, .93, dw) * kut(vU.y, .5, 3., fw.y); float a = step(h21(vec2(di, floor(th * 377.))), .30 * smoothstep(.02, .12, dot(lambaAl(vP.xz, 3.), vec3(.4))) + .22 * smoothstep(240., 380., vP.z)); vec3 dr = mix(vec3(1., .72, .42), vec3(.9, .95, 1.), step(.7, h21(vec2(di, 4.)))); c = mix(c * .7, dr * a * 1.5 * (.7 + .3 * vU.y / 3.) + y1, vit); }
  } else if (vK == 1) {                                                                                   // çatı: membran şeritleri, su lekesi, çakıl; kimi çatı kiremit rengi
    float g = gur(vP.xz * .25) * .6 + gur(vP.xz * 1.6) * .4, ya = exp(-L / 420.), aci = floor(t1 * 6.) * .52; vec2 r = mat2(cos(aci), sin(aci), -sin(aci), cos(aci)) * vP.xz; vec2 fw = max(fwidth(r), vec2(1e-3));
    float on = smoothstep(240., 380., vP.z) * step(vP.y, 14.); vec3 a = mix(vec3(.060, .062, .066), vec3(.115, .106, .098), t2); a = mix(a, vec3(.105, .060, .044), step(mix(.80, .42, on), t3) * .8); a *= 1. - .30 * on * smoothstep(.40, .46, abs(fract(r.y / .42) - .5)) * exp(-L / 200.); a *= 1. * (.55 + .8 * g);
    float se = abs(fract(r.x / 1.1) - .5) * 1.1, dz = smoothstep(.55 - .05 - fw.x, .55, se) * min(1., .10 / fw.x), le = smoothstep(.55, .75, gur(vP.xz * .13 + 40.)); a *= (1. - .35 * dz * ya) * (1. - .38 * le) * (1. + (gur(vP.xz * 5.) - .5) * .35 * ya) * (.86 + .28 * h21(vec2(floor(r.x / 1.1), floor(r.y / 7.))));
    c = a * (ortam(vec3(0, 1, 0)) * mix(ac, 1., .25) * 3. + sokak(vP, N) * .5) + textureLod(uYans, reflect(-V, N), 4.).rgb * schlick(max(dot(N, V), 0.), .03) * le * .6; }
  else if (vK == 3) { float yk = step(.45, t1); vec3 w = mix(vec3(1., .62, .30), vec3(.85, .92, 1.), step(.75, t2)); c = N.y > .5 ? w * (.10 + .75 * t3) * yk + ufukRengi(reflect(-V, N)) * .12 : vec3(.05) * I; }
  else { vec3 a = mix(vec3(.13, .135, .14), vec3(.2, .19, .18), t1); c = a * I * (.8 + .3 * step(.5, fract(vP.y * 3.))); }
  gl_FragColor = vec4(sinirli(sis(c, vP)), 1.); }`;

/* zemin, yol ve araç izleri */
const ZEMIN_FS = /* glsl */`varying vec3 vP; void main(){ float L = length(cameraPosition - vP); float n = gur(vP.xz * .02) * .5 + gur(vP.xz * .11) * .3 + gur(vP.xz * .9) * .2; vec3 a = mix(vec3(.026, .031, .023), vec3(.075, .073, .068), smoothstep(.42, .62, n));
  // boş arsalar: parsel parsel toprak / ot / beton / otopark çizgisi, bordür ve tekerlek izi (yakında ayrıntı, uzakta ortalama ton)
  { vec2 r = mat2(.82, .57, -.57, .82) * vP.xz + (vec2(gur(vP.xz * .012), gur(vP.xz * .012 + 7.)) - .5) * 14., S = vec2(46., 31.), id = floor(r / S), f = fract(r / S) * S; float fz = max(fwidth(r.x), fwidth(r.y)), h = h21(id + 3.), ya = smoothstep(16., 5., fz), yk = smoothstep(2.4, .3, fz), kb = min(min(f.x, S.x - f.x), min(f.y, S.y - f.y));
    float cali = smoothstep(.56, .70, gur(vP.xz * .17 + id)) * smoothstep(7., 2., fz), ot = mix(.5, gur(vP.xz * 3.1) * .5 + gur(vP.xz * 9.) * .5, yk), iz = smoothstep(.09, .0, abs(gur(vP.xz * vec2(.05, .16) + id) - .5)); vec3 p = h < .36 ? vec3(.030, .038, .021) * (.55 + .9 * ot) : h < .60 ? mix(vec3(.082, .066, .050), vec3(.040, .042, .026), smoothstep(.4, .65, n)) * (.7 + .5 * ot) : h < .82 ? vec3(.070, .070, .069) * (.8 + .35 * gur(vP.xz * .7)) : vec3(.046, .047, .050);
    if (h >= .36 && h < .60) p *= 1. - .35 * iz * yk; p *= .72 + .75 * h21(id + 11.); p = mix(p, vec3(.016, .022, .013), cali * step(h, .60)); { float pt = abs(gur(vP.xz * .013 + 31.) - .5) / .013 * 1.1; p = mix(p, vec3(.125, .102, .078), smoothstep(2.6 + fz, 1.1, pt) * min(1., 3. / fz) * .8 * step(h, .60)); }      // çalı kümeleri, patika
    if (h >= .82) { float c0 = abs(fract(f.x / 2.5) - .5) * 2.5, sr = step(4., f.y) * step(f.y, 9.) + step(20., f.y) * step(f.y, 25.); p += vec3(.10) * smoothstep(1.25 - .07 - fz, 1.25 - .02, c0) * sr * min(1., .12 / fz); }
    p = mix(p, vec3(.085, .083, .078), smoothstep(.45 + fz, .30, kb) * min(1., .5 / fz) * step(.36, h)); a = mix(a, p, .9 * ya + .3 * (1. - ya)); }
  float ac = gokAcik(vP, vec3(0, 1, 0));
  vec3 c = a * (ortam(vec3(0, 1, 0)) * ac * 3. + lambaAl(vP.xz, 0.) * 1.25); float K = max(abs(vP.x), abs(vP.z)); c += vec3(1., .5, .2) * .012 * smoothstep(1200., 1400., K) * step(.72, gur(vP.xz * .03)); gl_FragColor = vec4(sis(c, vP), 1.); }`;
const YOL_VS = `attribute vec2 puv; attribute vec3 ek; attribute vec2 tan2; varying vec3 vP; varying vec2 vU, vT; varying vec3 vE; void main(){ vP = position; vU = puv; vE = ek; vT = tan2; gl_Position = projectionMatrix * viewMatrix * vec4(position, 1.); }`;
const YOL_FS = /* glsl */`varying vec3 vP; varying vec2 vU, vT; varying vec3 vE;
float cizgi(float x, float g, float w){ float W = max(g, w * .8); return smoothstep(W, W * .15, abs(x)) * g / W; }
void main(){ vec3 V = normalize(cameraPosition - vP); float L = length(cameraPosition - vP), gen = vE.x, sf = floor(vE.y + .5); vec2 T = normalize(vT); float m = vU.x * gen * .5, d = vU.y, fx = max(fwidth(m), 1e-3);
  float n = gur(vP.xz * .6) * .5 + gur(vP.xz * 3.) * .3 + gur(vP.xz * 11.) * .2, sl = gur(vP.xz * .045); vec3 a = vec3(.050, .051, .054) * (.7 + .6 * n); float ac = gokAcik(vP, vec3(0, 1, 0));
  float nl = max(1., floor(gen / 3.4)), lw = gen / nl, lx = (m + gen * .5) / lw, li = clamp(floor(lx), 0., nl - 1.), o = (fract(lx) - .5) * lw;
  if (sf > .5) { float ke = cizgi(abs(m) - gen * .5 + .35, .09, fx); float ks = nl > 1.5 ? smoothstep(.5, .45, abs(fract(d / 9.) - .5) * 2.) * cizgi(min(o + lw * .5, lw * .5 - o), .08, fx) * step(.5, sf - .5) : 0.; a += (ke * .7 + ks) * vec3(.34, .33, .30) * exp(-L / 500.); }
  float cv = max(V.y, .02), isl = smoothstep(.35, .7, sl); vec3 lam = lambaAl(vP.xz, 0.); vec3 c = a * (ortam(vec3(0, 1, 0)) * ac * 3. + lam * 1.75);
  float F = schlick(cv, .035) * (.35 + .65 * isl); vec3 Rr = reflect(-V, normalize(vec3((n - .5) * .05, 1., (sl - .5) * .05))); c += textureLod(uYans, Rr, 3.).rgb * F * ac; c += lambaAl(vP.xz - normalize(V.xz) * 7., 2.) * F * 1.1;   // ıslak yolda uzayan parıltı
  // araç ışık izleri: şerit başına iki far çizgisi, akan kuyruklar
  float yg = sf > 2.5 ? 1. : sf > 1.5 ? .62 : sf > .5 ? .3 : .07, yn = vE.z > .5 ? 1. : (m > 0. ? 1. : -1.); float uzk = dot(vec3(T.x, 0, T.y) * yn, -V); vec3 rk = uzk > 0. ? vec3(1., .10, .035) : vec3(1., .72, .42); float ls = li + floor(vE.x * 7.) ;
  float iz = 0., bas = 0.; for (int i = 0; i < 3; i++) { float S = 74. + 41. * float(i), hz = 15. + 5. * h11(ls + float(i) * 7.), ph = fract((d * yn - uZaman * hz) / S + h11(ls * 3.1 + float(i) * 1.7)); float var = step(h21(vec2(floor((d * yn - uZaman * hz) / S + h11(ls * 3.1 + float(i) * 1.7)), ls + float(i) * 13.)), yg * .72); iz += var * pow(ph, 2.2) * step(ph, .985); bas += var * smoothstep(.94, .98, ph) * step(ph, .992); }
  float gx = max(.13, 0.); float cz = cizgi(abs(o) - .62, gx, fx); float ey = clamp(gen * .5 - abs(m), 0., 1.); c += rk * (iz * (uzk > 0. ? 2.0 : 1.0) + bas * 5.) * cz * ey * (.55 + .45 * abs(uzk)) * step(.05, yg);
  c += rk * bas * .22 * smoothstep(1.8, 0., abs(o)) * ey;
  gl_FragColor = vec4(sinirli(sis(c, vP)), 1.); }`;

/* ağaç ve çalılar: yaprak kümesi kartları */
const AGAC_VS = `attribute vec3 yon; attribute vec3 kart; attribute vec4 yer; attribute vec3 ek2; varying vec3 vP, vN; varying vec2 vU; varying vec4 vS; uniform float uZaman;
void main(){ float a = ek2.x * 6.283, c = cos(a), s = sin(a); mat2 r = mat2(c, s, -s, c); vec3 p = position; p.xz = r * p.xz; vec3 q = vec3(p.x * ek2.y, p.y, p.z * ek2.y) * yer.w; q.xz += .03 * yer.w * p.y * p.y * sin(uZaman * .9 + yer.x * .3 + p.y * 3.) * .35; vP = yer.xyz + q; vN = yon; vN.xz = r * vN.xz; vU = kart.xy; vS = vec4(kart.z, p.y, ek2.x, ek2.z); gl_Position = projectionMatrix * viewMatrix * vec4(vP, 1.); }`;
const AGAC_FS = /* glsl */`uniform sampler2D uYaprak; varying vec3 vP, vN; varying vec2 vU; varying vec4 vS;
void main(){ float govde = step(vS.x, -.5), al = 1., ton = .75; if (govde < .5) { vec4 yp = texture2D(uYaprak, vU); al = yp.a; ton = yp.r / max(yp.a, .05); vec2 dx = dFdx(vU * 512.), dy = dFdy(vU * 512.); float ld = max(0., .5 * log2(max(dot(dx, dx), dot(dy, dy)))); al = al * (1. + min(ld, 6.) * .20); al = (al - .5) / max(fwidth(al), .001) + .5; if (al < .3) discard; }
  vec3 N = normalize(vN), V = normalize(cameraPosition - vP); float t = h11(vS.z * 71.), ic = govde > .5 ? .7 : clamp(vS.x, 0., 1.); vec3 a = govde > .5 ? vec3(.05, .038, .03) : mix(mix(vec3(.020, .027, .016), vec3(.034, .036, .019), t), vec3(.050, .021, .014), vS.w > .5 && vS.w < 1.5 ? 1. : 0.); if (vS.w > 1.5) a = mix(a, vec3(.045, .046, .022), .5); a *= (.45 + .75 * ton) * (.62 + .76 * gur3(vP * 1.1 + vS.z * 40.));
  if (govde < .5) N = normalize(N + (vec3(gur3(vP * 2.7), gur3(vP * 2.7 + 13.), gur3(vP * 2.7 + 29.)) - .5) * 1.1);
  float ac = gokAcik(vP, vec3(0, 1, 0)), ken = pow(1. - abs(dot(N, V)), 2.), ters = pow(max(dot(-V, N) * .5 + .5, 0.), 3.); vec3 I = ortam(N) * mix(ac, 1., .25) * 3.1 * (.16 + .84 * ic) + sokak(vP, vec3(0.)) * (.35 + .5 * ic);
  I += lambaAl(vP.xz, 1.) * (ken * .75 + ters * .45) * (.3 + .7 * ic) * exp(-max(vP.y - 6., 0.) / 4.5);                     // lambaya yakın yapraklarda sıcak kenar ışığı
  gl_FragColor = vec4(sis(a * I, vP), clamp(al, 0., 1.)); }`;

function yaprakDoku() {
  // birkaç sürgün ucu: dallar boyunca dizili tek tek yapraklar, aralarında boşluk (kart kenarı düz görünmez)
  const N = 512, c = document.createElement('canvas'); c.width = c.height = N; const x = c.getContext('2d'); let t = 7; const r = () => (t = (t * 16807) % 2147483647) / 2147483647, yer = [];
  for (let s = 0; s < 22; s++) { let a = s / 22 * 6.283 * 3 + r() * .7, px = 256 + (r() - .5) * 150, py = 256 + (r() - .5) * 150; const n = 9 + Math.floor(r() * 11); for (let i = 0; i < n; i++) { a += (r() - .5) * .6; px += Math.cos(a) * 11; py += Math.sin(a) * 11; if (Math.hypot(px - 256, py - 256) > 226) break; for (const y of [-1, 1, r() > .5 ? .3 : -.4]) yer.push([px + Math.cos(a + y * 1.2) * 9, py + Math.sin(a + y * 1.2) * 9, a + y * (.6 + r() * .5), 8 + r() * 6]); } }
  for (const [px, py, a, u] of yer) { const v = Math.round(110 + r() * 145); x.fillStyle = `rgb(${v},${v},${v})`; x.save(); x.translate(px, py); x.rotate(a); x.beginPath(); x.moveTo(-u, 0); x.quadraticCurveTo(0, -u * .55, u, 0); x.quadraticCurveTo(0, u * .55, -u, 0); x.fill(); x.restore(); }
  const d = new THREE.CanvasTexture(c); d.generateMipmaps = true; d.minFilter = THREE.LinearMipmapLinearFilter; d.anisotropy = 4; return d;
}
function agacGeo(tur, tohum, sik = 1) {                         // sik < 1: uzaktaki ağaçlar için seyrek kart, büyük yaprak kümesi
  let t = tohum; const r = () => (t = (t * 16807) % 2147483647) / 2147483647, P = [], Y = [], K = [], I = [];
  const kart = (c, n, b, ic) => { let u = new V3(r() - .5, r() - .5, r() - .5).normalize(); const w = new V3().crossVectors(u, n.clone().add(new V3(r() - .5, r() - .5, r() - .5).multiplyScalar(1.1))).normalize(); u = new V3().crossVectors(w, n).normalize().lerp(u, .3).normalize(); const k = P.length / 3; for (const [a, d] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) { P.push(c.x + (u.x * a + w.x * d) * b, c.y + (u.y * a + w.y * d) * b, c.z + (u.z * a + w.z * d) * b); Y.push(n.x, n.y, n.z); K.push(a * .5 + .5, d * .5 + .5, ic); } I.push(k, k + 1, k + 2, k, k + 2, k + 3); };
  const dal = (a, b, r0, r1) => { const d = b.clone().sub(a).normalize(), u = Math.abs(d.y) > .9 ? new V3(1, 0, 0) : new V3(0, 1, 0), s = new V3().crossVectors(d, u).normalize(), q = new V3().crossVectors(d, s), k = P.length / 3; for (let i = 0; i < 6; i++) { const A = i / 6 * 6.283, n = s.clone().multiplyScalar(Math.cos(A)).addScaledVector(q, Math.sin(A)); for (const [p, R] of [[a, r0], [b, r1]]) { P.push(p.x + n.x * R, p.y + n.y * R, p.z + n.z * R); Y.push(n.x, n.y, n.z); K.push(0, 0, -1); } const j = (i + 1) % 6; I.push(k + 2 * i, k + 2 * i + 1, k + 2 * j + 1, k + 2 * i, k + 2 * j + 1, k + 2 * j); } };
  const lob = (c, R, sy, n, b, m) => { for (let i = 0; i < n; i++) { const z = r() * 2 - 1, a = r() * 6.283, q = Math.sqrt(1 - z * z), dr = new V3(q * Math.cos(a), z, q * Math.sin(a)), kk = .55 + .45 * Math.sqrt(r()), p = new V3(c.x + dr.x * R * kk, c.y + dr.y * R * sy * kk, c.z + dr.z * R * kk); const n2 = dr.clone().multiplyScalar(.6).add(p.clone().sub(m).normalize()).normalize(); kart(p, n2, b * (.75 + .5 * r()), sinirla((kk - .5) * 1.5 + .25 + .35 * dr.y, .05, 1)); } };
  const buy = 1 / Math.sqrt(sik), say = n => Math.max(3, Math.round(n * sik)), O = (x, y, z) => new V3(x, y, z);
  // dal ucu kümesi: yassı, düzensiz; kartlar gövdeden dışa bakar
  const uc = (c, R, sy, n, b, m) => { n = say(n * 1.4); b *= .92; for (let i = 0; i < n; i++) { const g = () => (r() + r() + r() - 1.5) * .95, p = O(c.x + g() * R, c.y + g() * R * sy, c.z + g() * R), d = p.clone().sub(m), ds = d.length(); kart(p, d.normalize().add(O(0, .25, 0)).normalize(), b * buy * (.7 + .6 * r()), sinirla(.12 + (ds / .42) * .75 + (p.y - c.y) / R * .22, .08, 1)); } };
  // gövdeden çıkan ana dal → ikincil dallar → uç kümeleri
  const kol = (kok, a, uz, yuk, n2, R, sy, n, b, m, r0) => { const orta = O(kok.x + Math.cos(a) * uz * .5, kok.y + yuk * (.42 + r() * .2), kok.z + Math.sin(a) * uz * .5), son = O(kok.x + Math.cos(a + (r() - .5) * .5) * uz, kok.y + yuk, kok.z + Math.sin(a + (r() - .5) * .5) * uz); dal(kok, orta, r0, r0 * .62); dal(orta, son, r0 * .62, r0 * .22); uc(son, R, sy, n, b, m);
    for (let j = 0; j < n2; j++) { const t = .35 + .6 * r(), o = orta.clone().lerp(son, t), e = o.clone().add(O((r() - .5) * uz * .95, (.1 + r() * .5) * Math.abs(yuk) * .55, (r() - .5) * uz * .95)); dal(o, e, r0 * .34, r0 * .1); uc(e, R * (.65 + .6 * r()), sy, Math.round(n * (.6 + .6 * r())), b, m); } };
  if (tur === 'cinar') {                                         // geniş, parçalı taç
    const eg = O((r() - .5) * .07, .30, (r() - .5) * .07), m = O(0, .42, 0), t1 = O(eg.x * 1.8, .60, eg.z * 1.8), n = 6; dal(O(0, 0, 0), eg, .024, .018); dal(eg, t1, .017, .009);
    for (let i = 0; i < n; i++) kol(eg.clone().lerp(t1, i / n * .8), i * 2.4 + r() * .8, .17 + r() * .17, .12 + r() * .24, 3, .085, .7, 17, .040, m, .010); for (let i = 0; i < 3; i++) kol(t1, i * 2.1 + r(), .06 + r() * .09, .2 + r() * .13, 2, .075, .85, 15, .038, m, .007); }
  else if (tur === 'oval') {                                      // ıhlamur benzeri dik taç
    const t = O((r() - .5) * .05, .86, (r() - .5) * .05), m = O(0, .48, 0), n = 13; dal(O(0, 0, 0), t, .020, .004);
    for (let i = 0; i < n; i++) { const y = .26 + .62 * i / n, gen = .25 * Math.sin(Math.PI * Math.pow((y - .12) / .92, .8)) * (.65 + .6 * r()); kol(O(t.x * y, y, t.z * y), i * 2.4 + r() * .7, gen, .05 + r() * .09, 1, .070, .9, 15, .038, m, .006); } uc(O(t.x, .92, t.z), .05, 1.2, 12, .034, m); }
  else if (tur === 'cam') {                                       // fıstık çamı: çıplak gövde, şemsiye taç
    const e = O((r() - .5) * .12, .64, (r() - .5) * .12), m = O(e.x, .5, e.z); dal(O(0, 0, 0), O(e.x * .3, .34, e.z * .3), .020, .016); dal(O(e.x * .3, .34, e.z * .3), e, .016, .012);
    for (let i = 0; i < 9; i++) kol(e, i * 2.4 + r() * .6, .12 + r() * .24, .13 + r() * .09, 2, .090, .38, 20, .036, m, .008); uc(O(e.x, .9, e.z), .14, .35, 34, .038, m); }
  else if (tur === 'sus') {                                       // çok gövdeli küçük süs ağacı
    const m = O(0, .40, 0); for (let i = 0; i < 4; i++) { const a = i * 1.6 + r() * .8, e = O(Math.cos(a) * .10, .34 + r() * .1, Math.sin(a) * .10); dal(O(Math.cos(a) * .02, 0, Math.sin(a) * .02), e, .014, .008); kol(e, a, .16 + r() * .14, .22 + r() * .26, 3, .095, .75, 15, .046, m, .007); } }
  else if (tur === 'selvi') { dal(O(0, 0, 0), O(0, .5, 0), .018, .008); const k0 = r() * 9, n = say(620); for (let i = 0; i < n; i++) { const y = .05 + .95 * Math.pow(r(), .9), a = r() * 6.283, dal_ = .78 + .30 * Math.sin(a * 3 + y * 17 + k0) + .16 * Math.sin(a * 5 - y * 31), R = .135 * Math.pow(1 - y, .62) * Math.min(1, .5 + y * 4) * dal_ * (.72 + .33 * r()); kart(O(Math.cos(a) * R, y, Math.sin(a) * R), O(Math.cos(a), .5, Math.sin(a)).normalize(), .030 * buy * (1.25 - y * .7), sinirla(.2 + .55 * dal_ * r() + .3 * y, .1, 1)); } }
  else { const m = O(0, -.2, 0); for (let i = 0; i < 7; i++) lob(O((r() - .5) * 1.25, .05 + r() * .45, (r() - .5) * 1.25), .36 + r() * .2, .8, say(13), .20 * buy, m); }
  const g = new THREE.InstancedBufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.setAttribute('yon', new THREE.Float32BufferAttribute(Y, 3)); g.setAttribute('kart', new THREE.Float32BufferAttribute(K, 3)); g.setIndex(I); return g;
}
function agaclar() {
  const m = smat(AGAC_VS, AGAC_FS, { side: THREE.DoubleSide, alphaToCoverage: true }, { uYaprak: { value: yaprakDoku() } }), kume = {}; const ekle = (k, l) => (kume[k] || (kume[k] = [])).push(l);
  J.agaclar.forEach((a, i) => {
    const h = Math.abs(Math.sin(i * 12.9898) * 43758.5453) % 1, h2 = Math.abs(Math.sin(i * 39.425) * 24634.6345) % 1, uzak = Math.hypot(a[0], a[2]) > 380 ? ':u' : '', cati = a[1] > 8;
    const t = a[5] === 1 ? 'selvi' : a[5] === 2 || a[3] < 5.2 ? 'sus' : h2 < .42 ? 'cinar' : h2 < .76 ? 'oval' : h2 < .88 && !cati ? 'cam' : 'sus', by = { selvi: 1.12, sus: .92, cinar: 1.18, oval: 1.25, cam: 1.38 }[t] * (.84 + .36 * h), en = { selvi: 1.05, sus: 1.15, cinar: 1.2, oval: 1.05, cam: 1.0 }[t];
    ekle(t + ':' + (11 + Math.floor(h * 97) % (t === 'cinar' || t === 'oval' ? 3 : 2)) + uzak, [a[0], a[1], a[2], a[3] * by, h, a[4] / a[3] * en, a[5] === 2 ? 1 : 0]); });
  (J.uzakAgac || []).forEach((a, i) => { const h = Math.abs(Math.sin(i * 12.9898) * 43758.5453) % 1; ekle((h < .5 ? 'cinar:11' : h < .85 ? 'oval:12' : 'cam:11') + ':uu', [a[0], a[1], a[2], a[3] * 1.15, h, a[4] / a[3] * 1.1, 0]); });
  J.calilar.forEach((a, i) => ekle('cali:' + (3 + i % 2), [a[0], a[1], a[2], a[3] * 1.15, Math.abs(Math.sin(i * 78.233) * 43758.5453) % 1, 1, a[5] ? 2 : 0]));
  for (const k in kume) { const [t, s, u] = k.split(':'), g = agacGeo(t, +s * 977, u === 'uu' ? .16 : u ? .4 : 1), l = kume[k], y = new Float32Array(l.length * 4), e = new Float32Array(l.length * 3); l.forEach((a, i) => { y.set(a.slice(0, 4), i * 4); e.set(a.slice(4), i * 3); }); g.setAttribute('yer', new THREE.InstancedBufferAttribute(y, 4)); g.setAttribute('ek2', new THREE.InstancedBufferAttribute(e, 3)); g.instanceCount = l.length; const me = new THREE.Mesh(g, m); me.frustumCulled = false; me.name = 'BITKI_' + k; disGrup.add(me); }
}

/* park etmiş arabalar: yuvarlatılmış kabuk (kesitlerden) */
function arabalar() {
  const X = [-2.2, -2.12, -1.7, -1.25, -.55, .25, .9, 1.45, 1.95, 2.2, 2.26], ALT = [.42, .28, .22, .2, .2, .2, .2, .2, .22, .3, .42], UST = [.78, .92, 1.0, 1.32, 1.44, 1.42, 1.08, .92, .84, .72, .55], EN = [.72, .82, .88, .9, .91, .91, .9, .89, .86, .78, .66], P = [], C = [], I = [], NK = 12;
  X.forEach((x, i) => { for (let k = 0; k < NK; k++) { const a = k / NK * 6.283, c = Math.cos(a), s = Math.sin(a), e = (v, p) => Math.sign(v) * Math.pow(Math.abs(v), p), y = (ALT[i] + UST[i]) / 2 + e(s, .55) * (UST[i] - ALT[i]) / 2, kab = y > .98 ? 1 - (y - .98) * .55 : 1; P.push(x, y, e(c, .5) * EN[i] * kab); C.push(y > 1.0 && y < 1.4 ? 1 : 0); } });
  for (let i = 0; i < X.length - 1; i++) for (let k = 0; k < NK; k++) { const a = i * NK + k, b = i * NK + (k + 1) % NK; I.push(a, a + NK, b, b, a + NK, b + NK); } for (const s of [0, (X.length - 1) * NK]) for (let k = 1; k < NK - 1; k++) I.push(s, s + k, s + k + 1);
  const g = new THREE.InstancedBufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.setAttribute('cm', new THREE.Float32BufferAttribute(C, 1)); g.setIndex(I); g.computeVertexNormals();
  const l = J.arabalar, y = new Float32Array(l.length * 4), e = new Float32Array(l.length * 3), RK = { araba_beyaz: '#5a5c5e', araba: '#303236', araba_koyu: '#0c0d0f', araba_kirmizi: '#330b0a', araba_mavi: '#0e1828', araba_sari: '#3c3526' }; l.forEach((a, i) => { y.set(a.slice(0, 4), i * 4); e.set(dogr(RK[a[4]] || '#55585c'), i * 3); }); g.setAttribute('yer', new THREE.InstancedBufferAttribute(y, 4)); g.setAttribute('rk', new THREE.InstancedBufferAttribute(e, 3)); g.instanceCount = l.length;
  const me = new THREE.Mesh(g, smat(`attribute vec4 yer; attribute vec3 rk; attribute float cm; varying vec3 vP, vN, vR; varying float vC; varying vec3 vL; void main(){ float c = cos(yer.w), s = sin(yer.w); vec3 p = position; vL = p; vP = yer.xyz + vec3(p.x * c + p.z * s, p.y, -p.x * s + p.z * c); vN = vec3(normal.x * c + normal.z * s, normal.y, -normal.x * s + normal.z * c); vR = rk; vC = cm; gl_Position = projectionMatrix * viewMatrix * vec4(vP, 1.); }`,
    `varying vec3 vP, vN, vR, vL; varying float vC; void main(){ vec3 V = normalize(cameraPosition - vP), N = normalize(vN); if (dot(N, V) < 0.) N = -N; float cam = smoothstep(.35, .65, vC), ac = gokAcik(vP, N); vec3 a = mix(vR, vec3(.006), cam); float tk = smoothstep(.36, .31, length(vec2(abs(vL.x) - 1.38, vL.y - .33))) * step(.7, abs(vL.z)); a = mix(a, vec3(.01), tk); vec3 I = ortam(N) * ac * 3. + sokak(vP, N) * 1.3; float F = schlick(max(dot(N, V), 0.), .05) * (1. - tk) * smoothstep(-.3, .15, N.y); vec3 c = a * I + textureLod(uYans, reflect(-V, N), 1.).rgb * F * 2.1 + lambaAl(vP.xz + N.xz * 5., 2.) * (F * .5 + .012) * (1. - tk); gl_FragColor = vec4(sis(c, vP), 1.); }`, { side: THREE.DoubleSide })); me.frustumCulled = false; me.name = 'ARABALAR'; disGrup.add(me);
}

/* lamba ışımaları + çatı işaret ışıkları */
const LAMBA_RENK = [[1, .40, .11, .8], [1, .34, .07, 1.25], [1, .58, .27, .6], [1, .05, .025, 1.0], [1, .55, .24, .13], [1, .50, .20, .185], [.80, .88, 1, .13], [1, .78, .50, .19]];
let parkLambalari = [];
function parkLambaBul(g) {                                                    // çatı parkı: patika kenarları boyunca alçak aydınlatma (8,5 m aralıkla)
  const m = J.malzemeler.findIndex(a => a.ad === 'patika'), p = g.attributes.position.array, n = g.attributes.nrm.array, ix = g.index.array, h = new Map(), ad = i => Math.round(p[i * 3] * 20) + ',' + Math.round(p[i * 3 + 2] * 20);
  for (let i = 0; i < ix.length; i += 3) if (n[ix[i] * 4 + 3] === m && n[ix[i] * 4 + 1] > 90) for (const [u, v] of [[0, 1], [1, 2], [2, 0]]) { const a = ix[i + u], c = ix[i + v], x = ad(a), y = ad(c), z = x < y ? x + '|' + y : y + '|' + x, o = h.get(z); if (o) o[2]++; else h.set(z, [a, c, 1]); }
  const l = []; for (const [a, c, s] of h.values()) { if (s > 1) continue; const L = Math.hypot(p[a * 3] - p[c * 3], p[a * 3 + 2] - p[c * 3 + 2]); for (let t = .5; t < L; t += 1) { const x = lerp(p[a * 3], p[c * 3], t / L), z = lerp(p[a * 3 + 2], p[c * 3 + 2], t / L); if (l.every(q => (q[0] - x) ** 2 + (q[2] - z) ** 2 > 72)) l.push([x, p[a * 3 + 1] + .75, z, 4]); } } parkLambalari = l.concat(J.cati_isik || []);
}
function lambalar() {
  const l = J.lambalar.concat(parkLambalari, J.noktalar); for (const a of tepeler) l.push([...a, 3]); 
  const p = new Float32Array(l.length * 3), r = new Float32Array(l.length * 4); l.forEach((a, i) => { p.set(a.slice(0, 3), i * 3); r.set(LAMBA_RENK[a[3]], i * 4); }); const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(p, 3)); g.setAttribute('rk', new THREE.BufferAttribute(r, 4));
  const me = new THREE.Points(g, smat(`attribute vec4 rk; varying vec4 vR; varying vec3 vP; varying float vO; uniform float uPix, uZaman; void main(){ vP = position; vec4 m = viewMatrix * vec4(position, 1.); gl_Position = projectionMatrix * m; float L = length(m.xyz), px = (rk.a < .2 ? 2.2 : 6.) / (L * uPix); vO = clamp(px / 3.5, .12, 1.); gl_PointSize = clamp(px, 3.5, 220.); vR = rk; if (rk.g < .1) vR.a *= .25 + .75 * smoothstep(-.2, .6, sin(uZaman * 2.1 + position.x)); gl_Position.z -= .0004 * gl_Position.w; }`,
    `varying vec4 vR; varying vec3 vP; varying float vO; void main(){ float r = length(gl_PointCoord - .5) * 2.; if (r > 1.) discard; float c = exp(-r * r * 60.) * 9. + exp(-r * r * 9.) * .55 + pow(1. - r, 3.) * .16; float T = sisT(vP); gl_FragColor = vec4(mix(vR.rgb, vec3(1., .74, .42), exp(-r * r * 60.) * step(.2, vR.g)) * vR.a * c * vO * vO * T * 1.15, 1.); }`,
    { transparent: true, depthWrite: false, blending: THREE.AdditiveBlending })); me.frustumCulled = false; me.renderOrder = 5; me.name = 'LAMBALAR'; disGrup.add(me);
}

/* çatı yazılarının sırtı: arkadan bakınca ters yazı yerine koyu, kaburgalı pano; önden görünmez (tek yüz) */
function tabelaSirti() {
  const m = smat('varying vec3 vP; void main(){ vP = position; gl_Position = projectionMatrix * viewMatrix * vec4(position, 1.); }', `varying vec3 vP; void main(){ vec3 N = vec3(0., 0., -1.); float f = abs(fract(vP.x / 1.1) - .5), k = smoothstep(.44, .47, f); vec3 c = vec3(.055, .052, .050) * (1. + .5 * k) * (ortam(N) * gokAcik(vP, N) * 3. + sokak(vP, N)); gl_FragColor = vec4(sis(c, vP), 1.); }`);
  for (const [x0, y0, x1, y1, z] of [[54.07, 12.54, 86.03, 16.95, 128.86], [-93.73, 12.59, -73.07, 16.95, 128.86]]) { const g = new THREE.PlaneGeometry(x1 - x0 + .8, y1 - y0 + .5).rotateY(Math.PI).translate((x0 + x1) / 2, (y0 + y1) / 2 + .1, z), me = new THREE.Mesh(g, m); me.name = 'TABELA_SIRT'; disGrup.add(me); }
}

function direkler() {
  const l = J.lambalar.filter(a => a[3] < 2 && Math.hypot(a[0], a[2]) < 900).concat(parkLambalari), P = [], I = [], cu = (x0, y0, z0, x1, y1, z1) => { const k = P.length / 3; for (let i = 0; i < 8; i++) P.push(i & 1 ? x1 : x0, i & 2 ? y1 : y0, i & 4 ? z1 : z0); for (const q of [[0, 1, 3, 2], [4, 6, 7, 5], [0, 4, 5, 1], [2, 3, 7, 6], [0, 2, 6, 4], [1, 5, 7, 3]]) I.push(k + q[0], k + q[1], k + q[2], k + q[0], k + q[2], k + q[3]); };
  cu(-.07, 0, -.07, .07, 1, .07); cu(-.55, .995, -.12, .35, 1.012, .12); const g = new THREE.InstancedBufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.setIndex(I); const y = new Float32Array(l.length * 4); l.forEach((a, i) => y.set([a[0], a[1], a[2], a[3] === 4 ? .87 : a[3] ? 9 : 6], i * 4)); g.setAttribute('yer', new THREE.InstancedBufferAttribute(y, 4)); g.instanceCount = l.length;
  const m = new THREE.Mesh(g, smat('attribute vec4 yer; varying vec3 vP; void main(){ float a = yer.x * 1.7; vec3 p = position; p.xz = mat2(cos(a), sin(a), -sin(a), cos(a)) * p.xz * (yer.w < 2. ? .3 : 1.); vP = vec3(yer.x + p.x, yer.y + .12 - (1. - p.y) * yer.w, yer.z + p.z); gl_Position = projectionMatrix * viewMatrix * vec4(vP, 1.); }', 'varying vec3 vP; void main(){ vec3 c = vec3(.03) * (ortam(vec3(0, 1, 0)) * 2. + lambaAl(vP.xz, 1.) * exp(-vP.y / 6.)); gl_FragColor = vec4(sis(c, vP), 1.); }', { side: THREE.DoubleSide })); m.frustumCulled = false; m.name = 'DIREKLER'; disGrup.add(m);
}

/* üstten iki harita: sokak ışığı birikimi ve yükseklik (gök görünürlüğü) */
function haritalar(yukGeo) {
  const kam = new THREE.OrthographicCamera(-LM, LM, LM, -LM, 1, 1200); kam.position.set(0, 600, 0); kam.up.set(0, 0, -1); kam.lookAt(0, 0, 0); kam.updateMatrixWorld();
  const rt = () => new THREE.WebGLRenderTarget(2048, 2048, { type: THREE.HalfFloatType, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter, magFilter: THREE.LinearFilter });
  const a = rt(), b = rt(), s1 = new THREE.Scene(), s2 = new THREE.Scene(), l = [];
  for (const q of J.lambalar) { const t = q[3]; l.push([q[0], q[2], t === 1 ? 29 : t === 2 ? 21 : 26, LAMBA_RENK[t], t === 1 ? 3.4 : t === 2 ? 6.5 : 1.7]); }
  for (const v of vitrinler) l.push(v); for (const q of parkLambalari) l.push([q[0], q[2], 8.5, [0, 0, 0], 1, 8.5]);      // alfa kanalı: çatı parkı (kot 12)
  const g = new THREE.InstancedBufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute([-1, 0, -1, 1, 0, -1, 1, 0, 1, -1, 0, 1], 3)); g.setIndex([0, 2, 1, 0, 3, 2]); const y = new Float32Array(l.length * 3), c = new Float32Array(l.length * 4); l.forEach((q, i) => { y.set(q.slice(0, 3), i * 3); c.set([q[3][0] * q[4], q[3][1] * q[4], q[3][2] * q[4], q[5] || 0], i * 4); }); g.setAttribute('yer', new THREE.InstancedBufferAttribute(y, 3)); g.setAttribute('rk', new THREE.InstancedBufferAttribute(c, 4)); g.instanceCount = l.length;
  const m = new THREE.Mesh(g, new THREE.ShaderMaterial({ transparent: true, depthTest: false, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor, side: THREE.DoubleSide, vertexShader: 'attribute vec3 yer; attribute vec4 rk; varying vec4 vR; varying vec2 vQ; void main(){ vR = rk; vQ = position.xz; gl_Position = projectionMatrix * viewMatrix * vec4(yer.x + position.x * yer.z, 5., yer.y + position.z * yer.z, 1.); }', fragmentShader: 'varying vec4 vR; varying vec2 vQ; void main(){ float r = length(vQ); if (r > 1.) discard; float w = 1. - r * r; gl_FragColor = vR * w * w / pow(1. + r * r * 14., 1.35); }' })); m.frustumCulled = false; s1.add(m);
  const ym = new THREE.ShaderMaterial({ side: THREE.DoubleSide, vertexShader: 'varying float vY; void main(){ vY = position.y; gl_Position = projectionMatrix * viewMatrix * vec4(position, 1.); }', fragmentShader: 'varying float vY; void main(){ gl_FragColor = vec4(max(vY, 0.), 0., 0., 1.); }' }); for (const q of yukGeo) { const me = new THREE.Mesh(q, ym); me.frustumCulled = false; s2.add(me); }
  const eski = R.getClearColor(new THREE.Color()).clone(); R.setClearColor(0, 0); R.setRenderTarget(a); R.clear(); R.render(s1, kam); R.setClearColor(0, 1); R.setRenderTarget(b); R.clear(); R.render(s2, kam); R.setRenderTarget(null); R.setClearColor(eski, 1); U.uLamba.value = a.texture; U.uYuk.value = b.texture;
}
const PLAN_PENCERE = ['ebeveyn', 'yatak', 'balkon', 'salon_guney', 'salon_kuzey'];   // cam malzemesinde vK = 5 + sıra; oda atlasında katman = 8 + sıra
let vitrinler = [], tepeler = [];
function digerTopla(cGeo) {                                                        // A ve C: cam yüzlerinden pencere listesi; kat, kottan (kat yüksekliği 3,3 m, taban 5 m)
  digerPencereler = []; for (const ad of ['A1', 'A2', 'C1', 'C2', 'C3']) { const g = cGeo[ad], b = bloklar.find(a => a.ad === ad); if (!g || !b) continue; const p = g.attributes.position.array, n = g.attributes.nrm.array, e = g.attributes.ek.array, uv = g.attributes.puv.array;
    for (let i = 0; i + 3 < p.length / 3; i += 4) { if (e[i * 3] !== e[i * 3 + 9]) { i -= 3; continue; } const en = uv[i * 4 + 2], boy = uv[i * 4 + 3]; if (en < .7 || boy < 1) continue; const m = new V3(), nr = new V3(n[i * 4], n[i * 4 + 1], n[i * 4 + 2]).normalize(); for (let j = 0; j < 4; j++) m.add(_t.set(p[(i + j) * 3], p[(i + j) * 3 + 1], p[(i + j) * 3 + 2])); m.multiplyScalar(.25); const kat = Math.floor((m.y - 5) / 3.3) + 1; if (kat < 1 || kat > (b.kat || 20) + 1) continue;
      const kimlik = 10000 + digerPencereler.length; for (let j = 0; j < 4; j++) e[(i + j) * 3 + 2] = kimlik; digerPencereler.push({ kimlik, blok: ad, kat, tip: null, oda: null, yuz: null, merkez: m, normal: nr, en, boy, girilir: false, planPencere: null }); } }
}
const _t = new V3();
function vitrinTopla(camlar) {                                                     // aydınlık vitrinler zemine ışık döker
  const h = new Map(); for (const g in camlar) { const n = camlar[g].attributes.nrm.array, k = camlar[g].attributes.position.array; for (let i = 0; i < k.length / 3; i += 4) if (n[i * 4 + 3] === 1 && k[i * 3 + 1] < 7) { const x = (k[i * 3] + k[i * 3 + 6]) / 2 + n[i * 4] / 127 * 3.5, z = (k[i * 3 + 2] + k[i * 3 + 8]) / 2 + n[i * 4 + 2] / 127 * 3.5; h.set(Math.round(x / 5) + ':' + Math.round(z / 5), [x, z, 13, [1, .50, .20], 2.1]); } } vitrinler = [...h.values()];
}

async function odaDoku() {
  const N = 8, W = 1024, H = 640, d = new Uint8Array(N * W * H * 4), c = document.createElement('canvas'); c.width = W; c.height = H; const x = c.getContext('2d', { willReadFrequently: true });
  const al = async u => createImageBitmap(await (await fetch(KOK + u)).blob());
  for (let i = 0; i < N; i++) { const [a, z] = await Promise.all([al(`oda_${i}.jpg`), al(`oda_${i}_d.png`)]); x.drawImage(a, 0, 0); const A = x.getImageData(0, 0, W, H).data; x.drawImage(z, 0, 0); const Z = x.getImageData(0, 0, W, H).data, o = i * W * H * 4; for (let y = 0; y < H; y++) { const s = (H - 1 - y) * W * 4, t = o + y * W * 4; for (let q = 0; q < W * 4; q += 4) { d[t + q] = A[s + q]; d[t + q + 1] = A[s + q + 1]; d[t + q + 2] = A[s + q + 2]; d[t + q + 3] = Z[s + q]; } } }
  const t = new THREE.DataArrayTexture(d, W, H, N); t.format = THREE.RGBAFormat; t.type = THREE.UnsignedByteType; t.minFilter = THREE.LinearMipmapLinearFilter; t.magFilter = THREE.LinearFilter; t.generateMipmaps = true; t.needsUpdate = true; U.uOda.value = t;
}
/** Girilebilir pencerelerin ışık alanı: 5 pencere x 42 yön, 256 x 224. */
async function alanDoku() {
  const w = 256, h = 224, d = new Uint8Array(210 * w * h * 4), al = async u => createImageBitmap(await (await fetch(KOK + u)).blob()), c = document.createElement('canvas'); c.width = w * 7; c.height = h * 6; const x = c.getContext('2d', { willReadFrequently: true });
  for (let i = 0; i < 5; i++) { const [a, z] = await Promise.all([al(`alan_${i}.jpg`), al(`alan_${i}_d.png`)]); x.drawImage(a, 0, 0); const A = x.getImageData(0, 0, c.width, c.height).data; x.drawImage(z, 0, 0); const Z = x.getImageData(0, 0, c.width, c.height).data;
    for (let k = 0; k < 42; k++) for (let y = 0; y < h; y++) { let s = ((Math.floor(k / 7) * h + h - 1 - y) * c.width + (k % 7) * w) * 4, t = ((i * 42 + k) * h + y) * w * 4; for (let q = 0; q < w; q++, s += 4, t += 4) { d[t] = A[s]; d[t + 1] = A[s + 1]; d[t + 2] = A[s + 2]; d[t + 3] = Z[s]; } } }
  const t = new THREE.DataArrayTexture(d, w, h, 210); t.format = THREE.RGBAFormat; t.type = THREE.UnsignedByteType; t.minFilter = THREE.LinearMipmapLinearFilter; t.magFilter = THREE.LinearFilter; t.generateMipmaps = true; t.needsUpdate = true; U.uAlan.value = t;
}

async function yukle() {
  J = await (await fetch(KOK + 'dis.json', { cache: 'no-cache' })).json(); const oda = Promise.all([odaDoku(), alanDoku()]), b = await indir(KOK + 'dis.bin?s=' + J.iz, f => on.ilerleme(f * .8));
  pencereler = J.pencereler.map((p, i) => ({ kimlik: i, blok: p[0], kat: p[1], tip: p[2], oda: p[3], yuz: p[4], merkez: new V3(p[5], p[6], p[7]), normal: new V3(p[8], p[9], p[10]).normalize(), en: p[11], boy: p[12], girilir: !!p[13], planPencere: p[13] || null })); bloklar = J.bloklar;
  // 2+1 C (yalnız B2/B4, 7-16. kat, güneybatı köşe). daireYeri: plan başlangıcının (0,0, bitmiş döşeme) dünya konumu + plan +x/+y yönleri; aynı dairenin beş penceresi AYNI nesneyi taşır.
  // daireKutu: { ana, balkon } sahne ekseninde [[enaz],[ençok]]; doğrudan kesKutu(p.daireKutu.ana, p.daireKutu.balkon).
  const dy = J.daire, yer = {}; for (const p of pencereler) if (p.girilir) { const m = bloklar.find(a => a.ad === p.blok), z = m.katlar[p.kat - 1].z0 + dy.kose[2], x = m.merkez[0] + dy.kose[0], y = -(m.merkez[1] + dy.kose[1]), Q = (x0, y0, x1, y1) => [[x + y0, z + dy.alt, y + x0], [x + y1, z + dy.ust, y + x1]], b = dy.balkon;
    const q = yer[p.blok + p.kat] || (yer[p.blok + p.kat] = { yeri: { kose: new V3(x, z, y), planSag: new V3(0, 0, 1), planYukari: new V3(1, 0, 0) }, kutu: { ana: Q(0, -.008, dy.en[0] + .008, dy.en[1]), balkon: Q(b[0] - .002, b[1] - .002, b[2] + .002, b[3]) } }); p.daireYeri = q.yeri; p.daireKutu = q.kutu; }
  tepeler = []; oneriPencere = pencereler.find(p => p.blok === 'B4' && p.kat === 14 && p.planPencere === 'salon_guney');
  const kGeo = {}, cGeo = {}; for (const a in J.kati) kGeo[a] = parcaGeo(b, J.kati[a]); for (const a in J.cam) cGeo[a] = parcaGeo(b, J.cam[a].o, J.cam[a]);
  for (const k of Object.values(J.kuleler)) { const l = [kGeo.KULELER, cGeo.KULELER].filter(Boolean).map(g => tepeBul(g, k.konum[0], -k.konum[1], 42)).filter(Boolean).sort((a, b) => b[1] - a[1]); if (l[0]) tepeler.push(l[0]); }
  vitrinTopla(cGeo); disGrup = new THREE.Group(); disGrup.name = 'DIS'; sahne.add(disGrup);
  J.malzemeler.push({ ...J.malzemeler.find(m => m.ad === 'tas'), ad: 'tas_kenar' }, { ...J.malzemeler.find(m => m.ad === 'koyu'), ad: 'derz' }); const km = katiMat(J.malzemeler), cm = smat(CAM_VS, CAM_FS, { side: THREE.DoubleSide }), yg = []; const kahr = new THREE.Group(); kahr.name = 'KAHRAMAN'; disGrup.add(kahr);
  digerTopla(cGeo); const grup = a => kahraman[a] || (kahraman[a] = Object.assign(new THREE.Group(), { name: a })); for (const a in kGeo) { let g = kGeo[a]; if (/^(ARA|[ABC]\d)$/.test(a)) { kenarAyikla(g); g = kGeo[a] = derzAyikla(g); } yg.push(g); if (/^[ABC]\d$/.test(a)) { tepeler.push(tepeBul(g)); inceEkle(g); } const m = new THREE.Mesh(g, km); m.name = a + '_KATI'; grup(a).add(m); } for (const a in cGeo) { const cgm = cGeo[a], kn = cgm.attributes.nrm.array, ke = cgm.attributes.ek.array; for (let i = 0; i < ke.length / 3; i++) { const q = ke[i * 3 + 2]; if (q >= 0 && q < 10000) kn[i * 4 + 3] = pencereler[q].girilir ? 5 + PLAN_PENCERE.indexOf(pencereler[q].planPencere) : pencereler[q].oda === 'Salon' ? 3 : 4; } const m = new THREE.Mesh(cgm, cm); m.name = a + '_CAM'; grup(a).add(m); } for (const a in kahraman) kahr.add(kahraman[a]);
  const kr = new THREE.Mesh(parcaGeo(b, J.korkuluk), smat(KORK_VS, KOR_FS, { side: THREE.DoubleSide, transparent: true, depthWrite: false, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor })); kr.renderOrder = 3; kr.name = 'KORKULUK'; kahr.add(kr);
  const sg = geo(b, J.sehir); yg.push(sg); const sm = new THREE.Mesh(sg, smat(SEHIR_VS, SEHIR_FS, { side: THREE.DoubleSide })); sm.name = 'SEHIR'; sm.frustumCulled = false; disGrup.add(sm);
  const zg = new THREE.CircleGeometry(5200, 96).rotateX(-Math.PI / 2), zm = new THREE.Mesh(zg, smat('varying vec3 vP; void main(){ vP = position + vec3(0., -.06, 0.); gl_Position = projectionMatrix * viewMatrix * vec4(vP, 1.); }', ZEMIN_FS, { polygonOffset: true, polygonOffsetFactor: 2, polygonOffsetUnits: 4 })); zm.name = 'ZEMIN'; disGrup.add(zm);
  const yo = geo(b, J.yol), yp = yo.attributes.position.array, tg = new Float32Array(J.yol.n * 2), ix = yo.index.array; for (let i = 0; i < ix.length; i += 6) { const a = ix[i], c = ix[i + 1], X = yp[c * 3] - yp[a * 3], Z = yp[c * 3 + 2] - yp[a * 3 + 2]; for (const k of [a, ix[i + 5], c, ix[i + 2]]) { tg[k * 2] = X; tg[k * 2 + 1] = Z; } } yo.setAttribute('tan2', new THREE.BufferAttribute(tg, 2));
  const ym = new THREE.Mesh(yo, smat(YOL_VS, YOL_FS, { side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -2 })); ym.name = 'YOLLAR'; ym.frustumCulled = false; disGrup.add(ym);
  { const q = J.isiklar, p = dq(b, q.p, q.n), t = new Uint8Array(b, q.tur, q.n); J.noktalar = Array.from(t, (k, i) => [p[i * 3], p[i * 3 + 1], p[i * 3 + 2], k]); }
  tabelaSirti(); parkLambaBul(kGeo.AVM); J.parcalar = null; agaclar(); arabalar(); lambalar(); direkler(); await oda; haritalar(yg); on.ilerleme(.95);
  // yansıma haritası: kahraman yapılar gizliyken şehir + gök bir kez küpe çizilir
  U.uYans.value = U.uGok.value; const rt = new THREE.WebGLCubeRenderTarget(1024, { type: THREE.HalfFloatType, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter }), cc = new THREE.CubeCamera(2, 8000, rt); cc.position.set(-20, 46, 10); kahr.visible = false; const lb = disGrup.getObjectByName('LAMBALAR'); U.uPix.value = 2 / 1024; cc.update(R, sahne); kahr.visible = true; lb.visible = true; U.uYans.value = rt.texture;
}

/* ================================================= son işlem ================================================= */
const TAM_VS = 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0., 1.); }';
let son;
function sonIslem() {
  const tg = new THREE.BufferGeometry(); tg.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 3, -1, 0, -1, 3, 0], 3)); tg.setAttribute('uv', new THREE.Float32BufferAttribute([0, 0, 2, 0, 0, 2], 2));
  const s = new THREE.Scene(), k = new THREE.Camera(), me = new THREE.Mesh(tg); me.frustumCulled = false; s.add(me); const M = (fs, u) => new THREE.ShaderMaterial({ vertexShader: TAM_VS, fragmentShader: fs, uniforms: u, depthTest: false, depthWrite: false, blending: THREE.NoBlending }), v = (x = null) => ({ value: x });
  const HF = { type: THREE.HalfFloatType, depthBuffer: false, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter };
  son = { ciz(m, rt) { me.material = m; R.setRenderTarget(rt); R.render(s, k); }, boy(w, h) {
    for (const r of [son.ana, son.ao1, son.ao2, ...(son.b || []), ...(son.y || [])]) r && r.dispose();
    son.ana = new THREE.WebGLRenderTarget(w, h, { type: THREE.HalfFloatType, samples: ayar.msaa || (w * h > 5e6 ? 2 : 4), depthTexture: new THREE.DepthTexture(w, h, THREE.UnsignedIntType) }); const bol = w * h > 5e6 ? 3 : 2, w2 = Math.ceil(w / bol), h2 = Math.ceil(h / bol); /* 4K: köşe gölgesi üçte bir, kenar yumuşatma 2 örnek */ son.ao1 = new THREE.WebGLRenderTarget(w2, h2, HF); son.ao2 = new THREE.WebGLRenderTarget(w2, h2, HF);
    son.b = []; son.y = []; for (let i = 0, a = w2, b = h2; i < 7; i++) { son.b.push(new THREE.WebGLRenderTarget(a, b, HF)); son.y.push(new THREE.WebGLRenderTarget(a, b, HF)); a = Math.max(2, a >> 1); b = Math.max(2, b >> 1); } } };
  // yarım çözünürlükte ekran uzayı kapanma + yakın ışık sıçraması (rgb: sıçrama, a: açıklık)
  son.ao = M(/* glsl */`varying vec2 vUv; uniform sampler2D tR, tD; uniform mat4 uPI, uPr; uniform vec2 uB; uniform float uYar, uKare;
    vec3 yer(vec2 u){ vec2 T = vec2(textureSize(tD, 0)); u = (floor(u * T + .25) + .5) / T; float z = textureLod(tD, u, 0.).r;      /* yarım çözünürlükte örnek iki pikselin tam sınırına düşer: hep aynı yana sabitle, yan bakılan duvarda dikey çizgi olmasın */
      vec4 p = uPI * vec4(vec3(u, z) * 2. - 1., 1.); return p.xyz / p.w; }
    void main(){ vec3 p = yer(vUv); if (-p.z > 900.) { gl_FragColor = vec4(0., 0., 0., 1.); return; } vec2 e = 1. / uB; vec3 a = yer(vUv + vec2(e.x, 0)) - p, a2 = p - yer(vUv - vec2(e.x, 0)), b = yer(vUv + vec2(0, e.y)) - p, b2 = p - yer(vUv - vec2(0, e.y)); vec3 n = normalize(cross(abs(a.z) < abs(a2.z) ? a : a2, abs(b.z) < abs(b2.z) ? b : b2));
      float ign = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(.06711056, .00583715)))), o = 0.; vec3 sc = vec3(0.); float rp = uYar * uPr[1][1] * .5 / max(-p.z, .3); rp = clamp(rp, 3. * e.y, .22); vec2 as = vec2(uB.y / uB.x, 1.);
      for (int i = 0; i < 14; i++) { float r = (float(i) + .5 + ign * .5) / 14., t = float(i) * 2.39996 + ign * 6.283; vec2 u = vUv + vec2(cos(t), sin(t)) * r * rp * as; vec3 q = yer(u) - p; float L2 = dot(q, q), L = sqrt(L2), c = max(dot(q, n) / (L + 1e-4) - .08, 0.), w = 1. / (1. + L2 / (uYar * uYar) * 2.); o += c * w; vec3 k = min(textureLod(tR, u, 0.).rgb, vec3(3.)); sc += max(k - .12, 0.) * w * (.25 + c); }
      gl_FragColor = vec4(sc / 14. * .55, clamp(1. - o / 14. * 2.6, 0., 1.)); }`, { tR: v(), tD: v(), uPI: v(new THREE.Matrix4()), uPr: v(new THREE.Matrix4()), uB: v(new V2()), uYar: v(2.4), uKare: v(0) });
  son.aoB = M(`varying vec2 vUv; uniform sampler2D tR, tD; uniform vec2 uB; uniform float uN, uF; float dz(vec2 u){ vec2 T = vec2(textureSize(tD, 0)); float z = textureLod(tD, (floor(u * T + .25) + .5) / T, 0.).r; return uN * uF / (uF - z * (uF - uN)); } void main(){ float d0 = dz(vUv), t = 0.; vec4 s = vec4(0.); for (int y = -2; y <= 2; y++) for (int x = -2; x <= 2; x++) { vec2 u = vUv + vec2(x, y) / uB; float w = exp(-abs(dz(u) - d0) / (d0 * .012 + .15)); s += texture2D(tR, u) * w; t += w; } gl_FragColor = s / t; }`, { tR: v(), tD: v(), uB: v(new V2()), uN: v(1), uF: v(9000) });
  son.bir = M(`varying vec2 vUv; uniform sampler2D tR, tA; void main(){ vec4 a = texture2D(tA, vUv); vec3 c = textureLod(tR, vUv, 0.).rgb; float l = max(c.r, max(c.g, c.b)); c *= mix(a.a, 1., smoothstep(.35, 1.4, l)); c += a.rgb * (.10 + min(c, vec3(.5))) * 1.1 ; gl_FragColor = vec4(c, 1.); }`, { tR: v(), tA: v() });
  son.asa = M(`varying vec2 vUv; uniform sampler2D tR; uniform vec2 uB; uniform float uIlk; vec3 s(vec2 o){ vec3 c = texture2D(tR, vUv + o / uB).rgb; if (!(c.r + c.g + c.b < 1e5)) c = vec3(0.); return uIlk > .5 ? c / (1. + max(c.r, max(c.g, c.b)) * .12) : c; } void main(){ vec3 c = s(vec2(0)) * .125 + (s(vec2(-1, -1)) + s(vec2(1, -1)) + s(vec2(-1, 1)) + s(vec2(1, 1))) * .125 + (s(vec2(-2, 0)) + s(vec2(2, 0)) + s(vec2(0, 2)) + s(vec2(0, -2))) * .0625 + (s(vec2(-2, -2)) + s(vec2(2, -2)) + s(vec2(-2, 2)) + s(vec2(2, 2))) * .03125; gl_FragColor = vec4(c, 1.); }`, { tR: v(), uB: v(new V2()), uIlk: v(0) });
  son.yuk = M(`varying vec2 vUv; uniform sampler2D tR, tK; uniform vec2 uB; uniform float uG; void main(){ vec3 c = vec3(0.); vec2 e = 1. / uB; for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) c += texture2D(tR, vUv + vec2(x, y) * e).rgb * (x == 0 ? 2. : 1.) * (y == 0 ? 2. : 1.); gl_FragColor = vec4(mix(texture2D(tK, vUv).rgb, c / 16., uG), 1.); }`, { tR: v(), tK: v(), uB: v(new V2()), uG: v(.62) });
  son.son = M(/* glsl */`varying vec2 vUv; uniform sampler2D tR, tB; uniform float uZ, uPoz, uKar; uniform vec2 uB; float h(vec2 p){ vec3 q = fract(vec3(p.xyx) * .1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
    vec3 aces(vec3 v){ v = mat3(.59719,.076,.0284,.35458,.90834,.13383,.04823,.01566,.83777) * v; vec3 a = v * (v + .0245786) - .000090537, b = v * (.983729 * v + .432951) + .238081; return clamp(mat3(1.60475,-.10208,-.00327,-.53108,1.10813,-.07276,-.07367,-.00605,1.07602) * (a / b), 0., 1.); }
    void main(){ vec3 c = texture2D(tR, vUv).rgb; vec3 b = texture2D(tB, vUv).rgb; c = mix(c, b, .13) + max(b - .06, 0.) * .10; vec2 q = vUv - .5; c *= 1. - dot(q, q) * .62; c *= uPoz; float l = dot(c, vec3(.2126, .7152, .0722)); c = mix(c * vec3(.93, 1.0, 1.10), c * vec3(1.05, 1., .93), smoothstep(.04, .9, l)); c = max(mix(vec3(l), c, 1.06), 0.); c = aces(c);
      c = mix(c * 12.92, 1.055 * pow(max(c, 1e-5), vec3(1. / 2.4)) - .055, step(.0031308, c)); float g = h(gl_FragCoord.xy + fract(uZ) * 917.) - .5; c += g * mix(.030, .012, clamp(l * 2., 0., 1.)); c *= 1. - uKar; gl_FragColor = vec4(c, 1.); }`, { tR: v(), tB: v(), uZ: v(0), uPoz: v(1.75), uKar: v(0), uB: v(new V2()) });
}
export const ayar = { pozlama: 1.75, ao: true, karartma: 0 };

function resmet(hedef = null) {
  const w = son.ana.width, h = son.ana.height; U.uPix.value = 2 * Math.tan(kamera.fov * Math.PI / 360) / h;
  R.setRenderTarget(son.ana); R.clear(); R.render(sahne, kamera); let kaynak = son.ana.texture; const hw = son.ao1.width, hh = son.ao1.height;
  if (ayar.ao) {
    let u = son.ao.uniforms; u.tR.value = kaynak; u.tD.value = son.ana.depthTexture; u.uPI.value.copy(kamera.projectionMatrixInverse); u.uPr.value.copy(kamera.projectionMatrix); u.uB.value.set(hw, hh); son.ciz(son.ao, son.ao1);
    u = son.aoB.uniforms; u.tR.value = son.ao1.texture; u.tD.value = son.ana.depthTexture; u.uB.value.set(hw, hh); u.uN.value = kamera.near; u.uF.value = kamera.far; son.ciz(son.aoB, son.ao2);
    if (!son.tam || son.tam.width !== w || son.tam.height !== h) { son.tam && son.tam.dispose(); son.tam = new THREE.WebGLRenderTarget(w, h, { type: THREE.HalfFloatType, depthBuffer: false }); }
    u = son.bir.uniforms; u.tR.value = kaynak; u.tA.value = son.ao2.texture; son.ciz(son.bir, son.tam); kaynak = son.tam.texture;
  }
  if (ayar.katman) kaynak = ayar.katman(kaynak, son.ana.depthTexture, w, h) || kaynak;   // ana.js: iç mekân, ışıma ve ton eşlemeden önce derinlikli ikinci geçiş
  let o = kaynak, W = w, H = h; for (let i = 0; i < 7; i++) { const u = son.asa.uniforms; u.tR.value = o; u.uB.value.set(W, H); u.uIlk.value = i ? 0 : 1; son.ciz(son.asa, son.b[i]); o = son.b[i].texture; W = son.b[i].width; H = son.b[i].height; }
  for (let i = 5; i >= 0; i--) { const u = son.yuk.uniforms; u.tR.value = o; u.tK.value = son.b[i].texture; u.uB.value.set(son.b[i + 1].width, son.b[i + 1].height); son.ciz(son.yuk, son.y[i]); o = son.y[i].texture; }
  const u = son.son.uniforms; u.tR.value = kaynak; u.tB.value = o; u.uZ.value = saat; u.uPoz.value = ayar.pozlama; u.uKar.value = ayar.karartma; son.ciz(son.son, hedef); R.setRenderTarget(null);
}

/* ================================================= kamera ================================================= */
// Açılış kadrajı ekran oranına göre: genişte bütün yerleşke, dikte C1'den B2'ye kadar (iki gezilebilir blok da kadrajda)
const KADRAJ = { genis: { hedef: [-44, 45, -4], az: 4.34, el: .10, uz: 330, fov: 50 }, dik: { hedef: [-58, 37, 0], az: 4.34, el: .14, uz: 420, fov: 62 } }, ACILIS = { hedef: new V3() }, UZ = [52, 620], ORTA_AZ = 4.72;
function acilisHesapla(oran) { const t = sinirla((1.5 - oran) / (1.5 - .62), 0, 1), a = KADRAJ.genis, b = KADRAJ.dik; for (const k of ['az', 'el', 'uz', 'fov']) ACILIS[k] = lerp(a[k], b[k], t); ACILIS.hedef.set(...a.hedef.map((v, i) => lerp(v, b.hedef[i], t))); return ACILIS; }
acilisHesapla(16 / 9);
const K = { az: ACILIS.az, el: ACILIS.el, uz: ACILIS.uz, hedef: ACILIS.hedef.clone(), fov: ACILIS.fov, kAz: 0, kEl: 0, kUz: 0, sAz: ACILIS.az, sEl: ACILIS.el, sUz: ACILIS.uz, sHedef: ACILIS.hedef.clone(), bos: 0, serbest: null, ucus: null, donus: null, gecis: null, dokundu: false, katY: 0, kY: 0 };
const acilisaKoy = () => { for (const a of ['az', 'el', 'uz']) { K[a] = ACILIS[a]; K['s' + a[0].toUpperCase() + a.slice(1)] = ACILIS[a]; } K.hedef.copy(ACILIS.hedef); K.sHedef.copy(ACILIS.hedef); K.fov = ACILIS.fov; K.eUz = undefined; };
const uzSinir = () => durum.odak ? [24, UZ[1]] : UZ, dokun = () => { K.dokundu = true; K.bos = 0; if (K.gecis && durum.odak) { const b = K.gecis.b; K.sAz = b.az; K.sEl = b.el; K.sUz = b.uz; K.sHedef.copy(b.hedef); K.hFov = b.fov; K.gecis = null; } };      // geçişin ortasında dokununca hedef geçişin sonu olur, kalan yolu yay tamamlar; yerleşkeye dönüş yarıda kesilmez
const yorunge = (o, az, el, uz, h) => o.set(h.x + Math.cos(az) * Math.cos(el) * uz, h.y + Math.sin(el) * uz, h.z - Math.sin(az) * Math.cos(el) * uz);
const _a = new V3(), _b = new V3(), _h0 = new V3(), _q = new THREE.Quaternion(), _m = new THREE.Matrix4();
const bak = (q, k, h) => q.setFromRotationMatrix(_m.lookAt(k, h, kamera.up));

function kutlede(v, pay = 14) {
  for (const b of bloklar) { if (v.y > b.yukseklik + 10) continue; const a = (b.aci || 0) * Math.PI / 180, c = Math.cos(a), s = Math.sin(a), x = v.x - b.merkez[0], y = -v.z - b.merkez[1]; if (Math.abs(x * c + y * s) < b.yari[0] + pay && Math.abs(-x * s + y * c) < b.yari[1] + pay) return true; } return false;
}
function kameraIlerle(dt) {
  if (K.ucus) {
    const f = K.ucus; f.t += dt; const t = sinirla(f.t / f.sure, 0, 1), e = f.egri(t); f.yol.getPoint(e, kamera.position); f.bakis(e, _q); kamera.quaternion.copy(_q); kamera.fov = lerp(f.fov0, f.fov1, yumusak(t)); kamera.near = lerp(f.n0, f.n1, Math.pow(t, .35)); kamera.updateProjectionMatrix();
    if (t >= 1) { K.ucus = null; kamera.near = f.n1; kamera.updateProjectionMatrix(); f.bitti(); } return;
  }
  if (K.serbest || durum.mod !== 'dis') return;
  if (K.gecis) { const g = K.gecis; g.t = Math.min(1, g.t + dt / g.sure); const e = yumusak(g.t); for (const a of ['az', 'el']) K['s' + a[0].toUpperCase() + a.slice(1)] = K[a] = lerp(g.a[a], g.b[a], e); K.sUz = K.uz = Math.exp(lerp(Math.log(g.a.uz), Math.log(g.b.uz), e)); K.hedef.lerpVectors(g.a.hedef, g.b.hedef, e); K.sHedef.copy(K.hedef); K.fov = lerp(g.a.fov, g.b.fov, e); K.bos = 0; if (g.t >= 1) K.gecis = null; }
  else if (durum.odak && K.sUz > K.odakUz * 2.1) odakla(null);
  K.bos += dt; const sur = Math.min(1, Math.max(0, (K.bos - 4) / 4)); if (!isaret.basili) K.sAz += dt * .0105 * sur * (ayar.dur || azHareket.matches || durum.odak && (sabit || ust) ? 0 : 1) * (K.yon || 1); { const f = K.sAz - (durum.odak ? K.odakAz : ACILIS.az); if (Math.abs(f) > .5 && Math.abs(f) < .6) K.yon = -Math.sign(f); }      // kendiliğinden dönüş dar yayda gidip gelir: konu kadrajdan çıkmaz
  // güney yayı: komşu gökdelenlerin tamamı kuzeyde; kamera onların arkasına geçmesin. Yakında (aralarına girmeden) ve tepeden bakarken tam tur serbest.
  if (K.sAz - ORTA_AZ > Math.PI || K.sAz - ORTA_AZ < -Math.PI) { const t = Math.round((K.sAz - ORTA_AZ) / 6.283185307) * 6.283185307; K.sAz -= t; K.az -= t; }
  if (!K.serbestYay && !K.gecis) { const genis = sinirla(Math.max((K.sEl - .5) / .16, (112 - K.sUz) / 22), 0, 1), S = lerp(1.38, Math.PI, genis), f = K.sAz - ORTA_AZ; if (Math.abs(f) > S) { K.sAz = ORTA_AZ + Math.sign(f) * lerp(Math.abs(f), S, 1 - Math.exp(-dt * 6)); K.yon = -Math.sign(f); } }
  const k = 1 - Math.exp(-dt * 5.2); K.az += (K.sAz - K.az) * k; K.el += (K.sEl - K.el) * k; K.uz += (K.sUz - K.uz) * (azHareket.matches ? 1 : k); K.hedef.lerp(K.sHedef, k); if (K.hFov !== undefined) { K.fov += (K.hFov - K.fov) * k; if (Math.abs(K.hFov - K.fov) < .01) { K.fov = K.hFov; K.hFov = undefined; } }
  { const y = durum.odak && sabit ? K.katY : 0; K.kY = dt === 0 || azHareket.matches ? y : K.kY + (y - K.kY) * k; _h0.copy(K.hedef).y += K.kY; }      // seçili kat değişince bakış yumuşakça o kata kayar
  // kamera bir kütlenin içine düşecekse mesafe yumuşakça kısalır
  let e = K.uz; for (let i = 0; i < 60 && e > 40 && kutlede(yorunge(_a, K.az, K.el, e, _h0)); i++) e -= 6; if (kutlede(yorunge(_a, K.az, K.el, e, _h0))) { e = K.uz; for (let i = 0; i < 80 && kutlede(yorunge(_a, K.az, K.el, e, _h0)); i++) e += 6; } K.eUz = K.eUz === undefined || dt === 0 ? e : K.eUz + (e - K.eUz) * (1 - Math.exp(-dt * (e < K.eUz ? 9 : 3)));
  yorunge(kamera.position, K.az, K.el, K.eUz, _h0); kamera.position.y = Math.max(kamera.position.y, 7); kamera.lookAt(_h0); if (kamera.fov !== K.fov || kamera.near !== 2) { kamera.fov = K.fov; kamera.near = 2; kamera.updateProjectionMatrix(); }
}
export function kameraAyarla(o) {                              // {konum, hedef, fov} serbest kamera; null: yörünge kamerasına dön
  if (!o) { K.serbest = null; durum.mod = 'dis'; return; } K.serbest = o; if (o.konum) kamera.position.copy(Array.isArray(o.konum) ? _a.set(...o.konum) : o.konum); if (o.hedef) kamera.lookAt(Array.isArray(o.hedef) ? _b.set(...o.hedef) : o.hedef); if (o.fov) kamera.fov = o.fov; kamera.near = o.yakin || .3; kamera.updateProjectionMatrix();
}
export function yorungeAyarla(o, hemen = false) { for (const a of ['az', 'el', 'uz']) if (o[a] !== undefined) { if (a === 'uz') o = { ...o, uz: sinirla(o.uz, 18, UZ[1]) }; K['s' + a[0].toUpperCase() + a.slice(1)] = o[a]; if (hemen) { K[a] = o[a]; K.eUz = undefined; } } if (o.hedef) { K.katY = 0; if (hemen) K.kY = 0; K.sHedef.set(...o.hedef); if (hemen) K.hedef.copy(K.sHedef); } if (o.fov) { K.fov = o.fov; K.hFov = undefined; } if (durum.odak) K.gecis = null; dokun(); }

/* blok odaklama: yörünge hedefi bloğa kayar, pencereler rahat seçilir. Esc ya da uzaklaşma yerleşkeye döndürür. */
const ODAK = {                                                    // B2/B4: girilebilir güneybatı köşesi; ötekiler: bloğun yerleşkeye bakan yüzü
  // ızgara ışınla ölçülerek seçildi: her odakta o blok karenin en büyük bloğu, payı en az ~%30, önü açık (16:9, 9:19 ve 19:9)
  B2: [55, 44, -9, 4.30, .10, 50], B4: [-63, 44, -9, 4.30, .10, 50], B1: [118.4, 41, -24.2, 3.90, .10, 76], B3: [0, 41, -24.2, 3.90, .10, 76], B5: [-118.4, 41, -24.2, 5.59, .10, 76],
  C1: [-165, 41, 86.4, 4.35, .10, 82], C2: [-166.7, 41, 44.3, 2.60, .10, 76], C3: [-167.7, 41, -6.2, 5.59, .10, 76], A1: [178, 41, 45, 4.16, .10, 76], A2: [174.8, 41, -22.7, 5.72, .10, 76] };
const odakOrani = () => kamera.aspect < 1 ? 1.12 : kamera.aspect > 1.9 ? .86 : 1;
/** Süren odak geçişini kamerayı oynatmadan sonuna getirir (içerideyken). */
function gecisBitir() { const b = K.gecis?.b; K.kY = durum.odak && sabit ? K.katY : 0; if (!b) return; K.az = K.sAz = b.az; K.el = K.sEl = b.el; K.uz = K.sUz = b.uz; K.hedef.copy(b.hedef); K.sHedef.copy(b.hedef); K.fov = b.fov; K.hFov = K.eUz = undefined; K.gecis = null; }
/** Yörüngenin duruşu: çıkış uçuşu buraya yapılır. İçerideyken çağrılınca yarım kalmış odak geçişi önce tamamlanır. */
export function yorungePozu() { if (durum.mod !== 'dis') gecisBitir(); const h = K.hedef.clone(); h.y += K.kY; const p = yorunge(new V3(), K.az, K.el, K.eUz ?? K.uz, h); return { p, q: bak(new THREE.Quaternion(), p, h).clone(), fov: K.fov }; }
export function odakla(ad, { hemen = false, sure = 1.25, zorla = false, icten = false } = {}) {
  hemen = hemen || azHareket.matches; ad = ad && ODAK[ad] ? ad : null; if (durum.mod !== 'dis' && !icten || (ad === durum.odak && !K.gecis && !zorla)) return; const q = ad && ODAK[ad]; let az = q ? q[3] : ACILIS.az; az += Math.round((K.az - az) / 6.283185307) * 6.283185307; const oran = K.oOran = odakOrani();
  if (kamera.aspect > 1.9 && (ad === 'B2' || ad === 'B4')) az -= .2;      // yatay telefon: arkadaki blok kadrajın kenarına kayar
  const b = { az, el: q ? q[4] : ACILIS.el, uz: q ? q[5] * oran : ACILIS.uz, hedef: q ? new V3(q[0], q[1] + (ad === 'C1' && kamera.aspect < 1 ? 7 : 0), q[2]) : ACILIS.hedef.clone(), fov: q ? 50 : ACILIS.fov }; K.odakUz = b.uz; K.odakAz = az; if (sabit && sabit.blok !== ad) { sabit = durum.secili = dokunulan = null; }
  dokun(); if (!ad) K.dokundu = false; K.hFov = undefined; K.gecis = { t: hemen ? 1 : 0, sure, a: { az: K.az, el: K.el, uz: K.eUz ?? K.uz, hedef: K.hedef.clone(), fov: K.fov }, b }; uzerine(null); durum.odak = ad; if (icten) gecisBitir(); else if (hemen) kameraIlerle(0); on.odak(ad);
}
const azHareket = matchMedia('(prefers-reduced-motion: reduce)');

/* kalıcı seçim (kat seçici, dokunuş): seçilen daire imleç gidince de vurgulu ve etiketli kalır. İmleç başka daireye gelirse geçici olarak o gösterilir. */
let sabit = null, dokunulan = null, dokunAn = 0;
const asil = l => l.find(q => q.planPencere === 'salon_guney') || l[0];
/** Daireyi seçer; `kamera` ise blok odağa alınır ve bakış o kata kayar. null: seçimi kaldırır. Döner: dairenin ana penceresi. */
export function sec(p, { kamera: kam = true } = {}) {
  const l = dairePencereleri(p); if (!l) { if (sabit) { sabit = durum.secili = dokunulan = null; uzerine(null); on.secim(null); } return null; }
  const q = sabit = durum.secili = asil(l); if (q !== dokunulan) dokunulan = null; if (kam && durum.mod === 'dis') { isaret.ic = false; K.bos = 0; K.dokundu = true; K.katY = katKaymasi(q); if (durum.odak !== q.blok || !K.gecis && !karsida(q)) odakla(q.blok, { zorla: true }); }
  uzerine(null); on.secim(q); return q;
}
/** Seçili katın bakış kayması: dik ekranda daire, üst çubukla başlık arasında kalan boş alanın ortasına gelir. */
function katKaymasi(q) {
  const f = q.merkez.y - ODAK[q.blok][1]; if (kamera.aspect >= 1) return sinirla(f * .85, -17, 12); const h = kap.clientHeight, d = document.querySelector('.davet')?.getBoundingClientRect().top || h * .62;
  return sinirla(f - (1 - (66 + sinirla(d, 180, h)) / h) * Math.tan(25 * Math.PI / 180) * ODAK[q.blok][5] * odakOrani(), -26, 12);
}
/** Dairenin salon camı kameraya dönük, açıkta, yatayda ekranda ve rahat uzaklıkta mı? */
function karsida(p) { const u = kamera.position.distanceTo(p.merkez); if (_b.copy(kamera.position).sub(p.merkez).dot(p.normal) / u < .3 || K.sUz > K.odakUz * 1.5 || !acikta(p)) return false; _a.copy(p.merkez).project(kamera); return Math.abs(_a.x) < .85; }
/** Pencerenin ortası sayfanın yazı ya da düğmelerinin altında mı? */
function yazialti(p) { const k = ekranKutu(p, kap.clientWidth, kap.clientHeight); if (!k) return true; const x = (k[0] + k[2]) / 2, y = (k[1] + k[3]) / 2; return engeller().some(e => x > e[0] && x < e[2] && y > e[1] && y < e[3]); }
/** Kamera ile pencere arasında başka kütle yok mu? */
function acikta(p) { _b.copy(p.merkez).sub(kamera.position); const u = _b.length(); _b.divideScalar(u); return Math.min(ortuUzak(kamera.position, _b), ...bloklar.map(k => blokUzak(k, kamera.position, _b, 1.6))) > u - 1.5; }
/** Tekerlek, iki parmak, düğme ve tuşların ortak yakınlaşması. Yerleşke görünümünde 115 m'nin altına inilince işaret edilen (yoksa bakılan) blok odağa alınır: kamera kulelerin arasında tek cepheye yapışmaz. */
let odakAn = -1e9;
function yakinlas(k, x, y) {
  if (k < 1 && performance.now() - odakAn < 700) return; dokun(); K.sUz = sinirla(K.sUz * k, ...uzSinir()); if (durum.odak || K.gecis || k >= 1 || K.sUz >= 115) return;
  const r = kap.getBoundingClientRect(); let ad = blokBul(x ?? r.left + r.width / 2, y ?? r.top + r.height * .45); if (!ad) { kamera.getWorldDirection(_a); let en = -1; for (const b of bloklar) { const c = _b.set(b.merkez[0], 40, -b.merkez[1]).sub(kamera.position).normalize().dot(_a); if (c > en) { en = c; ad = b.ad; } } } odakAn = performance.now(); odakla(ad);
}
/** Düğmeyle yakınlaşma (k < 1 yaklaşır); sınırlar tekerlekle aynı. Döner: [uzaklık, en az, en çok]. */
export function yaklas(k = 1) { const [a, b] = uzSinir(); if (k !== 1 && durum.mod === 'dis') { if (K.gecis) K.gecis.b.uz = sinirla(K.gecis.b.uz * k, a, b); else yakinlas(k); } return [K.gecis ? K.gecis.b.uz : K.sUz, a, b]; }

/** Kamera pencerenin önüne uçar (cama 3 m). p: pencere nesnesi ya da kimliği. Döner: Promise<pencere>. */
export function ucPencereye(p, { sure, uzaklik = 3, fov = 58 } = {}) {
  p = typeof p === 'number' ? pencereler[p] : p; durum.mod = 'ucus'; uzerine(null); K.serbest = null; K.donus = { az: K.sAz, el: K.sEl, uz: K.sUz, hedef: K.sHedef.clone(), fov: K.fov }; U.uAcik.value = p.kimlik; durum.pencere = p;
  const s = p.merkez.clone().addScaledVector(p.normal, uzaklik).setY(p.merkez.y + .12), b = p.merkez.clone().addScaledVector(p.normal, -3).setY(p.merkez.y - .05), a = kamera.position.clone(), arka = a.clone().sub(p.merkez).dot(p.normal) < Math.min(20, a.distanceTo(p.merkez) * .12), ara = p.merkez.clone().addScaledVector(p.normal, arka ? 75 : Math.min(60, a.distanceTo(p.merkez) * .28)).add(new V3(0, arka ? 45 : 5, 0)); sure = sure || (arka ? 3.4 : 2);
  const q0 = kamera.quaternion.clone(), q1 = bak(new THREE.Quaternion(), s, b).clone(), yol = new THREE.CubicBezierCurve3(a, arka ? a.clone().lerp(p.merkez, .45).setY(230) : a.clone().lerp(ara, .55), ara, s), _h = new V3(), _qq = new THREE.Quaternion();
  return new Promise(c => { K.ucus = { t: 0, sure, yol, egri: t => 1 - Math.pow(1 - yumusak(t), 1.9), fov0: kamera.fov, fov1: fov, n0: kamera.near, n1: .1, bakis: (e, q) => { yol.getPoint(e, _h); bak(_qq, _h, p.merkez); q.slerpQuaternions(q0, _qq, Math.min(1, e * 3.2)); q.slerp(q1, Math.pow(e, 6)); }, bitti() { durum.mod = 'pencere'; on.varis(p); c(p); } }; });
}
/** Uçuşu çağıran sürer (ana.js): p verilince yörünge denetimi ve etiket durur, null verilince kaldığı yerden sürer. Odak varken seçim ve odak hep girilen (içeride değiştirilen) daireye taşınır; yerleşke görünümünden girildiyse çıkış yine yerleşkeyedir. */
export function ucusKipi(p) { const l = dairePencereleri(p); if (l) { const q = asil(l), icten = durum.mod !== 'dis', degisti = durum.secili !== q; dokunulan = null; if (durum.odak) { sabit = durum.secili = q; if (degisti && (icten || durum.odak !== q.blok)) K.katY = katKaymasi(q); if (durum.odak !== q.blok) odakla(q.blok, { icten }); else if (icten) K.kY = K.katY; } on.secim(q); } durum.mod = p ? 'ucus' : 'dis'; uzerine(null); K.serbest = K.ucus = null; K.bos = 0; durum.pencere = p; U.uAcik.value = p ? p.kimlik : -10; }
/** Pencereden geri çekilip uçuştan önceki yörüngeye döner. */
export function disaDon({ sure = 2.2 } = {}) {
  const d = K.donus || { az: ACILIS.az, el: ACILIS.el, uz: ACILIS.uz, hedef: ACILIS.hedef, fov: ACILIS.fov }; durum.mod = 'ucus'; K.serbest = null; const a = kamera.position.clone(), s = yorunge(new V3(), d.az, d.el, d.uz, d.hedef), p = durum.pencere, g = p ? p.normal.clone() : new V3(0, 0, 1).applyQuaternion(kamera.quaternion);
  const q0 = kamera.quaternion.clone(), q1 = bak(new THREE.Quaternion(), s, d.hedef).clone(), yol = new THREE.CubicBezierCurve3(a, a.clone().addScaledVector(g, Math.min(50, a.distanceTo(s) * .25)), a.clone().lerp(s, .6), s), _h = new V3(), _qq = new THREE.Quaternion(), m = p ? p.merkez : d.hedef;
  return new Promise(c => { K.ucus = { t: 0, sure, yol, egri: yumusak, fov0: kamera.fov, fov1: d.fov, n0: kamera.near, n1: 2, bakis: (e, q) => { yol.getPoint(e, _h); bak(_qq, _h, m); q.slerpQuaternions(q0, _qq, Math.min(1, e * 6)); q.slerp(q1, yumusak(sinirla((e - .35) / .65, 0, 1))); }, bitti() { Object.assign(K, { eUz: undefined, az: d.az, el: d.el, uz: d.uz, sAz: d.az, sEl: d.el, sUz: d.uz, bos: 0 }); K.hedef.copy(d.hedef); K.sHedef.copy(d.hedef); U.uAcik.value = -10; durum.pencere = null; durum.mod = 'dis'; on.disarida(); c(); } }; });
}

/* ================================================= pencere seçimi ================================================= */
const ray = new THREE.Raycaster(), isaret = { x: 0, y: 0, basili: false, ic: false, yol: 0, parmak: new Map(), ara: 0 }; let ust = null;
const katAdi = p => p.kat >= 17 && p.tip ? 'PH' + (21 - p.kat) : p.kat + '. Kat';
const tipYaz = p => p.girilir ? '2+1 C · gezilebilir' : p.tip ? p.tip + ' · yakında' : 'yakında';
export const etiketYaz = p => `${p.blok} · ${katAdi(p)} · ${tipYaz(p)}`;          // girilir: "B4 · 14. Kat · 2+1 C · gezilebilir", değilse "B3 · 9. Kat · 1+1 · yakında"
export function pencereBul(px, py) {
  const b = tuval.getBoundingClientRect(); ray.setFromCamera(new V2((px - b.left) / b.width * 2 - 1, -((py - b.top) / b.height) * 2 + 1), kamera); const o = ray.ray.origin, d = ray.ray.direction; let en = null, eu = 1e9;
  for (const l of [pencereler, digerPencereler]) for (const p of l) { const n = p.normal, dn = d.x * n.x + d.y * n.y + d.z * n.z; if (dn > -.06) continue; const m = p.merkez, t = ((m.x - o.x) * n.x + (m.y - o.y) * n.y + (m.z - o.z) * n.z) / dn; if (t < 0 || t > eu) continue; const X = o.x + d.x * t - m.x, Y = o.y + d.y * t - m.y, Z = o.z + d.z * t - m.z; if (Math.abs(Y) > p.boy / 2 + .5) continue; if (Math.abs(X * -n.z + Z * n.x) > p.en / 2 + .3) continue; en = p; eu = t; }
  if (!en) return null;
  for (const k of bloklar) if (blokUzak(k, o, d, 1.6) < eu - 1.5 && !(k.ad === en.blok && !en.tip)) return null;                       // önünde başka bir kütle varsa seçilmez (eğri C gövdesi kendi kutusundan içeride)
  if (ortuUzak(o, d) < eu - 1.5) return null; return en;
}
/** Işının blok kutusuna giriş uzaklığı (değmezse sonsuz). */
function blokUzak(k, o, d, pay = 0) {
    const a = (k.aci || 0) * Math.PI / 180, c = Math.cos(a), s = Math.sin(a), ox = o.x - k.merkez[0], oy = -o.z - k.merkez[1], lx = ox * c + oy * s, ly = -ox * s + oy * c, dx = d.x * c - d.z * s, dy = -d.x * s - d.z * c; let t0 = 0, t1 = 1e9; for (const [p, v, h] of [[lx, dx, k.yari[0] - pay], [ly, dy, k.yari[1] - pay], [o.y - k.yukseklik / 2, d.y, k.yukseklik / 2]]) { const A = (-h - p) / v, B = (h - p) / v; t0 = Math.max(t0, Math.min(A, B)); t1 = Math.min(t1, Math.max(A, B)); } return t0 < t1 ? t0 : 1e9;
}
// blokların önünü kapatan öteki kütleler: çarşı ile komşu gökdelenler (kaba kutular)
let ortuler = null;
function ortuUzak(o, d) { ortuler = ortuler || [{ merkez: [45, -66], yari: [150, 62], yukseklik: 12.4 }, ...Object.values(J.kuleler).map(k => ({ merkez: k.konum, yari: [17, 17], yukseklik: k.yukseklik }))]; return Math.min(...ortuler.map(k => blokUzak(k, o, d))); }
/** İmlecin altındaki blok (duvar ya da cam fark etmez) → ad ya da null. */
export function blokBul(px, py) {
  const b = tuval.getBoundingClientRect(); ray.setFromCamera(new V2((px - b.left) / b.width * 2 - 1, -((py - b.top) / b.height) * 2 + 1), kamera); const o = ray.ray.origin, d = ray.ray.direction; let en = null, eu = ortuUzak(o, d); for (const k of bloklar) { const t = blokUzak(k, o, d, .4); if (t < eu) { eu = t; en = k.ad; } } return en;
}
const GEZILIR = new Set(['B2', 'B4']), blokNes = {};
const pikselBoy = p => p.boy / Math.max(1, kamera.position.distanceTo(p.merkez)) / U.uPix.value * kap.clientHeight / son.ana.height, uzaktan = p => !p.girilir && p.blok !== durum.odak && pikselBoy(p) < 34;
/** Girilebilir dairelerden ekranda en yakını: pencereler arasındaki duvar ve `pay` piksel çevresi de daireye sayılır. */
function daireBul(px, py, pay) {
  const r = kap.getBoundingClientRect(), x = px - r.left, y = py - r.top; let en = null, eu = 1e9; for (const p of pencereler) { if (!p.girilir || !yuzuDonuk(p)) continue; const k = ekranKutu(p, r.width, r.height); if (!k) continue; const d = Math.hypot(Math.max(k[0] - x, 0, x - k[2]), Math.max(k[1] - y, 0, y - k[3])); if (d < eu) { eu = d; en = p; } }
  return en && eu <= Math.min(pay, Math.max(pay > 12 ? pay : 0, pikselBoy(en) * .35)) && acikta(en) ? en : null;
}
const imlecte = (x, y, pay = 10) => { const p = pencereBul(x, y) || daireBul(x, y, pay); if (p && !uzaktan(p)) return p; const b = p ? p.blok : blokBul(x, y); return b && b !== durum.odak ? blokNes[b] || (blokNes[b] = { blok: b, girilir: false }) : null; };      // pencere yoksa blok adı
/** Girilebilir pencerenin dairesi: aynı daireYeri nesnesini taşıyan beş pencere. Girilmeyen pencerede null. */
export const dairePencereleri = p => p?.girilir && p.daireYeri ? pencereler.filter(q => q.daireYeri === p.daireYeri) : null;
const katKod = p => Math.floor((p.merkez.y - p.boy / 2) / 3.3 + .5) + (p.merkez.x > 0 ? 100 : 0);      // CAM_FS içindeki katKod ile aynı
function uzerine(p) {
  if (!p && sabit && durum.mod === 'dis' && !K.serbest) p = sabit; if (p === ust) return; if (p) { const l = dairePencereleri(p); if (!l || l !== durum.daire && l[0] !== durum.daire?.[0]) durum.daire = l; } else durum.daire = null; ust = p; if (p && !p.normal) { U.uSecili.value = U.uSecKat.value = -10; } else if (p) { U.uSecili.value = p.girilir ? -10 : p.kimlik; U.uSecKat.value = p.girilir ? katKod(p) : -10; U.uSecYer.value.set(p.merkez.x, p.merkez.y, p.merkez.z, p.girilir ? p.en : -1); } if (tuval) tuval.style.cursor = p && (p.girilir || !p.normal || p.blok !== durum.odak) ? 'pointer' : isaret.basili ? 'grabbing' : 'grab'; if (etiket) { etiket.style.opacity = p ? 1 : 0; if (p) etiket.innerHTML = p.normal ? `<b>${p.blok} · ${katAdi(p)}</b><span>${tipYaz(p)}</span>` : `<b>${p.blok}</b><span>${GEZILIR.has(p.blok) ? '2+1 C · gezilebilir' : 'yakında'}</span>`; } on.uzerinde(p && p.normal ? p : null);
}
/* daire etiketi: çerçevelerin yanında, camları en az örten yer; ince çizgi en yakın çerçeveye bağlar */
const ekranKutu = (p, w, h) => { let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9; for (const [a, b] of [[-1, -1], [1, 1], [-1, 1], [1, -1]]) { _a.set(-p.normal.z * a * p.en / 2, b * p.boy / 2, p.normal.x * a * p.en / 2).add(p.merkez).project(kamera); if (_a.z > 1) return null; const x = (_a.x * .5 + .5) * w, y = (-_a.y * .5 + .5) * h; x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); } return [x0, y0, x1, y1]; };
const yuzuDonuk = p => _b.copy(kamera.position).sub(p.merkez).dot(p.normal) > 0;
/** Sayfanın görünen yazı ve düğmelerinin ekran kutuları (logo, dip not, bildirim dahil). 10 karede bir okunur. */
const engel = { l: [], kare: -99 };
function engeller() {
  if (durum.kare - engel.kare < 10) return engel.l; const kr = kap.getBoundingClientRect(); engel.kare = durum.kare; engel.l = []; const ara = document.createRange();      // başlıkta kutunun değil yazının kendisinin yeri
  for (const e of document.querySelectorAll('h1,h2,p,button,a,.alt,.marka,.yukleme,.kat-secici')) { if (kap.contains(e) || e.checkVisibility && !e.checkVisibility({ opacityProperty: true, visibilityProperty: true })) continue; let q; if (/^(H1|H2|P)$/.test(e.tagName)) { ara.selectNodeContents(e); q = ara.getBoundingClientRect(); } else q = e.getBoundingClientRect(); if (q.width && q.height) engel.l.push([q.left - kr.left - 6, q.top - kr.top - 6, q.right - kr.left + 6, q.bottom - kr.top + 6]); }
  return engel.l;
}
/** Etiketi logo ve üst düğmenin altına, alttaki yazıların üstüne kaydırır. */
function yaziyaDegme(x, y, g, b, h) { y = sinirla(y, 8, h - b - 8); for (let i = 0; i < 4; i++) { const k = engeller().find(k => x < k[2] && x + g > k[0] && y < k[3] && y + b > k[1]); if (!k) break; y = k[1] < 90 ? k[3] + 2 : Math.max(8, k[1] - b - 2); } return y; }
const etYer = { daire: null, yan: 1, ara: 14, dy: 0, kare: 0 };
function daireEtiketi(w, h) {
  const g = etiket.offsetWidth, b = etiket.offsetHeight, l = durum.daire.filter(yuzuDonuk).map(p => ekranKutu(p, w, h)).filter(k => k && k[2] > 0 && k[0] < w); if (etYer.acikKare === undefined || etYer.kim !== durum.daire || durum.kare - etYer.acikKare > 8) { etYer.kim = durum.daire; etYer.acikKare = durum.kare; etYer.acik = durum.daire.some(p => yuzuDonuk(p) && acikta(p)); }
  etiket.style.opacity = l.length && etYer.acik ? 1 : 0; if (!l.length) return;      // seçili daire arkada ya da örtülüyse etiketi görünmez
  const sag = l.reduce((a, k) => k[2] > a[2] ? k : a), sol = l.reduce((a, k) => k[0] < a[0] ? k : a), yer = (yan, ara, dy) => { const k = yan > 0 ? sag : sol; return [sinirla(yan > 0 ? k[2] + ara : k[0] - ara - g, 8, w - g - 8), sinirla((k[1] + k[3]) / 2 - b / 2 + dy, 8, h - b - 8)]; };
  if (etYer.daire !== durum.daire || durum.kare - etYer.kare > 20) {                                     // yer seçimi: seçim değişince, sonra 20 karede bir (kamera dönerken)
    const cam = []; for (const q of [pencereler, digerPencereler]) for (const p of q) { if (!yuzuDonuk(p)) continue; const k = ekranKutu(p, w, h); if (k && k[2] > 0 && k[0] < w && k[3] > 0 && k[1] < h) cam.push([k, durum.daire.includes(p) ? 5 : p.blok === durum.daire[0].blok ? 1 : .15]); }
    for (const k of engeller()) cam.push([k, 6]);      // sayfanın kendi yazıları, bildirimi ve düğmeleri de engeldir
    const puan = (yan, ara, dy) => { const [x, y] = yer(yan, ara, dy); let t = ara / 700 + Math.abs(dy) / 900; for (const [k, a] of cam) t += a * Math.max(0, Math.min(k[2] + 3, x + g) - Math.max(k[0] - 3, x)) * Math.max(0, Math.min(k[3] + 3, y + b) - Math.max(k[1] - 3, y)) / (g * b); return t; };
    let en = etYer.daire === durum.daire ? puan(etYer.yan, etYer.ara, etYer.dy) - .12 : 1e9; for (const yan of [1, -1]) for (let ara = 14; ara <= Math.min(260, w * .4); ara += 12) for (const dy of [0, -10, 10, -22, 22, -48, 48, -80, -120]) { const t = puan(yan, ara, dy); if (t < en) { en = t; Object.assign(etYer, { yan, ara, dy }); } }
    etYer.daire = durum.daire; etYer.kare = durum.kare;
  }
  const [x, y0] = yer(etYer.yan, etYer.ara, etYer.dy), y = yaziyaDegme(x, y0, g, b, h), k = etYer.yan > 0 ? sag : sol, bosluk = etYer.yan > 0 ? x - k[2] : k[0] - x - g; etiket.classList.toggle('solda', etYer.yan < 0); const dy = (k[1] + k[3]) / 2 - y - b / 2, dx = Math.max(0, bosluk - 3), duz = Math.abs(dy) < (k[3] - k[1]) / 2; etiket.style.setProperty('--ara', Math.round(duz ? dx : dx < 6 ? 0 : Math.hypot(dx, dy)) + 'px'); etiket.style.setProperty('--ac', (duz ? 0 : Math.atan2(etYer.yan > 0 ? -dy : dy, dx) * 57.2958).toFixed(1) + 'deg'); etiket.style.transform = `translate(${Math.round(x)}px, ${Math.round(y)}px)`;
}
function etiketYerlestir() {
  if (!ust || !etiket) return; const w = kap.clientWidth, h = kap.clientHeight, g = etiket.offsetWidth; let x, y;
  etiket.classList.toggle('daire', !!durum.daire); if (durum.daire) { daireEtiketi(w, h); return; }
  { if (!ust.normal) { const m = bloklar.find(k => k.ad === ust.blok); _a.set(m.merkez[0], m.yukseklik + 5, -m.merkez[1]); } else _a.copy(ust.merkez).addScaledVector(ust.normal, 1.4); _a.project(kamera); x = (_a.x * .5 + .5) * w; y = (-_a.y * .5 + .5) * h - 40; x = ust.normal ? x + 18 : x - g / 2; }
  x = sinirla(x, 8, w - g - 8); y = yaziyaDegme(x, y, g, etiket.offsetHeight, h);
  etiket.style.transform = `translate(${Math.round(x)}px, ${Math.round(y)}px)`;
}
/* gezilebilir daire işaretleri: köşede nefes alan nokta, çatının üstüne çıkan ince çizgi, küçük yazı */
let isaretler = [];
function isaretKur() {
  isaretler = ['B4', 'B2'].map(ad => { const p = pencereler.find(q => q.blok === ad && q.kat === 14 && q.planPencere === 'salon_guney'), d = document.createElement('button'); d.type = 'button'; d.className = 'dis-isaret'; d.setAttribute('aria-label', ad + ' bloğunda gezilebilir daire: yaklaş'); d.innerHTML = `<i></i><s></s><span>${ad} · gezilebilir</span>`; d.addEventListener('click', () => { if (durum.odak !== ad) odakla(ad); tuval.focus({ preventScroll: true }); }); d.addEventListener('pointerdown', o => { bas(o); isaret.kule = ad; }); d.addEventListener('wheel', teker, { passive: false }); kap.appendChild(d); return { ad, d, yer: p.merkez.clone().add(new V3(-1.9, -7.4, .5)), blok: bloklar.find(k => k.ad === ad), g: -1 }; });
}
function isaretYerlestir() {
  const w = kap.clientWidth, h = kap.clientHeight; let once = null;
  for (const i of isaretler) {
    const u = kamera.position.distanceTo(i.yer); let g = durum.mod === 'dis' && !K.serbest && durum.odak !== i.ad && !(ust?.girilir && ust.blok === i.ad) && u > 100 ? 1 : 0, x = 0, y = 0;
    if (g) { _b.copy(i.yer).sub(kamera.position).divideScalar(u); if (Math.min(ortuUzak(kamera.position, _b), ...bloklar.map(k => blokUzak(k, kamera.position, _b, k.ad === i.ad ? .5 : -1.3))) < u - 2.5) g = 0; }
    _a.copy(i.yer).project(kamera); x = (_a.x * .5 + .5) * w; y = (-_a.y * .5 + .5) * h; if (_a.z > 1 || x < 14 || x > w - 14 || y < 60 || y > h - 40 || g && engeller().some(e => x > e[0] && x < e[2] && y > e[1] && y < e[3])) g = 0;
    if (g !== i.g) { i.g = g; i.d.classList.toggle('gorun', !!g); if (!g) i.d.style.transform = ''; } if (!g) continue;
    const g1 = i.en || (i.en = i.d.lastChild.offsetWidth + 47); let sag = x < g1 + 4; const k = [sag ? x + 40 : x - g1, y - 46, sag ? x + g1 : x - 40, y - 16]; let ust2 = !!once && k[0] < once[2] && k[2] > once[0] && k[1] < once[3] && k[3] > once[1]; if (ust2 && !sag && x + g1 < w - 4) { sag = true; k[0] = x + 40; k[2] = x + g1; ust2 = k[0] < once[2] && k[2] > once[0] && k[1] < once[3] && k[3] > once[1]; } if (ust2) { k[1] -= 34; k[3] -= 34; }      // iki yazı üst üste gelecekse ikincisi yükselir
    i.d.style.transform = `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px)`; i.d.classList.toggle('yuksek', ust2); i.d.classList.toggle('sag', sag); once = k;
  }
}
let bas, teker;      // işaretlerin üstünde de sürükleme ve tekerlek çalışsın diye ortak
function olaylar() {
  const e = tuval, k = isaret; e.style.touchAction = 'none'; e.style.cursor = 'grab';
  // k.tik: bu dokunuş hâlâ "tıklama" sayılabilir mi (tek parmak, birincil düğme, 6 px'ten az kayma, iptal edilmemiş)
  bas = o => { k.kule = null; if (o.pointerType === 'mouse' && o.button !== 0) return; k.tik = k.parmak.size === 0; if (k.tik) k.yol = 0; k.basili = true; k.x = o.clientX; k.y = o.clientY; k.parmak.set(o.pointerId, [o.clientX, o.clientY]); try { e.setPointerCapture(o.pointerId); } catch {} K.bos = 0; }; e.addEventListener('pointerdown', bas);
  e.addEventListener('pointermove', o => { k.ic = o.pointerType !== 'touch'; if (k.basili && durum.mod === 'dis') { K.bos = 0; const p = k.parmak.get(o.pointerId); if (!p) return; if (k.parmak.size === 2) { const q = [...k.parmak.entries()].find(a => a[0] !== o.pointerId)[1], a = Math.hypot(p[0] - q[0], p[1] - q[1]), b = Math.hypot(o.clientX - q[0], o.clientY - q[1]); yakinlas(a / Math.max(b, 1), (q[0] + o.clientX) / 2, (q[1] + o.clientY) / 2); } else if (k.parmak.size === 1) { const dx = o.clientX - p[0], dy = o.clientY - p[1]; k.yol += Math.abs(dx) + Math.abs(dy); if (k.yol > 5) dokun(); K.sAz -= dx * .0032; K.sEl = sinirla(K.sEl + dy * .0024, -.06, 1.05); } p[0] = o.clientX; p[1] = o.clientY; if (k.yol > 5) uzerine(null); } k.x = o.clientX; k.y = o.clientY; });
  let kapa = 0; const birak = o => {
    if (!k.parmak.delete(o.pointerId)) return; const tik = k.tik && o.type === 'pointerup' && o.button === 0 && k.parmak.size === 0 && k.yol < 6; k.basili = k.parmak.size > 0; if (o.type !== 'pointerup') k.tik = false; if (!k.basili) K.bos = 0;
    if (!tik || durum.mod !== 'dis' || !durum.secilebilir) return; if (k.kule) { const ad = k.kule; k.kule = null; if (durum.odak !== ad) odakla(ad); return; } const parmak = o.pointerType === 'touch'; let p = imlecte(o.clientX, o.clientY, parmak ? 22 : 10); if (!p) return; if (parmak && p.girilir && pikselBoy(p) < 20) p = { blok: p.blok };
    if (!p.normal) { odakla(p.blok); return; }                                       // uzaktan: önce bloğa yaklaş; pencereler yakında tek tek seçilir
    // dokunuş: ilk dokunuş seçer, aynı daireye ikinci dokunuş girer (çift dokunma kazası sayılmaz)
    if (parmak && p.girilir && ayar.dokunSec) { const q = asil(dairePencereleri(p)), t = performance.now(); if (q !== dokunulan || t - dokunAn < 400) { if (q !== dokunulan) dokunAn = t; dokunulan = q; sec(q, { kamera: durum.odak !== q.blok || yazialti(q) }); return; } }
    if (p.girilir) { on.pencere(p); if (ayar.otomatikUcus !== false) ucPencereye(p); } else { on.yakinda(p); if (o.pointerType === 'touch') { uzerine(p); clearTimeout(kapa); kapa = setTimeout(() => { if (ust === p) uzerine(null); }, 2400); } } };   // girilmeyen daire: yalnız etiketi görünür
  for (const t of ['pointerup', 'pointercancel', 'lostpointercapture']) e.addEventListener(t, birak); e.addEventListener('pointerleave', o => { k.ic = false; if (o.pointerType !== 'touch') uzerine(null); });
  e.addEventListener('wheel', teker = o => { o.preventDefault(); if (durum.mod !== 'dis') return; yakinlas(Math.exp(o.deltaY * .0011), o.clientX, o.clientY); }, { passive: false });
  // klavye (dış görünümün tek sahibi): oklar yörüngeyi çevirir, + / - yaklaşır, Home açılış bakışına döner, Esc odağı bırakır, Enter (yalnız tuval odaktayken) önerilen daireye girer
  addEventListener('keydown', o => {
    if (durum.mod !== 'dis' || o.defaultPrevented || o.ctrlKey || o.metaKey || o.altKey) return; const t = o.key, y = o.shiftKey ? 2.5 : 1;
    if (t === 'Escape') { if (durum.odak) { o.preventDefault(); odakla(null); } return; }
    if (o.target?.closest?.('button,a,input,textarea,select,[contenteditable]')) return; if (/^(Arrow|\+$|=$|-$|_$)/.test(t)) dokun();
    if (t === 'ArrowLeft') K.sAz -= .07 * y; else if (t === 'ArrowRight') K.sAz += .07 * y; else if (t === 'ArrowUp') K.sEl = sinirla(K.sEl + .05 * y, -.06, 1.05); else if (t === 'ArrowDown') K.sEl = sinirla(K.sEl - .05 * y, -.06, 1.05); else if (t === '+' || t === '=') yakinlas(.88); else if (t === '-' || t === '_') yakinlas(1 / .88);
    else if (t === 'Home') { durum.odak = durum.odak || ' '; odakla(null); } else if (t === 'Enter' && o.target === e && !o.repeat && durum.secilebilir && oneriPencere) { const q = sabit || durum.odak && pencereler.find(w => w.girilir && w.blok === durum.odak && w.kat === 14 && w.planPencere === 'salon_guney') || durum.oneri || oneriPencere; on.pencere(q); if (ayar.otomatikUcus !== false) ucPencereye(q); } else return;
    o.preventDefault(); K.bos = 0; });
}

/* ================================================= döngü ve dış arayüz ================================================= */
export function ciz(dt = 1 / 60) {
  if (!durum.hazir) return; dt = Math.min(dt, .1); saat += dt; U.uZaman.value = saat % 3600; kameraIlerle(dt);
  U.uVurgu.value += ((durum.mod === 'dis' || K.serbest ? 1 : 0) - U.uVurgu.value) * (1 - Math.exp(-dt * 2.2));                 // çerçeve ışığı uçuşta söner
  if (durum.mod === 'dis' && isaret.ic && !isaret.basili && !K.gecis && durum.secilebilir) uzerine(imlecte(isaret.x, isaret.y)); U.uSeciliGuc.value += ((ust ? 1 : 0) - U.uSeciliGuc.value) * (1 - Math.exp(-dt * 12)); if (!ust && U.uSeciliGuc.value < .01) U.uSecili.value = U.uSecKat.value = -10;
  { const s = U.uAcikSon.value, a = U.uAcik.value; if (a >= 0) { const p = pencereler[a], n = p ? katKod(p) : -10; if (s.x !== n) s.set(n, 0); }      // seçim daire düzeyinde: aynı katın bütün pencereleri birlikte açılır
     s.y = sinirla(s.y + (a >= 0 ? 1 : -1) * dt / .7, 0, 1); } etiketYerlestir(); isaretYerlestir(); resmet(); durum.kare++;
}
/** Piksel oranı üst sınırı: güncel ekran oranı, `kur({ oran })` verildiyse onunla; verilmediyse 1,5 ile sınırlı (masaüstünde küçük tuvalde, örneğin %200 yakınlaştırmada, 1,6 milyon piksele kadar 2). */
let oranSinir = 0; function tavanBul(w, h) { return Math.min(devicePixelRatio || 1, oranSinir || (matchMedia('(pointer: coarse)').matches ? 1.5 : sinirla(Math.sqrt(1.6e6 / (w * h)), 1.5, 2))); }
/** Boyutu ve güncel devicePixelRatio'yu okur. durum.oran dışarıdan (uyarlamalı çözünürlük) değiştirilebilir; ekran oranı değişince aynı kısma payı korunur, durum.tavan aşılmaz. */
export function boyutla() { const w = kap.clientWidth || innerWidth, h = kap.clientHeight || innerHeight, tv = tavanBul(w, h); if (tv !== durum.tavan) { durum.oran *= tv / durum.tavan; durum.tavan = tv; } durum.oran = Math.min(durum.oran, tv); R.setPixelRatio(durum.oran); R.setSize(w, h, false); son.boy(Math.round(w * durum.oran), Math.round(h * durum.oran)); kamera.aspect = w / h; acilisHesapla(w / h); const o = odakOrani(); if (durum.odak && o !== K.oOran) { for (const a of ['uz', 'sUz', 'odakUz']) K[a] *= o / K.oOran; if (K.gecis) K.gecis.b.uz *= o / K.oOran; K.oOran = o; K.eUz = undefined; }      // içerideyken çevrilen ekranda da yörünge yenilenir
  if (!K.dokundu && !durum.odak && !K.gecis && !K.serbest) acilisaKoy(); kamera.updateProjectionMatrix(); }
/** Yapı kabuğunda eksenlere paralel bir kutuyu boşaltır (iç mekân oraya konur). null: kapat. Köşeler sahne ekseninde. */
export function kesKutu(k, k2 = null) { U.uKes2.value.set(...(k2 ? k2[0] : [1e6, 1e6, 1e6])); U.uKes3.value.set(...(k2 ? k2[1] : [1e6, 1e6, 1e6]));   // k2: isteğe bağlı ikinci kutu
  U.uKes0.value.set(...(k ? k[0] : [1e6, 1e6, 1e6])); U.uKes1.value.set(...(k ? k[1] : [1e6, 1e6, 1e6])); }
/** Pencereye oturan yerel eksen → sahne: x = camın sağı (dışarıdan bakınca), y = yukarı, z = dışarı; başlangıç camın alt orta noktası. */
export const pencereMatrisi = p => new THREE.Matrix4().makeBasis(new V3().crossVectors(new V3(0, 1, 0), p.normal), new V3(0, 1, 0), p.normal).setPosition(p.merkez.x, p.merkez.y - p.boy / 2, p.merkez.z);
export const blokGoster = (ad, v) => { if (kahraman[ad]) kahraman[ad].visible = v; };
export const disGoster = v => { if (disGrup) disGrup.visible = v; };
export const cizici = () => R;

let dongu = 0;
export async function kur(kapsayici, { otomatik = true, oran } = {}) {
  kap = kapsayici; if (getComputedStyle(kap).position === 'static') kap.style.position = 'relative'; kap.style.overflow = 'clip'; tuval = document.createElement('canvas'); tuval.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;display:block'; tuval.tabIndex = 0; tuval.className = 'dis-tuval'; tuval.setAttribute('role', 'application'); tuval.setAttribute('aria-label', "City's Residences yerleşkesinin üç boyutlu görünümü. Ok tuşlarıyla çevresinde dönün, artı ve eksi ile yaklaşıp uzaklaşın, Home ile başa dönün, Enter ile önerilen daireye girin."); kap.appendChild(tuval);
  etiket = document.createElement('div'); etiket.className = 'dis-etiket'; etiket.style.cssText = 'position:absolute;left:0;top:0;pointer-events:none;opacity:0;transition:opacity .18s;display:flex;gap:10px;align-items:baseline;white-space:nowrap;padding:8px 13px;border-radius:7px;background:rgba(22,28,36,.72);backdrop-filter:blur(10px);color:#f3eee6;font:500 13px/1.2 ui-sans-serif,system-ui,sans-serif;letter-spacing:.01em;box-shadow:0 0 0 1px rgba(255,255,255,.09)'; kap.appendChild(etiket);
  const st = document.createElement('style'); st.id = 'dis-stil'; st.textContent = '.dis-etiket{z-index:3}.dis-etiket b{font-weight:600}.dis-etiket span{opacity:.72;font-weight:400}.dis-etiket.daire{flex-direction:column;gap:2px!important;padding:6px 11px 7px!important}.dis-etiket.daire::before{content:"";position:absolute;top:50%;right:100%;width:var(--ara,0);height:1px;background:rgba(240,200,138,.85);transform-origin:100% 50%;transform:rotate(var(--ac,0deg))}.dis-etiket.daire.solda::before{right:auto;left:100%;transform-origin:0 50%}'
    + '.dis-isaret{position:absolute;left:0;top:0;width:0;height:0;padding:0;border:0;background:none;color:#f3efe8;font:500 12.5px/1 ui-sans-serif,system-ui,sans-serif;letter-spacing:.05em;cursor:pointer;opacity:0;visibility:hidden;transition:opacity .5s,visibility .5s;-webkit-tap-highlight-color:transparent}.dis-isaret.gorun{opacity:1;visibility:visible}'
    + '.dis-isaret::before{content:"";position:absolute;left:-22px;top:-22px;width:44px;height:44px;border-radius:50%}.dis-isaret i{position:absolute;left:-3.5px;top:-3.5px;width:7px;height:7px;border-radius:50%;background:#f0c88a;box-shadow:0 0 0 1px rgba(20,14,8,.35),0 0 10px rgba(240,200,138,.65)}.dis-isaret i::after{content:"";position:absolute;inset:-7px;border:1px solid #f0c88a;border-radius:50%;opacity:.4;animation:dis-nefes 6.5s ease-in-out infinite}'
    + '.dis-isaret s{position:absolute;right:0;top:-.5px;width:52px;height:1px;transform-origin:100% 50%;transform:rotate(34deg);background:linear-gradient(to left,rgba(240,200,138,0) 7px,rgba(240,200,138,.95) 7px)}.dis-isaret span{position:absolute;right:43px;bottom:18px;padding:6px 9px 6px;white-space:nowrap;border-radius:3px;border-right:1px solid #f0c88a;background:rgba(10,14,20,.62);transition:color .2s}.dis-isaret.sag s{right:auto;left:0;transform-origin:0 50%;transform:rotate(-34deg);background:linear-gradient(to right,rgba(240,200,138,0) 7px,rgba(240,200,138,.95) 7px)}.dis-isaret.sag span{right:auto;left:43px;border-right:0;border-left:1px solid #f0c88a}.dis-isaret:hover span{color:#f0c88a}'
    + '.dis-isaret.yuksek s{width:78px;transform:rotate(56deg)}.dis-isaret.yuksek span{bottom:52px}.dis-isaret.yuksek.sag s{transform:rotate(-56deg)}.dis-isaret:focus{outline:none}.dis-isaret:focus-visible i{outline:2px solid #f0c88a;outline-offset:6px}@keyframes dis-nefes{0%,100%{transform:scale(.72);opacity:.55}50%{transform:scale(1.12);opacity:.2}}@media (prefers-reduced-motion:reduce){.dis-isaret i::after{animation:none}}'; kap.appendChild(st);
  R = new THREE.WebGLRenderer({ canvas: tuval, antialias: false, powerPreference: 'high-performance', depth: false, stencil: false }); R.autoClear = false; R.setClearColor(0x05070a, 1); R.info.autoReset = true; oranSinir = oran || 0; durum.oran = durum.tavan = tavanBul(kap.clientWidth || innerWidth, kap.clientHeight || innerHeight);
  sonIslem(); boyutla(); gokKur(); await yukle(); olaylar(); isaretKur(); new ResizeObserver(boyutla).observe(kap); durum.hazir = true; K.bos = 0; kameraIlerle(0); resmet(); on.ilerleme(1); on.hazir();
  if (otomatik) { let o = performance.now(); const f = t => { dongu = requestAnimationFrame(f); ciz((t - o) / 1000); o = t; }; dongu = requestAnimationFrame(f); }
  return API;
}
export const durdur = () => cancelAnimationFrame(dongu);
const API = { kur, on, sahne, kamera, durum, ayar, ciz, durdur, boyutla, odakla, sec, yaklas, yorungePozu, blokBul, ucPencereye, ucusKipi, disaDon, kameraAyarla, yorungeAyarla, pencereBul, pencereMatrisi, etiketYaz, dairePencereleri, kesKutu, blokGoster, disGoster, yerleskeden, yerleskeye, cizici, get pencereler() { return pencereler; }, get digerPencereler() { return digerPencereler; }, get bloklar() { return bloklar; }, get oneriPencere() { return oneriPencere; }, _K: K, _U: U };
window.CRV2_DIS = API; export default API;
