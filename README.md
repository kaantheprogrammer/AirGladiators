# Air Gladiators

Tarayıcıda oynanan, çok oyunculu 3D it dalaşı oyunu. Uçağını seç, füzelerini yükle, oda kodunu arkadaşlarına gönder.

## Çalıştırma

Node.js 20 veya üstü gerekir.

```bash
npm install
npm start
```

Tarayıcıda `http://localhost:3000` adresini aç. Başka bir port için `PORT` ortam değişkenini ayarla (PowerShell: `$env:PORT=3001; npm start`).

## Arkadaşlarla oynama

- **Aynı ağda:** Sunucu açılırken "Yerel ağ" adresini yazar; arkadaşların o adresi açar. Windows Güvenlik Duvarı sorarsa Node.js'e izin ver.
- **İnternetten:** Projeyi bir VPS'e koyup `npm start` ile çalıştır. Önüne HTTPS için ters vekil (nginx, Caddy) koyarsan `/ws` yolunda WebSocket yükseltmesine izin ver. Tek süreç yeterlidir; odalar bellekte tutulur ve sunucu kapanınca silinir.
- Oda kuran kişi "Davet bağlantısını kopyala" ile `/oda/KOD` bağlantısını paylaşır. Kodu ana ekrana yazmak da olur.

`MAX_ROOMS` aynı anda açık olabilecek oda sayısını belirler (varsayılan 40). Bir odada en fazla 12 uçak uçar.

## Modlar, haritalar, uçaklar

- **Eğitim uçuşu:** Dönmeyi, füze ve top kullanmayı, füzeden kaçmayı yaklaşık iki dakikada adım adım öğretir.
- **Modlar:** Herkes tek, takım savaşı, 1v1 düello (3 raund alan kazanır). Boş yerler istenirse botlarla dolar (acemi, normal, usta).
- **Haritalar:** Gökova Körfezi, Kapadokya ve Erciyes, Kaçkar Dağları. Yükseklikler gerçek veridir; renkler, tarlalar, ormanlar ve köyler oyunda üretilir, uydu görüntüsü kullanılmaz.
- **Uçaklar:** F-16C, F-15C, F-22A, KAAN, Su-35S, Typhoon. Değerleri oynanış için dengelenmiştir, gerçek performans verisi değildir.

## Kontroller

| Tuş | İş |
| --- | --- |
| W / S | Burun aşağı / yukarı |
| A / D | Sola / sağa dön |
| Q / E | İstikamet dümeni |
| Shift / C | Art yakıcı / hava freni |
| Boşluk, sol tık | Top |
| F, sağ tık | Füze. Erken basarsan kilit tamamlanınca atılır |
| X | Fişek / çaf. Erken basarsan doğru anda atılır, ikinci basış hemen atar |
| T, orta tık | Başka hedef seç. Normalde baktığın uçak hedef olur |
| R, tekerlek | Başka füze seç. Normalde mesafeye uygun olan seçilir |
| V (basılı) | Hedefe bak |
| B | Kamera |
| H | Kolay / usta uçuş |
| Tab / Esc | Skor tablosu / menü |

**Füze atmak:** Düşmanı önünde tut, KİLİT yazınca F'ye bas.

**Füzeden kaçmak:** A ya da D ile sert dön. Ekrandaki süre çubuğu yeşil bölgeye girince X ile fişek at. Dönüş ve zamanında fişek birlikte füzeyi çoğu zaman kandırır; erken atılan fişek boşa gider.

Ekranın altındaki yönlendirme o anda basılacak tuşu gösterir. Ayarlar'dan kapatılabilir.

Mühimmat bitince haritada kare ile gösterilen üssün üstünden alçak geçerek ikmal alınır (düelloda ikmal yoktur).

## Geliştirme

```
server/   HTTP + WebSocket sunucusu, oda simülasyonu (60 Hz), botlar
shared/   İki tarafın ortak kodu: uçuş modeli, füzeler, uçak ve silah verileri, ağ protokolü
client/   Arayüz, istemci tahmini, HUD, ses ve WebGL çizimi (client/js/gfx)
data/     Hazır haritalar ve uçak modelleri
tools/    Haritaları ve uçak modellerini üreten betikler
test/     Uçuş, oda ve uçtan uca sunucu testleri
```

- `npm run dev` sunucu dosyaları değişince yeniden başlatır, `npm test` testleri çalıştırır.
- **Uçak veya silah dengesi:** `shared/aircraft.js` ve `shared/weapons.js`. Botların insana karşı davranışı: `shared/rules.js` içindeki `BOT_FIRE`.
- **Yeni uçak:** `shared/aircraft.js` içine verisini, `tools/planes/shapes.mjs` içine gövdesini, `client/js/gfx/aircraft.js` içine boyasını ekle; sonra `cd tools/planes`, `npm install`, `node bake.mjs <uçak>`.
- **Yeni harita:** `shared/maps.js` içine ekle, sonra `npm run bake -- <harita>` çalıştır (yükseklik verisini internetten indirir).

## Kaynaklar

- Yükseklik: [Terrain Tiles](https://registry.opendata.aws/terrain-tiles/) (Mapzen / Tilezen). İçindeki kaynaklar: SRTM (NASA, USGS), EU-DEM (Avrupa Birliği Copernicus verisi kullanılarak üretilmiştir), ETOPO1 (NOAA). [Tam atıf listesi](https://github.com/tilezen/joerd/blob/master/docs/attribution.md).
- Yazı tipleri: Saira ve Chivo Mono, SIL Open Font License (`client/fonts/LICENSE-*.txt`).
- three.js (MIT), ws (MIT).
