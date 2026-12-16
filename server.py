#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""Hızlı Yazma Yarışı — sıfır bağımlılık Python sunucusu.
Gerçek zamanlı çok oyunculu için SSE (Server-Sent Events) kullanır.
Komut:  python server.py   (PORT env değişkeni ile port seçimi)
"""
import hashlib, json, os, random, threading, time, uuid, queue
from http.server import ThreadingHTTPServer, SimpleHTTPRequestHandler
from urllib.parse import urlparse, parse_qs

ROOT = os.path.dirname(os.path.abspath(__file__))
STATIC = os.path.join(ROOT, "static")
DATA_DIR = os.path.join(ROOT, "data")
SCORES_PATH = os.path.join(DATA_DIR, "scores.json")
CITY_PATH = os.path.join(DATA_DIR, "city.json")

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


# ---------------------------------------------------------------- şehir (kule oyunu)
CITY_LOCK = threading.RLock()
WAGE = 5.0               # işçi başına coin/sn
FLOOR_INC = 1.0          # kat başına coin/sn
SHOP_INC = 3.0           # dükkan başına coin/sn
SHOP_COST = 200          # ilk dükkan ücreti (coin) — her dükkândan sonra artar
SHOP_GROW = 1.35         # dükkân fiyat artış çarpanı (her zaman artar)
SHOP_STAFF = 2.0         # dükkânda çalışan işçi başına ek coin/sn
SHOP_PER_WORKER = 2      # dükkân başına çalıştırılabilen işçi
SHOP_MIN_FLOORS = 3      # dükkan için gereken kat
WORKER0 = 35             # ilk işçi ücreti (coin)
FLOOR0 = 45              # ilk kat ücreti (coin)
START_MONEY = 60.0

# parsel düzeni — istemci (sehir.js) ile birebir aynı
PITCH = 780             # parsel adımı (6 hücre) → parseller arası 130px yol
LOT = 650               # parsel boyu (5 hücre)
LOT_COLS = 4            # şehir ızgarası: 4 sütun
LOT_ROWS = 6            # 6 satır → toplam 24 sabit parsel
TOTAL_LOTS = LOT_COLS * LOT_ROWS
SHOP_DX = (-260, -130, 0, 130, 260)     # dükkân hücreleri (parsel içi, 5 sütun)
SHOP_DZ = (-130, 0, 130, 260)           # kule sırası (-260) hariç ön satırlar


def slot_pos(slot):
    """Parsel merkezi: 4×6 ızgara, hücre hizasına uygun (tümü 130px ızgarada)."""
    col = int(slot) % LOT_COLS
    row = int(slot) // LOT_COLS
    return ((2 * col - (LOT_COLS - 1)) * PITCH // 2 + 65,
            (2 * row - (LOT_ROWS - 1)) * PITCH // 2 + 65)


def in_own_lot(p, x, z):
    """Dükkan sadece kendi parselinde (kule sırası hariç ön kısım)."""
    cx, cz = slot_pos(int(p.get("slot", 0)))
    return cx - LOT / 2 <= x <= cx + LOT / 2 and cz - 195 <= z <= cz + LOT / 2

_city = {"accounts": {}, "players": {}}
if os.path.exists(CITY_PATH):
    try:
        _city = json.load(open(CITY_PATH, encoding="utf-8"))
    except Exception:
        _city = {}
_city.setdefault("accounts", {})
_city.setdefault("players", {})
for _p in _city["players"].values():
    _p.setdefault("shops", [])


def take_free_slot():
    """0..23 arası ilk boş parsel (şehirde 24 alan vardır)."""
    used = {int(q.get("slot", -1)) for q in _city["players"].values()}
    return next((s for s in range(TOTAL_LOTS) if s not in used), None)


def city_save():
    with CITY_LOCK:
        os.makedirs(DATA_DIR, exist_ok=True)
        tmp = CITY_PATH + ".tmp"
        with open(tmp, "w", encoding="utf-8") as f:
            json.dump(_city, f, ensure_ascii=False, indent=1)
        os.replace(tmp, CITY_PATH)


def pw_hash(pw, salt):
    return hashlib.sha256((salt + "@" + pw).encode("utf-8")).hexdigest()


# eski kayıtlara parsel ata + dükkânları kendi parselinin hücrelerine taşı
_moved = False
for _p in _city["players"].values():
    if "slot" not in _p:
        _s = take_free_slot()
        _p["slot"] = 0 if _s is None else _s
        _sx, _sz = slot_pos(_p["slot"])
        _cells = [(_sx + _dx, _sz + _dz) for _dz in SHOP_DZ for _dx in SHOP_DX]
        _p["shops"] = [list(_cells[i % len(_cells)]) for i in range(len(_p.get("shops") or []))]
        _moved = True
if _moved:
    city_save()


def city_income(p):
    """Saniyelik toplam gelir: işçi 5, kat 1, dükkan 3 + dükkânda çalışan işçi 2."""
    shops = len(p.get("shops") or [])
    staffed = min(int(p.get("workers", 0)), shops * SHOP_PER_WORKER)
    return (int(p.get("workers", 0)) * WAGE + int(p.get("floors", 0)) * FLOOR_INC
            + shops * SHOP_INC + staffed * SHOP_STAFF)


def shop_cost(p):
    """İlk dükkan 200🪙 — her dükkândan sonra fiyatı artar."""
    return int(round(SHOP_COST * (SHOP_GROW ** len(p.get("shops") or []))))


def city_tick(p):
    """Bekleme süresince biriken gelir (en fazla 8 saat)."""
    now = time.time()
    dt = min(max(0.0, now - float(p.get("last", now))), 8 * 3600)
    p["last"] = now
    p["money"] = round(float(p.get("money", 0)) + city_income(p) * dt, 2)
    return p


def shop_cap(p):
    """Büyüdükçe açılan dükkan hakkı: her 3 katta 1 dükkan."""
    return int(p.get("floors", 0)) // SHOP_MIN_FLOORS


def floor_cost(p):
    return int(FLOOR0 * (1.30 ** int(p.get("floors", 0))))


def worker_cost(p):
    return int(WORKER0 * (1.18 ** int(p.get("workers", 0))))


def worker_cap(p):
    return 2 + int(p.get("floors", 0)) * 2


def public_city(me_key=None):
    with CITY_LOCK:
        players = []
        for key, p in _city["players"].items():
            city_tick(p)
            players.append({"name": p.get("name", "?"), "floors": int(p.get("floors", 0)),
                            "workers": int(p.get("workers", 0)), "me": key == me_key,
                            "slot": int(p.get("slot", 0)),
                            "pos": list(slot_pos(int(p.get("slot", 0)))),
                            "shops": [[round(float(x), 1), round(float(z), 1)]
                                      for x, z in (p.get("shops") or [])]})
        players.sort(key=lambda e: (-e["floors"], e["name"].lower()))
        out = {"server_time": time.time(), "wage": WAGE, "players": players}
        if me_key and me_key in _city["players"]:
            p = _city["players"][me_key]
            out["me"] = {
                "name": p.get("name", "?"), "money": round(float(p["money"]), 2),
                "floors": int(p.get("floors", 0)), "workers": int(p.get("workers", 0)),
                "floor_cost": floor_cost(p), "worker_cost": worker_cost(p),
                "worker_cap": worker_cap(p),
                "income": round(city_income(p), 2),
                "shop_cost": shop_cost(p), "shop_cap": shop_cap(p),
                "shops": len(p.get("shops") or []),
                "rank": next((i for i, e in enumerate(players) if e["me"]), 0) + 1,
            }
        return out


def city_auth(b):
    token = str(b.get("token") or "").strip()
    if not token:
        return None
    with CITY_LOCK:
        for key, acc in _city["accounts"].items():
            if acc.get("token") == token:
                return key
    return None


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
        if u.path == "/api/city":
            return self.jsend(public_city(city_auth(self.qs(u))))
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
        # -- şehir: kayıt / giriş / aksiyon -------------------------
        if u.path == "/api/city/register":
            name = str(b.get("name") or "").strip()[:14]
            pw = str(b.get("pass") or "")
            if len(name) < 2:
                return self.jsend({"error": "İsim en az 2 harf olsun"}, 400)
            if len(pw) < 4:
                return self.jsend({"error": "Şifre en az 4 karakter olsun"}, 400)
            key = name.lower()
            with CITY_LOCK:
                if key in _city["accounts"]:
                    return self.jsend({"error": "Bu isim zaten kayıtlı — Giriş Yap'a bas"}, 400)
                salt = uuid.uuid4().hex[:8]
                token = uuid.uuid4().hex
                _city["accounts"][key] = {"name": name, "salt": salt,
                                          "hash": pw_hash(pw, salt), "token": token}
                _slot = take_free_slot()
                if _slot is None:
                    # 25. kişi: şehir dolu → EN KÜÇÜK kule yıkılır, yeri ona verilir
                    _vkey, _v = min(_city["players"].items(), key=lambda kv: (
                        kv[1].get("floors", 0), kv[1].get("workers", 0),
                        len(kv[1].get("shops") or []), kv[1].get("last", 0)))
                    _city["players"].pop(_vkey, None)
                    _city["accounts"].pop(_vkey, None)
                    _slot = take_free_slot()
                    if _slot is None:
                        _slot = 0
                _city["players"][key] = {"name": name, "money": START_MONEY,
                                         "floors": 0, "workers": 0, "last": time.time(),
                                         "slot": _slot}
                city_save()
            return self.jsend({"token": token, **public_city(key)})
        if u.path == "/api/city/login":
            name = str(b.get("name") or "").strip()[:14]
            pw = str(b.get("pass") or "")
            key = name.lower()
            with CITY_LOCK:
                acc = _city["accounts"].get(key)
                if not acc or acc.get("hash") != pw_hash(pw, acc.get("salt", "")):
                    return self.jsend({"error": "İsim veya şifre yanlış"}, 400)
                if not acc.get("token"):
                    acc["token"] = uuid.uuid4().hex
                    city_save()
                token = acc["token"]
            return self.jsend({"token": token, **public_city(key)})
        if u.path == "/api/city/action":
            key = city_auth(b)
            if not key:
                return self.jsend({"error": "Önce giriş yap"}, 401)
            with CITY_LOCK:
                p = _city["players"].get(key)
                if not p:
                    return self.jsend({"error": "Hesap bulunamadı"}, 401)
                city_tick(p)
                t = str(b.get("type") or "")
                if t == "build":
                    c = floor_cost(p)
                    if float(p["money"]) < c:
                        return self.jsend({"error": "Para yetmiyor — işçi tut, para biriktir"}, 400)
                    p["money"] = round(float(p["money"]) - c, 2)
                    p["floors"] = int(p.get("floors", 0)) + 1
                elif t == "hire":
                    if int(p.get("workers", 0)) >= worker_cap(p):
                        return self.jsend({"error": "İşçi kapasitesi doldu — önce kat inşa et"}, 400)
                    c = worker_cost(p)
                    if float(p["money"]) < c:
                        return self.jsend({"error": "Para yetmiyor — bekle, para biriktir"}, 400)
                    p["money"] = round(float(p["money"]) - c, 2)
                    p["workers"] = int(p.get("workers", 0)) + 1
                elif t == "shop":
                    try:
                        x = float(b.get("x", 0)); z = float(b.get("z", 0))
                    except Exception:
                        return self.jsend({"error": "geçersiz konum"}, 400)
                    if not in_own_lot(p, x, z):
                        return self.jsend({"error": "Sadece kendi alanına dükkan kurabilirsin"}, 400)
                    if int(p.get("floors", 0)) < SHOP_MIN_FLOORS:
                        return self.jsend({"error": "Dükkan için önce 3 kat inşa et"}, 400)
                    shops = p.get("shops") or []
                    if len(shops) >= shop_cap(p):
                        return self.jsend({"error": "Dükkan hakkın doldu — her 3 katta 1 dükkan açılır"}, 400)
                    c = shop_cost(p)
                    if float(p["money"]) < c:
                        return self.jsend({"error": f"Para yetmiyor — dükkan {c}🪙"}, 400)
                    p["money"] = round(float(p["money"]) - c, 2)
                    p["shops"] = shops + [[x, z]]
                elif t == "shopmove":
                    try:
                        i = int(b.get("i", -1))
                        x = float(b.get("x", 0)); z = float(b.get("z", 0))
                    except Exception:
                        return self.jsend({"error": "geçersiz konum"}, 400)
                    shops = p.get("shops") or []
                    if i < 0 or i >= len(shops):
                        return self.jsend({"error": "Dükkan bulunamadı"}, 400)
                    if not in_own_lot(p, x, z):
                        return self.jsend({"error": "Dükkanı sadece kendi alanının içinde taşı"}, 400)
                    shops[i] = [x, z]
                    p["shops"] = shops
                else:
                    return self.jsend({"error": "geçersiz işlem"}, 400)
                city_save()
            return self.jsend(public_city(key))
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
