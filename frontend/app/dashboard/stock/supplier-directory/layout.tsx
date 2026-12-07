import { notFound } from 'next/navigation';
import type { ReactNode } from 'react';
import { supplierDirectoryEnabled } from '@/lib/flags';

/** Stock → Supplier directory exists only while the supplier directory is switched on (see lib/flags.ts). */
export default function SupplierDirectoryLayout({ children }: { children: ReactNode }) {
  if (!supplierDirectoryEnabled) notFound();
  return children;
}
