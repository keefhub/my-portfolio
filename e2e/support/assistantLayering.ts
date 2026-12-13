import fs from "node:fs";
import path from "node:path";

// The rules the Overview assistant's source must keep, checked by reading src/. Every function returns the offending
// "file -> import" (or file) pairs, so a failing test names the file; an empty list means the rule holds.
// Nothing here pins a file name, an import list or a module layout: moving code between files keeps these green.

const ROOT = process.cwd();

type Source = { file: string; text: string };

let cache: Source[] | null = null;
function sources(): Source[] {
  if (cache) return cache;
  const out: Source[] = [];
  const walk = (dir: string): void => {
    for (const entry of fs.readdirSync(path.join(ROOT, dir), { withFileTypes: true })) {
      const rel = dir + "/" + entry.name;
      if (entry.isDirectory()) walk(rel);
      else if (/\.tsx?$/.test(entry.name)) out.push({ file: rel, text: fs.readFileSync(path.join(ROOT, rel), "utf8") });
    }
  };
  walk("src");
  cache = out.sort((a, b) => a.file.localeCompare(b.file));
  return cache;
}

const stripExt = (file: string): string => file.replace(/\.tsx?$/, "");

// Every module specifier a file imports or re-exports (static, side-effect and dynamic imports).
function specifiers(text: string): string[] {
  return [...text.matchAll(/(?:\bfrom|\bimport)\s*\(?\s*["']([^"']+)["']/g)].map((m) => m[1]);
}

// The src-relative path (no extension) an import points at, or the bare specifier for a package.
function target(file: string, spec: string): string {
  if (spec.startsWith("@/")) return "src/" + spec.slice(2);
  if (spec.startsWith(".")) return path.posix.normalize(path.posix.join(path.posix.dirname(file), spec));
  return spec;
}

// An import of an assistant module: any path segment of the target starts with "assistant" (a file or a folder).
const isAssistantTarget = (t: string): boolean => t.split("/").some((segment) => /^assistant/i.test(segment));

const inDir = (file: string, dir: string): boolean => file.startsWith(dir + "/");

// The files that make up the assistant (any layer).
export function assistantFiles(): string[] {
  return sources()
    .map((s) => s.file)
    .filter(
      (f) =>
        (inDir(f, "src/lib/admin") && /\/assistant[^/]*\.tsx?$/.test(f)) ||
        (inDir(f, "src/lib/server") && /\/assistant[^/]*\.tsx?$/.test(f)) ||
        (inDir(f, "src/app/components/admin") && /\/Assistant[^/]*\.tsx$/.test(f)) ||
        inDir(f, "src/app/api/admin/assistant"),
    );
}

const pairs = (check: (file: string, spec: string, t: string) => boolean, files?: string[]): string[] =>
  sources()
    .filter((s) => (files ? files.includes(s.file) : true))
    .flatMap((s) => specifiers(s.text).filter((spec) => check(s.file, spec, target(s.file, spec))).map((spec) => s.file + " -> " + spec))
    .sort();

// Rule 1: nothing public loads the assistant. Under src/app only the admin components and the assistant route
// may import an assistant module (alias or relative path).
export function publicImportsOfAssistant(): string[] {
  const allowed = ["src/app/components/admin", "src/app/api/admin/assistant"];
  const publicFiles = sources().map((s) => s.file).filter((f) => inDir(f, "src/app") && !allowed.some((d) => inDir(f, d)));
  return pairs((_file, _spec, t) => isAssistantTarget(t), publicFiles);
}

// Rule 2: the browser-side assistant modules stay browser-safe (no server module, database, sign-in or server-only marker).
export function serverImportsInBrowserModules(): string[] {
  const browser = sources()
    .map((s) => s.file)
    .filter((f) => inDir(f, "src/lib/admin") || (inDir(f, "src/app/components/admin") && /\/Assistant[^/]*\.tsx$/.test(f)));
  return pairs(
    (_file, spec, t) =>
      t.startsWith("src/lib/server/") ||
      t === "src/lib/auth" ||
      inDir(t, "src/lib/auth") ||
      spec === "server-only" ||
      spec === "postgres" ||
      spec.startsWith("postgres/"),
    browser,
  );
}

// The files that import a module (the module is given as a src-relative path, with or without the extension).
export function importersOf(module: string): string[] {
  const want = stripExt(module);
  return sources()
    .filter((s) => specifiers(s.text).some((spec) => stripExt(target(s.file, spec)) === want))
    .map((s) => s.file)
    .sort();
}

// Rule 3: only the assistant route imports the assistant service.
export function strayImportersOfAssistantStore(): string[] {
  const store = "src/lib/server/assistantStore.ts";
  const route = "src/app/api/admin/assistant/route.ts";
  const importers = importersOf(store);
  return [
    ...(fs.existsSync(path.join(ROOT, store)) ? [] : [store + " is missing"]),
    ...(importers.includes(route) ? [] : [route + " does not import the assistant service"]),
    ...importers.filter((f) => f !== route),
  ];
}

// Rule 4: the answer service's key setting and model name stay in the one file that reads them.
const BINARY = /\.(png|jpe?g|gif|webp|avif|ico|icns|bmp|woff2?|ttf|otf|eot|pdf|mp[34]|webm|zip)$/i;
let allCache: Source[] | null = null;
function allSources(): Source[] {
  if (allCache) return allCache;
  const out: Source[] = [];
  const walk = (dir: string): void => {
    for (const entry of fs.readdirSync(path.join(ROOT, dir), { withFileTypes: true })) {
      const rel = dir + "/" + entry.name;
      if (entry.isDirectory()) walk(rel);
      else if (!BINARY.test(entry.name)) out.push({ file: rel, text: fs.readFileSync(path.join(ROOT, rel), "utf8") });
    }
  };
  walk("src");
  allCache = out;
  return out;
}
// Every non-image file under src/ (not only .ts and .tsx) that contains the text.
export function filesHolding(needle: string): string[] {
  return allSources().filter((s) => s.text.includes(needle)).map((s) => s.file).sort();
}
export function holdersOutsideAnswerService(): string[] {
  return ["ANTHROPIC_API_KEY", "claude-sonnet-5-5", "claude-haiku-5-5"].flatMap((needle) =>
    filesHolding(needle).filter((f) => f !== "src/lib/server/answer.ts").map((f) => f + " holds " + needle),
  );
}

// The assistant files never name the provider (the answer service is "the answer service") and never log.
export function providerNameOrLoggingInAssistantFiles(): string[] {
  const files = assistantFiles();
  return sources()
    .filter((s) => files.includes(s.file))
    .flatMap((s) => [
      ...(/anthropic/i.test(s.text) ? [s.file + " names the provider"] : []),
      ...(s.text.includes("console.") ? [s.file + " calls console"] : []),
    ]);
}

// The assistant never publishes: none of the given assistant files holds the publish address.
export function assistantFilesCallingPublish(files: string[] = assistantFiles()): string[] {
  return sources().filter((s) => files.includes(s.file) && s.text.includes("/api/admin/publish/")).map((s) => s.file + " calls publish");
}

// The listed files import none of the listed modules (src-relative paths, extension optional).
export function importsOfModules(files: string[], modules: string[]): string[] {
  const bad = modules.map(stripExt);
  const missing = files.filter((f) => !fs.existsSync(path.join(ROOT, f))).map((f) => f + " is missing");
  return [...missing, ...pairs((_file, _spec, t) => bad.includes(stripExt(t)), files)];
}

// The listed files are gone from disk (a file deleted by a spec stays deleted).
export function filesStillPresent(files: string[]): string[] {
  return files.filter((f) => fs.existsSync(path.join(ROOT, f)));
}

// The server side of the assistant: the files the assistant owns under src/lib/server.
export function assistantServerFiles(): string[] {
  return assistantFiles().filter((f) => inDir(f, "src/lib/server"));
}

// Every named import of a file, as "name from specifier" (aliases resolve to the exported name).
function namedImports(text: string): { name: string; spec: string }[] {
  return [...text.matchAll(/import\s+(?:type\s+)?(?:\w+\s*,\s*)?\{([^}]*)\}\s*from\s*["']([^"']+)["']/g)].flatMap((m) =>
    m[1]
      .split(",")
      .map((part) => part.trim().replace(/^type\s+/, "").split(/\s+as\s+/)[0].trim())
      .filter((name) => name.length > 0)
      .map((name) => ({ name, spec: m[2] })),
  );
}

// Every namespace (`import * as x`) and default (`import x`) import of a file, as the specifier it comes from.
function wholeModuleImports(text: string): string[] {
  return [...text.matchAll(/import\s+(?:type\s+)?(?:\*\s+as\s+\w+|\w+)\s*(?:,\s*\{[^}]*\})?\s*from\s*["']([^"']+)["']/g)].map((m) => m[1]);
}

// The names a module exports (functions, constants, classes and `export { a, b }` lists).
function exportedNames(text: string): string[] {
  const declared = [...text.matchAll(/export\s+(?:async\s+)?(?:function\*?|const|let|var|class)\s+(\w+)/g)].map((m) => m[1]);
  const listed = [...text.matchAll(/export\s+(?:type\s+)?\{([^}]*)\}/g)].flatMap((m) =>
    m[1].split(",").map((part) => part.trim().split(/\s+as\s+/).pop()?.trim() ?? ""),
  );
  return [...declared, ...listed].filter((name) => name.length > 0);
}

// Rule: the assistant only reads. Its server files import no function of a server module that writes (an insert,
// update, delete, write, reorder, record, save, put, remove, add, change or publish entry point). A namespace or default
// import takes every export, so it is refused unless the module exports no such function.
const WRITE_NAME = /^(insert|update|delete|write|reorder|record|save|put|remove|add|change|publish|revalidate|set|restore)[A-Z_]?/;
const isServerModule = (spec: string): boolean => spec.startsWith("@/lib/server/") || spec.startsWith(".");
export function assistantServerWriteImports(): string[] {
  const files = assistantServerFiles();
  return sources()
    .filter((s) => files.includes(s.file))
    .flatMap((s) => [
      ...namedImports(s.text)
        .filter((i) => isServerModule(i.spec))
        .filter((i) => WRITE_NAME.test(i.name))
        .map((i) => s.file + " imports " + i.name + " from " + i.spec),
      ...wholeModuleImports(s.text)
        .filter(isServerModule)
        .flatMap((spec) => {
          const wanted = stripExt(target(s.file, spec));
          const text = sources().find((x) => stripExt(x.file) === wanted)?.text ?? "";
          const writers = exportedNames(text).filter((name) => WRITE_NAME.test(name));
          return writers.length > 0 ? [s.file + " imports the whole of " + spec + ", which exports " + writers.join(", ")] : [];
        }),
    ])
    .sort();
}

// Rule: the assistant reads stored records through the existing server services, not by a query of its own. Its
// server files hold no SQL text, import no database package and import no connection helper of the database module.
const SQL_TEXT = /\b(select\s+[\w*",.\s]+\s+from|insert\s+into|update\s+["\w.]+\s+set|delete\s+from|create\s+table|alter\s+table)\b/i;
const CONNECTION_NAMES = ["query", "run", "clientFor", "ownSchemaRunner", "runSearch", "runChats", "standInWriteQueue"];
export function assistantServerOwnQueries(): string[] {
  const files = assistantServerFiles();
  return sources()
    .filter((s) => files.includes(s.file))
    .flatMap((s) => [
      ...(SQL_TEXT.test(s.text) ? [s.file + " holds SQL text"] : []),
      ...specifiers(s.text)
        .filter((spec) => spec === "postgres" || spec.startsWith("postgres/") || /\/sql$|Sql$/.test(spec))
        .map((spec) => s.file + " imports " + spec),
      ...namedImports(s.text)
        .filter((i) => /\/database$/.test(i.spec) && CONNECTION_NAMES.includes(i.name))
        .map((i) => s.file + " imports the connection helper " + i.name),
    ])
    .sort();
}

// Rule: a post or a note is read through the database read functions, never through a store module of its own.
export function assistantServerStoreImports(modules: string[]): string[] {
  return importsOfModules(assistantServerFiles(), modules);
}

// The rules every assistant slice's guard states. Returns only the rules that are broken, each with its offenders.
export function commonAssistantViolations(): Record<string, string[]> {
  const found: Record<string, string[]> = {};
  const add = (rule: string, list: string[]): void => {
    if (list.length > 0) found[rule] = list;
  };
  // Without these files the rules below would pass for nothing.
  const files = assistantFiles();
  add("the assistant files were found (route, a browser module, a component)", [
    ...(files.some((f) => inDir(f, "src/app/api/admin/assistant")) ? [] : ["no route"]),
    ...(files.some((f) => inDir(f, "src/lib/admin")) ? [] : ["no browser module"]),
    ...(files.some((f) => inDir(f, "src/app/components/admin")) ? [] : ["no component"]),
  ]);
  add("public files import no assistant module", publicImportsOfAssistant());
  add("browser-side modules import no server module, database, sign-in or server-only", serverImportsInBrowserModules());
  add("only the assistant route imports the assistant service", strayImportersOfAssistantStore());
  add("the key setting and model name are read only by the answer service", holdersOutsideAnswerService());
  add("assistant files name no provider and do not log", providerNameOrLoggingInAssistantFiles());
  add("the assistant never calls the publish route", assistantFilesCallingPublish());
  add("the assistant's server files import no function that writes", assistantServerWriteImports());
  add("the assistant's server files hold no SQL text and no connection of their own", assistantServerOwnQueries());
  return found;
}
