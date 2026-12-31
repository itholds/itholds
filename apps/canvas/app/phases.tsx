export const phases = (
  <svg
    className="phases"
    color="#232824"
    role="img"
    aria-label="Five sketches from new Moon to full Moon"
  >
    <defs>
      <pattern
        id="hatch"
        width="4"
        height="5"
        patternUnits="userSpaceOnUse"
        patternTransform="rotate(32)"
      >
        <path d="M1 0L1.5 5" strokeWidth="2.8" />
      </pattern>
    </defs>
    <g transform="translate(560 86) rotate(-6)">
      <path fill="#faf9f4" d="M0-27C37-27 36 28 0 27C-36 27-37-27 1-27Z" />
      <path
        fill="url(#hatch)"
        d="M0-27C-37-26-36 28 0 27C35.910000000000004 26 35.910000000000004 -27 0-27Z"
      />
      <path strokeWidth="1" d="M-26 5Q-29-18-10-25M7 27Q20 24 25 12" />
    </g>
    <g transform="translate(639 83) rotate(-3)">
      <path fill="#faf9f4" d="M0-27C37-27 36 28 0 27C-36 27-37-27 1-27Z" />
      <path
        fill="url(#hatch)"
        d="M0-27C-37-26-36 28 0 27C18.62 26 18.62 -27 0-27Z"
      />
      <path strokeWidth="1" d="M-26 5Q-29-18-10-25M7 27Q20 24 25 12" />
    </g>
    <g transform="translate(718 80) rotate(0)">
      <path fill="#faf9f4" d="M0-27C37-27 36 28 0 27C-36 27-37-27 1-27Z" />
      <path
        fill="url(#hatch)"
        d="M0-27C-37-26-36 28 0 27C0.0 26 0.0 -27 0-27Z"
      />
      <path strokeWidth="1" d="M-26 5Q-29-18-10-25M7 27Q20 24 25 12" />
    </g>
    <g transform="translate(797 77) rotate(3)">
      <path fill="#faf9f4" d="M0-27C37-27 36 28 0 27C-36 27-37-27 1-27Z" />
      <path
        fill="url(#hatch)"
        d="M0-27C-37-26-36 28 0 27C-18.62 26 -18.62 -27 0-27Z"
      />
      <path strokeWidth="1" d="M-26 5Q-29-18-10-25M7 27Q20 24 25 12" />
    </g>
    <g transform="translate(876 74) rotate(6)">
      <path fill="#faf9f4" d="M0-27C37-27 36 28 0 27C-36 27-37-27 1-27Z" />
      <path
        fill="url(#hatch)"
        d="M0-27C-37-26-36 28 0 27C-35.910000000000004 26 -35.910000000000004 -27 0-27Z"
      />
      <path strokeWidth="1" d="M-26 5Q-29-18-10-25M7 27Q20 24 25 12" />
    </g>
    <path
      className="blue"
      d="M493 76l-15-4m20-7-8-12m9 36-15 4M931 62l12-6m-13 19 15 3m-20 9 9 9"
    />
  </svg>
);
