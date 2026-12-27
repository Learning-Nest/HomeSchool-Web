import { STYLE_CHOICES } from './aiImages'
import { describe, expect, it } from 'vitest'
import { altFromDescription, dataUrl, MAX_ALT_CHARS, pictureFile, remainingNote } from './aiImages'

describe('pictureFile', () => {
  it('turns base64 into a file with the right type, name and bytes', async () => {
    const file = pictureFile(btoa('\x89PNG-bytes'), 'image/png')
    expect(file.type).toBe('image/png')
    expect(file.name).toBe('ai-picture.png')
    expect(file.size).toBe(10)
    const bytes = new Uint8Array(await file.arrayBuffer())
    expect(bytes[0]).toBe(0x89)
    expect(String.fromCharCode(...bytes.slice(1))).toBe('PNG-bytes')
  })

  it('picks the extension from the type', () => {
    expect(pictureFile(btoa('x'), 'image/webp').name).toBe('ai-picture.webp')
    expect(pictureFile(btoa('x'), 'image/jpeg').name).toBe('ai-picture.jpg')
  })
})

describe('altFromDescription', () => {
  it('keeps a short description as it is, on one line', () => {
    expect(altFromDescription('  A red\n  apple  on a table ')).toBe('A red apple on a table')
  })

  it('shortens a long one at a word and stays within the limit', () => {
    const long = 'a very long description of a picture '.repeat(20)
    const alt = altFromDescription(long)
    expect(alt.length).toBeLessThanOrEqual(MAX_ALT_CHARS)
    expect(alt.endsWith('…')).toBe(true)
    expect(alt.slice(0, -1).endsWith(' ')).toBe(false)
  })
})

describe('dataUrl and remainingNote', () => {
  it('builds a data URL', () => {
    expect(dataUrl({ mime_type: 'image/png', b64_json: 'AAAA' })).toBe('data:image/png;base64,AAAA')
  })

  it('says nothing without a limit, and counts what is left with one', () => {
    expect(remainingNote(null)).toBeNull()
    expect(remainingNote(3)).toBe('You can make 3 more pictures today.')
    expect(remainingNote(1)).toBe('You can make 1 more picture today.')
    expect(remainingNote(0)).toBe('That was your last picture for today.')
  })
})

describe('picture styles', () => {
  it('offers the sticker style for scene pictures', () => {
    expect(STYLE_CHOICES.map((s) => s.value)).toEqual(['storybook', 'flat', 'diagram', 'sticker', 'none'])
    expect(STYLE_CHOICES.find((s) => s.value === 'sticker')?.hint).toContain('no background')
  })
})
