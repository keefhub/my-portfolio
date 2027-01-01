import fs from "node:fs";
import path from "node:path";

// The setting names CLAUDE.md § Settings gives in the sentence "The site reads twelve settings by name: `A`, `B` and `C`."
// Shared by the specs that check every named setting somewhere (the code that reads them, the pull request template).
export function claudeSettings(root: string = process.cwd()): string[] {
  const text = fs.readFileSync(path.join(root, "CLAUDE.md"), "utf8");
  const start = text.indexOf("settings by name:");
  if (start === -1) throw new Error("CLAUDE.md names the settings in 'The site reads ... settings by name:'");
  const sentence = text.slice(start, text.indexOf(".\n", start));
  const names = [...sentence.matchAll(/`([A-Z][A-Z0-9_]+)`/g)].map((m) => m[1]);
  if (names.length < 12) throw new Error(`only ${names.length} settings parsed from CLAUDE.md`);
  return names;
}
