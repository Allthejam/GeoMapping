"use client"

import { toPng } from "html-to-image"

export interface CaptureMapOptions {
  quality?: number
  pixelRatio?: number
  format?: "png" | "jpeg"
  cropRect?: { x: number; y: number; width: number; height: number }
  filter?: (node: HTMLElement) => boolean
}

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image()
    img.crossOrigin = "anonymous"
    img.onload = () => resolve(img)
    img.onerror = (err) => reject(err)
    img.src = src
  })
}

/**
 * Captures a seamless, high-resolution snapshot of a Leaflet map container.
 *
 * Renders the satellite/terrain tiles directly onto a native HTML5 2D canvas using
 * integer coordinates and standard `source-over` compositing (completely bypassing
 * SVG foreignObject subpixel rounding and Leaflet's `plus-lighter` blend mode),
 * then composites the vector polygons, pins, and area labels cleanly on top.
 */
export async function captureCleanMapSnapshot(
  container: HTMLElement,
  options: CaptureMapOptions = {}
): Promise<string> {
  if (!container) throw new Error("Map container element not provided")

  const scale = options.pixelRatio ?? 2
  const quality = options.quality ?? 0.95
  const containerRect = container.getBoundingClientRect()

  // Fallback if container has no layout dimensions
  if (containerRect.width === 0 || containerRect.height === 0) {
    return toPng(container, { quality, pixelRatio: scale, fontEmbedCSS: "" })
  }

  try {
    const canvas = document.createElement("canvas")
    canvas.width = Math.round(containerRect.width * scale)
    canvas.height = Math.round(containerRect.height * scale)

    const ctx = canvas.getContext("2d")
    if (!ctx) throw new Error("Canvas 2D context unavailable")

    ctx.fillStyle = "#1e293b"
    ctx.fillRect(0, 0, canvas.width, canvas.height)
    ctx.globalCompositeOperation = "source-over"
    ctx.imageSmoothingEnabled = true
    ctx.imageSmoothingQuality = "high"

    // 1. Stitch all visible, loaded Leaflet tiles directly onto the 2D canvas
    const tiles = Array.from(container.querySelectorAll<HTMLImageElement>(".leaflet-tile"))
    let drawnTiles = 0

    for (const tile of tiles) {
      if (!tile.complete || tile.naturalWidth === 0 || tile.naturalHeight === 0) continue

      const tileStyle = window.getComputedStyle(tile)
      if (
        tileStyle.visibility === "hidden" ||
        tileStyle.display === "none" ||
        parseFloat(tileStyle.opacity) <= 0
      ) {
        continue
      }

      // Skip tiles belonging to a hidden or faded-out layer
      const layerEl = tile.closest(".leaflet-layer") as HTMLElement | null
      if (layerEl) {
        const layerStyle = window.getComputedStyle(layerEl)
        if (layerStyle.display === "none" || parseFloat(layerStyle.opacity) <= 0) {
          continue
        }
      }

      const tileRect = tile.getBoundingClientRect()
      if (
        tileRect.width <= 0 ||
        tileRect.height <= 0 ||
        tileRect.right < containerRect.left ||
        tileRect.left > containerRect.right ||
        tileRect.bottom < containerRect.top ||
        tileRect.top > containerRect.bottom
      ) {
        continue
      }

      // Snap to integer pixels with a 1px source-over overlap to guarantee zero seams and zero grid lines
      const dx = Math.floor((tileRect.left - containerRect.left) * scale)
      const dy = Math.floor((tileRect.top - containerRect.top) * scale)
      const dw = Math.ceil(tileRect.width * scale) + 1
      const dh = Math.ceil(tileRect.height * scale) + 1

      ctx.drawImage(tile, dx, dy, dw, dh)
      drawnTiles++
    }

    if (drawnTiles === 0) {
      throw new Error("No canvas-drawable tiles found; falling back to DOM capture")
    }

    // 2. Capture only the transparent vector/marker/label overlays (excluding tile pane & UI controls)
    const bgTargets: Array<{ el: HTMLElement; prevBg: string; prevBgPriority: string }> = []
    const makeTransparent = (el: HTMLElement | null) => {
      if (!el) return
      bgTargets.push({
        el,
        prevBg: el.style.getPropertyValue("background"),
        prevBgPriority: el.style.getPropertyPriority("background"),
      })
      el.style.setProperty("background", "transparent", "important")
    }

    makeTransparent(container)
    makeTransparent(container.firstElementChild as HTMLElement | null)
    makeTransparent(container.querySelector(".leaflet-container") as HTMLElement | null)

    let overlayDataUrl = ""
    try {
      overlayDataUrl = await toPng(container, {
        quality,
        pixelRatio: scale,
        fontEmbedCSS: "",
        backgroundColor: "transparent",
        filter: (node: HTMLElement) => {
          if (options.filter && !options.filter(node)) return false
          if (node.tagName === "SCRIPT") return false
          if (node.classList?.contains("leaflet-tile-pane")) return false
          if (node.classList?.contains("leaflet-control-zoom")) return false
          if (node.classList?.contains("leaflet-control-attribution")) return false
          if (node.classList?.contains("leaflet-control")) return false
          return true
        },
      })
    } finally {
      // Restore backgrounds immediately
      bgTargets.forEach(({ el, prevBg, prevBgPriority }) => {
        if (prevBg) {
          el.style.setProperty("background", prevBg, prevBgPriority)
        } else {
          el.style.removeProperty("background")
        }
      })
    }

    if (overlayDataUrl) {
      const overlayImg = await loadImage(overlayDataUrl)
      ctx.drawImage(overlayImg, 0, 0, canvas.width, canvas.height)
    }

    const mimeType = options.format === "jpeg" ? "image/jpeg" : "image/png"

    // 3. Apply optional crop rectangle (highlighted area on the map)
    if (options.cropRect && options.cropRect.width > 10 && options.cropRect.height > 10) {
      const sx = Math.max(0, Math.round(options.cropRect.x * scale))
      const sy = Math.max(0, Math.round(options.cropRect.y * scale))
      const sw = Math.min(canvas.width - sx, Math.round(options.cropRect.width * scale))
      const sh = Math.min(canvas.height - sy, Math.round(options.cropRect.height * scale))

      if (sw > 10 && sh > 10) {
        const croppedCanvas = document.createElement("canvas")
        croppedCanvas.width = sw
        croppedCanvas.height = sh
        const croppedCtx = croppedCanvas.getContext("2d")
        if (croppedCtx) {
          croppedCtx.imageSmoothingEnabled = true
          croppedCtx.imageSmoothingQuality = "high"
          croppedCtx.drawImage(canvas, sx, sy, sw, sh, 0, 0, sw, sh)
          return croppedCanvas.toDataURL(mimeType, quality)
        }
      }
    }

    // 4. Export clean, seam-free image
    return canvas.toDataURL(mimeType, quality)
  } catch (err) {
    // Graceful fallback if canvas is tainted by a non-CORS tile provider
    return toPng(container, {
      quality,
      pixelRatio: scale,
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
  }
}
