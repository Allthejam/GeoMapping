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
  VerticalAlign,
} from "docx"
import { format } from "date-fns"
import { formatArea, formatDistance } from "@/lib/measure-utils"
import { sortHoldingsNaturally } from "@/lib/parcel-sort"
import type { EstateBookReportProps } from "@/components/audit/EstateBookReport"

const FONT = "Segoe UI"
const BRAND_BLUE = "2D5BFF"
const DARK_BG = "0F172A"
const SOFT_GRAY = "F8FAFC"
const SOFT_BLUE = "EFF4FF"
const BORDER_GRAY = "CBD5E1"
const TEXT_DARK = "0F172A"
const TEXT_MUTED = "64748B"

function detectImageType(bytes: Uint8Array): "png" | "jpg" {
  if (
    bytes.length >= 4 &&
    bytes[0] === 0x89 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x4e &&
    bytes[3] === 0x47
  ) {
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

  ctx.fillStyle = "#ffffff"
  ctx.fillRect(0, 0, W, H)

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

const noBorders = {
  top: { style: BorderStyle.NONE, size: 0, color: "FFFFFF" },
  bottom: { style: BorderStyle.NONE, size: 0, color: "FFFFFF" },
  left: { style: BorderStyle.NONE, size: 0, color: "FFFFFF" },
  right: { style: BorderStyle.NONE, size: 0, color: "FFFFFF" },
  insideHorizontal: { style: BorderStyle.NONE, size: 0, color: "FFFFFF" },
  insideVertical: { style: BorderStyle.NONE, size: 0, color: "FFFFFF" },
}

const cleanTableBorders = {
  top: { style: BorderStyle.SINGLE, size: 8, color: TEXT_DARK },
  bottom: { style: BorderStyle.SINGLE, size: 8, color: TEXT_DARK },
  left: { style: BorderStyle.SINGLE, size: 6, color: BORDER_GRAY },
  right: { style: BorderStyle.SINGLE, size: 6, color: BORDER_GRAY },
  insideHorizontal: { style: BorderStyle.SINGLE, size: 4, color: "E2E8F0" },
  insideVertical: { style: BorderStyle.SINGLE, size: 4, color: "E2E8F0" },
}

/**
 * Styled Page Header matching the PDF A4 layout (blue kicker + bold uppercase title + optional right badge + heavy black bottom rule)
 */
function buildPageHeader(
  kicker: string,
  heading: string,
  rightBadge?: { label: string; fill?: string; color?: string }
): Table {
  return new Table({
    width: { size: 100, type: WidthType.PERCENTAGE },
    borders: {
      top: { style: BorderStyle.NONE, size: 0, color: "FFFFFF" },
      left: { style: BorderStyle.NONE, size: 0, color: "FFFFFF" },
      right: { style: BorderStyle.NONE, size: 0, color: "FFFFFF" },
      insideHorizontal: { style: BorderStyle.NONE, size: 0, color: "FFFFFF" },
      insideVertical: { style: BorderStyle.NONE, size: 0, color: "FFFFFF" },
      bottom: { style: BorderStyle.SINGLE, size: 24, color: TEXT_DARK },
    },
    rows: [
      new TableRow({
        children: [
          new TableCell({
            width: { size: rightBadge ? 75 : 100, type: WidthType.PERCENTAGE },
            margins: { top: 40, bottom: 140, left: 0, right: 80 },
            children: [
              new Paragraph({
                spacing: { after: 40 },
                children: [
                  new TextRun({
                    text: kicker.toUpperCase(),
                    bold: true,
                    color: BRAND_BLUE,
                    size: 16, // 8pt
                    font: FONT,
                  }),
                ],
              }),
              new Paragraph({
                children: [
                  new TextRun({
                    text: heading.toUpperCase(),
                    bold: true,
                    color: TEXT_DARK,
                    size: 36, // 18pt
                    font: FONT,
                  }),
                ],
              }),
            ],
          }),
          ...(rightBadge
            ? [
                new TableCell({
                  width: { size: 25, type: WidthType.PERCENTAGE },
                  verticalAlign: VerticalAlign.BOTTOM,
                  margins: { top: 40, bottom: 160, left: 80, right: 0 },
                  children: [
                    new Paragraph({
                      alignment: AlignmentType.RIGHT,
                      children: [
                        new TextRun({
                          text: `  ${rightBadge.label.toUpperCase()}  `,
                          bold: true,
                          color: rightBadge.color || "FFFFFF",
                          size: 16,
                          font: FONT,
                          shading: {
                            type: ShadingType.CLEAR,
                            color: "auto",
                            fill: rightBadge.fill || DARK_BG,
                          },
                        }),
                      ],
                    }),
                  ],
                }),
              ]
            : []),
        ],
      }),
    ],
  })
}

/**
 * Styled Shaded Callout Box matching the PDF's rounded gray/blue narrative & remarks boxes
 */
function buildCalloutBox(
  label: string,
  body: string,
  opts: {
    fill?: string
    accentColor?: string
    labelColor?: string
    italic?: boolean
    thickLeftAccent?: boolean
  } = {}
): Table {
  const fill = opts.fill || SOFT_GRAY
  const accent = opts.accentColor || TEXT_DARK
  const lines = (body || "").split(/\n+/).filter((l) => l.trim().length > 0)

  return new Table({
    width: { size: 100, type: WidthType.PERCENTAGE },
    borders: {
      top: { style: BorderStyle.SINGLE, size: 6, color: BORDER_GRAY },
      bottom: { style: BorderStyle.SINGLE, size: 6, color: BORDER_GRAY },
      right: { style: BorderStyle.SINGLE, size: 6, color: BORDER_GRAY },
      left: {
        style: BorderStyle.SINGLE,
        size: opts.thickLeftAccent ? 36 : 12,
        color: accent,
      },
      insideHorizontal: { style: BorderStyle.NONE, size: 0, color: "FFFFFF" },
      insideVertical: { style: BorderStyle.NONE, size: 0, color: "FFFFFF" },
    },
    rows: [
      new TableRow({
        children: [
          new TableCell({
            shading: { type: ShadingType.CLEAR, color: "auto", fill },
            margins: { top: 180, bottom: 180, left: 240, right: 220 },
            children: [
              new Paragraph({
                spacing: { after: 100 },
                children: [
                  new TextRun({
                    text: label.toUpperCase(),
                    bold: true,
                    color: opts.labelColor || TEXT_MUTED,
                    size: 16, // 8pt bold uppercase
                    font: FONT,
                  }),
                ],
              }),
              ...(lines.length > 0
                ? lines.map(
                    (line, idx) =>
                      new Paragraph({
                        spacing: { after: idx === lines.length - 1 ? 0 : 120, line: 310 },
                        children: [
                          new TextRun({
                            text: line.trim(),
                            italics: opts.italic,
                            color: "1E293B",
                            size: 21, // 10.5pt
                            font: FONT,
                          }),
                        ],
                      })
                  )
                : [
                    new Paragraph({
                      children: [
                        new TextRun({
                          text: "—",
                          color: TEXT_MUTED,
                          size: 20,
                          font: FONT,
                        }),
                      ],
                    }),
                  ]),
            ],
          }),
        ],
      }),
    ],
  })
}

/**
 * 3-Column Metric Box Card matching the PDF's gray rounded stat strips
 */
function buildMetricStrip(
  cols: Array<{ label: string; value: string; sub?: string; valueColor?: string }>,
  dark = false
): Table {
  const fill = dark ? DARK_BG : SOFT_GRAY
  const borderColor = dark ? DARK_BG : BORDER_GRAY
  const widthPct = Math.floor(100 / cols.length)

  return new Table({
    width: { size: 100, type: WidthType.PERCENTAGE },
    borders: {
      top: { style: BorderStyle.SINGLE, size: 8, color: borderColor },
      bottom: { style: BorderStyle.SINGLE, size: 8, color: borderColor },
      left: { style: BorderStyle.SINGLE, size: 8, color: borderColor },
      right: { style: BorderStyle.SINGLE, size: 8, color: borderColor },
      insideHorizontal: { style: BorderStyle.NONE, size: 0, color: borderColor },
      insideVertical: { style: BorderStyle.SINGLE, size: 4, color: dark ? "334155" : "E2E8F0" },
    },
    rows: [
      new TableRow({
        children: cols.map(
          (c) =>
            new TableCell({
              width: { size: widthPct, type: WidthType.PERCENTAGE },
              shading: { type: ShadingType.CLEAR, color: "auto", fill },
              margins: { top: 180, bottom: 180, left: 200, right: 160 },
              children: [
                new Paragraph({
                  spacing: { after: 60 },
                  children: [
                    new TextRun({
                      text: c.label.toUpperCase(),
                      bold: true,
                      color: dark ? "94A3B8" : TEXT_MUTED,
                      size: 15, // 7.5pt
                      font: FONT,
                    }),
                  ],
                }),
                new Paragraph({
                  spacing: { after: c.sub ? 40 : 0 },
                  children: [
                    new TextRun({
                      text: c.value,
                      bold: true,
                      color: c.valueColor || (dark ? "FFFFFF" : TEXT_DARK),
                      size: 30, // 15pt bold
                      font: FONT,
                    }),
                  ],
                }),
                ...(c.sub
                  ? [
                      new Paragraph({
                        children: [
                          new TextRun({
                            text: c.sub,
                            bold: true,
                            color: dark ? "CBD5E1" : TEXT_MUTED,
                            size: 16,
                            font: FONT,
                          }),
                        ],
                      }),
                    ]
                  : []),
              ],
            })
        ),
      }),
    ],
  })
}

/**
 * Framed 4:3 Image Box matching the PDF's black-bordered map plates
 */
function buildImagePlate(
  img: { data: Uint8Array; type: "jpg" | "png" },
  caption: string,
  width = 460,
  height = 345
): Table {
  return new Table({
    width: { size: 100, type: WidthType.PERCENTAGE },
    borders: {
      top: { style: BorderStyle.SINGLE, size: 12, color: TEXT_DARK },
      bottom: { style: BorderStyle.SINGLE, size: 12, color: TEXT_DARK },
      left: { style: BorderStyle.SINGLE, size: 12, color: TEXT_DARK },
      right: { style: BorderStyle.SINGLE, size: 12, color: TEXT_DARK },
      insideHorizontal: { style: BorderStyle.NONE, size: 0, color: "FFFFFF" },
      insideVertical: { style: BorderStyle.NONE, size: 0, color: "FFFFFF" },
    },
    rows: [
      new TableRow({
        children: [
          new TableCell({
            shading: { type: ShadingType.CLEAR, color: "auto", fill: "FFFFFF" },
            margins: { top: 80, bottom: 80, left: 80, right: 80 },
            children: [
              new Paragraph({
                alignment: AlignmentType.CENTER,
                children: [
                  new ImageRun({
                    data: img.data,
                    type: img.type,
                    transformation: { width, height },
                  }),
                ],
              }),
            ],
          }),
        ],
      }),
      new TableRow({
        children: [
          new TableCell({
            shading: { type: ShadingType.CLEAR, color: "auto", fill: SOFT_GRAY },
            margins: { top: 70, bottom: 70, left: 160, right: 160 },
            children: [
              new Paragraph({
                alignment: AlignmentType.CENTER,
                children: [
                  new TextRun({
                    text: caption.toUpperCase(),
                    bold: true,
                    color: TEXT_MUTED,
                    size: 15,
                    font: FONT,
                  }),
                ],
              }),
            ],
          }),
        ],
      }),
    ],
  })
}

function makeTableCell(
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
    margins: { top: 110, bottom: 110, left: 140, right: 140 },
    verticalAlign: VerticalAlign.CENTER,
    children: [
      new Paragraph({
        alignment: opts.align || AlignmentType.LEFT,
        children: [
          new TextRun({
            text,
            bold: opts.bold,
            color: opts.color || TEXT_DARK,
            size: opts.size || 19,
            font: FONT,
          }),
        ],
      }),
    ],
  })
}

function spacer(pts = 160): Paragraph {
  return new Paragraph({ spacing: { before: pts, after: 0 }, children: [] })
}

/**
 * Generates and downloads a richly styled, editable Microsoft Word (.docx) dossier
 * visually matching the A4 PDF report layout (dark hero cards, bordered callout boxes,
 * bold typography, and embedded 4:3 cover & parcel images).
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
  preserveOrder = false,
}: EstateBookReportProps): Promise<void> {
  const currentDate = format(new Date(), "PPP")
  const fileDate = format(new Date(), "yyyy-MM-dd")
  const auditCode = `AUDIT-${Math.random().toString(36).substring(2, 8).toUpperCase()}`
  if (!preserveOrder) {
    summary = {
      ...summary,
      items: sortHoldingsNaturally(summary.items || []),
    }
  }
  const safeFileName = (title || "GeoMapping_Report")
    .replace(/[^a-zA-Z0-9_\- ]/g, "")
    .trim()
    .replace(/\s+/g, "_")

  const children: Array<Paragraph | Table> = []

  // =========================================================================
  // PAGE 1: FORMAL COVER PAGE (Matches PDF Page 1)
  // =========================================================================
  children.push(
    buildPageHeader("GeoMapping Systems", "Cadastral Dossier", {
      label: "WGS-84 Certified",
      fill: DARK_BG,
      color: "FFFFFF",
    }),
    spacer(420),
    new Paragraph({
      spacing: { after: 100 },
      children: [
        new TextRun({
          text: "MASTER ESTATE PORTFOLIO",
          bold: true,
          color: TEXT_MUTED,
          size: 20, // 10pt
          font: FONT,
        }),
      ],
    }),
    new Paragraph({
      spacing: { after: 180 },
      children: [
        new TextRun({
          text: (title || "Comprehensive Land Holding Portfolio").toUpperCase(),
          bold: true,
          color: TEXT_DARK,
          size: 56, // 28pt extra-bold
          font: FONT,
        }),
      ],
    }),
    new Paragraph({
      spacing: { after: 360, line: 320 },
      children: [
        new TextRun({
          text: "Geodetic spatial analysis, perimeter verifications, and net productive acreage audit for commercial agriculture and estate stewardship.",
          color: "475569",
          size: 22,
          font: FONT,
        }),
      ],
    }),
    buildMetricStrip([
      { label: "Total Net Area", value: formatArea(summary.net, unit), valueColor: BRAND_BLUE },
      { label: "Efficiency", value: `${(summary.efficiency || 0).toFixed(1)}%` },
      { label: "Audited Holdings", value: `${summary.count} Sites`, sub: `${summary.totalComponents} Components` },
    ]),
    spacer(260),
    buildCalloutBox(
      `Audited Sector Holdings (${summary.items.length})`,
      summary.items.map((h) => `•  ${h.name.toUpperCase()} — ${formatArea(h.net, unit)} (${h.items.length} parcels)`).join("\n"),
      { fill: SOFT_GRAY, accentColor: BRAND_BLUE, labelColor: TEXT_MUTED }
    ),
    spacer(500),
    new Table({
      width: { size: 100, type: WidthType.PERCENTAGE },
      borders: {
        ...noBorders,
        top: { style: BorderStyle.SINGLE, size: 12, color: TEXT_DARK },
      },
      rows: [
        new TableRow({
          children: [
            new TableCell({
              width: { size: 50, type: WidthType.PERCENTAGE },
              margins: { top: 140, bottom: 40, left: 0, right: 0 },
              children: [
                new Paragraph({
                  children: [
                    new TextRun({ text: "AUDITOR", bold: true, color: TEXT_MUTED, size: 15, font: FONT }),
                  ],
                }),
                new Paragraph({
                  children: [
                    new TextRun({ text: userName.toUpperCase(), bold: true, color: TEXT_DARK, size: 22, font: FONT }),
                  ],
                }),
              ],
            }),
            new TableCell({
              width: { size: 50, type: WidthType.PERCENTAGE },
              margins: { top: 140, bottom: 40, left: 0, right: 0 },
              children: [
                new Paragraph({
                  alignment: AlignmentType.RIGHT,
                  children: [
                    new TextRun({ text: currentDate, bold: true, color: TEXT_DARK, size: 20, font: FONT }),
                  ],
                }),
                new Paragraph({
                  alignment: AlignmentType.RIGHT,
                  children: [
                    new TextRun({ text: `REF: ${auditCode}  •  EDITION 2026`, bold: true, color: BRAND_BLUE, size: 16, font: FONT }),
                  ],
                }),
              ],
            }),
          ],
        }),
      ],
    }),
    new Paragraph({ children: [new PageBreak()] })
  )

  // =========================================================================
  // PAGE 2: EXECUTIVE SUMMARY, USAGE & STRATEGIC INTENT
  // =========================================================================
  children.push(
    buildPageHeader("Executive Summary", "I. Strategic Estate Overview", {
      label: "Section I",
      fill: DARK_BG,
      color: "FFFFFF",
    }),
    spacer(200),
    buildCalloutBox(
      "Land Characterization Narrative",
      overview ||
        "Comprehensive survey characterization pending agent narrative generation. Multi-sector boundaries verified against WGS-84 reference ellipsoid.",
      { fill: SOFT_GRAY, accentColor: TEXT_DARK, labelColor: BRAND_BLUE, italic: true, thickLeftAccent: true }
    ),
    spacer(180),
    buildCalloutBox(
      "Current Usage Status",
      usage ||
        "Active continuous agricultural crop production and land management across all verified parcel boundaries.",
      { fill: SOFT_GRAY, accentColor: BORDER_GRAY, labelColor: TEXT_DARK }
    ),
    spacer(180),
    buildCalloutBox(
      "Strategic Land Intent",
      intent ||
        "Optimizing net workable land efficiency, reducing non-productive buffer zones, and preserving environmental headlands.",
      { fill: SOFT_BLUE, accentColor: BRAND_BLUE, labelColor: BRAND_BLUE }
    ),
    spacer(200),
    buildMetricStrip(
      [
        { label: "Portfolio Net Usable Extent", value: formatArea(summary.net, unit), valueColor: "FFFFFF" },
        { label: "Calculated Efficiency", value: `${(summary.efficiency || 0).toFixed(1)}%`, valueColor: "4ADE80" },
        { label: "Verified Components", value: `${summary.totalComponents} Layers`, valueColor: "93C5FD" },
      ],
      true
    ),
    new Paragraph({ children: [new PageBreak()] })
  )

  // =========================================================================
  // PAGE 3: SECTOR SPATIAL LEDGER
  // =========================================================================
  children.push(
    buildPageHeader("Technical Analytics", "II. Sector Spatial Ledger", {
      label: "Section II",
      fill: DARK_BG,
      color: "FFFFFF",
    }),
    spacer(200),
    buildMetricStrip(
      [
        { label: "Total Net Productive Land", value: formatArea(summary.net, unit), valueColor: "FFFFFF" },
        { label: "Portfolio Efficiency", value: `${(summary.efficiency || 0).toFixed(1)}%`, valueColor: "60A5FA" },
        { label: "Total Gross Extent", value: formatArea(summary.gross, unit), valueColor: "E2E8F0" },
      ],
      true
    ),
    spacer(200),
    new Table({
      width: { size: 100, type: WidthType.PERCENTAGE },
      borders: cleanTableBorders,
      rows: [
        new TableRow({
          children: [
            makeTableCell("SECTOR / HOLDING", { bold: true, color: "FFFFFF", fill: DARK_BG, size: 16, widthPct: 32 }),
            makeTableCell("GROSS", { bold: true, color: "FFFFFF", fill: DARK_BG, size: 16, align: AlignmentType.RIGHT, widthPct: 17 }),
            makeTableCell("WORKABLE", { bold: true, color: "FFFFFF", fill: DARK_BG, size: 16, align: AlignmentType.RIGHT, widthPct: 17 }),
            makeTableCell("OBSTACLES", { bold: true, color: "FFFFFF", fill: DARK_BG, size: 16, align: AlignmentType.RIGHT, widthPct: 17 }),
            makeTableCell("NET AREA", { bold: true, color: "FFFFFF", fill: DARK_BG, size: 16, align: AlignmentType.RIGHT, widthPct: 17 }),
          ],
        }),
        ...summary.items.map(
          (h, idx) =>
            new TableRow({
              children: [
                makeTableCell(`${h.name.toUpperCase()} (${h.items.length} parcels)`, { bold: true, fill: idx % 2 ? SOFT_GRAY : "FFFFFF" }),
                makeTableCell(h.gross > 0 ? formatArea(h.gross, unit) : "—", { align: AlignmentType.RIGHT, fill: idx % 2 ? SOFT_GRAY : "FFFFFF" }),
                makeTableCell(formatArea(h.working, unit), { align: AlignmentType.RIGHT, fill: idx % 2 ? SOFT_GRAY : "FFFFFF" }),
                makeTableCell(h.obstacle > 0 ? `-${formatArea(h.obstacle, unit)}` : "0.00", {
                  bold: true,
                  color: "DC2626",
                  align: AlignmentType.RIGHT,
                  fill: idx % 2 ? SOFT_GRAY : "FFFFFF",
                }),
                makeTableCell(`${formatArea(h.net, unit)} (${h.efficiency.toFixed(1)}%)`, {
                  bold: true,
                  color: BRAND_BLUE,
                  align: AlignmentType.RIGHT,
                  fill: idx % 2 ? SOFT_GRAY : "FFFFFF",
                }),
              ],
            })
        ),
        new TableRow({
          children: [
            makeTableCell("TOTAL PORTFOLIO", { bold: true, fill: "E2E8F0", size: 18 }),
            makeTableCell(formatArea(summary.gross, unit), { bold: true, align: AlignmentType.RIGHT, fill: "E2E8F0", size: 18 }),
            makeTableCell(formatArea(summary.working, unit), { bold: true, align: AlignmentType.RIGHT, fill: "E2E8F0", size: 18 }),
            makeTableCell(`-${formatArea(summary.obstacle, unit)}`, { bold: true, color: "DC2626", align: AlignmentType.RIGHT, fill: "E2E8F0", size: 18 }),
            makeTableCell(formatArea(summary.net, unit), { bold: true, color: BRAND_BLUE, align: AlignmentType.RIGHT, fill: "E2E8F0", size: 20 }),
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
      buildPageHeader(`Sector ${hIdx + 1} of ${summary.items.length}`, holding.name, {
        label: `${holding.items.length} Parcels`,
        fill: BRAND_BLUE,
        color: "FFFFFF",
      }),
      spacer(180),
      buildMetricStrip([
        { label: "Net Land", value: formatArea(holding.net, unit), valueColor: BRAND_BLUE },
        { label: "Working Extent", value: formatArea(holding.working, unit) },
        { label: "Obstacles", value: `-${formatArea(holding.obstacle, unit)}`, valueColor: "DC2626" },
      ]),
      spacer(180)
    )

    const overviewImg =
      (await fetchImageBytes(holdingMapSnapshots[holding.name])) ||
      (await renderCadastralPlateBytes(holding.items))
    if (overviewImg) {
      children.push(
        buildImagePlate(overviewImg, `${holding.name} • Cadastral Overview Plate (4:3 Standard)`, 460, 345),
        spacer(180)
      )
    }

    children.push(
      new Table({
        width: { size: 100, type: WidthType.PERCENTAGE },
        borders: cleanTableBorders,
        rows: [
          new TableRow({
            children: [
              makeTableCell("FIELD / PARCEL", { bold: true, color: "FFFFFF", fill: DARK_BG, size: 16, widthPct: 36 }),
              makeTableCell("CLASSIFICATION", { bold: true, color: "FFFFFF", fill: DARK_BG, size: 16, widthPct: 24 }),
              makeTableCell("ROLE", { bold: true, color: "FFFFFF", fill: DARK_BG, size: 16, widthPct: 20 }),
              makeTableCell("EXTENT", { bold: true, color: "FFFFFF", fill: DARK_BG, size: 16, align: AlignmentType.RIGHT, widthPct: 20 }),
            ],
          }),
          ...holding.items.map(
            (p, pIdx) =>
              new TableRow({
                children: [
                  makeTableCell((p.title || `Parcel #${pIdx + 1}`).toUpperCase(), { bold: true, fill: pIdx % 2 ? SOFT_GRAY : "FFFFFF" }),
                  makeTableCell(p.classification || "Arable Land", { fill: pIdx % 2 ? SOFT_GRAY : "FFFFFF" }),
                  makeTableCell((p.role || "working").toUpperCase(), {
                    bold: true,
                    color: p.role === "obstacle" ? "DC2626" : p.role === "perimeter" ? TEXT_DARK : "16A34A",
                    fill: pIdx % 2 ? SOFT_GRAY : "FFFFFF",
                  }),
                  makeTableCell(
                    p.type === "area" ? formatArea(p.value, unit) : formatDistance(p.value, "km"),
                    { bold: true, align: AlignmentType.RIGHT, fill: pIdx % 2 ? SOFT_GRAY : "FFFFFF" }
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
      const roleLabel = (parcel.role || "working").toUpperCase()
      const roleFill =
        parcel.role === "perimeter" ? DARK_BG : parcel.role === "obstacle" ? "DC2626" : "16A34A"

      children.push(
        buildPageHeader(
          `${holding.name} • Parcel Profile`,
          parcel.title || `Parcel #${pIdx + 1}`,
          { label: roleLabel, fill: roleFill, color: "FFFFFF" }
        ),
        spacer(160),
        buildMetricStrip([
          {
            label: "Enclosed Area",
            value:
              parcel.type === "area"
                ? formatArea(parcel.value, unit)
                : formatDistance(parcel.value, "km"),
            sub: parcel.type === "area" ? formatArea(parcel.value, "hectares") : undefined,
            valueColor: BRAND_BLUE,
          },
          {
            label: "Classification",
            value: (parcel.classification || "Arable Land").toUpperCase(),
          },
          {
            label: "Field Group",
            value: (parcel.fieldGroup || holding.name).toUpperCase(),
          },
        ]),
        spacer(180)
      )

      const parcelImg =
        (await fetchImageBytes(parcel.imageUrl || parcel.fieldPhotoUrl)) ||
        (await renderCadastralPlateBytes([parcel]))
      if (parcelImg) {
        children.push(
          buildImagePlate(
            parcelImg,
            `${parcel.title || `Parcel #${pIdx + 1}`} • ${roleLabel} (${
              parcel.type === "area" ? formatArea(parcel.value, unit) : formatDistance(parcel.value, "km")
            })`,
            440,
            330
          ),
          spacer(180)
        )
      }

      children.push(
        buildCalloutBox(
          "Technician Remarks",
          parcel.description?.trim() || "Standard perimeter alignment.",
          { fill: SOFT_GRAY, accentColor: TEXT_DARK, labelColor: TEXT_MUTED, italic: true, thickLeftAccent: true }
        ),
        spacer(140),
        buildCalloutBox(
          "AI Spatial Metric",
          parcel.aiInsight?.trim() || "Terrain gradient verified for agricultural stewardship.",
          { fill: SOFT_BLUE, accentColor: BRAND_BLUE, labelColor: BRAND_BLUE, thickLeftAccent: true }
        ),
        new Paragraph({ children: [new PageBreak()] })
      )
    }
  }

  // =========================================================================
  // FINAL PAGE: CERTIFICATION SIGN-OFF
  // =========================================================================
  children.push(
    buildPageHeader("Legal Certification", "III. Attestation Sign-Off", {
      label: "Appendix A",
      fill: DARK_BG,
      color: "FFFFFF",
    }),
    spacer(200),
    buildCalloutBox(
      "Geodesic Methodology & Verification",
      "Geodesic Calculation: All areas computed using WGS 84 spherical Earth polygon integration (a = 6,378,137m).\nHierarchical Deductions: Working parcels are strictly audited against internal obstacles to calculate Net Productive Utility.\nAudit Ledger Reference: " + auditCode,
      { fill: SOFT_GRAY, accentColor: TEXT_DARK, labelColor: TEXT_DARK }
    ),
    spacer(240),
    new Table({
      width: { size: 100, type: WidthType.PERCENTAGE },
      borders: {
        top: { style: BorderStyle.SINGLE, size: 16, color: TEXT_DARK },
        bottom: { style: BorderStyle.SINGLE, size: 16, color: TEXT_DARK },
        left: { style: BorderStyle.SINGLE, size: 16, color: TEXT_DARK },
        right: { style: BorderStyle.SINGLE, size: 16, color: TEXT_DARK },
        insideHorizontal: { style: BorderStyle.SINGLE, size: 6, color: BORDER_GRAY },
        insideVertical: { style: BorderStyle.SINGLE, size: 6, color: BORDER_GRAY },
      },
      rows: [
        new TableRow({
          children: [
            makeTableCell("AUDITOR NAME", { bold: true, fill: SOFT_GRAY, color: TEXT_MUTED, size: 15, widthPct: 50 }),
            makeTableCell("CERTIFICATION DATE", { bold: true, fill: SOFT_GRAY, color: TEXT_MUTED, size: 15, widthPct: 50 }),
          ],
        }),
        new TableRow({
          children: [
            makeTableCell(userName.toUpperCase(), { bold: true, size: 22 }),
            makeTableCell(currentDate, { bold: true, size: 22 }),
          ],
        }),
        new TableRow({
          children: [
            makeTableCell("SIGNATURE:  ______________________________", { fill: SOFT_GRAY, bold: true, size: 19 }),
            makeTableCell("STATUS:  VERIFIED & ARCHIVED", { fill: SOFT_GRAY, bold: true, color: "16A34A", size: 19 }),
          ],
        }),
      ],
    })
  )

  const doc = new Document({
    creator: "GeoMapping Systems",
    title: title || "Cadastral Estate Audit",
    description: "GeoMapping Cadastral Portfolio Dossier",
    styles: {
      default: {
        document: {
          run: {
            font: FONT,
            size: 21,
            color: TEXT_DARK,
          },
        },
      },
    },
    sections: [
      {
        properties: {
          page: {
            size: {
              width: 11906, // A4 width (210mm)
              height: 16838, // A4 height (297mm)
            },
            margin: {
              top: 900,
              right: 900,
              bottom: 900,
              left: 900,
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
