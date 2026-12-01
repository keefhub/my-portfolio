import { unified } from "unified";
import remarkParse from "remark-parse";
import remarkGfm from "remark-gfm";
import { markdownToHtml } from "../markdown";

export const POST_BODY_MESSAGES = {
  markdownOnly:
    "This post is edited as Markdown because its body has content the visual editor cannot keep.",
  loading: "Loading the visual editor",
  loadFailed:
    "The visual editor could not be loaded. You can keep writing in the Markdown view.",
  linkRequired: "Enter a link address",
  linkUnsafe: "Enter a link address that is not a script",
};

export type BodyView = "visual" | "markdown";

type TreeNode = { type: string; children?: TreeNode[] };

function hasHtmlNode(node: TreeNode): boolean {
  if (node.type === "html") return true;
  return (node.children ?? []).some(hasHtmlNode);
}

/** True when the Markdown holds raw HTML (an `html` node; code holding HTML does not count). */
export function bodyHasRawHtml(markdown: string): boolean {
  const tree = unified().use(remarkParse).use(remarkGfm).parse(markdown);
  return hasHtmlNode(tree as unknown as TreeNode);
}

/** True when both texts render to the same HTML through the public converter. */
export async function bodyRenderMatches(
  original: string,
  written: string,
): Promise<boolean> {
  const [a, b] = await Promise.all([
    markdownToHtml(original),
    markdownToHtml(written),
  ]);
  return a === b;
}

/** A link address is safe when it is not empty and not a script-like scheme. */
export function isSafeLinkAddress(address: string): boolean {
  const trimmed = address.trim();
  if (trimmed === "") return false;
  // Browsers drop C0 controls and whitespace inside a URL before reading its
  // scheme, so test a copy with them removed.
  const forScheme = trimmed.replace(/[\u0000- \u007f]/g, "");
  return !/^(javascript|data|vbscript):/i.test(forScheme);
}
