---
name: story-formats
description: "Use when building, checking or troubleshooting CI Story Studio deliverables: what each format renderer (deck, one-pager, email, video) makes, the story.yaml options it reads, how to QA it, and its known limits."
---

# Story formats

Every renderer reads the tier view of one story spec (`viewFor` in `src\lib\spec.mjs`), never `story.yaml` directly, so
internal and external outputs come from the same text. Build through the main CLI so Gate A runs first and Gate B/C
vets every visible string:

```
node src/cli.mjs build <story.yaml> --formats deck,onepager,email,video --tier both [--version vN] [--force] [--audience ebc|frontier|cvp] [--out <dir>]
```

- Formats build tier by tier, in the order given. Put `onepager` before `email`: the email attaches the one-pager PDF
  it finds in the same version folder.
- A version can take formats one at a time (`--formats video --version v1`). `--force` rebuilds a format that is
  already in that version. Without `--version`, the build makes the next version.
- `--out <dir>` writes to a scratch folder instead of the library; use it for trial builds.
- `--changed` (for amends) rebuilds only the formats whose `story.yaml` inputs changed since their last build: the
  story sections every format reads, the format's own `formats.<key>` block, and `approvals` for external builds.
  Each build records that fingerprint in `manifest.json`; builds without one count as changed.
- `--audience` picks the angle wherever a format has an audience slot (default: EBC external, CVP internal).
- Each tier folder gets `manifest.json` (files, notes and every visible text) and `vetting-report.txt`. Any other file
  in a version folder (a hand-made copy, an export) is vetted as "not built here"; see the story-vetting skill.
- Scratch for the main CLI goes to `work\<slug>\<tier>\<format>\`.

Typical times on this machine: deck about a minute per tier, one-pager under a minute per tier, email seconds, video
5 to 7 minutes per tier. Tell the user before a video build.

## Renderer contract (adding a format)

`src\<format>\index.mjs` exports `build({ view, outDir, workDir, name, log, options })` and returns
`{ files: [{ path, kind, label }], texts: [{ where, text }], notes: [string] }`. `options` carries `version` and
`audience`. List every audience-visible string in `texts`, including alt text, captions and speaker notes: the gates
only check what is listed. Never put a number in renderer boilerplate; it fails number tracing. Register the format in
`FORMATS` in `src\cli.mjs`.

## Deck (`src\deck`)

- Makes `<Title> - Case slide (<tier>) vN.pptx`, the one-slide EBC case slide from PPTX Builder template
  `ebc-case-slide`, and `<Title> - Story deck (<tier>) vN.pptx`: 8 slides (cover, challenge, before, how CI
  transformed, key unlocks, results, power of CI, close) with talk-track speaker notes.
- The CI lesson (`story.lesson`) runs under the case slide title (a build override, `ci-lesson`, so the shared
  template stays unchanged) and as a band on the close slide; the closing quote and discussion prompt shrink to make
  room. Both slides' speaker notes carry it.
- Builds through PPTX Builder (`C:\tools\pptx-builder-agent`) in `projects\cz-<slug>-<tier>-<version>`. PPTX Builder
  drops notes on merge, so `add_notes.py` adds them afterward.
- Options: `formats.deck.case_slide` and `story_deck` (both default true); `challenge_visual` (media id for the case
  slide's challenge panel, otherwise the panel shows challenge stats).
- QA: `powershell -File src\qa\render-pptx.ps1 -Files "<pptx>" -OutDir work\<slug>\qa` and look at every PNG. Check
  that text stays inside its box (PowerPoint never shrinks text written by scripts), hero numbers stay on one line and
  icons differ.
- Limits: the case slide takes 4 CI methods and 2 metrics; icons are pre-colored SVG copies.

## One-pager (`src\onepager`)

- Makes `<Title> - One-pager (<tier>) vN.pdf` and an editable `.pptx` with two 8.5x11 portrait slides.
  - Front: banner, title, summary, 2-3 hero metrics, challenge and approach columns, opening quote.
  - Back: headline card with "before" and "accomplished" lists, key unlocks, and the power of CI band with the
    closing quote and the CI lesson (side by side; the lesson takes the full width when there is no closing quote).
- Designed in HTML (`template\`), fitted in Chrome by `autofit.js` (each region steps its text down until it fits),
  printed to PDF, then measured and rebuilt as native PowerPoint text boxes, shapes and pictures (`html2pptx.mjs`).
- When a tier has no cleared opening quote, the quote slot shows the audience angle and ask ("What it means for you").
- Options: `formats.one_pager.quote_photo` (media id), `back_quote` (quote id), `accent_heading`.
- QA: `node src/onepager/cli.mjs <story.yaml> --tier both --out work\<slug>\onepager-test --qa` renders the PPTX
  through PowerPoint and compares line wraps with Chrome. Look at `work\<slug>\onepager\<tier>\compare-page-*.png`.
- Build notes: "Fit" names regions that were stepped down; "Does not fit" means shorten that field; "Sparse" means the
  front columns end more than 1.5in above the quote slot (add a sentence, for example an external-only tiered line).
- Limits: PPTX text has fixed sizes, icons and gradients are pictures, and full fidelity needs Segoe Sans Text and
  Display in the Office cloud-font cache (otherwise HTML and PDF fall back to Segoe UI and a note says so).

## Email (`src\email`)

- Makes `<Title> - Email (<tier>) vN - <variant>.eml`, which Outlook opens as an unsent draft with inline images, and
  a `.html` preview. Variants: `cvp-fyi` (internal) and `ebc-followup` (external); override with
  `formats.email.variants`. The CI lesson comes after the audience angle, before what's next.
- Attaches the one-pager PDF from the same version folder when one is there. After adding a one-pager to a version,
  rebuild the email with `--force`.
- Links: `formats.email.video_url`, `one_pager_url` and `deck_url`. Upload the MP4 to Stream or SharePoint, add its
  link, then rebuild the email. `from_name` and `to` prefill the draft.
- QA: open the `.html` in a browser and the `.eml` in Outlook; check the links and the attachment.
- Limits: Outlook-safe layout (600px tables, inline CSS), so the design stays simpler than the one-pager.

## Video (`src\video`)

- Makes `<Title> - Video (<tier>) vN.mp4` with burned-in captions, a `(no captions).mp4`, and `.srt` and `.vtt`
  captions: a 1:45 to 2:15 executive cut at 1920x1080, 30 fps, -16 LUFS.
- Pipeline:
  1. The script builder picks narration lines in CI scene order (title, challenge, before, approach, unlocks, results,
     quote, power, close) and enforces the time budget on measured audio.
  2. Kokoro narrates each line (voice `af_heart`), and Whisper checks it.
  3. The brand stage renders frame by frame in 4 parallel Chrome instances.
  4. ffmpeg mixes, levels and muxes.
  5. Whisper checks the final mix, and the build writes stills and contact sheets.
- Options:
  - `formats.video.voice` and `speed` (0.8 to 1.2).
  - `pronunciations`: written form mapped to spoken form, for a word Whisper or a listener gets wrong.
  - `clips`: media ids of `video-clip` media with `clip.in`, `clip.out` and `clip.quote` (a quote id, or the
    transcript as free text).
  - `script`: authored narration per scene, used verbatim instead of the generated lines.
- Standalone: `node src/video/cli.mjs <story.yaml> --tier internal|external --out <dir> [--shots-only] [--no-asr]
  [--no-captions]`. `--shots-only` makes the script, narration, stills and contact sheets in about a minute; review
  those before a full render.
- QA: look at `work\<slug>\<tier>\video\sheets\sheet-*.png` and read `qa.json`. Targets: no narration line above 0.10
  WER, final-mix content-word error under 8%, loudness within 1 LU of -16.
- Limits:
  - Kokoro speaks about 150 to 160 words a minute, so dense stories drop optional lines; the notes list them, and
    they stay on screen.
  - Scenes show at most 4 points or cards, 6 methods and 3 metrics.
  - Captions repeat the quote text shown on the quote card.
  - A clip with a free-text transcript is genericized through the entity map, but vet its captions by hand.

## Media and consent (all formats)

External outputs use a person's photo, clip or audio only with `consent: granted`, and other media only with
`granted` or `not-needed`. A clip that voices a quote is only as cleared as that quote. Declined media appears in no
output. Gate A warns when media is left out of a tier, with the reason.
