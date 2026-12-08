// Owner 2026-12-02 ("old gullylabs logo why? make nav smaller also on footer"): the footer's Powered by Gully Labs badge is
// the Gully Labs kit file in BOTH theme slots (kit badges/powered-by-dark.svg and powered-by-light.svg, byte-identical), never
// the retired flask badge (powered-by-gully-labs-*-2x.png), and the bar is the compact gc-nav 1.0.7 one (56 px desktop, 52 px
// phones). This guard pins the served files to the kit's own hashes, fails on any retired file or name in what the bridge
// serves or references, and checks the rendered header and footer.
import { createHash } from 'node:crypto';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import { createElement, Fragment } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';

import { auditNav, LABS_BADGE_SHA256, RETIRED_LABS_BADGE_SHA256, VERSION, X_MARK_SHA256 } from '../src/vendor/gc-nav/gc-nav.js';

const app = resolve(__dirname, '..');
const SLOW = 120_000;
const sha = (f: string) => createHash('sha256').update(readFileSync(f)).digest('hex');
const walk = (dir: string): string[] => readdirSync(dir).flatMap((n) => {
  const f = join(dir, n);
  return statSync(f).isDirectory() ? walk(f) : [f];
});
const OLD_NAME = /powered-by-gully-labs-/;

describe('Powered by Gully Labs = the Gully Labs kit badges (gc-nav 1.0.7)', () => {
  it('the kit hashes are the ones the owner approved', () => {
    expect(LABS_BADGE_SHA256).toEqual({
      dark: '25b50f55dea2a2fc1573af73b12daf84c490af07c2f7c4e7bf51d9abe21dd862',
      light: '64d7854d8dd030cca39397c7d4e04f0d938465df7d6e57905c42e4f329aa0202',
    });
    expect(RETIRED_LABS_BADGE_SHA256).toHaveLength(2);
  });

  it('the served badge files are the kit files, byte for byte, in both theme slots', async () => {
    const { LABS_BADGE, LABS_BADGE_LIGHT } = await import('../src/ui/common/shell');
    expect(LABS_BADGE).toBe('/brand/gully-labs-badge/powered-by-dark.svg');
    expect(LABS_BADGE_LIGHT).toBe('/brand/gully-labs-badge/powered-by-light.svg');
    expect(sha(join(app, 'public', LABS_BADGE))).toBe(LABS_BADGE_SHA256.dark);
    expect(sha(join(app, 'public', LABS_BADGE_LIGHT))).toBe(LABS_BADGE_SHA256.light);
  }, SLOW);

  it('no retired badge is served: not by hash, not by name', () => {
    const served = [...walk(join(app, 'public')), ...walk(join(app, 'picker')).filter((f) => !/node_modules/.test(f))];
    const bad = served.filter((f) => OLD_NAME.test(f) || RETIRED_LABS_BADGE_SHA256.includes(sha(f))).map((f) => relative(app, f));
    expect(bad).toEqual([]);
  });

  it('nothing in the app references the retired file name', () => {
    const roots = ['src', 'scripts', 'load', 'deploy', 'picker'].map((d) => join(app, d));
    const text = [...roots.flatMap(walk), join(app, 'index.html'), join(app, 'vite.config.ts')]
      .filter((f) => /\.(tsx?|mjs|js|css|html|json|sh|md)$/.test(f) && !/node_modules/.test(f));
    expect(text.filter((f) => OLD_NAME.test(readFileSync(f, 'utf8'))).map((f) => relative(app, f))).toEqual([]);
  });

  it('the rendered footer shows the kit badges at 93x32 and the header is the compact 1.0.12 bar', async () => {
    const { Header, Footer } = await import('../src/ui/common/shell');
    const html = renderToStaticMarkup(createElement(Fragment, null, createElement(Header), createElement(Footer)));
    expect(VERSION).toBe('1.0.12');
    expect(html).toContain('data-gcn-version="1.0.12"');
    expect(auditNav(html)).toEqual([]);
    const labs = [...html.matchAll(/<img\b[^>]*>/g)].map((m) => m[0]).filter((t) => /gully-labs-badge/.test(t));
    expect(labs).toHaveLength(2);
    expect(labs.find((t) => /gcn-on-dark/.test(t))).toMatch(/src="\/brand\/gully-labs-badge\/powered-by-dark\.svg"/);
    expect(labs.find((t) => /gcn-on-light/.test(t))).toMatch(/src="\/brand\/gully-labs-badge\/powered-by-light\.svg"/);
    for (const t of labs) expect(t).toMatch(/width="93"[^>]*height="32"|height="32"[^>]*width="93"/);
    expect(html).not.toMatch(OLD_NAME);
    // header mark 24 px
    const header = html.match(/<header[^>]*data-gc-nav="header"[\s\S]*?<\/header>/)![0];
    expect(header).toMatch(/<img\b[^>]*width="24"[^>]*height="24"/);
    // the kit sets the bar height itself: 56 px on desktop, 52 px on phones
    const css = readFileSync(join(app, 'src/vendor/gc-nav/gc-nav.css'), 'utf8');
    expect(css).toMatch(/\.gcn-top\s*\{\s*--gcn-h:\s*56px/);
    expect(css).toMatch(/--gcn-h:\s*52px/);
  }, SLOW);

  // gc-nav 1.0.12 (owner 2026-12-08): Gully Chain's X is @Gully_Chain, drawn with X's official mark (signin-icons kit files)
  it('X (@Gully_Chain) in the Community menu and footer, with the kit X mark files served byte-identical', async () => {
    const { Header, Footer } = await import('../src/ui/common/shell');
    const html = renderToStaticMarkup(createElement(Fragment, null, createElement(Header), createElement(Footer)));
    expect(html).toContain('href="https://x.com/Gully_Chain"');
    expect(html).not.toContain('x.com/Gully_Labs');
    expect(html).toContain('src="/brand/social/x-white.png"');
    expect(html).toContain('src="/brand/social/x-black.png"');
    expect(sha(join(app, 'public/brand/social/x-white.png'))).toBe(X_MARK_SHA256.dark);
    expect(sha(join(app, 'public/brand/social/x-black.png'))).toBe(X_MARK_SHA256.light);
    expect(readFileSync(join(app, 'index.html'), 'utf8')).toContain('<meta name="twitter:site" content="@Gully_Chain" />');
  }, SLOW);
});
