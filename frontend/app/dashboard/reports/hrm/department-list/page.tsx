'use client';

import PageSkeleton from '@/app/components/PageSkeleton';
import { useEffect, useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import axios from '@/lib/http';
import { jsPDF } from 'jspdf';
import autoTable from 'jspdf-autotable';

type DepartmentRow = {
  id: number;
  name?: string;
  description?: string;
  is_active?: boolean;
  created_at?: string;
};

type EmployeeRow = {
  id: number;
  department_id?: number;
};

type DepartmentReportRow = DepartmentRow & {
  employee_count: number;
};

type PaginatedResponse<T> = {
  data?: T[];
  next_page_url?: string | null;
};

export default function DepartmentListReportPage() {
  const [token, setToken] = useState('');
  const [accessReady, setAccessReady] = useState(false);
  const [loading, setLoading] = useState(false);
  const [rows, setRows] = useState<DepartmentReportRow[]>([]);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | 'active' | 'inactive'>('all');
  const [errorMessage, setErrorMessage] = useState('');

  const router = useRouter();
  const API_URL = process.env.NEXT_PUBLIC_API_URL || 'http://127.0.0.1:8000';

  useEffect(() => {
    const storedToken = localStorage.getItem('token');
    if (!storedToken) {
      router.push('/');
      return;
    }

    setToken(storedToken);
  }, [router]);

  useEffect(() => {
    if (!token) return;

    const verifyAccess = async () => {
      try {
        const userRes = await axios.get('/api/user', {
          headers: { Authorization: `Bearer ${token}` },
        });

        const userData = userRes.data || {};
        const employeeId = Number(userData?.employee_id || userData?.employee?.id || 0);

        const roleNames = [
          String(userData?.role || ''),
          ...(Array.isArray(userData?.roles)
            ? userData.roles.map((role: any) => String(role?.name || role || ''))
            : []),
        ]
          .map((role) => role.trim().toLowerCase())
          .filter(Boolean);

        const permissionNames = Array.isArray(userData?.roles)
          ? userData.roles.flatMap((role: any) =>
              Array.isArray(role?.permissions)
                ? role.permissions.map((permission: any) => String(permission?.name || '').trim().toLowerCase())
                : []
            )
          : [];

        const roleBlob = roleNames.join(' ');
        const isAdminUser =
          !employeeId ||
          roleBlob.includes('super admin') ||
          roleBlob.includes('superadmin') ||
          roleBlob.includes('administrator') ||
          roleBlob.includes('admin');

        const hasReportPermission = permissionNames.some((permission: string) => permission.includes('report'));

        if (!isAdminUser && !hasReportPermission) {
          router.push('/dashboard');
          return;
        }

        await fetchDepartmentRows(token);
      } catch (error) {
        console.error('Error checking department report access:', error);
        router.push('/dashboard');
      } finally {
        setAccessReady(true);
      }
    };

    verifyAccess();
  }, [token, router]);

  const fetchAllPaginated = async <T,>(url: string, tokenToUse: string): Promise<T[]> => {
    const allRows: T[] = [];
    let nextUrl: string | null = url;
    let pageCount = 0;

    while (nextUrl && pageCount < 50) {
      const response: { data: PaginatedResponse<T> } = await axios.get(nextUrl, {
        headers: { Authorization: `Bearer ${tokenToUse}`, Accept: 'application/json' },
      });

      const pageRows = Array.isArray(response.data?.data) ? response.data.data : [];
      allRows.push(...pageRows);

      nextUrl = response.data?.next_page_url || null;
      pageCount += 1;
    }

    return allRows;
  };

  const fetchDepartmentRows = async (authToken?: string) => {
    const tokenToUse = authToken || token;
    if (!tokenToUse) return;

    try {
      setLoading(true);
      setErrorMessage('');

      const [departments, employees] = await Promise.all([
        fetchAllPaginated<DepartmentRow>(`${API_URL}/api/hr/departments`, tokenToUse),
        axios.get(`${API_URL}/api/hr/employees`, {
          headers: { Authorization: `Bearer ${tokenToUse}`, Accept: 'application/json' },
        }).then((res) => (Array.isArray(res.data) ? res.data : Array.isArray(res.data?.data) ? res.data.data : []) as EmployeeRow[]),
      ]);

      const countByDepartmentId = employees.reduce<Record<number, number>>((acc, employee) => {
        const key = Number(employee.department_id || 0);
        if (!key) return acc;
        acc[key] = (acc[key] || 0) + 1;
        return acc;
      }, {});

      const mapped = departments.map((department) => ({
        ...department,
        employee_count: countByDepartmentId[department.id] || 0,
      }));

      setRows(mapped);
    } catch (error) {
      console.error('Error fetching department report records:', error);
      setRows([]);
      setErrorMessage('Failed to load department list report data.');
    } finally {
      setLoading(false);
    }
  };

  const filteredRows = useMemo(() => {
    const term = search.trim().toLowerCase();

    return rows.filter((row) => {
      const rowStatus = row.is_active ? 'active' : 'inactive';
      if (statusFilter !== 'all' && rowStatus !== statusFilter) return false;

      if (!term) return true;

      const name = String(row.name || '').toLowerCase();
      const description = String(row.description || '').toLowerCase();

      return name.includes(term) || description.includes(term);
    });
  }, [rows, search, statusFilter]);

  const summary = useMemo(() => {
    const total = filteredRows.length;
    const active = filteredRows.filter((row) => row.is_active).length;
    const inactive = total - active;
    const totalEmployees = filteredRows.reduce((sum, row) => sum + row.employee_count, 0);

    return { total, active, inactive, totalEmployees };
  }, [filteredRows]);

  const toDateLabel = (value?: string) => {
    if (!value) return '-';
    const parsed = new Date(value);
    if (Number.isNaN(parsed.getTime())) return value;
    return parsed.toLocaleDateString();
  };

  const rowToExport = (row: DepartmentReportRow) => {
    return [
      row.name || '-',
      row.description || '-',
      row.is_active ? 'ACTIVE' : 'INACTIVE',
      String(row.employee_count),
      toDateLabel(row.created_at),
    ];
  };

  const exportCsv = () => {
    const headers = ['Department Name', 'Description', 'Status', 'Employee Count', 'Created Date'];

    const csvContent = [headers, ...filteredRows.map(rowToExport)]
      .map((line) => line.map((cell) => `"${String(cell).replace(/"/g, '""')}"`).join(','))
      .join('\n');

    const blob = new Blob(['\uFEFF' + csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `department-list-report-${new Date().toISOString().split('T')[0]}.csv`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  const buildPdf = () => {
    const doc = new jsPDF({ orientation: 'landscape', unit: 'pt', format: 'a4' });

    doc.setFontSize(16);
    doc.text('Department List Report', 40, 40);

    doc.setFontSize(10);
    doc.text(`Generated: ${new Date().toLocaleString()}`, 40, 58);
    doc.text(`Status Filter: ${statusFilter === 'all' ? 'ALL' : statusFilter.toUpperCase()}`, 40, 72);

    autoTable(doc, {
      startY: 88,
      head: [['Department Name', 'Description', 'Status', 'Employee Count', 'Created Date']],
      body: filteredRows.map(rowToExport),
      theme: 'grid',
      styles: { fontSize: 8, cellPadding: 4 },
      headStyles: { fillColor: [14, 116, 144] },
      margin: { left: 20, right: 20 },
      didDrawPage: () => {
        doc.setFontSize(9);
        doc.text(
          `Summary - Total: ${summary.total}, Active: ${summary.active}, Inactive: ${summary.inactive}, Total Employees: ${summary.totalEmployees}`,
          20,
          doc.internal.pageSize.getHeight() - 20
        );
      },
    });

    return doc;
  };

  const viewPdf = () => {
    const doc = buildPdf();
    const url = doc.output('bloburl');
    window.open(url, '_blank');
  };

  const downloadPdf = () => {
    const doc = buildPdf();
    doc.save(`department-list-report-${new Date().toISOString().split('T')[0]}.pdf`);
  };

  if (!token || !accessReady) {
    return (
      <div className="flex min-h-[50vh] items-center justify-center">
        <PageSkeleton />
      </div>
    );
  }

  return (
    <div className="text-stone-900">

      <main className="w-full">
        <div className="mb-6 border-b border-stone-200 pb-5">
          <h2 className="text-xl font-semibold tracking-tight text-stone-900">
            Department List <span>Report</span>
          </h2>
          <p className="mt-0.5 text-sm text-stone-500">Department registry with status and team-size insight, exportable to PDF and CSV.</p>
        </div>

        {errorMessage && (
          <div className="mb-4 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
            {errorMessage}
          </div>
        )}

        <section className="rounded-lg border border-stone-200 bg-white p-4 md:p-5 mb-6">
          <div className="grid grid-cols-1 md:grid-cols-4 gap-3">
            <div className="md:col-span-2">
              <label className="block text-xs font-medium text-stone-700 mb-1">Search</label>
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Department name or description"
                className="w-full rounded-md border border-stone-300 text-sm text-stone-900 px-2 py-2"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-stone-700 mb-1">Status</label>
              <select
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value as 'all' | 'active' | 'inactive')}
                className="w-full rounded-md border border-stone-300 text-sm text-stone-900 px-2 py-2"
              >
                <option value="all">All</option>
                <option value="active">Active</option>
                <option value="inactive">Inactive</option>
              </select>
            </div>
            <div className="flex items-end">
              <button
                type="button"
                onClick={() => fetchDepartmentRows()}
                disabled={loading}
                className="w-full px-4 py-2 bg-stone-900 border border-transparent rounded-md text-sm font-semibold text-white disabled:opacity-60"
              >
                {loading ? 'Loading...' : 'Refresh Data'}
              </button>
            </div>
          </div>

          <div className="mt-4 flex flex-wrap gap-2">
            <button onClick={viewPdf} className="px-4 py-2 rounded-md text-sm font-medium border border-stone-300 bg-white text-stone-700 hover:bg-stone-50">
              View PDF
            </button>
            <button onClick={downloadPdf} className="px-4 py-2 rounded-md text-sm font-medium border border-stone-300 bg-white text-stone-700 hover:bg-stone-50">
              Download PDF
            </button>
            <button onClick={exportCsv} className="px-4 py-2 rounded-md text-sm font-medium border border-stone-300 bg-white text-stone-700 hover:bg-stone-50">
              Download CSV (Excel)
            </button>
          </div>
        </section>

        <section className="rounded-lg border border-stone-200 bg-white overflow-hidden">
          <div className="px-4 py-3 border-b border-stone-100 bg-stone-50 flex flex-wrap gap-3 text-sm text-stone-900">
            <span>Total: <strong>{summary.total}</strong></span>
            <span>Active: <strong>{summary.active}</strong></span>
            <span>Inactive: <strong>{summary.inactive}</strong></span>
            <span>Total Employees: <strong>{summary.totalEmployees}</strong></span>
          </div>

          <div className="overflow-x-auto">
            <table className="min-w-full divide-y divide-stone-200">
              <thead className="bg-stone-50">
                <tr>
                  <th className="px-4 py-3 text-left text-xs font-medium text-stone-600">Department Name</th>
                  <th className="px-4 py-3 text-left text-xs font-medium text-stone-600">Description</th>
                  <th className="px-4 py-3 text-right text-xs font-medium text-stone-600">Employee Count</th>
                  <th className="px-4 py-3 text-left text-xs font-medium text-stone-600">Status</th>
                  <th className="px-4 py-3 text-left text-xs font-medium text-stone-600">Created Date</th>
                </tr>
              </thead>
              <tbody className="bg-white divide-y divide-stone-100">
                {filteredRows.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="px-4 py-10 text-center text-sm text-stone-500">No department records found.</td>
                  </tr>
                ) : (
                  filteredRows.map((row, idx) => (
                    <tr key={row.id} className={idx % 2 === 0 ? 'bg-white' : 'bg-stone-50/40'}>
                      <td className="px-4 py-3 text-sm text-stone-900 font-medium">{row.name || '-'}</td>
                      <td className="px-4 py-3 text-sm text-stone-700">{row.description || '-'}</td>
                      <td className="px-4 py-3 text-sm text-stone-700 text-right">{row.employee_count}</td>
                      <td className="px-4 py-3 text-sm">
                        <span className={`inline-flex px-2 py-1 rounded-full text-xs font-semibold ${
                          row.is_active ? 'bg-green-100 text-green-700' : 'bg-red-100 text-red-700'
                        }`}>
                          {row.is_active ? 'ACTIVE' : 'INACTIVE'}
                        </span>
                      </td>
                      <td className="px-4 py-3 text-sm text-stone-700">{toDateLabel(row.created_at)}</td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </section>
      </main>
    </div>
  );
}
