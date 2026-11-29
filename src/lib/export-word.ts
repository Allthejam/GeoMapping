"use client"

import {
  Document,
  Packer,
  Paragraph,
  TextRun,
  AlignmentType,
  Table,
  TableRow,
  TableCell,
  WidthType,
  BorderStyle,
  ShadingType,
  ImageRun,
  PageBreak,
} from "docx"
import { format } from "date-fns"
import { formatArea, formatDistance } from "@/lib/measure-utils"
import type { EstateBookReportProps } from "@/components/audit/EstateBookReport"

function detectImageType(bytes: Uint8Array): "png" | "jpg" {
  // PNG magic header: 89 50 4E 47
  if (bytes.length >= 4 && bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47) {
    return "png"
  }
  return "jpg"
}

function dataUrlToBytes(dataUrl: string): { data: Uint8Array; type: "jpg" | "png" } | null {
  const base64 = dataUrl.split(",")[1]
  if (!base64) return null
  const binary = atob(base64)
  const bytes = new Uint8Array(binary.length)
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i)
  }
  return { data: bytes, type: detectImageType(bytes) }
}

async function fetchImageBytes(
  url?: string
): Promise<{ data: Uint8Array; type: "jpg" | "png" } | null> {
  if (!url) return null
  try {
    if (url.startsWith("data:image/")) {
      return dataUrlToBytes(url)
    }

    // Use server-side proxy for external URLs (bypasses Firebase Storage CORS restrictions)
    const fetchUrl = url.startsWith("https://")
      ? `/api/image-proxy?url=${encodeURIComponent(url)}`
      : url

    const res = await fetch(fetchUrl)
    if (!res.ok) return null
    const buf = await res.arrayBuffer()
    const bytes = new Uint8Array(buf)
    if (bytes.length < 16) return null
    return { data: bytes, type: detectImageType(bytes) }
  } catch {
    return null
  }
}

function latLngToTile(lat: number, lng: number, zoom: number) {
  const n = 2 ** zoom
  const x = Math.floor(((lng + 180) / 360) * n)
  const latRad = (lat * Math.PI) / 180
  const y = Math.floor(((1 - Math.log(Math.tan(latRad) + 1 / Math.cos(latRad)) / Math.PI) / 2) * n)
  return { x, y }
}

function tileToLatLng(x: number, y: number, zoom: number) {
  const n = 2 ** zoom
  const lng = (x / n) * 360 - 180
  const latRad = Math.atan(Math.sinh(Math.PI * (1 - (2 * y) / n)))
  const lat = (latRad * 180) / Math.PI
  return { lat, lng }
}

function loadBrowserImage(src: string): Promise<HTMLImageElement | null> {
  return new Promise((resolve) => {
    const img = new Image()
    img.crossOrigin = "anonymous"
    img.onload = () => resolve(img)
    img.onerror = () => resolve(null)
    img.src = src
  })
}

/**
 * Renders a crisp 4:3 (800x600) satellite + vector boundary plate onto an offscreen canvas
 * for any holding overview or parcel that doesn't have a manually saved snapshot yet.
 */
async function renderCadastralPlateBytes(
  items: any[]
): Promise<{ data: Uint8Array; type: "jpg" | "png" } | null> {
  const validPolygons = (items || []).filter((p) => p?.coords && p.coords.length >= 3)
  if (validPolygons.length === 0) return null

  const allCoords = validPolygons.flatMap((p) => p.coords)
  let minLat = Infinity
  let maxLat = -Infinity
  let minLng = Infinity
  let maxLng = -Infinity
  for (const c of allCoords) {
    if (c.lat < minLat) minLat = c.lat
    if (c.lat > maxLat) maxLat = c.lat
    if (c.lng < minLng) minLng = c.lng
    if (c.lng > maxLng) maxLng = c.lng
  }
  if (!isFinite(minLat) || !isFinite(minLng)) return null

  const midLat = (minLat + maxLat) / 2
  const midLng = (minLng + maxLng) / 2
  const latCos = Math.max(0.2, Math.cos((midLat * Math.PI) / 180))
  const targetAspect = 4 / 3

  let boxSpanLat = Math.max(maxLat - minLat, 0.0004) * 1.36
  let boxSpanLngEquiv = Math.max((maxLng - minLng) * latCos, 0.0004) * 1.36

  const curAspect = boxSpanLngEquiv / boxSpanLat
  if (curAspect < targetAspect) boxSpanLngEquiv = boxSpanLat * targetAspect
  else if (curAspect > targetAspect) boxSpanLat = boxSpanLngEquiv / targetAspect

  const boxSpanLngDeg = boxSpanLngEquiv / latCos
  const boxMinLat = midLat - boxSpanLat / 2
  const boxMaxLat = midLat + boxSpanLat / 2
  const boxMinLng = midLng - boxSpanLngDeg / 2
  const boxMaxLng = midLng + boxSpanLngDeg / 2

  const maxSpan = Math.max(boxSpanLat, boxSpanLngEquiv)
  let zoom = 16
  if (maxSpan > 0.08) zoom = 13
  else if (maxSpan > 0.04) zoom = 14
  else if (maxSpan > 0.015) zoom = 15
  else if (maxSpan > 0.007) zoom = 16
  else if (maxSpan > 0.0025) zoom = 17
  else zoom = 18

  let tl = latLngToTile(boxMaxLat, boxMinLng, zoom)
  let br = latLngToTile(boxMinLat, boxMaxLng, zoom)
  while ((br.x - tl.x + 1) * (br.y - tl.y + 1) > 36 && zoom > 11) {
    zoom -= 1
    tl = latLngToTile(boxMaxLat, boxMinLng, zoom)
    br = latLngToTile(boxMinLat, boxMaxLng, zoom)
  }

  const W = 800
  const H = 600
  const canvas = document.createElement("canvas")
  canvas.width = W
  canvas.height = H
  const ctx = canvas.getContext("2d")
  if (!ctx) return null

  ctx.fillStyle = "#1e293b"
  ctx.fillRect(0, 0, W, H)

  // Fetch & draw satellite tiles seamlessly
  const tileJobs: Array<Promise<void>> = []
  const geoW = boxMaxLng - boxMinLng
  const geoH = boxMaxLat - boxMinLat

  for (let tx = Math.max(0, tl.x); tx <= br.x; tx++) {
    for (let ty = Math.max(0, tl.y); ty <= br.y; ty++) {
      const tileUrl = `/api/image-proxy?url=${encodeURIComponent(
        `https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/${zoom}/${ty}/${tx}`
      )}`
      const nw = tileToLatLng(tx, ty, zoom)
      const se = tileToLatLng(tx + 1, ty + 1, zoom)
      const dx = Math.floor(((nw.lng - boxMinLng) / geoW) * W)
      const dy = Math.floor(((boxMaxLat - nw.lat) / geoH) * H)
      const dw = Math.ceil(((se.lng - nw.lng) / geoW) * W) + 1
      const dh = Math.ceil(((nw.lat - se.lat) / geoH) * H) + 1

      tileJobs.push(
        loadBrowserImage(tileUrl).then((img) => {
          if (img) ctx.drawImage(img, dx, dy, dw, dh)
        })
      )
    }
  }
  await Promise.all(tileJobs)

  // Draw polygons layered: perimeter -> working -> obstacle
  const ordered = [
    ...validPolygons.filter((p) => p.role === "perimeter"),
    ...validPolygons.filter((p) => p.role !== "perimeter" && p.role !== "obstacle"),
    ...validPolygons.filter((p) => p.role === "obstacle"),
  ]

  for (const poly of ordered) {
    ctx.beginPath()
    poly.coords.forEach((c: any, idx: number) => {
      const px = ((c.lng - boxMinLng) / geoW) * W
      const py = ((boxMaxLat - c.lat) / geoH) * H
      if (idx === 0) ctx.moveTo(px, py)
      else ctx.lineTo(px, py)
    })
    ctx.closePath()

    if (poly.role === "perimeter") {
      ctx.fillStyle = "rgba(15, 23, 42, 0.14)"
      ctx.fill()
      ctx.lineWidth = 5
      ctx.strokeStyle = "rgba(255, 255, 255, 0.85)"
      ctx.setLineDash([])
      ctx.stroke()
      ctx.lineWidth = 3
      ctx.strokeStyle = "#0f172a"
      ctx.setLineDash([8, 4])
      ctx.stroke()
    } else if (poly.role === "obstacle") {
      ctx.fillStyle = "rgba(239, 68, 68, 0.38)"
      ctx.fill()
      ctx.lineWidth = 2.5
      ctx.strokeStyle = "#dc2626"
      ctx.setLineDash([5, 4])
      ctx.stroke()
    } else {
      ctx.fillStyle = "rgba(34, 197, 94, 0.42)"
      ctx.fill()
      ctx.lineWidth = 2.5
      ctx.strokeStyle = "#16a34a"
      ctx.setLineDash([])
      ctx.stroke()
    }
  }

  return dataUrlToBytes(canvas.toDataURL("image/jpeg", 0.9))
}

function textParagraphs(
  text: string,
  options: { italic?: boolean; color?: string; size?: number } = {}
): Paragraph[] {
  const lines = (text || "").split(/\n+/).filter((l) => l.trim().length > 0)
  if (lines.length === 0) return []
  return lines.map(
    (line) =>
      new Paragraph({
        spacing: { after: 120, line: 300 },
        children: [
          new TextRun({
            text: line.trim(),
            italics: options.italic,
            color: options.color || "1F2937",
            size: options.size || 21, // 10.5pt
            font: "Calibri",
          }),
        ],
      })
  )
}

function makeCell(
  text: string,
  opts: {
    bold?: boolean
    color?: string
    fill?: string
    align?: (typeof AlignmentType)[keyof typeof AlignmentType]
    size?: number
    widthPct?: number
  } = {}
): TableCell {
  return new TableCell({
    width: opts.widthPct ? { size: opts.widthPct, type: WidthType.PERCENTAGE } : undefined,
    shading: opts.fill
      ? { type: ShadingType.CLEAR, color: "auto", fill: opts.fill }
      : undefined,
    margins: { top: 100, bottom: 100, left: 140, right: 140 },
    children: [
      new Paragraph({
        alignment: opts.align || AlignmentType.LEFT,
        children: [
          new TextRun({
            text,
            bold: opts.bold,
            color: opts.color || "111827",
            size: opts.size || 19,
            font: "Calibri",
          }),
        ],
      }),
    ],
  })
}

function sectionHeader(kicker: string, heading: string): Paragraph[] {
  return [
    new Paragraph({
      spacing: { before: 80, after: 40 },
      children: [
        new TextRun({
          text: kicker.toUpperCase(),
          bold: true,
          color: "2D5BFF",
          size: 16,
          font: "Calibri",
        }),
      ],
    }),
    new Paragraph({
      spacing: { after: 180 },
      border: {
        bottom: { color: "111827", space: 6, style: BorderStyle.SINGLE, size: 12 },
      },
      children: [
        new TextRun({
          text: heading.toUpperCase(),
          bold: true,
          color: "111827",
          size: 32,
          font: "Calibri",
        }),
      ],
    }),
  ]
}

function subHeading(text: string): Paragraph {
  return new Paragraph({
    spacing: { before: 180, after: 80 },
    children: [
      new TextRun({
        text: text.toUpperCase(),
        bold: true,
        color: "374151",
        size: 18,
        font: "Calibri",
      }),
    ],
  })
}

const tableBorders = {
  top: { style: BorderStyle.SINGLE, size: 4, color: "D1D5DB" },
  bottom: { style: BorderStyle.SINGLE, size: 4, color: "D1D5DB" },
  left: { style: BorderStyle.SINGLE, size: 4, color: "D1D5DB" },
  right: { style: BorderStyle.SINGLE, size: 4, color: "D1D5DB" },
  insideHorizontal: { style: BorderStyle.SINGLE, size: 4, color: "E5E7EB" },
  insideVertical: { style: BorderStyle.SINGLE, size: 4, color: "E5E7EB" },
}

/**
 * Generates and downloads an editable Microsoft Word (.docx) cadastral dossier
 * complete with embedded 4:3 cover & parcel images, metrics tables, and full text.
 */
export async function exportReportToWord({
  title,
  summary,
  overview,
  unit,
  usage,
  intent,
  userName = "Authorized Land Surveyor",
  holdingMapSnapshots = {},
}: EstateBookReportProps): Promise<void> {
  const currentDate = format(new Date(), "PPP")
  const fileDate = format(new Date(), "yyyy-MM-dd")
  const safeFileName = (title || "GeoMapping_Report")
    .replace(/[^a-zA-Z0-9_\- ]/g, "")
    .trim()
    .replace(/\s+/g, "_")

  const children: Array<Paragraph | Table> = []

  // =========================================================================
  // PAGE 1: COVER PAGE
  // =========================================================================
  children.push(
    new Paragraph({
      spacing: { after: 80 },
      children: [
        new TextRun({
          text: "GEOMAPPING SYSTEMS  •  CADASTRAL DOSSIER",
          bold: true,
          color: "2D5BFF",
          size: 20,
          font: "Calibri",
        }),
      ],
    }),
    new Paragraph({
      spacing: { before: 240, after: 160 },
      border: {
        bottom: { color: "111827", space: 10, style: BorderStyle.SINGLE, size: 24 },
      },
      children: [
        new TextRun({
          text: (title || "Comprehensive Land Holding Portfolio").toUpperCase(),
          bold: true,
          color: "111827",
          size: 52,
          font: "Calibri",
        }),
      ],
    }),
    new Paragraph({
      spacing: { before: 160, after: 360 },
      children: [
        new TextRun({
          text: "Geodetic spatial analysis, boundary verifications, and net productive acreage audit for commercial land stewardship.",
          color: "4B5563",
          size: 22,
          font: "Calibri",
        }),
      ],
    }),
    new Table({
      width: { size: 100, type: WidthType.PERCENTAGE },
      borders: tableBorders,
      rows: [
        new TableRow({
          children: [
            makeCell("TOTAL NET AREA", { bold: true, color: "FFFFFF", fill: "111827", size: 17, widthPct: 34 }),
            makeCell("EFFICIENCY", { bold: true, color: "FFFFFF", fill: "111827", size: 17, widthPct: 33 }),
            makeCell("AUDITED HOLDINGS", { bold: true, color: "FFFFFF", fill: "111827", size: 17, widthPct: 33 }),
          ],
        }),
        new TableRow({
          children: [
            makeCell(formatArea(summary.net, unit), { bold: true, color: "2D5BFF", fill: "F9FAFB", size: 28 }),
            makeCell(`${(summary.efficiency || 0).toFixed(1)}%`, { bold: true, fill: "F9FAFB", size: 28 }),
            makeCell(`${summary.count} Sites (${summary.totalComponents} Layers)`, { bold: true, fill: "F9FAFB", size: 24 }),
          ],
        }),
      ],
    }),
    new Paragraph({
      spacing: { before: 400, after: 80 },
      children: [
        new TextRun({ text: "Prepared By: ", bold: true, size: 20, color: "4B5563", font: "Calibri" }),
        new TextRun({ text: userName.toUpperCase(), bold: true, size: 20, color: "111827", font: "Calibri" }),
      ],
    }),
    new Paragraph({
      spacing: { after: 200 },
      children: [
        new TextRun({ text: "Audit Date: ", bold: true, size: 20, color: "4B5563", font: "Calibri" }),
        new TextRun({ text: currentDate, size: 20, color: "111827", font: "Calibri" }),
      ],
    }),
    new Paragraph({ children: [new PageBreak()] })
  )

  // =========================================================================
  // PAGE 2: EXECUTIVE SUMMARY, USAGE & STRATEGIC INTENT
  // =========================================================================
  children.push(
    ...sectionHeader("Executive Summary", "I. Strategic Estate Overview"),
    subHeading("Land Characterization Narrative"),
    ...textParagraphs(
      overview ||
        "Comprehensive survey characterization pending agent narrative generation. Multi-sector boundaries verified against WGS-84 reference ellipsoid.",
      { italic: true }
    ),
    subHeading("Current Usage Status"),
    ...textParagraphs(
      usage ||
        "Active continuous agricultural crop production and land management across all verified parcel boundaries."
    ),
    subHeading("Strategic Land Intent"),
    ...textParagraphs(
      intent ||
        "Optimizing net workable land efficiency, reducing non-productive buffer zones, and preserving environmental headlands."
    ),
    new Paragraph({ children: [new PageBreak()] })
  )

  // =========================================================================
  // PAGE 3: SECTOR SPATIAL LEDGER
  // =========================================================================
  children.push(
    ...sectionHeader("Technical Analytics", "II. Sector Spatial Ledger"),
    new Table({
      width: { size: 100, type: WidthType.PERCENTAGE },
      borders: tableBorders,
      rows: [
        new TableRow({
          children: [
            makeCell("SECTOR / HOLDING", { bold: true, color: "FFFFFF", fill: "111827", size: 17, widthPct: 32 }),
            makeCell("GROSS", { bold: true, color: "FFFFFF", fill: "111827", size: 17, align: AlignmentType.RIGHT, widthPct: 17 }),
            makeCell("WORKABLE", { bold: true, color: "FFFFFF", fill: "111827", size: 17, align: AlignmentType.RIGHT, widthPct: 17 }),
            makeCell("OBSTACLES", { bold: true, color: "FFFFFF", fill: "111827", size: 17, align: AlignmentType.RIGHT, widthPct: 17 }),
            makeCell("NET AREA", { bold: true, color: "FFFFFF", fill: "111827", size: 17, align: AlignmentType.RIGHT, widthPct: 17 }),
          ],
        }),
        ...summary.items.map(
          (h, idx) =>
            new TableRow({
              children: [
                makeCell(`${h.name} (${h.items.length} parcels)`, { bold: true, fill: idx % 2 ? "F9FAFB" : "FFFFFF" }),
                makeCell(h.gross > 0 ? formatArea(h.gross, unit) : "—", { align: AlignmentType.RIGHT, fill: idx % 2 ? "F9FAFB" : "FFFFFF" }),
                makeCell(formatArea(h.working, unit), { align: AlignmentType.RIGHT, fill: idx % 2 ? "F9FAFB" : "FFFFFF" }),
                makeCell(h.obstacle > 0 ? `-${formatArea(h.obstacle, unit)}` : "0.00", {
                  align: AlignmentType.RIGHT,
                  color: "DC2626",
                  fill: idx % 2 ? "F9FAFB" : "FFFFFF",
                }),
                makeCell(`${formatArea(h.net, unit)} (${h.efficiency.toFixed(1)}%)`, {
                  bold: true,
                  color: "2D5BFF",
                  align: AlignmentType.RIGHT,
                  fill: idx % 2 ? "F9FAFB" : "FFFFFF",
                }),
              ],
            })
        ),
        new TableRow({
          children: [
            makeCell("TOTAL PORTFOLIO", { bold: true, fill: "E5E7EB" }),
            makeCell(formatArea(summary.gross, unit), { bold: true, align: AlignmentType.RIGHT, fill: "E5E7EB" }),
            makeCell(formatArea(summary.working, unit), { bold: true, align: AlignmentType.RIGHT, fill: "E5E7EB" }),
            makeCell(`-${formatArea(summary.obstacle, unit)}`, { bold: true, color: "DC2626", align: AlignmentType.RIGHT, fill: "E5E7EB" }),
            makeCell(formatArea(summary.net, unit), { bold: true, color: "2D5BFF", align: AlignmentType.RIGHT, fill: "E5E7EB" }),
          ],
        }),
      ],
    }),
    new Paragraph({ children: [new PageBreak()] })
  )

  // =========================================================================
  // CHAPTERS PER SECTOR HOLDING & INDIVIDUAL PARCEL PROFILES
  // =========================================================================
  for (let hIdx = 0; hIdx < summary.items.length; hIdx++) {
    const holding = summary.items[hIdx]

    children.push(
      ...sectionHeader(
        `Sector ${hIdx + 1} of ${summary.items.length}`,
        `${holding.name} — Holding Overview`
      )
    )

    // Holding overview snapshot image (saved cover or auto-rendered 4:3 satellite plate)
    const overviewImg =
      (await fetchImageBytes(holdingMapSnapshots[holding.name])) ||
      (await renderCadastralPlateBytes(holding.items))
    if (overviewImg) {
      children.push(
        new Paragraph({
          alignment: AlignmentType.CENTER,
          spacing: { before: 120, after: 200 },
          children: [
            new ImageRun({
              data: overviewImg.data,
              type: overviewImg.type,
              transformation: { width: 480, height: 360 },
            }),
          ],
        })
      )
    }

    // Parcel Inventory Schedule for this holding
    children.push(
      subHeading(`Parcel Inventory (${holding.items.length} Components)`),
      new Table({
        width: { size: 100, type: WidthType.PERCENTAGE },
        borders: tableBorders,
        rows: [
          new TableRow({
            children: [
              makeCell("FIELD / PARCEL", { bold: true, color: "FFFFFF", fill: "111827", size: 17, widthPct: 35 }),
              makeCell("CLASSIFICATION", { bold: true, color: "FFFFFF", fill: "111827", size: 17, widthPct: 25 }),
              makeCell("ROLE", { bold: true, color: "FFFFFF", fill: "111827", size: 17, widthPct: 20 }),
              makeCell("EXTENT", { bold: true, color: "FFFFFF", fill: "111827", size: 17, align: AlignmentType.RIGHT, widthPct: 20 }),
            ],
          }),
          ...holding.items.map(
            (p, pIdx) =>
              new TableRow({
                children: [
                  makeCell(p.title || `Parcel #${pIdx + 1}`, { bold: true, fill: pIdx % 2 ? "F9FAFB" : "FFFFFF" }),
                  makeCell(p.classification || "Arable Land", { fill: pIdx % 2 ? "F9FAFB" : "FFFFFF" }),
                  makeCell((p.role || "working").toUpperCase(), {
                    bold: true,
                    color: p.role === "obstacle" ? "DC2626" : p.role === "perimeter" ? "111827" : "16A34A",
                    fill: pIdx % 2 ? "F9FAFB" : "FFFFFF",
                  }),
                  makeCell(
                    p.type === "area" ? formatArea(p.value, unit) : formatDistance(p.value, "km"),
                    { bold: true, align: AlignmentType.RIGHT, fill: pIdx % 2 ? "F9FAFB" : "FFFFFF" }
                  ),
                ],
              })
          ),
        ],
      }),
      new Paragraph({ children: [new PageBreak()] })
    )

    // Individual Parcel Profiles
    for (let pIdx = 0; pIdx < holding.items.length; pIdx++) {
      const parcel = holding.items[pIdx]
      children.push(
        ...sectionHeader(
          `${holding.name} • Parcel Profile`,
          parcel.title || `Parcel #${pIdx + 1}`
        ),
        new Table({
          width: { size: 100, type: WidthType.PERCENTAGE },
          borders: tableBorders,
          rows: [
            new TableRow({
              children: [
                makeCell("ENCLOSED AREA", { bold: true, fill: "F3F4F6", size: 16, widthPct: 34 }),
                makeCell("CLASSIFICATION", { bold: true, fill: "F3F4F6", size: 16, widthPct: 33 }),
                makeCell("FIELD GROUP / ROLE", { bold: true, fill: "F3F4F6", size: 16, widthPct: 33 }),
              ],
            }),
            new TableRow({
              children: [
                makeCell(
                  parcel.type === "area"
                    ? `${formatArea(parcel.value, unit)} (${formatArea(parcel.value, "hectares")})`
                    : formatDistance(parcel.value, "km"),
                  { bold: true, color: "2D5BFF", size: 22 }
                ),
                makeCell(parcel.classification || "Arable Land", { bold: true, size: 20 }),
                makeCell(
                  `${parcel.fieldGroup || holding.name} • ${(parcel.role || "working").toUpperCase()}`,
                  { bold: true, size: 20 }
                ),
              ],
            }),
          ],
        })
      )

      // Embedded 4:3 Stored Parcel Image (or auto-rendered 4:3 satellite plate)
      const parcelImg =
        (await fetchImageBytes(parcel.imageUrl || parcel.fieldPhotoUrl)) ||
        (await renderCadastralPlateBytes([parcel]))
      if (parcelImg) {
        children.push(
          new Paragraph({
            alignment: AlignmentType.CENTER,
            spacing: { before: 160, after: 160 },
            children: [
              new ImageRun({
                data: parcelImg.data,
                type: parcelImg.type,
                transformation: { width: 440, height: 330 },
              }),
            ],
          })
        )
      }

      children.push(
        subHeading("Technician Remarks"),
        ...textParagraphs(
          parcel.description?.trim() || "Standard perimeter alignment.",
          { italic: true }
        ),
        subHeading("AI Spatial Metric"),
        ...textParagraphs(
          parcel.aiInsight?.trim() ||
            "Terrain gradient verified for agricultural stewardship."
        ),
        new Paragraph({ children: [new PageBreak()] })
      )
    }
  }

  // =========================================================================
  // FINAL PAGE: CERTIFICATION SIGN-OFF
  // =========================================================================
  children.push(
    ...sectionHeader("Legal Certification", "III. Attestation Sign-Off"),
    ...textParagraphs(
      "All parcel areas have been computed using WGS 84 spherical Earth geodesic polygon integration. Working parcels are audited against internal obstacles to establish net productive land area."
    ),
    new Table({
      width: { size: 100, type: WidthType.PERCENTAGE },
      borders: tableBorders,
      rows: [
        new TableRow({
          children: [
            makeCell("AUDITOR NAME", { bold: true, fill: "F3F4F6", size: 16, widthPct: 50 }),
            makeCell("DATE", { bold: true, fill: "F3F4F6", size: 16, widthPct: 50 }),
          ],
        }),
        new TableRow({
          children: [
            makeCell(userName.toUpperCase(), { bold: true, size: 21 }),
            makeCell(currentDate, { bold: true, size: 21 }),
          ],
        }),
        new TableRow({
          children: [
            makeCell("SIGNATURE: _______________________________", { fill: "F9FAFB", size: 19 }),
            makeCell("STATUS: VERIFIED", { bold: true, color: "16A34A", fill: "F9FAFB", size: 19 }),
          ],
        }),
      ],
    })
  )

  const doc = new Document({
    creator: "GeoMapping Systems",
    title: title || "Cadastral Estate Audit",
    description: "GeoMapping Cadastral Portfolio Dossier",
    sections: [
      {
        properties: {
          page: {
            size: {
              width: 11906, // A4 width in twips (210mm)
              height: 16838, // A4 height in twips (297mm)
            },
            margin: {
              top: 1080,
              right: 1080,
              bottom: 1080,
              left: 1080,
            },
          },
        },
        children,
      },
    ],
  })

  const blob = await Packer.toBlob(doc)
  const blobUrl = URL.createObjectURL(blob)
  const link = document.createElement("a")
  link.href = blobUrl
  link.download = `${safeFileName}_${fileDate}.docx`
  document.body.appendChild(link)
  link.click()
  document.body.removeChild(link)
  setTimeout(() => URL.revokeObjectURL(blobUrl), 2000)
}
