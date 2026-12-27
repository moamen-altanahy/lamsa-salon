import { test, expect, type Page } from '@playwright/test';

// What a customer and the salon do, in the browser, against the real app and its database:
// read the services, pick a day and a slot, book it, find the booking by phone, and the salon's
// own agenda for that day. Nothing is mocked.

function phone(): string {
  // a fresh number per test, so one test's bookings never colour another's list
  return '010' + String(Math.floor(10_000_000 + Math.random() * 89_999_999)).slice(0, 8);
}

// The app's own rule: the salon is closed on Friday (getUTCDay() === 5).
function nextOpenDay(offset = 1): string {
  const d = new Date();
  d.setUTCDate(d.getUTCDate() + offset);
  while (d.getUTCDay() === 5) d.setUTCDate(d.getUTCDate() + 1);
  return d.toISOString().slice(0, 10);
}

async function bookOne(page: Page, customerPhone: string): Promise<{ id: string; date: string }> {
  await page.goto('/?tab=book');
  await expect(page.getByRole('heading', { name: 'حجز ميعاد' })).toBeVisible();

  const date = String(await page.locator('.chip.active').getAttribute('data-day'));
  const slots = page.locator('button.slot');
  await expect(slots.first()).toBeVisible();
  const count = await slots.count();

  // Every test books into the same seeded day, so a slot can already be taken by the test that
  // ran before it. Try a few and let the app's own 409 say which one is free.
  for (let i = 0; i < Math.min(count, 6); i += 1) {
    await slots.nth(i).click();
    await expect(page.getByRole('heading', { name: 'تأكيد الحجز' })).toBeVisible();
    await page.locator('#bname').fill('عميلة تجريبية');
    await page.locator('#bphone').fill(customerPhone);
    await page.locator('#confirmBook').click();

    const booked = page.getByRole('heading', { name: 'تم الحجز' });
    const failed = page.locator('.err');
    await Promise.race([
      booked.waitFor({ state: 'visible', timeout: 5000 }).catch(() => {}),
      failed.waitFor({ state: 'visible', timeout: 5000 }).catch(() => {}),
    ]);
    if (await booked.isVisible()) {
      const id = (await page.locator('.big-id').innerText()).trim();
      expect(id).toMatch(/^LM-\d{6}-\d{4}$/);
      return { id, date };
    }
    const back = page.locator('#cancelPending');
    if (await back.count()) await back.click();
  }
  throw new Error('every slot the page offered was already taken');
}

test('the services come from the database', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'الخدمات' })).toBeVisible();
  const lines = page.locator('.cart-line');
  await expect(lines.first()).toBeVisible();
  expect(await lines.count()).toBeGreaterThan(0);
});

test('a customer books a slot and gets a booking id', async ({ page }) => {
  await bookOne(page, phone());
});

test('the booking is found by its phone number', async ({ page }) => {
  const customerPhone = phone();
  const { id } = await bookOne(page, customerPhone);

  await page.goto('/?tab=mine');
  // the page may already hold a number from the booking above, so ask it to look this one up
  if (await page.locator('#phoneInput').count()) {
    await page.locator('#phoneInput').fill(customerPhone);
    await page.locator('#phoneBtn').click();
  }
  await expect(page.locator('.card', { hasText: id })).toBeVisible();
});

test('the API refuses a phone number that is not Egyptian', async ({ page, request }) => {
  const refused = await request.get('/api/bookings?phone=123');
  expect(refused.status()).toBe(400);

  await page.goto('/?tab=mine');
  await page.evaluate(() => window.localStorage.clear());
  await page.reload();
  await page.locator('#phoneInput').fill('123');
  await page.locator('#phoneBtn').click();
  // the page does not invent a booking for a number the API rejected
  await expect(page.locator('body')).toContainText('مفيش حجوزات');
});

test('the salon agenda shows a booking, and a locked deployment refuses the change', async ({ page, request }) => {
  // A day further out, so the browser bookings made by the other tests cannot have filled it.
  const date = nextOpenDay(4);
  const services = await (await request.get('/api/services')).json();
  const serviceId = (services.services || services)[0].id as number;
  const availability = await (await request.get(`/api/availability?date=${date}&service_id=${serviceId}`)).json();
  expect(availability.slots.length).toBeGreaterThan(0);
  const time = availability.slots[0].time as string;

  const created = await request.post('/api/bookings', {
    data: { date, time, service_id: serviceId, customer_name: 'عميلة الأجندة', phone: phone() },
  });
  expect(created.status()).toBe(201);
  const booking = (await created.json()).booking as { public_id: string };
  expect(booking.public_id).toMatch(/^LM-\d{6}-\d{4}$/);

  // Is this deployment locked? A mark with a status the app does not know answers 400 on an open
  // deployment and 401 when LAMSA_ADMIN_KEY is set, which is the difference to test around.
  const probe = await request.post(`/api/mark?id=${encodeURIComponent(booking.public_id)}`, { data: { status: 'not-a-status' } });
  const locked = probe.status() === 401;
  expect([400, 401]).toContain(probe.status());

  if (locked) {
    // The agenda is a staff screen: with the admin key set the browser has no key, the API refuses
    // the read, and the page cannot show the board. That refusal is the behaviour to check here.
    const refused = await request.post(`/api/mark?id=${encodeURIComponent(booking.public_id)}`, { data: { status: 'done' } });
    expect(refused.status()).toBe(401);
    await page.goto('/?tab=today');
    await expect(page.locator('.kcard')).toHaveCount(0);
    test.skip(true, 'this deployment requires the staff key, so the agenda cannot load in a browser');
    return;
  }

  await page.goto('/?tab=today');
  await expect(page.getByRole('heading', { name: /أجندة/ })).toBeVisible();
  await page.locator('#agendaDate').fill(date);
  await page.locator('#agendaDate').dispatchEvent('change');

  const card = page.locator('.kcard', { hasText: booking.public_id });
  await expect(card).toBeVisible();
  await card.locator('[data-mark]').first().click();
  await expect(page.locator('.kcard', { hasText: booking.public_id })).toContainText('تم');
});

test('the status page renders the nine-point standard', async ({ page }) => {
  const response = await page.goto('/status');
  expect(response?.status()).toBe(200);
  await expect(page.locator('tr')).toHaveCount(9);
  await expect(page.locator('body')).toContainText('Database and API');
});

test('the health endpoint answers from the database', async ({ request }) => {
  const res = await request.get('/api/health');
  expect([200, 503]).toContain(res.status());
  const body = await res.json();
  expect(body.checks.db).toBeTruthy();
  expect(body.request_id).toMatch(/^[0-9a-f]{32}$/);
});
