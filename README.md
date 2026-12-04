# CI Story Studio

Turns vetted Continuous Improvement (CI) work into Customer Zero stories in CI format. One story spec per story
(`story.yaml`) drives four formats in two tiers. The standard package is the video and the two-page one-pager; email
and the deck are built on demand, and the one-slide case study is internal-only (team review, December 2026).

| Format | Deliverables |
|---|---|
| Video | ~2 minute executive cut (hook first, one idea per screen, real artifacts) or a 60-90 second presenter cut; captioned and clean MP4, SRT and VTT |
| Email | Outlook draft (`.eml`, opens ready to send) and HTML preview: CVP FYI (internal), EBC follow-up (external) |
| One-pager | CI front/back 8.5x11 success story, PDF and editable PowerPoint |
| Deck | One-slide EBC case slide (internal only by default) and a 5-8 slide story deck with speaker notes |

**Internal** outputs carry exact sourced figures and names. **External** outputs carry approved rounded figures,
role wording instead of names, consented quotes only and scrubbed metadata, and are marked
"DRAFT, pending approval for external use" until an approver signs off.

Built from the Customer Zero Stories standard work session (November 2026): video is the highest-impact format, the
deck seeds the video, the brand is standardized while each story keeps its own color, and external numbers get a
heavier vetting path.

## Setup

```powershell
git clone https://mgoosh@github.com/mgoosh/CI-Story-Studio.git C:\tools\ci-story-studio
cd C:\tools\ci-story-studio
npm ci
powershell -NoProfile -ExecutionPolicy Bypass -File install.ps1
```

`install.ps1` checks the prerequisites (Node 22+, ffmpeg, Chrome, Python with python-pptx, PowerPoint, PPTX Builder at
`C:\tools\pptx-builder-agent`), installs the **CI Story Studio** agent and the `ci-brand` skill under
`%USERPROFILE%\.copilot`, and creates the story library folder. Then pick the agent in a Copilot chat.

## Workflow

```powershell
node src/cli.mjs new my-story                         # story folder in the OneDrive library
node src/cli.mjs extract "<sources>" --slug my-story  # decks, docs, transcripts to text (encrypted files via Office)
# write story.yaml (the agent does this from the sources and Work IQ), then:
node src/cli.mjs lint "<story.yaml>"                  # Gate A: schema, sources, numbers, names, voice
node src/cli.mjs interview "<story.yaml>"             # 15-minute practitioner interview guide for the gaps
node src/cli.mjs camera-script "<story.yaml>"         # 60-90 second presenter script for a human-led video
node src/cli.mjs build "<story.yaml>" --tier both     # standard package (one-pager, video), next version, Gate B/C report
node src/cli.mjs build "<story.yaml>" --formats all --tier both   # every format (add email or deck on demand)
node src/cli.mjs build "<story.yaml>" --changed --tier both   # after an edit: only the formats it affects, next version
node src/cli.mjs vet "<story.yaml>" --version v1      # re-run Gate B/C on a delivered version, including hand-made files
node src/cli.mjs packet "<story.yaml>" --version v1   # external sign-off packet (HTML and PDF)
```

Other commands: `view` (the resolved tier view a renderer gets), `catalog` (library index plus a backlog of candidate
stories from the CI Central event repository), `check-brand` (brand tokens against PPTX Builder).
`node src/cli.mjs help` lists the options. A fictional test story lives in `fixtures/contoso`;
`npm run self-validate` builds it in every format and tier and runs the gates. Per-format QA commands, options and
limits are in `skills/story-formats/SKILL.md`.

The first video build downloads the Kokoro narration and Whisper speech models (about 1.2 GB) into
`node_modules\@huggingface\transformers\.cache`; later builds run offline. A video takes 5 to 7 minutes per tier.
`node src/video/cli.mjs <story.yaml> --tier internal --out <dir> --shots-only` makes the script, stills and contact
sheets in about a minute (review those first); `--test-presenter` builds a presenter cut from a synthetic take. The
video standard (hook, pace targets, artifacts, presenter mode) is in `skills/story-formats/SKILL.md`.

## Layout

| Path | What |
|---|---|
| `schema/story.schema.json` | The story spec |
| `brand/tokens.json`, `brand/assets/` | CI colors, gradients, fonts, layout geometry, hero art, logo |
| `src/lib/` | Spec loading and tier views, Gate A lint, text and number rules, fitting, paths, browser |
| `src/deck/`, `src/email/`, `src/onepager/`, `src/video/` | Format renderers (one `build()` contract each) |
| `src/vetting/` | Gate B/C checks, metadata scrub, sign-off packet |
| `src/intake/` | Source extraction, interview guide |
| `skills/` | Agent skills: ci-brand, story-intake, story-vetting, story-formats |
| `.github/agents/ci-story-studio.agent.md` | The agent (installed user-level by `install.ps1`) |
| `templates/story.template.yaml` | Starting point for a new story |
| `work/` | Scratch (ignored by Git, outside OneDrive) |

Stories, sources and deliverables never go into Git; they live in the story library.

## Renderer contract

Each `src/<format>/index.mjs` exports `build({ view, outDir, workDir, name, options })` and returns
`{ files, texts, notes }`. `view` comes from `viewFor(loadStory(file), tier)` in `src/lib/spec.mjs` and is already
tier-safe. `texts` lists every string the renderer put in front of an audience; the build vets them (forbidden
characters, untraced numbers, leaked names, draft marker).

## Tests

```powershell
npm test
```
