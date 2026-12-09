/**
 * @license
 * SPDX-License-Identifier: MIT
 */

import { resolveCountryCode } from "@/lib/regionCode";
import { worldRegionMapData } from "@/lib/worldRegionMapData";
import type { VPSNode } from "@/types";

export type RegionStatus = "online" | "offline" | "partial";

export type RegionStatusMapNode = Pick<
  VPSNode,
  | "id"
  | "name"
  | "flag"
  | "online"
  | "uptimeSec"
  | "cpuUsage"
  | "memoryTotal"
  | "memoryUsed"
  | "diskTotal"
  | "diskUsed"
  | "os"
  | "arch"
>;

export type RegionStatusRegion = {
  emoji: string;
  key: string;
  label: string;
  mapName: string;
  flagCode: string;
  total: number;
  online: number;
  offline: number;
  status: RegionStatus;
  nodes: RegionStatusMapNode[];
};

export type RegionStatusSummary = {
  regions: RegionStatusRegion[];
  totalNodes: number;
  onlineNodes: number;
  offlineNodes: number;
  unmappedNodes: RegionStatusMapNode[];
};

type RegionMeta = {
  key: string;
  label: string;
  mapName: string;
  flagCode: string;
};

/**
 * Deterministic ISO 3166-1 alpha-2 -> world-map-countries.json name overrides.
 * Decouples map matching from browser/OS ICU Intl.DisplayNames differences
 * (e.g. Safari/WebKit returning "China mainland" for CN, "Türkiye" for TR,
 * or abbreviated names in Natural Earth / world-atlas geometry).
 */
const REGION_META_OVERRIDES: Record<
  string,
  Partial<Pick<RegionMeta, "label" | "mapName">>
> = {
  CN: { label: "China", mapName: "China" },
  HK: { label: "Hong Kong", mapName: "Hong Kong" },
  MO: { label: "Macau", mapName: "Macao" },
  TW: { label: "Taiwan", mapName: "Taiwan" },
  US: { label: "United States", mapName: "United States of America" },
  TR: { label: "Turkey", mapName: "Turkey" },
  AG: { mapName: "Antigua and Barb." },
  AX: { mapName: "Åland" },
  BA: { mapName: "Bosnia and Herz." },
  BL: { mapName: "St-Barthélemy" },
  CD: { mapName: "Dem. Rep. Congo" },
  CF: { mapName: "Central African Rep." },
  CG: { mapName: "Congo" },
  CI: { mapName: "Côte d'Ivoire" },
  CK: { mapName: "Cook Is." },
  DO: { mapName: "Dominican Rep." },
  FK: { mapName: "Falkland Is." },
  GQ: { mapName: "Eq. Guinea" },
  KN: { mapName: "St. Kitts and Nevis" },
  KY: { mapName: "Cayman Is." },
  MF: { mapName: "St-Martin" },
  MH: { mapName: "Marshall Is." },
  MK: { mapName: "Macedonia" },
  MM: { mapName: "Myanmar" },
  MP: { mapName: "N. Mariana Is." },
  PM: { mapName: "St. Pierre and Miquelon" },
  PN: { mapName: "Pitcairn Is." },
  PS: { mapName: "Palestine" },
  SB: { mapName: "Solomon Is." },
  SS: { mapName: "S. Sudan" },
  SZ: { mapName: "eSwatini" },
  TT: { mapName: "Trinidad and Tobago" },
  VA: { mapName: "Vatican" },
  VG: { mapName: "British Virgin Is." },
  VI: { mapName: "U.S. Virgin Is." },
  WF: { mapName: "Wallis and Futuna Is." },
};

const englishRegionDisplayNames =
  typeof Intl !== "undefined" && typeof Intl.DisplayNames === "function"
    ? new Intl.DisplayNames(["en"], { type: "region" })
    : null;

function normalizeCountryKey(name: string): string {
  return name
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/\(.*?\)/g, " ")
    .replace(/\b(sar china|mainland)\b/gi, " ")
    .replace(/&/g, " and ")
    .replace(/[^a-z0-9]+/gi, " ")
    .trim()
    .toLowerCase();
}

const exactMapNames = new Set(worldRegionMapData.countries.map((c) => c.name));
const normalizedMapNameIndex = new Map<string, string>();
for (const country of worldRegionMapData.countries) {
  const norm = normalizeCountryKey(country.name);
  if (norm && !normalizedMapNameIndex.has(norm)) {
    normalizedMapNameIndex.set(norm, country.name);
  }
}

function resolveCanonicalMapName(candidate: string): string {
  if (exactMapNames.has(candidate)) return candidate;
  const normalized = normalizeCountryKey(candidate);
  return normalizedMapNameIndex.get(normalized) ?? candidate;
}

function getRegionStatus(online: number, offline: number): RegionStatus {
  if (online === 0) return "offline";
  if (offline === 0) return "online";
  return "partial";
}

function resolveRegionMetaFromFlagCode(flagCode: string): RegionMeta | null {
  if (flagCode === "UN") return null;

  const overrides = REGION_META_OVERRIDES[flagCode];
  const displayName = englishRegionDisplayNames?.of(flagCode)?.trim();
  const label = overrides?.label ?? displayName;
  const rawMapName = overrides?.mapName ?? displayName;
  if (!label || !rawMapName) return null;

  return {
    key: flagCode,
    label,
    mapName: resolveCanonicalMapName(rawMapName),
    flagCode,
  };
}

export function buildRegionStatusSummary(
  nodes: RegionStatusMapNode[],
): RegionStatusSummary {
  const regionMap = new Map<string, RegionStatusRegion>();
  const unmappedNodes: RegionStatusMapNode[] = [];

  for (const node of nodes) {
    const code = resolveCountryCode(node.flag);
    const regionMeta = code ? resolveRegionMetaFromFlagCode(code) : null;

    if (!regionMeta) {
      unmappedNodes.push(node);
      continue;
    }

    const existing = regionMap.get(regionMeta.key);
    if (existing) {
      existing.nodes.push(node);
      existing.total += 1;
      if (node.online) existing.online += 1;
      else existing.offline += 1;
      existing.status = getRegionStatus(existing.online, existing.offline);
      continue;
    }

    regionMap.set(regionMeta.key, {
      emoji: node.flag,
      key: regionMeta.key,
      label: regionMeta.label,
      mapName: regionMeta.mapName,
      flagCode: regionMeta.flagCode,
      total: 1,
      online: node.online ? 1 : 0,
      offline: node.online ? 0 : 1,
      status: node.online ? "online" : "offline",
      nodes: [node],
    });
  }

  const regions = Array.from(regionMap.values()).sort((left, right) => {
    if (right.total !== left.total) return right.total - left.total;
    if (right.online !== left.online) return right.online - left.online;
    return left.label.localeCompare(right.label);
  });

  const onlineNodes = nodes.filter((node) => node.online).length;

  return {
    regions,
    totalNodes: nodes.length,
    onlineNodes,
    offlineNodes: nodes.length - onlineNodes,
    unmappedNodes,
  };
}
