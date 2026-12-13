"use client"

import React, { useMemo, useState, useEffect } from "react"
import { useParams, useRouter } from "next/navigation"
import { 
  ArrowLeft, 
  Loader2, 
  Printer, 
  Trash2, 
  BookOpen, 
  FileText, 
  Landmark, 
  Calendar, 
  ShieldCheck, 
  Compass, 
  AlertTriangle,
  RotateCcw,
  FileDown,
  LayoutGrid
} from "lucide-react"
import { useUser, useFirestore, useDoc, useCollection } from "@/firebase"
import { doc, collection, query, orderBy, deleteDoc, setDoc } from "firebase/firestore"
import { Button } from "@/components/ui/button"
import { Badge } from "@/components/ui/badge"
import { Card, CardContent } from "@/components/ui/card"
import { format } from "date-fns"
import { toast } from "@/hooks/use-toast"
import { formatArea } from "@/lib/measure-utils"
import { Footer } from "@/components/layout/Footer"
import { EstateBookReport } from "@/components/audit/EstateBookReport"
import { FlipBookViewer } from "@/components/audit/FlipBookViewer"
import { getEstateBookPages } from "@/components/audit/book-pages"
import { FlipbookHelpDialog } from "@/components/audit/FlipbookHelpDialog"
import { ReportPageOrganizer } from "@/components/audit/ReportPageOrganizer"
import { exportReportToWord } from "@/lib/export-word"
import { sortHoldingsNaturally } from "@/lib/parcel-sort"
import { cn } from "@/lib/utils"

/**
 * @fileOverview Dedicated Archived Estate Report / 3D Flipbook Viewer.
 * Loads permanent cadastral audits from users/{uid}/siteReports/{id}.
 * Automatically synthesizes reports for linked fields or demo sessions if not yet persisted.
 */
export default function ArchivedReportDetailPage() {
  const params = useParams()
  const rawId = Array.isArray(params.id) ? params.id[0] : params.id
  const reportId = rawId as string
  const router = useRouter()
  
  const { user, loading: authLoading } = useUser()
  const db = useFirestore()

  const [viewFormat, setViewFormat] = useState<'flipbook' | 'a4' | 'edit'>('flipbook')
  const [isDeleting, setIsDeleting] = useState(false)
  const [isExportingWord, setIsExportingWord] = useState(false)
  const [isSavingOrder, setIsSavingOrder] = useState(false)
  const [localOrderedHoldings, setLocalOrderedHoldings] = useState<any[] | null>(null)
  const [localCustomOrder, setLocalCustomOrder] = useState<boolean | null>(null)
  const [isTimedOut, setIsTimedOut] = useState(false)
  const [demoReport, setDemoReport] = useState<any>(null)
  const [demoMeasurements, setDemoMeasurements] = useState<any[]>([])

  // Safety timeout: Never spin infinitely
  useEffect(() => {
    const timer = setTimeout(() => {
      setIsTimedOut(true)
    }, 4500)
    return () => clearTimeout(timer)
  }, [])

  // Sync demo mode
  useEffect(() => {
    if (user?.uid === 'demo-user-id') {
      try {
        const dReports = JSON.parse(localStorage.getItem("geo_demo_reports") || "[]")
        const dMeas = JSON.parse(localStorage.getItem("geo_demo_measurements") || "[]")
        setDemoMeasurements(dMeas)
        const found = dReports.find((r: any) => r.id === reportId || r.fieldGroup === reportId.replace(/^field_/, ''))
        if (found) {
          setDemoReport(found)
        }
      } catch (e) {
        console.error("Error reading demo data", e)
      }
    }
  }, [user?.uid, reportId])

  // User Profile
  const userRef = useMemo(() => (db && user && user.uid !== 'demo-user-id' ? doc(db, "users", user.uid) : null), [db, user])
  const { data: userProfile } = useDoc(userRef)

  // Report Document
  const reportDocRef = useMemo(() => {
    if (!db || !user || !reportId || user.uid === 'demo-user-id') return null
    return doc(db, "users", user.uid, "siteReports", reportId)
  }, [db, user, reportId])

  const { data: rawReport, loading: reportLoading, error: reportError } = useDoc(reportDocRef)

  // Fetch all user measurements to reconstruct holding parcel layers if available
  const measurementsQuery = useMemo(() => {
    if (!db || !user || user.uid === 'demo-user-id') return null
    return query(collection(db, "users", user.uid, "measurements"), orderBy("timestamp", "desc"))
  }, [db, user])

  const { data: allMeasurements } = useCollection(measurementsQuery)

  const preferredUnit = (userProfile?.preferredAreaUnits?.[0] || 'acres') as any

  const activeMeasurementsList = useMemo(() => {
    return (user?.uid === 'demo-user-id' ? demoMeasurements : allMeasurements) || []
  }, [user?.uid, demoMeasurements, allMeasurements])

  // Active Report resolution with automatic linked-field recovery
  const activeReport = useMemo(() => {
    if (user?.uid === 'demo-user-id' && demoReport) return demoReport
    if (rawReport) return rawReport

    // Check if reportId corresponds to a fieldGroup or common field prefix in measurements
    const cleanId = reportId.toLowerCase()
    const matchingParcels = activeMeasurementsList.filter((m: any) => {
      if (m.fieldGroup && typeof m.fieldGroup === 'string') {
        const fieldGroupId = `field_${m.fieldGroup.toLowerCase().replace(/[^a-z0-9]/g, '_')}`
        if (fieldGroupId === cleanId || m.fieldGroup.toLowerCase() === cleanId) return true
      }
      if (m.title && typeof m.title === 'string') {
        const match = m.title.match(/^(Field\s*\d+)/i)
        if (match && match[1]) {
          const autoId = `field_${match[1].toLowerCase().replace(/[^a-z0-9]/g, '_')}`
          if (autoId === cleanId || match[1].toLowerCase() === cleanId) return true
        }
      }
      return false
    })

    if (matchingParcels.length > 0) {
      const fieldGroup = matchingParcels[0].fieldGroup || matchingParcels[0].title.match(/^(Field\s*\d+)/i)?.[1] || "Field 14"
      const siteName = matchingParcels[0].siteName || "General Holding"
      const gross = matchingParcels.filter((i: any) => i.role === 'perimeter' && i.type === 'area').reduce((acc: number, i: any) => acc + (Number(i.value) || 0), 0)
      const working = matchingParcels.filter((i: any) => i.role === 'working' && i.type === 'area').reduce((acc: number, i: any) => acc + (Number(i.value) || 0), 0)
      const obstacle = matchingParcels.filter((i: any) => i.role === 'obstacle' && i.type === 'area').reduce((acc: number, i: any) => acc + (Number(i.value) || 0), 0)
      const net = working > 0 ? Math.max(0, working - obstacle) : Math.max(0, gross - obstacle)
      const baseline = gross > 0 ? gross : working
      const efficiency = baseline > 0 ? (net / baseline) * 100 : 0

      return {
        id: reportId,
        reportTitle: `${fieldGroup} Cadastral Field Audit`,
        siteName,
        fieldGroup,
        currentUsage: "Unified Agricultural Field Complex",
        managementIntent: "Precision Boundary & Workable Zone Management",
        professionalOverview: `Comprehensive multi-component field audit for ${fieldGroup}. Includes outer perimeter cadastre, net workable acreage, and excluded obstacle buffers.`,
        timestamp: matchingParcels[0]?.updatedAt || matchingParcels[0]?.timestamp || new Date().toISOString(),
        auditData: {
          gross,
          working,
          obstacle,
          net,
          efficiency,
          siteCount: 1,
          totalComponents: matchingParcels.length
        },
        projectNames: [siteName],
        holdings: [{
          name: siteName,
          gross,
          working,
          obstacle,
          net,
          efficiency,
          items: matchingParcels
        }]
      }
    }

    return null
  }, [rawReport, demoReport, reportId, user?.uid, activeMeasurementsList])

  // Filter measurements matching the report's projectNames or fieldGroup
  const matchingMeasurements = useMemo(() => {
    if (!activeMeasurementsList.length || !activeReport) return []
    if (activeReport.fieldGroup) {
      return activeMeasurementsList.filter((m: any) => m.fieldGroup === activeReport.fieldGroup)
    }
    const names: string[] = Array.isArray(activeReport.projectNames) ? activeReport.projectNames : [activeReport.siteName]
    return activeMeasurementsList.filter((m: any) => names.includes(m.siteName || "General"))
  }, [activeMeasurementsList, activeReport])

  // Group matching measurements into projects conforming to EstateBookReportProps
  const projectGroups = useMemo(() => {
    const groups: Record<string, any[]> = {}
    matchingMeasurements.forEach((m: any) => {
      const site = m.siteName || "General"
      if (!groups[site]) groups[site] = []
      groups[site].push(m)
    })

    if (Object.keys(groups).length > 0) {
      return Object.entries(groups).map(([name, items]) => {
        const gross = items.filter((i: any) => i.role === 'perimeter' && i.type === 'area').reduce((acc: number, i: any) => acc + (Number(i.value) || 0), 0)
        const working = items.filter((i: any) => i.role === 'working' && i.type === 'area').reduce((acc: number, i: any) => acc + (Number(i.value) || 0), 0)
        const obstacle = items.filter((i: any) => i.role === 'obstacle' && i.type === 'area').reduce((acc: number, i: any) => acc + (Number(i.value) || 0), 0)
        const net = working > 0 ? Math.max(0, working - obstacle) : Math.max(0, gross - obstacle)
        const baseline = gross > 0 ? gross : working
        const efficiency = baseline > 0 ? (net / baseline) * 100 : 0
        return { name, items, gross, working, obstacle, net, efficiency }
      })
    }

    const holdingName = activeReport?.siteName || "General Estate"
    return [{
      name: holdingName,
      items: [],
      gross: activeReport?.auditData?.gross || 0,
      working: activeReport?.auditData?.working || 0,
      obstacle: activeReport?.auditData?.obstacle || 0,
      net: activeReport?.auditData?.net || 0,
      efficiency: activeReport?.auditData?.efficiency || 0
    }]
  }, [matchingMeasurements, activeReport])

  // Synthesize Summary object for the Flipbook / A4 book
  const estateSummary = useMemo(() => {
    // Prefer self-contained holdings archived with the report, or fall back to reconstructed projectGroups
    const rawHoldings = (activeReport?.holdings && Array.isArray(activeReport.holdings) && activeReport.holdings.length > 0)
      ? activeReport.holdings
      : projectGroups

    // Hydrate archived parcel items with live stored images (imageUrl / fieldPhotoUrl) and notes by ID
    const measMap = new Map<string, any>()
    activeMeasurementsList.forEach((m: any) => {
      if (m?.id) measMap.set(m.id, m)
    })

    const hydratedItems = rawHoldings.map((h: any) => ({
      ...h,
      items: (h.items || []).map((parcel: any) => {
        const live = parcel?.id ? measMap.get(parcel.id) : null
        if (!live) return parcel
        return {
          ...parcel,
          imageUrl: parcel.imageUrl || live.imageUrl || "",
          fieldPhotoUrl: parcel.fieldPhotoUrl || live.fieldPhotoUrl || "",
          aiInsight: parcel.aiInsight || live.aiInsight || "",
          description: parcel.description || live.description || "",
        }
      })
    }))

    const effectiveCustomOrder = localCustomOrder !== null ? localCustomOrder : Boolean(activeReport?.customOrder)
    const sourceItems = localOrderedHoldings || hydratedItems
    const finalItems = effectiveCustomOrder ? sourceItems : sortHoldingsNaturally<any>(sourceItems)

    const totalComps = finalItems.reduce((acc: number, h: any) => acc + (h.items?.length || 0), 0)

    if (!activeReport?.auditData) {
      return {
        gross: 0,
        net: 0,
        working: 0,
        obstacle: 0,
        efficiency: 0,
        count: finalItems.length || 1,
        totalComponents: totalComps || matchingMeasurements.length || 1,
        items: finalItems
      }
    }
    return {
      gross: activeReport.auditData.gross || 0,
      net: activeReport.auditData.net || 0,
      working: activeReport.auditData.working || 0,
      obstacle: activeReport.auditData.obstacle || 0,
      efficiency: activeReport.auditData.efficiency || 0,
      count: activeReport.auditData.siteCount || finalItems.length || 1,
      totalComponents: activeReport.auditData.totalComponents || totalComps || matchingMeasurements.length || 1,
      items: finalItems
    }
  }, [activeReport, matchingMeasurements, projectGroups, activeMeasurementsList, localOrderedHoldings, localCustomOrder])

  const shouldPreserveOrder = localCustomOrder !== null ? localCustomOrder : Boolean(activeReport?.customOrder)

  const handleSavePageOrder = async (reorderedHoldings: any[], isCustomOrder: boolean) => {
    setIsSavingOrder(true)
    try {
      setLocalOrderedHoldings(reorderedHoldings)
      setLocalCustomOrder(isCustomOrder)

      if (user?.uid === 'demo-user-id') {
        const local = JSON.parse(localStorage.getItem("geo_demo_reports") || "[]")
        const idx = local.findIndex((r: any) => r.id === reportId)
        if (idx >= 0) {
          local[idx] = { ...local[idx], holdings: reorderedHoldings, customOrder: isCustomOrder, updatedAt: new Date().toISOString() }
        } else if (activeReport) {
          local.unshift({ ...activeReport, holdings: reorderedHoldings, customOrder: isCustomOrder, updatedAt: new Date().toISOString() })
        }
        localStorage.setItem("geo_demo_reports", JSON.stringify(local))
      } else if (db && user && reportId) {
        await setDoc(
          doc(db, "users", user.uid, "siteReports", reportId),
          {
            ...(activeReport ? {
              reportTitle: activeReport.reportTitle || "Estate Portfolio Audit",
              siteName: activeReport.siteName || "General Holding",
              auditData: activeReport.auditData || {},
              projectNames: activeReport.projectNames || [],
            } : {}),
            holdings: reorderedHoldings,
            customOrder: isCustomOrder,
            updatedAt: new Date().toISOString(),
          },
          { merge: true }
        )
      }

      toast({
        title: "Page Order Saved!",
        description: "Your custom page arrangement is now saved for PDF Print, 3D Flipbook, and Word exports.",
      })
      setViewFormat('a4')
    } catch (e: any) {
      toast({
        variant: "destructive",
        title: "Save Failed",
        description: e?.message || "Could not save page order.",
      })
    } finally {
      setIsSavingOrder(false)
    }
  }

  const handleDeleteReport = async () => {
    if (!reportId) return
    if (!confirm("Permanently delete this archived report from your vault?")) return
    setIsDeleting(true)
    try {
      if (user?.uid === 'demo-user-id') {
        const local = JSON.parse(localStorage.getItem("geo_demo_reports") || "[]")
        const updated = local.filter((r: any) => r.id !== reportId)
        localStorage.setItem("geo_demo_reports", JSON.stringify(updated))
        toast({ title: "Archive Removed", description: "Record deleted from your vault." })
        router.push("/reports")
      } else if (db && user) {
        await deleteDoc(doc(db, "users", user.uid, "siteReports", reportId))
        toast({ title: "Archive Removed", description: "Record deleted from your vault." })
        router.push("/reports")
      }
    } catch (e) {
      toast({ variant: "destructive", title: "Deletion Failed", description: "Could not remove record." })
      setIsDeleting(false)
    }
  }

  // Handle Authentication Loading
  if (authLoading) {
    return (
      <div className="flex-1 flex items-center justify-center bg-background min-h-[60vh]">
        <div className="flex flex-col items-center gap-4 animate-pulse">
          <Loader2 className="h-10 w-10 animate-spin text-primary" />
          <p className="text-[10px] font-black uppercase tracking-widest text-muted-foreground">Authenticating Vault Access...</p>
        </div>
      </div>
    )
  }

  // Handle Document Loading with Timeout Guard
  const isActuallyLoading = reportLoading && !isTimedOut && !reportError && !activeReport && user?.uid !== 'demo-user-id'

  if (isActuallyLoading) {
    return (
      <div className="flex-1 flex items-center justify-center bg-background min-h-[60vh]">
        <div className="flex flex-col items-center gap-4">
          <Loader2 className="h-10 w-10 animate-spin text-primary" />
          <p className="text-[10px] font-black uppercase tracking-widest text-muted-foreground">Loading Archived Dossier...</p>
        </div>
      </div>
    )
  }

  // Report Not Found State
  if (!activeReport) {
    return (
      <div className="flex-1 bg-background flex flex-col items-center justify-center p-8 text-center min-h-[70vh] space-y-6">
        <div className="h-24 w-24 bg-muted/30 rounded-3xl border-2 border-dashed flex items-center justify-center text-muted-foreground">
          <AlertTriangle className="h-10 w-10 text-primary opacity-60" />
        </div>
        <div className="space-y-2 max-w-md">
          <h2 className="text-2xl font-black uppercase tracking-tight">Archived Record Not Located</h2>
          <p className="text-sm text-muted-foreground font-medium">
            This portfolio audit record may have been deleted, moved, or belongs to a different authorized session.
          </p>
        </div>
        <div className="flex items-center gap-3">
          <Button variant="outline" className="rounded-xl font-bold h-11 px-5" onClick={() => router.push("/reports")}>
            <ArrowLeft className="h-4 w-4 mr-2" /> Return to Reports Ledger
          </Button>
          <Button className="rounded-xl font-bold h-11 px-5" onClick={() => router.push("/audit")}>
            <Compass className="h-4 w-4 mr-2" /> Run New Audit
          </Button>
        </div>
      </div>
    )
  }

  const reportDate = activeReport.timestamp?.toDate?.() 
    ? format(activeReport.timestamp.toDate(), 'PPP') 
    : activeReport.timestamp 
      ? format(new Date(activeReport.timestamp), 'PPP') 
      : "Archived Dossier"

  return (
    <div className="flex-1 bg-muted/20 overflow-auto flex flex-col print:block print:overflow-visible print:bg-white">
      {/* Top Navigation & Action Toolbar */}
      <header className="p-6 md:px-8 border-b bg-background/90 backdrop-blur-xl sticky top-0 z-[120] print:hidden">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 max-w-7xl mx-auto w-full">
          
          <div className="flex items-center gap-4 min-w-0">
            <Button 
              variant="outline" 
              size="sm" 
              className="rounded-xl font-bold h-10 px-3.5 gap-2 border-muted hover:bg-muted"
              onClick={() => router.push("/reports")}
            >
              <ArrowLeft className="h-4 w-4" />
              <span className="hidden sm:inline font-black uppercase text-[10px]">Reports Vault</span>
            </Button>
            
            <div className="min-w-0 space-y-0.5">
              <div className="flex items-center gap-2">
                <Badge className="bg-primary text-white font-black text-[8px] uppercase tracking-widest px-2.5">
                  Archived Audit
                </Badge>
                <span className="text-[10px] font-bold text-muted-foreground opacity-60 truncate">
                  Ref: {reportId.slice(0, 8)} • {reportDate}
                </span>
              </div>
              <h1 className="text-lg md:text-xl font-black font-headline uppercase truncate tracking-tight text-foreground">
                {activeReport.reportTitle || "Estate Portfolio Audit"}
              </h1>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0 flex-wrap">
            {/* View Mode Toggle: Flipbook vs Standard A4 vs Edit Pages */}
            <div className="flex items-center bg-muted/60 p-1 rounded-xl border">
              <Button 
                variant={viewFormat === 'flipbook' ? "default" : "ghost"} 
                size="sm" 
                className="h-9 rounded-lg font-black uppercase text-[10px] gap-1.5"
                onClick={() => setViewFormat('flipbook')}
              >
                <BookOpen className="h-3.5 w-3.5" /> 3D Flipbook
              </Button>
              <Button 
                variant={viewFormat === 'a4' ? "default" : "ghost"} 
                size="sm" 
                className="h-9 rounded-lg font-black uppercase text-[10px] gap-1.5"
                onClick={() => setViewFormat('a4')}
              >
                <FileText className="h-3.5 w-3.5" /> A4 Print View
              </Button>
              <Button 
                variant={viewFormat === 'edit' ? "default" : "ghost"} 
                size="sm" 
                className="h-9 rounded-lg font-black uppercase text-[10px] gap-1.5"
                onClick={() => setViewFormat('edit')}
              >
                <LayoutGrid className="h-3.5 w-3.5" /> Edit Pages
              </Button>
            </div>

            <Button 
              className="rounded-xl font-black uppercase tracking-widest text-[10px] h-10 px-5 shadow-lg gap-2 bg-primary text-white" 
              onClick={() => {
                if (viewFormat !== 'a4') {
                  setViewFormat('a4')
                  setTimeout(() => window.print(), 750)
                } else {
                  window.print()
                }
              }}
            >
              <Printer className="h-4 w-4" /> Print / Save PDF
            </Button>

            <Button
              variant="outline"
              className="rounded-xl font-black uppercase tracking-widest text-[10px] h-10 px-4 gap-2 border-primary/30 text-primary hover:bg-primary/5"
              disabled={isExportingWord}
              onClick={async () => {
                setIsExportingWord(true)
                try {
                  await exportReportToWord({
                    title: activeReport.reportTitle,
                    summary: estateSummary,
                    overview: activeReport.professionalOverview,
                    unit: preferredUnit,
                    usage: activeReport.currentUsage,
                    intent: activeReport.managementIntent,
                    userName: user?.displayName || "Authorized Agent",
                    userEmail: user?.email || "",
                    holdingMapSnapshots:
                      activeReport.mapSnapshotUrl && activeReport.siteName
                        ? { [activeReport.siteName]: activeReport.mapSnapshotUrl }
                        : {},
                    preserveOrder: shouldPreserveOrder,
                  })
                  toast({
                    title: "Word Document Ready",
                    description: "Downloaded editable .docx report with your saved cover & field images.",
                  })
                } catch (e: any) {
                  toast({
                    variant: "destructive",
                    title: "Word Export Failed",
                    description: e?.message || "Could not generate .docx file.",
                  })
                } finally {
                  setIsExportingWord(false)
                }
              }}
            >
              {isExportingWord ? <Loader2 className="h-4 w-4 animate-spin" /> : <FileDown className="h-4 w-4" />}
              Word (.docx)
            </Button>

            <FlipbookHelpDialog />

            <Button 
              variant="ghost" 
              size="icon" 
              className="h-10 w-10 rounded-xl text-destructive hover:bg-destructive/10"
              onClick={handleDeleteReport}
              disabled={isDeleting}
              title="Delete Archive"
            >
              {isDeleting ? <Loader2 className="h-4 w-4 animate-spin" /> : <Trash2 className="h-4 w-4" />}
            </Button>
          </div>

        </div>
      </header>

      {/* Main View Area */}
      <main className="flex-1 p-4 md:p-8 flex flex-col items-center justify-start gap-8 overflow-auto print:block print:p-0 print:overflow-visible">
        {viewFormat === 'edit' ? (
          <ReportPageOrganizer
            holdings={estateSummary.items}
            unit={preferredUnit}
            isSaving={isSavingOrder}
            onSave={handleSavePageOrder}
          />
        ) : viewFormat === 'flipbook' ? (
          <div className="w-full max-w-6xl animate-in zoom-in-95 duration-500 py-4 print:hidden">
            <FlipBookViewer>
              {getEstateBookPages({
                title: activeReport.reportTitle,
                summary: estateSummary,
                overview: activeReport.professionalOverview,
                unit: preferredUnit,
                usage: activeReport.currentUsage,
                intent: activeReport.managementIntent,
                userName: user?.displayName || "Authorized Agent",
                userEmail: user?.email || "",
                holdingMapSnapshots: activeReport.mapSnapshotUrl && activeReport.siteName
                  ? { [activeReport.siteName]: activeReport.mapSnapshotUrl }
                  : {},
                preserveOrder: shouldPreserveOrder,
              })}
            </FlipBookViewer>
          </div>
        ) : (
          <div className="w-full max-w-[210mm] mb-20 space-y-8 print:m-0 print:max-w-none print:space-y-0">
            <EstateBookReport 
              title={activeReport.reportTitle} 
              summary={estateSummary} 
              overview={activeReport.professionalOverview} 
              unit={preferredUnit} 
              usage={activeReport.currentUsage}
              intent={activeReport.managementIntent}
              userName={user?.displayName || "Authorized Agent"}
              userEmail={user?.email || ""}
              preserveOrder={shouldPreserveOrder}
              holdingMapSnapshots={
                activeReport.mapSnapshotUrl && activeReport.siteName
                  ? { [activeReport.siteName]: activeReport.mapSnapshotUrl }
                  : {}
              }
            />
          </div>
        )}
      </main>

      <Footer />
    </div>
  )
}
