import { expect, type Page } from '@playwright/test';

const BUSINESS_TZ = 'America/New_York';

/**
 * A weekday at least two days out, in the business timezone, so the slot is
 * past the two-hour lead time and the seeded Monday-Friday schedule applies.
 */
export function nextBookableDay(): string {
  const today = new Intl.DateTimeFormat('en-CA', {
    timeZone: BUSINESS_TZ,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date());

  const [year, month, day] = today.split('-').map(Number);
  const base = Date.UTC(year, month - 1, day, 12);

  for (let offset = 2; offset < 12; offset += 1) {
    const candidate = new Date(base + offset * 86_400_000);
    const weekday = candidate.getUTCDay();
    if (weekday !== 0 && weekday !== 6) {
      return candidate.toISOString().slice(0, 10);
    }
  }

  throw new Error('No weekday found in the next two weeks');
}

const timeSlot = /^\d{1,2}:\d{2}\s?(AM|PM)$/i;

/** Books the first available Haircut with Maya and returns the manage path. */
export async function bookAppointment(
  page: Page,
  options: { day?: string } = {},
): Promise<string> {
  await page.goto('/book/fade-and-co');
  await expect(
    page.getByRole('heading', { name: 'Book an appointment' }),
  ).toBeVisible();

  await page.getByRole('button', { name: /Haircut/ }).click();
  await page.getByRole('button', { name: /Maya/ }).click();
  await page.getByLabel('Date').fill(options.day ?? nextBookableDay());

  const slot = page
    .locator('section', { hasText: '3. Date & time' })
    .getByRole('button', { name: timeSlot })
    .first();
  await expect(slot).toBeVisible({ timeout: 20_000 });
  await slot.click();

  await page.getByLabel('Name').fill('E2E Customer');
  await page.getByLabel('Email').fill('e2e@example.com');
  await page.getByRole('button', { name: 'Confirm booking' }).click();

  await expect(page.getByText('Booking confirmed')).toBeVisible();
  const manageLink = page.getByRole('link', { name: /^\/b\// });
  await expect(manageLink).toBeVisible();

  const href = await manageLink.getAttribute('href');
  expect(href).toMatch(/^\/b\/.+/);
  return href!;
}

export { timeSlot };
