import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { PointerEvent, MouseEvent, KeyboardEvent } from 'react';
import { motion, useMotionValue, useMotionValueEvent, useReducedMotion, useSpring, useTransform, useVelocity } from 'framer-motion';
import type { MotionValue } from 'framer-motion';
import type { LucideIcon } from 'lucide-react';

type Tab<T extends string> = { id: T; label: string; icon: LucideIcon };
type Props<T extends string> = { tabs: Tab<T>[]; active: T; onChange: (id: T) => void; label: string };
const PAD = 4;
const clamp = (v: number, last: number) => Math.max(0, Math.min(last, v));

function TabContent({ Icon, label, index, x, width, reduce }: { Icon: LucideIcon; label: string; index: number; x: MotionValue<number>; width: MotionValue<number>; reduce: boolean }) {
    const scale = useTransform([x,width], ([position, size]) => reduce || !Number(size) ? 1 :
        1 + 0.065 * Math.max(0, 1 - Math.abs(Number(position)/Number(size)-index)));
    return <motion.span className="settings-glass-tabs__label" style={{scale}}>
        <Icon size={15} aria-hidden="true" /><span className="truncate">{label}</span>
    </motion.span>;
}

export default function SettingsGlassTabs<T extends string>({ tabs, active, onChange, label }: Props<T>) {
    const dock = useRef<HTMLDivElement>(null);
    const activeIndex = Math.max(0,tabs.findIndex(t => t.id === active));
    const current = useRef(activeIndex); current.current = activeIndex;
    const reduce = Boolean(useReducedMotion());
    const width = useMotionValue(0);
    const x = useSpring(0,{stiffness:420,damping:27,mass:0.8});
    const press = useSpring(0,{stiffness:460,damping:34});
    const drag = useSpring(0,{stiffness:360,damping:28});
    const velocity = useVelocity(x);
    const [near,setNear] = useState(activeIndex);
    const gesture = useRef<{id:number; sx:number; sy:number; last:number; time:number; moved:boolean}|null>(null);
    const suppress = useRef(0);
    const scaleX = useTransform([velocity,press,drag],([v,p,d]) => reduce ? 1 : 1 + Math.min(0.15,Math.max(Math.abs(Number(v))/9000,Number(d))+Number(p)*0.04));
    const scaleY = useTransform([velocity,press,drag],([v,p,d]) => reduce ? 1 : 1 + Number(p)*0.04 - Math.min(0.075,Math.max(Math.abs(Number(v))/14000,Number(d)*0.45)));
    useMotionValueEvent(x,'change',v=>{const w=width.get();if(w>0)setNear(old=>{const n=clamp(Math.round(v/w),tabs.length-1);return old===n?old:n;});});
    useLayoutEffect(()=>{
        const el=dock.current;if(!el)return;
        const resize=()=>{const w=(el.clientWidth-PAD*2)/tabs.length;if(w<=0||Math.abs(w-width.get())<0.01)return;width.set(w);x.jump(w*current.current);setNear(current.current);};
        resize();const ro=new ResizeObserver(resize);ro.observe(el);return()=>ro.disconnect();
    },[tabs.length,width,x]);
    useEffect(()=>{const pos=activeIndex*width.get();if(reduce)x.jump(pos);else x.set(pos);},[activeIndex,width,x,reduce]);
    const down=(e:PointerEvent<HTMLDivElement>)=>{
        if(!e.isPrimary||(e.pointerType==='mouse'&&e.button!==0))return;
        suppress.current=0;gesture.current={id:e.pointerId,sx:e.clientX,sy:e.clientY,last:e.clientX,time:performance.now(),moved:false};
        if(!reduce)press.set(1);
    };
    const move=(e:PointerEvent<HTMLDivElement>)=>{
        const g=gesture.current;if(!g||e.pointerId!==g.id)return;
        const dx=e.clientX-g.sx,dy=e.clientY-g.sy;
        if(!g.moved){if(Math.abs(dx)<6||Math.abs(dx)<Math.abs(dy))return;g.moved=true;try{e.currentTarget.setPointerCapture(e.pointerId);}catch{/* implicit capture */}}
        e.preventDefault();const w=width.get();if(!w)return;
        const pos=e.clientX-e.currentTarget.getBoundingClientRect().left-PAD-w/2;
        x.jump(clamp(pos,w*(tabs.length-1)));const t=performance.now();if(!reduce)drag.set(Math.min(.13,Math.abs(e.clientX-g.last)/Math.max(8,t-g.time)*.075));g.last=e.clientX;g.time=t;
    };
    const finish=(e:PointerEvent<HTMLDivElement>,cancelled=false)=>{
        const g=gesture.current;if(!g||g.id!==e.pointerId)return;gesture.current=null;press.set(0);drag.set(0);
        if(!g.moved||!width.get())return;suppress.current=performance.now()+350;
        const idx=cancelled?current.current:clamp(Math.round(x.get()/width.get()),tabs.length-1);
        if(e.currentTarget.hasPointerCapture(e.pointerId))try{e.currentTarget.releasePointerCapture(e.pointerId);}catch{/* released */}
        if(reduce)x.jump(idx*width.get());else x.set(idx*width.get());if(!cancelled&&idx!==current.current)onChange(tabs[idx].id);
    };
    const clickCapture=(e:MouseEvent<HTMLDivElement>)=>{if(e.detail!==0&&performance.now()<suppress.current){e.preventDefault();e.stopPropagation();suppress.current=0;}};
    const key=(e:KeyboardEvent<HTMLButtonElement>,index:number)=>{
        let next=index;if(e.key==='ArrowRight')next=(index+1)%tabs.length;else if(e.key==='ArrowLeft')next=(index+tabs.length-1)%tabs.length;else if(e.key==='Home')next=0;else if(e.key==='End')next=tabs.length-1;else return;e.preventDefault();onChange(tabs[next].id);dock.current?.querySelectorAll<HTMLButtonElement>('button')[next]?.focus();
    };
    return <div ref={dock} role="tablist" aria-label={label} className="settings-glass-tabs"
        onPointerDown={down} onPointerMove={move} onPointerUp={e=>finish(e)}
        onPointerCancel={e=>finish(e,true)} onLostPointerCapture={e=>{if(e.target===e.currentTarget)finish(e,true);}}
        onPointerLeave={e=>{if(!gesture.current?.moved)finish(e,true);}} onClickCapture={clickCapture}>
        <motion.span aria-hidden="true" className="settings-glass-tabs__pill"
            style={{x,scaleX,scaleY,width:`calc((100% - ${PAD*2}px) / ${tabs.length})`}}/>
        {tabs.map((tab,i)=><button type="button" key={tab.id} role="tab" aria-selected={tab.id===active} tabIndex={tab.id===active?0:-1}
            className={`settings-glass-tabs__tab${i===near?' settings-glass-tabs__tab--active':''}`}
            onClick={()=>onChange(tab.id)} onKeyDown={e=>key(e,i)}>
            <TabContent Icon={tab.icon} label={tab.label} index={i} x={x} width={width} reduce={reduce}/>
        </button>)}
    </div>;
}
