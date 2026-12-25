# Zil Nöbetçisi

![CI](https://github.com/sayhakilic61/zil-nobetcisi/actions/workflows/ci.yml/badge.svg)
![Lisans](https://img.shields.io/badge/Lisans-T%C3%BCm%20Haklar%C4%B1%20Sakl%C4%B1-8A2BE2)
![Bağımlılık: 0](https://img.shields.io/badge/ba%C4%9F%C4%B1ml%C4%B1l%C4%B1k-0-0b5d46.svg)

İşitme engelliler için: **kapı zilini öğrenir, çaldığında ekranı renkle doldurur ve telefonu titretir.** Eski bir telefonu şarja takıp salona koymak yeterli.

**Dene:** https://sayhakilic61.github.io/zil-nobetcisi/

> **EN:** Turns an old phone into a visual doorbell for deaf and hard-of-hearing people. Teach it your own doorbell once; when it rings, the whole screen changes colour and the phone vibrates. It also looks for the ISO 8201 (T3) smoke alarm pattern. All audio is processed on the device, nothing is recorded or sent. Not a certified safety device.

![Dinleme ve uyarı ekranları](docs/ekran.png)

## Nasıl kullanılır?

1. Sayfayı aç, sese bir ad ver ve **Öğret**'e bas.
2. 4 saniye içinde zili bir kez çaldır.
3. Telefonu şarja tak, ekranı görebileceğin bir yere koy.

Fırın, çamaşır makinesi ya da bebek telsizi gibi 12 farklı ses öğretebilirsin.

## Nasıl çalışır?

```mermaid
flowchart LR
    M[Mikrofon] --> F[FFT, 50 ms adım]
    F --> B[32 logaritmik bant<br/>250 Hz - 8 kHz]
    B --> Z[Ortam zeminini çıkar<br/>son 6 sn, %30 dilim]
    Z --> P{Parmak iziyle<br/>benzerlik 0,72 üstü mü?}
    P -->|evet| U[Renk + titreşim]
    F --> T{3 bip + ara deseni?<br/>3 kHz ya da 520 Hz}
    T -->|evet| D[Duman alarmı ekranı]
```

Yapay zekâ modeli indirilmez. Zilin zaman ve frekans deseni küçük bir tabloya dönüştürülür ve gelen sesle karşılaştırılır.

## Güvenlik ve erişilebilirlik

- Ses kaydedilmez. Tarayıcıda yalnızca geri dinlenemeyen sayısal parmak izi saklanır.
- `connect-src 'none'`: sayfanın ağ bağlantısı açmasını tarayıcı engeller.
- Yanıp sönme saniyede bir ve yumuşak geçişlidir; ışığa duyarlı epilepsi için kapatılabilir ve "hareketi azalt" ayarına uyar.
- Ekran okuyucu ve klavye ile kullanılabilir.

## Sınırlar

- **Sertifikalı bir güvenlik cihazı değildir.** Duman ve yangın için onaylı, ışıklı ya da titreşimli bir alarm kullan.
- Ölçüm yapay seslerle yapıldı: 60 zilden 58'i tanındı, 180 farklı seste hatalı alarm çıkmadı. Gerçek evlerde yankı ve mesafe sonucu düşürebilir; kurduktan sonra birkaç kez dene.
- Sayfa ve ekran açık kalmalıdır. Arka planda güvenilir dinleyemez.
- iPhone'da web sayfaları titreşim kullanamaz; orada yalnızca ekran uyarısı çalışır.

## Çalıştırma

```bash
node --test tests/*.test.js     # Node.js 20+
python3 -m http.server 8000     # http://localhost:8000 (mikrofon için https ya da localhost gerekir)
```

## Lisans

**Tüm Hakları Saklıdır.** Kod yalnızca görüntüleme ve inceleme içindir; yazılı izin olmadan kopyalanamaz, değiştirilemez, dağıtılamaz veya başka projelerde kullanılamaz. Ayrıntılar ve FSEK uyarısı: [LICENSE](LICENSE). Canlı sayfayı kullanmak serbesttir.
