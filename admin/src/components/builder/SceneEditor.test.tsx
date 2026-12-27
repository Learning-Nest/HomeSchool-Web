import { fireEvent, render, screen, within } from '@testing-library/react'
import { useState } from 'react'
import { describe, expect, it } from 'vitest'
import type { Step } from '../../domain/builder'
import { newScene, sceneOf, type SceneTemplate } from '../../domain/scenes'
import { BuilderProvider, type BuilderEnv } from './BuilderContext'
import { StepCard } from './StepCard'

const env = (readOnly = false): BuilderEnv => ({
  assets: [],
  skills: [],
  upload: () => Promise.reject(new Error('no')),
  canGenerate: false,
  generate: () => Promise.reject(new Error('no')),
  canUseLibrary: false,
  searchLibrary: () => Promise.reject(new Error('no')),
  addFromLibrary: () => Promise.reject(new Error('no')),
  readOnly,
})

/** The card as the page uses it, remembering the latest step. */
function show(step: Step, others: Step[] = [], readOnly = false) {
  const latest = { step }
  function Harness() {
    const [value, setValue] = useState(step)
    latest.step = value
    return (
      <BuilderProvider env={env(readOnly)}>
        <StepCard
          step={value}
          steps={[value, ...others]}
          index={0}
          count={1}
          subject="MAT"
          problems={[]}
          onChange={setValue}
          onMove={() => undefined}
          onDuplicate={() => undefined}
          onRemove={() => undefined}
        />
      </BuilderProvider>
    )
  }
  render(<Harness />)
  return latest
}

const choice = (type = 'single_choice'): Step => ({
  id: 's1',
  type,
  prompt: 'Pick',
  config: {
    options: [
      { id: 'a', label: 'milk' },
      { id: 'b', label: 'cotton' },
    ],
  },
  key: { correct: ['a'] },
})
const number: Step = { id: 's1', type: 'numeric_input', prompt: 'How many?', key: { answer: 4 } }
const word = (id: string, w: string): Step => ({ id, type: 'short_text', prompt: 'Name', config: {}, key: { accepted: [w] } })
const click = (name: RegExp | string) => fireEvent.click(screen.getByRole('button', { name }))
const type = (label: RegExp | string, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } })
const withScene = (step: Step, template: SceneTemplate, steps?: Step[]) => newScene(step, template, steps)!

describe('SceneEditor', () => {
  it.each(['instruction', 'sequence_order', 'parent_checklist'])('offers nothing for %s', (kind) => {
    show({ id: 's1', type: kind, prompt: 'x' })
    expect(screen.queryByRole('group', { name: /Interactive scene/ })).toBeNull()
  })

  it('adds and removes a counting scene, leaving the answer alone', () => {
    const latest = show(number)
    click(/Add: Tap to count/)
    expect(sceneOf(latest.step)!.actors![0]!.count).toBe(4)
    type('What is being counted', 'apple')
    type(/Picture idea for/, 'a red apple')
    expect(sceneOf(latest.step)!.actors![0]).toMatchObject({ label: 'apple', picture_brief: 'a red apple' })
    type(/Picture idea for/, '')
    expect(sceneOf(latest.step)!.actors![0]).not.toHaveProperty('picture_brief')
    click(/Remove scene/)
    expect(latest.step).toEqual(number)
  })

  it('changes the arrangement and the movement', () => {
    const latest = show(withScene(number, 'count_and_tap'))
    type('Arrangement', 'grid')
    type('When tapped', 'wiggle')
    expect(sceneOf(latest.step)).toMatchObject({ layout: 'grid', motions: { enter: 'pop_in', on_tap: 'wiggle' } })
    type('When tapped', '')
    expect(sceneOf(latest.step)!.motions).toEqual({ enter: 'pop_in' })
  })

  it('updates the scene when the answer changes', () => {
    const latest = show(withScene(number, 'count_and_tap'))
    type(/correct number/i, '7')
    expect(sceneOf(latest.step)!.actors![0]!.count).toBe(7)
  })

  it('names the groups and picks which one is the answer', () => {
    const latest = show(choice('multi_choice'))
    click(/Add: Sort into two groups/)
    type('Name of group 1', 'from animals')
    type('Name of group 2', 'from plants')
    type('The answer is what the child drops into', 'no')
    expect(sceneOf(latest.step)).toMatchObject({
      select_bin: 'no',
      bins: [
        { id: 'yes', label: 'from animals' },
        { id: 'no', label: 'from plants' },
      ],
    })
  })

  it('swaps between the two multiple-choice scenes', () => {
    const latest = show(withScene(choice('multi_choice'), 'pick_all'))
    click(/Change to: Sort into two groups/)
    expect(sceneOf(latest.step)!.template).toBe('sort_into_groups')
    click(/Change to: Tap all that apply/)
    expect(sceneOf(latest.step)!.template).toBe('pick_all')
    expect(sceneOf(latest.step)).not.toHaveProperty('bins')
  })

  it('cannot add a word search without a usable word', () => {
    show(word('s1', 'two words'))
    expect((screen.getByRole('button', { name: /Add: Word search/ }) as HTMLButtonElement).disabled).toBe(true)
  })

  it('chooses the words and makes a new grid', () => {
    const steps = [word('s1', 'cat'), word('s2', 'cow')]
    const latest = show(withScene(steps[0]!, 'word_search', steps), [steps[1]!])
    const grid = screen.getByRole('table', { name: 'Word search grid' })
    expect(within(grid).getAllByRole('cell').length).toBeGreaterThanOrEqual(16)
    const [own, other] = screen.getAllByRole('checkbox', { name: /^c/ }) as HTMLInputElement[]
    expect(own!.disabled).toBe(true)
    fireEvent.click(other!)
    expect(sceneOf(latest.step)!.words!.map((w) => w.word)).toEqual(['cat'])
    fireEvent.click(other!)
    expect(sceneOf(latest.step)!.words!.map((w) => w.word)).toEqual(['cat', 'cow'])
    const before = JSON.stringify(sceneOf(latest.step)!.grid)
    click('Make a new grid')
    expect(JSON.stringify(sceneOf(latest.step)!.grid)).not.toBe(before)
  })

  it('says when the word belongs to another search', () => {
    const steps = [word('s1', 'cat'), word('s2', 'cow')]
    const holder = withScene(steps[1]!, 'word_search', [steps[1]!, steps[0]!])
    show(steps[0]!, [holder])
    expect(screen.getByText('This word is part of the word search in another exercise.')).toBeTruthy()
  })

  it('lists what is still missing', () => {
    show(withScene(number, 'count_and_tap'))
    expect(screen.getByText('Name every picture in the scene.')).toBeTruthy()
  })

  it('cannot be changed when the activity is read-only', () => {
    show(withScene(choice('multi_choice'), 'sort_into_groups'), [], true)
    expect(screen.queryByRole('button', { name: /Remove scene/ })).toBeNull()
    expect(screen.queryByRole('button', { name: /Change to/ })).toBeNull()
    expect((screen.getByLabelText('Name of group 1') as HTMLInputElement).disabled).toBe(true)
  })

  it('offers no scene when read-only and there is none', () => {
    show(number, [], true)
    expect(screen.queryByRole('button', { name: /Add:/ })).toBeNull()
  })
})
