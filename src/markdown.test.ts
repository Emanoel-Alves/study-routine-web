import { describe, expect, it } from "vitest";
import { renderMarkdown } from "./markdown";

describe("Markdown renderer", () => {
  it("renders common Markdown formatting and lists", () => {
    const html = renderMarkdown(
      "# Título\n\n**Destaque** e *ênfase*.\n\n- Primeiro item\n- Segundo item",
    );

    expect(html).toContain("<h1>Título</h1>");
    expect(html).toContain("<strong>Destaque</strong>");
    expect(html).toContain("<em>ênfase</em>");
    expect(html).toContain("<li>Primeiro item</li>");
  });

  it("removes unsafe HTML and link protocols", () => {
    const html = renderMarkdown(
      '<img src="https://example.com/image.png" onerror="alert(1)"> <a href="javascript:alert(1)">link</a>',
    );

    expect(html).not.toContain("<img");
    expect(html).not.toContain("onerror");
    expect(html).not.toContain("javascript:");
  });
});
