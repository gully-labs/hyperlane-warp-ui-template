// Real-browser check of the shared Gully Chain header and footer (gc-nav) on the bridge (Playwright).
//   BASE=https://testnet-bridge.gullychain.xyz/ node tests/nav-check.mjs <outdir> [label]
//   DIR=<staged build> node tests/nav-check.mjs <outdir> [label]   (serves the folder itself)
// At 390 / 768 / 1024 / 1280 / 1440 / 1920 in Dark and Light (?theme=) it asserts:
//   version   the header and the footer carry data-gcn-version = the vendored kit version
//   bar       the header is 56 px tall (52 px at 767 px and under) and sticks to the top after a scroll
//   scroll    no sideways scroll (scrollWidth and a real scroll attempt)
//   badge     the visible Powered by Gully Labs image is the kit file of that theme (bytes fetched, sha256 = the kit hash),
//             loaded, drawn at 93x32; no request for a retired badge (powered-by-gully-labs-*)
//   images    no broken image in the header or the footer
//   menu      where the menu button shows: it opens the menu right under the bar
//   console   no page error
// Screenshots: <outdir>/nav-<label>-<theme>-<width>.png (+ -footer). Last line: NAV CHECK: ALL OK | NAV CHECK: <n> failing.
import { createHash } from 'node:crypto';
import { createServer } from 'node:http';
import { mkdirSync, readFileSync, existsSync, statSync } from 'node:fs';
import { extname, join } from 'node:path';
import { chromium } from 'playwright';

const { VERSION, LABS_BADGE_SHA256, RETIRED_LABS_BADGE_SHA256 } = await import(new URL('../src/vendor/gc-nav/gc-nav.js', import.meta.url).href);
const OUT = process.argv[2] || 'shots';
const LABEL = process.argv[3] || 'after';
const WIDTHS = (process.env.WIDTHS || '390,768,1024,1280,1440,1920').split(',').map(Number);
const THEMES = (process.env.THEMES || 'dark,light').split(',');
mkdirSync(OUT, { recursive: true });
let BASE = process.env.BASE;
let server;
if (!BASE) {
  const dir = process.env.DIR;
  const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.webp': 'image/webp', '.woff2': 'font/woff2' };
  server = createServer((req, res) => {
    let p = join(dir, decodeURIComponent(new URL(req.url, 'http://x').pathname));
    if (!existsSync(p) || statSync(p).isDirectory()) p = join(dir, 'index.html');
    res.writeHead(200, { 'content-type': types[extname(p)] || 'application/octet-stream' });
    res.end(readFileSync(p));
  }).listen(0);
  BASE = `http://127.0.0.1:${server.address().port}/`;
}

const fails = [];
const fail = (where, what) => { fails.push(`${where}: ${what}`); console.log(`FAIL ${where}: ${what}`); };
const browser = await chromium.launch();
for (const theme of THEMES) {
  for (const width of WIDTHS) {
    const where = `${theme} ${width}`;
    // a fresh context each time: no service worker and no saved theme from the page before
    const ctx = await browser.newContext({ viewport: { width, height: 900 }, serviceWorkers: 'block' });
    const page = await ctx.newPage();
    const errors = [];
    const retired = [];
    page.on('pageerror', (e) => errors.push(String(e.message || e)));
    page.on('request', (r) => { if (/powered-by-gully-labs-/.test(r.url())) retired.push(r.url()); });
    await page.goto(`${BASE}?theme=${theme}`, { waitUntil: 'load' });
    await page.waitForSelector('header[data-gc-nav="header"]');
    await page.waitForTimeout(1500);
    const m = await page.evaluate(async () => {
      const top = document.querySelector('header[data-gc-nav="header"]');
      const foot = document.querySelector('footer[data-gc-nav="footer"]');
      window.scrollTo(9999, 0);
      const sx = window.scrollX;
      window.scrollTo(0, 400);
      await new Promise((r) => setTimeout(r, 200));
      const stuck = top.getBoundingClientRect().top;
      window.scrollTo(0, 0);
      const vis = (el) => { const cs = getComputedStyle(el); const r = el.getBoundingClientRect(); return cs.display !== 'none' && cs.visibility !== 'hidden' && r.width > 0 && r.height > 0; };
      const imgs = [...top.querySelectorAll('img'), ...foot.querySelectorAll('img')].filter(vis);
      const labs = [...foot.querySelectorAll('a.gcn-badge img')].filter((i) => /gully-labs/.test(i.getAttribute('src') || '') && vis(i));
      return {
        theme: document.documentElement.getAttribute('data-theme'),
        vTop: top.getAttribute('data-gcn-version'), vFoot: foot.getAttribute('data-gcn-version'),
        h: top.getBoundingClientRect().height, stuck, sx,
        sw: document.documentElement.scrollWidth, iw: window.innerWidth,
        broken: imgs.filter((i) => !i.complete || i.naturalWidth === 0).map((i) => i.getAttribute('src')),
        labs: labs.map((i) => ({ src: i.currentSrc, w: i.getBoundingClientRect().width, h: i.getBoundingClientRect().height, nw: i.naturalWidth })),
      };
    });
    if (m.theme !== theme) fail(where, `data-theme is ${m.theme}`);
    if (m.vTop !== VERSION || m.vFoot !== VERSION) fail(where, `kit version header ${m.vTop} footer ${m.vFoot}, expected ${VERSION}`);
    const want = width <= 767 ? 52 : 56;
    if (Math.abs(m.h - want) > 0.5) fail(where, `header is ${m.h} px tall, expected ${want}`);
    if (Math.abs(m.stuck) > 0.5) fail(where, `header sits at ${m.stuck} px after a scroll, expected 0`);
    if (m.sw > m.iw || m.sx !== 0) fail(where, `sideways scroll: page ${m.sw} px in a ${m.iw} px window (scrollX ${m.sx})`);
    if (m.broken.length) fail(where, `broken images: ${m.broken.join(', ')}`);
    if (retired.length) fail(where, `retired badge requested: ${retired.join(', ')}`);
    if (m.labs.length !== 1) fail(where, `${m.labs.length} visible Powered by Gully Labs images, expected 1`);
    for (const b of m.labs) {
      const file = theme === 'light' ? 'powered-by-light.svg' : 'powered-by-dark.svg';
      if (!b.src.endsWith(`/brand/gully-labs-badge/${file}`)) fail(where, `Gully Labs badge is ${b.src}, expected ${file}`);
      if (!b.nw) fail(where, 'Gully Labs badge did not load');
      if (Math.abs(b.w - 93) > 0.5 || Math.abs(b.h - 32) > 0.5) fail(where, `Gully Labs badge drawn ${b.w}x${b.h}, expected 93x32`);
      const res = await ctx.request.get(b.src);
      const sum = createHash('sha256').update(await res.body()).digest('hex');
      if (sum !== LABS_BADGE_SHA256[theme === 'light' ? 'light' : 'dark']) fail(where, `Gully Labs badge bytes ${sum} are not the kit file`);
      if (RETIRED_LABS_BADGE_SHA256.includes(sum)) fail(where, 'the retired Gully Labs badge is served');
    }
    await page.screenshot({ path: join(OUT, `nav-${LABEL}-${theme}-${width}.png`) });
    await page.locator('footer[data-gc-nav="footer"]').scrollIntoViewIfNeeded();
    await page.screenshot({ path: join(OUT, `nav-${LABEL}-${theme}-${width}-footer.png`) });
    await page.evaluate(() => window.scrollTo(0, 0));
    // gc-nav 1.0.10: a header action keeps its label or leaves the bar (never a lone unlabelled icon); 1.0.8 compact: on
    // phones the bar keeps the mark, ONE action of the surface (the wallet button) and the menu
    const bar = await page.evaluate(() => {
      const top = document.querySelector('header[data-gc-nav="header"]');
      const vis = (e) => { const r = e.getBoundingClientRect(); const cs = getComputedStyle(e); return r.width > 0 && r.height > 0 && cs.display !== 'none' && cs.visibility !== 'hidden'; };
      const acts = [...top.querySelectorAll('.gcn-r > .gcn-btn')].filter(vis);
      const slot = top.querySelector('.gcn-slot');
      const slotActs = slot ? [...slot.querySelectorAll('button, a')].filter(vis) : [];
      return {
        compact: top.hasAttribute('data-gcn-compact'),
        lone: acts.filter((x) => { const l = x.querySelector('.gcn-btn-l'); return !l || !vis(l); }).map((x) => x.className),
        acts: acts.length, slotActs: slotActs.length,
        barTheme: [...top.querySelectorAll('.gcn-r > .gcn-theme')].filter(vis).length,
        net: [...top.querySelectorAll('.gcn-r > .gcn-net')].filter(vis).length,
      };
    });
    if (!bar.compact) fail(where, 'the header is not the compact one (data-gcn-compact missing)');
    if (bar.lone.length) fail(where, `a header action shows as a lone icon with no label: ${bar.lone.join(', ')}`);
    if (width <= 767) {
      if (bar.acts || bar.barTheme || bar.net) fail(where, `phone bar still shows ${bar.acts} action(s), ${bar.barTheme} theme button(s), ${bar.net} network pill(s)`);
      if (bar.slotActs > 1) fail(where, `phone bar shows ${bar.slotActs} actions of the surface, one is the rule`);
    }
    const btn = page.locator('header[data-gc-nav="header"] [data-gcn-menu]');
    if (await btn.isVisible()) {
      await btn.click();
      await page.waitForTimeout(300);
      const o = await page.evaluate(() => {
        const top = document.querySelector('header[data-gc-nav="header"]');
        const nav = top.querySelector('.gcn-nav');
        return { open: top.classList.contains('gcn-open'), bar: top.getBoundingClientRect().top + parseFloat(getComputedStyle(top).getPropertyValue('--gcn-h')), navTop: nav.getBoundingClientRect().top, navH: nav.getBoundingClientRect().height, sw: document.documentElement.scrollWidth, iw: window.innerWidth };
      });
      if (!o.open || o.navH < 44) fail(where, 'the menu did not open');
      if (width <= 767) {
        const row = page.locator('header[data-gc-nav="header"] .gcn-mtheme');
        if (!(await row.isVisible())) fail(where, 'the theme row is not in the phone menu');
        else if (!/^Theme: (Dark|Light|System)$/.test((await row.innerText()).trim())) fail(where, `theme row reads "${(await row.innerText()).trim()}"`);
      }
      else if (Math.abs(o.navTop - o.bar) > 1.5) fail(where, `the menu opens at ${o.navTop} px, the bar ends at ${o.bar} px`);
      if (o.sw > o.iw) fail(where, `sideways scroll with the menu open: ${o.sw} px in ${o.iw} px`);
      await page.screenshot({ path: join(OUT, `nav-${LABEL}-${theme}-${width}-menu.png`) });
    }
    if (errors.length) fail(where, `page errors: ${errors.join(' | ')}`);
    console.log(`ok   ${where}: header ${m.h} px, kit ${m.vTop}, badge ${m.labs[0]?.src.split('/').pop()} ${m.labs[0]?.w}x${m.labs[0]?.h}, page ${m.sw}/${m.iw}`);
    await ctx.close();
  }
}
await browser.close();
server?.close();
console.log(fails.length ? `NAV CHECK: ${fails.length} failing` : 'NAV CHECK: ALL OK');
process.exit(fails.length ? 1 : 0);
