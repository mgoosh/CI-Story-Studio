---
name: story-formats
description: "Use when building, checking or troubleshooting CI Story Studio deliverables: what each format renderer (case slide, story deck, one-pager, email, video) makes, the story.yaml options it reads, the build flags (variant, audience, theme), how to QA it, and its known limits."
---

# Story formats

Every renderer reads the tier view of one story spec (`viewFor` in `src\lib\spec.mjs`), never `story.yaml` directly, so
internal and external outputs come from the same text. Build through the main CLI so Gate A runs first and Gate B/C
vets every visible string:

```
node src/cli.mjs build <story.yaml> [--formats onepager,slide,video | all | deck,email] --tier both [--version vN] [--force] [--variant <name>] [--audience ebc|frontier|cvp] [--theme sunset|dark] [--out <dir>]
```

- The standard package is the two-page one-pager, the one-slide case study and the short video (sprint review,
  December 2026: the video and the one-pager are the standard, and the single slide stays because it is asked for
  often for EBC and Frontier Co. decks), and a build without `--formats` makes exactly that. The email and the story
  deck are built on demand (`--formats email`, `deck`, or `all`).
- Formats build tier by tier, in the order given. Put `onepager` before `email`: the email attaches the one-pager PDF
  it finds in the same version folder.
- A version can take formats one at a time (`--formats video --version v1`). `--force` rebuilds a format that is
  already in that version. Without `--version`, the build makes the next version.
- `--out <dir>` writes to a scratch folder instead of the library; use it for trial builds.
- `--changed` (for amends) rebuilds only the formats whose `story.yaml` inputs changed since their last build: the
  story sections every format reads, the format's own `formats.<key>` block, and `approvals` for external builds.
  Each build records that fingerprint in `manifest.json`; builds without one count as changed.
- `--audience` picks the angle wherever a format has an audience slot (default: the variant's audience, else EBC
  external, CVP internal). `--variant <name>` builds an audience variant of the approved story (story-intake skill).
- `--theme <name>` builds with another brand theme from `brand\tokens.json` (default: its `theme`, `sunset`). `dark`
  restyles the one-pager and the case slide; the video and the email keep the sunset art. Use it with `--out` for
  previews until leadership picks a look (ci-brand skill, Brand themes); the manifest records the theme.
- Each tier folder gets `manifest.json` (files, notes and every visible text) and `vetting-report.txt`. Any other file
  in a version folder (a hand-made copy, an export) is vetted as "not built here"; see the story-vetting skill.
- Scratch for the main CLI goes to `work\<slug>\<tier>\<format>\`.
- Without PPTX Builder (`C:\tools\pptx-builder-agent`) the case slide and story deck are skipped with a note in the
  build output, the manifest (`skipped`) and the vetting report; the other formats build and the build succeeds.
- `storyboard <story.yaml> [--tier both]` writes the video as text in seconds (narration, screens, length, the quote
  decision and editorial flags) to `work\<slug>\storyboard-<tier>.md`. Run it and clear its flags before a video build.

Typical times on this machine: case slide and deck about a minute per tier, one-pager under a minute per tier, email
seconds, video 5 to 7 minutes per tier. Tell the user before a video build.

## Renderer contract (adding a format)

`src\<format>\index.mjs` exports `build({ view, outDir, workDir, name, log, options })` and returns
`{ files: [{ path, kind, label }], texts: [{ where, text }], notes: [string] }`. `options` carries `version` and
`audience`. List every audience-visible string in `texts`, including alt text, captions and speaker notes: the gates
only check what is listed. Never put a number in renderer boilerplate; it fails number tracing. Register the format in
`FORMATS` in `src\cli.mjs`.

## Case slide (`src\deck\slide.mjs`)

- Makes `<Title> - Case slide (<tier>) vN.pptx`: one 16:9 slide that drops into an EBC, Frontier Co. or CVP deck,
  with speaker notes. It reads left to right in three numbered parts (sprint review, December 2026: not the
  text-heavy kind):
  1. **The challenge**: the first sentence of the challenge, the challenge figure the sentence does not already say,
     then a real artifact, or up to two challenge points when there is none.
  2. **What we did**: the CI methods as a path of icon badges, each with its own short line (up to four).
  3. **The impact**: the first two hero metrics, big, then the first change point ("What changed").
  The CI lesson runs as a band across the bottom; the tier marker and the Microsoft logo sit under it.
- Artifact: `formats.slide.artifact` (a media id, with `artifact_column: challenge|approach`) or, by default, the
  deck's challenge visual and then the video's artifacts in scene order: the first one with room to be seen (about
  1.15 inches tall) is shown, labeled "From the work", under the challenge or under the first three methods. Only
  media the tier may show is a candidate, so internal-only slides never reach the external slide. `artifact: false`
  shows none.
- Built through PPTX Builder (`C:\tools\pptx-builder-agent`) as a custom slide drawn by `story-deck.ts`, in
  `projects\cz-<slug>-<tier>-<version>-slide`; every box is sized in `slideData` (PowerPoint never shrinks text
  written by scripts).
- QA: `powershell -File src\qa\render-pptx.ps1 -Files "<pptx>" -OutDir work\<slug>\qa` and look at the PNG: text
  inside its box, hero numbers on one line, the artifact readable enough to recognize.

## Story deck (`src\deck`)

- Makes `<Title> - Story deck (<tier>) vN.pptx`: 8 slides (cover, challenge, before, how CI transformed, key unlocks,
  results, power of CI, close) with talk-track speaker notes. On demand: `--formats deck`.
- The CI lesson runs as a band on the close slide; the closing quote and discussion prompt shrink to make room.
- Builds through PPTX Builder in `projects\cz-<slug>-<tier>-<version>`. PPTX Builder drops notes on merge, so
  `add_notes.py` adds them afterward. `formats.deck.case_slide` and `story_deck` are no longer used (a lint note says
  so).
- QA: render as above and look at every PNG. Check that text stays inside its box, hero numbers stay on one line and
  icons differ.

## One-pager (`src\onepager`)

- Makes `<Title> - One-pager (<tier>) vN.pdf` and an editable `.pptx` with two 8.5x11 portrait slides.
  - Front: banner, title, summary, 2-3 hero metrics, challenge and approach columns, opening quote.
  - Back: headline card with "before" and "accomplished" lists, key unlocks, and the power of CI band with the
    closing quote and the CI lesson (side by side; the lesson takes the full width when there is no closing quote).
- Designed in HTML (`template\`), fitted in Chrome by `autofit.js` (each region steps its text down until it fits),
  printed to PDF, then measured and rebuilt as native PowerPoint text boxes, shapes and pictures (`html2pptx.mjs`).
- When a tier has no cleared opening quote, the quote slot shows the audience angle and ask ("What it means for you").
  Only impact and learning quotes count (every format uses the same rule, so a problem or praise quote never appears).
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
  captions at 1920x1080, 30 fps, -16 LUFS: a narrated executive cut as long as the story needs and at most 2:00
  (a simple story runs about 1:15 to 1:40), or a 1:00 to 1:30 presenter cut when the story has a recorded take.

### The video standard

One standard for every CI story video, from the external explainer references (WSJ, The Economist, TED-Ed: a human
voice over graphics and real visuals), the team's gemba-film principles and the CI team's review of the Power
Harvesting cut (December 2026: it ran two minutes, retold the kaizen, said "84 days" twice, closed on a quote that
restated the problem, and its slides were thinner than its narration):

1. **Hook first.** A question or a surprising number in the first seconds, with the label and title small on the same
   frame. Context comes after the hook, and the results answer it.
2. **Tell it once, outcome first.** Hook, the challenge, what the team did (one line), what changed, the results, an
   impact quote if there is one, the CI lesson. No line says what an earlier line said; the event gets one sentence.
3. **As long as the story needs.** No length to fill: a scene adds a sentence only when it says something new, and
   2:00 is a cap. Five strong screens beat fifteen thin ones.
4. **Every screen says what the narration says.** A card shows the point being spoken, never another point; a figure
   appears on the phrase that says it. Where the story has more to show, one screen builds with the narration (a
   method path, a Before | Now board, a results board, a before and after comparison) instead of a run of thin cards.
5. **Pace.** `formats.video.pace` picks the profile (see below). The default, `measured`, keeps each screen up long
   enough to land; `punchy` is the explainer pace for a short social cut.
6. **Real artifacts, labeled.** Slides, process maps or screenshots from the work, with a "From the work" label and a
   caption, shown while the narration is about them.
7. **Process, not people; plain, calm language** (ci-brand voice rules).
8. **Own words, with consent.** Only a quote that says what changed or what was learned (an impact or learning quote);
   a practitioner's quote, clip or presenter take follows the media consent rules below.
9. **Close on the CI lesson.**
10. **A person watches the final file** before it is shared; contact sheets are not enough.

### Narrated cut (default)

- Pipeline:
  1. The script builder writes the storyline (hook, challenge, approach, unlocks, results, quote, close). The before
     beat shows in the unlocks scene as the Before | Now board and the power of CI folds into the lesson; artifacts
     placed in `before` show in the challenge, those in `power` in the approach.
     - Challenge: its sentences in order while they add something new, up to about 48 words; a sentence that repeats
       the hook (same figures, most of the same words) is left out.
     - Approach: the first approach sentence only.
     - Unlocks: the first sentence of each unlock.
     - Results: the results summary sentences that state hero figures first (a change counts when the sentence says
       its own figure or both its before and after figures: "~22 days instead of 84 days"), then a list of the hero
       figures they leave out ("The results:" or "The results also include"), then up to about 30 words more.
     - The 2:00 cap drops the lowest-priority optional lines only when the cut would run over.
  2. The beat planner (`beats.mjs`) turns each scene into screens keyed to its narration.
  3. Kokoro narrates each line (voice `af_heart`), and Whisper checks it.
  4. The brand stage renders frame by frame in 4 parallel Chrome instances; ffmpeg mixes, levels and muxes.
  5. QA: Whisper on the final mix, loudness, pace, stills and contact sheets (a composite screen gets a second still
     once it has built).
- Hook: `formats.video.hook` (text or tier text; placeholders keep it tier-safe). Without one, the video opens on the
  challenge metric with the biggest gap internally and on a question externally; a note asks for an authored hook
  when neither fits. When the hook opens on a figure that a change metric starts from and the results never say where
  it ended up, the build notes (and the storyboard) say so.
- Screens:
  - Challenge: statement cards of what is being said (a line that opens on a lead-in such as "When demand grows," shows
    its main clause), and a stat card for a figure the narration says.
  - Approach: the method path, one screen with every CI method as a step, each lit in turn (as the narration names it
    when it names them in order) with that step's text in a card below.
  - Unlocks: the Before | Now board, a row as the narration reaches it, from `story.changes` or, without it, before
    points paired with accomplishments that share their words (a derived row shows only when the narration covers it;
    with fewer than two rows the scene shows each unlock instead).
  - Results: a comparison when a line says a change's before and after figures and a later line says the rest (two
    bars and the change as a badge), then the results board: every hero figure on one screen, each lit and counted up
    as it is said. A statement the narration says can follow.
  - A statement the narration does not say is never shown, a method it never names gets no screen of its own, and an
    artifact shows from the line that covers its caption (else after the scene's first card), never inside a building
    screen or between two figures; one with no room is left out with a note.
- Artifacts: `formats.video.artifacts: [{ media, scene }]`. Media `kind: slide` takes a `.pptx` `path` and a `slide`
  number; the slide is exported through PowerPoint and cached in `work\_media`. The usual media tier rules apply, so
  slides tagged internal never reach the external cut. Gate A cannot read text inside an image: check artifacts by eye.
- Options:
  - `formats.video.pace`: `measured` (default) or `punchy`.
    - `measured` (December 2026 sprint review: the explainer pace read as "a little too punchy" for an executive
      story): a card stays up at least about 3.5 seconds and a real artifact about 6.5 seconds, so a statement that
      would cut in sooner is left out (the narration still says it); a quote shows a sentence at a time on one side;
      lines and scenes get a little more air; dissolves are longer and icons and figures settle without overshoot.
    - `punchy`: a new card about every three seconds, for a short social or mobile cut.
  - `formats.video.voice` and `speed` (0.8 to 1.2; default 1.0).
  - `pronunciations`: written form mapped to spoken form, for a word Whisper or a listener gets wrong. Spell numbers
    out in a spoken form (`FY26: F Y twenty-six`): Gate B traces digits in the spoken narration too, so `F Y 26`
    fails as an untraced 26.
  - `clips`: media ids of `video-clip` media with `clip.in`, `clip.out` and `clip.quote` (a quote id, or the
    transcript as free text). A clip that voices a problem or praise quote is not shown.
  - `script`: authored narration per scene, used verbatim instead of the generated lines (any scene, including
    `before` and `power`).

### Presenter cut (human-led)

1. `node src/cli.mjs camera-script <story.yaml>` writes `interview\camera-script.md`: a 60 to 90 second take in five
   beats (hook, the problem, what CI did, results, the CI lesson and the ask) in wording cleared for external use, a
   do-not-say list (names and internal-only figures) and recording tips (landscape, eye level, plain background, a
   one-second pause between beats, two full takes).
2. Add the take as media (`kind: video-clip`, or `audio` for voice only) with the presenter's consent, then set
   `formats.video.presenter: { media, name, role }`. The name must be in `entities`; the external cut shows the role.
3. Build as usual. The build times each spoken sentence with Whisper (cuts snap to pauses), aligns it to a
   camera-script beat and lays out speaker, split, corner inset or full-insert frames around the cards. A sentence with
   a number outside the tier's traced set, or a name that must stay internal, is cut from picture, sound and captions
   and reported without quoting it. A voice-only take shows a waveform card.
- The presenter cut has hook, problem, approach, results and lesson scenes only; artifacts placed in other scenes are
  skipped with a note.
- QA without footage: `node src/video/cli.mjs <story.yaml> --tier internal|external --out <dir>
  --test-presenter[=audio]` builds with a synthetic take (a TTS voice reads the camera script plus one planted
  internal-only line over a test pattern); the external cut must drop the planted line.

### QA

- First, `node src/cli.mjs storyboard <story.yaml> --tier both` (seconds): clear its editorial flags in `story.yaml`.
- Standalone: `node src/video/cli.mjs <story.yaml> --tier internal|external --out <dir> [--shots-only] [--no-asr]
  [--no-captions] [--test-clip] [--test-presenter[=audio]]`. `--shots-only` makes the script, narration, stills and
  contact sheets in about a minute, with pace estimated from the stills; review those before a full render.
- Look at `work\<slug>\<tier>\video\sheets\sheet-*.png` and read `qa.json`. Pace targets come from the profile:
  `measured` at least 5 picture changes a minute and no hold over 20 seconds (a quote shown a sentence at a time
  changes text but barely the frame, and a board that builds row by row changes it less than a new card),
  `punchy` at least 15 and no hold over 10
  (measured on the clean MP4: 1 frame a second at 43x24 grayscale, a mean difference over 8 counts as a change, and a
  run of changed seconds counts once, since a dissolve can straddle two samples). On that measure the Agents, Unlocked
  v3 cut (punchy) changed 14.4 times a minute; the measured cut of the same story about 10.6, and the storyline
  Power Harvesting cut about 11. Other targets: no
  narration line above 0.10 WER; final-mix content-word error under 8%; loudness within 1 LU of -16.
- Limits:
  - Kokoro speaks about 150 to 160 words a minute; a story that would run over 2:00 drops its lowest-priority
    optional lines (the notes list them).
  - Scenes show at most 4 points or cards, 6 methods, 4 Before | Now rows and 3 metrics.
  - At the measured pace a dropped statement leaves the card before it up while the narration moves on, so a card
    can stay on a point for a sentence after it.
  - Deriving Before | Now rows matches words, so it misses pairs worded differently: write `story.changes`.
  - A method path lights its steps evenly when the narration does not name them in order.
  - A generated question hook needs a "because" or ", so" clause in the challenge; otherwise set
    `formats.video.hook`.
  - Captions repeat the quote text shown on the quote card.
  - A clip with a free-text transcript is genericized through the entity map, but vet its captions by hand.
  - Presenter timing uses Whisper sentence timestamps, not word timing, and has been tested only on synthetic takes.
    Spelled-out numbers in a take are checked as whole numbers, not ordinals or decimals.

## Media and consent (all formats)

External outputs use a person's photo, clip or audio only with `consent: granted`, and other media only with
`granted` or `not-needed`. A clip that voices a quote is only as cleared as that quote, and a presenter take is the
presenter's likeness, so the external cut needs their consent too. Declined media appears in no output. Gate A warns
when media is left out of a tier, with the reason.
