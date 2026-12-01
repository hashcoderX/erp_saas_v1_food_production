// Every report, grouped by business area. Used by the Reports header tabs and the Reports overview.
// Category and report names are also part of the widget-visibility keys, so keep them stable.

export type ReportItem = { name: string; description: string; path: string };

export type ReportCategory = {
  name: string;
  /** Short label for the header tab. */
  tab: string;
  icon: string;
  /** URL prefix that marks the tab as active. */
  base: string;
  reports: ReportItem[];
};

export const REPORT_CATEGORIES: ReportCategory[] = [
  {
    name: 'Summary Reports',
    tab: 'Summary',
    icon: '/icons/modules/reports.png',
    base: '/dashboard/reports/summary',
    reports: [
      { name: 'Distribution Summary', description: 'Net sales, collections, receivables and top customers.', path: '/dashboard/reports/summary/distribution' },
      { name: 'Production Summary', description: 'Output, target achievement, wastage and quality.', path: '/dashboard/reports/summary/production' },
      { name: 'Purchasing Summary', description: 'Orders, goods received, supplier payments and balances.', path: '/dashboard/reports/summary/purchasing' },
      { name: 'Stock Summary', description: 'Stock value at cost, low and out-of-stock items.', path: '/dashboard/reports/summary/stock' },
      { name: 'Vehicle Loading Summary', description: 'Loads, delivery rate, value loaded and load expenses.', path: '/dashboard/reports/summary/vehicle-loading' },
      { name: 'HRM Summary', description: 'Headcount, turnover, attendance and payroll cost.', path: '/dashboard/reports/summary/hrm' },
    ],
  },
  {
    name: 'HRM Reports',
    tab: 'HRM',
    icon: '/icons/modules/hrm.png',
    base: '/dashboard/reports/hrm',
    reports: [
      { name: 'Attendance Report', description: 'Attendance logs and daily summaries.', path: '/dashboard/reports/hrm/attendance' },
      { name: 'Employee Registration Report', description: 'Employee onboarding and profile register.', path: '/dashboard/reports/hrm/employee-registration' },
      { name: 'CV List Report', description: 'Candidate CVs and where each one stands.', path: '/dashboard/reports/hrm/cv-list' },
      { name: 'Interview Report', description: 'Interview schedules and outcomes.', path: '/dashboard/reports/hrm/interview' },
      { name: 'Payroll Report', description: 'Salaries, deductions and payroll totals.', path: '/dashboard/reports/hrm/payroll' },
      { name: 'Department List Report', description: 'Departments, their status and team sizes.', path: '/dashboard/reports/hrm/department-list' },
      { name: 'Designation List Report', description: 'Job positions and who holds them.', path: '/dashboard/reports/hrm/designation-list' },
    ],
  },
  {
    name: 'Purchasing Reports',
    tab: 'Purchasing',
    icon: '/icons/modules/purchasing.png',
    base: '/dashboard/reports/purchasing',
    reports: [
      { name: 'PO Report', description: 'Purchase order register and status.', path: '/dashboard/reports/purchasing/po' },
      { name: 'GRN Report', description: 'Goods received, quality and supplier performance.', path: '/dashboard/reports/purchasing/grn' },
    ],
  },
  {
    name: 'Production Reports',
    tab: 'Production',
    icon: '/icons/modules/production.png',
    base: '/dashboard/reports/production',
    reports: [
      { name: 'Production Planning Reports', description: 'Plan vs actual, schedules, pending and overdue orders.', path: '/dashboard/reports/production/planning' },
      { name: 'Production Performance Reports', description: 'Output by day, shift, machine, operator and product.', path: '/dashboard/reports/production/performance' },
      { name: 'Raw Material Consumption Reports', description: 'Usage, variance, returns and shortages.', path: '/dashboard/reports/production/raw-material-consumption' },
      { name: 'Wastage & Scrap Reports', description: 'Waste, scrap and rejections, with their cost.', path: '/dashboard/reports/production/wastage-scrap' },
    ],
  },
  {
    name: 'Stock Reports',
    tab: 'Stock',
    icon: '/icons/modules/manage-stock.png',
    base: '/dashboard/reports/stock',
    reports: [
      { name: 'Full Stock Report', description: 'Every item by type, category and stock level.', path: '/dashboard/reports/stock/full' },
      { name: 'Raw Material Stock Report', description: 'Raw material quantities on hand.', path: '/dashboard/reports/stock/raw-material' },
      { name: 'Finished Good Stock Report', description: 'Finished goods available to sell.', path: '/dashboard/reports/stock/finished-good' },
      { name: 'Full Stock Valuation Report', description: 'What the stock is worth, by item and in total.', path: '/dashboard/reports/stock/valuation' },
    ],
  },
  {
    name: 'Vehicle Loading Reports',
    tab: 'Vehicle loading',
    icon: '/icons/modules/vehicle-loading.png',
    base: '/dashboard/reports/vehicle-loading',
    reports: [
      { name: 'Vehicle Loading Report', description: 'Loads by route, vehicle and quantity.', path: '/dashboard/reports/vehicle-loading' },
      { name: 'Vehicle Loading Valuation Report', description: 'Cost, selling value and expected profit per load.', path: '/dashboard/reports/vehicle-loading/valuation' },
    ],
  },
  {
    name: 'Distribution Reports',
    tab: 'Distribution',
    icon: '/icons/modules/distribution.png',
    base: '/dashboard/reports/distribution',
    reports: [
      { name: 'Customer Report', description: 'Customer profiles and routes.', path: '/dashboard/reports/distribution/customer' },
      { name: 'Outstanding Report', description: 'Money owed by customers, with ageing.', path: '/dashboard/reports/distribution/outstanding' },
      { name: 'Invoice Report', description: 'Invoices issued and how they trend.', path: '/dashboard/reports/distribution/invoice' },
      { name: 'Sales Report', description: 'Sales value by invoice, with collections.', path: '/dashboard/reports/distribution/sales' },
      { name: 'Sales Summary Report', description: 'Latest sales by load and date.', path: '/dashboard/reports/distribution/sales-summary' },
      { name: 'Delivery Balance Sheet', description: 'Net sales, returns and outstanding per delivery.', path: '/dashboard/reports/distribution/delivery-balance' },
      { name: 'Collection Report', description: 'Collections by customer and date.', path: '/dashboard/reports/distribution/collection' },
      { name: 'Returns Report', description: 'Product returns and how they were settled.', path: '/dashboard/reports/distribution/returns' },
      { name: 'Discount Report', description: 'Quantities sold, grouped by discount rate.', path: '/dashboard/reports/distribution/discount' },
      { name: 'Payment History Report', description: 'Payments received over time, by method.', path: '/dashboard/reports/distribution/payment-history' },
    ],
  },
  {
    name: 'Accounting Reports',
    tab: 'Accounting',
    icon: '/icons/modules/accounts.png',
    base: '/dashboard/reports/accounting',
    reports: [
      { name: 'Profit & Loss Report', description: 'Sales against petty cash, delivery cash and other expenses.', path: '/dashboard/reports/accounting/profit-loss' },
      { name: 'Balance Sheet Report', description: 'Assets, liabilities and equity on a chosen date.', path: '/dashboard/reports/accounting/balance-sheet' },
      { name: 'Income Report', description: 'Income from collections and every cash-in ledger.', path: '/dashboard/reports/accounting/income' },
      { name: 'Petty Cash Account Report', description: 'Petty cash in and out.', path: '/dashboard/reports/accounting/petty-cash-account' },
      { name: 'Delivery Cash Account Report', description: 'Delivery cash in and out.', path: '/dashboard/reports/accounting/delivery-cash-account' },
    ],
  },
];

/** Sales reps only see distribution reports. */
export const isSalesRefRoles = (roleNames: string[]) => {
  const blob = roleNames.join(' ').toLowerCase();
  return blob.includes('sales ref') || blob.includes('sales representative') || blob.includes('sales_ref');
};

export const isAdminProfile = (employeeId: number, roleNames: string[]) => {
  const blob = roleNames.join(' ').toLowerCase();
  return !employeeId || blob.includes('admin');
};
