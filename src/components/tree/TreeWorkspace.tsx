import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Calendar,
  Crosshair,
  Minus,
  Plus,
  RotateCcw,
  Rows3,
  Trees,
  UserPlus,
} from 'lucide-react';
import type { Family, Person, TreeStyle } from '../../types';
import { ClassicTreeView, type FocusCoords, type WorldViewport } from './ClassicTreeView';
import { LifelinesView } from './LifelinesView';

interface TreeWorkspaceProps {
  people: Person[];
  families: Family[];
  focusPersonId: string;
  treeStyle: TreeStyle;
  surnameColorMap: Map<string, number>;
  isDark: boolean;
  canEdit: boolean;
  onChangeTreeStyle: (style: TreeStyle) => void;
  onSelectPerson: (personId: string) => void;
  onOpenAddPerson: () => void;
  onJumpToTimeline: () => void;
}

const STYLE_OPTIONS: { id: TreeStyle; label: string; icon: React.ComponentType<{ className?: string }> }[] = [
  { id: 'classic', label: 'Family Tree', icon: Trees },
  { id: 'lifelines', label: 'Lifelines', icon: Rows3 },
];

const MIN_ZOOM = 0.08;
const MAX_ZOOM = 2.8;
const DEPTH_OPTIONS = [3, 4, 5, 6, 7, 8, 9, 10];

export const TreeWorkspace: React.FC<TreeWorkspaceProps> = ({
  people,
  families,
  focusPersonId,
  treeStyle,
  surnameColorMap,
  isDark,
  canEdit,
  onChangeTreeStyle,
  onSelectPerson,
  onOpenAddPerson,
  onJumpToTimeline,
}) => {
  const defaultZoom = typeof window !== 'undefined' && window.innerWidth < 640 ? 0.56 : 0.85;
  const [zoomDisplay, setZoomDisplay] = useState(defaultZoom);
  // Default to showing ALL individuals in the entire archive at once
  const [viewMode, setViewMode] = useState<'all' | 'focus'>('all');
  const [ancestorDepth, setAncestorDepth] = useState(3);
  const [descendantDepth, setDescendantDepth] = useState(3);

  const [canvasSize, setCanvasSize] = useState<{ w: number; h: number }>(() => ({
    w: typeof window !== 'undefined' ? window.innerWidth : 1200,
    h: typeof window !== 'undefined' ? Math.max(460, window.innerHeight - 160) : 700,
  }));
  const [cullViewport, setCullViewport] = useState<WorldViewport | null>(null);
  const [viewBoxStr, setViewBoxStr] = useState('0 0 1200 700');

  const canvasRef = useRef<HTMLDivElement | null>(null);
  const svgRef = useRef<SVGSVGElement | null>(null);
  const cameraRef = useRef({ cx: 600, cy: 350, zoom: defaultZoom });
  const canvasSizeRef = useRef(canvasSize);
  const focusCoordsRef = useRef<FocusCoords | null>(null);
  const hasAutoCenteredRef = useRef(false);
  const rafRef = useRef<number | null>(null);
  const cullTimerRef = useRef<number | null>(null);
  const suppressClickRef = useRef(false);

  const dragRef = useRef<{
    active: boolean;
    startX: number;
    startY: number;
    startCX: number;
    startCY: number;
    moved: boolean;
  }>({ active: false, startX: 0, startY: 0, startCX: 0, startCY: 0, moved: false });

  const pinchRef = useRef<{
    active: boolean;
    startDist: number;
    startZoom: number;
    startCX: number;
    startCY: number;
    midSX: number;
    midSY: number;
    anchorWX: number;
    anchorWY: number;
  }>({
    active: false,
    startDist: 0,
    startZoom: defaultZoom,
    startCX: 0,
    startCY: 0,
    midSX: 0,
    midSY: 0,
    anchorWX: 0,
    anchorWY: 0,
  });

  // Compute exact SVG viewBox string from camera state — 100% crisp native vector rendering at ANY zoom!
  const computeViewBox = useCallback(() => {
    const { cx, cy, zoom } = cameraRef.current;
    const { w, h } = canvasSizeRef.current;
    const vbW = w / zoom;
    const vbH = h / zoom;
    const vbX = cx - vbW / 2;
    const vbY = cy - vbH / 2;
    return `${vbX.toFixed(2)} ${vbY.toFixed(2)} ${vbW.toFixed(2)} ${vbH.toFixed(2)}`;
  }, []);

  // Directly mutate SVG viewBox on RAF for 60fps panning & zooming with ZERO blur and ZERO React re-renders
  const applyViewBoxNow = useCallback(() => {
    const vb = computeViewBox();
    if (svgRef.current) {
      svgRef.current.setAttribute('viewBox', vb);
    }
  }, [computeViewBox]);

  const scheduleViewBoxFrame = useCallback(() => {
    if (rafRef.current !== null) return;
    rafRef.current = window.requestAnimationFrame(() => {
      rafRef.current = null;
      applyViewBoxNow();
    });
  }, [applyViewBoxNow]);

  const commitCameraState = useCallback(() => {
    const { cx, cy, zoom } = cameraRef.current;
    const { w, h } = canvasSizeRef.current;
    const vbW = w / zoom;
    const vbH = h / zoom;
    const overscan = Math.max(480, vbW * 0.45);
    const overscanY = Math.max(420, vbH * 0.45);
    setViewBoxStr(computeViewBox());
    setZoomDisplay(zoom);
    setCullViewport({
      left: cx - vbW / 2 - overscan,
      right: cx + vbW / 2 + overscan,
      top: cy - vbH / 2 - overscanY,
      bottom: cy + vbH / 2 + overscanY,
      scale: zoom,
    });
  }, [computeViewBox]);

  const scheduleCommit = useCallback(
    (immediate = false) => {
      if (cullTimerRef.current !== null) {
        window.clearTimeout(cullTimerRef.current);
        cullTimerRef.current = null;
      }
      if (immediate) {
        commitCameraState();
      } else {
        cullTimerRef.current = window.setTimeout(() => {
          cullTimerRef.current = null;
          commitCameraState();
        }, 90);
      }
    },
    [commitCameraState]
  );

  // Measure canvas container accurately with ResizeObserver so viewBox matches screen pixels 1:1
  useEffect(() => {
    const el = canvasRef.current;
    if (!el || treeStyle !== 'classic') return;

    const updateSize = () => {
      const rect = el.getBoundingClientRect();
      if (rect.width > 10 && rect.height > 10) {
        const next = { w: Math.round(rect.width), h: Math.round(rect.height) };
        canvasSizeRef.current = next;
        setCanvasSize(next);
        applyViewBoxNow();
        scheduleCommit(false);
      }
    };

    updateSize();
    const ro = new ResizeObserver(updateSize);
    ro.observe(el);
    return () => ro.disconnect();
  }, [treeStyle, applyViewBoxNow, scheduleCommit]);

  const panToFocus = useCallback(
    (coords?: FocusCoords | null, targetZoom = cameraRef.current.zoom) => {
      const c = coords || focusCoordsRef.current;
      if (c) {
        cameraRef.current = { cx: c.x, cy: c.y, zoom: targetZoom };
      } else {
        cameraRef.current.zoom = targetZoom;
      }
      applyViewBoxNow();
      commitCameraState();
    },
    [applyViewBoxNow, commitCameraState]
  );

  const handleLayoutFocus = useCallback(
    (coords: FocusCoords) => {
      focusCoordsRef.current = coords;
      if (!hasAutoCenteredRef.current) {
        hasAutoCenteredRef.current = true;
        cameraRef.current = {
          cx: coords.x,
          cy: coords.y,
          zoom: cameraRef.current.zoom,
        };
      }
      applyViewBoxNow();
      commitCameraState();
    },
    [applyViewBoxNow, commitCameraState]
  );

  // Zoom keeping a specific screen pixel (sx, sy) pinned to the exact same world point
  const zoomAroundScreenPoint = useCallback(
    (nextZoomRaw: number, sx?: number, sy?: number) => {
      const prev = cameraRef.current;
      const nextZoom = Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, nextZoomRaw));
      if (Math.abs(nextZoom - prev.zoom) < 0.0001) return;

      const { w, h } = canvasSizeRef.current;
      const px = sx !== undefined ? sx : w / 2;
      const py = sy !== undefined ? sy : h / 2;

      const worldX = prev.cx + (px - w / 2) / prev.zoom;
      const worldY = prev.cy + (py - h / 2) / prev.zoom;

      cameraRef.current = {
        cx: worldX - (px - w / 2) / nextZoom,
        cy: worldY - (py - h / 2) / nextZoom,
        zoom: nextZoom,
      };
      scheduleViewBoxFrame();
      scheduleCommit(false);
    },
    [scheduleViewBoxFrame, scheduleCommit]
  );

  // Native non-passive scroll-wheel zoom (desktop mouse wheel / trackpad — always sharp vector zoom!)
  useEffect(() => {
    const el = canvasRef.current;
    if (!el || treeStyle !== 'classic') return;

    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const rect = el.getBoundingClientRect();
      const sx = e.clientX - rect.left;
      const sy = e.clientY - rect.top;
      const delta = e.deltaMode === 1 ? e.deltaY * 18 : e.deltaY;
      const factor = Math.exp(-delta * 0.0014);
      zoomAroundScreenPoint(cameraRef.current.zoom * factor, sx, sy);
    };

    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, [treeStyle, zoomAroundScreenPoint]);

  useEffect(() => {
    return () => {
      if (rafRef.current !== null) window.cancelAnimationFrame(rafRef.current);
      if (cullTimerRef.current !== null) window.clearTimeout(cullTimerRef.current);
    };
  }, []);

  // Compute "On This Day" milestones — strictly exact dates (day + month + year) & people with birth years
  const onThisDay = useMemo(() => {
    const today = new Date();
    const m = today.getMonth() + 1;
    const d = today.getDate();
    const peopleWithBirthYear = new Set(
      people.filter((p) => typeof p.birthYear === 'number').map((p) => p.id)
    );
    const hits: { personId: string; text: string; year?: number }[] = [];

    for (const p of people) {
      if (!peopleWithBirthYear.has(p.id)) continue;
      if (p.birthYear && p.birthMonth === m && p.birthDay === d) {
        hits.push({ personId: p.id, text: `${p.fullName} born (${p.birthYear})`, year: p.birthYear });
      }
      if (p.deathYear && p.deathMonth === m && p.deathDay === d) {
        hits.push({ personId: p.id, text: `${p.fullName} passed (${p.deathYear})`, year: p.deathYear });
      }
    }
    for (const f of families) {
      if (f.marriageYear && f.marriageMonth === m && f.marriageDay === d) {
        const h = people.find((p) => p.id === f.husbandId && peopleWithBirthYear.has(p.id));
        const w = people.find((p) => p.id === f.wifeId && peopleWithBirthYear.has(p.id));
        const target = h || w;
        if (target) {
          hits.push({
            personId: target.id,
            text: `${h?.givenName || 'Union'} & ${w?.givenName || 'Spouse'} married (${f.marriageYear})`,
            year: f.marriageYear,
          });
        }
      }
    }
    return hits.slice(0, 4);
  }, [people, families]);

  const handleStyleSwitch = (next: TreeStyle) => {
    onChangeTreeStyle(next);
    if (next === 'classic') {
      window.requestAnimationFrame(() => panToFocus(focusCoordsRef.current, defaultZoom));
    }
  };

  // Mouse drag pan (vector viewBox update — zero blur!)
  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (treeStyle === 'lifelines' || e.pointerType === 'touch') return;
    if ((e.target as HTMLElement).closest('button, g.cursor-pointer')) return;
    dragRef.current = {
      active: true,
      startX: e.clientX,
      startY: e.clientY,
      startCX: cameraRef.current.cx,
      startCY: cameraRef.current.cy,
      moved: false,
    };
    e.currentTarget.setPointerCapture(e.pointerId);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!dragRef.current.active || e.pointerType === 'touch') return;
    const dx = e.clientX - dragRef.current.startX;
    const dy = e.clientY - dragRef.current.startY;
    if (Math.abs(dx) > 3 || Math.abs(dy) > 3) dragRef.current.moved = true;
    const z = cameraRef.current.zoom;
    cameraRef.current.cx = dragRef.current.startCX - dx / z;
    cameraRef.current.cy = dragRef.current.startCY - dy / z;
    scheduleViewBoxFrame();
    if (Math.abs(dx) > 180 || Math.abs(dy) > 180) {
      scheduleCommit(false);
    }
  };

  const handlePointerUp = () => {
    if (!dragRef.current.active) return;
    dragRef.current.active = false;
    scheduleCommit(true);
  };

  // Touch drag & two-finger pinch zoom (sharp vector viewBox updated on RAF!)
  const handleTouchStart = (e: React.TouchEvent<HTMLDivElement>) => {
    if (treeStyle === 'lifelines') return;
    if (e.touches.length === 2) {
      dragRef.current.active = false;
      const el = canvasRef.current;
      const rect = el?.getBoundingClientRect();
      const t0 = e.touches[0];
      const t1 = e.touches[1];
      const dx = t0.clientX - t1.clientX;
      const dy = t0.clientY - t1.clientY;
      const midSX = rect ? (t0.clientX + t1.clientX) / 2 - rect.left : canvasSizeRef.current.w / 2;
      const midSY = rect ? (t0.clientY + t1.clientY) / 2 - rect.top : canvasSizeRef.current.h / 2;
      const { cx, cy, zoom } = cameraRef.current;
      const { w, h } = canvasSizeRef.current;
      pinchRef.current = {
        active: true,
        startDist: Math.hypot(dx, dy),
        startZoom: zoom,
        startCX: cx,
        startCY: cy,
        midSX,
        midSY,
        anchorWX: cx + (midSX - w / 2) / zoom,
        anchorWY: cy + (midSY - h / 2) / zoom,
      };
    } else if (e.touches.length === 1) {
      if ((e.target as HTMLElement).closest('button')) return;
      pinchRef.current.active = false;
      dragRef.current = {
        active: true,
        startX: e.touches[0].clientX,
        startY: e.touches[0].clientY,
        startCX: cameraRef.current.cx,
        startCY: cameraRef.current.cy,
        moved: false,
      };
    }
  };

  const handleTouchMove = (e: React.TouchEvent<HTMLDivElement>) => {
    if (treeStyle === 'lifelines') return;
    if (e.touches.length === 2 && pinchRef.current.active) {
      const dx = e.touches[0].clientX - e.touches[1].clientX;
      const dy = e.touches[0].clientY - e.touches[1].clientY;
      const dist = Math.hypot(dx, dy);
      if (pinchRef.current.startDist > 0) {
        const nextZoom = Math.max(
          MIN_ZOOM,
          Math.min(MAX_ZOOM, (dist / pinchRef.current.startDist) * pinchRef.current.startZoom)
        );
        const { w, h } = canvasSizeRef.current;
        const { anchorWX, anchorWY, midSX, midSY } = pinchRef.current;
        cameraRef.current = {
          cx: anchorWX - (midSX - w / 2) / nextZoom,
          cy: anchorWY - (midSY - h / 2) / nextZoom,
          zoom: nextZoom,
        };
        scheduleViewBoxFrame();
      }
    } else if (e.touches.length === 1 && dragRef.current.active) {
      const dx = e.touches[0].clientX - dragRef.current.startX;
      const dy = e.touches[0].clientY - dragRef.current.startY;
      if (Math.abs(dx) > 4 || Math.abs(dy) > 4) dragRef.current.moved = true;
      const z = cameraRef.current.zoom;
      cameraRef.current.cx = dragRef.current.startCX - dx / z;
      cameraRef.current.cy = dragRef.current.startCY - dy / z;
      scheduleViewBoxFrame();
      if (Math.abs(dx) > 180 || Math.abs(dy) > 180) {
        scheduleCommit(false);
      }
    }
  };

  const handleTouchEnd = () => {
    const wasPinch = pinchRef.current.active;
    const wasDrag = dragRef.current.active;
    if (wasPinch || dragRef.current.moved) {
      suppressClickRef.current = true;
      window.setTimeout(() => {
        suppressClickRef.current = false;
      }, 60);
    }
    dragRef.current.active = false;
    dragRef.current.moved = false;
    pinchRef.current.active = false;
    if (wasPinch || wasDrag) {
      scheduleCommit(true);
    }
  };

  const focusPerson = people.find((p) => p.id === focusPersonId);

  return (
    <div className="flex flex-col h-[calc(100dvh-116px)] lg:h-[calc(100vh-64px)] min-h-[460px]">
      {/* Compact On This Day Ribbon */}
      {onThisDay.length > 0 && (
        <div className="px-3 sm:px-6 py-1.5 sm:py-2 bg-[#EFEAE0] dark:bg-[#1B1815] border-b border-[#DDD5C6] dark:border-[#2E2924] flex items-center justify-between gap-3 overflow-x-auto">
          <div className="flex items-center gap-2.5 min-w-0 text-xs">
            <Calendar className="w-3.5 h-3.5 text-[#78350F] dark:text-[#D4A373] shrink-0" />
            <span className="font-medium text-[#78350F] dark:text-[#D4A373] whitespace-nowrap shrink-0">
              On This Day
            </span>
            <span className="text-[#C5BCAE] dark:text-[#443C35]" aria-hidden="true">·</span>
            <div className="flex items-center gap-2.5 overflow-x-auto">
              {onThisDay.map((hit, idx) => (
                <React.Fragment key={`${hit.personId}_${idx}`}>
                  {idx > 0 && <span className="text-[#C5BCAE] dark:text-[#443C35]">·</span>}
                  <button
                    type="button"
                    onClick={() => onSelectPerson(hit.personId)}
                    className="whitespace-nowrap shrink-0 text-[#1C1917] dark:text-[#F2ECE1] hover:underline underline-offset-4 cursor-pointer"
                  >
                    {hit.text}
                  </button>
                </React.Fragment>
              ))}
            </div>
          </div>
          <button
            type="button"
            onClick={onJumpToTimeline}
            className="hidden sm:inline text-xs text-[#57534E] dark:text-[#ADA59A] hover:text-[#1C1917] dark:hover:text-[#F2ECE1] whitespace-nowrap shrink-0 cursor-pointer"
          >
            View Timeline
          </button>
        </div>
      )}

      {/* Workspace Mode Toolbar */}
      <div className="px-3 sm:px-6 py-2.5 bg-[#FBF9F5] dark:bg-[#1A1714] border-b border-[#DDD5C6] dark:border-[#332E29] flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <div className="flex items-center gap-1 p-1 rounded-lg bg-[#EFEAE0] dark:bg-[#24201C]">
            {STYLE_OPTIONS.map((opt) => {
              const Icon = opt.icon;
              const active = treeStyle === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => handleStyleSwitch(opt.id)}
                  className={`flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md transition-all whitespace-nowrap shrink-0 cursor-pointer min-h-[34px] ${
                    active
                      ? 'bg-[#FBF9F5] dark:bg-[#151311] text-[#1C1917] dark:text-[#F2ECE1] shadow-sm'
                      : 'text-[#57534E] dark:text-[#ADA59A] hover:text-[#1C1917] dark:hover:text-[#F2ECE1]'
                  }`}
                >
                  <Icon className="w-3.5 h-3.5" />
                  {opt.label}
                </button>
              );
            })}
          </div>

          {canEdit && (
            <button
              type="button"
              onClick={onOpenAddPerson}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium bg-[#1B4332] dark:bg-[#52B788] text-white dark:text-[#151311] hover:opacity-90 whitespace-nowrap shrink-0 cursor-pointer min-h-[36px]"
            >
              <UserPlus className="w-3.5 h-3.5" />
              <span>Add Person</span>
            </button>
          )}
        </div>

        {/* Scope, Focus & Zoom controls */}
        <div className="flex flex-wrap items-center gap-2 sm:gap-3 ml-auto">
          {treeStyle === 'classic' && (
            <div className="flex items-center gap-1.5 text-xs text-[#57534E] dark:text-[#ADA59A]">
              <select
                aria-label="Tree scope"
                value={viewMode}
                onChange={(e) => {
                  const next = e.target.value as 'all' | 'focus';
                  setViewMode(next);
                  hasAutoCenteredRef.current = false;
                }}
                className="px-2 py-1 rounded border border-[#DDD5C6] dark:border-[#332E29] bg-[#F7F4EE] dark:bg-[#151311] text-[#1C1917] dark:text-[#F2ECE1] font-medium text-xs min-h-[32px]"
              >
                <option value="all">All ({people.length})</option>
                <option value="focus">Focused Branch</option>
              </select>

              {viewMode === 'focus' && (
                <>
                  <label className="flex items-center gap-1 whitespace-nowrap">
                    <span>Up</span>
                    <select
                      aria-label="Generations up"
                      value={ancestorDepth}
                      onChange={(e) => setAncestorDepth(Number(e.target.value))}
                      className="px-1.5 py-1 rounded border border-[#DDD5C6] dark:border-[#332E29] bg-[#F7F4EE] dark:bg-[#151311] text-[#1C1917] dark:text-[#F2ECE1] font-mono text-xs min-h-[32px]"
                    >
                      {DEPTH_OPTIONS.map((n) => (
                        <option key={n} value={n}>{n}g</option>
                      ))}
                    </select>
                  </label>
                  <label className="flex items-center gap-1 whitespace-nowrap">
                    <span>Down</span>
                    <select
                      aria-label="Generations down"
                      value={descendantDepth}
                      onChange={(e) => setDescendantDepth(Number(e.target.value))}
                      className="px-1.5 py-1 rounded border border-[#DDD5C6] dark:border-[#332E29] bg-[#F7F4EE] dark:bg-[#151311] text-[#1C1917] dark:text-[#F2ECE1] font-mono text-xs min-h-[32px]"
                    >
                      {DEPTH_OPTIONS.map((n) => (
                        <option key={n} value={n}>{n}g</option>
                      ))}
                    </select>
                  </label>
                </>
              )}
            </div>
          )}

          {focusPerson && treeStyle === 'classic' && (
            <button
              type="button"
              onClick={() => panToFocus(focusCoordsRef.current, cameraRef.current.zoom)}
              className="hidden md:flex items-center gap-1.5 px-2.5 py-1 rounded-lg border border-[#DDD5C6] dark:border-[#332E29] text-xs text-[#57534E] dark:text-[#ADA59A] hover:text-[#1C1917] dark:hover:text-[#F2ECE1] hover:bg-[#EFEAE0] dark:hover:bg-[#2A2521] whitespace-nowrap cursor-pointer min-h-[32px]"
              title="Pan back to the focused person"
            >
              <Crosshair className="w-3.5 h-3.5" />
              <span className="font-serif font-semibold text-sm text-[#1C1917] dark:text-[#F2ECE1]">
                {focusPerson.fullName}
              </span>
            </button>
          )}

          {/* Desktop Zoom Controls */}
          {treeStyle === 'classic' && (
            <div className="hidden sm:flex items-center gap-1 border border-[#DDD5C6] dark:border-[#332E29] rounded-lg bg-[#F7F4EE] dark:bg-[#151311] p-0.5">
              <button
                type="button"
                onClick={() => zoomAroundScreenPoint(cameraRef.current.zoom * 0.8)}
                className="p-1.5 rounded hover:bg-[#EAE3D5] dark:hover:bg-[#26221E] text-[#1C1917] dark:text-[#F2ECE1] cursor-pointer"
                aria-label="Zoom out"
              >
                <Minus className="w-3.5 h-3.5" />
              </button>
              <span className="font-mono text-[11px] tabular-nums w-11 text-center text-[#57534E] dark:text-[#ADA59A]">
                {Math.round(zoomDisplay * 100)}%
              </span>
              <button
                type="button"
                onClick={() => zoomAroundScreenPoint(cameraRef.current.zoom * 1.25)}
                className="p-1.5 rounded hover:bg-[#EAE3D5] dark:hover:bg-[#26221E] text-[#1C1917] dark:text-[#F2ECE1] cursor-pointer"
                aria-label="Zoom in"
              >
                <Plus className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={() => panToFocus(focusCoordsRef.current, defaultZoom)}
                className="p-1.5 rounded hover:bg-[#EAE3D5] dark:hover:bg-[#26221E] text-[#1C1917] dark:text-[#F2ECE1] cursor-pointer"
                aria-label="Reset view"
                title="Re-center on focus person"
              >
                <RotateCcw className="w-3.5 h-3.5" />
              </button>
            </div>
          )}
        </div>
      </div>

      {/* Main Viewport Canvas — SVG viewBox fills container 1:1 for zero blur at ANY zoom level */}
      {treeStyle === 'lifelines' ? (
        <div className="flex-1 overflow-auto archival-canvas-bg">
          <LifelinesView
            people={people}
            focusPersonId={focusPersonId}
            highlightedSurname={null}
            surnameColorMap={surnameColorMap}
            isDark={isDark}
            onSelectPerson={onSelectPerson}
          />
        </div>
      ) : (
        <div
          ref={canvasRef}
          className="flex-1 relative overflow-hidden archival-canvas-bg cursor-grab active:cursor-grabbing touch-none"
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          onPointerCancel={handlePointerUp}
          onTouchStart={handleTouchStart}
          onTouchMove={handleTouchMove}
          onTouchEnd={handleTouchEnd}
          onTouchCancel={handleTouchEnd}
          onClickCapture={(e) => {
            if (suppressClickRef.current) {
              e.stopPropagation();
              e.preventDefault();
            }
          }}
        >
          <ClassicTreeView
            people={people}
            families={families}
            focusPersonId={focusPersonId}
            viewMode={viewMode}
            ancestorDepth={ancestorDepth}
            descendantDepth={descendantDepth}
            highlightedSurname={null}
            surnameColorMap={surnameColorMap}
            isDark={isDark}
            svgRef={svgRef}
            viewBoxStr={viewBoxStr}
            canvasWidth={canvasSize.w}
            canvasHeight={canvasSize.h}
            cullViewport={cullViewport}
            onSelectPerson={onSelectPerson}
            onLayoutFocus={handleLayoutFocus}
          />

          {/* Floating Mobile Zoom & Center Controls */}
          <div className="sm:hidden fixed right-3 bottom-20 z-30 flex flex-col gap-1.5">
            <button
              type="button"
              onClick={() => zoomAroundScreenPoint(cameraRef.current.zoom * 1.25)}
              className="w-10 h-10 rounded-full border border-[#DDD5C6] dark:border-[#332E29] bg-[#FBF9F5]/95 dark:bg-[#1E1B18]/95 shadow-md flex items-center justify-center text-[#1C1917] dark:text-[#F2ECE1]"
              aria-label="Zoom in"
            >
              <Plus className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={() => zoomAroundScreenPoint(cameraRef.current.zoom * 0.8)}
              className="w-10 h-10 rounded-full border border-[#DDD5C6] dark:border-[#332E29] bg-[#FBF9F5]/95 dark:bg-[#1E1B18]/95 shadow-md flex items-center justify-center text-[#1C1917] dark:text-[#F2ECE1]"
              aria-label="Zoom out"
            >
              <Minus className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={() => panToFocus(focusCoordsRef.current, cameraRef.current.zoom)}
              className="w-10 h-10 rounded-full border border-[#DDD5C6] dark:border-[#332E29] bg-[#FBF9F5]/95 dark:bg-[#1E1B18]/95 shadow-md flex items-center justify-center text-[#1C1917] dark:text-[#F2ECE1]"
              aria-label="Center on focus person"
            >
              <Crosshair className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={() => panToFocus(focusCoordsRef.current, defaultZoom)}
              className="w-10 h-10 rounded-full border border-[#DDD5C6] dark:border-[#332E29] bg-[#FBF9F5]/95 dark:bg-[#1E1B18]/95 shadow-md flex items-center justify-center text-[#1C1917] dark:text-[#F2ECE1]"
              aria-label="Reset view"
            >
              <RotateCcw className="w-4 h-4" />
            </button>
          </div>
        </div>
      )}
    </div>
  );
};
