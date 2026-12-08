// Data integrity and build output. No browser needed.
const { test, expect } = require("@playwright/test");
const fs = require("fs"), path = require("path");
const ROOT = path.join(__dirname, "..");
global.window = {};
require(path.join(ROOT, "data.js"));
require(path.join(ROOT, "guides.js"));
const TOOLS = window.AITH_TOOLS, DESC = window.AITH_DESC || {}, GUIDES = window.AITH_GUIDES || [];

test("1052 tools in 26 categories", () => {
  expect(TOOLS.length).toBe(1052);
  expect(new Set(TOOLS.map((t) => t.c)).size).toBe(26);
});
test("every tool has name, https URL, category, pricing and a description", () => {
  const bad = TOOLS.filter((t) => !t.n || !/^https:\/\//.test(t.u) || !t.c || !["Free", "Freemium", "Paid"].includes(t.p) || !DESC[t.n]);
  expect(bad.map((t) => t.n)).toEqual([]);
});
test("tool names are unique", () => {
  const seen = new Set(), dup = [];
  TOOLS.forEach((t) => { if (seen.has(t.n)) dup.push(t.n); seen.add(t.n); });
  expect(dup).toEqual([]);
});
test("duplicate tool URLs are only the known one (Stitch)", () => {
  const m = {};
  TOOLS.forEach((t) => (m[t.u] = m[t.u] || []).push(t.n));
  const dups = Object.keys(m).filter((u) => m[u].length > 1);
  expect(dups).toEqual(["https://stitch.google.com"]);
});
test("18 business guides (21 with the 3 seller guides), unique slugs, every guide tool exists in data.js", () => {
  expect(GUIDES.length).toBe(18);
  expect(new Set(GUIDES.map((g) => g.s)).size).toBe(18);
  const names = new Set(TOOLS.map((t) => t.n));
  const missing = [];
  GUIDES.forEach((g) => g.sec.forEach((s) => s.tools.forEach((n) => { if (!names.has(n)) missing.push(g.s + ": " + n); })));
  expect(missing).toEqual([]);
});
test("build output: tool, category and guide pages plus sitemap", () => {
  const pub = path.join(ROOT, "public");
  const count = (d) => fs.readdirSync(path.join(pub, d)).filter((f) => f.endsWith(".html")).length;
  expect(count("tools")).toBe(1052);
  expect(count("category")).toBe(26);
  expect(count("guides")).toBe(18);
  const urls = (fs.readFileSync(path.join(pub, "sitemap.xml"), "utf8").match(/<loc>/g) || []).length;
  expect(urls).toBe(1109); // v3.20: 1096 - 10 removed + 23 new
  ["index.html", "guides.html", "categories.html", "all-tools.html", "d2c.html", "search-index.json"].forEach((f) => expect(fs.existsSync(path.join(pub, f)), f).toBe(true));
});

// ---- SEO and link safety (Phase 6) -------------------------------------
const PUB = path.join(ROOT, "public"), SITE = "https://aitoolshub-in.vercel.app";
function htmlFiles(dir, out = []) {
  for (const f of fs.readdirSync(dir)) {
    const p = path.join(dir, f);
    if (fs.statSync(p).isDirectory()) htmlFiles(p, out);
    else if (f.endsWith(".html") && !/^google[0-9a-f]+\.html$/.test(f)) out.push(p);
  }
  return out;
}
test("every sitemap URL maps to a built page, and robots.txt points at the sitemap", () => {
  const sm = fs.readFileSync(path.join(PUB, "sitemap.xml"), "utf8");
  const urls = [...sm.matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => m[1]);
  expect(urls.length).toBe(1109); // v3.20: 1096 - 10 removed + 23 new
  const missing = urls.filter((u) => {
    let p = u.replace(SITE, "") || "/";
    if (p.endsWith("/")) p += "index.html";
    const f = path.join(PUB, p);
    return !(fs.existsSync(f) || fs.existsSync(f + ".html"));
  });
  expect(missing).toEqual([]);
  expect(fs.readFileSync(path.join(PUB, "robots.txt"), "utf8")).toContain("Sitemap: " + SITE + "/sitemap.xml");
});
test("every indexable page has one absolute canonical on the live domain, a title and a description", () => {
  const bad = [];
  for (const f of htmlFiles(PUB)) {
    const s = fs.readFileSync(f, "utf8"), rel = path.relative(PUB, f);
    if (/<meta[^>]+name="robots"[^>]+noindex/i.test(s)) continue;
    const can = [...s.matchAll(/<link[^>]+rel="canonical"[^>]*>/gi)];
    const okCan = can.length === 1 && new RegExp('href="' + SITE.replace(/\./g, "\\.") + "/").test(can[0][0]);
    if (!okCan || !/<title>[^<]{5,}<\/title>/.test(s) || !/<meta[^>]+name="description"[^>]+content="[^"]{20,}/i.test(s)) bad.push(rel);
  }
  expect(bad).toEqual([]);
});
test("every link that opens a new tab carries rel=noopener", () => {
  const bad = [];
  const files = htmlFiles(PUB).concat([path.join(ROOT, "home.js"), path.join(ROOT, "pages.js"), path.join(ROOT, "d2c.html")]);
  for (const f of files) {
    const s = fs.readFileSync(f, "utf8");
    for (const m of s.matchAll(/<a\b[^>]*target=\\?"_blank\\?"[^>]*>/g)) if (!/rel=\\?"[^"\\]*noopener/.test(m[0])) bad.push(path.relative(ROOT, f) + ": " + m[0].slice(0, 90));
  }
  expect(bad).toEqual([]);
});
test("home page stats in the static HTML match data.js", () => {
  const h = fs.readFileSync(path.join(ROOT, "public", "index.html"), "utf8");
  const n = { total: TOOLS.length, cats: new Set(TOOLS.map((t) => t.c)).size, Free: 0, Freemium: 0 };
  TOOLS.forEach((t) => { if (t.p in n) n[t.p]++; });
  for (const m of h.matchAll(/data-count="(\w+)">(\d+)</g)) expect(+m[2], m[1]).toBe(n[m[1]]);
  for (const m of h.matchAll(/data-n="(\w+)">(\d+)</g)) expect(+m[2], m[1]).toBe(n[m[1]]);
  expect(h).toContain(`See all ${GUIDES.length + 3} guides`);
});
test("one link-check date, and no unsupported re-check promises", () => {
  const files = ["index.html", "home.js", "d2c.html", "guide-amazon.html", "guide-shopify.html", "guide-whatsapp.html"];
  for (const f of files) {
    const s = fs.readFileSync(path.join(ROOT, f), "utf8");
    expect(s, f).not.toMatch(/re-check(ed)? (monthly|regularly|weekly|every month)|updated weekly/i);
    for (const m of s.matchAll(/link(?:s)? check(?:ed)?[^<.]{0,40}?(\d{1,2} \w{3} 2026)/gi)) expect(m[1], f).toBe("8 Dec 2026");
  }
});
test("tool pages carry a prefilled report link for that tool", () => {
  // v3.16: reports go by email to the support Gmail, not GitHub issues
  const s = fs.readFileSync(path.join(ROOT, "public", "tools", "chatgpt.html"), "utf8");
  const m = s.match(/href="(mailto:aitoolshub\.support@gmail\.com\?[^"]+)"[^>]*>Report a wrong link or price/);
  expect(m).not.toBeNull();
  const u = new URL(m[1].replace(/&amp;/g, "&"));
  expect(u.searchParams.get("subject")).toBe("Problem report: ChatGPT");
  expect(u.searchParams.get("body")).toContain("Listed link: https://chatgpt.com");
});

// ---- v3.0 additions ---------------------------------------------------------
test("every URL in the v2.1 sitemap is still generated (no route lost)", () => {
  const base = [...fs.readFileSync(path.join(__dirname, "baseline-sitemap-v2.1.xml"), "utf8").matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => m[1]);
  expect(base.length).toBe(639);
  const now = new Set([...fs.readFileSync(path.join(PUB, "sitemap.xml"), "utf8").matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => m[1]));
  // removed tools must 301 in vercel.json instead of 404ing
  const moved = new Set((JSON.parse(fs.readFileSync(path.join(ROOT, "vercel.json"), "utf8")).redirects || []).map((r) => r.source));
  expect(base.filter((u) => !now.has(u) && !moved.has(new URL(u).pathname))).toEqual([]);
  for (const f of ["googlef527e8a61204f8f9.html", "robots.txt", "404.html", "guide-amazon.html", "guide-shopify.html", "guide-whatsapp.html", "privacy.html", "terms.html", "d2c.html", "icons.svg", "ds.css", "finder.js", "manifest.webmanifest"]) expect(fs.existsSync(path.join(PUB, f)), f).toBe(true);
  expect(fs.existsSync(path.join(PUB, "MASTER_PROMPT.txt"))).toBe(false);
});
test("slug rule in home.js is identical to build.js", () => {
  const b = fs.readFileSync(path.join(ROOT, "build.js"), "utf8").match(/const slugify = \(s\) => (String\(s\)[^;]+);/)[1];
  const h = fs.readFileSync(path.join(ROOT, "home.js"), "utf8").match(/function slug\(s\) \{ return (String\(s\)[^;]+); \}/)[1];
  expect(h).toBe(b);
});
test("home page: static bento links, guide map, FAQPage JSON-LD matches the visible FAQ, v4.0 footer and credit", () => {
  const h = fs.readFileSync(path.join(PUB, "index.html"), "utf8");
  expect((h.match(/class="cat" href="\/category\//g) || []).length).toBe(26);
  const gm = JSON.parse(h.match(/id="guide-map">([\s\S]*?)<\/script>/)[1]);
  expect(gm.g.length).toBe(18);
  expect(gm.t.ChatGPT.length).toBeGreaterThan(0);
  const lds = [...h.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)].map((m) => JSON.parse(m[1]));
  const faq = lds.find((x) => x["@type"] === "FAQPage");
  const visible = [...h.matchAll(/<summary>([^<]+)<svg/g)].map((m) => m[1].trim());
  expect(faq.mainEntity.map((q) => q.name)).toEqual(visible);
  expect(lds.find((x) => x["@type"] === "WebSite").potentialAction.target.urlTemplate).toContain("?q={search_term_string}");
  expect(h).toContain("v3.20 · Updated 8 Dec 2026");
  expect(h).toContain('Designed &amp; developed by <span class="credit__name">J. Venkata Sai Kumar</span>');
  expect(h).not.toMatch(/SUBMIT_CONFIG|newsletter/i);
});
test("India flags come only from #india-data: 35 verified tools, no unverified claims", () => {
  const h = fs.readFileSync(path.join(ROOT, "index.html"), "utf8");
  const d = JSON.parse(h.match(/id="india-data">([\s\S]*?)<\/script>/)[1]);
  expect(Object.keys(d).length).toBe(79);
  const verified = TOOLS.filter((t) => d[t.n] && ((d[t.n].l && Object.keys(d[t.n].l).length) || d[t.n].m)).map((t) => t.n);
  expect(verified.sort()).toEqual(["Adobe Express", "Adobe Firefly", "AiSensy", "Bhashini", "Canva", "ChatGPT", "Claude", "Clear", "Descript", "ElevenLabs", "Erase.bg", "Fliki", "Gallabox", "Gemini", "GoKwik", "Grammarly", "HeyGen", "InVideo", "Interakt", "Kapwing", "LimeChat", "Murf AI", "Notion AI", "Pictory", "Razorpay Magic Checkout", "Rytr", "Sarvam AI", "Semrush", "Shiprocket", "Swipe", "TallyPrime", "Wati", "Zapier", "Zoho Books", "myBillBook"]);
  const js = fs.readFileSync(path.join(ROOT, "home.js"), "utf8");
  expect(js).not.toMatch(/widely used by Indian sellers|international card/);
  // tool pages: three explicit India statuses
  const ai = fs.readFileSync(path.join(PUB, "tools", "aisensy.html"), "utf8"), cv = fs.readFileSync(path.join(PUB, "tools", "photoroom.html"), "utf8");
  expect(ai).toContain("Verified for India");
  expect(ai).not.toContain("India availability not verified");
  expect(cv).not.toContain("Verified for India");
  expect(cv).toContain("India availability not verified");
  expect(js).not.toMatch(/India-verified/);
});
test("India statuses: 'Not available in India' only with a confirmed source, never mixed with verified facts", () => {
  const h = fs.readFileSync(path.join(ROOT, "index.html"), "utf8");
  const d = JSON.parse(h.match(/id="india-data">([\s\S]*?)<\/script>/)[1]);
  for (const [n, v] of Object.entries(d)) {
    if (v.x) {
      expect(v.x.src, n + " needs a source URL").toMatch(/^https:\/\//);
      expect((v.l && Object.keys(v.l).length) || v.m, n + " cannot be verified and unavailable").toBeFalsy();
    }
  }
  const unavailable = Object.values(d).filter((v) => v.x).length;
  const pages = fs.readdirSync(path.join(PUB, "tools")).filter((f) => fs.readFileSync(path.join(PUB, "tools", f), "utf8").includes("Not available in India")).length;
  expect(pages).toBe(unavailable);
  expect(h).toContain("India availability not verified");
  expect(h).not.toMatch(/India-verified/);
});
test("no invented data: no ratings, review counts or popularity numbers in source", () => {
  for (const f of ["index.html", "home.js", "finder.js", "build.js", "d2c.html"]) {
    const s = fs.readFileSync(path.join(ROOT, f), "utf8");
    expect(s, f).not.toMatch(/★|aggregateRating|ratingValue|reviewCount|\d+(\.\d+)?k\+? users|most popular/i);
  }
});

// ---- finder.js unit tests (pure, deterministic) ----------------------------
const F = require(path.join(ROOT, "finder.js"));
const INDIA = JSON.parse(fs.readFileSync(path.join(ROOT, "index.html"), "utf8").match(/id="india-data">([\s\S]*?)<\/script>/)[1]);
const IX = F.createIndex(TOOLS.map((t) => Object.assign({}, t, DESC[t.n])), INDIA);
test("finder: exact names rank first, prefixes match while typing, nonsense returns nothing", () => {
  expect(F.search(IX, "chatgpt")[0].tool.n).toBe("ChatGPT");
  expect(F.search(IX, "chatg")[0].tool.n).toBe("ChatGPT");
  expect(F.search(IX, "Remove background")[0].tool.n).toBe("Slazzer");
  expect(F.search(IX, "zzqqxxnotatool")).toEqual([]);
  expect(F.search(IX, "").length).toBe(1052);
});
test("finder: task phrases use synonyms and categories, with reasons", () => {
  const r = F.search(IX, "meeting notes");
  expect(r.slice(0, 3).every((x) => ["Transcription", "Productivity"].includes(x.tool.c))).toBe(true);
  expect(r.slice(0, 5).map((x) => x.tool.n)).toContain("Otter.ai");
  expect(r[0].reasons.length).toBeGreaterThan(0);
});
test("finder: recommend is deterministic, parses ₹ budgets and explains every pick", () => {
  const q = { task: "I need an AI tool for Instagram marketing with a budget under ₹1,000" };
  const a = F.recommend(IX, q), b = F.recommend(IX, q);
  expect(a.results.map((x) => x.tool.n)).toEqual(b.results.map((x) => x.tool.n));
  expect(a.budget).toBe("1000");
  expect(a.results.length).toBe(6);
  a.results.forEach((x) => expect(x.reasons.length).toBeGreaterThan(0));
  expect(a.notes[0]).toMatch(/pricing models only/);
  expect(F.parseQuery("free tools for resume").budget).toBe("0");
  expect(F.parseQuery("under rs 5k").budget).toBe("5000");
});
test("finder: budget ₹0 excludes Paid; required features filter on real data only", () => {
  const r = F.recommend(IX, { task: "video", budget: "0", limit: 50 });
  expect(r.results.some((x) => x.tool.p === "Paid")).toBe(false);
  const v = F.recommend(IX, { task: "", features: ["india_verified"], limit: 50 });
  expect(v.results.map((x) => x.tool.n).sort()).toEqual(["Adobe Express", "Adobe Firefly", "AiSensy", "Canva", "ChatGPT", "Claude", "Clear", "Descript", "ElevenLabs", "Fliki", "Gallabox", "Gemini", "GoKwik", "Grammarly", "HeyGen", "InVideo", "Interakt", "Kapwing", "LimeChat", "Murf AI", "Notion AI", "Pictory", "Razorpay Magic Checkout", "Rytr", "Sarvam AI", "Semrush", "Shiprocket", "Swipe", "TallyPrime", "Wati", "Zapier", "Zoho Books", "myBillBook"]);
});
test("finder: LLM adapter falls back to the deterministic engine", async () => {
  const r = await F.recommendAsync(IX, { task: "logo design" });
  expect(r.results[0].tool.n).toBe(F.recommend(IX, { task: "logo design" }).results[0].tool.n);
  F.setEngine(async () => { throw new Error("offline"); });
  const r2 = await F.recommendAsync(IX, { task: "logo design" });
  expect(r2.results[0].tool.n).toBe(r.results[0].tool.n);
  F.setEngine(null);
});

// ---- v3.1 legal pages ---------------------------------------------------------
const LEGAL = ["privacy.html", "terms.html", "cookies.html", "copyright.html", "disclaimer.html"];
const legalHtml = (f) => fs.readFileSync(path.join(PUB, f), "utf8");
test("legal pages: built into public/, with title, description, canonical, OG, robots, Last updated and the draft note", () => {
  for (const f of LEGAL) {
    expect(fs.existsSync(path.join(ROOT, f)), "repo " + f).toBe(true);
    expect(fs.existsSync(path.join(PUB, f)), "public " + f).toBe(true);
    const h = legalHtml(f);
    expect(h, f).toMatch(/<title>[^<]+ · AI Tools Hub<\/title>/);
    expect(h, f).toMatch(/<meta name="description" content="[^"]{50,}">/);
    expect(h, f).toContain(`<link rel="canonical" href="${SITE}/${f}">`);
    expect(h, f).toContain(`<meta property="og:url" content="${SITE}/${f}">`);
    for (const m of ["og:title", "og:description", "og:image", "twitter:card"]) expect(h, f + " " + m).toContain(m);
    expect(h, f).toContain('<meta name="robots" content="index, follow">');
    expect(h, f).toMatch(/Last updated <time datetime="2026-11-0[24]">[24] Nov 2026<\/time>/);
    expect(h, f).toContain("This page is a plain-language draft and has not yet been reviewed by a lawyer.");
    expect(h, f).toContain('class="topbar"');
  }
});
test("legal pages: long pages have a table of contents whose anchors exist", () => {
  for (const f of ["privacy.html", "terms.html", "copyright.html", "disclaimer.html"]) {
    const h = legalHtml(f);
    const toc = h.match(/<nav class="doc-toc"[\s\S]*?<\/nav>/);
    expect(toc, f).not.toBeNull();
    const ids = [...toc[0].matchAll(/href="#([^"]+)"/g)].map((m) => m[1]);
    expect(ids.length, f).toBeGreaterThanOrEqual(5);
    for (const id of ids) expect(h, f + "#" + id).toContain(`id="${id}"`);
  }
});
test("legal pages: missing details are marked placeholders, nothing invented", () => {
  const all = LEGAL.map(legalHtml).join("\n");
  // v3.16: the owner chose one contact channel, the support Gmail; postal address and grievance officer were removed at the owner's request
  expect(all).toContain("mailto:aitoolshub.support@gmail.com");
  for (const ph of ["[OWNER EMAIL", "[POSTAL ADDRESS", "[GRIEVANCE OFFICER"]) expect(all).not.toContain(ph);
  expect(fs.existsSync(path.join(ROOT, "contact.html"))).toBe(false);
  for (const f of LEGAL) {
    const text = legalHtml(f).replace(/<script[\s\S]*?<\/script>/g, "").replace(/<[^>]+>/g, " ");
    expect((text.match(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi) || []).filter((e) => e !== "aitoolshub.support@gmail.com"), f).toEqual([]); // only the support Gmail
    expect(text, f).not.toMatch(/\b\d{2}[A-Z]{5}\d{4}[A-Z][1-9A-Z]Z[0-9A-Z]\b/); // no GSTIN
    expect(text, f).not.toMatch(/Pvt\.? Ltd|Private Limited|\bLLP\b|\bInc\.|Registered office|CIN\s*:/i);
    expect(text, f).not.toMatch(/fully compliant|certified compliant|100% compliant|legally certified|GDPR compliant/i);
    expect(text, f).not.toMatch(/\+91[\s-]?\d|PIN\s*:?\s*\d{6}|\b\d{6}\b(?![^\[]*\])/);
  }
});
test("privacy policy matches the implementation: storage keys, no cookies, third parties, DPDP dates", () => {
  const h = legalHtml("privacy.html");
  for (const k of ["aith-theme", "aith-saved", "aith-compare", "aith-recent", "aith-sound"]) expect(h).toContain(k);
  for (const n of ["click", "open", "add", "success"]) expect(h).toContain(n + ".mp3");
  for (const s of ["Vercel", "served from this site itself", "www.google.com/s2/favicons", "GitHub", "13 November 2025", "13 May 2027", "13 November 2026", "G.S.R. 846(E)", "G.S.R. 843(E)", "pib.gov.in/PressReleasePage.aspx?PRID=2190014"]) expect(h, s).toContain(s);
  // the implementation really has no cookies or analytics
  for (const f of fs.readdirSync(ROOT).filter((x) => /\.(js|html)$/.test(x) && !["data.js"].includes(x))) {
    const src = fs.readFileSync(path.join(ROOT, f), "utf8");
    expect(src, f).not.toMatch(/document\.cookie|googletagmanager|gtag\(|_vercel\/insights|@vercel\/analytics|speed-insights/);
  }
  // every key the code writes is documented
  const code = ["home.js", "pages.js", "sfx.js", "d2c.html", "index.html", "build.js"].map((f) => fs.readFileSync(path.join(ROOT, f), "utf8")).join("\n");
  const keys = new Set([...code.matchAll(/["'](aith-[a-z-]+)["']/g)].map((m) => m[1]));
  for (const k of keys) expect(h, k).toContain(k);
});
test("footers link to all six legal pages: home, a tool page, a category page, d2c, seller guides, 404 and each legal page", () => {
  const pages = ["index.html", "tools/chatgpt.html", "category/marketing.html", "guides/kirana-shops.html", "guides.html", "all-tools.html", "d2c.html", "guide-amazon.html", "guide-shopify.html", "guide-whatsapp.html", "404.html"].concat(LEGAL);
  for (const p of pages) {
    const h = fs.readFileSync(path.join(PUB, p), "utf8");
    const foot = h.slice(h.lastIndexOf("<footer"));
    for (const f of LEGAL) expect(foot, p + " -> " + f).toContain(`href="/${f}"`);
  }
});
test("sitemap lists every legal page once", () => {
  const locs = [...fs.readFileSync(path.join(PUB, "sitemap.xml"), "utf8").matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => m[1]);
  for (const f of LEGAL) expect(locs.filter((u) => u === `${SITE}/${f}`).length, f).toBe(1);
  expect(new Set(locs).size).toBe(locs.length);
});
test("vercel.json stays valid and keeps the build settings", () => {
  const v = JSON.parse(fs.readFileSync(path.join(ROOT, "vercel.json"), "utf8"));
  expect(v.buildCommand).toBe("node build.js");
  expect(v.outputDirectory).toBe("public");
  expect(v.cleanUrls).toBe(true);
  const hs = v.headers[0].headers.map((x) => x.key);
  expect(hs).toEqual(expect.arrayContaining(["X-Content-Type-Options", "Referrer-Policy"]));
});

// ---- v3.2 sound effects ----------------------------------------------------------
const SFX = ["click", "open", "add", "success", "tap", "select", "switch", "toggle", "menu-open", "menu-close", "expand", "collapse"]; // v3.14: 12
test("sound files: exactly 12 flat in the root, each under 20 KB, copied to public/ by the build", () => {
  expect(fs.readdirSync(ROOT).filter((f) => f.endsWith(".mp3")).sort()).toEqual(SFX.map((n) => n + ".mp3").sort());
  expect(fs.existsSync(path.join(ROOT, "assets"))).toBe(false);
  for (const n of SFX) {
    const src = fs.readFileSync(path.join(ROOT, n + ".mp3")), out = path.join(PUB, n + ".mp3");
    expect(src.length, n).toBeGreaterThan(400);
    expect(src.length, n).toBeLessThan(20 * 1024);
    expect(fs.existsSync(out), "public " + n).toBe(true);
    expect(fs.readFileSync(out).equals(src), n).toBe(true);
  }
  expect(fs.existsSync(path.join(PUB, "sfx.js"))).toBe(true);
});
test("sound toggle and sfx.js are on the home page, generated pages and static pages with the header; clear-data covers aith-sound", () => {
  for (const p of ["index.html", "tools/chatgpt.html", "category/marketing.html", "guides/kirana-shops.html", "guides.html", "all-tools.html", "guide-amazon.html", "404.html"].concat(LEGAL)) {
    const h = fs.readFileSync(path.join(PUB, p), "utf8");
    expect(h.match(/data-sound-toggle aria-pressed="false" aria-label="Sound effects"/g), p).toHaveLength(1);
    expect(h, p).toMatch(/src="\/?sfx\.js"/);
    expect(h, p).toContain("#i-volume-x");
  }
  const icons = fs.readFileSync(path.join(ROOT, "icons.svg"), "utf8");
  for (const i of ["i-volume-2", "i-volume-x"]) expect(icons).toContain(`id="${i}"`);
  expect(fs.readFileSync(path.join(ROOT, "pages.js"), "utf8")).toMatch(/"aith-theme", "aith-sound"\]/);
  const sfx = fs.readFileSync(path.join(ROOT, "sfx.js"), "utf8");
  expect(sfx).toContain('"aith-sound"');
  expect(sfx).not.toMatch(/https?:\/\//); // local files only
});

test("v3.5 motion: reduced-motion rule intact, JS-triggered motion is gated, no continuous animation added", () => {
  const ds = fs.readFileSync(path.join(ROOT, "ds.css"), "utf8"), home = fs.readFileSync(path.join(ROOT, "home.css"), "utf8");
  expect(ds).toMatch(/@media \(prefers-reduced-motion: reduce\) \{\s*\*, \*::before, \*::after \{ animation-duration: \.01ms !important/);
  expect(ds).toMatch(/@media \(prefers-reduced-motion: no-preference\) \{\s*\.js-words \.tw \{/);
  const hj = fs.readFileSync(path.join(ROOT, "home.js"), "utf8"), pj = fs.readFileSync(path.join(ROOT, "pages.js"), "utf8");
  expect(hj).toContain('function replay(el, cls) { if (!el || reduce) return;');
  expect(hj).toContain('if (reduce) return apply();');
  expect(hj).toMatch(/v3\.10: hero headline[^\n]*\n\s*\(function \(\) \{\s*if \(reduce\) return;/);
  expect(hj).toContain('doc.startViewTransition(apply)');
  expect(pj).toMatch(/reduce\)"\)\.matches\) apply\(\);\s*else if \(d\.startViewTransition\)/);
});

test("v3.10: Apple system font first, Geist fallback, no Bricolage left", () => {
  const ds = fs.readFileSync(path.join(ROOT, "ds.css"), "utf8");
  expect(ds).toContain('--font: -apple-system, BlinkMacSystemFont, "SF Pro Text", "Geist"');
  expect(ds).toContain('--display: -apple-system, BlinkMacSystemFont, "SF Pro Display", "Geist"');
  for (const f of fs.readdirSync(ROOT).filter((x) => /\.(html|css|js)$/.test(x) && x !== "tests")) expect(fs.readFileSync(path.join(ROOT, f), "utf8"), f).not.toMatch(/bricolage/i);
});
