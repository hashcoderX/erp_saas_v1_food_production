import { hero } from '@/lib/content';

/**
 * The growth roadmap for phones: the same five stages as the roadmap picture, as a vertical timeline that fits the
 * screen and stays readable (the picture's text would be a few pixels high on a phone).
 */
export default function RoadmapList() {
  const r = hero.roadmap;
  return (
    <div className="overflow-hidden rounded-[24px] bg-gradient-to-br from-[#f6faf5] to-[#e8f2e9] p-5 text-left ring-1 ring-line sm:p-7">
      <p className="text-[11px] font-bold tracking-[0.18em] text-[#397451]">{r.eyebrow}</p>
      <h2 className="mt-2 text-[26px] leading-tight font-bold tracking-[-0.03em] text-[#173c2c] sm:text-3xl">{r.title}</h2>
      <p className="mt-1.5 text-[15px] text-[#4d6b5c]">{r.text}</p>

      <ol className="relative mt-6 grid gap-3">
        {/* The road joining the stages */}
        <li aria-hidden="true" className="roadmap-road absolute top-5 bottom-5 left-[19px] w-0.5" />
        {r.stages.map((s, i) => {
          const last = i === r.stages.length - 1;
          return (
            <li key={s.name} className="relative flex gap-4">
              <span
                className={`z-10 grid size-10 shrink-0 place-items-center rounded-full text-sm font-bold shadow-[0_6px_14px_-8px_rgba(22,62,44,0.6)] ${
                  last ? 'bg-gold text-ink' : 'bg-gradient-to-b from-[#77aa82] to-[#32694e] text-white'
                }`}
              >
                {String(i + 1).padStart(2, '0')}
              </span>
              <div className="min-w-0 flex-1 rounded-2xl bg-white p-4 shadow-[0_8px_20px_-14px_rgba(22,62,44,0.35)]">
                <p className="text-[11px] font-bold tracking-[0.14em] text-[#397451]">STAGE {String(i + 1).padStart(2, '0')}</p>
                <h3 className="mt-0.5 text-lg font-bold text-[#173c2c]">{s.name}</h3>
                <p className="text-sm text-[#4d6b5c]">{s.goal}</p>
                <ul className="mt-2.5 grid gap-1 text-sm text-[#173c2c]">
                  {s.points.map((p) => (
                    <li key={p} className="flex gap-2">
                      <span aria-hidden="true" className="font-bold text-green">
                        ✓
                      </span>
                      {p}
                    </li>
                  ))}
                </ul>
              </div>
            </li>
          );
        })}
      </ol>

      <p className="mt-5 rounded-full bg-[#173c2c] px-4 py-2.5 text-center text-[11px] font-bold tracking-[0.12em] text-white uppercase">{r.footer}</p>
    </div>
  );
}
