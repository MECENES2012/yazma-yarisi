# 🏎️ Hızlı Yazma Yarışı

Telefonda da oynanan, **çevrimiçi** hızlı yazma yarışı.
Tek oyunculu (botlara karşı) ve **oda kurup arkadaşlarını davet etme** modu var.

Üç oyun tek adreste:

- 🏎️ **Hızlı Yazma Yarışı** → `/index.html`
- 🔤 **Kelime Bulmaca** → `/kelime.html` (pembe harf çarkı + krossword, şehir manzarası, online oda)
- 🎈 **Harf 2048** → `/harf.html` (eşleştir birleştir, pembe daire teması, online oda)

## Özellikler

- **Tek Oyunculu Yarış** — 3 bot rakibe karşı yazarsın, arabalar hızına göre ilerler
- **Oda Kur / Katıl** — 5 harflik kod verirsin, arkadaşların aynı WiFi'da ya da internetten katılabilir
- Gerçek zamanlı: oyuncuların yazma oranı **canlı** olarak diğer ekranlarda görünür (SSE)
- Hız (kel/dk), isabet yüzdesi, süre, bitiş sıralaması
- **Kalıcı liderlik tablosu** (`data/scores.json` dosyasına yazılır)
- Telefona uygun: büyük dokunmatik butonlar, yapışkan klavye, yapıştırma engelli
- Sıfır bağımlılık: sadece Python 3 standart kütüphanesi (pip install gerekmez)

## Lokal çalıştırma

```powershell
cd yazma-yarisi
python server.py          # varsayılan port: 8765
# farklı port:  $env:PORT=9000 ; python server.py
```

Tarayıcıda aç: <http://localhost:8765>
Telefonla denemek için: aynı bilgisayarın yerel IP'si (örn `http://192.168.1.5:8765`).

## İnternete yayınlama (kalıcı adres)

Proje **Render** veya **Railway** üzerinde ücretsiz yayınlanabilir. İkisi de GitDeposu ister.

### 1) GitHub'a yükle

```powershell
cd yazma-yarisi
git init
git add .
git commit -m "hizli yazma yarisi"
gh repo create yazma-yarisi --public --push     # gh CLI varsa
```

`gh` yoksa: <https://github.com/new> adresinden `yazma-yarisi` adında repo aç,
sonra Repository instructions'daki komutları çalıştır.

### 2) Render'da yayınla (önerilen, ücretsiz)

1. <https://render.com> → **New → Web Service** → GitHub repoyu bağla
2. Ayarlar:
   - **Name**: `hizli-yazma-yarisi`
   - **Runtime**: `Python`
   - **Build Command**: *(boş bırak)*
   - **Start Command**: `python server.py`
   - **Instance Type**: Free
3. **Create Web Service** → 1-2 dakika sonra `https://hizli-yazma-yarisi.onrender.com` adresin hazır.

Render `PORT` değişkenini otomatik verir; sunucu onu kullanır.

> ⚠️ Ücretsiz planda disk geçicidir: yeni deploy/restart'ta liderlik tablosu sıfırlanır.
> Kalıcı olması için Render'da ücretli planda **Disk** ekleyip mount etmen yeterli.

### 3) Railway alternatifi

1. <https://railway.app> → **New Project → Deploy from GitHub repo**
2. **Root Directory**: `yazma-yarisi`, start command: `python server.py`
3. **Settings → Networking → Generate Domain** ile kalıcı adres al.

## Telefonla oynama

Yayın adresini telefonun tarayıcısına yaz → ana ekranda ismini gir →
"Tek Oyunculu Yarış" ya da "Oda Kur" / arkadaşının koduyla "Katıl".
Telefonun klavyesi Türkçe karakter destekler (ı, ğ, ş, ç, ö, ü).

## Dosya yapısı

```
yazma-yarisi/
├─ server.py           # HTTP + SSE sunucusu (sıfır bağımlılık)
├─ static/
│  ├─ index.html       # arayüz
│  ├─ style.css        # mobil uyumlu tema
│  └─ app.js           # oyun mantığı, pist, oda/SSE
├─ data/scores.json    # kalıcı liderlik tablosu
├─ render.yaml         # Render otomatik kurulumu
└─ README.md
```

## API özeti

| Uç | Tip | Açıklama |
|---|---|---|
| `/api/text` | GET | rastgele 3 cümlelik metin |
| `/api/leaderboard` | GET | ilk 15 skor |
| `/api/score` | POST | skor kaydet |
| `/api/room` | POST | oda kur (kod + pid döner) |
| `/api/join` | POST | odaya katıl |
| `/api/start` | POST | yarışı başlat (kurucu) |
| `/api/progress` | POST | ilerleme/bitiş bildir |
| `/api/leave` | POST | odadan ayrıl |
| `/api/events` | GET (SSE) | canlı oda yayını |
