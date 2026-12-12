import { describe, expect, it } from 'vitest'
import {
  applyAlphaMask,
  backgroundAlphaMask,
  borderColour,
  clamp,
  clampCropToBounds,
  containScale,
  cropToSourceRect,
  fitRectToAspect,
  intersectRect,
  moveCropRect,
  panBounds,
  resizeCropRect,
  rotatedSize,
  scaleToFit,
} from '../../app/utils/imageEditing'

/** A 2:1 image on a square stage — the case the editor hits most often. */
const source = { width: 2000, height: 1000 }
const stage = { width: 400, height: 400 }
/** Where that image lands on the stage: contained, so 400 × 200, centred. */
const image = { x: 0, y: 100, width: 400, height: 200 }

describe('image editor geometry', () => {
  it('fits the whole image on the stage', () => {
    expect(containScale(source, stage)).toBe(0.2)
    expect(containScale({ width: 0, height: 0 }, stage)).toBe(1)
  })

  it('allows panning only along the axis with overflow', () => {
    expect(panBounds({ width: 800, height: 400 }, stage)).toEqual({ x: 200, y: 0 })
    expect(panBounds({ width: 400, height: 200 }, stage)).toEqual({ x: 0, y: 0 })
  })

  it('bounds the crop to the visible part of the image', () => {
    expect(intersectRect(image, { x: 0, y: 0, ...stage })).toEqual(image)
    // Panned right until half the image hangs off the stage.
    expect(intersectRect({ x: -200, y: 100, width: 400, height: 200 }, { x: 0, y: 0, ...stage }))
      .toEqual({ x: 0, y: 100, width: 200, height: 200 })
    // Panned right off the stage entirely: nothing left to crop.
    expect(intersectRect({ x: 500, y: 0, width: 100, height: 100 }, { x: 0, y: 0, ...stage }).width).toBe(0)
  })

  it('starts from the largest centred rectangle of the chosen shape', () => {
    expect(fitRectToAspect(image, null)).toEqual(image)
    expect(fitRectToAspect(image, 1)).toEqual({ x: 100, y: 100, width: 200, height: 200 })
    expect(fitRectToAspect(image, 4)).toEqual({ x: 0, y: 150, width: 400, height: 100 })
  })

  it('moves the crop without letting it leave the image', () => {
    const crop = { x: 100, y: 100, width: 200, height: 200 }
    expect(moveCropRect(crop, 50, 0, image)).toMatchObject({ x: 150, y: 100 })
    expect(moveCropRect(crop, 10_000, 10_000, image)).toMatchObject({ x: 200, y: 100 })
    expect(moveCropRect(crop, -10_000, -10_000, image)).toMatchObject({ x: 0, y: 100 })
  })

  it('pulls a crop back in, shrinking it only when it no longer fits', () => {
    expect(clampCropToBounds({ x: 300, y: 100, width: 200, height: 200 }, image, 1))
      .toEqual({ x: 200, y: 100, width: 200, height: 200 })
    expect(clampCropToBounds({ x: 0, y: 100, width: 400, height: 400 }, image, 1))
      .toEqual({ x: 0, y: 100, width: 200, height: 200 })
  })
})

describe('crop handles', () => {
  const crop = { x: 100, y: 100, width: 200, height: 100 }
  const bounds = { x: 0, y: 0, width: 400, height: 400 }

  it('moves only the dragged edge when the shape is free', () => {
    expect(resizeCropRect({ crop, handle: 'e', dx: 40, dy: 0, bounds, ratio: null, min: 20 }))
      .toEqual({ x: 100, y: 100, width: 240, height: 100 })
    expect(resizeCropRect({ crop, handle: 'w', dx: -40, dy: 0, bounds, ratio: null, min: 20 }))
      .toEqual({ x: 60, y: 100, width: 240, height: 100 })
    expect(resizeCropRect({ crop, handle: 'n', dx: 0, dy: 25, bounds, ratio: null, min: 20 }))
      .toEqual({ x: 100, y: 125, width: 200, height: 75 })
  })

  it('moves both edges of the dragged corner', () => {
    expect(resizeCropRect({ crop, handle: 'se', dx: 50, dy: 50, bounds, ratio: null, min: 20 }))
      .toEqual({ x: 100, y: 100, width: 250, height: 150 })
    expect(resizeCropRect({ crop, handle: 'nw', dx: -50, dy: -50, bounds, ratio: null, min: 20 }))
      .toEqual({ x: 50, y: 50, width: 250, height: 150 })
  })

  it('never inverts the crop or drops below the minimum', () => {
    expect(resizeCropRect({ crop, handle: 'e', dx: -1000, dy: 0, bounds, ratio: null, min: 20 }))
      .toEqual({ x: 100, y: 100, width: 20, height: 100 })
    expect(resizeCropRect({ crop, handle: 'nw', dx: 1000, dy: 1000, bounds, ratio: null, min: 20 }))
      .toEqual({ x: 280, y: 180, width: 20, height: 20 })
  })

  it('stops at the edge of the image', () => {
    expect(resizeCropRect({ crop, handle: 'se', dx: 1000, dy: 1000, bounds, ratio: null, min: 20 }))
      .toEqual({ x: 100, y: 100, width: 300, height: 300 })
  })

  it('keeps a locked ratio, growing from the opposite corner', () => {
    const square = { x: 100, y: 100, width: 100, height: 100 }
    expect(resizeCropRect({ crop: square, handle: 'se', dx: 40, dy: 40, bounds, ratio: 1, min: 20 }))
      .toEqual({ x: 100, y: 100, width: 140, height: 140 })
    expect(resizeCropRect({ crop: square, handle: 'nw', dx: -40, dy: -40, bounds, ratio: 1, min: 20 }))
      .toEqual({ x: 60, y: 60, width: 140, height: 140 })
  })

  it('grows a locked ratio about the centre when an edge is dragged', () => {
    const square = { x: 100, y: 100, width: 100, height: 100 }
    expect(resizeCropRect({ crop: square, handle: 'e', dx: 40, dy: 0, bounds, ratio: 1, min: 20 }))
      .toEqual({ x: 100, y: 80, width: 140, height: 140 })
    expect(resizeCropRect({ crop: square, handle: 's', dx: 0, dy: 40, bounds, ratio: 1, min: 20 }))
      .toEqual({ x: 80, y: 100, width: 140, height: 140 })
  })

  it('holds the ratio at the edge of the image instead of stretching', () => {
    const square = { x: 100, y: 100, width: 100, height: 100 }
    const grown = resizeCropRect({ crop: square, handle: 'se', dx: 1000, dy: 1000, bounds, ratio: 1, min: 20 })
    expect(grown).toEqual({ x: 100, y: 100, width: 300, height: 300 })
    const wide = resizeCropRect({ crop: square, handle: 'se', dx: 1000, dy: 1000, bounds, ratio: 2, min: 20 })
    expect(wide.width / wide.height).toBe(2)
    expect(wide.x + wide.width).toBeLessThanOrEqual(400)
    expect(wide.y + wide.height).toBeLessThanOrEqual(400)
  })
})

describe('crop export', () => {
  it('maps the crop back onto source pixels', () => {
    expect(cropToSourceRect({ crop: { x: 0, y: 100, width: 400, height: 200 }, image, source }))
      .toEqual({ x: 0, y: 0, width: 2000, height: 1000 })
    expect(cropToSourceRect({ crop: { x: 100, y: 100, width: 200, height: 200 }, image, source }))
      .toEqual({ x: 500, y: 0, width: 1000, height: 1000 })
  })

  it('never reads past the source, even for a crop hanging off the image', () => {
    const region = cropToSourceRect({ crop: { x: -500, y: -500, width: 2000, height: 2000 }, image, source })
    expect(region.x).toBe(0)
    expect(region.y).toBe(0)
    expect(region.x + region.width).toBeLessThanOrEqual(source.width)
    expect(region.y + region.height).toBeLessThanOrEqual(source.height)
  })

  it('swaps the axes on a quarter turn only', () => {
    expect(rotatedSize({ width: 4000, height: 3000 }, 90)).toEqual({ width: 3000, height: 4000 })
    expect(rotatedSize({ width: 4000, height: 3000 }, 270)).toEqual({ width: 3000, height: 4000 })
    expect(rotatedSize({ width: 4000, height: 3000 }, 180)).toEqual({ width: 4000, height: 3000 })
  })

  it('shrinks oversized sources but never enlarges small ones', () => {
    expect(scaleToFit({ width: 5200, height: 1000 }, 2600)).toBe(0.5)
    expect(scaleToFit({ width: 1000, height: 800 }, 2600)).toBe(1)
  })

  it('clamps to the given range', () => {
    expect(clamp(5, 1, 3)).toBe(3)
    expect(clamp(-5, 1, 3)).toBe(1)
    expect(clamp(2, 1, 3)).toBe(2)
  })
})

/** A white canvas with a red block in the middle. */
function swatch(width: number, height: number) {
  const pixels = new Uint8ClampedArray(width * height * 4)
  for (let i = 0; i < width * height; i++) {
    const x = i % width
    const y = (i - x) / width
    const inside = x > 1 && x < width - 2 && y > 1 && y < height - 2
    pixels[i * 4] = 255
    pixels[i * 4 + 1] = inside ? 0 : 255
    pixels[i * 4 + 2] = inside ? 0 : 255
    pixels[i * 4 + 3] = 255
  }
  return pixels
}

describe('background removal', () => {
  const width = 10
  const height = 10

  it('reads the backdrop from the border, ignoring a stray edge pixel', () => {
    const pixels = swatch(width, height)
    // One black pixel on the top edge must not drag the reference off white.
    pixels[0] = 0; pixels[1] = 0; pixels[2] = 0
    expect(borderColour(pixels, width, height)).toEqual({ r: 255, g: 255, b: 255 })
  })

  it('drops the backdrop and keeps the subject', () => {
    const mask = backgroundAlphaMask(swatch(width, height), width, height, 40)
    expect(mask[0]).toBe(0) // corner: backdrop
    expect(mask[5 * width + 5]).toBe(255) // middle: subject
  })

  it('keeps backdrop-coloured pixels that are walled in by the subject', () => {
    const pixels = swatch(width, height)
    const hole = 5 * width + 5
    pixels[hole * 4 + 1] = 255
    pixels[hole * 4 + 2] = 255
    const mask = backgroundAlphaMask(pixels, width, height, 40)
    expect(mask[hole]).toBe(255)
  })

  it('takes everything once the tolerance covers the subject too', () => {
    const mask = backgroundAlphaMask(swatch(width, height), width, height, 400)
    expect(mask.every((value) => value === 0)).toBe(true)
  })

  it('applies the mask to the alpha channel, and reverses it', () => {
    const pixels = swatch(width, height)
    const mask = backgroundAlphaMask(pixels, width, height, 40)
    const kept = swatch(width, height)
    applyAlphaMask(kept, mask)
    expect(kept[3]).toBe(0)
    expect(kept[(5 * width + 5) * 4 + 3]).toBe(255)

    const reversed = swatch(width, height)
    applyAlphaMask(reversed, mask, true)
    expect(reversed[3]).toBe(255)
    expect(reversed[(5 * width + 5) * 4 + 3]).toBe(0)
  })

  it('leaves pixels that were already transparent transparent', () => {
    const pixels = swatch(width, height)
    const middle = (5 * width + 5) * 4
    pixels[middle + 3] = 0
    const mask = new Uint8Array(width * height).fill(255)
    applyAlphaMask(pixels, mask)
    expect(pixels[middle + 3]).toBe(0)
  })
})
