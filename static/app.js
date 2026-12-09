/* Hızlı Yazma Yarışı — istemci */
"use strict";
const $ = s => document.querySelector(s);
const $$ = s => [...document.querySelectorAll(s)];
const API = "";

const CARS = ["🏎️", "🚗", "🚙", "🚕", "🛻", "🚓"];
const BOT_NAMES = ["Bot Ada", "Bot Efe", "Bot Deniz"];

const S = {
  nick: localStorage.getItem("wcr_nick") || "",
  mode: null,            // "solo" | "room"
  code: null, pid: null,
  text: "", typed: "",
  t0: 0,                 // solo: ilk tuş anı (ms)
  finished: false,
  keystrokes: 0, correctKeys: 0,
  correct: 0,            // doğru önek uzunluğu
  wpm: 0, acc: 100,
  room: null, off: 0, es: null,
  bots: [], raf: null,
  lastPost: 0, postedDone: false,
};

/* ---------------- görünümler ---------------- */
function show(id) {
  $$(".view").forEach(v => v.classList.add("hidden"));
  $(id).classList.remove("hidden");
}
function msg(el, text, err) {
  el.textContent = text || "";
  el.classList.toggle("err", !!err);
}
const esc = s => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

/* ---------------- ana menü ---------------- */
async function loadBoard() {
  try {
    const d = await (await fetch(API + "/api/leaderboard")).json();
    const rows = d.board.filter(e => !String(e.mode || "").startsWith("harf")).slice(0, 15);
    const medals = ["🥇", "🥈", "🥉"];
    $("#board").innerHTML = rows.map((e, i) =>
      `<li><span class="medal">${medals[i] || (i + 1) + "."}</span>
       <span class="who">${esc(e.name)}</span>
       <span class="meta"><b>${e.wpm}</b> kel/dk · ${e.acc}% · ${e.time}sn</span></li>`).join("");
    $("#board-empty").classList.toggle("hidden", rows.length > 0);
  } catch (e) { /* sunucu yok */ }
}

function saveNick() {
  S.nick = $("#nick").value.trim().slice(0, 14) || "İsimsiz";
  localStorage.setItem("wcr_nick", S.nick);
}
function needNick() {
  saveNick();
  if (!S.nick) { msg($("#home-msg"), "Önce bir isim yaz", true); return false; }
  msg($("#home-msg"), ""); return true;
}

/* ---------------- yazı / istatistik ---------------- */
function computeStats() {
  if (S.finished) return;
  const t = S.text, v = S.typed;
  let i = 0;
  while (i < v.length && i < t.length && v[i] === t[i]) i++;
  S.correct = i;
  S.keystrokes = Math.max(S.keystrokes, v.length);
  S.correctKeys = i;
  const elapsed = elapsedSec();
  if (elapsed > 0.4) S.wpm = (S.correct / 5) / (elapsed / 60);
  S.acc = S.keystrokes ? Math.round(100 * S.correctKeys / S.keystrokes) : 100;
  S.progress = S.text.length ? S.correct / S.text.length : 0;
}
function elapsedSec() {
  if (!S.t0) return 0;
  if (S.mode === "room" && S.room && S.room.start_at)
    return Math.max(0, nowS() - S.room.start_at);
  return (Date.now() - S.t0) / 1000;
}
function nowS() { return Date.now() / 1000 + S.off; }

function renderText() {
  const t = S.text, v = S.typed, n = v.length;
  let html = "";
  for (let i = 0; i < t.length; i++) {
    const ch = esc(t[i]);
    if (i < n) html += `<span class="${v[i] === t[i] ? "ok" : "bad"}">${ch}</span>`;
    else if (i === n) html += `<span class="cur">${ch}</span>`;
    else html += ch;
  }
  $("#text").innerHTML = html;
  const cur = $("#text .cur");
  if (cur) {
    const c = $("#scroll");
    c.scrollLeft = Math.max(0, cur.offsetLeft - c.clientWidth * 0.45);
  }
}

/* ---------------- pist ---------------- */
function laneHTML(id, name, me) {
  return `<div class="lane ${me ? "me" : ""}" data-id="${id}">
    <div class="road"></div><div class="car">…</div>
    <div class="who">${esc(name)}</div><div class="pct">0%</div></div>`;
}
function buildLanes(players) {
  $("#lanes").innerHTML = players.map((p, i) => laneHTML(p.id, p.name, !!p.me)).join("");
  players.forEach((p, i) => {
    const el = $(`.lane[data-id="${CSS.escape(p.id)}"] .car`);
    if (el) el.textContent = CARS[i % CARS.length];
  });
}
function setLane(id, progress, done) {
  const lane = $(`.lane[data-id="${CSS.escape(id)}"]`);
  if (!lane) return;
  const base = 78;                       // isim etiketinin bitiği yer
  const w = Math.max(40, lane.clientWidth - 42 - base);
  lane.querySelector(".car").style.left = (base + w * Math.min(1, progress)) + "px";
  lane.querySelector(".pct").textContent = Math.round(progress * 100) + "%";
  lane.classList.toggle("done", !!done);
}

/* ---------------- solo yarış ---------------- */
async function startSolo() {
  if (!needNick()) return;
  const d = await (await fetch(API + "/api/text")).json();
  S.mode = "solo"; S.text = d.text; resetTyping();
  S.bots = BOT_NAMES.map((n, i) => ({
    id: "bot" + i, name: n, wpm: 42 + Math.random() * 40, prog: 0, done: false, time: 0,
  }));
  show("#view-game");
  buildLanes([{ id: "me", name: S.nick, me: true }, ...S.bots]);
  $("#results").classList.add("hidden");
  $("#countdown").classList.add("hidden");
  $("#input").disabled = false;
  $("#input").value = ""; $("#input").focus();
  renderText(); tick();
}

function resetTyping() {
  S.typed = ""; S.t0 = 0; S.finished = false;
  S.keystrokes = 0; S.correctKeys = 0; S.correct = 0;
  S.wpm = 0; S.acc = 100; S.progress = 0; S.postedDone = false;
  $("#input").value = "";
}

function finishSolo() {
  S.finished = true;
  const me = { id: "me", name: S.nick, time: elapsedSec(), me: true, wpm: Math.round(S.wpm), acc: S.acc };
  const rows = [me, ...S.bots.map(b => ({
    id: b.id, name: b.name, time: b.done ? b.time : 1e9,
    wpm: Math.round(b.wpm), acc: 90 + Math.round(Math.random() * 9),
  }))];
  rows.sort((a, b) => a.time - b.time);
  showResults(rows, me);
  fetch(API + "/api/score", {
    method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ name: S.nick, wpm: Math.round(S.wpm), acc: S.acc, mode: "tek", time: +me.time.toFixed(1) }),
  }).then(loadBoard).catch(() => {});
}

/* ---------------- oda ---------------- */
async function createRoom() {
  if (!needNick()) return;
  let d;
  try {
    const r = await fetch(API + "/api/room", {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name: S.nick }),
    });
    d = await r.json();
  } catch (e) { d = { error: "sunucuya ulaşılamadı" }; }
  if (d.error) return msg($("#home-msg"), d.error, true);
  S.mode = "room"; S.code = d.code; S.pid = d.pid; S.text = d.text;
  resetTyping(); openSSE();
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
  S.mode = "room"; S.code = d.code; S.pid = d.pid; S.text = d.text;
  resetTyping(); openSSE();
}

function openSSE() {
  closeSSE();
  S.es = new EventSource(`${API}/api/events?code=${encodeURIComponent(S.code)}&pid=${encodeURIComponent(S.pid)}`);
  S.es.addEventListener("state", ev => {
    let st; try { st = JSON.parse(ev.data); } catch (e) { return; }
    if (st.ping) { S.off = st.server_time - Date.now() / 1000; return; }
    S.off = st.server_time - Date.now() / 1000;
    S.room = st;
    if (st.text && !S.text) S.text = st.text;
    renderRoom();
  });
  S.es.onerror = () => { /* yeniden bağlanır */ };
}
function closeSSE() { if (S.es) { S.es.close(); S.es = null; } }

async function leaveRoom() {
  if (S.mode === "room" && S.code) {
    fetch(API + "/api/leave", {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ code: S.code, pid: S.pid }),
    }).catch(() => {});
  }
  closeSSE();
  S.mode = null; S.room = null; S.code = null;
  show("#view-home"); loadBoard();
}

function renderRoom() {
  const st = S.room; if (!st) return;
  if (st.status === "lobby") {
    show("#view-lobby");
    $("#lobby-code").textContent = st.code;
    $("#players").innerHTML = st.players.map(p =>
      `<li><span class="dot"></span>${esc(p.name)}${p.pid === st.host ? '<span class="host">KURUCU</span>' : ""}</li>`).join("");
    const isHost = st.host === S.pid;
    $("#btn-start").classList.toggle("hidden", !isHost);
    $("#btn-start").textContent = st.players.length < 2 ? "🏁 Yarışı Başlat (tek başına)" : "🏁 Yarışı Başlat";
    $("#lobby-wait").classList.toggle("hidden", st.players.length >= 2);
    $("#results").classList.add("hidden");
    if (raceBuilt) resetTyping();   // yarıştan dönüldüyse temizle
    raceBuilt = false;
    $("#countdown").classList.add("hidden");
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
    buildLanes(st.players.map(p => ({ id: p.pid, name: p.name, me: p.pid === S.pid })));
    raceBuilt = true;
    $("#input").value = ""; S.typed = ""; renderText();
    $("#results").classList.add("hidden");
  }
  $("#input").disabled = nowS() < st.start_at;
  tick();
}

function roomProgress(done) {
  if (S.mode !== "room" || !S.room || S.room.status !== "racing") return;
  const now = Date.now();
  if (!done && now - S.lastPost < 250) return;
  if (done && S.postedDone) return;
  S.lastPost = now;
  if (done) S.postedDone = true;
  fetch(API + "/api/progress", {
    method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      code: S.code, pid: S.pid, progress: S.progress, wpm: S.wpm, acc: S.acc,
      done: !!done, elapsed: +elapsedSec().toFixed(1),
    }),
  }).catch(() => {});
}

/* ---------------- oyun döngüsü ---------------- */
function tick() {
  cancelAnimationFrame(S.raf);
  const loop = () => {
    if ($("#view-game").classList.contains("hidden")) return;
    computeStats();
    $("#hud-wpm").textContent = Math.round(S.wpm);
    $("#hud-acc").textContent = S.acc;
    $("#hud-time").textContent = elapsedSec().toFixed(1);

    if (S.mode === "solo") {
      const el = elapsedSec();
      let allDone = true;
      for (const b of S.bots) {
        if (!b.done) {
          const chars = (b.wpm * 5 / 60) * el;
          b.prog = Math.min(1, chars / S.text.length);
          if (b.prog >= 1) { b.done = true; b.time = el; }
        }
        if (!b.done) allDone = false;
        setLane(b.id, b.prog, b.done);
      }
      setLane("me", S.progress, S.correct >= S.text.length);
      if (!S.finished && (S.correct >= S.text.length || (S.t0 && allDone && el > 2))) finishSolo();
    } else {
      const st = S.room;
      if (st) {
        if (st.status === "racing") {
          const left = Math.ceil(st.start_at - nowS());
          const cd = $("#countdown");
          if (left > 0) { cd.classList.remove("hidden"); cd.textContent = left; $("#input").disabled = true; }
          else { cd.classList.add("hidden"); $("#input").disabled = false; }
          for (const p of st.players) setLane(p.pid, p.progress, p.done);
          roomProgress(false);
        } else if (st.status === "finished") {
          showResultsFromRoom(st); return;
        }
      }
    }
    S.raf = requestAnimationFrame(loop);
  };
  S.raf = requestAnimationFrame(loop);
}

/* ---------------- sonuçlar ---------------- */
function showResults(rows, me) {
  const medals = ["1.", "2.", "3.", "4.", "5.", "6."];
  $("#res-title").textContent = "Yarış Bitti 🏁";
  $("#res-list").innerHTML = rows.map((r, i) =>
    `<div class="rrow p${i + 1} ${r.me ? "me" : ""}" style="animation-delay:${i * .06}s">
      <span class="pos">${medals[i]}</span><span>${esc(r.name)}</span>
      <span class="val">${r.time < 1e8 ? r.time.toFixed(1) + " sn" : "—"}</span></div>`).join("");
  $("#res-wpm").textContent = Math.round(me.wpm);
  $("#res-acc").textContent = me.acc;
  $("#res-time").textContent = +me.time.toFixed(1);
  $("#res-rank").classList.add("hidden");
  $("#results").classList.remove("hidden");
}

function showResultsFromRoom(st) {
  const list = st.players.map(p => ({
    id: p.pid, name: p.name, me: p.pid === S.pid, wpm: p.wpm, acc: p.acc,
    place: p.place, progress: p.progress, time: p.done ? (p.elapsed || 0) : 1e9,
  })).sort((a, b) => (a.place || 99) - (b.place || 99) || b.progress - a.progress);
  const me = st.players.find(p => p.pid === S.pid) || { wpm: 0, acc: 100, elapsed: 0 };
  showResults(list, { wpm: me.wpm, acc: me.acc, time: me.elapsed || 0 });
  $("#res-title").textContent = "Yarış Bitti 🏁";
  $("#btn-again").textContent = (st.host === S.pid && st.players.length > 1) ? "🔁 Tekrar" : "Ana Menü";
}

/* ---------------- olaylar ---------------- */
$("#btn-solo").onclick = startSolo;
$("#btn-create").onclick = createRoom;
$("#btn-join").onclick = joinRoom;
$("#join-code").onkeydown = e => { if (e.key === "Enter") joinRoom(); };
$("#btn-leave").onclick = leaveRoom;
$("#btn-home").onclick = leaveRoom;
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

const input = $("#input");
input.addEventListener("paste", e => e.preventDefault());
input.addEventListener("input", () => {
  if (S.finished || !S.text) { input.value = S.typed; return; }
  const v = input.value;
  if (v.length > S.text.length + 40) { input.value = S.typed; return; }
  if (!S.t0) S.t0 = Date.now();
  // yeni yazılan karakterlerin doğruluğunu say
  if (v.length > S.typed.length) {
    for (let i = S.typed.length; i < v.length; i++) {
      S.keystrokes++;
      if (v[i] === S.text[i]) S.correctKeys++;
    }
  }
  S.typed = v;
  computeStats();
  renderText();
  if (S.correct >= S.text.length) {
    if (S.mode === "solo") finishSolo();
    else { roomProgress(true); S.finished = true; $("#input").disabled = true; }
  }
});

/* ---------------- başlat ---------------- */
$("#nick").value = S.nick;
loadBoard();
setInterval(() => { if (!$("#view-home").classList.contains("hidden")) loadBoard(); }, 15000);
window.addEventListener("beforeunload", () => {
  if (S.mode === "room" && S.code && navigator.sendBeacon) {
    navigator.sendBeacon(API + "/api/leave", new Blob([JSON.stringify({ code: S.code, pid: S.pid })],
      { type: "application/json" }));
  }
});
