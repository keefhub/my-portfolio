import { typedIn } from "./assistantText";

// Whether typed words fit the words of a name: near spellings and short forms. Relative imports only, so plain Node
// can load it.

export type WordFit = "same" | "strong" | "weak" | null;

const COMMON = new Set(["a", "an", "the", "my", "to", "of", "in", "on", "add", "for", "and"]);

const wordsOf = (text: string): string[] => text.match(/[\p{L}\p{N}]+/gu) ?? [];
const bare = (word: string): string => wordsOf(word.toLowerCase()).join("");

// Edits between two words, a swap of neighbours counting as one.
function editDistance(a: string, b: string): number {
  const rows = Array.from({ length: a.length + 1 }, (_, i) => Array.from({ length: b.length + 1 }, (_, j) => (i === 0 ? j : j === 0 ? i : 0)));
  for (let i = 1; i <= a.length; i += 1) {
    for (let j = 1; j <= b.length; j += 1) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      rows[i][j] = Math.min(rows[i - 1][j] + 1, rows[i][j - 1] + 1, rows[i - 1][j - 1] + cost);
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) rows[i][j] = Math.min(rows[i][j], rows[i - 2][j - 2] + 1);
    }
  }
  return rows[a.length][b.length];
}

function inOrder(short: string, long: string): boolean {
  let at = 0;
  for (const character of long) {
    if (character === short[at]) at += 1;
  }
  return at === short.length;
}

export function wordFit(typed: string, word: string): WordFit {
  const short = bare(typed);
  const long = bare(word);
  if (short === "" || long === "") return null;
  if (short === long) return "same";
  // Figures are never near spellings or short forms of each other.
  if (/\p{N}/u.test(short + long)) return null;
  if (short.length >= 4 && long.length >= 4 && editDistance(short, long) <= (long.length >= 8 ? 2 : 1)) return "strong";
  if (COMMON.has(short)) return null;
  if (short.length >= 3 && long.startsWith(short)) return "strong";
  const fits = short.length >= 2 && short.length <= 4 && short[0] === long[0] && long.length >= short.length * 2 && inOrder(short, long);
  return fits ? "weak" : null;
}

// How one word of the value was fitted: by which typed word, and whether that word was a short form.
type Fit = { typed: number; exact: boolean; short: boolean };

function singleFit(word: string, typed: readonly string[], wanted: NonNullable<WordFit>): Fit | null {
  const index = typed.findIndex((candidate) => wordFit(candidate, word) === wanted);
  if (index === -1) return null;
  const short = wanted !== "same" && typed[index].length < word.length && (wanted === "weak" || word.toLowerCase().startsWith(typed[index].toLowerCase()));
  return { typed: index, exact: wanted === "same", short };
}

// Marks the runs of two or more value words whose initials are a typed word.
function fitInitials(words: readonly string[], typed: readonly string[], fits: (Fit | null)[]): void {
  typed.forEach((candidate, index) => {
    const initials = candidate.toLowerCase();
    if (initials.length < 2 || COMMON.has(initials)) return;
    for (let start = 0; start + initials.length <= words.length; start += 1) {
      const run = words.slice(start, start + initials.length);
      if (!run.every((word, at) => word[0].toLowerCase() === initials[at])) continue;
      run.forEach((_, at) => {
        if (fits[start + at]?.exact !== true) fits[start + at] = { typed: index, exact: false, short: true };
      });
      return;
    }
  });
}

// The typed words that fitted the value other than exactly, "" when all of it is typed, null when it is not backed.
export function backsName(value: string, words: string): string | null {
  if (typedIn(words)(value)) return "";
  const wanted = wordsOf(value);
  const typed = wordsOf(words);
  const fits: (Fit | null)[] = wanted.map((word) => singleFit(word, typed, "same") ?? singleFit(word, typed, "strong"));
  fitInitials(wanted, typed, fits);
  wanted.forEach((word, at) => {
    fits[at] ??= singleFit(word, typed, "weak");
  });
  if (fits.every((fit) => fit === null)) return null;
  // A word nothing fits stands only between fitted words, one of them an expanded short form.
  const backed = fits.every((fit, at) => {
    if (fit !== null) return true;
    const before = fits.slice(0, at).findLast((other) => other !== null);
    const after = fits.slice(at + 1).find((other) => other !== null);
    return Boolean(before && after && (before.short || after.short));
  });
  if (!backed) return null;
  const used = new Set(fits.flatMap((fit) => (fit === null || fit.exact ? [] : [fit.typed])));
  return typed.filter((_, index) => used.has(index)).join(" ");
}
