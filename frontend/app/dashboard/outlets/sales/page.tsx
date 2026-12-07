import { redirect } from 'next/navigation';

/** Old address for the delivery order list; the list lives under Orders. */
export default function OutletSalesRedirect() {
  redirect('/dashboard/orders');
}
