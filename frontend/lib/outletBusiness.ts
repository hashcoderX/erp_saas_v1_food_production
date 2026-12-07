/**
 * How an outlet does business with the factory (see the Outlet model's BUSINESS_MODELS and PAYMENT_TERMS).
 *  - company_owned: the factory's own shop. Stock is moved there at no charge and sold at the factory's prices.
 *  - franchise: an independent shop that buys stock at a discount off the selling price.
 */

export type BusinessModel = 'company_owned' | 'franchise';
export type PaymentTerms = 'on_delivery' | 'credit';

export interface OutletBusiness {
  business_model: BusinessModel;
  franchise_discount: number | null;
  payment_terms: PaymentTerms | null;
  credit_days: number | null;
}

export const BUSINESS_MODELS: { value: BusinessModel; label: string; hint: string }[] = [
  {
    value: 'company_owned',
    label: 'Company-owned',
    hint: 'Your own shop. Stock is moved there at no charge and sold at your prices.',
  },
  {
    value: 'franchise',
    label: 'Franchise',
    hint: 'An independent shop that buys stock from you at a discount off the selling price.',
  },
];

export const PAYMENT_TERMS: { value: PaymentTerms; label: string }[] = [
  { value: 'on_delivery', label: 'Pays on delivery' },
  { value: 'credit', label: 'On credit' },
];

/** What a franchise outlet pays for one unit that sells for `sellPrice` (same rounding as the server). */
export function supplyPrice(sellPrice: number, discountPercent: number): number {
  return Math.round(sellPrice * (1 - discountPercent / 100) * 100) / 100;
}

/** Short description for lists, e.g. "Franchise · 30% off · 14 days credit". */
export function businessSummary(outlet: Partial<OutletBusiness>): string {
  if (outlet.business_model !== 'franchise') return 'Company-owned';
  const parts = ['Franchise'];
  if (outlet.franchise_discount != null) parts.push(`${Number(outlet.franchise_discount)}% off`);
  if (outlet.payment_terms === 'credit' && outlet.credit_days) parts.push(`${outlet.credit_days} days credit`);
  if (outlet.payment_terms === 'on_delivery') parts.push('pays on delivery');
  return parts.join(' · ');
}
