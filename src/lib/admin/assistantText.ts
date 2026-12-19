// Text helpers shared by the Overview assistant's reply checkers. Client-safe and import-free,
// so modules that plain Node loads by path can import it relatively.

const PICTOGRAPH = /\p{Extended_Pictographic}/u;
const MARKS = new Set(["©", "®", "™"]);

// Flags any pictograph the instruction did not contain; the marks © ® ™ count as pictographs unless typed.
export function hasForeignPictographOrMark(text: string, instruction: string): boolean {
  for (const character of Array.from(text)) {
    if (PICTOGRAPH.test(character) && !instruction.includes(character)) return true;
  }
  return false;
}

// Flags any emoji the instruction did not contain; the marks © ® ™ are always allowed.
export function hasForeignEmoji(text: string, instruction: string): boolean {
  for (const char of text) {
    if (MARKS.has(char) || !PICTOGRAPH.test(char)) continue;
    if (!instruction.includes(char)) return true;
  }
  return false;
}

export function normalise(text: string): string {
  return text.replace(/[©®™]/g, "").replace(/\s+/g, " ").trim().toLowerCase();
}

export function quotedList(items: readonly string[]): string {
  return items.map((item) => `"${item}"`).join(", ");
}

export function joinWith(items: readonly string[], last: string): string {
  if (items.length <= 1) return items.join("");
  return `${items.slice(0, -1).join(", ")} ${last} ${items[items.length - 1]}`;
}

// "Which <noun> do you mean: a, b or c? Nothing was changed." with the labels quoted or plain.
export function which(noun: string, labels: readonly string[], quote: boolean): string {
  const show = (items: readonly string[]): string => (quote ? quotedList(items) : items.join(", "));
  let list: string;
  if (labels.length > 5) {
    list = `${show(labels.slice(0, 5))} and ${labels.length - 5} more`;
  } else if (labels.length <= 1) {
    list = show(labels);
  } else {
    const last = labels[labels.length - 1];
    list = `${show(labels.slice(0, -1))} or ${quote ? `"${last}"` : last}`;
  }
  return `Which ${noun} do you mean: ${list}? Nothing was changed.`;
}

// "<what the assistant leaves out>, so "a" and "b" are left out."
export function leftOut(details: readonly string[], reason: string): string {
  const marked = details.map((detail) => `"${detail}"`);
  const list = marked.length === 1 ? marked[0] : `${marked.slice(0, -1).join(", ")} and ${marked[marked.length - 1]}`;
  return `${reason}, so ${list} ${marked.length === 1 ? "is" : "are"} left out.`;
}

// Whether a value was typed in the instruction. Strict: a value that normalises to nothing counts only when blank.
export function typedIn(instruction: string): (value: string) => boolean {
  const said = normalise(instruction);
  return (value) => {
    const wanted = normalise(value);
    return wanted === "" ? value.trim() === "" : said.includes(wanted);
  };
}

// As typedIn, but a value that normalises to nothing counts as typed.
export function typedInLenient(instruction: string): (value: string) => boolean {
  const said = normalise(instruction);
  return (value) => said.includes(normalise(value));
}

// A value that is blank or appears in the instruction exactly (trimmed).
export function typedExactly(instruction: string): (value: string) => boolean {
  return (value) => value.trim() === "" || instruction.includes(value.trim());
}

export function targetTyped(target: string, named: (value: string) => boolean): boolean {
  return target.length >= 1 && target.length <= 200 && target.trim() !== "" && named(target);
}

export function leftOutTyped(items: readonly string[], named: (value: string) => boolean): boolean {
  return items.every((item) => item.length >= 1 && item.length <= 200 && item.trim() !== "" && named(item));
}

// The text between each consecutive pair of double quotes, in order; an unpaired last quote yields nothing.
export function quotedFragments(text: string): string[] {
  const parts = text.split('"');
  const fragments: string[] = [];
  for (let index = 1; index + 1 < parts.length; index += 2) fragments.push(parts[index]);
  return fragments;
}

// The number tokens of the instruction (a leading minus, digits with commas and decimals; commas dropped).
export function numberTokens(instruction: string): number[] {
  const found = instruction.match(/-?\d[\d,]*(?:\.\d+)?/g) ?? [];
  return found.map((token) => Number(token.replace(/,/g, "")));
}

// Whether the word is a whole word of the instruction, ignoring capitals.
export function wordTyped(value: string, instruction: string): boolean {
  const word = value.trim();
  if (word === "") return false;
  return new RegExp(`(?<![\\p{L}\\p{N}])${escapeRegExp(word)}(?![\\p{L}\\p{N}])`, "iu").test(instruction);
}

export function escapeRegExp(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}
