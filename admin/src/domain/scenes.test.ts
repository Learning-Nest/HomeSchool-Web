import { describe, expect, it } from 'vitest'
import {
  addChoice,
  addPair,
  blankStep,
  changeStepType,
  duplicateStep,
  imageRefs,
  removeChoice,
  removePair,
  removeStep,
  resizeSteps,
  setChoiceLabel,
  stepHints,
  usedAssetIds,
  type Definition,
  type Step,
} from './builder'
import {
  buildWordSearch,
  clampCount,
  coveredSteps,
  forgetStep,
  gridSpells,
  letters,
  newScene,
  sceneImages,
  sceneOf,
  sceneProblems,
  storyPictures,
  storyResult,
  syncScene,
  templatesFor,
  withOperation,
  withScene,
  wordCandidates,
  wordFor,
  type SceneTemplate,
} from './scenes'

const options = (...labels: string[]) => labels.map((label, i) => ({ id: 'abcdefghij'[i]!, label }))
const choice = (type: string, ...labels: string[]): Step => ({
  id: 's1',
  type,
  prompt: 'Pick',
  config: { options: options(...labels) },
  key: { correct: ['a'] },
  skills: [{ code: 'X', weight: 1 }],
})
const number = (answer?: number): Step => ({ id: 's1', type: 'numeric_input', prompt: 'How many?', key: answer === undefined ? {} : { answer } })
const word = (id: string, ...accepted: string[]): Step => ({ id, type: 'short_text', prompt: 'Name it', config: { max_len: 60 }, key: { accepted } })
const match = (n: number): Step => ({
  id: 's1',
  type: 'match_pairs',
  prompt: 'Match',
  config: {
    left: Array.from({ length: n }, (_, i) => ({ id: `l${i + 1}`, label: `L${i + 1}` })),
    right: Array.from({ length: n }, (_, i) => ({ id: `r${i + 1}`, label: `R${i + 1}` })),
  },
  key: { pairs: Array.from({ length: n }, (_, i) => [`l${i + 1}`, `r${i + 1}`] as [string, string]) },
})
const make = (step: Step, template: SceneTemplate, steps?: Step[]) => newScene(step, template, steps)!
const def = (...steps: Step[]): Definition => ({ schema_version: 2, steps })

describe('which steps can have a scene', () => {
  it.each([
    ['numeric_input', ['count_and_tap', 'story_math']],
    ['single_choice', ['tap_to_choose']],
    ['multi_choice', ['pick_all', 'sort_into_groups']],
    ['match_pairs', ['drag_to_target']],
    ['short_text', ['word_search']],
    ['instruction', ['tap_to_learn']],
    ['media_prompt', []],
    ['sequence_order', ['put_in_order']],
    ['timer_task', []],
    ['audio_record', []],
    ['photo_evidence', []],
    ['reflection', []],
    ['parent_checklist', []],
    ['nonsense', []],
  ])('%s', (type, expected) => {
    expect(templatesFor(type)).toEqual(expected)
  })

  it('refuses a template that does not belong to the step', () => {
    expect(newScene(number(3), 'tap_to_choose')).toBeNull()
    expect(newScene(choice('single_choice', 'x', 'y'), 'pick_all')).toBeNull()
  })
})

describe('letters', () => {
  it.each([
    ['cat', ['c', 'a', 't']],
    ['  cat  ', ['c', 'a', 't']],
    ['गाय', ['गा', 'य']],
    ['', []],
  ])('%s', (input, expected) => {
    expect(letters(input)).toEqual(expected)
  })
})

describe('clampCount', () => {
  it.each([
    [undefined, 2],
    [Number.NaN, 2],
    [-4, 2],
    [0, 2],
    [1, 2],
    [2, 2],
    [7, 7],
    [7.4, 7],
    [12, 12],
    [13, 12],
    [1000, 12],
  ])('%s -> %s', (input, expected) => {
    expect(clampCount(input)).toBe(expected)
  })
})

describe('new scenes', () => {
  it('counts as many pictures as the answer', () => {
    const scene = sceneOf(make(number(5), 'count_and_tap'))!
    expect(scene).toMatchObject({ scene_version: 1, template: 'count_and_tap', layout: 'scatter' })
    expect(scene.actors).toEqual([{ id: 'a1', role: 'counted', label: '', count: 5 }])
  })

  it('gives each option a choice with its label and picture', () => {
    const step = choice('single_choice', 'apple', 'chair')
    step.config!.options![0]!.image = { asset: 'p1', alt: 'apple' }
    expect(sceneOf(make(step, 'tap_to_choose'))!.actors).toEqual([
      { id: 'a1', role: 'choice', label: 'apple', ref: 'a', image: { asset: 'p1', alt: 'apple' } },
      { id: 'a2', role: 'choice', label: 'chair', ref: 'b' },
    ])
  })

  it('starts a sorting scene with two unnamed groups', () => {
    const scene = sceneOf(make(choice('multi_choice', 'milk', 'cotton'), 'sort_into_groups'))!
    expect(scene.bins).toEqual([
      { id: 'yes', label: '' },
      { id: 'no', label: '' },
    ])
    expect(scene.select_bin).toBe('yes')
    expect(scene.actors!.map((a) => a.role)).toEqual(['draggable', 'draggable'])
  })

  it('makes left items draggable and right items targets', () => {
    const scene = sceneOf(make(match(2), 'drag_to_target'))!
    expect(scene.layout).toBe('two_sides')
    expect(scene.actors!.map((a) => `${a.role}:${a.ref}`)).toEqual(['draggable:l1', 'draggable:l2', 'target:r1', 'target:r2'])
    expect(new Set(scene.actors!.map((a) => a.id)).size).toBe(4)
  })

  it('never puts the answer key in a scene', () => {
    for (const step of [make(choice('multi_choice', 'a', 'b'), 'pick_all'), make(match(3), 'drag_to_target')]) {
      expect(JSON.stringify(sceneOf(step))).not.toMatch(/correct|pairs|answer|accepted/)
    }
  })

  it('leaves the rest of the step as it was', () => {
    const step = choice('single_choice', 'x', 'y')
    const made = make(step, 'tap_to_choose')
    expect(made.key).toEqual(step.key)
    expect(made.config!.options).toEqual(step.config!.options)
  })
})

describe('keeping a scene in step with its exercise', () => {
  const sorting = () => make(choice('multi_choice', 'milk', 'cotton', 'honey'), 'pick_all')
  const refs = (s: Step) => sceneOf(s)!.actors!.map((a) => a.ref)

  it('does nothing without a scene', () => {
    const step = choice('single_choice', 'x', 'y')
    expect(syncScene(step)).toBe(step)
  })

  it('follows added, removed and renamed options', () => {
    let step = sorting()
    step = syncScene(addChoice(step, 'options'))
    expect(refs(step)).toEqual(['a', 'b', 'c', 'd'])
    step = syncScene(removeChoice(step, 'options', 1))
    expect(refs(step)).toEqual(['a', 'c', 'd'])
    step = syncScene(setChoiceLabel(step, 'options', 0, 'curd'))
    expect(sceneOf(step)!.actors![0]!.label).toBe('curd')
    expect(new Set(sceneOf(step)!.actors!.map((a) => a.id)).size).toBe(3)
  })

  it('keeps pictures and briefs with their option', () => {
    let step = sorting()
    const scene = sceneOf(step)!
    step = withScene(step, {
      ...scene,
      actors: scene.actors!.map((a) => (a.ref === 'c' ? { ...a, picture_brief: 'a jar', image: { asset: 'j', alt: 'jar' } } : a)),
    })
    step = syncScene(removeChoice(step, 'options', 0))
    expect(sceneOf(step)!.actors!.find((a) => a.ref === 'c')).toMatchObject({ picture_brief: 'a jar', image: { asset: 'j', alt: 'jar' } })
  })

  it('does not bring back a picture the author removed', () => {
    const step = choice('single_choice', 'x', 'y')
    step.config!.options![0]!.image = { asset: 'p', alt: 'x' }
    let made = make(step, 'tap_to_choose')
    const scene = sceneOf(made)!
    made = withScene(made, { ...scene, actors: scene.actors!.map(({ image: _image, ...a }) => a) })
    expect(sceneOf(syncScene(made))!.actors![0]!.image).toBeUndefined()
  })

  it('follows pairs being added and removed', () => {
    let step = make(match(3), 'drag_to_target')
    step = syncScene(addPair(step))
    expect(refs(step)).toHaveLength(8)
    step = syncScene(removePair(step, 0))
    expect(refs(step)).toEqual(['l2', 'l3', 'l4', 'r2', 'r3', 'r4'])
  })

  it('follows the number, within what a scene can show', () => {
    const step = make(number(3), 'count_and_tap')
    const at = (answer: number) => sceneOf(syncScene({ ...step, key: { answer } }))!.actors![0]!.count
    expect([at(9), at(1), at(50)]).toEqual([9, 2, 12])
  })

  it('keeps decorations', () => {
    let step = make(number(3), 'count_and_tap')
    const scene = sceneOf(step)!
    step = withScene(step, { ...scene, actors: [...scene.actors!, { id: 'd1', role: 'decoration', label: 'tree' }] })
    expect(sceneOf(syncScene(step))!.actors!.map((a) => a.role)).toEqual(['counted', 'decoration'])
  })

  it('drops a scene the step type cannot have', () => {
    const step = make(number(3), 'count_and_tap')
    expect(sceneOf(syncScene({ ...step, type: 'instruction' }))).toBeUndefined()
  })

  it.each(['instruction', 'short_text', 'numeric_input', 'multi_choice'])('loses the scene when the kind changes to %s', (type) => {
    const step = make(choice('single_choice', 'x', 'y'), 'tap_to_choose')
    expect(sceneOf(changeStepType(step, type))).toBeUndefined()
  })

  it('removes an empty config together with the scene', () => {
    const step = make(number(3), 'count_and_tap')
    expect(withScene(step, undefined)).not.toHaveProperty('config')
  })
})

describe('word search', () => {
  it.each([
    ['cat', 'cat'],
    ['  cow  ', 'cow'],
    ['गाय', 'गाय'],
    ['ice cream', undefined],
    ['a', undefined],
    ['abcdefghij', 'abcdefghij'],
    ['abcdefghijk', undefined],
  ])('takes %s as %s', (accepted, expected) => {
    expect(wordFor(word('s1', accepted))).toBe(expected)
  })

  it('takes the first accepted answer that fits, and nothing from hidden or other steps', () => {
    expect(wordFor(word('s1', 'a big cat', 'cat'))).toBe('cat')
    expect(wordFor({ ...word('s1', 'cat'), enabled: false })).toBeUndefined()
    expect(wordFor(number(3))).toBeUndefined()
  })

  const sets = [
    ['cat'],
    ['cat', 'cow'],
    ['elephant', 'giraffe', 'tiger', 'lion'],
    ['abcdefghij'],
    ['one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight'],
    ['गाय', 'बकरी', 'घोड़ा'],
  ]
  it.each(sets.flatMap((s) => [0, 1, 2, 3, 4].map((seed) => [s.join(' '), seed] as const)))(
    'lays out "%s" (seed %s) so that every word can be read',
    (joined, seed) => {
      const input = joined.split(' ').map((w, i) => ({ step_id: `s${i}`, word: w }))
      const built = buildWordSearch(input, seed)!
      const size = built.cells.length
      expect(size).toBeGreaterThanOrEqual(4)
      expect(size).toBeLessThanOrEqual(10)
      expect(built.cells.every((row) => row.length === size && row.every((c) => c !== '' && c.length <= 8))).toBe(true)
      expect(built.words.map((w) => w.word)).toEqual(input.map((w) => w.word))
      for (const w of built.words) expect(gridSpells(built.cells, w)).toBe(true)
      expect(buildWordSearch(input, seed)).toEqual(built)
    },
  )

  it.each([
    ['no words', []],
    ['too many', ['aa', 'bb', 'cc', 'dd', 'ee', 'ff', 'gg', 'hh', 'ii']],
    ['a repeat in another case', ['cat', 'CAT']],
    ['a word too long', ['abcdefghijk']],
    ['one letter', ['a']],
  ])('gives nothing for %s', (_name, words) => {
    expect(buildWordSearch(words.map((w, i) => ({ step_id: `s${i}`, word: w })))).toBeNull()
  })

  it('does not read a wrong or out-of-range place', () => {
    const cells = [['C', 'A', 'T', 'X']]
    const at = (row: number, col: number) => gridSpells(cells, { step_id: 's', word: 'cat', row, col, direction: 'right' })
    expect([at(0, 0), at(0, 1), at(1, 0), at(0, 9)]).toEqual([true, false, false, false])
  })

  it('offers the other short answers that are free', () => {
    const steps = [word('s1', 'cat'), word('s2', 'cow'), word('s3', 'two words'), { ...word('s4', 'dog'), enabled: false }, number(3)]
    expect(wordCandidates(steps[0]!, steps).map((c) => c.word)).toEqual(['cat', 'cow'])
    expect(wordCandidates(steps[1]!, steps).map((c) => c.word)).toEqual(['cow', 'cat'])
  })

  it('takes every free word, each only once, and marks them as covered', () => {
    const steps = [word('s1', 'cat'), word('s2', 'cow'), word('s3', 'Cat')]
    const made = make(steps[0]!, 'word_search', steps)
    expect(sceneOf(made)!.words!.map((w) => w.step_id)).toEqual(['s1', 's2'])
    const all = [made, steps[1]!, steps[2]!]
    expect([...coveredSteps(all, 's2')]).toEqual([
      ['s1', 's1'],
      ['s2', 's1'],
    ])
    expect(newScene(steps[1]!, 'word_search', all)).toBeNull()
    expect(sceneProblems(made, all)).toEqual([])
  })

  it('cannot start without a usable word of its own', () => {
    const steps = [word('s1', 'two words'), word('s2', 'cow')]
    expect(newScene(steps[0]!, 'word_search', steps)).toBeNull()
  })

  it('forgets a removed step, and goes away with its last word', () => {
    const steps = [word('s1', 'cat'), word('s2', 'cow')]
    const all = [make(steps[0]!, 'word_search', steps), steps[1]!]
    expect(sceneOf(forgetStep(all, 's2')[0]!)!.words!.map((w) => w.word)).toEqual(['cat'])
    expect(sceneOf(removeStep(def(...all), 1).steps[0]!)!.words).toHaveLength(1)
    expect(sceneOf(resizeSteps(def(...all), 1).steps[0]!)!.words).toHaveLength(1)
    expect(sceneOf(forgetStep([{ ...all[0]!, id: 'x' }], 's1')[0]!)!.words).toHaveLength(1)
    const only = [make(word('s1', 'cat'), 'word_search')]
    expect(sceneOf(forgetStep(only, 's1')[0]!)).toBeUndefined()
  })

  it('is not shared with a copy of its step, unlike other scenes', () => {
    const search = duplicateStep(def(make(word('s1', 'cat'), 'word_search')), 0)
    expect(search.steps.map((s) => Boolean(sceneOf(s)))).toEqual([true, false])
    const count = duplicateStep(def(make(number(3), 'count_and_tap')), 0)
    expect(count.steps.map((s) => Boolean(sceneOf(s)))).toEqual([true, true])
  })
})

describe('what is still wrong', () => {
  const named = (step: Step): Step => {
    const scene = sceneOf(step)!
    return withScene(step, { ...scene, actors: scene.actors?.map((a) => ({ ...a, label: a.label || 'thing' })) })
  }

  it.each([
    named(make(number(2), 'count_and_tap')),
    named(make(number(12), 'count_and_tap')),
    make(choice('single_choice', 'x', 'y'), 'tap_to_choose'),
    make(choice('multi_choice', 'x', 'y'), 'pick_all'),
    make(match(5), 'drag_to_target'),
    make(word('s1', 'cat'), 'word_search'),
  ])('finds nothing in a good scene %#', (step) => {
    expect(sceneProblems(step)).toEqual([])
  })

  it.each([undefined, 0, 1, 13, 2.5])('flags a count of %s', (answer) => {
    expect(sceneProblems(named(make(number(answer), 'count_and_tap'))).join()).toContain('whole number from 2 to 12')
  })

  it.each<[string, Step, string]>([
    ['a tolerance', { ...named(make(number(3), 'count_and_tap')), key: { answer: 3, tolerance: 1 } }, 'tolerance'],
    ['an unnamed thing', make(number(3), 'count_and_tap'), 'Name every picture'],
    ['unscored', { ...named(make(number(3), 'count_and_tap')), scoring: { mode: 'none' } }, 'marked automatically'],
    ['nine choices', make(choice('multi_choice', ...'123456789'), 'pick_all'), 'at most 8 choices'],
    ['nine to sort', make(choice('multi_choice', ...'123456789'), 'sort_into_groups'), 'at most 8 items'],
    ['unnamed groups', make(choice('multi_choice', 'x', 'y'), 'sort_into_groups'), 'Name both groups'],
    ['six pairs', make(match(6), 'drag_to_target'), 'at most 5 pairs'],
    ['a changed answer', { ...make(word('s1', 'cat'), 'word_search'), key: { accepted: ['dog'] } }, 'no longer an accepted answer'],
    ['a scene on the wrong type', { ...make(number(3), 'count_and_tap'), type: 'instruction' }, 'cannot use this scene'],
  ])('flags %s', (_name, step, message) => {
    expect(sceneProblems(step).join()).toContain(message)
  })

  it('flags pictures without a description', () => {
    const step = named(make(number(3), 'count_and_tap'))
    const withBackground = withScene(step, { ...sceneOf(step)!, background: { image: { asset: 'b', alt: ' ' } } })
    expect(sceneProblems(withBackground)).toEqual(['Describe every picture in the scene.'])
  })

  it('flags word search words whose step changed', () => {
    const steps = [word('s1', 'cat'), word('s2', 'cow')]
    const made = make(steps[0]!, 'word_search', steps)
    expect(sceneProblems(made, [made]).join()).toContain('gone, hidden')
    expect(sceneProblems(made, [made, { ...steps[1]!, enabled: false }]).join()).toContain('gone, hidden')
    expect(sceneProblems(made, [made, make(steps[1]!, 'word_search')]).join()).toContain('already in another word search')
    const broken = withScene(made, { ...sceneOf(made)!, grid: { cells: Array(4).fill(['Z', 'Z', 'Z', 'Z']) } })
    expect(sceneProblems(broken, [broken, steps[1]!]).join()).toContain('does not spell')
  })

  it('says nothing about a hidden exercise, and reaches the step hints', () => {
    const step = make(number(30), 'count_and_tap')
    expect(sceneProblems({ ...step, enabled: false })).toEqual([])
    expect(stepHints(step).join()).toContain('whole number')
    expect(stepHints(blankStep('numeric_input', 's1')).join()).not.toContain('scene')
  })
})

describe('scene pictures', () => {
  it('counts as pictures the activity uses', () => {
    let step = make(number(3), 'count_and_tap')
    const scene = sceneOf(step)!
    step = withScene(step, {
      ...scene,
      background: { image: { asset: 'bg', alt: 'sky' } },
      actors: scene.actors!.map((a) => ({ ...a, image: { asset: 'apple', alt: 'apple' } })),
    })
    expect(imageRefs(def(step)).map((r) => r.asset)).toEqual(['bg', 'apple'])
    expect(usedAssetIds(def(step))).toEqual(new Set(['bg', 'apple']))
    expect(sceneImages(undefined)).toEqual([])
  })
})

const order = (n: number): Step => ({
  id: 's1',
  type: 'sequence_order',
  prompt: 'Order',
  config: { items: Array.from({ length: n }, (_, i) => ({ id: `i${i + 1}`, label: `I${i + 1}` })) },
  key: { correct_order: Array.from({ length: n }, (_, i) => `i${i + 1}`) },
})
const problems = (step: Step) => sceneProblems(step).join(' ')

describe('put in order', () => {
  it('makes one draggable picture per item, in item order, and leaves the key alone', () => {
    const step = make(order(3), 'put_in_order')
    expect(sceneOf(step)!.actors!.map((a) => [a.role, a.ref])).toEqual([
      ['draggable', 'i1'],
      ['draggable', 'i2'],
      ['draggable', 'i3'],
    ])
    expect(step.key).toEqual(order(3).key)
    expect(sceneProblems(step)).toEqual([])
  })

  it('shows at most eight items', () => {
    expect(problems(make(order(8), 'put_in_order'))).toBe('')
    expect(problems(make(order(9), 'put_in_order'))).toContain('at most 8 items')
  })

  it('wants both ends of a number line named', () => {
    const step = make(order(3), 'put_in_order')
    const scene = sceneOf(step)!
    const half = withScene(step, { ...scene, layout: 'number_line', line: { start: 'small', end: ' ' } })
    expect(problems(half)).toContain('both ends')
    const full = withScene(step, { ...scene, layout: 'number_line', line: { start: 'small', end: 'big' } })
    expect(problems(full)).toBe('')
  })
})

describe('story sums', () => {
  it.each([1, 2, 5, 12, 20, 24])('starts as two groups that add up (%i), when two groups can hold it', (answer) => {
    const step = make(number(answer), 'story_math')
    const result = storyResult(sceneOf(step)!)!
    if (answer >= 2) expect(result).toBe(answer)
    else expect(result).not.toBe(answer) // one cannot be made from two groups of at least one
  })

  it.each([
    ['add', 7],
    ['take_away', 3],
    ['take_away', 0],
    ['equal_groups', 12],
    ['equal_groups', 9],
  ] as const)('%s comes to the answer %i', (operation, answer) => {
    const step = withOperation(make(number(answer), 'story_math'), operation)
    expect(storyResult(sceneOf(step)!)).toBe(answer)
  })

  it('keeps the name of the thing when the kind of sum changes', () => {
    const step = make(number(6), 'story_math')
    const scene = sceneOf(step)!
    const named = withScene(step, { ...scene, actors: scene.actors!.map((a) => ({ ...a, label: 'apple' })) })
    for (const operation of ['take_away', 'equal_groups', 'add'] as const) {
      const actors = sceneOf(withOperation(named, operation))!.actors!
      expect(actors.every((a) => a.label === 'apple')).toBe(true)
      expect(new Set(actors.map((a) => a.id)).size).toBe(actors.length)
    }
  })

  it('counts every picture on the screen', () => {
    expect(storyPictures(sceneOf(withOperation(make(number(12), 'story_math'), 'equal_groups'))!)).toBe(12)
    expect(storyPictures(sceneOf(withOperation(make(number(3), 'story_math'), 'take_away'))!)).toBe(5)
  })

  it('says when the story and the answer disagree', () => {
    const step = make(number(7), 'story_math')
    expect(problems({ ...step, key: { answer: 8 } })).toContain('comes to 7, but the answer is 8')
    expect(problems({ ...step, key: { answer: 7, tolerance: 1 } })).toContain('no tolerance')
    expect(problems(syncScene({ ...step, key: { answer: 8 } }))).toContain('comes to 7')
  })
})

describe('tap to learn', () => {
  const lesson: Step = { id: 's1', type: 'instruction', prompt: 'Our neighbourhood has many helpers.' }
  const tell = (step: Step) => sceneProblems(step).join(' | ')
  const filled = (): Step => {
    const step = newScene(lesson, 'tap_to_learn')!
    const scene = sceneOf(step)!
    return withScene(step, { ...scene, actors: scene.actors!.map((a, i) => ({ ...a, label: `Place ${i + 1}`, info: 'It helps us.' })) })
  }

  it('starts with two empty stickers and asks for their words', () => {
    const step = newScene(lesson, 'tap_to_learn')!
    expect(sceneOf(step)!.actors!.map((a) => a.role)).toEqual(['sticker', 'sticker'])
    expect(tell(step)).toContain('Name every picture')
    expect(tell(step)).toContain('what every sticker tells')
  })

  it('needs no marking and is fine once every sticker has a name and words', () => {
    expect(tell({ ...filled(), scoring: { mode: 'none' } })).toBe('')
  })

  it('wants every sticker placed, or none', () => {
    const step = filled()
    const scene = sceneOf(step)!
    const half = withScene(step, { ...scene, actors: scene.actors!.map((a, i) => (i === 0 ? { ...a, x: 0.4 } : a)) })
    expect(tell(half)).toContain('Place every sticker')
  })

  it('takes two to eight stickers', async () => {
    const { addSticker, removeSticker, MAX_STICKERS } = await import('./scenes')
    let step = filled()
    for (let i = 0; i < 10; i++) step = addSticker(step)
    expect(sceneOf(step)!.actors).toHaveLength(MAX_STICKERS)
    const one = removeSticker(filled(), 'a2')
    expect(tell(one)).toContain('needs 2 to 8 stickers')
  })

  it('is only for instruction steps and goes when the kind changes', () => {
    expect(newScene(number(3), 'tap_to_learn')).toBeNull()
    expect(sceneOf(syncScene({ ...filled(), type: 'reflection' }))).toBeUndefined()
  })

  it('is left alone when other things in the exercise change', () => {
    const step = filled()
    expect(syncScene(step)).toEqual(step)
  })
})
