// City's Residences v2 · kat seçici ve yakınlaşma düğmeleri. Kendi DOM'unu ve stilini kurar; sahneyle yalnız dis.js arayüzü üzerinden konuşur.
//   kurSecim({ D, gir, kapsayici, dugme })   D: dis.js · gir(pencere): daireye girer · kapsayici: başlığın durduğu .davet · dugme: var olan "gir" düğmesi (seçicinin içine alınır)
// Seçimin tek sahibi dis.js'tir (D.sec / D.durum.secili / D.on.secim); burada yalnız gösterilir.
const KATLAR = [7, 16], TIP = '2+1 C', ALAN = '<span class="net">Net </span>83,19 m²';
const STIL = `
.kat-secici{pointer-events:auto;display:flex;align-items:center;gap:12px;margin-top:20px;width:max-content;max-width:100%;color:var(--kagit,#f3efe8);font:500 1rem/1.1 var(--govde,system-ui,sans-serif)}
.kat-secici button{-webkit-tap-highlight-color:transparent;touch-action:manipulation}
.kat-secici .kutu,.yakinlik{display:flex;align-items:stretch;background:rgba(14,18,24,.62);border:1px solid rgba(243,239,232,.24);border-radius:999px;backdrop-filter:blur(14px);-webkit-backdrop-filter:blur(14px)}
.kat-secici .kutu button,.yakinlik button{appearance:none;border:0;background:none;color:inherit;font:inherit;cursor:pointer;min-width:48px;height:48px;padding:0;border-radius:999px;transition:background .2s,color .2s}
.kat-secici .blok button{min-width:52px;color:rgba(243,239,232,.82)}
.kat-secici .blok button[aria-pressed=true]{background:var(--sicak,#f0c88a);color:#17120b;font-weight:600}
.kat-secici .kat{align-items:center}
.kat-secici .deger{min-width:5.2em;height:48px;display:flex;align-items:center;justify-content:center;font-variant-numeric:tabular-nums;font-weight:600;cursor:default;border-radius:10px;touch-action:none;user-select:none;-webkit-user-select:none}
.kat-secici .kat button,.yakinlik button{font-size:1.45rem;font-weight:400;line-height:1}
.kat-secici .kutu button:not([aria-pressed=true]):not([aria-disabled=true]):hover,.yakinlik button:not([aria-disabled=true]):hover{background:rgba(243,239,232,.14)}
.kat-secici [aria-disabled=true],.yakinlik [aria-disabled=true]{opacity:.34;cursor:default}
.kat-secici .bilgi{font-size:.92rem;line-height:1.35;font-weight:400;color:var(--kagit-soluk,rgba(243,239,232,.86));white-space:nowrap;text-shadow:0 1px 10px rgba(0,0,0,.7)}
.kat-secici .bilgi b{display:block;font-weight:600;color:var(--kagit,#f3efe8)}
.kat-secici .gir{margin:0;min-height:50px;padding:0 24px;font-size:1rem;font-weight:600;background:var(--sicak,#f0c88a);border-color:var(--sicak,#f0c88a);color:#17120b}
.kat-secici .gir span{color:inherit}.kat-secici .gir .hangi{display:none}.kat-secici .gir .ad,.kat-secici .gir .hangi{margin:0;transform:none}
.kat-secici .gir:hover{background:#f7d6a2;border-color:#f7d6a2}
.kat-secici.belirgin .gir{animation:secim-belir .9s ease}
@keyframes secim-belir{0%{box-shadow:0 0 0 0 rgba(240,200,138,.6)}100%{box-shadow:0 0 0 14px rgba(240,200,138,0)}}
.kat-secici :focus-visible,.yakinlik :focus-visible{outline:2px solid var(--sicak,#f0c88a);outline-offset:3px}
.kat-secici .blok button[aria-pressed=true]:focus-visible,.kat-secici .gir:focus-visible{outline-color:#fffaf0}
.yakinlik{position:fixed;z-index:4;flex-direction:column;right:clamp(18px,3vw,40px);bottom:clamp(54px,9vh,96px);border-radius:26px;color:var(--kagit,#f3efe8);font:400 1rem/1 var(--govde,system-ui,sans-serif);transition:opacity .5s ease}
.yakinlik button:first-child{border-radius:26px 26px 8px 8px}.yakinlik button:last-child{border-radius:8px 8px 26px 26px}
.yakinlik i{height:1px;margin:0 12px;background:rgba(243,239,232,.2)}
body:not([data-durum="dis"]) .yakinlik{opacity:0;visibility:hidden;pointer-events:none}
.secim-gizli{position:absolute;width:1px;height:1px;overflow:hidden;clip-path:inset(50%);white-space:nowrap}
.kat-secici .alti{display:flex;align-items:center;gap:14px}
@media (max-width:640px){
  .davet:has(.kat-secici){right:18px;max-width:none}.davet:has(.kat-secici)>h1,.davet:has(.kat-secici)>p{max-width:calc(100% - 62px)}
  .kat-secici{display:grid;grid-template-columns:auto 1fr;gap:10px;width:100%;margin-top:16px}
  .kat-secici .kat{justify-content:space-between}.kat-secici .deger{flex:1;min-width:0}
  .kat-secici .alti{grid-column:1/-1}.kat-secici .bilgi{padding-left:4px}.kat-secici .gir{flex:1;padding:0 10px;white-space:nowrap}
  .kat-secici .bilgi b{display:none}.kat-secici .gir .hangi{display:inline}.davet.gezilir>p{display:none}
}
@media (max-width:640px) and (max-height:700px){.davet:has(.kat-secici)>p{display:none}}
@media (max-width:350px){.kat-secici .net{display:none}.kat-secici .alti{gap:8px}.kat-secici .bilgi{font-size:.84rem;padding-left:0}.kat-secici .gir{font-size:.92rem;padding:0 6px}.kat-secici .blok button{min-width:46px}.kat-secici .kat button{min-width:44px}}
@media (max-height:480px) and (min-width:641px){.kat-secici{margin-top:12px;gap:8px}.kat-secici .bilgi{font-size:.86rem}.kat-secici .gir{padding:0 18px}.kat-secici .blok button{min-width:46px}.kat-secici .kat button{min-width:44px}.kat-secici .deger{min-width:4.6em}}
@media (prefers-reduced-motion:reduce){.kat-secici.belirgin .gir{animation:none}}`;

export function kurSecim({ D, gir, kapsayici = document.querySelector('.davet'), dugme = document.getElementById('gir') }) {
  const st = document.createElement('style'); st.id = 'secim-stil'; st.textContent = STIL; document.head.append(st);
  const daire = (blok, kat) => D.pencereler.find((p) => p.girilir && p.blok === blok && p.kat === kat && p.planPencere === 'salon_guney');
  const ilk = D.oneriPencere?.girilir ? D.oneriPencere : null, secim = { blok: ilk?.blok ?? 'B4', kat: ilk?.kat ?? 14 }, gor = { ...secim };          // secim: seçili daire · gor: ekranda yazan (imleç bir dairedeyken o)

  const kok = document.createElement('div'); kok.className = 'kat-secici'; kok.setAttribute('role', 'group'); kok.setAttribute('aria-label', 'Daire seç');
  kok.innerHTML = `<div class="kutu blok" role="group" aria-label="Blok"><button type="button" data-blok="B2" aria-label="B2 Blok">B2</button><button type="button" data-blok="B4" aria-label="B4 Blok">B4</button></div>`
    + `<div class="kutu kat"><button type="button" data-adim="-1" tabindex="-1" aria-label="Bir kat aşağı">−</button><div class="deger" role="spinbutton" tabindex="0" aria-label="Kat" aria-valuemin="${KATLAR[0]}" aria-valuemax="${KATLAR[1]}"></div><button type="button" data-adim="1" tabindex="-1" aria-label="Bir kat yukarı">+</button></div>`
    + `<div class="alti"><div class="bilgi"><b></b>${TIP} · ${ALAN}</div></div>`;
  if (!dugme) { dugme = document.createElement('button'); dugme.type = 'button'; dugme.className = 'gir'; dugme.addEventListener('click', () => girilsin()); }
  dugme.innerHTML = '<span class="ad">İçeri gir<span class="hangi"></span></span> <span aria-hidden="true">→</span>'; kok.querySelector('.alti').append(dugme); kapsayici.append(kok);
  const duyuru = document.createElement('div'); duyuru.className = 'secim-gizli'; duyuru.setAttribute('role', 'status'); document.body.append(duyuru);
  const deger = kok.querySelector('.deger'), bilgi = kok.querySelector('.bilgi b'), hangi = dugme.querySelector('.hangi'), bloklar = [...kok.querySelectorAll('[data-blok]')], adimlar = [...kok.querySelectorAll('[data-adim]')];

  function yaz() {
    for (const b of bloklar) b.setAttribute('aria-pressed', String(b.dataset.blok === gor.blok));
    deger.textContent = `${gor.kat}. Kat`; deger.setAttribute('aria-valuenow', gor.kat); deger.setAttribute('aria-valuetext', `${gor.kat}. kat`);
    for (const a of adimlar) a.setAttribute('aria-disabled', String(gor.kat === KATLAR[a.dataset.adim > 0 ? 1 : 0]));
    bilgi.textContent = `${gor.blok} · ${gor.kat}. Kat`; hangi.textContent = `: ${gor.blok}, ${gor.kat}. Kat`; D.durum.oneri = daire(secim.blok, secim.kat); dugme.setAttribute('aria-label', `İçeri gir: ${gor.blok} Blok, ${gor.kat}. kat`);
  }
  let s = 0; const duyur = () => { clearTimeout(s); s = setTimeout(() => { if (document.body.dataset.durum === 'dis') duyuru.textContent = `${secim.blok} Blok, ${secim.kat}. kat seçildi`; }, 350); };          // art arda basışta yalnız son kat okunur; içeride ve uçuşta kabuk duyurur, burası susar
  const goster = (p) => { Object.assign(gor, p ? { blok: p.blok, kat: p.kat } : secim); yaz(); };
  function sec(blok, kat) { kat = Math.max(KATLAR[0], Math.min(KATLAR[1], kat)); const p = daire(blok, kat); if (p) { D.sec(p); duyur(); } }
  const adim = (n) => sec(secim.blok, secim.kat + n);
  const girilsin = () => { const p = daire(secim.blok, secim.kat); if (p) gir(p); };

  kok.addEventListener('click', (e) => {
    const b = e.target.closest('button'); if (!b) return;
    if (b.dataset.blok) sec(b.dataset.blok, secim.kat); else if (b.dataset.adim) adim(+b.dataset.adim);
  });
  // düğmenin kabuktaki eski dinleyicisi (önerilen daire) yerine seçili daireye girilir
  dugme.parentElement.addEventListener('click', (e) => { if (e.target.closest('.gir') === dugme) { e.stopImmediatePropagation(); girilsin(); } }, true);
  deger.addEventListener('keydown', (e) => {
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    const n = { ArrowUp: 1, ArrowRight: 1, '+': 1, '=': 1, ArrowDown: -1, ArrowLeft: -1, '-': -1, PageUp: 3, PageDown: -3, Home: -99, End: 99 }[e.key];
    if (n) { e.preventDefault(); adim(n); } else if (e.key === 'Enter' && !e.repeat) { e.preventDefault(); girilsin(); }
  });

  // sahne → seçici
  const zincir = (ad, f) => { const eski = D.on[ad]; D.on[ad] = (...a) => { eski?.(...a); f(...a); }; };
  zincir('uzerinde', (p) => goster(p?.girilir ? p : null));
  zincir('secim', (p) => { if (p) { const yeni = p.blok !== secim.blok || p.kat !== secim.kat; Object.assign(secim, { blok: p.blok, kat: p.kat }); if (yeni) duyur(); if (D.durum.mod === 'dis' && D.durum.secili) { kok.classList.remove('belirgin'); void kok.offsetWidth; kok.classList.add('belirgin'); } } goster(null); });
  zincir('odak', (ad) => { kapsayici.classList.toggle('gezilir', bloklar.some((b) => b.dataset.blok === ad)); if (bloklar.some((b) => b.dataset.blok === ad) && D.durum.secili?.blok !== ad) { const p = daire(ad, secim.kat); if (p) D.sec(p); } });          // bloğa yaklaşınca seçili kat o blokta gösterilir
  D.ayar.dokunSec = true;

  /* yakınlaşma düğmeleri */
  const yk = document.createElement('div'); yk.className = 'yakinlik'; yk.setAttribute('role', 'group'); yk.setAttribute('aria-label', 'Yakınlaşma');
  yk.innerHTML = '<button type="button" aria-label="Yaklaş">+</button><i></i><button type="button" aria-label="Uzaklaş">−</button>'; kapsayici.after(yk);
  const [yakin, uzak] = yk.querySelectorAll('button');
  const sinir = () => { const [u, a, b] = D.yaklas(); yakin.setAttribute('aria-disabled', String(u <= a * 1.002)); uzak.setAttribute('aria-disabled', String(u >= b * .998)); };
  yakin.addEventListener('click', () => { D.yaklas(1 / 1.4); sinir(); }); uzak.addEventListener('click', () => { D.yaklas(1.4); sinir(); });
  setInterval(() => { if (document.body.dataset.durum === 'dis' && !document.hidden) sinir(); }, 400); sinir();
  // dar ekranda düğmeler seçicinin üstünde, başlığın yanında durur (dip notla ve seçiciyle çakışmaz)
  const yerlestir = () => { yk.style.bottom = innerWidth <= 640 ? `${Math.round(innerHeight - kok.getBoundingClientRect().top + 14)}px` : ''; };
  new ResizeObserver(yerlestir).observe(kapsayici); addEventListener('resize', yerlestir); document.fonts?.ready.then(yerlestir); setTimeout(yerlestir, 900); yerlestir();

  yaz(); return { kok, yakinlik: yk, get secim() { return { ...secim }; }, sec, gir: girilsin };
}
