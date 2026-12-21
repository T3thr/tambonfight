import { expect, test as base, type Page } from "@playwright/test";
import { startStaticServer, type StaticServer } from "./static-server";

// The app as it ships: the static export in out/ (npm run build), served the way a static host serves it.

const test = base.extend<{ quiet: void }, { server: StaticServer }>({
  server: [
    async ({}, use) => {
      const server = await startStaticServer();
      await use(server);
      await server.close();
    },
    { scope: "worker" },
  ],
  baseURL: async ({ server }, use) => use(server.origin),
  // Every test fails on a console error, an uncaught exception or a hydration warning.
  quiet: [
    async ({ page }, use) => {
      const problems: string[] = [];
      page.on("console", (message) => {
        if (message.type() === "error" || /hydrat/i.test(message.text())) problems.push(`${message.type()}: ${message.text()}`);
      });
      page.on("pageerror", (error) => problems.push(`pageerror: ${error.message}`));
      await use();
      expect(problems).toEqual([]);
    },
    { auto: true },
  ],
});

/** The studio's refusal banner. Next's route announcer is an alert too. */
const refusal = (page: Page) => page.getByRole("alert").filter({ hasText: "เปิดแมตช์นี้ไม่ได้" });
const openTab = (page: Page, name: RegExp) => page.getByRole("tab", { name }).click();
const slot = (page: Page, n: number) => page.getByRole("button", { name: new RegExp(`^ช่อง ${n} `) });

test("the front door shows all 8 stickers and leads to the studio, replays and arena", async ({ page }) => {
  await page.goto("/");
  const stickers = page.locator("main ul img");
  await expect(stickers).toHaveCount(8);
  await expect.poll(() => stickers.evaluateAll((images) => images.map((image) => (image as HTMLImageElement).naturalWidth > 0))).toEqual(Array(8).fill(true));
  await expect(page.getByRole("link", { name: "รีเพลย์ที่บันทึก" })).toHaveAttribute("href", "/replays");
  await expect(page.getByRole("link", { name: "สนามทดสอบ" })).toHaveAttribute("href", "/arena");
  await page.getByRole("link", { name: "เปิดสตูดิโอสร้างคลิป" }).click();
  await expect(page).toHaveURL(/\/studio$/);
  await expect(page.getByTestId("arena")).toBeVisible();
});

test("the arena bench runs a royale with 8 named fighter selects", async ({ page }) => {
  await page.goto("/arena");
  await expect(page.getByTestId("arena")).toBeVisible();
  await page.getByText("ตะลุมบอน 8 ตัว", { exact: true }).click();
  const selects = page.locator("select");
  await expect(selects).toHaveCount(8);
  const named = await selects.evaluateAll((list) => list.map((select) => [select.id, (select as HTMLSelectElement).name]));
  expect(named).toEqual(Array.from({ length: 8 }, (_, i) => [`fighter-slot-${i + 1}`, `fighter-slot-${i + 1}`]));
});

const bandit = (page: Page) => page.locator("#panel-match").getByRole("button").filter({ has: page.locator('img[src*="/bandit_cat/"]') }).last();

test("the draft board swaps a fighter, and aim, synergy and seed follow", async ({ page }) => {
  await page.goto("/studio");
  const panel = page.locator("#panel-match");
  await slot(page, 2).click();
  await expect(slot(page, 2)).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByRole("heading", { name: "มุมเปิดของช่อง 2" })).toBeVisible();

  await bandit(page).click();
  await expect(bandit(page)).toHaveAttribute("aria-pressed", "true");
  await expect(slot(page, 2).locator("img")).toHaveAttribute("src", /\/bandit_cat\//);

  await panel.getByRole("button", { name: "พุ่งขึ้น" }).click();
  await expect(panel.getByRole("button", { name: "พุ่งขึ้น" })).toHaveAttribute("aria-pressed", "true");

  const synergy = panel.locator('section[aria-labelledby="synergy"]');
  await expect(synergy).toContainText("เริ่มได้เมื่อทีมมีพวกเดียวกัน");
  await panel.getByText("3v3", { exact: true }).click();
  await expect(synergy.getByRole("list")).toHaveCount(2);

  await panel.locator("#seed").fill("e2e-seed");
  await panel.getByRole("button", { name: "ใช้ซีดนี้" }).click();
  await expect(panel.locator("#seed")).toHaveValue("e2e-seed");
});

test("a copied challenge link restores mode, seed and picks", async ({ page }) => {
  // Notes what the app hands the clipboard, which still gets it.
  await page.addInitScript(() => {
    const clipboard = navigator.clipboard as Clipboard | undefined;
    if (!clipboard) return;
    const write = clipboard.writeText.bind(clipboard);
    clipboard.writeText = (text) => {
      sessionStorage.setItem("copied", text);
      return write(text);
    };
  });
  await page.goto("/studio");
  const panel = page.locator("#panel-match");
  await panel.getByText("ตะลุมบอน 8 ตัว", { exact: true }).click();
  await bandit(page).click();
  await panel.locator("#seed").fill("e2e-link");
  await panel.getByRole("button", { name: "ใช้ซีดนี้" }).click();

  await panel.getByRole("button", { name: "คัดลอกลิงก์ท้าสู้" }).click();
  const fallback = panel.locator("input[readonly]");
  await expect(panel.getByRole("button", { name: "คัดลอกลิงก์แล้ว" }).or(fallback)).toBeVisible();
  const link = (await fallback.isVisible()) ? await fallback.inputValue() : await page.evaluate(() => sessionStorage.getItem("copied"));
  expect(link).toMatch(/\/studio\?c=[\w-]+$/);

  await page.goto("/");
  await page.goto(link!);
  await expect(page.getByRole("radio", { name: "ตะลุมบอน 8 ตัว" })).toBeChecked();
  await expect(page.locator("#seed")).toHaveValue("e2e-link");
  await expect(slot(page, 1).locator("img")).toHaveAttribute("src", /\/bandit_cat\//);
  await expect(slot(page, 8).locator("img")).toHaveAttribute("src", /\/bandit_cat\//);
  await expect(refusal(page)).toHaveCount(0);
});

test("a broken challenge link says so in Thai and dismisses cleanly", async ({ page }) => {
  await page.goto("/studio?c=broken");
  const alert = refusal(page);
  await expect(alert).toContainText("ลิงก์");
  await alert.getByRole("button", { name: "ปิดข้อความ" }).click();
  await expect(alert).toHaveCount(0);
  await expect(page).toHaveURL(/\/studio$/);
});

test("seed scout ranks a 24-seed batch and applies a hit", async ({ page }) => {
  await page.goto("/studio");
  await openTab(page, /คัดฉาก/);
  const panel = page.locator("#panel-export");
  await panel.getByText("24", { exact: true }).click();
  await panel.getByRole("button", { name: "เริ่มคัดฉาก" }).click();
  await expect(panel.locator("output").filter({ hasText: "ลองครบ 24 ซีด" })).toBeVisible({ timeout: 30_000 });
  const first = panel.locator("ol > li").first();
  const seed = await first.locator("p").first().innerText();
  await first.getByRole("button", { name: "ใช้ซีดนี้" }).click();
  await expect(first.getByRole("button", { name: "ใช้อยู่" })).toBeDisabled();
  await openTab(page, /จัดแมตช์/);
  await expect(page.locator("#seed")).toHaveValue(seed);
});

test("the export probe settles on a capability badge", async ({ page }) => {
  await page.goto("/studio");
  await openTab(page, /คัดฉาก/);
  const panel = page.locator("#panel-export");
  await expect(panel.getByText(/^(WebCodecs MP4 · เฟรมเป๊ะ 60fps|MediaRecorder Fallback · อัดสด อย่าสลับแท็บ|เบราว์เซอร์ไม่รองรับ)$/)).toBeVisible();
  await expect(panel.getByText("กำลังเช็กว่าเบราว์เซอร์นี้ส่งออกแบบไหนได้")).toHaveCount(0);
});

for (const [recorder, badge, enabled] of [
  [true, "MediaRecorder Fallback · อัดสด อย่าสลับแท็บ", true],
  [false, "เบราว์เซอร์ไม่รองรับ", false],
] as const) {
  test(`without WebCodecs the export falls back to: ${badge}`, async ({ page }) => {
    await page.addInitScript((withRecorder) => {
      Object.defineProperty(globalThis, "VideoEncoder", { value: undefined });
      const stand = withRecorder ? class { static readonly isTypeSupported = () => true } : undefined;
      Object.defineProperty(globalThis, "MediaRecorder", { value: stand });
    }, recorder);
    await page.goto("/studio");
    await openTab(page, /คัดฉาก/);
    const panel = page.locator("#panel-export");
    await expect(panel.getByText(badge, { exact: true })).toBeVisible();
    const button = panel.getByRole("button", { name: "ส่งออกคลิป" });
    await (enabled ? expect(button).toBeEnabled() : expect(button).toBeDisabled());
  });
}

test("a saved replay shelves, reopens in the studio and deletes after confirmation", async ({ page }) => {
  await page.goto("/studio");
  await page.locator("#seed").fill("e2e-replay");
  await page.getByRole("button", { name: "ใช้ซีดนี้" }).click();
  await openTab(page, /คัดฉาก/);
  const panel = page.locator("#panel-export");
  await panel.getByRole("button", { name: "บันทึกรีเพลย์" }).click();
  await expect(panel.getByRole("button", { name: "บันทึกแล้ว" })).toBeDisabled();
  await panel.getByRole("link", { name: "ไปดูรีเพลย์ที่บันทึก" }).click();

  await expect(page).toHaveURL(/\/replays$/);
  const card = page.getByRole("listitem").filter({ hasText: "คะแนนฉากเด็ด" });
  await expect(card).toHaveCount(1);
  await expect(card).toContainText("ซีด e2e-replay");
  await expect(card.getByText(/^\d+\.\d วิ$/)).toBeVisible();
  await card.getByRole("link", { name: "เปิดในสตูดิโอ" }).click();
  await expect(page).toHaveURL(/\/studio\?replay=\d+$/);
  await expect(page.locator("#seed")).toHaveValue("e2e-replay");
  await expect(refusal(page)).toHaveCount(0);

  await page.goto("/replays");
  await card.getByRole("button", { name: /^ลบ / }).click();
  await card.getByRole("button", { name: "ลบถาวร" }).click();
  await expect(page.getByRole("heading", { name: "ยังไม่มีรีเพลย์ในเบราว์เซอร์นี้" })).toBeVisible();
});

test.describe("on a 9:16 phone", () => {
  test.use({ viewport: { width: 390, height: 844 } });

  for (const path of ["/studio", "/arena"]) {
    test(`${path} fits the width and shows the arena`, async ({ page }) => {
      await page.goto(path);
      await expect(page.getByTestId("arena")).toBeVisible();
      const { scrollWidth, innerWidth } = await page.evaluate(() => ({ scrollWidth: document.documentElement.scrollWidth, innerWidth: window.innerWidth }));
      expect(scrollWidth).toBeLessThanOrEqual(innerWidth);
    });
  }
});
