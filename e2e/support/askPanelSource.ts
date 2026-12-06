import fs from "node:fs";
import path from "node:path";

// The Ask panel's source files: AskPanel.tsx plus whichever of its extracted parts exist.
const DIR = "src/app/components/admin";
const FILES = ["AskPanel.tsx", "CoursePicker.tsx", "ChatThread.tsx", "useAskChat.ts", "ask.module.css"];

export type AskPanelFile = { file: string; text: string };

export function askPanelFiles(): AskPanelFile[] {
  const found: AskPanelFile[] = [];
  for (const name of FILES) {
    const file = `${DIR}/${name}`;
    const full = path.join(process.cwd(), file);
    if (fs.existsSync(full)) found.push({ file, text: fs.readFileSync(full, "utf8") });
  }
  return found;
}

// Positive pins read the joined text of the set.
export function askPanelSource(): string {
  return askPanelFiles()
    .map((f) => f.text)
    .join("\n");
}
