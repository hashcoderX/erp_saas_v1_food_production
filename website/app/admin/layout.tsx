import type { Metadata } from 'next';
import AdminShell from '@/components/admin/AdminShell';

/** The super admin dashboard: for the Ceylon ERP team only, never listed by search engines. */
export const metadata: Metadata = {
  title: { default: 'Platform admin', template: '%s · Platform admin' },
  robots: { index: false, follow: false, nocache: true },
};

export default function AdminLayout({ children }: { children: React.ReactNode }) {
  return <AdminShell>{children}</AdminShell>;
}
