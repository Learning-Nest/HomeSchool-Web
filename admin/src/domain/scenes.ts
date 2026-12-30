/**
 * Interactive scenes (`config.scene`): how a step is shown with things to tap and drag. A scene never changes the
 * answer format and never carries a key. These rules mirror the server's, which stays the authority.
 */
import type { Choice, ImageRef, Step } from './builder'

export type SceneTemplate = 'count_and_tap' | 'tap_to_choose' | 'pick_all' | 'drag_to_target' | 'sort_into_groups' | 'put_in_order' | 'story_math' | 'word_search' | 'tap_to_learn'
export type SceneLayout = 'scatter' | 'row' | 'grid' | 'bins_bottom' | 'two_sides' | 'number_line'
export type StoryOperation = 'add' | 'take_away' | 'equal_groups'

export interface SceneStory {
  operation: StoryOperation
  take?: number
  groups?: number
}
export type ActorRole = 'counted' | 'choice' | 'draggable' | 'target' | 'decoration' | 'sticker'
export type WordDirection = 'right' | 'down' | 'down_right'

export interface SceneActor {
  id: string
  role: ActorRole
  label: string
  ref?: string
  count?: number
  picture_brief?: string
  image?: ImageRef
  /** tap_to_learn sticker: what the child is told after tapping it. */
  info?: string
  /** tap_to_learn sticker: centre of the sticker as a fraction (0 to 1) of the background's width and height. */
  x?: number
  y?: number
}

export interface SceneWord {
  step_id: string
  word: string
  row: number
  col: number
  direction: WordDirection
}

export interface Scene {
  scene_version: 1
  template: SceneTemplate
  layout?: SceneLayout
  background?: { image: ImageRef }
  actors?: SceneActor[]
  bins?: { id: string; label: string }[]
  select_bin?: string
  grid?: { cells: string[][] }
  words?: SceneWord[]
  line?: { start: string; end: string }
  story?: SceneStory
  motions?: { enter?: 'pop_in'; on_tap?: 'bounce' | 'wiggle' | 'pulse' }
}

export const MAX_SCENE_CHOICES = 8
export const MAX_SCENE_PAIRS = 5
export const MIN_COUNT = 2
export const MAX_COUNT = 12
export const MAX_SCENE_WORDS = 8
export const GRID_MIN = 4
export const GRID_MAX = 10
export const MAX_LABEL = 100
export const MAX_BRIEF = 300
export const MAX_ORDER_ITEMS = 8
export const MAX_STORY_PICTURES = 24
export const MAX_LINE_LABEL = 40
export const MIN_STICKERS = 2
export const MAX_STICKERS = 8
export const MAX_INFO = 400

export const TEMPLATE_LABELS: Record<SceneTemplate, string> = {
  count_and_tap: 'Tap to count',
  tap_to_choose: 'Tap a picture',
  pick_all: 'Tap all that apply',
  drag_to_target: 'Drag to match',
  sort_into_groups: 'Sort into two groups',
  put_in_order: 'Put in order',
  story_math: 'Act out the sum',
  word_search: 'Word search',
  tap_to_learn: 'Tap to learn',
}

const TEMPLATES_BY_TYPE: Record<string, readonly SceneTemplate[]> = {
  numeric_input: ['count_and_tap', 'story_math'],
  sequence_order: ['put_in_order'],
  single_choice: ['tap_to_choose'],
  multi_choice: ['pick_all', 'sort_into_groups'],
  match_pairs: ['drag_to_target'],
  short_text: ['word_search'],
  instruction: ['tap_to_learn'],
}

export function templatesFor(type: string): readonly SceneTemplate[] {
  return TEMPLATES_BY_TYPE[type] ?? []
}

export function sceneOf(step: Step): Scene | undefined {
  return step.config?.scene
}

export function withScene(step: Step, scene: Scene | undefined): Step {
  const { scene: _old, ...config } = step.config ?? {}
  void _old
  if (scene) return { ...step, config: { ...config, scene } }
  if (Object.keys(config).length > 0) return { ...step, config }
  const { config: _config, ...rest } = step
  void _config
  return rest
}

const fold = (text: string): string => text.normalize('NFC').trim().toLowerCase()

/** Letters as a reader sees them, so that a Hindi consonant and its vowel sign stay in one cell. */
export function letters(word: string): string[] {
  const clean = word.normalize('NFC').trim()
  const segmenter = new Intl.Segmenter(undefined, { granularity: 'grapheme' })
  return Array.from(segmenter.segment(clean), (s) => s.segment)
}

export function clampCount(answer: number | undefined): number {
  if (answer === undefined || !Number.isFinite(answer)) return MIN_COUNT
  return Math.min(MAX_COUNT, Math.max(MIN_COUNT, Math.round(answer)))
}

// ------------------------------------------------------------------------------------------------ stories

const counted = (scene: Scene): number[] => (scene.actors ?? []).filter((a) => a.role === 'counted').map((a) => a.count ?? 0)

/** The answer a story comes to, or null when its groups do not suit its operation. */
export function storyResult(scene: Scene): number | null {
  const counts = counted(scene)
  const story = scene.story
  if (!story) return null
  if (story.operation === 'add') return counts.length >= 2 && counts.length <= 3 ? counts.reduce((a, b) => a + b, 0) : null
  if (counts.length !== 1) return null
  if (story.operation === 'take_away') return story.take && story.take <= counts[0]! ? counts[0]! - story.take : null
  return story.groups ? counts[0]! * story.groups : null
}

/** How many pictures a story puts on the screen. */
export function storyPictures(scene: Scene): number {
  const total = counted(scene).reduce((a, b) => a + b, 0)
  return scene.story?.operation === 'equal_groups' ? total * (scene.story.groups ?? 0) : total
}

const within = (n: number): number => Math.min(MAX_COUNT, Math.max(1, n))

/** Switches a story to another operation, with starting numbers that come to the answer where that is possible. */
export function withOperation(step: Step, operation: StoryOperation): Step {
  const scene = sceneOf(step)
  if (!scene) return step
  const answer = Number.isInteger(step.key?.answer) ? (step.key!.answer as number) : 2
  const old = (scene.actors ?? []).filter((a) => a.role === 'counted')
  const decorations = (scene.actors ?? []).filter((a) => a.role === 'decoration')
  const used = new Set((scene.actors ?? []).map((a) => a.id))
  const group = (i: number, count: number): SceneActor => {
    const before = old[i] ?? { id: actorId(used), role: 'counted' as const, label: old[0]?.label ?? '' }
    return { ...before, count }
  }
  let story: SceneStory = { operation }
  let groups: SceneActor[]
  if (operation === 'add') {
    const first = within(Math.ceil(answer / 2))
    groups = [group(0, first), group(1, within(answer - first))]
  } else if (operation === 'take_away') {
    const start = within(answer + 2)
    story = { operation, take: Math.max(1, start - answer) }
    groups = [group(0, start)]
  } else {
    const n = [2, 3, 4, 5, 6].find((g) => answer % g === 0 && answer / g <= MAX_COUNT) ?? 2
    story = { operation, groups: n }
    groups = [group(0, within(Math.round(answer / n)))]
  }
  return withScene(step, { ...scene, story, actors: [...groups, ...decorations] })
}

// ------------------------------------------------------------------------------------------------ actors

function actorId(used: Set<string>): string {
  let n = 1
  while (used.has(`a${n}`)) n++
  used.add(`a${n}`)
  return `a${n}`
}

/** One actor per option, in option order, keeping the picture and brief already chosen for that option. */
function actorsFor(items: readonly Choice[], role: ActorRole, old: readonly SceneActor[], used: Set<string>): SceneActor[] {
  return items.map((item) => {
    const before = old.find((a) => a.role === role && a.ref === item.id)
    const label = item.label.trim().slice(0, MAX_LABEL)
    const image = before ? before.image : item.image
    return {
      id: before?.id ?? actorId(used),
      role,
      label,
      ref: item.id,
      ...(before?.picture_brief ? { picture_brief: before.picture_brief } : {}),
      ...(image ? { image } : {}),
    }
  })
}

/** Keeps a scene in line with its step after the options, pairs or answer were edited. */
export function syncScene(step: Step): Step {
  const scene = sceneOf(step)
  if (!scene) return step
  if (!templatesFor(step.type).includes(scene.template)) return withScene(step, undefined)
  if (scene.template === 'word_search' || scene.template === 'tap_to_learn') return step
  const old = scene.actors ?? []
  const used = new Set(old.map((a) => a.id))
  const decorations = old.filter((a) => a.role === 'decoration')
  let actors: SceneActor[]
  switch (scene.template) {
    case 'count_and_tap': {
      const before = old.find((a) => a.role === 'counted')
      actors = [{ ...(before ?? { id: actorId(used), role: 'counted' as const, label: '' }), count: clampCount(step.key?.answer) }]
      break
    }
    case 'tap_to_choose':
    case 'pick_all':
      actors = actorsFor(step.config?.options ?? [], 'choice', old, used)
      break
    case 'sort_into_groups':
      actors = actorsFor(step.config?.options ?? [], 'draggable', old, used)
      break
    case 'put_in_order':
      actors = actorsFor(step.config?.items ?? [], 'draggable', old, used)
      break
    case 'story_math':
      // The groups are the author's: the answer alone does not say how the story goes.
      return step
    case 'drag_to_target':
      actors = [
        ...actorsFor(step.config?.left ?? [], 'draggable', old, used),
        ...actorsFor(step.config?.right ?? [], 'target', old, used),
      ]
      break
  }
  return withScene(step, { ...scene, actors: [...actors, ...decorations] })
}

// ------------------------------------------------------------------------------------------------ word search

export interface WordCandidate {
  step_id: string
  word: string
}

/** The word a short-answer step would hide: its first accepted answer that is one word of a size that fits. */
export function wordFor(step: Step): string | undefined {
  if (step.type !== 'short_text' || step.enabled === false) return undefined
  return (step.key?.accepted ?? [])
    .map((a) => a.trim())
    .find((a) => !/\s/.test(a) && a.length <= 40 && letters(a).length >= 2 && letters(a).length <= GRID_MAX)
}

/** Which other word search already holds each step. */
export function coveredSteps(steps: readonly Step[], except: string): Map<string, string> {
  const out = new Map<string, string>()
  for (const s of steps) {
    const scene = sceneOf(s)
    if (s.id === except || scene?.template !== 'word_search') continue
    for (const w of scene.words ?? []) out.set(w.step_id, s.id)
  }
  return out
}

/** Steps whose word can go into this step's word search (this step first). */
export function wordCandidates(step: Step, steps: readonly Step[]): WordCandidate[] {
  const covered = coveredSteps(steps, step.id)
  const ordered = [step, ...steps.filter((s) => s.id !== step.id)]
  return ordered.flatMap((s) => {
    const word = wordFor(s)
    if (!word || covered.has(s.id) || (s.id !== step.id && sceneOf(s))) return []
    return [{ step_id: s.id, word }]
  })
}

const STEPS: Record<WordDirection, readonly [number, number]> = { right: [0, 1], down: [1, 0], down_right: [1, 1] }
const LATIN = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ'
const DEVANAGARI = 'कखगघचछजझटठडढतथदधनपफबभमयरलवशसह'

function random(seed: number): () => number {
  let state = seed >>> 0 || 1
  return () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0
    return state / 4294967296
  }
}

function hash(text: string): number {
  let h = 2166136261
  for (const ch of text) h = Math.imul(h ^ ch.codePointAt(0)!, 16777619)
  return h >>> 0
}

/**
 * Lays the words out in a square grid and fills the rest. The same words and seed always give the same grid.
 * Returns null when there are no words, too many, a repeat, or they cannot be fitted.
 */
export function buildWordSearch(words: readonly WordCandidate[], seed = 0): { cells: string[][]; words: SceneWord[] } | null {
  if (words.length === 0 || words.length > MAX_SCENE_WORDS) return null
  if (new Set(words.map((w) => fold(w.word))).size !== words.length) return null
  const split = words.map((w) => ({ ...w, parts: letters(w.word).map((c) => c.toUpperCase()) }))
  const longest = Math.max(...split.map((w) => w.parts.length))
  if (longest > GRID_MAX || split.some((w) => w.parts.length < 2)) return null
  const rand = random(hash(words.map((w) => w.word).join('|')) + seed)
  const first = Math.max(GRID_MIN, longest, Math.min(GRID_MAX, words.length + 2))
  const order = split.map((_, i) => i).sort((a, b) => split[b]!.parts.length - split[a]!.parts.length)

  for (let size = first; size <= GRID_MAX; size++) {
    for (let attempt = 0; attempt < 20; attempt++) {
      const cells: string[][] = Array.from({ length: size }, () => Array<string>(size).fill(''))
      const placed: SceneWord[] = []
      for (const index of order) {
        const w = split[index]!
        const spots: { row: number; col: number; direction: WordDirection }[] = []
        for (const direction of Object.keys(STEPS) as WordDirection[]) {
          const [dr, dc] = STEPS[direction]
          for (let row = 0; row + dr * (w.parts.length - 1) < size; row++) {
            for (let col = 0; col + dc * (w.parts.length - 1) < size; col++) {
              if (w.parts.every((p, i) => ['', p].includes(cells[row + dr * i]![col + dc * i]!))) spots.push({ row, col, direction })
            }
          }
        }
        const spot = spots[Math.floor(rand() * spots.length)]
        if (!spot) break
        const [dr, dc] = STEPS[spot.direction]
        w.parts.forEach((p, i) => (cells[spot.row + dr * i]![spot.col + dc * i] = p))
        placed[index] = { step_id: w.step_id, word: w.word, ...spot }
      }
      if (placed.filter(Boolean).length !== split.length) continue
      const alphabet = split.some((w) => /[\u0900-\u097f]/.test(w.word)) ? DEVANAGARI : LATIN
      for (const row of cells) row.forEach((c, i) => (row[i] = c || alphabet[Math.floor(rand() * alphabet.length)]!))
      return { cells, words: placed }
    }
  }
  return null
}

export function gridSpells(cells: readonly (readonly string[])[], entry: SceneWord): boolean {
  const [dr, dc] = STEPS[entry.direction]
  const word = fold(entry.word)
  let built = ''
  for (let r = entry.row, c = entry.col; r < cells.length && c < cells[r]!.length; r += dr, c += dc) {
    built += fold(cells[r]![c]!)
    if (built === word) return true
    if (!word.startsWith(built)) return false
  }
  return false
}

/** After a step was removed: word searches forget its word (and go away if nothing is left to find). */
export function forgetStep(steps: readonly Step[], removedId: string): Step[] {
  return steps.map((s) => {
    const scene = sceneOf(s)
    if (scene?.template !== 'word_search' || !scene.words?.some((w) => w.step_id === removedId)) return s
    const words = scene.words.filter((w) => w.step_id !== removedId)
    return withScene(s, words.length > 0 ? { ...scene, words } : undefined)
  })
}

// ------------------------------------------------------------------------------------------------ stickers

/** Adds an empty sticker to a tap_to_learn scene. */
export function addSticker(step: Step): Step {
  const scene = sceneOf(step)
  if (!scene || scene.template !== 'tap_to_learn') return step
  const actors = scene.actors ?? []
  if (actors.filter((a) => a.role === 'sticker').length >= MAX_STICKERS) return step
  const used = new Set(actors.map((a) => a.id))
  return withScene(step, { ...scene, actors: [...actors, { id: actorId(used), role: 'sticker', label: '', info: '' }] })
}

export function removeSticker(step: Step, id: string): Step {
  const scene = sceneOf(step)
  if (!scene) return step
  return withScene(step, { ...scene, actors: (scene.actors ?? []).filter((a) => a.id !== id) })
}

// ------------------------------------------------------------------------------------------------ new scenes

/** A first scene built from what the step already says, or null when the step cannot take that template. */
export function newScene(step: Step, template: SceneTemplate, steps: readonly Step[] = [step]): Step | null {
  if (!templatesFor(step.type).includes(template)) return null
  if (template === 'word_search') {
    const candidates = wordCandidates(step, steps)
    if (candidates[0]?.step_id !== step.id) return null
    const unique = candidates.filter((c, i) => candidates.findIndex((o) => fold(o.word) === fold(c.word)) === i)
    for (let n = Math.min(unique.length, MAX_SCENE_WORDS); n > 0; n--) {
      const built = buildWordSearch(unique.slice(0, n))
      if (built) return withScene(step, { scene_version: 1, template, grid: { cells: built.cells }, words: built.words })
    }
    return null
  }
  if (template === 'tap_to_learn') {
    const blank = (id: string): SceneActor => ({ id, role: 'sticker', label: '', info: '' })
    return withScene(step, { scene_version: 1, template, actors: [blank('a1'), blank('a2')] })
  }
  const base: Scene = { scene_version: 1, template, motions: { enter: 'pop_in', on_tap: 'bounce' }, actors: [] }
  if (template === 'count_and_tap') base.layout = 'scatter'
  else if (template === 'tap_to_choose') base.layout = 'row'
  else if (template === 'pick_all') base.layout = 'grid'
  else if (template === 'drag_to_target') base.layout = 'two_sides'
  else if (template === 'put_in_order') base.layout = 'row'
  else if (template === 'story_math') {
    base.layout = 'row'
    return withOperation(withScene(step, { ...base, story: { operation: 'add' } }), 'add')
  } else {
    base.layout = 'bins_bottom'
    base.bins = [
      { id: 'yes', label: '' },
      { id: 'no', label: '' },
    ]
    base.select_bin = 'yes'
  }
  return syncScene(withScene(step, base))
}

// ------------------------------------------------------------------------------------------------ checks

/** What is still wrong or missing in a step's scene, in plain words. */
export function sceneProblems(step: Step, steps: readonly Step[] = [step]): string[] {
  const scene = sceneOf(step)
  if (!scene || step.enabled === false) return []
  const out: string[] = []
  if (!templatesFor(step.type).includes(scene.template)) return ['This kind of exercise cannot use this scene.']
  if (step.scoring?.mode === 'none' && scene.template !== 'tap_to_learn') out.push('A scene needs an exercise that is marked automatically.')
  const actors = scene.actors ?? []
  if (actors.some((a) => !a.label.trim())) out.push('Name every picture in the scene.')
  if (actors.some((a) => a.image && !a.image.alt.trim()) || (scene.background && !scene.background.image.alt.trim())) {
    out.push('Describe every picture in the scene.')
  }
  const options = step.config?.options ?? []
  switch (scene.template) {
    case 'count_and_tap': {
      const answer = step.key?.answer
      if (answer === undefined || !Number.isInteger(answer) || answer < MIN_COUNT || answer > MAX_COUNT) {
        out.push(`Counting scenes need a whole number from ${MIN_COUNT} to ${MAX_COUNT} as the answer.`)
      }
      if (step.key?.tolerance) out.push('Counting scenes need the exact number (no tolerance).')
      break
    }
    case 'tap_to_choose':
    case 'pick_all':
      if (options.length > MAX_SCENE_CHOICES) out.push(`A scene can show at most ${MAX_SCENE_CHOICES} choices.`)
      break
    case 'sort_into_groups':
      if (options.length > MAX_SCENE_CHOICES) out.push(`A scene can show at most ${MAX_SCENE_CHOICES} items to sort.`)
      if ((scene.bins ?? []).some((b) => !b.label.trim())) out.push('Name both groups.')
      break
    case 'drag_to_target':
      if (Math.max(step.config?.left?.length ?? 0, step.config?.right?.length ?? 0) > MAX_SCENE_PAIRS) {
        out.push(`A matching scene can show at most ${MAX_SCENE_PAIRS} pairs.`)
      }
      break
    case 'put_in_order':
      if ((step.config?.items?.length ?? 0) > MAX_ORDER_ITEMS) out.push(`A scene can show at most ${MAX_ORDER_ITEMS} items to order.`)
      if (scene.line && (!scene.line.start.trim() || !scene.line.end.trim())) out.push('Name both ends of the number line.')
      break
    case 'story_math': {
      const result = storyResult(scene)
      if (result === null) out.push('The groups do not suit this kind of sum.')
      else if (result !== step.key?.answer) out.push(`The story comes to ${result}, but the answer is ${step.key?.answer ?? 'not set'}.`)
      if (storyPictures(scene) > MAX_STORY_PICTURES) out.push(`A story can show at most ${MAX_STORY_PICTURES} pictures.`)
      if (step.key?.tolerance) out.push('Story sums need the exact number (no tolerance).')
      break
    }
    case 'tap_to_learn': {
      const stickers = actors.filter((a) => a.role === 'sticker')
      if (stickers.length < MIN_STICKERS || stickers.length > MAX_STICKERS) {
        out.push(`A tap-to-learn scene needs ${MIN_STICKERS} to ${MAX_STICKERS} stickers.`)
      }
      if (stickers.some((a) => !(a.info ?? '').trim())) out.push('Write what every sticker tells the child.')
      if (stickers.some((a) => (a.x === undefined) !== (a.y === undefined))) out.push('Place every sticker on the picture, or leave its place open.')
      break
    }
    case 'word_search': {
      const words = scene.words ?? []
      const cells = scene.grid?.cells ?? []
      const covered = coveredSteps(steps, step.id)
      if (!words.some((w) => w.step_id === step.id)) out.push('The word search must include the word of this exercise.')
      for (const w of words) {
        const other = steps.find((s) => s.id === w.step_id)
        if (!other || other.type !== 'short_text' || other.enabled === false) {
          out.push(`"${w.word}" belongs to an exercise that is gone, hidden or no longer a short answer.`)
          continue
        }
        if (!(other.key?.accepted ?? []).some((a) => fold(a) === fold(w.word))) {
          out.push(`"${w.word}" is no longer an accepted answer. Make the grid again.`)
        }
        if (covered.has(w.step_id)) out.push(`"${w.word}" is already in another word search.`)
        if (w.step_id !== step.id && sceneOf(other)) out.push(`The exercise for "${w.word}" cannot have its own scene.`)
        if (!gridSpells(cells, w)) out.push(`The grid does not spell "${w.word}". Make the grid again.`)
      }
      break
    }
  }
  return out
}

export function sceneImages(scene: Scene | undefined): ImageRef[] {
  if (!scene) return []
  return [...(scene.background ? [scene.background.image] : []), ...(scene.actors ?? []).flatMap((a) => (a.image ? [a.image] : []))]
}
