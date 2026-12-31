// Lacuna's rubber stamps, inked. Shape, frame and the full word carry the label together, never colour alone
// (Idris, 31 Dec): Documented = a double frame; Proposed = a dashed, rounded frame; Disputed = a frame split by a
// fault that bites in from top and bottom and offsets the right half, never crossing the word; No evidence = an oval
// with "searched · nothing found" under the word, so it reads as a search result and never as "false".
(() => {
  "use strict";
  const WORD = { documented: "Documented", proposed: "Proposed", disputed: "Disputed", none: "No evidence" };
  let n = 0;
  window.LacunaStamp = (label) => {
    const id = "ink" + ++n, word = WORD[label];
    const shape = {
      documented: `<rect x="5" y="5" width="250" height="70" rx="3"/><rect x="11" y="11" width="238" height="58" rx="2" stroke-width="2"/>`,
      proposed: `<rect x="6" y="6" width="248" height="68" rx="18" stroke-dasharray="14 7"/>`,
      disputed: `<path d="M126 5 H6 V75 H122 M126 5 L131 13 L127 19"/><path d="M122 75 L118 68 L123 62"/><path d="M136 8 H254 V78 H132 M136 8 L131 15 L135 20 M132 78 L128 71 L133 65" />
                 <path d="M12 11 H122 M12 11 V69 H118 M140 14 H248 V72 H136" stroke-width="2"/>`,
      none: `<ellipse cx="130" cy="40" rx="124" ry="35"/><ellipse cx="130" cy="40" rx="116" ry="28" stroke-width="2"/>`,
    }[label];
    const text = label === "none"
      ? `<text x="130" y="43" text-anchor="middle" fill="currentColor" stroke="none" font-size="24" textLength="176" lengthAdjust="spacingAndGlyphs">NO EVIDENCE</text><text x="130" y="58" text-anchor="middle" fill="currentColor" stroke="none" font-size="8.5" textLength="132" lengthAdjust="spacingAndGlyphs">SEARCHED · NOTHING FOUND</text>`
      : `<text x="130" y="${label === "disputed" ? 53 : 51}" text-anchor="middle" fill="currentColor" stroke="none" font-size="31" textLength="${{ documented: 206, proposed: 176, disputed: 172 }[label]}" lengthAdjust="spacingAndGlyphs">${word.toUpperCase()}</text>`;
    return `<svg class="stamp-ink" viewBox="0 0 260 82" role="img" aria-label="Stamped: ${word}">
      <defs><filter id="${id}" x="-5%" y="-10%" width="110%" height="120%"><feTurbulence type="fractalNoise" baseFrequency=".9" numOctaves="2" seed="${n * 7}" result="n"/>
        <feColorMatrix in="n" type="matrix" values="0 0 0 0 0  0 0 0 0 0  0 0 0 0 0  0 0 0 -2.6 2.05" result="holes"/>
        <feTurbulence type="fractalNoise" baseFrequency=".035" numOctaves="2" seed="${n * 13}" result="p"/><feColorMatrix in="p" type="matrix" values="0 0 0 0 0  0 0 0 0 0  0 0 0 0 0  0 0 0 -1.5 1.45" result="press"/>
        <feComposite in="SourceGraphic" in2="holes" operator="in" result="a"/><feComposite in="a" in2="press" operator="in" result="b"/>
        <feDisplacementMap in="b" in2="n" scale="2.2"/></filter></defs>
      <g filter="url(#${id})" fill="none" stroke="currentColor" stroke-width="4.6" stroke-linejoin="round">${shape}${text}</g></svg>`;
  };
})();
