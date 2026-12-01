import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { describe, it } from "node:test";
import { FOOTER_LINKS, isExternal, isMenu, menuIsActive, NAV, pathMatches, type NavLink, type NavMenu } from "./nav.ts";

const app = (p: string) => new URL(`../app${p}`, import.meta.url);
const pub = (p: string) => new URL(`../../public${p}`, import.meta.url);

/** True when a page, route handler or public file serves this path (dynamic segments are not used in the menu). */
function served(path: string): boolean {
  if (existsSync(pub(path))) return true;
  const dir = path === "/" ? "" : path;
  return ["page.tsx", "route.ts"].some((f) => existsSync(app(`${dir}/${f}`))) || existsSync(app(path));
}

const links = (): NavLink[] => [...NAV.flatMap((i) => (isMenu(i) ? i.columns.flatMap((c) => c.links) : [{ href: i.href, label: i.label }])), ...FOOTER_LINKS];

describe("site navigation", () => {
  it("every internal link leads to a page or file that exists, and every anchor to an id on that page", () => {
    for (const l of links().filter((l) => !isExternal(l.href))) {
      const [path, hash] = l.href.split("#");
      assert.ok(served(path), `${l.label}: nothing serves ${path}`);
      if (hash) {
        const page = readFileSync(app(`${path}/page.tsx`), "utf8");
        assert.ok(page.includes(`id="${hash}"`) || page.includes(`id: "${hash}"`), `${l.label}: no #${hash} on ${path}`);
      }
    }
  });

  it("no link appears twice in the header menu", () => {
    const hrefs = NAV.flatMap((i) => (isMenu(i) ? i.columns.flatMap((c) => c.links.map((l) => l.href)) : [i.href]));
    assert.equal(new Set(hrefs).size, hrefs.length);
  });

  it("marks the menu that holds the page being shown", () => {
    const market = NAV.find((i) => i.key === "market") as NavMenu;
    const developers = NAV.find((i) => i.key === "developers") as NavMenu;
    assert.equal(menuIsActive(market, "/arena"), true);
    assert.equal(menuIsActive(market, "/listing/abc"), false);
    assert.equal(menuIsActive(developers, "/developers"), true);
    assert.equal(menuIsActive(developers, "/sdk"), true);
    assert.equal(menuIsActive(developers, "/arena"), false);
    assert.equal(pathMatches("/docs", "/docs/buy"), true);
    assert.equal(pathMatches("/list", "/listing/x"), false);
  });
});
