---
name: story-intake
description: "Use when starting or updating a CI Story Studio story spec (story.yaml): gathering sources, extracting text, researching outcomes with Work IQ, writing the spec so every number traces to a source and every name can be genericized, and preparing the Gate A review and practitioner interview."
---

# Story intake: from sources to a Gate A-ready story.yaml

Run every command from `C:\tools\ci-story-studio`. Stories live in the OneDrive library
(`...\CI Central - CI Education (Roadshows & Marketing Materials)\Customer Zero AI Agent\stories\<slug>\`).
Scratch text goes to `C:\tools\ci-story-studio\work\<slug>\`, never OneDrive.

## 1. Start the story

- `node src/cli.mjs new <slug>` creates the story folder from `templates/story.template.yaml`.
- Ask the user for the source material: report-out decks, charters, event summaries (CI Central Event Repository),
  existing case studies (`Case Studies\00 - Reference`), transcripts (.docx, .vtt), dashboards, and who the practitioner
  and sponsor are.

## 2. Extract and research

- `node src/cli.mjs extract "<file or folder>" ... --slug <slug>` writes plain text per source. MIP-encrypted Office
  files are read through the user's own Office. Read the extracted text with the view tool.
- Use Work IQ (`workiq/ask_work_iq`) for what files do not hold: latest outcomes after the source decks were written,
  status of fixes, bowler or KPI updates, existing collateral (to avoid conflicting claims), sponsors. Ask for exact
  numbers with dates and the source title for each, and whether each is a plan or a measured result. Save long answers
  under `work\<slug>\sources\` (they arrive as one JSON line; parse it first).
- Treat Work IQ answers as leads: record the underlying document as the source, not Work IQ itself.
- Weigh sources by what they prove, not by how many there are (December 2026: a folder full of kaizen material made
  the Power Harvesting video retell the event). Charters, agendas, kickoff decks and wall photos explain the event;
  the story is what changed and what it achieved, so look for results in close-out decks, bowlers, monthly or
  sustainment reviews and the owner's updates, and give the event one sentence.

## 3. Write story.yaml

- Name the engagement and its owner: `meta.engagement` (as in the CI Event Repository) and `meta.engagement_owner`, the
  person who led the engagement (usually the CI practitioner who ran it). Gate A is their approval, so add them to
  `entities` too. `new` refuses a second story for an engagement that already has one: tell it to another audience
  with a variant instead (step 5).
- Follow the nine beats in the ci-brand skill. Write for the ear and the eye: concrete, active, no filler.
- Credit the team: CI facilitated, the team redesigned and delivered. Gate A warns when a sentence makes CI the doer
  of the team's work ("the CI team redesigned...") and on phrasing that reads as machine-written ("side quest").
- Numbers: every figure in narrative text is a `{{metric-id}}` placeholder. Each metric has `source` (`ref` plus
  `locator`), `confidence` (verified, reported, estimate) and an `external` block: `allowed`, a rounded `display`, an
  optional `label`, and a `fallback` phrase used when the metric is withheld (written so the sentence still reads, for
  example "most" or "about a month"). Cost figures get `is_cost: true` and never go external.
- Other numbers in text (years, limits like "10 people") need an `allowed_numbers` entry with a source; mark internal-only
  ones `external: false`.
- Lines that must stay internal (customer telemetry, named sponsors, CISO and CELA) are `{ text: ..., tiers: [internal] }`.
- Names: add every person, team, codename, internal system and org acronym that appears to `entities` with its external
  wording. Write narrative so replacements read naturally ("the onboarding redesign", "a Customer Zero program lead").
- Quotes: verbatim from the source, punctuation tidied (no em dashes). Record `consent` (internal and external) and set
  `edited: true` if wording was tightened. Never quote jokes about religion, politics or named executives' mistakes.
- What a quote is for (December 2026 feedback from the CI team: "the quote always needs to be about the learning or
  the process improvement, the change"): set `purpose` on every quote.
  - `impact`: what changed or what it meant ("We stopped asking partners for the same document four times").
  - `learning`: an insight another team can use ("Throwing AI on top of a legacy process won't get you the value").
  - `problem`: the pain before, or a question that framed it ("Why do we wait for a region to get escalated?").
  - `praise`: thanks or recognition ("Great job, team", "The v-team did all the hard work").
  Only impact and learning quotes appear, in every format; problem and praise quotes stay in the spec as context. A
  question is a problem quote, not a testimonial. If no quote says what changed, look before giving up: sponsor and
  stakeholder replies to the close-out or results email, monthly or sustainment review notes, Teams or Viva posts
  after the results landed, the practitioner interview ("In their words" questions in the interview guide). Ask Work IQ
  for exact words, for example: "Find statements from <sponsor or team> after <month year> about what changed or what
  the <engagement> achieved (not thanks or praise). Quote them word for word with the speaker, date and source."
  If none qualifies, run without a quote: the one-pager shows the audience angle, the video and email skip it. Never
  invent, paraphrase or stitch together a quote.
- The approach (`story.approach.summary`): the video narrates only its first sentence, so that sentence says what the
  team did and found ("In a kaizen CI facilitated, people from every phase mapped the response end to end and traced
  each wait to its root cause"), not the event's date, length, headcount or agenda (Gate A warns). Put those details
  in later sentences; the one-pager prints them all.
- What changed (`story.changes`, for the video): two to four before and now pairs, each side 10 words or fewer
  ("Every over-allocation waited for its own approval" and "One standing approval with clear criteria"). They come
  from the before points and what was accomplished, so they add no new facts; numbers in them still trace. The video
  shows them as a Before | Now board while it narrates the unlocks. Without them it pairs before points with
  accomplishments by shared words, which finds fewer rows.
- Hero metrics: two or three results metrics, `verified` where possible. Headline under 55 characters once rendered.
- The answer to the hook: when the video opens on where the work started ("84 days"), write a results summary
  sentence that says where it ended up, with both figures ("By August 2026 a hot region got harvested power in
  {{cycle-after}} instead of {{cycle-before}}"). The video narrates it as the payoff and draws the two as a
  comparison; the build notes and the storyboard flag a hook with no answer.
- Results that held (sprint review, December 2026: a story shows value that lasted, not just a completed kaizen): each
  hero result gets `sustained: { since, through, source }`, when it first reached that level and the latest
  measurement that shows it still does (`through` defaults to `as_of`). Gate A warns below 90 days, and an external
  story cannot lead with a result under 90 days or with a target (`direction: target`). Ask the owner for the trend;
  do not infer it from a single after-value.
- The CI lesson (`story.lesson`): one sentence another team could apply, under 160 characters, no numbers needed.
  It closes every format.
- Video wording: any challenge point, before point, unlock or power item over 14 words gets a `screen:` short form
  (bullets become `{ text: ..., screen: ... }`). The video shows the short form; the narration keeps the full text.
  Add `formats.video.hook` when the story has a sharp opening question or number (placeholders keep it tier-safe).
- Real artifacts: slides from the source deck (`kind: slide` with the deck `path` and `slide` number), process maps or
  screenshots, placed with `formats.video.artifacts`. Every artifact traces to a source: a slide whose deck is in
  `sources` traces by its path; any other artifact needs `source: { ref, locator }`. Never make an artifact up (draw a
  process map, mock a screenshot): if the work has none, show none. Tag them `tiers: [internal]` unless the image
  itself is cleared for external use; Gate A cannot read text inside images.

## 4. Gate A: the engagement owner approves the facts

- `node src/cli.mjs lint <story.yaml>` until there are no errors. Review warnings with the user. Errors marked
  `[external only]` (a result that has not held yet) block only external builds.
- `node src/cli.mjs storyboard <story.yaml> --tier both` (seconds): read what the video will say and show, and fix
  `story.yaml` until it has no editorial flags.
- `node src/cli.mjs view <story.yaml> --tier external` and read the external wording aloud: does it still make sense?
- `node src/cli.mjs interview <story.yaml>` writes `interview\interview-guide.md`: the 15-minute practitioner interview
  plus the specific gaps and consents still open.
- Present the story to the user: the story in five lines, the hero metrics with sources, what is internal-only, open
  consents, and conflicts found (for example existing collateral with different numbers).
- Gate A is the engagement owner's approval, never the user's on their behalf (sprint review, December 2026):
  1. `node src/cli.mjs baseline <story.yaml>` writes `approvals\gate-a-packet-<date>.pdf`: every figure, other number,
     quote, artifact (with a picture) and source the formats will use. The user sends it to the engagement owner.
  2. When the owner approves (their own reply, in their words), record it:
     `node src/cli.mjs approve-baseline <story.yaml> --by "<engagement owner>"`. It sets `approvals.baseline` (who,
     when and a fingerprint of the facts) and `meta.status: gate-a-approved`, and saves the approved facts in
     `approvals\baseline.json`.
- Builds work before the approval, but every internal output carries "DRAFT, pending owner approval". After it, a
  changed figure, number, quote, artifact or source is a Gate A error that lists what changed, until the owner approves
  the change (steps 1 and 2 again). Framing is not a fact: titles, narrative, audience angles, which metrics lead and
  variants change without a new approval.

## 5. Another audience: a variant, not a new story

One approved story per engagement, with controlled variations (sprint review, December 2026). A variant in
`variants:` reframes the approved story for one audience: `headline`, `summary`, `hook`, `lesson`, `lead_metrics`
(approved metrics, in the order to lead with) and `audience` (which angle to use). It cannot add figures, quotes or
artifacts, its text is checked like the rest, and it needs no new Gate A, so anyone can make one. Build it with
`build <story.yaml> --variant <name>`; its files are named "(tier, name)".
