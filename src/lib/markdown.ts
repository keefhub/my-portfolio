import { unified } from "unified";
import remarkParse from "remark-parse";
import remarkGfm from "remark-gfm";
import remarkRehype from "remark-rehype";
import rehypeRaw from "rehype-raw";
import rehypeStringify from "rehype-stringify";
import rehypeSlug from "rehype-slug";
import rehypeAutolinkHeadings from "rehype-autolink-headings";
import rehypeHighlight from "rehype-highlight";

type HastNode = {
  type: string;
  tagName?: string;
  properties?: Record<string, unknown>;
  children?: HastNode[];
};

function hasTableScrollClass(el: HastNode): boolean {
  const cls = el.properties?.className;
  if (Array.isArray(cls)) return cls.includes("table-scroll");
  return typeof cls === "string" && cls.split(/\s+/).includes("table-scroll");
}

/**
 * Wrap every table in div.table-scroll so a wide table scrolls in its own box.
 * Walks the whole tree, so tables from raw HTML and nested ones are wrapped too.
 */
function rehypeWrapTables() {
  const walk = (parent: HastNode) => {
    const kids = parent.children;
    if (!kids) return;
    const insideWrapper =
      parent.type === "element" &&
      parent.tagName === "div" &&
      hasTableScrollClass(parent);
    for (let i = 0; i < kids.length; i++) {
      const el = kids[i];
      walk(el);
      if (el.type === "element" && el.tagName === "table" && !insideWrapper) {
        kids[i] = {
          type: "element",
          tagName: "div",
          properties: { className: ["table-scroll"] },
          children: [el],
        };
      }
    }
  };
  return (tree: HastNode) => {
    walk(tree);
  };
}

/**
 * Convert raw markdown string to HTML.
 * Includes GFM (tables, strikethrough), syntax highlighting,
 * and auto-linked heading anchors.
 *
 * Raw HTML in posts is parsed by rehype-raw rather than passed through as
 * opaque strings, so embedded markup is real elements the later plugins can
 * see. Post content is authored in this repo and trusted; if untrusted
 * markdown is ever rendered here, add rehype-sanitize after rehype-raw.
 */
export async function markdownToHtml(markdown: string): Promise<string> {
  const result = await unified()
    .use(remarkParse)
    .use(remarkGfm)
    .use(remarkRehype, { allowDangerousHtml: true })
    .use(rehypeRaw)
    .use(rehypeWrapTables)
    .use(rehypeSlug)
    .use(rehypeAutolinkHeadings, {
      // "append" leaves the heading text as plain text and adds a discreet
      // anchor. "wrap" turned every heading into an unmarked link.
      behavior: "append",
      properties: {
        className: "heading-anchor",
        ariaLabel: "Link to this section",
      },
      content: { type: "text", value: "#" },
    })
    .use(rehypeHighlight, { detect: true })
    .use(rehypeStringify, { allowDangerousHtml: true })
    .process(markdown);

  return String(result);
}
