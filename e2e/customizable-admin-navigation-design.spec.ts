import fs from "node:fs";
import path from "node:path";
import { expect, test } from "@playwright/test";

const REPO = process.cwd();
const A = "src/app/components/admin/";
const L = "src/lib/admin/";
const S = "src/lib/server/";
const ROUTE = "src/app/api/admin/bottom-bar/route.ts";
const BAR_RULES = L + "bottomBar.ts";
const SECTIONS = L + "sections.ts";

const exists = (f: string): boolean => fs.existsSync(path.join(REPO, f));
const read = (f: string): string => fs.readFileSync(path.join(REPO, f), "utf8");
const walk = (dir: string): string[] => {
  const abs = path.join(REPO, dir);
  if (!fs.existsSync(abs)) return [];
  const out: string[] = [];
  for (const e of fs.readdirSync(abs, { withFileTypes: true })) {
    const rel = dir + "/" + e.name;
    if (e.isDirectory()) out.push(...walk(rel));
    else out.push(rel);
  }
  return out;
};
const SRC = walk("src");
const SRC_CODE = SRC.filter((f) => /\.(ts|tsx|css|js|jsx)$/.test(f));

const usersOf = (needle: RegExp, files: string[] = SRC_CODE): string[] => files.filter((f) => needle.test(read(f))).sort();
const only = (found: string[], allowed: string[], label: string): void => {
  expect(
    found.filter((f) => !allowed.includes(f)),
    label,
  ).toEqual([]);
};
const importsOf = (f: string): string[] => [...read(f).matchAll(/(?:from\s+|import\s+)["']([^"']+)["']/g)].map((m) => m[1]);

test("DESIGN-B1: only the bottom-bar route imports the bottom bar store", () => {
  only(usersOf(/@\/lib\/server\/bottomBarStore["']|\.\/bottomBarStore["']/), [ROUTE], "bottomBarStore importers");
});

test("DESIGN-B2: the table name admin_bottom_bar appears only in the bar's SQL and store files", () => {
  only(usersOf(/admin_bottom_bar/), [S + "bottomBarSql.ts", S + "bottomBarStore.ts"], "table name users");
});

test("DESIGN-B3: the route text /api/admin/bottom-bar/ appears only in the bar's browser store", () => {
  only(usersOf(/\/api\/admin\/bottom-bar\//), [L + "bottomBarClient.ts"], "route text users");
});

test("DESIGN-B4: bottomBarClient is imported only by useBottomBar, and useBottomBar only by AdminPanel", () => {
  only(usersOf(/(?:@\/lib\/admin\/|\.\/)bottomBarClient["']/), [A + "useBottomBar.ts"], "bottomBarClient importers");
  only(usersOf(/(?:\.\/|@\/app\/components\/admin\/)useBottomBar["']/), [A + "AdminPanel.tsx"], "useBottomBar importers");
});

test("DESIGN-B5: nothing outside the admin areas imports a bottom bar module", () => {
  const allowedDirs = [
    "src/app/bright-warm-greenhouse/",
    "src/app/components/admin/",
    "src/app/api/admin/",
    "src/lib/admin/",
    "src/lib/server/",
  ];
  const outside = SRC_CODE.filter((f) => !allowedDirs.some((d) => f.startsWith(d)));
  const bad = outside.filter((f) => importsOf(f).some((i) => /bottombar/i.test(i)));
  expect(bad).toEqual([]);
});

test("DESIGN-B6: the bottom-bar route checks the owner first in every handler and reads no environment", () => {
  if (!exists(ROUTE)) return;
  const t = read(ROUTE);
  const handlers = [...t.matchAll(/export\s+(?:async\s+)?function\s+(?:GET|PUT)\b[^{]*\{\s*([^\n]*)/g)];
  for (const h of handlers) expect(h[1]).toContain("const refused = await refusal();");
  expect(t).not.toContain("process.env");
});

test("DESIGN-B7: the bar rules and the section registry import nothing but the allowed module", () => {
  if (exists(SECTIONS)) expect(importsOf(SECTIONS)).toEqual([]);
  if (exists(BAR_RULES)) expect(importsOf(BAR_RULES).filter((i) => i !== "./sections")).toEqual([]);
});

test("DESIGN-B8: the group headings Site content and Personal are written only in the section registry", () => {
  only(usersOf(/Site content|"Personal"/), [SECTIONS], "group heading users");
});

test("DESIGN-B9: the bar's two limit sentences are written only in the bar rules", () => {
  only(
    usersOf(/Choose at least 1 section for the bar|The bar holds at most 4 sections/),
    [BAR_RULES],
    "bar sentence users",
  );
});

test("DESIGN-B10: the word onBar appears only in the registry, the bar rules and PanelNav", () => {
  only(usersOf(/\bonBar\b/), [SECTIONS, BAR_RULES, A + "PanelNav.tsx"], "onBar users");
});
