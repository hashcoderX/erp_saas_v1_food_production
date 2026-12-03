<?php

namespace App\Http\Controllers;

use App\Models\Company;
use App\Models\CompanyBankAccount;
use App\Models\CompanyChequeAccount;
use App\Models\Employee;
use App\Models\Candidate;
use App\Models\Department;
use App\Models\Designation;
use Illuminate\Http\Request;
use Illuminate\Http\Exceptions\HttpResponseException;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Storage;
use Illuminate\Support\Facades\Validator;

class CompanyController extends Controller
{
    public function index()
    {
        $companies = Company::with(['bankAccounts', 'chequeAccounts'])->get();
        return response()->json($companies);
    }

    /**
     * Company details for report letterheads (any signed-in user): name, address, contacts, tax numbers
     * and the logo as embedded image data, so PDFs made in the browser can include it.
     */
    public function letterhead()
    {
        $c = Company::query()->orderBy('id')->first();
        if (!$c) {
            return response()->json(['data' => null]);
        }
        $logo = null;
        if ($c->logo_path) {
            $relative = ltrim((string) $c->logo_path, '/');
            foreach ([storage_path('app/public/' . $relative), public_path('storage/' . $relative)] as $path) {
                if (is_file($path) && filesize($path) <= 2 * 1024 * 1024) {
                    $logo = 'data:' . (mime_content_type($path) ?: 'image/png') . ';base64,' . base64_encode((string) file_get_contents($path));
                    break;
                }
            }
        }

        return response()->json(['data' => [
            'name' => $c->name,
            'address' => $c->address,
            'phone' => $c->phone,
            'telephone' => $c->telephone,
            'email' => $c->email,
            'website' => $c->website,
            'tin' => $c->tax_identification_number,
            'vat_number' => $c->vat_registered ? $c->vat_number : null,
            'logo' => $logo,
        ]]);
    }

    public function show(Company $company)
    {
        return response()->json($company->load(['bankAccounts', 'chequeAccounts']));
    }

    public function store(Request $request)
    {
        $request->validate([
            'name' => 'required|string|max:255',
            'email' => 'required|string|email|max:255|unique:companies',
            'address' => 'nullable|string',
            'phone' => 'nullable|string|max:20',
            'telephone' => 'nullable|string|max:20',
            'whatsapp_number' => 'nullable|string|max:20',
            'website' => 'nullable|url',
            'country' => 'nullable|string|max:100',
            'currency' => 'nullable|string|max:10',
            'epf_registration_number' => 'nullable|string|max:40',
            'etf_registration_number' => 'nullable|string|max:40',
            'tax_identification_number' => 'nullable|string|max:40',
            'vat_registered' => 'nullable|boolean',
            'vat_number' => 'nullable|string|max:30',
            'vat_registered_from' => 'nullable|date',
            'vat_rate' => 'nullable|numeric|min:0|max:100',
            'vat_filing_period' => 'nullable|in:monthly,quarterly',
            'current_cash_balance' => 'nullable|numeric|min:0',
            'current_bank_balance' => 'nullable|numeric|min:0',
            'bank_name' => 'nullable|string|max:255',
            'bank_account_no' => 'nullable|string|max:100',
            'current_cheque_balance' => 'nullable|numeric|min:0',
            'bank_accounts' => 'nullable',
            'cheque_accounts' => 'nullable',
            'logo' => 'nullable|image|mimes:jpg,jpeg,png,webp|max:2048',
        ]);

        $bankAccounts = $this->normalizeAccounts($request->input('bank_accounts'));
        $chequeAccounts = $this->normalizeAccounts($request->input('cheque_accounts'));

        if (!empty($request->input('bank_name')) || !empty($request->input('bank_account_no')) || $request->filled('current_bank_balance')) {
            $bankAccounts[] = [
                'bank_name' => (string) $request->input('bank_name', ''),
                'account_no' => (string) $request->input('bank_account_no', ''),
                'current_balance' => (float) $request->input('current_bank_balance', 0),
            ];
        }

        if (!empty($request->input('bank_name')) || !empty($request->input('bank_account_no')) || $request->filled('current_cheque_balance')) {
            $chequeAccounts[] = [
                'bank_name' => (string) $request->input('bank_name', ''),
                'account_no' => (string) $request->input('bank_account_no', ''),
                'current_balance' => (float) $request->input('current_cheque_balance', 0),
            ];
        }

        $bankAccounts = $this->validateAccountRows($bankAccounts, 'bank_accounts');
        $chequeAccounts = $this->validateAccountRows($chequeAccounts, 'cheque_accounts');

        $payload = $request->only([
            'name',
            'email',
            'address',
            'phone',
            'telephone',
            'whatsapp_number',
            'website',
            'country',
            'currency',
            'epf_registration_number',
            'etf_registration_number',
            'tax_identification_number',
            'vat_registered',
            'vat_number',
            'vat_registered_from',
            'vat_rate',
            'vat_filing_period',
            'current_cash_balance',
            'current_bank_balance',
            'bank_name',
            'bank_account_no',
            'current_cheque_balance',
        ]);

        $payload['current_bank_balance'] = collect($bankAccounts)->sum('current_balance');
        $payload['current_cheque_balance'] = collect($chequeAccounts)->sum('current_balance');

        if (!empty($bankAccounts[0])) {
            $payload['bank_name'] = $bankAccounts[0]['bank_name'];
            $payload['bank_account_no'] = $bankAccounts[0]['account_no'];
        }

        if ($request->hasFile('logo')) {
            $payload['logo_path'] = $request->file('logo')->store('company-logos', 'public');
        }

        $company = DB::transaction(function () use ($payload, $bankAccounts, $chequeAccounts) {
            $company = Company::create($payload);

            foreach ($bankAccounts as $account) {
                CompanyBankAccount::create([
                    'company_id' => $company->id,
                    'bank_name' => $account['bank_name'],
                    'branch' => $account['branch'],
                    'account_no' => $account['account_no'],
                    'current_balance' => $account['current_balance'],
                ]);
            }

            foreach ($chequeAccounts as $account) {
                CompanyChequeAccount::create([
                    'company_id' => $company->id,
                    'bank_name' => $account['bank_name'],
                    'account_no' => $account['account_no'],
                    'current_balance' => $account['current_balance'],
                ]);
            }

            return $company;
        });

        return response()->json($company->load(['bankAccounts', 'chequeAccounts']), 201);
    }

    public function update(Request $request, Company $company)
    {
        $request->validate([
            'name' => 'required|string|max:255',
            'email' => 'required|string|email|max:255|unique:companies,email,' . $company->id,
            'address' => 'nullable|string',
            'phone' => 'nullable|string|max:20',
            'telephone' => 'nullable|string|max:20',
            'whatsapp_number' => 'nullable|string|max:20',
            'website' => 'nullable|url',
            'country' => 'nullable|string|max:100',
            'currency' => 'nullable|string|max:10',
            'epf_registration_number' => 'nullable|string|max:40',
            'etf_registration_number' => 'nullable|string|max:40',
            'tax_identification_number' => 'nullable|string|max:40',
            'vat_registered' => 'nullable|boolean',
            'vat_number' => 'nullable|string|max:30',
            'vat_registered_from' => 'nullable|date',
            'vat_rate' => 'nullable|numeric|min:0|max:100',
            'vat_filing_period' => 'nullable|in:monthly,quarterly',
            'current_cash_balance' => 'nullable|numeric|min:0',
            'current_bank_balance' => 'nullable|numeric|min:0',
            'bank_name' => 'nullable|string|max:255',
            'bank_account_no' => 'nullable|string|max:100',
            'current_cheque_balance' => 'nullable|numeric|min:0',
            'bank_accounts' => 'nullable',
            'cheque_accounts' => 'nullable',
            'logo' => 'nullable|image|mimes:jpg,jpeg,png,webp|max:2048',
        ]);

        // Bank / cheque accounts are managed in Accounts. A profile save that does not send them
        // must leave the existing accounts and their balances untouched.
        $manageBank = $request->exists('bank_accounts') || $request->filled('bank_name') || $request->filled('bank_account_no') || $request->filled('current_bank_balance');
        $manageCheque = $request->exists('cheque_accounts') || $request->filled('current_cheque_balance');

        $bankAccounts = $this->normalizeAccounts($request->input('bank_accounts'));
        $chequeAccounts = $this->normalizeAccounts($request->input('cheque_accounts'));

        if (empty($bankAccounts) && (!empty($request->input('bank_name')) || !empty($request->input('bank_account_no')) || $request->filled('current_bank_balance'))) {
            $bankAccounts[] = [
                'bank_name' => (string) $request->input('bank_name', ''),
                'account_no' => (string) $request->input('bank_account_no', ''),
                'current_balance' => (float) $request->input('current_bank_balance', 0),
            ];
        }

        if (empty($chequeAccounts) && (!empty($request->input('bank_name')) || !empty($request->input('bank_account_no')) || $request->filled('current_cheque_balance'))) {
            $chequeAccounts[] = [
                'bank_name' => (string) $request->input('bank_name', ''),
                'account_no' => (string) $request->input('bank_account_no', ''),
                'current_balance' => (float) $request->input('current_cheque_balance', 0),
            ];
        }

        $bankAccounts = $this->validateAccountRows($bankAccounts, 'bank_accounts');
        $chequeAccounts = $this->validateAccountRows($chequeAccounts, 'cheque_accounts');

        $payload = $request->only([
            'name',
            'email',
            'address',
            'phone',
            'telephone',
            'whatsapp_number',
            'website',
            'country',
            'currency',
            'epf_registration_number',
            'etf_registration_number',
            'tax_identification_number',
            'vat_registered',
            'vat_number',
            'vat_registered_from',
            'vat_rate',
            'vat_filing_period',
            'current_cash_balance',
            'current_bank_balance',
            'bank_name',
            'bank_account_no',
            'current_cheque_balance',
        ]);

        if ($manageBank) {
            $payload['current_bank_balance'] = collect($bankAccounts)->sum('current_balance');
        } else {
            unset($payload['current_bank_balance'], $payload['bank_name'], $payload['bank_account_no']);
        }
        if ($manageCheque) {
            $payload['current_cheque_balance'] = collect($chequeAccounts)->sum('current_balance');
        } else {
            unset($payload['current_cheque_balance']);
        }

        if ($manageBank && !empty($bankAccounts[0])) {
            $payload['bank_name'] = $bankAccounts[0]['bank_name'];
            $payload['bank_account_no'] = $bankAccounts[0]['account_no'];
        }

        if ($request->hasFile('logo')) {
            if ($company->logo_path && Storage::disk('public')->exists($company->logo_path)) {
                Storage::disk('public')->delete($company->logo_path);
            }

            $payload['logo_path'] = $request->file('logo')->store('company-logos', 'public');
        }

        $vatKeys = ['vat_registered', 'vat_number', 'vat_registered_from', 'vat_rate', 'vat_filing_period'];
        $vatBefore = $company->only($vatKeys);
        if (!empty($payload['vat_registered']) && empty($payload['vat_number'] ?? $company->vat_number)) {
            return response()->json(['message' => 'Enter the VAT registration number.', 'errors' => ['vat_number' => ['Required when the company is VAT registered.']]], 422);
        }

        DB::transaction(function () use ($company, $payload, $bankAccounts, $chequeAccounts, $manageBank, $manageCheque) {
            $company->update($payload);

            if ($manageBank) {
            CompanyBankAccount::where('company_id', $company->id)->delete();
            foreach ($bankAccounts as $account) {
                CompanyBankAccount::create([
                    'company_id' => $company->id,
                    'bank_name' => $account['bank_name'],
                    'branch' => $account['branch'],
                    'account_no' => $account['account_no'],
                    'current_balance' => $account['current_balance'],
                ]);
            }

            }

            if ($manageCheque) {
            CompanyChequeAccount::where('company_id', $company->id)->delete();
            foreach ($chequeAccounts as $account) {
                CompanyChequeAccount::create([
                    'company_id' => $company->id,
                    'bank_name' => $account['bank_name'],
                    'account_no' => $account['account_no'],
                    'current_balance' => $account['current_balance'],
                ]);
            }
            }
        });

        $company->refresh();
        if ($company->only($vatKeys) != $vatBefore) {
            \App\Support\VatSettings::forget();
            \App\Support\Audit::record('vat_settings_changed', $company, 'VAT settings changed for ' . $company->name, $vatBefore, $company->only($vatKeys));
            // Sales, returns and purchases are posted again with the new VAT treatment.
            DB::table('gl_sync_state')->whereIn('source_type', ['invoice', 'return', 'outlet_sale', 'grn'])->delete();
        }

        return response()->json($company->fresh()->load(['bankAccounts', 'chequeAccounts']));
    }

    public function storeBankAccount(Request $request, Company $company)
    {
        $validated = $request->validate([
            'bank_name' => 'required|string|max:255',
            'branch' => 'nullable|string|max:255',
            'account_no' => 'required|string|max:100',
            'current_balance' => 'nullable|numeric|min:0',
        ]);

        $accountNo = trim((string) $validated['account_no']);
        $bankName = trim((string) $validated['bank_name']);
        $branch = trim((string) ($validated['branch'] ?? ''));
        $openingBalance = (float) ($validated['current_balance'] ?? 0);

        $duplicateExists = CompanyBankAccount::query()
            ->where('company_id', $company->id)
            ->whereRaw('LOWER(account_no) = ?', [strtolower($accountNo)])
            ->exists();

        if ($duplicateExists) {
            throw new HttpResponseException(response()->json([
                'message' => 'A bank account with this account number already exists for the selected company.',
            ], 422));
        }

        DB::transaction(function () use ($company, $bankName, $branch, $accountNo, $openingBalance) {
            CompanyBankAccount::create([
                'company_id' => $company->id,
                'bank_name' => $bankName,
                'branch' => $branch !== '' ? $branch : null,
                'account_no' => $accountNo,
                'current_balance' => max(0, $openingBalance),
            ]);

            $totalBankBalance = (float) CompanyBankAccount::query()
                ->where('company_id', $company->id)
                ->sum('current_balance');

            $firstBankAccount = CompanyBankAccount::query()
                ->where('company_id', $company->id)
                ->orderBy('id')
                ->first();

            $company->update([
                'current_bank_balance' => max(0, $totalBankBalance),
                'bank_name' => $firstBankAccount?->bank_name,
                'bank_account_no' => $firstBankAccount?->account_no,
            ]);
        });

        return response()->json(
            $company->fresh()->load(['bankAccounts', 'chequeAccounts']),
            201
        );
    }

    private function normalizeAccounts(mixed $raw): array
    {
        if (is_string($raw)) {
            $decoded = json_decode($raw, true);
            return is_array($decoded) ? $decoded : [];
        }

        return is_array($raw) ? $raw : [];
    }

    private function validateAccountRows(array $rows, string $prefix): array
    {
        $validatedRows = [];

        foreach ($rows as $index => $row) {
            $row = is_array($row) ? $row : [];

            $bankName = trim((string) ($row['bank_name'] ?? ''));
            $branch = trim((string) ($row['branch'] ?? ''));
            $accountNo = trim((string) ($row['account_no'] ?? ''));
            $currentBalance = (float) ($row['current_balance'] ?? 0);

            if ($bankName === '' && $accountNo === '' && $currentBalance <= 0) {
                continue;
            }

            $validator = Validator::make($row, [
                'bank_name' => 'required|string|max:255',
                'branch' => 'nullable|string|max:255',
                'account_no' => 'required|string|max:100',
                'current_balance' => 'nullable|numeric|min:0',
            ]);

            if ($validator->fails()) {
                throw new HttpResponseException(response()->json([
                    'message' => 'Validation failed',
                    'errors' => [
                        "{$prefix}.{$index}" => $validator->errors()->all(),
                    ],
                ], 422));
            }

            $validatedRows[] = [
                'bank_name' => $bankName,
                'branch' => $branch !== '' ? $branch : null,
                'account_no' => $accountNo,
                'current_balance' => max(0, $currentBalance),
            ];
        }

        return $validatedRows;
    }

    public function destroy(Company $company)
    {
        // Check if company is referenced in other tables
        $hasEmployees = Employee::where('tenant_id', $company->id)->orWhere('branch_id', $company->id)->exists();
        $hasCandidates = Candidate::where('tenant_id', $company->id)->orWhere('branch_id', $company->id)->exists();
        $hasDepartments = Department::where('tenant_id', $company->id)->orWhere('branch_id', $company->id)->exists();
        $hasDesignations = Designation::where('tenant_id', $company->id)->orWhere('branch_id', $company->id)->exists();

        if ($hasEmployees || $hasCandidates || $hasDepartments || $hasDesignations) {
            return response()->json(['error' => 'Cannot delete company because it is referenced by other records.'], 422);
        }

        $company->delete();
        return response()->json(['message' => 'Company deleted successfully']);
    }
}
