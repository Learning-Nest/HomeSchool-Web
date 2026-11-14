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

const png = (text: string) => btoa(text)
const generated = (images: string[], remaining: number | null = null) => () =>
  json(200, {
    generation_id: 'g1',
    images: images.map((b64) => ({ mime_type: 'image/png', b64_json: b64 })),
    remaining_today: remaining,
  })

async function openDialog() {
  const buttons = await screen.findAllByRole('button', { name: /Generate picture/ })
  fireEvent.click(buttons[0]!)
  return screen.findByRole('dialog')
}

describe('Generate picture', () => {
  it('is not offered when the generator is switched off', async () => {
    await open(serverFor([]))
    expect(screen.getAllByText(/Add picture/).length).toBeGreaterThan(0)
    expect(screen.queryByRole('button', { name: /Generate picture/ })).toBeNull()
  })

  it('is not offered when asking whether it is on fails', async () => {
    const handlers = serverFor([])
    handlers['GET /v1/admin/me'] = () => apiError(500, 'internal_error')
    await open(handlers)
    expect(screen.queryByRole('button', { name: /Generate picture/ })).toBeNull()
  })

  it('is offered at every place that takes a picture', async () => {
    await open(serverFor(['images.generate']))
    const generate = await screen.findAllByRole('button', { name: /Generate picture/ })
    const add = screen.getAllByText(/Add picture/)
    expect(generate.length).toBe(add.length)
    expect(generate.length).toBeGreaterThan(1)
  })

  it('makes a picture from a description, then uploads the one chosen and marks it as made with AI', async () => {
    const { calls } = await open(
      serverFor(['images.generate'], {
        'POST /v1/admin/activities/a1/images/generate': generated([png('first-picture')], 4),
        'POST /v1/admin/assets': () =>
          json(201, assetFixture({ id: 'img2', url: 'https://blob.test/img2.png', ai_generated: true })),
      }),
    )
    const dialog = await openDialog()
    const make = within(dialog).getByRole('button', { name: 'Make picture' }) as HTMLButtonElement
    expect(make.disabled).toBe(true)

    fireEvent.change(within(dialog).getByLabelText('Describe the picture'), {
      target: { value: '  Three red apples in a wooden bowl  ' },
    })
    fireEvent.change(within(dialog).getByLabelText('Style'), { target: { value: 'flat' } })
    fireEvent.change(within(dialog).getByLabelText('Detail'), { target: { value: 'high' } })
    fireEvent.click(make)

    expect(await within(dialog).findByText('Making your picture…')).toBeTruthy()
    const request = calls.find((c) => c.path === '/v1/admin/activities/a1/images/generate')
    expect(request?.body).toEqual({
      description: 'Three red apples in a wooden bowl',
      style: 'flat',
      quality: 'high',
      n: 1,
      avoid_text: true,
    })

    expect(await within(dialog).findByAltText(/Generated picture 1: Three red apples/)).toBeTruthy()
    expect(within(dialog).getByText(/You can make 4 more pictures today/)).toBeTruthy()

    fireEvent.click(within(dialog).getByRole('button', { name: 'Use this picture' }))
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())

    const upload = calls.find((c) => c.method === 'POST' && c.path === '/v1/admin/assets')
    expect(upload?.query.get('activity_id')).toBe('a1')
    expect(upload?.query.get('generation_id')).toBe('g1')
    expect(upload?.headers.get('Content-Type')).toBe('image/png')

    const alt = (await screen.findByLabelText(/Describe the picture \(/)) as HTMLInputElement
    expect(alt.value).toBe('Three red apples in a wooden bowl')
    expect(screen.getByText('Made with AI')).toBeTruthy()
  })

  it('lets the person choose between two pictures', async () => {
    const { calls } = await open(
      serverFor(['images.generate'], {
        'POST /v1/admin/activities/a1/images/generate': generated([png('one'), png('two')]),
        'POST /v1/admin/assets': () => json(201, assetFixture({ id: 'img3', ai_generated: true })),
      }),
    )
    const dialog = await openDialog()
    fireEvent.change(within(dialog).getByLabelText('Describe the picture'), { target: { value: 'A cat' } })
    fireEvent.change(within(dialog).getByLabelText('How many to make'), { target: { value: '2' } })
    fireEvent.click(within(dialog).getByRole('button', { name: 'Make pictures' }))

    const radios = await within(dialog).findAllByRole('radio')
    expect(radios).toHaveLength(2)
    fireEvent.click(radios[1]!)
    fireEvent.click(within(dialog).getByRole('button', { name: 'Use this picture' }))
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())

    const body = calls.find((c) => c.path === '/v1/admin/activities/a1/images/generate')?.body as { n: number }
    expect(body.n).toBe(2)
    expect(calls.some((c) => c.path === '/v1/admin/assets')).toBe(true)
  })

  it('says what went wrong in plain words and keeps the description', async () => {
    await open(
      serverFor(['images.generate'], {
        'POST /v1/admin/activities/a1/images/generate': () => apiError(422, 'ai_image_rejected'),
      }),
    )
    const dialog = await openDialog()
    fireEvent.change(within(dialog).getByLabelText('Describe the picture'), { target: { value: 'Something odd' } })
    fireEvent.click(within(dialog).getByRole('button', { name: 'Make picture' }))

    expect(await within(dialog).findByText(/could not be made from that description/)).toBeTruthy()
    expect((within(dialog).getByLabelText('Describe the picture') as HTMLTextAreaElement).value).toBe('Something odd')
  })

  it('explains a service that is down or a limit that is reached', async () => {
    let code = 'ai_unavailable'
    await open(
      serverFor(['images.generate'], {
        'POST /v1/admin/activities/a1/images/generate': () => apiError(code === 'ai_unavailable' ? 503 : 429, code),
      }),
    )
    const dialog = await openDialog()
    fireEvent.change(within(dialog).getByLabelText('Describe the picture'), { target: { value: 'A dog' } })
    fireEvent.click(within(dialog).getByRole('button', { name: 'Make picture' }))
    expect(await within(dialog).findByText(/not available right now/)).toBeTruthy()

    code = 'ai_limit_reached'
    fireEvent.click(within(dialog).getByRole('button', { name: 'Make picture' }))
    expect(await within(dialog).findByText(/daily limit for generated pictures/)).toBeTruthy()
  })

  it('can be cancelled while it is working, and then nothing is uploaded', async () => {
    const { calls } = await open(
      serverFor(['images.generate'], {
        'POST /v1/admin/activities/a1/images/generate': () => new Promise<Response>(() => {}),
      }),
    )
    const dialog = await openDialog()
    fireEvent.change(within(dialog).getByLabelText('Describe the picture'), { target: { value: 'A tree' } })
    fireEvent.click(within(dialog).getByRole('button', { name: 'Make picture' }))
    await within(dialog).findByText('Making your picture…')

    fireEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }))
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(calls.some((c) => c.path === '/v1/admin/assets')).toBe(false)
  })

  it('is not offered once the activity is no longer a draft', async () => {
    const handlers = serverFor(['images.generate'])
    handlers['GET /v1/admin/activities/a1'] = () => json(200, builderDetail({ status: 'in_review' }))
    await open(handlers)
    expect(screen.queryByRole('button', { name: /Generate picture/ })).toBeNull()
  })
})
