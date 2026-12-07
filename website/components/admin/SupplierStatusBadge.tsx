import { SUPPLIER_STATUS_LABEL, type SupplierStatus } from '@/lib/admin';
import { Badge } from '@/components/admin/ui';

export default function SupplierStatusBadge({ status }: { status: SupplierStatus }) {
  const tone = status === 'approved' ? 'green' : status === 'pending' ? 'gold' : status === 'rejected' ? 'red' : 'grey';
  return <Badge tone={tone}>{SUPPLIER_STATUS_LABEL[status] ?? status}</Badge>;
}
