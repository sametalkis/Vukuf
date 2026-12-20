# Çoklu istemci eşitlemesi

## Sürüm kontrolü

Her kasa için sürüm, sunucudaki son paket sıra numarasıdır. Web ve iOS, bekleyen işlemleri ve yerel imleci aynı okuma içinde alır. İstemci normal yükleme başlatırken bu imleci `expectedSeq` olarak gönderir. İstemcinin henüz okumadığı bir sunucu sürümü bu amaçla kullanılamaz.

Sunucu yeni yüklemeyi başlatırken ve tüm parçaları tek işlemde kaydederken sürümü kontrol eder. Başka bir yazma önce tamamlandıysa `409 revision_conflict` döner. İstemci yalnızca reddedilen geçici yüklemeyi bırakır, yerel işlemleri korur, güncel paketleri okur ve bir kez daha dener. Yeniden çakışırsa sonraki eşitlemeyi bekler. Ağ hatasında tamamlanma durumu belirsiz olduğundan aynı yükleme kimliği saklanır. Tamamlanmış bir yüklemenin tekrarı yeni paket üretmez.

MCP yazmaları, okudukları paket sürümü ve anahtar sürümü hâlâ geçerliyse kaydedilir. Eksik çözümlenmiş geçmişten yazma yapılmaz. MCP tarafında bir çakışmadan sonra istemci durumu yeniden okumalıdır. Ayrı MCP çağrıları, aynı isteğin tekrarı olarak tanımlanmaz.

## Çevrimdışı çakışma

Yeni bir yerel oturum gönderilmeyi beklerken birden fazla aktif oturum görünüyorsa istemci yüklemeyi durdurur. Oturumlar ve bekleyen işlemler cihazda kalır. Eşitleme panelinde aktivite, başlangıç ve kimlik ön eki görülebilir. Kullanıcı seçtiği oturumu durdurursa o an bitiş zamanı olarak kaydedilir. İnceleme sırasında değişmiş bir oturumun üzerine yazılmaz.

Bu kontrol tamamlanmış geçmiş kayıtları temizlemez. Birbirinden habersiz iki cihazda başlayıp çevrimdışıyken biten aralıklar hâlâ çakışabilir. Günlük toplam bu aralıkların birleşimini kullanır.

## Kademeli geçiş

1. Önce Worker sürüm kontrolünü destekleyecek şekilde güncellenir. Varsayılan olarak eski istemcilerin sürümsüz yüklemelerine izin verilir.
2. Web ve iOS güncellenir. İstemcilerin bekleyen eski yüklemelerini tamamladığı ve yeni yüklemelerin sürüm gönderdiği doğrulanır.
3. Tüm istemciler hazır olduğunda Worker ortamında `SYNC_REQUIRE_REVISION=true` ile yeni sürümsüz yüklemeler kapatılabilir. Eski sürümler `upgrade_required` yanıtı alır. Daha önce başlatılan işler ve tamamlanmış yüklemelerin onayları korunur.
4. Uyumluluk sorunu görülürse ayarı kaldırmak eski yüklemelere yeniden izin verir. Kasa verilerini, yerel kuyruğu veya imleci sıfırlamak gerekmez.

Bu geçiş için veritabanı şema değişikliği gerekmez. Mevcut `uploads.expectedSeq` alanı kullanılır.
