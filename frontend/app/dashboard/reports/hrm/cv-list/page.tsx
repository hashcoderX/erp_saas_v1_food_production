'use client';

import PageSkeleton from '@/app/components/PageSkeleton';
import { useEffect, useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import axios from '@/lib/http';
import { jsPDF } from 'jspdf';
import autoTable from 'jspdf-autotable';

type CandidateStatus = 'applied' | 'shortlisted' | 'interviewed' | 'selected' | 'rejected' | 'hired';

type CandidateRow = {
  id: number;
  candidate_code?: string;
  first_name?: string;
  last_name?: string;
  email?: string;
  phone?: string;
  position_applied?: string;
  status?: CandidateStatus;
  expected_salary?: number;
  cv_path?: string;
  created_at?: string;
};

type PaginatedResponse<T> = {
  data?: T[];
  next_page_url?: string | null;
};

export default function CvListReportPage() {
  const [token, setToken] = useState('');
  const [accessReady, setAccessReady] = useState(false);
  const [loading, setLoading] = useState(false);
  const [rows, setRows] = useState<CandidateRow[]>([]);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | CandidateStatus>('all');
  const [cvFilter, setCvFilter] = useState<'all' | 'with_cv' | 'without_cv'>('all');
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

        await fetchCandidates(token);
      } catch (error) {
        console.error('Error checking CV list report access:', error);
        router.push('/dashboard');
      } finally {
        setAccessReady(true);
      }
    };

    verifyAccess();
  }, [token, router]);

  const fetchCandidates = async (authToken?: string) => {
    const tokenToUse = authToken || token;
    if (!tokenToUse) return;

    try {
      setLoading(true);
      setErrorMessage('');

      const allRows: CandidateRow[] = [];
      let nextUrl: string | null = `${API_URL}/api/hr/candidates`;
      let pageCount = 0;

      while (nextUrl && pageCount < 50) {
        const response: { data: PaginatedResponse<CandidateRow> } = await axios.get(nextUrl, {
          headers: { Authorization: `Bearer ${tokenToUse}`, Accept: 'application/json' },
        });

        const pageRows = Array.isArray(response.data?.data) ? response.data.data : [];
        allRows.push(...pageRows);

        nextUrl = response.data?.next_page_url || null;
        pageCount += 1;
      }

      setRows(allRows);
    } catch (error) {
      console.error('Error fetching CV report records:', error);
      setRows([]);
      setErrorMessage('Failed to load CV list report data.');
    } finally {
      setLoading(false);
    }
  };

  const filteredRows = useMemo(() => {
    const term = search.trim().toLowerCase();

    return rows.filter((row) => {
      const hasCv = Boolean(row.cv_path);

      if (statusFilter !== 'all' && row.status !== statusFilter) return false;
      if (cvFilter === 'with_cv' && !hasCv) return false;
      if (cvFilter === 'without_cv' && hasCv) return false;

      if (!term) return true;

      const fullName = `${row.first_name || ''} ${row.last_name || ''}`.trim().toLowerCase();
      const code = String(row.candidate_code || '').toLowerCase();
      const email = String(row.email || '').toLowerCase();
      const phone = String(row.phone || '').toLowerCase();
      const position = String(row.position_applied || '').toLowerCase();

      return (
        fullName.includes(term) ||
        code.includes(term) ||
        email.includes(term) ||
        phone.includes(term) ||
        position.includes(term)
      );
    });
  }, [rows, search, statusFilter, cvFilter]);

  const summary = useMemo(() => {
    const total = filteredRows.length;
    const withCv = filteredRows.filter((row) => Boolean(row.cv_path)).length;
    const withoutCv = total - withCv;

    return { total, withCv, withoutCv };
  }, [filteredRows]);

  const toDateLabel = (value?: string) => {
    if (!value) return '-';
    const parsed = new Date(value);
    if (Number.isNaN(parsed.getTime())) return value;
    return parsed.toLocaleDateString();
  };

  const toStatusLabel = (value?: string) => {
    return value ? value.replace('_', ' ').toUpperCase() : '-';
  };

  const getCvUrl = (path?: string) => {
    if (!path) return '';
    return `${API_URL}/storage/${path}`;
  };

  const rowToExport = (row: CandidateRow) => {
    const fullName = `${row.first_name || ''} ${row.last_name || ''}`.trim() || 'Unknown';

    return [
      row.candidate_code || '-',
      fullName,
      row.email || '-',
      row.phone || '-',
      row.position_applied || '-',
      toStatusLabel(row.status),
      row.expected_salary != null ? String(row.expected_salary) : '-',
      row.cv_path ? 'Yes' : 'No',
      row.cv_path ? getCvUrl(row.cv_path) : '-',
      toDateLabel(row.created_at),
    ];
  };

  const exportCsv = () => {
    const headers = [
      'Candidate Code',
      'Candidate Name',
      'Email',
      'Phone',
      'Position Applied',
      'Status',
      'Expected Salary',
      'CV Available',
      'CV URL',
      'Registered Date',
    ];

    const csvContent = [headers, ...filteredRows.map(rowToExport)]
      .map((line) => line.map((cell) => `"${String(cell).replace(/"/g, '""')}"`).join(','))
      .join('\n');

    const blob = new Blob(['\uFEFF' + csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `cv-list-report-${new Date().toISOString().split('T')[0]}.csv`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  const buildPdf = () => {
    const doc = new jsPDF({ orientation: 'landscape', unit: 'pt', format: 'a4' });

    doc.setFontSize(16);
    doc.text('CV List Report', 40, 40);

    doc.setFontSize(10);
    doc.text(`Generated: ${new Date().toLocaleString()}`, 40, 58);
    doc.text(`Status Filter: ${statusFilter === 'all' ? 'ALL' : toStatusLabel(statusFilter)}`, 40, 72);
    doc.text(`CV Filter: ${cvFilter === 'all' ? 'ALL' : cvFilter === 'with_cv' ? 'WITH CV' : 'WITHOUT CV'}`, 40, 86);

    autoTable(doc, {
      startY: 100,
      head: [[
        'Candidate Code',
        'Candidate Name',
        'Email',
        'Phone',
        'Position',
        'Status',
        'Expected Salary',
        'CV',
        'Registered Date',
      ]],
      body: filteredRows.map((row) => {
        const data = rowToExport(row);
        return [data[0], data[1], data[2], data[3], data[4], data[5], data[6], data[7], data[9]];
      }),
      theme: 'grid',
      styles: { fontSize: 8, cellPadding: 4 },
      headStyles: { fillColor: [22, 163, 74] },
      margin: { left: 20, right: 20 },
      didDrawPage: () => {
        doc.setFontSize(9);
        doc.text(
          `Summary - Total: ${summary.total}, With CV: ${summary.withCv}, Without CV: ${summary.withoutCv}`,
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
    doc.save(`cv-list-report-${new Date().toISOString().split('T')[0]}.pdf`);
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
            CV List <span>Report</span>
          </h2>
          <p className="mt-0.5 text-sm text-stone-500">Candidate CV register with PDF/CSV export and CV availability tracking.</p>
        </div>

        {errorMessage && (
          <div className="mb-4 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
            {errorMessage}
          </div>
        )}

        <section className="rounded-lg border border-stone-200 bg-white p-4 md:p-5 mb-6">
          <div className="grid grid-cols-1 md:grid-cols-5 gap-3">
            <div className="md:col-span-2">
              <label className="block text-xs font-medium text-stone-700 mb-1">Search</label>
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Name, code, email, position"
                className="w-full rounded-md border border-stone-300 text-sm text-stone-900 px-2 py-2"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-stone-700 mb-1">Status</label>
              <select
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value as 'all' | CandidateStatus)}
                className="w-full rounded-md border border-stone-300 text-sm text-stone-900 px-2 py-2"
              >
                <option value="all">All</option>
                <option value="applied">Applied</option>
                <option value="shortlisted">Shortlisted</option>
                <option value="interviewed">Interviewed</option>
                <option value="selected">Selected</option>
                <option value="rejected">Rejected</option>
                <option value="hired">Hired</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-stone-700 mb-1">CV Availability</label>
              <select
                value={cvFilter}
                onChange={(e) => setCvFilter(e.target.value as 'all' | 'with_cv' | 'without_cv')}
                className="w-full rounded-md border border-stone-300 text-sm text-stone-900 px-2 py-2"
              >
                <option value="all">All</option>
                <option value="with_cv">With CV</option>
                <option value="without_cv">Without CV</option>
              </select>
            </div>
            <div className="flex items-end">
              <button
                type="button"
                onClick={() => fetchCandidates()}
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
            <span>With CV: <strong>{summary.withCv}</strong></span>
            <span>Without CV: <strong>{summary.withoutCv}</strong></span>
          </div>

          <div className="overflow-x-auto">
            <table className="min-w-full divide-y divide-stone-200">
              <thead className="bg-stone-50">
                <tr>
                  <th className="px-4 py-3 text-left text-xs font-medium text-stone-600">Candidate Code</th>
                  <th className="px-4 py-3 text-left text-xs font-medium text-stone-600">Candidate Name</th>
                  <th className="px-4 py-3 text-left text-xs font-medium text-stone-600">Email</th>
                  <th className="px-4 py-3 text-left text-xs font-medium text-stone-600">Phone</th>
                  <th className="px-4 py-3 text-left text-xs font-medium text-stone-600">Position</th>
                  <th className="px-4 py-3 text-left text-xs font-medium text-stone-600">Status</th>
                  <th className="px-4 py-3 text-left text-xs font-medium text-stone-600">CV</th>
                  <th className="px-4 py-3 text-left text-xs font-medium text-stone-600">Registered</th>
                </tr>
              </thead>
              <tbody className="bg-white divide-y divide-stone-100">
                {filteredRows.length === 0 ? (
                  <tr>
                    <td colSpan={8} className="px-4 py-10 text-center text-sm text-stone-500">No CV list records found.</td>
                  </tr>
                ) : (
                  filteredRows.map((row, idx) => {
                    const fullName = `${row.first_name || ''} ${row.last_name || ''}`.trim() || 'Unknown';
                    const cvUrl = getCvUrl(row.cv_path);

                    return (
                      <tr key={row.id} className={idx % 2 === 0 ? 'bg-white' : 'bg-stone-50/40'}>
                        <td className="px-4 py-3 text-sm text-stone-700">{row.candidate_code || '-'}</td>
                        <td className="px-4 py-3 text-sm text-stone-900 font-medium">{fullName}</td>
                        <td className="px-4 py-3 text-sm text-stone-700">{row.email || '-'}</td>
                        <td className="px-4 py-3 text-sm text-stone-700">{row.phone || '-'}</td>
                        <td className="px-4 py-3 text-sm text-stone-700">{row.position_applied || '-'}</td>
                        <td className="px-4 py-3 text-sm">
                          <span className="inline-flex px-2 py-1 rounded-full text-xs font-semibold bg-sky-100 text-sky-700">
                            {toStatusLabel(row.status)}
                          </span>
                        </td>
                        <td className="px-4 py-3 text-sm text-stone-700">
                          {row.cv_path ? (
                            <a
                              href={cvUrl}
                              target="_blank"
                              rel="noreferrer"
                              className="inline-flex items-center px-2 py-1 rounded-md bg-emerald-50 text-emerald-700 border border-emerald-200 hover:bg-emerald-100"
                            >
                              View CV
                            </a>
                          ) : (
                            <span className="text-red-600">No CV</span>
                          )}
                        </td>
                        <td className="px-4 py-3 text-sm text-stone-700">{toDateLabel(row.created_at)}</td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </section>
      </main>
    </div>
  );
}
