// UI regression tests for the v4.0 homepage and generated pages (runs on desktop, tablet and mobile projects).
// External requests (fonts, favicons) are blocked so results do not depend on the network.
const { test, expect } = require("@playwright/test");
const path = require("path");
global.window = global.window || {};
require(path.join(__dirname, "..", "data.js"));
const TOOLS = window.AITH_TOOLS;
const F = require(path.join(__dirname, "..", "finder.js"));

let errors;
test.beforeEach(async ({ page }) => {
  errors = [];
  page.on("pageerror", (e) => errors.push(String(e)));
  page.on("console", (m) => { if (m.type() === "error" && !/ERR_FAILED|net::/.test(m.text())) errors.push("console: " + m.text()); });
  await page.route("**/*", (r) => (r.request().url().startsWith("http://127.0.0.1") ? r.continue() : r.abort()));
});
test.afterEach(() => { expect(errors, "no uncaught errors or console errors").toEqual([]); });

async function home(page, qs = "") {
  await page.goto("/" + qs);
  await expect(page.locator("#grid .tc").first()).toBeVisible();
}
const countSr = (page) => page.locator("#count-sr");
async function expectCount(page, n) { await expect(countSr(page)).toHaveText(new RegExp("^" + n + " tools? found")); }
async function search(page, q) { await page.fill("#q", q); await page.locator("#q").press("Enter"); }

// ---- directory ---------------------------------------------------------
test("homepage renders the directory with all 585 tools counted", async ({ page }) => {
  await home(page);
  await expectCount(page, 585);
  expect(await page.locator("#grid .tc").count()).toBeGreaterThan(0);
});

test("search narrows results, ranks the exact name first, and clear resets", async ({ page }) => {
  await home(page);
  await search(page, "chatgpt");
  await expect(page.locator("#grid .tc .tc__name").first()).toHaveText("ChatGPT");
  await expect(page.locator("#grid .tc").first().locator(".tc__why")).toBeVisible();
  await expect(countSr(page)).not.toHaveText(/^585 /);
  await search(page, "zzqqxxnotatool");
  await expectCount(page, 0);
  await expect(page.locator("#grid .empty")).toContainText("No tools match");
  await page.locator("#grid .empty [data-rm=all]").click();
  await expectCount(page, 585);
});

test("task search uses synonyms (natural language)", async ({ page }) => {
  await home(page);
  await search(page, "gst invoice");
  const names = await page.locator("#grid .tc__name").allTextContents();
  expect(names.length).toBeGreaterThan(0);
  expect(names.some((n) => /Zoho Books|myBillBook|TallyPrime|Swipe|Clear/.test(n))).toBe(true);
});

test("pricing filter matches data.js counts", async ({ page }) => {
  await home(page);
  for (const p of ["Free", "Freemium", "Paid"]) {
    await page.locator(`#price [data-p="${p}"]`).click();
    await expect(page.locator(`#price [data-p="${p}"]`)).toHaveAttribute("aria-pressed", "true");
    await expectCount(page, TOOLS.filter((t) => t.p === p).length);
  }
  await page.locator('#price [data-p=""]').click();
  await expectCount(page, 585);
});

test("category select matches data.js count", async ({ page }) => {
  await home(page);
  await page.selectOption("#f-cat", "Chatbots");
  await expectCount(page, TOOLS.filter((t) => t.c === "Chatbots").length);
  await page.selectOption("#f-cat", "");
  await expectCount(page, 585);
});

test("job chip filters to its stated size", async ({ page }) => {
  await home(page);
  const chip = page.locator("#jobs [data-job]").first();
  const n = (await chip.locator("small").textContent()).trim();
  await chip.click();
  await expect(chip).toHaveAttribute("aria-pressed", "true");
  await expectCount(page, n);
});

test("India status filter: Verified for India shows only tools with verified India facts", async ({ page }) => {
  await home(page);
  await expect(page.locator("#f-india option")).toHaveText(["Any India status", "Verified for India (10)", "India availability not verified (575)", "Not available in India (none confirmed yet)"]);
  await expect(page.locator('#f-india option[value="unavailable"]')).toBeDisabled();
  await page.selectOption("#f-india", "verified");
  await expect(page).toHaveURL(/india=verified/);
  await expect(page.locator("#active")).toContainText("Verified for India");
  const n = await page.evaluate(() => { const d = JSON.parse(document.getElementById("india-data").textContent); return window.AITH_TOOLS.filter((t) => d[t.n] && ((d[t.n].l && Object.keys(d[t.n].l).length) || d[t.n].m)).length; });
  expect(n).toBe(10);
  await expectCount(page, n);
  const cards = page.locator("#grid .tc");
  for (let i = 0; i < Math.min(n, await cards.count()); i++) await expect(cards.nth(i).locator(".badge--in")).toBeVisible();
  await page.selectOption("#f-india", "unverified");
  await expectCount(page, 575);
  await expect(page.locator("#grid .tc").first()).toContainText("India: not verified");
  await expect(page.locator("#grid .badge--ok")).toHaveCount(0);
});

test("legacy ?india=1 link still opens Verified for India", async ({ page }) => {
  await home(page, "?india=1");
  await expect(page.locator("#f-india")).toHaveValue("verified");
  await expectCount(page, 10);
});

test("filters combine, show active chips, sync to the URL and restore on reload", async ({ page }) => {
  await home(page);
  await search(page, "whatsapp");
  await page.locator('#price [data-p="Freemium"]').click();
  await page.selectOption("#f-cat", "Marketing");
  const expected = await page.evaluate(() => window.AITH.results().length);
  const manual = await page.evaluate(() => window.AITH.results().every((r) => r.tool.p === "Freemium" && r.tool.c === "Marketing"));
  expect(manual).toBe(true);
  await expectCount(page, expected);
  await expect(page.locator("#active [data-rm]")).toHaveCount(3);
  await expect(page).toHaveURL(/q=whatsapp/);
  await expect(page).toHaveURL(/price=freemium/);
  await expect(page).toHaveURL(/cat=marketing/);
  await page.reload();
  await expect(page.locator("#q")).toHaveValue("whatsapp");
  await expect(page.locator('#price [data-p="Freemium"]')).toHaveAttribute("aria-pressed", "true");
  await expect(page.locator("#f-cat")).toHaveValue("Marketing");
  await expectCount(page, expected);
  await page.locator("#active [data-rm=p]").click();
  await expect(page).not.toHaveURL(/price=/);
  await page.locator("#clear-all").click();
  await expectCount(page, 585);
  await expect(page).not.toHaveURL(/q=|cat=/);
});

test("deep link with ?india=1&price=freemium&sort=az applies all three", async ({ page }) => {
  await home(page, "?india=1&price=freemium&sort=az");
  const names = await page.locator("#grid .tc__name").allTextContents();
  const exp = await page.evaluate(() => window.AITH.results().map((r) => r.tool.n));
  expect(names).toEqual(exp.slice(0, names.length));
  expect([...exp].sort((a, b) => a.localeCompare(b, "en", { sensitivity: "base" }))).toEqual(exp);
  await expect(page.locator("#sort")).toHaveValue("az");
});

test("sort: A–Z and latest additions", async ({ page }) => {
  await home(page);
  await page.selectOption("#sort", "az");
  const az = await page.locator("#grid .tc__name").allTextContents();
  expect(az).toEqual([...az].sort((a, b) => a.localeCompare(b, "en", { sensitivity: "base" })));
  await page.selectOption("#sort", "latest");
  await expect(page.locator("#grid .tc__name").first()).toHaveText(TOOLS[TOOLS.length - 1].n);
  await expect(page.locator("#sort-note")).toContainText("doesn't track dates");
});

test("pagination moves between pages", async ({ page }) => {
  await home(page);
  const first = await page.locator("#grid .tc__name").first().textContent();
  await page.locator("#pg-next").click();
  await expect(page.locator("#pg-info")).toContainText("Page 2");
  await expect(page.locator("#grid .tc__name").first()).not.toHaveText(first);
  await page.locator("#pg-prev").click();
  await expect(page.locator("#pg-info")).toContainText("Page 1");
});

// ---- hero search, palette, shortcuts ---------------------------------------
test("hero search shows live suggestions with reasons and opens a tool", async ({ page }) => {
  await home(page);
  await page.fill("#hero-q", "remove background");
  await expect(page.locator("#hero-list")).toBeVisible();
  await expect(page.locator('#hero-list [role="option"]').first()).toContainText("Slazzer");
  await page.locator("#hero-q").press("ArrowDown");
  await page.locator("#hero-q").press("Enter");
  await expect(page.locator("#sheet")).toBeVisible();
  await expect(page.locator("#m-name")).toHaveText("Slazzer");
});

test("Ctrl+K and / open the command palette; Enter opens the first tool; Escape closes", async ({ page }) => {
  await home(page);
  await page.locator("body").click({ position: { x: 5, y: 300 } });
  await page.keyboard.press("Control+k");
  await expect(page.locator("#palette")).toBeVisible();
  await expect(page.locator("#pal-q")).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(page.locator("#palette")).toBeHidden();
  await page.keyboard.press("Meta+k");
  await expect(page.locator("#palette")).toBeVisible();
  await page.keyboard.press("Escape");
  await page.keyboard.press("/");
  await expect(page.locator("#palette")).toBeVisible();
  await page.keyboard.type("perplexity");
  await expect(page.locator('#pal-list [role="option"]').first()).toContainText("Perplexity");
  await page.keyboard.press("Enter");
  await expect(page.locator("#palette")).toBeHidden();
  await expect(page.locator("#m-name")).toHaveText("Perplexity");
});

// ---- tool sheet ----------------------------------------------------------------
test("tool sheet opens with the right tool, separates verified facts, closes with Escape and the close button", async ({ page }) => {
  await home(page);
  const card = page.locator("#grid .tc").first();
  const name = (await card.locator(".tc__name").textContent()).trim();
  await card.locator(".tc__open").click();
  await expect(page.locator("#sheet")).toBeVisible();
  await expect(page.locator("#m-name")).toHaveText(name);
  await expect(page.locator("#m-visit")).toHaveAttribute("href", /^https:\/\//);
  await expect(page.locator("#m-body")).toContainText("Links checked 27 Oct 2026");
  await expect(page.locator("#m-body")).toContainText("Platforms");
  await expect(page.locator("#m-india")).toBeVisible();
  await expect(page.locator("#m-page")).toHaveAttribute("href", "/tools/" + name.toLowerCase().replace(/&/g, " and ").replace(/['’.]/g, "").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, ""));
  await page.keyboard.press("Escape");
  await expect(page.locator("#sheet")).toBeHidden();
  await card.locator(".tc__open").click();
  await expect(page.locator("#sheet")).toBeVisible();
  await page.locator("#sheet .sheet__head [data-close]").click();
  await expect(page.locator("#sheet")).toBeHidden();
});

test("tool sheet shows India facts as verified only when india-data has them", async ({ page }) => {
  await page.goto("/?tool=aisensy");
  await expect(page.locator("#m-name")).toHaveText("AiSensy");
  await expect(page.locator("#m-india")).toContainText("Verified for India");
  await expect(page.locator("#m-india")).toContainText("11 Oct 2026");
  await expect(page.locator("#m-india")).toContainText("INR pricing");
  await page.keyboard.press("Escape");
  await page.goto("/?tool=canva");
  await expect(page.locator("#m-name")).toHaveText("Canva");
  await expect(page.locator("#m-india")).toContainText("India availability not verified");
});

test("tool sheet: dialog semantics, focus trap, focus returns to the opener, Visit matches data.js", async ({ page }) => {
  await home(page);
  const card = page.locator("#grid .tc").first();
  const name = (await card.locator(".tc__name").textContent()).trim();
  const tool = TOOLS.find((t) => t.n === name);
  await card.locator(".tc__open").focus();
  await page.keyboard.press("Enter");
  const dlg = page.locator('#sheet [role="dialog"]');
  await expect(dlg).toBeVisible();
  await expect(dlg).toHaveAttribute("aria-modal", "true");
  await expect.poll(() => page.evaluate(() => !!document.activeElement.closest("#sheet"))).toBe(true);
  const visit = page.locator("#m-visit");
  expect(new URL(await visit.getAttribute("href")).hostname).toBe(new URL(tool.u).hostname);
  await expect(visit).toHaveAttribute("target", "_blank");
  await expect(visit).toHaveAttribute("rel", /noopener/);
  for (let i = 0; i < 40; i++) await page.keyboard.press("Tab");
  expect(await page.evaluate(() => !!document.activeElement.closest("#sheet"))).toBe(true);
  for (let i = 0; i < 5; i++) await page.keyboard.press("Shift+Tab");
  expect(await page.evaluate(() => !!document.activeElement.closest("#sheet"))).toBe(true);
  await page.keyboard.press("Escape");
  await expect(page.locator("#sheet")).toBeHidden();
  await expect.poll(() => page.evaluate(() => document.activeElement && document.activeElement.classList.contains("tc__open"))).toBe(true);
});

test("tool sheet has a prefilled report link for the open tool", async ({ page }) => {
  await home(page);
  const name = (await page.locator("#grid .tc__name").first().textContent()).trim();
  await page.locator("#grid .tc .tc__open").first().click();
  const href = await page.locator("#m-report").getAttribute("href");
  const u = new URL(href);
  expect(u.protocol + u.pathname).toBe("mailto:aitoolshub.support@gmail.com");
  expect(u.searchParams.get("subject")).toBe("Problem report: " + name);
  expect(u.searchParams.get("body")).toContain("Listed link: ");
  await expect(page.locator("#m-report")).toHaveAttribute("rel", /noopener/);
  await expect(page.locator("#m-report")).toHaveAttribute("target", "_blank");
});

// ---- favourites, recently viewed, compare ------------------------------------------
test("favourites: save, list in drawer, remove", async ({ page }) => {
  await home(page);
  const card = page.locator("#grid .tc").first();
  const name = (await card.locator(".tc__name").textContent()).trim();
  const heart = card.locator("[data-fav]");
  await heart.click();
  await expect(heart).toHaveAttribute("aria-pressed", "true");
  await expect(page.locator("#saved-n")).toHaveText("1");
  await page.locator("#saved-btn").click();
  await expect(page.locator("#drawer")).toBeVisible();
  await expect(page.locator("#drawer-list")).toContainText(name);
  await page.locator("#drawer-list [data-sv-rm]").first().click();
  await expect(page.locator("#saved-n")).toHaveText("0");
  await expect(page.locator("#drawer-list")).toContainText("No saved tools yet");
});

test("favourites persist across reload (key aith-saved), and removal persists too", async ({ page }) => {
  await home(page);
  const cards = page.locator("#grid .tc");
  const names = [];
  for (const k of [0, 2]) { names.push((await cards.nth(k).locator(".tc__name").textContent()).trim()); await cards.nth(k).locator("[data-fav]").click(); }
  await expect(page.locator("#saved-n")).toHaveText("2");
  await page.reload();
  await expect(page.locator("#grid .tc").first()).toBeVisible();
  await expect(page.locator("#saved-n")).toHaveText("2");
  await expect(cards.nth(0).locator("[data-fav]")).toHaveAttribute("aria-pressed", "true");
  await page.locator("#saved-btn").click();
  for (const n of names) await expect(page.locator("#drawer-list")).toContainText(n);
  await page.locator("#drawer-list [data-sv-rm]").first().click();
  await expect(page.locator("#saved-n")).toHaveText("1");
  await page.reload();
  await expect(page.locator("#saved-n")).toHaveText("1");
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem("aith-saved")))).toEqual([names[0]]);
});

test("corrupt or unknown saved favourites are ignored safely", async ({ page }) => {
  await page.addInitScript(() => { if (!sessionStorage.getItem("seeded")) { sessionStorage.setItem("seeded", "1"); localStorage.setItem("aith-saved", '["Not A Real Tool", 42, "ChatGPT", "ChatGPT"]'); } });
  await home(page);
  await expect(page.locator("#saved-n")).toHaveText("1");
  await page.evaluate(() => localStorage.setItem("aith-saved", "{not json"));
  await page.reload();
  await expect(page.locator("#saved-n")).toHaveText("0");
});

test("recently viewed: opening tools records them, survives reload, and can be cleared", async ({ page }) => {
  await home(page);
  await expect(page.locator("#recent")).toBeHidden();
  const cards = page.locator("#grid .tc");
  const names = [];
  for (const k of [0, 1]) {
    names.push((await cards.nth(k).locator(".tc__name").textContent()).trim());
    await cards.nth(k).locator(".tc__open").click();
    await expect(page.locator("#sheet")).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(page.locator("#sheet")).toBeHidden();
  }
  await page.reload();
  await expect(page.locator("#recent")).toBeVisible();
  await expect(page.locator("#recent-list button").first()).toContainText(names[1]);
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem("aith-recent")))).toEqual([names[1], names[0]]);
  await page.locator("#recent-clear").click();
  await expect(page.locator("#recent")).toBeHidden();
});

test("tool pages add to recently viewed", async ({ page }) => {
  await page.goto("/tools/claude");
  await page.goto("/");
  await expect(page.locator("#recent-list")).toContainText("Claude");
});

test("compare: up to 4 tools, the 5th is blocked, state persists, table shows every row", async ({ page }) => {
  await home(page);
  const cards = page.locator("#grid .tc");
  const names = [];
  for (const k of [0, 1, 2, 3]) { names.push((await cards.nth(k).locator(".tc__name").textContent()).trim()); await cards.nth(k).locator("[data-cmp]").click(); }
  await expect(page.locator("#cbar")).toBeVisible();
  await cards.nth(4).locator("[data-cmp]").click();
  await expect(cards.nth(4).locator("[data-cmp]")).toHaveAttribute("aria-pressed", "false");
  await expect(page.locator("#toast")).toContainText("up to 4");
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem("aith-compare")))).toEqual(names);
  await page.reload();
  await expect(page.locator("#cbar")).toBeVisible();
  await page.locator("#cbar-go").click();
  await expect(page.locator("#cmp")).toBeVisible();
  for (const n of names) await expect(page.locator("#cmp-body")).toContainText(n);
  for (const row of ["Pricing", "Free plan", "Key features", "Use cases", "Platforms", "India support", "Pros (from our data)", "Limitations"]) await expect(page.locator("#cmp-body tbody th", { hasText: row })).toHaveCount(1);
  await expect(page.locator("#cmp-body")).toContainText("Not verified — check official site");
  await expect(page.locator("#cmp-body")).toContainText("India availability not verified");
  const box = page.locator("#cmp-body");
  expect(await box.evaluate((el) => getComputedStyle(el).overflowX)).toMatch(/auto|scroll/);
  await page.locator('#cmp-body [data-cmp-rm]').first().click();
  await expect(page.locator("#cmp-body thead th")).toHaveCount(4);
  await page.keyboard.press("Escape");
  await expect(page.locator("#cmp")).toBeHidden();
});

// ---- finder ----------------------------------------------------------------------
test("AI Tool Finder: deterministic results with reasons, matching the pure function", async ({ page }) => {
  await home(page);
  const task = "I need an AI tool for Instagram marketing with a budget under ₹1,000";
  await page.fill("#f-task", task);
  await page.locator('#finder-form button[type="submit"]').click();
  const recs = page.locator("#finder-results .rec");
  await expect(recs.first()).toBeVisible();
  const first = await page.locator("#finder-results .rec .tc__name").allTextContents();
  await expect(page.locator("#finder-results .rec").first().locator(".rec__why li")).not.toHaveCount(0);
  await expect(page.locator("#finder-note")).toContainText("pricing models only");
  // same input again -> same output
  await page.locator('#finder-form button[type="submit"]').click();
  expect(await page.locator("#finder-results .rec .tc__name").allTextContents()).toEqual(first);
  // and identical to finder.js in Node
  const D = window.AITH_DESC;
  const fs = require("fs");
  const india = JSON.parse(fs.readFileSync(path.join(__dirname, "..", "index.html"), "utf8").match(/id="india-data">([\s\S]*?)<\/script>/)[1]);
  const ix = F.createIndex(TOOLS.map((t) => Object.assign({}, t, D[t.n])), india);
  expect(F.recommend(ix, { task, limit: 6 }).results.map((r) => r.tool.n)).toEqual(first);
});

test("AI Tool Finder: free-only budget never returns Paid tools; must-haves filter", async ({ page }) => {
  await home(page);
  await page.fill("#f-task", "video editing");
  await page.selectOption("#f-budget", "0");
  await page.locator('#finder-form input[value="free_plan"]').check();
  await page.locator('#finder-form button[type="submit"]').click();
  await expect(page.locator("#finder-results .rec").first()).toBeVisible();
  const badges = await page.locator("#finder-results .rec .badge").allTextContents();
  expect(badges.some((b) => b.trim() === "Paid")).toBe(false);
});

test("AI Tool Finder: empty form shows an inline error", async ({ page }) => {
  await home(page);
  await page.locator('#finder-form button[type="submit"]').click();
  await expect(page.locator("#f-task-err")).toBeVisible();
  await expect(page.locator("#f-task")).toHaveAttribute("aria-invalid", "true");
  await expect(page.locator("#f-task")).toBeFocused();
});

// ---- suggest a tool --------------------------------------------------------------
test("suggest form validates fields, rejects duplicates, and builds a prefilled email (mailto) URL", async ({ page, context }) => {
  await home(page);
  await page.evaluate(() => { window.__opened = []; window.open = (u) => { window.__opened.push(u); return null; }; });
  await page.locator('#submit-form button[type="submit"]').click();
  for (const id of ["s-name", "s-url", "s-cat", "s-what"]) await expect(page.locator("#" + id)).toHaveAttribute("aria-invalid", "true");
  await expect(page.locator("#s-name")).toBeFocused();
  await page.fill("#s-name", "ChatGPT");
  await page.fill("#s-url", "ftp://nope");
  await page.locator('#submit-form button[type="submit"]').click();
  await expect(page.locator("#s-name-err")).toContainText("already listed");
  await expect(page.locator("#s-url-err")).toContainText("https://");
  await page.fill("#s-name", "Acme Invoice AI");
  await page.fill("#s-url", "https://chatgpt.com");
  await page.locator('#submit-form button[type="submit"]').click();
  await expect(page.locator("#s-url-err")).toContainText("already listed as ChatGPT");
  await page.fill("#s-url", "https://acme-invoice.example.in");
  await page.selectOption("#s-cat", "Business");
  await page.locator("#submit-form .sform__seg label", { hasText: "Freemium" }).click();
  await expect(page.locator('#submit-form input[value="Freemium"]')).toBeChecked();
  await page.fill("#s-what", "Short");
  await page.locator('#submit-form button[type="submit"]').click();
  await expect(page.locator("#s-what-err")).toContainText("20 characters");
  await page.fill("#s-what", "Creates GST-ready invoices from WhatsApp orders.");
  await page.locator('#submit-form button[type="submit"]').click();
  const url = await page.locator("#submit-form").getAttribute("data-issue-url");
  const u = new URL(url);
  expect(u.protocol + u.pathname).toBe("mailto:aitoolshub.support@gmail.com");
  expect(u.searchParams.get("subject")).toBe("Tool suggestion: Acme Invoice AI");
  const body = u.searchParams.get("body");
  for (const s of ["Official website: https://acme-invoice.example.in", "Category: Business", "Pricing: Freemium", "What it does: Creates GST-ready invoices"]) expect(body).toContain(s);
  await expect(page.locator("#s-issue-link")).toHaveAttribute("href", url);
  await expect(page.locator("#s-issue-link")).toHaveAttribute("href", url);
  await expect(page.locator("#s-issue-link")).toHaveAttribute("rel", /noopener/);
});

// ---- theme, menu, focus, layout -------------------------------------------------------
test("theme toggle switches and persists after reload (key aith-theme)", async ({ page }) => {
  await home(page);
  const html = page.locator("html");
  const before = await html.getAttribute("data-theme");
  await page.locator("#theme").click();
  const after = before === "dark" ? "light" : "dark";
  await expect(html).toHaveAttribute("data-theme", after);
  expect(await page.evaluate(() => localStorage.getItem("aith-theme"))).toBe(after);
  await page.reload();
  await expect(html).toHaveAttribute("data-theme", after);
  await page.goto("/tools/chatgpt");
  await expect(html).toHaveAttribute("data-theme", after);
});

test("mobile menu opens from the burger, links work, and Escape closes it", async ({ page }) => {
  await home(page);
  const burger = page.locator("#burger");
  test.skip(!(await burger.isVisible()), "burger only shows on narrow screens");
  await burger.click();
  await expect(burger).toHaveAttribute("aria-expanded", "true");
  await expect(page.locator("#menu a").first()).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(burger).toHaveAttribute("aria-expanded", "false");
  await expect(page.locator("#menu")).toBeHidden();
  await burger.click();
  await page.locator('#menu a[href="#finder"]').click();
  await expect(page.locator("#menu")).toBeHidden();
  await expect.poll(() => page.evaluate(() => document.getElementById("finder").getBoundingClientRect().top < innerHeight)).toBe(true);
});

test("keyboard focus is visible on header controls", async ({ page }) => {
  await home(page);
  for (let i = 0; i < 3; i++) await page.keyboard.press("Tab");
  const o = await page.evaluate(() => { const s = getComputedStyle(document.activeElement); return { tag: document.activeElement.tagName, style: s.outlineStyle, w: parseFloat(s.outlineWidth) }; });
  expect(o.tag).not.toBe("BODY");
  expect(o.style).not.toBe("none");
  expect(o.w).toBeGreaterThan(0);
});

test("discover tabs switch lists with arrow keys", async ({ page }) => {
  await home(page);
  await page.locator("#tab-featured").focus();
  await page.keyboard.press("ArrowRight");
  await expect(page.locator("#tab-trending")).toHaveAttribute("aria-selected", "true");
  await page.locator("#tab-free").click();
  const badges = await page.locator("#discover-grid .badge").allTextContents();
  expect(badges.filter((b) => /Free|Freemium|Paid/.test(b)).every((b) => b.trim() === "Free")).toBe(true);
  await page.locator("#tab-latest").click();
  await expect(page.locator("#discover-grid .tc__name").first()).toHaveText(TOOLS[TOOLS.length - 1].n);
});

test("category tile filters the directory", async ({ page }) => {
  await home(page);
  await page.locator('#bento [data-cat="Video"]').click();
  await expectCount(page, TOOLS.filter((t) => t.c === "Video").length);
  await expect(page).toHaveURL(/cat=video/);
});

test("images in the grid load lazily", async ({ page }) => {
  await home(page);
  const eager = await page.evaluate(() => [...document.querySelectorAll("#grid img, #discover-grid img, #bento img")].filter((i) => i.loading !== "lazy").length);
  expect(eager).toBe(0);
});

for (const [url, h1] of [["/tools/chatgpt", /ChatGPT/], ["/category/chatbots", /Chatbots/i], ["/guides", /guides/i], ["/guides/kirana-shops", /Kirana/i], ["/d2c.html", /D2C/], ["/guide-whatsapp.html", /AiSensy/], ["/privacy.html", /Privacy/], ["/terms.html", /Terms/], ["/all-tools", /A–Z/], ["/categories", /category/i]]) {
  test(`page ${url} loads with an h1`, async ({ page }) => {
    const res = await page.goto(url);
    expect(res.status()).toBe(200);
    await expect(page.locator("h1").first()).toHaveText(h1);
  });
}

test("generated pages: palette opens with / and theme toggle works", async ({ page }) => {
  await page.goto("/tools/chatgpt");
  await page.keyboard.press("/");
  await expect(page.locator(".pal")).toBeVisible();
  await page.keyboard.type("claude");
  await expect(page.locator(".pal__list li").first()).toContainText("Claude");
  await page.keyboard.press("Escape");
  await expect(page.locator(".pal")).toBeHidden();
  const before = await page.locator("html").getAttribute("data-theme");
  await page.locator("[data-theme-toggle]").click();
  await expect(page.locator("html")).not.toHaveAttribute("data-theme", before);
});

test("tool page Save button uses the shared favourites key", async ({ page }) => {
  await page.goto("/tools/gamma");
  await page.locator("[data-save]").click();
  await expect(page.locator("[data-save]")).toHaveAttribute("aria-pressed", "true");
  await page.goto("/");
  await expect(page.locator("#saved-n")).toHaveText("1");
});

// ---- v3.2 sound effects (headless can't hear: HTMLMediaElement.play is stubbed to record which file played) ----
async function stubAudio(page, soundOn) {
  await page.addInitScript((on) => {
    window.__played = []; window.__paused = 0;
    HTMLMediaElement.prototype.play = function () { window.__played.push({ src: this.src.split("/").pop(), volume: this.volume }); return Promise.resolve(); };
    HTMLMediaElement.prototype.pause = function () { window.__paused++; };
    Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText: () => Promise.resolve() } });
    if (on && !sessionStorage.getItem("sfx-seeded")) { sessionStorage.setItem("sfx-seeded", "1"); localStorage.setItem("aith-sound", "1"); }
  }, soundOn);
}
const played = (page) => page.evaluate(() => window.__played.map((p) => p.src));
const sfxRequests = (page) => { const r = []; page.on("request", (q) => { if (/\/(click|open|add|success)\.mp3$/.test(new URL(q.url()).pathname)) r.push(q.url()); }); return r; };

test("sound is off by default: toggle unpressed, nothing plays and no sound file requests", async ({ page }) => {
  await stubAudio(page, false);
  const reqs = sfxRequests(page);
  await home(page);
  await expect(page.locator("[data-sound-toggle]")).toHaveAttribute("aria-pressed", "false");
  expect(await page.evaluate(() => localStorage.getItem("aith-sound"))).toBeNull();
  const card = page.locator("#grid .tc").first();
  await card.locator("[data-cmp]").click();
  await card.locator("[data-open]").last().click();
  await expect(page.locator("#sheet")).toBeVisible();
  await page.keyboard.press("Escape");
  await page.locator("#q").fill("video");
  await page.waitForTimeout(200);
  expect(await played(page)).toEqual([]);
  expect(reqs).toEqual([]);
});

test("sound toggle is keyboard operable, sets aria-pressed and persists aith-sound across reload and pages", async ({ page }) => {
  await stubAudio(page, false);
  await home(page);
  const t = page.locator("[data-sound-toggle]");
  await expect(t).toHaveAccessibleName("Sound effects");
  await t.focus();
  await page.keyboard.press("Enter");
  await expect(t).toHaveAttribute("aria-pressed", "true");
  expect(await page.evaluate(() => localStorage.getItem("aith-sound"))).toBe("1");
  expect(await played(page)).toEqual(["click.mp3"]); // turning on confirms with a click
  await page.reload();
  await expect(page.locator("[data-sound-toggle]")).toHaveAttribute("aria-pressed", "true");
  await page.goto("/tools/chatgpt");
  const t2 = page.locator("[data-sound-toggle]");
  await expect(t2).toHaveAttribute("aria-pressed", "true");
  await t2.focus();
  await page.keyboard.press("Space");
  await expect(t2).toHaveAttribute("aria-pressed", "false");
  expect(await page.evaluate(() => localStorage.getItem("aith-sound"))).toBe("0");
  expect(await played(page)).toEqual([]); // turning off is silent
});

test("sound on: sheet opens with open, compare and save with add, primary button with click, copy with success", async ({ page }) => {
  await stubAudio(page, true);
  const reqs = sfxRequests(page);
  await home(page);
  await expect(page.locator("[data-sound-toggle]")).toHaveAttribute("aria-pressed", "true");
  expect(await played(page)).toEqual([]); // nothing on page load
  const card = page.locator("#grid .tc").first();
  await card.locator("[data-open]").last().click();
  await expect(page.locator("#sheet")).toBeVisible();
  expect(await played(page)).toEqual(["open.mp3"]);
  await page.keyboard.press("Escape");
  await card.locator("[data-cmp]").click();
  expect(await played(page)).toEqual(["open.mp3", "add.mp3"]);
  await card.locator("[data-cmp]").click(); // removing is silent
  await card.locator("[data-fav]").click();
  expect(await played(page)).toEqual(["open.mp3", "add.mp3", "add.mp3"]);
  expect(await page.evaluate(() => window.__paused)).toBeGreaterThan(0); // the previous sound is stopped
  await page.fill("#f-task", "instagram captions");
  await page.locator('#finder-form button[type="submit"]').click();
  expect((await played(page)).pop()).toBe("click.mp3");
  await page.fill("#s-name", "Acme Invoice AI");
  await page.locator("#s-copy").click();
  await expect(page.locator("#toast")).toContainText("Details copied");
  expect((await played(page)).pop()).toBe("success.mp3");
  expect(await page.evaluate(() => window.__played.every((p) => Math.abs(p.volume - 0.08) < 1e-6))).toBe(true);
  expect(reqs.length).toBeGreaterThan(0);
  for (const n of ["click", "open", "add", "success"]) {
    const r = await page.request.get("/" + n + ".mp3");
    expect(r.status(), n).toBe(200);
    expect((await r.body()).length, n).toBeLessThan(20 * 1024);
  }
});

test("sound on: no sound on typing, hover, scroll or filter changes; Save on a tool page plays add", async ({ page }) => {
  await stubAudio(page, true);
  await home(page);
  await page.locator("#q").pressSequentially("chat", { delay: 20 });
  await page.locator("#grid .tc").first().hover().catch(() => {});
  await page.mouse.wheel(0, 800);
  await page.locator('#price [data-p="Free"]').click();
  await page.selectOption("#f-cat", { index: 2 });
  await page.waitForTimeout(200);
  expect(await played(page)).toEqual([]);
  await page.goto("/tools/chatgpt");
  await page.locator("[data-save]").click();
  expect(await played(page)).toEqual(["add.mp3"]);
});
