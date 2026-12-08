// Slide format: the one-slide Customer Zero case study, built through PPTX Builder from the tier view. It drops into an
// EBC, Frontier Co. or CVP deck: the challenge, what we did and the impact, left to right, with the CI lesson as a band
// (sprint review, December 2026). Layout and fitting are decided in deck/index.mjs (slideData); story-deck.ts draws.
import { copyFileSync, existsSync } from 'node:fs'
import { join } from 'node:path'
import { imageSize, mediaImage } from '../lib/media.mjs'
import { addNotes, brandFor, builderProject, caseNotes, runBuilder, slideArtifacts, slideData, slideTexts } from './index.mjs'

/** Renderer contract: see src/lib/spec.mjs viewFor. `name` is the deliverable stem for "Case slide". */
export async function build({ view, outDir, workDir, name, log = console.log, options = {} }) {
  const version = options.version ?? (name.match(/\bv\d+$/)?.[0] ?? 'v1')
  const audience = options.audience ?? view.audience ?? (view.tier === 'external' ? 'ebc' : 'cvp')
  const notes = []
  // Pictures of the candidate artifacts (slides export through PowerPoint once and are cached); the layout shows the
  // first one with room.
  const artifacts = []
  for (const a of slideArtifacts(view)) {
    try {
      const png = mediaImage(a.media)
      if (!png || !existsSync(png)) throw new Error('no picture to show')
      artifacts.push({ ...a, png, size: imageSize(png) })
    } catch (e) {
      notes.push(`artifact '${a.media.id}': ${String(e.message).split('\n')[0]}; skipped`)
    }
  }
  const caseSlide = slideData(view, { artifacts })
  if (artifacts.length && !caseSlide.artifact) notes.push(`no room for an artifact (${artifacts.map((a) => a.media.id).join(', ')}): the slide shows none; shorten the challenge context or set formats.slide.artifact_column`)
  const data = { title: view.title, label: view.label, tier: view.tier, marker: view.marker, brand: brandFor(), output: { caseSlide: 'output/case-slide.pptx' }, caseSlide, storyDeck: null }
  const project = builderProject(view, version, 'slide', data)
  log(`slide: building through PPTX Builder (${project})`)
  runBuilder(project, log)

  const speaker = [caseNotes(view, audience)]
  log(`slide: ${addNotes(join(project, data.output.caseSlide), speaker, workDir, 'case-slide')}`)
  const dest = join(outDir, `${name}.pptx`)
  copyFileSync(join(project, data.output.caseSlide), dest)
  const texts = [...slideTexts(caseSlide), { where: 'case-slide:notes', text: speaker[0] }]
  if (caseSlide.artifact) notes.push(`artifact shown: ${caseSlide.artifact.id}; text inside the picture is not checked, so look at it`)
  return { files: [{ path: dest, kind: 'pptx', label: 'Case slide' }], texts, notes: [...notes, `PPTX Builder project: ${project}`, `audience angle: ${audience}`] }
}
