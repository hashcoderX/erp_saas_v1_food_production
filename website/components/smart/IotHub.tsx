import Image from 'next/image';
import ServiceIcon from './ServiceIcon';
import { smartFactory } from '@/lib/content';

/**
 * Ceylon ERP in the middle, the six kinds of devices around it, joined by moving dashed lines with small "data"
 * dots travelling to the centre. Pure SVG and CSS; it scales to its box (square). Decorative: the services are
 * described in text on the page.
 */
export default function IotHub({ className = '' }: { className?: string }) {
  const items = smartFactory.services.items;
  const R = 37; // node distance from the centre, % of the box
  const nodes = items.map((s, i) => {
    const a = ((-90 + (360 / items.length) * i) * Math.PI) / 180;
    return { ...s, x: 50 + R * Math.cos(a), y: 50 + R * Math.sin(a) };
  });

  return (
    <div aria-hidden="true" className={`relative aspect-square w-full select-none ${className}`}>
      {/* Soft rings */}
      <div className="absolute inset-[8%] rounded-full border border-dashed border-green/25" />
      <div className="iot-spin absolute inset-[22%] rounded-full border border-gold/30" />

      <svg viewBox="0 0 100 100" className="absolute inset-0 size-full overflow-visible">
        {nodes.map((n, i) => (
          <g key={n.key}>
            <line x1={n.x} y1={n.y} x2="50" y2="50" className="iot-line" stroke="#008b69" strokeOpacity="0.45" strokeWidth="0.45" />
            <circle r="0.9" fill={i % 2 ? '#f5b525' : '#008b69'} className="iot-packet">
              <animateMotion dur={`${2.2 + (i % 3) * 0.5}s`} begin={`${i * 0.35}s`} repeatCount="indefinite" path={`M${n.x} ${n.y} L50 50`} />
            </circle>
          </g>
        ))}
      </svg>

      {/* Centre: Ceylon ERP */}
      <div className="absolute top-1/2 left-1/2 grid size-[30%] -translate-x-1/2 -translate-y-1/2 place-items-center rounded-full bg-ink text-center text-white shadow-[0_25px_50px_-20px_rgba(32,35,34,0.7)]">
        <span className="iot-pulse absolute inset-0 rounded-full ring-4 ring-gold/40" />
        <span className="grid gap-0.5">
          <Image src="/assets/logo-icon.png" alt="" width={128} height={128} className="mx-auto size-[clamp(28px,4vw,40px)] rounded-lg" />
          <span className="text-[clamp(11px,1.6vw,16px)] leading-tight font-bold">Ceylon ERP</span>
        </span>
      </div>

      {/* Devices */}
      {nodes.map((n, i) => (
        <div key={n.key} className="iot-node absolute -translate-x-1/2 -translate-y-1/2" style={{ left: `${n.x}%`, top: `${n.y}%`, animationDelay: `${i * 0.4}s` }}>
          <div className="grid justify-items-center gap-1">
            <span className={`grid size-[clamp(44px,7vw,64px)] place-items-center rounded-2xl border bg-white shadow-[0_14px_30px_-18px_rgba(32,35,34,0.55)] ${i % 2 ? 'border-gold-ring text-gold-ink' : 'border-green/20 text-green'}`}>
              <ServiceIcon name={n.key} className="size-[55%]" />
            </span>
            <span className="rounded-full bg-white/90 px-2 py-0.5 text-[clamp(10px,1.3vw,13px)] font-semibold whitespace-nowrap text-ink shadow-sm">{n.short}</span>
          </div>
        </div>
      ))}
    </div>
  );
}
