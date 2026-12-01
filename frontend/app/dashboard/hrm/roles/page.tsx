'use client';

import { useState, useEffect, useMemo } from 'react';
import { useRouter } from 'next/navigation';
import axios from '@/lib/http';
import { DEFAULT_ROLE_LEVELS, DEFAULT_ROLES } from './defaultRoleList';

interface Role {
  id: number;
  name: string;
  description: string;
  permissions: Permission[];
  is_active: boolean;
  created_at: string;
  updated_at: string;
}

interface Permission {
  id: number;
  name: string;
  module: string;
  description: string;
  is_active: boolean;
}

interface UserRole {
  id: number;
  user_id: number;
  role_id: number;
  assigned_at: string;
  assigned_by: number;
  user: {
    id: number;
    name: string;
    email: string;
  };
  role: Role;
}


const PERMISSION_SECTION_ORDER = [
  { key: 'distribution', label: 'Distribution' },
  { key: 'accounts', label: 'Accounts' },
  { key: 'hrm', label: 'HRM' },
  { key: 'purchasing', label: 'Purchasing' },
  { key: 'stock', label: 'Stock' },
  { key: 'production', label: 'Production' },
  { key: 'vehicle-loading', label: 'Vehicle Loading' },
  { key: 'outlet-pos', label: 'Outlet POS' },
  { key: 'reports', label: 'Reports' },
  { key: 'settings', label: 'Settings' },
  { key: 'branches', label: 'Branches' },
  { key: 'other', label: 'Other' },
];

const SECTION_FALLBACK_ACTIONS: Record<string, string[]> = {
  accounts: [
    'View Main Account',
    'Manage Main Account',
    'View Transaction Book',
    'Manage Transaction Book',
    'View Petty Cash',
    'Manage Petty Cash',
    'View Delivery Cash',
    'Manage Delivery Cash',
    'Approve Outlet Transfers',
  ],
  hrm: [
    'View Employees',
    'Manage Employees',
    'View Departments',
    'Manage Departments',
    'View Designations',
    'Manage Designations',
    'Manage Attendance',
    'Manage Leave',
    'Manage Payroll',
    'Manage Candidates',
    'Manage Sales Targets',
  ],
  distribution: [
    'View Customers',
    'Manage Customers',
    'View Invoices',
    'Create Invoices',
    'Manage Returns',
    'Record Payments',
    'View Debtors',
    'View Customer Ledger',
  ],
  purchasing: [
    'View Purchase Orders',
    'Create Purchase Orders',
    'Manage GRN',
  ],
  stock: [
    'View Inventory',
    'Manage Inventory',
    'Manage Transfers',
    'Manage Suppliers',
  ],
  production: [
    'View Production Plans',
    'Manage Production Plans',
    'Manage BOM',
    'Manage Production Execution',
    'Manage QC',
    'Manage Packaging',
  ],
  'vehicle-loading': [
    'View Vehicles',
    'Manage Vehicles',
    'View Routes',
    'Manage Routes',
    'View Loads',
    'Manage Loads',
    'Manage Load Items',
  ],
  'outlet-pos': [
    'View Sales',
    'Create Sales',
    'Manage Cash Drawer',
    'Manage Loyalty Customers',
    'View Outlet Reports',
  ],
  reports: [
    'View HR Reports',
    'View Distribution Reports',
    'View Purchasing Reports',
    'View Stock Reports',
    'View Vehicle Loading Reports',
  ],
  settings: [
    'Manage System Settings',
    'Manage Security Settings',
    'Manage Backup Settings',
    'Manage Company Settings',
  ],
  branches: [
    'View Branches',
    'Manage Branches',
    'View Branch Stock Report',
  ],
  other: [
    'Manage Roles',
    'Manage Permissions',
    'Manage System Settings',
    'Manage Security Settings',
    'Manage Backup Settings',
  ],
};

const toPermissionSlug = (value: string) =>
  value
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '');

const inferPermissionSection = (permission: Permission): string => {
  const moduleValue = String(permission.module || '').toLowerCase();
  const permissionName = String(permission.name || '').toLowerCase();
  const haystack = `${moduleValue} ${permissionName} ${String(permission.description || '').toLowerCase()}`;

  const normalizedModule = moduleValue
    .replace(/[_.]+/g, '-')
    .replace(/\s+/g, '-')
    .trim();

  if (normalizedModule === 'hrm' || normalizedModule === 'hr') {
    return 'hrm';
  }

  if (normalizedModule === 'distribution') {
    return 'distribution';
  }

  if (normalizedModule === 'accounts' || normalizedModule === 'account' || normalizedModule === 'finance') {
    return 'accounts';
  }

  if (normalizedModule === 'purchasing' || normalizedModule === 'purchase') {
    return 'purchasing';
  }

  if (normalizedModule === 'stock' || normalizedModule === 'inventory') {
    return 'stock';
  }

  if (normalizedModule === 'production') {
    return 'production';
  }

  if (normalizedModule === 'vehicle-loading' || normalizedModule === 'vehicle' || normalizedModule === 'loading') {
    return 'vehicle-loading';
  }

  if (normalizedModule === 'outlet-pos' || normalizedModule === 'outlet' || normalizedModule === 'pos') {
    return 'outlet-pos';
  }

  if (normalizedModule === 'reports' || normalizedModule === 'report') {
    return 'reports';
  }

  if (
    normalizedModule === 'settings' ||
    normalizedModule === 'system-management' ||
    normalizedModule === 'security-management' ||
    normalizedModule === 'backup-management'
  ) {
    return 'settings';
  }

  if (normalizedModule === 'branches' || normalizedModule === 'branch' || normalizedModule === 'outlet') {
    return 'branches';
  }

  if (
    haystack.includes('account') ||
    haystack.includes('accounts') ||
    haystack.includes('cash book') ||
    haystack.includes('transaction book') ||
    haystack.includes('petty cash') ||
    haystack.includes('delivery cash') ||
    haystack.includes('main account')
  ) {
    return 'accounts';
  }

  if (
    haystack.includes('distribution') ||
    haystack.includes('customer') ||
    haystack.includes('invoice') ||
    haystack.includes('return') ||
    haystack.includes('payment')
  ) {
    return 'distribution';
  }

  if (
    haystack.includes('vehicle-loading') ||
    haystack.includes('vehicle_loading') ||
    haystack.includes('vehicle') ||
    haystack.includes('load') ||
    haystack.includes('route')
  ) {
    return 'vehicle-loading';
  }

  if (
    haystack.includes('purchasing') ||
    haystack.includes('purchesing') ||
    haystack.includes('purchase') ||
    haystack.includes('grn')
  ) {
    return 'purchasing';
  }

  if (
    haystack.includes('stock') ||
    haystack.includes('inventory') ||
    haystack.includes('supplier') ||
    haystack.includes('transfer')
  ) {
    return 'stock';
  }

  if (
    haystack.includes('production') ||
    haystack.includes('bom') ||
    haystack.includes('packaging') ||
    haystack.includes('qc')
  ) {
    return 'production';
  }

  if (
    haystack.includes('outlet') ||
    haystack.includes('pos') ||
    haystack.includes('cash drawer') ||
    haystack.includes('loyalty')
  ) {
    return 'outlet-pos';
  }

  if (haystack.includes('report')) {
    return 'reports';
  }

  if (
    haystack.includes('setting') ||
    haystack.includes('security') ||
    haystack.includes('backup')
  ) {
    return 'settings';
  }

  if (
    haystack.includes('branch') ||
    haystack.includes('outlet')
  ) {
    return 'branches';
  }

  if (
    haystack.includes('hr') ||
    haystack.includes('employee') ||
    haystack.includes('department') ||
    haystack.includes('designation') ||
    haystack.includes('attendance') ||
    haystack.includes('leave') ||
    haystack.includes('payroll') ||
    haystack.includes('candidate')
  ) {
    return 'hrm';
  }

  return 'other';
};
export default function Roles() {
  const [token, setToken] = useState('');
  const API_URL = process.env.NEXT_PUBLIC_API_URL || 'http://127.0.0.1:8000';
  const [roles, setRoles] = useState<Role[]>([]);
  const [permissions, setPermissions] = useState<Permission[]>([]);
  const [userRoles, setUserRoles] = useState<UserRole[]>([]);
  const [loading, setLoading] = useState(false);
  const [rolesLoading, setRolesLoading] = useState(true);
  const [roleSearch, setRoleSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | 'active' | 'inactive'>('all');
  const [rolePage, setRolePage] = useState(1);
  const [rolePageSize, setRolePageSize] = useState(10);

  useEffect(() => {
    setRolePage(1);
  }, [roleSearch, statusFilter, rolePageSize]);
  const [savingPermissions, setSavingPermissions] = useState(false);
  const [showDefaultRolesModal, setShowDefaultRolesModal] = useState(false);
  const [savingDefaultRoles, setSavingDefaultRoles] = useState(false);
  const [showForm, setShowForm] = useState(false);
  const [editingRole, setEditingRole] = useState<Role | null>(null);
  const [showPermissionsModal, setShowPermissionsModal] = useState(false);
  const [showAssignModal, setShowAssignModal] = useState(false);
  const [activeRole, setActiveRole] = useState<Role | null>(null);
  const router = useRouter();

  // Form fields
  const [roleName, setRoleName] = useState('');
  const [roleDescription, setRoleDescription] = useState('');
  const [selectedPermissions, setSelectedPermissions] = useState<number[]>([]);
  const [isActive, setIsActive] = useState(true);
  const [formError, setFormError] = useState('');

  // Assignment fields
  const [selectedUser, setSelectedUser] = useState('');
  const [selectedRole, setSelectedRole] = useState('');
  const [users, setUsers] = useState<any[]>([]);

  // Confirm modal state
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [confirmTitle, setConfirmTitle] = useState('');
  const [confirmMessage, setConfirmMessage] = useState('');
  const [confirmAction, setConfirmAction] = useState<(() => Promise<void> | void) | null>(null);
  const [confirmLoading, setConfirmLoading] = useState(false);
  const [showMessageModal, setShowMessageModal] = useState(false);
  const [messageModalTitle, setMessageModalTitle] = useState('');
  const [messageModalBody, setMessageModalBody] = useState('');
  const [messageModalType, setMessageModalType] = useState<'error' | 'success'>('error');

  const openConfirm = (title: string, message: string, onConfirm: () => Promise<void> | void) => {
    setConfirmTitle(title);
    setConfirmMessage(message);
    setConfirmAction(onConfirm);
    setConfirmOpen(true);
  };

  const closeConfirm = () => {
    if (confirmLoading) return;
    setConfirmOpen(false);
    setConfirmTitle('');
    setConfirmMessage('');
    setConfirmAction(null);
  };

  const showModalMessage = (
    title: string,
    body: string,
    type: 'error' | 'success' = 'error'
  ) => {
    setMessageModalTitle(title);
    setMessageModalBody(body);
    setMessageModalType(type);
    setShowMessageModal(true);
  };

  const extractApiErrorMessage = (error: any, fallback: string) =>
    error?.response?.data?.message ||
    (error?.response?.data?.errors && typeof error.response.data.errors === 'object'
      ? String(Object.values(error.response.data.errors).flat()[0] || '')
      : '') ||
    error?.response?.data?.error ||
    fallback;

  useEffect(() => {
    const storedToken = localStorage.getItem('token');
    if (!storedToken) {
      router.push('/');
    } else {
      setToken(storedToken);
      fetchRoles(storedToken);
      fetchPermissions(storedToken);
      fetchUsers(storedToken);
    }
  }, [router]);

  const permissionSections = useMemo(() => {
    const buckets = new Map<string, Permission[]>();
    PERMISSION_SECTION_ORDER.forEach((section) => {
      buckets.set(section.key, []);
    });

    permissions
      .filter((permission) => permission.is_active !== false)
      .forEach((permission) => {
        const key = inferPermissionSection(permission);
        const existing = buckets.get(key) || [];
        existing.push(permission);
        buckets.set(key, existing);
      });

    return PERMISSION_SECTION_ORDER.map((section) => ({
      ...section,
      permissions: (buckets.get(section.key) || []).sort((a, b) => a.name.localeCompare(b.name)),
    }));
  }, [permissions]);

  const virtualPermissions = useMemo(() => {
    let seed = 1;
    const generated: Permission[] = [];

    permissionSections.forEach((section) => {
      if (section.permissions.length > 0) return;
      const fallbackActions = SECTION_FALLBACK_ACTIONS[section.key] || [];
      fallbackActions.forEach((action) => {
        generated.push({
          id: -seed,
          name: `${section.key}_${toPermissionSlug(action)}`,
          module: section.label,
          description: action,
          is_active: true,
        });
        seed += 1;
      });
    });

    return generated;
  }, [permissionSections]);

  const virtualPermissionById = useMemo(() => {
    const map = new Map<number, Permission>();
    virtualPermissions.forEach((permission) => {
      map.set(permission.id, permission);
    });
    return map;
  }, [virtualPermissions]);

  const getSectionPermissionItems = (sectionKey: string) => {
    const section = permissionSections.find((item) => item.key === sectionKey);
    if (!section) return [] as Permission[];

    if (section.permissions.length > 0) {
      return section.permissions;
    }

    return virtualPermissions.filter((permission) => inferPermissionSection(permission) === sectionKey);
  };

  const allPermissionOptions = useMemo(
    () => permissionSections.flatMap((section) => getSectionPermissionItems(section.key)),
    [permissionSections, virtualPermissions]
  );

  const allPermissionsSelected = useMemo(
    () => allPermissionOptions.length > 0 && allPermissionOptions.every((permission) => selectedPermissions.includes(permission.id)),
    [allPermissionOptions, selectedPermissions]
  );

  const resolveSelectedPermissionIds = async () => {
    const resolvedIds = selectedPermissions.filter((id) => id > 0);
    const virtualIds = selectedPermissions.filter((id) => id < 0);
    if (virtualIds.length === 0) return Array.from(new Set(resolvedIds));

    const existingByName = new Map<string, Permission>();
    permissions.forEach((permission) => {
      existingByName.set(String(permission.name || '').toLowerCase(), permission);
    });

    const toCreate = virtualIds
      .map((id) => virtualPermissionById.get(id))
      .filter((virtual): virtual is Permission => Boolean(virtual))
      .filter((virtual) => !existingByName.has(virtual.name.toLowerCase()))
      .map((virtual) => ({
        name: virtual.name,
        description: virtual.description,
        module: virtual.module,
        is_active: true,
      }));

    if (toCreate.length > 0) {
      try {
        const bulkRes = await axios.post(
          `${API_URL}/api/permissions/bulk-upsert`,
          { permissions: toCreate },
          { headers: { Authorization: `Bearer ${token}` } }
        );

        const createdRows = Array.isArray(bulkRes.data)
          ? bulkRes.data
          : (bulkRes.data?.data || []);

        createdRows.forEach((created: any) => {
          const createdId = Number(created?.id || 0);
          const createdName = String(created?.name || '').toLowerCase();
          if (createdId > 0 && createdName) {
            resolvedIds.push(createdId);
            existingByName.set(createdName, {
              id: createdId,
              name: String(created?.name || ''),
              module: String(created?.module || ''),
              description: String(created?.description || ''),
              is_active: created?.is_active !== false,
            });
          }
        });
      } catch (error) {
        console.error('Failed to bulk-create permissions, falling back to single create.', error);

        for (const row of toCreate) {
          try {
            const createRes = await axios.post(`${API_URL}/api/permissions`, row, {
              headers: { Authorization: `Bearer ${token}` },
            });

            const created = createRes.data;
            if (created?.id) {
              resolvedIds.push(Number(created.id));
              existingByName.set(String(created?.name || row.name).toLowerCase(), {
                id: Number(created.id),
                name: String(created?.name || row.name),
                module: String(created?.module || row.module || ''),
                description: String(created?.description || row.description || ''),
                is_active: created?.is_active !== false,
              });
            }
          } catch (singleError) {
            console.error(`Failed to auto-create permission: ${row.name}`, singleError);
          }
        }
      }
    }

    for (const id of virtualIds) {
      const virtual = virtualPermissionById.get(id);
      if (!virtual) continue;

      const existing = existingByName.get(virtual.name.toLowerCase());
      if (existing?.id) {
        resolvedIds.push(existing.id);
      }
    }

    await fetchPermissions();
    return Array.from(new Set(resolvedIds));
  };

  const sectionActionsByKey = useMemo(() => {
    const prettify = (value: string) => value.replace(/[_-]/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());

    const extractAction = (permissionName: string, sectionKey: string) => {
      const trimmed = String(permissionName || '').trim();
      if (!trimmed) return 'Manage';

      if (trimmed.includes('.')) {
        const parts = trimmed.split('.').filter(Boolean);
        return prettify(parts.length >= 2 ? parts[1] : parts[0]);
      }

      const sectionPrefix = `${sectionKey}_`;
      if (trimmed.toLowerCase().startsWith(sectionPrefix.toLowerCase())) {
        return prettify(trimmed.slice(sectionPrefix.length));
      }

      return prettify(trimmed);
    };

    const map = new Map<string, string[]>();
    permissionSections.forEach((section) => {
      const actions = Array.from(
        new Set(section.permissions.map((permission) => extractAction(permission.name, section.key)))
      ).sort((a, b) => a.localeCompare(b));
      map.set(section.key, actions);
    });
    return map;
  }, [permissionSections]);

  const getDisplayActions = (sectionKey: string) => {
    const derived = sectionActionsByKey.get(sectionKey) || [];
    if (derived.length > 0) return derived;
    return SECTION_FALLBACK_ACTIONS[sectionKey] || [];
  };

  const toggleSectionPermissions = (sectionKey: string) => {
    const sectionPermissionIds = getSectionPermissionItems(sectionKey).map((permission) => permission.id);
    if (sectionPermissionIds.length === 0) return;
    const allSelected = sectionPermissionIds.every((id) => selectedPermissions.includes(id));

    setSelectedPermissions((prev) => {
      if (allSelected) {
        return prev.filter((id) => !sectionPermissionIds.includes(id));
      }
      return Array.from(new Set([...prev, ...sectionPermissionIds]));
    });
  };

  const toggleAllPermissions = () => {
    const allIds = allPermissionOptions.map((permission) => permission.id);
    if (allIds.length === 0) return;

    setSelectedPermissions((prev) => {
      const currentlyAllSelected = allIds.every((id) => prev.includes(id));
      if (currentlyAllSelected) {
        return prev.filter((id) => !allIds.includes(id));
      }
      return Array.from(new Set([...prev, ...allIds]));
    });
  };

  const fetchRoles = async (authToken?: string) => {
    const tokenToUse = authToken || token;
    if (!tokenToUse) return;

    try {
      const response = await axios.get(`${API_URL}/api/roles`, {
        headers: { Authorization: `Bearer ${tokenToUse}` },
        params: { per_page: 1000 }
      });
      const rawRoles = Array.isArray(response.data) ? response.data : (response.data?.data || []);
      setRoles(
        rawRoles.map((role: any) => ({
          ...role,
          permissions: Array.isArray(role?.permissions) ? role.permissions : [],
        }))
      );
    } catch (error) {
      console.error('Error fetching roles:', error);
      // For demo purposes, set some sample data
      setRoles([
        {
          id: 1,
          name: 'Super Admin',
          description: 'Full system access with all permissions',
          permissions: [],
          is_active: true,
          created_at: '2025-01-01T00:00:00.000000Z',
          updated_at: '2025-01-01T00:00:00.000000Z'
        },
        {
          id: 2,
          name: 'HR Manager',
          description: 'Manage HR operations and employee data',
          permissions: [],
          is_active: true,
          created_at: '2025-01-01T00:00:00.000000Z',
          updated_at: '2025-01-01T00:00:00.000000Z'
        },
        {
          id: 3,
          name: 'Employee',
          description: 'Basic employee access',
          permissions: [],
          is_active: true,
          created_at: '2025-01-01T00:00:00.000000Z',
          updated_at: '2025-01-01T00:00:00.000000Z'
        }
      ]);
    } finally {
      setRolesLoading(false);
    }
  };

  const fetchPermissions = async (authToken?: string) => {
    const tokenToUse = authToken || token;
    if (!tokenToUse) return;

    try {
      const response = await axios.get(`${API_URL}/api/permissions`, {
        headers: { Authorization: `Bearer ${tokenToUse}` },
        params: { per_page: 1000 }
      });
      const rawPermissions = Array.isArray(response.data) ? response.data : (response.data?.data || []);
      setPermissions(rawPermissions);
    } catch (error) {
      console.error('Error fetching permissions:', error);
      // For demo purposes, set some sample data
      setPermissions([
        { id: 1, name: 'distribution.view_customers', module: 'distribution', description: 'View distribution customers', is_active: true },
        { id: 9, name: 'accounts.view_main_account', module: 'accounts', description: 'View main account', is_active: true },
        { id: 10, name: 'accounts.manage_main_account', module: 'accounts', description: 'Manage main account transactions', is_active: true },
        { id: 11, name: 'accounts.view_petty_cash', module: 'accounts', description: 'View petty cash', is_active: true },
        { id: 12, name: 'accounts.manage_petty_cash', module: 'accounts', description: 'Manage petty cash transactions', is_active: true },
        { id: 13, name: 'accounts.view_delivery_cash', module: 'accounts', description: 'View delivery cash', is_active: true },
        { id: 14, name: 'accounts.manage_delivery_cash', module: 'accounts', description: 'Manage delivery cash transactions', is_active: true },
        { id: 15, name: 'accounts.view_transaction_book', module: 'accounts', description: 'View transaction book', is_active: true },
        { id: 2, name: 'distribution.manage_invoices', module: 'distribution', description: 'Create and manage invoices', is_active: true },
        { id: 3, name: 'hrm.view_employees', module: 'hrm', description: 'View employee records', is_active: true },
        { id: 4, name: 'hrm.manage_payroll', module: 'hrm', description: 'Manage payroll', is_active: true },
        { id: 5, name: 'purchasing.manage_po', module: 'purchasing', description: 'Manage purchase orders', is_active: true },
        { id: 6, name: 'stock.manage_inventory', module: 'stock', description: 'Manage inventory and transfers', is_active: true },
        { id: 7, name: 'vehicle-loading.manage_loads', module: 'vehicle-loading', description: 'Manage routes and loads', is_active: true },
        { id: 8, name: 'branches.manage_branches', module: 'branches', description: 'Manage branch records', is_active: true }
      ]);
    }
  };

  const fetchUsers = async (authToken?: string) => {
    const tokenToUse = authToken || token;
    if (!tokenToUse) return;

    try {
      const response = await axios.get(`${API_URL}/api/hr/employees`, {
        headers: { Authorization: `Bearer ${tokenToUse}` },
        params: { per_page: 1000 }
      });
      const employeesData = response.data.data || response.data;
      setUsers(Array.isArray(employeesData) ? employeesData : []);
    } catch (error) {
      console.error('Error fetching users:', error);
    }
  };

  const resetForm = () => {
    setRoleName('');
    setRoleDescription('');
    setSelectedPermissions([]);
    setIsActive(true);
    setEditingRole(null);
    setFormError('');
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setFormError('');

    // Permissions are not edited in this form; omitting them keeps a role's existing permissions intact.
    const roleData = {
      name: roleName,
      description: roleDescription,
      is_active: isActive,
    };

    try {
      if (editingRole) {
        await axios.put(`${API_URL}/api/roles/${editingRole.id}`, roleData, {
          headers: { Authorization: `Bearer ${token}` },
        });
      } else {
        await axios.post(`${API_URL}/api/roles`, roleData, {
          headers: { Authorization: `Bearer ${token}` },
        });
      }
      fetchRoles();
      setShowForm(false);
      resetForm();
    } catch (error) {
      const err: any = error;
      console.error('Error saving role:', err?.response?.status, err?.response?.data || err?.message);
      const validationErrors = err?.response?.data?.errors;
      const firstValidationError = validationErrors && typeof validationErrors === 'object'
        ? String(Object.values(validationErrors).flat()[0] || '')
        : '';
      setFormError(
        err?.response?.data?.message ||
        firstValidationError ||
        'Failed to save role. Please check the form and try again.'
      );
    } finally {
      setLoading(false);
    }
  };

  const handleEdit = (role: Role) => {
    setFormError('');
    setEditingRole(role);
    setRoleName(role.name);
    setRoleDescription(role.description);
    setSelectedPermissions(role.permissions.map(p => p.id));
    setIsActive(role.is_active);
    setShowForm(true);
  };

  const handleDelete = async (id: number) => {
    await axios.delete(`${API_URL}/api/roles/${id}`, {
      headers: { Authorization: `Bearer ${token}`, Accept: 'application/json' },
    });

    if (activeRole?.id === id) {
      setShowPermissionsModal(false);
      setActiveRole(null);
      setSelectedPermissions([]);
    }

    if (editingRole?.id === id) {
      setShowForm(false);
      setEditingRole(null);
      setRoleName('');
      setRoleDescription('');
      setSelectedPermissions([]);
      setIsActive(true);
    }

    await fetchRoles();
    showModalMessage('Role Deleted', 'Role and its allocated permissions were removed successfully.', 'success');
  };

  const confirmDeleteRole = (role: Role) => {
    openConfirm(
      'Delete Role',
      `Are you sure you want to delete "${role.name}"? This will remove the role from the database, unassign it from all users, and clear its allocated permissions.`,
      async () => {
        setConfirmLoading(true);
        try {
          await handleDelete(role.id);
          setConfirmLoading(false);
          closeConfirm();
        } catch (error) {
          const err: any = error;
          setConfirmLoading(false);
          closeConfirm();
          if (err?.response?.status >= 500) {
            console.error('Error deleting role:', err?.response?.status, err?.response?.data || err?.message);
          }
          showModalMessage(
            'Delete Failed',
            extractApiErrorMessage(err, 'Failed to delete role. Please try again.'),
            'error'
          );
        } finally {
          setConfirmLoading(false);
        }
      }
    );
  };

  const openPermissionsModal = (role: Role) => {
    setActiveRole(role);
    setSelectedPermissions(role.permissions.map(p => p.id));
    setShowPermissionsModal(true);
  };

  const handlePermissionToggle = (permissionId: number) => {
    setSelectedPermissions(prev =>
      prev.includes(permissionId)
        ? prev.filter(id => id !== permissionId)
        : [...prev, permissionId]
    );
  };

  const savePermissions = async () => {
    if (!activeRole) return;
    setFormError('');
    setSavingPermissions(true);

    try {
      const resolvedPermissions = await resolveSelectedPermissionIds();

      await axios.put(`${API_URL}/api/roles/${activeRole.id}/permissions`, {
        permissions: resolvedPermissions
      }, {
        headers: { Authorization: `Bearer ${token}` },
      });
      fetchRoles();
      setShowPermissionsModal(false);
    } catch (error) {
      const err: any = error;
      console.error('Error saving permissions:', err?.response?.status, err?.response?.data || err?.message);
      setFormError(err?.response?.data?.message || 'Failed to save permissions.');
    } finally {
      setSavingPermissions(false);
    }
  };

  const saveDefaultRoles = async () => {
    setSavingDefaultRoles(true);
    try {
      const response = await axios.post(
        `${API_URL}/api/roles/save-default-list`,
        { roles: DEFAULT_ROLES },
        { headers: { Authorization: `Bearer ${token}`, Accept: 'application/json' } }
      );
      const createdCount = Number(response?.data?.data?.created_count || 0);
      const existingCount = Number(response?.data?.data?.existing_count || 0);
      await fetchRoles();
      setShowDefaultRolesModal(false);
      showModalMessage(
        'Default Roles Saved',
        `Added ${createdCount} new role(s). ${existingCount} already existed.`,
        'success'
      );
    } catch (error) {
      console.error('Error saving default roles:', error);
      showModalMessage('Save Failed', extractApiErrorMessage(error, 'Failed to save default roles. Please try again.'), 'error');
    } finally {
      setSavingDefaultRoles(false);
    }
  };

  const openAssignModal = () => {
    setSelectedUser('');
    setSelectedRole('');
    setShowAssignModal(true);
  };

  const assignRole = async () => {
    if (!selectedUser || !selectedRole) return;

    try {
      await axios.post(`${API_URL}/api/roles/assign-to-user`, {
        user_id: selectedUser,
        role_id: selectedRole
      }, {
        headers: { Authorization: `Bearer ${token}` },
      });
      setShowAssignModal(false);
    } catch (error) {
      console.error('Error assigning role:', error);
      // For demo purposes, simulate success
      setShowAssignModal(false);
    }
  };

  // ---------- Presentation helpers ----------
  const accentPalette = [
    { badge: 'bg-emerald-600', glow: '', soft: 'bg-emerald-50 text-emerald-700' },
    { badge: 'bg-cyan-600', glow: '', soft: 'bg-cyan-50 text-cyan-700' },
    { badge: 'bg-violet-600', glow: '', soft: 'bg-violet-50 text-violet-700' },
    { badge: 'bg-amber-600', glow: '', soft: 'bg-amber-50 text-amber-700' },
    { badge: 'bg-rose-600', glow: '', soft: 'bg-rose-50 text-rose-700' },
    { badge: 'bg-lime-600', glow: '', soft: 'bg-lime-50 text-lime-700' },
  ];

  const accentFor = (value: string) => {
    let hash = 0;
    for (let i = 0; i < value.length; i += 1) hash = (hash * 31 + value.charCodeAt(i)) >>> 0;
    return accentPalette[hash % accentPalette.length];
  };

  const initialsFor = (value: string) =>
    String(value || '?')
      .trim()
      .split(/\s+/)
      .slice(0, 2)
      .map((word) => word.charAt(0).toUpperCase())
      .join('') || '?';

  const formatDate = (value: string) => {
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) return '—';
    return date.toLocaleDateString(undefined, { day: '2-digit', month: 'short', year: 'numeric' });
  };

  const activeCount = roles.filter((role) => role.is_active).length;
  const inactiveCount = roles.length - activeCount;
  const searchKeyword = roleSearch.trim().toLowerCase();
  const visibleRoles = roles.filter((role) => {
    if (statusFilter === 'active' && !role.is_active) return false;
    if (statusFilter === 'inactive' && role.is_active) return false;
    if (!searchKeyword) return true;
    return (
      String(role.name || '').toLowerCase().includes(searchKeyword) ||
      String(role.description || '').toLowerCase().includes(searchKeyword)
    );
  });

  const totalRolePages = Math.max(1, Math.ceil(visibleRoles.length / rolePageSize));
  const currentRolePage = Math.min(rolePage, totalRolePages);
  const roleStartIndex = (currentRolePage - 1) * rolePageSize;
  const roleEndIndex = Math.min(roleStartIndex + rolePageSize, visibleRoles.length);
  const pagedRoles = visibleRoles.slice(roleStartIndex, roleEndIndex);
  const rolePageNumbers = (() => {
    const pages: (number | '…')[] = [];
    for (let p = 1; p <= totalRolePages; p += 1) {
      if (p === 1 || p === totalRolePages || Math.abs(p - currentRolePage) <= 1) pages.push(p);
      else if (pages[pages.length - 1] !== '…') pages.push('…');
    }
    return pages;
  })();

  const statCards = [
    {
      label: 'Total roles',
      value: roles.length,
      hint: 'Designations defined',
      icon: 'M9 12l2 2 4-4m5.618-4.016A11.955 11.955 0 0112 2.944a11.955 11.955 0 01-8.618 3.04A12.02 12.02 0 003 9c0 5.591 3.824 10.29 9 11.622 5.176-1.332 9-6.03 9-11.622 0-1.042-.133-2.052-.382-3.016z',
      tone: 'bg-emerald-50 text-emerald-700',
    },
    {
      label: 'Active',
      value: activeCount,
      hint: 'Available for assignment',
      icon: 'M5 13l4 4L19 7',
      tone: 'bg-cyan-50 text-cyan-700',
    },
    {
      label: 'Inactive',
      value: inactiveCount,
      hint: 'Currently disabled',
      icon: 'M18.364 18.364A9 9 0 005.636 5.636m12.728 12.728A9 9 0 015.636 5.636m12.728 12.728L5.636 5.636',
      tone: 'bg-rose-50 text-rose-700',
    },
  ];

  const selectedCount = selectedPermissions.length;

  const inputClass =
    'w-full rounded-xl border border-stone-200 bg-stone-50/60 px-4 py-3 text-sm text-stone-900 placeholder-stone-400 outline-none transition focus:border-emerald-400 focus:bg-white focus:ring-4 focus:ring-emerald-500/15';

  const renderPermissionPicker = (maxHeightClass: string) => (
    <div className={`space-y-3 overflow-y-auto pr-1 ${maxHeightClass}`}>
      {permissionSections.map((section) => {
        const sectionItems = getSectionPermissionItems(section.key);
        if (sectionItems.length === 0) return null;
        const sectionPermissionIds = sectionItems.map((permission) => permission.id);
        const selectedInSection = sectionPermissionIds.filter((id) => selectedPermissions.includes(id)).length;
        const allSelected = sectionPermissionIds.length > 0 && selectedInSection === sectionPermissionIds.length;
        const accent = accentFor(section.label);

        return (
          <div key={section.key} className="overflow-hidden rounded-lg border border-stone-200 bg-white">
            <div className="flex items-center justify-between gap-3 border-b border-stone-100 bg-stone-50/70 px-4 py-3">
              <div className="flex min-w-0 items-center gap-3">
                <span className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-lg ${accent.badge} text-xs font-bold text-white shadow-md ${accent.glow}`}>
                  {initialsFor(section.label)}
                </span>
                <div className="min-w-0">
                  <p className="text-sm font-bold text-stone-900">{section.label}</p>
                  <p className="text-xs text-stone-500">
                    {selectedInSection} of {sectionItems.length} selected
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => toggleSectionPermissions(section.key)}
                className={`shrink-0 rounded-lg px-3 py-1.5 text-xs font-semibold ring-1 ring-inset transition ${
                  allSelected
                    ? 'bg-white text-stone-600 ring-stone-200 hover:bg-stone-100'
                    : 'bg-emerald-50 text-emerald-700 ring-emerald-200 hover:bg-emerald-100'
                }`}
              >
                {allSelected ? 'Clear' : 'Select all'}
              </button>
            </div>
            <div className="grid grid-cols-1 gap-2 p-3 md:grid-cols-2">
              {sectionItems.map((permission) => {
                const checked = selectedPermissions.includes(permission.id);
                return (
                  <label
                    key={permission.id}
                    className={`flex cursor-pointer items-start gap-3 rounded-xl border p-3 transition ${
                      checked ? 'border-emerald-300 bg-emerald-50/60' : 'border-stone-200 hover:border-stone-300 hover:bg-stone-50'
                    }`}
                  >
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={() => handlePermissionToggle(permission.id)}
                      className="mt-0.5 h-4 w-4 rounded border-stone-300 text-emerald-600 focus:ring-emerald-500"
                    />
                    <div className="min-w-0 flex-1">
                      <p className="break-words text-sm font-medium text-stone-900">{permission.name || permission.description}</p>
                      <p className="text-xs text-stone-500">
                        {permission.id < 0 ? 'Will be created when saved' : permission.description}
                      </p>
                    </div>
                  </label>
                );
              })}
            </div>
          </div>
        );
      })}

      {allPermissionOptions.length === 0 && (
        <p className="rounded-xl border border-dashed border-stone-200 p-6 text-center text-sm text-stone-500">No active permissions found.</p>
      )}
    </div>
  );

  return (
    <div>

      <main className="w-full space-y-6">
        {/* Hero */}
        <section className="page-enter border-b border-stone-200 pb-5">
          <div className="relative flex flex-col gap-6 lg:flex-row lg:items-center lg:justify-between">
            <div className="flex items-start gap-4">
              <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-lg bg-stone-100 text-stone-700">
                <svg className="h-7 w-7" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 12l2 2 4-4m5.618-4.016A11.955 11.955 0 0112 2.944a11.955 11.955 0 01-8.618 3.04A12.02 12.02 0 003 9c0 5.591 3.824 10.29 9 11.622 5.176-1.332 9-6.03 9-11.622 0-1.042-.133-2.052-.382-3.016z" />
                </svg>
              </div>
              <div>
                <h2 className="text-lg font-semibold text-stone-900">Roles (Designation) &amp; Privileges</h2>
                <p className="mt-0.5 max-w-xl text-sm text-stone-500">
                  Define who can do what — create roles and control their access across every module.
                </p>
              </div>
            </div>

            <div className="flex flex-col gap-2 sm:flex-row lg:shrink-0">
              <button
                type="button"
                onClick={() => setShowDefaultRolesModal(true)}
                className="inline-flex shrink-0 items-center justify-center gap-2 rounded-md border border-stone-200 bg-white px-4 py-2 text-sm font-medium text-stone-700 transition-colors hover:bg-stone-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600 focus-visible:ring-offset-2"
              >
                <svg className="h-4 w-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 6h16M4 10h16M4 14h10M4 18h6" />
                </svg>
                Default roles
              </button>
              <button
                onClick={() => {
                  resetForm();
                  setShowForm(true);
                }}
                className="inline-flex shrink-0 items-center justify-center gap-2 rounded-md bg-stone-900 px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-stone-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600 focus-visible:ring-offset-2"
              >
                <svg className="h-4 w-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2.5} d="M12 5v14m-7-7h14" />
                </svg>
                Add role
              </button>
            </div>
          </div>

          <div className="relative mt-8 grid grid-cols-1 gap-3 sm:grid-cols-3">
            {statCards.map((stat) => (
              <div key={stat.label} className="rounded-lg bg-white/[0.06] p-4 ring-1 ring-inset ring-stone-200 transition hover:bg-white/[0.1]">
                <div className="flex items-center justify-between">
                  <p className="text-xs font-medium text-stone-400">{stat.label}</p>
                  <span className={`flex h-8 w-8 items-center justify-center rounded-lg ${stat.tone}`}>
                    <svg className="h-4 w-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d={stat.icon} />
                    </svg>
                  </span>
                </div>
                <p className="mt-2 text-2xl font-bold tracking-tight text-stone-900">
                  {rolesLoading ? <span className="inline-block h-7 w-12 animate-pulse rounded bg-stone-50" /> : stat.value}
                </p>
                <p className="mt-0.5 text-xs text-stone-500">{stat.hint}</p>
              </div>
            ))}
          </div>
        </section>

        {/* Roles list */}
        <section className="overflow-hidden rounded-lg border border-stone-200/80 bg-white">
          <div className="flex flex-col gap-4 border-b border-stone-100 px-5 py-5 sm:px-6 lg:flex-row lg:items-center lg:justify-between">
            <div>
              <h2 className="flex items-center gap-2 text-lg font-bold text-stone-900">
                User roles
                <span className="rounded-full bg-emerald-50 px-2 py-0.5 text-xs font-semibold text-emerald-700 ring-1 ring-inset ring-emerald-200">
                  {visibleRoles.length}
                </span>
              </h2>
              <p className="text-sm text-stone-500">Manage role details, status and access.</p>
            </div>

            <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
              <div className="relative w-full sm:w-72">
                <svg className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-stone-400" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M21 21l-4.35-4.35M17 11a6 6 0 11-12 0 6 6 0 0112 0z" />
                </svg>
                <input
                  type="text"
                  value={roleSearch}
                  onChange={(e) => setRoleSearch(e.target.value)}
                  placeholder="Search roles…"
                  className="w-full rounded-md border border-stone-200 bg-stone-50 py-2.5 pl-10 pr-9 text-sm text-stone-900 placeholder-stone-400 outline-none transition focus:border-stone-500 focus:bg-white focus:ring-2 focus:ring-emerald-600/20"
                />
                {roleSearch && (
                  <button
                    type="button"
                    onClick={() => setRoleSearch('')}
                    className="absolute right-2.5 top-1/2 flex h-5 w-5 -translate-y-1/2 items-center justify-center rounded-full bg-stone-200 text-xs text-stone-600 hover:bg-stone-300"
                    title="Clear search"
                  >
                    ×
                  </button>
                )}
              </div>
              <div className="inline-flex shrink-0 self-start rounded-xl bg-stone-100 p-1 sm:self-auto">
                {(['all', 'active', 'inactive'] as const).map((filter) => (
                  <button
                    key={filter}
                    type="button"
                    onClick={() => setStatusFilter(filter)}
                    className={`rounded-lg px-3 py-1.5 text-xs font-semibold capitalize transition ${
                      statusFilter === filter ? 'bg-white text-stone-900 shadow-sm' : 'text-stone-500 hover:text-stone-800'
                    }`}
                  >
                    {filter}
                  </button>
                ))}
              </div>
            </div>
          </div>

          {rolesLoading ? (
            <div className="space-y-3 p-6">
              {Array.from({ length: 4 }).map((_, i) => (
                <div key={i} className="flex animate-pulse items-center gap-4">
                  <div className="h-10 w-10 rounded-xl bg-stone-100" />
                  <div className="flex-1 space-y-2">
                    <div className="h-3 w-1/4 rounded bg-stone-100" />
                    <div className="h-3 w-2/3 rounded bg-stone-100" />
                  </div>
                </div>
              ))}
            </div>
          ) : visibleRoles.length === 0 ? (
            <div className="flex flex-col items-center justify-center px-6 py-16 text-center">
              <div className="flex h-16 w-16 items-center justify-center rounded-lg bg-white text-emerald-500 ring-1 ring-emerald-100">
                <svg className="h-8 w-8" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.8} d="M9 12l2 2 4-4m5.618-4.016A11.955 11.955 0 0112 2.944a11.955 11.955 0 01-8.618 3.04A12.02 12.02 0 003 9c0 5.591 3.824 10.29 9 11.622 5.176-1.332 9-6.03 9-11.622 0-1.042-.133-2.052-.382-3.016z" />
                </svg>
              </div>
              <h3 className="mt-4 text-base font-semibold text-stone-900">
                {roles.length === 0 ? 'No roles yet' : 'No matching roles'}
              </h3>
              <p className="mt-1 max-w-sm text-sm text-stone-500">
                {roles.length === 0 ? 'Create your first role to start controlling access.' : 'Try a different keyword or status filter.'}
              </p>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="min-w-full">
                <thead>
                  <tr className="bg-stone-50/80 text-left text-[11px] font-semibold text-stone-500">
                    <th className="px-6 py-3">Role</th>
                    <th className="px-6 py-3">Description</th>
                    <th className="px-6 py-3">Status</th>
                    <th className="px-6 py-3 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-stone-100">
                  {pagedRoles.map((role) => {
                    const accent = accentFor(role.name || '');
                    return (
                      <tr key={role.id} className="group transition hover:bg-emerald-50/40">
                        <td className="whitespace-nowrap px-6 py-4">
                          <div className="flex items-center gap-3">
                            <span className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl ${accent.badge} text-sm font-bold text-white shadow-md ${accent.glow}`}>
                              {initialsFor(role.name)}
                            </span>
                            <div className="min-w-0">
                              <p className="truncate font-semibold text-stone-900">{role.name}</p>
                              <p className="text-xs text-stone-400">Since {formatDate(role.created_at)}</p>
                            </div>
                          </div>
                        </td>
                        <td className="max-w-md px-6 py-4 text-sm">
                          {role.description ? (
                            <p className="line-clamp-2 text-stone-600">{role.description}</p>
                          ) : (
                            <span className="inline-flex items-center rounded-md bg-stone-100 px-2 py-0.5 text-xs font-medium text-stone-400">
                              No description
                            </span>
                          )}
                        </td>
                        <td className="whitespace-nowrap px-6 py-4">
                          <span
                            className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-semibold ring-1 ring-inset ${
                              role.is_active
                                ? 'bg-emerald-50 text-emerald-700 ring-emerald-200'
                                : 'bg-rose-50 text-rose-700 ring-rose-200'
                            }`}
                          >
                            <span className={`h-1.5 w-1.5 rounded-full ${role.is_active ? 'bg-emerald-500' : 'bg-rose-500'}`} />
                            {role.is_active ? 'Active' : 'Inactive'}
                          </span>
                        </td>
                        <td className="whitespace-nowrap px-6 py-4 text-right">
                          <div className="inline-flex items-center gap-1 opacity-80 transition group-hover:opacity-100">
                            <button
                              onClick={() => handleEdit(role)}
                              className="inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold text-stone-600 ring-1 ring-inset ring-stone-200 transition hover:bg-emerald-50 hover:text-emerald-700 hover:ring-emerald-200"
                            >
                              <svg className="h-3.5 w-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M11 5H6a2 2 0 00-2 2v11a2 2 0 002 2h11a2 2 0 002-2v-5m-1.414-9.414a2 2 0 112.828 2.828L11.828 15H9v-2.828l8.586-8.586z" />
                              </svg>
                              Edit
                            </button>
                            <button
                              onClick={() => confirmDeleteRole(role)}
                              className="flex h-[30px] w-[30px] items-center justify-center rounded-lg text-stone-500 ring-1 ring-inset ring-stone-200 transition hover:bg-rose-50 hover:text-rose-600 hover:ring-rose-200"
                              title="Delete"
                            >
                              <svg className="h-3.5 w-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16" />
                              </svg>
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}

          {!rolesLoading && visibleRoles.length > 0 && (
            <div className="flex flex-col gap-3 border-t border-stone-100 bg-stone-50/60 px-5 py-4 sm:flex-row sm:items-center sm:justify-between sm:px-6">
              <div className="flex flex-wrap items-center gap-3 text-sm text-stone-500">
                <p>
                  Showing <span className="font-semibold text-stone-800">{roleStartIndex + 1}</span>–
                  <span className="font-semibold text-stone-800">{roleEndIndex}</span> of{' '}
                  <span className="font-semibold text-stone-800">{visibleRoles.length}</span>
                  {visibleRoles.length !== roles.length ? ` (filtered from ${roles.length})` : ''}
                </p>
                <label className="flex items-center gap-2">
                  <span>Rows</span>
                  <select
                    value={rolePageSize}
                    onChange={(e) => setRolePageSize(Number(e.target.value))}
                    className="rounded-md border border-stone-200 bg-white px-2 py-1 text-sm text-stone-700 outline-none focus:border-stone-500 focus:ring-2 focus:ring-emerald-600/20"
                  >
                    {[10, 25, 50].map((size) => (
                      <option key={size} value={size}>
                        {size}
                      </option>
                    ))}
                  </select>
                </label>
              </div>
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={() => setRolePage(Math.max(1, currentRolePage - 1))}
                  disabled={currentRolePage === 1}
                  className="flex h-9 w-9 items-center justify-center rounded-md text-stone-500 transition hover:bg-white hover:shadow-sm disabled:cursor-not-allowed disabled:opacity-40"
                  title="Previous page"
                >
                  <svg className="h-4 w-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15 19l-7-7 7-7" />
                  </svg>
                </button>
                {rolePageNumbers.map((p, i) =>
                  p === '…' ? (
                    <span key={`gap-${i}`} className="px-1 text-sm text-stone-400">…</span>
                  ) : (
                    <button
                      key={p}
                      type="button"
                      onClick={() => setRolePage(p)}
                      className={`h-9 min-w-[2.25rem] rounded-md px-2 text-sm font-semibold transition ${
                        p === currentRolePage ? 'bg-stone-900 text-white' : 'text-stone-600 hover:bg-white hover:shadow-sm'
                      }`}
                    >
                      {p}
                    </button>
                  )
                )}
                <button
                  type="button"
                  onClick={() => setRolePage(Math.min(totalRolePages, currentRolePage + 1))}
                  disabled={currentRolePage === totalRolePages}
                  className="flex h-9 w-9 items-center justify-center rounded-md text-stone-500 transition hover:bg-white hover:shadow-sm disabled:cursor-not-allowed disabled:opacity-40"
                  title="Next page"
                >
                  <svg className="h-4 w-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 5l7 7-7 7" />
                  </svg>
                </button>
              </div>
            </div>
          )}
        </section>
      </main>

      {/* Add / edit role drawer */}
      {showForm && (
        <div className="fixed inset-0 z-50 flex justify-end">
          <div
            className="absolute inset-0 bg-stone-950/50"
            onClick={() => {
              if (loading) return;
              setShowForm(false);
              resetForm();
            }}
          />
          <div className="relative flex h-full w-full max-w-2xl flex-col bg-white shadow-xl">
            <div className="relative overflow-hidden bg-stone-900 px-6 py-6 text-white">
              <div className="relative flex items-start justify-between gap-3">
                <div className="flex items-center gap-3">
                  <span className={`flex h-12 w-12 items-center justify-center rounded-lg ${accentFor(roleName || 'new').badge} text-base font-bold text-white shadow-lg`}>
                    {roleName.trim() ? initialsFor(roleName) : '+'}
                  </span>
                  <div>
                    <h3 className="text-lg font-bold">{editingRole ? 'Edit role' : 'New role'}</h3>
                    <p className="text-sm text-stone-400">{editingRole ? 'Update role details and access' : 'Create a role and choose its access'}</p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setShowForm(false);
                    resetForm();
                  }}
                  className="flex h-9 w-9 items-center justify-center rounded-xl bg-white/10 text-white/80 ring-1 ring-white/15 transition hover:bg-white/20"
                  title="Close"
                >
                  ✕
                </button>
              </div>
            </div>

            <form onSubmit={handleSubmit} className="flex flex-1 flex-col overflow-hidden">
              <div className="flex-1 space-y-5 overflow-y-auto px-6 py-6">
                {formError ? (
                  <div className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700">{formError}</div>
                ) : null}

                <div>
                  <label className="mb-1.5 block text-sm font-semibold text-stone-700">
                    Role name <span className="text-rose-500">*</span>
                  </label>
                  <input
                    type="text"
                    value={roleName}
                    onChange={(e) => setRoleName(e.target.value)}
                    placeholder="e.g. HR Manager"
                    className={inputClass}
                    autoFocus
                    required
                  />
                </div>

                <div>
                  <label className="mb-1.5 block text-sm font-semibold text-stone-700">Description</label>
                  <textarea
                    value={roleDescription}
                    onChange={(e) => setRoleDescription(e.target.value)}
                    rows={3}
                    placeholder="What is this role responsible for?"
                    className={`${inputClass} resize-none`}
                  />
                </div>

                <label className="flex cursor-pointer items-center justify-between rounded-xl border border-stone-200 bg-stone-50/60 px-4 py-3">
                  <div>
                    <p className="text-sm font-semibold text-stone-700">Active</p>
                    <p className="text-xs text-stone-500">Inactive roles can&apos;t be assigned to users.</p>
                  </div>
                  <span className="relative inline-flex">
                    <input type="checkbox" checked={isActive} onChange={(e) => setIsActive(e.target.checked)} className="peer sr-only" />
                    <span className="h-6 w-11 rounded-full bg-stone-300 transition peer-checked:bg-emerald-500" />
                    <span className="absolute left-0.5 top-0.5 h-5 w-5 rounded-full bg-white shadow transition peer-checked:translate-x-5" />
                  </span>
                </label>
              </div>

              <div className="flex justify-end gap-2 border-t border-stone-100 bg-stone-50 px-6 py-4">
                <button
                  type="button"
                  onClick={() => {
                    setShowForm(false);
                    resetForm();
                  }}
                  className="rounded-xl border border-stone-200 bg-white px-5 py-2.5 text-sm font-semibold text-stone-600 transition hover:bg-stone-100"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={loading}
                  className="inline-flex items-center gap-2 rounded-xl bg-stone-900 px-5 py-2.5 text-sm font-semibold text-white transition hover:bg-stone-700 disabled:cursor-not-allowed disabled:opacity-60"
                >
                  {loading && <span className="h-4 w-4 animate-spin rounded-full border-2 border-white border-t-transparent" />}
                  {loading ? 'Saving…' : editingRole ? 'Update role' : 'Create role'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Manage permissions modal */}
      {showPermissionsModal && activeRole && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
          <div className="absolute inset-0 bg-stone-950/60" onClick={() => !savingPermissions && setShowPermissionsModal(false)} />
          <div className="relative flex max-h-[90vh] w-full max-w-4xl flex-col overflow-hidden rounded-lg bg-white shadow-xl">
            <div className="relative overflow-hidden bg-stone-900 px-6 py-5 text-white">
              <div className="relative flex items-start justify-between gap-3">
                <div className="flex items-center gap-3">
                  <span className={`flex h-11 w-11 items-center justify-center rounded-lg ${accentFor(activeRole.name || '').badge} text-sm font-bold text-white shadow-lg`}>
                    {initialsFor(activeRole.name)}
                  </span>
                  <div>
                    <h3 className="text-lg font-bold">Manage permissions</h3>
                    <p className="text-sm text-stone-400">
                      {activeRole.name} · {selectedCount} selected
                    </p>
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={toggleAllPermissions}
                    className="rounded-lg bg-white/10 px-3 py-1.5 text-xs font-semibold text-white ring-1 ring-inset ring-white/20 hover:bg-white/20"
                  >
                    {allPermissionsSelected ? 'Clear all' : 'Select all'}
                  </button>
                  <button
                    type="button"
                    onClick={() => setShowPermissionsModal(false)}
                    className="flex h-9 w-9 items-center justify-center rounded-xl bg-white/10 text-white/80 ring-1 ring-white/15 transition hover:bg-white/20"
                    title="Close"
                  >
                    ✕
                  </button>
                </div>
              </div>
            </div>

            <div className="flex-1 overflow-y-auto p-5">
              {formError ? (
                <div className="mb-4 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700">{formError}</div>
              ) : null}
              {renderPermissionPicker('max-h-none')}
            </div>

            <div className="flex justify-end gap-2 border-t border-stone-100 bg-stone-50 px-6 py-4">
              <button
                type="button"
                onClick={() => setShowPermissionsModal(false)}
                disabled={savingPermissions}
                className="rounded-xl border border-stone-200 bg-white px-5 py-2.5 text-sm font-semibold text-stone-600 hover:bg-stone-100 disabled:opacity-60"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={savePermissions}
                disabled={savingPermissions}
                className="inline-flex items-center gap-2 rounded-xl bg-stone-900 px-5 py-2.5 text-sm font-semibold text-white hover:bg-stone-700 disabled:opacity-60"
              >
                {savingPermissions && <span className="h-4 w-4 animate-spin rounded-full border-2 border-white border-t-transparent" />}
                {savingPermissions ? 'Saving…' : 'Save permissions'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Default roles modal */}
      {showDefaultRolesModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
          <div className="absolute inset-0 bg-stone-950/50" onClick={() => !savingDefaultRoles && setShowDefaultRolesModal(false)} />
          <div className="relative flex max-h-[90vh] w-full max-w-4xl flex-col overflow-hidden rounded-lg bg-white shadow-xl">
            <div className="flex items-start justify-between gap-3 bg-stone-900 px-6 py-5 text-white">
              <div>
                <h3 className="text-lg font-bold">Default roles</h3>
                <p className="mt-0.5 text-sm text-stone-400">
                  {DEFAULT_ROLES.length} designations for a production &amp; distribution company, across {DEFAULT_ROLE_LEVELS.length} levels.
                  Roles that already exist are skipped.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowDefaultRolesModal(false)}
                disabled={savingDefaultRoles}
                className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-white/10 text-white/80 ring-1 ring-white/15 transition hover:bg-white/20 disabled:opacity-50"
                title="Close"
              >
                ✕
              </button>
            </div>

            <div className="flex-1 space-y-4 overflow-y-auto p-5">
              {DEFAULT_ROLE_LEVELS.map((level) => {
                const existingNames = new Set(roles.map((role) => String(role.name || '').trim().toLowerCase()));
                return (
                  <div key={level.level} className="overflow-hidden rounded-lg border border-stone-200">
                    <div className="flex items-center gap-3 border-b border-stone-100 bg-stone-50/70 px-4 py-3">
                      <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-stone-900 text-xs font-bold text-white">
                        L{level.level}
                      </span>
                      <div className="min-w-0 flex-1">
                        <p className="text-sm font-bold text-stone-900">{level.title}</p>
                        <p className="text-xs text-stone-500">{level.summary}</p>
                      </div>
                      <span className="rounded-full bg-white px-2 py-0.5 text-[11px] font-semibold text-stone-600 ring-1 ring-inset ring-stone-200">
                        {level.roles.length} roles
                      </span>
                    </div>
                    <div className="grid grid-cols-1 gap-2 p-3 md:grid-cols-2">
                      {level.roles.map((role) => {
                        const exists = existingNames.has(role.name.toLowerCase());
                        return (
                          <div key={role.name} className="rounded-md border border-stone-200 p-3">
                            <div className="flex items-center justify-between gap-2">
                              <p className="text-sm font-semibold text-stone-900">{role.name}</p>
                              {exists && (
                                <span className="shrink-0 rounded-full bg-emerald-50 px-2 py-0.5 text-[10px] font-semibold text-emerald-700 ring-1 ring-inset ring-emerald-200">
                                  Already added
                                </span>
                              )}
                            </div>
                            <p className="mt-0.5 text-xs text-stone-500">{role.description}</p>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                );
              })}
            </div>

            <div className="flex justify-end gap-2 border-t border-stone-100 bg-stone-50 px-6 py-4">
              <button
                type="button"
                onClick={() => setShowDefaultRolesModal(false)}
                disabled={savingDefaultRoles}
                className="rounded-md border border-stone-200 bg-white px-4 py-2 text-sm font-medium text-stone-700 hover:bg-stone-100 disabled:opacity-60"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={saveDefaultRoles}
                disabled={savingDefaultRoles}
                className="inline-flex items-center gap-2 rounded-md bg-stone-900 px-4 py-2 text-sm font-medium text-white hover:bg-stone-700 disabled:opacity-60"
              >
                {savingDefaultRoles && <span className="h-4 w-4 animate-spin rounded-full border-2 border-white border-t-transparent" />}
                {savingDefaultRoles ? 'Saving…' : 'Save Default Roles'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Assign role modal */}
      {showAssignModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
          <div className="absolute inset-0 bg-stone-950/60" onClick={() => setShowAssignModal(false)} />
          <div className="relative w-full max-w-md overflow-hidden rounded-lg bg-white shadow-xl">
            <div className="flex items-start justify-between gap-3 border-b border-stone-100 px-6 py-5">
              <div>
                <h3 className="text-lg font-bold text-stone-900">Assign role</h3>
                <p className="text-sm text-stone-500">Assign a role to a user</p>
              </div>
              <button onClick={() => setShowAssignModal(false)} className="flex h-8 w-8 items-center justify-center rounded-lg text-stone-400 hover:bg-stone-100 hover:text-stone-700" title="Close">
                ✕
              </button>
            </div>
            <div className="space-y-4 px-6 py-5">
              <div>
                <label className="mb-1.5 block text-sm font-semibold text-stone-700">User</label>
                <select value={selectedUser} onChange={(e) => setSelectedUser(e.target.value)} className={inputClass}>
                  <option value="">Choose a user</option>
                  {users.map((user) => (
                    <option key={user.id} value={user.id}>
                      {user.first_name} {user.last_name} ({user.email})
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="mb-1.5 block text-sm font-semibold text-stone-700">Role</label>
                <select value={selectedRole} onChange={(e) => setSelectedRole(e.target.value)} className={inputClass}>
                  <option value="">Choose a role</option>
                  {roles.filter((role) => role.is_active).map((role) => (
                    <option key={role.id} value={role.id}>
                      {role.name}
                    </option>
                  ))}
                </select>
              </div>
            </div>
            <div className="flex justify-end gap-2 border-t border-stone-100 bg-stone-50 px-6 py-4">
              <button
                type="button"
                onClick={() => setShowAssignModal(false)}
                className="rounded-xl border border-stone-200 bg-white px-4 py-2 text-sm font-semibold text-stone-600 hover:bg-stone-100"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={assignRole}
                disabled={!selectedUser || !selectedRole}
                className="rounded-xl bg-stone-900 px-4 py-2 text-sm font-semibold text-white hover:bg-stone-700 disabled:cursor-not-allowed disabled:opacity-50"
              >
                Assign role
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Confirm modal */}
      {confirmOpen && (
        <div className="fixed inset-0 z-[60] flex items-center justify-center p-4">
          <div className="absolute inset-0 bg-stone-950/60" onClick={closeConfirm} />
          <div className="relative w-full max-w-md rounded-lg bg-white p-6 text-center shadow-xl">
            <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-lg bg-rose-50 text-rose-500 ring-8 ring-rose-50/50">
              <svg className="h-7 w-7" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16" />
              </svg>
            </div>
            <h3 className="mt-4 text-lg font-bold text-stone-900">{confirmTitle || 'Confirm'}</h3>
            <p className="mt-2 text-sm text-stone-500">{confirmMessage || 'Are you sure?'}</p>
            <div className="mt-6 grid grid-cols-2 gap-2">
              <button
                onClick={closeConfirm}
                disabled={confirmLoading}
                className="rounded-xl border border-stone-200 px-4 py-2.5 text-sm font-semibold text-stone-600 hover:bg-stone-50 disabled:opacity-60"
              >
                Cancel
              </button>
              <button
                onClick={async () => {
                  if (confirmAction) await confirmAction();
                }}
                disabled={confirmLoading}
                className="inline-flex items-center justify-center gap-2 rounded-xl bg-stone-900 px-4 py-2.5 text-sm font-semibold text-white hover:bg-stone-700 disabled:opacity-60"
              >
                {confirmLoading && <span className="h-4 w-4 animate-spin rounded-full border-2 border-white border-t-transparent" />}
                {confirmLoading ? 'Deleting…' : 'Delete'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Message modal */}
      {showMessageModal && (
        <div className="fixed inset-0 z-[70] flex items-center justify-center p-4">
          <div className="absolute inset-0 bg-stone-950/60" onClick={() => setShowMessageModal(false)} />
          <div className="relative w-full max-w-md rounded-lg bg-white p-6 text-center shadow-xl">
            <div
              className={`mx-auto flex h-14 w-14 items-center justify-center rounded-lg ring-8 ${
                messageModalType === 'error' ? 'bg-rose-50 text-rose-500 ring-rose-50/50' : 'bg-emerald-50 text-emerald-500 ring-emerald-50/50'
              }`}
            >
              <svg className="h-7 w-7" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  strokeWidth={2}
                  d={messageModalType === 'error' ? 'M12 9v2m0 4h.01M10.29 3.86L1.82 18a2 2 0 001.71 3h16.94a2 2 0 001.71-3L13.71 3.86a2 2 0 00-3.42 0z' : 'M5 13l4 4L19 7'}
                />
              </svg>
            </div>
            <h4 className="mt-4 text-lg font-bold text-stone-900">{messageModalTitle}</h4>
            <p className="mt-2 text-sm text-stone-500">{messageModalBody}</p>
            <button
              type="button"
              onClick={() => setShowMessageModal(false)}
              className={`mt-6 w-full rounded-xl px-4 py-2.5 text-sm font-semibold text-white shadow-lg ${
                messageModalType === 'error'
                  ? 'bg-stone-900 shadow-slate-900/20 hover:bg-stone-800'
                  : 'bg-stone-900 shadow-emerald-500/25 hover:bg-stone-700'
              }`}
            >
              OK
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
