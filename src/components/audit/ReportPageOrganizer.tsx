"use client"

import React, { useState, useEffect } from "react"
import {
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  ArrowDown,
  Save,
  Sparkles,
  GripVertical,
  Loader2,
  Landmark,
  CheckCircle2,
  Layers,
} from "lucide-react"
import { Button } from "@/components/ui/button"
import { Badge } from "@/components/ui/badge"
import { Card } from "@/components/ui/card"
import { formatArea, formatDistance } from "@/lib/measure-utils"
import { sortHoldingsNaturally } from "@/lib/parcel-sort"
import { CadastralMapPlate } from "./CadastralMapPlate"
import { cn } from "@/lib/utils"

export interface ReportHolding {
  name: string
  items: any[]
  gross: number
  working: number
  obstacle: number
  net: number
  efficiency: number
}

export interface ReportPageOrganizerProps {
  holdings: ReportHolding[]
  unit: "sqm" | "sqft" | "acres" | "hectares" | "sqmi"
  isSaving?: boolean
  onSave: (reorderedHoldings: ReportHolding[], isCustomOrder: boolean) => Promise<void> | void
}

export function ReportPageOrganizer({
  holdings,
  unit,
  isSaving = false,
  onSave,
}: ReportPageOrganizerProps) {
  const [localHoldings, setLocalHoldings] = useState<ReportHolding[]>(holdings)
  const [hasChanges, setHasChanges] = useState(false)
  const [isCustomOrder, setIsCustomOrder] = useState(true)
  const [dragState, setDragState] = useState<{ holdingIdx: number; itemIdx: number } | null>(null)
  const [dragOver, setDragOver] = useState<{ holdingIdx: number; itemIdx: number } | null>(null)

  useEffect(() => {
    setLocalHoldings(holdings)
    setHasChanges(false)
  }, [holdings])

  const moveHolding = (holdingIdx: number, direction: -1 | 1) => {
    const targetIdx = holdingIdx + direction
    if (targetIdx < 0 || targetIdx >= localHoldings.length) return
    const next = [...localHoldings]
    const [moved] = next.splice(holdingIdx, 1)
    next.splice(targetIdx, 0, moved)
    setLocalHoldings(next)
    setHasChanges(true)
    setIsCustomOrder(true)
  }

  const moveParcel = (holdingIdx: number, itemIdx: number, direction: -1 | 1) => {
    const holding = localHoldings[holdingIdx]
    if (!holding) return
    const targetIdx = itemIdx + direction
    if (targetIdx < 0 || targetIdx >= holding.items.length) return

    const nextHoldings = localHoldings.map((h, idx) => {
      if (idx !== holdingIdx) return h
      const nextItems = [...h.items]
      const [moved] = nextItems.splice(itemIdx, 1)
      nextItems.splice(targetIdx, 0, moved)
      return { ...h, items: nextItems }
    })

    setLocalHoldings(nextHoldings)
    setHasChanges(true)
    setIsCustomOrder(true)
  }

  const handleDropParcel = (targetHoldingIdx: number, targetItemIdx: number) => {
    if (!dragState) return
    const { holdingIdx: srcHoldingIdx, itemIdx: srcItemIdx } = dragState
    setDragState(null)
    setDragOver(null)

    if (srcHoldingIdx !== targetHoldingIdx || srcItemIdx === targetItemIdx) return

    const nextHoldings = localHoldings.map((h, idx) => {
      if (idx !== srcHoldingIdx) return h
      const nextItems = [...h.items]
      const [moved] = nextItems.splice(srcItemIdx, 1)
      nextItems.splice(targetItemIdx, 0, moved)
      return { ...h, items: nextItems }
    })

    setLocalHoldings(nextHoldings)
    setHasChanges(true)
    setIsCustomOrder(true)
  }

  const handleAutoSort = () => {
    setLocalHoldings(sortHoldingsNaturally(localHoldings))
    setHasChanges(true)
    setIsCustomOrder(false)
  }

  const totalPages = localHoldings.reduce((acc, h) => acc + (h.items?.length || 0), 0)

  return (
    <div className="w-full max-w-6xl space-y-6 pb-20">
      {/* Top Organizer Action Bar */}
      <Card className="border-2 border-primary/20 shadow-xl rounded-3xl p-5 bg-background flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="space-y-1">
          <div className="flex items-center gap-2">
            <Badge className="bg-primary text-white font-black text-[9px] uppercase tracking-widest px-2.5">
              Page Organizer
            </Badge>
            <span className="text-[11px] font-bold text-muted-foreground">
              {localHoldings.length} {localHoldings.length === 1 ? "Holding" : "Holdings"} • {totalPages} Field Pages
            </span>
            {hasChanges && (
              <Badge variant="outline" className="border-amber-500/50 text-amber-600 font-black text-[9px] uppercase">
                Unsaved Order
              </Badge>
            )}
          </div>
          <p className="text-xs text-muted-foreground font-medium">
            Drag and drop page thumbnails or use the arrow buttons to arrange the exact order for your <strong>PDF Print</strong>, <strong>3D Flipbook</strong>, and <strong>Word (.docx)</strong> exports.
          </p>
        </div>

        <div className="flex items-center gap-2 shrink-0 flex-wrap">
          <Button
            variant="outline"
            size="sm"
            className="h-10 rounded-xl font-black uppercase text-[10px] gap-1.5"
            onClick={handleAutoSort}
            disabled={isSaving}
          >
            <Sparkles className="h-3.5 w-3.5 text-primary" /> Auto-Sort Fields
          </Button>
          <Button
            size="sm"
            className="h-10 px-5 rounded-xl font-black uppercase text-[10px] tracking-wider gap-2 bg-emerald-600 hover:bg-emerald-700 text-white shadow-lg"
            onClick={() => onSave(localHoldings, isCustomOrder)}
            disabled={isSaving}
          >
            {isSaving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />}
            {isSaving ? "Saving Order..." : "Save Page Order"}
          </Button>
        </div>
      </Card>

      {/* Holdings & Page Thumbnail Grids */}
      {localHoldings.map((holding, hIdx) => (
        <section key={`${holding.name}-${hIdx}`} className="space-y-4">
          {/* Holding Section Header */}
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b-2 border-black/10 pb-3">
            <div className="flex items-center gap-3">
              <div className="h-10 w-10 rounded-xl bg-primary/10 text-primary flex items-center justify-center shrink-0">
                <Landmark className="h-5 w-5" />
              </div>
              <div>
                <div className="flex items-center gap-2">
                  <span className="text-[9px] font-black uppercase tracking-widest text-primary">
                    Chapter {hIdx + 1} of {localHoldings.length}
                  </span>
                  <Badge variant="outline" className="text-[8px] font-black uppercase">
                    {holding.items.length} Pages
                  </Badge>
                </div>
                <h3 className="text-lg font-black uppercase tracking-tight font-headline">
                  {holding.name}
                </h3>
              </div>
            </div>

            {localHoldings.length > 1 && (
              <div className="flex items-center gap-1.5">
                <Button
                  variant="outline"
                  size="sm"
                  className="h-8 rounded-lg text-[10px] font-black uppercase gap-1"
                  onClick={() => moveHolding(hIdx, -1)}
                  disabled={hIdx === 0}
                >
                  <ArrowUp className="h-3.5 w-3.5" /> Move Holding Up
                </Button>
                <Button
                  variant="outline"
                  size="sm"
                  className="h-8 rounded-lg text-[10px] font-black uppercase gap-1"
                  onClick={() => moveHolding(hIdx, 1)}
                  disabled={hIdx === localHoldings.length - 1}
                >
                  <ArrowDown className="h-3.5 w-3.5" /> Move Down
                </Button>
              </div>
            )}
          </div>

          {/* Mini A4 Page Thumbnail Grid */}
          <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-5">
            {holding.items.map((parcel, pIdx) => {
              const isDragging =
                dragState?.holdingIdx === hIdx && dragState?.itemIdx === pIdx
              const isDropTarget =
                dragOver?.holdingIdx === hIdx &&
                dragOver?.itemIdx === pIdx &&
                !isDragging
              const role = (parcel.role || "working").toLowerCase()
              const thumbUrl = parcel.imageUrl || parcel.fieldPhotoUrl

              return (
                <div
                  key={`${parcel.id || pIdx}-${pIdx}`}
                  draggable
                  onDragStart={() => setDragState({ holdingIdx: hIdx, itemIdx: pIdx })}
                  onDragOver={(e) => {
                    e.preventDefault()
                    if (dragState?.holdingIdx === hIdx) {
                      setDragOver({ holdingIdx: hIdx, itemIdx: pIdx })
                    }
                  }}
                  onDragLeave={() => {
                    if (dragOver?.holdingIdx === hIdx && dragOver?.itemIdx === pIdx) {
                      setDragOver(null)
                    }
                  }}
                  onDrop={(e) => {
                    e.preventDefault()
                    handleDropParcel(hIdx, pIdx)
                  }}
                  onDragEnd={() => {
                    setDragState(null)
                    setDragOver(null)
                  }}
                  className={cn(
                    "group bg-white rounded-2xl border-2 shadow-md transition-all flex flex-col overflow-hidden cursor-grab active:cursor-grabbing select-none",
                    isDragging && "opacity-40 scale-95 border-primary",
                    isDropTarget
                      ? "border-primary ring-4 ring-primary/25 scale-[1.02]"
                      : "border-black/15 hover:border-primary/60 hover:shadow-xl"
                  )}
                >
                  {/* Mini Page Header Bar */}
                  <div className="px-3 py-2 bg-muted/40 border-b flex items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5">
                      <GripVertical className="h-3.5 w-3.5 text-muted-foreground" />
                      <span className="text-[10px] font-black uppercase text-foreground">
                        Page {pIdx + 1}
                      </span>
                    </div>
                    <Badge
                      className={cn(
                        "text-[8px] font-black uppercase px-2 py-0",
                        role === "perimeter"
                          ? "bg-black text-white"
                          : role === "obstacle"
                          ? "bg-red-600 text-white"
                          : "bg-emerald-600 text-white"
                      )}
                    >
                      {role}
                    </Badge>
                  </div>

                  {/* 4:3 Visual Thumbnail */}
                  <div className="p-2.5 bg-white">
                    <div className="w-full aspect-[4/3] rounded-xl overflow-hidden border border-black/10 bg-white flex items-center justify-center">
                      {thumbUrl ? (
                        <img
                          src={thumbUrl}
                          alt={parcel.title || `Parcel #${pIdx + 1}`}
                          className="w-full h-full object-contain pointer-events-none"
                        />
                      ) : parcel.coords && parcel.coords.length >= 3 ? (
                        <CadastralMapPlate
                          items={[parcel]}
                          holdingName={holding.name}
                          unit={unit}
                          aspectRatio="aspect-[4/3]"
                          className="w-full h-full border-0 rounded-none shadow-none"
                          showLegend={false}
                        />
                      ) : (
                        <div className="flex flex-col items-center justify-center text-muted-foreground/40 gap-1">
                          <Layers className="h-6 w-6" />
                          <span className="text-[9px] font-bold uppercase">No Preview</span>
                        </div>
                      )}
                    </div>
                  </div>

                  {/* Title & Metrics Underneath Thumbnail */}
                  <div className="px-3 pb-2.5 space-y-1 flex-1">
                    <p
                      className="font-black text-xs uppercase tracking-tight text-black line-clamp-2 leading-snug"
                      title={parcel.title}
                    >
                      {parcel.title || `Parcel #${pIdx + 1}`}
                    </p>
                    <div className="flex items-center justify-between text-[10px] text-muted-foreground font-bold">
                      <span className="truncate">{parcel.classification || "Arable Land"}</span>
                      <span className="text-primary font-black shrink-0 ml-2">
                        {parcel.type === "area"
                          ? formatArea(parcel.value, unit)
                          : formatDistance(parcel.value, "km")}
                      </span>
                    </div>
                  </div>

                  {/* Move Left / Right Controls */}
                  <div className="px-2.5 py-2 bg-muted/20 border-t flex items-center justify-between gap-2">
                    <Button
                      variant="outline"
                      size="sm"
                      className="flex-1 h-8 rounded-lg text-[10px] font-black uppercase gap-1 bg-white"
                      onClick={(e) => {
                        e.stopPropagation()
                        moveParcel(hIdx, pIdx, -1)
                      }}
                      disabled={pIdx === 0}
                      title="Move page earlier"
                    >
                      <ArrowLeft className="h-3.5 w-3.5" /> Move
                    </Button>
                    <Button
                      variant="outline"
                      size="sm"
                      className="flex-1 h-8 rounded-lg text-[10px] font-black uppercase gap-1 bg-white"
                      onClick={(e) => {
                        e.stopPropagation()
                        moveParcel(hIdx, pIdx, 1)
                      }}
                      disabled={pIdx === holding.items.length - 1}
                      title="Move page later"
                    >
                      Move <ArrowRight className="h-3.5 w-3.5" />
                    </Button>
                  </div>
                </div>
              )
            })}
          </div>
        </section>
      ))}

      {/* Bottom Save Reminder when changes exist */}
      {hasChanges && (
        <div className="sticky bottom-6 z-50 flex justify-center">
          <div className="bg-slate-950 text-white px-5 py-3 rounded-2xl shadow-2xl border border-white/15 flex items-center gap-4">
            <span className="text-xs font-black uppercase tracking-wider flex items-center gap-2">
              <CheckCircle2 className="h-4 w-4 text-emerald-400" /> Page order updated
            </span>
            <Button
              size="sm"
              className="h-9 px-5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-black uppercase text-[10px] gap-1.5"
              onClick={() => onSave(localHoldings, isCustomOrder)}
              disabled={isSaving}
            >
              {isSaving ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Save className="h-3.5 w-3.5" />}
              Save Order
            </Button>
          </div>
        </div>
      )}
    </div>
  )
}
