import { useEffect, useRef, useState } from 'react'
import type { AiImageQuality, AiImageResult, AiImageStyle } from '../../api/types'
import type { ImageRef } from '../../domain/builder'
import {
  altFromDescription,
  dataUrl,
  MAX_DESCRIPTION_CHARS,
  pictureFile,
  QUALITY_CHOICES,
  remainingNote,
  STYLE_CHOICES,
} from '../../domain/aiImages'
import { ConfirmDialog } from '../ConfirmDialog'
import { ErrorPanel } from '../ErrorPanel'
import { useBuilder } from './BuilderContext'

interface Props {
  /** Names the picture for screen readers, e.g. "Picture for choice B". */
  label: string
  /** Fills the description box, e.g. with what was just searched for in the library. */
  initialDescription?: string
  /** The picture was uploaded to the activity and is ready to use. */
  onPicked(picture: ImageRef): void
  onCancel(): void
}

const MESSAGES = {
  ai_image_rejected: 'The picture could not be made from that description. Change the description and try again.',
  ai_limit_reached: 'You have reached the daily limit for generated pictures. Try again tomorrow.',
  ai_unavailable: 'Picture generation is not available right now. Try again in a moment.',
  activity_locked: 'This activity can no longer be edited, so no picture can be added.',
}

type Phase = 'form' | 'working' | 'results'

/** Describe a picture, wait for the generator, look at the result and use it (or try again). Nothing is saved until "Use". */
export function GenerateImageDialog({ label, initialDescription = '', onPicked, onCancel }: Props) {
  const { generate, upload } = useBuilder()
  const [description, setDescription] = useState(initialDescription)
  const [style, setStyle] = useState<AiImageStyle>('storybook')
  const [quality, setQuality] = useState<AiImageQuality>('medium')
  const [count, setCount] = useState(1)
  const [avoidText, setAvoidText] = useState(true)
  const [phase, setPhase] = useState<Phase>('form')
  const [result, setResult] = useState<AiImageResult | null>(null)
  const [chosen, setChosen] = useState(0)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<Error | null>(null)
  const abort = useRef<AbortController | null>(null)
  const closed = useRef(false)

  useEffect(
    () => () => {
      closed.current = true
      abort.current?.abort()
    },
    [],
  )

  const ready = description.trim() !== ''

  async function make() {
    setError(null)
    setPhase('working')
    const controller = new AbortController()
    abort.current = controller
    try {
      const out = await generate(
        { description: description.trim(), style, quality, n: count, avoid_text: avoidText },
        controller.signal,
      )
      if (closed.current) return
      setResult(out)
      setChosen(0)
      setPhase('results')
    } catch (e) {
      if (closed.current) return
      setError(e instanceof Error ? e : new Error(String(e)))
      setPhase('form')
    }
  }

  async function saveChosen() {
    const picked = result?.images[chosen]
    if (!result || !picked) return
    setSaving(true)
    setError(null)
    try {
      const asset = await upload(pictureFile(picked.b64_json, picked.mime_type), result.generation_id)
      onPicked({ asset: asset.id, alt: altFromDescription(description) })
    } catch (e) {
      if (closed.current) return
      setError(e instanceof Error ? e : new Error(String(e)))
      setSaving(false)
    }
  }

  const left = result ? remainingNote(result.remaining_today) : null

  return (
    <ConfirmDialog
      title={`Generate a picture (${label})`}
      confirmLabel={phase === 'results' ? 'Use this picture' : count === 1 ? 'Make picture' : 'Make pictures'}
      busy={phase === 'working' || saving}
      cancelWhileBusy={phase === 'working'}
      confirmDisabled={phase === 'form' ? !ready : phase === 'results' ? !result : true}
      onConfirm={() => void (phase === 'results' ? saveChosen() : make())}
      onCancel={onCancel}
    >
      {phase === 'working' && (
        <div role="status" className="ai-working">
          <p className="panel-title">Making your picture…</p>
          <p>This usually takes 20 to 60 seconds. You can cancel and carry on with something else.</p>
        </div>
      )}

      {phase === 'form' && (
        <>
          <p>
            Describe what the picture should show: what is in it, how many, the colours and the setting. The more exact you are,
            the better it matches.
          </p>
          <label className="field">
            <span className="field-label">Describe the picture</span>
            <textarea
              rows={5}
              maxLength={MAX_DESCRIPTION_CHARS}
              value={description}
              placeholder="For example: three red apples in a wooden bowl on a kitchen table"
              onChange={(e) => setDescription(e.target.value)}
            />
          </label>
          <div className="ai-options">
            <label className="field">
              <span className="field-label">Style</span>
              <select value={style} onChange={(e) => setStyle(e.target.value as AiImageStyle)}>
                {STYLE_CHOICES.map((s) => (
                  <option key={s.value} value={s.value}>
                    {s.label} — {s.hint}
                  </option>
                ))}
              </select>
            </label>
            <label className="field">
              <span className="field-label">Detail</span>
              <select value={quality} onChange={(e) => setQuality(e.target.value as AiImageQuality)}>
                {QUALITY_CHOICES.map((q) => (
                  <option key={q.value} value={q.value}>
                    {q.label} — {q.hint}
                  </option>
                ))}
              </select>
            </label>
            <label className="field">
              <span className="field-label">How many to make</span>
              <select value={count} onChange={(e) => setCount(Number(e.target.value))}>
                <option value={1}>1 picture</option>
                <option value={2}>2 pictures to choose from</option>
              </select>
            </label>
          </div>
          <label className="field field-check">
            <input type="checkbox" checked={avoidText} onChange={(e) => setAvoidText(e.target.checked)} />
            <span>Keep words and numbers out of the picture (generated words are often misspelled)</span>
          </label>
          {error && <ErrorPanel error={error} messages={MESSAGES} />}
        </>
      )}

      {phase === 'results' && result && (
        <>
          <fieldset className="ai-results">
            <legend className="field-label">{result.images.length === 1 ? 'Your picture' : 'Choose a picture'}</legend>
            {result.images.map((image, i) => (
              <label key={i} className={i === chosen ? 'ai-result ai-result-chosen' : 'ai-result'}>
                {result.images.length > 1 && (
                  <input type="radio" name="ai-pick" checked={i === chosen} onChange={() => setChosen(i)} />
                )}
                <img src={dataUrl(image)} alt={`Generated picture ${i + 1}: ${altFromDescription(description)}`} />
              </label>
            ))}
          </fieldset>
          <p className="muted">
            Look closely before you use it: pictures made by AI can contain mistakes, odd details or misspelled words.
            {left && ` ${left}`}
          </p>
          <button type="button" className="btn btn-small" onClick={() => setPhase('form')} disabled={saving}>
            Change the description and try again
          </button>
          {error && <ErrorPanel error={error} messages={MESSAGES} />}
        </>
      )}
    </ConfirmDialog>
  )
}
