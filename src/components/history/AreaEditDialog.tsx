"use client"

import React, { useState, useEffect } from "react"
import { 
  Pencil, 
  Link as LinkIcon, 
  Landmark, 
  Layers, 
  Tag, 
  FileText, 
  Palette, 
  CheckCircle2, 
  Loader2, 
  ShieldCheck,
  Plus
} from "lucide-react"
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from "@/components/ui/dialog"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Textarea } from "@/components/ui/textarea"
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"
import { Badge } from "@/components/ui/badge"
import { toast } from "@/hooks/use-toast"
import { doc, updateDoc } from "firebase/firestore"
import { cn } from "@/lib/utils"

const CLASSIFICATIONS = [
  "Arable Land",
  "Pasture",
  "Silage",
  "Wheat",
  "Barley",
  "Woodland",
  "Building Footprint",
  "Water Body",
  "Access Road",
  "Development Site",
  "Commercial Unit",
  "Car Parking",
  "Other"
]

const COLOR_PALETTE = [
  { name: 'Black', hex: '#000000' },
  { name: 'Green', hex: '#16a34a' },
  { name: 'Red', hex: '#dc2626' },
  { name: 'Blue', hex: '#2D5BFF' },
  { name: 'Yellow', hex: '#eab308' },
  { name: 'Purple', hex: '#8b5cf6' },
  { name: 'Grey', hex: '#64748b' },
  { name: 'White', hex: '#ffffff' }
]

export interface AreaEditDialogProps {
  item: any | null
  open: boolean
  onOpenChange: (open: boolean) => void
  db: any
  user: any
  existingFieldGroups?: string[]
  existingSites?: string[]
  onSuccess?: (updatedItem: any) => void
}

export function AreaEditDialog({
  item,
  open,
  onOpenChange,
  db,
  user,
  existingFieldGroups = [],
  existingSites = [],
  onSuccess
}: AreaEditDialogProps) {
  const [title, setTitle] = useState("")
  const [siteName, setSiteName] = useState("")
  const [fieldGroup, setFieldGroup] = useState("")
  const [role, setRole] = useState<"perimeter" | "working" | "obstacle">("working")
  const [classification, setClassification] = useState("Arable Land")
  const [color, setColor] = useState("#16a34a")
  const [description, setDescription] = useState("")
  const [isSaving, setIsSaving] = useState(false)
  const [isCustomGroup, setIsCustomGroup] = useState(false)

  useEffect(() => {
    if (item && open) {
      setTitle(item.title || "")
      setSiteName(item.siteName || "General")
      setFieldGroup(item.fieldGroup || "")
      setRole(item.role || "working")
      setClassification(item.classification || "Arable Land")
      setColor(item.boundaryColor || (item.role === 'perimeter' ? '#000000' : item.role === 'obstacle' ? '#dc2626' : '#16a34a'))
      setDescription(item.description || "")
      setIsCustomGroup(Boolean(item.fieldGroup && !existingFieldGroups.includes(item.fieldGroup)))
    } else if (!open) {
      document.body.style.pointerEvents = ""
    }
  }, [item, open, existingFieldGroups])

  const handleRoleChange = (newRole: "perimeter" | "working" | "obstacle") => {
    setRole(newRole)
    if (newRole === 'perimeter') setColor('#000000')
    else if (newRole === 'working') setColor('#16a34a')
    else if (newRole === 'obstacle') setColor('#dc2626')
  }

  const handleSave = async () => {
    if (!item) return
    setIsSaving(true)

    const updates = {
      title: title.trim() || "Untitled Area",
      siteName: siteName.trim() || "General",
      fieldGroup: fieldGroup.trim(),
      role,
      classification,
      boundaryColor: color,
      description: description.trim(),
      updatedAt: new Date().toISOString()
    }

    try {
      if (user?.uid === 'demo-user-id') {
        const local = JSON.parse(localStorage.getItem('geo_demo_measurements') || '[]')
        const updated = local.map((m: any) => m.id === item.id ? { ...m, ...updates } : m)
        localStorage.setItem('geo_demo_measurements', JSON.stringify(updated))
        toast({ title: "Area Updated", description: "Changes saved to local memory." })
        onSuccess?.({ ...item, ...updates })
        onOpenChange(false)
        return
      }

      if (db && user) {
        await updateDoc(doc(db, "users", user.uid, "measurements", item.id), updates)
        toast({ title: "Area Updated", description: `"${updates.title}" updated successfully.` })
        onSuccess?.({ ...item, ...updates })
        onOpenChange(false)
      }
    } catch (e: any) {
      toast({ variant: "destructive", title: "Update Failed", description: e?.message || "Could not save changes." })
    } finally {
      setIsSaving(false)
    }
  }

  if (!item) return null

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-xl max-h-[90vh] overflow-y-auto p-0 rounded-3xl border shadow-2xl bg-background">
        
        {/* Header */}
        <div className="bg-gradient-to-r from-primary/10 via-primary/5 to-transparent p-6 sm:p-7 border-b">
          <div className="flex items-center gap-2 mb-1.5">
            <Badge className="bg-primary text-white font-black text-[9px] uppercase tracking-widest px-2.5">
              Area Properties
            </Badge>
            <span className="text-[10px] font-bold text-muted-foreground opacity-60">
              Ref: {item.id?.slice(0, 8)}
            </span>
          </div>
          <DialogTitle className="text-2xl font-black font-headline uppercase tracking-tight flex items-center gap-2">
            <Pencil className="h-5 w-5 text-primary" /> Edit Area Details
          </DialogTitle>
          <DialogDescription className="text-xs text-muted-foreground">
            Update name, link to parent field (e.g. Field 15), adjust role, and configure classifications.
          </DialogDescription>
        </div>

        {/* Form Body */}
        <div className="p-6 sm:p-7 space-y-6">
          
          {/* 1. Title */}
          <div className="space-y-2">
            <Label className="text-xs font-black uppercase tracking-wider flex items-center gap-1.5">
              <FileText className="h-3.5 w-3.5 text-primary" /> Area Name / Title
            </Label>
            <Input 
              value={title} 
              onChange={(e) => setTitle(e.target.value)}
              placeholder="e.g. Field 15 Perimeter, North Pasture Workable"
              className="h-11 rounded-xl font-bold bg-muted/30 focus-visible:bg-background"
            />
          </div>

          {/* 2. Linked Field Group (The core request) */}
          <div className="bg-primary/5 border border-primary/20 rounded-2xl p-4 sm:p-5 space-y-3">
            <div className="flex items-center justify-between">
              <Label className="text-xs font-black uppercase tracking-wider text-primary flex items-center gap-1.5">
                <LinkIcon className="h-4 w-4 text-primary" /> Linked Field Group
              </Label>
              {fieldGroup && (
                <Badge variant="outline" className="border-primary/40 text-primary font-bold text-[9px] uppercase">
                  Linked to {fieldGroup}
                </Badge>
              )}
            </div>
            
            <p className="text-[11px] text-muted-foreground leading-relaxed">
              Link this area with other parcels (such as <strong>Field 15 Outer Perimeter</strong> and its <strong>Workable Parts</strong>) so they calculate and report as one connected field.
            </p>

            {/* Quick Picker from existing field groups */}
            {existingFieldGroups.length > 0 && !isCustomGroup && (
              <div className="space-y-1.5">
                <p className="text-[9px] font-black uppercase text-muted-foreground tracking-wider">Select Existing Field</p>
                <div className="flex flex-wrap gap-1.5">
                  {existingFieldGroups.map((group) => (
                    <Button
                      key={group}
                      type="button"
                      size="sm"
                      variant={fieldGroup === group ? "default" : "outline"}
                      className={cn(
                        "h-8 rounded-lg text-xs font-bold gap-1",
                        fieldGroup === group ? "bg-primary text-white" : "border-primary/20 hover:border-primary/50"
                      )}
                      onClick={() => setFieldGroup(group)}
                    >
                      <LinkIcon className="h-3 w-3" /> {group}
                    </Button>
                  ))}
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    className="h-8 rounded-lg text-xs font-bold gap-1 text-primary"
                    onClick={() => { setIsCustomGroup(true); setFieldGroup(""); }}
                  >
                    <Plus className="h-3 w-3" /> Create New Field Group
                  </Button>
                </div>
              </div>
            )}

            {/* Direct Input */}
            {(isCustomGroup || existingFieldGroups.length === 0) && (
              <div className="space-y-1.5">
                <Input
                  value={fieldGroup}
                  onChange={(e) => setFieldGroup(e.target.value)}
                  placeholder="e.g. Field 15, Meadow Complex, River Pasture"
                  className="h-10 rounded-xl font-bold bg-background border-primary/30"
                  autoFocus={isCustomGroup}
                />
                {existingFieldGroups.length > 0 && (
                  <Button
                    type="button"
                    variant="link"
                    size="sm"
                    className="p-0 h-auto text-[10px] text-primary"
                    onClick={() => setIsCustomGroup(false)}
                  >
                    ← Choose from existing fields
                  </Button>
                )}
              </div>
            )}
          </div>

          {/* 3. Role: Outer Perimeter vs. Workable Part vs. Obstacle */}
          <div className="space-y-3">
            <Label className="text-xs font-black uppercase tracking-wider flex items-center gap-1.5">
              <Layers className="h-3.5 w-3.5 text-primary" /> Cadastral Area Role
            </Label>
            
            <RadioGroup value={role} onValueChange={(val: any) => handleRoleChange(val)} className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
              
              {/* Perimeter */}
              <div 
                className={cn(
                  "flex items-center gap-2.5 p-3 rounded-xl border-2 cursor-pointer transition-all",
                  role === 'perimeter' ? "border-black bg-black/5 ring-2 ring-black/10" : "border-border/60 hover:bg-muted/30"
                )}
                onClick={() => handleRoleChange('perimeter')}
              >
                <RadioGroupItem value="perimeter" id="edit-role-perimeter" />
                <div className="space-y-0.5">
                  <span className="font-black text-xs uppercase block text-foreground">Outer Perimeter</span>
                  <span className="text-[9px] text-muted-foreground block">Gross boundary</span>
                </div>
              </div>

              {/* Working */}
              <div 
                className={cn(
                  "flex items-center gap-2.5 p-3 rounded-xl border-2 cursor-pointer transition-all",
                  role === 'working' ? "border-green-600 bg-green-50/50 ring-2 ring-green-600/10" : "border-border/60 hover:bg-muted/30"
                )}
                onClick={() => handleRoleChange('working')}
              >
                <RadioGroupItem value="working" id="edit-role-working" />
                <div className="space-y-0.5">
                  <span className="font-black text-xs uppercase block text-green-700">Workable Part</span>
                  <span className="text-[9px] text-muted-foreground block">Active productive</span>
                </div>
              </div>

              {/* Obstacle */}
              <div 
                className={cn(
                  "flex items-center gap-2.5 p-3 rounded-xl border-2 cursor-pointer transition-all",
                  role === 'obstacle' ? "border-red-600 bg-red-50/50 ring-2 ring-red-600/10" : "border-border/60 hover:bg-muted/30"
                )}
                onClick={() => handleRoleChange('obstacle')}
              >
                <RadioGroupItem value="obstacle" id="edit-role-obstacle" />
                <div className="space-y-0.5">
                  <span className="font-black text-xs uppercase block text-red-600">Obstacle / Buffer</span>
                  <span className="text-[9px] text-muted-foreground block">Excluded acreage</span>
                </div>
              </div>

            </RadioGroup>
          </div>

          {/* 4. Site Holding & Classification */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            
            <div className="space-y-2">
              <Label className="text-xs font-black uppercase tracking-wider flex items-center gap-1.5">
                <Landmark className="h-3.5 w-3.5 text-primary" /> Site Holding
              </Label>
              <Input
                value={siteName}
                onChange={(e) => setSiteName(e.target.value)}
                placeholder="e.g. North Farm, East Holding"
                className="h-11 rounded-xl font-bold bg-muted/30"
              />
            </div>

            <div className="space-y-2">
              <Label className="text-xs font-black uppercase tracking-wider flex items-center gap-1.5">
                <Tag className="h-3.5 w-3.5 text-primary" /> Land Classification
              </Label>
              <Select value={classification} onValueChange={setClassification}>
                <SelectTrigger className="h-11 rounded-xl font-bold bg-muted/30">
                  <SelectValue placeholder="Select Classification" />
                </SelectTrigger>
                <SelectContent className="rounded-xl">
                  {CLASSIFICATIONS.map((c) => (
                    <SelectItem key={c} value={c} className="font-bold">
                      {c}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

          </div>

          {/* 5. Color Palette */}
          <div className="space-y-2">
            <Label className="text-xs font-black uppercase tracking-wider flex items-center gap-1.5">
              <Palette className="h-3.5 w-3.5 text-primary" /> Boundary Stroke Color
            </Label>
            <div className="flex items-center gap-2">
              {COLOR_PALETTE.map((c) => (
                <button
                  key={c.hex}
                  type="button"
                  className={cn(
                    "h-8 w-8 rounded-full border-2 transition-all flex items-center justify-center",
                    color.toLowerCase() === c.hex.toLowerCase() ? "scale-110 ring-2 ring-primary border-white" : "border-black/20 hover:scale-105"
                  )}
                  style={{ backgroundColor: c.hex }}
                  onClick={() => setColor(c.hex)}
                  title={c.name}
                >
                  {color.toLowerCase() === c.hex.toLowerCase() && (
                    <CheckCircle2 className={cn("h-4 w-4", c.hex === '#ffffff' || c.hex === '#eab308' ? "text-black" : "text-white")} />
                  )}
                </button>
              ))}
            </div>
          </div>

          {/* 6. Description / Notes */}
          <div className="space-y-2">
            <Label className="text-xs font-black uppercase tracking-wider flex items-center gap-1.5">
              <FileText className="h-3.5 w-3.5 text-primary" /> Surveyor Observations & Field Notes
            </Label>
            <Textarea 
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="e.g. North paddock active silage forage, verified hedge boundary line."
              className="rounded-xl font-medium min-h-[75px] bg-muted/30"
            />
          </div>

        </div>

        {/* Footer */}
        <div className="p-6 border-t bg-muted/20 flex items-center justify-between gap-3">
          <Button variant="ghost" className="rounded-xl font-bold h-11 px-5" onClick={() => onOpenChange(false)} disabled={isSaving}>
            Cancel
          </Button>
          <Button 
            className="rounded-xl font-black uppercase text-[10px] tracking-wider h-11 px-7 bg-primary text-white shadow-xl shadow-primary/20"
            onClick={handleSave}
            disabled={isSaving}
          >
            {isSaving ? <Loader2 className="h-4 w-4 animate-spin mr-2" /> : <CheckCircle2 className="h-4 w-4 mr-2" />}
            Save Area Details
          </Button>
        </div>

      </DialogContent>
    </Dialog>
  )
}
