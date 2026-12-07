<?php

namespace App\Http\Controllers;

use App\Models\Outlet;
use App\Models\OutletCashier;
use App\Models\Role;
use App\Models\User;
use App\Models\UserRole;
use App\Support\SecurityPolicy;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Hash;
use Illuminate\Support\Facades\Schema;
use Illuminate\Support\Facades\Validator;
use Illuminate\Validation\Rule;

/**
 * Cashiers at an outlet. Each one gets a login of their own (with the outlet_user role, so it only
 * reaches the outlet POS) and a counter whose hardware decides how the POS screens are laid out.
 */
class OutletCashierController extends Controller
{
    public function index(Outlet $outlet): JsonResponse
    {
        return response()->json([
            'success' => true,
            'data' => [
                'outlet' => $outlet->only(['id', 'name', 'code', 'status', 'user_id', 'pos_access_key']),
                'cashiers' => $outlet->cashiers()->with('user:id,name,email')->orderBy('counter_name')->get()
                    ->map(fn (OutletCashier $c) => $this->present($c, $outlet)),
            ],
        ]);
    }

    public function store(Request $request, Outlet $outlet): JsonResponse
    {
        $validator = Validator::make($request->all(), [
            'name' => 'required|string|max:255',
            'phone' => 'nullable|string|max:20',
            'email' => 'required|email|max:255|unique:users,email',
            'password' => SecurityPolicy::passwordRules(),
            'status' => ['nullable', Rule::in(OutletCashier::STATUSES)],
            'counter_name' => ['required', 'string', 'max:50', $this->uniqueCounter($outlet)],
        ] + OutletCashier::counterRules(), [], OutletCashier::attributeNames());

        if ($validator->fails()) {
            return $this->invalid($validator);
        }
        $data = $validator->validated();

        $cashier = DB::transaction(function () use ($request, $outlet, $data) {
            $user = User::create([
                'name' => $data['name'],
                'email' => $data['email'],
                'password' => Hash::make($data['password']),
            ]);

            // Without this role a login with no employee record would count as an administrator.
            $role = Role::firstOrCreate(['name' => 'outlet_user'], ['description' => 'Outlet sales user', 'is_active' => true]);
            UserRole::firstOrCreate(
                ['user_id' => $user->id, 'role_id' => $role->id],
                ['assigned_at' => now(), 'assigned_by' => $request->user()?->id]
            );

            return $outlet->cashiers()->create([
                'user_id' => $user->id,
                'name' => $data['name'],
                'phone' => $data['phone'] ?? null,
                'status' => $data['status'] ?? 'active',
            ] + OutletCashier::counterFrom($data));
        });

        return response()->json([
            'success' => true,
            'data' => $this->present($cashier->load('user:id,name,email'), $outlet),
            'message' => 'Cashier added',
        ], 201);
    }

    public function update(Request $request, Outlet $outlet, int $cashier): JsonResponse
    {
        $record = $outlet->cashiers()->with('user')->findOrFail($cashier);

        $validator = Validator::make($request->all(), [
            'name' => 'required|string|max:255',
            'phone' => 'nullable|string|max:20',
            'email' => ['required', 'email', 'max:255', Rule::unique('users', 'email')->ignore($record->user_id)],
            // Leave blank to keep the current password.
            'password' => array_merge(['nullable'], array_values(array_filter(SecurityPolicy::passwordRules(), fn ($rule) => $rule !== 'required'))),
            'status' => ['required', Rule::in(OutletCashier::STATUSES)],
            'counter_name' => ['required', 'string', 'max:50', $this->uniqueCounter($outlet, $record->id)],
        ] + OutletCashier::counterRules(), [], OutletCashier::attributeNames());

        if ($validator->fails()) {
            return $this->invalid($validator);
        }
        $data = $validator->validated();

        DB::transaction(function () use ($record, $data) {
            $user = $record->user;
            $user->name = $data['name'];
            $user->email = $data['email'];
            if (!empty($data['password'])) {
                $user->password = Hash::make($data['password']);
            }
            $user->save();

            // A switched-off cashier, or one with a new password, is signed out everywhere.
            if ($data['status'] === 'inactive' || !empty($data['password'])) {
                $user->tokens()->delete();
            }

            $record->update([
                'name' => $data['name'],
                'phone' => $data['phone'] ?? null,
                'status' => $data['status'],
            ] + OutletCashier::counterFrom($data));
        });

        return response()->json([
            'success' => true,
            'data' => $this->present($record->fresh()->load('user:id,name,email'), $outlet),
            'message' => 'Cashier updated',
        ]);
    }

    public function destroy(Outlet $outlet, int $cashier): JsonResponse
    {
        $record = $outlet->cashiers()->with('user')->findOrFail($cashier);

        if ($record->user_id === $outlet->user_id) {
            return response()->json([
                'success' => false,
                'message' => "This cashier uses the outlet's own login, so it can't be removed. Switch it off instead.",
            ], 422);
        }

        // Keep the login of anyone who has already made sales, so the sales still show who made them.
        if (Schema::hasColumn('outlet_sales', 'sold_by') && DB::table('outlet_sales')->where('sold_by', $record->user_id)->exists()) {
            return response()->json([
                'success' => false,
                'message' => "{$record->name} has made sales, so the login is kept for the records. Switch the cashier off instead.",
            ], 422);
        }

        DB::transaction(function () use ($record) {
            $user = $record->user;
            $record->delete();
            if ($user) {
                $user->tokens()->delete();
                UserRole::where('user_id', $user->id)->delete();
                $user->delete();
            }
        });

        return response()->json(['success' => true, 'message' => 'Cashier removed']);
    }

    private function uniqueCounter(Outlet $outlet, ?int $ignoreId = null)
    {
        return Rule::unique('outlet_cashiers', 'counter_name')
            ->where('outlet_id', $outlet->id)
            ->ignore($ignoreId);
    }

    private function invalid($validator): JsonResponse
    {
        return response()->json([
            'success' => false,
            'message' => $validator->errors()->first(),
            'errors' => $validator->errors(),
        ], 422);
    }

    private function present(OutletCashier $cashier, Outlet $outlet): array
    {
        return $cashier->only([
            'id', 'name', 'phone', 'counter_name', 'status', 'pos_device', 'pos_screen_size', 'printer_paper',
            'printer_connection', 'has_barcode_scanner', 'has_cash_drawer', 'has_weighing_scale', 'pos_notes', 'created_at',
        ]) + [
            'email' => $cashier->user?->email,
            'is_outlet_login' => $cashier->user_id === $outlet->user_id,
        ];
    }
}
