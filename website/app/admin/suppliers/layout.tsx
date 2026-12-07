import { notFound } from 'next/navigation';
import type { ReactNode } from 'react';
import { supplierDirectoryEnabled } from '@/lib/flags';

/** Admin → Suppliers exists only while the supplier directory is switched on (see lib/site.ts). */
export default function SuppliersAdminLayout({ children }: { children: ReactNode }) {
  if (!supplierDirectoryEnabled) notFound();
  return children;
}
