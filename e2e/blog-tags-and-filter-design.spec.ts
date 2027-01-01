import fs from "node:fs";
import path from "node:path";
import { expect, test } from "@playwright/test";

const REPO = process.cwd();
const BLOG_PAGES = "src/app/blog";
const BLOG_COMPONENTS = "src/app/components/blog";
const TYPES = "src/lib/blog/types.ts";
const PAGE = "src/app/blog/page.tsx";
const INDEX = BLOG_COMPONENTS + "/BlogIndex.tsx";
const FILTER = BLOG_COMPONENTS + "/BlogTagFilter.tsx";
const VIEW = BLOG_COMPONENTS + "/BlogTagView.tsx";
const LINKS = BLOG_COMPONENTS + "/PostTagLinks.tsx";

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
const SRC = walk("src").filter((f) => /\.(ts|tsx|css|js|jsx)$/.test(f));
const BLOG_FILES = [...walk(BLOG_PAGES), ...walk(BLOG_COMPONENTS)].filter((f) => /\.(ts|tsx)$/.test(f));
const usersOf = (needle: string): string[] => SRC.filter((f) => read(f).includes(needle)).sort();

test("DESIGN-B1: the kept blog page and BlogIndex never read the request and the page stays revalidate = false", () => {
  for (const f of [PAGE, INDEX]) {
    if (!exists(f)) continue;
    const text = read(f);
    for (const bad of ["useSearchParams", "searchParams", "cookies(", "headers(", "@/lib/auth"]) {
      expect(text.includes(bad), `${f} contains ${bad}`).toBe(false);
    }
  }
  expect(read(PAGE)).toContain("export const revalidate = false");
});

test("DESIGN-B2: useSearchParams and the use client directive appear only in BlogTagFilter.tsx under the blog folders", () => {
  expect(BLOG_FILES.filter((f) => f !== FILTER && read(f).includes("useSearchParams"))).toEqual([]);
  const clients = BLOG_FILES.filter((f) => /^\s*(\/\/[^\n]*\n\s*|\/\*[\s\S]*?\*\/\s*)*["']use client["']/.test(read(f)));
  expect(clients.filter((f) => f !== FILTER)).toEqual([]);
});

test("DESIGN-B3: the tag components import from @/lib/ only @/lib/blog/types and types.ts has no import", () => {
  for (const f of [FILTER, VIEW, LINKS]) {
    if (!exists(f)) continue;
    const libs = [...read(f).matchAll(/from\s+["'](@\/lib\/[^"']*)["']/g)].map((m) => m[1]);
    expect(libs.filter((l) => l !== "@/lib/blog/types"), f).toEqual([]);
  }
  expect(/^\s*import\s/m.test(read(TYPES))).toBe(false);
  expect(/\bfrom\s+["']/.test(read(TYPES))).toBe(false);
});

test("DESIGN-B4: no blog file lowercases or uppercases text; tag keys come from blogTagKey", () => {
  const bad = BLOG_FILES.filter((f) => /\.(toLowerCase|toUpperCase)\(/.test(read(f)));
  expect(bad).toEqual([]);
});

test("DESIGN-B5: the text /blog/?tag= appears under src only in src/lib/blog/types.ts", () => {
  expect(usersOf("/blog/?tag=").filter((f) => f !== TYPES)).toEqual([]);
});

test("DESIGN-B6: the publish-tag message appears under src only in src/lib/admin/blogposts.ts", () => {
  expect(
    usersOf("At least one tag is needed to publish a post.").filter((f) => f !== "src/lib/admin/blogposts.ts"),
  ).toEqual([]);
});

test("DESIGN-B7: the feeds name none of the public tag helpers", () => {
  for (const f of ["src/app/rss.xml/route.ts", "src/app/sitemap.ts", "src/lib/blog/rss.ts"]) {
    if (!exists(f)) continue;
    const text = read(f);
    for (const name of ["blogTagKey", "tagChoices", "postHasTag", "resolveTagParam", "tagFilterHref"]) {
      expect(text.includes(name), `${f} names ${name}`).toBe(false);
    }
  }
});
