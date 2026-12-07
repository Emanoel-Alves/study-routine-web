import DOMPurify from "dompurify";
import { marked } from "marked";

const allowedTags = [
  "a",
  "blockquote",
  "br",
  "code",
  "del",
  "em",
  "h1",
  "h2",
  "h3",
  "h4",
  "h5",
  "h6",
  "hr",
  "li",
  "ol",
  "p",
  "pre",
  "strong",
  "table",
  "tbody",
  "td",
  "th",
  "thead",
  "tr",
  "ul",
];

export function renderMarkdown(value: string): string {
  const html = marked.parse(value, {
    async: false,
    breaks: true,
    gfm: true,
  });
  return DOMPurify.sanitize(html, {
    ALLOWED_ATTR: ["href", "title"],
    ALLOWED_TAGS: allowedTags,
    ALLOW_DATA_ATTR: false,
  });
}

export function markdownToPlainText(value: string): string {
  const container = document.createElement("div");
  container.innerHTML = renderMarkdown(value);
  return (container.innerText || container.textContent || value)
    .replace(/\u00a0/g, " ")
    .trim();
}
