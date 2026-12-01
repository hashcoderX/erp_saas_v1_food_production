<?php

namespace App\Http\Controllers\Api\Accounts;

use App\Http\Controllers\Controller;
use App\Models\GrnPayment;
use App\Services\Purchasing\GrnPaymentService;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;

/** Main account approval of supplier payments raised against GRNs. */
class GrnPaymentApprovalController extends Controller
{
    public function __construct(private GrnPaymentService $service)
    {
    }

    public function index(Request $request): JsonResponse
    {
        $status = (string) $request->query('status', 'pending');

        $rows = GrnPayment::with([
            'grn:id,grn_number,purchase_order_id,received_date,net_amount,paid_amount,payment_status,store_status',
            'grn.purchaseOrder:id,order_number,supplier_id',
            'supplier:id,name,outstanding_balance',
            'company:id,name,current_cash_balance,current_bank_balance,current_cheque_balance',
            'bankAccount:id,company_id,bank_name,account_no,current_balance',
            'requester:id,name',
            'decider:id,name',
        ])
            ->when($status !== 'all', fn ($q) => $q->where('status', $status))
            ->orderByDesc('created_at')
            ->limit(min(max((int) $request->query('limit', 200), 1), 500))
            ->get();

        return response()->json(['data' => $rows->map(fn (GrnPayment $p) => $this->present($p))->values()]);
    }

    public function approve(Request $request, GrnPayment $grnPayment): JsonResponse
    {
        $data = $request->validate(['note' => 'nullable|string|max:500']);
        $payment = $this->service->approve($grnPayment, $request->user()?->id, $data['note'] ?? null);
        $payment->load(['grn', 'supplier', 'company', 'bankAccount', 'requester:id,name', 'decider:id,name']);

        return response()->json([
            'message' => "{$payment->payment_number} approved. LKR " . number_format((float) $payment->amount, 2)
                . ' was paid to ' . ($payment->supplier?->name ?? 'the supplier') . ' and taken from ' . $this->service->sourceBalance($payment)['label'] . '.',
            'data' => $this->present($payment),
        ]);
    }

    public function reject(Request $request, GrnPayment $grnPayment): JsonResponse
    {
        $data = $request->validate(['reason' => 'required|string|min:3|max:500']);
        $payment = $this->service->reject($grnPayment, $request->user()?->id, $data['reason']);

        return response()->json([
            'message' => "{$payment->payment_number} was rejected. No money was taken and the GRN is still owed to the supplier.",
            'data' => $this->present($payment->load(['grn', 'supplier', 'company', 'bankAccount', 'requester:id,name', 'decider:id,name'])),
        ]);
    }

    private function present(GrnPayment $p): array
    {
        $grn = $p->grn;
        $source = $this->service->sourceBalance($p);
        $due = $grn ? round(max((float) $grn->net_amount - (float) $grn->paid_amount, 0), 2) : 0.0;

        return [
            'id' => $p->id,
            'payment_number' => $p->payment_number,
            'status' => $p->status,
            'source' => $p->source,
            'source_label' => $p->source === 'on_time' ? 'Paid on delivery' : 'Supplier settlement',
            'payment_type' => $p->payment_type,
            'payment_type_label' => GrnPaymentService::TYPE_LABELS[$p->payment_type] ?? $p->payment_type,
            'amount' => round((float) $p->amount, 2),
            'payment_date' => $p->payment_date?->toDateString(),
            'reference' => $p->reference,
            'bank_name' => $p->bank_name,
            'cheque_number' => $p->cheque_number,
            'cheque_date' => $p->cheque_date?->toDateString(),
            'note' => $p->note,
            'paid_from' => $source['label'],
            'credit_ledger' => $source['ledger'],
            'available_balance' => $source['available'],
            'grn' => $grn ? [
                'id' => $grn->id,
                'grn_number' => $grn->grn_number,
                'po_number' => $grn->purchaseOrder?->order_number,
                'received_date' => $grn->received_date ? \Illuminate\Support\Carbon::parse($grn->received_date)->toDateString() : null,
                'net_amount' => round((float) $grn->net_amount, 2),
                'paid_amount' => round((float) $grn->paid_amount, 2),
                'due_amount' => $due,
                'payment_status' => $grn->payment_status,
                'store_status' => $grn->store_status,
            ] : null,
            'supplier' => $p->supplier ? [
                'id' => $p->supplier->id,
                'name' => $p->supplier->name,
                'outstanding_balance' => round((float) $p->supplier->outstanding_balance, 2),
            ] : null,
            'requested_by' => $p->requester?->name,
            'requested_at' => $p->created_at?->toIso8601String(),
            'decided_by' => $p->decider?->name,
            'decided_at' => $p->decided_at?->toIso8601String(),
            'decision_note' => $p->decision_note,
        ];
    }
}
