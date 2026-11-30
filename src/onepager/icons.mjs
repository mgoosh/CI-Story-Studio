// Line icons for the back-page tiles: one per unlock kind and CI method. Dark strokes with one accent, in the spirit of
// the CI Case Study template's tile icons. 24x24 viewBox, rasterized into the PPTX (icons only, never text).
const D = '#2F2F2F'
const A = '#C03BC4'
const s = (color, d, extra = '') => `<path d="${d}" fill="none" stroke="${color}" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"${extra}/>`

const sparkle = s(A, 'M10 3.5l1.7 4.6 4.6 1.7-4.6 1.7L10 16.1l-1.7-4.6-4.6-1.7 4.6-1.7z') + s(D, 'M17.6 13.6l.9 2.3 2.3.9-2.3.9-.9 2.3-.9-2.3-2.3-.9 2.3-.9z')

const PATHS = {
  ai: sparkle,
  'ai-prototyping': sparkle + s(D, 'M3.5 20.5h7'),
  automation: s(D, 'M19.2 12a7.2 7.2 0 0 1-12.6 4.8') + s(D, 'M4.8 12a7.2 7.2 0 0 1 12.6-4.8') + s(A, 'M17.6 3.6v3.8h-3.8') + s(A, 'M6.4 20.4v-3.8h3.8'),
  policy: s(D, 'M6.5 3h7.5l4 4v14h-11.5z') + s(D, 'M14 3v4h4') + s(A, 'M9.5 12h6M9.5 15h6M9.5 18h3.5'),
  process: `<rect x="2.8" y="8.8" width="5.2" height="6.4" rx="1.2" fill="none" stroke="${D}" stroke-width="1.6"/><rect x="16" y="8.8" width="5.2" height="6.4" rx="1.2" fill="none" stroke="${D}" stroke-width="1.6"/>${s(A, 'M8 12h8M13.3 9.4L16 12l-2.7 2.6')}`,
  decision: s(D, 'M12 2.8l5.2 5.2-5.2 5.2-5.2-5.2z') + s(A, 'M12 13.2v3.3M12 16.5l-5 4.2M12 16.5l5 4.2'),
  tooling: s(D, 'M14.8 5.2a4.3 4.3 0 0 0-5.6 5.6l-5.9 5.9a1.6 1.6 0 0 0 2.3 2.3l5.9-5.9a4.3 4.3 0 0 0 5.6-5.6l-2.6 2.6-2.5-.6-.6-2.5z') + s(A, 'M5.6 18.4h0'),
  gemba: s(D, 'M2.5 12s3.5-6 9.5-6 9.5 6 9.5 6-3.5 6-9.5 6-9.5-6-9.5-6z') + `<circle cx="12" cy="12" r="2.8" fill="none" stroke="${A}" stroke-width="1.6"/>`,
  vsm: `<rect x="2.6" y="4.6" width="5" height="5" rx="1" fill="none" stroke="${D}" stroke-width="1.6"/><rect x="9.5" y="4.6" width="5" height="5" rx="1" fill="none" stroke="${D}" stroke-width="1.6"/><rect x="16.4" y="4.6" width="5" height="5" rx="1" fill="none" stroke="${D}" stroke-width="1.6"/>${s(A, 'M3 15h18M3 19h7.5M13.5 19H21')}`,
  bowler: s(D, 'M3.5 20.5h17') + s(A, 'M7 16.5v-4M12 16.5V7M17 16.5V10', ' stroke-width="2.2"'),
  kaizen: s(D, 'M19.8 12a7.8 7.8 0 1 1-2.3-5.5') + s(A, 'M19.8 3.8v4.4h-4.4'),
  'problem-solving': `<circle cx="10.5" cy="10.5" r="6" fill="none" stroke="${D}" stroke-width="1.6"/>${s(A, 'M15 15l5.5 5.5')}`,
  'impact-effort': `<rect x="3.5" y="3.5" width="17" height="17" rx="1.6" fill="none" stroke="${D}" stroke-width="1.6"/>${s(D, 'M12 3.5v17M3.5 12h17')}<rect x="14" y="5.5" width="4.5" height="4.5" rx=".6" fill="${A}"/>`,
  experiment: s(D, 'M9 3h6M10 3v6.2L4.6 18.6A1.6 1.6 0 0 0 6 21h12a1.6 1.6 0 0 0 1.4-2.4L14 9.2V3') + s(A, 'M7.4 15.2h9.2'),
  sustainment: s(D, 'M12 3l7 3v5.2c0 4.4-3 8.1-7 9.8-4-1.7-7-5.4-7-9.8V6z') + s(A, 'M8.8 12.2l2.2 2.2 4.4-4.6'),
  key: `<circle cx="7.5" cy="12" r="3.8" fill="none" stroke="${A}" stroke-width="1.6"/>${s(D, 'M11.3 12H21M18 12v3M15 12v2.2')}`,
  people: `<circle cx="9" cy="8.2" r="3" fill="none" stroke="${D}" stroke-width="1.6"/>${s(D, 'M3.5 19.5c0-3.3 2.5-5.6 5.5-5.6s5.5 2.3 5.5 5.6')}<circle cx="17" cy="9.2" r="2.3" fill="none" stroke="${A}" stroke-width="1.6"/>${s(A, 'M15.6 14.2c2.7-.3 5 1.7 5 4.8')}`,
}

// When two items share a kind, later ones take the next unused alternate so every tile has its own icon.
const ALTERNATES = { policy: ['key', 'people', 'sustainment'], ai: ['ai-prototyping', 'automation'], process: ['vsm', 'decision'], automation: ['ai', 'tooling'], decision: ['impact-effort', 'bowler'], tooling: ['automation', 'experiment'] }

/** Icon kinds for a list of items, swapping repeats for alternates. */
export function distinctKinds(kinds) {
  const used = new Set()
  return kinds.map((k) => {
    const pick = [k, ...(ALTERNATES[k] ?? [])].find((c) => PATHS[c] && !used.has(c)) ?? k
    used.add(pick)
    return pick
  })
}

/** Inline SVG markup for an icon (falls back to the process icon). */
export function iconSvg(kind, attrs = '') {
  return `<svg viewBox="0 0 24 24" xmlns="http://www.w3.org/2000/svg"${attrs ? ` ${attrs}` : ''}>${PATHS[kind] ?? PATHS.process}</svg>`
}

export const ICON_KINDS = Object.keys(PATHS)
