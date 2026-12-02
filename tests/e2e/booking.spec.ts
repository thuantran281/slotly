import { expect, test } from "@playwright/test";
import { bookAppointment } from "./helpers";

test("a customer can book and then cancel from the manage link", async ({
  page,
}) => {
  const managePath = await bookAppointment(page);

  await page.goto(managePath);
  await expect(
    page.getByRole("heading", { name: "Your appointment" }),
  ).toBeVisible();
  await expect(page.getByText("CONFIRMED", { exact: true })).toBeVisible();

  page.once("dialog", (dialog) => dialog.accept());
  await page.getByRole("button", { name: "Cancel booking" }).click();

  await expect(page.getByText("CANCELLED", { exact: true })).toBeVisible();
  await expect(
    page.getByText("This booking has been cancelled."),
  ).toBeVisible();
});
