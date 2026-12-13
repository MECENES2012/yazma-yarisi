/* Kelime Bulmaca — sabit harf çarkı + krossword (pembe daire teması) */
"use strict";
const $ = s => document.querySelector(s);
const $$ = s => [...document.querySelectorAll(s)];
const API = "";
const RACE_TIME = 120;

/* ---------------- seviyeler ----------------
   Her bölüm bir HARF HAVUZUDUR: çarktaki harfler bölüm boyunca sabit kalır ve
   o harflerle kurulabilecek TÜM kelimeleri bulmak gerekir (anagram avı).
   Zorluk artar: kelime sayısı ve havuz boyutu büyür. */
const LEVELS = [
  { name: "BÖLÜM 1", pool: "TARA",  words: ["TARA", "ARTA", "ARA", "ATA", "AT"] },
  { name: "BÖLÜM 2", pool: "PARA",  words: ["PARA", "ARAP", "ARPA", "ARA"] },
  { name: "BÖLÜM 3", pool: "KAPI",  words: ["KAPI", "AKIP", "API", "AK"] },
  { name: "BÖLÜM 4", pool: "KİTAP", words: ["KİTAP", "TAKİP", "KİP", "TİP", "KAT"] },
  { name: "BÖLÜM 5", pool: "TARAK", words: ["TARAK", "KARAT", "KATAR", "ATAK", "TAKA", "KARA"] },
  { name: "BÖLÜM 6", pool: "SAHİP", words: ["SAHİP", "HİSAP", "HAP", "PİS", "SAH", "HİS"] },
  { name: "BÖLÜM 7", pool: "SOFRA", words: ["SOFRA", "FORSA", "FOR", "SAR", "AS"] },
  { name: "BÖLÜM 8", pool: "BAKIR", words: ["BAKIR", "KABIR", "KIR", "AK"] },
  { name: "BÖLÜM 9", pool: "ŞEKER",  words: ["ŞEKER", "KEŞ", "EŞ", "ER"] },
  { name: "BÖLÜM 10", pool: "KARNE",  words: ["KARNE", "KARE", "KAN", "ER", "NE"] },
  { name: "BÖLÜM 11", pool: "KUTSAL", words: ["KUTSAL", "SAT", "TAK", "KAT", "KUL"] },
  { name: "BÖLÜM 12", pool: "KAPTAN", words: ["KAPTAN", "KAN", "TAK", "KAT", "TAN", "ATA"] },
  { name: "BÖLÜM 13", pool: "TOPRAK", words: ["TOPRAK", "TOP", "TAK", "KAP", "KAR", "TOK"] },
  { name: "BÖLÜM 14", pool: "YUMURTA", words: ["YUMURTA", "TUR", "YAR", "AY", "TAM", "YAT"] },
  { name: "BÖLÜM 15", pool: "ÇİKOLATA", words: ["ÇİKOLATA", "ATAK", "KOLA", "ÇOK", "KAT", "TAK"] },
  { name: "BÖLÜM 16", pool: "KARANFİL", words: ["KARANFİL", "ARA", "KAN", "NAR", "FİL", "KAR"] },
  { name: "BÖLÜM 17", pool: "OKYANUS", words: ["OKYANUS", "KAN", "KANO", "YAK", "SAY", "SOY"] },
];
const TOTAL_WORDS = LEVELS.reduce((a, l) => a + l.words.length, 0);
const START_COINS = 240;

const S = {
  nick: localStorage.getItem("wcr_nick") || "",
  mode: null, code: null, pid: null,
  room: null, off: 0, es: null,
  li: 0, gw: null, wheel: [], sel: [],
  coins: START_COINS, solved: 0, hints: 0,
  over: false, locked: false,
  postedDone: false, lastPost: 0, raf: null,
};

/* ---------------- yardımcılar ---------------- */
const esc = s => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
const up = s => s.toLocaleUpperCase("tr");
function show(id) { $$(".view").forEach(v => v.classList.add("hidden")); $(id).classList.remove("hidden"); }
function msg(el, t, err) { el.textContent = t || ""; el.classList.toggle("err", !!err); }
function shuffleArr(a) {
  a = a.slice();
  for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
  return a;
}
function score() { return S.solved * 100 + Math.max(0, S.coins - START_COINS); }
function saveNick() {
  S.nick = $("#nick").value.trim().slice(0, 14) || "İsimsiz";
  localStorage.setItem("wcr_nick", S.nick);
}
function needNick() {
  saveNick();
  if (!S.nick) { msg($("#home-msg"), "Önce bir isim yaz", true); return false; }
  msg($("#home-msg"), ""); return true;
}
function unfoundWords() {
  return S.gw.rows.filter(r => !r.found).map(r => r.w);
}
const popKey = (wi, k) => wi + ":" + k;

/* ---------------- liderlik ---------------- */
async function loadBoard() {
  try {
    const d = await (await fetch(API + "/api/leaderboard")).json();
    const rows = d.board.filter(e => String(e.mode || "").startsWith("kelime")).slice(0, 12);
    const medals = ["🥇", "🥈", "🥉"];
    $("#board").innerHTML = rows.map((e, i) =>
      `<li><span class="medal">${medals[i] || (i + 1) + "."}</span>
       <span class="who">${esc(e.name)}</span>
       <span class="meta"><b>${e.wpm}</b> puan · ${e.acc} kelime</span></li>`).join("");
    $("#board-empty").classList.toggle("hidden", rows.length > 0);
  } catch (e) { /* sunucu yok */ }
}

/* ---------------- krossword ---------------- */
function buildLevel(li) {
  const lv = LEVELS[li];
  const rows = lv.words.map((w, wi) => ({
    w, wi, found: false,
    cells: w.split("").map((ch, k) => ({ ch, k, shown: false })),
  }));
  S.gw = { rows, maxLen: Math.max(...lv.words.map(w => w.length)) };
}
function renderGrid(popKeys) {
  const g = S.gw;
  const box = $("#crossword");
  box.style.setProperty("--max", g.maxLen);
  box.innerHTML = g.rows.map(row =>
    `<div class="cx-row">${row.cells.map(c => {
      const pop = popKeys && popKeys.has(popKey(row.wi, c.k)) ? " pop" : "";
      return `<div class="cx-cell slot${c.shown ? " filled" : ""}${pop}">${c.shown ? c.ch : ""}</div>`;
    }).join("")}</div>`).join("");
}

/* ---------------- sabit çark ---------------- */
function newWheel() {
  // bölümün harf havuzu — bölüm boyunca değişmez
  const lv = LEVELS[S.li];
  const letters = (lv.pool || String(lv.words[0])).split("");
  S.wheel = shuffleArr(letters);
  S.sel = [];
  renderWheel(); renderPill();
}
const WHEEL_R = 36;
function wheelPos(i) {
  const n = S.wheel.length;
  const a = (-90 + i * 360 / n) * Math.PI / 180;
  return { x: 50 + WHEEL_R * Math.cos(a), y: 50 + WHEEL_R * Math.sin(a) };
}
function renderWheel() {
  const box = $("#letters");
  const n = S.wheel.length;
  const wpx = $("#wheel").clientWidth || 220;
  // çark sığsın diye harf sayısı arttıkça daireler küçülür
  const ringMax = 2 * (WHEEL_R / 100) * wpx * Math.tan(Math.PI / n) * 0.95;
  const dpx = Math.max(26, Math.min(wpx * 0.23, ringMax));
  S.letterD = (dpx / wpx) * 100;
  box.innerHTML = S.wheel.map((ch, i) => {
    const p = wheelPos(i);
    return `<div class="letter" data-i="${i}" style="left:${p.x}%;top:${p.y}%;width:${dpx}px;height:${dpx}px;font-size:${Math.max(13, Math.round(dpx * 0.46))}px">${ch}</div>`;
  }).join("");
  drawLines();
}
function renderPill() {
  const typed = S.sel.map(i => S.wheel[i]).join("");
  const el = $("#pill-txt");
  if (typed) {
    el.textContent = typed; el.classList.remove("ph");
    el.style.letterSpacing = "6px";
  } else {
    const unf = unfoundWords();
    const n = unf.length ? Math.min(...unfoundLen(unf)) : 3;
    el.textContent = "•".repeat(Math.min(n, 9));
    el.classList.add("ph");
    el.style.letterSpacing = "3px";
  }
}
function unfoundLen(arr) { return arr.map(w => w.length); }
let dragging = false, ptrPos = null;   // çark sürükleme durumu
function drawLines() {
  const svg = $("#wlines");
  let pts = S.sel.map(i => wheelPos(i));
  if (dragging && ptrPos) pts = pts.concat([ptrPos]);   // parmağı gösteren çizgi
  if (pts.length >= 1) {
    const pl = pts.map(p => `${p.x},${p.y}`).join(" ");
    const dots = S.sel.map(i => { const p = wheelPos(i); return `<circle cx="${p.x}" cy="${p.y}" r="2.2"/>`; }).join("");
    svg.innerHTML = `<polyline points="${pl}"/>${dots}`;
  } else svg.innerHTML = "";
  $$("#letters .letter").forEach(el => {
    const idx = S.sel.indexOf(+el.dataset.i);
    el.classList.toggle("sel", idx >= 0);
    if (idx >= 0) el.style.setProperty("--n", idx + 1);
  });
}
function hitPct(x, y) {
  const th = Math.max(8, (S.letterD || 20) / 2 + 3);
  for (let i = 0; i < S.wheel.length; i++) {
    const p = wheelPos(i);
    if (Math.hypot(p.x - x, p.y - y) < th) return i;
  }
  return -1;
}
function hitLetter(e) {
  const box = $("#wheel").getBoundingClientRect();
  return hitPct((e.clientX - box.left) / box.width * 100, (e.clientY - box.top) / box.height * 100);
}
function pushLetter(i) {
  if (S.locked || S.over || i < 0 || S.sel.includes(i)) return;
  S.sel.push(i);
  drawLines(); renderPill();
  const typed = up(S.sel.map(x => S.wheel[x]).join(""));
  const unfound = unfoundWords().map(up);
  if (!unfound.length) return;
  if (unfound.includes(typed)) return submitSuccess(typed);           // kelime tamam
  if (unfound.some(w => w.startsWith(typed))) return;                 // doğru gidiyor
  submitFail();                                                       // yanlış harf
}
function submitFail() {
  S.locked = true;
  $("#pill").classList.add("bad");
  setTimeout(() => {
    $("#pill").classList.remove("bad");
    S.sel = []; drawLines(); renderPill(); S.locked = false;
  }, 340);
}
function submitSuccess(typed) {
  const wi = S.gw.rows.findIndex(r => !r.found && up(r.w) === typed);
  if (wi < 0) return;
  success(wi);
}
function success(wi) {
  const row = S.gw.rows[wi];
  row.found = true;
  const keys = new Set();
  row.cells.forEach(c => { c.shown = true; keys.add(popKey(wi, c.k)); });
  S.solved++; S.coins += 10;
  renderGrid(keys); updateHUD();
  $("#pill").classList.add("ok");
  burst();
  S.sel = []; drawLines(); renderPill();
  setTimeout(() => $("#pill").classList.remove("ok"), 350);

  if (S.mode === "room") postProgress(false);

  if (S.gw.rows.every(r => r.found)) {
    // bölüm tamam — çark ancak şimdi değişir
    S.locked = true;
    if (S.li >= LEVELS.length - 1) {
      toast("HEPSİ BİTTİ! 🎉");
      setTimeout(() => { S.locked = false; finish(); }, 900);
    } else {
      toast("BÖLÜM TAMAM ✓");
      setTimeout(() => {
        S.li++; buildLevel(S.li); renderGrid(); newWheel();
        $("#km-level").textContent = LEVELS[S.li].name;
        S.locked = false;
      }, 1000);
    }
  } else {
    renderPill();   // çark aynı kalır, sadece seçim temizlenir
  }
}
function toast(t) {
  const el = $("#toast");
  el.textContent = t; el.classList.remove("hidden");
  el.style.animation = "none"; void el.offsetWidth; el.style.animation = "";
  clearTimeout(el._t);
  el._t = setTimeout(() => el.classList.add("hidden"), 1100);
}
function burst() {
  const pill = $("#pill");
  const r = pill.getBoundingClientRect();
  const icons = ["✦", "★", "♥", "✧", "✚"];
  for (let i = 0; i < 12; i++) {
    const s = document.createElement("span");
    s.className = "spark";
    s.textContent = icons[i % icons.length];
    s.style.left = (r.left + r.width * (0.1 + 0.8 * Math.random())) + "px";
    s.style.top = (r.top + r.height / 2) + "px";
    s.style.setProperty("--dx", (Math.random() * 120 - 60) + "px");
    s.style.setProperty("--dy", (-40 - Math.random() * 90) + "px");
    s.style.color = ["#E5199B", "#ff5ec8", "#f7b731", "#16a34a"][i % 4];
    s.style.animationDelay = (Math.random() * 0.12) + "s";
    document.body.appendChild(s);
    setTimeout(() => s.remove(), 900);
  }
}

/* ---------------- HUD / rakipler ---------------- */
function updateHUD() {
  $("#hud-coins").textContent = S.coins;
  if (S.mode === "room" && S.room) {
    $(".hud-chip.time").classList.remove("hidden");
    $("#hud-time").textContent = Math.max(0, Math.ceil((S.room.start_at + raceTime()) - nowS()));
  } else {
    $(".hud-chip.time").classList.add("hidden");
  }
  renderRivals();
}
function raceTime() { return (S.room && S.room.duration) || RACE_TIME; }
function renderRivals() {
  if (S.mode !== "room" || !S.room) return;
  const box = $("#rivals");
  box.classList.remove("hidden");
  box.innerHTML = [...S.room.players]
    .sort((a, b) => (b.progress - a.progress) || ((b.stats?.score || 0) - (a.stats?.score || 0)))
    .map(p => {
      const sc = p.stats?.score ?? 0;
      const wd = p.stats?.words ?? 0;
      return `<div class="rival ${p.pid === S.pid ? "me" : ""}">
        <span class="rl">${p.pid === S.pid ? "🔤" : "📖"}</span>
        <span class="rn">${esc(p.name)}</span>
        <span class="rbar"><i style="width:${Math.min(100, p.progress * 100)}%"></i></span>
        <span class="rs">${wd} kel · ${sc}</span></div>`;
    }).join("");
}

/* ---------------- oyun akışı ---------------- */
function startLevel0() {
  S.li = 0; S.coins = START_COINS; S.solved = 0; S.hints = 0;
  S.over = false; S.locked = false; S.postedDone = false; S.lastPost = 0;
  buildLevel(0); renderGrid();
  $("#km-level").textContent = LEVELS[0].name;
  $("#results").classList.add("hidden");
  $("#rivals").classList.toggle("hidden", S.mode !== "room");
  newWheel(); updateHUD();
}
function startSolo() {
  S.mode = "solo"; S.code = null; S.room = null;
  show("#view-game");
  startLevel0();
}

/* ---------------- oda / SSE ---------------- */
async function createRoom() {
  if (!needNick()) return;
  let d;
  try {
    const q = new URLSearchParams(location.search);
    const dur = q.get("sure");
    const r = await fetch(API + "/api/room", {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name: S.nick, game: "kelime", duration: dur ? +dur : undefined }),
    });
    d = await r.json();
  } catch (e) { d = { error: "sunucuya ulaşılamadı" }; }
  if (d.error) return msg($("#home-msg"), d.error, true);
  S.mode = "room"; S.code = d.code; S.pid = d.pid;
  openSSE();
}
async function joinRoom() {
  if (!needNick()) return;
  const code = $("#join-code").value.trim().toUpperCase();
  if (code.length < 4) return msg($("#home-msg"), "Geçerli bir oda kodu yaz", true);
  let d;
  try {
    const r = await fetch(API + "/api/join", {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ code, name: S.nick }),
    });
    d = await r.json();
  } catch (e) { d = { error: "sunucuya ulaşılamadı" }; }
  if (d.error) return msg($("#home-msg"), d.error, true);
  S.mode = "room"; S.code = d.code; S.pid = d.pid;
  openSSE();
}
function openSSE() {
  closeSSE();
  S.es = new EventSource(`${API}/api/events?code=${encodeURIComponent(S.code)}&pid=${encodeURIComponent(S.pid)}`);
  S.es.addEventListener("state", ev => {
    let st; try { st = JSON.parse(ev.data); } catch (e) { return; }
    S.off = st.server_time - Date.now() / 1000;
    if (st.ping) return;
    S.room = st;
    renderRoom();
  });
}
function closeSSE() { if (S.es) { S.es.close(); S.es = null; } }
function nowS() { return Date.now() / 1000 + S.off; }

async function leaveRoom() {
  if (S.mode === "room" && S.code) {
    fetch(API + "/api/leave", {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ code: S.code, pid: S.pid }),
    }).catch(() => {});
  }
  closeSSE();
  S.mode = null; S.room = null; S.code = null;
  cancelAnimationFrame(S.raf);
  show("#view-home"); loadBoard();
}
function renderRoom() {
  const st = S.room; if (!st) return;
  if (st.status === "lobby") {
    show("#view-lobby");
    $("#lobby-code").textContent = st.code;
    $("#players").innerHTML = st.players.map(p =>
      `<li><span class="dot"></span>${esc(p.name)}${p.pid === st.host ? '<span class="host">KURUCU</span>' : ""}</li>`).join("");
    $("#btn-start").classList.toggle("hidden", st.host !== S.pid);
    $("#btn-start").textContent = `🎮 Başlat (${raceTime()} sn)`;
    $("#lobby-wait").classList.toggle("hidden", st.players.length >= 2);
    $("#results").classList.add("hidden");
    raceBuilt = false;
  } else if (st.status === "racing") {
    enterRace();
  } else if (st.status === "finished") {
    showResultsFromRoom(st);
  }
}
let raceBuilt = false;
function enterRace() {
  show("#view-game");
  if (!raceBuilt) {
    raceBuilt = true;
    $("#results").classList.add("hidden");
    startLevel0();
    tick();
  }
}
function postProgress(done) {
  if (S.mode !== "room" || !S.room || S.room.status !== "racing") return;
  const now = Date.now();
  if (!done && now - S.lastPost < 350) return;
  if (done && S.postedDone) return;
  S.lastPost = now; if (done) S.postedDone = true;
  fetch(API + "/api/progress", {
    method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      code: S.code, pid: S.pid,
      progress: Math.min(1, S.solved / TOTAL_WORDS),
      wpm: score(), acc: S.solved, done: !!done,
      elapsed: +(nowS() - S.room.start_at).toFixed(1),
      stats: { score: score(), words: S.solved, coins: S.coins },
    }),
  }).catch(() => {});
}
function tick() {
  cancelAnimationFrame(S.raf);
  const loop = () => {
    if ($("#view-game").classList.contains("hidden")) return;
    const st = S.room;
    if (st && st.status === "racing") {
      const left = Math.ceil((st.start_at + raceTime()) - nowS());
      const cd = $("#countdown");
      if (left > raceTime() - 3) {
        cd.classList.remove("hidden");
        cd.textContent = Math.max(1, Math.ceil(st.start_at - nowS()));
      } else if (left > 0) {
        cd.classList.add("hidden");
        $("#hud-time").textContent = left;
        if (!S.over && !S.postedDone) postProgress(false);
      } else if (!S.postedDone) {
        $("#hud-time").textContent = "0";
        postProgress(true);                 // sürenin sonu
      }
      renderRivals();
    } else if (st && st.status === "finished") {
      showResultsFromRoom(st); return;
    }
    S.raf = requestAnimationFrame(loop);
  };
  S.raf = requestAnimationFrame(loop);
}

/* ---------------- bitiş / sonuçlar ---------------- */
function finish() {
  if (S.over) return;
  S.over = true;
  cancelAnimationFrame(S.raf);
  if (S.mode === "room") { postProgress(true); return; }
  fillResults("Tebrikler! 🔤", [{ name: S.nick, score: score(), words: S.solved, me: true }]);
  $("#btn-again").textContent = "🔁 Tekrar";
  saveScore();
}
function saveScore() {
  fetch(API + "/api/score", {
    method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      name: S.nick, wpm: score(), acc: S.solved, mode: "kelime",
      time: S.mode === "room" && S.room ? +(nowS() - S.room.start_at).toFixed(1) : 0,
      moves: S.hints, best: S.coins,
    }),
  }).then(loadBoard).catch(() => {});
}
function fillResults(title, rows) {
  $("#res-title").textContent = title;
  $("#res-list").innerHTML = rows.map((r, i) =>
    `<div class="rrow p${i + 1} ${r.me ? "me" : ""}" style="animation-delay:${i * .06}s">
      <span class="pos">${i + 1}.</span><span>${esc(r.name)}</span>
      <span class="val">${r.score} puan · ${r.words} kelime</span></div>`).join("");
  const me = rows.find(r => r.me) || rows[0] || { score: 0, words: 0 };
  $("#res-score").textContent = me.score;
  $("#res-words").textContent = me.words;
  $("#res-coins").textContent = S.coins;
  $("#results").classList.remove("hidden");
}
function showResultsFromRoom(st) {
  cancelAnimationFrame(S.raf);
  const rows = [...st.players].map(p => ({
    name: p.name, me: p.pid === S.pid,
    score: p.stats?.score ?? p.wpm ?? 0,
    words: p.stats?.words ?? p.acc ?? 0,
    place: p.place, progress: p.progress,
  })).sort((a, b) => (a.place || 99) - (b.place || 99) || b.score - a.score);
  fillResults("Yarış Bitti 🏁", rows);
  $("#btn-again").textContent = (st.host === S.pid) ? "🔁 Tekrar" : "Ana Menü";
}

/* ---------------- olaylar ---------------- */
$("#btn-solo").onclick = () => { if (needNick()) startSolo(); };
$("#btn-create").onclick = createRoom;
$("#btn-join").onclick = joinRoom;
$("#join-code").onkeydown = e => { if (e.key === "Enter") joinRoom(); };
$("#btn-leave").onclick = leaveRoom;
$("#btn-home").onclick = leaveRoom;
$("#btn-back").onclick = leaveRoom;
$("#btn-start").onclick = () => {
  fetch(API + "/api/start", {
    method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ code: S.code, pid: S.pid }),
  }).catch(() => {});
};
$("#btn-again").onclick = () => {
  if (S.mode === "solo") { startSolo(); return; }
  if (S.mode === "room" && S.room && S.room.host === S.pid) {
    fetch(API + "/api/start", {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ code: S.code, pid: S.pid }),
    }).catch(() => {});
  } else leaveRoom();
};

/* çark girdisi — parmakla sürükle */
const wheelEl = $("#wheel");
function ptrPct(e) {
  const box = wheelEl.getBoundingClientRect();
  return { x: (e.clientX - box.left) / box.width * 100, y: (e.clientY - box.top) / box.height * 100 };
}
function addAt(p) {
  const i = hitPct(p.x, p.y);
  if (i < 0) return;
  const pos = S.sel.indexOf(i);
  if (pos >= 0) {
    // seçili bir harfe geri dönülürse kısalt (sürükle-geri)
    if (pos < S.sel.length - 1) { S.sel = S.sel.slice(0, pos + 1); drawLines(); renderPill(); }
    return;
  }
  pushLetter(i);
}
wheelEl.addEventListener("pointerdown", e => {
  if (S.locked || S.over || $("#view-game").classList.contains("hidden")) return;
  const p = ptrPct(e);
  if (hitPct(p.x, p.y) < 0) return;
  dragging = true; ptrPos = p;
  try { wheelEl.setPointerCapture?.(e.pointerId); } catch (err) { /* sentetik olay */ }
  addAt(p);
  drawLines(); renderPill();
  e.preventDefault();
});
wheelEl.addEventListener("pointermove", e => {
  if (!dragging) return;
  const p = ptrPct(e);
  // hızlı sürüklemelerde harf atlamamak için iki nokta arasında ara noktaları tara
  const from = ptrPos || p;
  const dist = Math.hypot(p.x - from.x, p.y - from.y);
  const steps = Math.max(1, Math.ceil(dist / 3));
  for (let s = 1; s <= steps && !S.locked; s++) {
    addAt({ x: from.x + (p.x - from.x) * s / steps, y: from.y + (p.y - from.y) * s / steps });
  }
  ptrPos = p;
  drawLines();
});
["pointerup", "pointercancel"].forEach(ev =>
  wheelEl.addEventListener(ev, () => { dragging = false; ptrPos = null; drawLines(); }));
window.addEventListener("resize", () => {
  if (!$("#view-game").classList.contains("hidden") && !S.locked) renderWheel();
});

/* tuşlar */
$("#btn-del").onclick = () => {
  if (S.locked || !S.sel.length) return;
  S.sel.pop(); drawLines(); renderPill();
};
$("#btn-shuffle").onclick = () => {
  if (S.locked) return;
  S.wheel = shuffleArr(S.wheel); S.sel = [];
  renderWheel(); renderPill();
};
$("#btn-hint").onclick = () => {
  if (S.locked || S.over) return;
  if (S.coins < 40) { toast("Jeton yok 😅"); return; }
  for (const row of S.gw.rows) {
    if (row.found) continue;
    const cell = row.cells.find(c => !c.shown);
    if (cell) {
      cell.shown = true;
      renderGrid(new Set([popKey(row.wi, cell.k)]));
      S.coins -= 40; S.hints++; updateHUD();
      toast("💡 -40 jeton");
      if (S.mode === "room") postProgress(false);
      return;
    }
  }
};

/* ---------------- başlat ---------------- */
$("#nick").value = S.nick;
loadBoard();
setInterval(() => { if (!$("#view-home").classList.contains("hidden")) loadBoard(); }, 20000);
window.addEventListener("beforeunload", () => {
  if (S.mode === "room" && S.code && navigator.sendBeacon) {
    navigator.sendBeacon(API + "/api/leave", new Blob([JSON.stringify({ code: S.code, pid: S.pid })],
      { type: "application/json" }));
  }
});
