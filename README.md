# USDT/TRY Arbitraj Tarayıcı ve Bot

Türk kullanıcılara açık borsalardaki **USDT/TRY** emir defterlerini paralel çeker, her
borsa çifti için (A'dan al → B'de sat) **emir defteri derinliğine göre ortalama fiyatı**,
**taker komisyonlarını** ve isteğe bağlı **transfer/çekim ücretlerini** düşerek net kârı hesaplar.

| Parça | Ne yapar | Nerede çalışır |
|---|---|---|
| `app/page.tsx` | Canlı tablo (her 3-30 sn'de bir yenilenir) | Vercel ✅ |
| `GET /api/scan` | Anlık tarama, JSON | Vercel ✅ |
| `GET /api/cron` | Tarama + eşik üstü fırsatta Telegram bildirimi | Vercel ✅ (zamanlama kısıtlı, aşağıya bakın) |
| `npm run bot` | Sürekli döngü, kağıt üzerinde veya **canlı emir** | VPS / kendi sunucunuz ⚠️ Vercel'de değil |

## Desteklenen borsalar (SPK listesindeki platformlar)

| SPK listesindeki platform | Bottaki kimlik | Nasıl | Durum |
|---|---|---|---|
| Btcturk | `btcturk` | ccxt | Resmi API, güvenilir |
| Binance Turkey | `binancetr` | özel adaptör | Herkese açık API var, adres doğrulanmadı |
| OKX TR | `okx` | ccxt (`OKX_HOSTNAME=tr.okx.com` denenebilir) | Global OKX'te USDT-TRY listeleniyor |
| Bybit | `bybit` | ccxt (`BYBIT_HOSTNAME=bybit.tr` denenebilir) | USDT/TRY Ağustos 2024'te açıldı |
| Gate | `gate` | ccxt | USDT/TRY varsa çalışır, yoksa gizlenir |
| KuCoin TR | `kucoin` | ccxt | Aynı |
| Mexc | `mexc` | ccxt | Aynı |
| WhiteBIT | `whitebit` | ccxt | Aynı |
| Cointr | `cointr` | özel adaptör | Önce güncel v2 (`api.cointr.com/api/v2/spot/market/orderbook`), olmazsa eski v1 (`api.cointr.pro`) |
| Paribu | `paribu` | özel adaptör | Herkese açık emir defteri yok, sadece ticker (yaklaşık) |

Bunlar dışındaki platformların (Arbitex, Bilira, Bitexen, Bitlo, Bluex, Citypay, CLTS, Dyor, Finnova,
Futurance, Fuze, Garanti BBVA Kripto, GMS Global, Hotto, Inveo, Kripdome, Kriptrade, Kuantist,
Magician of Meta, Midas, Onsmaster, Rootech, Safebit, Stablex, Yuex) için herkese açık, belgelenmiş bir
emir defteri API'si bulunamadı. Biri API yayınlarsa `lib/exchanges/custom.ts`'ye aynı kalıpta bir
fonksiyon yazıp `lib/exchanges/index.ts` içindeki `CUSTOM` listesine eklemek yeterli.

Veri alınamayan borsalar tabloda gizlenir; sebebi tablonun altındaki açılır listede görünür.

## Hesaplama: dört emir yöntemi, binde (‰) olarak

Her borsa çifti için (A'da al → B'de sat) dört yöntem ayrı ayrı hesaplanır. Varsayılan hacim
**1.000.000 USDT**'dir (`TRADE_SIZES_USDT`).

| Yöntem | Alış (A) | Satış (B) | Komisyon |
|---|---|---|---|
| **Limit al + limit sat** (`maker`) | A'nın en iyi alış fiyatına bekleyen emir | B'nin en iyi satış fiyatına bekleyen emir | iki taraf maker |
| **Limit al + piyasa sat** (`maker_taker`) | A'nın en iyi alış fiyatına bekleyen emir | B'nin alış emirlerinde 1M USDT kadar ilerlenir | A maker, B taker |
| **Piyasa al + limit sat** (`taker_maker`) | A'nın satış emirlerinde 1M USDT kadar ilerlenir | B'nin en iyi satış fiyatına bekleyen emir | A taker, B maker |
| **Piyasa al + piyasa sat** (`taker`) | defterde ilerlenir | defterde ilerlenir | iki taraf taker |

```
maliyet   = alış fiyatı (limitte yazılan fiyat, piyasada defterdeki ortalama) × miktar
gelir     = satış fiyatı × miktar
komisyon  = maliyet × (A'nın maker ya da taker oranı) + gelir × (B'nin maker ya da taker oranı)
net       = gelir − maliyet − komisyon − transfer
net binde = net / maliyet × 1000
```

Örnek: 1M USDT, A'da 51,17'den limit al, B'de 51,21'den limit sat, taraf başı %0,02 maker →
brüt 40.000 TL, komisyon 20.476 TL, **net 19.524 TL = binde 0,38**.

Sayfada:
- **Borsa × borsa matrisi**: seçili yöntem için her A→B çiftinin net kârı binde. Satır = alınan borsa,
  sütun = satılan borsa. Hücrenin üstüne gelince TL karşılığı görünür.
- **Çiftler tablosu**: seçili yöntemin fiyatları, miktarı, komisyonu ve net TL'si; yanında dört
  yöntemin binde değerleri yan yana.
- Limit fiyatların yanında `L` yazar; üstüne gelince o fiyatta kuyrukta önünüzde bekleyen miktar görünür.

**Limit emir uyarısı:** Limit (maker) hesapları emrin yazılan fiyattan **tamamen dolacağını** varsayar.
Bu garanti değildir: 1M USDT'nin dolması için karşı tarafta o kadar işlem olması ve önünüzdeki kuyruğun
erimesi gerekir. Bir taraf dolup diğeri dolmazsa açık pozisyon kalır. Bu yüzden `maker` sonuçları
çoğu zaman pozitif görünür ama gerçekleşmesi en belirsiz olanlardır. `maker_taker` / `taker_maker`
yöntemlerinde bir taraf anında kapatıldığı için risk daha düşüktür.

Komisyon oranlarınızı `TAKER_FEES` ve `MAKER_FEES` ile **mutlaka kendi seviyenize göre** girin;
varsayılanlar tahminidir ve maker için de taker oranı kullanılır.

### `inventory` vs `transfer` modu
- **inventory (önerilen):** Her iki borsada önceden TL ve USDT tutarsınız; işlem anında transfer
  yapılmaz. Bakiyeler zamanla bir tarafa kayar, arada dengelersiniz (o maliyet işlem başına değil).
- **transfer:** Her işlemde USDT'yi karşı borsaya göndermiş gibi çekim ücretleri düşülür. Transfer
  dakikalar sürdüğü için bu modda fiyat riski vardır; daha çok "fırsat gerçek mi" kontrolü içindir.

## Kurulum

```bash
npm install
```

```bash
cp .env.example .env.local
```

```bash
npm test          # hesaplama testleri
```

```bash
npm run scan      # terminalde tek tarama
```

```bash
npm run dev       # http://localhost:3000
```

## Vercel'de çalışır mı?

**Tarayıcı, dashboard ve bildirim kısmı: evet.** **7/24 otomatik işlem yapan bot kısmı: önerilmez.**

Çalışan kısımlar:
- `vercel.json` fonksiyonları **Frankfurt (`fra1`)** bölgesine koyar. Bu önemli: Binance ve Bybit
  ABD IP'lerini engeller, varsayılan bölge (ABD) ile bu borsalar hata verir. Frankfurt Türkiye'ye de yakın.
- Dashboard açıkken tarayıcı `/api/scan`'i periyodik çağırır, sunucusuz fonksiyon her seferinde taze defter çeker.
- `ccxt` `serverExternalPackages` olarak işaretli, paket boyutu sınırının çok altında.

Kısıtlar:
- **Cron sıklığı:** Vercel Hobby planında cron günde en fazla **1 kez** çalışır (`vercel.json`'daki
  günlük ayar bu yüzden). Dakikada bir için Pro plan gerekir. Ücretsiz alternatif: cron-job.org veya
  GitHub Actions ile `https://<proje>.vercel.app/api/cron?key=<CRON_SECRET>` adresini 1-5 dakikada bir çağırmak.
  Yine de arbitraj fırsatları genelde saniyeler sürer; dakikalık tarama çoğunu kaçırır.
- **Durum yok:** Fonksiyonlar her çağrıda soğuk başlayabilir, açık emirleri/bakiyeleri takip eden
  uzun ömürlü bir süreç yok.
- **Sabit IP yok:** Borsa API anahtarlarında IP kısıtlaması (whitelist) kullanamazsınız. Gerçek
  parayla işlem yapan anahtarı IP kısıtsız bırakmak risklidir.
- **Gecikme:** Her taramada TLS bağlantısı + market yükleme. WebSocket ile sürekli dinleme yapılamaz.

**Öneri:** Vercel'de dashboard + bildirim; gerçek emir için `npm run bot`'u Türkiye/Frankfurt'a yakın,
sabit IP'li küçük bir VPS'te (Hetzner, DigitalOcean vb.) `pm2` veya `systemd` ile çalıştırın.

### Vercel'e yükleme

```bash
npx vercel
```

Ardından Vercel panelinde *Settings → Environment Variables* kısmına `.env.example`'daki değişkenleri
(en az `TAKER_FEES`, `CRON_SECRET`, isterseniz `TELEGRAM_*`) girin ve `npx vercel --prod` ile yayınlayın.
GitHub reposuna push edip Vercel'de "Import Project" de diyebilirsiniz.

## Bot (`npm run bot`)

Yöntem `BOT_STRATEGY` ile seçilir:

- **`maker` (varsayılan)**: A'da en iyi alış fiyatına limit alış, B'de en iyi satış fiyatına limit satış
  yazar. `BOT_POLL_MS` aralıkla dolumu kontrol eder. `MAKER_TIMEOUT_MS` dolunca kalanları iptal eder;
  iki bacak farklı miktarda dolduysa geride kalan bacağı piyasa emriyle tamamlayıp pozisyonu kapatır.
- **`maker_taker`**: A'da limit alış bekletir; her dolan parçayı anında B'de piyasa emriyle satar.
  B'de satış artık kârlı değilse limit emri iptal eder.
- **`taker_maker`**: B'de limit satış bekletir; her dolan parçayı anında A'dan piyasa emriyle alır.
- **`taker`**: iki tarafa aynı anda hemen dolacak emir.

Ortak kurallar:
- Varsayılan **kağıt üzerinde** çalışır: fırsatı loglar (`logs/trades.jsonl`) ve Telegram'a yollar.
  `LIVE_TRADING=true` ile canlı emir verir; yalnızca ccxt borsaları ve yaklaşık olmayan fırsatlar için.
- Limit emirler destekleyen borsalarda **post-only** gönderilir (anında dolup taker olmasın diye).
  Post-only olmayan borsalarda (Btcturk, HTX) emirden hemen önce defter kontrol edilir; fiyat karşı
  tarafa değiyorsa emir verilmez.
- Piyasa bacağı, defterde ilerleyip ulaşılan fiyata limit emir olarak verilir; dolmayan kısmı iptal edilir.
- İşlem büyüklüğü `MAX_TRADE_USDT` ve mevcut bakiyelerle sınırlanır; işlemler arası `BOT_COOLDOWN_MS` beklenir.
- İki bacak eşitlenemezse Telegram'a uyarı gönderilir. Bakiye dengeleme (rebalance) otomatik **değildir**.
- Emir mantığı `lib/executor.ts` içindedir ve `tests/executor.test.ts` sahte borsayla test eder.

> ⚠️ Canlı emir kodu gerçek borsalara karşı test edilmedi. Önce kağıt üzerinde günlerce çalıştırın,
> sonra çok küçük `MAX_TRADE_USDT` ile deneyin. Bacak riski (bir taraf dolup diğeri dolmazsa),
> kayma ve API kesintileri gerçek zarar doğurabilir. API anahtarlarına **çekim izni vermeyin**.
