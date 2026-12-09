import { expect, test } from '@playwright/test';

test('the dashboard redirects unauthenticated visitors to login', async ({
  page,
}) => {
  await page.goto('/dashboard');

  await expect(page).toHaveURL(/\/login/);
  await expect(
    page.getByRole('heading', { name: 'Staff login' }),
  ).toBeVisible();
});

test('the demo owner can sign in and sign out', async ({ page }) => {
  await page.goto('/login');
  await page.getByLabel('Email').fill('owner@fadeandco.test');
  await page.getByLabel('Password').fill('password123');
  await page.getByRole('button', { name: 'Sign in' }).click();

  await expect(
    page.getByRole('heading', { name: 'Staff dashboard' }),
  ).toBeVisible();

  await page.getByRole('button', { name: 'Sign out' }).click();
  await expect(page).toHaveURL(/\/login/);
});
