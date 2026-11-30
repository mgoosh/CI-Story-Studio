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

## 3. Write story.yaml

- Follow the nine beats in the ci-brand skill. Write for the ear and the eye: concrete, active, no filler.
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
- Hero metrics: two or three results metrics, `verified` where possible. Headline under 55 characters once rendered.

## 4. Gate A

- `node src/cli.mjs lint <story.yaml>` until there are no errors. Review warnings with the user.
- `node src/cli.mjs view <story.yaml> --tier external` and read the external wording aloud: does it still make sense?
- `node src/cli.mjs interview <story.yaml>` writes `interview\interview-guide.md`: the 15-minute practitioner interview
  plus the specific gaps and consents still open.
- Present Gate A to the user: the story in five lines, the hero metrics with sources, what is internal-only, open
  consents, and conflicts found (for example existing collateral with different numbers). Do not build until the user
  approves; then set `meta.status: gate-a-approved`.
