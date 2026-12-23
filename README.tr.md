<p align="center"><img src="assets/logo.svg" alt="SubtitleForge logosu" width="96" height="96"></p>

# SubtitleForge

Çevrimdışı bir altyazı stüdyosu. Sesi dalga formu olarak görün, satırları konuşmaya oturana kadar sürükleyin, yayın
sınırlarına göre denetleyin, tek tıkla onarın ve SRT, VTT, ASS veya SBV olarak dışa aktarın.

[English](README.md) · [Kullanım kılavuzu (İngilizce)](docs/USER_GUIDE.md) · [Mimari](docs/ARCHITECTURE.md) · [Sınırlar](docs/KNOWN_LIMITATIONS.md) · [Güvenlik](SECURITY.md) · [Değişiklikler](CHANGELOG.md)

![Dalga formu, sözlük ve önizleme ile stüdyo](docs/screenshots/studio-light-tr.png)

## Neler yapar?

- **Dalga formlu zaman çizelgesi.** WAV dosyaları parça parça okunur, bu yüzden saatlerce süren sesler de açılabilir.
  MP4, WebM, MP3 ve benzerlerinin sesini tarayıcı çözer. Satırı veya kenarını sürükleyin; konuşmanın sınırına
  mıknatıslanır ve komşu satırda durur. Hepsi klavyeyle de yapılabilir.
- **Kalite denetimi.** Okuma hızı, satır uzunluğu, satır sayısı, en kısa ve en uzun süre, çakışma, boşluk, boş ve bozuk
  satırlar. Hazır kurallar: Netflix Türkçe, Netflix İngilizce, BBC tarzı, YouTube önerisi ve kendi sınırlarınız.
- **Onarım.** Uzun satırları böler, çakışmaları çözer, boşlukları korur ve okuma süresini uzatır. Tek bir kelimeyi bile
  değiştirmez; geri al her şeyi eski hâline getirir. Çözülemeyen sorunlar listede kalır.
- **Sözlük.** Birçok kelimeyi önizleyerek topluca değiştirir: tam kelime, Türkçe `i/İ` ve `ı/I`, düzenli ifadeler.
  Bitmeyen bir ifade üç saniye sonra durdurulur.
- **Kodlamalar.** UTF-8, UTF-16 ve Windows-1254 tanınır. Dosya birden çok yanıta izin veriyorsa bunu söyler; başka bir
  kodlamayla yeniden okuyabilirsiniz. Seçilen kodlamada olmayan harf `?` yapılmaz, adıyla bildirilir.
- **Biçimler.** SRT, VTT, ASS ve SBV okur; bunları ve düz metni yazar.
- **Toplu işlem:** kaydırma, onarım ve sözlükle birçok dosya; tek tek veya tek ZIP olarak.
- 16:9 ve 9:16 **önizleme**, Türkçe ve İngilizce, koyu ve açık tema.

| Denetim (koyu, İngilizce) | Dikey video (açık, İngilizce) | Toplu işlem (koyu, Türkçe) |
|---|---|---|
| ![Denetim](docs/screenshots/studio-dark-en.png) | ![Dikey](docs/screenshots/vertical-light-en.png) | ![Toplu işlem](docs/screenshots/batch-dark-tr.png) |

## Başlatma

**İndirme:** Taşınabilir ZIP ve `SHA256SUMS.txt` dosyası [sürümler sayfasında](https://github.com/zaferaltun05/subtitle-forge/releases/latest).

[Node.js](https://nodejs.org) 22.18 veya daha yenisi ve güncel bir tarayıcı yeterlidir. Kurulum gerekmez.

- **Paket:** ZIP dosyasını açın, `start-subtitleforge.cmd` dosyasını çalıştırın (Windows) veya `sh start-subtitleforge.sh` yazın.
- **Kaynak kod:** `npm start`

Sayfa `http://127.0.0.1:47870` adresinde açılır. `SUBTITLEFORGE_PORT` ile başka bir port seçilebilir.

## Sınırların kaynağı

| Kurallar | Sınırlar | Kaynak |
|---|---|---|
| Netflix, Türkçe | saniyede 17 karakter, satırda 42, 2 satır, 5/6–7 sn, 2 kare boşluk | Netflix [Türkçe kılavuzu](https://partnerhelp.netflixstudios.com/hc/en-us/articles/215342858), [genel gereksinimler](https://partnerhelp.netflixstudios.com/hc/en-us/articles/215758617), [zamanlama](https://partnerhelp.netflixstudios.com/hc/en-us/articles/360051554394) |
| Netflix, İngilizce | saniyede 20 karakter, gerisi aynı | Netflix [İngilizce kılavuzu](https://partnerhelp.netflixstudios.com/hc/en-us/articles/217350977) |
| BBC tarzı | dakikada 180 kelime, satırda 37, 2 satır, 1 sn | İkincil kaynaklar; bu yazılırken BBC sayfaları okunamadı. En kısa süre bizim seçimimizdir. |
| YouTube önerisi | saniyede 20 karakter, satırda 42, 1–7 sn | Bizim önerimiz. YouTube [sınır belirtmiyor](https://support.google.com/youtube/answer/2734698). |

Netflix sayıları yetişkin programları içindir. Kurallar yalnızca sayıları kapsar, kılavuzların tamamını değil: denetimden
geçmek, yayıncının dosyayı kabul edeceği anlamına gelmez. SubtitleForge'un bu şirketlerle bağlantısı yoktur.

## Gizlilik

Sunucu yalnızca kendi bilgisayarınızda dinler, hiçbir şey saklamaz ve yazmaz. Çalışmanız tarayıcınızda saklanır. Video ve
ses dosyaları sayfadan çıkmaz, yerel sunucuya bile gönderilmez.

## Geliştirme

```bash
npm ci              # yalnızca araçlar için: TypeScript ve playwright-core
npm run typecheck
npm test            # 105 test
npm run test:ui     # gerçek Chrome'da 14 kontrol; Edge için BROWSER_CHANNEL=msedge
npm run package     # releases/v1.1.0/ ve SHA256SUMS.txt
npm run smoke       # ZIP'i boş bir klasörde açıp kullanır
```

Programın kendisinin hiçbir bağımlılığı yoktur.

## Nasıl geliştirildi?

SubtitleForge, insan yönlendirmesiyle yapay zekâ kodlama ajanları (Claude Code ve Antigravity) kullanılarak geliştirildi. İnceleme notları: [docs/REVIEW.md](docs/REVIEW.md).

## Lisans

[MIT](LICENSE) · [Üçüncü taraf bildirimleri](THIRD_PARTY_NOTICES.md)
