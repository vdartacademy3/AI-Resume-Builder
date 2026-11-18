import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { Markdown } from "./Markdown";

describe("Markdown", () => {
  it("renders lists, emphasis, code and safe links", () => {
    const { container } = render(
      <Markdown
        text={[
          "## Tips",
          "Use **strong verbs** and `metrics`.",
          "- First",
          "- Second",
          "1. One",
          "2. Two",
          "```python",
          "print('hi')",
          "```",
          "[Docs](https://example.com) and [bad](javascript:alert(1))",
        ].join("\n")}
      />,
    );
    expect(screen.getByRole("heading", { name: "Tips" })).toBeTruthy();
    expect(container.querySelector("strong")?.textContent).toBe("strong verbs");
    expect(container.querySelectorAll("ul li")).toHaveLength(2);
    expect(container.querySelectorAll("ol li")).toHaveLength(2);
    expect(container.querySelector("pre code")?.textContent).toBe("print('hi')");
    const links = container.querySelectorAll("a");
    expect(links).toHaveLength(1);
    expect(links[0].getAttribute("href")).toBe("https://example.com");
  });

  it("never renders raw HTML", () => {
    const { container } = render(<Markdown text={'<img src=x onerror="alert(1)">'} />);
    expect(container.querySelector("img")).toBeNull();
  });

  it("handles an unfinished code block while streaming", () => {
    const { container } = render(<Markdown text={"```js\nconst a = 1;"} />);
    expect(container.querySelector("pre code")?.textContent).toBe("const a = 1;");
  });
});
