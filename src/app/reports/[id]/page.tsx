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
  RotateCcw
} from "lucide-react"
import { useUser, useFirestore, useDoc, useCollection } from "@/firebase"
import { doc, collection, query, orderBy, deleteDoc } from "firebase/firestore"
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
import { cn } from "@/lib/utils"

/**
 * @fileOverview Dedicated Archived Estate Report / 3D Flipbook Viewer.
 * Loads permanent cadastral audits from users/{uid}/siteReports/{id}.
 */
export default function ArchivedReportDetailPage() {
  const params = useParams()
  const rawId = Array.isArray(params.id) ? params.id[0] : params.id
  const reportId = rawId as string
  const router = useRouter()
  
  const { user, loading: authLoading } = useUser()
  const db = useFirestore()

  const [viewFormat, setViewFormat] = useState<'flipbook' | 'a4'>('flipbook')
  const [isDeleting, setIsDeleting] = useState(false)
  const [isTimedOut, setIsTimedOut] = useState(false)

  // Safety timeout: Never spin infinitely
  useEffect(() => {
    const timer = setTimeout(() => {
      setIsTimedOut(true)
    }, 4500)
    return () => clearTimeout(timer)
  }, [])

  // User Profile
  const userRef = useMemo(() => (db && user && user.uid !== 'demo-user-id' ? doc(db, "users", user.uid) : null), [db, user])
  const { data: userProfile } = useDoc(userRef)

  // Report Document
  const reportDocRef = useMemo(() => {
    if (!db || !user || !reportId || user.uid === 'demo-user-id') return null
    return doc(db, "users", user.uid, "siteReports", reportId)
  }, [db, user, reportId])

  const { data: report, loading: reportLoading, error: reportError } = useDoc(reportDocRef)

  // Fetch all user measurements to reconstruct holding parcel layers if available
  const measurementsQuery = useMemo(() => {
    if (!db || !user || user.uid === 'demo-user-id') return null
    return query(collection(db, "users", user.uid, "measurements"), orderBy("timestamp", "desc"))
  }, [db, user])

  const { data: allMeasurements } = useCollection(measurementsQuery)

  const preferredUnit = (userProfile?.preferredAreaUnits?.[0] || 'acres') as any

  // Filter measurements matching the report's projectNames
  const matchingMeasurements = useMemo(() => {
    if (!allMeasurements || !report?.projectNames) return []
    const names: string[] = Array.isArray(report.projectNames) ? report.projectNames : [report.siteName]
    return allMeasurements.filter(m => names.includes(m.siteName || "General"))
  }, [allMeasurements, report])

  // Group matching measurements into projects conforming to EstateBookReportProps
  const projectGroups = useMemo(() => {
    const groups: Record<string, any[]> = {}
    matchingMeasurements.forEach(m => {
      const site = m.siteName || "General"
      if (!groups[site]) groups[site] = []
      groups[site].push(m)
    })

    if (Object.keys(groups).length > 0) {
      return Object.entries(groups).map(([name, items]) => {
        const gross = items.filter(i => i.role === 'perimeter' && i.type === 'area').reduce((acc, i) => acc + i.value, 0)
        const working = items.filter(i => i.role === 'working' && i.type === 'area').reduce((acc, i) => acc + i.value, 0)
        const obstacle = items.filter(i => i.role === 'obstacle' && i.type === 'area').reduce((acc, i) => acc + i.value, 0)
        const net = working > 0 ? Math.max(0, working - obstacle) : Math.max(0, gross - obstacle)
        const baseline = gross > 0 ? gross : working
        const efficiency = baseline > 0 ? (net / baseline) * 100 : 0
        return { name, items, gross, working, obstacle, net, efficiency }
      })
    }

    const holdingName = report?.siteName || "General Estate"
    return [{
      name: holdingName,
      items: [],
      gross: report?.auditData?.gross || 0,
      working: report?.auditData?.working || 0,
      obstacle: report?.auditData?.obstacle || 0,
      net: report?.auditData?.net || 0,
      efficiency: report?.auditData?.efficiency || 0
    }]
  }, [matchingMeasurements, report])

  // Synthesize Summary object for the Flipbook / A4 book
  const estateSummary = useMemo(() => {
    // Prefer self-contained holdings archived with the report, or fall back to reconstructed projectGroups
    const finalItems = (report?.holdings && Array.isArray(report.holdings) && report.holdings.length > 0)
      ? report.holdings
      : projectGroups

    const totalComps = finalItems.reduce((acc: number, h: any) => acc + (h.items?.length || 0), 0)

    if (!report?.auditData) {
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
      gross: report.auditData.gross || 0,
      net: report.auditData.net || 0,
      working: report.auditData.working || 0,
      obstacle: report.auditData.obstacle || 0,
      efficiency: report.auditData.efficiency || 0,
      count: report.auditData.siteCount || finalItems.length || 1,
      totalComponents: report.auditData.totalComponents || totalComps || matchingMeasurements.length || 1,
      items: finalItems
    }
  }, [report, matchingMeasurements, projectGroups])

  const handleDeleteReport = async () => {
    if (!db || !user || !reportId) return
    if (!confirm("Permanently delete this archived report from your vault?")) return
    setIsDeleting(true)
    try {
      await deleteDoc(doc(db, "users", user.uid, "siteReports", reportId))
      toast({ title: "Archive Removed", description: "Record deleted from your vault." })
      router.push("/reports")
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
  const isActuallyLoading = reportLoading && !isTimedOut && !reportError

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
  if (!report) {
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

  const reportDate = report.timestamp?.toDate?.() 
    ? format(report.timestamp.toDate(), 'PPP') 
    : report.timestamp 
      ? format(new Date(report.timestamp), 'PPP') 
      : "Archived Dossier"

  return (
    <div className="flex-1 bg-muted/20 overflow-auto flex flex-col">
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
                {report.reportTitle || "Estate Portfolio Audit"}
              </h1>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {/* View Mode Toggle: Flipbook vs Standard A4 */}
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
            </div>

            <Button 
              className="rounded-xl font-black uppercase tracking-widest text-[10px] h-10 px-5 shadow-lg gap-2 bg-primary text-white" 
              onClick={() => {
                if (viewFormat !== 'a4') setViewFormat('a4')
                setTimeout(() => window.print(), 100)
              }}
            >
              <Printer className="h-4 w-4" /> Print / Save PDF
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
      <main className="flex-1 p-4 md:p-8 flex flex-col items-center justify-start gap-8 overflow-auto">
        {viewFormat === 'flipbook' ? (
          <div className="w-full max-w-6xl animate-in zoom-in-95 duration-500 py-4">
            <FlipBookViewer>
              {getEstateBookPages({
                title: report.reportTitle,
                summary: estateSummary,
                overview: report.professionalOverview,
                unit: preferredUnit,
                usage: report.currentUsage,
                intent: report.managementIntent,
                userName: user?.displayName || "Authorized Agent",
                userEmail: user?.email || "",
              })}
            </FlipBookViewer>
          </div>
        ) : (
          <div className="w-full max-w-[210mm] mb-20 space-y-8 animate-in slide-in-from-top-10 duration-700">
            <EstateBookReport 
              title={report.reportTitle} 
              summary={estateSummary} 
              overview={report.professionalOverview} 
              unit={preferredUnit} 
              usage={report.currentUsage}
              intent={report.managementIntent}
              userName={user?.displayName || "Authorized Agent"}
              userEmail={user?.email || ""}
            />
          </div>
        )}
      </main>

      <Footer />
    </div>
  )
}
