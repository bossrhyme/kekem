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

## Hesaplama

`A`'da `q` USDT alıp `B`'de satmak için:

```
maliyet   = A'nın asks seviyelerinde q kadar ilerleyerek ödenen TL
gelir     = B'nin bids seviyelerinde q kadar ilerleyerek alınan TL
komisyon  = maliyet × takerA + gelir × takerB
transfer  = (sadece TRANSFER_MODE=transfer) USDT çekim ücreti_A × ort. satış fiyatı + TL çekim ücreti_B
net       = gelir − maliyet − komisyon − transfer
net %     = net / maliyet × 100
```

Varsayılan işlem büyüklüğü **50.000 USDT**'dir (`TRADE_SIZES_USDT`). Birden fazla büyüklük
yazarsanız her biri denenir, her yön için en kârlısı gösterilir. Defter yeterince derin değilse miktar
kısaltılır (`↓`). Borsa tablosundaki "Ort. alış / Ort. satış" sütunları da `REF_SIZE_USDT` (varsayılan
50.000) kadar alım/satımda defterde ulaşılan ortalama fiyattır.

**Kâr eşiği:** iki taraf %0,1 taker ise fark en az ~%0,2 olmadan kâr yoktur. USDT/TRY genelde çok
likit olduğu için gerçek fırsatlar nadir ve kısa sürelidir; komisyon oranlarınızı `TAKER_FEES` ile
**mutlaka kendi seviyenize göre** girin, varsayılanlar tahminidir.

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

- Varsayılan **kağıt üzerinde** çalışır: fırsatı loglar (`logs/trades.jsonl`) ve Telegram'a yollar.
- `LIVE_TRADING=true` ile canlı emir verir; yalnızca ccxt borsaları ve yaklaşık olmayan fırsatlar için.
- İki bacağı aynı anda **limit emir** olarak gönderir (fiyat = defterde ulaşılan en kötü seviye,
  yani hemen eşleşmesi beklenir), `BOT_FILL_WAIT_MS` sonra dolmayan kısmı iptal eder, dengesizlik
  varsa Telegram'a uyarı gönderir.
- İşlem büyüklüğü `MAX_TRADE_USDT` ve mevcut bakiyelerle sınırlanır; işlemler arası `BOT_COOLDOWN_MS` beklenir.
- Bakiye dengeleme (rebalance) otomatik **değildir**.

> ⚠️ Canlı emir kodu gerçek borsalara karşı test edilmedi. Önce kağıt üzerinde günlerce çalıştırın,
> sonra çok küçük `MAX_TRADE_USDT` ile deneyin. Bacak riski (bir taraf dolup diğeri dolmazsa),
> kayma ve API kesintileri gerçek zarar doğurabilir. API anahtarlarına **çekim izni vermeyin**.
