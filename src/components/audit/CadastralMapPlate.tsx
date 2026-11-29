"use client"

import React, { useMemo, useState } from "react"
import { Compass, Layers, ShieldCheck, MapPin, AlertTriangle, Maximize2 } from "lucide-react"
import { Coordinate, formatArea, formatDistance } from "@/lib/measure-utils"
import { cn } from "@/lib/utils"

export interface CadastralMapPlateProps {
  items: Array<{
    id?: string
    title?: string
    role?: "perimeter" | "working" | "obstacle" | string
    classification?: string
    value?: number
    type?: "area" | "distance" | string
    boundaryColor?: string
    coords?: Coordinate[]
  }>
  holdingName?: string
  unit?: 'sqm' | 'sqft' | 'acres' | 'hectares' | 'sqmi'
  highlightParcelId?: string
  title?: string
  subtitle?: string
  className?: string
  aspectRatio?: string
  showLegend?: boolean
}

// Convert Lat/Lng to Slippy Tile coordinates
function latLngToTile(lat: number, lng: number, zoom: number) {
  const n = 2 ** zoom
  const x = Math.floor(((lng + 180) / 360) * n)
  const latRad = (lat * Math.PI) / 180
  const y = Math.floor(((1 - Math.log(Math.tan(latRad) + 1 / Math.cos(latRad)) / Math.PI) / 2) * n)
  return { x, y }
}

// Convert Slippy Tile coordinates back to Lat/Lng
function tileToLatLng(x: number, y: number, zoom: number) {
  const n = 2 ** zoom
  const lng = (x / n) * 360 - 180
  const latRad = Math.atan(Math.sinh(Math.PI * (1 - (2 * y) / n)))
  const lat = (latRad * 180) / Math.PI
  return { lat, lng }
}

function parseAspectRatio(aspectClass: string): number {
  if (aspectClass.includes("square")) return 1
  const match = aspectClass.match(/aspect-\[(\d+(?:\.\d+)?)\/(\d+(?:\.\d+)?)\]/)
  if (match) {
    const w = parseFloat(match[1])
    const h = parseFloat(match[2])
    if (w > 0 && h > 0) return w / h
  }
  return 4 / 3
}

export function CadastralMapPlate({
  items,
  holdingName = "Holding Sector",
  unit = "acres",
  highlightParcelId,
  title,
  subtitle,
  className,
  aspectRatio = "aspect-[4/3]",
  showLegend = true,
}: CadastralMapPlateProps) {
  const [tilesLoaded, setTilesLoaded] = useState(false)
  const targetAspect = useMemo(() => parseAspectRatio(aspectRatio), [aspectRatio])

  // 1. Gather all valid coordinates
  const validPolygons = useMemo(() => {
    return items
      .filter((item) => item.coords && item.coords.length >= 3)
      .map((item) => ({
        ...item,
        coords: item.coords as Coordinate[],
        role: (item.role || "working") as "perimeter" | "working" | "obstacle",
      }))
  }, [items])

  const allCoords = useMemo(() => {
    return validPolygons.flatMap((p) => p.coords)
  }, [validPolygons])

  // 2. Compute Aspect-Locked True-Scale Bounding Box & Dimensions
  const geoBounds = useMemo(() => {
    if (allCoords.length === 0) return null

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

    // Safety fallback for single point or line
    if (minLat === maxLat) {
      minLat -= 0.0005
      maxLat += 0.0005
    }
    if (minLng === maxLng) {
      minLng -= 0.0005
      maxLng += 0.0005
    }

    const midLat = (minLat + maxLat) / 2
    const midLng = (minLng + maxLng) / 2
    const latCos = Math.max(0.2, Math.cos((midLat * Math.PI) / 180))

    // Real-world spans in latitude-equivalent degrees (1:1 meters in X and Y)
    const spanLat = Math.max(maxLat - minLat, 0.0004)
    const spanLngEquiv = Math.max((maxLng - minLng) * latCos, 0.0004)

    // Add 18% padding margin around the boundaries
    const padFactor = 0.18
    let boxSpanLat = spanLat * (1 + 2 * padFactor)
    let boxSpanLngEquiv = spanLngEquiv * (1 + 2 * padFactor)

    // Expand the narrower axis so real-world width/height EXACTLY matches targetAspect
    // This guarantees 1:1 true geographic proportions and square satellite tiles (zero squashing)
    const currentAspect = boxSpanLngEquiv / boxSpanLat
    if (currentAspect < targetAspect) {
      boxSpanLngEquiv = boxSpanLat * targetAspect
    } else if (currentAspect > targetAspect) {
      boxSpanLat = boxSpanLngEquiv / targetAspect
    }

    const boxSpanLngDeg = boxSpanLngEquiv / latCos
    const boxMinLat = midLat - boxSpanLat / 2
    const boxMaxLat = midLat + boxSpanLat / 2
    const boxMinLng = midLng - boxSpanLngDeg / 2
    const boxMaxLng = midLng + boxSpanLngDeg / 2

    // Approximate width in meters for scale bar
    const widthMeters = boxSpanLngEquiv * 111320

    // Determine optimal satellite tile zoom (clamp between 13 and 18)
    const maxSpanDeg = Math.max(boxSpanLat, boxSpanLngEquiv)
    let zoom = 16
    if (maxSpanDeg > 0.08) zoom = 13
    else if (maxSpanDeg > 0.04) zoom = 14
    else if (maxSpanDeg > 0.015) zoom = 15
    else if (maxSpanDeg > 0.007) zoom = 16
    else if (maxSpanDeg > 0.0025) zoom = 17
    else zoom = 18

    return {
      minLat: boxMinLat,
      maxLat: boxMaxLat,
      minLng: boxMinLng,
      maxLng: boxMaxLng,
      midLat,
      midLng,
      latCos,
      widthMeters,
      zoom,
    }
  }, [allCoords, targetAspect])

  // 3. Compute Satellite Tiles to cover the bounding box
  const satelliteTiles = useMemo(() => {
    if (!geoBounds) return []

    const { minLat, maxLat, minLng, maxLng } = geoBounds
    let zoom = geoBounds.zoom

    let topLeft = latLngToTile(maxLat, minLng, zoom)
    let bottomRight = latLngToTile(minLat, maxLng, zoom)
    let minTileX = Math.max(0, topLeft.x)
    let maxTileX = bottomRight.x
    let minTileY = Math.max(0, topLeft.y)
    let maxTileY = bottomRight.y

    // Auto-step down zoom if tile grid is too large so imagery always loads cleanly
    while ((maxTileX - minTileX + 1) * (maxTileY - minTileY + 1) > 36 && zoom > 11) {
      zoom -= 1
      topLeft = latLngToTile(maxLat, minLng, zoom)
      bottomRight = latLngToTile(minLat, maxLng, zoom)
      minTileX = Math.max(0, topLeft.x)
      maxTileX = bottomRight.x
      minTileY = Math.max(0, topLeft.y)
      maxTileY = bottomRight.y
    }

    const tiles: Array<{
      url: string
      key: string
      leftPercent: number
      topPercent: number
      widthPercent: number
      heightPercent: number
    }> = []

    const geoWidth = maxLng - minLng
    const geoHeight = maxLat - minLat

    for (let tx = minTileX; tx <= maxTileX; tx++) {
      for (let ty = minTileY; ty <= maxTileY; ty++) {
        const nw = tileToLatLng(tx, ty, zoom)
        const se = tileToLatLng(tx + 1, ty + 1, zoom)

        const left = ((nw.lng - minLng) / geoWidth) * 100
        const top = ((maxLat - nw.lat) / geoHeight) * 100
        const width = ((se.lng - nw.lng) / geoWidth) * 100
        const height = ((nw.lat - se.lat) / geoHeight) * 100

        tiles.push({
          url: `https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/${zoom}/${ty}/${tx}`,
          key: `${zoom}-${tx}-${ty}`,
          leftPercent: left,
          topPercent: top,
          widthPercent: width,
          heightPercent: height,
        })
      }
    }

    return tiles
  }, [geoBounds])

  // 4. Project coordinates to SVG coordinate system matching targetAspect
  const svgWidth = 800
  const svgHeight = Math.round(svgWidth / targetAspect)

  const projectedPolygons = useMemo(() => {
    if (!geoBounds) return []

    const { minLat, maxLat, minLng, maxLng, latCos } = geoBounds
    const geoWidth = (maxLng - minLng) * latCos
    const geoHeight = maxLat - minLat

    return validPolygons.map((polygon) => {
      const points = polygon.coords.map((c) => {
        const x = (((c.lng - minLng) * latCos) / geoWidth) * svgWidth
        const y = ((maxLat - c.lat) / geoHeight) * svgHeight
        return `${x.toFixed(1)},${y.toFixed(1)}`
      })

      // Calculate centroid in SVG coordinates for labeling
      let sumX = 0
      let sumY = 0
      polygon.coords.forEach((c) => {
        sumX += (((c.lng - minLng) * latCos) / geoWidth) * svgWidth
        sumY += ((maxLat - c.lat) / geoHeight) * svgHeight
      })
      const centroidX = sumX / polygon.coords.length
      const centroidY = sumY / polygon.coords.length

      return {
        ...polygon,
        svgPoints: points.join(" "),
        centroidX,
        centroidY,
        isHighlighted: highlightParcelId ? polygon.id === highlightParcelId : false,
      }
    })
  }, [validPolygons, geoBounds, highlightParcelId])

  // Scale bar label computation
  const scaleInfo = useMemo(() => {
    if (!geoBounds) return { label: "100 m", widthPx: 80 }
    const m = geoBounds.widthMeters
    // Choose a friendly round number (50m, 100m, 250m, 500m, 1km, 2km)
    let targetM = 100
    if (m > 5000) targetM = 2000
    else if (m > 2500) targetM = 1000
    else if (m > 1200) targetM = 500
    else if (m > 600) targetM = 250
    else if (m > 250) targetM = 100
    else targetM = 50

    const widthFraction = targetM / m
    const widthPx = Math.max(40, Math.min(200, widthFraction * svgWidth))
    const label = targetM >= 1000 ? `${(targetM / 1000).toFixed(1)} km` : `${targetM} m`

    return { label, widthPx }
  }, [geoBounds])

  // If no coordinates are mapped at all
  if (!geoBounds || projectedPolygons.length === 0) {
    return (
      <div className={cn("w-full rounded-2xl border-2 border-dashed border-black/15 bg-muted/40 flex flex-col items-center justify-center p-8 text-center", aspectRatio, className)}>
        <MapPin className="h-8 w-8 text-primary/40 mb-2" />
        <p className="text-xs font-black uppercase tracking-wider text-foreground">Spatial Sector Map</p>
        <p className="text-[10px] text-muted-foreground mt-1 max-w-xs">
          Coordinates are compiled when parcels are recorded in the boundary mapping engine.
        </p>
      </div>
    )
  }

  // Split polygons by role to render layers in order:
  // Layer 1: Perimeter (Outer Area) - rendered first as container
  // Layer 2: Working Areas (Internal productive)
  // Layer 3: Obstacle Areas (Internal exclusions/features)
  const perimeterPolygons = projectedPolygons.filter((p) => p.role === "perimeter")
  const workingPolygons = projectedPolygons.filter((p) => p.role === "working")
  const obstaclePolygons = projectedPolygons.filter((p) => p.role === "obstacle")

  return (
    <div className={cn("relative w-full rounded-2xl border-2 border-black overflow-hidden bg-slate-950 shadow-md select-none group", aspectRatio, className)}>
      
      {/* 1. SATELLITE TILE BACKGROUND LAYER (Seamless) */}
      <div className="absolute inset-0 z-0 pointer-events-none overflow-hidden opacity-95 transition-opacity duration-700">
        {satelliteTiles.map((tile) => (
          <img
            key={tile.key}
            src={tile.url}
            alt=""
            loading="eager"
            className="absolute object-cover"
            style={{
              left: `${tile.leftPercent}%`,
              top: `${tile.topPercent}%`,
              width: `calc(${tile.widthPercent}% + 1.5px)`,
              height: `calc(${tile.heightPercent}% + 1.5px)`,
              imageRendering: "-webkit-optimize-contrast",
            }}
            onLoad={() => setTilesLoaded(true)}
          />
        ))}
      </div>

      {/* 2. CADASTRAL VECTOR SVG LAYER (Outer & Internal Areas - Clean Fills) */}
      <svg
        viewBox={`0 0 ${svgWidth} ${svgHeight}`}
        className="absolute inset-0 w-full h-full z-10 pointer-events-none"
        preserveAspectRatio="xMidYMid meet"
      >
        <defs>
          {/* Glow filter for highlighted lines */}
          <filter id="vectorGlow" x="-20%" y="-20%" width="140%" height="140%">
            <feGaussianBlur stdDeviation="3" result="blur" />
            <feComposite in="SourceGraphic" in2="blur" operator="over" />
          </filter>
        </defs>

        {/* LAYER A: OUTER PERIMETER (Gross Holding Boundary) */}
        {perimeterPolygons.map((p, idx) => (
          <g key={`perimeter-${p.id || idx}`}>
            {/* White halo line for outer perimeter high-contrast visibility */}
            <polygon
              points={p.svgPoints}
              fill="rgba(15, 23, 42, 0.12)"
              stroke="#ffffff"
              strokeWidth="5"
              strokeLinejoin="round"
              strokeOpacity="0.8"
            />
            {/* Solid Slate / Dark Outer Boundary line */}
            <polygon
              points={p.svgPoints}
              fill="none"
              stroke="#0f172a"
              strokeWidth="3.5"
              strokeDasharray="6 3"
              strokeLinejoin="round"
            />
            {/* Vertex Dots along Outer Perimeter */}
            {p.coords.map((_, cIdx) => {
              const pt = p.svgPoints.split(" ")[cIdx]?.split(",")
              if (!pt) return null
              return (
                <circle
                  key={`perim-dot-${cIdx}`}
                  cx={pt[0]}
                  cy={pt[1]}
                  r="3.5"
                  fill="#0f172a"
                  stroke="#ffffff"
                  strokeWidth="1.5"
                />
              )
            })}
          </g>
        ))}

        {/* LAYER B: INTERNAL WORKING AREAS (Crops, Pasture, Enclosed Land) */}
        {workingPolygons.map((p, idx) => {
          const isSelected = p.isHighlighted
          return (
            <g key={`working-${p.id || idx}`}>
              {/* Working Area Polygon Fill & Border */}
              <polygon
                points={p.svgPoints}
                fill={isSelected ? "rgba(34, 197, 94, 0.6)" : "rgba(34, 197, 94, 0.42)"}
                stroke={isSelected ? "#22c55e" : "#16a34a"}
                strokeWidth={isSelected ? "4" : "2.5"}
                strokeLinejoin="round"
                filter={isSelected ? "url(#vectorGlow)" : undefined}
              />
              {/* White Outline Glow */}
              <polygon
                points={p.svgPoints}
                fill="none"
                stroke="#ffffff"
                strokeWidth="1"
                strokeOpacity="0.6"
                strokeLinejoin="round"
              />
              {/* Corner Vertices */}
              {p.coords.map((_, cIdx) => {
                const pt = p.svgPoints.split(" ")[cIdx]?.split(",")
                if (!pt) return null
                return (
                  <circle
                    key={`work-dot-${cIdx}`}
                    cx={pt[0]}
                    cy={pt[1]}
                    r="3"
                    fill="#16a34a"
                    stroke="#ffffff"
                    strokeWidth="1.5"
                  />
                )
              })}
              {/* Centroid Badge / Label */}
              <g transform={`translate(${p.centroidX}, ${p.centroidY})`}>
                <rect
                  x="-42"
                  y="-12"
                  width="84"
                  height="22"
                  rx="6"
                  fill="rgba(0, 0, 0, 0.75)"
                  stroke="#22c55e"
                  strokeWidth="1"
                />
                <text
                  textAnchor="middle"
                  y="2"
                  fill="#ffffff"
                  fontSize="8.5"
                  fontWeight="900"
                  fontFamily="sans-serif"
                  letterSpacing="0.05em"
                >
                  {p.title?.slice(0, 14).toUpperCase() || `PARCEL #${idx + 1}`}
                </text>
              </g>
            </g>
          )
        })}

        {/* LAYER C: INTERNAL OBSTACLES & EXCLUSIONS (Ponds, Buildings, Conservation) */}
        {obstaclePolygons.map((p, idx) => (
          <g key={`obstacle-${p.id || idx}`}>
            {/* Obstacle Clean Translucent Fill & Red Border */}
            <polygon
              points={p.svgPoints}
              fill="rgba(239, 68, 68, 0.35)"
              stroke="#dc2626"
              strokeWidth="2.5"
              strokeDasharray="4 3"
              strokeLinejoin="round"
            />
            {/* Corner Vertices */}
            {p.coords.map((_, cIdx) => {
              const pt = p.svgPoints.split(" ")[cIdx]?.split(",")
              if (!pt) return null
              return (
                <circle
                  key={`obs-dot-${cIdx}`}
                  cx={pt[0]}
                  cy={pt[1]}
                  r="2.5"
                  fill="#dc2626"
                  stroke="#ffffff"
                  strokeWidth="1"
                />
              )
            })}
            {/* Centroid Excluded Badge */}
            <g transform={`translate(${p.centroidX}, ${p.centroidY})`}>
              <rect
                x="-36"
                y="-9"
                width="72"
                height="18"
                rx="5"
                fill="rgba(220, 38, 38, 0.9)"
                stroke="#ffffff"
                strokeWidth="1"
              />
              <text
                textAnchor="middle"
                y="3"
                fill="#ffffff"
                fontSize="7.5"
                fontWeight="900"
                fontFamily="sans-serif"
              >
                EXCLUDED
              </text>
            </g>
          </g>
        ))}
      </svg>

      {/* 3. CADASTRE OVERLAYS: TITLE, NORTH ARROW, SCALE BAR & LEGEND */}
      
      {/* Top Left: Holding Title & Sector Identification */}
      <div className="absolute top-3 left-3 z-20 flex flex-col pointer-events-none">
        <div className="bg-black/85 backdrop-blur-md px-3 py-1.5 rounded-lg border border-white/20 shadow-lg text-white">
          <p className="text-[8px] font-black uppercase tracking-widest text-primary flex items-center gap-1">
            <Layers className="h-2.5 w-2.5" /> {title || holdingName}
          </p>
          <p className="text-[10px] font-black uppercase tracking-tight text-white/95">
            {subtitle || `${validPolygons.length} Cadastral Areas Illustrated`}
          </p>
        </div>
      </div>

      {/* Top Right: True North Compass & Precision Stamp */}
      <div className="absolute top-3 right-3 z-20 flex items-center gap-1.5 pointer-events-none">
        <div className="bg-black/85 backdrop-blur-md p-2 rounded-lg border border-white/20 shadow-lg text-white flex items-center gap-1.5">
          <div className="flex flex-col items-center">
            <span className="text-[8px] font-black leading-none text-red-500">N</span>
            <Compass className="h-4 w-4 text-white animate-pulse" />
          </div>
          <div className="text-[7.5px] font-mono leading-tight border-l border-white/20 pl-1.5 text-white/80">
            <div>WGS-84</div>
            <div>{geoBounds.midLat.toFixed(4)}°N</div>
          </div>
        </div>
      </div>

      {/* Bottom Left: Map Metric Scale Bar */}
      <div className="absolute bottom-3 left-3 z-20 pointer-events-none">
        <div className="bg-black/85 backdrop-blur-md px-2.5 py-1 rounded-lg border border-white/20 text-white shadow-lg space-y-0.5">
          <div className="flex items-center justify-between text-[7.5px] font-mono text-white/80">
            <span>0</span>
            <span>{scaleInfo.label}</span>
          </div>
          <div 
            className="h-1 bg-white border border-black rounded-sm"
            style={{ width: `${scaleInfo.widthPx}px`, maxWidth: "140px" }}
          />
        </div>
      </div>

      {/* Bottom Right: Color-Coded Outer / Inner Cadastral Legend */}
      {showLegend && (
        <div className="absolute bottom-3 right-3 z-20 pointer-events-none">
          <div className="bg-black/90 backdrop-blur-md px-3 py-1.5 rounded-lg border border-white/20 shadow-xl flex items-center gap-3 text-white text-[8px] font-black uppercase tracking-wider">
            {perimeterPolygons.length > 0 && (
              <div className="flex items-center gap-1">
                <span className="h-2 w-3.5 bg-slate-800 border-2 border-white rounded-xs" />
                <span>Outer Perimeter</span>
              </div>
            )}
            <div className="flex items-center gap-1">
              <span className="h-2 w-3.5 bg-green-500 border border-white rounded-xs" />
              <span>Internal Working</span>
            </div>
            {obstaclePolygons.length > 0 && (
              <div className="flex items-center gap-1">
                <span className="h-2 w-3.5 bg-red-600 border border-white rounded-xs" />
                <span>Exclusions</span>
              </div>
            )}
          </div>
        </div>
      )}

    </div>
  )
}
