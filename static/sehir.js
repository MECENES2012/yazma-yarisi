/* Şehrim — 3D kule şehri: isim/şifre, işçi tut, kat inşa et */
"use strict";
const $ = s => document.querySelector(s);
const $$ = s => [...document.querySelectorAll(s)];
const API = "";
const FLOOR_H = 16;
const PALETTE = ["#7c4dff", "#E5199B", "#2f80ed", "#ff7043", "#26a69a",
                 "#ec407a", "#5c6bc0", "#8d6e63", "#ab47bc", "#26c6da"];

const T = {
  token: localStorage.getItem("sh_token") || "",
  state: null,          // son sunucu durumu
  shown: {},            // sahnedeki plot elementleri (name -> el)
  shownShops: {},       // dükkan elementleri (name#i -> el)
  money: 0, income: 0,
  floors: {},           // animasyon için önceki kat sayıları
  timer: null, tick: null,
  rx: -30, ry: 0, px: 0, py: 0, drag: null, auto: true,   // px/py = ekran kaydırması (pan), dönme yok
  ghostCell: null,        // beyaz karenin son ızgara hücresi (bırakma birebir aynı yere)
  placing: false, downPos: null,
  moving: null,          // taşınan dükkân indeksi
  press: null,           // uzun basma zamanlayıcısı
  zoom: 0.4, pinchUsed: false, zoomManual: false,   // açılışta bütün ızgara görünsün
  centerSlot: null,      // kamera şu an hangi parselin üstünde
  tour: false, tourTimer: null, panRaf: null,       // Gez modu + yumuşak kaydırma
  tourDir: 1,         // Gez yönü (+1 ileri, -1 geri)
};

/* ---------------- görünüm ---------------- */
function show(id) {
  $$(".view").forEach(v => v.classList.add("hidden"));
  $(id).classList.remove("hidden");
  const lock = id === "#view-city";   // tam ekran harita — arka sayfa kaymasın
  document.documentElement.style.overflow = lock ? "hidden" : "";
  document.body.style.overflow = lock ? "hidden" : "";
  const hint = $("#scene-hint");      // ipucu sadece şehirde görünsün
  if (hint) hint.classList.toggle("off", id !== "#view-city");
}
function msg(el, t, err) {
  el.textContent = t || "";
  el.classList.toggle("err", !!err);
  if (t) { clearTimeout(el._t); el._t = setTimeout(() => { el.textContent = ""; }, 3500); }
}
const fmt = n => Math.floor(n).toLocaleString("tr");

/* ---------------- kimlik ---------------- */
async function auth(type) {
  const name = $("#sh-name").value.trim();
  const pass = $("#sh-pass").value;
  if (name.length < 2) return msg($("#auth-msg"), "İsim en az 2 harf olsun", true);
  if (pass.length < 4) return msg($("#auth-msg"), "Şifre en az 4 karakter olsun", true);
  let d;
  try {
    const r = await fetch(API + "/api/city/" + type, {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name, pass }),
    });
    d = await r.json();
  } catch (e) { d = { error: "Sunucuya ulaşılamadı" }; }
  if (d.error) return msg($("#auth-msg"), d.error, true);
  T.token = d.token;
  localStorage.setItem("sh_token", T.token);
  enterCity(d);
}
$("#btn-login").onclick = () => auth("login");
$("#btn-register").onclick = () => auth("register");
$("#sh-pass").onkeydown = e => { if (e.key === "Enter") auth("login"); };

function logout() {
  T.token = "";
  localStorage.removeItem("sh_token");
  clearInterval(T.timer); clearInterval(T.tick);
  T.timer = T.tick = null;
  stopTour();
  T.centerSlot = null;
  $("#sh-pass").value = "";
  show("#view-auth");
}

/* ---------------- şehir verisi ---------------- */
async function fetchCity() {
  let d;
  try {
    d = await (await fetch(API + "/api/city?token=" + encodeURIComponent(T.token))).json();
  } catch (e) { return; }
  if (!d.me) { if (T.token) logout(); return; }
  applyState(d);
}

function enterCity(d) {
  applyState(d);
  show("#view-city");
  if (!T.timer) T.timer = setInterval(fetchCity, 2500);
  if (!T.tick) T.tick = setInterval(clientTick, 250);
  T.zoom = 2.2; T.zoomManual = false;        // açılışta daha da yakınlaş
  autoFit();                                 // uzun kule varsa sığdır
  panToLot(mySlot(), true);                  // hemen kendi alanıma git
}

function applyState(d) {
  const prevFloors = { ...(T.state ? Object.fromEntries(T.state.players.map(p => [p.name, p.floors])) : {}) };
  T.state = d;
  T.money = d.me.money;
  T.income = d.me.income;
  renderScene(prevFloors);
  renderPanel();
  renderHUD();
}

/* ----------------3D sahne ---------------- */
/* ---------------- parsel düzeni: herkesin kendi alanı, aralarında yol ---------------- */
const PITCH = 780, LOT = 650;              // parsel adım/boyu → parseller arası 130px yol
const LOT_COLS = 4, LOT_ROWS = 6;          // şehir ızgarası: 4×6 = 24 sabit parsel
const TOTAL_LOTS = LOT_COLS * LOT_ROWS;
const LOT_DX = [-260, -130, 0, 130, 260];  // dükkân hücreleri (5 sütun)
const LOT_DZ = [-130, 0, 130, 260];        // kule sırası (-260) hariç ön satırlar
const TOWER_DZ = -260;                     // kule parselin arka sırasında

function slotPos(slot) {
  return { x: ((slot % LOT_COLS) - (LOT_COLS - 1) / 2) * PITCH + 65,
           z: (Math.floor(slot / LOT_COLS) - (LOT_ROWS - 1) / 2) * PITCH + 65 };
}
function myLot() {
  const me = ((T.state && T.state.players) || []).find(p => p.me);
  if (!me) return null;
  const c = me.pos || [65, 65];
  return { cx: c[0], cz: c[1] };
}
function lotCells() {
  const lot = myLot();
  if (!lot) return [];
  const out = [];
  LOT_DZ.forEach(dz => LOT_DX.forEach(dx => out.push({ x: lot.cx + dx, z: lot.cz + dz })));
  return out;
}
function groundCell(cx, cy) {
  const p = screenToGround(cx, cy);
  const lot = myLot();
  if (!p || !lot) return null;
  // sadece kendi alanında (kule sırası hariç ön kısım)
  if (p.x < lot.cx - LOT / 2 || p.x > lot.cx + LOT / 2 ||
      p.z < lot.cz - 195 || p.z > lot.cz + LOT / 2) return null;
  const taken = new Set();
  const me = (T.state.players || []).find(q => q.me);
  (me.shops || []).forEach(([sx, sz], i) => {
    if (T.moving !== null && i === T.moving) return;   // taşıdığın dükkânın yeri boş sayılır
    taken.add(sx + "," + sz);
  });
  let free = null, near = null;
  lotCells().forEach(c => {
    const d = Math.hypot(c.x - p.x, c.z - p.z);
    if (!near || d < near.d) near = { c, d };
    if (!taken.has(c.x + "," + c.z) && (!free || d < free.d)) free = { c, d };
  });
  return (free || near).c;                // alan dolunca en yakın hücreye üst üste düşer
}

function renderScene(prevFloors) {
  const players = T.state.players;
  const box = $("#plots");
  const names = players.map(p => p.name);
  const gone = Object.keys(T.shown).filter(n => !names.includes(n));
  gone.forEach(n => { T.shown[n].remove(); delete T.shown[n]; delete T.floors[n]; });

  const pos = players.map((p, i) => {
    const c = p.pos || slotPos(p.slot != null ? p.slot : i);
    return { x: c[0], z: c[1] + TOWER_DZ };     // kule parselin arka sırasında
  });
  players.forEach((p, i) => {
    let el = T.shown[p.name];
    if (!el) {
      el = document.createElement("div");
      el.className = "plot";
      el.innerHTML = `
        <div class="base"></div>
        <div class="tower"><div class="face front"></div><div class="face back"></div>
          <div class="face left"></div><div class="face right"></div><div class="cap"></div></div>
        <div class="label"></div>
        <div class="crew"></div>`;
      box.appendChild(el);
      T.shown[p.name] = el;
    }
    el.style.setProperty("--x", pos[i].x + "px");
    el.style.setProperty("--z", pos[i].z + "px");
    el.style.setProperty("--tc", PALETTE[hashCode(p.name) % PALETTE.length]);
    el.classList.toggle("me", !!p.me);

    const h = p.floors * FLOOR_H;
    const tower = el.querySelector(".tower");
    tower.style.setProperty("--h", h + "px");
    tower.classList.toggle("empty", p.floors === 0);
    el.querySelector(".label").textContent = (p.me ? "👑 " : "") + p.name;
    el.style.setProperty("--h", h + "px");   // label/crew için

    const crew = el.querySelector(".crew");
    crew.textContent = "👷×" + p.workers;
    crew.classList.toggle("empty", p.workers === 0);

    // yeni kat animasyonu
    const was = T.floors[p.name];
    if (was !== undefined && p.floors > was) {
      el.classList.remove("grow"); void el.offsetWidth; el.classList.add("grow");
      setTimeout(() => el.classList.remove("grow"), 800);
    }
    T.floors[p.name] = p.floors;
  });

  // ---- dükkanlar (istediği yere kurulan) ----
  const shopKeys = new Set();
  players.forEach(p => (p.shops || []).forEach(([x, z], i) => {
    const key = p.name + "#" + i;
    shopKeys.add(key);
    let el = T.shownShops[key];
    if (!el) {
      el = document.createElement("div");
      el.className = "shop";
      el.innerHTML = `<div class="sbase"></div>
        <div class="sbox"><div class="sface sf-front"></div><div class="sface sf-back"></div>
          <div class="sface sf-left"></div><div class="sface sf-right"></div><div class="sroof"></div></div>
        <div class="ssign">🏪</div>
        <div class="sworkers empty"></div>`;
      box.appendChild(el);
      T.shownShops[key] = el;
    }
    el.style.setProperty("--x", x + "px");
    el.style.setProperty("--z", z + "px");
    el.dataset.i = i;                 // uzun basınca taşımak için
    el.classList.toggle("me", !!p.me);
    // dükkânda çalışan işçiler (sunucu kuralı: dükkân başına 2, sırayla)
    const inside = Math.min(2, Math.max(0, (p.workers || 0) - i * 2));
    const sw = el.querySelector(".sworkers");
    sw.textContent = inside ? "👷×" + inside : "";
    sw.classList.toggle("empty", !inside);
  }));
  Object.keys(T.shownShops).forEach(k => {
    if (!shopKeys.has(k)) { T.shownShops[k].remove(); delete T.shownShops[k]; }
  });

  renderInfra();  // parseller + aradaki yollar
  autoFit();      // kareye sığdır
}

/* parseller (beyaz kesikli çerçeve) ve parseller arası yollar — 24 parsel ÖNCEDEN kurulur */
function renderInfra() {
  let box = $("#infra");
  if (!box) {
    box = document.createElement("div");
    box.id = "infra";
    $("#world").insertBefore(box, $("#plots"));
  }
  if (box.dataset.built) return;           // statik ızgara: bir kez kurulur
  const colX = c => (c - (LOT_COLS - 1) / 2) * PITCH + 65;   // sütun merkezi
  const rowZ = r => (r - (LOT_ROWS - 1) / 2) * PITCH + 65;   // satır merkezi
  let html = "";
  for (let s = 0; s < TOTAL_LOTS; s++) {   // hepsi hazır: 24 parsel
    const c = slotPos(s);
    html += `<div class="lotw" data-s="${s}" style="--x:${c.x}px;--z:${c.z}px"><div class="lot"></div></div>`;
  }
  const h = (LOT_ROWS - 1) * PITCH + LOT + 200;              // dikey yol boyu
  const zc = (rowZ(0) + rowZ(LOT_ROWS - 1)) / 2;
  for (let c = 0; c < LOT_COLS - 1; c++) {                   // sütun arası yollar
    html += `<div class="roadw" style="--x:${colX(c) + PITCH / 2}px;--z:${zc}px">` +
            `<div class="road v" style="width:130px;height:${h}px"></div></div>`;
  }
  const w = (LOT_COLS - 1) * PITCH + LOT + 200;              // yatay yol genişliği
  const xc = (colX(0) + colX(LOT_COLS - 1)) / 2;
  for (let r = 0; r < LOT_ROWS - 1; r++) {                   // satır arası yollar
    html += `<div class="roadw" style="--x:${xc}px;--z:${rowZ(r) + PITCH / 2}px">` +
            `<div class="road h" style="width:${w}px;height:130px"></div></div>`;
  }
  box.innerHTML = html;
  box.dataset.built = "1";
}

/* ---------------- kamera: parsel seçici, oklar, Gez turu ---------------- */
function mySlot() {
  const me = (T.state && T.state.players || []).find(p => p.me);
  return me && me.slot != null ? me.slot : 0;
}
/* kamerayı bir parselin üstüne ortala (yumuşak ya da anında) */
const PERSP = 0.902;                         // applyCam'deki ters perspektif katsayısı
function panToLot(slot, instant) {
  const el = document.querySelector(`#infra .lotw[data-s="${slot}"]`);
  const sc = $("#scene");
  if (!el || !sc) return;
  T.centerSlot = slot;
  const sr = sc.getBoundingClientRect();
  // odak noktası = perspektif merkezi (zoom değişince kaymasın diye)
  const aimX = sr.left + sr.width * 0.5, aimY = sr.top + sr.height * 0.45;
  const pt = () => { const r = el.getBoundingClientRect();   // 0×0 nokta = parselin tam merkezi
                     return { x: r.left, y: r.top }; };
  const target = () => { const p = pt();
    return { tx: T.px + (aimX - p.x) / PERSP, ty: T.py + (aimY - p.y) / PERSP }; };
  /* hata sıfır olana kadar düzelt (perspektif/yuvarlama kalmasın) */
  const settle = passes => {
    let n = 0;
    const fix = () => {
      const t = target();
      T.px = t.tx; T.py = t.ty; applyCam();
      if (++n < passes) T.panRaf = requestAnimationFrame(fix);
    };
    fix();
  };
  if (instant) {
    cancelAnimationFrame(T.panRaf);          // yarım animasyon ortalamayı bozmasın
    settle(6);
    return;
  }
  const t = target();
  animatePan(t.tx, t.ty, 480);
}
function animatePan(tx, ty, ms) {
  cancelAnimationFrame(T.panRaf);
  const sx = T.px, sy = T.py, t0 = performance.now();
  const step = now => {
    const k = Math.min(1, (now - t0) / ms);
    const e = 1 - Math.pow(1 - k, 3);             // yumuşak duruş
    T.px = sx + (tx - sx) * e; T.py = sy + (ty - sy) * e;
    applyCam();
    if (k < 1) T.panRaf = requestAnimationFrame(step);
  };
  T.panRaf = requestAnimationFrame(step);
}
/* oklar: diğer oyuncuların parselleri arasında geç */
function occupiedSlots() {
  return ((T.state && T.state.players) || [])
    .map(p => (p.slot != null ? p.slot : 0)).sort((a, b) => a - b);
}
function neighborSlot(dir) {                 // +1 sağ, -1 sol (sadece dolu parseller)
  const list = occupiedSlots();
  if (!list.length) return null;
  const cur = T.centerSlot != null ? T.centerSlot : mySlot();
  let i = list.indexOf(cur);
  if (i < 0) i = dir > 0 ? 0 : list.length - 1;
  return list[(i + dir + list.length) % list.length];
}
function focusLot(slot) {                    // yakınlaş + parseli ortala
  // zoom asla düşmesin (sadece gerekirse yüksel) — sıçrama/Ufuk kayması olmasın
  T.zoom = Math.max(T.zoom, 2.2);
  T.zoomManual = false;
  T._fitChanged = true;                      // zoom değişti → oturunca yeniden ortala
  autoFit();                                 // uzun kuleler kareye sığsın
  panToLot(slot, false);
}
function stepPlayer(dir) {
  if (T.tour) {                             // Gez açıkken ok = yön değiştir (arkaya git)
    T.tourDir = dir;
    tourBtn();                              // tuşta yön hemen görünsün
    const s = neighborSlot(dir);
    if (s != null) focusLot(s);
    return;
  }
  const s = neighborSlot(dir);
  if (s != null) focusLot(s);
}
function tourBtn() {
  const b = $("#btn-tour");
  if (!b) return;
  if (!T.tour) { b.textContent = "🗺 Gez"; b.classList.remove("on"); return; }
  b.textContent = (T.tourDir < 0 ? "◀ Gez" : "Gez ▶") + " · Dur";
  b.classList.add("on");
}
function stopTour() {
  if (!T.tour) return;
  T.tour = false;
  clearInterval(T.tourTimer);
  tourBtn();
}
function toggleTour() {
  if (T.tour) { stopTour(); return; }
  T.tour = true;
  T.tourDir = 1;
  tourBtn();
  const next = () => {
    if (!T.tour) return;
    const s = neighborSlot(T.tourDir || 1);     // oyuncuların parsellerini sırayla gezer
    if (s != null) focusLot(s);
  };
  next();
  T.tourTimer = setInterval(next, 3000);
}
function hashCode(s) {
  let h = 0;
  for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) >>> 0;
  return h;
}

/* ---------------- panel / HUD ---------------- */
function renderPanel() {
  const me = T.state.me;
  $("#p-name").textContent = "👑 " + me.name;
  $("#p-stat").textContent = `Kat ${me.floors} · İşçi ${me.workers}/${me.worker_cap}`;
  const b = $("#btn-build"), h = $("#btn-hire"), sh = $("#btn-shop");
  b.textContent = `🏗 Kat İnşa Et · ${me.floor_cost}🪙`;
  h.textContent = `👷 İşçi Tut · ${me.worker_cost}🪙`;
  b.disabled = T.money < me.floor_cost;
  h.disabled = T.money < me.worker_cost || me.workers >= me.worker_cap;
  if (T.moving !== null) {
    sh.textContent = "✖ Taşımayı Vazgeç";
    sh.disabled = false;
  } else if (T.placing) {
    sh.textContent = "✖ Yerleştirmeyi Vazgeç";
    sh.disabled = false;
  } else if (me.floors < 3) {
    sh.textContent = `🏪 Dükkan için ${3 - me.floors} kat daha inşa et`;
    sh.disabled = true;
  } else if (me.shops >= me.shop_cap) {
    sh.textContent = "🏪 Dükkan hakkın doldu (her 3 katta 1)";
    sh.disabled = true;
  } else {
    sh.textContent = `🏪 Dükkan Aç · ${me.shop_cost}🪙`;
    sh.disabled = T.money < me.shop_cost;
  }
}
function renderHUD() {
  $("#hud-money").textContent = fmt(T.money);
  $("#hud-income").textContent = String(Math.round(T.income));
  $("#hud-rank").textContent = T.state.me.rank + ". / " + T.state.players.length;
}
function clientTick() {
  if (!T.state || $("#view-city").classList.contains("hidden")) return;
  T.money += T.income * 0.25;
  renderHUD();
  renderPanel();
}

/* ---------------- aksiyonlar ---------------- */
async function action(type, extra) {
  let d;
  try {
    const r = await fetch(API + "/api/city/action", {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ token: T.token, type, ...(extra || {}) }),
    });
    d = await r.json();
  } catch (e) { return msg($("#city-msg"), "Sunucuya ulaşılamadı", true); }
  if (d.error) { msg($("#city-msg"), d.error, true); return false; }
  applyState(d);
  if (type === "build") { msg($("#city-msg"), "🏗 Yeni kat yükseliyor!"); spawnDust(); }
  else if (type === "hire") msg($("#city-msg"), "👷 İşçi işe başladı — coin akıyor!");
  else if (type === "shop") {
    setPlacing(false);
    msg($("#city-msg"), "🏪 Dükkan açıldı — saniyede +3🪙!");
    spawnDust();
  }
  else if (type === "shopmove") {
    setMoving(null);
    msg($("#city-msg"), "🏪 Dükkan yeni yerine taşındı!");
    spawnDust();
  }
  return true;
}
$("#btn-build").onclick = () => action("build");
$("#btn-hire").onclick = () => action("hire");
$("#btn-shop").onclick = () => {
  if (T.moving !== null) setMoving(null);
  else if (T.state) setPlacing(!T.placing);
};
$("#btn-logout").onclick = logout;

/* oklar + Gez tuşu: diğer oyunculara geç / şehri gez */
$("#n-left").onclick = () => stepPlayer(-1);
$("#n-right").onclick = () => stepPlayer(1);
$("#btn-tour").onclick = toggleTour;

function spawnDust() {
  const scene = $("#scene");
  for (let i = 0; i < 8; i++) {
    const s = document.createElement("span");
    s.className = "dust";
    s.style.left = 30 + Math.random() * 40 + "%";
    s.style.top = 55 + Math.random() * 25 + "%";
    s.style.setProperty("--dx", (Math.random() * 60 - 30) + "px");
    s.style.animationDelay = Math.random() * 0.15 + "s";
    scene.appendChild(s);
    setTimeout(() => s.remove(), 900);
  }
}

/* ---------------- dükkan yerleştirme (dokunulan yer dünya koordinatı) ---------------- */
function screenToGround(cx, cy) {
  const sr = scene.getBoundingClientRect();
  const d = 1100;
  const sx = cx - sr.left - sr.width * 0.5;
  const sy = cy - sr.top - sr.height * 0.45;
  const rx = T.rx * Math.PI / 180, ry = T.ry * Math.PI / 180;
  // dünya transformunun tersi: T⁻¹(+) → Rx(-rx) → Ry(-ry)
  const inv = v => {
    let [x, y, z] = [v[0] - T.px, v[1] - T.py, v[2] + 120];   // pan geri alınır
    let c = Math.cos(-rx), s = Math.sin(-rx);
    [y, z] = [y * c - z * s, y * s + z * c];
    c = Math.cos(-ry); s = Math.sin(-ry);
    [x, z] = [x * c + z * s, -x * s + z * c];
    const k = T.zoom || 1;             // yakınlaştırma ters çevrilir
    return [x / k, y / k, z / k];
  };
  const p0 = inv([0, 0, d]);            // kamera
  const p1 = inv([sx, sy, 0]);          // ekran düzlemi
  const dir = [p1[0] - p0[0], p1[1] - p0[1], p1[2] - p0[2]];
  if (Math.abs(dir[1]) < 1e-6) return null;
  const t = -p0[1] / dir[1];            // z=0 düzlemiyle kesişim
  if (t < 0) return null;
  const x = p0[0] + t * dir[0], z = p0[2] + t * dir[2];
  if (Math.abs(x) > 1900 || Math.abs(z) > 1900) return null;
  return { x: Math.round(x), z: Math.round(z) };
}
function setPlacing(on) {
  T.placing = on;
  $("#ghost").classList.toggle("hidden", !on);
  if (!on) { $("#ghost").classList.remove("off"); T.ghostCell = null; }
  $("#scene-hint").textContent = on ? "👆 Kendi alanına dokun — dükkânı oraya kur" : baseHint();
  renderPanel();
}
function setMoving(i) {
  T.moving = i == null ? null : i;
  const on = T.moving !== null;
  $("#ghost").classList.toggle("hidden", !on);
  if (!on) { $("#ghost").classList.remove("off"); T.ghostCell = null; }
  $("#scene-hint").textContent = on ? "👆 Parmağını yeni yere getir ve bırak" : baseHint();
  $("#scene-hint").classList.remove("off");
  renderPanel();
}
function baseHint() {   // döndürme yok — sürükleme hep kaydırmadır
  return "👆 sürükle: kaydır · iki parmakla uzaklaş";
}
function updateGhost(cx, cy) {
  if (!T.placing && T.moving === null) return;
  const p = groundCell(cx, cy);       // kendi parselinin hücresine yapışır
  const g = $("#ghost");
  if (!p) { g.classList.add("off"); T.ghostCell = null; return; }
  g.classList.remove("off");
  T.ghostCell = p;
  g.style.setProperty("--x", p.x + "px");
  g.style.setProperty("--z", p.z + "px");
}
function placeAt(cx, cy) {
  const p = T.ghostCell || groundCell(cx, cy);
  if (!p) return msg($("#city-msg"), "Kendi alanının içine koy", true);
  action("shop", p);
}

/* ---------------- kamera sürükleme / dükkân taşıma / pinch zoom ---------------- */
const scene = $("#scene");
const ptrs = new Map();        // ekrandaki aktif parmaklar
let pinch = null;              // { d0, z0 }
scene.addEventListener("pointerdown", e => {
  stopTour();                             // elle dokununca Gez turu dursun
  cancelAnimationFrame(T.panRaf);         // yarım kalan kaydırma kesilsin
  // bayat parmakları temizle (pointerup kaçtıysa 5 sn sonra silinir)
  const now = performance.now();
  for (const [k, v] of ptrs) if (now - (v.t || 0) > 5000) ptrs.delete(k);
  ptrs.set(e.pointerId, { x: e.clientX, y: e.clientY, t: now });
  if (ptrs.size === 1) T.pinchUsed = false;
  T.downPos = { x: e.clientX, y: e.clientY };
  $("#scene-hint").classList.add("off");

  // iki parmak → yakınlaştır / uzaklaştır
  if (ptrs.size === 2) {
    if (T.press) { clearTimeout(T.press.timer); T.press = null; }
    T.drag = null; scene.classList.remove("dragging");
    const [a, b] = [...ptrs.values()];
    pinch = { d0: Math.max(1, Math.hypot(a.x - b.x, a.y - b.y)), z0: T.zoom };
    T.pinchUsed = true;
    T.zoomManual = true;        // kullanıcı yakınlaştırdı — otomatik uyarlama durur
    return;
  }

  // kendi dükkânına uzun bas → taşıma modu
  const shopEl = e.target && e.target.closest ? e.target.closest(".shop") : null;
  if (shopEl && shopEl.classList.contains("me") && !T.placing && T.moving === null && ptrs.size === 1) {
    const si = Number(shopEl.dataset.i);
    T.press = { x: e.clientX, y: e.clientY, i: si,
                timer: setTimeout(() => { T.press = null; setMoving(si); }, 480) };
    try { scene.setPointerCapture(e.pointerId); } catch (err) { /* sentetik */ }
    return;
  }

  // taşıma modunda kamera dönmesin — parmak sadece yeni yeri seçsin
  if (T.moving !== null) { updateGhost(e.clientX, e.clientY); return; }

  T.drag = { x: e.clientX, y: e.clientY, px: T.px, py: T.py, moved: false };
  scene.classList.add("dragging");
  try { scene.setPointerCapture(e.pointerId); } catch (err) { /* sentetik */ }
  updateGhost(e.clientX, e.clientY);
});
scene.addEventListener("pointermove", e => {
  if (ptrs.has(e.pointerId)) ptrs.set(e.pointerId, { x: e.clientX, y: e.clientY, t: performance.now() });

  // iki parmak mesafesi → zoom
  if (pinch && ptrs.size >= 2) {
    const [a, b] = [...ptrs.values()];
    const d = Math.hypot(a.x - b.x, a.y - b.y);
    T.zoom = Math.max(0.45, Math.min(3.2, pinch.z0 * d / pinch.d0));
    applyCam();
    return;
  }

  if (T.press) {
    if (Math.abs(e.clientX - T.press.x) + Math.abs(e.clientY - T.press.y) > 8) {
      // basma iptal oldu — kamera sürüklemeye geç
      clearTimeout(T.press.timer);
      T.drag = { x: T.press.x, y: T.press.y, px: T.px, py: T.py, moved: false };
      T.press = null;
      scene.classList.add("dragging");
    } else return;
  }
  updateGhost(e.clientX, e.clientY);
  if (!T.drag) return;
  const dx = e.clientX - T.drag.x, dy = e.clientY - T.drag.y;
  if (Math.abs(dx) + Math.abs(dy) > 6) T.drag.moved = true;
  if (!T.drag.moved) return;              // ufak titreme sayılmasın — sadece gerçek sürükleme
  T.px = T.drag.px + dx;                  // sürükle = kaydırma (döndürme yok)
  T.py = T.drag.py + dy;
  applyCam();
});
["pointerup", "pointercancel"].forEach(ev =>
  scene.addEventListener(ev, e => {
    ptrs.delete(e.pointerId);
    if (ptrs.size < 2) pinch = null;
    if (T.press) { clearTimeout(T.press.timer); T.press = null; }

    if (T.pinchUsed) {
      // yakınlaştırma hareketiydi — dokunuşu yarım bırak
    } else if (T.moving !== null) {
      // dükkânı beyaz karenin gösterdiği hücreye bırak
      const p = T.ghostCell || groundCell(e.clientX, e.clientY);
      if (p) action("shopmove", { i: T.moving, x: p.x, z: p.z });
      else msg($("#city-msg"), "Kendi alanının içine koy", true);
    } else if (T.placing && T.drag && !T.drag.moved && T.downPos) {
      placeAt(T.downPos.x, T.downPos.y);
    }
    T.drag = null; T.downPos = null;
    scene.classList.remove("dragging");
    if (ptrs.size === 0) T.pinchUsed = false;
  }));

function applyCam() {
  $("#world").style.setProperty("--rx", T.rx + "deg");
  $("#world").style.setProperty("--ry", T.ry + "deg");
  $("#world").style.setProperty("--z", T.zoom);
  // pan: perspektif yüzünden (%902) ekran piksellerini dünya birimine çevir
  $("#world").style.setProperty("--px", (T.px / 0.902).toFixed(1) + "px");
  $("#world").style.setProperty("--py", (T.py / 0.902).toFixed(1) + "px");
}
/* binalar hep kareye sığsın: en yüksek kuleyi ölç, kendiliğinden uzaklaş */
function autoFit() {
  if (!T.state || T.zoomManual) return;
  clearTimeout(T._fitT);
  // hızlı tahmin (yeni yüklemede)
  const hmax = T.state.players.reduce((a, p) => Math.max(a, p.floors || 0), 0);
  const avail = ($("#scene").clientHeight || 500) * 0.65 - 60;
  const need = hmax * FLOOR_H * 0.75;
  if (!T._guessed && need > 0) {         // ilk yaklaşık uzaklık (bir kez)
    T._guessed = true;
    T.zoom = Math.max(0.3, Math.min(3, avail / need));
    T._fitChanged = true;
  }
  applyCam();
  T._fitStep = 0;
  refineFit();
}
function refineFit() {
  if (T.zoomManual || !T.state || T._fitStep > 12) return;
  T._fitStep++;
  requestAnimationFrame(() => {
    if (T.zoomManual || !T.state) return;
    const sr = $("#scene").getBoundingClientRect();
    const want = sr.top + 54;                 // kule tepesi HUD'un hemen altında dursun
    let tallest = null;
    document.querySelectorAll(".plot .tower").forEach(t => {
      if (t.classList.contains("empty")) return;
      const r = t.getBoundingClientRect();
      if (!tallest || r.height > tallest.h) tallest = { top: r.top, base: r.bottom, h: r.height };
    });
    if (T._fitChanged && T.centerSlot != null && !$("#view-city").classList.contains("hidden")
        && (!tallest || Math.abs(Math.max(0.3, Math.min(3, T.zoom)) - T.zoom) <= 0.012)) {
      T._fitChanged = false;
      panToLot(T.centerSlot, true);          // zoom oturdu (ya da kule yok) → yeniden ortala
      return;
    }
    if (!tallest) return;
    const span = tallest.base - tallest.top;   // şu anki ekran yüksekliği
    const room = tallest.base - want;          // izinli yükseklik
    if (span <= 0 || room <= 0) return;
    const z = Math.max(0.3, Math.min(3, T.zoom * (room / span)));
    if (Math.abs(z - T.zoom) > 0.012) {
      T.zoom = z; T._fitChanged = true; applyCam();
      T._fitT = setTimeout(refineFit, 130);
    } else if (T._fitChanged && T.centerSlot != null && !$("#view-city").classList.contains("hidden")) {
      T._fitChanged = false;
      panToLot(T.centerSlot, true);          // zoom oturdu → parseli yeniden ortala
    }
  });
}
/* ---------------- başlat ---------------- */
window.addEventListener("resize", () => {
  if (T.state && !$("#view-city").classList.contains("hidden")) {
    renderScene();
    if (T.centerSlot != null) panToLot(T.centerSlot, true);   // yeniden ortala
  }
});
$("#sh-name").value = localStorage.getItem("sh_name") || "";
$("#sh-name").addEventListener("change", () => localStorage.setItem("sh_name", $("#sh-name").value.trim()));
applyCam();
renderInfra();                        // 24 parsel + yollar giriş ekranında bile hazır
if (T.token) fetchCity().then(() => {
  if (T.state && T.state.me) enterCity(T.state);
});
