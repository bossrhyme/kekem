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

## Desteklenen borsalar

- **ccxt üzerinden (güvenilir):** `btcturk`, `binance`, `okx`, `bybit`, `gate`, `kucoin`, `mexc`, `htx`.
  USDT/TRY paritesi olmayan borsa otomatik olarak "parite yok" hatasıyla atlanır.
  OKX TR için `OKX_HOSTNAME=tr.okx.com` denenebilir.
- **Özel adaptör (deneysel):** `binancetr` (`/open/v1/market/depth?symbol=USDT_TRY`),
  `paribu` (`/ticker`; Paribu herkese açık emir defteri vermiyor, sadece en iyi alış/satış
  olduğu için sonuçlar `*` ile "yaklaşık" işaretlenir). Bu iki endpoint geliştirme sırasında
  doğrulanamadı; hata verirlerse `lib/exchanges/custom.ts` içindeki parse kısmını cevaba göre düzeltin.
- Eklemek istediğiniz başka borsa (ICRYPEX, Bitlo vb.) için `custom.ts`'ye aynı kalıpta bir fonksiyon
  yazıp `lib/exchanges/index.ts` içindeki `CUSTOM` listesine eklemeniz yeterli.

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

`TRADE_SIZES_USDT` listesindeki her büyüklük denenir, her yön için en kârlısı gösterilir.
Defter yeterince derin değilse miktar kısaltılır (`↓`).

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
