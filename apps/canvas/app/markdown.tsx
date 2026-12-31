import type { ReactNode } from "react";

// A small Markdown reader for note bodies. It builds React elements only, so
// raw HTML stays text. Images never load; their alt text is shown instead.
// Links to notes in the map open in the canvas and only http, https and
// mailto URLs become external links.
type Follow = (target: string) => string | undefined;

const external = /^(https?:\/\/|mailto:)/i;
export function href(url: string) {
  return external.test(url) && !/[\s<>"]/.test(url) ? url : undefined;
}

function inline(text: string, follow: Follow, open: (id: string) => void) {
  const out: ReactNode[] = [];
  let i = 0,
    plain = "";
  const flush = () => {
    if (plain) out.push(plain);
    plain = "";
  };
  while (i < text.length) {
    const rest = text.slice(i);
    let m: RegExpMatchArray | null;
    if (rest[0] === "\\" && /^\\[!-/:-@[-`{-~]/.test(rest)) {
      plain += rest[1];
      i += 2;
    } else if ((m = rest.match(/^(`+)([\s\S]*?[^`])\1(?!`)/))) {
      flush();
      out.push(<code key={i}>{m[2].trim() || m[2]}</code>);
      i += m[0].length;
    } else if (
      (m = rest.match(
        /^(!?)\[((?:\\.|[^\]\\])*)\]\(\s*<?([^\s<>()]*)>?(?:\s+"[^"]*")?\s*\)/,
      ))
    ) {
      flush();
      const [all, image, label, url] = m;
      const key = i;
      i += all.length;
      if (image) {
        out.push(
          <span className="image" key={key}>
            {label || "Image"}
          </span>,
        );
        continue;
      }
      const children = inline(label, follow, open);
      const id = follow(url);
      const link = href(url);
      out.push(
        id ? (
          <button
            className="note-link"
            key={key}
            onClick={() => open(id)}
            title={"Open " + id}
          >
            {children}
          </button>
        ) : link ? (
          <a key={key} href={link} target="_blank" rel="noopener noreferrer">
            {children}
          </a>
        ) : (
          <span key={key}>{children}</span>
        ),
      );
    } else if ((m = rest.match(/^(\*\*|__)(?=\S)([\s\S]*?\S)\1/))) {
      flush();
      out.push(<strong key={i}>{inline(m[2], follow, open)}</strong>);
      i += m[0].length;
    } else if (
      (m = rest.match(/^(\*|_)(?=\S)([\s\S]*?\S)\1(?![*_])/)) &&
      (m[1] === "*" || !/\w/.test(text[i - 1] ?? ""))
    ) {
      flush();
      out.push(<em key={i}>{inline(m[2], follow, open)}</em>);
      i += m[0].length;
    } else if ((m = rest.match(/^~~(?=\S)([\s\S]*?\S)~~/))) {
      flush();
      out.push(<del key={i}>{inline(m[1], follow, open)}</del>);
      i += m[0].length;
    } else if ((m = rest.match(/^ {2,}\n|^\\\n/))) {
      flush();
      out.push(<br key={i} />);
      i += m[0].length;
    } else {
      plain += rest[0];
      i++;
    }
  }
  flush();
  return out;
}

export function Markdown({
  source,
  follow,
  open,
}: {
  source: string;
  follow: Follow;
  open: (id: string) => void;
}) {
  const lines = source.replace(/\r\n?/g, "\n").split("\n");
  const blocks: ReactNode[] = [];
  const text = (s: string) => inline(s, follow, open);
  let i = 0;
  while (i < lines.length) {
    const line = lines[i];
    const key = blocks.length;
    let m: RegExpMatchArray | null;
    if (!line.trim()) {
      i++;
    } else if ((m = line.match(/^ {0,3}(`{3,}|~{3,})(.*)$/))) {
      const fence = m[1];
      const code: string[] = [];
      i++;
      while (i < lines.length && !lines[i].trimStart().startsWith(fence))
        code.push(lines[i++]);
      i++;
      blocks.push(
        <pre key={key}>
          <code>{code.join("\n")}</code>
        </pre>,
      );
    } else if ((m = line.match(/^ {0,3}(#{1,6})\s+(.*?)(?:\s+#+)?\s*$/))) {
      // Body headings sit below the page heading in the outline.
      const Tag = ("h" + Math.min(6, m[1].length + 2)) as "h3";
      blocks.push(<Tag key={key}>{text(m[2])}</Tag>);
      i++;
    } else if (/^ {0,3}([-*_])( *\1){2,} *$/.test(line)) {
      blocks.push(<hr key={key} />);
      i++;
    } else if (/^ {0,3}>/.test(line)) {
      const quote: string[] = [];
      while (i < lines.length && /^ {0,3}>/.test(lines[i]))
        quote.push(lines[i++].replace(/^ {0,3}> ?/, ""));
      blocks.push(
        <blockquote key={key}>
          <Markdown source={quote.join("\n")} follow={follow} open={open} />
        </blockquote>,
      );
    } else if ((m = line.match(/^ {0,3}([-*+]|\d{1,9}[.)])\s+/))) {
      const ordered = /\d/.test(m[1]);
      const marker = ordered ? /^ {0,3}\d{1,9}[.)]\s+/ : /^ {0,3}[-*+]\s+/;
      const start = ordered ? parseInt(m[1]) : undefined;
      const items: string[][] = [];
      while (i < lines.length) {
        const l = lines[i];
        if (marker.test(l)) items.push([l.replace(marker, "")]);
        else if (l.trim() && /^\s{2,}/.test(l) && items.length)
          items[items.length - 1].push(l.trim());
        else if (
          l.trim() &&
          items.length &&
          !/^ {0,3}([-*+]|\d{1,9}[.)])\s+|^ {0,3}(#|>|`{3}|~{3})/.test(l) &&
          lines[i - 1].trim()
        )
          items[items.length - 1].push(l.trim());
        else break;
        i++;
      }
      const children = items.map((item, j) => {
        const task = item[0].match(/^\[([ xX])\]\s+/);
        const body = task
          ? [item[0].slice(task[0].length), ...item.slice(1)]
          : item;
        return (
          <li key={j}>
            {task && (
              <input
                type="checkbox"
                disabled
                checked={task[1] !== " "}
                aria-label={task[1] !== " " ? "Done" : "Not done"}
              />
            )}
            {text(body.join("\n"))}
          </li>
        );
      });
      blocks.push(
        ordered ? (
          <ol key={key} start={start === 1 ? undefined : start}>
            {children}
          </ol>
        ) : (
          <ul key={key}>{children}</ul>
        ),
      );
    } else {
      const para: string[] = [];
      while (
        i < lines.length &&
        lines[i].trim() &&
        !/^ {0,3}(#{1,6}\s|>|`{3}|~{3}|[-*+]\s|\d{1,9}[.)]\s)/.test(lines[i])
      )
        para.push(lines[i++].replace(/^\s+/, ""));
      blocks.push(<p key={key}>{text(para.join("\n"))}</p>);
    }
  }
  return <>{blocks}</>;
}
