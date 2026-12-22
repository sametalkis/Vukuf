import { useMemo, useEffect, useLayoutEffect, useRef, useState, useCallback } from 'react';
import { motion, useReducedMotion, useSpring, useTransform, useVelocity } from 'framer-motion';
import { Check, MoreVertical } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { useStore } from '../store/useStore';
import { useTheme } from '../context/ThemeContext';

export type ViewMode = 'day' | 'month' | 'year' | 'all';

interface DateSelectorBarProps {
    viewMode: ViewMode;
    setViewMode: (mode: ViewMode) => void;
    selectedDate: Date;
    setSelectedDate: (date: Date) => void;
}

const RANGE_OPTION_KEYS: { id: ViewMode; key: string }[] = [
    { id: 'day', key: 'dateSelector.day' },
    { id: 'month', key: 'dateSelector.month' },
    { id: 'year', key: 'dateSelector.year' },
    { id: 'all', key: 'dateSelector.all' },
];

export default function DateSelectorBar({
    viewMode,
    setViewMode,
    selectedDate,
    setSelectedDate,
}: DateSelectorBarProps) {
    const { t, i18n } = useTranslation();
    const locale = i18n.language?.startsWith('tr') ? 'tr-TR' : 'en-US';
    const [showRangeMenu, setShowRangeMenu] = useState(false);
    const scrollContainerRef = useRef<HTMLDivElement>(null);
    const { records } = useStore();
    const { theme } = useTheme();

    // A second, non-interactive lens shares the liquidGL render loop with navigation.
    useEffect(() => {
        const reduced = window.matchMedia('(prefers-reduced-motion: reduce)');
        let cleanup: (() => void) | undefined;
        let generation = 0;
        const stop = () => { generation++; cleanup?.(); cleanup = undefined; };
        const start = async () => {
            stop();
            const root = document.getElementById('vukuf-content');
            if (!root || document.hidden || reduced.matches || showRangeMenu
                || root.scrollHeight > window.innerHeight * 4) return;
            const id = generation;
            try {
                const { default: liquidGL } = await import('../vendor/liquidgl/liquidGL.js');
                if (id !== generation || document.hidden) return;
                const result = liquidGL({
                    target: '#vukuf-liquid-date',
                    snapshot: '#vukuf-content',
                    resolution: 0.45,
                    engine: 'auto',
                    zIndex: 0,
                    refraction: 0.045,
                    aberration: 0.004,
                    bevelDepth: 0.08,
                    bevelWidth: 0.15,
                    frost: 0.25,
                    shadow: false,
                    specular: true,
                    reveal: 'none',
                    interaction: 'none',
                    tint: theme === 'dark' ? 'rgba(18,18,18,0.73)' : 'rgba(255,255,255,0.76)',
                });
                const lenses = Array.isArray(result) ? result : result ? [result] : [];
                cleanup = () => { for (const lens of lenses) lens.destroy(); };
            } catch { /* CSS glass remains visible. */ }
        };
        const update = () => { if (document.hidden) stop(); else void start(); };
        const timer = window.setTimeout(() => { void start(); }, 300);
        document.addEventListener('visibilitychange', update);
        reduced.addEventListener('change', update);
        return () => {
            window.clearTimeout(timer);
            document.removeEventListener('visibilitychange', update);
            reduced.removeEventListener('change', update);
            stop();
        };
    }, [theme, showRangeMenu]);

    const selectorItems = useMemo(() => {
        const items: { label: string; subLabel?: string; monthLabel?: string; date: Date; isSelected: boolean }[] = [];
        const now = new Date();
        now.setHours(0, 0, 0, 0);

        let earliestDate = new Date(now);
        earliestDate.setDate(earliestDate.getDate() - 30);
        if (records.length > 0) {
            const minTime = Math.min(...records.map(r => new Date(r.startTime).getTime()));
            const minDate = new Date(minTime);
            if (minDate < earliestDate) earliestDate = minDate;
        }
        earliestDate.setHours(0, 0, 0, 0);

        if (viewMode === 'day') {
            const curr = new Date(earliestDate);
            while (curr <= now) {
                const isSelected = selectedDate.toDateString() === curr.toDateString();
                const dayStr = curr.toLocaleDateString(locale, { weekday: 'short' });
                const monthStr = isSelected
                    ? curr.toLocaleDateString(locale, { month: 'short' }).toUpperCase()
                    : undefined;
                items.push({ label: curr.getDate().toString(), subLabel: dayStr, monthLabel: monthStr, date: new Date(curr), isSelected });
                curr.setDate(curr.getDate() + 1);
            }
        } else if (viewMode === 'month') {
            const curr = new Date(earliestDate.getFullYear(), earliestDate.getMonth(), 1);
            while (curr <= now) {
                const isSelected = selectedDate.getFullYear() === curr.getFullYear() && selectedDate.getMonth() === curr.getMonth();
                items.push({ label: curr.toLocaleDateString(locale, { month: 'short' }), subLabel: curr.getFullYear().toString(), date: new Date(curr), isSelected });
                curr.setMonth(curr.getMonth() + 1);
            }
        } else if (viewMode === 'year') {
            const curr = new Date(earliestDate.getFullYear(), 0, 1);
            while (curr <= now) {
                const isSelected = selectedDate.getFullYear() === curr.getFullYear();
                items.push({ label: curr.getFullYear().toString(), date: new Date(curr), isSelected });
                curr.setFullYear(curr.getFullYear() + 1);
            }
        }
        return items;
    }, [viewMode, selectedDate, records, locale]);

    const reduce = Boolean(useReducedMotion());
    const dateX = useSpring(0, { stiffness: 420, damping: 27, mass: 0.8 });
    const datePress = useSpring(0, { stiffness: 460, damping: 34 });
    const dateDragStretch = useSpring(0, { stiffness: 360, damping: 28 });
    const dateVelocity = useVelocity(dateX);
    const lastModeRef = useRef<ViewMode | null>(null);
    const dateGestureRef = useRef<{ pointerId: number; startX: number; startY: number; lastX: number; lastTime: number; dragging: boolean } | null>(null);
    const suppressDateClick = useRef(0);
    const selectedIndex = selectorItems.findIndex(item => item.isSelected);
    const dateScaleX = useTransform([dateVelocity, datePress, dateDragStretch], ([v,p,d]) =>
        reduce ? 1 : 1 + Math.min(0.16, Math.max(Math.min(0.13, Math.abs(Number(v)) / 6500), Number(d)) + Number(p)*0.045));
    const dateScaleY = useTransform([dateVelocity, datePress, dateDragStretch], ([v,p,d]) =>
        reduce ? 1 : 1 + Number(p)*0.045 - Math.max(Math.min(0.075, Math.abs(Number(v))/11000),Number(d)*0.45));

    const datePosition = (index: number) => {
        const el = scrollContainerRef.current;
        return el?.querySelector<HTMLButtonElement>(`[data-date-index="${index}"]`)?.offsetLeft ?? 0;
    };

    useLayoutEffect(() => {
        if (selectedIndex < 0) return;
        const el = scrollContainerRef.current;
        if (!el) return;
        const target = datePosition(selectedIndex);
        if (reduce || lastModeRef.current !== viewMode || Math.abs(target - dateX.get()) > el.clientWidth * 1.5) dateX.jump(target);
        else dateX.set(target);
        lastModeRef.current = viewMode;
    }, [selectedIndex, viewMode, reduce, dateX]);

    const beginDateGesture = (event: React.PointerEvent<HTMLButtonElement>) => {
        if (!event.isPrimary || (event.pointerType === 'mouse' && event.button !== 0)) return;
        suppressDateClick.current = 0;
        dateGestureRef.current = { pointerId: event.pointerId, startX: event.clientX, startY: event.clientY,
            lastX: event.clientX, lastTime: performance.now(), dragging: false };
        if (!reduce) datePress.set(1);
    };
    const moveDateGesture = (event: React.PointerEvent<HTMLDivElement>) => {
        const g = dateGestureRef.current;
        if (!g || g.pointerId !== event.pointerId || selectedIndex < 0) return;
        const dx = event.clientX - g.startX, dy = event.clientY - g.startY;
        if (!g.dragging) {
            if (Math.abs(dx) < 6 || Math.abs(dx) < Math.abs(dy)) return;
            g.dragging = true;
            try { event.currentTarget.setPointerCapture(event.pointerId); } catch { /* touch implicit capture */ }
        }
        event.preventDefault();
        const el = event.currentTarget;
        const rect = el.getBoundingClientRect();
        const first = datePosition(0), last = datePosition(selectorItems.length-1);
        // Keep the selected capsule within the visible timeline. Scrolling
        // outside the capsule still browses the timeline normally.
        const low = Math.max(first, el.scrollLeft);
        const high = Math.max(low, Math.min(last, el.scrollLeft + el.clientWidth - 52));
        const desired = event.clientX - rect.left + el.scrollLeft - 26;
        dateX.jump(Math.max(low, Math.min(high, desired)));
        const now = performance.now();
        if (!reduce) dateDragStretch.set(Math.min(0.13, Math.abs(event.clientX - g.lastX) / Math.max(8, now - g.lastTime) * 0.075));
        g.lastX = event.clientX; g.lastTime = now;
    };
    const finishDateGesture = (event: React.PointerEvent<HTMLDivElement>, cancelled = false) => {
        const g = dateGestureRef.current;
        if (!g || g.pointerId !== event.pointerId) return;
        dateGestureRef.current = null;
        if (reduce) { datePress.jump(0); dateDragStretch.jump(0); }
        else { datePress.set(0); dateDragStretch.set(0); }
        if (!g.dragging || selectedIndex < 0) return;
        suppressDateClick.current = performance.now() + 350;
        const first = datePosition(0), step = selectorItems.length > 1 ? datePosition(1) - first : 58;
        const nearest = cancelled ? selectedIndex : Math.max(0, Math.min(selectorItems.length - 1, Math.round((dateX.get() - first) / Math.max(1,step))));
        const target = datePosition(nearest);
        if (reduce) dateX.jump(target); else dateX.set(target);
        if (event.currentTarget.hasPointerCapture(event.pointerId)) {
            try { event.currentTarget.releasePointerCapture(event.pointerId); } catch { /* already released */ }
        }
        if (!cancelled && nearest !== selectedIndex) setSelectedDate(selectorItems[nearest].date);
    };

    const [isDragging, setIsDragging] = useState(false);
    const dragStartXRef = useRef(0);
    const dragScrollLeftRef = useRef(0);
    const hasDraggedRef = useRef(false);

    // Auto-scroll to most recent on mount/mode change — instant, no smooth animation
    useEffect(() => {
        requestAnimationFrame(() => {
            const el = scrollContainerRef.current;
            if (el) el.scrollLeft = el.scrollWidth;
        });
    }, [viewMode]);

    // Mouse wheel horizontal scrolling (passive: false to prevent background vertical page scroll)
    useEffect(() => {
        const el = scrollContainerRef.current;
        if (!el) return;
        const onWheel = (e: WheelEvent) => {
            if (el.scrollWidth <= el.clientWidth) return;
            if (Math.abs(e.deltaY) > Math.abs(e.deltaX) && e.deltaY !== 0) {
                e.preventDefault();
                el.scrollLeft += e.deltaY;
            }
        };
        el.addEventListener('wheel', onWheel, { passive: false });
        return () => el.removeEventListener('wheel', onWheel);
    }, []);

    // Mouse click-and-drag horizontal scrolling
    useEffect(() => {
        if (!isDragging) return;
        const onMouseMove = (e: MouseEvent) => {
            const el = scrollContainerRef.current;
            if (!el) return;
            const dx = e.pageX - dragStartXRef.current;
            if (Math.abs(dx) > 4) {
                hasDraggedRef.current = true;
            }
            el.scrollLeft = dragScrollLeftRef.current - dx;
        };
        const onMouseUp = () => {
            setIsDragging(false);
            setTimeout(() => {
                hasDraggedRef.current = false;
            }, 50);
        };
        window.addEventListener('mousemove', onMouseMove);
        window.addEventListener('mouseup', onMouseUp);
        return () => {
            window.removeEventListener('mousemove', onMouseMove);
            window.removeEventListener('mouseup', onMouseUp);
        };
    }, [isDragging]);

    const handleMouseDown = (e: React.MouseEvent) => {
        if (e.button !== 0 || (e.target as Element).closest('[data-date-selected="true"]')) return;
        const el = scrollContainerRef.current;
        if (!el) return;
        setIsDragging(true);
        dragStartXRef.current = e.pageX;
        dragScrollLeftRef.current = el.scrollLeft;
        hasDraggedRef.current = false;
    };

    const handleRangeSelect = useCallback((id: string) => {
        setViewMode(id as ViewMode);
        setSelectedDate(new Date());
        setShowRangeMenu(false);
    }, [setViewMode, setSelectedDate]);

    return (
        <div
            className="vukuf-date-glass" data-liquid-ignore
            style={{
                width: 'min(92vw, 420px)',
                bottom: 'calc(80px + env(safe-area-inset-bottom, 14px))',
            }}
        >
            <div id="vukuf-liquid-date" className="vukuf-date-glass__lens" aria-hidden="true" />
            <div className="vukuf-date-glass__content flex items-center">
                {/* Horizontal Date Scroller */}
                <div
                    ref={scrollContainerRef}
                    onMouseDown={handleMouseDown}
                    onPointerMove={moveDateGesture}
                    onPointerUp={event => finishDateGesture(event)}
                    onPointerCancel={event => finishDateGesture(event,true)}
                    onLostPointerCapture={event => { if(event.target===event.currentTarget) finishDateGesture(event,true); }}
                    onPointerLeave={event => { if(!dateGestureRef.current?.dragging) finishDateGesture(event,true); }}
                    className={`relative flex-1 flex items-center gap-1.5 px-2.5 py-2 overflow-x-auto no-scrollbar select-none ${
                        isDragging ? 'cursor-grabbing' : 'cursor-grab'
                    }`}
                >
                    {viewMode !== 'all' && selectedIndex >= 0 && (
                        <motion.span aria-hidden="true" className="vukuf-date-fluid-pill"
                            style={{ x: dateX, scaleX: dateScaleX, scaleY: dateScaleY, height: viewMode === 'day' ? 60 : 52 }} />
                    )}
                    {viewMode === 'all' ? (
                        <div className="flex-1 text-center text-sm font-semibold text-gray-500 py-3">
                            {t('dateSelector.allHistory')}
                        </div>
                    ) : (
                        selectorItems.map((item, idx) => (
                            <button
                                key={idx}
                                aria-pressed={item.isSelected}
                                data-date-index={idx}
                                data-date-selected={item.isSelected}
                                onPointerDown={item.isSelected ? beginDateGesture : undefined}
                                onClick={event => {
                                    if (hasDraggedRef.current || (event.detail !== 0 && performance.now() < suppressDateClick.current)) return;
                                    setSelectedDate(item.date);
                                }}
                                className={`vukuf-date-cell relative z-[1] w-[52px] flex-shrink-0 flex flex-col items-center justify-center px-1 py-2 rounded-[1.15rem] ${viewMode === 'day' ? 'h-[60px]' : 'h-[52px]'} ${
                                    isDragging ? 'cursor-grabbing' : 'cursor-pointer'
                                } ${item.isSelected
                                    ? 'vukuf-date-cell--active font-bold'
                                    : 'text-gray-600 dark:text-gray-300 hover:bg-black/5 dark:hover:bg-white/10'
                                    }`}
                            >
                                {item.monthLabel && (
                                    <span className={`text-[9px] uppercase font-bold tracking-wider opacity-90 ${item.isSelected ? 'opacity-90' : 'text-gray-400'}`}>
                                        {item.monthLabel}
                                    </span>
                                )}
                                {item.subLabel && (
                                    <span className={`text-[10px] uppercase font-bold tracking-wider mb-0.5 ${item.isSelected ? 'opacity-90' : 'text-gray-400'}`}>
                                        {item.subLabel}
                                    </span>
                                )}
                                <span className={`text-base font-bold leading-none ${!item.isSelected ? 'text-gray-800 dark:text-gray-200' : ''}`}>
                                    {item.label}
                                </span>
                            </button>
                        ))
                    )}
                </div>

                {/* Range Selector (3 dots) */}
                <div className="flex-shrink-0 px-2 py-2 border-l border-black/10 dark:border-white/10 relative">
                    <button
                        onClick={() => setShowRangeMenu(!showRangeMenu)}
                        className={`w-10 h-10 rounded-xl flex items-center justify-center transition-colors ${showRangeMenu
                            ? 'text-primary-600'
                            : 'text-gray-600 dark:text-gray-300 hover:bg-black/5 dark:hover:bg-white/10'
                            }`}
                        style={showRangeMenu ? {
                            backgroundColor: 'var(--primary-soft, rgba(255, 145, 0, 0.15))',
                            color: 'var(--primary, #ff9100)',
                        } : undefined}
                    >
                        <MoreVertical size={20} />
                    </button>

                    {showRangeMenu && (
                        <>
                            <div
                                className="fixed inset-0 z-40"
                                onClick={() => setShowRangeMenu(false)}
                            />
                            <div className="absolute right-1 bottom-full mb-3 w-44 bg-white/95 dark:bg-[#1c1c1c]/95 backdrop-blur-xl rounded-2xl shadow-2xl z-50 overflow-hidden border border-black/10 dark:border-white/15 font-medium">
                                {RANGE_OPTION_KEYS.map(item => {
                                    const isSelected = viewMode === item.id;
                                    return (
                                        <button
                                            key={item.id}
                                            onClick={() => handleRangeSelect(item.id)}
                                            className={`w-full text-left px-4 py-3 text-sm flex items-center justify-between transition-colors ${isSelected
                                                ? 'font-bold'
                                                : 'text-gray-700 dark:text-gray-300 hover:bg-gray-100/60 dark:hover:bg-neutral-800/60'
                                                }`}
                                            style={isSelected ? {
                                                backgroundColor: 'var(--primary-soft, rgba(255, 145, 0, 0.15))',
                                                color: 'var(--primary, #ff9100)'
                                            } : undefined}
                                        >
                                            {t(item.key)}
                                            {isSelected && <Check size={16} style={{ color: 'var(--primary, #ff9100)' }} />}
                                        </button>
                                    );
                                })}
                            </div>
                        </>
                    )}
                </div>
            </div>
        </div>
    );
}
