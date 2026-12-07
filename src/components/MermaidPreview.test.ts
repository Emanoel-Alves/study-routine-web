import { flushPromises, mount } from "@vue/test-utils";
import { afterEach, describe, expect, it, vi } from "vitest";
import MermaidPreview from "./MermaidPreview.vue";

vi.mock("mermaid", () => ({
  default: {
    initialize: vi.fn(),
    run: vi.fn().mockResolvedValue(undefined),
  },
}));

describe("MermaidPreview", () => {
  let wrapper: ReturnType<typeof mount> | undefined;

  afterEach(() => {
    wrapper?.unmount();
    wrapper = undefined;
  });

  it("opens a large accessible modal and closes it with Escape", async () => {
    wrapper = mount(MermaidPreview, {
      attachTo: document.body,
      props: {
        code: "mindmap\n  root((COBIT))",
        title: "Mapa mental: COBIT",
      },
    });

    const expandButton = wrapper.get('button[aria-haspopup="dialog"]');
    await expandButton.trigger("click");
    await flushPromises();

    const dialog = document.body.querySelector('[role="dialog"]');
    expect(dialog?.getAttribute("aria-modal")).toBe("true");
    expect(dialog?.textContent).toContain("Mapa mental: COBIT");
    expect(document.body.style.overflow).toBe("hidden");

    window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" }));
    await flushPromises();

    expect(document.body.querySelector('[role="dialog"]')).toBeNull();
    expect(document.body.style.overflow).toBe("");
    expect(expandButton.element).toBe(document.activeElement);
  });
});
