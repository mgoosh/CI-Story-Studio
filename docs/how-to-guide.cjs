// Builds the CI Story Studio how-to guide (Word, plus a PDF copy through Word) for the CI team, in the shape of the
// KaizenIQ setup guide: a welcome, numbered sections and an "if something goes wrong" table.
// Run: npm run guide [-- <out.docx>] [--no-pdf] (default: into the story library).
// Keep it in step with the agent: when a command, gate or format changes, change the words here and rebuild.
const fs = require('node:fs')
const path = require('node:path')
const { spawnSync } = require('node:child_process')
const {
  AlignmentType, BorderStyle, Document, Footer, LevelFormat, Packer, PageNumber, Paragraph, ShadingType, Table, TableCell,
  TableRow, TabStopType, TextRun, WidthType,
} = require('docx')

const args = process.argv.slice(2)
const LIBRARY = process.env.CI_STORY_LIBRARY ?? path.join(process.env.USERPROFILE ?? '', 'OneDrive - Microsoft', 'CI Central - CI Education (Roadshows & Marketing Materials)', 'Customer Zero AI Agent')
const OUT = path.resolve(args.find((x) => !x.startsWith('--')) ?? path.join(LIBRARY, 'CI Story Studio - How-to guide.docx'))
const PDF = !args.includes('--no-pdf')
const VERSION = 'Version 1.1, December 2026'

const BURGUNDY = '73262F'
const PLUM = '702573'
const INK = '1A1A1A'
const MUTED = '595959'
const FONT = 'Segoe UI'
const HEAD = 'Segoe UI Semibold'
const WIDTH = 9360

const run = (text, o = {}) => new TextRun({ text, font: o.font ?? FONT, size: o.size ?? 21, bold: o.bold, italics: o.italics, color: o.color ?? INK })
const parts = (p) => (Array.isArray(p) ? p : [p]).map((x) => (typeof x === 'string' ? run(x) : x))
const para = (p, o = {}) => new Paragraph({ spacing: { after: o.after ?? 120, before: o.before ?? 0, line: 276 }, keepNext: o.keepNext, keepLines: true, children: parts(p) })
const eyebrow = (text) => new Paragraph({ spacing: { before: 360, after: 40 }, keepNext: true, children: [run(text.toUpperCase(), { font: HEAD, size: 18, color: PLUM })] })
const h1 = (text) => new Paragraph({ spacing: { after: 140 }, keepNext: true, children: [run(text, { font: HEAD, size: 34, color: BURGUNDY })] })
const h2 = (text) => new Paragraph({ spacing: { before: 200, after: 80 }, keepNext: true, children: [run(text, { font: HEAD, size: 24, color: BURGUNDY })] })
const bullet = (p) => new Paragraph({ numbering: { reference: 'bullets', level: 0 }, spacing: { after: 80, line: 276 }, keepLines: true, children: parts(p) })
// Numbered steps stay together on one page unless `last` ends the list.
const step = (ref, p, { last = false } = {}) => new Paragraph({ numbering: { reference: ref, level: 0 }, spacing: { after: 80, line: 276 }, keepLines: true, keepNext: !last, children: parts(p) })
const b = (text) => run(text, { bold: true })
// A prompt to paste into Copilot Chat, in a shaded box.
const prompt = (text) => new Paragraph({
  spacing: { before: 60, after: 160, line: 264 },
  shading: { type: ShadingType.CLEAR, fill: 'F4F3F1' },
  border: { left: { style: BorderStyle.SINGLE, size: 18, color: PLUM, space: 8 } },
  indent: { left: 200, right: 200 },
  children: [run(text, { font: 'Consolas', size: 19 })],
})
const note = (text) => para([run(text, { italics: true, color: MUTED, size: 19 })], { after: 140 })

const border = { style: BorderStyle.SINGLE, size: 4, color: 'D9D9D9' }
const borders = { top: border, bottom: border, left: border, right: border }
function table(widths, rows) {
  return new Table({
    width: { size: WIDTH, type: WidthType.DXA },
    columnWidths: widths,
    rows: rows.map((cells, r) => new TableRow({
      tableHeader: r === 0,
      cantSplit: true,
      children: cells.map((c, i) => new TableCell({
        borders,
        width: { size: widths[i], type: WidthType.DXA },
        margins: { top: 80, bottom: 80, left: 120, right: 120 },
        shading: r === 0 ? { type: ShadingType.CLEAR, fill: 'F2F2F2' } : undefined,
        children: [new Paragraph({ spacing: { after: 40, line: 252 }, children: [r === 0 ? run(c, { font: HEAD, size: 19, color: BURGUNDY }) : run(c, { size: 19 })] })],
      })),
    })),
  })
}
const gap = () => new Paragraph({ spacing: { after: 120 }, children: [] })

const numbering = {
  config: [
    { reference: 'bullets', levels: [{ level: 0, format: LevelFormat.BULLET, text: '\u2022', alignment: AlignmentType.LEFT, style: { paragraph: { indent: { left: 540, hanging: 270 } } } }] },
    ...['journey', 'install'].map((reference) => ({ reference, levels: [{ level: 0, format: LevelFormat.DECIMAL, text: '%1.', alignment: AlignmentType.LEFT, style: { paragraph: { indent: { left: 540, hanging: 360 } } } }] })),
  ],
}

const children = [
  new Paragraph({ spacing: { after: 60 }, children: [run('CONTINUOUS IMPROVEMENT  |  CUSTOMER ZERO', { font: HEAD, size: 18, color: PLUM })] }),
  new Paragraph({ spacing: { after: 120 }, children: [run('CI Story Studio: how-to guide', { font: HEAD, size: 48, color: BURGUNDY })] }),
  para([run('Turn finished CI work into a Customer Zero story: a short video, a one-pager and a case slide, checked by the agent and approved by the person who led the work.', { size: 24 })]),
  para([run(`${VERSION}. Questions: Meelad Nikpourian.`, { size: 19, color: MUTED })], { after: 240 }),

  eyebrow('Welcome'),
  h1('Your story, without the last-minute scramble.'),
  para('Account teams, EBC hosts and leaders ask for Customer Zero stories often, and usually at short notice. CI Story Studio is an agent in VS Code that builds them from your own sources (report-out decks, charters, bowlers, transcripts and Work IQ) in the CI format, so every story tells the challenge, what we did and the impact the same way.'),
  para('You stay in charge of the facts. The agent drafts; the person who led the engagement approves every number, quote and artifact before anything is shared; and the agent will not build an external version until the results have held for 90 days.'),
  h2('What you get'),
  table([1700, 5400, 2260], [
    ['Format', 'What it is', 'When'],
    ['Video', 'As long as the story needs, up to two minutes: told once, narrated and captioned, with real artifacts and screens that build as the narration goes.', 'Every story'],
    ['One-pager', 'The two-page CI success story, as a PDF and an editable PowerPoint.', 'Every story'],
    ['Case slide', 'One 16:9 slide that drops into an EBC, Frontier Co. or CVP deck.', 'Every story'],
    ['Email', 'An Outlook draft for a CVP FYI or an EBC follow-up.', 'When you ask'],
    ['Story deck', 'Eight slides with speaker notes, for a longer session.', 'When you ask'],
  ]),
  gap(),
  para('Every format comes in an internal version (exact figures and real names) and an external version (approved, rounded figures and roles instead of names), and the external one stays marked as a draft until an approver signs off.'),

  eyebrow('The journey'),
  h1('From your engagement to a shareable story.'),
  step('journey', [b('Install once. '), 'Copilot does it for you (section 02).']),
  step('journey', [b('Pick an engagement whose results have held. '), 'Ninety days or more.']),
  step('journey', [b('Draft the story with the agent. '), 'It reads your sources and shows you what it found.']),
  step('journey', [b('The engagement owner approves the facts. '), 'Gate A, one packet to review.']),
  step('journey', [b('Build the package. '), 'Video, one-pager and case slide.']),
  step('journey', [b('Review, share and reuse. '), 'Other audiences get a variant, not a new story.'], { last: true }),

  eyebrow('01 \u00B7 Before you start'),
  h1('What you need.'),
  bullet('A Microsoft-managed GitHub account (ending in _microsoft) with GitHub Copilot, set up as in the KaizenIQ setup guide.'),
  bullet('The CI-Story-Studio repository on GitHub (github.com/mgoosh/CI-Story-Studio): the installer clones it for you.'),
  bullet('VS Code with Copilot Chat, and Work IQ connected (KaizenIQ setup guide, step 04 \u00B7 Connect).'),
  bullet('The CI Central library synced in OneDrive: CI Education > Customer Zero AI Agent. Stories and outputs live there.'),
  bullet('Optional: PPTX Builder, the agent that draws the case slide and story deck (ask Meelad Nikpourian for access), and Process Map Builder for its privacy check. Without PPTX Builder the agent builds the video and one-pager and tells you the case slide was skipped.'),
  bullet('On your laptop: Node.js 22 or later, ffmpeg, Google Chrome, Python 3 with python-pptx, and PowerPoint. You do not need to check these yourself: the installer does, and tells you how to fix anything missing.'),

  eyebrow('02 \u00B7 Install'),
  h1('Ask Copilot to install CI Story Studio for you.'),
  step('install', 'Open VS Code, open Copilot Chat and switch it to Agent mode.'),
  step('install', 'Paste this into Copilot Chat:'),
  prompt('Install CI Story Studio for me. Clone https://github.com/mgoosh/CI-Story-Studio.git into C:\\tools\\ci-story-studio, run npm ci in that folder, then run: powershell -NoProfile -ExecutionPolicy Bypass -File install.ps1. Tell me which checks pass and which fail, and stop to ask me before any sign-in or approval.'),
  step('install', [b('What success looks like: '), 'every installer check reads ok, and CI Story Studio appears in the agent picker in Copilot Chat. If it does not show yet, open a new chat.'], { last: true }),
  note('The tools stay in C:\\tools on purpose, outside OneDrive, so they do not sync. The first video build downloads the narration and speech-check models once (about 1.2 GB); later builds run offline.'),
  h2('Keep it up to date.'),
  para('The agent checks for updates when a chat starts and tells you when one is waiting. To update, pick CI Story Studio in the agent picker and ask:'),
  prompt('Update CI Story Studio.'),
  para('It pulls the latest version, installs the agent again and tells you to open a new chat when the agent itself changed. If you or the agent ever changed the tools on your laptop, those edits are saved, not lost, but stories should never need them: what a story needs goes in its story.yaml.'),
  para('Installed before December 10, 2026, so there is no update.ps1 in C:\\tools\\ci-story-studio yet? The first time, paste this instead:'),
  prompt('Update CI Story Studio: in C:\\tools\\ci-story-studio run git fetch origin, then git checkout origin/main -- update.ps1, then powershell -NoProfile -ExecutionPolicy Bypass -File update.ps1. Tell me what it saved and what changed.'),

  eyebrow('03 \u00B7 Your first story'),
  h1('Six steps, about an hour of your time.'),
  h2('1. Pick an engagement whose results have held.'),
  para('A Customer Zero story shows value that lasted, not a finished kaizen. Pick work whose results have held for 90 days or more, and check that nobody has told it yet. Pick CI Story Studio in the agent picker and ask:'),
  prompt('Show me the story catalog.'),
  para('It lists every story in the library, who approved its facts and whether its results have held, plus candidate initiatives from the CI Event Repository, with recent work marked as too early. One story per engagement: if yours already has one, reuse it (step 6).'),
  h2('2. Start the story with the agent.'),
  prompt('Start a Customer Zero story for <engagement name>. The sources are <links or paths to the report-out deck, charter, bowler and transcripts>. <Name> led the engagement.'),
  para('The agent creates the story folder, reads your sources (labeled files open through your own Office) and uses Work IQ for anything newer than the decks. Every number it uses must trace to a source, and every artifact it shows must come from the work.'),
  h2('3. Shape the draft.'),
  para('The agent shows you the story in five lines, the headline numbers with their sources, what stays internal and what is missing. Correct it in plain words, for example "the cycle time was 6 weeks, not 8". It also writes a 15-minute interview guide for the gaps and for consent to use quotes.'),
  bullet([b('Quotes say what changed. '), 'The agent only uses a quote that says what changed, what it meant or what was learned, in every format. Thanks ("great job, team") and the problem restated stay in the story as context. If no quote says what changed, the story runs without one; the interview guide asks for one.']),
  bullet([b('The story, not the event. '), 'The kaizen gets one sentence; the story is what changed and what it achieved. Point the agent at close-out decks, bowlers and sustainment reviews, not only the event folder.']),
  bullet([b('A storyboard before the video. '), 'The agent writes out what the video will say and show, and fixes repeats and gaps before it renders, so the first draft needs refining, not redoing.']),
  h2('4. The engagement owner approves the facts (Gate A).'),
  prompt('Prepare the Gate A packet.'),
  para('The agent writes a PDF with every figure, quote, artifact and source the story uses. Send it to the person who led the engagement. When they approve, tell the agent, for example "Sammi approved the facts today", and it records the approval and locks the facts. If you led the engagement, you are the owner. Until the approval is recorded, every internal output says DRAFT, pending owner approval.'),
  h2('5. Build the package.'),
  prompt('Build the standard package.'),
  para('You get the one-pager, the case slide and the video, internal first. A version takes about ten minutes, most of it the video. Ask for the email or the story deck when you need them.'),
  h2('6. Review, share and reuse.'),
  para('Watch the whole video and read every page and slide before you share anything. The agent checks for dashes, untraced numbers and names that must not appear, but a person judges pictures, sound and tone. Label the files General after delivery. To tell the story to another audience, ask for a variant (section 05).'),

  eyebrow('04 \u00B7 Who approves what'),
  h1('Three gates, and nobody approves for someone else.'),
  table([1900, 1900, 3360, 2200], [
    ['Gate', 'Who', 'What they approve', 'How'],
    ['A, the facts', 'The engagement owner', 'Every figure, other number, quote, artifact and source the story uses.', 'Gate A packet; the agent records the approval.'],
    ['B, every build', 'The agent, automatically', 'No dashes, every number traced to a source, no names in external versions, draft markers in place.', 'A vetting report next to each build.'],
    ['C, external use', 'The external approver', 'The rounded external figures, role wording and consented quotes.', 'External sign-off packet, recorded in the story.'],
    ['Variants', 'No new approval', 'A new headline, lead numbers or audience angle for facts already approved.', 'Built with the same checks.'],
  ]),
  gap(),
  bullet('A changed figure, quote or artifact goes back to the owner: the agent will not build until they approve the change.'),
  bullet('External versions also need hero results that held 90 days or more. Internal versions still build, with a warning.'),

  eyebrow('05 \u00B7 Another audience, another cut'),
  h1('Reuse the approved story.'),
  bullet([b('A new audience. '), 'Ask "Tell this story to Frontier Co." The agent adds a variant: a headline, which approved numbers lead and the audience angle. A variant cannot add numbers, quotes or pictures, so it needs no new approval.']),
  bullet([b('Video length. '), 'As long as the story needs, up to two minutes. A simple improvement gets a short video: five strong screens beat fifteen thin ones.']),
  bullet([b('Video pace. '), 'Measured by default, so each screen stays up long enough to read. Ask for punchy for a short social cut.']),
  bullet([b('The look. '), 'Sunset is the current look; a dark option is in review with leadership. Ask the agent for a preview in either.']),

  eyebrow('06 \u00B7 Where things live'),
  h1('One folder per story, never overwritten.'),
  table([2600, 6760], [
    ['What', 'Where'],
    ['Stories', 'CI Central > CI Education > Customer Zero AI Agent > stories > <story>'],
    ['Inside a story', 'story.yaml (the approved story), sources, interview, approvals (Gate A packet and sign-offs), media, and outputs > internal or external > v1, v2 and so on'],
    ['The catalog', 'Customer Zero AI Agent > catalog.html: every story, who approved it and whether its results held'],
    ['Reference examples', 'CI Education > Case Studies > 00 - Reference'],
    ['The agent\'s tools', 'C:\\tools\\ci-story-studio on your laptop (not OneDrive)'],
  ]),
  gap(),
  para('Each build is a new version folder with its own vetting report, so an earlier version is never overwritten.'),

  eyebrow('If something goes wrong'),
  h1('What early users hit, and what fixed it.'),
  table([3700, 5660], [
    ['What you see', 'What to do'],
    ['Outputs say "DRAFT, pending owner approval".', 'The engagement owner has not approved the facts yet. Send the Gate A packet, then tell the agent when they approve.'],
    ['"Facts changed since <owner> approved them".', 'A number, quote, artifact or source changed after the approval. Send the owner a new Gate A packet for the change, or undo it.'],
    ['"[external only] ... results that held 90 days".', 'Add when the result started and the latest measurement that shows it held, with its source, or wait. Internal versions still build.'],
    ['"A story for this engagement may already exist".', 'Reuse that story and ask for a variant for your audience.'],
    ['"Artifact does not trace to a source".', 'Add the deck the slide came from to the sources, or tell the agent where the picture comes from. Never draw or mock up an artifact.'],
    ['The first video build is slow.', 'It downloads the speech models once (about 1.2 GB). After that a video takes 4 to 6 minutes per version.'],
    ['Gate A asks for a quote\'s purpose.', 'Tell the agent what each quote does. Quotes about what changed or what was learned appear; the problem or thanks stay as context.'],
    ['"formats.one_pager.quote is not a story setting".', 'An older local change. Ask the agent to fix story.yaml: quote purposes now keep a quote out of every format.'],
    ['The case slide was skipped.', 'PPTX Builder is not installed. Ask Meelad Nikpourian for access; everything else still builds.'],
    ['The agent does not behave as described here.', 'Ask the agent to update CI Story Studio, then open a new chat. Installed before December 10, 2026: use the first-time update in Keep it up to date.'],
    ['A slide export or PowerPoint step fails.', 'PowerPoint runs one automated job at a time. Close other PowerPoint automation and ask the agent to try again.'],
    ['A labeled (encrypted) source cannot be read.', 'Open the file once in Office with your account, then ask the agent to read it again.'],
    ['The case slide shows no picture.', 'The picture is internal only, or there is no room for it. Ask the agent to choose the artifact for the slide.'],
    ['Anything else.', 'Ask the agent what went wrong: it reads its own reports. Then contact Meelad Nikpourian.'],
  ]),
]

const doc = new Document({
  creator: 'CI Story Studio',
  title: 'CI Story Studio: how-to guide',
  styles: { default: { document: { run: { font: FONT, size: 21 } } } },
  numbering,
  sections: [{
    properties: { page: { size: { width: 12240, height: 15840 }, margin: { top: 1150, right: 1440, bottom: 1150, left: 1440 } } },
    footers: {
      default: new Footer({ children: [new Paragraph({
        tabStops: [{ type: TabStopType.RIGHT, position: WIDTH }],
        children: [run(`CI Story Studio how-to guide, ${VERSION.replace(/^Version/, 'version')}`, { size: 16, color: MUTED }), new TextRun({ children: ['\t', PageNumber.CURRENT], font: FONT, size: 16, color: MUTED })],
      })] }),
    },
    children,
  }],
})

Packer.toBuffer(doc).then((buf) => {
  fs.writeFileSync(OUT, buf)
  console.log(OUT)
  if (!PDF) return
  // Word lays the pages out; a PDF copy keeps them for readers without the fonts.
  const pdf = OUT.replace(/\.docx$/i, '.pdf')
  const started = Date.now() - 2000
  const r = spawnSync('powershell', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', path.join(__dirname, 'docx-pdf.ps1'), '-Docx', OUT, '-Pdf', pdf], { encoding: 'utf8' })
  process.stdout.write(r.stdout ?? '')
  if (r.status !== 0 || !fs.existsSync(pdf) || fs.statSync(pdf).mtimeMs < started) {
    console.error(`PDF copy failed (Word): ${(r.stderr || '').trim() || 'see the lines above'}`)
    process.exitCode = 1
  }
})
