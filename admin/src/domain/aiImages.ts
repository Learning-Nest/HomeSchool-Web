import type { AiImageQuality, AiImageStyle } from '../api/types'

export const MAX_DESCRIPTION_CHARS = 4000
export const MAX_ALT_CHARS = 200

export const STYLE_CHOICES: readonly { value: AiImageStyle; label: string; hint: string }[] = [
  { value: 'storybook', label: 'Storybook', hint: 'Friendly, colourful picture book art' },
  { value: 'flat', label: 'Flat colours', hint: 'Simple shapes, clean and bold' },
  { value: 'diagram', label: 'Diagram', hint: 'A clear teaching diagram on a plain background' },
  { value: 'sticker', label: 'Sticker', hint: 'One cartoon thing with no background, for interactive scenes' },
  { value: 'none', label: 'Plain', hint: 'Exactly what you describe, no added style' },
]

export const QUALITY_CHOICES: readonly { value: AiImageQuality; label: string; hint: string }[] = [
  { value: 'low', label: 'Draft', hint: 'Fastest, good for trying ideas' },
  { value: 'medium', label: 'Standard', hint: 'Good for most activities' },
  { value: 'high', label: 'Detailed', hint: 'Slowest, finest detail' },
]

/** A picture that came back from the generator, as a File that goes through the normal upload. */
export function pictureFile(b64: string, mimeType: string, name = 'ai-picture'): File {
  const binary = atob(b64)
  const bytes = new Uint8Array(binary.length)
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i)
  const ext = mimeType === 'image/jpeg' ? 'jpg' : mimeType === 'image/webp' ? 'webp' : 'png'
  return new File([bytes], `${name}.${ext}`, { type: mimeType })
}

/** The first words of the description, as a starting point for the picture's text description (shown to screen readers). */
export function altFromDescription(description: string): string {
  const flat = description.replace(/\s+/g, ' ').trim()
  if (flat.length <= MAX_ALT_CHARS) return flat
  const cut = flat.slice(0, MAX_ALT_CHARS - 1)
  const lastSpace = cut.lastIndexOf(' ')
  return `${(lastSpace > 100 ? cut.slice(0, lastSpace) : cut).trimEnd()}…`
}

export function dataUrl(image: { mime_type: string; b64_json: string }): string {
  return `data:${image.mime_type};base64,${image.b64_json}`
}

/** "3 more pictures today", or nothing when there is no limit. */
export function remainingNote(remaining: number | null): string | null {
  if (remaining === null) return null
  if (remaining <= 0) return 'That was your last picture for today.'
  return `You can make ${remaining} more ${remaining === 1 ? 'picture' : 'pictures'} today.`
}
