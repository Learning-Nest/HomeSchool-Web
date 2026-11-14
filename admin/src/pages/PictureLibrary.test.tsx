import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import {
  apiError,
  assetFixture,
  builderDetail,
  json,
  levelsFixture,
  makeClient,
  skillsFixture,
  storedSession,
  subjectsFixture,
  type Handler,
} from '../test/fakeApi'
import { renderApp } from '../test/renderApp'

const educator = () => ({ session: storedSession(1, Date.now() + 900_000, 'educator') })

const me = (capabilities: string[]) => () =>
  json(200, { user_id: 'u1', email: 'editor@example.com', full_name: 'Ed Itor', platform_role: 'educator', capabilities })

function serverFor(capabilities: string[], extra: Record<string, Handler> = {}) {
  return {
    'GET /v1/admin/me': me(capabilities),
    'GET /v1/admin/activities/a1': () => json(200, builderDetail()),
    'GET /v1/curriculum/subjects': () => json(200, subjectsFixture),
    'GET /v1/curriculum/levels': () => json(200, levelsFixture),
    'GET /v1/curriculum/skills': () => json(200, skillsFixture),
    'GET /v1/admin/activities/a1/assets': () => json(200, []),
    'GET /v1/admin/activities/a1/lessons': () => json(200, []),
    'GET /v1/curriculum/boards': () => json(200, []),
    ...extra,
  }
}

async function open(handlers: Record<string, Handler>) {
  const made = makeClient(handlers, educator())
  const view = renderApp(made.client, '/activities/a1/build')
  await screen.findByRole('heading', { name: 'Count to ten' })
  return { ...made, ...view }
}

const picture = (id: string, description: string, over: Record<string, unknown> = {}) => ({
  id,
  description,
  style: 'flat',
  width: 1024,
  height: 1024,
  bytes: 1000,
  uses: 3,
  created_at: '2026-01-01T00:00:00Z',
  created_by_name: 'Priya Rao',
  url: `https://blob.test/${id}.webp`,
  score: null,
  ...over,
})

const found = (items: ReturnType<typeof picture>[], has_more = false) => () =>
  json(200, { mode: 'keyword', items, has_more })

async function openDialog() {
  const buttons = await screen.findAllByRole('button', { name: /Find in library/ })
  fireEvent.click(buttons[0]!)
  return screen.findByRole('dialog')
}

describe('Picture library', () => {
  it('is not offered without the capability', async () => {
    await open(serverFor(['images.generate']))
    expect(screen.getAllByText(/Add picture/).length).toBeGreaterThan(0)
    expect(screen.queryByRole('button', { name: /Find in library/ })).toBeNull()
  })

  it('is offered at every place that takes a picture', async () => {
    await open(serverFor(['images.library']))
    const find = await screen.findAllByRole('button', { name: /Find in library/ })
    expect(find.length).toBe(screen.getAllByText(/Add picture/).length)
  })

  it('lists the most used pictures first, then searches and lets the person use one', async () => {
    const { calls } = await open(
      serverFor(['images.library'], {
        'GET /v1/admin/library/pictures': (call) =>
          call.query.get('q') === 'apples'
            ? found([picture('p2', 'Three red apples in a wooden bowl', { score: 1 })])()
            : found([picture('p1', 'A friendly cat')])(),
        'POST /v1/admin/activities/a1/assets/from-library': () =>
          json(201, assetFixture({ id: 'img9', url: 'https://blob.test/img9.png', ai_generated: true })),
      }),
    )
    const dialog = await openDialog()
    expect(await within(dialog).findByText('A friendly cat')).toBeTruthy()
    expect(within(dialog).getByText(/Priya Rao · used 3 times/)).toBeTruthy()
    const use = within(dialog).getByRole('button', { name: 'Use this picture' }) as HTMLButtonElement
    expect(use.disabled).toBe(true)

    fireEvent.change(within(dialog).getByLabelText('What should the picture show?'), { target: { value: ' apples ' } })
    fireEvent.click(within(dialog).getByRole('button', { name: 'Search' }))
    expect(await within(dialog).findByText('Three red apples in a wooden bowl')).toBeTruthy()
    expect(within(dialog).queryByText('A friendly cat')).toBeNull()
    const search = calls.filter((c) => c.path === '/v1/admin/library/pictures').pop()
    expect(search?.query.get('q')).toBe('apples')

    fireEvent.click(within(dialog).getByRole('radio'))
    fireEvent.click(within(dialog).getByRole('button', { name: 'Use this picture' }))
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())

    const added = calls.find((c) => c.path === '/v1/admin/activities/a1/assets/from-library')
    expect(added?.body).toEqual({ picture_id: 'p2' })
    expect(calls.some((c) => c.path === '/v1/admin/images/generate' || c.path.endsWith('/images/generate'))).toBe(false)
    const alt = (await screen.findByLabelText(/Describe the picture \(/)) as HTMLInputElement
    expect(alt.value).toBe('Three red apples in a wooden bowl')
    expect(screen.getByText('Made with AI')).toBeTruthy()
  })

  it('narrows by style', async () => {
    const { calls } = await open(
      serverFor(['images.library'], { 'GET /v1/admin/library/pictures': found([picture('p1', 'A cat')]) }),
    )
    const dialog = await openDialog()
    await within(dialog).findByText('A cat')
    fireEvent.change(within(dialog).getByLabelText('Style'), { target: { value: 'flat' } })
    fireEvent.click(within(dialog).getByRole('button', { name: 'Search' }))
    await waitFor(() =>
      expect(calls.filter((c) => c.path === '/v1/admin/library/pictures').pop()?.query.get('style')).toBe('flat'),
    )
  })

  it('loads more pictures when there are more', async () => {
    const { calls } = await open(
      serverFor(['images.library'], {
        'GET /v1/admin/library/pictures': (call) =>
          call.query.get('offset') === '0'
            ? found([picture('p1', 'First picture')], true)()
            : found([picture('p2', 'Second picture')])(),
      }),
    )
    const dialog = await openDialog()
    await within(dialog).findByText('First picture')
    fireEvent.click(within(dialog).getByRole('button', { name: 'Show more' }))
    expect(await within(dialog).findByText('Second picture')).toBeTruthy()
    expect(within(dialog).getByText('First picture')).toBeTruthy()
    expect(within(dialog).queryByRole('button', { name: 'Show more' })).toBeNull()
    expect(calls.filter((c) => c.path === '/v1/admin/library/pictures').pop()?.query.get('offset')).toBe('1')
  })

  it('says so when nothing matches, and offers to make a new picture with the search words', async () => {
    await open(
      serverFor(['images.library', 'images.generate'], { 'GET /v1/admin/library/pictures': found([]) }),
    )
    const dialog = await openDialog()
    fireEvent.change(await within(dialog).findByLabelText('What should the picture show?'), { target: { value: 'purple whale' } })
    fireEvent.click(within(dialog).getByRole('button', { name: 'Search' }))
    expect(await within(dialog).findByText('No pictures match that yet.')).toBeTruthy()

    fireEvent.click(within(dialog).getByRole('button', { name: 'Make a new picture instead' }))
    const generator = await screen.findByRole('dialog')
    expect((within(generator).getByLabelText('Describe the picture') as HTMLTextAreaElement).value).toBe('purple whale')
  })

  it('explains an activity that cannot take another picture and stays open', async () => {
    await open(
      serverFor(['images.library'], {
        'GET /v1/admin/library/pictures': found([picture('p1', 'A cat')]),
        'POST /v1/admin/activities/a1/assets/from-library': () => apiError(413, 'asset_too_large'),
      }),
    )
    const dialog = await openDialog()
    fireEvent.click(await within(dialog).findByRole('radio'))
    fireEvent.click(within(dialog).getByRole('button', { name: 'Use this picture' }))
    expect(await within(dialog).findByText(/reached its picture limit/)).toBeTruthy()
    expect(screen.getByRole('dialog')).toBeTruthy()
  })

  it('shows a failed search with a way to retry', async () => {
    let fail = true
    await open(
      serverFor(['images.library'], {
        'GET /v1/admin/library/pictures': () => (fail ? apiError(500, 'internal_error') : found([picture('p1', 'A cat')])()),
      }),
    )
    const dialog = await openDialog()
    const retry = await within(dialog).findByRole('button', { name: /Try again|Retry/ })
    fail = false
    fireEvent.click(retry)
    expect(await within(dialog).findByText('A cat')).toBeTruthy()
  })
})
