"use client"

import { toPng } from "html-to-image"

export interface CaptureMapOptions {
  quality?: number
  pixelRatio?: number
  filter?: (node: HTMLElement) => boolean
}

/**
 * Captures a seamless, professional high-resolution snapshot of a Leaflet map container.
 * Eliminates all vertical and horizontal tile seams, grid artifacts, and subpixel rounding gaps
 * caused by SVG foreignObject rasterization in high-DPI displays and Chromium engines.
 */
export async function captureCleanMapSnapshot(
  container: HTMLElement,
  options: CaptureMapOptions = {}
): Promise<string> {
  if (!container) throw new Error("Map container element not provided")

  // 1. Locate all tile images inside the container
  const tiles = Array.from(container.querySelectorAll<HTMLImageElement>(".leaflet-tile"))
  const originalInlineStyles: Array<{ el: HTMLImageElement; width: string; height: string; outline: string }> = []

  // 2. Temporarily expand tile dimensions by 2.5px to guarantee 100% gapless tile overlap during rasterization
  tiles.forEach((tile) => {
    originalInlineStyles.push({
      el: tile,
      width: tile.style.width,
      height: tile.style.height,
      outline: tile.style.outline,
    })
    const curW = parseFloat(tile.style.width) || tile.offsetWidth || 256
    const curH = parseFloat(tile.style.height) || tile.offsetHeight || 256
    tile.style.width = `${curW + 2.5}px`
    tile.style.height = `${curH + 2.5}px`
    tile.style.maxWidth = "none"
    tile.style.maxHeight = "none"
  })

  try {
    const dataUrl = await toPng(container, {
      quality: options.quality ?? 0.95,
      pixelRatio: options.pixelRatio ?? 2,
      fontEmbedCSS: "",
      filter: (node: HTMLElement) => {
        if (options.filter && !options.filter(node)) return false
        if (node.tagName === "SCRIPT") return false
        if (node.classList?.contains("leaflet-control-zoom")) return false
        if (node.classList?.contains("leaflet-control-attribution")) return false
        if (node.classList?.contains("leaflet-control")) return false
        return true
      },
    })
    return dataUrl
  } finally {
    // 3. Restore original styles so the interactive live map returns to normal layout
    originalInlineStyles.forEach(({ el, width, height, outline }) => {
      el.style.width = width
      el.style.height = height
      el.style.outline = outline
    })
  }
}
