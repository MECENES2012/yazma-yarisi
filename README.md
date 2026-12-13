# 🏎️ Hızlı Yazma Yarışı

Telefonda da oynanan, **çevrimiçi** oyun sitesi.
Tek oyunculu (botlara karşı) ve **oda kurup arkadaşlarını davet etme** modu var.

Dört oyun tek adreste:

- 🏎️ **Hızlı Yazma Yarışı** → `/index.html`
- 🔤 **Kelime Bulmaca** → `/kelime.html` (pembe harf çarkı + krossword, şehir manzarası, online oda)
- 🎈 **Harf 2048** → `/harf.html` (eşleştir birleştir, pembe daire teması, online oda)
- 🏙️ **Şehrim** → `/sehir.html` (3D kule şehri: isim+şifreyle kayıt ol, temelden kule kur, işçi tut, dükkan aç)

## Özellikler

- **Tek Oyunculu Yarış** — 3 bot rakibe karşı yazarsın, arabalar hızına göre ilerler
- **Oda Kur / Katıl** — 5 harflik kod verirsin, arkadaşların aynı WiFi'da ya da internetten katılabilir
- Gerçek zamanlı: oyuncuların yazma oranı **canlı** olarak diğer ekranlarda görünür (SSE)
- Hız (kel/dk), isabet yüzdesi, süre, bitiş sıralaması
- **Kalıcı liderlik tablosu** (`data/scores.json` dosyasına yazılır)
- Telefona uygun: büyük dokunmatik butonlar, yapışkan klavye, yapıştırma engelli
- Sıfır bağımlılık: sadece Python 3 standart kütüphanesi (pip install gerekmez)

### 🏙️ Şehrim (kule şehri)

- **İsim + şifre** ile kayıt ol / giriş yap (şifreler sha256 ile saklanır)
- Herkes kendi **kulesini temelden** kurar; şehirde **herkesin kulesi görünür**
- **👷 İşçi tut**: her işçi saniyede **+5🪙** kazandırır
- **🏗 Kat inşa et**: her kat saniyede **+1🪙** verir, kuleyi büyütür, işçi kapasitesini artırır
- **🏪 Dükkan aç**: 3 kat sonrası, **kendi parseline** (beyaz kesikli çerçeve) dokunarak kurulur — saniyede **+3🪙**; her dükkân bir öncekinden pahalıdır
- **Herkesin kendi alanı (parseli) vardır**: dükkânlar sadece kendi parselinde kurulur/taşınır (uzun bas), alan dolunca dükkânlar hücreye **üst üste** dizilir; parseller arasında **yollar** vardır
- Para birimi **🪙 coin**; çevrimdışıyken de gelir birikir (en fazla 8 saat)
- **Tam ekran 3D harita**: parmakla **kaydır** (döndürme yok), iki parmakla uzaklaş — binalar hep kareye sığar (otomatik uzaklaşma)
- Tüm veriler `data/city.json` dosyasına yazılır (yeniden başlatmada kaybolmaz)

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
│  ├─ index.html       # Hızlı Yazma Yarışı arayüzü
│  ├─ app.js / style.css
│  ├─ harf.html/css/js # Harf 2048
│  ├─ kelime.html/css/js # Kelime Bulmaca (17 bölüm)
│  └─ sehir.html/css/js  # Şehrim (3D kule şehri)
├─ data/scores.json    # kalıcı liderlik tabloları
├─ data/city.json      # şehir hesapları, kuleler, dükkanlar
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
| `/api/city` | GET | şehir durumu (kuleler + dükkanlar, halka açık) |
| `/api/city/register` | POST | şehir hesabı aç (isim + şifre → token) |
| `/api/city/login` | POST | şehir hesabına giriş |
| `/api/city/action` | POST | `build` / `hire` / `shop` (token ister) |
