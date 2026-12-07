'use client';

import Image from 'next/image';
import { useState } from 'react';

/**
 * An illustration that shows a shimmer skeleton until it has loaded, then fades in.
 * SVGs are served as they are (unoptimized), so their own animations keep running.
 * Give the box its size with className (height, or an aspect ratio), as with a normal image.
 */
export default function LoadingImage({
  src,
  alt,
  width,
  height,
  className = '',
  imgClassName = 'object-contain',
  priority = false,
}: {
  src: string;
  alt: string;
  width: number;
  height: number;
  className?: string;
  imgClassName?: string;
  priority?: boolean;
}) {
  const [loaded, setLoaded] = useState(false);

  return (
    <div className={`relative ${className}`}>
      {!loaded && <div aria-hidden="true" className="skeleton absolute inset-0 rounded-2xl" />}
      <Image
        src={src}
        alt={alt}
        width={width}
        height={height}
        priority={priority}
        unoptimized={src.endsWith('.svg')}
        onLoad={() => setLoaded(true)}
        onError={() => setLoaded(true)}
        className={`fade-in-image h-full w-full ${imgClassName} ${loaded ? 'opacity-100' : 'opacity-0'}`}
      />
    </div>
  );
}
