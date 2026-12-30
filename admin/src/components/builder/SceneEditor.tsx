import { useState } from 'react'
import type { ImageRef, Step } from '../../domain/builder'
import {
  buildWordSearch,
  addSticker,
  MAX_BRIEF,
  MAX_INFO,
  MAX_STICKERS,
  removeSticker,
  MAX_LABEL,
  MAX_LINE_LABEL,
  MAX_SCENE_WORDS,
  newScene,
  sceneOf,
  storyResult,
  withOperation,
  syncScene,
  TEMPLATE_LABELS,
  templatesFor,
  withScene,
  wordCandidates,
  type Scene,
  type SceneActor,
  type SceneLayout,
  type SceneTemplate,
  type StoryOperation,
  type WordCandidate,
} from '../../domain/scenes'
import { useBuilder } from './BuilderContext'
import { ImageField } from './ImageField'

const LAYOUTS: Partial<Record<SceneTemplate, readonly SceneLayout[]>> = {
  count_and_tap: ['scatter', 'row', 'grid'],
  tap_to_choose: ['row', 'grid', 'scatter'],
  pick_all: ['grid', 'row', 'scatter'],
  put_in_order: ['row', 'grid', 'number_line'],
  story_math: ['row', 'grid', 'scatter'],
}
const LAYOUT_LABELS: Record<SceneLayout, string> = {
  scatter: 'Scattered',
  row: 'In a row',
  grid: 'In a grid',
  bins_bottom: 'Groups at the bottom',
  two_sides: 'Two sides',
  number_line: 'On a number line',
}
const ROLE_LABELS: Record<string, string> = {
  counted: 'Picture to count',
  choice: 'Choice',
  draggable: 'Item to drag',
  target: 'Place to drop on',
  decoration: 'Decoration',
  sticker: 'Sticker',
}

interface Props {
  step: Step
  /** Every exercise of the activity: a word search can hide the words of several. */
  steps: readonly Step[]
  index: number
  onChange(next: Step): void
}

/** Turns an exercise into something to tap or drag. The answer and its key stay exactly as they are. */
export function SceneEditor({ step, steps, index, onChange }: Props) {
  const { readOnly } = useBuilder()
  const templates = templatesFor(step.type)
  const scene = sceneOf(step)
  if (templates.length === 0) return null
  const name = `exercise ${index + 1}`

  if (!scene) {
    if (readOnly) return null
    const holder = steps.find((s) => s.id !== step.id && sceneOf(s)?.words?.some((w) => w.step_id === step.id))
    if (holder) {
      return <p className="muted">This word is part of the word search in another exercise.</p>
    }
    return (
      <fieldset className="scene-editor">
        <legend>Interactive scene (optional)</legend>
        {templates.map((t) => {
          const made = newScene(step, t, steps)
          return (
            <div key={t}>
              <button type="button" className="btn btn-small" disabled={!made} onClick={() => made && onChange(made)}>
                Add: {TEMPLATE_LABELS[t]}
                <span className="visually-hidden"> to {name}</span>
              </button>
              {!made && <span className="muted"> Add an accepted answer of one word, 2 to 10 letters, first.</span>}
            </div>
          )
        })}
      </fieldset>
    )
  }

  const update = (patch: Partial<Scene>) => onChange(withScene(step, { ...scene, ...patch }))
  const setActor = (id: string, patch: Partial<SceneActor>) =>
    update({ actors: (scene.actors ?? []).map((a) => (a.id === id ? { ...a, ...patch } : a)) })
  const layouts = LAYOUTS[scene.template]

  return (
    <fieldset className="scene-editor">
      <legend>Interactive scene: {TEMPLATE_LABELS[scene.template]}</legend>
      <p className="muted">Children on an older app see the ordinary exercise.</p>
      {!readOnly && (
        <div className="row-actions">
          {templates
            .filter((t) => t !== scene.template)
            .map((t) => (
              <button
                key={t}
                type="button"
                className="btn btn-small"
                onClick={() => onChange(newScene(withScene(step, undefined), t, steps) ?? step)}
              >
                Change to: {TEMPLATE_LABELS[t]}
              </button>
            ))}
          <button type="button" className="btn btn-small btn-danger-outline" onClick={() => onChange(withScene(step, undefined))}>
            Remove scene<span className="visually-hidden"> from {name}</span>
          </button>
        </div>
      )}

      {layouts && (
        <label className="field">
          <span className="field-label">Arrangement</span>
          <select value={scene.layout ?? layouts[0]} disabled={readOnly} onChange={(e) => {
              const { line: _old, ...rest } = scene
              void _old
              const layout = e.target.value as SceneLayout
              onChange(withScene(step, { ...(layout === 'number_line' ? scene : rest), layout }))
            }}
          >
            {layouts.map((l) => (
              <option key={l} value={l}>
                {LAYOUT_LABELS[l]}
              </option>
            ))}
          </select>
        </label>
      )}

      {scene.template !== 'word_search' && scene.template !== 'tap_to_learn' && (
        <label className="field">
          <span className="field-label">When tapped</span>
          <select
            value={scene.motions?.on_tap ?? ''}
            disabled={readOnly}
            onChange={(e) => {
              const { on_tap: _old, ...rest } = scene.motions ?? {}
              void _old
              const value = e.target.value as 'bounce' | 'wiggle' | 'pulse' | ''
              update({ motions: value ? { ...rest, on_tap: value } : rest })
            }}
          >
            <option value="">Stay still</option>
            <option value="bounce">Bounce</option>
            <option value="wiggle">Wiggle</option>
            <option value="pulse">Pulse</option>
          </select>
        </label>
      )}

      {scene.layout === 'number_line' &&
        (['start', 'end'] as const).map((end) => (
          <label key={end} className="field">
            <span className="field-label">{end === 'start' ? 'Left end of the line says' : 'Right end of the line says'}</span>
            <input
              type="text"
              maxLength={MAX_LINE_LABEL}
              value={scene.line?.[end] ?? ''}
              disabled={readOnly}
              onChange={(e) => {
                const { line: _old, ...rest } = scene
                void _old
                const line = { start: '', end: '', ...scene.line, [end]: e.target.value }
                onChange(withScene(step, line.start || line.end ? { ...rest, line } : rest))
              }}
            />
          </label>
        ))}

      {scene.template === 'story_math' && <StoryControls step={step} scene={scene} readOnly={readOnly} update={update} onChange={onChange} />}

      {scene.template === 'sort_into_groups' && (
        <>
          {(scene.bins ?? []).map((bin, i) => (
            <label key={bin.id} className="field">
              <span className="field-label">Name of group {i + 1}</span>
              <input
                type="text"
                maxLength={MAX_LABEL}
                value={bin.label}
                disabled={readOnly}
                onChange={(e) => update({ bins: (scene.bins ?? []).map((b) => (b.id === bin.id ? { ...b, label: e.target.value } : b)) })}
              />
            </label>
          ))}
          <label className="field">
            <span className="field-label">The answer is what the child drops into</span>
            <select value={scene.select_bin} disabled={readOnly} onChange={(e) => update({ select_bin: e.target.value })}>
              {(scene.bins ?? []).map((b, i) => (
                <option key={b.id} value={b.id}>
                  {b.label.trim() || `Group ${i + 1}`}
                </option>
              ))}
            </select>
          </label>
        </>
      )}

      {scene.template === 'word_search' ? (
        <WordSearchEditor step={step} steps={steps} scene={scene} readOnly={readOnly} update={update} />
      ) : scene.template === 'tap_to_learn' ? (
        <StickersEditor step={step} scene={scene} name={name} readOnly={readOnly} update={update} onChange={onChange} />
      ) : (
        <ul className="scene-actors">
          {(scene.actors ?? []).map((actor) => {
            const what = `${ROLE_LABELS[actor.role] ?? actor.role} ${actor.label || actor.id}`
            return (
              <li key={actor.id}>
                {actor.role === 'counted' && scene.template === 'story_math' ? (
                  <>
                    <label className="field">
                      <span className="field-label">What is in the group ({actor.id})</span>
                      <input
                        type="text"
                        maxLength={MAX_LABEL}
                        value={actor.label}
                        disabled={readOnly}
                        onChange={(e) => setActor(actor.id, { label: e.target.value })}
                      />
                    </label>
                    <NumberField
                      label={`How many in the group (${actor.id})`}
                      value={actor.count}
                      min={1}
                      max={12}
                      disabled={readOnly}
                      onChange={(count) => setActor(actor.id, { count })}
                    />
                  </>
                ) : actor.role === 'counted' ? (
                  <>
                    <label className="field">
                      <span className="field-label">What is being counted</span>
                      <input
                        type="text"
                        maxLength={MAX_LABEL}
                        value={actor.label}
                        disabled={readOnly}
                        onChange={(e) => setActor(actor.id, { label: e.target.value })}
                      />
                    </label>
                    <p className="muted">Shown {actor.count} times, the same as the correct number.</p>
                  </>
                ) : (
                  <p>
                    <strong>{ROLE_LABELS[actor.role] ?? actor.role}:</strong> {actor.label || <em>no text yet</em>}
                  </p>
                )}
                <label className="field">
                  <span className="field-label">Picture idea for {what}</span>
                  <input
                    type="text"
                    maxLength={MAX_BRIEF}
                    value={actor.picture_brief ?? ''}
                    disabled={readOnly}
                    onChange={(e) => {
                      const { picture_brief: _old, ...rest } = actor
                      void _old
                      const next = e.target.value ? { ...rest, picture_brief: e.target.value } : rest
                      update({ actors: (scene.actors ?? []).map((a) => (a.id === actor.id ? next : a)) })
                    }}
                  />
                </label>
                <ImageField
                  compact
                  label={`${what} in ${name}`}
                  value={actor.image}
                  onChange={(image: ImageRef | undefined) => {
                    const { image: _old, ...rest } = actor
                    void _old
                    const next = image ? { ...rest, image } : rest
                    update({ actors: (scene.actors ?? []).map((a) => (a.id === actor.id ? next : a)) })
                  }}
                />
              </li>
            )
          })}
        </ul>
      )}

      <p className="field-label">Background picture (optional)</p>
      <ImageField
        compact
        label={`background of ${name}`}
        value={scene.background?.image}
        onChange={(image) => {
          const { background: _old, ...rest } = scene
          void _old
          onChange(syncScene(withScene(step, image ? { ...rest, background: { image } } : rest)))
        }}
      />
    </fieldset>
  )
}

function StickersEditor({
  step,
  scene,
  name,
  readOnly,
  update,
  onChange,
}: {
  step: Step
  scene: Scene
  name: string
  readOnly: boolean
  update(patch: Partial<Scene>): void
  onChange(next: Step): void
}) {
  const stickers = (scene.actors ?? []).filter((a) => a.role === 'sticker')
  const [picked, setPicked] = useState<string | undefined>(stickers[0]?.id)
  const set = (id: string, patch: Partial<SceneActor>) =>
    update({ actors: (scene.actors ?? []).map((a) => (a.id === id ? { ...a, ...patch } : a)) })
  const clearPlace = (id: string) =>
    update({
      actors: (scene.actors ?? []).map((a) => {
        if (a.id !== id) return a
        const { x: _x, y: _y, ...rest } = a
        void _x
        void _y
        return rest
      }),
    })
  return (
    <div>
      <p className="muted">
        The child is asked to tap a picture. Tapping a sticker shows its name and what you write for it. Nothing is marked.
      </p>
      {!readOnly && stickers.length > 0 && (
        <>
          <label className="field">
            <span className="field-label">Place this sticker by clicking the map</span>
            <select value={picked ?? ''} onChange={(e) => setPicked(e.target.value)}>
              {stickers.map((a, i) => (
                <option key={a.id} value={a.id}>
                  {i + 1}. {a.label.trim() || 'Unnamed sticker'}
                </option>
              ))}
            </select>
          </label>
          <div
            role="group"
            aria-label={`Where the stickers go in ${name}`}
            style={{ position: 'relative', aspectRatio: '4 / 3', maxWidth: 360, border: '2px solid #999', borderRadius: 12, background: '#eef3f8', cursor: 'crosshair' }}
            onClick={(e) => {
              if (!picked) return
              const box = e.currentTarget.getBoundingClientRect()
              const round = (n: number) => Math.round(Math.min(1, Math.max(0, n)) * 100) / 100
              set(picked, { x: round((e.clientX - box.left) / box.width), y: round((e.clientY - box.top) / box.height) })
            }}
          >
            {stickers.map((a, i) =>
              a.x === undefined || a.y === undefined ? null : (
                <span
                  key={a.id}
                  style={{
                    position: 'absolute',
                    left: `${a.x * 100}%`,
                    top: `${a.y * 100}%`,
                    transform: 'translate(-50%, -50%)',
                    width: 28,
                    height: 28,
                    borderRadius: '50%',
                    background: a.id === picked ? '#f5b800' : '#fff',
                    border: '2px solid #333',
                    textAlign: 'center',
                    lineHeight: '24px',
                    fontWeight: 700,
                  }}
                >
                  {i + 1}
                </span>
              ),
            )}
          </div>
          <p className="muted">Stickers you do not place are spread out evenly.</p>
        </>
      )}
      <ul className="scene-actors">
        {stickers.map((actor, i) => {
          const what = `sticker ${i + 1}`
          return (
            <li key={actor.id}>
              <label className="field">
                <span className="field-label">Name of {what}</span>
                <input type="text" maxLength={MAX_LABEL} value={actor.label} disabled={readOnly} onChange={(e) => set(actor.id, { label: e.target.value })} />
              </label>
              <label className="field">
                <span className="field-label">What the child is told about {what}</span>
                <textarea rows={2} maxLength={MAX_INFO} value={actor.info ?? ''} disabled={readOnly} onChange={(e) => set(actor.id, { info: e.target.value })} />
              </label>
              <label className="field">
                <span className="field-label">Picture idea for {what}</span>
                <input
                  type="text"
                  maxLength={MAX_BRIEF}
                  value={actor.picture_brief ?? ''}
                  disabled={readOnly}
                  onChange={(e) => {
                    const { picture_brief: _old, ...rest } = actor
                    void _old
                    const next = e.target.value ? { ...rest, picture_brief: e.target.value } : rest
                    update({ actors: (scene.actors ?? []).map((a) => (a.id === actor.id ? next : a)) })
                  }}
                />
              </label>
              <ImageField
                compact
                label={`${what} in ${name}`}
                value={actor.image}
                onChange={(image: ImageRef | undefined) => {
                  const { image: _old, ...rest } = actor
                  void _old
                  const next = image ? { ...rest, image } : rest
                  update({ actors: (scene.actors ?? []).map((a) => (a.id === actor.id ? next : a)) })
                }}
              />
              {!readOnly && (
                <div className="row-actions">
                  {actor.x !== undefined && (
                    <button type="button" className="btn btn-small" onClick={() => clearPlace(actor.id)}>
                      Clear place of {what}
                    </button>
                  )}
                  <button type="button" className="btn btn-small btn-danger-outline" onClick={() => onChange(removeSticker(step, actor.id))}>
                    Remove {what}
                  </button>
                </div>
              )}
            </li>
          )
        })}
      </ul>
      {!readOnly && (
        <button type="button" className="btn btn-small" disabled={stickers.length >= MAX_STICKERS} onClick={() => onChange(addSticker(step))}>
          Add a sticker
        </button>
      )}
    </div>
  )
}

function NumberField({
  label,
  value,
  min,
  max,
  disabled,
  onChange,
}: {
  label: string
  value: number | undefined
  min: number
  max: number
  disabled: boolean
  onChange(n: number): void
}) {
  return (
    <label className="field">
      <span className="field-label">{label}</span>
      <select value={value} disabled={disabled} onChange={(e) => onChange(Number(e.target.value))}>
        {Array.from({ length: max - min + 1 }, (_, i) => min + i).map((n) => (
          <option key={n} value={n}>
            {n}
          </option>
        ))}
      </select>
    </label>
  )
}

function StoryControls({
  step,
  scene,
  readOnly,
  update,
  onChange,
}: {
  step: Step
  scene: Scene
  readOnly: boolean
  update(patch: Partial<Scene>): void
  onChange(next: Step): void
}) {
  const story = scene.story ?? { operation: 'add' as const }
  const actors = scene.actors ?? []
  const groups = actors.filter((a) => a.role === 'counted')
  const result = storyResult(scene)
  return (
    <>
      <label className="field">
        <span className="field-label">Kind of sum</span>
        <select
          value={story.operation}
          disabled={readOnly}
          onChange={(e) => onChange(withOperation(step, e.target.value as StoryOperation))}
        >
          <option value="add">Put groups together</option>
          <option value="take_away">Take some away</option>
          <option value="equal_groups">Equal groups</option>
        </select>
      </label>
      {story.operation === 'take_away' && (
        <NumberField label="How many are taken away" value={story.take} min={1} max={12} disabled={readOnly}
          onChange={(take) => update({ story: { ...story, take } })} />
      )}
      {story.operation === 'equal_groups' && (
        <NumberField label="How many groups" value={story.groups} min={2} max={6} disabled={readOnly}
          onChange={(n) => update({ story: { ...story, groups: n } })} />
      )}
      {story.operation === 'add' && !readOnly && (
        <div className="row-actions">
          {groups.length < 3 ? (
            <button type="button" className="btn btn-small" onClick={() => {
              let n = 1
              while (actors.some((a) => a.id === `a${n}`)) n++
              update({ actors: [...actors, { id: `a${n}`, role: 'counted', label: groups[0]?.label ?? '', count: 1 }] })
            }}>
              Add a third group
            </button>
          ) : (
            <button type="button" className="btn btn-small" onClick={() => update({ actors: actors.filter((a) => a.id !== groups[2]!.id) })}>
              Remove the third group
            </button>
          )}
        </div>
      )}
      <p className="muted">
        The story comes to {result ?? '?'}; the answer of the exercise is {step.key?.answer ?? 'not set'}.
      </p>
    </>
  )
}

function WordSearchEditor({
  step,
  steps,
  scene,
  readOnly,
  update,
}: {
  step: Step
  steps: readonly Step[]
  scene: Scene
  readOnly: boolean
  update(patch: Partial<Scene>): void
}) {
  const [seed, setSeed] = useState(0)
  const [failed, setFailed] = useState<string | null>(null)
  const candidates = wordCandidates(step, steps)
  const chosen = new Set((scene.words ?? []).map((w) => w.step_id))

  function rebuild(words: readonly WordCandidate[], nextSeed: number) {
    const built = buildWordSearch(words, nextSeed)
    if (!built) {
      setFailed('These words cannot go in one grid. Each word must be different and at most 10 letters.')
      return
    }
    setFailed(null)
    setSeed(nextSeed)
    update({ grid: { cells: built.cells }, words: built.words })
  }

  return (
    <div>
      <table className="word-grid" aria-label="Word search grid">
        <tbody>
          {(scene.grid?.cells ?? []).map((row, r) => (
            <tr key={r}>
              {row.map((cell, c) => (
                <td key={c}>{cell}</td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
      <p className="field-label">Words to find (up to {MAX_SCENE_WORDS})</p>
      <ul className="preview-options">
        {candidates.map((c) => (
          <li key={c.step_id}>
            <label className="check">
              <input
                type="checkbox"
                checked={chosen.has(c.step_id)}
                disabled={readOnly || c.step_id === step.id || (!chosen.has(c.step_id) && chosen.size >= MAX_SCENE_WORDS)}
                onChange={(e) =>
                  rebuild(
                    candidates.filter((o) => (o.step_id === c.step_id ? e.target.checked : chosen.has(o.step_id))),
                    seed,
                  )
                }
              />
              {c.word} <code>{c.step_id}</code>
            </label>
          </li>
        ))}
      </ul>
      {failed && (
        <p className="panel panel-error" role="alert">
          {failed}
        </p>
      )}
      {!readOnly && (
        <button
          type="button"
          className="btn btn-small"
          onClick={() => {
            const kept = candidates.filter((c) => chosen.has(c.step_id))
            rebuild(kept.length > 0 ? kept : candidates.slice(0, 1), seed + 1)
          }}
        >
          Make a new grid
        </button>
      )}
    </div>
  )
}
