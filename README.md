# Luau Beautifier & Deobfuscator

Tarayıcıda tamamen istemci tarafında çalışan, dış bağımlılığı olmayan Luau / Lua kod güzelleştirici ve matematiksel sadeleştirici.

## Özellikler
- **Matematik Sadeleştirme (Constant Folding):** `(-757+775)` → `18`, `(67444-959+331)` → `66816`, sabit karşılaştırmalar ve `not true/false` ifadelerini otomatik hesaplar.
- **Bitwise / MBA Çözümü:** `bit32` çağrılarını ve yerel `band` / `bxor` / `lshift` / `rshift` / `math.floor` takma adlarını otomatik tanıyıp sabit çağrıları (ör. `bxor(a, b) + 2 * band(a, b)`) sadeleştirir.
- **String Escape Çözümü:** `"\115\116\114\105\110\103"` gibi ondalık/hex kaçış dizilerini `"string"` olarak çözer (ikili/binary payload verilerini bozmaz).
- **Tablo Erişimi Sadeleştirme:** `env["string"]["char"]` → `env.string.char`.
- **Karmaşık Değişken Yeniden Adlandırma (İsteğe Bağlı):** `Il1lI1l1...` tarzı okunması zor değişkenleri `v1`, `v2`, ... şeklinde adlandırır.
- **Blok Tabanlı Biçimlendirme:** `;` ayraçlarını böler, `if`/`for`/`while`/`function`/`repeat`/`end` bloklarını ve tabloları düzgün girintiler.

## GitHub Pages ile Yayınlama
1. Bu klasördeki tüm dosyaları (`.github/workflows/deploy.yml` dahil) yeni bir GitHub deposunun `main` dalına yükleyin.
2. GitHub deposunda **Settings → Pages** bölümüne gidin.
3. **Build and deployment → Source** seçeneğini **GitHub Actions** olarak değiştirin.
4. `main` dalına yapılan her push işleminde (veya **Actions** sekmesinden manuel tetiklemede) site otomatik olarak yayınlanır.
