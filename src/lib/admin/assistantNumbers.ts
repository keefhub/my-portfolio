// Figures said in words. Import-free, so plain Node can load it.

export type ReadNumber = { kind: "value"; value: number } | { kind: "range" } | { kind: "vague" } | null;
export type NumberPhrase = { text: string; value: number };

const UNITS = ["one", "two", "three", "four", "five", "six", "seven", "eight", "nine"];
const TEENS = ["ten", "eleven", "twelve", "thirteen", "fourteen", "fifteen", "sixteen", "seventeen", "eighteen", "nineteen"];
const TENS = ["twenty", "thirty", "forty", "fifty", "sixty", "seventy", "eighty", "ninety"];
const UNIT_ORDINALS = ["first", "second", "third", "fourth", "fifth", "sixth", "seventh", "eighth", "ninth"];
const TEEN_ORDINALS = ["tenth", "eleventh", "twelfth", "thirteenth", "fourteenth", "fifteenth", "sixteenth", "seventeenth", "eighteenth", "nineteenth"];
const TENS_ORDINALS = ["twentieth", "thirtieth", "fortieth", "fiftieth", "sixtieth", "seventieth", "eightieth", "ninetieth"];

type Rank = "unit" | "teen" | "tens";
type NumberWord = { value: number; rank: Rank; ordinal: boolean };

const WORDS = new Map<string, NumberWord>([["zero", { value: 0, rank: "teen", ordinal: false }]]);
const addWords = (names: readonly string[], rank: Rank, valueOf: (index: number) => number, ordinal: boolean): void => {
  names.forEach((name, index) => WORDS.set(name, { value: valueOf(index), rank, ordinal }));
};
addWords(UNITS, "unit", (i) => i + 1, false);
addWords(TEENS, "teen", (i) => i + 10, false);
addWords(TENS, "tens", (i) => (i + 2) * 10, false);
addWords(UNIT_ORDINALS, "unit", (i) => i + 1, true);
addWords(TEEN_ORDINALS, "teen", (i) => i + 10, true);
addWords(TENS_ORDINALS, "tens", (i) => (i + 2) * 10, true);

const SCALES = new Map([
  ["thousand", 1000],
  ["million", 1000000],
]);
const isScale = (word: string): boolean => word === "hundred" || SCALES.has(word);
const isArticle = (word: string): boolean => word === "a" || word === "an";

// Digits (with thousands commas, decimals and a `k`, `m` or ordinal ending) or a run of letters.
const TOKEN = /(\d{1,3}(?:,\d{3})+(?!\d)(?:\.\d+)?|\d+(?:\.\d+)?)(?:(k|m|st|nd|rd|th)(?!\p{L}))?|\p{L}+/giu;

type Token = { start: number; end: number; word: string; digits: number | null; closed: boolean };

function tokensOf(text: string): Token[] {
  return [...text.matchAll(TOKEN)].map((match) => {
    const [all, digits, ending] = match;
    let start = match.index;
    let value: number | null = null;
    if (digits !== undefined) {
      const suffix = ending?.toLowerCase();
      value = Number(digits.replace(/,/g, "")) * (suffix === "k" ? 1000 : suffix === "m" ? 1000000 : 1);
      // A minus is a sign only when nothing it could join stands before it.
      if (text[start - 1] === "-" && !/[\p{L}\p{N}]/u.test(text[start - 2] ?? "")) {
        value = -value;
        start -= 1;
      }
    }
    return { start, end: match.index + all.length, word: all.toLowerCase(), digits: value, closed: ending !== undefined };
  });
}

type Phrase = { value: number; last: number };
// The token at an index, when only blanks or a hyphen part it from the one before.
type Next = (index: number) => Token | null;

// A phrase that is one fixed form: "double", "half", "half a thousand", "a third". Undefined leaves it to the counting.
function fixedPhrase(head: string, first: number, word: (index: number) => string): Phrase | null | undefined {
  if (head === "double") return { value: 2, last: first };
  if (head === "half") {
    const scale = SCALES.get(word(first + 2));
    return isArticle(word(first + 1)) && scale !== undefined ? { value: scale / 2, last: first + 2 } : { value: 0.5, last: first };
  }
  if (!isArticle(head)) return undefined;
  if (word(first + 1) === "third") return { value: 1 / 3, last: first + 1 };
  return isScale(word(first + 1)) ? undefined : null;
}

function phraseAt(text: string, tokens: readonly Token[], first: number): Phrase | null {
  const next: Next = (index) => {
    const token = tokens[index];
    return token !== undefined && /^[\s-]*$/.test(text.slice(tokens[index - 1].end, token.start)) ? token : null;
  };
  const word = (index: number): string => next(index)?.word ?? "";
  const head = tokens[first];

  const fixed = fixedPhrase(head.word, first, word);
  if (fixed !== undefined) return fixed;

  let total = 0;
  let current = 0;
  let previous: "start" | "digit" | "scale" | "hundred" | "and" | Rank = "start";
  let last = -1;
  for (let index = first; index < tokens.length; index += 1) {
    const token = index === first ? head : next(index);
    if (token === null) break;
    const spoken = WORDS.get(token.word);
    const scale = SCALES.get(token.word);
    const open = previous === "start" || previous === "scale" || previous === "hundred" || previous === "and";
    if (token.digits !== null) {
      if (previous !== "start") break;
      current = token.digits;
      previous = "digit";
      last = index;
      if (token.closed) break;
    } else if (spoken !== undefined) {
      if (!open && !(previous === "tens" && spoken.rank === "unit")) break;
      current += spoken.value;
      previous = spoken.rank;
      last = index;
      if (spoken.ordinal) break;
    } else if (token.word === "hundred" && previous !== "hundred" && previous !== "tens") {
      current = (current || 1) * 100;
      previous = "hundred";
      last = index;
    } else if (scale !== undefined) {
      total += (current || (total === 0 ? 1 : 0)) * scale;
      current = 0;
      previous = "scale";
      last = index;
    } else if (token.word === "and" && isArticle(word(index + 1)) && word(index + 2) === "half" && last >= 0) {
      // The half belongs to the figure, so a scale may still follow ("two and a half thousand").
      current += 0.5;
      previous = "digit";
      index += 2;
      last = index;
    } else if (token.word === "and" && (previous === "scale" || previous === "hundred") && WORDS.has(word(index + 1))) {
      previous = "and";
    } else if (!(index === first && isArticle(token.word))) {
      break;
    }
  }
  return last < 0 ? null : { value: total + current, last };
}

export function numberPhrases(text: string): NumberPhrase[] {
  const tokens = tokensOf(text);
  const found: NumberPhrase[] = [];
  for (let index = 0; index < tokens.length; index += 1) {
    const phrase = phraseAt(text, tokens, index);
    if (phrase === null) continue;
    found.push({ text: text.slice(tokens[index].start, tokens[phrase.last].end), value: phrase.value });
    index = phrase.last;
  }
  return found;
}

const VAGUE = /(?<![\p{L}\p{N}])(?:few|couple|some|several)(?![\p{L}\p{N}])/iu;

// One figure, a range (two different figures), a vague amount, or null when the words hold none.
export function readNumber(words: string): ReadNumber {
  if (VAGUE.test(words)) return { kind: "vague" };
  const values = new Set(numberPhrases(words).map((phrase) => phrase.value));
  if (values.size === 0) return null;
  const [value] = values;
  return values.size === 1 ? { kind: "value", value } : { kind: "range" };
}
