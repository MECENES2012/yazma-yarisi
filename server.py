#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""Hızlı Yazma Yarışı — sıfır bağımlılık Python sunucusu.
Gerçek zamanlı çok oyunculu için SSE (Server-Sent Events) kullanır.
Komut:  python server.py   (PORT env değişkeni ile port seçimi)
"""
import json, os, random, threading, time, uuid, queue
from http.server import ThreadingHTTPServer, SimpleHTTPRequestHandler
from urllib.parse import urlparse, parse_qs

ROOT = os.path.dirname(os.path.abspath(__file__))
STATIC = os.path.join(ROOT, "static")
DATA_DIR = os.path.join(ROOT, "data")
SCORES_PATH = os.path.join(DATA_DIR, "scores.json")

MAX_PLAYERS = 6
RACE_TIMEOUT = 300          # yarışın en fazla kaç saniye süresi
ROOM_TTL = 3 * 3600         # boş odalar kaç saat sonra silinsin

SENTENCES = [
    "Yazmak, düşüncelerin görünür hale gelmesidir.",
    "Hızlı yazmak için önce doğru yazmayı öğrenmelisin.",
    "Gözlerini ekrandan ayırmadan yazmaya çalış.",
    "Her gün on dakika pratik yapmak büyük fark yaratır.",
    "Klavyede doğru parmak yerleşimi hızın temelidir.",
    "Aceleye gerek yok, doğruluk hızdan önce gelir.",
    "Yazma yarışında rakibin sadece kendi sabrındır.",
    "Bir cümle bitince derin bir nefes al ve devam et.",
    "Turuncu bir araba hızla virajı dönerken seyirciler alkışladı.",
    "Sabahın erken saatlerinde kuşlar pencerenin önünde ötüyordu",
    "Bilgisayar mühendisliği, problem çözme sanatının adıdır.",
    "Denizin dalgaları kıyıya vururken güneş batıyordu.",
    "İyi bir hikâye, okuyucuyu kendi dünyasına götürür.",
    "Arkadaşlarımızla geçirdiğimiz anlar en kıymetli hazinedir.",
    "Bisiklet sürmeyi çocukken parkta öğrenmiştim.",
    "Kütüphanede saatlerce kitap okumaktan hiç sıkılmadım.",
    "Yağmur sonrası toprağın kokusu herkesi mutlu eder.",
    "Yeni bir dil öğrenmek, yeni bir pencere açmaktır.",
    "Trafikte sabırlı olmak herkesin görevidir.",
    "Kahvemi içerek pencereden dışarıyı izledim.",
    "Bazen en iyi fikir, en beklenmedik anda gelir.",
    "El yazısı, kişiliğin yansıması olarak kabul edilir.",
    "Rüyalarımızda bazen uzun yollar katederiz.",
    "Doğa yürüyüşü, zihni dinlendiren en iyi ilaçtır.",
    "Telefonunu bir kenara bırakıp kitap okumaya başladım.",
    "Bisikletin tekerleği durmadan ileriye doğru döndü.",
    "Öğle molasında parkta sandalyeye oturdum.",
    "Yıldızlar, gecenin karanlığını aydınlatan küçük ateşlerdir.",
    "Bir sonraki durakta inecek yolcular hazırlansın.",
    "Yazılım geliştirirken küçük hatalar büyük dersler bırakır.",
    "Kış aylarında çay içmek insanı ısıtır.",
    "Kalem kâğıda değdiğinde cümleler akmaya başlar.",
    "Annemin elinden çıkan yemeğin tadı hiçbir yerde yok.",
    "Şehrin gürültüsünden uzakta sessiz bir köyde yaşadık.",
    "Hızlı düşün, yavaş yaz, daima doğru karar ver.",
    "Takım arkadaşlarıma gol sonrası sarıldım.",
    "Bazı günler yavaşlamak en büyük hızdır.",
    "Öğrenciler sınavda büyük bir dikkatle çalıştılar.",
    "Gökyüzü akşam saatlerinde turuncuya çaldı.",
    "Küçük adımlar da olsa hedefe doğru ilerlemek gerekir.",
    "Bilgisayarın başında geçirdiğim saatler beni mutlu ediyor.",
    "Deniz feneri, geceleri gemilere yol gösterir.",
    "Bir fincan kahve, uzun gecelerin en iyi dostudur.",
    "Sokak kedisi akşam olunca köşedeki dükkânın önüne yattı.",
    "Okul bahçesinde çocuklar top oynarken biz de güldük.",
    "Zor bir konuyu anlamanın en iyi yolu tekrar etmektir.",
    "Kalbin hızlı atıyor çünkü yarışın sonuna geldin.",
]


def pick_text():
    return " ".join(random.sample(SENTENCES, 3))


# ---------------------------------------------------------------- skorlar
_scores_lock = threading.Lock()
_scores = []
if os.path.exists(SCORES_PATH):
    try:
        _scores = json.load(open(SCORES_PATH, encoding="utf-8"))
    except Exception:
        _scores = []


def save_score(entry):
    with _scores_lock:
        _scores.append(entry)
        _scores.sort(key=lambda e: (-e.get("wpm", 0), -e.get("acc", 0)))
        del _scores[300:]
        os.makedirs(DATA_DIR, exist_ok=True)
        with open(SCORES_PATH, "w", encoding="utf-8") as f:
            json.dump(_scores, f, ensure_ascii=False, indent=1)


def board(limit=15):
    with _scores_lock:
        return _scores[:limit]


# ---------------------------------------------------------------- odalar
rooms = {}
rooms_lock = threading.RLock()   # broadcast içinde tekrar kilitlenilebilir
CODE_CHARS = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"


def public_state(room):
    with rooms_lock:
        return {
            "server_time": time.time(),
            "code": room["code"],
            "game": room.get("game", "yazi"),
            "seed": room.get("seed", 0),
            "duration": room.get("duration", 0),
            "status": room["status"],
            "start_at": room["start_at"],
            "text": room["text"],
            "host": room["host"],
            "players": [
                {"pid": p["pid"], "name": p["name"], "progress": round(p["progress"], 4),
                 "wpm": round(p["wpm"]), "acc": round(p["acc"]), "done": p["done"],
                 "place": p["place"], "elapsed": round(p.get("elapsed", 0.0), 1),
                 "stats": p.get("stats", {}), "me": False}
                for p in (room["players"][i] for i in room["order"]) if p["pid"] in room["players"]
            ],
        }


def broadcast(room):
    state = public_state(room)
    for q in list(room["subs"].values()):
        try:
            q.put_nowait(state)
        except Exception:
            pass


def create_room(name, game="yazi", duration=120):
    with rooms_lock:
        for _ in range(50):
            code = "".join(random.choice(CODE_CHARS) for _ in range(5))
            if code not in rooms:
                break
        pid = uuid.uuid4().hex[:10]
        g = str(game or "yazi").lower()
        game = g if g in ("yazi", "harf", "kelime") else "yazi"
        try:
            duration = max(10, min(600, int(duration)))
        except Exception:
            duration = 120
        room = {"code": code, "text": pick_text(), "status": "lobby", "start_at": 0.0,
                "players": {}, "order": [], "subs": {}, "created": time.time(),
                "host": pid, "results_saved": False, "game": game,
                "seed": random.getrandbits(31),          # herkes aynı bulmacayı görür
                "duration": duration if game in ("harf", "kelime") else 0}
        room["players"][pid] = {"pid": pid, "name": name or "İsimsiz", "progress": 0.0,
                                "wpm": 0.0, "acc": 100.0, "done": False, "place": None,
                                "finish_t": 0.0, "elapsed": 0.0}
        room["order"].append(pid)
        rooms[code] = room
        return room, pid


def join_room(code, name):
    code = (code or "").strip().upper()
    with rooms_lock:
        room = rooms.get(code)
        if not room:
            return None, None, "Oda bulunamadı"
        if room["status"] != "lobby":
            return None, None, "Yarış çoktan başladı"
        if len(room["players"]) >= MAX_PLAYERS:
            return None, None, "Oda dolu (en fazla 6 kişi)"
        pid = uuid.uuid4().hex[:10]
        room["players"][pid] = {"pid": pid, "name": name or "İsimsiz", "progress": 0.0,
                                "wpm": 0.0, "acc": 100.0, "done": False, "place": None,
                                "finish_t": 0.0, "elapsed": 0.0}
        room["order"].append(pid)
        return room, pid, None


def start_race(room):
    with rooms_lock:
        if room["status"] == "finished":          # tekrar: lobiyi yeniden aç
            room["status"] = "lobby"; room["start_at"] = 0.0; room["results_saved"] = False
            for p in room["players"].values():
                p["progress"] = p["wpm"] = 0.0; p["done"] = False; p["place"] = None
                p["finish_t"] = p["elapsed"] = 0.0
            broadcast(room)
            return True
        if room["status"] != "lobby":
            return False
        room["status"] = "racing"
        room["start_at"] = time.time() + 3.0   # 3 saniyelik geri sayım
        for p in room["players"].values():
            p["progress"] = p["wpm"] = 0.0; p["done"] = False; p["place"] = None
            p["finish_t"] = p["elapsed"] = 0.0
        broadcast(room)
        return True


def finish_race(room):
    with rooms_lock:
        if room["status"] != "racing":
            return
        room["status"] = "finished"
        players = [room["players"][i] for i in room["order"] if i in room["players"]]
        done = sorted([p for p in players if p["done"]], key=lambda p: p["finish_t"])
        for i, p in enumerate(done):
            p["place"] = i + 1
        if not room["results_saved"]:
            room["results_saved"] = True
            for p in done:
                save_score({"name": p["name"], "wpm": round(p["wpm"]), "acc": round(p["acc"]),
                            "mode": "oda", "time": round(p["elapsed"], 1),
                            "date": time.strftime("%d.%m.%Y")})
        broadcast(room)


def maybe_finish(room):
    if room["status"] != "racing":
        return False
    players = [room["players"][i] for i in room["order"] if i in room["players"]]
    if not players:
        finish_race(room); return True
    if all(p["done"] for p in players) or time.time() > room["start_at"] + RACE_TIMEOUT:
        finish_race(room); return True
    return False


def drop_player(room, pid):
    with rooms_lock:
        if pid in room["players"]:
            del room["players"][pid]
            if pid in room["order"]:
                room["order"].remove(pid)
            if room["subs"].pop(pid, None):
                pass
            if room["host"] == pid and room["order"]:
                room["host"] = room["order"][0]
        if not room["players"]:
            rooms.pop(room["code"], None)
            return
        if room["status"] == "racing":
            maybe_finish(room)
        broadcast(room)


def cleanup_rooms():
    now = time.time()
    with rooms_lock:
        for code in [c for c, r in rooms.items()
                     if not r["subs"] and (r["status"] == "lobby" and now - r["created"] > 1800
                                           or now - r["created"] > ROOM_TTL)]:
            rooms.pop(code, None)


# ---------------------------------------------------------------- HTTP
class Handler(SimpleHTTPRequestHandler):
    def __init__(self, *a, **kw):
        super().__init__(*a, directory=STATIC, **kw)

    def log_message(self, *a):
        pass

    # -- yardımcılar -------------------------------------------------
    def jsend(self, obj, code=200):
        body = json.dumps(obj, ensure_ascii=False).encode("utf-8")
        self.send_response(code)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        self.wfile.write(body)

    def jbody(self):
        n = int(self.headers.get("Content-Length") or 0)
        try:
            return json.loads(self.rfile.read(n).decode("utf-8")) if n else {}
        except Exception:
            return {}

    def qs(self, u):
        return {k: v[0] for k, v in parse_qs(u.query).items()}

    # -- yönlendirme -------------------------------------------------
    def do_GET(self):
        u = urlparse(self.path)
        if u.path == "/api/leaderboard":
            return self.jsend({"board": board()})
        if u.path == "/api/text":
            return self.jsend({"text": pick_text()})
        if u.path == "/api/room":
            q = self.qs(u)
            room = rooms.get((q.get("code") or "").upper())
            if not room:
                return self.jsend({"error": "Oda bulunamadı"}, 404)
            st = public_state(room)
            for p in st["players"]:
                p["me"] = p["pid"] == q.get("pid")
            return self.jsend(st)
        if u.path == "/api/events":
            return self.events(self.qs(u))
        return super().do_GET()

    def do_POST(self):
        u = urlparse(self.path)
        b = self.jbody()
        if u.path == "/api/score":
            try:
                wpm = float(b.get("wpm", 0)); acc = float(b.get("acc", 0))
            except Exception:
                return self.jsend({"error": "geçersiz"}, 400)
            entry = {"name": (b.get("name") or "İsimsiz")[:14], "wpm": round(wpm),
                     "acc": round(acc), "mode": b.get("mode", "tek"),
                     "time": round(float(b.get("time", 0)), 1), "date": time.strftime("%d.%m.%Y")}
            save_score(entry)
            return self.jsend({"ok": True, "rank": board(100).index(entry) + 1
                               if entry in board(100) else None})
        if u.path == "/api/room":
            name = (b.get("name") or "İsimsiz")[:14]
            g = str(b.get("game") or "yazi").lower()
            dur = b.get("duration", 180 if g.startswith("kelime") else 120)
            room, pid = create_room(name, b.get("game"), dur)
            broadcast(room)
            return self.jsend({"code": room["code"], "pid": pid, "text": room["text"]})
        if u.path == "/api/join":
            room, pid, err = join_room(b.get("code"), (b.get("name") or "İsimsiz")[:14])
            if err:
                return self.jsend({"error": err}, 400)
            broadcast(room)
            return self.jsend({"code": room["code"], "pid": pid, "text": room["text"]})
        if u.path == "/api/start":
            room = rooms.get((b.get("code") or "").upper())
            if not room or b.get("pid") != room["host"]:
                return self.jsend({"error": "yetki yok"}, 403)
            start_race(room)
            return self.jsend({"ok": True})
        if u.path == "/api/progress":
            room = rooms.get((b.get("code") or "").upper())
            if not room:
                return self.jsend({"error": "yok"}, 404)
            p = room["players"].get(b.get("pid"))
            if not p or room["status"] != "racing" or time.time() < room["start_at"]:
                return self.jsend({"ok": False})
            p["progress"] = max(0.0, min(1.0, float(b.get("progress", 0))))
            p["wpm"] = float(b.get("wpm", 0))
            p["acc"] = float(b.get("acc", 100))
            if isinstance(b.get("stats"), dict):
                p["stats"] = {k: v for k, v in b["stats"].items()
                              if isinstance(k, str) and isinstance(v, (int, float, str, bool))}
            if b.get("done") and not p["done"]:
                p["done"] = True
                p["finish_t"] = time.time()
                p["elapsed"] = float(b.get("elapsed", 0))
            changed = maybe_finish(room)
            if not changed:
                broadcast(room)
            return self.jsend({"ok": True})
        if u.path == "/api/leave":
            room = rooms.get((b.get("code") or "").upper())
            if room:
                drop_player(room, b.get("pid"))
            return self.jsend({"ok": True})
        return self.jsend({"error": "bulunamadı"}, 404)

    # -- SSE ---------------------------------------------------------
    def events(self, q):
        code = (q.get("code") or "").upper()
        pid = q.get("pid") or ""
        room = rooms.get(code)
        if not room or pid not in room["players"]:
            return self.jsend({"error": "oda yok"}, 404)
        self.send_response(200)
        self.send_header("Content-Type", "text/event-stream; charset=utf-8")
        self.send_header("Cache-Control", "no-cache")
        self.send_header("Connection", "close")
        self.end_headers()
        sub = queue.Queue(maxsize=32)
        room["subs"][pid] = sub
        try:
            self.wfile.write(b"retry: 2000\n\n")
            self.wfile.write(b"event: state\ndata: " +
                             json.dumps(public_state(room), ensure_ascii=False).encode("utf-8") + b"\n\n")
            self.wfile.flush()
            while True:
                try:
                    st = sub.get(timeout=12)
                except queue.Empty:
                    cleanup_rooms()
                    if room not in rooms.values() or pid not in room["players"]:
                        break
                    if maybe_finish(room):
                        st = public_state(room)
                    else:
                        st = {"server_time": time.time(), "ping": True}
                self.wfile.write(b"event: state\ndata: " +
                                 json.dumps(st, ensure_ascii=False).encode("utf-8") + b"\n\n")
                self.wfile.flush()
        except Exception:
            pass
        finally:
            room["subs"].pop(pid, None)
            try:
                self.close_connection = True
            except Exception:
                pass


def main():
    port = int(os.environ.get("PORT", 8765))
    os.makedirs(STATIC, exist_ok=True)
    print(f"Hızlı Yazma Yarışı çalışıyor -> http://localhost:{port}  (port: {port})")
    ThreadingHTTPServer(("0.0.0.0", port), Handler).serve_forever()


if __name__ == "__main__":
    main()
