# Case study: Lamsa salon booking, availability that is computed

**Live.** https://moamen-altanahy.github.io/lamsa-salon/ · **API.** https://lamsa-salon-delta.vercel.app ·
**Code.** https://github.com/moamen-altanahy/lamsa-salon

Numbers below come from `status.json` (19 December 2026).

## The problem

A salon takes bookings on WhatsApp and a paper diary. Two stylists get double-booked, a colour that takes two hours is
booked into a 30-minute gap, and nobody can say what utilisation was last week. A booking page that shows "9:00, 9:30,
10:00" without knowing the service duration or the cleaning time is worse than the diary, because it looks authoritative.

## What was built

A booking system where availability is computed from the salon's real rules: opening 10:00-20:00, closed Friday, each
service's duration plus a 15-minute cleaning buffer, minus the bookings already stored. A booking runs in a transaction that
locks the stylist rows, re-checks the overlap and inserts, so a second request for the same slot gets 409. Bookings carry a
readable id (LM-YYMMDD-0001) and a status machine (booked, done, cancelled, no-show); cancellation is free until two hours
before the start and requires the phone number on the booking. Reports are SQL aggregates: today's bookings, expected
revenue, cancellations, no-shows, utilisation per stylist and the top services over 30 days.

## How it is put together

Node 22 serverless functions on Vercel with Neon Postgres, the scheduling rules in `lib/schedule.js` as pure functions, a
static page on GitHub Pages, and one hardening layer for the request id, headers, budgets, logs and the error sink. Detail
in `docs/ARCHITECTURE.md`; the reasoning in `docs/DECISIONS.md`.

## The hard parts, and what was done about them

**A slot grid that respects the service, not only the clock.** Duration and the cleaning buffer are part of the grid, so a
two-hour service cannot be booked into a 30-minute gap. Nine tests cover the grid, including the closed day and the buffer.

**Double booking closed in the database.** The overlap check happens inside the transaction under a lock on the stylist
rows, and the end-to-end script proves the 409 against the live API rather than only in a unit test.

**A policy that is enforced.** Free cancellation until two hours before, phone must match: the API refuses outside that, so
the salon is not arguing about it on the phone.

**Reports from the bookings, not from totals.** Utilisation is booked minutes over open minutes, computed per request, so a
cancelled booking changes the number immediately.

## Numbers, measured

| Measure | Number | Where it came from |
| --- | --- | --- |
| Tests | 53 (33 unit, 20 end-to-end), 0 failed | `status.json`, 19 December 2026 |
| Coverage | 63.4% statements, 69.6% branches, 75.4% functions | the coverage summary of that run |
| Response time | p95 30.3 ms over 200 requests, 0 errors | the load test in that run |

## What is deliberately not there

No customer accounts: a booking is identified by its id and phone number, which is enough for a salon and avoids storing
passwords. No SMS reminders. Coverage is honestly low on statements because the front-end script is not covered. No restore
drill recorded, and no staging deployment with its own database.

---

# دراسة حالة: لمسة — مواعيد متاحة محسوبة مش مزخرفة

**النسخة الشغالة.** https://moamen-altanahy.github.io/lamsa-salon/ · **الـAPI.** https://lamsa-salon-delta.vercel.app ·
**الكود.** https://github.com/moamen-altanahy/lamsa-salon

الأرقام تحت من `status.json` (19 ديسمبر 2026).

## المشكلة

كوافير بياخد المواعيد على واتساب وأجندة ورقية. اتنين كوافيرات بيتحجزوا في نفس الوقت، وخدمة صبغة بتاخد ساعتين بتتحجز في
فجوة نص ساعة، ومحدش يعرف الإشغال الأسبوع اللي فات كان كام. وصفحة حجز بتعرض "9:00، 9:30، 10:00" من غير ما تعرف مدة الخدمة
ولا وقت التنضيف أسوأ من الأجندة، لأنها بتبان موثوقة.

## إيه اللي اتبنى

نظام حجز الإتاحة فيه محسوبة من قواعد الكوافير الحقيقية: فتح 10:00-20:00، مقفول الجمعة، مدة كل خدمة + 15 دقيقة تنضيف،
ناقص الحجوزات المحفوظة. والحجز بيشتغل في transaction بيقفل صفوف الكوافيرات ويعيد فحص التعارض ويُدخل، فطلب تاني على نفس
الميعاد بياخد 409. والحجوزات ليها رقم مقروء (LM-YYMMDD-0001) وحالة (booked, done, cancelled, no-show)؛ والإلغاء مجاني لحد
ساعتين قبل البداية وبشرط تطابق رقم التليفون. والتقارير تجميعات SQL: حجوزات النهارده، الإيراد المتوقع، الإلغاءات، الغياب،
الإشغال لكل كوافيرة، وأعلى الخدمات في 30 يوم.

## إزاي مبني

دوال Node 22 serverless على Vercel مع Neon Postgres، وقواعد المواعيد في `lib/schedule.js` كدوال نقية، وصفحة ثابتة على
GitHub Pages، وطبقة hardening واحدة للـrequest id والهيدرز والحدود واللوجات ومستقبل الأخطاء. التفاصيل في
`docs/ARCHITECTURE.md` والقرارات في `docs/DECISIONS.md`.

## أصعب الحاجات، وإيه اللي اتعمل فيها

**شبكة مواعيد بتحترم الخدمة مش الساعة بس.** المدة وفترة التنضيف جزء من الشبكة، فخدمة ساعتين مستحيل تتحجز في فجوة نص
ساعة. تسع اختبارات بتغطي الشبكة، منها اليوم المقفول والفترة.

**الحجز المزدوج اتقفل في الداتابيز.** فحص التعارض بيحصل جوه الـtransaction تحت قفل على صفوف الكوافيرات، والسكربت الشامل
بيثبت الـ409 على الـAPI الشغال مش في اختبار وحدة بس.

**سياسة مفروضة.** إلغاء مجاني لحد ساعتين قبل، والتليفون لازم يطابق: الـAPI بيرفض بره كده، فالكوافير مش بيتخانق على
التليفون.

**تقارير من الحجوزات مش من إجماليات.** الإشغال = دقايق محجوزة على دقايق فتح، محسوب لكل طلب، فحجز ملغي بيغيّر الرقم
فورًا.

## الأرقام، مقاسة

| المقياس | الرقم | مصدره |
| --- | --- | --- |
| الاختبارات | 53 (33 unit و20 end-to-end)، صفر فاشل | `status.json`، 19 ديسمبر 2026 |
| التغطية | 63.4% statements، 69.6% branches، 75.4% functions | ملخص التغطية لنفس التشغيل |
| زمن الاستجابة | p95 = 30.3 مللي على 200 طلب، صفر أخطاء | اختبار الضغط في نفس التشغيل |

## اللي مش موجود بالقصد

مفيش حسابات عملاء: الحجز بيتعرف برقمه وتليفونه، وده كافي لكوافير وبيوفر تخزين كلمات سر. مفيش رسائل تذكير SMS. والتغطية
منخفضة بأمانة على مستوى statements لأن سكربت الواجهة مش متغطي. مفيش اختبار استعادة مسجل، ومفيش بيئة staging بقاعدة
بيانات خاصة.
