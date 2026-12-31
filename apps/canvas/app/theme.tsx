import { useEffect, useState } from "react";

export function ThemeButton() {
  const [dark, setDark] = useState<boolean>();
  useEffect(() => {
    setDark(document.documentElement.dataset.theme === "dark");
  }, []);
  function toggle() {
    document.documentElement.dataset.theme = dark ? "light" : "dark";
    setDark(!dark);
  }
  return (
    <button
      id="theme"
      hidden={dark === undefined}
      onClick={toggle}
      aria-label="Dark theme"
      aria-pressed={dark ?? false}
    >
      <svg viewBox="0 0 24 24" aria-hidden="true">
        <path
          className="moon"
          d="M20.5 14A9 9 0 0 1 10 3.5 9 9 0 1 0 20.5 14Z"
        />
        <g className="sun">
          <circle cx="12" cy="12" r="4" />
          <path d="M12 2v2m0 16v2M2 12h2m16 0h2M5 5l1.5 1.5m11 11L19 19M5 19l1.5-1.5m11-11L19 5" />
        </g>
      </svg>
    </button>
  );
}
