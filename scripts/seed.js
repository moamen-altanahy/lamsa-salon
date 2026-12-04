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
  const a = await c.query('SELECT COUNT(*)::int n FROM services');
  const b = await c.query('SELECT COUNT(*)::int n FROM stylists');
  console.log('seeded services', a.rows[0].n, 'stylists', b.rows[0].n);
  await c.end();
})().catch(e => { console.error('seed failed:', e.message); process.exit(1); });
