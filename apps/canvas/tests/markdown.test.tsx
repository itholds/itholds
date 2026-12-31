import { expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import { Markdown } from "../app/markdown";

const notes: Record<string, string> = { "notice.md": "notice" };
function html(source: string) {
  return renderToStaticMarkup(
    <Markdown source={source} follow={(url) => notes[url]} open={() => {}} />,
  );
}

test("renders common note Markdown", () => {
  expect(
    html("# Plan\n\nSome **bold**, *soft* and `code`.\n\n- one\n- [x] two"),
  ).toBe(
    "<h3>Plan</h3><p>Some <strong>bold</strong>, <em>soft</em> and <code>code</code>.</p>" +
      '<ul><li>one</li><li><input type="checkbox" disabled="" aria-label="Done" checked=""/>two</li></ul>',
  );
  expect(html("> quoted\n\n```\n<b>x</b>\n```")).toBe(
    "<blockquote><p>quoted</p></blockquote><pre><code>&lt;b&gt;x&lt;/b&gt;</code></pre>",
  );
});

test("keeps raw HTML as text and blocks unsafe URLs", () => {
  const out = html(
    '<img src=x onerror=alert(1)> [run](javascript:void0) [raw](data:text/html,x) [web](https://example.com/a "t") ![pic](https://example.com/p.png)',
  );
  expect(out).not.toContain("<img");
  expect(out).not.toContain('href="javascript');
  expect(out).not.toContain("data:");
  expect(out).toContain("&lt;img src=x onerror=alert(1)&gt;");
  expect(out).toContain("<span>run</span> <span>raw</span>");
  expect(out).toContain(
    '<a href="https://example.com/a" target="_blank" rel="noopener noreferrer">web</a>',
  );
  expect(out).toContain('<span class="image">pic</span>');
  expect(out).not.toContain("p.png");
});

test("links to folder notes become in-app buttons", () => {
  expect(html("See the [harbor notice](notice.md).")).toBe(
    '<p>See the <button class="note-link" title="Open notice">harbor notice</button>.</p>',
  );
  expect(html("[elsewhere](../other.md)")).toBe(
    "<p><span>elsewhere</span></p>",
  );
});
