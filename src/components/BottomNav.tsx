import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { PointerEvent as ReactPointerEvent, MouseEvent as ReactMouseEvent } from 'react';
import { motion, useMotionValue, useMotionValueEvent, useReducedMotion, useSpring, useTransform, useVelocity } from 'framer-motion';
import type { MotionValue } from 'framer-motion';
import { useTheme } from '../context/ThemeContext';
import { NavLink, useLocation, useNavigate } from 'react-router-dom';
import { Timer, List, BarChart2, Settings } from 'lucide-react';
import { useTranslation } from 'react-i18next';

const NAV_ITEMS = [
    { path: '/', icon: Timer, key: 'nav.timer' },
    { path: '/records', icon: List, key: 'nav.records' },
    { path: '/statistics', icon: BarChart2, key: 'nav.statistics' },
    { path: '/settings', icon: Settings, key: 'nav.settings' },
];

const PAD = 6;
const SPRING = { stiffness: 420, damping: 27, mass: 0.8 };
const clamp = (n: number, min: number, max: number) => Math.max(min, Math.min(max, n));

function AnimatedNavIcon({
    Icon, index, capsuleX, segment, visualActive, reduce,
}: {
    Icon: typeof Timer; index: number; capsuleX: MotionValue<number>;
    segment: MotionValue<number>; visualActive: boolean; reduce: boolean;
}) {
    const scale = useTransform([capsuleX, segment], ([x, width]) => {
        const w = Number(width);
        if (reduce || w <= 0) return 1;
        const proximity = Math.max(0, 1 - Math.abs(Number(x) / w - index));
        return 1 + 0.17 * proximity * proximity;
    });
    return (
        <motion.span className="bottom-nav__icon-wrapper" style={{ scale }}>
            <Icon size={22} strokeWidth={visualActive ? 2.5 : 2} />
        </motion.span>
    );
}

type Gesture = { pointerId: number; startX: number; startY: number; lastX: number; lastTime: number; dragging: boolean };

export default function BottomNav() {
    const { t } = useTranslation();
    const location = useLocation();
    const navigate = useNavigate();
    const { theme } = useTheme();

    // Keep the nav itself interactive; the GPU lens is only a visual sibling.
    // The native CSS glass remains in place during init and on unsupported devices.
    useEffect(() => {
        const reduced = window.matchMedia('(prefers-reduced-motion: reduce)');
        let dispose: (() => void) | undefined;
        let generation = 0;
        const stop = () => { generation++; dispose?.(); dispose = undefined; };
        const start = async () => {
            stop();
            const root = document.getElementById('vukuf-content');
            if (!root || document.hidden || reduced.matches || location.pathname === '/settings'
                || root.scrollHeight > window.innerHeight * 4) return;
            const id = generation;
            try {
                const { default: liquidGL } = await import('../vendor/liquidgl/liquidGL.js');
                if (id !== generation || document.hidden) return;
                const result = liquidGL({
                    target: '#vukuf-liquid-nav',
                    snapshot: '#vukuf-content',
                    resolution: 0.5,
                    engine: 'auto',
                    zIndex: 0,
                    refraction: 0.06,
                    aberration: 0.008,
                    bevelDepth: 0.10,
                    bevelWidth: 0.18,
                    frost: 0.16,
                    shadow: false,
                    specular: true,
                    reveal: 'none',
                    interaction: 'none',
                    tint: theme === 'dark' ? 'rgba(18,18,18,0.58)' : 'rgba(255,255,255,0.60)',
                });
                const lenses = Array.isArray(result) ? result : result ? [result] : [];
                dispose = () => { for (const lens of lenses) lens.destroy(); };
            } catch {
                // CSS backdrop-filter remains usable, even when GPU initialization fails.
            }
        };
        const update = () => { if (document.hidden) stop(); else void start(); };
        // A route transition finishes before the initial background capture.
        const timer = window.setTimeout(() => { void start(); }, 240);
        document.addEventListener('visibilitychange', update);
        reduced.addEventListener('change', update);
        return () => {
            window.clearTimeout(timer);
            document.removeEventListener('visibilitychange', update);
            reduced.removeEventListener('change', update);
            stop();
        };
    }, [location.pathname, theme]);

    const activeIndex = Math.max(
        0,
        NAV_ITEMS.findIndex((item) =>
            item.path === '/'
                ? location.pathname === '/'
                : location.pathname.startsWith(item.path)
        )
    );

    const dockRef = useRef<HTMLDivElement>(null);
    const gesture = useRef<Gesture | null>(null);
    const suppressClickUntil = useRef(0);
    const reduce = Boolean(useReducedMotion());
    const segment = useMotionValue(0);
    const capsuleX = useSpring(0, SPRING);
    const press = useSpring(0, { stiffness: 460, damping: 34 });
    const dragStretch = useSpring(0, { stiffness: 360, damping: 28 });
    const velocity = useVelocity(capsuleX);
    const [visualIndex, setVisualIndex] = useState(activeIndex);
    const activeRef = useRef(activeIndex);
    activeRef.current = activeIndex;

    // Deformation is derived from the capsule's real velocity, not an
    // independent fade. Only transform channels change from frame to frame.
    const scaleX = useTransform([velocity, press, dragStretch, capsuleX, segment], ([v, p, drag, x, w]) => {
        if (reduce) return 1;
        const width = Number(w);
        const speed = Math.min(0.13, Math.abs(Number(v)) / 9000);
        const deformation = Math.max(speed, Number(drag));
        const nearEdge = Number(x) < width * 0.12 || Number(x) > width * (NAV_ITEMS.length - 1.12);
        return 1 + Math.min(nearEdge ? 0.075 : 0.17, deformation + Number(p) * 0.045);
    });
    const scaleY = useTransform([velocity, press, dragStretch], ([v, p, drag]) => {
        if (reduce) return 1;
        const deformation = Math.max(Math.min(0.075, Math.abs(Number(v)) / 14000), Number(drag) * 0.45);
        return 1 + Number(p) * 0.045 - deformation;
    });

    useMotionValueEvent(capsuleX, 'change', (x) => {
        const w = segment.get();
        if (w > 0) {
            const nearest = clamp(Math.round(x / w), 0, NAV_ITEMS.length - 1);
            setVisualIndex(previous => previous === nearest ? previous : nearest);
        }
    });

    useLayoutEffect(() => {
        const dock = dockRef.current;
        if (!dock) return;
        const resize = () => {
            const width = (dock.clientWidth - PAD * 2) / NAV_ITEMS.length;
            if (width <= 0 || Math.abs(width - segment.get()) < 0.01) return;
            gesture.current = null;
            segment.set(width);
            capsuleX.jump(width * activeRef.current);
            press.jump(0);
            dragStretch.jump(0);
            setVisualIndex(activeRef.current);
        };
        resize();
        const observer = new ResizeObserver(resize);
        observer.observe(dock);
        return () => observer.disconnect();
    }, [capsuleX, dragStretch, press, segment]);

    useEffect(() => {
        const target = activeIndex * segment.get();
        if (reduce) capsuleX.jump(target);
        else capsuleX.set(target);
    }, [activeIndex, capsuleX, reduce, segment]);

    const resetPress = () => {
        if (reduce) { press.jump(0); dragStretch.jump(0); }
        else { press.set(0); dragStretch.set(0); }
    };

    const pointerDown = (event: ReactPointerEvent<HTMLDivElement>) => {
        if (!event.isPrimary || (event.pointerType === 'mouse' && event.button !== 0)) return;
        suppressClickUntil.current = 0;
        gesture.current = {
            pointerId: event.pointerId,
            startX: event.clientX, startY: event.clientY,
            lastX: event.clientX, lastTime: performance.now(), dragging: false,
        };
        if (!reduce) press.set(1);
    };
    const pointerMove = (event: ReactPointerEvent<HTMLDivElement>) => {
        const g = gesture.current;
        if (!g || g.pointerId !== event.pointerId) return;
        const dx = event.clientX - g.startX, dy = event.clientY - g.startY;
        if (!g.dragging) {
            if (Math.abs(dx) < 6 || Math.abs(dx) < Math.abs(dy)) return;
            g.dragging = true;
            try { event.currentTarget.setPointerCapture(event.pointerId); } catch { /* touch already captured */ }
        }
        event.preventDefault();
        const w = segment.get();
        const rect = event.currentTarget.getBoundingClientRect();
        if (w <= 0) return;
        // A grabbed droplet has no latency: the release alone uses the spring.
        const desired = clamp(event.clientX - rect.left - PAD - w / 2, 0, w * (NAV_ITEMS.length - 1));
        capsuleX.jump(desired);
        const time = performance.now();
        const speed = Math.abs(event.clientX - g.lastX) / Math.max(8, time - g.lastTime);
        if (!reduce) dragStretch.set(Math.min(0.13, speed * 0.075));
        g.lastX = event.clientX;
        g.lastTime = time;
    };
    const finishPointer = (event: ReactPointerEvent<HTMLDivElement>, cancelled = false) => {
        const g = gesture.current;
        if (!g || g.pointerId !== event.pointerId) return;
        gesture.current = null;
        resetPress();
        const width = segment.get();
        if (!g.dragging || width <= 0) return;
        const nearest = cancelled ? activeRef.current : clamp(Math.round(capsuleX.get() / width), 0, NAV_ITEMS.length - 1);
        suppressClickUntil.current = performance.now() + 350;
        if (event.currentTarget.hasPointerCapture(event.pointerId)) {
            try { event.currentTarget.releasePointerCapture(event.pointerId); } catch { /* already released */ }
        }
        if (reduce) capsuleX.jump(nearest * width);
        else capsuleX.set(nearest * width);
        if (!cancelled && nearest !== activeRef.current) navigate(NAV_ITEMS[nearest].path);
    };
    const clickCapture = (event: ReactMouseEvent<HTMLDivElement>) => {
        if (event.detail !== 0 && performance.now() < suppressClickUntil.current) {
            event.preventDefault();
            event.stopPropagation();
            suppressClickUntil.current = 0;
        }
    };

    return (
        <nav className="bottom-nav" aria-label="Main navigation" data-liquid-ignore>
            <div id="vukuf-liquid-nav" className="bottom-nav__glass" aria-hidden="true" />
            <div ref={dockRef} className="bottom-nav__dock"
                onPointerDown={pointerDown} onPointerMove={pointerMove}
                onPointerUp={event => finishPointer(event)}
                onPointerCancel={event => finishPointer(event, true)}
                onLostPointerCapture={event => { if (event.target === event.currentTarget) finishPointer(event, true); }}
                onPointerLeave={event => { if (!gesture.current?.dragging) finishPointer(event, true); }}
                onClickCapture={clickCapture}
                onDragStart={event => event.preventDefault()}
            >
                <motion.span
                    className="bottom-nav__slider"
                    aria-hidden="true"
                    style={{
                        x: capsuleX, scaleX, scaleY,
                        width: `calc((100% - ${PAD * 2}px) / ${NAV_ITEMS.length})`,
                    }}
                />
                {NAV_ITEMS.map((item, index) => {
                    const label = t(item.key);
                    const visualActive = index === visualIndex;
                    return (
                        <NavLink
                            key={item.path}
                            to={item.path}
                            aria-label={label}
                            title={label}
                            draggable={false}
                            className={`bottom-nav__item${visualActive ? ' bottom-nav__item--active' : ''}`}
                            end={item.path === '/'}
                        >
                            <AnimatedNavIcon Icon={item.icon} index={index} capsuleX={capsuleX}
                                segment={segment} visualActive={visualActive} reduce={reduce} />
                        </NavLink>
                    );
                })}
            </div>
        </nav>
    );
}
