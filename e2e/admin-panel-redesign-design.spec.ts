import fs from "node:fs";
import path from "node:path";
import { expect, test } from "@playwright/test";

const REPO = process.cwd();
const A = "src/app/components/admin/";
const L = "src/lib/admin/";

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
const importsOf = (f: string): string[] =>
  [...read(f).matchAll(/(?:from\s+|import\s+|import\(\s*)["']([^"']+)["']/g)].map((m) => m[1]);
const resolveImport = (from: string, spec: string): string => {
  if (spec.startsWith("@/")) return "src/" + spec.slice(2);
  if (spec.startsWith(".")) return path.posix.normalize(path.posix.join(path.posix.dirname(from), spec));
  return spec;
};

test("DESIGN-B1: TaskModal is imported only by BoardColumn", () => {
  only(usersOf(/["'](?:\.\/|@\/app\/components\/admin\/)TaskModal["']/), [A + "BoardColumn.tsx"], "TaskModal importers");
});

test("DESIGN-B2: FormWindow, once it exists, imports Modal and LeaveGuard and not TaskModal", () => {
  if (!exists(A + "FormWindow.tsx")) return;
  const i = importsOf(A + "FormWindow.tsx");
  expect(i).toContain("./Modal");
  expect(i).toContain("./LeaveGuard");
  expect(i).not.toContain("./TaskModal");
});

test("DESIGN-B3: no dialog or modal package is imported or listed in package.json", () => {
  const pkg = /@radix-ui\/|@headlessui\/|react-modal|@reach\/dialog|vaul/;
  only(usersOf(new RegExp(`(?:from\\s+|import\\s+|require\\()["'](?:${pkg.source})`)), [], "dialog package importers");
  const p = JSON.parse(read("package.json"));
  const names = Object.keys({ ...p.dependencies, ...p.devDependencies, ...p.optionalDependencies, ...p.peerDependencies });
  expect(names.filter((n) => pkg.test(n))).toEqual([]);
});

test("DESIGN-B4: the status tokens are named only in globals.css and controls.module.css", () => {
  only(usersOf(/--status-(?:danger|warning|success)/), ["src/app/globals.css", A + "controls.module.css"], "status token users");
});

test("DESIGN-B5: every --status- declaration in globals.css sits inside a [data-admin-root] rule", () => {
  const css = read("src/app/globals.css").replace(/\/\*[\s\S]*?\*\//g, (m) => m.replace(/[^\n]/g, " "));
  const stack: string[] = [];
  let start = 0;
  const bad: string[] = [];
  for (let i = 0; i < css.length; i++) {
    const c = css[i];
    if (c === "{") {
      stack.push(css.slice(start, i).trim());
      start = i + 1;
    } else if (c === "}") {
      stack.pop();
      start = i + 1;
    } else if (c === ";") {
      const decl = css.slice(start, i).trim();
      if (/^--status-[\w-]*\s*:/.test(decl) && !stack.some((s) => s.includes("[data-admin-root]"))) bad.push(decl);
      start = i + 1;
    }
  }
  expect(bad).toEqual([]);
});

test("DESIGN-B6: controls.module.css is imported only by formParts and StatusLabel", () => {
  only(usersOf(/controls\.module\.css["']/), [A + "formParts.tsx", A + "StatusLabel.tsx"], "controls.module.css importers");
});

test("DESIGN-B7: only StatusLabel imports an alert icon from lucide-react", () => {
  const files = SRC_CODE.filter((f) => f.startsWith(A));
  const bad = files.filter((f) =>
    [...read(f).matchAll(/import\s*(?:type\s*)?\{([^}]*)\}\s*from\s*["']lucide-react["']/g)].some((m) =>
      /\b(?:TriangleAlert|AlertTriangle|CircleAlert|AlertCircle|OctagonAlert)\b/.test(m[1]),
    ),
  );
  only(bad, [A + "StatusLabel.tsx"], "alert icon importers");
});

test("DESIGN-B8: a var(--foreground) fill is written only in formParts and picker.module.css", () => {
  const fill = /\bbackground(?:-color|Color)?\s*:\s*["'`]?\s*var\(\s*--foreground\s*\)/;
  only(usersOf(fill, SRC_CODE.filter((f) => f.startsWith(A))), [A + "formParts.tsx", A + "picker.module.css"], "foreground fill users");
});

test("DESIGN-B9: recharts is imported only by the four chart files", () => {
  only(
    usersOf(/(?:from\s+|import\s+|import\(\s*|require\()["']recharts["']/),
    [A + "BurndownChart.tsx", A + "SubscriptionPie.tsx", A + "MonthlyBudgetPie.tsx", A + "YearlySpendingBars.tsx"],
    "recharts importers",
  );
});

test("DESIGN-B10: no admin component or admin library file names localStorage or sessionStorage", () => {
  const files = SRC_CODE.filter((f) => f.startsWith(A) || f.startsWith(L));
  only(usersOf(/\b(?:localStorage|sessionStorage)\b/, files), [], "web storage users");
});

test("DESIGN-B11: nothing outside the admin areas imports admin components or formWords", () => {
  const outside = SRC_CODE.filter((f) => !f.startsWith(A) && !f.startsWith("src/app/bright-warm-greenhouse/"));
  const bad = outside.filter((f) =>
    importsOf(f).some((s) => {
      const r = resolveImport(f, s);
      return r.startsWith(A.slice(0, -1)) || r === L + "formWords" || r.startsWith(L + "formWords.");
    }),
  );
  expect(bad).toEqual([]);
});

test("DESIGN-B12: formWords has no import statement", () => {
  if (!exists(L + "formWords.ts")) return;
  expect(read(L + "formWords.ts")).not.toMatch(/^\s*import\b|(?:^|[^.\w])import\s*\(|\brequire\s*\(/m);
});

const DISABLERS = ["skip", "fixme", "only"].map((w) => "." + w + "(").concat("test" + "." + "fail" + "(");
test(`DESIGN-B13: no other spec contains ${DISABLERS.join(", ")}`, () => {
  const specs = walk("e2e").filter((f) => f.endsWith(".ts") && f !== "e2e/admin-panel-redesign-design.spec.ts");
  const bad = specs.filter((f) => DISABLERS.some((d) => read(f).includes(d))).sort();
  expect(bad, "specs with a disabled test").toEqual([]);
});

test("DESIGN-B14: no admin component file contains dark:", () => {
  only(usersOf(/dark:/, SRC_CODE.filter((f) => f.startsWith(A))), [], "dark: users");
});

test("DESIGN-B15: Modal, once it exists, is imported only by TaskModal and FormWindow, and both import it", () => {
  if (!exists(A + "Modal.tsx")) return;
  only(usersOf(/["'](?:\.\/|@\/app\/components\/admin\/)Modal["']/), [A + "TaskModal.tsx", A + "FormWindow.tsx"], "Modal importers");
  expect(importsOf(A + "TaskModal.tsx")).toContain("./Modal");
  expect(importsOf(A + "FormWindow.tsx")).toContain("./Modal");
});

test("DESIGN-B16: no file under src/ outside the admin components names buttonStyle or BUTTON_KINDS (staged until fix R23)", () => {
  only(usersOf(/\b(?:buttonStyle|BUTTON_KINDS)\b/).filter((f) => !f.startsWith(A)), [], "buttonStyle or BUTTON_KINDS users");
});

test("DESIGN-B17: useFormWindow, once it exists, imports only react and is used by the seven window hosts", () => {
  if (!exists(A + "useFormWindow.ts")) return;
  expect(importsOf(A + "useFormWindow.ts").filter((s) => s !== "react")).toEqual([]);
  const hosts = ["BoardColumn.tsx", "TagManager.tsx", "SubscriptionIncome.tsx", "SpendingCards.tsx", "SpendingOffsets.tsx", "MonthlySpending.tsx", "SubscriptionTagManager.tsx"];
  for (const h of hosts) expect(importsOf(A + h), h).toContain("./useFormWindow");
});
