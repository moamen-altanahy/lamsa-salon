const { Client } = require('pg');
const STYLISTS = [
  { name_ar: 'سارة', role_ar: 'كوافيرة أولى' },
  { name_ar: 'منى', role_ar: 'أخصائية صبغة' },
  { name_ar: 'هبة', role_ar: 'أخصائية بشرة وأظافر' }
];
const SERVICES = [
  { slug: 'haircut', name_ar: 'قص وتصفيف', category: 'شعر', duration_min: 45, price: 120, description: 'قص حسب شكل الوجه مع تصفيف نهائي' },
  { slug: 'blowdry', name_ar: 'سشوار وتصفيف', category: 'شعر', duration_min: 45, price: 150, description: 'سشوار مع تصفيف بالفرشاة' },
  { slug: 'color-full', name_ar: 'صبغة كاملة', category: 'صبغة', duration_min: 120, price: 600, description: 'صبغة كاملة بمنتج خالٍ من الأمونيا' },
  { slug: 'highlights', name_ar: 'هايلايت', category: 'صبغة', duration_min: 150, price: 800, description: 'خصل هايلايت مع غسيل وعلاج' },
  { slug: 'protein', name_ar: 'بروتين علاجي', category: 'علاج', duration_min: 180, price: 1200, description: 'بروتين لفرد الشعر وتقويته' },
  { slug: 'mask', name_ar: 'ماسك علاجي', category: 'علاج', duration_min: 30, price: 200, description: 'ماسك ترطيب عميق للشعر' },
  { slug: 'manicure', name_ar: 'مانيكير', category: 'أظافر', duration_min: 40, price: 150, description: 'تنظيف وتشكيل وتلميع' },
  { slug: 'pedicure', name_ar: 'بديكير', category: 'أظافر', duration_min: 60, price: 200, description: 'عناية كاملة بالقدمين' },
  { slug: 'makeup', name_ar: 'مكياج سواريه', category: 'مكياج', duration_min: 90, price: 500, description: 'مكياج مناسبات كامل' },
  { slug: 'wax', name_ar: 'إزالة شعر بالشمع', category: 'بشرة', duration_min: 30, price: 120, description: 'شمع دافئ للوجه أو اليدين' }
];
(async () => {
  const c = new Client({ connectionString: process.env.DATABASE_URL });
  await c.connect();
  for (const s of STYLISTS) {
    await c.query('INSERT INTO stylists (name_ar, role_ar) SELECT $1,$2 WHERE NOT EXISTS (SELECT 1 FROM stylists WHERE name_ar=$1)', [s.name_ar, s.role_ar]);
  }
  for (const s of SERVICES) {
    await c.query(
      `INSERT INTO services (slug, name_ar, category, duration_min, price, description) VALUES ($1,$2,$3,$4,$5,$6)
       ON CONFLICT (slug) DO UPDATE SET name_ar=EXCLUDED.name_ar, category=EXCLUDED.category,
         duration_min=EXCLUDED.duration_min, price=EXCLUDED.price, description=EXCLUDED.description`,
      [s.slug, s.name_ar, s.category, s.duration_min, s.price, s.description]);
  }
  // The limits the app enforces, in the database so a visitor can read them and try them.
  const S = require('../lib/schedule');
  const LIMITS = [
    ['open_min', S.OPEN_MIN, 'أول ميعاد في اليوم (دقيقة من منتصف الليل)', 'first slot of the day, minutes from midnight'],
    ['close_min', S.CLOSE_MIN, 'آخر ميعاد في اليوم', 'last slot of the day'],
    ['grid_min', S.GRID_MIN, 'كل كام دقيقة ميعاد', 'minutes between slots'],
    ['buffer_min', S.BUFFER_MIN, 'وقت التنظيف بعد كل خدمة', 'cleaning buffer after a service'],
    ['cancel_hours', S.CANCEL_HOURS, 'الإلغاء المجاني قبل الميعاد بكام ساعة', 'free cancellation window in hours'],
    ['closed_weekday', 5, 'يوم الإجازة الأسبوعي (5 = الجمعة)', 'weekly closed day, 5 = Friday']
  ];
  for (const [key, value, noteAr, noteEn] of LIMITS) {
    await c.query(
      `INSERT INTO company_limits (key, value, note_ar, note_en) VALUES ($1,$2,$3,$4)
       ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, note_ar = EXCLUDED.note_ar, note_en = EXCLUDED.note_en`,
      [key, value, noteAr, noteEn]);
  }

  // The ugly rows a salon would test: a booking exactly at the cancellation boundary, the longest
  // service at the last slot of the day, a cancelled booking, and a zero-price service.
  await c.query(`INSERT INTO services (slug, name_ar, category, duration_min, price, description)
    VALUES ('edge-free-consult','استشارة مجانية','اختبار',15,0,'أقل سعر ممكن: صفر')
    ON CONFLICT (slug) DO UPDATE SET price = EXCLUDED.price`);
  const { rows: [svc] } = await c.query("SELECT id, duration_min, price FROM services WHERE slug = 'protein'");
  const { rows: [stylist] } = await c.query('SELECT id FROM stylists ORDER BY id LIMIT 1');
  const { rows: [freeSvc] } = await c.query("SELECT id, duration_min, price FROM services WHERE slug = 'edge-free-consult'");
  const edge = [
    { public_id: 'edge-cancel-boundary', service: svc, date: '2030-01-05', start: S.OPEN_MIN, status: 'booked', note: 'exactly at the cancellation boundary' },
    { public_id: 'edge-last-slot', service: svc, date: '2030-01-05', start: S.CLOSE_MIN - svc.duration_min - S.BUFFER_MIN, status: 'done', note: 'the longest service at the last slot of the day' },
    { public_id: 'edge-cancelled', service: freeSvc, date: '2030-01-06', start: S.OPEN_MIN, status: 'cancelled', note: 'a cancelled booking at zero price' }
  ];
  for (const b of edge) {
    const exists = await c.query('SELECT 1 FROM bookings WHERE public_id = $1', [b.public_id]);
    if (exists.rows.length) continue;
    await c.query(
      `INSERT INTO bookings (public_id, service_id, stylist_id, booking_date, start_min, end_min, price, customer_name, phone, status, note)
       VALUES ($1,$2,$3,$4,$5,$6,$7,'عميل اختبار','01000000000',$8,$9)`,
      [b.public_id, b.service.id, stylist.id, b.date, b.start, b.start + b.service.duration_min, b.service.price, b.status, b.note]);
  }

  for (const table of ['stylists', 'services', 'bookings', 'company_limits']) {
    const { rows } = await c.query(`SELECT count(*)::int AS n FROM ${table}`);
    console.log(`SEED table=${table} rows=${rows[0].n}`);
  }
  console.log('SEED OK');
  await c.end();
})().catch(e => { console.error('seed failed:', e.message); process.exit(1); });
