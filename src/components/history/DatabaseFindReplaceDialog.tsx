"use client"

import React, { useState, useEffect } from "react"
import {
  Search,
  Replace,
  Loader2,
  CheckCircle2,
  Database,
  AlertTriangle,
  ArrowRight,
  FileText,
  Layers,
  BookOpen,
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
import { collection, getDocs, doc, updateDoc } from "firebase/firestore"
import { toast } from "@/hooks/use-toast"

const SKIP_KEYS = new Set([
  "id",
  "uid",
  "userId",
  "imageUrl",
  "fieldPhotoUrl",
  "mapSnapshotUrl",
  "coords",
  "timestamp",
  "createdAt",
  "updatedAt",
])

function escapeRegex(str: string): string {
  return str.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")
}

function buildSearchRegex(findInput: string): RegExp | null {
  const terms = findInput
    .split(",")
    .map((t) => t.trim())
    .filter(Boolean)
    // Match longer variants first (e.g. "Durdhu" before "Durdu")
    .sort((a, b) => b.length - a.length)

  if (terms.length === 0) return null
  return new RegExp(terms.map(escapeRegex).join("|"), "gi")
}

function replaceTextSmart(input: string, regex: RegExp, replacement: string): string {
  return input.replace(regex, (match) => {
    // Preserve ALL CAPS if the matched word was ALL CAPS (e.g., "DURDU" -> "DIRDHU")
    if (match.length > 1 && match === match.toUpperCase() && match !== match.toLowerCase()) {
      return replacement.toUpperCase()
    }
    return replacement
  })
}

function isPlainObject(val: any): boolean {
  return (
    val !== null &&
    typeof val === "object" &&
    !Array.isArray(val) &&
    Object.getPrototypeOf(val) === Object.prototype
  )
}

interface MatchChange {
  fieldPath: string
  before: string
  after: string
}

function transformDocumentData(
  data: any,
  regex: RegExp,
  replacement: string,
  prefix = ""
): { updated: any; changes: MatchChange[] } {
  const changes: MatchChange[] = []

  const walk = (val: any, path: string): any => {
    if (typeof val === "string") {
      // Never touch URLs or data URIs
      if (val.startsWith("http://") || val.startsWith("https://") || val.startsWith("data:")) {
        return val
      }
      regex.lastIndex = 0
      if (regex.test(val)) {
        regex.lastIndex = 0
        const replaced = replaceTextSmart(val, regex, replacement)
        if (replaced !== val) {
          changes.push({ fieldPath: path, before: val, after: replaced })
          return replaced
        }
      }
      return val
    }

    if (Array.isArray(val)) {
      let arrayChanged = false
      const nextArr = val.map((el, idx) => {
        const res = walk(el, `${path}[${idx}]`)
        if (res !== el) arrayChanged = true
        return res
      })
      return arrayChanged ? nextArr : val
    }

    if (isPlainObject(val)) {
      let objChanged = false
      const nextObj: Record<string, any> = {}
      for (const [k, v] of Object.entries(val)) {
        if (SKIP_KEYS.has(k)) {
          nextObj[k] = v
          continue
        }
        const childPath = path ? `${path}.${k}` : k
        const res = walk(v, childPath)
        if (res !== v) objChanged = true
        nextObj[k] = res
      }
      return objChanged ? nextObj : val
    }

    // Preserve Firestore Timestamps, GeoPoints, numbers, booleans, null untouched
    return val
  }

  const updated = walk(data, prefix)
  return { updated, changes }
}

interface ScannedDocMatch {
  collectionName: "measurements" | "siteSummaries" | "siteReports"
  docId: string
  label: string
  updatedData: Record<string, any>
  changes: MatchChange[]
}

export interface DatabaseFindReplaceDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  db: any
  user: any
  onSuccess?: () => void
}

export function DatabaseFindReplaceDialog({
  open,
  onOpenChange,
  db,
  user,
  onSuccess,
}: DatabaseFindReplaceDialogProps) {
  const [findText, setFindText] = useState("")
  const [replaceText, setReplaceText] = useState("")
  const [isScanning, setIsScanning] = useState(false)
  const [isApplying, setIsApplying] = useState(false)
  const [hasScanned, setHasScanned] = useState(false)
  const [matches, setMatches] = useState<ScannedDocMatch[]>([])

  useEffect(() => {
    if (!open) {
      document.body.style.pointerEvents = ""
      setHasScanned(false)
      setMatches([])
    }
  }, [open])

  const handleScan = async () => {
    const regex = buildSearchRegex(findText)
    const replacement = replaceText.trim()

    if (!regex) {
      toast({
        variant: "destructive",
        title: "Enter Word to Find",
        description: "Type one or more words separated by commas (e.g. Durdu, Durdhu).",
      })
      return
    }
    if (!replacement) {
      toast({
        variant: "destructive",
        title: "Enter Replacement Word",
        description: "Type the corrected spelling (e.g. Dirdhu).",
      })
      return
    }

    setIsScanning(true)
    setHasScanned(false)
    setMatches([])

    try {
      const found: ScannedDocMatch[] = []

      if (user?.uid === "demo-user-id") {
        const sources: Array<{
          col: "measurements" | "siteSummaries" | "siteReports"
          key: string
        }> = [
          { col: "measurements", key: "geo_demo_measurements" },
          { col: "siteReports", key: "geo_demo_reports" },
        ]

        for (const src of sources) {
          const arr = JSON.parse(localStorage.getItem(src.key) || "[]")
          if (Array.isArray(arr)) {
            arr.forEach((item: any) => {
              const { updated, changes } = transformDocumentData(item, regex, replacement)
              if (changes.length > 0) {
                found.push({
                  collectionName: src.col,
                  docId: item.id || "",
                  label: item.title || item.reportTitle || item.siteName || item.id,
                  updatedData: updated,
                  changes,
                })
              }
            })
          }
        }
      } else if (db && user?.uid) {
        const collections: Array<"measurements" | "siteSummaries" | "siteReports"> = [
          "measurements",
          "siteSummaries",
          "siteReports",
        ]

        for (const colName of collections) {
          const snap = await getDocs(collection(db, "users", user.uid, colName))
          snap.forEach((docSnap) => {
            const raw = docSnap.data()
            const { updated, changes } = transformDocumentData(raw, regex, replacement)
            if (changes.length > 0) {
              found.push({
                collectionName: colName,
                docId: docSnap.id,
                label:
                  raw.title ||
                  raw.reportTitle ||
                  raw.siteName ||
                  docSnap.id.slice(0, 12),
                updatedData: updated,
                changes,
              })
            }
          })
        }
      }

      setMatches(found)
      setHasScanned(true)
    } catch (e: any) {
      toast({
        variant: "destructive",
        title: "Database Scan Failed",
        description: e?.message || "Could not scan collections.",
      })
    } finally {
      setIsScanning(false)
    }
  }

  const handleApplyAll = async () => {
    if (matches.length === 0) return
    setIsApplying(true)

    try {
      if (user?.uid === "demo-user-id") {
        const regex = buildSearchRegex(findText)!
        const replacement = replaceText.trim()

        for (const key of ["geo_demo_measurements", "geo_demo_reports"]) {
          const arr = JSON.parse(localStorage.getItem(key) || "[]")
          if (Array.isArray(arr)) {
            const next = arr.map((item: any) => {
              const { updated, changes } = transformDocumentData(item, regex, replacement)
              return changes.length > 0 ? { ...updated, updatedAt: new Date().toISOString() } : item
            })
            localStorage.setItem(key, JSON.stringify(next))
          }
        }
      } else if (db && user?.uid) {
        await Promise.all(
          matches.map((m) =>
            updateDoc(doc(db, "users", user.uid, m.collectionName, m.docId), {
              ...m.updatedData,
              updatedAt: new Date().toISOString(),
            })
          )
        )
      }

      const totalFields = matches.reduce((sum, m) => sum + m.changes.length, 0)
      toast({
        title: "Database Updated!",
        description: `Replaced ${totalFields} occurrences across ${matches.length} records in Measurements, Summaries & Reports.`,
      })
      onSuccess?.()
      onOpenChange(false)
    } catch (e: any) {
      toast({
        variant: "destructive",
        title: "Replace Failed",
        description: e?.message || "Could not update all documents.",
      })
    } finally {
      setIsApplying(false)
    }
  }

  const measCount = matches.filter((m) => m.collectionName === "measurements").length
  const sumCount = matches.filter((m) => m.collectionName === "siteSummaries").length
  const repCount = matches.filter((m) => m.collectionName === "siteReports").length
  const totalFieldChanges = matches.reduce((acc, m) => acc + m.changes.length, 0)

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-2xl max-h-[90vh] overflow-y-auto rounded-3xl p-0 border shadow-2xl bg-background">
        {/* Header */}
        <div className="bg-gradient-to-r from-primary/15 via-primary/5 to-transparent p-6 border-b">
          <div className="flex items-center gap-2 mb-1.5">
            <Badge className="bg-primary text-white font-black text-[9px] uppercase tracking-widest px-2.5">
              Global Database Tool
            </Badge>
            <span className="text-[10px] font-bold text-muted-foreground">
              Measurements • Summaries • Reports Vault
            </span>
          </div>
          <DialogTitle className="text-2xl font-black font-headline uppercase tracking-tight flex items-center gap-2.5">
            <Database className="h-6 w-6 text-primary" /> Find &amp; Replace Across Database
          </DialogTitle>
          <DialogDescription className="text-xs text-muted-foreground mt-1">
            Scan every saved measurement, site summary, and archived report for misspelled names and fix them all in one step. Separate multiple spellings with commas (e.g. <strong>Durdu, Durdhu</strong>).
          </DialogDescription>
        </div>

        <div className="p-6 space-y-5">
          {/* Inputs */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="space-y-1.5">
              <Label className="text-[10px] font-black uppercase tracking-wider text-muted-foreground">
                Find Word(s) — Comma Separated
              </Label>
              <Input
                value={findText}
                onChange={(e) => {
                  setFindText(e.target.value)
                  setHasScanned(false)
                }}
                placeholder="e.g. Durdu, Durdhu"
                className="h-12 rounded-xl font-bold"
              />
            </div>

            <div className="space-y-1.5">
              <Label className="text-[10px] font-black uppercase tracking-wider text-primary">
                Replace With
              </Label>
              <Input
                value={replaceText}
                onChange={(e) => {
                  setReplaceText(e.target.value)
                  setHasScanned(false)
                }}
                placeholder="e.g. Dirdhu"
                className="h-12 rounded-xl font-bold border-primary/30"
              />
            </div>
          </div>

          <Button
            onClick={handleScan}
            disabled={isScanning || !findText.trim() || !replaceText.trim()}
            className="w-full h-12 rounded-xl font-black uppercase text-xs tracking-wider gap-2"
            variant={hasScanned ? "outline" : "default"}
          >
            {isScanning ? <Loader2 className="h-4 w-4 animate-spin" /> : <Search className="h-4 w-4" />}
            {isScanning ? "Scanning All Collections..." : "Step 1: Scan & Preview Matches"}
          </Button>

          {/* Scan Results */}
          {hasScanned && (
            <div className="space-y-4 pt-2 border-t">
              {matches.length === 0 ? (
                <div className="bg-muted/30 rounded-2xl p-6 text-center space-y-2 border border-dashed">
                  <CheckCircle2 className="h-8 w-8 text-emerald-600 mx-auto" />
                  <p className="text-sm font-black uppercase">No Matches Found</p>
                  <p className="text-xs text-muted-foreground">
                    None of your saved measurements, summaries, or reports contain &ldquo;{findText}&rdquo;.
                  </p>
                </div>
              ) : (
                <>
                  {/* Summary Pills */}
                  <div className="grid grid-cols-3 gap-2.5">
                    <div className="bg-muted/40 rounded-xl p-3 border text-center">
                      <Layers className="h-4 w-4 text-primary mx-auto mb-1" />
                      <p className="text-lg font-black">{measCount}</p>
                      <p className="text-[9px] font-black uppercase text-muted-foreground">Measurements</p>
                    </div>
                    <div className="bg-muted/40 rounded-xl p-3 border text-center">
                      <FileText className="h-4 w-4 text-primary mx-auto mb-1" />
                      <p className="text-lg font-black">{sumCount}</p>
                      <p className="text-[9px] font-black uppercase text-muted-foreground">Site Summaries</p>
                    </div>
                    <div className="bg-muted/40 rounded-xl p-3 border text-center">
                      <BookOpen className="h-4 w-4 text-primary mx-auto mb-1" />
                      <p className="text-lg font-black">{repCount}</p>
                      <p className="text-[9px] font-black uppercase text-muted-foreground">Reports Vault</p>
                    </div>
                  </div>

                  {/* Preview List */}
                  <div className="space-y-2 max-h-60 overflow-y-auto pr-1">
                    {matches.map((m) => (
                      <div
                        key={`${m.collectionName}-${m.docId}`}
                        className="bg-muted/20 border rounded-xl p-3 space-y-1.5"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-xs font-black uppercase truncate">{m.label}</span>
                          <Badge variant="outline" className="text-[8px] font-black uppercase shrink-0">
                            {m.collectionName} • {m.changes.length} {m.changes.length === 1 ? "field" : "fields"}
                          </Badge>
                        </div>
                        <div className="space-y-1">
                          {m.changes.slice(0, 3).map((ch, idx) => (
                            <div
                              key={idx}
                              className="text-[11px] flex flex-wrap items-center gap-1.5 text-muted-foreground"
                            >
                              <span className="font-mono text-[9px] bg-muted px-1.5 py-0.5 rounded">
                                {ch.fieldPath}
                              </span>
                              <span className="line-through text-red-600/80 truncate max-w-[180px]">
                                {ch.before}
                              </span>
                              <ArrowRight className="h-3 w-3 shrink-0 text-primary" />
                              <span className="font-bold text-emerald-700 dark:text-emerald-400 truncate max-w-[180px]">
                                {ch.after}
                              </span>
                            </div>
                          ))}
                          {m.changes.length > 3 && (
                            <p className="text-[10px] text-muted-foreground italic">
                              + {m.changes.length - 3} more matched fields in this record
                            </p>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>

                  <div className="bg-amber-500/10 border border-amber-500/30 rounded-xl p-3 flex items-start gap-2.5 text-xs">
                    <AlertTriangle className="h-4 w-4 text-amber-600 shrink-0 mt-0.5" />
                    <p className="text-amber-900 dark:text-amber-200 font-medium">
                      Ready to update <strong>{totalFieldChanges} fields</strong> across{" "}
                      <strong>{matches.length} records</strong>. Images, GPS coordinates, and dates will not be altered.
                    </p>
                  </div>

                  <Button
                    onClick={handleApplyAll}
                    disabled={isApplying}
                    className="w-full h-12 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-black uppercase text-xs tracking-wider gap-2 shadow-lg"
                  >
                    {isApplying ? (
                      <Loader2 className="h-4 w-4 animate-spin" />
                    ) : (
                      <Replace className="h-4 w-4" />
                    )}
                    {isApplying
                      ? "Updating Database..."
                      : `Step 2: Replace All (${totalFieldChanges} Occurrences)`}
                  </Button>
                </>
              )}
            </div>
          )}
        </div>
      </DialogContent>
    </Dialog>
  )
}
