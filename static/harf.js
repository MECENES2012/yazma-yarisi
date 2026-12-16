/* Harf 2048 — eşleştir birleştir (pembe daire teması) */
"use strict";
const $ = s => document.querySelector(s);
const $$ = s => [...document.querySelectorAll(s)];
const API = "";
const N = 4;
const COUNT = 30;
const VALS = Array.from({ length: COUNT }, (_, i) => 2 ** (i + 1));   // 2,4,8,… normal 2048 gibi
function ballHTML(i) {           // sayı taşları: uzun rakamlarda yazı küçülür
  const v = String(VALS[i]), n = v.length;
  const vw = Math.max(2.8, 7.2 - (n - 2) * 0.55);
  const cap = Math.max(13, 44 - (n - 2) * 3.4);
  return `<div class="ball" style="font-size:clamp(13px,${vw.toFixed(2)}vw,${cap.toFixed(1)}px)">${v}</div>`;
}
const RACE_TIME = 120;
const BAR_MAX = 3000;

const S = {
  nick: localStorage.getItem("wcr_nick") || "",
  mode: null,                 // "solo" | "room"
  code: null, pid: null,
  room: null, off: 0, es: null,
  board: null, tiles: new Map(), nextId: 1, rng: Math.random,
  score: 0, moves: 0, best: 0, over: false,
  t0: 0, postedDone: false, lastPost: 0, raf: null,
};

/* ---------------- yardımcılar ---------------- */
const esc = s => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
function show(id) { $$(".view").forEach(v => v.classList.add("hidden")); $(id).classList.remove("hidden"); }
function msg(el, t, err) { el.textContent = t || ""; el.classList.toggle("err", !!err); }
function mulberry32(a) {
  return function () {
    a |= 0; a = a + 0x6D2B79F5 | 0;
    let t = Math.imul(a ^ a >>> 15, 1 | a);
    t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
    return ((t ^ t >>> 14) >>> 0) / 4294967296;
  };
}
function tierClass(i) {
  if (i >= COUNT - 1) return "star";
  if (i >= 24) return "t4"; if (i >= 18) return "t3";
  if (i >= 12) return "t2"; if (i >= 6) return "t1"; return "t0";
}
function raceTime() { return (S.room && S.room.duration) || RACE_TIME; }
function saveNick() {
  S.nick = $("#nick").value.trim().slice(0, 14) || "İsimsiz";
  localStorage.setItem("wcr_nick", S.nick);
}
function needNick() {
  saveNick();
  if (!S.nick) { msg($("#home-msg"), "Önce bir isim yaz", true); return false; }
  msg($("#home-msg"), ""); return true;
}

/* ---------------- liderlik ---------------- */
async function loadBoard() {
  try {
    const d = await (await fetch(API + "/api/leaderboard")).json();
    const rows = d.board.filter(e => String(e.mode || "").startsWith("harf")).slice(0, 12);
    const medals = ["🥇", "🥈", "🥉"];
    $("#board").innerHTML = rows.map((e, i) =>
      `<li><span class="medal">${medals[i] || (i + 1) + "."}</span>
       <span class="who">${esc(e.name)}</span>
       <span class="meta"><b>${e.wpm}</b> puan · ${VALS[(e.acc || 1) - 1] ?? "?"} · ${e.moves || 0} hamle</span></li>`).join("");
    $("#board-empty").classList.toggle("hidden", rows.length > 0);
  } catch (e) { /* sunucu yok */ }
}

/* ---------------- tahta ---------------- */
function buildGrid() {
  $("#grid-bg").innerHTML = Array.from({ length: N * N }, () => `<div class="cell"></div>`).join("");
}
function cellXY(r, c) { return `translate(${c * 100}%, ${r * 100}%)`; }

function newGame(seed) {
  S.board = Array.from({ length: N }, () => Array(N).fill(null));
  S.tiles = new Map(); S.nextId = 1;
  S.rng = mulberry32(seed >>> 0);
  S.score = 0; S.moves = 0; S.best = 0; S.over = false;
  S.postedDone = false; S.lastPost = 0;
  $("#tiles").innerHTML = "";
  spawn(); spawn();
  updateHUD();
}
function emptyCells() {
  const e = [];
  for (let r = 0; r < N; r++) for (let c = 0; c < N; c++) if (!S.board[r][c]) e.push([r, c]);
  return e;
}
function makeTile(i, r, c, cls) {
  const t = { id: S.nextId++, i, r, c };
  S.board[r][c] = t; S.tiles.set(t.id, t);
  const el = document.createElement("div");
  el.className = `tile ${tierClass(i)} ${cls || ""}`;
  el.style.transform = cellXY(r, c);
  el.innerHTML = ballHTML(i);
  el.dataset.id = t.id;
  $("#tiles").appendChild(el);
  t.el = el;
  if (i > S.best) S.best = i;
  return t;
}
function spawn() {
  const e = emptyCells();
  if (!e.length) return null;
  const [r, c] = e[Math.floor(S.rng() * e.length)];
  const i = S.rng() < 0.88 ? 0 : 1;
  return makeTile(i, r, c, "new");
}
function linesFor(dir) {
  const ls = [];
  for (let k = 0; k < N; k++) {
    const line = [];
    for (let j = 0; j < N; j++) {
      if (dir === "left") line.push([k, j]);
      else if (dir === "right") line.push([k, N - 1 - j]);
      else if (dir === "up") line.push([j, k]);
      else line.push([N - 1 - j, k]);
    }
    ls.push(line);
  }
  return ls;
}

function move(dir) {
  if (S.over || !S.board) return false;
  let changed = false, gained = 0;
  const placements = [];
  for (const line of linesFor(dir)) {
    const items = line.map(([r, c]) => S.board[r][c]).filter(Boolean);
    const res = []; let i = 0;
    while (i < items.length) {
      if (i + 1 < items.length && items[i + 1].i === items[i].i) {
        const a = items[i];
        res.push({ tile: { id: S.nextId++, i: Math.min(a.i + 1, COUNT - 1) },
                   src: [a, items[i + 1]], merge: true });
        gained += 2 ** (a.i + 2); i += 2;          // normal 2048: birleşen değeri puan olur
      } else { res.push({ tile: items[i], src: [items[i]], merge: false }); i++; }
    }
    res.forEach((o, k) => {
      o.r = line[k][0]; o.c = line[k][1];
      if (o.merge) changed = true;
      else if (o.tile.r !== o.r || o.tile.c !== o.c) changed = true;
    });
    placements.push(...res);
  }
  if (!changed) return false;

  // eski DOM parçalarını hedef hücreye taşı, birleşenleri sonra sil
  for (const p of placements) {
    if (p.merge) {
      for (const s of p.src) {
        s.el.style.transform = cellXY(p.r, p.c);
        const el = s.el;
        setTimeout(() => el.remove(), 150);
        S.tiles.delete(s.id);
      }
    } else if (p.tile.el) {
      p.tile.r = p.r; p.tile.c = p.c;
      p.tile.el.style.transform = cellXY(p.r, p.c);
    }
  }
  // tahtayı yeniden kur
  S.board = Array.from({ length: N }, () => Array(N).fill(null));
  for (const p of placements) {
    if (p.merge) {
      const nt = { ...p.tile, r: p.r, c: p.c };
      S.board[p.r][p.c] = nt; S.tiles.set(nt.id, nt);
      const el = document.createElement("div");
      el.className = `tile ${tierClass(nt.i)} merged`;
      el.style.transform = cellXY(p.r, p.c);
      el.dataset.id = nt.id;
      el.innerHTML = ballHTML(nt.i);
      $("#tiles").appendChild(el);
      nt.el = el;
      if (nt.i > S.best) S.best = nt.i;
    } else {
      S.board[p.r][p.c] = p.tile;
    }
  }
  S.score += gained; S.moves++;
  if (gained) popGain(gained);
  spawn();
  drawLinks();
  updateHUD();
  if (!canMove()) {
    S.over = true;
    if (S.mode === "solo") setTimeout(finishSolo, 550);
    else postProgress(true);
  } else if (S.mode === "room") postProgress(false);
  return true;
}

function canMove() {
  if (emptyCells().length) return true;
  for (let r = 0; r < N; r++) for (let c = 0; c < N; c++) {
    const t = S.board[r][c];
    if (c < N - 1 && S.board[r][c + 1] && S.board[r][c + 1].i === t.i) return true;
    if (r < N - 1 && S.board[r + 1][c] && S.board[r + 1][c].i === t.i) return true;
  }
  return false;
}

function drawLinks() {
  const svg = $("#links");
  const w = $("#board-wrap").clientWidth || 400;
  svg.setAttribute("viewBox", `0 0 ${N} ${N}`);
  let out = "";
  const at = (r, c) => S.board[r] && S.board[r][c];
  for (let r = 0; r < N; r++) for (let c = 0; c < N; c++) {
    if (!at(r, c)) continue;
    if (c < N - 1 && at(r, c + 1)) out += `<line x1="${c + .5}" y1="${r + .5}" x2="${c + 1.5}" y2="${r + .5}"/>`;
    if (r < N - 1 && at(r + 1, c)) out += `<line x1="${c + .5}" y1="${r + .5}" x2="${c + .5}" y2="${r + 1.5}"/>`;
  }
  svg.innerHTML = out;
}
function popGain(n) {
  const g = $("#gain-pop");
  g.textContent = "+" + n;
  g.classList.remove("show"); void g.offsetWidth; g.classList.add("show");
}
function updateHUD() {
  $("#hud-score").textContent = S.score;
  $("#hud-best").textContent = VALS[S.best];
  if (S.mode === "room" && S.room) {
    const left = Math.max(0, Math.ceil((S.room.start_at + raceTime()) - nowS()));
    $("#hud-time").textContent = left;
    $("#hud-time-lbl").textContent = "sn";
  } else {
    $("#hud-time").textContent = "∞";
    $("#hud-time-lbl").textContent = "serbest";
  }
  renderRivals();
}

/* ---------------- giriş / oda ---------------- */
async function loadBoardInit() { loadBoard(); }

$("#btn-solo").onclick = () => {
  if (!needNick()) return;
  startSolo();
};
async function startSolo() {
  S.mode = "solo"; S.code = null;
  show("#view-game");
  $("#rivals").classList.add("hidden");
  $("#results").classList.add("hidden");
  $("#countdown").classList.add("hidden");
  newGame((Date.now() ^ (Math.random() * 1e9)) >>> 0);
  drawLinks();
}
$("#btn-create").onclick = async () => {
  if (!needNick()) return;
  let d;
  try {
    const q = new URLSearchParams(location.search);
    const dur = q.get("sure");           // test için: ?sure=10
    const r = await fetch(API + "/api/room", {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name: S.nick, game: "harf", duration: dur ? +dur : undefined }),
    });
    d = await r.json();
  } catch (e) { d = { error: "sunucuya ulaşılamadı" }; }
  if (d.error) return msg($("#home-msg"), d.error, true);
  S.mode = "room"; S.code = d.code; S.pid = d.pid;
  openSSE();
};
$("#btn-join").onclick = joinRoom;
$("#join-code").onkeydown = e => { if (e.key === "Enter") joinRoom(); };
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
$("#btn-leave").onclick = leaveRoom;
$("#btn-home").onclick = leaveRoom;

$("#btn-start").onclick = () => {
  fetch(API + "/api/start", {
    method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ code: S.code, pid: S.pid }),
  }).catch(() => {});
};

function renderRoom() {
  const st = S.room; if (!st) return;
  if (st.status === "lobby") {
    show("#view-lobby");
    $("#lobby-code").textContent = st.code;
    $("#players").innerHTML = st.players.map(p =>
      `<li><span class="dot"></span>${esc(p.name)}${p.pid === st.host ? '<span class="host">KURUCU</span>' : ""}</li>`).join("");
    const isHost = st.host === S.pid;
    $("#btn-start").classList.toggle("hidden", !isHost);
    $("#btn-start").textContent = `🎮 Yarışı Başlat (${raceTime()} sn)`;
    $("#lobby-wait").classList.toggle("hidden", st.players.length >= 2);
    $("#results").classList.add("hidden");
    raceBuilt = false;                 // yeni turda tahta yeniden kurulur
  } else if (st.status === "racing") {
    enterRace();
  } else if (st.status === "finished") {
    showResultsFromRoom(st);
  }
}

let raceBuilt = false;
function enterRace() {
  const st = S.room;
  show("#view-game");
  if (!raceBuilt) {
    raceBuilt = true;
    $("#results").classList.add("hidden");
    $("#rivals").classList.remove("hidden");
    newGame(st.seed);
    drawLinks();
    tick();
  }
}

function postProgress(done) {
  if (S.mode !== "room" || !S.room || S.room.status !== "racing") return;
  const now = Date.now();
  if (!done && now - S.lastPost < 400) return;
  if (done && S.postedDone) return;
  S.lastPost = now; if (done) S.postedDone = true;
  fetch(API + "/api/progress", {
    method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      code: S.code, pid: S.pid,
      progress: Math.min(1, S.score / BAR_MAX),
      wpm: S.score, acc: S.best + 1, done: !!done,
      elapsed: +(nowS() - S.room.start_at).toFixed(1),
      stats: { score: S.score, best: VALS[S.best], moves: S.moves },
    }),
  }).catch(() => {});
}

function renderRivals() {
  if (S.mode !== "room" || !S.room) return;
  const box = $("#rivals");
  box.classList.remove("hidden");
  box.innerHTML = [...S.room.players].sort((a, b) => (b.stats?.score || b.wpm) - (a.stats?.score || a.wpm))
    .map(p => {
      const sc = p.stats?.score ?? p.wpm ?? 0;
      const bl = p.stats?.best || VALS[(p.acc || 1) - 1] || "2";
      return `<div class="rival ${p.pid === S.pid ? "me" : ""}">
        <span class="rl">${p.pid === S.pid ? "🏎️" : "🚗"}</span>
        <span class="rn">${esc(p.name)}</span>
        <span class="rbar"><i style="width:${Math.min(100, sc / BAR_MAX * 100)}%"></i></span>
        <span class="rs">${sc} · ${bl}</span></div>`;
    }).join("");
}

/* ---------------- oyun döngüsü ---------------- */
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
        postProgress(true);              // sürenin sonu
      }
      renderRivals();
    } else if (st && st.status === "finished") {
      showResultsFromRoom(st); return;
    }
    S.raf = requestAnimationFrame(loop);
  };
  S.raf = requestAnimationFrame(loop);
}

/* ---------------- sonuçlar ---------------- */
function stats() { return { score: S.score, best: VALS[S.best], moves: S.moves }; }

function saveScore(mode) {
  fetch(API + "/api/score", {
    method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      name: S.nick, wpm: S.score, acc: S.best + 1, mode,
      time: S.mode === "room" && S.room ? +(nowS() - S.room.start_at).toFixed(1) : 0,
      moves: S.moves, best: VALS[S.best],
    }),
  }).then(loadBoard).catch(() => {});
}

function fillResults(title, rows, me) {
  $("#res-title").textContent = title;
  $("#res-list").innerHTML = rows.map((r, i) =>
    `<div class="rrow p${i + 1} ${r.me ? "me" : ""}" style="animation-delay:${i * .06}s">
      <span class="pos">${i + 1}.</span><span>${esc(r.name)}</span>
      <span class="val">${r.score} puan · ${r.best}</span></div>`).join("");
  $("#res-score").textContent = me.score;
  $("#res-best").textContent = me.best;
  $("#res-moves").textContent = me.moves;
  $("#results").classList.remove("hidden");
}

function finishSolo() {
  S.over = true;
  cancelAnimationFrame(S.raf);
  const rows = [{ name: S.nick, score: S.score, best: VALS[S.best], me: true }]
    .sort((a, b) => b.score - a.score);
  fillResults("Oyun Bitti 🎈", rows, stats());
  $("#btn-again").textContent = "🔁 Tekrar";
  saveScore("harf");
}

function showResultsFromRoom(st) {
  cancelAnimationFrame(S.raf);
  const rows = [...st.players].map(p => ({
    name: p.name, me: p.pid === S.pid,
    score: p.stats?.score ?? p.wpm ?? 0,
    best: p.stats?.best || VALS[(p.acc || 1) - 1] || "2",
    place: p.place, progress: p.progress,
  })).sort((a, b) => (a.place || 99) - (b.place || 99) || b.score - a.score);
  const me = st.players.find(p => p.pid === S.pid) || {};
  fillResults("Yarış Bitti 🏁", rows, {
    score: me.stats?.score ?? 0, best: me.stats?.best || "2", moves: me.stats?.moves || 0,
  });
  $("#btn-again").textContent = (st.host === S.pid) ? "🔁 Tekrar" : "Ana Menü";
}

$("#btn-again").onclick = () => {
  if (S.mode === "solo") { startSolo(); return; }
  if (S.mode === "room" && S.room && S.room.host === S.pid) {
    fetch(API + "/api/start", {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ code: S.code, pid: S.pid }),
    }).catch(() => {});
  } else leaveRoom();
};

/* ---------------- girdi ---------------- */
function onDir(d) {
  if ($("#results").classList.contains("hidden") === false) return;
  if (S.mode === "room" && S.room && S.room.status === "racing") {
    const left = (S.room.start_at + raceTime()) - nowS();
    if (left <= 0 || S.over) return;
  }
  move(d);
}
document.addEventListener("keydown", e => {
  const k = { ArrowUp: "up", ArrowDown: "down", ArrowLeft: "left", ArrowRight: "right",
              w: "up", s: "down", a: "left", d: "right" }[e.key];
  if (!k || $("#view-game").classList.contains("hidden")) return;
  e.preventDefault(); onDir(k);
});
$$(".dbtn").forEach(b => b.addEventListener("click", () => onDir(b.dataset.dir)));

let tsX = 0, tsY = 0, touching = false;
const bw = () => $("#board-wrap");
bw().addEventListener("touchstart", e => {
  const t = e.touches[0]; tsX = t.clientX; tsY = t.clientY; touching = true;
}, { passive: true });
bw().addEventListener("touchend", e => {
  if (!touching) return; touching = false;
  const t = e.changedTouches[0];
  const dx = t.clientX - tsX, dy = t.clientY - tsY;
  if (Math.abs(dx) < 24 && Math.abs(dy) < 24) return;
  onDir(Math.abs(dx) > Math.abs(dy) ? (dx > 0 ? "right" : "left") : (dy > 0 ? "down" : "up"));
}, { passive: true });
bw().addEventListener("mousedown", e => { tsX = e.clientX; tsY = e.clientY; touching = true; });
bw().addEventListener("mouseup", e => {
  if (!touching) return; touching = false;
  const dx = e.clientX - tsX, dy = e.clientY - tsY;
  if (Math.abs(dx) < 30 && Math.abs(dy) < 30) return;
  onDir(Math.abs(dx) > Math.abs(dy) ? (dx > 0 ? "right" : "left") : (dy > 0 ? "down" : "up"));
});
window.addEventListener("resize", drawLinks);

/* ---------------- başlat ---------------- */
window.__S = S;                       // test/debug tutamağı
$("#nick").value = S.nick;
buildGrid();
loadBoard();
setInterval(() => { if (!$("#view-home").classList.contains("hidden")) loadBoard(); }, 20000);
window.addEventListener("beforeunload", () => {
  if (S.mode === "room" && S.code && navigator.sendBeacon) {
    navigator.sendBeacon(API + "/api/leave", new Blob([JSON.stringify({ code: S.code, pid: S.pid })],
      { type: "application/json" }));
  }
});
