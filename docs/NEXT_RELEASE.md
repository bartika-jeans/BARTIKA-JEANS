# اللي لازم ينزل في الإصدار الجاي

ملف قصير عن الحاجات اللي لو اتنسيت هتضيع، عشان ما تبقاش معلومة في دماغ حد.

## 1. أي فحص نشر لازم يفشل على أي رد مش 200

درس من Zikr: فحص النشر كان بيعتبر صفحة تحدي Cloudflare (403) نجاح، ففضل يقول «تمام» وهو مش شايف الموقع أصلًا. في برتيكا الفحص بيقرا HTML المتجر ويتأكد إن المحتوى موجود، وأي رد مش 200 لازم يفشل الفحص ويطبع الكود. ممنوع أي فحص يعتبر 403 أو 429 نجاح.

## 2. حاجات نزلت في 2.0.5 وممنوع ترجع تتكسر

- **علامة تيك توك الحقيقية** في صف السوشيال في الهيدر (كانت شكل ورقة موسيقى عامة).
- **العنوان الكامل للمحل** في `store_settings.address`: `17 شارع البالينا متفرع من الحديني، محرم بك، الإسكندرية، 21515`. لو رجع ناقص، زرار الخريطة هيقف.
- **رقم الواتساب** في الخانة الجديدة `store_settings.whatsapp_number` = `01133238551`، والزرار بيقرا من `get_public_store_settings` مش من الجدول (الجدول مقفول على anon).
- **صف السوشيال والخريطة** في هيدر المتجر، والأيقونة بتظهر بس لو الرابط على دومين المنصة نفسها.
- **إلغاء الفاتورة** كتغيير حالة (0115) و`void_sale` مقفول عن الموظفين.
- **جلسة الأدمن** بتفضل بعد إعادة التشغيل (middleware بيكتب الكوكي المجدد).

## 3. القالب جزء من الإصدار

كل إصدار لازم يطلع معاه نسخة القالب على نفس الرقم. قبل التاج:

    node scripts/check-template-identity.mjs --expect-version=<رقم الإصدار>

الفحص بيفشل لو هوية المحل رجعت للقالب أو لو نسخة القالب ورا التطبيق. القالب: `mohamedalaa7785-afk/shop-template`.

## 4. بيانات ناقصة عند المحل

- **sku 22 «بالون»**: مفيش صورة (`products.image_url` فاضي و`product_images` صفر صفوف). المنتج **سايب شغال** والمتجر بيعرض أول حرف من الاسم مكان الصورة، لحد ما صورة تتبعت. مش مخفي ومش متشال.

## The counter's start-up path changed after 2.0.5 was built

2.0.5's installer still starts the site with `next start` on a `standalone` build, which Next
itself calls unsupported. `device/main.mjs` now runs `.next/standalone/server.js` with
PORT/HOSTNAME, and `scripts/build-device.mjs` copies `.next/static` and `public/` beside it and
fails loudly if either is missing.

Nothing in the 2.0.5 artifacts has this. So the first thing to verify on the next installer is
that it boots with the standalone server (the log line `[device] app: standalone server.js` and
no `next start does not work with output: standalone` warning), and that a page still loads with
its CSS, icons and manifest. Do not call the shop's start-up path fixed until an installer built
from this tree has been installed and booted.
