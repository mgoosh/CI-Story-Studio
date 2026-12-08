// Shared locations: the toolchain root, its work tree (never in OneDrive) and the OneDrive story library.
import { mkdirSync } from 'node:fs'
import { basename, dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

export const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..')
export const WORK = join(ROOT, 'work')
export const BRAND_DIR = join(ROOT, 'brand')
export const SCHEMA_FILE = join(ROOT, 'schema', 'story.schema.json')
export const LIBRARY = process.env.CI_STORY_LIBRARY ??
  join(process.env.USERPROFILE ?? 'C:\\Users\\Default', 'OneDrive - Microsoft', 'CI Central - CI Education (Roadshows & Marketing Materials)', 'Customer Zero AI Agent')
export const STORIES = join(LIBRARY, 'stories')
export const PPT_BUILDER = process.env.PPT_BUILDER_ROOT ?? 'C:\\tools\\pptx-builder-agent'
export const PROCESS_MAP_AGENT = process.env.PROCESS_MAP_AGENT_ROOT ?? 'C:\\tools\\process-map-agent'
export const PROCESS_MAP_PYTHON = process.env.PROCESS_MAP_PYTHON ?? 'C:\\venvs\\agent-for-process-maps\\Scripts\\python.exe'
export const CHROME = process.env.CHROME_PATH ?? 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe'

/** Folder of a story spec (story.yaml lives at the root of its story folder). */
export const storyDirOf = (storyFile) => dirname(resolve(storyFile))

/** Versioned deliverable folder: <story>/outputs/<tier>/<version>. Created on demand. */
export function outputDir(storyFile, tier, version) {
  const dir = join(storyDirOf(storyFile), 'outputs', tier, version)
  mkdirSync(dir, { recursive: true })
  return dir
}

/** Scratch folder for a story build, outside OneDrive. */
export function workDir(slug, ...parts) {
  const dir = join(WORK, slug, ...parts)
  mkdirSync(dir, { recursive: true })
  return dir
}

/** File-name stem for deliverables, e.g. "Agents, Unlocked - One-pager (internal) v1", or "... (external, frontier) v4" for
 * a variant. Uses the short title (text before a colon, capped at a word boundary) so OneDrive paths stay well under
 * the Windows 260-character limit. */
export function deliverableName(title, kind, tier, version, variant = null) {
  let short = title.split(':')[0].replace(/[\\/:*?"<>|]+/g, '').replace(/\s+/g, ' ').trim()
  if (short.length > 48) short = short.replace(/\s+(with|through|using|by|for|to)\s.*$/i, '')
  if (short.length > 48) short = short.slice(0, 48).replace(/\s+\S*$/, '')
  return `${short} - ${kind} (${tier}${variant ? `, ${variant}` : ''}) ${version}`
}

export const isInside = (child, parent) => resolve(child).toLowerCase().startsWith(resolve(parent).toLowerCase())
export { basename }
