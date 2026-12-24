import { expect, type Page, test } from "@playwright/test";

async function signIn(page: Page, role: "Owner" | "Pharmacist" | "Counter" | "Store") {
  await page.goto("/login?demo=1");
  await page.getByRole("button", { name: new RegExp(`^${role}`) }).click();
  await page.waitForURL("**/app");
}

async function addToBill(page: Page, term: string) {
  const search = page.getByLabel("Search medicines");
  await search.fill(term);
  await page.getByRole("option").first().click();
}

test("the counter sells by strip from the batch that expires first and shows the change", async ({ page }) => {
  await signIn(page, "Counter");
  await expect(page.getByRole("link", { name: "Reports" })).toHaveCount(0); // no profit for the counter
  await page.getByRole("link", { name: "Counter", exact: true }).click();
  await addToBill(page, "paranex 500");
  await expect(page.getByText("10 tablets")).toBeVisible();
  await page.getByLabel("Cash received").fill("1000");
  await page.getByRole("button", { name: /Take payment/ }).click();
  await expect(page.getByText(/^INV-\d+/)).toBeVisible();
  await expect(page.getByText("Change to give")).toBeVisible();
  await expect(page.getByRole("link", { name: "Print receipt" })).toBeVisible();
  await page.getByRole("button", { name: /Next bill/ }).click();
  await expect(page.getByText("Nothing on the bill yet.")).toBeVisible();
});

test("an out-of-stock brand offers the same salt, and controlled medicines need the pharmacist", async ({ page }) => {
  await signIn(page, "Counter");
  await page.goto("/app/counter");
  await addToBill(page, "azitrex");
  await expect(page.getByRole("dialog", { name: /out of stock/ })).toBeVisible();
  await page.getByRole("dialog").getByRole("button", { name: /Azizen/ }).click();
  await expect(page.getByRole("region", { name: "Bill" }).getByText("Azizen 500 mg")).toBeVisible();
  await expect(page.getByLabel("Doctor's name")).toBeVisible(); // prescription medicine

  await addToBill(page, "alpranex");
  await page.getByLabel("Doctor's name").fill("Dr. Sana Javed");
  await page.getByLabel("Patient's name").fill("Test Patient");
  await page.getByLabel("Prescription number").fill("RX-1");
  await page.getByRole("button", { name: /Take payment/ }).click();
  await expect(page.getByRole("alert").filter({ hasText: "pharmacist" })).toBeVisible();
});

test("bills made offline are kept and uploaded when the internet is back", async ({ page, context }) => {
  await signIn(page, "Counter");
  await page.goto("/app/counter");
  await expect(page.getByLabel("Search medicines")).toBeVisible();
  await page.waitForTimeout(800); // catalogue loaded
  await context.setOffline(true);
  await addToBill(page, "omezen");
  await page.getByRole("button", { name: /Take payment/ }).click();
  await expect(page.getByText("Saved on this computer")).toBeVisible();
  await expect(page.getByText("1 to upload")).toBeVisible();
  await context.setOffline(false);
  // It uploads by itself when the browser comes back online; the status button forces a retry.
  await page.getByRole("button", { name: /Online|Offline/ }).first().click();
  await expect(page.getByText("1 to upload")).toHaveCount(0, { timeout: 15_000 });
  await page.goto("/app/sales");
  await expect(page.getByText("offline", { exact: true }).first()).toBeVisible();
});

test("the store receives a delivery with bonus packs", async ({ page }) => {
  await signIn(page, "Store");
  await expect(page.getByRole("link", { name: "Counter", exact: true })).toHaveCount(0);
  await page.goto("/app/purchases/new");
  await page.getByLabel("Distributor").selectOption({ label: "Lahore Medical Distributors" });
  await page.getByLabel("Their invoice no.").fill("E2E-1");
  await page.getByPlaceholder("Add a medicine: brand, salt or barcode").fill("paranex 5");
  await page.getByRole("listbox").getByRole("option").first().click();
  await page.getByLabel("Batch number").fill(`E2E${Date.now().toString().slice(-6)}`);
  const next = new Date();
  next.setFullYear(next.getFullYear() + 2);
  await page.getByLabel("Expiry month").fill(next.toISOString().slice(0, 7));
  await page.getByLabel("packs", { exact: true }).fill("10");
  await page.getByLabel("bonus packs").fill("1");
  await expect(page.getByText(/Free bonus worth/)).toBeVisible();
  await page.getByRole("button", { name: "Add to stock" }).click();
  await expect(page.getByRole("dialog", { name: "Delivery added to stock" })).toBeVisible();
});

test("a customer request from the public page lands on the short book", async ({ page, browser }) => {
  const name = `Web Customer ${Date.now().toString().slice(-5)}`;
  await page.goto("/p/green-crescent");
  await page.getByLabel("Is my medicine in stock?").fill("Lactulose syrup");
  await page.getByRole("button", { name: "Ask the pharmacy to order it" }).click();
  await page.getByLabel("Your name").fill(name);
  await page.getByLabel("Mobile").fill("03001231234");
  await page.getByRole("button", { name: "Send request" }).click();
  await expect(page.getByText("Request sent")).toBeVisible();

  const staff = await browser.newPage();
  await signIn(staff, "Pharmacist");
  await staff.goto("/app/short-book");
  await expect(staff.getByText(name)).toBeVisible();
  await expect(staff.getByText("from the public page").first()).toBeVisible();
});

test("the owner drafts a return claim from the expiry page", async ({ page }) => {
  await signIn(page, "Owner");
  await expect(page.getByText("Needs attention")).toBeVisible();
  await page.goto("/app/expiry");
  const row = page.getByRole("row").filter({ hasText: "Return now" }).first();
  await row.getByRole("checkbox").check();
  await page.getByRole("button", { name: "Draft return claim" }).click();
  await expect(page.getByRole("tab", { name: "Return claims", selected: true })).toBeVisible();
  await expect(page.getByText("Mark sent").first()).toBeVisible();
});

test("signed-out visitors are sent to sign in", async ({ page }) => {
  await page.goto("/app/counter");
  await expect(page).toHaveURL(/\/login\?next=%2Fapp%2Fcounter/);
});
