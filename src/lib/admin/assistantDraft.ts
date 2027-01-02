import { numberPhrases, type NumberPhrase } from "./assistantNumbers";
import type { FromEntry } from "./assistantParse";
import type { Heard } from "./assistantReader";
import { saidFigures, saidWhole, typedIn, type SaidFigure } from "./assistantText";
import type { WorkedMark } from "./assistantWorkedOut";

// The one check of the assistant's own wording: every figure and web address of a drafted text has a basis in the
// owner's words or in the stored text of the same entry. Client-safe: it reads nothing, sends nothing and logs nothing.

export type DraftText = { key: string; text: string; linksOnly?: boolean };
export type Unbacked = { key: string; text: string };
export type DraftInput = { texts: readonly DraftText[]; from: readonly FromEntry[]; backing: string; ownerWords: string };
export type DraftCheck = { worked: WorkedMark[]; unbacked: Unbacked[] };

const LINK = /(?:https?:\/\/|(?<![\w/.@-])www\.)\S+/gi;

function linksOf(text: string): string[] {
  return (text.match(LINK) ?? []).map((link) => link.replace(/[.,;:!?)\]>"']+$/, ""));
}

// A number that only orders the text: a list number, a step number or a numbered heading.
function ordersText(text: string, figure: SaidFigure): boolean {
  const line = text.slice(text.lastIndexOf("\n", figure.start) + 1, figure.start);
  const after = text.slice(figure.end);
  if (/^\s*$/.test(line) && /^[.)]\s/.test(after)) return true;
  if (/^\s*#{1,6}\s*$/.test(line) && /^[.):]/.test(after)) return true;
  // "Step 2" counts only where the word starts the line, after any heading, list or bold marks.
  return /^(?:[\s#*_+-]|\d+[.)])*(?:step|part|phase|chapter|section)\s+$/iu.test(line);
}

// The owner's number phrase that gives the figure; "by half" gives 50%.
function phraseFor(figure: SaidFigure, percent: boolean, ownerWords: string): NumberPhrase | undefined {
  const phrases = numberPhrases(ownerWords);
  const same = phrases.find((phrase) => phrase.value === figure.said);
  if (same !== undefined || !percent || figure.said !== 50 || !/(?<!\p{L})by\s+half(?!\p{L})/iu.test(ownerWords)) return same;
  return phrases.find((phrase) => phrase.text.toLowerCase() === "half");
}

// The mark of a figure written in another form than the owner wrote it: the quoted words around the phrase, else the phrase.
function markFor(key: string, figure: SaidFigure, phrase: NumberPhrase, input: DraftInput): WorkedMark {
  const quoted = input.from.find(
    (entry) => entry.field === key && saidWhole(entry.words, input.ownerWords) && typedIn(entry.words)(phrase.text),
  );
  return { key, words: quoted?.words ?? phrase.text, value: figure.text };
}

function checkFigure({ key, text }: DraftText, figure: SaidFigure, input: DraftInput): DraftCheck {
  const backed: DraftCheck = { worked: [], unbacked: [] };
  const written = [...saidFigures(input.ownerWords), ...saidFigures(input.backing)];
  if (written.some((other) => other.form === figure.form && other.said === figure.said)) return backed;
  const phrase = phraseFor(figure, text.slice(figure.end).startsWith("%"), input.ownerWords);
  if (phrase !== undefined) return { worked: [markFor(key, figure, phrase, input)], unbacked: [] };
  // The stored text of the entry backs a figure in another form too, with no mark.
  if (numberPhrases(input.backing).some((stored) => stored.value === figure.said)) return backed;
  return { worked: [], unbacked: [{ key, text: figure.text }] };
}

function checkText(draft: DraftText, input: DraftInput): DraftCheck {
  const known = new Set([...linksOf(input.ownerWords), ...linksOf(input.backing)]);
  const links = linksOf(draft.text)
    .filter((link) => !known.has(link))
    .map((link) => ({ key: draft.key, text: link }));
  if (draft.linksOnly === true) return { worked: [], unbacked: links };
  // Addresses are blanked in place, so their digits are not read as figures.
  const prose = draft.text.replace(LINK, (link) => " ".repeat(link.length));
  const figures = saidFigures(prose)
    .filter((figure) => !ordersText(prose, figure))
    .map((figure) => checkFigure({ ...draft, text: prose }, figure, input));
  return {
    worked: figures.flatMap((check) => check.worked),
    unbacked: [...figures.flatMap((check) => check.unbacked), ...links],
  };
}

export function checkDraftedText(input: DraftInput): DraftCheck {
  const checks = input.texts.map((draft) => checkText(draft, input));
  return { worked: checks.flatMap((check) => check.worked), unbacked: checks.flatMap((check) => check.unbacked) };
}

// The marks of the drafted texts, or null when one carries a figure or link with no basis.
export function draftMarks(texts: readonly DraftText[], backing: string, heard: Pick<Heard, "instruction" | "from">): WorkedMark[] | null {
  const check = checkDraftedText({ texts, from: heard.from, backing, ownerWords: heard.instruction });
  return check.unbacked.length > 0 ? null : check.worked;
}
