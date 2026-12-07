'use client';

import { useState } from 'react';

type Video = { title: string; topic: string; youtubeId?: string };

/**
 * One video tutorial. Without a YouTube id it is a "Coming soon" card. With one, it shows the video's picture and
 * loads the player only when clicked (from youtube-nocookie.com), so the page stays fast.
 */
export default function VideoCard({ video, index, soon }: { video: Video; index: number; soon: string }) {
  const [playing, setPlaying] = useState(false);
  const ready = Boolean(video.youtubeId);

  return (
    <article className="group overflow-hidden rounded-3xl border border-line bg-white">
      <div className="relative aspect-video overflow-hidden bg-ink">
        {ready && playing ? (
          <iframe
            src={`https://www.youtube-nocookie.com/embed/${video.youtubeId}?autoplay=1&rel=0`}
            title={video.title}
            allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
            allowFullScreen
            className="absolute inset-0 h-full w-full"
          />
        ) : ready ? (
          <button type="button" onClick={() => setPlaying(true)} className="absolute inset-0" aria-label={`Play: ${video.title}`}>
            {/* eslint-disable-next-line @next/next/no-img-element -- YouTube's own thumbnail, not served through next/image */}
            <img src={`https://i.ytimg.com/vi/${video.youtubeId}/hqdefault.jpg`} alt="" className="h-full w-full object-cover transition duration-500 group-hover:scale-105" loading="lazy" />
            <PlayIcon />
          </button>
        ) : (
          <div className="absolute inset-0 bg-[radial-gradient(circle_at_30%_20%,rgba(245,181,37,0.25),transparent_55%),radial-gradient(circle_at_80%_90%,rgba(20,128,96,0.35),transparent_50%)]">
            <span className="absolute top-3 left-3 rounded-full bg-white/10 px-2.5 py-1 text-[11px] font-bold tracking-wide text-white/80 uppercase backdrop-blur">{soon}</span>
            <span className="absolute right-4 bottom-3 text-5xl font-extrabold tracking-[-0.06em] text-white/10">{String(index + 1).padStart(2, '0')}</span>
            <PlayIcon muted />
          </div>
        )}
      </div>
      <div className="p-4">
        <p className="text-[11px] font-bold tracking-[0.14em] text-gold-ink uppercase">{video.topic}</p>
        <h3 className="mt-1 font-bold text-ink">{video.title}</h3>
      </div>
    </article>
  );
}

function PlayIcon({ muted = false }: { muted?: boolean }) {
  return (
    <span
      aria-hidden="true"
      className={`absolute top-1/2 left-1/2 grid size-14 -translate-x-1/2 -translate-y-1/2 place-items-center rounded-full transition duration-300 group-hover:scale-110 ${
        muted ? 'border border-white/25 bg-white/10 text-white/60 backdrop-blur' : 'bg-gold text-ink shadow-lg'
      }`}
    >
      <svg viewBox="0 0 24 24" className="ml-0.5 size-6" fill="currentColor">
        <path d="M8 5.5v13a1 1 0 0 0 1.5.86l11-6.5a1 1 0 0 0 0-1.72l-11-6.5A1 1 0 0 0 8 5.5Z" />
      </svg>
    </span>
  );
}
