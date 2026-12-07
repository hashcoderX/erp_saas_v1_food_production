import type { ElementType, ReactNode } from 'react';

/**
 * Full-width content area with side padding that grows with the screen.
 * Text blocks keep their own reading width (max-w-...) inside it.
 */
export default function Container({ as: Tag = 'div', className = '', children, id }: { as?: ElementType; className?: string; children: ReactNode; id?: string }) {
  return (
    <Tag id={id} className={`w-full px-4 sm:px-6 lg:px-10 xl:px-16 ${className}`}>
      {children}
    </Tag>
  );
}
