/**
 * Geometry and pixel helpers behind <ImageEditor>. The editor shows the whole
 * image inside a stage (contain semantics, pannable and zoomable) with a crop
 * rectangle the user drags by its edges and corners, so the same few formulas
 * decide what is on screen and what is finally cropped. They live here — free
 * of the DOM — so the math can be unit-tested.
 */

export interface ImageSize { width: number; height: number }

export interface Rect { x: number; y: number; width: number; height: number }

/** The eight resize grips, named by compass point. */
export type CropHandle = 'nw' | 'n' | 'ne' | 'e' | 'se' | 's' | 'sw' | 'w'

export const CROP_HANDLES: CropHandle[] = ['nw', 'n', 'ne', 'e', 'se', 's', 'sw', 'w']

export function clamp(value: number, min: number, max: number) {
  return Math.max(min, Math.min(max, value))
}

/** Largest scale at which `source` still fits entirely inside `frame`. */
export function containScale(source: ImageSize, frame: ImageSize) {
  if (!source.width || !source.height || !frame.width || !frame.height) return 1
  return Math.min(frame.width / source.width, frame.height / source.height)
}

/**
 * How far the image may be panned from centre before it would leave the stage
 * unnecessarily. Zero on an axis where the image already fits.
 */
export function panBounds(rendered: ImageSize, frame: ImageSize) {
  return {
    x: Math.max(0, (rendered.width - frame.width) / 2),
    y: Math.max(0, (rendered.height - frame.height) / 2),
  }
}

/** The overlap of two rectangles; zero-sized when they do not meet. */
export function intersectRect(a: Rect, b: Rect): Rect {
  const x = Math.max(a.x, b.x)
  const y = Math.max(a.y, b.y)
  return {
    x,
    y,
    width: Math.max(0, Math.min(a.x + a.width, b.x + b.width) - x),
    height: Math.max(0, Math.min(a.y + a.height, b.y + b.height) - y),
  }
}

/** Largest rectangle of `ratio` centred inside `bounds`; all of it when free. */
export function fitRectToAspect(bounds: Rect, ratio: number | null): Rect {
  if (!ratio || !bounds.width || !bounds.height) return { ...bounds }
  const width = Math.min(bounds.width, bounds.height * ratio)
  const height = width / ratio
  return {
    x: bounds.x + (bounds.width - width) / 2,
    y: bounds.y + (bounds.height - height) / 2,
    width,
    height,
  }
}

/** Pull a crop back inside `bounds`, shrinking it only when it no longer fits. */
export function clampCropToBounds(crop: Rect, bounds: Rect, ratio: number | null): Rect {
  if (!bounds.width || !bounds.height) return { ...crop }
  let width = Math.min(crop.width, bounds.width)
  let height = Math.min(crop.height, bounds.height)
  if (ratio) {
    width = Math.min(width, height * ratio)
    height = width / ratio
  }
  return {
    x: clamp(crop.x, bounds.x, bounds.x + bounds.width - width),
    y: clamp(crop.y, bounds.y, bounds.y + bounds.height - height),
    width,
    height,
  }
}

/** Slide a crop by (dx, dy) without letting it leave `bounds`. */
export function moveCropRect(crop: Rect, dx: number, dy: number, bounds: Rect): Rect {
  return {
    ...crop,
    x: clamp(crop.x + dx, bounds.x, Math.max(bounds.x, bounds.x + bounds.width - crop.width)),
    y: clamp(crop.y + dy, bounds.y, Math.max(bounds.y, bounds.y + bounds.height - crop.height)),
  }
}

/**
 * Drag one grip of the crop by (dx, dy). A locked `ratio` keeps the shape: a
 * corner grows from the opposite corner, an edge grip grows about the centre of
 * the other axis. The result never leaves `bounds` nor shrinks below `min`.
 */
export function resizeCropRect(options: {
  /** The crop as it was when the drag started. */
  crop: Rect
  handle: CropHandle
  dx: number
  dy: number
  bounds: Rect
  ratio: number | null
  /** Shortest allowed side, in the same units as the crop. */
  min: number
}): Rect {
  const { crop, handle, dx, dy, bounds, ratio } = options
  if (!bounds.width || !bounds.height) return { ...crop }

  const min = Math.min(options.min, bounds.width, bounds.height)
  const left = crop.x
  const top = crop.y
  const right = crop.x + crop.width
  const bottom = crop.y + crop.height
  const boundsRight = bounds.x + bounds.width
  const boundsBottom = bounds.y + bounds.height
  const west = handle.includes('w')
  const east = handle.includes('e')
  const north = handle.startsWith('n')
  const south = handle.startsWith('s')

  if (!ratio) {
    const nextLeft = west ? clamp(left + dx, bounds.x, right - min) : left
    const nextRight = east ? clamp(right + dx, left + min, boundsRight) : right
    const nextTop = north ? clamp(top + dy, bounds.y, bottom - min) : top
    const nextBottom = south ? clamp(bottom + dy, top + min, boundsBottom) : bottom
    return { x: nextLeft, y: nextTop, width: nextRight - nextLeft, height: nextBottom - nextTop }
  }

  const centreX = (left + right) / 2
  const centreY = (top + bottom) / 2
  // Width the drag is asking for; a corner averages what each axis suggests so
  // neither diagonal direction feels dead.
  const fromX = west ? right - (left + dx) : east ? right + dx - left : null
  const fromY = north ? (bottom - (top + dy)) * ratio : south ? (bottom + dy - top) * ratio : null
  const requested = fromX !== null && fromY !== null
    ? (fromX + fromY) / 2
    : fromX ?? fromY ?? crop.width

  // How much room the anchored side leaves on each axis.
  const maxWidth = west ? right - bounds.x : east ? boundsRight - left : 2 * Math.min(centreX - bounds.x, boundsRight - centreX)
  const maxHeight = north ? bottom - bounds.y : south ? boundsBottom - top : 2 * Math.min(centreY - bounds.y, boundsBottom - centreY)
  const width = clamp(requested, Math.max(min, min * ratio), Math.max(0, Math.min(maxWidth, maxHeight * ratio)))
  const height = width / ratio

  return {
    x: west ? right - width : east ? left : centreX - width / 2,
    y: north ? bottom - height : south ? top : centreY - height / 2,
    width,
    height,
  }
}

/**
 * The source-pixel rectangle a crop covers, given where the image is drawn on
 * the stage. Clamped so the export never reads past the image.
 */
export function cropToSourceRect(options: { crop: Rect; image: Rect; source: ImageSize }): Rect {
  const { crop, image, source } = options
  const scale = image.width / (source.width || 1)
  if (!scale || !Number.isFinite(scale)) return { x: 0, y: 0, width: source.width, height: source.height }
  const x = clamp((crop.x - image.x) / scale, 0, source.width)
  const y = clamp((crop.y - image.y) / scale, 0, source.height)
  return {
    x,
    y,
    width: Math.max(0, Math.min(source.width - x, crop.width / scale)),
    height: Math.max(0, Math.min(source.height - y, crop.height / scale)),
  }
}

/** Size of an image after a quarter-turn rotation (90/270 swap the axes). */
export function rotatedSize(source: ImageSize, rotation: number): ImageSize {
  return rotation % 180 === 0
    ? { width: source.width, height: source.height }
    : { width: source.height, height: source.width }
}

/** Fit `source` inside a `max` longest edge without ever enlarging it. */
export function scaleToFit(source: ImageSize, max: number) {
  const longest = Math.max(source.width, source.height)
  return longest > max && longest > 0 ? max / longest : 1
}

/**
 * The colour the border of the image is mostly made of — the reference the
 * background fill matches against. Taken as the most common coarse colour
 * bucket rather than a plain average, so a logo that touches an edge does not
 * drag the reference away from the true backdrop.
 */
export function borderColour(pixels: Uint8ClampedArray, width: number, height: number) {
  const buckets = new Map<number, { r: number; g: number; b: number; count: number }>()
  const sample = (index: number) => {
    const at = index * 4
    if (pixels[at + 3]! < 8) return
    const r = pixels[at]!, g = pixels[at + 1]!, b = pixels[at + 2]!
    const key = ((r >> 3) << 10) | ((g >> 3) << 5) | (b >> 3)
    const bucket = buckets.get(key)
    if (bucket) {
      bucket.r += r; bucket.g += g; bucket.b += b; bucket.count++
    } else {
      buckets.set(key, { r, g, b, count: 1 })
    }
  }
  for (let x = 0; x < width; x++) {
    sample(x)
    sample((height - 1) * width + x)
  }
  for (let y = 0; y < height; y++) {
    sample(y * width)
    sample(y * width + width - 1)
  }

  let best: { r: number; g: number; b: number; count: number } | null = null
  for (const bucket of buckets.values()) {
    if (!best || bucket.count > best.count) best = bucket
  }
  if (!best) return { r: 255, g: 255, b: 255 }
  return { r: best.r / best.count, g: best.g / best.count, b: best.b / best.count }
}

/**
 * Alpha mask for "everything joined to the border that still looks like the
 * border colour": 0 drops the pixel, 255 keeps it, and the band just outside
 * the tolerance is graded so edges stay smooth instead of jagged.
 *
 * A flood fill rather than a plain colour match, so a white shape *inside* the
 * subject survives while the white around it goes.
 */
export function backgroundAlphaMask(
  pixels: Uint8ClampedArray,
  width: number,
  height: number,
  tolerance: number,
): Uint8Array {
  const count = width * height
  const alpha = new Uint8Array(count).fill(255)
  if (count < 1) return alpha

  const reference = borderColour(pixels, width, height)
  const softness = Math.max(8, tolerance * 0.5)
  const visited = new Uint8Array(count)
  const queue = new Int32Array(count)
  let head = 0
  let tail = 0

  const consider = (index: number) => {
    if (visited[index]) return
    visited[index] = 1
    const at = index * 4
    if (pixels[at + 3]! < 8) {
      alpha[index] = 0
      queue[tail++] = index
      return
    }
    const dr = pixels[at]! - reference.r
    const dg = pixels[at + 1]! - reference.g
    const db = pixels[at + 2]! - reference.b
    const distance = Math.sqrt(dr * dr + dg * dg + db * db)
    if (distance <= tolerance) {
      alpha[index] = 0
      queue[tail++] = index
      return
    }
    // Close but not a match: partial alpha, and the fill stops here.
    if (distance <= tolerance + softness) alpha[index] = Math.round(((distance - tolerance) / softness) * 255)
  }

  for (let x = 0; x < width; x++) {
    consider(x)
    consider((height - 1) * width + x)
  }
  for (let y = 0; y < height; y++) {
    consider(y * width)
    consider(y * width + width - 1)
  }
  while (head < tail) {
    const index = queue[head++]!
    const x = index % width
    const y = (index - x) / width
    if (x > 0) consider(index - 1)
    if (x < width - 1) consider(index + 1)
    if (y > 0) consider(index - width)
    if (y < height - 1) consider(index + width)
  }
  return alpha
}

/**
 * Fold a mask into the pixels, keeping any transparency the image already had.
 * `invert` swaps which side survives — the backdrop stays and the subject goes.
 */
export function applyAlphaMask(pixels: Uint8ClampedArray, mask: Uint8Array, invert = false) {
  for (let index = 0; index < mask.length; index++) {
    const masked = invert ? 255 - mask[index]! : mask[index]!
    const at = index * 4 + 3
    pixels[at] = Math.round((pixels[at]! * masked) / 255)
  }
}
