/* Kelime Bulmaca — sabit harf çarkı + krossword (pembe daire teması) */
"use strict";
const $ = s => document.querySelector(s);
const $$ = s => [...document.querySelectorAll(s)];
const API = "";
const RACE_TIME = 120;

/* ---------------- seviyeler ----------------
   Her bölümün çarkı SABİTTİR: bölümün tüm kelimelerinin harfleri karışık durur,
   kelime bulununca çark değişmez. Harf toplamı çarka sığsın diye bölüm başına 3 kelime. */
const LEVELS = [
  { name: "ŞEHİR 1", words: [            // 4+5+4 = 13 harf
    { w: "KAPI",   r: 0, c: 2, dir: "h" },
    { w: "KALEM",  r: 0, c: 2, dir: "v" },
    { w: "ELMA",   r: 2, c: 1, dir: "h" } ] },
  { name: "GÜN BATIMI 2", words: [       // 5+4+4 = 13 harf
    { w: "BALIK",  r: 2, c: 1, dir: "h" },
    { w: "KİLO",   r: 0, c: 3, dir: "v" },
    { w: "OKUL",   r: 3, c: 3, dir: "h" } ] },
  { name: "DENİZ 3", words: [            // 5+3+4 = 12 harf
    { w: "DENİZ",  r: 3, c: 1, dir: "h" },
    { w: "ADA",    r: 2, c: 1, dir: "v" },
    { w: "NEON",   r: 3, c: 3, dir: "v" } ] },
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
  return LEVELS[S.li].words.filter((wd, i) => !S.gw.found[i]).map(wd => wd.w);
}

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
  const cells = new Map();
  let minR = 99, maxR = -1, minC = 99, maxC = -1;
  lv.words.forEach((wd, wi) => {
    for (let k = 0; k < wd.w.length; k++) {
      const r = wd.r + (wd.dir === "v" ? k : 0);
      const c = wd.c + (wd.dir === "h" ? k : 0);
      const key = r + "," + c;
      const old = cells.get(key);
      cells.set(key, { ch: wd.w[k], wi, shown: old ? old.shown : false });
      minR = Math.min(minR, r); maxR = Math.max(maxR, r);
      minC = Math.min(minC, c); maxC = Math.max(maxC, c);
    }
  });
  S.gw = { rows: maxR - minR + 1, cols: maxC - minC + 1, minR, minC, cells,
           found: lv.words.map(() => false) };
}
function renderGrid(popKeys) {
  const g = S.gw;
  const box = $("#crossword");
  box.style.gridTemplateColumns = `repeat(${g.cols},1fr)`;
  let html = "";
  for (let r = g.minR; r < g.minR + g.rows; r++) {
    for (let c = g.minC; c < g.minC + g.cols; c++) {
      const cell = g.cells.get(r + "," + c);
      if (!cell) { html += `<div class="cx-cell"></div>`; continue; }
      const pop = popKeys && popKeys.has(r + "," + c) ? " pop" : "";
      html += `<div class="cx-cell slot${cell.shown ? " filled" : ""}${pop}">${cell.shown ? cell.ch : ""}</div>`;
    }
  }
  box.innerHTML = html;
}

/* ---------------- sabit çark ---------------- */
function newWheel() {
  // bölümün TÜM kelimelerinin harfleri — bölüm boyunca değişmez
  const letters = [];
  LEVELS[S.li].words.forEach(wd => letters.push(...wd.w.split("")));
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
function drawLines() {
  const svg = $("#wlines");
  if (S.sel.length < 1) { svg.innerHTML = ""; }
  else {
    const pts = S.sel.map(i => { const p = wheelPos(i); return `${p.x},${p.y}`; }).join(" ");
    const dots = S.sel.map(i => { const p = wheelPos(i); return `<circle cx="${p.x}" cy="${p.y}" r="2.2"/>`; }).join("");
    svg.innerHTML = `<polyline points="${pts}"/>${dots}`;
  }
  $$("#letters .letter").forEach(el => {
    el.classList.toggle("sel", S.sel.includes(+el.dataset.i));
  });
}
function hitLetter(e) {
  const box = $("#wheel").getBoundingClientRect();
  const x = (e.clientX - box.left) / box.width * 100;
  const y = (e.clientY - box.top) / box.height * 100;
  const th = Math.max(7, (S.letterD || 20) / 2 + 2);
  for (let i = 0; i < S.wheel.length; i++) {
    const p = wheelPos(i);
    if (Math.hypot(p.x - x, p.y - y) < th) return i;
  }
  return -1;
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
  const wi = LEVELS[S.li].words.findIndex((wd, i) => !S.gw.found[i] && up(wd.w) === typed);
  if (wi < 0) return;
  success(wi);
}
function success(wi) {
  const wd = LEVELS[S.li].words[wi];
  S.gw.found[wi] = true;
  const keys = new Set();
  for (let k = 0; k < wd.w.length; k++) {
    const r = wd.r + (wd.dir === "v" ? k : 0);
    const c = wd.c + (wd.dir === "h" ? k : 0);
    const key = r + "," + c;
    const cell = S.gw.cells.get(key);
    if (cell) { cell.shown = true; keys.add(key); }
  }
  S.solved++; S.coins += 10;
  renderGrid(keys); updateHUD();
  $("#pill").classList.add("ok");
  S.sel = []; drawLines(); renderPill();
  setTimeout(() => $("#pill").classList.remove("ok"), 350);

  if (S.mode === "room") postProgress(false);

  if (S.gw.found.every(Boolean)) {
    // bölüm tamam — çark ancak şimdi değişir
    S.locked = true;
    if (S.li >= LEVELS.length - 1) {
      toast("HEPSİ BİTTİ! 🎉");
      setTimeout(() => { S.locked = false; finish(); }, 900);
    } else {
      toast("SEVİYE TAMAM ✓");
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

/* çark girdisi */
let dragging = false;
const wheelEl = $("#wheel");
wheelEl.addEventListener("pointerdown", e => {
  if (S.locked || S.over || $("#view-game").classList.contains("hidden")) return;
  const i = hitLetter(e);
  if (i < 0) return;
  dragging = true;
  try { wheelEl.setPointerCapture?.(e.pointerId); } catch (err) { /* sentetik olay */ }
  const pos = S.sel.indexOf(i);
  if (pos >= 0) S.sel = S.sel.slice(0, pos + 1);
  else pushLetter(i);
  drawLines(); renderPill();
  e.preventDefault();
});
wheelEl.addEventListener("pointermove", e => {
  if (!dragging) return;
  const i = hitLetter(e);
  if (i >= 0 && !S.sel.includes(i)) pushLetter(i);
});
["pointerup", "pointercancel"].forEach(ev =>
  wheelEl.addEventListener(ev, () => { dragging = false; }));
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
  const lv = LEVELS[S.li];
  for (let wi = 0; wi < lv.words.length; wi++) {
    if (S.gw.found[wi]) continue;
    const wd = lv.words[wi];
    for (let k = 0; k < wd.w.length; k++) {
      const r = wd.r + (wd.dir === "v" ? k : 0);
      const c = wd.c + (wd.dir === "h" ? k : 0);
      const cell = S.gw.cells.get(r + "," + c);
      if (cell && !cell.shown) {
        cell.shown = true;
        renderGrid(new Set([r + "," + c]));
        S.coins -= 40; S.hints++; updateHUD();
        toast("💡 -40 jeton");
        if (S.mode === "room") postProgress(false);
        return;
      }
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
