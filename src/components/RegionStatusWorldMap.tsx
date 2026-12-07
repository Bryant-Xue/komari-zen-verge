/**
 * @license
 * SPDX-License-Identifier: MIT
 */

import React, { useEffect, useMemo, useRef, useState } from "react";
import type { CSSProperties, PointerEvent } from "react";
import { Plus, Minus, LocateFixed, X } from "lucide-react";
import { translations, formatMsg } from "@/lib/i18n";
import type { Lang, Messages } from "@/lib/i18n";
import { Flag } from "@/components/Flag";
import { worldRegionMapData } from "@/lib/worldRegionMapData";
import {
  buildRegionStatusSummary,
  type RegionStatus,
  type RegionStatusMapNode,
  type RegionStatusRegion,
} from "@/lib/regionStatusMap";
import { zenType } from "@/lib/typography";
import { zenPopover, zenText } from "@/lib/zenSemantics";
import { RegionServerTable } from "@/components/RegionServerTable";
import "./RegionStatusWorldMap.css";

export type RegionStatusWorldMapNode = RegionStatusMapNode;

interface RegionStatusWorldMapProps {
  nodes: RegionStatusWorldMapNode[];
  theme: "light" | "dark";
  lang: Lang;
  /** Inline section on mobile; modal body on desktop popup. */
  presentation?: "inline" | "modal";
  /** Hide section title row (e.g. mobile collapsible inside header stats). */
  hideHeader?: boolean;
  /** Tighter layout when nested inside another panel. */
  embedded?: boolean;
}

type HoveredRegion = {
  regionKey: string;
  x: number;
  y: number;
  horizontal: "left" | "right";
  vertical: "above" | "below";
};

const MAP_W = worldRegionMapData.w;
const MAP_H = worldRegionMapData.h;
const DESKTOP_MQ = "(min-width: 768px)";
const MOBILE_MAP_WIDTH = 720;
const HOVER_CARD_GAP = 12;
const HOVER_CARD_MAX_WIDTH = 320;
const HOVER_CARD_FALLBACK_HEIGHT = 124;
const HOVER_CARD_EDGE_PADDING = 8;

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function boxGap(
  a: [number, number, number, number],
  b: [number, number, number, number],
): number {
  const dx = Math.max(0, a[0] - b[2], b[0] - a[2]);
  const dy = Math.max(0, a[1] - b[3], b[1] - a[3]);
  return Math.hypot(dx, dy);
}

/**
 * Compute bounding box of a country's main territory from its SVG pathData,
 * excluding distant overseas territories and antimeridian-wrapping exclaves.
 */
function computeMainlandBounds(
  pathData: string,
  fallback: [number, number, number, number],
): [number, number, number, number] {
  const subpaths = pathData.split(/(?=[Mm])/).filter((s) => s.trim().length > 0);
  if (subpaths.length <= 1) return fallback;

  type PolyInfo = {
    bounds: [number, number, number, number];
    area: number;
  };

  const polys: PolyInfo[] = [];
  const numRe = /-?\d+(?:\.\d+)?/g;

  for (const sub of subpaths) {
    const nums = sub.match(numRe);
    if (!nums || nums.length < 4) continue;

    let minX = Number.POSITIVE_INFINITY;
    let minY = Number.POSITIVE_INFINITY;
    let maxX = Number.NEGATIVE_INFINITY;
    let maxY = Number.NEGATIVE_INFINITY;
    const pts: [number, number][] = [];

    for (let i = 0; i + 1 < nums.length; i += 2) {
      const x = Number(nums[i]);
      const y = Number(nums[i + 1]);
      if (!Number.isFinite(x) || !Number.isFinite(y)) continue;
      pts.push([x, y]);
      if (x < minX) minX = x;
      if (y < minY) minY = y;
      if (x > maxX) maxX = x;
      if (y > maxY) maxY = y;
    }

    if (pts.length < 2) continue;

    let shoelace = 0;
    for (let i = 0; i < pts.length; i++) {
      const [x1, y1] = pts[i];
      const [x2, y2] = pts[(i + 1) % pts.length];
      shoelace += x1 * y2 - x2 * y1;
    }
    const area =
      Math.abs(shoelace) / 2 || Math.max(0, (maxX - minX) * (maxY - minY));

    polys.push({ bounds: [minX, minY, maxX, maxY], area });
  }

  if (polys.length === 0) return fallback;

  polys.sort((a, b) => b.area - a.area);
  const main = polys[0];
  const mainW = main.bounds[2] - main.bounds[0];
  const mainH = main.bounds[3] - main.bounds[1];
  // Merge nearby islands belonging to the mainland (e.g. Japan, UK, NZ)
  // while excluding distant overseas territories (e.g. French Guiana, Hawaii).
  const maxGap = clamp(Math.max(mainW, mainH) * 0.35, 16, 42);

  let [x0, y0, x1, y1] = main.bounds;
  for (let i = 1; i < polys.length; i++) {
    const candidate = polys[i].bounds;
    if (boxGap(main.bounds, candidate) <= maxGap) {
      x0 = Math.min(x0, candidate[0]);
      y0 = Math.min(y0, candidate[1]);
      x1 = Math.max(x1, candidate[2]);
      y1 = Math.max(y1, candidate[3]);
    }
  }

  return [x0, y0, x1, y1];
}

const STATUS_BADGE_CLASS: Record<RegionStatus, string> = {
  online: "border-zen-success/40 bg-zen-success/10 text-zen-success",
  partial: "border-zen-warning/40 bg-zen-warning/10 text-zen-warning",
  offline: "border-zen-danger/40 bg-zen-danger/10 text-zen-danger",
};

function statusLabel(t: Messages, status: RegionStatus): string {
  if (status === "online") return t.mapStatusOnline;
  if (status === "offline") return t.mapStatusOffline;
  return t.mapStatusPartial;
}

function RegionStatusPanel({
  region,
  lang,
  floating = false,
  className = "",
}: {
  region: RegionStatusRegion;
  lang: Lang;
  floating?: boolean;
  className?: string;
}) {
  const t = translations[lang];
  const shell = floating
    ? `px-2.5 py-2 font-mono normal-case ${zenType.caption} tracking-normal ${className}`
    : `rounded-sm border px-2.5 py-2 font-mono normal-case ${zenType.caption} tracking-normal ${zenPopover} ${className}`;

  return (
    <div className={shell}>
      <div className="flex items-start justify-between gap-3">
        <div className="flex min-w-0 items-center gap-2">
          <Flag flag={region.emoji} className="h-5 w-5" />
          <div className="min-w-0">
            <div className="text-[0.6875rem] font-bold uppercase tracking-wider text-zen-fg-faint">
              {region.flagCode}
            </div>
            <div className="truncate font-bold text-zen-fg-strong">
              {region.label}
            </div>
          </div>
        </div>
        <span
          className={`shrink-0 whitespace-nowrap rounded-sm border px-1.5 py-0.5 text-[0.6875rem] font-bold ${STATUS_BADGE_CLASS[region.status]}`}
        >
          {statusLabel(t, region.status)}
        </span>
      </div>

      <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-zen-fg-muted">
        <span className="font-bold text-zen-fg-strong">
          {region.total} {t.mapNodes}
        </span>
        <span className="inline-flex items-center gap-1">
          <span className="h-1.5 w-1.5 rounded-full bg-zen-success" aria-hidden />
          {region.online} {t.mapStatusOnline}
        </span>
        <span className="inline-flex items-center gap-1">
          <span className="h-1.5 w-1.5 rounded-full bg-zen-danger" aria-hidden />
          {region.offline} {t.mapStatusOffline}
        </span>
      </div>

      <ul className="mt-1.5 max-h-44 space-y-0.5 overflow-y-auto border-t border-zen-line pt-1.5">
        {region.nodes.map((node) => (
          <li
            key={node.id}
            className={`flex min-w-0 items-center gap-1.5 leading-snug ${
              node.online ? "" : "opacity-60"
            }`}
          >
            <span
              className={`shrink-0 ${
                node.online ? "text-zen-success" : "text-zen-fg-subtle"
              }`}
              aria-hidden
            >
              {node.online ? "●" : "○"}
            </span>
            <span className="min-w-0 flex-1 truncate" title={node.name}>
              {node.name}
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}

export const RegionStatusWorldMap = React.memo(function RegionStatusWorldMap({
  nodes,
  theme,
  lang,
  presentation = "inline",
  hideHeader = false,
  embedded = false,
}: RegionStatusWorldMapProps) {
  const isModal = presentation === "modal";
  const layoutRef = useRef<HTMLDivElement>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const surfaceRef = useRef<HTMLDivElement>(null);
  const svgRef = useRef<SVGSVGElement>(null);
  const hoverCardRef = useRef<HTMLDivElement>(null);
  const hoverFrameRef = useRef<number | null>(null);
  const pendingHoverPositionRef = useRef<
    Omit<HoveredRegion, "regionKey"> | null
  >(null);
  const [hovered, setHovered] = useState<HoveredRegion | null>(null);
  const [focusedKey, setFocusedKey] = useState<string | null>(null);
  const [isDesktop, setIsDesktop] = useState(
    () =>
      typeof window !== "undefined" &&
      window.matchMedia(DESKTOP_MQ).matches,
  );
  const summary = useMemo(() => buildRegionStatusSummary(nodes), [nodes]);
  const t = translations[lang];
  const effectiveDesktop = isModal || isDesktop;

  const activeRegionsByMapName = useMemo(
    () => new Map(summary.regions.map((region) => [region.mapName, region])),
    [summary.regions],
  );

  const projectedMap = useMemo(() => {
    const countries = worldRegionMapData.countries.map((country) => {
      const activeRegion = activeRegionsByMapName.get(country.name) ?? null;
      return {
        ...country,
        activeRegion,
        marker: activeRegion ? country.smallRegionMarker : null,
      };
    });

    return {
      spherePath: worldRegionMapData.spherePath,
      graticulePath: worldRegionMapData.graticulePath,
      countries,
    };
  }, [activeRegionsByMapName]);

  const hoverRegion =
    summary.regions.find((region) => region.key === hovered?.regionKey) ?? null;
  const focusedRegion =
    summary.regions.find((region) => region.key === focusedKey) ?? null;
  const [renderedFocusedRegion, setRenderedFocusedRegion] =
    useState<RegionStatusRegion | null>(focusedRegion);
  const hoverPosition = hovered
    ? pendingHoverPositionRef.current ?? hovered
    : null;

  useEffect(() => {
    if (focusedRegion) {
      setRenderedFocusedRegion(focusedRegion);
      return;
    }
    const timer = window.setTimeout(() => {
      setRenderedFocusedRegion(null);
    }, 450);
    return () => window.clearTimeout(timer);
  }, [focusedRegion]);

  const viewBoxTupleRef = useRef<[number, number, number, number]>([
    0,
    0,
    MAP_W,
    MAP_H,
  ]);
  const viewBoxTargetRef = useRef<[number, number, number, number] | null>(null);
  const viewBoxStrRef = useRef(`0 0 ${MAP_W} ${MAP_H}`);
  const viewBoxFrameRef = useRef<number | null>(null);
  const wheelFrameRef = useRef<number | null>(null);
  const lastFocusedKeyRef = useRef<string | null>(null);
  const focusedAspectRef = useRef<number>(1.25);
  const dragRef = useRef<{
    pointerId: number;
    startX: number;
    startY: number;
    viewBox: [number, number, number, number];
    captured: boolean;
  } | null>(null);
  const movedRef = useRef(false);
  const suppressClickRef = useRef(false);
  const [isPanning, setIsPanning] = useState(false);

  const applyViewBox = React.useCallback(
    (next: [number, number, number, number]) => {
      viewBoxTupleRef.current = next;
      const formatted = next.map((value) => Number(value.toFixed(3))).join(" ");
      viewBoxStrRef.current = formatted;
      svgRef.current?.setAttribute("viewBox", formatted);
    },
    [],
  );

  const cancelViewBoxAnimation = React.useCallback(() => {
    if (viewBoxFrameRef.current !== null) {
      window.cancelAnimationFrame(viewBoxFrameRef.current);
      viewBoxFrameRef.current = null;
    }
    if (wheelFrameRef.current !== null) {
      window.cancelAnimationFrame(wheelFrameRef.current);
      wheelFrameRef.current = null;
    }
    viewBoxTargetRef.current = null;
  }, []);

  const regionViewBox = useMemo(() => {
    if (!focusedRegion) return null;
    const countries = projectedMap.countries.filter(
      (country) => country.activeRegion?.key === focusedRegion.key,
    );
    if (countries.length === 0) return null;

    let x0 = Number.POSITIVE_INFINITY;
    let y0 = Number.POSITIVE_INFINITY;
    let x1 = Number.NEGATIVE_INFINITY;
    let y1 = Number.NEGATIVE_INFINITY;
    for (const country of countries) {
      const [minX, minY, maxX, maxY] = computeMainlandBounds(
        country.pathData,
        country.bounds,
      );
      x0 = Math.min(x0, minX);
      y0 = Math.min(y0, minY);
      x1 = Math.max(x1, maxX);
      y1 = Math.max(y1, maxY);
    }

    const spanX = Math.max(0.2, x1 - x0);
    const spanY = Math.max(0.2, y1 - y0);
    // Use proportional padding with a high zoom ceiling so tiny regions
    // (e.g. Hong Kong, Singapore, Macao) fill a similar visual share as major countries.
    const isTiny = Math.max(spanX, spanY) < 6;
    const padRatio = isTiny ? 0.65 : 0.22;
    const padX = spanX * padRatio;
    const padY = spanY * padRatio;
    const width = spanX + padX * 2;
    const height = spanY + padY * 2;

    // Match the focused map box's actual aspect ratio on desktop so the zoomed
    // territory fills the full height cleanly without vertical shrinking.
    const boxAspect = effectiveDesktop ? focusedAspectRef.current : MAP_W / MAP_H;
    const rawViewW = Math.max(width, height * boxAspect);
    const minViewW = MAP_W / 260;
    const maxViewW = MAP_W / 2.2;
    const viewW = clamp(rawViewW, minViewW, maxViewW);
    const viewH = viewW / boxAspect;
    const cx = (x0 + x1) / 2;
    const cy = (y0 + y1) / 2;
    const clampedX = clamp(cx - viewW / 2, -viewW * 0.15, MAP_W - viewW * 0.85);
    const clampedY = clamp(cy - viewH / 2, -viewH * 0.15, MAP_H - viewH * 0.85);
    return [clampedX, clampedY, viewW, viewH] as [
      number,
      number,
      number,
      number,
    ];
  }, [focusedRegion, projectedMap, effectiveDesktop]);

  const regionViewBoxRef = useRef(regionViewBox);
  regionViewBoxRef.current = regionViewBox;

  const animateViewBox = React.useCallback(
    (to: [number, number, number, number]) => {
      cancelViewBoxAnimation();

      const [fx, fy, fw, fh] = viewBoxTupleRef.current;
      const from: [number, number, number, number] = [fx, fy, fw, fh];
      const start = performance.now();
      const duration = 480;
      const tick = (now: number) => {
        const progress = Math.min(1, (now - start) / duration);
        const eased = 1 - Math.pow(1 - progress, 4);
        const next: [number, number, number, number] = [
          from[0] + (to[0] - from[0]) * eased,
          from[1] + (to[1] - from[1]) * eased,
          from[2] + (to[2] - from[2]) * eased,
          from[3] + (to[3] - from[3]) * eased,
        ];
        applyViewBox(next);
        if (progress < 1) {
          viewBoxFrameRef.current = window.requestAnimationFrame(tick);
        } else {
          viewBoxFrameRef.current = null;
        }
      };
      viewBoxFrameRef.current = window.requestAnimationFrame(tick);
    },
    [applyViewBox, cancelViewBoxAnimation],
  );

  const startPan = React.useCallback(
    (event: PointerEvent<SVGSVGElement>) => {
      if (!focusedKey) return;
      if (event.pointerType === "mouse" && event.button !== 0) return;
      cancelViewBoxAnimation();
      dragRef.current = {
        pointerId: event.pointerId,
        startX: event.clientX,
        startY: event.clientY,
        viewBox: [
          viewBoxTupleRef.current[0],
          viewBoxTupleRef.current[1],
          viewBoxTupleRef.current[2],
          viewBoxTupleRef.current[3],
        ],
        captured: false,
      };
      movedRef.current = false;
    },
    [focusedKey, cancelViewBoxAnimation],
  );

  const panMove = React.useCallback(
    (event: PointerEvent<SVGSVGElement>) => {
      const drag = dragRef.current;
      if (!drag || drag.pointerId !== event.pointerId) return;
      const svg = svgRef.current;
      if (!svg) return;
      const rect = svg.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return;

      const dx = event.clientX - drag.startX;
      const dy = event.clientY - drag.startY;
      if (!movedRef.current) {
        if (Math.hypot(dx, dy) <= 4) return;
        movedRef.current = true;
        setIsPanning(true);
        setHovered(null);
        if (!drag.captured) {
          try {
            svg.setPointerCapture?.(event.pointerId);
            drag.captured = true;
          } catch {
            // Ignore pointer capture errors on synthetic events.
          }
        }
      }

      const [vx, vy, vw, vh] = drag.viewBox;
      const pxPerUnit = Math.min(rect.width / vw, rect.height / vh);
      if (pxPerUnit <= 0) return;

      const nextVx = clamp(
        vx - dx / pxPerUnit,
        -vw * 0.5,
        MAP_W - vw * 0.5,
      );
      const nextVy = clamp(
        vy - dy / pxPerUnit,
        -vh * 0.5,
        MAP_H - vh * 0.5,
      );
      applyViewBox([nextVx, nextVy, vw, vh]);
    },
    [applyViewBox],
  );

  const endPan = React.useCallback((event?: PointerEvent<SVGSVGElement>) => {
    const drag = dragRef.current;
    if (drag) {
      if (drag.captured && event) {
        try {
          event.currentTarget.releasePointerCapture?.(drag.pointerId);
        } catch {
          // Ignore if pointer capture was already released.
        }
      }
      dragRef.current = null;
      if (movedRef.current) {
        suppressClickRef.current = true;
        window.setTimeout(() => {
          suppressClickRef.current = false;
        }, 60);
      }
    }
    setIsPanning(false);
  }, []);

  // Only animate when focusedKey itself changes; live polling updates must
  // never snap the map back while the user is viewing or panning.
  useEffect(() => {
    if (focusedKey === lastFocusedKeyRef.current) return;
    lastFocusedKeyRef.current = focusedKey;
    animateViewBox(
      focusedKey ? (regionViewBoxRef.current ?? [0, 0, MAP_W, MAP_H]) : [0, 0, MAP_W, MAP_H],
    );
  }, [focusedKey, animateViewBox]);

  // Smooth wheel zoom anchored at cursor while focused.
  useEffect(() => {
    const svg = svgRef.current;
    if (!svg || !focusedKey) return;

    const stepWheelAnimation = () => {
      const target = viewBoxTargetRef.current;
      if (!target) {
        wheelFrameRef.current = null;
        return;
      }
      const cur = viewBoxTupleRef.current;
      const alpha = 0.24;
      const next: [number, number, number, number] = [
        cur[0] + (target[0] - cur[0]) * alpha,
        cur[1] + (target[1] - cur[1]) * alpha,
        cur[2] + (target[2] - cur[2]) * alpha,
        cur[3] + (target[3] - cur[3]) * alpha,
      ];
      const done =
        Math.abs(target[0] - next[0]) < 0.05 &&
        Math.abs(target[1] - next[1]) < 0.05 &&
        Math.abs(target[2] - next[2]) < 0.05 &&
        Math.abs(target[3] - next[3]) < 0.05;

      if (done) {
        applyViewBox(target);
        viewBoxTargetRef.current = null;
        wheelFrameRef.current = null;
      } else {
        applyViewBox(next);
        wheelFrameRef.current = window.requestAnimationFrame(stepWheelAnimation);
      }
    };

    const onWheel = (event: WheelEvent) => {
      event.preventDefault();
      if (viewBoxFrameRef.current !== null) {
        window.cancelAnimationFrame(viewBoxFrameRef.current);
        viewBoxFrameRef.current = null;
      }

      const rect = svg.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return;

      const base = viewBoxTargetRef.current ?? viewBoxTupleRef.current;
      const [vx, vy, vw, vh] = base;
      const factor = event.deltaY > 0 ? 1.16 : 1 / 1.16;
      const currentScale = MAP_W / vw;
      const nextScale = clamp(currentScale / factor, 1.2, 300);
      const nextW = MAP_W / nextScale;
      const nextH = (vh / vw) * nextW;

      const pxPerUnit = Math.min(rect.width / vw, rect.height / vh);
      const renderedW = vw * pxPerUnit;
      const renderedH = vh * pxPerUnit;
      const offsetX = (rect.width - renderedW) / 2;
      const offsetY = (rect.height - renderedH) / 2;
      const relX = clamp((event.clientX - rect.left - offsetX) / renderedW, 0, 1);
      const relY = clamp((event.clientY - rect.top - offsetY) / renderedH, 0, 1);

      const anchorX = vx + relX * vw;
      const anchorY = vy + relY * vh;
      const nextVx = clamp(anchorX - relX * nextW, -nextW * 0.5, MAP_W - nextW * 0.5);
      const nextVy = clamp(anchorY - relY * nextH, -nextH * 0.5, MAP_H - nextH * 0.5);

      viewBoxTargetRef.current = [nextVx, nextVy, nextW, nextH];
      if (wheelFrameRef.current === null) {
        wheelFrameRef.current = window.requestAnimationFrame(stepWheelAnimation);
      }
    };

    svg.addEventListener("wheel", onWheel, { passive: false });
    return () => {
      svg.removeEventListener("wheel", onWheel);
      if (wheelFrameRef.current !== null) {
        window.cancelAnimationFrame(wheelFrameRef.current);
        wheelFrameRef.current = null;
      }
      viewBoxTargetRef.current = null;
    };
  }, [focusedKey, applyViewBox]);

  useEffect(() => {
    const mq = window.matchMedia(DESKTOP_MQ);
    const onChange = () => {
      setIsDesktop(mq.matches);
      setHovered(null);
    };
    onChange();
    mq.addEventListener("change", onChange);
    return () => mq.removeEventListener("change", onChange);
  }, []);

  // Keep desktop map + side panel height locked to the full layout's natural
  // 25:14 world-map height so opening the side panel never shrinks vertical
  // height while still filling large screens without awkward empty margins.
  useEffect(() => {
    const el = layoutRef.current;
    if (!el || !effectiveDesktop) return;

    const updateHeight = () => {
      const width = el.clientWidth;
      if (width <= 0) return;
      const naturalH = Math.round((width * MAP_H) / MAP_W);
      const maxViewportH = Math.round(window.innerHeight * (isModal ? 0.68 : 0.76));
      const clampedH = clamp(naturalH, 360, Math.max(420, maxViewportH));
      el.style.setProperty("--zen-map-height", `${clampedH}px`);
      const focusedMapW = Math.max(240, (width * 1.15) / 2.15 - 8);
      focusedAspectRef.current = clamp(focusedMapW / clampedH, 0.75, 1.8);
    };

    updateHeight();
    if (typeof ResizeObserver === "undefined") {
      window.addEventListener("resize", updateHeight);
      return () => window.removeEventListener("resize", updateHeight);
    }

    const observer = new ResizeObserver(updateHeight);
    observer.observe(el);
    window.addEventListener("resize", updateHeight);
    return () => {
      observer.disconnect();
      window.removeEventListener("resize", updateHeight);
    };
  }, [effectiveDesktop, isModal]);

  useEffect(() => {
    if (isDesktop) return;
    const scroller = scrollRef.current;
    if (!scroller) return;
    const center = Math.max(0, (scroller.scrollWidth - scroller.clientWidth) / 2);
    scroller.scrollLeft = center;
  }, [isDesktop, summary.regions.length]);

  const getHoverPosition = React.useCallback(
    (event: PointerEvent<SVGElement>): Omit<HoveredRegion, "regionKey"> => {
      const surfaceRect = surfaceRef.current?.getBoundingClientRect();
      const boundsWidth = surfaceRect?.width ?? window.innerWidth;
      const boundsHeight = surfaceRect?.height ?? window.innerHeight;
      const x = surfaceRect ? event.clientX - surfaceRect.left : event.clientX;
      const y = surfaceRect ? event.clientY - surfaceRect.top : event.clientY;
      const hoverCard = hoverCardRef.current;
      const cardWidth =
        hoverCard?.offsetWidth ??
        Math.min(
          HOVER_CARD_MAX_WIDTH,
          Math.max(0, boundsWidth - HOVER_CARD_EDGE_PADDING * 2),
        );
      const cardHeight =
        hoverCard?.offsetHeight ?? HOVER_CARD_FALLBACK_HEIGHT;
      const spaceRight = boundsWidth - x - HOVER_CARD_GAP;
      const spaceLeft = x - HOVER_CARD_GAP;
      const spaceBelow = boundsHeight - y - HOVER_CARD_GAP;
      const spaceAbove = y - HOVER_CARD_GAP;

      return {
        x,
        y,
        horizontal:
          spaceRight >= cardWidth || spaceRight >= spaceLeft ? "right" : "left",
        vertical:
          spaceBelow >= cardHeight || spaceBelow >= spaceAbove ? "below" : "above",
      };
    },
    [],
  );

  const applyHoverPosition = React.useCallback(
    (position: Omit<HoveredRegion, "regionKey">) => {
      const hoverCard = hoverCardRef.current;
      if (!hoverCard) return;

      hoverCard.style.setProperty("--zen-map-hover-x", `${position.x}px`);
      hoverCard.style.setProperty("--zen-map-hover-y", `${position.y}px`);
      hoverCard.dataset.horizontal = position.horizontal;
      hoverCard.dataset.vertical = position.vertical;
    },
    [],
  );

  const queueHoverPosition = React.useCallback(
    (position: Omit<HoveredRegion, "regionKey">) => {
      pendingHoverPositionRef.current = position;
      if (hoverFrameRef.current !== null) return;

      hoverFrameRef.current = window.requestAnimationFrame(() => {
        hoverFrameRef.current = null;
        const nextPosition = pendingHoverPositionRef.current;
        if (nextPosition) applyHoverPosition(nextPosition);
      });
    },
    [applyHoverPosition],
  );

  const updateHoveredRegion = React.useCallback(
    (event: PointerEvent<SVGElement>, region: RegionStatusRegion) => {
      if (dragRef.current) return;
      const position = getHoverPosition(event);
      setHovered({ regionKey: region.key, ...position });
      queueHoverPosition(position);
    },
    [getHoverPosition, queueHoverPosition],
  );

  const updateHoverPosition = React.useCallback(
    (event: PointerEvent<SVGElement>) => {
      if (dragRef.current) return;
      queueHoverPosition(getHoverPosition(event));
    },
    [getHoverPosition, queueHoverPosition],
  );

  const clearHoveredRegion = React.useCallback(() => {
    setHovered(null);
    pendingHoverPositionRef.current = null;
    if (hoverFrameRef.current !== null) {
      window.cancelAnimationFrame(hoverFrameRef.current);
      hoverFrameRef.current = null;
    }
  }, []);

  useEffect(
    () => () => {
      if (hoverFrameRef.current !== null) {
        window.cancelAnimationFrame(hoverFrameRef.current);
      }
      if (viewBoxFrameRef.current !== null) {
        window.cancelAnimationFrame(viewBoxFrameRef.current);
      }
    },
    [],
  );

  useEffect(() => {
    if (!focusedKey) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      event.stopImmediatePropagation();
      setFocusedKey(null);
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [focusedKey]);

  if (summary.totalNodes === 0) return null;

  const selectRegion = (region: RegionStatusRegion) => {
    setFocusedKey((prev) => (prev === region.key ? null : region.key));
    setHovered(null);
  };

  const exitFocus = () => setFocusedKey(null);

  const zoomByFactor = React.useCallback(
    (factor: number) => {
      const [vx, vy, vw, vh] = viewBoxTupleRef.current;
      const currentScale = MAP_W / vw;
      const nextScale = clamp(currentScale * factor, 1.2, 300);
      const nextW = MAP_W / nextScale;
      const nextH = (vh / vw) * nextW;
      const cx = vx + vw / 2;
      const cy = vy + vh / 2;
      const nextVx = clamp(cx - nextW / 2, -nextW * 0.5, MAP_W - nextW * 0.5);
      const nextVy = clamp(cy - nextH / 2, -nextH * 0.5, MAP_H - nextH * 0.5);
      animateViewBox([nextVx, nextVy, nextW, nextH]);
    },
    [animateViewBox],
  );

  const recenterFocus = React.useCallback(() => {
    if (regionViewBoxRef.current) {
      animateViewBox(regionViewBoxRef.current);
    }
  }, [animateViewBox]);

  const countryAriaLabel = (region: RegionStatusRegion | null, fallback: string) =>
    region
      ? formatMsg(t.mapCountrySummary, {
          name: region.label,
          total: region.total,
          online: region.online,
          offline: region.offline,
        })
      : fallback;

  return (
    <section
      aria-label={isModal || hideHeader ? undefined : t.lblNodeDistribution}
      className={isModal || embedded ? "w-full" : "w-full max-md:-mx-4 max-md:w-[calc(100%+2rem)]"}
    >
      {!isModal && !hideHeader ? (
        <div className="mb-1 flex items-center gap-3 md:mb-2.5 max-md:px-4">
          <span
            className={`${zenType.section} zen-track-tight ${zenText.subtle} font-mono uppercase shrink-0`}
          >
            {t.lblNodeDistribution}
          </span>
          <span className="h-px flex-1 bg-zen-line" aria-hidden />
          <span
            className={`md:hidden shrink-0 ${zenType.caption} ${zenText.subtle} font-mono normal-case tracking-normal`}
          >
            {t.mapScrollHint}
          </span>
        </div>
      ) : null}

      {isModal ? (
        <div className="mb-2 flex flex-wrap items-center gap-1.5 font-mono">
          <span
            className={`rounded-sm border border-zen-line px-1.5 py-0.5 text-[0.6875rem] ${zenText.muted}`}
          >
            {formatMsg(t.mapServers, { count: summary.totalNodes })}
          </span>
          <span className="rounded-sm border border-zen-success/30 bg-zen-success/10 px-1.5 py-0.5 text-[0.6875rem] text-zen-success">
            {formatMsg(t.mapOnlineCount, { count: summary.onlineNodes })}
          </span>
          <span className="rounded-sm border border-zen-danger/30 bg-zen-danger/10 px-1.5 py-0.5 text-[0.6875rem] text-zen-danger">
            {formatMsg(t.mapOfflineCount, { count: summary.offlineNodes })}
          </span>
          <span
            className={`rounded-sm border border-zen-line px-1.5 py-0.5 text-[0.6875rem] ${zenText.muted}`}
          >
            {formatMsg(t.mapActiveCountries, { count: summary.regions.length })}
          </span>
        </div>
      ) : null}

      <div
        ref={layoutRef}
        className="zen-region-map__focus-layout"
        data-focused={focusedRegion ? "true" : "false"}
      >
        <div className={isModal ? "min-w-0" : "min-w-0 max-md:relative"}>
          {!isModal ? (
            <>
              <div
                className={`pointer-events-none absolute inset-y-0 left-0 z-[1] w-5 md:hidden bg-gradient-to-r ${
                  theme === "dark" ? "from-zen-bg/95" : "from-zen-bg/90"
                } to-transparent`}
                aria-hidden
              />
              <div
                className={`pointer-events-none absolute inset-y-0 right-0 z-[1] w-6 md:hidden bg-gradient-to-l ${
                  theme === "dark" ? "from-zen-bg/95" : "from-zen-bg/90"
                } to-transparent`}
                aria-hidden
              />
            </>
          ) : null}

        <div
          ref={scrollRef}
          className={
            isModal || focusedKey
              ? undefined
              : "max-md:overflow-x-auto max-md:overscroll-x-contain max-md:snap-x max-md:snap-mandatory max-md:touch-auto max-md:[scrollbar-width:none] max-md:[&::-webkit-scrollbar]:hidden"
          }
        >
          <div
            className={
              isModal
                ? "zen-region-map__stage mx-auto touch-manipulation"
                : "zen-region-map__stage mx-auto touch-manipulation max-md:min-w-[720px] max-md:w-[720px] max-md:shrink-0 max-md:snap-center"
            }
            style={
              !effectiveDesktop
                ? { width: MOBILE_MAP_WIDTH, minWidth: MOBILE_MAP_WIDTH }
                : undefined
            }
          >
            <div
              ref={surfaceRef}
              className="zen-region-map__surface"
            >
              <svg
                ref={svgRef}
                viewBox={viewBoxStrRef.current}
                className={`zen-region-map__svg${
                  focusedKey ? " cursor-grab touch-none select-none" : ""
                }${isPanning ? " cursor-grabbing" : ""}`}
                role="img"
                aria-label={t.lblNodeDistribution}
                onPointerDown={startPan}
                onPointerMove={panMove}
                onPointerUp={endPan}
                onPointerCancel={endPan}
                onClick={
                  focusedKey
                    ? () => {
                        if (!suppressClickRef.current) exitFocus();
                      }
                    : undefined
                }
              >
                <defs>
                  <clipPath id="zen-region-map-sphere-clip">
                    <path d={projectedMap.spherePath} />
                  </clipPath>
                </defs>
                <path
                  d={projectedMap.spherePath}
                  className="zen-region-map__ocean"
                />
                <g clipPath="url(#zen-region-map-sphere-clip)">
                  <path
                    d={projectedMap.graticulePath}
                    className="zen-region-map__graticule"
                  />

                  <g>
                    {projectedMap.countries.map((country) => {
                      const region = country.activeRegion;
                      const isSelected = Boolean(
                        region &&
                          (hovered?.regionKey === region.key ||
                            focusedKey === region.key),
                      );

                      return (
                        <g key={country.name}>
                          <path
                            d={country.pathData}
                            className={`zen-region-map__country${
                              region ? " is-active" : ""
                            }${region ? ` status-${region.status}` : ""}${
                              isSelected ? " is-selected" : ""
                            }`}
                            aria-label={countryAriaLabel(region, country.name)}
                            onPointerEnter={
                              region
                                ? (event) => updateHoveredRegion(event, region)
                                : undefined
                            }
                            onPointerMove={
                              region ? updateHoverPosition : undefined
                            }
                            onPointerLeave={
                              region ? clearHoveredRegion : undefined
                            }
                            onClick={
                              region
                                ? (event) => {
                                    event.stopPropagation();
                                    if (!suppressClickRef.current) {
                                      selectRegion(region);
                                    }
                                  }
                                : undefined
                            }
                          />
                        </g>
                      );
                    })}
                  </g>

                  {!focusedKey ? (
                    <g>
                      {projectedMap.countries
                        .filter((country) => country.activeRegion && country.marker)
                        .map((country) => {
                          const region = country.activeRegion;
                          const marker = country.marker;
                          if (!region || !marker) return null;

                          const isSelected = hovered?.regionKey === region.key;

                          return (
                            <g
                              key={`${country.name}-marker`}
                              className={`zen-region-map__marker status-${region.status}${
                                isSelected ? " is-selected" : ""
                              }`}
                              aria-label={countryAriaLabel(region, country.name)}
                              onPointerEnter={(event) =>
                                updateHoveredRegion(event, region)
                              }
                              onPointerMove={updateHoverPosition}
                              onPointerLeave={clearHoveredRegion}
                              onClick={(event) => {
                                event.stopPropagation();
                                if (!suppressClickRef.current) {
                                  selectRegion(region);
                                }
                              }}
                            >
                              <circle
                                cx={marker.x}
                                cy={marker.y}
                                r="9"
                                className="zen-region-map__marker-halo"
                              />
                              <circle
                                cx={marker.x}
                                cy={marker.y}
                                r="4.2"
                                className="zen-region-map__marker-dot"
                              />
                            </g>
                          );
                        })}
                    </g>
                  ) : null}
                </g>
              </svg>

              {focusedKey ? (
                <div
                  className="zen-region-map__hud"
                  onClick={(event) => event.stopPropagation()}
                  onPointerDown={(event) => event.stopPropagation()}
                >
                  <button
                    type="button"
                    className="zen-region-map__hud-btn"
                    onClick={() => zoomByFactor(1.45)}
                    aria-label="Zoom in"
                    title="+"
                  >
                    <Plus size={14} strokeWidth={2.2} aria-hidden />
                  </button>
                  <button
                    type="button"
                    className="zen-region-map__hud-btn"
                    onClick={() => zoomByFactor(1 / 1.45)}
                    aria-label="Zoom out"
                    title="−"
                  >
                    <Minus size={14} strokeWidth={2.2} aria-hidden />
                  </button>
                  <span className="zen-region-map__hud-sep" aria-hidden />
                  <button
                    type="button"
                    className="zen-region-map__hud-btn"
                    onClick={recenterFocus}
                    aria-label="Recenter"
                    title={focusedRegion?.label}
                  >
                    <LocateFixed size={14} strokeWidth={2} aria-hidden />
                  </button>
                  <button
                    type="button"
                    className="zen-region-map__hud-btn"
                    onClick={exitFocus}
                    aria-label={t.mapFocusBack}
                    title={t.mapFocusBack}
                  >
                    <X size={14} strokeWidth={2.2} aria-hidden />
                  </button>
                </div>
              ) : null}

              <div
                className="zen-region-map__legend"
                data-compact={focusedKey ? "true" : "false"}
              >
                <div className="zen-region-map__legend-card">
                  <div className="zen-region-map__legend-items">
                    <span className="zen-region-map__legend-item">
                      <span className="zen-region-map__legend-dot status-online" />
                      {t.mapLegendOnline}
                    </span>
                    <span className="zen-region-map__legend-item">
                      <span className="zen-region-map__legend-dot status-partial" />
                      {t.mapLegendPartial}
                    </span>
                    <span className="zen-region-map__legend-item">
                      <span className="zen-region-map__legend-dot status-offline" />
                      {t.mapLegendOffline}
                    </span>
                  </div>
                </div>
              </div>

              {effectiveDesktop &&
              hoverRegion &&
              hoverRegion.key !== focusedKey &&
              hoverPosition ? (
                <div
                  ref={hoverCardRef}
                  className="zen-region-map__hover-card"
                  data-horizontal={hoverPosition.horizontal}
                  data-vertical={hoverPosition.vertical}
                  style={
                    {
                      "--zen-map-hover-x": `${hoverPosition.x}px`,
                      "--zen-map-hover-y": `${hoverPosition.y}px`,
                    } as CSSProperties
                  }
                >
                  <RegionStatusPanel
                    region={hoverRegion}
                    lang={lang}
                    floating
                  />
                </div>
              ) : null}
            </div>
          </div>
          </div>
        </div>

        <div
          className="zen-region-map__panel-slot"
          data-open={focusedRegion ? "true" : "false"}
          aria-hidden={!focusedRegion}
        >
          {renderedFocusedRegion ? (
            <div
              key={renderedFocusedRegion.key}
              className="zen-region-map__panel-inner"
            >
              <RegionServerTable
                region={renderedFocusedRegion}
                lang={lang}
                theme={theme}
                onBack={exitFocus}
              />
            </div>
          ) : null}
        </div>
      </div>
    </section>
  );
}, areRegionStatusWorldMapPropsEqual);

RegionStatusWorldMap.displayName = "RegionStatusWorldMap";

function areMapNodesEqual(
  prev: RegionStatusWorldMapNode[],
  next: RegionStatusWorldMapNode[],
): boolean {
  if (prev === next) return true;
  if (prev.length !== next.length) return false;

  for (let i = 0; i < prev.length; i += 1) {
    const a = prev[i];
    const b = next[i];
    if (
      a.id !== b.id ||
      a.name !== b.name ||
      a.flag !== b.flag ||
      a.online !== b.online ||
      a.uptimeSec !== b.uptimeSec ||
      a.cpuUsage !== b.cpuUsage ||
      a.memoryUsed !== b.memoryUsed ||
      a.diskUsed !== b.diskUsed
    ) {
      return false;
    }
  }

  return true;
}

function areRegionStatusWorldMapPropsEqual(
  prev: RegionStatusWorldMapProps,
  next: RegionStatusWorldMapProps,
): boolean {
  return (
    prev.theme === next.theme &&
    prev.lang === next.lang &&
    prev.presentation === next.presentation &&
    prev.hideHeader === next.hideHeader &&
    prev.embedded === next.embedded &&
    areMapNodesEqual(prev.nodes, next.nodes)
  );
}
