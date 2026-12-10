---
name: ci-brand
description: "Use when creating or reviewing any Microsoft Continuous Improvement (CI) branded deliverable, such as a Customer Zero case study, success story one-pager, EBC case slide, story deck, story video or story email, so it follows the CI format: story beats, CI vocabulary and pillars, colors, fonts, layouts and voice rules."
---

# CI brand and story format

The CI team's established format for Customer Zero and success stories. Measured from the team's own reference
materials (CI Case Study Template one-pager, EBC Case Slides, the KP and Louis Dreyfus EBC decks, the CI messaging
framework) and from PPTX Builder's design system. Machine-readable values live in
`C:\tools\ci-story-studio\brand\tokens.json`; CI Story Studio renders every format from them.

## Story beats (in this order)

1. **Headline**: an assertion that states the result ("Low-risk agents publish in 3 days, not 29"), under 55 characters.
2. **The challenge**: context and stakes, why it mattered then. Two or three points.
3. **What it was like before**: the lived experience in the practitioners' own words; analogies welcome.
4. **How CI transformed**: the CI methods actually used (below), as concrete actions, not method names alone. Credit the
   team: CI facilitates and the team redesigns and delivers ("In sessions CI facilitated, legal and security agreed
   on...", "With the product team, CI practitioners traced..."), never "CI redesigned..." or "CI delivered...".
5. **Key unlocks**: the AI, automation, policy or decision changes that made the difference (one to three).
6. **Results**: two or three hero metrics, each traceable to a source, plus what is already delivered.
7. **The power of CI**: one to three lessons, each a bold lead sentence plus one supporting sentence.
8. **What it means for you**: the angle for the audience (EBC Chief AI Officer, Frontier Co customer, or Microsoft CVP)
   and one question to open the conversation.
9. **Quotes**: a voice that says what changed, what it meant or what was learned (an impact or learning quote),
   attributed by name internally and by role externally. Never generic praise ("great job, team") and never the
   problem restated as a testimonial; when no quote says what changed, the story runs without one.
10. **The CI lesson**: one sentence another team could apply ("Fix the process, not just the product. Observe real
    user journeys, right-size governance, then pilot, measure and scale."). It closes every format.

## CI vocabulary and pillars

- Methods: gemba walk, value stream map, bowler, kaizen, problem solving (drive to root cause), impact vs. effort,
  rapid experiments, sustainment (standard work), AI prototyping.
- Pillars (messaging framework): Set Clear Ambition & Accountability; Make the Invisible Visible; Design & Execute
  Better; Live Rapid Cycles of Learning. Plan, Do, Check, Adjust.
- Positioning: CI is how Microsoft turns ambition into action, the operating system for transformation. AI plus CI:
  fix the process first, then let AI remove real work instead of automating waste.

## Visual standard

| Token | Value | Use |
|---|---|---|
| Burgundy | #73262F | Titles on slides, metric values, section heads |
| Title gradient | #702573 to #FF5C39 (purple at left, coral at right) | One-pager and video display titles |
| Plum | #702573 | Back-page headlines, accomplished lists |
| Magenta / coral | #8B2E72 / #FD5B3E | Diagrams and icon badge gradient (#8C3071 to #F85946) |
| Navy band | #091F2C with sky #8DC8E8 text | "The Power of CI" band |
| Quote | #463668 text with a #8661C5 bar | Quotes |
| Card gradient | #FFEDE8 to #FBE3E4 to #EDD2E9 | Soft panels |
| Brand rule | #0078D4 to #8388FA to #C16BFF to #D866F3 to #EE8BAB to #FEA875 | Thin line above the navy band |

- Fonts: Segoe Sans Display Semibold (display titles), Segoe Sans Text (body), Segoe Sans Display Semilight ("The Power
  of CI"); decks use Segoe UI Semibold and Segoe UI (PPTX Builder). Segoe Sans lives in the Office cloud-font cache.
- One-pager (8.5x11, front and back): hero art band with the Microsoft logo, the label "Continuous Improvement Success
  Story" and a gradient title; left column summary sentence and stacked hero metrics; two text columns (challenge and
  approach, headings in burgundy caps); quote with circular photo. Back: gradient card (before, accomplished),
  key unlocks with icon tiles, brand rule, navy band with "The Power of CI to Transform the Way We Work" and a numbered
  list, copyright line.
- Case slide (16:9, sprint review, December 2026: one slide, not the text-heavy kind): burgundy assertion title, then
  three numbered parts read left to right: "The challenge" (one sentence, a figure and a real artifact labeled "From
  the work"), "What we did" (the CI methods as a path of gradient icon badges) and "The impact" (two big hero
  metrics and what changed). The CI lesson runs as a band across the bottom. Drawn by CI Story Studio's `caseSlide()`
  through PPTX Builder (the old `ebc-case-slide` template is retired).

### Brand themes

`tokens.json` holds the active `theme` and the `themes` it can switch to. `sunset` (the current look, every value
above) is the default; `dark` (a black hero band with white type and a white wordmark, black and charcoal type on white
pages, neutral grey cards and coral accents; the case slide is black) is an option in the direction of the Frontier
Co. look, in review with leadership (December 2026). The dark theme covers the one-pager and the case slide; the video
and the email keep the sunset art until a theme is chosen. Preview with `build <story.yaml> --theme dark --out
<scratch>`; make a theme the default only when leadership picks it, by setting `theme` in `tokens.json`.

## Voice rules

- Action titles state the finding, under about 55 characters at title size; push detail into the subtitle.
- Active voice; no throat-clearing ("The plan calls for...", "This is the checkpoint where...").
- Plain, calm language: short sentences, no overstated words ("nightmare", "broken", "revolutionary") and no
  "this, not that" constructions unless they carry the point. Say what a problem cost in time or rework.
- Process, not people: describe the state of the work, never blame a person or team.
- No AI tells: no "side quest", "here are three things", "game changer", "delve", "seamless" or "unlock the power";
  Gate A warns on them. Say what happened in the team's own terms.
- On screen, one idea at a time: about 5-12 words per card in video; the full sentence belongs in the narration. A
  screen that builds (a method path, a Before | Now board, a results board) adds one idea at a time as the narration
  reaches it, and every screen shows what the narration is saying.
- Tell it once: each fact is said once, outcome first, and the event (kaizen, workshop) gets one sentence. A video runs
  as long as its story needs, up to two minutes.
- Never use em dashes, en dashes or arrow characters; use commas, colons or parentheses. Write ranges as 20-30.
- Metric forms: 60%, >60%, 70%+, ~3 days, 5x, 6 weeks, 1.1 GW, 25K+. Spell out small counts in prose ("four teams").
- Every number traces to a source. Cost figures never go external; external numbers use approved rounded forms.
- External versions name roles, never people, teams or codenames, and carry "DRAFT, pending approval for external use"
  until an approver signs off.
