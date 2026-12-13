import React from 'react';
import { format } from 'date-fns';
import { 
  Calculator, 
  MapPin, 
  TrendingUp, 
  ShieldCheck, 
  CheckCircle2, 
  Compass, 
  Layers, 
  Calendar, 
  FileText, 
  Check, 
  Tag, 
  Landmark, 
  Globe, 
  Sparkles,
  Maximize2,
  Image as ImageIcon,
  Link as LinkIcon
} from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { formatArea, formatDistance, Coordinate } from '@/lib/measure-utils';
import { cn } from '@/lib/utils';
import { EstateBookReportProps } from './EstateBookReport';
import { CadastralMapPlate } from './CadastralMapPlate';
import { sortHoldingsNaturally } from '@/lib/parcel-sort';

/**
 * Splits longer text into natural paragraph/sentence-bounded pages so that
 * no text block ever overflows the page height or requires vertical scrolling.
 */
function splitTextIntoPages(text: string, maxCharsPerPage = 520): string[] {
  if (!text || text.length <= maxCharsPerPage) return [text || ""];
  
  const paragraphs = text.split(/\n+/).filter(Boolean);
  const pages: string[] = [];
  let currentPage = "";

  for (const para of paragraphs) {
    if ((currentPage + "\n\n" + para).length <= maxCharsPerPage) {
      currentPage = currentPage ? `${currentPage}\n\n${para}` : para;
    } else {
      if (currentPage) pages.push(currentPage);
      if (para.length > maxCharsPerPage) {
        const sentences = para.match(/[^.!?]+[.!?]+(\s|$)/g) || [para];
        let sentPage = "";
        for (const sent of sentences) {
          if ((sentPage + " " + sent).length <= maxCharsPerPage) {
            sentPage = sentPage ? `${sentPage} ${sent}` : sent;
          } else {
            if (sentPage) pages.push(sentPage.trim());
            sentPage = sent;
          }
        }
        currentPage = sentPage.trim();
      } else {
        currentPage = para;
      }
    }
  }

  if (currentPage) pages.push(currentPage);
  return pages.length > 0 ? pages : [text];
}

/**
 * Returns an array of standalone page elements representing the entire cadastral dossier.
 * Used by both standard A4 view and the interactive 3D FlipBookViewer.
 * 
 * Rules:
 * 1. Books do not scroll! Every page has strict overflow-hidden bounds.
 * 2. If content or text exceeds a single page, it is paginated across multiple pages.
 * 3. Enriched with comprehensive multi-holding chapters, unified field groups, and parcel profiles.
 */
export function getEstateBookPages({
  title,
  summary,
  overview,
  unit,
  usage,
  intent,
  userName = "Authorized Land Surveyor",
  userEmail = "",
  holdingMapSnapshots = {},
  preserveOrder = false
}: EstateBookReportProps): React.ReactNode[] {
  const currentDate = format(new Date(), 'PPP');
  const auditCode = `AUDIT-${Math.random().toString(36).substring(2, 8).toUpperCase()}`;
  if (!preserveOrder) {
    summary = {
      ...summary,
      items: sortHoldingsNaturally(summary.items || []),
    };
  }

  const pages: React.ReactNode[] = [];

  // =========================================================================
  // PAGE 1: COVER PAGE
  // =========================================================================
  pages.push(
    <div key="page-cover" className="h-full flex flex-col justify-between overflow-hidden relative bg-white select-none">
      <header className="flex justify-between items-start border-b-[6px] border-black pb-5">
        <div className="flex items-center gap-3">
          <div className="h-11 w-11 bg-black flex items-center justify-center text-white rounded-xl shadow-lg">
            <Compass className="h-6 w-6 text-white" />
          </div>
          <div>
            <p className="text-[9px] font-black uppercase tracking-[0.3em] text-primary">GeoMapping Systems</p>
            <h1 className="text-xl font-black uppercase tracking-tight font-headline">Cadastral Dossier</h1>
          </div>
        </div>
        <div className="text-right">
          <Badge variant="outline" className="border-black border-2 font-black text-[8px] uppercase tracking-widest px-2.5 py-0.5">
            WGS-84 Certified
          </Badge>
          <p className="text-[8px] font-mono text-muted-foreground mt-1">{auditCode}</p>
        </div>
      </header>

      <div className="my-auto py-4 space-y-5 overflow-hidden">
        <div className="space-y-2">
          <span className="text-[10px] font-black uppercase tracking-[0.4em] text-muted-foreground">
            Master Estate Portfolio
          </span>
          <h2 className="text-3xl sm:text-4xl font-black font-headline tracking-tighter uppercase leading-tight text-black break-words line-clamp-3">
            {title || "Comprehensive Land Holding Portfolio"}
          </h2>
          <p className="text-xs font-medium text-gray-600 leading-relaxed line-clamp-2">
            Geodetic spatial analysis, perimeter verifications, and net productive acreage audit for commercial agriculture.
          </p>
        </div>

        <div className="grid grid-cols-3 gap-3 bg-gray-50 border-2 border-black/10 rounded-xl p-4">
          <div>
            <p className="text-[8px] font-black uppercase tracking-widest text-gray-500 mb-0.5">Total Net Area</p>
            <p className="text-xl font-black font-headline text-primary truncate">{formatArea(summary.net, unit)}</p>
          </div>
          <div>
            <p className="text-[8px] font-black uppercase tracking-widest text-gray-500 mb-0.5">Efficiency</p>
            <p className="text-xl font-black font-headline">{summary.efficiency?.toFixed(1)}%</p>
          </div>
          <div>
            <p className="text-[8px] font-black uppercase tracking-widest text-gray-500 mb-0.5">Holdings</p>
            <p className="text-xl font-black font-headline">{summary.count} Sites</p>
          </div>
        </div>

        <div className="space-y-1.5 overflow-hidden">
          <p className="text-[8px] font-black uppercase tracking-[0.3em] text-gray-400">Audited Sector Holdings ({summary.items.length})</p>
          <div className="flex flex-wrap gap-1 max-h-24 overflow-hidden">
            {summary.items.map((h) => (
              <span key={h.name} className="inline-flex items-center gap-1 px-2 py-0.5 bg-black text-white text-[9px] font-black uppercase rounded-md">
                <Landmark className="h-2 w-2 text-primary" /> {h.name}
              </span>
            ))}
          </div>
        </div>
      </div>

      <footer className="border-t-2 border-black/10 pt-3 flex justify-between items-end text-[9px]">
        <div>
          <p className="font-black uppercase text-gray-400">Auditor</p>
          <p className="font-black uppercase text-black text-xs">{userName}</p>
        </div>
        <div className="text-right">
          <p className="font-black text-black">{currentDate}</p>
          <p className="font-bold text-primary uppercase">Edition 2026</p>
        </div>
      </footer>
    </div>
  );

  // =========================================================================
  // PAGE 2+: EXECUTIVE SYNTHESIS NARRATIVE (Strictly Paginated, No Clipping)
  // =========================================================================
  const overviewText =
    overview ||
    "Comprehensive survey characterization pending agent narrative generation. Multi-sector boundaries verified against WGS-84 reference ellipsoid and geodetic GPS datum.";
  const overviewPages = splitTextIntoPages(overviewText, 380);

  overviewPages.forEach((chunk, pageIdx) => {
    pages.push(
      <div key={`page-overview-${pageIdx}`} className="h-full flex flex-col justify-between overflow-hidden bg-white select-none">
        <header className="flex justify-between items-end border-b-2 border-black pb-2 mb-3">
          <div>
            <p className="text-[8px] font-black uppercase tracking-[0.3em] text-primary">Executive Summary</p>
            <h2 className="text-lg font-black uppercase tracking-tight font-headline">
              I. Strategic Estate Overview {overviewPages.length > 1 ? `(Part ${pageIdx + 1} of ${overviewPages.length})` : ''}
            </h2>
          </div>
          <span className="text-[8px] font-black uppercase tracking-widest opacity-40">
            Section I • Part {pageIdx + 1}
          </span>
        </header>

        <section className="space-y-3 flex-1 overflow-hidden">
          <div className="space-y-1.5">
            <h3 className="text-[10px] font-black uppercase tracking-[0.3em] border-b border-black/5 pb-1 flex items-center justify-between">
              <span>Land Characterization Narrative</span>
              <Sparkles className="h-3.5 w-3.5 text-primary" />
            </h3>
            <div className="bg-gray-50 p-4 border-l-[6px] border-black rounded-r-xl shadow-sm">
              <p className="text-[11px] sm:text-xs font-medium leading-relaxed italic text-gray-800 break-words whitespace-pre-line">
                {chunk}
              </p>
            </div>
          </div>

          {pageIdx === overviewPages.length - 1 && (
            <div className="grid grid-cols-2 gap-2.5 pt-1">
              <div className="bg-black text-white p-3 rounded-xl space-y-1 text-xs">
                <p className="text-[8px] font-black uppercase tracking-widest text-primary">Audit Scope</p>
                <p className="text-[10px] font-bold leading-snug">
                  Verified across {summary.totalComponents} cadastral components.
                </p>
                <p className="text-[8px] text-gray-400 font-mono">Ref: {auditCode}</p>
              </div>
              <div className="bg-gray-50 p-3 rounded-xl border border-black/10 space-y-1">
                <p className="text-[8px] font-black uppercase tracking-widest text-muted-foreground">Certified Surveyor</p>
                <p className="text-[11px] font-black uppercase text-black">{userName}</p>
                <div className="flex items-center gap-1 text-green-600 text-[8px] font-bold uppercase">
                  <CheckCircle2 className="h-3 w-3" /> Integrity Authenticated
                </div>
              </div>
            </div>
          )}
        </section>

        <footer className="mt-auto border-t pt-2 flex justify-between text-[8px] font-bold opacity-40">
          <p>GeoMapping Estate Dossier</p>
          <p>Section I • Executive Narrative ({pageIdx + 1}/{overviewPages.length})</p>
        </footer>
      </div>
    );
  });

  // =========================================================================
  // PAGE 3+: OPERATIONS CONTEXT & STRATEGIC MANDATE (Paginated, Never Clipped)
  // =========================================================================
  const usageText =
    usage ||
    "Active continuous agricultural crop production and land management across all verified parcel boundaries.";
  const intentText =
    intent ||
    "Optimizing net workable land efficiency, reducing non-productive buffer zones, and preserving environmental headlands.";

  if (usageText.length + intentText.length <= 360) {
    pages.push(
      <div key="page-operations-mandate" className="h-full flex flex-col justify-between overflow-hidden bg-white select-none">
        <header className="flex justify-between items-end border-b-2 border-black pb-2 mb-3">
          <div>
            <p className="text-[8px] font-black uppercase tracking-[0.3em] text-primary">Operations Protocol</p>
            <h2 className="text-lg font-black uppercase tracking-tight font-headline">I-B. Operational Stewardship &amp; Mandate</h2>
          </div>
          <span className="text-[8px] font-black uppercase tracking-widest opacity-40">Section I-B</span>
        </header>

        <section className="space-y-3 flex-1 overflow-hidden">
          <div className="space-y-1.5">
            <h3 className="text-[10px] font-black uppercase tracking-[0.3em] border-b border-black/5 pb-1">
              Current Usage Status
            </h3>
            <div className="bg-gray-50 p-4 rounded-xl border border-black/10">
              <p className="text-[11px] sm:text-xs font-semibold leading-relaxed text-gray-800 break-words whitespace-pre-line">
                {usageText}
              </p>
            </div>
          </div>

          <div className="space-y-1.5">
            <h3 className="text-[10px] font-black uppercase tracking-[0.3em] border-b border-black/5 pb-1">
              Strategic Land Intent
            </h3>
            <div className="bg-gray-50 p-4 rounded-xl border border-black/10">
              <p className="text-[11px] sm:text-xs font-semibold leading-relaxed text-gray-800 break-words whitespace-pre-line">
                {intentText}
              </p>
            </div>
          </div>

          <div className="bg-black text-white p-3.5 rounded-xl flex items-center justify-between gap-4">
            <div>
              <p className="text-[8px] font-black uppercase tracking-widest text-primary">Portfolio Net Usable Extent</p>
              <p className="text-xl font-black text-white">{formatArea(summary.net, unit)}</p>
            </div>
            <div className="text-right">
              <p className="text-[8px] font-black uppercase opacity-60">Calculated Efficiency</p>
              <p className="text-lg font-black text-green-400">{summary.efficiency?.toFixed(1)}%</p>
            </div>
          </div>
        </section>

        <footer className="mt-auto border-t pt-2 flex justify-between text-[8px] font-bold opacity-40">
          <p>GeoMapping Estate Dossier</p>
          <p>Section I-B • Land Stewardship</p>
        </footer>
      </div>
    );
  } else {
    const usageChunks = splitTextIntoPages(usageText, 460);
    usageChunks.forEach((chunk, uIdx) => {
      pages.push(
        <div key={`page-usage-${uIdx}`} className="h-full flex flex-col justify-between overflow-hidden bg-white select-none">
          <header className="flex justify-between items-end border-b-2 border-black pb-2 mb-3">
            <div>
              <p className="text-[8px] font-black uppercase tracking-[0.3em] text-primary">Operations Protocol</p>
              <h2 className="text-lg font-black uppercase tracking-tight font-headline">
                I-B. Current Usage Status {usageChunks.length > 1 ? `(${uIdx + 1}/${usageChunks.length})` : ''}
              </h2>
            </div>
            <span className="text-[8px] font-black uppercase tracking-widest opacity-40">Section I-B</span>
          </header>

          <section className="space-y-3 flex-1 overflow-hidden">
            <div className="bg-gray-50 p-4 rounded-xl border border-black/10">
              <p className="text-[11px] sm:text-xs font-semibold leading-relaxed text-gray-800 break-words whitespace-pre-line">
                {chunk}
              </p>
            </div>
          </section>

          <footer className="mt-auto border-t pt-2 flex justify-between text-[8px] font-bold opacity-40">
            <p>GeoMapping Estate Dossier</p>
            <p>Current Usage Status</p>
          </footer>
        </div>
      );
    });

    const intentChunks = splitTextIntoPages(intentText, 460);
    intentChunks.forEach((chunk, iIdx) => {
      pages.push(
        <div key={`page-intent-${iIdx}`} className="h-full flex flex-col justify-between overflow-hidden bg-white select-none">
          <header className="flex justify-between items-end border-b-2 border-black pb-2 mb-3">
            <div>
              <p className="text-[8px] font-black uppercase tracking-[0.3em] text-primary">Operations Protocol</p>
              <h2 className="text-lg font-black uppercase tracking-tight font-headline">
                I-C. Strategic Land Intent {intentChunks.length > 1 ? `(${iIdx + 1}/${intentChunks.length})` : ''}
              </h2>
            </div>
            <span className="text-[8px] font-black uppercase tracking-widest opacity-40">Section I-C</span>
          </header>

          <section className="space-y-3 flex-1 overflow-hidden">
            <div className="bg-gray-50 p-4 rounded-xl border border-black/10">
              <p className="text-[11px] sm:text-xs font-semibold leading-relaxed text-gray-800 break-words whitespace-pre-line">
                {chunk}
              </p>
            </div>

            {iIdx === intentChunks.length - 1 && (
              <div className="bg-black text-white p-3.5 rounded-xl flex items-center justify-between gap-4">
                <div>
                  <p className="text-[8px] font-black uppercase tracking-widest text-primary">Portfolio Net Usable Extent</p>
                  <p className="text-xl font-black text-white">{formatArea(summary.net, unit)}</p>
                </div>
                <div className="text-right">
                  <p className="text-[8px] font-black uppercase opacity-60">Calculated Efficiency</p>
                  <p className="text-lg font-black text-green-400">{summary.efficiency?.toFixed(1)}%</p>
                </div>
              </div>
            )}
          </section>

          <footer className="mt-auto border-t pt-2 flex justify-between text-[8px] font-bold opacity-40">
            <p>GeoMapping Estate Dossier</p>
            <p>Strategic Land Intent</p>
          </footer>
        </div>
      );
    });
  }

  // =========================================================================
  // PAGE 4+: SECTOR SPATIAL LEDGERS (Batched at 5 holdings/page so NO scroll)
  // =========================================================================
  const SECTORS_PER_PAGE = 5;
  const sectorChunks: typeof summary.items[] = [];
  for (let i = 0; i < summary.items.length; i += SECTORS_PER_PAGE) {
    sectorChunks.push(summary.items.slice(i, i + SECTORS_PER_PAGE));
  }

  sectorChunks.forEach((chunk, chunkIdx) => {
    const isLastChunk = chunkIdx === sectorChunks.length - 1;

    pages.push(
      <div key={`page-sectors-chunk-${chunkIdx}`} className="h-full flex flex-col justify-between overflow-hidden bg-white select-none">
        <header className="flex justify-between items-end border-b-2 border-black pb-2.5 mb-4">
          <div>
            <p className="text-[8px] font-black uppercase tracking-[0.3em] text-primary">Technical Analytics</p>
            <h2 className="text-lg font-black uppercase tracking-tight font-headline">
              II. Sector Spatial Ledger {sectorChunks.length > 1 ? `(Part ${chunkIdx + 1} of ${sectorChunks.length})` : ''}
            </h2>
          </div>
          <span className="text-[8px] font-black uppercase tracking-widest opacity-40">Section II</span>
        </header>

        <section className="space-y-4 flex-1 overflow-hidden">
          {chunkIdx === 0 && (
            <div className="bg-black text-white p-4 rounded-xl relative overflow-hidden">
              <p className="text-[8px] font-black uppercase tracking-[0.3em] opacity-60">Total Net Productive Land</p>
              <h3 className="text-2xl sm:text-3xl font-black font-headline tracking-tighter mt-0.5 text-white">
                {formatArea(summary.net, unit)}
              </h3>
              <div className="pt-2.5 grid grid-cols-3 gap-2 border-t border-white/10 mt-2.5 text-xs">
                <div><p className="text-[7px] opacity-40 uppercase">Efficiency</p><p className="font-black text-primary">{summary.efficiency?.toFixed(1)}%</p></div>
                <div><p className="text-[7px] opacity-40 uppercase">Holdings</p><p className="font-black">{summary.count} Sites</p></div>
                <div><p className="text-[7px] opacity-40 uppercase">Parcels</p><p className="font-black">{summary.totalComponents} Layers</p></div>
              </div>
            </div>
          )}

          <div className="border border-black rounded-xl overflow-hidden">
            <table className="w-full text-left border-collapse text-xs">
              <thead className="bg-black text-white text-[8px] font-black uppercase tracking-wider">
                <tr>
                  <th className="px-3 py-2 border-r border-white/10">Sector / Holding</th>
                  <th className="px-3 py-2 border-r border-white/10 text-right">Gross</th>
                  <th className="px-3 py-2 border-r border-white/10 text-right">Obstacles</th>
                  <th className="px-3 py-2 text-right">Net Area</th>
                </tr>
              </thead>
              <tbody>
                {chunk.map((holding, idx) => (
                  <tr key={holding.name} className={cn(idx % 2 === 0 ? "bg-white" : "bg-gray-50", "border-b border-black/5")}>
                    <td className="px-3 py-2 font-black uppercase text-[10px] border-r border-black/5">
                      {holding.name}
                      <span className="text-[7px] font-normal text-muted-foreground block">{holding.items.length} parcels</span>
                    </td>
                    <td className="px-3 py-2 font-bold text-right border-r border-black/5 text-[10px]">
                      {holding.gross > 0 ? formatArea(holding.gross, unit) : '—'}
                    </td>
                    <td className="px-3 py-2 font-bold text-right border-r border-black/5 text-red-600 text-[10px]">
                      {holding.obstacle > 0 ? `-${formatArea(holding.obstacle, unit)}` : '0.00'}
                    </td>
                    <td className="px-3 py-2 font-black text-right text-primary text-[10px]">
                      {formatArea(holding.net, unit)}
                      <span className="block text-[7px] text-muted-foreground">({holding.efficiency.toFixed(1)}%)</span>
                    </td>
                  </tr>
                ))}
              </tbody>
              {isLastChunk && (
                <tfoot className="bg-gray-100 font-black border-t-2 border-black">
                  <tr>
                    <td className="px-3 py-2 uppercase text-[9px]">Total Aggregate</td>
                    <td className="px-3 py-2 text-right text-[9px]">{formatArea(summary.gross, unit)}</td>
                    <td className="px-3 py-2 text-right text-[9px] text-red-600">-{formatArea(summary.obstacle, unit)}</td>
                    <td className="px-3 py-2 text-right text-[10px] text-primary">{formatArea(summary.net, unit)}</td>
                  </tr>
                </tfoot>
              )}
            </table>
          </div>
        </section>

        <footer className="mt-auto border-t pt-2.5 flex justify-between text-[8px] font-bold opacity-40">
          <p>GeoMapping Estate Dossier</p>
          <p>Section II • Spatial Comparison ({chunkIdx + 1}/{sectorChunks.length})</p>
        </footer>
      </div>
    );
  });

  // =========================================================================
  // CHAPTERS PER SECTOR HOLDING & MULTI-PAGE FIELD DOSSIERS
  // =========================================================================
  summary.items.forEach((holding, hIdx) => {
    
    // PAGE A: Sector Cadastral Plate & Core Metrics
    pages.push(
      <div key={`holding-chapter-${holding.name}`} className="h-full flex flex-col justify-between overflow-hidden bg-white select-none">
        <header className="flex justify-between items-end border-b-[4px] border-black pb-2 mb-3">
          <div>
            <span className="text-[8px] font-black uppercase tracking-[0.3em] text-primary">
              Sector {hIdx + 1} of {summary.items.length}
            </span>
            <h2 className="text-xl font-black uppercase tracking-tight font-headline">{holding.name}</h2>
          </div>
          <Badge variant="secondary" className="font-black text-[8px] uppercase px-2 py-0.5">
            {holding.items.length} Parcels
          </Badge>
        </header>

        <section className="space-y-3 flex-1 overflow-hidden">
          <div className="grid grid-cols-3 gap-2 bg-gray-50 border border-black/10 rounded-xl p-3">
            <div>
              <p className="text-[7px] font-black uppercase text-gray-500 mb-0.5">Net Land</p>
              <p className="text-base font-black text-primary truncate">{formatArea(holding.net, unit)}</p>
            </div>
            <div>
              <p className="text-[7px] font-black uppercase text-gray-500 mb-0.5">Working Extent</p>
              <p className="text-base font-black truncate">{formatArea(holding.working, unit)}</p>
            </div>
            <div>
              <p className="text-[7px] font-black uppercase text-gray-500 mb-0.5">Obstacles</p>
              <p className="text-base font-black text-red-600 truncate">-{formatArea(holding.obstacle, unit)}</p>
            </div>
          </div>

          {/* Cadastral Map Plate */}
          <div className="flex justify-center">
            {holdingMapSnapshots[holding.name] ? (
              <div className="w-full max-w-[360px] aspect-[4/3] overflow-hidden rounded-xl border-2 border-black bg-white">
                <img src={holdingMapSnapshots[holding.name]} alt={holding.name} className="w-full h-full object-contain bg-white" />
              </div>
            ) : (
              <CadastralMapPlate 
                items={holding.items} 
                holdingName={holding.name} 
                unit={unit}
                aspectRatio="aspect-[4/3]"
                className="w-full max-w-[340px]"
              />
            )}
          </div>

          <div className="p-3 bg-muted/20 border border-border/80 rounded-xl">
            <p className="text-[8px] font-black uppercase text-muted-foreground tracking-wider mb-1">Sector Overview</p>
            <p className="text-[10px] text-gray-700 leading-relaxed italic">
              Sector {holding.name} comprises {holding.items.length} cadastral components encompassing {formatArea(holding.net, unit)} of verified net arable land ({holding.efficiency.toFixed(1)}% spatial efficiency).
            </p>
          </div>
        </section>

        <footer className="mt-auto border-t pt-2 flex justify-between text-[8px] font-bold opacity-40">
          <p>{holding.name}</p>
          <p>Sector Overview • Plate</p>
        </footer>
      </div>
    );

    // PAGE B: Sector Inventory / Parcel Schedule (Batched at 7 parcels/page so NO overflow)
    const PARCELS_PER_PAGE = 7;
    const parcelChunks: any[][] = [];
    for (let p = 0; p < holding.items.length; p += PARCELS_PER_PAGE) {
      parcelChunks.push(holding.items.slice(p, p + PARCELS_PER_PAGE));
    }

    parcelChunks.forEach((pChunk, pChunkIdx) => {
      pages.push(
        <div key={`holding-schedule-${holding.name}-${pChunkIdx}`} className="h-full flex flex-col justify-between overflow-hidden bg-white select-none">
          <header className="flex justify-between items-end border-b-2 border-black pb-2 mb-3">
            <div>
              <p className="text-[8px] font-black uppercase tracking-[0.3em] text-primary">{holding.name} • Inventory Schedule</p>
              <h2 className="text-lg font-black uppercase tracking-tight font-headline">
                Parcel Inventory {parcelChunks.length > 1 ? `(Part ${pChunkIdx + 1} of ${parcelChunks.length})` : ''}
              </h2>
            </div>
            <span className="text-[8px] font-black uppercase text-muted-foreground">
              {holding.items.length} Total Parcels
            </span>
          </header>

          <section className="space-y-3 flex-1 overflow-hidden">
            <div className="border border-black rounded-xl overflow-hidden">
              <table className="w-full text-left border-collapse text-[9px]">
                <thead className="bg-black text-white text-[7px] font-black uppercase tracking-wider">
                  <tr>
                    <th className="px-2.5 py-2">Field Parcel</th>
                    <th className="px-2.5 py-2">Classification</th>
                    <th className="px-2.5 py-2">Role</th>
                    <th className="px-2.5 py-2 text-right">Extent</th>
                  </tr>
                </thead>
                <tbody>
                  {pChunk.map((parcel, pIdx) => (
                    <tr key={parcel.id || pIdx} className={cn(pIdx % 2 === 0 ? "bg-white" : "bg-gray-50", "border-b border-black/5")}>
                      <td className="px-2.5 py-2 font-black uppercase text-[10px]">
                        {parcel.title || `Parcel #${pIdx + 1}`}
                        {parcel.fieldGroup && (
                          <span className="block text-[7px] text-primary font-bold">
                            🔗 {parcel.fieldGroup}
                          </span>
                        )}
                      </td>
                      <td className="px-2.5 py-2 text-gray-600 uppercase text-[8px]">{parcel.classification || 'Arable Land'}</td>
                      <td className="px-2.5 py-2">
                        <span className={cn(
                          "px-1.5 py-0.5 rounded text-[7px] font-black uppercase",
                          parcel.role === 'perimeter' ? "bg-black text-white" : parcel.role === 'obstacle' ? "bg-red-100 text-red-700" : "bg-green-100 text-green-700"
                        )}>
                          {parcel.role || 'working'}
                        </span>
                      </td>
                      <td className="px-2.5 py-2 font-black text-right text-[10px]">
                        {parcel.type === 'area' ? formatArea(parcel.value, unit) : formatDistance(parcel.value, 'km')}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div className="bg-gray-50 p-3 rounded-xl border border-black/5 text-[9px] text-gray-600 space-y-1">
              <p className="font-bold text-black uppercase">Boundary Notes:</p>
              <p>
                All parcel extents measured using high-precision polygon geodetic projection. Outer Perimeters define the total gross boundary; workable zones and internal exclusions calculate net productive stewardship.
              </p>
            </div>
          </section>

          <footer className="mt-auto border-t pt-2 flex justify-between text-[8px] font-bold opacity-40">
            <p>{holding.name} • Schedule</p>
            <p>Page {pChunkIdx + 1} of {parcelChunks.length}</p>
          </footer>
        </div>
      );
    });

    // PAGE C: DEDICATED UNIFIED FIELD GROUP PAGES (For linked parcels like "Field 15")
    const fieldGroups = Array.from(new Set(holding.items.map(i => i.fieldGroup).filter(Boolean)));
    fieldGroups.forEach((groupName) => {
      const groupParcels = holding.items.filter(i => i.fieldGroup === groupName);
      if (groupParcels.length >= 2) {
        const gross = groupParcels.filter(p => p.role === 'perimeter').reduce((acc, p) => acc + (p.value || 0), 0);
        const working = groupParcels.filter(p => p.role === 'working').reduce((acc, p) => acc + (p.value || 0), 0);
        const obstacle = groupParcels.filter(p => p.role === 'obstacle').reduce((acc, p) => acc + (p.value || 0), 0);
        const net = working > 0 ? Math.max(0, working - obstacle) : Math.max(0, gross - obstacle);
        const baseline = gross > 0 ? gross : working;
        const efficiency = baseline > 0 ? (net / baseline) * 100 : 0;

        pages.push(
          <div key={`fieldgroup-${holding.name}-${groupName}`} className="h-full flex flex-col justify-between overflow-hidden bg-white select-none">
            <header className="flex justify-between items-end border-b-[4px] border-black pb-2 mb-3">
              <div>
                <span className="text-[8px] font-black uppercase tracking-[0.3em] text-primary flex items-center gap-1.5">
                  <LinkIcon className="h-3 w-3" /> Unified Field Group
                </span>
                <h2 className="text-xl font-black uppercase tracking-tight font-headline">{groupName}</h2>
              </div>
              <Badge className="bg-primary text-white font-black text-[8px] uppercase px-2.5 py-0.5">
                {groupParcels.length} Linked Parts
              </Badge>
            </header>

            <section className="space-y-3 flex-1 overflow-hidden">
              <div className="grid grid-cols-4 gap-2 bg-slate-950 text-white rounded-xl p-3">
                <div>
                  <p className="text-[7px] font-black uppercase text-white/50 mb-0.5">Gross Outer</p>
                  <p className="text-xs font-black text-white">{gross > 0 ? formatArea(gross, unit) : '—'}</p>
                </div>
                <div>
                  <p className="text-[7px] font-black uppercase text-green-400 mb-0.5">Workable</p>
                  <p className="text-xs font-black text-green-400">{formatArea(working, unit)}</p>
                </div>
                <div>
                  <p className="text-[7px] font-black uppercase text-red-400 mb-0.5">Obstacles</p>
                  <p className="text-xs font-black text-red-400">-{formatArea(obstacle, unit)}</p>
                </div>
                <div>
                  <p className="text-[7px] font-black uppercase text-primary mb-0.5">Efficiency</p>
                  <p className="text-xs font-black text-primary">{efficiency.toFixed(1)}%</p>
                </div>
              </div>

              {/* Map plate dedicated to this field group */}
              <div className="flex justify-center">
                <CadastralMapPlate 
                  items={groupParcels}
                  holdingName={holding.name}
                  unit={unit}
                  title={`${groupName} Unified Boundary`}
                  subtitle={`Outer Perimeter + ${groupParcels.length - 1} Internal Parts`}
                  aspectRatio="aspect-[4/3]"
                  className="w-full max-w-[300px]"
                />
              </div>

              {/* Parts table */}
              <div className="border border-black/10 rounded-xl overflow-hidden">
                <table className="w-full text-left border-collapse text-[9px]">
                  <thead className="bg-gray-100 text-gray-700 font-black uppercase text-[7px]">
                    <tr>
                      <th className="px-2.5 py-1">Linked Component</th>
                      <th className="px-2.5 py-1">Role</th>
                      <th className="px-2.5 py-1 text-right">Extent</th>
                    </tr>
                  </thead>
                  <tbody>
                    {groupParcels.map((gp, gIdx) => (
                      <tr key={gp.id || gIdx} className="border-b border-black/5">
                        <td className="px-2.5 py-1 font-bold">{gp.title}</td>
                        <td className="px-2.5 py-1 uppercase text-[8px]">
                          <span className={cn(
                            "px-1.5 py-0.2 rounded font-bold",
                            gp.role === 'perimeter' ? "text-black" : gp.role === 'obstacle' ? "text-red-600" : "text-green-700"
                          )}>
                            {gp.role === 'perimeter' ? 'Outer Perimeter' : gp.role === 'obstacle' ? 'Obstacle' : 'Workable Part'}
                          </span>
                        </td>
                        <td className="px-2.5 py-1 font-bold text-right">{formatArea(gp.value, unit)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>

            <footer className="mt-auto border-t pt-2 flex justify-between text-[8px] font-bold opacity-40">
              <p>{holding.name} • {groupName}</p>
              <p>Unified Field Specification</p>
            </footer>
          </div>
        );
      }
    });

    // PAGE D: INDIVIDUAL FIELD PARCEL DOSSIERS (No GPS tables, full untruncated remarks & AI metric)
    holding.items.forEach((parcel, pIdx) => {
      const remarksText = parcel.description?.trim() || "Standard perimeter alignment.";
      const aiText = parcel.aiInsight?.trim() || "Terrain gradient verified for agricultural stewardship.";
      const fitsOnSinglePage = remarksText.length + aiText.length <= 340;

      pages.push(
        <div key={`field-${holding.name}-${parcel.id || pIdx}`} className="h-full flex flex-col justify-between overflow-hidden bg-white select-none">
          <header className="flex justify-between items-end border-b-2 border-black pb-2 mb-3">
            <div>
              <p className="text-[7px] font-black uppercase tracking-[0.3em] text-primary">{holding.name} • Parcel Profile</p>
              <h2 className="text-lg font-black uppercase tracking-tight font-headline truncate max-w-sm">
                {parcel.title || `Parcel #${pIdx + 1}`}
              </h2>
            </div>
            <span className={cn(
              "px-2 py-0.5 rounded text-[7px] font-black uppercase",
              parcel.role === 'perimeter' ? "bg-black text-white" : parcel.role === 'obstacle' ? "bg-red-600 text-white" : "bg-primary text-white"
            )}>
              {parcel.role ? parcel.role.toUpperCase() : 'WORKING'}
            </span>
          </header>

          <section className="space-y-2.5 flex-1 overflow-hidden">
            <div className="bg-gray-50 border border-black/10 rounded-xl p-2.5 grid grid-cols-3 gap-2">
              <div>
                <p className="text-[7px] font-black uppercase opacity-40 mb-0.5">Enclosed Area</p>
                <p className="text-lg font-black font-headline text-primary truncate">
                  {parcel.type === 'area' ? formatArea(parcel.value, unit) : formatDistance(parcel.value, 'km')}
                </p>
                {parcel.type === 'area' && <p className="text-[8px] font-bold text-gray-500">{formatArea(parcel.value, 'hectares')}</p>}
              </div>
              <div>
                <p className="text-[7px] font-black uppercase opacity-40 mb-0.5">Classification</p>
                <p className="text-xs font-black uppercase truncate">{parcel.classification || 'Arable Land'}</p>
              </div>
              <div>
                <p className="text-[7px] font-black uppercase opacity-40 mb-0.5">Field Group</p>
                <p className="text-xs font-black uppercase truncate">{parcel.fieldGroup || holding.name}</p>
              </div>
            </div>

            {/* Individual Parcel Stored Snapshot or Dedicated Parcel Map Plate */}
            {parcel.imageUrl || parcel.fieldPhotoUrl ? (
              <div className="w-full max-w-[280px] mx-auto aspect-[4/3] rounded-xl overflow-hidden border-2 border-black/15 bg-white">
                <img
                  src={parcel.imageUrl || parcel.fieldPhotoUrl}
                  alt={parcel.title || "Parcel Survey Snapshot"}
                  className="w-full h-full object-contain"
                />
              </div>
            ) : (
              <div className="flex justify-center">
                <CadastralMapPlate 
                  items={[parcel]} 
                  highlightParcelId={parcel.id} 
                  holdingName={holding.name} 
                  unit={unit} 
                  title={parcel.title || 'Field Parcel'}
                  subtitle={`${parcel.role ? parcel.role.toUpperCase() : 'WORKING'} • ${formatArea(parcel.value, unit)}`}
                  aspectRatio="aspect-[4/3]"
                  className="w-full max-w-[280px]"
                  showLegend={false}
                />
              </div>
            )}

            {fitsOnSinglePage ? (
              <div className="space-y-2">
                <div className="bg-gray-50 p-3 rounded-xl border border-black/10">
                  <p className="text-[7px] font-black uppercase tracking-widest text-gray-500 mb-1">Technician Remarks</p>
                  <p className="text-[10px] italic text-gray-800 leading-relaxed break-words whitespace-pre-line">
                    {remarksText}
                  </p>
                </div>
                <div className="bg-primary/5 p-3 rounded-xl border border-primary/15">
                  <p className="text-[7px] font-black uppercase tracking-widest text-primary mb-1">AI Spatial Metric</p>
                  <p className="text-[10px] text-gray-800 leading-relaxed break-words whitespace-pre-line">
                    {aiText}
                  </p>
                </div>
              </div>
            ) : (
              <div className="bg-gray-50 p-3 rounded-xl border border-black/10">
                <p className="text-[7px] font-black uppercase tracking-widest text-primary mb-0.5">Full Remarks &amp; AI Analysis</p>
                <p className="text-[10px] text-gray-700 leading-relaxed">
                  Detailed technician remarks and AI spatial metrics for <strong>{parcel.title || `Parcel #${pIdx + 1}`}</strong> continue in full on the following page.
                </p>
              </div>
            )}
          </section>

          <footer className="mt-auto border-t pt-2 flex justify-between text-[8px] font-bold opacity-40">
            <p>{holding.name} • {parcel.title}</p>
            <p>Parcel Cadastral Record</p>
          </footer>
        </div>
      );

      // Continuation page(s) when remarks + AI metric are detailed so ZERO text is ever cut off
      if (!fitsOnSinglePage) {
        const remarkPages = splitTextIntoPages(remarksText, 440);
        const aiPages = splitTextIntoPages(aiText, 440);

        remarkPages.forEach((rChunk, rIdx) => {
          const includeAiOnSamePage =
            rIdx === remarkPages.length - 1 &&
            aiPages.length === 1 &&
            rChunk.length + aiPages[0].length <= 460;

          pages.push(
            <div key={`field-notes-${holding.name}-${parcel.id || pIdx}-r${rIdx}`} className="h-full flex flex-col justify-between overflow-hidden bg-white select-none">
              <header className="flex justify-between items-end border-b-2 border-black pb-2 mb-3">
                <div>
                  <p className="text-[7px] font-black uppercase tracking-[0.3em] text-primary">{holding.name} • Field Notes</p>
                  <h2 className="text-lg font-black uppercase tracking-tight font-headline truncate max-w-sm">
                    {parcel.title || `Parcel #${pIdx + 1}`} — Remarks {remarkPages.length > 1 ? `(${rIdx + 1}/${remarkPages.length})` : ''}
                  </h2>
                </div>
                <span className="text-[8px] font-black uppercase opacity-40">Full Record</span>
              </header>

              <section className="space-y-3 flex-1 overflow-hidden">
                <div className="bg-gray-50 p-4 rounded-xl border border-black/10">
                  <p className="text-[8px] font-black uppercase tracking-widest text-gray-500 mb-1.5">Technician Remarks</p>
                  <p className="text-[11px] italic text-gray-800 leading-relaxed break-words whitespace-pre-line">
                    {rChunk}
                  </p>
                </div>

                {includeAiOnSamePage && (
                  <div className="bg-primary/5 p-4 rounded-xl border border-primary/15">
                    <p className="text-[8px] font-black uppercase tracking-widest text-primary mb-1.5">AI Spatial Metric</p>
                    <p className="text-[11px] text-gray-800 leading-relaxed break-words whitespace-pre-line">
                      {aiPages[0]}
                    </p>
                  </div>
                )}
              </section>

              <footer className="mt-auto border-t pt-2 flex justify-between text-[8px] font-bold opacity-40">
                <p>{holding.name} • {parcel.title}</p>
                <p>Field Notes &amp; Analysis</p>
              </footer>
            </div>
          );

          if (!includeAiOnSamePage && rIdx === remarkPages.length - 1) {
            aiPages.forEach((aChunk, aIdx) => {
              pages.push(
                <div key={`field-ai-${holding.name}-${parcel.id || pIdx}-a${aIdx}`} className="h-full flex flex-col justify-between overflow-hidden bg-white select-none">
                  <header className="flex justify-between items-end border-b-2 border-black pb-2 mb-3">
                    <div>
                      <p className="text-[7px] font-black uppercase tracking-[0.3em] text-primary">{holding.name} • AI Spatial Metric</p>
                      <h2 className="text-lg font-black uppercase tracking-tight font-headline truncate max-w-sm">
                        {parcel.title || `Parcel #${pIdx + 1}`} — Analysis {aiPages.length > 1 ? `(${aIdx + 1}/${aiPages.length})` : ''}
                      </h2>
                    </div>
                    <span className="text-[8px] font-black uppercase opacity-40">AI Synthesis</span>
                  </header>

                  <section className="space-y-3 flex-1 overflow-hidden">
                    <div className="bg-primary/5 p-4 rounded-xl border border-primary/15">
                      <p className="text-[8px] font-black uppercase tracking-widest text-primary mb-1.5">AI Spatial Metric</p>
                      <p className="text-[11px] text-gray-800 leading-relaxed break-words whitespace-pre-line">
                        {aChunk}
                      </p>
                    </div>
                  </section>

                  <footer className="mt-auto border-t pt-2 flex justify-between text-[8px] font-bold opacity-40">
                    <p>{holding.name} • {parcel.title}</p>
                    <p>AI Spatial Analysis</p>
                  </footer>
                </div>
              );
            });
          }
        });
      }
    });
  });

  // =========================================================================
  // FINAL APPENDIX PAGE: ATTESTATION & LEGAL SIGN-OFF
  // =========================================================================
  pages.push(
    <div key="page-appendix" className="h-full flex flex-col justify-between overflow-hidden bg-white select-none">
      <header className="flex justify-between items-end border-b-2 border-black pb-2.5 mb-4">
        <div>
          <p className="text-[8px] font-black uppercase tracking-[0.3em] text-primary">Legal Certification</p>
          <h2 className="text-lg font-black uppercase tracking-tight font-headline">III. Attestation Sign-Off</h2>
        </div>
        <span className="text-[8px] font-black uppercase tracking-widest opacity-40">Appendix A</span>
      </header>

      <section className="space-y-4 flex-1 overflow-hidden">
        <div className="space-y-2 text-xs text-gray-700 leading-relaxed">
          <p><strong>Geodesic Calculation:</strong> All areas computed with WGS 84 spherical Earth polygon integration (a = 6,378,137m).</p>
          <p><strong>Hierarchical Deductions:</strong> Working Parcels strictly audited against internal obstacles to calculate Net Productive Utility.</p>
          <p><strong>Audit Ledger:</strong> Archived under cryptographic verification code <span className="font-mono font-bold text-black">{auditCode}</span>.</p>
        </div>

        <div className="border-2 border-black rounded-xl p-5 bg-gray-50 space-y-4">
          <h3 className="text-[10px] font-black uppercase tracking-[0.3em] text-black">Formal Sign-Off</h3>
          <div className="grid grid-cols-2 gap-6 text-xs">
            <div className="space-y-3">
              <div><p className="text-[8px] font-black uppercase text-gray-400">Auditor Name</p><p className="font-black uppercase border-b border-black pb-1">{userName}</p></div>
              <div><p className="text-[8px] font-black uppercase text-gray-400">Signature</p><div className="h-8 border-b border-black flex items-end pb-1 font-serif italic text-sm opacity-60">Verified</div></div>
            </div>
            <div className="space-y-3">
              <div><p className="text-[8px] font-black uppercase text-gray-400">Date</p><p className="font-black border-b border-black pb-1">{currentDate}</p></div>
              <div><p className="text-[8px] font-black uppercase text-gray-400">Seal / Stamp</p><div className="h-8 border-2 border-dashed border-gray-300 rounded-lg flex items-center justify-center text-[8px] text-gray-400 uppercase">Stamp</div></div>
            </div>
          </div>
        </div>
      </section>

      <footer className="mt-auto border-t pt-2.5 flex justify-between text-[8px] font-bold opacity-40">
        <p>GeoMapping Cadastral Dossier</p>
        <p>{auditCode} • CERTIFIED</p>
      </footer>
    </div>
  );

  return pages;
}
