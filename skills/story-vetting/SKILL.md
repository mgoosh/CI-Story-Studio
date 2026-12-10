---
name: story-vetting
description: "Use when preparing CI Story Studio outputs for any audience outside the CI team, checking a build's Gate B/C report, scrubbing metadata, preparing the external sign-off packet, or recording an approval: the two-tier (internal, external) rules for Customer Zero stories."
---

# Story vetting: two tiers and three gates

## Tiers

| Tier | Who sees it | Rules |
|---|---|---|
| Internal | Microsoft employees (CVP FYI, internal reviews, practitioner-led conversations) | Exact sourced figures, real names, internal-only lines. Label the files General after delivery. |
| External | Customers (EBC, Frontier Co), shown live or sent afterward | Only metrics with `external.allowed`, in their approved rounded form; no cost figures; people, teams and codenames replaced by role wording; quotes only with external consent (and, in both tiers, only impact and learning quotes); a person's photo, clip or audio only with media consent `granted` (other media `granted` or `not-needed`); contacts without email; document metadata scrubbed; "DRAFT, pending approval for external use" until `approvals.status: approved`. |

Shown live is not the same as distributed afterward. Default to no broad customer distribution; a file that is sent
on has legs and needs the approver's sign-off first.

## Gates

- **Gate A** (story.yaml, the facts): `lint` has no errors, and the engagement owner (`meta.engagement_owner`, the
  person who led the engagement) approved the facts: the `baseline` packet, then `approve-baseline --by "<owner>"`,
  which records `approvals.baseline` with a fingerprint of every figure, number, quote, artifact and source. Until
  then every internal output is marked "DRAFT, pending owner approval"; after it, a changed fact is an error until the
  owner approves the change. Nobody approves on the owner's behalf. An external story also needs hero results that
  held 90 days or more (`sustained`), and every artifact must trace to a source. See the story-intake skill.
- **Gate B** (every build): the build writes `vetting-report.txt` next to the outputs. Errors block delivery:
  - forbidden characters (em dash, en dash, arrows) in any rendered string;
  - an untraced number (a figure that is not in the tier's metrics or `allowed_numbers`);
  - a name from `entities` in an external output;
  - a missing draft marker on an external draft;
  - a renderer that reported no strings (nothing could be checked).
- A format the build skipped (the case slide and story deck without PPTX Builder) is listed as a note, not an error.
- **Files the build did not make** are checked too: hand-made or copied-in files in a version folder, and stray files
  directly in `outputs\<tier>\`. Their text (pptx shapes, notes and alt text; docx; xlsx; pdf; html; eml; txt) gets the
  same checks. In the external tier a problem, or a file that cannot be read (a label-encrypted copy), is an error;
  internally it is a warning. Images and video are listed for a person to review. Move reference copies to
  `Case Studies\00 - Reference`, not into `outputs`.
- `node src/cli.mjs vet <story.yaml> [--version vN]` re-runs Gate B/C on a delivered version against the current
  story.yaml, for example after someone adds a file or consent changes.
- **Gate C** (external): `node src/cli.mjs packet <story.yaml> --version vN` writes `approvals\signoff-packet-vN.pdf`
  listing every claim with its internal figure and source, what is withheld and why, quotes and consent, the name
  replacements, media consent, files not built from the story, and the build's Gate B report. Send it to the approver.

## Recording approval

Gate A comes first: external approval needs the engagement owner's current approval of the facts (Gate A errors
otherwise). When the external approver signs off, update story.yaml: per metric `external.approved_by` and
`external.approved_on`; quote consent to `granted`; `approvals.status: approved` with `approved_on`. Then rebuild the
external tier with a new version (`--tier external --version vN+1`); the draft marker disappears only then. External
approval covers the approved story and its variants: a variant only reframes the same facts.

## Metadata and labels

External PPTX files are scrubbed automatically (author, last modified by, revision history, comments, custom XML,
custom properties including sensitivity-label properties, slide-title lists) and checked with the process-map
`privacy-lint`. Re-apply a sensitivity label after delivery. Generated files are written unlabeled; some SharePoint
libraries auto-label them.
