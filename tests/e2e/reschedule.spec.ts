import { expect, test } from '@playwright/test';
import { bookAppointment, timeSlot } from './helpers';

test('a customer can reschedule from the manage link', async ({ page }) => {
  const managePath = await bookAppointment(page);

  await page.goto(managePath);
  await page.getByRole('button', { name: 'Reschedule' }).click();

  const section = page.locator('section', { hasText: 'Pick a new time' });
  const slot = section.getByRole('button', { name: timeSlot }).last();
  await expect(slot).toBeVisible({ timeout: 20_000 });
  await slot.click();
  await page.getByRole('button', { name: 'Confirm new time' }).click();

  // The reschedule section closes and the booking is still confirmed.
  await expect(page.getByRole('button', { name: 'Reschedule' })).toBeVisible();
  await expect(page.getByText('CONFIRMED', { exact: true })).toBeVisible();

  page.once('dialog', (dialog) => dialog.accept());
  await page.getByRole('button', { name: 'Cancel booking' }).click();
  await expect(page.getByText('CANCELLED', { exact: true })).toBeVisible();
});
