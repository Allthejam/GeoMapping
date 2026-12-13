/**
 * Natural agricultural parcel & holding sorter.
 *
 * Groups fields naturally by number/name (so Field 2 comes before Field 14,
 * and Field 14A / Field 14B stay grouped right after Field 14 Perimeter),
 * then orders within each field by role:
 *   1. Perimeter (Outer boundary)
 *   2. Working (Plowable / productive zones, e.g. 14A, 14B)
 *   3. Obstacle (Internal exclusions)
 *   4. Other / Distance lines
 */

const ROLE_ORDER: Record<string, number> = {
  perimeter: 1,
  working: 2,
  obstacle: 3,
}

function getBaseFieldKey(parcel: any): string {
  if (parcel?.fieldGroup && typeof parcel.fieldGroup === "string" && parcel.fieldGroup.trim()) {
    return parcel.fieldGroup.trim()
  }

  const title = (parcel?.title || "").trim()
  if (!title) return ""

  // Match common numbered agricultural field patterns: "Field 14", "Field 14A", "Filed 14 perimeter", "Plot 3B", "Paddock 7"
  const numberedMatch = title.match(/^(field|filed|plot|paddock|block|sector|parcel)\s*#?\s*(\d+)/i)
  if (numberedMatch) {
    const prefix = numberedMatch[1].toLowerCase() === "filed" ? "Field" : numberedMatch[1]
    return `${prefix} ${numberedMatch[2]}`
  }

  // Otherwise strip trailing role descriptors so "North Meadow Perimeter" & "North Meadow Working" stay together
  const stripped = title
    .replace(/\b(outer\s+)?(perimeter|perimiter|boundary|working|workable|plowable|ploughable|arable|obstacle|exclusion|part\s*[a-z0-9]*)\b/gi, "")
    .replace(/[-–—_]+$/g, "")
    .replace(/\s+/g, " ")
    .trim()

  return stripped || title
}

function getRoleRank(parcel: any): number {
  const role = (parcel?.role || "").toLowerCase()
  if (ROLE_ORDER[role] !== undefined) return ROLE_ORDER[role]

  // Fallback: infer from title if role isn't explicitly set
  const title = (parcel?.title || "").toLowerCase()
  if (title.includes("perimeter") || title.includes("perimiter") || title.includes("boundary")) return 1
  if (title.includes("obstacle") || title.includes("exclusion")) return 3
  if (parcel?.type === "distance") return 4
  return 2
}

export function sortParcelsNaturally<T extends Record<string, any>>(items: T[]): T[] {
  if (!Array.isArray(items) || items.length <= 1) return items || []

  return [...items].sort((a, b) => {
    const baseA = getBaseFieldKey(a)
    const baseB = getBaseFieldKey(b)

    // 1. Natural numeric comparison on base field name (Field 2 < Field 14 < Field 15)
    const baseCmp = baseA.localeCompare(baseB, undefined, { numeric: true, sensitivity: "base" })
    if (baseCmp !== 0) return baseCmp

    // 2. Role hierarchy within the same field (Perimeter -> Working -> Obstacle)
    const roleA = getRoleRank(a)
    const roleB = getRoleRank(b)
    if (roleA !== roleB) return roleA - roleB

    // 3. Natural comparison on full title (e.g. Field 14A Plowable < Field 14B Plowable)
    const titleA = (a?.title || "").trim()
    const titleB = (b?.title || "").trim()
    return titleA.localeCompare(titleB, undefined, { numeric: true, sensitivity: "base" })
  })
}

export function sortHoldingsNaturally<T extends { name: string; items: any[] }>(holdings: T[]): T[] {
  if (!Array.isArray(holdings)) return []

  return [...holdings]
    .sort((a, b) =>
      (a?.name || "").localeCompare(b?.name || "", undefined, { numeric: true, sensitivity: "base" })
    )
    .map((h) => ({
      ...h,
      items: sortParcelsNaturally(h.items || []),
    }))
}
