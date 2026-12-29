import { render, screen, within } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { newScene, sceneOf, type SceneTemplate } from '../domain/scenes'
import type { Step } from '../domain/builder'
import { StepPreview } from './StepPreview'

const preview = (...steps: unknown[]) => render(<StepPreview definition={{ title: 't', steps }} />)
const scene = () => screen.getByRole('group', { name: /Interactive scene/ })
const choices: Step = {
  id: 's1',
  type: 'multi_choice',
  prompt: 'Pick',
  config: {
    options: [
      { id: 'a', label: 'milk' },
      { id: 'b', label: 'cotton' },
    ],
  },
  key: { correct: ['a'] },
}

describe('scene preview', () => {
  it('shows nothing extra for an ordinary step', () => {
    preview(choices)
    expect(screen.queryByRole('group', { name: /Interactive scene/ })).toBeNull()
  })

  it('repeats the counted picture', () => {
    const step = newScene({ id: 's1', type: 'numeric_input', prompt: 'n', key: { answer: 4 } }, 'count_and_tap')!
    const made = sceneOf(step)!
    preview({ ...step, config: { scene: { ...made, actors: [{ ...made.actors![0]!, label: 'apple' }] } } })
    expect(within(scene()).getAllByText('apple')).toHaveLength(4)
  })

  it.each<SceneTemplate>(['pick_all', 'sort_into_groups'])('shows the choices of %s', (template) => {
    preview(newScene(choices, template))
    expect(within(scene()).getByText('milk')).toBeTruthy()
    expect(within(scene()).getByText('cotton')).toBeTruthy()
  })

  it('shows the two groups', () => {
    preview(newScene(choices, 'sort_into_groups'))
    expect(within(scene()).getAllByText('Unnamed group')).toHaveLength(2)
  })

  it('shows the grid and the words of a word search', () => {
    preview(newScene({ id: 's1', type: 'short_text', prompt: 'n', key: { accepted: ['cat'] } }, 'word_search'))
    expect(within(scene()).getByRole('table')).toBeTruthy()
    expect(within(scene()).getByText('Find: cat')).toBeTruthy()
  })

  it('shows the groups of a story and the ends of a number line', () => {
    const made = newScene({ id: 's1', type: 'numeric_input', prompt: 'n', key: { answer: 6 } }, 'story_math')!
    const s = sceneOf(made)!
    preview({
      ...made,
      config: { scene: { ...s, story: { operation: 'equal_groups', groups: 2 }, actors: [{ ...s.actors![0]!, label: 'egg', count: 3 }] } },
    })
    expect(within(scene()).getByText('2 equal groups')).toBeTruthy()
    expect(within(scene()).getAllByText('egg')).toHaveLength(6)
  })

  it('names the ends of a number line', () => {
    preview({
      id: 's1',
      type: 'sequence_order',
      prompt: 'n',
      config: { scene: { template: 'put_in_order', actors: [], line: { start: 'small', end: 'big' } } },
    })
    expect(within(scene()).getByText(/small → big/)).toBeTruthy()
  })

  it.each([
    null,
    'x',
    5,
    {},
    { template: 3 },
  ])('ignores a scene that is not one: %s', (bad) => {
    preview({ id: 's1', type: 'instruction', prompt: 'x', config: { scene: bad } })
    expect(screen.queryByRole('group', { name: /Interactive scene/ })).toBeNull()
  })

  it.each([
    { template: 'count_and_tap', actors: 'no' },
    { template: 'count_and_tap', actors: [null, 3, { role: 'counted', count: 1e9 }] },
    { template: 'word_search', grid: { cells: [null, 'x'] }, words: 7 },
    { template: 'future_template', bins: {} },
  ])('survives a half-typed scene %#', (broken) => {
    preview({ id: 's1', type: 'instruction', prompt: 'x', config: { scene: broken } })
    expect(scene()).toBeTruthy()
  })
})
