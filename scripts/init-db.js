const { Client } = require('pg');
const schema = `
CREATE SEQUENCE IF NOT EXISTS bookings_seq START 1;
CREATE TABLE IF NOT EXISTS stylists (
  id serial PRIMARY KEY,
  name_ar text NOT NULL,
  role_ar text NOT NULL,
  active boolean NOT NULL DEFAULT true
);
CREATE TABLE IF NOT EXISTS services (
  id serial PRIMARY KEY,
  slug text UNIQUE NOT NULL,
  name_ar text NOT NULL,
  category text NOT NULL,
  duration_min int NOT NULL CHECK (duration_min > 0),
  price numeric(10,2) NOT NULL CHECK (price >= 0),
  description text
);
CREATE TABLE IF NOT EXISTS bookings (
  id bigserial PRIMARY KEY,
  public_id text UNIQUE NOT NULL,
  service_id int NOT NULL REFERENCES services(id),
  stylist_id int NOT NULL REFERENCES stylists(id),
  booking_date date NOT NULL,
  start_min int NOT NULL,
  end_min int NOT NULL,
  price numeric(10,2) NOT NULL,
  customer_name text NOT NULL,
  phone text NOT NULL,
  status text NOT NULL DEFAULT 'booked' CHECK (status IN ('booked','done','cancelled','no_show')),
  note text,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS bookings_date_idx ON bookings (booking_date, stylist_id, start_min);
CREATE UNIQUE INDEX IF NOT EXISTS bookings_slot_idx ON bookings (stylist_id, booking_date, start_min) WHERE status <> 'cancelled';
CREATE TABLE IF NOT EXISTS company_limits (
  key text PRIMARY KEY,
  value numeric NOT NULL,
  note_ar text,
  note_en text
);
CREATE TABLE IF NOT EXISTS audit_log (
  id bigserial PRIMARY KEY,
  at timestamptz NOT NULL DEFAULT now(),
  actor text NOT NULL,
  action text NOT NULL,
  entity text NOT NULL,
  entity_id text NOT NULL,
  ip text,
  request_id text,
  detail jsonb
);
CREATE INDEX IF NOT EXISTS audit_log_at_idx ON audit_log (at DESC);
CREATE INDEX IF NOT EXISTS audit_log_entity_idx ON audit_log (entity, entity_id);
CREATE TABLE IF NOT EXISTS error_events (
  id bigserial PRIMARY KEY,
  ts timestamptz NOT NULL DEFAULT now(),
  kind text,
  message text,
  url text,
  request_id text
);
CREATE INDEX IF NOT EXISTS error_events_ts_idx ON error_events (ts DESC);
`;
(async () => {
  const c = new Client({ connectionString: process.env.DATABASE_URL });
  await c.connect();
  await c.query(schema);
  const { rows } = await c.query("SELECT table_name FROM information_schema.tables WHERE table_schema='public' ORDER BY 1");
  console.log('schema ready:', rows.map(r => r.table_name).join(', '));
  await c.end();
})().catch(e => { console.error('init failed:', e.message); process.exit(1); });
