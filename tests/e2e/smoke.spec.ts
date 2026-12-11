import { test, expect } from "@playwright/test";

test("halaman utama terbuka tanpa error", async ({ page }) => {
  const jsErrors: string[] = [];
  page.on("pageerror", (e) => jsErrors.push(e.message));

  const res = await page.goto("/", { waitUntil: "domcontentloaded" });

  expect(res, "tidak ada response").not.toBeNull();
  expect(res!.status(), "status HTTP").toBeLessThan(400);
  await expect(page).toHaveTitle(/.+/);
  await expect(page.locator("body")).toBeVisible();
  expect(jsErrors, "ada JS error di halaman").toEqual([]);
});
