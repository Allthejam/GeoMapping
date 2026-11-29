
"use client"

import { useMemo, useEffect, useState, useCallback, useRef } from "react"
import { useParams, useRouter, useSearchParams } from "next/navigation"
import dynamic from 'next/dynamic'
import { 
  ChevronLeft, 
  Loader2, 
  Printer, 
  Trash2, 
  Pencil, 
  Save, 
  X, 
  MapPin, 
  ShieldCheck, 
  Layout, 
  Maximize2, 
  Minimize2, 
  Plus, 
  Minus, 
  Landmark, 
  Layers, 
  Sparkles, 
  Zap, 
  ChevronUp, 
  ChevronDown, 
  FileText, 
  ImageIcon, 
  Target, 
  AlertTriangle, 
  LayoutDashboard, 
  RotateCcw, 
  CheckCircle2, 
  Eye, 
  EyeOff, 
  Type, 
  TrendingUp,
  ChevronRight,
  Link as LinkIcon,
  ArrowUpDown,
  FolderTree,
  ClipboardList,
  Lock,
  Unlock,
  BadgeInfo,
  AlignLeft,
  History,
  MessageSquare,
  Archive,
  CloudUpload,
  Crop,
  Camera
} from "lucide-react"
import { useUser, useFirestore, useDoc, useCollection, useStorage } from "@/firebase"
import { doc, updateDoc, deleteDoc, collection, query, where, getDoc, setDoc, addDoc, limit, getDocs, serverTimestamp } from "firebase/firestore"
import { ref as storageRef, uploadString, getDownloadURL } from "firebase/storage"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card"
import { Label } from "@/components/ui/label"
import { Textarea } from "@/components/ui/textarea"
import { Input } from "@/components/ui/input"
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Progress } from "@/components/ui/progress"
import { Badge } from "@/components/ui/badge"
import { format } from "date-fns"
import { formatArea, formatDistance, Coordinate, calculateCentroid, calculateArea, calculateDistance } from "@/lib/measure-utils"
import { toast } from "@/hooks/use-toast"
import { Footer } from "@/components/layout/Footer"
import { cn } from "@/lib/utils"
import { generateSiteOverview } from "@/ai/flows/generate-site-overview-flow"
import { captureCleanMapSnapshot } from "@/lib/map-snapshot"
import { LinkAreasDialog } from "@/components/history/LinkAreasDialog"

const InteractiveMap = dynamic(() => import('@/components/measure/InteractiveMap'), { 
  ssr: false,
  loading: () => <div className="h-full w-full bg-muted flex items-center justify-center font-black uppercase text-[10px] animate-pulse">Initializing Mapping Engine...</div>
})

const COLOR_PALETTE = [
  { name: 'White', hex: '#FFFFFF' },
  { name: 'Grey', hex: '#94a3b8' },
  { name: 'Blue', hex: '#2D5BFF' },
  { name: 'Green', hex: '#16a34a' },
  { name: 'Purple', hex: '#8b5cf6' },
  { name: 'Yellow', hex: '#eab308' },
  { name: 'Red', hex: '#dc2626' },
  { name: 'Black', hex: '#000000' }
];

export default function MeasurementDetailPage() {
  const params = useParams()
  const initialId = Array.isArray(params.id) ? params.id[0] : params.id
  const searchParams = useSearchParams()
  const router = useRouter()
  const { user } = useUser()
  const db = useFirestore()
  const storage = useStorage()
  const mapContainerRef = useRef<HTMLDivElement>(null)
  
  const isLockedRef = useRef(false); 

  const [activeRecordId, setActiveRecordId] = useState<string>(initialId as string)
  const [isFullScreen, setIsFullScreen] = useState(false)
  const [showReportPreview, setShowReportPreview] = useState(false)
  const [reportImage, setReportImage] = useState<string | null>(null)
  const [isCapturingReport, setIsCapturingReport] = useState(false)
  
  const [mapZoom, setMapZoom] = useState(18)
  const [mapType, setMapType] = useState<'satellite' | 'terrain'>('satellite')
  const [showLabels, setShowLabels] = useState(true)
  const [visibleLayerIds, setVisibleLayerIds] = useState<string[]>([initialId as string])
  const [mapCenter, setMapCenter] = useState<{lat: number, lng: number, key: number} | null>(null)
  const [hasInitializedLayers, setHasInitializedLayers] = useState(false)
  const [hierarchySortBy, setHierarchySortBy] = useState<string>("date-desc")

  const [liveViewport, setLiveViewport] = useState<{lat: number, lng: number, zoom: number} | null>(null)
  const [lockedViewport, setLockedViewport] = useState<{lat: number, lng: number, zoom: number} | null>(null)
  const [isViewLocked, setIsViewLocked] = useState(false)

  const [isManualMode, setIsManualMode] = useState(searchParams.get('edit') === 'true')
  const [editTitle, setEditTitle] = useState("")
  const [editSiteName, setEditSiteName] = useState("")
  const [editFieldGroup, setEditFieldGroup] = useState("")
  const [editDescription, setEditDescription] = useState("") 
  const [editRole, setEditRole] = useState<"perimeter" | "working" | "obstacle">("working")
  const [editClassification, setEditClassification] = useState("")
  const [editColor, setEditColor] = useState("#2D5BFF")
  const [editCoords, setEditCoords] = useState<Coordinate[]>([])
  const [labelPos, setLabelPos] = useState<Coordinate | null>(null)
  const [isSaving, setIsSaving] = useState(false)
  const [isInternalSyncing, setIsInternalSyncing] = useState(false)

  const [currentUsage, setCurrentUsage] = useState("")
  const [managementIntent, setManagementIntent] = useState("")
  const [technicianNotes, setTechnicianNotes] = useState("")
  const [professionalOverview, setProfessionalOverview] = useState("")
  const [subProjectTitle, setSubProjectTitle] = useState("")
  const [isGenerating, setIsGenerating] = useState(false)
  const [isSavingSummary, setIsSavingSummary] = useState(false)
  const [isLinkingMode, setIsLinkingMode] = useState(false)
  const [isLinkDialogOpen, setIsLinkDialogOpen] = useState(false)
  const [isCroppingCover, setIsCroppingCover] = useState(false)
  const [isSavingCover, setIsSavingCover] = useState(false)
  const [cropStart, setCropStart] = useState<{ x: number; y: number } | null>(null)
  const [cropBox, setCropBox] = useState<{ x: number; y: number; width: number; height: number } | null>(null)
  const [lockCropAspect, setLockCropAspect] = useState(true)

  const docRef = useMemo(() => (db && user && activeRecordId) ? doc(db, "users", user.uid, "measurements", activeRecordId) : null, [db, user, activeRecordId]);
  const { data: item, loading } = useDoc(docRef);

  // Auto-redirect if ID belongs to an archived siteReport rather than a measurement
  useEffect(() => {
    if (!loading && !item && db && user && activeRecordId && user.uid !== 'demo-user-id') {
      getDoc(doc(db, "users", user.uid, "siteReports", activeRecordId))
        .then((snap) => {
          if (snap.exists()) {
            router.replace(`/reports/${activeRecordId}`);
          }
        })
        .catch(() => {});
    }
  }, [loading, item, db, user, activeRecordId, router]);

  const layersQuery = useMemo(() => (db && user && item?.siteName) ? query(collection(db, "users", user.uid, "measurements"), where("siteName", "==", item.siteName)) : null, [db, user, item?.siteName]);
  const { data: projectLayers } = useCollection(layersQuery as any);

  const visibleAudit = useMemo(() => {
    const layers = projectLayers?.filter(l => visibleLayerIds.includes(l.id)) || [];
    const gross = layers.filter(l => l.role === 'perimeter' && l.type === 'area').reduce((acc, l) => acc + l.value, 0);
    const working = layers.filter(l => l.role === 'working' && l.type === 'area').reduce((acc, l) => acc + l.value, 0);
    const obstacle = layers.filter(l => l.role === 'obstacle' && l.type === 'area').reduce((acc, l) => acc + l.value, 0);
    
    const net = working > 0 ? Math.max(0, working - obstacle) : Math.max(0, gross - obstacle);
    const baseline = gross > 0 ? gross : working;
    const efficiency = baseline > 0 ? (net / baseline) * 100 : 0;

    return { gross, working, obstacle, net, efficiency, items: layers };
  }, [projectLayers, visibleLayerIds]);

  const sortedLayers = useMemo(() => {
    if (!projectLayers) return [];
    const layers = [...projectLayers];
    return layers.sort((a, b) => {
      const aTime = new Date(a.timestamp?.toDate?.() || a.timestamp).getTime();
      const bTime = new Date(b.timestamp?.toDate?.() || b.timestamp).getTime();
      const aName = (a.title || "").toLowerCase();
      const bName = (b.title || "").toLowerCase();
      const aColor = (a.boundaryColor || "").toLowerCase();
      const bColor = (b.boundaryColor || "").toLowerCase();

      switch (hierarchySortBy) {
        case 'title-asc': return aName.localeCompare(bName);
        case 'date-asc': return aTime - bTime;
        case 'color': return aColor.localeCompare(bColor);
        case 'date-desc':
        default: return bTime - aTime;
      }
    });
  }, [projectLayers, hierarchySortBy]);

  const existingFieldGroups = useMemo(() => {
    const groups = new Set<string>();
    projectLayers?.forEach(l => {
      if (l.fieldGroup && typeof l.fieldGroup === 'string' && l.fieldGroup.trim()) {
        groups.add(l.fieldGroup.trim());
      }
    });
    return Array.from(groups).sort();
  }, [projectLayers]);

  useEffect(() => {
    if (item && !isInternalSyncing) {
      setEditTitle(item.title || "")
      setEditSiteName(item.siteName || "")
      setEditFieldGroup(item.fieldGroup || "")
      setEditDescription(item.description || "") 
      setEditRole(item.role || "working")
      setEditClassification(item.classification || "")
      setEditColor(item.boundaryColor || "#2D5BFF")
      setEditCoords(item.coords || [])
      
      if (item.labelLat && item.labelLng) {
        setLabelPos({ lat: item.labelLat, lng: item.labelLng });
      } else if (item.coords?.length > 0) {
        setLabelPos(calculateCentroid(item.coords));
      }

      if (!isLockedRef.current && !hasInitializedLayers) {
        if (item.viewLat && item.viewLng && item.viewZoom) {
          const lock = { lat: item.viewLat, lng: item.viewLng, zoom: item.viewZoom };
          setLockedViewport(lock);
          setMapCenter({ ...lock, key: Date.now() });
          setMapZoom(lock.zoom);
        } else if (item.coords?.length > 0) {
          setMapCenter({ ...calculateCentroid(item.coords), key: Date.now() }); 
        }
        setHasInitializedLayers(true);
      }
    }
  }, [item, isInternalSyncing, hasInitializedLayers, activeRecordId]);

  // Auto-populate subProjectTitle when multiple layers are visible if not already typed
  useEffect(() => {
    if (visibleLayerIds.length > 1 && !subProjectTitle.trim()) {
      const candidate = item?.fieldGroup || editFieldGroup || (item?.title ? item.title.replace(/\s*(perimeter|working|plowable|obstacle).*$/i, '').trim() : "");
      if (candidate) {
        setSubProjectTitle(candidate);
      }
    }
  }, [visibleLayerIds.length, item?.fieldGroup, item?.title, editFieldGroup, subProjectTitle]);

  useEffect(() => {
    if (db && user) {
      if (visibleLayerIds.length === 1) {
        const targetId = visibleLayerIds[0];
        const target = projectLayers?.find(l => l.id === targetId);
        if (target) {
          const summaryId = `${target.siteName}_${target.title}`.replace(/[^a-zA-Z0-9]/g, '_');
          if (user.uid === 'demo-user-id') {
            const local = JSON.parse(localStorage.getItem("geo_demo_summaries") || "{}");
            if (local[summaryId]) {
              setCurrentUsage(local[summaryId].currentUsage || "");
              setManagementIntent(local[summaryId].managementIntent || "");
              setProfessionalOverview(local[summaryId].professionalOverview || "");
            }
          } else {
            getDoc(doc(db, "users", user.uid, "siteSummaries", summaryId)).then(snap => {
              if (snap.exists()) {
                const data = snap.data();
                setCurrentUsage(data.currentUsage || "");
                setManagementIntent(data.managementIntent || "");
                setProfessionalOverview(data.professionalOverview || "");
              }
            }).catch(() => {});
          }
        }
      } else if (visibleLayerIds.length > 1) {
        const candidateTitle = subProjectTitle.trim() || item?.fieldGroup || editFieldGroup || "";
        const targetSite = editSiteName.trim() || item?.siteName || "General Holding";
        if (candidateTitle) {
          const summaryId = `${targetSite}_${candidateTitle}`.replace(/[^a-zA-Z0-9]/g, '_');
          if (user.uid === 'demo-user-id') {
            const local = JSON.parse(localStorage.getItem("geo_demo_summaries") || "{}");
            if (local[summaryId]) {
              setCurrentUsage(prev => prev || local[summaryId].currentUsage || "");
              setManagementIntent(prev => prev || local[summaryId].managementIntent || "");
              setProfessionalOverview(prev => prev || local[summaryId].professionalOverview || "");
            }
          } else {
            getDoc(doc(db, "users", user.uid, "siteSummaries", summaryId)).then(snap => {
              if (snap.exists()) {
                const data = snap.data();
                setCurrentUsage(prev => prev || data.currentUsage || "");
                setManagementIntent(prev => prev || data.managementIntent || "");
                setProfessionalOverview(prev => prev || data.professionalOverview || "");
              }
            }).catch(() => {});
          }
        }
      }
    }
  }, [visibleLayerIds.length, db, user, projectLayers, subProjectTitle, item?.fieldGroup]);

  const handleUpdateRecord = async () => {
    if (!db || !user || !activeRecordId) return;
    setIsSaving(true);
    setIsInternalSyncing(true);
    try {
      let finalValue = item?.value || 0;
      if (editCoords.length > 0) {
        if (item?.type === 'area') finalValue = calculateArea(editCoords);
        else {
          let d = 0;
          for (let i = 0; i < editCoords.length - 1; i++) d += calculateDistance(editCoords[i], editCoords[i+1]);
          finalValue = d;
        }
      }

      const finalFieldGroup = subProjectTitle.trim() || editFieldGroup.trim() || item?.fieldGroup || (visibleLayerIds.length > 1 ? (editTitle.trim().replace(/\s*(perimeter|working|plowable|obstacle).*$/i, '').trim() || "Field 14") : "");

      const primaryPayload = {
        title: editTitle,
        siteName: editSiteName,
        fieldGroup: finalFieldGroup,
        description: editDescription,
        role: editRole,
        classification: editClassification,
        boundaryColor: editColor,
        coords: editCoords,
        labelLat: labelPos?.lat || null,
        labelLng: labelPos?.lng || null,
        viewLat: lockedViewport?.lat || null,
        viewLng: lockedViewport?.lng || null,
        viewZoom: lockedViewport?.zoom || null,
        value: finalValue,
        updatedAt: new Date().toISOString()
      };

      if (user.uid === 'demo-user-id') {
        const local = JSON.parse(localStorage.getItem("geo_demo_measurements") || "[]");
        let updated = local.map((m: any) => m.id === activeRecordId ? { ...m, ...primaryPayload } : m);

        // If multiple areas selected and linking as a project:
        if (visibleLayerIds.length > 1) {
          const otherIds = visibleLayerIds.filter(id => id !== activeRecordId);
          updated = updated.map((m: any) => {
            if (otherIds.includes(m.id)) {
              const otherRole = m.role || (editRole === 'perimeter' ? 'working' : 'perimeter');
              const otherColor = otherRole === 'perimeter' ? '#000000' : otherRole === 'obstacle' ? '#dc2626' : '#16a34a';
              return {
                ...m,
                fieldGroup: finalFieldGroup,
                siteName: editSiteName.trim() || m.siteName,
                role: otherRole,
                boundaryColor: m.boundaryColor || otherColor,
                updatedAt: new Date().toISOString()
              };
            }
            return m;
          });

          // Save into demo reports vault
          const allLinkedIds = [activeRecordId, ...otherIds];
          const reportId = `field_${finalFieldGroup.toLowerCase().replace(/[^a-z0-9]/g, '_')}`;
          const primarySite = editSiteName.trim() || item?.siteName || "General Holding";
          let gross = 0, working = 0, obstacle = 0;
          const reportItems = allLinkedIds.map(lid => {
            const m = updated.find((x: any) => x.id === lid) || {};
            const r = m.role || (lid === activeRecordId ? editRole : 'working');
            const val = Number(m.value) || 0;
            if (r === 'perimeter') gross += val;
            else if (r === 'working') working += val;
            else if (r === 'obstacle') obstacle += val;
            return {
              id: lid,
              title: m.title || "Parcel",
              siteName: primarySite,
              fieldGroup: finalFieldGroup,
              role: r,
              classification: m.classification || "Arable",
              value: val,
              type: m.type || "area",
              boundaryColor: m.boundaryColor || '#16a34a',
              coords: m.coords || [],
              description: m.description || "",
              imageUrl: m.imageUrl || "",
              fieldPhotoUrl: m.fieldPhotoUrl || "",
              aiInsight: m.aiInsight || ""
            };
          });
          const net = working > 0 ? Math.max(0, working - obstacle) : Math.max(0, gross - obstacle);
          const baseline = gross > 0 ? gross : working;
          const efficiency = baseline > 0 ? (net / baseline) * 100 : 0;
          const reportData = {
            id: reportId,
            reportTitle: `${finalFieldGroup} Cadastral Field Audit`,
            siteName: primarySite,
            fieldGroup: finalFieldGroup,
            currentUsage: currentUsage || "Unified Agricultural Field Complex",
            managementIntent: managementIntent || "Precision Boundary & Workable Zone Management",
            professionalOverview: professionalOverview || `Comprehensive multi-component field audit for ${finalFieldGroup}.`,
            timestamp: new Date().toISOString(),
            auditData: { gross, working, obstacle, net, efficiency, siteCount: 1, totalComponents: allLinkedIds.length },
            projectNames: [primarySite],
            holdings: [{ name: primarySite, gross, working, obstacle, net, efficiency, items: reportItems }]
          };
          const localReports = JSON.parse(localStorage.getItem("geo_demo_reports") || "[]");
          const existingIdx = localReports.findIndex((r: any) => r.id === reportId || r.fieldGroup === finalFieldGroup);
          if (existingIdx >= 0) localReports[existingIdx] = { ...localReports[existingIdx], ...reportData };
          else localReports.unshift(reportData);
          localStorage.setItem("geo_demo_reports", JSON.stringify(localReports));
        }
        localStorage.setItem("geo_demo_measurements", JSON.stringify(updated));
      } else {
        await updateDoc(doc(db, "users", user.uid, "measurements", activeRecordId), primaryPayload);

        // If multiple areas selected in Project Hierarchy and linking as a project:
        if (visibleLayerIds.length > 1) {
          const otherIds = visibleLayerIds.filter(id => id !== activeRecordId);
          if (otherIds.length > 0) {
            await Promise.all(
              otherIds.map(otherId => {
                const otherLayer = projectLayers?.find(l => l.id === otherId);
                const otherRole = otherLayer?.role || (editRole === 'perimeter' ? 'working' : 'perimeter');
                const otherColor = otherRole === 'perimeter' ? '#000000' : otherRole === 'obstacle' ? '#dc2626' : '#16a34a';
                return updateDoc(doc(db, "users", user.uid, "measurements", otherId), {
                  fieldGroup: finalFieldGroup,
                  siteName: editSiteName.trim() || otherLayer?.siteName || "General",
                  role: otherRole,
                  boundaryColor: otherLayer?.boundaryColor || otherColor,
                  updatedAt: new Date().toISOString()
                });
              })
            );
          }

          // Archive into Firestore siteReports collection
          const allLinkedIds = [activeRecordId, ...otherIds];
          const reportId = `field_${finalFieldGroup.toLowerCase().replace(/[^a-z0-9]/g, '_')}`;
          const primarySite = editSiteName.trim() || item?.siteName || "General Holding";
          let gross = 0, working = 0, obstacle = 0;
          const reportItems = allLinkedIds.map(lid => {
            if (lid === activeRecordId) {
              const r = editRole || 'perimeter';
              if (r === 'perimeter') gross += finalValue;
              else if (r === 'working') working += finalValue;
              else if (r === 'obstacle') obstacle += finalValue;
              return {
                id: activeRecordId,
                title: editTitle.trim() || item?.title || "Parcel",
                siteName: primarySite,
                fieldGroup: finalFieldGroup,
                role: r,
                classification: editClassification || item?.classification || "Arable",
                value: finalValue,
                type: item?.type || "area",
                boundaryColor: editColor || (r === 'perimeter' ? '#000000' : r === 'obstacle' ? '#dc2626' : '#16a34a'),
                coords: editCoords.length > 0 ? editCoords : (item?.coords || []),
                description: editDescription || item?.description || "",
                imageUrl: item?.imageUrl || "",
                fieldPhotoUrl: item?.fieldPhotoUrl || "",
                aiInsight: item?.aiInsight || ""
              };
            } else {
              const otherLayer = projectLayers?.find(l => l.id === lid);
              const r = otherLayer?.role || (editRole === 'perimeter' ? 'working' : 'perimeter');
              const val = Number(otherLayer?.value) || 0;
              if (r === 'perimeter') gross += val;
              else if (r === 'working') working += val;
              else if (r === 'obstacle') obstacle += val;
              return {
                id: lid,
                title: otherLayer?.title || "Parcel",
                siteName: primarySite,
                fieldGroup: finalFieldGroup,
                role: r,
                classification: otherLayer?.classification || "Arable",
                value: val,
                type: otherLayer?.type || "area",
                boundaryColor: otherLayer?.boundaryColor || (r === 'perimeter' ? '#000000' : r === 'obstacle' ? '#dc2626' : '#16a34a'),
                coords: otherLayer?.coords || [],
                description: otherLayer?.description || "",
                imageUrl: otherLayer?.imageUrl || "",
                fieldPhotoUrl: otherLayer?.fieldPhotoUrl || "",
                aiInsight: otherLayer?.aiInsight || ""
              };
            }
          });
          const net = working > 0 ? Math.max(0, working - obstacle) : Math.max(0, gross - obstacle);
          const baseline = gross > 0 ? gross : working;
          const efficiency = baseline > 0 ? (net / baseline) * 100 : 0;
          const reportData = {
            id: reportId,
            reportTitle: `${finalFieldGroup} Cadastral Field Audit`,
            siteName: primarySite,
            fieldGroup: finalFieldGroup,
            currentUsage: currentUsage || "Unified Agricultural Field Complex",
            managementIntent: managementIntent || "Precision Boundary & Workable Zone Management",
            professionalOverview: professionalOverview || `Comprehensive multi-component field audit for ${finalFieldGroup}.`,
            timestamp: serverTimestamp(),
            auditData: { gross, working, obstacle, net, efficiency, siteCount: 1, totalComponents: allLinkedIds.length },
            projectNames: [primarySite],
            holdings: [{ name: primarySite, gross, working, obstacle, net, efficiency, items: reportItems }]
          };

          await setDoc(doc(db, "users", user.uid, "siteReports", reportId), reportData, { merge: true });
        }
      }

      if (visibleLayerIds.length > 1) {
        toast({ 
          title: "Project & Record Finalized!", 
          description: `Linked ${visibleLayerIds.length} areas together into project "${finalFieldGroup}" and saved to Reports Vault.` 
        });
        setIsLinkingMode(false);
      } else {
        toast({ title: "Record Saved" });
      }

      setIsManualMode(false);
    } finally { 
      setIsSaving(false); 
      setTimeout(() => setIsInternalSyncing(false), 800);
    }
  };

  const handleLabelMove = async (recordId: string, coord: Coordinate) => {
    if (!db || !user) return;
    setIsInternalSyncing(true);
    if (activeRecordId !== recordId) setActiveRecordId(recordId);
    setLabelPos(coord);
    const rRef = doc(db, "users", user.uid, "measurements", recordId);
    updateDoc(rRef, {
      labelLat: coord.lat,
      labelLng: coord.lng,
      updatedAt: new Date().toISOString()
    }).then(() => {
       setTimeout(() => { setIsInternalSyncing(false); }, 800);
    }).catch(() => { setIsInternalSyncing(false); });
  };

  const handleSaveSummary = async (showToast = true) => {
    if (!db || !user || !item) return;

    if (visibleLayerIds.length > 1 && !subProjectTitle.trim()) {
      toast({ variant: "destructive", title: "Title Required", description: "Audit summaries require a linked category title." });
      return;
    }

    setIsSavingSummary(true);
    try {
      const viewportData = lockedViewport ? { viewLat: lockedViewport.lat, viewLng: lockedViewport.lng, viewZoom: lockedViewport.zoom } : {};

      if (visibleLayerIds.length === 1) {
        const targetId = visibleLayerIds[0];
        const target = projectLayers?.find(l => l.id === targetId);
        if (target) {
          const summaryId = `${target.siteName}_${target.title}`.replace(/[^a-zA-Z0-9]/g, '_');
          if (user.uid === 'demo-user-id') {
            const local = JSON.parse(localStorage.getItem("geo_demo_summaries") || "{}");
            local[summaryId] = {
              siteName: target.siteName, title: target.title,
              currentUsage, managementIntent, professionalOverview,
              updatedAt: new Date().toISOString()
            };
            localStorage.setItem("geo_demo_summaries", JSON.stringify(local));
          } else {
            await setDoc(doc(db, "users", user.uid, "siteSummaries", summaryId), {
              siteName: target.siteName, title: target.title,
              currentUsage, managementIntent, professionalOverview,
              updatedAt: new Date().toISOString()
            }, { merge: true });
            
            if (lockedViewport) {
               await updateDoc(doc(db, "users", user.uid, "measurements", targetId), viewportData);
            }
          }
          if (showToast) toast({ title: "Site Profile Updated" });
        }
      } else if (visibleLayerIds.length > 1) {
        // Multi-Layer Linked Project Audit Commit
        const targetTitle = subProjectTitle.trim() || editFieldGroup.trim() || item.fieldGroup || (item.title ? item.title.replace(/\s*(perimeter|working|plowable|obstacle).*$/i, '').trim() : "Field 14");
        const primarySite = editSiteName.trim() || item.siteName || "General Holding";
        const summaryId = `${primarySite}_${targetTitle}`.replace(/[^a-zA-Z0-9]/g, '_');
        const reportId = `field_${targetTitle.toLowerCase().replace(/[^a-z0-9]/g, '_')}`;

        // 1. Save summary document
        if (user.uid === 'demo-user-id') {
          const local = JSON.parse(localStorage.getItem("geo_demo_summaries") || "{}");
          local[summaryId] = {
            siteName: primarySite, title: targetTitle,
            currentUsage, managementIntent, professionalOverview,
            updatedAt: new Date().toISOString()
          };
          localStorage.setItem("geo_demo_summaries", JSON.stringify(local));
        } else {
          await setDoc(doc(db, "users", user.uid, "siteSummaries", summaryId), {
            siteName: primarySite, title: targetTitle,
            currentUsage, managementIntent, professionalOverview,
            updatedAt: new Date().toISOString()
          }, { merge: true });
        }

        // 2. Build and archive Report to siteReports
        const allLinkedIds = Array.from(new Set([activeRecordId, ...visibleLayerIds]));
        let gross = 0, working = 0, obstacle = 0;
        const reportItems = allLinkedIds.map(lid => {
          if (lid === activeRecordId) {
            const r = editRole || 'perimeter';
            const val = editCoords.length > 0 && item?.type === 'area' ? calculateArea(editCoords) : (Number(item?.value) || 0);
            if (r === 'perimeter') gross += val;
            else if (r === 'working') working += val;
            else if (r === 'obstacle') obstacle += val;
            return {
              id: activeRecordId,
              title: editTitle.trim() || item?.title || "Parcel",
              siteName: primarySite,
              fieldGroup: targetTitle,
              role: r,
              classification: editClassification || item?.classification || "Arable",
              value: val,
              type: item?.type || "area",
              boundaryColor: editColor || (r === 'perimeter' ? '#000000' : r === 'obstacle' ? '#dc2626' : '#16a34a'),
              coords: editCoords.length > 0 ? editCoords : (item?.coords || []),
              description: editDescription || item?.description || "",
              imageUrl: item?.imageUrl || "",
              fieldPhotoUrl: item?.fieldPhotoUrl || "",
              aiInsight: item?.aiInsight || ""
            };
          } else {
            const otherLayer = projectLayers?.find(l => l.id === lid);
            const r = otherLayer?.role || (editRole === 'perimeter' ? 'working' : 'perimeter');
            const val = Number(otherLayer?.value) || 0;
            if (r === 'perimeter') gross += val;
            else if (r === 'working') working += val;
            else if (r === 'obstacle') obstacle += val;
            return {
              id: lid,
              title: otherLayer?.title || "Parcel",
              siteName: primarySite,
              fieldGroup: targetTitle,
              role: r,
              classification: otherLayer?.classification || "Arable",
              value: val,
              type: otherLayer?.type || "area",
              boundaryColor: otherLayer?.boundaryColor || (r === 'perimeter' ? '#000000' : r === 'obstacle' ? '#dc2626' : '#16a34a'),
              coords: otherLayer?.coords || [],
              description: otherLayer?.description || "",
              imageUrl: otherLayer?.imageUrl || "",
              fieldPhotoUrl: otherLayer?.fieldPhotoUrl || "",
              aiInsight: otherLayer?.aiInsight || ""
            };
          }
        });

        const net = working > 0 ? Math.max(0, working - obstacle) : Math.max(0, gross - obstacle);
        const baseline = gross > 0 ? gross : working;
        const efficiency = baseline > 0 ? (net / baseline) * 100 : 0;

        const reportData = {
          id: reportId,
          reportTitle: `${targetTitle} Cadastral Field Audit`,
          siteName: primarySite,
          fieldGroup: targetTitle,
          currentUsage: currentUsage || "Unified Agricultural Field Complex",
          managementIntent: managementIntent || "Precision Boundary & Workable Zone Management",
          professionalOverview: professionalOverview || `Comprehensive multi-component field audit for ${targetTitle}.`,
          timestamp: user.uid === 'demo-user-id' ? new Date().toISOString() : serverTimestamp(),
          auditData: { gross, working, obstacle, net, efficiency, siteCount: 1, totalComponents: allLinkedIds.length },
          projectNames: [primarySite],
          holdings: [{ name: primarySite, gross, working, obstacle, net, efficiency, items: reportItems }]
        };

        if (user.uid === 'demo-user-id') {
          const localReports = JSON.parse(localStorage.getItem("geo_demo_reports") || "[]");
          const existingIdx = localReports.findIndex((r: any) => r.id === reportId || r.fieldGroup === targetTitle);
          if (existingIdx >= 0) localReports[existingIdx] = { ...localReports[existingIdx], ...reportData };
          else localReports.unshift(reportData);
          localStorage.setItem("geo_demo_reports", JSON.stringify(localReports));

          const localMeas = JSON.parse(localStorage.getItem("geo_demo_measurements") || "[]");
          const updatedMeas = localMeas.map((m: any) => allLinkedIds.includes(m.id) ? { ...m, fieldGroup: targetTitle, updatedAt: new Date().toISOString() } : m);
          localStorage.setItem("geo_demo_measurements", JSON.stringify(updatedMeas));
        } else {
          await setDoc(doc(db, "users", user.uid, "siteReports", reportId), reportData, { merge: true });

          await Promise.all(
            allLinkedIds.map(lid => {
              const otherLayer = projectLayers?.find(l => l.id === lid);
              const otherRole = lid === activeRecordId ? editRole : (otherLayer?.role || (editRole === 'perimeter' ? 'working' : 'perimeter'));
              const otherColor = lid === activeRecordId ? editColor : (otherRole === 'perimeter' ? '#000000' : otherRole === 'obstacle' ? '#dc2626' : '#16a34a');
              return updateDoc(doc(db, "users", user.uid, "measurements", lid), {
                fieldGroup: targetTitle,
                siteName: primarySite,
                role: otherRole,
                boundaryColor: otherColor,
                updatedAt: new Date().toISOString()
              });
            })
          );
        }

        setEditFieldGroup(targetTitle);
        if (showToast) {
          toast({ 
            title: "Site Profile & Report Archived!", 
            description: `Saved "${targetTitle}" (${allLinkedIds.length} areas) to Reports Vault.` 
          });
        }
      }
    } finally { setIsSavingSummary(false); }
  };

  const handleGenerateOverview = async () => {
    if (!item) return;
    setIsGenerating(true);
    try {
      const res = await generateSiteOverview({
        siteName: subProjectTitle || item.siteName || "This Site",
        totalArea: formatArea(visibleAudit.net, 'acres'), efficiency: visibleAudit.efficiency,
        currentUsage, managementIntent,
        layerDetails: visibleAudit.items.map(l => `${l.title} (${l.role})`)
      });
      setProfessionalOverview(res.professionalOverview);
    } finally { setIsGenerating(false); }
  };

  const toggleLayer = (layerId: string) => {
    setVisibleLayerIds(prev => {
      const isVisible = prev.includes(layerId);
      const next = isVisible ? prev.filter(lid => lid !== layerId) : [...prev, layerId];
      if (isVisible && layerId === activeRecordId && next.length > 0) {
        setActiveRecordId(next[next.length - 1]);
      }
      return next;
    });
  };

  const selectActiveRecord = (recordId: string) => {
    setActiveRecordId(recordId);
    if (!visibleLayerIds.includes(recordId)) setVisibleLayerIds(prev => [...prev, recordId]);
  };

  const handleLockView = () => {
    if (isViewLocked) {
      setIsViewLocked(false);
      toast({ 
        title: "Map View Unlocked", 
        description: "You can now pan and zoom the map freely." 
      });
    } else {
      setIsViewLocked(true);
      const current = liveViewport || (mapCenter ? { lat: mapCenter.lat, lng: mapCenter.lng, zoom: mapZoom } : null);
      if (current) {
        setLockedViewport(current);
      }
      toast({ 
        title: "Map View Locked", 
        description: "Position and zoom are frozen. Click Unlock View to navigate." 
      });
    }
  };

  const handleRecenter = () => {
    if (lockedViewport) {
      setMapCenter({ lat: lockedViewport.lat, lng: lockedViewport.lng, key: Date.now() });
      setMapZoom(lockedViewport.zoom);
      toast({ title: "Restored Locked View" });
    } else {
      const center = calculateCentroid(visibleAudit.items.flatMap(i => i.coords));
      setMapCenter({ ...center, key: Date.now() });
      toast({ title: "Auto-Fit View" });
    }
  };

  const computeCropBox = (
    start: { x: number; y: number },
    curX: number,
    curY: number,
    rectWidth: number,
    rectHeight: number,
    lockFourThree: boolean
  ) => {
    const clampedX = Math.max(0, Math.min(rectWidth, curX));
    const clampedY = Math.max(0, Math.min(rectHeight, curY));

    if (!lockFourThree) {
      return {
        x: Math.min(start.x, clampedX),
        y: Math.min(start.y, clampedY),
        width: Math.abs(clampedX - start.x),
        height: Math.abs(clampedY - start.y),
      };
    }

    const dx = clampedX - start.x;
    const dy = clampedY - start.y;
    const signX = dx >= 0 ? 1 : -1;
    const signY = dy >= 0 ? 1 : -1;
    const maxW = signX > 0 ? rectWidth - start.x : start.x;
    const maxH = signY > 0 ? rectHeight - start.y : start.y;

    let width = Math.max(Math.abs(dx), Math.abs(dy) * (4 / 3));
    let height = width * (3 / 4);

    if (width > maxW) {
      width = maxW;
      height = width * (3 / 4);
    }
    if (height > maxH) {
      height = maxH;
      width = height * (4 / 3);
    }

    return {
      x: signX > 0 ? start.x : start.x - width,
      y: signY > 0 ? start.y : start.y - height,
      width,
      height,
    };
  };

  const handleCaptureStandardFullView = () => {
    if (!mapContainerRef.current) return;
    if (!lockCropAspect) {
      handleSaveCoverImage(null);
      return;
    }
    const rect = mapContainerRef.current.getBoundingClientRect();
    const targetAspect = 4 / 3;
    let width = rect.width;
    let height = width / targetAspect;
    if (height > rect.height) {
      height = rect.height;
      width = height * targetAspect;
    }
    const x = (rect.width - width) / 2;
    const y = (rect.height - height) / 2;
    handleSaveCoverImage({ x, y, width, height });
  };

  const handleSaveCoverImage = async (useCrop?: { x: number; y: number; width: number; height: number } | null) => {
    if (!mapContainerRef.current || !user || !activeRecordId) return;
    setIsSavingCover(true);
    setIsCroppingCover(false);
    setCropBox(null);
    setCropStart(null);

    try {
      // Allow DOM to repaint without crop overlay before capturing
      await new Promise(resolve => setTimeout(resolve, 120));

      const dataUrl = await captureCleanMapSnapshot(mapContainerRef.current, {
        quality: 0.9,
        pixelRatio: 2,
        format: "jpeg",
        cropRect: useCrop || undefined,
      });

      let finalImageUrl = dataUrl;

      if (user.uid !== 'demo-user-id' && storage) {
        try {
          const sRef = storageRef(storage, `users/${user.uid}/measurements/${activeRecordId}_cover_${Date.now()}.jpg`);
          await uploadString(sRef, dataUrl, 'data_url');
          finalImageUrl = await getDownloadURL(sRef);
        } catch (uploadErr) {
          console.warn("Storage upload failed, storing compressed cover image directly:", uploadErr);
        }
      }

      if (user.uid === 'demo-user-id') {
        const local = JSON.parse(localStorage.getItem("geo_demo_measurements") || "[]");
        const updated = local.map((m: any) =>
          m.id === activeRecordId ? { ...m, imageUrl: finalImageUrl, updatedAt: new Date().toISOString() } : m
        );
        localStorage.setItem("geo_demo_measurements", JSON.stringify(updated));

        if (visibleLayerIds.length > 1) {
          const groupName = subProjectTitle.trim() || editFieldGroup.trim() || item?.fieldGroup || "";
          const reportId = groupName ? `field_${groupName.toLowerCase().replace(/[^a-z0-9]/g, '_')}` : "";
          const localReports = JSON.parse(localStorage.getItem("geo_demo_reports") || "[]");
          const updatedReports = localReports.map((r: any) =>
            (reportId && r.id === reportId) || (groupName && r.fieldGroup === groupName) || (item?.siteName && r.siteName === item.siteName)
              ? { ...r, mapSnapshotUrl: finalImageUrl }
              : r
          );
          localStorage.setItem("geo_demo_reports", JSON.stringify(updatedReports));
        }
      } else if (db) {
        await updateDoc(doc(db, "users", user.uid, "measurements", activeRecordId), {
          imageUrl: finalImageUrl,
          updatedAt: new Date().toISOString(),
        });

        // If multi-layer overview, also save as overview cover image on matching siteReport
        if (visibleLayerIds.length > 1) {
          const groupName = subProjectTitle.trim() || editFieldGroup.trim() || item?.fieldGroup || "";
          if (groupName) {
            const reportId = `field_${groupName.toLowerCase().replace(/[^a-z0-9]/g, '_')}`;
            await setDoc(doc(db, "users", user.uid, "siteReports", reportId), {
              mapSnapshotUrl: finalImageUrl,
            }, { merge: true }).catch(() => {});
          }
        }
      }

      setReportImage(finalImageUrl);
      toast({
        title: "Cover & Report Image Saved!",
        description: visibleLayerIds.length > 1
          ? "Saved as the cover thumbnail in Survey History and the overview plate for printable reports."
          : "Updated the cover thumbnail in Survey History and individual parcel image in all reports.",
      });
    } catch (e: any) {
      toast({
        variant: "destructive",
        title: "Cover Capture Failed",
        description: e?.message || "Could not capture cover image.",
      });
    } finally {
      setIsSavingCover(false);
    }
  };

  if (loading) return <div className="flex-1 flex items-center justify-center min-h-[60vh]"><Loader2 className="h-8 w-8 animate-spin text-primary" /></div>

  if (!item) {
    return (
      <div className="flex-1 flex flex-col items-center justify-center p-8 text-center min-h-[70vh] space-y-6">
        <div className="h-20 w-20 bg-muted/40 rounded-3xl flex items-center justify-center text-muted-foreground">
          <AlertTriangle className="h-10 w-10 text-primary opacity-60" />
        </div>
        <div className="space-y-2 max-w-md">
          <h2 className="text-xl font-black uppercase tracking-tight">Record Not Found</h2>
          <p className="text-sm text-muted-foreground font-medium">This record may have been deleted, moved, or exists as an audit dossier in your reports vault.</p>
        </div>
        <div className="flex items-center gap-3">
          <Button variant="outline" className="rounded-xl font-bold h-11 px-5" onClick={() => router.push("/history")}>
            <ChevronLeft className="h-4 w-4 mr-2" /> Return to History
          </Button>
          <Button className="rounded-xl font-bold h-11 px-5" onClick={() => router.push("/reports")}>
            <Archive className="h-4 w-4 mr-2" /> Open Reports Vault
          </Button>
        </div>
      </div>
    );
  }

  const classifications = ["Arable Land", "Pasture", "Silage", "Wheat", "Barley", "Woodland", "Water Body", "Building Footprint", "Access Road", "Development Site", "Commercial Unit", "Car Parking", "Other"];

  return (
    <div className={cn("flex-1 bg-background overflow-auto flex flex-col relative pb-20", isFullScreen && "fixed inset-0 z-[100] h-screen w-screen bg-background")}>
      <header className="p-4 flex items-center justify-between border-b bg-background/90 backdrop-blur-xl z-[110] print:hidden">
        <div className="flex items-center gap-3">
          <button onClick={() => router.push("/history")} className="h-10 w-10 flex items-center justify-center rounded-full hover:bg-muted transition-colors"><ChevronLeft className="h-5 w-5" /></button>
          <div className="flex flex-col">
             <div className="flex items-center gap-2">
                <Landmark className="h-3.5 w-3.5 text-primary" />
                <span className="font-black text-[10px] uppercase tracking-widest text-primary">{item.siteName}</span>
                {item.fieldGroup && (
                  <Badge className="bg-primary text-white font-black text-[8px] uppercase tracking-wider px-2 py-0.5 gap-1">
                    <LinkIcon className="h-2.5 w-2.5" /> {item.fieldGroup}
                  </Badge>
                )}
             </div>
             <h1 className="font-black text-xl tracking-tight leading-tight uppercase">{item.title}</h1>
          </div>
        </div>
        <div className="flex items-center gap-2">
           <Button
             variant={isCroppingCover ? "default" : "outline"}
             className="rounded-xl h-10 gap-2 font-black uppercase text-[10px]"
             onClick={() => {
               setIsCroppingCover(prev => !prev);
               setCropBox(null);
               setCropStart(null);
             }}
             disabled={isSavingCover || showReportPreview}
           >
             {isSavingCover ? <Loader2 className="h-4 w-4 animate-spin" /> : <Crop className="h-4 w-4" />}
             {isCroppingCover ? "Cancel Frame" : "Set Cover Image"}
           </Button>
           <Button variant={isManualMode ? "default" : "outline"} className="rounded-xl h-10 gap-2 font-black uppercase text-[10px]" onClick={() => setIsManualMode(!isManualMode)}><Pencil className="h-4 w-4" /> {isManualMode ? "Exit Edit" : "Precision Edit"}</Button>
           <Button variant={showReportPreview ? "default" : "outline"} className="rounded-xl h-10 gap-2 font-black uppercase text-[10px]" onClick={async () => {
              if (!showReportPreview && mapContainerRef.current) {
                setIsCapturingReport(true);
                if (lockedViewport) {
                  setMapCenter({ ...lockedViewport, key: Date.now() });
                  setMapZoom(lockedViewport.zoom);
                  await new Promise(resolve => setTimeout(resolve, 800));
                }
                const dataUrl = await captureCleanMapSnapshot(mapContainerRef.current, { quality: 1, pixelRatio: 2 });
                setReportImage(dataUrl);
                setShowReportPreview(true);
                setIsCapturingReport(false);
              } else {
                setShowReportPreview(false);
              }
           }} disabled={isCapturingReport}>
             {isCapturingReport ? <Loader2 className="h-4 w-4 animate-spin" /> : <Layout className="h-4 w-4" />}
             {showReportPreview ? "Hide Report" : "Generate Report"}
           </Button>
           <Button variant="outline" size="icon" className="rounded-xl h-10 w-10" onClick={() => setIsFullScreen(!isFullScreen)}>{isFullScreen ? <Minimize2 className="h-4 w-4" /> : <Maximize2 className="h-4 w-4" />}</Button>
        </div>
      </header>

      <div className="flex-1 relative">
        {!showReportPreview ? (
          <main className="flex-1 flex flex-col">
             <div className={cn("relative w-full aspect-[21/9] min-h-[600px] bg-muted border-b overflow-hidden", isFullScreen && "fixed inset-0 z-[100] h-screen w-screen")}>
                <div className="absolute inset-0" ref={mapContainerRef}>
                   <InteractiveMap 
                     activeRecordId={activeRecordId} centerPos={mapCenter} coords={visibleLayerIds.includes(activeRecordId) ? editCoords : []} 
                     mode={item.type} mapType={mapType} zoom={mapZoom} onZoomChange={setMapZoom} 
                     showHistory={true} historyOverlays={projectLayers || []} visibleLayerIds={visibleLayerIds} 
                     pinColor={editColor} isManualMode={isManualMode} showLabels={showLabels} isLocked={isViewLocked}
                     onMarkerMove={(i, c) => setEditCoords(prev => { const n = [...prev]; n[i] = c; return n; })}
                     onMarkerDelete={(i) => setEditCoords(prev => prev.filter((_, idx) => idx !== i))}
                     onVertexInsert={(i, c) => setEditCoords(prev => { const n = [...prev]; n.splice(i, 0, c); return n; })}
                     onLabelMove={handleLabelMove} labelPos={labelPos} onRecordClick={(rid) => selectActiveRecord(rid)}
                     onViewportChange={(lat, lng, zoom) => setLiveViewport({ lat, lng, zoom })}
                   />
                </div>
                <div className="absolute top-6 right-6 z-[500] pointer-events-none flex flex-col items-end gap-2">
                   <Button variant={lockedViewport ? "default" : "secondary"} size="icon" className="h-12 w-12 rounded-2xl shadow-2xl backdrop-blur-md pointer-events-auto" onClick={handleRecenter} title={lockedViewport ? "Recenter to Lock" : "Auto-Fit"}>
                      <Target className={cn("h-6 w-6", lockedViewport && "text-primary-foreground")} />
                   </Button>
                   <Button 
                      variant={isViewLocked ? "default" : "secondary"} 
                      size="icon" 
                      className={cn(
                        "h-12 w-12 rounded-2xl shadow-2xl backdrop-blur-md pointer-events-auto transition-all",
                        isViewLocked ? "bg-primary text-white ring-4 ring-primary/30" : "bg-background/90 text-foreground hover:bg-background"
                      )} 
                      onClick={handleLockView} 
                      title={isViewLocked ? "Unlock View (Allow Pan & Zoom)" : "Lock Current Map View (Freeze Position)"}
                   >
                      {isViewLocked ? <Lock className="h-6 w-6 text-white" /> : <Unlock className="h-6 w-6" />}
                   </Button>
                   <div className="h-2" />
                   <Button variant={showLabels ? "default" : "secondary"} size="icon" className="h-12 w-12 rounded-2xl shadow-2xl backdrop-blur-md pointer-events-auto" onClick={() => setShowLabels(!showLabels)} title="Toggle Labels"><Type className="h-6 w-6" /></Button>
                   <Button variant="secondary" size="icon" className="h-12 w-12 rounded-2xl shadow-2xl backdrop-blur-md pointer-events-auto" onClick={() => setMapType(mapType === 'satellite' ? 'terrain' : 'satellite')} title="Switch Satellite / Map">{mapType === 'satellite' ? <Layers className="h-6 w-6" /> : <ImageIcon className="h-6 w-6" />}</Button>
                   <Button
                     variant={isCroppingCover ? "default" : "secondary"}
                     size="icon"
                     className={cn(
                       "h-12 w-12 rounded-2xl shadow-2xl backdrop-blur-md pointer-events-auto",
                       isCroppingCover && "bg-primary text-white ring-4 ring-primary/30"
                     )}
                     onClick={() => {
                       setIsCroppingCover(prev => !prev);
                       setCropBox(null);
                       setCropStart(null);
                     }}
                     disabled={isSavingCover}
                     title="Highlight Area for Cover & Report Image"
                   >
                     {isSavingCover ? <Loader2 className="h-6 w-6 animate-spin" /> : <Crop className="h-6 w-6" />}
                   </Button>
                </div>

                {/* INTERACTIVE COVER / REPORT IMAGE HIGHLIGHT & CROP OVERLAY */}
                {isCroppingCover && (
                  <div
                    className="absolute inset-0 z-[560] cursor-crosshair select-none touch-none"
                    style={{ backgroundColor: cropBox ? "transparent" : "rgba(0, 0, 0, 0.35)" }}
                    onMouseDown={(e) => {
                      if ((e.target as HTMLElement).closest("button")) return;
                      const rect = e.currentTarget.getBoundingClientRect();
                      const x = e.clientX - rect.left;
                      const y = e.clientY - rect.top;
                      setCropStart({ x, y });
                      setCropBox({ x, y, width: 0, height: 0 });
                    }}
                    onMouseMove={(e) => {
                      if (!cropStart) return;
                      const rect = e.currentTarget.getBoundingClientRect();
                      setCropBox(
                        computeCropBox(
                          cropStart,
                          e.clientX - rect.left,
                          e.clientY - rect.top,
                          rect.width,
                          rect.height,
                          lockCropAspect
                        )
                      );
                    }}
                    onMouseUp={() => {
                      setCropStart(null);
                    }}
                    onTouchStart={(e) => {
                      if ((e.target as HTMLElement).closest("button")) return;
                      const t = e.touches[0];
                      const rect = e.currentTarget.getBoundingClientRect();
                      const x = t.clientX - rect.left;
                      const y = t.clientY - rect.top;
                      setCropStart({ x, y });
                      setCropBox({ x, y, width: 0, height: 0 });
                    }}
                    onTouchMove={(e) => {
                      if (!cropStart) return;
                      const t = e.touches[0];
                      const rect = e.currentTarget.getBoundingClientRect();
                      setCropBox(
                        computeCropBox(
                          cropStart,
                          t.clientX - rect.left,
                          t.clientY - rect.top,
                          rect.width,
                          rect.height,
                          lockCropAspect
                        )
                      );
                    }}
                    onTouchEnd={() => {
                      setCropStart(null);
                    }}
                  >
                    {/* Top Instruction Bar */}
                    <div className="absolute top-4 left-1/2 -translate-x-1/2 z-[580] flex flex-wrap items-center justify-center gap-2 bg-slate-950/95 text-white px-4 py-2.5 rounded-2xl shadow-2xl border border-white/15 backdrop-blur-md">
                      <Crop className="h-4 w-4 text-primary shrink-0" />
                      <span className="text-[11px] font-black uppercase tracking-wider whitespace-nowrap">
                        Drag to highlight cover area
                      </span>
                      <div className="h-4 w-px bg-white/20 mx-0.5" />
                      <Button
                        size="sm"
                        variant={lockCropAspect ? "default" : "secondary"}
                        className={cn(
                          "h-7 rounded-lg text-[10px] font-black uppercase gap-1",
                          lockCropAspect ? "bg-emerald-600 hover:bg-emerald-700 text-white" : "bg-white/10 text-white hover:bg-white/20"
                        )}
                        onClick={() => {
                          setLockCropAspect(prev => !prev);
                          setCropBox(null);
                          setCropStart(null);
                        }}
                        title="Toggle locked 4:3 standard report ratio vs freeform"
                      >
                        {lockCropAspect ? <Lock className="h-3 w-3" /> : <Unlock className="h-3 w-3" />}
                        {lockCropAspect ? "4:3 Standard" : "Freeform"}
                      </Button>
                      <Button
                        size="sm"
                        className="h-7 rounded-lg text-[10px] font-black uppercase bg-primary text-white hover:bg-primary/90 gap-1.5"
                        onClick={handleCaptureStandardFullView}
                        disabled={isSavingCover}
                      >
                        <Camera className="h-3.5 w-3.5" /> {lockCropAspect ? "Capture 4:3 Center" : "Capture Full View"}
                      </Button>
                      <Button
                        size="sm"
                        variant="ghost"
                        className="h-7 rounded-lg text-[10px] font-black uppercase text-white/70 hover:text-white hover:bg-white/10"
                        onClick={() => {
                          setIsCroppingCover(false);
                          setCropBox(null);
                          setCropStart(null);
                        }}
                      >
                        Cancel
                      </Button>
                    </div>

                    {/* Highlighted Selection Rectangle */}
                    {cropBox && cropBox.width > 4 && cropBox.height > 4 && (
                      <div
                        className="absolute border-2 border-primary rounded-lg pointer-events-none"
                        style={{
                          left: cropBox.x,
                          top: cropBox.y,
                          width: cropBox.width,
                          height: cropBox.height,
                          boxShadow: "0 0 0 9999px rgba(0, 0, 0, 0.58)",
                        }}
                      >
                        <div className="absolute -top-6 left-0 bg-primary text-white text-[9px] font-black uppercase px-2 py-0.5 rounded shadow whitespace-nowrap">
                          {lockCropAspect ? "4:3 Standard" : "Freeform"} ({Math.round(cropBox.width)} × {Math.round(cropBox.height)})
                        </div>
                      </div>
                    )}

                    {/* Confirm Action Bar after Drag */}
                    {cropBox && !cropStart && cropBox.width >= 30 && cropBox.height >= 30 && (
                      <div
                        className="absolute z-[590] flex items-center gap-2 bg-slate-950/95 text-white p-2 rounded-xl shadow-2xl border border-primary/50"
                        style={{
                          left: Math.max(12, cropBox.x),
                          top: Math.min(cropBox.y + cropBox.height + 10, 520),
                        }}
                      >
                        <Button
                          size="sm"
                          className="h-8 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-[10px] font-black uppercase gap-1.5"
                          onClick={() => handleSaveCoverImage(cropBox)}
                          disabled={isSavingCover}
                        >
                          <CheckCircle2 className="h-3.5 w-3.5" /> Save as Cover &amp; Report Image
                        </Button>
                        <Button
                          size="sm"
                          variant="secondary"
                          className="h-8 rounded-lg text-[10px] font-black uppercase"
                          onClick={() => {
                            setCropBox(null);
                            setCropStart(null);
                          }}
                        >
                          Redraw
                        </Button>
                      </div>
                    )}
                  </div>
                )}
                {isViewLocked && (
                  <div className="absolute top-6 left-6 z-[500] pointer-events-none animate-in fade-in zoom-in-95 duration-200">
                     <Badge className="bg-primary/95 text-white backdrop-blur-md border-2 border-white/20 px-4 py-2 font-black uppercase text-[10px] tracking-widest flex items-center gap-2 shadow-2xl">
                        <Lock className="h-3.5 w-3.5" /> View Locked (Frozen)
                     </Badge>
                  </div>
                )}
             </div>

             <div className="max-w-7xl mx-auto w-full px-6 py-12 space-y-12">
                <div className="grid grid-cols-1 lg:grid-cols-12 gap-8">
                   <div className="lg:col-span-8 space-y-6">
                      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                        <div>
                          <h3 className="text-xs font-black uppercase tracking-[0.2em] text-muted-foreground flex items-center gap-2">
                            <Layers className="h-4 w-4 text-primary" /> Project Hierarchy ({sortedLayers.length})
                          </h3>
                          <p className="text-[11px] text-muted-foreground mt-0.5">
                            {visibleLayerIds.length} of {sortedLayers.length} areas active in audit view
                          </p>
                        </div>
                        <div className="flex items-center gap-2 flex-wrap">
                          {visibleLayerIds.length > 1 && (
                            <Button
                              size="sm"
                              className={cn(
                                "rounded-xl font-black uppercase text-[10px] h-9 gap-1.5 transition-all shadow-md",
                                isLinkingMode 
                                  ? "bg-green-600 hover:bg-green-700 text-white shadow-green-600/25 ring-2 ring-green-500/50" 
                                  : "bg-primary hover:bg-primary/90 text-white shadow-primary/25"
                              )}
                              onClick={() => {
                                setIsLinkingMode(true);
                                if (!editFieldGroup.trim()) {
                                  setEditFieldGroup(subProjectTitle.trim() || item?.fieldGroup || editTitle.trim() || "Field 15");
                                }
                                toast({
                                  title: "Areas Ready to Link as Project",
                                  description: `Selected ${visibleLayerIds.length} areas. Confirm your field/project name and click Finalize Record below.`,
                                });
                                document.getElementById("survey-record-management")?.scrollIntoView({ behavior: 'smooth' });
                              }}
                            >
                              <LinkIcon className="h-3.5 w-3.5" /> 
                              {isLinkingMode ? `🔗 Project Link Active (${visibleLayerIds.length})` : `Link Together (${visibleLayerIds.length})`}
                            </Button>
                          )}

                          <Select value={hierarchySortBy} onValueChange={setHierarchySortBy}>
                            <SelectTrigger className="h-9 rounded-xl font-bold bg-muted/30 border-none text-[10px] uppercase w-36">
                              <div className="flex items-center gap-2"><ArrowUpDown className="h-3 w-3" /><SelectValue /></div>
                            </SelectTrigger>
                            <SelectContent className="rounded-xl border-none shadow-2xl">
                              <SelectItem value="date-desc">Newest First</SelectItem>
                              <SelectItem value="date-asc">Oldest First</SelectItem>
                              <SelectItem value="title-asc">Title A-Z</SelectItem>
                              <SelectItem value="color">Category Color</SelectItem>
                            </SelectContent>
                          </Select>
                        </div>
                      </div>

                      {/* Linking Action Notice */}
                      {visibleLayerIds.length > 1 && (
                        <div className={cn(
                          "p-4 rounded-2xl border transition-all flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3",
                          isLinkingMode ? "bg-green-500/10 border-green-500/30" : "bg-primary/5 border-primary/20"
                        )}>
                          <div className="flex items-center gap-3">
                            <div className={cn(
                              "h-9 w-9 rounded-xl flex items-center justify-center shrink-0 text-white",
                              isLinkingMode ? "bg-green-600 shadow-md shadow-green-600/20" : "bg-primary shadow-md shadow-primary/20"
                            )}>
                              <LinkIcon className="h-4 w-4" />
                            </div>
                            <div>
                              <p className="text-xs font-black uppercase text-foreground">
                                {isLinkingMode ? "Ready to Finalize as Project:" : "Link Selected Areas Together:"} <span className="text-primary underline">{editFieldGroup || editTitle || "Field 15"}</span>
                              </p>
                              <p className="text-[11px] text-muted-foreground">
                                {isLinkingMode 
                                  ? `Click "Finalize Record" below to link all ${visibleLayerIds.length} areas into this project.` 
                                  : `Click "Link Together" to bundle these ${visibleLayerIds.length} areas into a single project when you finalize.`}
                              </p>
                            </div>
                          </div>
                          <div className="flex items-center gap-2 self-end sm:self-auto">
                            {!isLinkingMode ? (
                              <Button
                                size="sm"
                                className="h-8 rounded-xl font-black text-[10px] uppercase px-4 bg-primary text-white"
                                onClick={() => {
                                  setIsLinkingMode(true);
                                  if (!editFieldGroup.trim()) {
                                    setEditFieldGroup(subProjectTitle.trim() || item?.fieldGroup || editTitle.trim() || "Field 15");
                                  }
                                  toast({
                                    title: "Project Linking Enabled",
                                    description: `Scroll down to Finalize Record to commit this project.`,
                                  });
                                  document.getElementById("survey-record-management")?.scrollIntoView({ behavior: 'smooth' });
                                }}
                              >
                                Link Together
                              </Button>
                            ) : (
                              <Button
                                size="sm"
                                variant="outline"
                                className="h-8 rounded-xl font-bold text-[10px] uppercase px-3"
                                onClick={() => setIsLinkDialogOpen(true)}
                              >
                                Fine-tune Roles
                              </Button>
                            )}
                          </div>
                        </div>
                      )}

                      <Card className="border-none shadow-xl rounded-[2.5rem] bg-muted/30 p-8 grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                        {sortedLayers.map(layer => {
                          const inAudit = visibleLayerIds.includes(layer.id);
                          return (
                            <div 
                              key={layer.id} 
                              className={cn(
                                "flex items-center justify-between p-5 rounded-2xl border transition-all cursor-pointer", 
                                inAudit ? "bg-background shadow-lg border-primary/20 scale-[1.02]" : "bg-transparent opacity-50", 
                                activeRecordId === layer.id && "ring-2 ring-primary"
                              )} 
                              onClick={() => selectActiveRecord(layer.id)}
                            >
                               <div className="flex items-center gap-3 min-w-0 flex-1">
                                  <div 
                                    className="h-3.5 w-3.5 rounded-full shrink-0 shadow-sm" 
                                    style={{ backgroundColor: activeRecordId === layer.id ? editColor : (layer.boundaryColor || (layer.role === 'perimeter' ? '#000000' : layer.role === 'obstacle' ? '#dc2626' : '#16a34a')) }} 
                                  />
                                  <div className="min-w-0 flex-1">
                                     <div className="flex items-center gap-1.5 flex-wrap">
                                       <p className="text-xs font-black truncate uppercase text-foreground">{layer.title}</p>
                                       {activeRecordId === layer.id && (
                                         <Badge variant="outline" className="text-[7px] font-black uppercase tracking-wider py-0 px-1 border-primary text-primary">
                                           Active
                                         </Badge>
                                       )}
                                     </div>
                                     <div className="flex items-center gap-2 mt-0.5 text-[9px] text-muted-foreground font-medium flex-wrap">
                                       <span className={cn(
                                         "font-bold uppercase",
                                         layer.role === 'perimeter' ? "text-slate-900 dark:text-slate-100" :
                                         layer.role === 'obstacle' ? "text-red-600" : "text-green-600"
                                       )}>
                                         {layer.role === 'perimeter' ? 'Perimeter' : layer.role === 'obstacle' ? 'Obstacle' : 'Workable'}
                                       </span>
                                       {layer.fieldGroup && (
                                         <span className="text-primary font-bold truncate">
                                           • 🔗 {layer.fieldGroup}
                                         </span>
                                       )}
                                       <span>• {formatArea(layer.value, 'acres')}</span>
                                     </div>
                                  </div>
                               </div>
                               <button 
                                 onClick={(e) => { 
                                   e.stopPropagation(); 
                                   toggleLayer(layer.id); 
                                 }} 
                                 className={cn(
                                   "h-9 w-9 rounded-xl flex items-center justify-center transition-all ml-2 shrink-0", 
                                   inAudit ? "bg-primary text-white shadow-md shadow-primary/20" : "bg-muted hover:bg-muted/80 text-muted-foreground"
                                 )}
                                 title={inAudit ? "Deselect from audit and linking" : "Select to include in audit and linking"}
                               >
                                  {inAudit ? <CheckCircle2 className="h-5 w-5" /> : <EyeOff className="h-4 w-4" />}
                               </button>
                            </div>
                          );
                        })}
                      </Card>
                   </div>
                   <div className="lg:col-span-4 space-y-6">
                      <h3 className="text-xs font-black uppercase tracking-[0.2em] text-muted-foreground flex items-center gap-2"><ShieldCheck className="h-4 w-4 text-primary" /> Site Productivity</h3>
                      <Card className="border-none shadow-2xl rounded-[2.5rem] bg-secondary text-secondary-foreground p-10 flex flex-col justify-between h-[240px] relative overflow-hidden">
                         <div className="relative z-10 space-y-5">
                            <p className="text-[11px] font-black uppercase tracking-widest text-primary-foreground/60">Net Functional Area</p>
                            <h4 className="text-5xl font-black font-headline tracking-tighter">{formatArea(Math.abs(visibleAudit.net), 'acres')}</h4>
                            <Progress value={visibleAudit.efficiency} className="h-1.5 bg-white/10" />
                         </div>
                         <TrendingUp className="absolute -right-6 -bottom-6 h-32 w-32 opacity-10" />
                      </Card>

                      {/* Saved Cover & Report Image Preview Thumbnail */}
                      <Card className="border border-border/60 shadow-xl rounded-[2rem] bg-background p-5 space-y-3">
                         <div className="flex items-center justify-between gap-2">
                            <p className="text-[10px] font-black uppercase tracking-widest text-muted-foreground flex items-center gap-1.5">
                               <ImageIcon className="h-3.5 w-3.5 text-primary" /> Cover &amp; Report Image
                            </p>
                            {(reportImage || item?.imageUrl) ? (
                              <Badge className="bg-emerald-600/15 text-emerald-700 dark:text-emerald-300 border-emerald-600/30 text-[8px] font-black uppercase gap-1 px-2 py-0.5">
                                <CheckCircle2 className="h-2.5 w-2.5" /> Ready to Print
                              </Badge>
                            ) : (
                              <Badge variant="outline" className="text-[8px] font-black uppercase text-muted-foreground px-2 py-0.5">
                                Not Set
                              </Badge>
                            )}
                         </div>

                         {(reportImage || item?.imageUrl) ? (
                           <div className="space-y-2.5">
                             <div className="w-full aspect-[4/3] rounded-xl overflow-hidden border-2 border-black/10 bg-slate-950">
                               <img
                                 src={reportImage || item.imageUrl}
                                 alt={`${item.title} Saved Cover`}
                                 className="w-full h-full object-contain"
                               />
                             </div>
                             <Button
                               variant="outline"
                               size="sm"
                               className="w-full rounded-xl h-9 text-[10px] font-black uppercase gap-1.5"
                               onClick={() => {
                                 window.scrollTo({ top: 0, behavior: "smooth" });
                                 setIsCroppingCover(true);
                                 setCropBox(null);
                                 setCropStart(null);
                               }}
                               disabled={isSavingCover}
                             >
                               <Crop className="h-3.5 w-3.5" /> Re-Frame Cover Image
                             </Button>
                           </div>
                         ) : (
                           <div className="w-full aspect-[4/3] rounded-xl border-2 border-dashed border-muted-foreground/20 bg-muted/20 flex flex-col items-center justify-center p-4 text-center gap-2.5">
                             <Camera className="h-6 w-6 text-muted-foreground/40" />
                             <p className="text-[10px] font-bold text-muted-foreground">
                               No custom cover captured yet.
                             </p>
                             <Button
                               size="sm"
                               className="rounded-xl h-8 text-[10px] font-black uppercase gap-1.5"
                               onClick={() => {
                                 window.scrollTo({ top: 0, behavior: "smooth" });
                                 setIsCroppingCover(true);
                                 setCropBox(null);
                                 setCropStart(null);
                               }}
                             >
                               <Crop className="h-3.5 w-3.5" /> Highlight Cover Area
                             </Button>
                           </div>
                         )}
                      </Card>
                   </div>
                </div>

                <div className="space-y-8">
                   <div className="flex items-center justify-between">
                      <div className="flex items-center gap-3">
                         <h2 className="text-xs font-black uppercase tracking-[0.2em] text-muted-foreground flex items-center gap-2"><LayoutDashboard className="h-4 w-4 text-primary" /> Sub-Project Synthesis</h2>
                      </div>
                   </div>
                   <Card className="border-none shadow-2xl rounded-[3rem] bg-background p-10 space-y-8">
                      {visibleLayerIds.length > 1 && (
                        <div className="space-y-2 animate-in fade-in slide-in-from-top-4">
                           <div className="flex items-center justify-between mb-2">
                              <Label className="text-[11px] font-black uppercase text-primary ml-1 flex items-center gap-2">Linked Category Title</Label>
                              {lockedViewport && <Badge variant="outline" className="text-[8px] font-black uppercase tracking-widest border-primary/30 text-primary">Map Frame Locked</Badge>}
                           </div>
                           <Input value={subProjectTitle} onChange={e => setSubProjectTitle(e.target.value)} className="h-14 rounded-2xl text-xl font-black bg-primary/5 border-primary/20 uppercase" placeholder="e.g. Field 8 North Audit" />
                        </div>
                      )}
                      <div className="grid grid-cols-1 lg:grid-cols-2 gap-8">
                         <div className="space-y-2"><Label className="text-[10px] font-black uppercase opacity-60">Current Usage Status</Label><Textarea value={currentUsage} onChange={e => setCurrentUsage(e.target.value)} placeholder="Summarize operations..." className="min-h-[200px] rounded-2xl bg-muted/40 font-bold p-8 text-lg" /></div>
                         <div className="space-y-2"><Label className="text-[10px] font-black uppercase opacity-60">Strategic Intent</Label><Textarea value={managementIntent} onChange={e => setManagementIntent(e.target.value)} placeholder="Future goals..." className="min-h-[200px] rounded-2xl bg-muted/40 font-bold p-8 text-lg" /></div>
                      </div>
                      <div className="space-y-4">
                         <Label className="text-[11px] font-black uppercase tracking-widest text-primary">AI Professional Summary</Label>
                         <Textarea value={professionalOverview} onChange={e => setProfessionalOverview(e.target.value)} className="min-h-[200px] rounded-[2.5rem] bg-primary/5 p-10 italic text-lg shadow-inner" />
                         <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                            <Button variant="outline" className="h-16 rounded-2xl font-black uppercase text-xs gap-3 border-primary/20 text-primary hover:bg-primary/5" onClick={handleGenerateOverview} disabled={isGenerating}>{isGenerating ? <Loader2 className="h-5 w-5 animate-spin" /> : <Zap className="h-5 w-5" />} Synthesize Profile</Button>
                            <Button className="h-16 rounded-2xl font-black uppercase text-xs gap-3 shadow-2xl" onClick={() => handleSaveSummary()} disabled={isSavingSummary}>{isSavingSummary ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-5 w-5" />} Commit to Site Profile</Button>
                         </div>
                      </div>
                   </Card>
                </div>

                <div id="survey-record-management" className="space-y-8 scroll-mt-24">
                   <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                      <div>
                        <h2 className="text-xs font-black uppercase tracking-[0.2em] text-muted-foreground flex items-center gap-2">
                          <Pencil className="h-4 w-4 text-primary" /> Survey Record Management
                        </h2>
                        {visibleLayerIds.length > 1 && (
                          <p className="text-[11px] text-primary font-bold mt-1 flex items-center gap-1.5">
                            <LinkIcon className="h-3 w-3" />
                            Project Mode Active: {visibleLayerIds.length} areas will be connected under this project on finalize
                          </p>
                        )}
                      </div>
                      <div className="flex items-center gap-2 flex-wrap">
                        <Button variant="outline" className="rounded-xl h-11 font-bold px-5 text-destructive" onClick={async () => { if (!confirm("Permanently delete component?")) return; await deleteDoc(docRef!); router.push("/history"); }}>
                          <Trash2 className="h-4 w-4 mr-2" /> Delete Record
                        </Button>
                        <Button className="rounded-xl h-11 font-black uppercase text-[11px] px-8 bg-primary text-white shadow-xl shadow-primary/20 gap-2" onClick={handleUpdateRecord} disabled={isSaving}>
                          {isSaving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4 mr-2" />}
                          {visibleLayerIds.length > 1 && (isLinkingMode || editFieldGroup)
                            ? `Finalize & Link Project (${visibleLayerIds.length} Areas)`
                            : "Finalize Record"}
                        </Button>
                      </div>
                   </div>
                   <Card className="border-none shadow-xl rounded-[2.5rem] bg-muted/30 p-10 space-y-10">
                      <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
                         <div className="space-y-2"><Label className="text-[11px] font-black uppercase opacity-60">Survey Title</Label><Input value={editTitle} onChange={e => setEditTitle(e.target.value)} className="h-14 rounded-2xl text-lg font-black uppercase" /></div>
                         <div className="space-y-2"><Label className="text-[11px] font-black uppercase opacity-60">Project Site Reference</Label><Input value={editSiteName} onChange={e => setEditSiteName(e.target.value)} className="h-14 rounded-2xl font-bold uppercase" /></div>
                         <div className="space-y-2"><Label className="text-[11px] font-black uppercase opacity-60 flex items-center gap-1.5"><LinkIcon className="h-3.5 w-3.5 text-primary" /> Linked Field Group (e.g. Field 15)</Label><Input value={editFieldGroup} onChange={e => setEditFieldGroup(e.target.value)} placeholder="e.g. Field 15" className="h-14 rounded-2xl font-bold uppercase" /></div>
                      </div>
                      <div className="grid grid-cols-1 lg:grid-cols-2 gap-10">
                         <RadioGroup value={editRole} onValueChange={(v: any) => setEditRole(v)} className="grid grid-cols-1 gap-2">
                            {['perimeter', 'working', 'obstacle'].map(r => (
                              <Label key={r} className={cn("flex items-center justify-between p-5 rounded-2xl border-2 transition-all cursor-pointer bg-background", editRole === r ? "border-primary shadow-md" : "opacity-60")}>
                                 <div className="flex items-center gap-4"><div className={cn("h-10 w-10 rounded-xl flex items-center justify-center text-white", r === 'perimeter' ? 'bg-black' : r === 'working' ? 'bg-green-600' : 'bg-red-600')}>{r === 'perimeter' ? <ShieldCheck className="h-5 w-5" /> : r === 'working' ? <LayoutDashboard className="h-5 w-5" /> : <AlertTriangle className="h-5 w-5" />}</div><span className="text-xs font-black uppercase">{r} area</span></div>
                                 <RadioGroupItem value={r} className="sr-only" />
                              </Label>
                            ))}
                         </RadioGroup>
                         <div className="space-y-8">
                            <div className="space-y-2"><Label className="text-[11px] font-black uppercase opacity-60">Land Classification</Label><Select value={editClassification} onValueChange={setEditClassification}><SelectTrigger className="h-14 rounded-2xl font-bold"><SelectValue /></SelectTrigger><SelectContent>{classifications.map(c => <SelectItem key={c} value={c}>{c}</SelectItem>)}</SelectContent></Select></div>
                            <div className="grid grid-cols-4 gap-3">{COLOR_PALETTE.map(c => <button key={c.hex} onClick={() => setEditColor(c.hex)} className={cn("h-12 rounded-xl border-2 shadow-md", editColor === c.hex ? "border-primary scale-95" : "border-white")} style={{ backgroundColor: c.hex }}>{editColor === c.hex && <ShieldCheck className={cn("h-5 w-5 mx-auto", c.hex === '#FFFFFF' ? 'text-black' : 'text-white')} />}</button>)}</div>
                         </div>
                      </div>
                      <div className="space-y-2"><Label className="text-[11px] font-black uppercase opacity-60">Technical Surveyor Notes (Specific Layer)</Label><Textarea value={editDescription} onChange={e => setEditDescription(e.target.value)} className="rounded-[2.5rem] min-h-[180px] p-8 text-sm" /></div>
                   </Card>
                </div>
             </div>
          </main>
        ) : (
          <div className="flex-1 bg-muted/30 p-8 flex flex-col items-center gap-8 overflow-auto">
            <div className="flex gap-4 print:hidden sticky top-0 z-[120] bg-background/50 backdrop-blur-md p-4 rounded-2xl shadow-xl border">
              <Button variant="outline" className="rounded-xl font-bold h-12 px-8" onClick={() => setShowReportPreview(false)}>Exit Preview</Button>
              <Button className="rounded-xl font-black uppercase tracking-widest text-xs h-12 px-10 shadow-xl gap-2" onClick={() => window.print()}>
                <Printer className="h-4 w-4" /> Print PDF Audit
              </Button>
            </div>
            <div className="w-full max-w-[210mm] mb-20">
               <ReportContent 
                 item={item} 
                 subProjectTitle={subProjectTitle} 
                 professionalOverview={professionalOverview} 
                 currentUsage={currentUsage} 
                 managementIntent={managementIntent} 
                 technicianNotes={technicianNotes}
                 auditData={visibleAudit} 
                 reportImage={reportImage} 
                 userName={user?.displayName} 
                 userUid={user?.uid} 
               />
            </div>
          </div>
        )}
      </div>
      <LinkAreasDialog
        selectedItems={visibleAudit.items}
        availableItems={projectLayers || []}
        open={isLinkDialogOpen}
        onOpenChange={setIsLinkDialogOpen}
        db={db}
        user={user}
        unit="acres"
        existingFieldGroups={existingFieldGroups}
        onSuccess={() => {
          setIsLinkingMode(false);
        }}
      />
      <Footer />
    </div>
  )
}

function ReportContent({ item, subProjectTitle, professionalOverview, currentUsage, managementIntent, technicianNotes, auditData, reportImage, userName, userUid }: any) {
  return (
    <div id="print-area" className="flex flex-col">
      <div className="a4-page">
        <header className="flex justify-between items-start border-b-[6px] border-black pb-8 mb-10">
          <div className="space-y-3">
            <div className="flex items-center gap-3">
               <div className="h-10 w-10 bg-black flex items-center justify-center text-white"><MapPin className="h-6 w-6" /></div>
               <h1 className="text-3xl font-black tracking-tighter uppercase font-headline">{item?.siteName || "General Site"}</h1>
            </div>
            <div className="space-y-1">
               <p className="text-sm font-black text-primary uppercase tracking-widest">{subProjectTitle || item?.title || "Technical Site Audit"}</p>
            </div>
          </div>
          <div className="text-right space-y-2">
             <p className="text-[10px] font-black uppercase opacity-40 tracking-widest">Report Transmitted</p>
             <p className="font-black text-lg">{format(new Date(), 'PPP')}</p>
             <Badge variant="outline" className="border-black border-2 font-black text-[9px] uppercase tracking-widest">Page 01 | Executive</Badge>
          </div>
        </header>

        <section className="space-y-6">
           <h2 className="text-xs font-black uppercase tracking-[0.3em] border-b pb-2">I. Professional Management Profile</h2>
           <div className="bg-gray-50 p-8 border-2 border-black rounded-xl">
              <p className="text-lg font-medium leading-relaxed italic text-gray-800 break-words">{professionalOverview || "Technical overview pending agent synthesis."}</p>
           </div>
        </section>
      </div>

      <div className="a4-page">
        <header className="flex justify-between items-end border-b-2 border-black pb-4 mb-8">
           <h2 className="text-xl font-black uppercase tracking-tight">II. Spatial Context & GPS Geometry</h2>
           <span className="text-[9px] font-black uppercase tracking-widest opacity-40">Page 02 | Visualization</span>
        </header>

        <section className="space-y-8">
           {reportImage && (
             <div className="relative h-[120mm] w-full border-4 border-black rounded-2xl overflow-hidden shadow-xl bg-gray-100">
                <img src={reportImage} className="w-full h-full object-cover" alt="Audit Map" />
             </div>
           )}

           <div className="grid grid-cols-2 gap-10 pt-6">
              <div className="space-y-6">
                 <h2 className="text-xs font-black uppercase tracking-[0.3em] border-b pb-2">III. Utilization Rating</h2>
                 <div className="bg-black text-white p-8 space-y-2 shadow-2xl rounded-xl">
                    <p className="text-[11px] font-black uppercase tracking-widest opacity-60">Net Productive Estate</p>
                    <span className="text-5xl font-black font-headline tracking-tighter">{formatArea(Math.abs(auditData.net), 'acres')}</span>
                 </div>
                 <div className="bg-gray-50 p-6 border-l-[10px] border-black space-y-3">
                    <div className="flex justify-between items-center text-[10px] font-black uppercase tracking-widest"><span>Portfolio Efficiency</span><span>{auditData.efficiency?.toFixed(1)}%</span></div>
                    <div className="h-3 w-full bg-gray-200 overflow-hidden rounded-full"><div className="h-full bg-black" style={{ width: `${auditData.efficiency}%` }} /></div>
                 </div>
              </div>
              <div className="space-y-6">
                 <h2 className="text-xs font-black uppercase tracking-[0.3em] border-b pb-2">IV. Master Metrics</h2>
                 <div className="grid grid-cols-1 gap-4">
                    <div className="flex justify-between border-b py-2"><span className="text-[10px] font-black uppercase opacity-40 tracking-widest">Total Asset Gross</span><span className="font-bold">{formatArea(auditData.gross, 'acres')}</span></div>
                    <div className="flex justify-between border-b py-2"><span className="text-[10px] font-black uppercase tracking-widest">Functional Area</span><span className="font-bold">{formatArea(auditData.working, 'acres')}</span></div>
                    <div className="flex justify-between border-b py-2 text-red-600"><span className="text-[10px] font-black uppercase tracking-widest">Internal Exclusions</span><span className="font-bold">-{formatArea(auditData.obstacle, 'acres')}</span></div>
                    <div className="flex justify-between py-2"><span className="text-[10px] font-black uppercase opacity-40 tracking-widest">Layers Included</span><span className="font-bold">{(auditData.items?.length || 0)} Components</span></div>
                 </div>
              </div>
           </div>
        </section>
      </div>
    </div>
  )
}
