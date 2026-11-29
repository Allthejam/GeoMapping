"use client"

import React, { useState, useEffect, useMemo } from "react"
import { 
  Link as LinkIcon, 
  Layers, 
  CheckCircle2, 
  Loader2, 
  ShieldCheck, 
  Calculator, 
  Tag, 
  ArrowRight,
  TrendingUp,
  AlertTriangle,
  Plus,
  X,
  Info,
  HelpCircle,
  Building2,
  MapPin
} from "lucide-react"
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from "@/components/ui/dialog"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Badge } from "@/components/ui/badge"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  SelectGroup,
  SelectLabel,
} from "@/components/ui/select"
import { formatArea } from "@/lib/measure-utils"
import { toast } from "@/hooks/use-toast"
import { doc, updateDoc, setDoc, serverTimestamp } from "firebase/firestore"
import { cn } from "@/lib/utils"

export interface LinkAreasDialogProps {
  selectedItems: any[]
  availableItems?: any[]
  open: boolean
  onOpenChange: (open: boolean) => void
  db: any
  user: any
  unit?: 'sqm' | 'sqft' | 'acres' | 'hectares' | 'sqmi'
  existingFieldGroups?: string[]
  onSuccess?: () => void
}

export function LinkAreasDialog({
  selectedItems,
  availableItems = [],
  open,
  onOpenChange,
  db,
  user,
  unit = "acres",
  existingFieldGroups = [],
  onSuccess,
}: LinkAreasDialogProps) {
  const [fieldName, setFieldName] = useState("")
  const [activeItems, setActiveItems] = useState<any[]>([])
  const [itemConfigs, setItemConfigs] = useState<Record<string, { title: string; role: "perimeter" | "working" | "obstacle" }>>({})
  const [isLinking, setIsLinking] = useState(false)
  const [selectedToAdd, setSelectedToAdd] = useState<string>("")

  // Initialize or re-sync activeItems and configs when dialog opens
  useEffect(() => {
    if (open) {
      // Use selectedItems if provided, otherwise empty
      const initial = [...selectedItems]
      setActiveItems(initial)

      // Look for a common existing field group if any
      const existing = initial.find((i) => i.fieldGroup)?.fieldGroup || ""
      const defaultName = existing || (initial[0] ? `Field ${initial[0].title?.replace(/[^0-9]/g, "") || "15"}` : "Field 15")
      setFieldName(defaultName)

      const initialConfigs: Record<string, { title: string; role: "perimeter" | "working" | "obstacle" }> = {}
      initial.forEach((item, idx) => {
        // First item defaults to perimeter if not set, subsequent to working
        const role = (item.role || (idx === 0 ? "perimeter" : "working")) as "perimeter" | "working" | "obstacle"
        initialConfigs[item.id] = {
          title: item.title || `Parcel #${idx + 1}`,
          role,
        }
      })
      setItemConfigs(initialConfigs)
      setSelectedToAdd("")
    } else {
      // Ensure body pointer events are completely freed when closed
      document.body.style.pointerEvents = ""
    }
  }, [open, selectedItems])

  // Filter available items that aren't already added to the active list
  const unlinkedCandidates = useMemo(() => {
    const activeIds = new Set(activeItems.map((item) => item.id))
    // We only want area measurements (polygons), not distance lines
    return availableItems.filter((item) => !activeIds.has(item.id) && item.type === "area")
  }, [availableItems, activeItems])

  // Group candidate parcels by siteName for neat dropdown grouping
  const groupedCandidates = useMemo(() => {
    const groups: Record<string, any[]> = {}
    unlinkedCandidates.forEach((cand) => {
      const site = cand.siteName || "General Holding"
      if (!groups[site]) groups[site] = []
      groups[site].push(cand)
    })
    return groups
  }, [unlinkedCandidates])

  // Handler to add a parcel from the dropdown into the active linking list
  const handleAddParcel = (parcelId: string) => {
    if (!parcelId) return
    const parcel = availableItems.find((p) => p.id === parcelId)
    if (!parcel) return

    // If an outer perimeter already exists in activeItems, default this new part to "working"
    const hasPerimeter = activeItems.some((item) => {
      const cfg = itemConfigs[item.id]
      return (cfg ? cfg.role : item.role) === "perimeter"
    })

    const defaultRole = (parcel.role || (hasPerimeter ? "working" : "perimeter")) as "perimeter" | "working" | "obstacle"

    setActiveItems((prev) => [...prev, parcel])
    setItemConfigs((prev) => ({
      ...prev,
      [parcel.id]: {
        title: parcel.title || `Parcel #${activeItems.length + 1}`,
        role: defaultRole,
      },
    }))

    setSelectedToAdd("")
    toast({
      title: "Parcel Added to Link List",
      description: `Added "${parcel.title || "Parcel"}" (${formatArea(parcel.value, unit)}) to ${fieldName || "field"}.`,
    })
  }

  // Handler to remove a parcel from the active linking list
  const handleRemoveParcel = (parcelId: string) => {
    setActiveItems((prev) => prev.filter((item) => item.id !== parcelId))
  }

  // Compute live combined metrics of the linked field
  const fieldSummary = useMemo(() => {
    let gross = 0
    let working = 0
    let obstacle = 0

    activeItems.forEach((item) => {
      const cfg = itemConfigs[item.id]
      const role = cfg ? cfg.role : item.role || "working"
      const val = Number(item.value) || 0

      if (role === "perimeter") gross += val
      else if (role === "working") working += val
      else if (role === "obstacle") obstacle += val
    })

    const net = working > 0 ? Math.max(0, working - obstacle) : Math.max(0, gross - obstacle)
    const baseline = gross > 0 ? gross : working
    const efficiency = baseline > 0 ? (net / baseline) * 100 : 0

    return { gross, working, obstacle, net, efficiency }
  }, [activeItems, itemConfigs])

  const handleRoleChange = (id: string, newRole: "perimeter" | "working" | "obstacle") => {
    setItemConfigs((prev) => ({
      ...prev,
      [id]: {
        ...prev[id],
        role: newRole,
      },
    }))
  }

  const handleTitleChange = (id: string, newTitle: string) => {
    setItemConfigs((prev) => ({
      ...prev,
      [id]: {
        ...prev[id],
        title: newTitle,
      },
    }))
  }

  const handleLinkAll = async () => {
    const finalGroupName = fieldName.trim()
    if (!finalGroupName) {
      toast({ 
        variant: "destructive", 
        title: "Field Name Required", 
        description: "Please enter a field name (e.g. Field 15)." 
      })
      return
    }

    if (activeItems.length === 0) {
      toast({
        variant: "destructive",
        title: "No Areas Selected",
        description: "Please select or add at least one parcel to link.",
      })
      return
    }

    setIsLinking(true)

    try {
      const updates = activeItems.map((item) => {
        const cfg = itemConfigs[item.id] || { title: item.title, role: item.role || "working" }
        const boundaryColor = cfg.role === "perimeter" ? "#000000" : cfg.role === "obstacle" ? "#dc2626" : "#16a34a"
        
        return {
          id: item.id,
          payload: {
            fieldGroup: finalGroupName,
            title: cfg.title.trim() || item.title,
            role: cfg.role,
            boundaryColor,
            updatedAt: new Date().toISOString(),
          },
        }
      })

      const reportId = `field_${finalGroupName.toLowerCase().replace(/[^a-z0-9]/g, '_')}`
      const primaryHolding = activeItems[0]?.siteName || "General Holding"
      
      const holdingItems = activeItems.map((item) => {
        const cfg = itemConfigs[item.id] || { title: item.title, role: item.role || "working" }
        const boundaryColor = cfg.role === "perimeter" ? "#000000" : cfg.role === "obstacle" ? "#dc2626" : "#16a34a"
        return {
          id: item.id || "",
          title: cfg.title.trim() || item.title || "",
          siteName: item.siteName || primaryHolding,
          fieldGroup: finalGroupName,
          role: cfg.role,
          classification: item.classification || "Arable",
          value: Number(item.value) || 0,
          type: item.type || "area",
          boundaryColor,
          coords: item.coords || [],
          description: item.description || "",
          imageUrl: item.imageUrl || "",
          fieldPhotoUrl: item.fieldPhotoUrl || "",
          aiInsight: item.aiInsight || ""
        }
      })

      const reportData = {
        id: reportId,
        reportTitle: `${finalGroupName} Cadastral Field Audit`,
        siteName: primaryHolding,
        fieldGroup: finalGroupName,
        currentUsage: "Unified Agricultural Field Complex",
        managementIntent: "Precision Boundary & Workable Zone Management",
        professionalOverview: `Comprehensive multi-component field audit for ${finalGroupName}. Includes outer perimeter cadastre, net workable acreage, and excluded obstacle buffers.`,
        timestamp: new Date().toISOString(),
        auditData: {
          gross: fieldSummary.gross,
          working: fieldSummary.working,
          obstacle: fieldSummary.obstacle,
          net: fieldSummary.net,
          efficiency: fieldSummary.efficiency,
          siteCount: 1,
          totalComponents: activeItems.length,
        },
        projectNames: [primaryHolding],
        holdings: [{
          name: primaryHolding,
          gross: fieldSummary.gross,
          working: fieldSummary.working,
          obstacle: fieldSummary.obstacle,
          net: fieldSummary.net,
          efficiency: fieldSummary.efficiency,
          items: holdingItems
        }]
      }

      if (user?.uid === "demo-user-id") {
        const local = JSON.parse(localStorage.getItem("geo_demo_measurements") || "[]")
        const updated = local.map((m: any) => {
          const u = updates.find((up) => up.id === m.id)
          return u ? { ...m, ...u.payload } : m
        })
        localStorage.setItem("geo_demo_measurements", JSON.stringify(updated))

        // Save into demo reports vault
        const localReports = JSON.parse(localStorage.getItem("geo_demo_reports") || "[]")
        const existingIdx = localReports.findIndex((r: any) => r.id === reportId || r.fieldGroup === finalGroupName)
        if (existingIdx >= 0) {
          localReports[existingIdx] = { ...localReports[existingIdx], ...reportData }
        } else {
          localReports.unshift(reportData)
        }
        localStorage.setItem("geo_demo_reports", JSON.stringify(localReports))
      } else if (db && user) {
        await Promise.all(
          updates.map((u) => updateDoc(doc(db, "users", user.uid, "measurements", u.id), u.payload))
        )

        // Archive into Firestore siteReports collection
        await setDoc(doc(db, "users", user.uid, "siteReports", reportId), {
          ...reportData,
          timestamp: serverTimestamp(),
        }, { merge: true })
      }

      toast({
        title: "Areas Linked & Archived to Vault!",
        description: `Connected ${activeItems.length} parcels under "${finalGroupName}". Report created in Reports Vault.`,
      })
      onSuccess?.()
      onOpenChange(false)
    } catch (e: any) {
      toast({ 
        variant: "destructive", 
        title: "Linking Failed", 
        description: e?.message || "Could not link areas." 
      })
    } finally {
      setIsLinking(false)
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-3xl max-h-[92vh] overflow-y-auto p-0 rounded-3xl border shadow-2xl bg-background">
        
        {/* Header */}
        <div className="bg-gradient-to-r from-primary/15 via-primary/5 to-transparent p-6 sm:p-8 border-b">
          <div className="flex items-center gap-2 mb-2">
            <Badge className="bg-primary text-white font-black text-[9px] uppercase tracking-widest px-3">
              Field Unification Engine
            </Badge>
            <span className="text-[10px] font-bold text-muted-foreground opacity-75">
              {activeItems.length} {activeItems.length === 1 ? 'Area' : 'Areas'} in Link Group
            </span>
          </div>
          <DialogTitle className="text-2xl sm:text-3xl font-black font-headline uppercase tracking-tight flex items-center gap-2.5">
            <LinkIcon className="h-6 w-6 text-primary" /> Link Areas Together
          </DialogTitle>
          <DialogDescription className="text-xs sm:text-sm text-muted-foreground mt-1 max-w-xl">
            Bind an outer perimeter boundary with its workable or excluded parts into a single coherent field entity (e.g. <strong>Field 15</strong>).
          </DialogDescription>
        </div>

        {/* Content Body */}
        <div className="p-6 sm:p-8 space-y-6">
          
          {/* 1. Parent Field Name */}
          <div className="bg-muted/30 border border-border/70 rounded-2xl p-5 space-y-3">
            <div className="flex items-center justify-between">
              <Label className="text-xs font-black uppercase tracking-wider text-foreground flex items-center gap-1.5">
                <Tag className="h-4 w-4 text-primary" /> Target Field Name / Group
              </Label>
              <span className="text-[10px] font-bold text-muted-foreground">e.g. Field 15, Meadow Complex</span>
            </div>
            
            <Input 
              value={fieldName}
              onChange={(e) => setFieldName(e.target.value)}
              placeholder="Enter field name (e.g. Field 15)"
              className="h-12 rounded-xl font-black text-base bg-background shadow-sm border-primary/30"
            />

            {/* Existing Field Groups Quick Suggestions */}
            {existingFieldGroups.length > 0 && (
              <div className="flex flex-wrap items-center gap-1.5 pt-1">
                <span className="text-[9px] font-black uppercase text-muted-foreground mr-1">Existing Fields:</span>
                {existingFieldGroups.slice(0, 6).map((group) => (
                  <Button
                    key={group}
                    type="button"
                    size="sm"
                    variant={fieldName === group ? "default" : "outline"}
                    className="h-7 rounded-lg text-xs font-bold px-2.5"
                    onClick={() => setFieldName(group)}
                  >
                    {group}
                  </Button>
                ))}
              </div>
            )}
          </div>

          {/* 2. Combined Field Analytics Preview Card */}
          <div className="bg-slate-950 text-white rounded-2xl p-5 border shadow-inner space-y-4">
            <div className="flex items-center justify-between border-b border-white/10 pb-3">
              <div>
                <p className="text-[9px] font-black uppercase tracking-widest text-primary">Unification Preview</p>
                <h4 className="text-lg font-black font-headline uppercase text-white">{fieldName || "Field Group"}</h4>
              </div>
              <div className="text-right">
                <p className="text-[8px] font-black uppercase text-white/50">Field Efficiency</p>
                <p className="text-xl font-black text-primary">{fieldSummary.efficiency.toFixed(1)}%</p>
              </div>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
              <div className="bg-white/5 p-3 rounded-xl border border-white/10">
                <p className="text-[8px] font-black uppercase text-white/50 mb-0.5">Gross Outer</p>
                <p className="text-sm font-black text-white">{fieldSummary.gross > 0 ? formatArea(fieldSummary.gross, unit) : "—"}</p>
              </div>
              <div className="bg-white/5 p-3 rounded-xl border border-white/10">
                <p className="text-[8px] font-black uppercase text-green-400 mb-0.5">Workable Parts</p>
                <p className="text-sm font-black text-green-400">{formatArea(fieldSummary.working, unit)}</p>
              </div>
              <div className="bg-white/5 p-3 rounded-xl border border-white/10">
                <p className="text-[8px] font-black uppercase text-red-400 mb-0.5">Exclusions</p>
                <p className="text-sm font-black text-red-400">-{formatArea(fieldSummary.obstacle, unit)}</p>
              </div>
              <div className="bg-primary/20 p-3 rounded-xl border border-primary/30">
                <p className="text-[8px] font-black uppercase text-primary mb-0.5">Net Productive</p>
                <p className="text-sm font-black text-white">{formatArea(fieldSummary.net, unit)}</p>
              </div>
            </div>
          </div>

          {/* 3. PARCEL PICKER DROPDOWN (Directly addresses user's need to select the 2nd part) */}
          <div className="bg-primary/5 border border-primary/25 rounded-2xl p-5 space-y-3">
            <div className="flex items-center justify-between">
              <Label className="text-xs font-black uppercase tracking-wider text-primary flex items-center gap-1.5">
                <Plus className="h-4 w-4 text-primary" /> Add / Select Area to Link
              </Label>
              <span className="text-[10px] font-bold text-muted-foreground">
                {unlinkedCandidates.length} other parcels available
              </span>
            </div>

            <p className="text-xs text-muted-foreground">
              Select any additional area from your estate to link together into <strong>{fieldName || "this field"}</strong>.
            </p>

            {unlinkedCandidates.length > 0 ? (
              <div className="flex items-center gap-2.5">
                <div className="flex-1">
                  <Select 
                    value={selectedToAdd} 
                    onValueChange={(val) => {
                      if (val) handleAddParcel(val)
                    }}
                  >
                    <SelectTrigger className="h-12 rounded-xl font-bold bg-background border-primary/30 text-xs sm:text-sm">
                      <SelectValue placeholder="▼ Choose parcel to link (e.g. workable area, buffer, etc.)..." />
                    </SelectTrigger>
                    <SelectContent className="max-h-72 rounded-xl">
                      {Object.entries(groupedCandidates).map(([site, items]) => (
                        <SelectGroup key={site}>
                          <SelectLabel className="font-black text-[10px] uppercase tracking-wider text-muted-foreground bg-muted/50 px-3 py-1.5 rounded-md my-1">
                            {site}
                          </SelectLabel>
                          {items.map((cand) => (
                            <SelectItem 
                              key={cand.id} 
                              value={cand.id}
                              className="font-bold text-xs py-2.5"
                            >
                              <div className="flex items-center justify-between gap-3 w-full">
                                <span>{cand.title || "Untitled Area"}</span>
                                <span className="text-[10px] text-muted-foreground font-mono">
                                  {formatArea(cand.value, unit)} • {cand.role || 'working'}
                                </span>
                              </div>
                            </SelectItem>
                          ))}
                        </SelectGroup>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
              </div>
            ) : (
              <div className="p-3 bg-background/60 rounded-xl border border-dashed text-center">
                <p className="text-xs text-muted-foreground font-medium">
                  All available parcels in your estate are currently included in this link list.
                </p>
              </div>
            )}
          </div>

          {/* 4. Areas Configuration Table */}
          <div className="space-y-3">
            <div className="flex items-center justify-between">
              <Label className="text-xs font-black uppercase tracking-wider flex items-center gap-1.5">
                <Layers className="h-4 w-4 text-primary" /> Connected Parts & Role Assignment ({activeItems.length})
              </Label>
              <span className="text-[10px] text-muted-foreground">Adjust parcel names and roles</span>
            </div>

            {activeItems.length === 0 ? (
              <div className="border border-dashed rounded-2xl p-8 text-center bg-muted/10 space-y-2">
                <p className="text-sm font-bold text-muted-foreground">No areas currently selected to link.</p>
                <p className="text-xs text-muted-foreground">Use the dropdown above to choose the first and second parcels to link.</p>
              </div>
            ) : (
              <div className="border border-border/80 rounded-2xl overflow-hidden divide-y divide-border/60 bg-muted/20">
                {activeItems.map((item, idx) => {
                  const cfg = itemConfigs[item.id] || { title: item.title, role: item.role || "working" }
                  return (
                    <div key={item.id} className="p-4 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 hover:bg-background/80 transition-colors">
                      
                      {/* Title Input & Metadata */}
                      <div className="flex-1 min-w-0 space-y-1 w-full sm:w-auto">
                        <div className="flex items-center gap-2">
                          <span className="h-5 w-5 rounded-md bg-muted flex items-center justify-center font-mono text-[10px] font-black text-muted-foreground shrink-0">
                            {idx + 1}
                          </span>
                          <Input
                            value={cfg.title}
                            onChange={(e) => handleTitleChange(item.id, e.target.value)}
                            className="h-9 font-bold text-sm bg-background flex-1"
                            placeholder="Parcel Name"
                          />
                        </div>
                        <div className="flex items-center gap-2 pl-7 text-[10px] text-muted-foreground font-medium">
                          <span>Extent: <strong>{formatArea(item.value, unit)}</strong></span>
                          <span>•</span>
                          <span>Holding: <strong>{item.siteName || "General"}</strong></span>
                        </div>
                      </div>

                      {/* Role Selector & Remove Action */}
                      <div className="flex items-center gap-2 w-full sm:w-auto shrink-0 justify-between sm:justify-end">
                        <div className="w-full sm:w-48">
                          <Select 
                            value={cfg.role} 
                            onValueChange={(val: any) => handleRoleChange(item.id, val)}
                          >
                            <SelectTrigger className={cn(
                              "h-10 rounded-xl font-black text-xs uppercase",
                              cfg.role === 'perimeter' ? "border-black text-black bg-black/5" :
                              cfg.role === 'working' ? "border-green-600 text-green-700 bg-green-50/50" :
                              "border-red-600 text-red-600 bg-red-50/50"
                            )}>
                              <SelectValue />
                            </SelectTrigger>
                            <SelectContent className="rounded-xl">
                              <SelectItem value="perimeter" className="font-bold text-xs uppercase">
                                ⬛ Outer Perimeter
                              </SelectItem>
                              <SelectItem value="working" className="font-bold text-xs uppercase text-green-700">
                                🟩 Workable Part
                              </SelectItem>
                              <SelectItem value="obstacle" className="font-bold text-xs uppercase text-red-600">
                                🟥 Obstacle / Buffer
                              </SelectItem>
                            </SelectContent>
                          </Select>
                        </div>

                        {/* Remove button */}
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon"
                          className="h-10 w-10 text-muted-foreground hover:text-destructive rounded-xl shrink-0"
                          onClick={() => handleRemoveParcel(item.id)}
                          title="Remove from this link group"
                        >
                          <X className="h-4 w-4" />
                        </Button>
                      </div>

                    </div>
                  )
                })}
              </div>
            )}

            {/* Quick Helper Tips */}
            <div className="flex items-start gap-2 p-3 bg-muted/40 rounded-xl text-[11px] text-muted-foreground">
              <Info className="h-4 w-4 text-primary shrink-0 mt-0.5" />
              <span>
                <strong>Tip:</strong> Set one parcel as <strong>Outer Perimeter</strong> (fence line / boundary) and the other parcel as <strong>Workable Part</strong> (cultivated / usable). In the 3D flipbook & audit, the workable part will render inside the perimeter with precise efficiency calculations!
              </span>
            </div>
          </div>

        </div>

        {/* Footer */}
        <div className="p-6 sm:p-8 border-t bg-muted/20 flex flex-col sm:flex-row items-center justify-between gap-3">
          <p className="text-xs text-muted-foreground font-medium">
            This will bind all {activeItems.length} parcels into <strong>{fieldName || "Field 15"}</strong>.
          </p>
          <div className="flex items-center gap-2.5 w-full sm:w-auto">
            <Button variant="ghost" className="rounded-xl font-bold h-11 px-5" onClick={() => onOpenChange(false)} disabled={isLinking}>
              Cancel
            </Button>
            <Button
              className="rounded-xl font-black uppercase text-[10px] tracking-wider h-11 px-7 bg-primary text-white shadow-xl shadow-primary/20 gap-2"
              onClick={handleLinkAll}
              disabled={isLinking || activeItems.length === 0}
            >
              {isLinking ? <Loader2 className="h-4 w-4 animate-spin" /> : <LinkIcon className="h-4 w-4" />}
              Link {activeItems.length} {activeItems.length === 1 ? 'Area' : 'Areas'} Together
            </Button>
          </div>
        </div>

      </DialogContent>
    </Dialog>
  )
}
