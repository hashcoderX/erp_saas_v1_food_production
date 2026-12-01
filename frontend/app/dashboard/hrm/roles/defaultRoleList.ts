// Default designations (roles) for a food production + distribution company,
// grouped by organisational level from top management down to operational staff.

export type DefaultRole = {
  name: string;
  description: string;
};

export type DefaultRoleLevel = {
  level: number;
  title: string;
  summary: string;
  roles: DefaultRole[];
};

export const DEFAULT_ROLE_LEVELS: DefaultRoleLevel[] = [
  {
    level: 1,
    title: 'Top Management',
    summary: 'Strategic direction and final authority',
    roles: [
      { name: 'Managing Director', description: 'Sets company strategy and holds final authority over all operations.' },
      { name: 'Director', description: 'Board-level oversight of business units, investments and policy.' },
      { name: 'General Manager', description: 'Runs day-to-day operations across production, sales and distribution.' },
    ],
  },
  {
    level: 2,
    title: 'Senior Management',
    summary: 'Department heads accountable for a function',
    roles: [
      { name: 'Factory Manager', description: 'Heads the manufacturing plant: output, staffing, safety and costs.' },
      { name: 'Production Manager', description: 'Plans production schedules, batches and capacity to meet demand.' },
      { name: 'Quality Assurance Manager', description: 'Owns food safety, hygiene standards and quality certifications.' },
      { name: 'Sales Manager', description: 'Drives revenue targets, pricing and the sales team.' },
      { name: 'Distribution Manager', description: 'Manages routes, deliveries and distributor/dealer network.' },
      { name: 'Finance Manager', description: 'Oversees accounts, cash flow, credit control and reporting.' },
      { name: 'HR Manager', description: 'Leads recruitment, payroll, attendance and employee relations.' },
      { name: 'Procurement Manager', description: 'Sources raw materials and packaging; manages suppliers.' },
      { name: 'Warehouse Manager', description: 'Controls raw material and finished goods stores and stock accuracy.' },
      { name: 'Marketing Manager', description: 'Brand, promotions, new products and trade marketing.' },
    ],
  },
  {
    level: 3,
    title: 'Middle Management & Supervisors',
    summary: 'Supervise teams and daily execution',
    roles: [
      { name: 'Production Supervisor', description: 'Supervises production lines and workers on each shift.' },
      { name: 'Shift Supervisor', description: 'Runs a production shift: manpower, output and handover.' },
      { name: 'Quality Control Supervisor', description: 'Supervises in-process and finished goods quality checks.' },
      { name: 'Maintenance Supervisor', description: 'Plans machine maintenance and minimises breakdowns.' },
      { name: 'Area Sales Manager', description: 'Manages sales reps and customers within a sales territory.' },
      { name: 'Distribution Supervisor', description: 'Coordinates daily vehicle loading, routes and returns.' },
      { name: 'Warehouse Supervisor', description: 'Supervises receiving, storage, picking and dispatch.' },
      { name: 'Outlet Manager', description: 'Runs a company outlet: sales, cash, stock and staff.' },
      { name: 'Accountant', description: 'Maintains ledgers, reconciliations and financial statements.' },
    ],
  },
  {
    level: 4,
    title: 'Executives & Officers',
    summary: 'Skilled staff handling specialised work',
    roles: [
      { name: 'Sales Ref', description: 'Visits customers on assigned routes, takes orders and collects payments.' },
      { name: 'Sales Executive', description: 'Handles key accounts, order follow-up and sales coordination.' },
      { name: 'Quality Control Officer', description: 'Tests raw materials and products; records QC results.' },
      { name: 'Purchasing Officer', description: 'Raises purchase orders and follows up with suppliers.' },
      { name: 'Dispatch Officer', description: 'Prepares delivery orders, loading sheets and dispatch records.' },
      { name: 'Store Keeper', description: 'Issues and receives stock; keeps store records (GRN, issues).' },
      { name: 'HR Executive', description: 'Handles attendance, leave, employee files and payroll inputs.' },
      { name: 'Accounts Executive', description: 'Processes invoices, payments, receipts and petty cash.' },
      { name: 'Cashier', description: 'Handles cash collections, deposits and the cash book.' },
      { name: 'Outlet Cashier', description: 'Operates the outlet POS and manages the cash drawer.' },
      { name: 'Data Entry Operator', description: 'Enters orders, invoices and production data into the system.' },
    ],
  },
  {
    level: 5,
    title: 'Operational Staff',
    summary: 'Hands-on production, delivery and support work',
    roles: [
      { name: 'Confectioner', description: 'Prepares sweets and confectionery following recipes and standards.' },
      { name: 'Machine Operator', description: 'Operates and monitors production machinery.' },
      { name: 'Production Worker', description: 'Performs mixing, cooking, moulding and other line tasks.' },
      { name: 'Packing Operator', description: 'Packs, labels and seals finished products.' },
      { name: 'Maintenance Technician', description: 'Repairs and services machines, electrical and utilities.' },
      { name: 'Delivery Driver', description: 'Drives delivery vehicles and delivers to customers on time.' },
      { name: 'Delivery Helper', description: 'Assists with loading, unloading and delivery on routes.' },
      { name: 'Store Assistant', description: 'Assists with handling, stacking and moving stock.' },
      { name: 'Sanitation Worker', description: 'Keeps production and storage areas clean and hygienic.' },
      { name: 'Security Officer', description: 'Secures premises, gate passes and vehicle movements.' },
    ],
  },
];

export const DEFAULT_ROLES: DefaultRole[] = DEFAULT_ROLE_LEVELS.flatMap((level) => level.roles);
