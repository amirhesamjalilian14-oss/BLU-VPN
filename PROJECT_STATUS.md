# وضعیت پروژه BLU VPN (`PROJECT_STATUS.md`)

## ۱. مشخصات پایه پروژه

| ویژگی | مقدار ثبت‌شده |
| --- | --- |
| **نام برنامه** | `BLU VPN` |
| **نام سازنده** | `BLU Team` |
| **شناسه برنامه (`applicationId`)** | `com.bluvpn.app` |
| **پایه پروژه و هسته** | Fork رسمی `2dust/v2rayNG` (نسخه `2.4.4`) + هسته `Xray-core` (`libv2ray.aar` + `hev-socks5-tunnel`) |
| **آدرس داخلی رابط WebView** | `https://bluvpn.local/` (بارگذاری از `assets/bluvpn.html` با `shouldInterceptRequest`) |
| **معماری ارتباط (Bridge)** | `window.Abinet.call(id, method, argsJson)` ← `window.__abiRes(id, ok, json)` و `window.__abiEvt(name, json)` |
| **مرحله فعلی** | **مرحله ۱ — ساخت و تحویل APK پایه (تکمیل و ساخته شد در GitHub Actions)** |

---

## ۲. خلاصه بررسی سورس واقعی `v2rayNG`

قبل از اعمال هرگونه تغییر، سورس واقعی موجود در پوشه `V2rayNG/` بررسی و مستند شد:

1. **نسخه ابزارهای ساخت:** Gradle `9.9.3`، Android Gradle Plugin `9.5.2`، Kotlin `2.4.21`، Java `17` (اجرای CI با JDK `21`)، `minSdk = 24`، `targetSdk = 37`، `compileSdk = 37.1`.
2. **ساختار پکیج و JNI:** فضای نام کد (`namespace = "com.v2ray.ang"`) حفظ شد تا تمام کلاس‌های اصلی و باینری JNI تونل (`-DPKGNAME=com/v2ray/ang/service` در `compile-hevtun.sh`) بدون هیچ خطای `UnsatisfiedLinkError` کار کنند، و هم‌زمان `applicationId = "com.bluvpn.app"` جایگزین شد و متد `Utils.isXray()` برای شناسه جدید به‌روزرسانی گردید.
3. **فرآیند سرویس VPN:** سرویس‌های هسته (`CoreVpnService`، `CoreProxyOnlyService`، `CoreRootService`) در پردازش مستقل `:daemon` اجرا می‌شوند. شروع و توقف فقط از طریق `LauncherManager` و دریافت وضعیت واقعی از طریق `MessageHelper` (`MSG_REGISTER_CLIENT` و `BROADCAST_ACTION_ACTIVITY`) انجام می‌شود.
4. **مسیر واقعی فایل‌های Geo:** متد `SettingsManager.initAssets(context, assets)` فایل‌های `geoip.dat` و `geosite.dat` را در اولین اجرا از `assets/` به مسیر واقعی `Utils.userAssetPath(context)` که مستقیماً به `Libv2ray.initCoreEnv` داده می‌شود منتقل می‌کند.
5. **اسکنر QR واقعی:** کلاس `com.v2ray.ang.ui.mobile.ScannerActivity` مقدار اسکن‌شده را با کلید `"SCAN_RESULT"` برمی‌گرداند.

---

## ۳. کارهای انجام‌شده در مرحله ۱ (APK پایه)

- تولید آیکون اختصاصی `icon.png` (زمینه سفید خالص `#FFFFFF` و حرف **B** آبی تیره `#0B2D6B` با خوانایی بالا در ابعاد کوچک) و ساخت خودکار تمام آیکون‌های `ic_launcher`، `ic_launcher_round`، `ic_launcher_foreground` (Adaptive) و آیکون‌های اعلان `ic_stat_name`.
- تعبیه آفلاین فونت `Vazirmatn` (`Vazirmatn-VF.woff2` به همراه مجوز `OFL.txt`) و `React 18` (`React.createElement` بدون JSX) داخل پروژه تا رابط کاربری حتی بدون اینترنت اولیه بلافاصله بارگذاری شود.
- ساخت فایل مستقل `index.html` (و کپی خودکار به `V2rayNG/app/src/main/assets/bluvpn.html`) شامل:
  - تم تاریک و روشن اختصاصی + حالت سبک (**Lite Mode**) بدون Blur و بدون انیمیشن سنگین + `content-visibility: auto`.
  - تغییر زنده زبان فارسی (راست‌چین) و انگلیسی (چپ‌چین).
  - سیستم دکمه‌های تفکیک‌شده بر اساس کاربرد (دکمه اصلی اتصال، دکمه متمایز قطع اتصال، دکمه لغو اتصال با Generation Counter، دکمه افزودن، دکمه به‌روزرسانی، انتخاب‌گر حالت اتصال و گروه، و تنظیمات).
  - نمایش وضعیت واقعی VPN از طریق `getStatus`، سرعت واقعی دانلود/آپلود از طریق `TrafficStats` مربوط به UID برنامه (فقط هنگام مشاهده صفحه اصلی)، و عدم نمایش هرگونه عدد ساختگی (`—` / `unknown` تا زمان دریافت داده واقعی از هسته).
- ساخت `android/AbinetActivity.kt` و ثبت به‌عنوان `MAIN` / `LAUNCHER` در `AndroidManifest.xml`.
- تنظیم پیش‌فرض‌های ایران (`RoutingType.WHITE_IRAN` از فایل واقعی `custom_routing_white_iran`، منبع Geo روی `Chocolate4U/Iran-v2ray-rules` و ایجاد خودکار گروه `Default`).
- نوشتن اسکریپت خودکار و تکرارپذیر (Idempotent) در `patch.py` و بازنویسی کامل `.github/workflows/build.yml` با دستور ساخت `assemblePlaystoreDebug -PABI_FILTERS=arm64-v8a`.

---

## ۴. گزارش اعتبارسنجی مرحله ۱

- [x] **بررسی JavaScript با `node --check`:** اجرا و تأیید روی `web/app.js`، `index.html` و `assets/bluvpn.html`.
- [x] **بررسی Python با `ast`:** اجرا و تأیید روی `patch.py` و تمام فایل‌های `scripts/*.py`.
- [x] **بررسی XML با `xml.dom.minidom`:** اجرا و تأیید روی `AndroidManifest.xml`، فایل‌های `shortcuts.xml`، `ic_launcher_background.xml` و تمام ۱۴ فایل `strings.xml`.
- [x] **بررسی نمادهای Kotlin با سورس واقعی:** تطبیق کامل تمام Importها و متدهای `AbinetActivity.kt` با سورس واقعی `V2rayNG` + کامپایل کامل Kotlin و اجرای موفق `:app:testPlaystoreDebugUnitTest` در GitHub Actions.
- [x] **تست تکرارپذیری `patch.py` روی سورس تمیز:** استخراج سورس تمیز `V2rayNG`، اجرای دوبار متوالی `patch.py` و تأیید یکسان بودن هش SHA-256 تمام فایل‌ها (بدون ایجاد کد تکراری).
- [x] **ساخت واقعی APK در GitHub Actions و بررسی محتویات بسته:** ساخت موفق `BLUVPN_2.4.4_arm64-v8a.apk` و تأیید وجود `libgojni.so`، `libhev-socks5-tunnel.so`، `libhevsockstun.so`، `assets/bluvpn.html`، `assets/icon.png` و فونت `Vazirmatn` داخل فایل ZIP خروجی APK.
- [ ] **Not run — تست اجرا روی دستگاه فیزیکی / شبیه‌ساز اندروید:** به دلیل نبود دستگاه اندرویدی یا شبیه‌ساز متصل در محیط ابری، تست نصب تعاملی روی گوشی انجام نشده است و با نصب Artifact ساخته‌شده روی گوشی اندرویدی شما بررسی می‌شود.

---

## ۵. فهرست فایل‌های ایجادشده و تغییریافته (مرحله ۱)

- **آیا فایل Workflow باید جایگزین شود؟** **بله** — فایل `.github/workflows/build.yml` جایگزین شد تا بدون نیاز به کلید امضای خصوصی مخزن اصلی، تمام مراحل ۸گانه (دریافت سورس و Submoduleها، ساخت `libhevtun`، دریافت `libv2ray.aar`، تولید آیکون، آماده‌سازی Geo ایران، اجرای `patch.py`، ساخت UI و ساخت APK با `assemblePlaystoreDebug -PABI_FILTERS=arm64-v8a`) به‌صورت خودکار انجام شود.
- **فایل‌های اصلی جدید پروژه (در شاخه فعلی کامیت و Push شده‌اند):**
  - `icon.png` (آیکون اصلی برنامه)
  - `index.html` (فایل مستقل رابط کاربری)
  - `patch.py` (اسکریپت خودکار و Idempotent اعمال تغییرات روی سورس)
  - `android/AbinetActivity.kt` (کلاس Activity و Bridge واقعی Kotlin)
  - `web/app.css`، `web/app.js`، `web/fonts/Vazirmatn-VF.woff2`، `web/fonts/OFL.txt`، `web/vendor/react.production.min.js`، `web/vendor/react-dom.production.min.js`
  - `scripts/generate_icons.py`، `scripts/prepare_geo.py`، `scripts/build_ui.py`، `scripts/validate_project.py`
  - `.github/workflows/build.yml`
  - `PROJECT_STATUS.md`

---

## ۶. راهنمای گام‌به‌گام دریافت APK با گوشی اندرویدی (GitHub موبایل)

تمام فایل‌ها روی شاخه کاری مخزن شما (`arena/4fd597b8-blu-vpn`) قرار گرفته و APK در GitHub Actions ساخته شده است:

1. در مرورگر گوشی (Chrome) وارد صفحه مخزن شوید: `https://github.com/amirhesamjalilian14-oss/BLU-VPN` (در صورت استفاده از اپ GitHub، برای دانلود راحت Artifact پیشنهاد می‌شود مخزن را در مرورگر Chrome باز کنید).
2. وارد تب **Actions** در بالای صفحه مخزن شوید.
3. روی آخرین اجرای سبزِ **Build BLU VPN APK** در شاخه `arena/4fd597b8-blu-vpn` بزنید.
4. به پایین صفحه (بخش **Artifacts**) اسکرول کنید و روی **`BLU-VPN-arm64-v8a-debug`** بزنید تا فایل ZIP دانلود شود.
5. فایل ZIP دانلودشده را در مدیر فایل گوشی (Files) باز کنید و فایل **`BLUVPN_2.4.4_arm64-v8a.apk`** را نصب و اجرا نمایید.
6. *(اختیاری برای ادغام در شاخه اصلی)*: در تب **Pull requests** می‌توانید از شاخه `arena/4fd597b8-blu-vpn` به `master` یک Pull Request بسازید و دکمه **Merge** را بزنید تا نسخه پایه روی `master` نیز قرار بگیرد.

---

## ۷. نقشه راه مراحل بعدی

- **مرحله ۲:** مدیریت کامل کانفیگ‌ها و گروه‌ها در رابط کاربری (افزودن دستی/فایل/QR/کلیپ‌بورد چندخطی، نمایش بدون تکرار در «همه»، حفظ عضویت چندگروهی، انتخاب چندگانه، حذف گروهی، کپی لینک‌ها و انتقال بین گروه‌ها).
- **مرحله ۳:** مدیریت کامل سابسکریپشن‌ها از طریق Kotlin (بدون پراکسی CORS، افزودن/حذف/تغییر نام/به‌روزرسانی بدون حذف کانفیگ‌های دستی، کپی لینک اشتراک) + تست پینگ واقعی هسته و انتخاب خودکار بهترین کانفیگ پایدار در حالت‌های `Auto`، `Subscription` و `Manual`.
- **مرحله ۴:** تکمیل منوی جامع تنظیمات هسته (DNS، MTU، Mux، Fragment، Observatory، پورت‌ها، Log Level، تنظیمات شبکه، پراکسی برنامه‌ها Per-App Proxy، ویرایشگر قوانین Routing، مدیریت فایل‌های Geo و پشتیبان‌گیری/بازیابی).
