import { useEffect, useRef, useState } from "react";
import type { Folder, Proposal } from "../folder/storage";

// Show agent text literally, including terminal controls and bidi overrides.
export function visible(text: string) {
  return text
    .replaceAll("\\", "\\\\")
    .replace(/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/gu, (c) =>
      c === "\n" ? c : "\\u{" + c.codePointAt(0)!.toString(16) + "}",
    );
}

const counts = [
  ["holds", "Holds"],
  ["conflicts", "Conflict"],
  ["doesntHold", "Doesn't hold"],
  ["gaps", "Gap"],
] as const;

export function ProposalReview({
  folder,
  close,
}: {
  folder: Folder;
  close: () => void;
}) {
  const [token, setToken] = useState("");
  const [proposal, setProposal] = useState<Proposal>();
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    if (proposal) heading.current?.focus();
  }, [proposal]);
  async function run(task: () => Promise<void>) {
    setBusy(true);
    setError("");
    try {
      await task();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Request failed.");
    } finally {
      setBusy(false);
    }
  }
  const decide = (accept: boolean) =>
    run(async () => {
      try {
        await folder.decide(proposal!, accept);
      } finally {
        // Every decision consumes the review, including a refused accept.
        setProposal(undefined);
      }
      close();
    });
  if (!proposal)
    return (
      <form
        className="proposal"
        onSubmit={(e) => {
          e.preventDefault();
          void run(async () => {
            setProposal(await folder.propose(token));
            setToken("");
          });
        }}
      >
        <p>
          Paste a token from an agent running <code>itholds-mcp --propose</code>.
          Nothing changes until you accept. Keep this page and its link away
          from the agent.
        </p>
        <label htmlFor="proposal-token">Proposal token</label>
        <textarea
          id="proposal-token"
          value={token}
          onChange={(e) => setToken(e.target.value)}
          required
          rows={4}
          spellCheck={false}
          autoComplete="off"
        />
        {error && <p role="alert">{error}</p>}
        <button className="primary" disabled={busy || !token.trim()}>
          Preview changes
        </button>
      </form>
    );
  const lines = visible(proposal.diff).split("\n");
  if (lines.at(-1) === "") lines.pop();
  const clean = folder.clean;
  return (
    <div className="proposal">
      <h3 ref={heading} tabIndex={-1}>
        Agent proposal · {visible(proposal.file)}
      </h3>
      <p>
        Untrusted content. Check the file, the changed lines and the verdicts
        before accepting.
      </p>
      <pre className="diff" aria-label="Changes to the file" tabIndex={0}>
        {lines.map((line, i) => (
          <span
            key={i}
            data-kind={
              i < 3
                ? "meta"
                : line[0] === "+"
                  ? "add"
                  : line[0] === "-"
                    ? "remove"
                    : undefined
            }
          >
            {line + "\n"}
          </span>
        ))}
      </pre>
      <h4>Verdict changes</h4>
      {proposal.verdicts.length ? (
        <ul className="verdicts">
          {proposal.verdicts.map((v) => (
            <li key={v.id}>
              <strong>{visible(v.id)}</strong> {v.before ?? "new"} →{" "}
              <span data-state={v.after ?? undefined}>{v.after ?? "removed"}</span>
            </li>
          ))}
        </ul>
      ) : (
        <p>No claim changes state.</p>
      )}
      <table className="totals">
        <caption className="sr-only">Folder totals before and after</caption>
        <thead>
          <tr>
            <th scope="col">State</th>
            <th scope="col">Before</th>
            <th scope="col">After</th>
          </tr>
        </thead>
        <tbody>
          {counts.map(([key, label]) => (
            <tr key={key}>
              <th scope="row">{label}</th>
              <td>{proposal.before.summary[key]}</td>
              <td>{proposal.after.summary[key]}</td>
            </tr>
          ))}
        </tbody>
      </table>
      {!clean && (
        <p role="alert">
          Save or export your unsaved edits before accepting. Your draft stays
          untouched.
        </p>
      )}
      {error && <p role="alert">{error}</p>}
      <div className="decision">
        <button disabled={busy} onClick={() => void decide(false)}>
          Reject
        </button>
        <button
          className="primary"
          disabled={busy || !clean}
          onClick={() => void decide(true)}
        >
          Accept and write {visible(proposal.file)}
        </button>
      </div>
    </div>
  );
}
