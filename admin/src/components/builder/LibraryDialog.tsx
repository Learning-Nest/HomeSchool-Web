import { useCallback, useEffect, useRef, useState } from 'react'
import type { AiImageStyle, LibraryPicture, LibrarySearch } from '../../api/types'
import type { ImageRef } from '../../domain/builder'
import { altFromDescription, STYLE_CHOICES } from '../../domain/aiImages'
import { ConfirmDialog } from '../ConfirmDialog'
import { ErrorPanel } from '../ErrorPanel'
import { useRequest } from '../../hooks/useRequest'
import { useBuilder } from './BuilderContext'

interface Props {
  /** Names the picture for screen readers, e.g. "Picture for choice B". */
  label: string
  /** The picture was copied into the activity and is ready to use. */
  onPicked(picture: ImageRef): void
  /** The person did not find what they wanted: carry what they typed over to the generator. */
  onGenerate?(description: string): void
  onCancel(): void
}

const MESSAGES = {
  asset_too_large: 'This activity has reached its picture limit. Remove a picture first.',
  activity_locked: 'This activity can no longer be edited, so no picture can be added.',
  not_found: 'That picture is no longer in the library.',
}

const PAGE = 24

function shorten(text: string, max = 140): string {
  return text.length <= max ? text : `${text.slice(0, max - 1).trimEnd()}…`
}

/** Search the pictures other educators made with the generator and chose to use; using one costs nothing. */
export function LibraryDialog({ label, onPicked, onGenerate, onCancel }: Props) {
  const { searchLibrary, addFromLibrary, canGenerate } = useBuilder()
  const [text, setText] = useState('')
  const [style, setStyle] = useState<AiImageStyle | ''>('')
  const [applied, setApplied] = useState<{ q: string; style: AiImageStyle | '' }>({ q: '', style: '' })
  const [chosen, setChosen] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<Error | null>(null)
  const [more, setMore] = useState<{ after: LibrarySearch; items: LibraryPicture[]; hasMore: boolean; loading: boolean; error: Error | null } | null>(null)
  const closed = useRef(false)

  const fetchFirst = useCallback(
    (signal: AbortSignal) => searchLibrary({ q: applied.q, style: applied.style || undefined, limit: PAGE, offset: 0 }, signal),
    [searchLibrary, applied],
  )
  const first = useRequest(fetchFirst)

  // Extra pages belong to the first page they were loaded after: a new search makes them stale.
  const extra = more !== null && more.after === first.data ? more : null
  const items = [...(first.data?.items ?? []), ...(extra?.items ?? [])]
  const hasMore = extra ? extra.hasMore : (first.data?.has_more ?? false)
  const loading = first.loading || (extra?.loading ?? false)
  const searchError = first.error ?? extra?.error ?? null
  const picked = items.some((p) => p.id === chosen) ? chosen : null

  useEffect(
    () => () => {
      closed.current = true
    },
    [],
  )

  async function showMore() {
    const base = first.data
    if (!base) return
    const so_far = extra?.items ?? []
    setMore({ after: base, items: so_far, hasMore, loading: true, error: null })
    try {
      const out = await searchLibrary({ q: applied.q, style: applied.style || undefined, limit: PAGE, offset: base.items.length + so_far.length })
      if (closed.current) return
      setMore({ after: base, items: [...so_far, ...out.items], hasMore: out.has_more, loading: false, error: null })
    } catch (e) {
      if (closed.current) return
      setMore({ after: base, items: so_far, hasMore, loading: false, error: e instanceof Error ? e : new Error(String(e)) })
    }
  }

  function search(e: React.FormEvent) {
    e.preventDefault()
    setApplied({ q: text.trim(), style })
  }

  async function saveChosen() {
    const picture = items.find((p) => p.id === picked)
    if (!picture) return
    setSaving(true)
    setError(null)
    try {
      const asset = await addFromLibrary(picture.id)
      onPicked({ asset: asset.id, alt: altFromDescription(picture.description) })
    } catch (e) {
      if (closed.current) return
      setError(e instanceof Error ? e : new Error(String(e)))
      setSaving(false)
    }
  }

  const searching = applied.q !== '' || applied.style !== ''

  return (
    <ConfirmDialog
      title={`Find a picture in the library (${label})`}
      confirmLabel="Use this picture"
      busy={saving}
      confirmDisabled={picked === null}
      onConfirm={() => void saveChosen()}
      onCancel={onCancel}
    >
      <p>
        These pictures were made with the generator by other educators and chosen for their activities. Using one is free and
        quick.
      </p>
      <form className="library-search" onSubmit={search} role="search">
        <label className="field">
          <span className="field-label">What should the picture show?</span>
          <input
            type="search"
            maxLength={200}
            value={text}
            placeholder="For example: red apples in a bowl"
            onChange={(e) => setText(e.target.value)}
          />
        </label>
        <label className="field">
          <span className="field-label">Style</span>
          <select value={style} onChange={(e) => setStyle(e.target.value as AiImageStyle | '')}>
            <option value="">Any style</option>
            {STYLE_CHOICES.map((s) => (
              <option key={s.value} value={s.value}>
                {s.label}
              </option>
            ))}
          </select>
        </label>
        <button type="submit" className="btn btn-small" disabled={loading}>
          Search
        </button>
      </form>

      {searchError && <ErrorPanel error={searchError} onRetry={first.error ? first.reload : () => void showMore()} />}
      {first.loading && items.length === 0 && (
        <p role="status" className="muted">
          Looking…
        </p>
      )}

      {!first.loading && !searchError && items.length === 0 && (
        <div role="status" className="library-empty">
          <p>{searching ? 'No pictures match that yet.' : 'The library is empty so far. Pictures appear here once someone uses a generated one.'}</p>
          {canGenerate && onGenerate && (
            <button type="button" className="btn btn-small" onClick={() => onGenerate(applied.q)}>
              Make a new picture instead
            </button>
          )}
        </div>
      )}

      {items.length > 0 && (
        <fieldset className="library-results">
          <legend className="visually-hidden">Pictures in the library</legend>
          {items.map((p) => (
            <label key={p.id} className={p.id === picked ? 'library-item library-item-chosen' : 'library-item'}>
              <input type="radio" name="library-pick" className="visually-hidden" checked={p.id === picked} onChange={() => setChosen(p.id)} />
              {p.url ? <img src={p.url} alt="" /> : <span className="pic-missing">Preview not available</span>}
              <span className="library-text">{shorten(p.description)}</span>
              <span className="muted library-meta">
                {p.created_by_name ? `${p.created_by_name} · ` : ''}used {p.uses} {p.uses === 1 ? 'time' : 'times'}
              </span>
            </label>
          ))}
        </fieldset>
      )}

      {hasMore && (
        <button type="button" className="btn btn-small" disabled={loading} onClick={() => void showMore()}>
          {loading ? 'Loading…' : 'Show more'}
        </button>
      )}
      {items.length > 0 && canGenerate && onGenerate && (
        <p className="muted">
          Not what you need?{' '}
          <button type="button" className="link-button" onClick={() => onGenerate(applied.q)}>
            Make a new picture
          </button>
        </p>
      )}
      {error && <ErrorPanel error={error} messages={MESSAGES} />}
    </ConfirmDialog>
  )
}
