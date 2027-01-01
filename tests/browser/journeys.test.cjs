// End-to-end journeys in an installed Chrome or Edge, against a real service.
const { test, before, after } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const { chromium } = require("playwright-core");
const { serve } = require("../helpers.cjs");
const shots = "results/screens";
let s, browser;
before(async () => {
  fs.mkdirSync(shots, { recursive: true });
  s = await serve();
  for (const channel of ["chrome", "msedge"])
    browser ??= await chromium.launch({ channel }).catch(() => undefined);
  assert.ok(browser, "Chrome or Edge is required");
});
after(async () => {
  await browser?.close();
  await s?.stop();
});
async function desk(role, route, width = 1366) {
  const page = await (
    await browser.newContext({ viewport: { width, height: 900 } })
  ).newPage();
  page.on("dialog", (d) => d.accept());
  page.on("pageerror", (e) => assert.fail(e));
  await page.goto(s.base + "/#" + route);
  await page.getByLabel("Console").selectOption(role);
  await page.getByLabel("Password").fill(role + "-local");
  await page.getByRole("button", { name: "Sign in" }).click();
  return page;
}
const see = (page, text) =>
  page.getByText(text).first().waitFor({ timeout: 10000 });
const narrow = (page) =>
  page.evaluate(() => document.documentElement.scrollWidth <= innerWidth);

test("three desks carry the flood hearing from opening to publication", async () => {
  const at = "/folio/journey/inspections";
  const curator = await desk("curator", at);
  const examiner = await desk("examiner", at, 390);
  const historian = await desk("historian", "/folio/journey/finding");
  await curator.getByRole("button", { name: "Open collection" }).click();
  for (const [id, answer] of [
    ["T4", "yes"],
    ["T5", "no"],
  ]) {
    await curator
      .getByRole("button", { name: "Use " + id, exact: true })
      .click();
    await examiner
      .getByRole("button", { name: "Record " + answer, exact: true })
      .click({ timeout: 10000 });
    await see(examiner, "Accepted: record");
    await see(curator, `read ${answer}, revision 1`);
  }
  assert.ok(await narrow(examiner), "no sideways scrolling at 390 px");
  await examiner.screenshot({
    path: shots + "/examiner-390.png",
    fullPage: true,
  });
  await curator.getByRole("button", { name: "Submit for review" }).click();
  await historian
    .getByRole("button", { name: "Publish finding" })
    .click({ timeout: 10000 });
  await see(historian, "Museum label");
  await see(historian, "✓ Affirmed");
  await historian.screenshot({
    path: shots + "/finding-1366.png",
    fullPage: true,
  });
});
test("a reader arranges strips by keyboard and learns why one is refused", async () => {
  const page = await desk("historian", "/folio/bench/table");
  await page.getByRole("button", { name: "Lay on table" }).click();
  await page.getByRole("button", { name: "Check arrangement" }).click();
  await see(page, "✓ Admitted");
  // Exchange Q and D with the keyboard only.
  await page.getByRole("button", { name: /column \d: Q\+/ }).focus();
  await page.keyboard.press("Enter");
  await see(page, "Holding Q");
  await page
    .getByRole("button", { name: /column 2: [DE][+-]/ })
    .first()
    .focus();
  await page.keyboard.press("Enter");
  await see(page, "Q is permitted only in column 1");
  await page.getByRole("button", { name: "Check arrangement" }).click();
  await see(page, "✕ Not admitted");
  await page.screenshot({ path: shots + "/table-1366.png", fullPage: true });
  await page.getByRole("button", { name: "Show opposing reading" }).click();
  await see(page, "Pinned reading");
  await see(page, "moved");
});
test("a superseded transcript stays visible at its own version", async () => {
  await s.play("appeal", [
    { action: "open" },
    { action: "authorise", test: "T4" },
    { action: "record", test: "T4", answer: "yes" },
  ]);
  const page = await desk("examiner", "/folio/appeal/inspections");
  await page.getByLabel("Reason").fill("Second reading of the archived image.");
  await page.getByRole("button", { name: "Correct T4 to no" }).click();
  await see(page, "Accepted: revise");
  await page.getByRole("link", { name: "Journal" }).click();
  await see(page, "Superseded");
  await page.getByRole("button", { name: "v3", exact: true }).click();
  await see(page, "Historical view");
  await see(page, "yes, revision 1");
  // It must stay at version 3 across live polls.
  await page.waitForTimeout(5000);
  assert.ok(await page.getByText("Journal at version 3").isVisible());
  await page.screenshot({ path: shots + "/journal-1366.png", fullPage: true });
});
test("sign-in keeps the destination and sign-out clears working state", async () => {
  await s.play("linked", [{ action: "open" }]);
  const page = await desk("curator", "/folio/linked/planning?at=0", 390);
  await see(page, "Preferred decision: T6");
  assert.match(page.url(), /linked\/planning\?at=0/);
  assert.ok(await narrow(page));
  await page.screenshot({ path: shots + "/planning-390.png", fullPage: true });
  await page.getByRole("button", { name: "Sign out" }).click();
  await page.getByLabel("Password").waitFor();
  assert.equal(await page.evaluate(() => sessionStorage.length), 0);
});
test("an expired session and a lost connection are both explained", async () => {
  const page = await desk("curator", "/folio/states/inspections");
  await see(page, "Open collection");
  await page.route("**/api/folio/states", (r) =>
    r.request().method() === "POST" ? r.abort() : r.continue(),
  );
  await page.getByRole("button", { name: "Open collection" }).click();
  await see(page, "No reply arrived");
  await page.unroute("**/api/folio/states");
  await page.getByRole("button", { name: "Retry safely" }).click();
  await see(page, "Accepted: open");
  await page.evaluate(() => (sessionStorage.token = "expired"));
  await see(page, "Your session expired");
});
