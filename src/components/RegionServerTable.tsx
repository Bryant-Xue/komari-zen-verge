/**
 * @license
 * SPDX-License-Identifier: MIT
 */

import React, { useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { ArrowLeft, ChevronRight, Search, X } from "lucide-react";
import { translations, formatMsg } from "@/lib/i18n";
import type { Lang } from "@/lib/i18n";
import type { RegionStatusRegion } from "@/lib/regionStatusMap";
import { Flag } from "@/components/Flag";
import { OsIcon } from "@/components/OsIcon";
import { formatUptime } from "@/lib/formatUnits";
import { zenType } from "@/lib/typography";
import { zenBorder, zenText } from "@/lib/zenSemantics";

interface RegionServerTableProps {
  region: RegionStatusRegion;
  lang: Lang;
  theme: "light" | "dark";
  onBack: () => void;
}

function osShortText(os: string, arch: string): string {
  const osKey = os.split(/[\s,._-]+/)[0]?.toUpperCase() || "OS";
  let archKey = arch.toUpperCase();
  if (archKey === "AARCH64") archKey = "ARM64";
  if (archKey === "X86_64") archKey = "AMD64";
  return archKey ? `${osKey} · ${archKey}` : osKey;
}

function clampPct(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.max(0, Math.min(100, Math.round(value)));
}

function metricToneClass(pct: number): string {
  if (pct >= 85) return "bg-zen-danger";
  if (pct >= 70) return "bg-zen-warning";
  return "bg-zen-success";
}

function MiniMetric({
  label,
  pct,
  online,
}: {
  label: string;
  pct: number;
  online: boolean;
}) {
  const safePct = online ? clampPct(pct) : 0;
  return (
    <span className="inline-flex items-center gap-1.5 font-mono text-[0.6875rem] tabular-nums">
      <span className="text-[0.625rem] uppercase tracking-wider text-zen-fg-faint">
        {label}
      </span>
      <span className="h-[3px] w-7 overflow-hidden rounded-full bg-zen-line">
        <span
          className={`block h-full rounded-full transition-[width] duration-300 ${
            online ? metricToneClass(safePct) : "bg-zen-fg-faint/40"
          }`}
          style={{ width: `${safePct}%` }}
        />
      </span>
      <span className="w-[26px] text-right font-semibold text-zen-fg-muted">
        {online ? `${safePct}%` : "—"}
      </span>
    </span>
  );
}

export function RegionServerTable({
  region,
  lang,
  onBack,
}: RegionServerTableProps) {
  const t = translations[lang];
  const navigate = useNavigate();
  const uptimeLabels = {
    day: t.unitDay,
    hour: t.unitHour,
    minute: t.unitMin,
    second: t.unitSec,
  };

  const [query, setQuery] = useState("");

  const sortedNodes = useMemo(() => {
    const q = query.trim().toLowerCase();
    const list = q
      ? region.nodes.filter(
          (node) =>
            node.name.toLowerCase().includes(q) ||
            node.os.toLowerCase().includes(q) ||
            node.arch.toLowerCase().includes(q),
        )
      : region.nodes;
    return [...list].sort((a, b) => Number(b.online) - Number(a.online));
  }, [region.nodes, query]);

  const showSearch = region.nodes.length > 6;

  const onlineRatio =
    region.total > 0 ? Math.round((region.online / region.total) * 100) : 0;

  const statusBarClass =
    region.status === "online"
      ? "bg-zen-success"
      : region.status === "partial"
        ? "bg-zen-warning"
        : "bg-zen-danger";

  const statusPillClass =
    region.status === "online"
      ? "border-zen-success/35 bg-zen-success/10 text-zen-success"
      : region.status === "partial"
        ? "border-zen-warning/35 bg-zen-warning/10 text-zen-warning"
        : "border-zen-danger/35 bg-zen-danger/10 text-zen-danger";

  return (
    <div
      className={`flex h-full max-md:max-h-[400px] min-h-0 flex-col overflow-hidden rounded-sm border ${zenBorder.default} bg-zen-surface/75`}
    >
      {/* Editorial Region Header */}
      <div className="shrink-0 border-b border-zen-line bg-zen-elevate/35 px-3.5 py-3">
        <div className="flex items-center justify-between gap-2.5">
          <div className="flex min-w-0 items-center gap-2.5">
            <Flag flag={region.emoji} className="h-5 w-5 shrink-0" />
            <div className="flex min-w-0 items-baseline gap-2">
              <h3 className={`truncate text-sm font-bold tracking-tight ${zenText.primary}`}>
                {region.label}
              </h3>
              <span className="shrink-0 rounded-sm border border-zen-line bg-zen-bg/60 px-1.5 py-px font-mono text-[0.625rem] font-bold uppercase tracking-wider text-zen-fg-faint">
                {region.flagCode}
              </span>
            </div>
          </div>

          <button
            type="button"
            onClick={onBack}
            aria-label={t.mapFocusBack}
            title={t.mapFocusBack}
            className={`inline-flex shrink-0 cursor-pointer items-center gap-1 rounded-sm border border-zen-line-strong bg-zen-bg/80 px-2 py-1 font-mono ${zenType.caption} font-semibold ${zenText.muted} transition-colors hover:border-zen-accent/50 hover:text-zen-accent`}
          >
            <ArrowLeft size={13} strokeWidth={2.25} aria-hidden />
            <span>{t.mapFocusBack}</span>
          </button>
        </div>

        {/* Summary Strip & Health Bar */}
        <div className="mt-2.5 flex items-center justify-between gap-3 font-mono text-[0.6875rem]">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
            <span
              className={`inline-flex items-center rounded-sm border px-1.5 py-0.5 font-bold leading-none ${statusPillClass}`}
            >
              {region.total} {t.mapNodes}
            </span>
            <span className="inline-flex items-center gap-1 text-zen-fg-muted">
              <span className="h-1.5 w-1.5 rounded-full bg-zen-success" aria-hidden />
              <span className="tabular-nums">{region.online}</span>
              <span className="text-zen-fg-faint">{t.mapStatusOnline}</span>
            </span>
            {region.offline > 0 ? (
              <span className="inline-flex items-center gap-1 text-zen-danger">
                <span className="h-1.5 w-1.5 rounded-full bg-zen-danger" aria-hidden />
                <span className="tabular-nums">{region.offline}</span>
                <span>{t.mapStatusOffline}</span>
              </span>
            ) : null}
          </div>
          <span className="shrink-0 tabular-nums text-zen-fg-faint">
            {onlineRatio}%
          </span>
        </div>

        <div className="mt-2 h-[2px] w-full overflow-hidden rounded-full bg-zen-line">
          <div
            className={`h-full rounded-full transition-[width] duration-500 ${statusBarClass}`}
            style={{ width: `${onlineRatio}%` }}
          />
        </div>

        {showSearch ? (
          <div className="relative mt-2.5">
            <Search
              size={12}
              strokeWidth={2}
              aria-hidden
              className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-zen-fg-faint"
            />
            <input
              type="text"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder={t.search}
              aria-label={t.search}
              className={`w-full rounded-sm border border-zen-line bg-zen-bg/70 py-1 pl-7 pr-7 font-mono text-xs ${zenText.primary} placeholder:text-zen-fg-faint focus:border-zen-accent/50 focus:outline-none transition-colors`}
            />
            {query ? (
              <button
                type="button"
                onClick={() => setQuery("")}
                aria-label={t.btnClose}
                className="absolute right-2 top-1/2 -translate-y-1/2 cursor-pointer text-zen-fg-faint hover:text-zen-fg-strong"
              >
                <X size={12} strokeWidth={2.2} aria-hidden />
              </button>
            ) : null}
          </div>
        ) : null}
      </div>

      {/* Scrollable Node List — Zero Horizontal Scroll */}
      <div className="zen-region-table__scroll min-h-0 flex-1 overflow-y-auto overflow-x-hidden divide-y divide-zen-line/80">
        {sortedNodes.length === 0 ? (
          <div
            className={`py-14 text-center ${zenText.subtle} font-sans text-xs uppercase tracking-[0.2em]`}
          >
            {formatMsg(t.mapRegionNodes, { count: 0 })}
          </div>
        ) : (
          sortedNodes.map((node, index) => {
            const rowDelay = `${Math.min(index, 12) * 20}ms`;
            const memPct =
              node.memoryTotal > 0
                ? (node.memoryUsed / node.memoryTotal) * 100
                : 0;
            const diskPct =
              node.diskTotal > 0 ? (node.diskUsed / node.diskTotal) * 100 : 0;

            return (
              <button
                key={node.id}
                type="button"
                onClick={() => navigate(`/instance/${node.id}`)}
                style={{ "--zen-row-delay": rowDelay } as React.CSSProperties}
                className={`zen-region-table__row group relative flex w-full cursor-pointer flex-col gap-1.5 px-3.5 py-2.5 text-left transition-colors duration-200 hover:bg-zen-elevate/70 focus-visible:bg-zen-elevate/70 focus-visible:outline-none ${
                  node.online ? "" : "opacity-50 grayscale-[40%]"
                }`}
              >
                <span
                  aria-hidden
                  className="pointer-events-none absolute inset-y-1.5 left-0 w-[2px] rounded-r bg-zen-accent opacity-0 transition-opacity duration-200 group-hover:opacity-100"
                />

                {/* Top row: Status + Name + Full Uptime + Chevron */}
                <div className="flex w-full min-w-0 items-center justify-between gap-2">
                  <div className="flex min-w-0 items-center gap-2">
                    <span
                      className={`h-2 w-2 shrink-0 rounded-full ${
                        node.online
                          ? "bg-zen-success shadow-[0_0_6px_rgba(16,185,129,0.45)]"
                          : "bg-zen-danger/80"
                      }`}
                      aria-hidden
                    />
                    <span
                      className={`truncate font-sans text-[0.8125rem] font-bold leading-snug ${zenText.primary} group-hover:text-zen-accent transition-colors`}
                      title={node.name}
                    >
                      {node.name}
                    </span>
                  </div>

                  <div className="flex shrink-0 items-center gap-1 font-mono text-[0.6875rem] tabular-nums text-zen-fg-muted">
                    <span>
                      {node.online
                        ? formatUptime(node.uptimeSec, uptimeLabels)
                        : t.mapStatusOffline}
                    </span>
                    <ChevronRight
                      size={13}
                      strokeWidth={2}
                      aria-hidden
                      className="text-zen-fg-faint transition-transform duration-200 group-hover:translate-x-0.5 group-hover:text-zen-accent"
                    />
                  </div>
                </div>

                {/* Bottom row: Full OS/Arch + Live CPU / MEM / DISK */}
                <div className="flex w-full min-w-0 flex-wrap items-center justify-between gap-x-3 gap-y-1 pl-4">
                  <span className="inline-flex min-w-0 items-center gap-1.5 font-mono text-[0.6875rem] text-zen-fg-subtle">
                    <OsIcon os={node.os} />
                    <span className="truncate">{osShortText(node.os, node.arch)}</span>
                  </span>

                  <div className="flex shrink-0 items-center gap-2.5">
                    <MiniMetric label="CPU" pct={node.cpuUsage} online={node.online} />
                    <MiniMetric label="MEM" pct={memPct} online={node.online} />
                    <span className="hidden sm:inline-flex">
                      <MiniMetric label="DSK" pct={diskPct} online={node.online} />
                    </span>
                  </div>
                </div>
              </button>
            );
          })
        )}
      </div>
    </div>
  );
}
