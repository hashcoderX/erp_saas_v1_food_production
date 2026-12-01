'use client';

import type { Named } from './assets';

export type LiabilityStatus = 'active' | 'settled' | 'written_off';
export type Classification = 'current' | 'non_current';
export type InterestMethod = 'reducing_balance' | 'flat' | 'none';
export type Frequency = 'monthly' | 'quarterly' | 'annually' | 'one_time';

export type Instalment = {
  id?: number;
  instalment_no: number;
  due_date: string;
  opening_balance: number | string;
  principal_due: number | string;
  interest_due: number | string;
  principal_paid?: number | string;
  interest_paid?: number | string;
  paid_at?: string | null;
  amount_due?: number;
  amount_paid?: number;
  balance_due?: number;
  status?: 'paid' | 'partial' | 'overdue' | 'due';
};

export type Liability = {
  id: number;
  liability_code: string;
  name: string;
  classification: Classification;
  category: string;
  creditor: string;
  reference: string | null;
  company_id: number | null;
  company?: Named | null;
  original_amount: string;
  interest_rate: string;
  interest_method: InterestMethod;
  repayment_frequency: Frequency;
  start_date: string;
  maturity_date: string | null;
  first_payment_date: string;
  instalment_amount: string | null;
  outstanding_balance: string;
  status: LiabilityStatus;
  settled_at: string | null;
  notes: string | null;
  next_due_date: string | null;
  next_due_amount: number | null;
  overdue_count: number;
  overdue_amount: number;
  instalments_total: number;
  instalments_paid: number;
  principal_paid: number;
  interest_paid: number;
  total_interest: number;
  interest_remaining: number;
  instalments?: Instalment[];
};

export type LiabilityPayment = {
  id: number;
  liability_id: number;
  payment_date: string;
  amount: string;
  principal_portion: string;
  interest_portion: string;
  penalty: string;
  payment_method: string;
  reference: string | null;
  notes: string | null;
  created_at: string;
  creator?: Named | null;
  liability?: Pick<Liability, 'id' | 'liability_code' | 'name' | 'creditor' | 'classification' | 'category'> | null;
};

export type SchedulePreview = {
  rows: Instalment[];
  instalment_count: number;
  regular_instalment: number | null;
  total_interest: number;
  total_payable: number;
  first_due_date: string | null;
  last_due_date: string | null;
  earlier_count: number;
  balance_after_earlier: number;
};

export const CLASSIFICATION_LABELS: Record<Classification, string> = {
  current: 'Current',
  non_current: 'Non-current',
};

export const LIABILITY_STATUS_LABELS: Record<LiabilityStatus, string> = {
  active: 'Active',
  settled: 'Settled',
  written_off: 'Written off',
};

export const LIABILITY_STATUS_STYLES: Record<LiabilityStatus, string> = {
  active: 'bg-emerald-50 text-emerald-700 ring-emerald-200',
  settled: 'bg-stone-100 text-stone-600 ring-stone-200',
  written_off: 'bg-rose-50 text-rose-700 ring-rose-200',
};

export const INTEREST_METHOD_LABELS: Record<InterestMethod, string> = {
  reducing_balance: 'Reducing balance',
  flat: 'Flat rate',
  none: 'No interest',
};

export const FREQUENCY_LABELS: Record<Frequency, string> = {
  monthly: 'Monthly',
  quarterly: 'Quarterly',
  annually: 'Annually',
  one_time: 'One payment',
};

export const PAYMENT_METHOD_LABELS: Record<string, string> = {
  bank_transfer: 'Bank transfer',
  standing_order: 'Standing order',
  cheque: 'Cheque',
  cash: 'Cash',
  other: 'Other',
};

export const INSTALMENT_STATUS_STYLES: Record<string, string> = {
  paid: 'text-stone-400',
  partial: 'text-amber-700',
  overdue: 'font-medium text-rose-700',
  due: 'text-stone-700',
};
