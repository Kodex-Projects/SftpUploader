import { expect, test } from "@playwright/test";

// The mock's scripted Run: three files per Source, `b/003.dat` fails.
const FAST = "/?tick=40";

test("an upload runs to the end and its failures can be found in the file table", async ({ page }) => {
  await page.goto(FAST);
  await page.getByRole("button", { name: /upload now/i }).click();

  await expect(page.getByRole("region", { name: "Uploading now" })).toBeVisible();
  await expect(page.getByRole("status")).toContainText("some files failed", { timeout: 15_000 });

  const files = page.getByRole("table", { name: "Files" });
  await page.getByRole("checkbox", { name: "Failed only" }).check();
  await page.getByRole("button", { name: "Expand all" }).click();
  await expect(files.getByText("b/003.dat")).toHaveCount(2);
  await expect(files.getByText("a/001.dat")).toHaveCount(0);
  await expect(page.getByRole("log")).toContainText("FAILED b/003.dat: permission denied");
  await expect(page.getByRole("button", { name: /upload now/i })).toBeEnabled();
});

test("only the checked Sources take part, in a Dry Run too", async ({ page }) => {
  await page.goto(FAST);
  await page.getByRole("checkbox", { name: "scanner-a" }).uncheck();
  await page.getByRole("button", { name: /dry run/i }).click();

  await expect(page.getByRole("status")).toBeVisible({ timeout: 15_000 });
  const log = page.getByRole("log");
  await expect(log).toContainText("scanner-b: found 3 files");
  await expect(log).not.toContainText("scanner-a:");
});

test("a Run can be cancelled", async ({ page }) => {
  await page.goto("/?tick=500");
  await page.getByRole("button", { name: /upload now/i }).click();
  await page.getByRole("button", { name: "Cancel" }).click();

  await expect(page.getByRole("status")).toContainText("cancelled");
});

test("the dark default theme and the light option", async ({ page }) => {
  await page.goto(FAST);
  const background = () => page.evaluate(() => getComputedStyle(document.body).backgroundColor);
  expect(await background()).toBe("rgb(25, 26, 27)");

  await page.getByRole("button", { name: "Light theme" }).click();

  await expect(page.locator("html")).toHaveAttribute("data-theme", "light");
  expect(await background()).not.toBe("rgb(25, 26, 27)");
});

test("selects and text areas follow the dark theme", async ({ page }) => {
  await page.goto(FAST);
  await page.getByRole("navigation").getByRole("button", { name: "Settings" }).click();
  const surface = "rgb(34, 36, 38)"; // --surf of the dark palette
  const colors = (selector: string) =>
    page.locator(selector).first().evaluate((el) => {
      const style = getComputedStyle(el);
      return { background: style.backgroundColor, scheme: style.colorScheme };
    });

  await expect(page.locator("select").first()).toBeVisible();
  expect(await colors("select")).toEqual({ background: surface, scheme: "dark" });
  await expect(page.locator("textarea").first()).toBeVisible();
  expect(await colors("textarea")).toEqual({ background: surface, scheme: "dark" });
});

test("help tips sit a little apart from their text and stay inside the window", async ({ page }) => {
  await page.setViewportSize({ width: 900, height: 600 });
  await page.goto(FAST);
  await page.getByRole("navigation").getByRole("button", { name: "Settings" }).click();
  const tips = page.locator(".tip");
  await expect(tips.first()).toBeVisible();

  const label = page.getByText("Key exchange", { exact: true });
  const marker = label.locator("xpath=following-sibling::*[contains(@class,'tip')]");
  const gap = (await marker.boundingBox())!.x - ((await label.boundingBox())!.x + (await label.boundingBox())!.width);
  expect(gap).toBeGreaterThanOrEqual(3);

  // Every tip, those under the collapsed "More settings" too.
  await page.getByText("More settings", { exact: true }).click();
  const nav = (await page.getByRole("navigation").boundingBox())!;
  for (let i = 0; i < (await tips.count()); i++) {
    const tip = tips.nth(i);
    await tip.scrollIntoViewIfNeeded();
    await tip.hover();
    const box = (await page.locator(".tipbox:visible").boundingBox())!;
    expect(box.x).toBeGreaterThanOrEqual(0);
    expect(box.y).toBeGreaterThanOrEqual(0);
    expect(box.x + box.width).toBeLessThanOrEqual(900);
    expect(box.y + box.height).toBeLessThanOrEqual(600);
    // Over the side menu, not under it: the box is what is drawn there.
    if (box.x < nav.x + nav.width) {
      // elementFromPoint skips `pointer-events: none`, which the box has.
      const top = await page.evaluate(([x, y]) => {
        document.querySelector<HTMLElement>(".tipbox")!.style.pointerEvents = "auto";
        return document.elementFromPoint(x, y)?.closest(".tipbox") !== null;
      }, [box.x + 4, box.y + box.height / 2]);
      expect(top).toBe(true);
    }
    await page.mouse.move(899, 1);
  }
});
