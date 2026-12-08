<?php

use App\Http\Controllers\AuthController;
use App\Http\Controllers\BackupRestoreSettingController;
use App\Http\Controllers\CompanyController;
use App\Http\Controllers\SecuritySettingController;
use App\Http\Controllers\SystemMaintenanceController;
use App\Http\Controllers\SystemResetController;
use App\Http\Controllers\SystemSettingController;
use App\Http\Controllers\Api\HR\DepartmentController;
use App\Http\Controllers\Api\HR\DesignationController;
use App\Http\Controllers\Api\HR\EmployeeController;
use App\Http\Controllers\Api\HR\AttendanceController;
use App\Http\Controllers\Api\HR\LeaveController;
use App\Http\Controllers\Api\HR\LeaveTypeController;
use App\Http\Controllers\Api\HR\PayrollController;
use App\Http\Controllers\Api\HR\PayrollSettingController;
use App\Http\Controllers\Api\HR\CandidateController;
use App\Http\Controllers\Api\HR\CandidateDocumentController;
use App\Http\Controllers\Api\HR\CandidateEducationController;
use App\Http\Controllers\Api\HR\CandidateExperienceController;
use App\Http\Controllers\Api\HR\CandidateInterviewController;
use App\Http\Controllers\Api\HR\EmployeeAllowanceDeductionController;
use App\Http\Controllers\Api\HR\EmployeeDocumentController;
use App\Http\Controllers\Api\HR\EmployeeEducationController;
use App\Http\Controllers\Api\HR\EmployeeExperienceController;
use App\Http\Controllers\Api\Purchasing\GRNController;
use App\Http\Controllers\LoadExpenseController;
use App\Models\User;
use App\Http\Controllers\LoadController;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Route;

Route::get('/user', function (Request $request) {
    $user = $request->user();
    if (!$user) {
        return null;
    }

    $user->loadMissing(['employee', 'roles.permissions']);

    // Backward compatibility: if legacy users.role exists but user_roles is empty,
    // expose matching role with permissions in the response.
    if ($user->roles->isEmpty() && !empty($user->role)) {
        $legacyRole = \App\Models\Role::with('permissions')
            ->whereRaw('LOWER(name) = ?', [strtolower((string) $user->role)])
            ->first();

        if ($legacyRole) {
            $user->setRelation('roles', collect([$legacyRole]));
        }
    }

    return $user;
})->middleware('auth:sanctum');

// Public sign-up and the public user list were removed for production: accounts are created by
// administrators (HRM › Employees, outlet users), and user lists are served only to signed-in admins.
// Login is limited per IP address on top of the per-account lockout in AuthController.
// Company registration from the public website (Ceylon ERP as a service). Not tied to any company.
Route::prefix('platform')->group(function () {
    Route::get('plan', [\App\Http\Controllers\Api\Platform\SignupController::class, 'plan'])->middleware('throttle:60,1');
    Route::get('plans', [\App\Http\Controllers\Api\Platform\SignupController::class, 'plans'])->middleware('throttle:120,1');
    Route::post('register', [\App\Http\Controllers\Api\Platform\SignupController::class, 'register'])->middleware('throttle:platform-register');
    Route::get('register/{token}', [\App\Http\Controllers\Api\Platform\SignupController::class, 'status'])->middleware('throttle:120,1');
    Route::post('register/{token}/card', [\App\Http\Controllers\Api\Platform\SignupController::class, 'cardCheckout'])->middleware('throttle:10,10');

    // Supplier directory: suppliers register on the website; the platform team approves them.
    Route::get('suppliers/options', [\App\Http\Controllers\Api\Platform\SupplierSignupController::class, 'options'])->middleware(['supplier.directory', 'throttle:60,1']);
    Route::post('suppliers/register', [\App\Http\Controllers\Api\Platform\SupplierSignupController::class, 'register'])->middleware(['supplier.directory', 'throttle:10,10']);

    // Website chat: visitors chat with the platform team (the browser keeps a secret chat token).
    Route::post('chat/start', [\App\Http\Controllers\Api\Platform\ChatController::class, 'start'])->middleware('throttle:10,10');
    Route::get('chat', [\App\Http\Controllers\Api\Platform\ChatController::class, 'poll'])->middleware('throttle:120,1');
    Route::post('chat/messages', [\App\Http\Controllers\Api\Platform\ChatController::class, 'send'])->middleware('throttle:30,1');

    // Customer stories for the website's home page (managed in Admin › Customers).
    Route::get('stories', [\App\Http\Controllers\Api\Platform\StoryController::class, 'index'])->middleware('throttle:120,1');
    Route::get('stories/{id}/logo', [\App\Http\Controllers\Api\Platform\StoryController::class, 'logo'])->whereNumber('id')->middleware('throttle:300,1')->name('platform.story.logo');

    // Ceylon ERP Academy: registration for learners and job seekers (the website's /learn page).
    Route::post('academy/register', [\App\Http\Controllers\Api\Platform\AcademyController::class, 'register'])->middleware('throttle:academy-register');

    // Custom ERP requests from businesses in other industries (the website's /custom-erp page).
    Route::post('custom-erp', [\App\Http\Controllers\Api\Platform\CustomErpController::class, 'store'])->middleware('throttle:custom-erp');

    // Super admin dashboard (Ceylon ERP platform team). Own logins and tokens, see AuthenticatePlatformAdmin.
    Route::post('admin/login', [\App\Http\Controllers\Api\Platform\Admin\AdminAuthController::class, 'login'])->middleware('throttle:10,1');
    Route::prefix('admin')->middleware(['platform.admin', 'throttle:300,1'])->group(function () {
        Route::get('me', [\App\Http\Controllers\Api\Platform\Admin\AdminAuthController::class, 'me']);
        Route::post('logout', [\App\Http\Controllers\Api\Platform\Admin\AdminAuthController::class, 'logout']);
        Route::get('overview', [\App\Http\Controllers\Api\Platform\Admin\PlatformAdminController::class, 'overview']);
        Route::get('tenants', [\App\Http\Controllers\Api\Platform\Admin\PlatformAdminController::class, 'tenants']);
        Route::post('tenants', [\App\Http\Controllers\Api\Platform\Admin\PlatformAdminController::class, 'createTenant']);
        Route::get('tenants/{code}', [\App\Http\Controllers\Api\Platform\Admin\PlatformAdminController::class, 'tenant']);
        Route::post('tenants/{code}/action', [\App\Http\Controllers\Api\Platform\Admin\PlatformAdminController::class, 'action']);
        Route::get('plans', [\App\Http\Controllers\Api\Platform\Admin\PlatformAdminController::class, 'plans']);
        Route::post('plans', [\App\Http\Controllers\Api\Platform\Admin\PlatformAdminController::class, 'createPlan']);
        Route::put('plans/{code}', [\App\Http\Controllers\Api\Platform\Admin\PlatformAdminController::class, 'updatePlan']);
        Route::get('chats', [\App\Http\Controllers\Api\Platform\Admin\ChatAdminController::class, 'index']);
        Route::get('chats/unread', [\App\Http\Controllers\Api\Platform\Admin\ChatAdminController::class, 'unread']);
        Route::get('chats/{id}', [\App\Http\Controllers\Api\Platform\Admin\ChatAdminController::class, 'show'])->whereNumber('id');
        Route::post('chats/{id}/messages', [\App\Http\Controllers\Api\Platform\Admin\ChatAdminController::class, 'reply'])->whereNumber('id');
        Route::post('chats/{id}/status', [\App\Http\Controllers\Api\Platform\Admin\ChatAdminController::class, 'status'])->whereNumber('id');
        Route::get('stories', [\App\Http\Controllers\Api\Platform\Admin\StoryAdminController::class, 'index']);
        Route::post('stories', [\App\Http\Controllers\Api\Platform\Admin\StoryAdminController::class, 'store']);
        Route::post('stories/reorder', [\App\Http\Controllers\Api\Platform\Admin\StoryAdminController::class, 'reorder']);
        Route::post('stories/{id}', [\App\Http\Controllers\Api\Platform\Admin\StoryAdminController::class, 'update'])->whereNumber('id');
        Route::delete('stories/{id}', [\App\Http\Controllers\Api\Platform\Admin\StoryAdminController::class, 'destroy'])->whereNumber('id');
        Route::get('learners', [\App\Http\Controllers\Api\Platform\Admin\AcademyAdminController::class, 'index']);
        Route::get('learners/export', [\App\Http\Controllers\Api\Platform\Admin\AcademyAdminController::class, 'export']);
        Route::get('learners/{id}', [\App\Http\Controllers\Api\Platform\Admin\AcademyAdminController::class, 'show'])->whereNumber('id');
        Route::post('learners/{id}', [\App\Http\Controllers\Api\Platform\Admin\AcademyAdminController::class, 'update'])->whereNumber('id');
        Route::get('custom-erp', [\App\Http\Controllers\Api\Platform\Admin\CustomErpAdminController::class, 'index']);
        Route::get('custom-erp/export', [\App\Http\Controllers\Api\Platform\Admin\CustomErpAdminController::class, 'export']);
        Route::get('custom-erp/{id}', [\App\Http\Controllers\Api\Platform\Admin\CustomErpAdminController::class, 'show'])->whereNumber('id');
        Route::post('custom-erp/{id}', [\App\Http\Controllers\Api\Platform\Admin\CustomErpAdminController::class, 'update'])->whereNumber('id');
        Route::get('suppliers', [\App\Http\Controllers\Api\Platform\Admin\SupplierAdminController::class, 'index'])->middleware('supplier.directory');
        Route::get('suppliers/{id}', [\App\Http\Controllers\Api\Platform\Admin\SupplierAdminController::class, 'show'])->whereNumber('id')->middleware('supplier.directory');
        Route::post('suppliers/{id}/action', [\App\Http\Controllers\Api\Platform\Admin\SupplierAdminController::class, 'action'])->whereNumber('id')->middleware('supplier.directory');
    });

    // Payment provider callbacks (card saved at registration).
    Route::post('payhere/notify', [\App\Http\Controllers\Api\Platform\CardNotificationController::class, 'notify'])->middleware('throttle:60,1');
    Route::get('test-card/{orderId}', [\App\Http\Controllers\Api\Platform\CardNotificationController::class, 'testCardPage'])->where('orderId', '[A-Za-z0-9-]{1,40}');
    Route::post('test-card/{orderId}', [\App\Http\Controllers\Api\Platform\CardNotificationController::class, 'testCardSubmit'])->where('orderId', '[A-Za-z0-9-]{1,40}')->middleware('throttle:20,1');
});

Route::post('/login', [AuthController::class, 'login'])->middleware('throttle:20,1');
Route::post('/logout', [AuthController::class, 'logout'])->middleware('auth:sanctum');
// An outlet's POS link: which outlet it opens (name and code only), for its sign-in page.
Route::get('outlet-pos/access/{key}', [\App\Http\Controllers\OutletPosAppController::class, 'access'])
    ->where('key', '[A-Za-z0-9]{1,64}')->middleware('throttle:30,1');

Route::middleware(['auth:sanctum', 'access.policy', 'page.limit', 'throttle:erp-api', 'ledger.context'])->group(function () {
    // W-20: end every session of the signed-in user (all devices). W-19: admins can lift a sign-in lockout.
    Route::post('logout-all', [AuthController::class, 'logoutAll']);
    Route::post('security/unlock-account', [AuthController::class, 'unlockAccount']);

    // Ceylon ERP as a service: this company's features (menu) and subscription.
    Route::get('subscription', [\App\Http\Controllers\Api\TenantSubscriptionController::class, 'show']);

    Route::apiResource('companies', CompanyController::class);
    Route::post('companies/{company}/bank-accounts', [CompanyController::class, 'storeBankAccount']);
    Route::apiResource('sales-targets', \App\Http\Controllers\SalesTargetController::class);
    Route::get('petty-cash-transactions', [\App\Http\Controllers\PettyCashTransactionController::class, 'index']);
    Route::post('petty-cash-transactions', [\App\Http\Controllers\PettyCashTransactionController::class, 'store']);
    Route::delete('petty-cash-transactions/{id}', [\App\Http\Controllers\PettyCashTransactionController::class, 'destroy']);
    Route::get('delivery-cash-transactions', [\App\Http\Controllers\DeliveryCashTransactionController::class, 'index']);
    Route::post('delivery-cash-transactions', [\App\Http\Controllers\DeliveryCashTransactionController::class, 'store']);
    Route::delete('delivery-cash-transactions/{id}', [\App\Http\Controllers\DeliveryCashTransactionController::class, 'destroy']);
    Route::get('main-cash-transactions', [\App\Http\Controllers\MainCashTransactionController::class, 'index']);
    Route::post('main-cash-transactions', [\App\Http\Controllers\MainCashTransactionController::class, 'store']);
    Route::delete('main-cash-transactions/{id}', [\App\Http\Controllers\MainCashTransactionController::class, 'destroy']);
    Route::get('main-cash-transactions/pending-outlet-transfers', [\App\Http\Controllers\MainCashTransactionController::class, 'pendingOutletTransfers']);
    Route::post('main-cash-transactions/pending-outlet-transfers/{id}/accept', [\App\Http\Controllers\MainCashTransactionController::class, 'acceptOutletTransfer']);
    Route::post('main-cash-transactions/pending-outlet-transfers/{id}/reject', [\App\Http\Controllers\MainCashTransactionController::class, 'rejectOutletTransfer']);
    Route::get('outlet-cash-drawer-transfers/pending', [\App\Http\Controllers\MainCashTransactionController::class, 'pendingOutletTransfers']);
    Route::post('outlet-cash-drawer-transfers/{id}/accept', [\App\Http\Controllers\MainCashTransactionController::class, 'acceptOutletTransfer']);
    Route::post('outlet-cash-drawer-transfers/{id}/reject', [\App\Http\Controllers\MainCashTransactionController::class, 'rejectOutletTransfer']);
    Route::get('delivery-completion-cash-transfers/pending', [\App\Http\Controllers\MainCashTransactionController::class, 'pendingDeliveryCompletionCashTransfers']);
    Route::post('delivery-completion-cash-transfers/{id}/accept', [\App\Http\Controllers\MainCashTransactionController::class, 'acceptDeliveryCompletionCashTransfer']);
    Route::post('delivery-completion-cash-transfers/{id}/reject', [\App\Http\Controllers\MainCashTransactionController::class, 'rejectDeliveryCompletionCashTransfer']);
    // Asset management
    Route::get('assets/meta', [\App\Http\Controllers\AssetController::class, 'meta']);
    Route::get('assets/lookup', [\App\Http\Controllers\AssetController::class, 'lookup']);
    Route::get('assets/events', [\App\Http\Controllers\AssetController::class, 'events']);
    Route::get('assets/summary', [\App\Http\Controllers\AssetController::class, 'summary']);
    Route::get('assets/depreciation/preview', [\App\Http\Controllers\AssetController::class, 'depreciationPreview']);
    Route::post('assets/depreciation/run', [\App\Http\Controllers\AssetController::class, 'runDepreciation']);
    Route::get('assets', [\App\Http\Controllers\AssetController::class, 'index']);
    Route::post('assets', [\App\Http\Controllers\AssetController::class, 'store']);
    Route::get('assets/{asset}', [\App\Http\Controllers\AssetController::class, 'show']);
    Route::put('assets/{asset}', [\App\Http\Controllers\AssetController::class, 'update']);
    Route::delete('assets/{asset}', [\App\Http\Controllers\AssetController::class, 'destroy']);
    Route::post('assets/{asset}/attachments', [\App\Http\Controllers\AssetController::class, 'uploadAttachments']);
    Route::get('assets/{asset}/attachments/{attachment}', [\App\Http\Controllers\AssetController::class, 'downloadAttachment']);
    Route::delete('assets/{asset}/attachments/{attachment}', [\App\Http\Controllers\AssetController::class, 'deleteAttachment']);
    Route::post('assets/{asset}/revalue', [\App\Http\Controllers\AssetController::class, 'revalue']);
    Route::post('assets/{asset}/impair', [\App\Http\Controllers\AssetController::class, 'impair']);
    Route::post('assets/{asset}/transfer', [\App\Http\Controllers\AssetController::class, 'transfer']);
    Route::post('assets/{asset}/maintenance', [\App\Http\Controllers\AssetController::class, 'maintenance']);
    Route::post('assets/{asset}/dispose', [\App\Http\Controllers\AssetController::class, 'dispose']);
    Route::post('assets/{asset}/verify', [\App\Http\Controllers\AssetController::class, 'verify']);

    // Branch performance snapshot
    Route::get('companies/{company}/snapshot', [\App\Http\Controllers\BranchSnapshotController::class, 'show'])->whereNumber('company');

    // Terms of use agreement (per user, per version)
    Route::get('terms/acceptance', [\App\Http\Controllers\TermsAcceptanceController::class, 'show']);
    Route::post('terms/acceptance', [\App\Http\Controllers\TermsAcceptanceController::class, 'accept']);

    // Management summary reports (hrm, purchasing, production, stock, vehicle-loading, distribution)
    Route::get('reports/summary/{module}', [\App\Http\Controllers\SummaryReportController::class, 'show'])
        ->where('module', 'hrm|purchasing|production|stock|vehicle-loading|distribution|orders|outlet-sales|overview');

    // Company valuation (permission checks and branch isolation live in the controller)
    Route::get('valuation', [\App\Http\Controllers\ValuationController::class, 'show']);
    Route::get('valuation/charts', [\App\Http\Controllers\ValuationController::class, 'charts']);
    Route::get('valuation/report', [\App\Http\Controllers\ValuationController::class, 'report']);
    Route::get('valuation/audit-logs', [\App\Http\Controllers\ValuationController::class, 'auditLogs']);
    Route::get('valuation/adjustments', [\App\Http\Controllers\ValuationController::class, 'adjustments']);
    Route::post('valuation/adjustments', [\App\Http\Controllers\ValuationController::class, 'storeAdjustment']);
    Route::post('valuation/adjustments/{adjustment}/review', [\App\Http\Controllers\ValuationController::class, 'reviewAdjustment']);
    Route::post('valuation/adjustments/{adjustment}/withdraw', [\App\Http\Controllers\ValuationController::class, 'withdrawAdjustment']);
    Route::get('valuation/snapshots/compare', [\App\Http\Controllers\ValuationController::class, 'compareSnapshots']);
    Route::get('valuation/snapshots', [\App\Http\Controllers\ValuationController::class, 'snapshots']);
    Route::post('valuation/snapshots', [\App\Http\Controllers\ValuationController::class, 'storeSnapshot']);
    Route::get('valuation/snapshots/{snapshot}', [\App\Http\Controllers\ValuationController::class, 'showSnapshot']);

    // Liability management
    Route::get('liabilities/meta', [\App\Http\Controllers\LiabilityController::class, 'meta']);
    Route::get('liabilities/alerts', [\App\Http\Controllers\LiabilityController::class, 'alerts']);
    Route::get('liabilities/summary', [\App\Http\Controllers\LiabilityController::class, 'summary']);
    Route::get('liabilities/payments', [\App\Http\Controllers\LiabilityController::class, 'payments']);
    Route::post('liabilities/schedule-preview', [\App\Http\Controllers\LiabilityController::class, 'previewSchedule']);
    Route::get('liabilities', [\App\Http\Controllers\LiabilityController::class, 'index']);
    Route::post('liabilities', [\App\Http\Controllers\LiabilityController::class, 'store']);
    Route::get('liabilities/{liability}', [\App\Http\Controllers\LiabilityController::class, 'show']);
    Route::put('liabilities/{liability}', [\App\Http\Controllers\LiabilityController::class, 'update']);
    Route::delete('liabilities/{liability}', [\App\Http\Controllers\LiabilityController::class, 'destroy']);
    Route::post('liabilities/{liability}/payments', [\App\Http\Controllers\LiabilityController::class, 'storePayment']);
    Route::delete('liabilities/{liability}/payments/{payment}', [\App\Http\Controllers\LiabilityController::class, 'destroyPayment']);
    Route::post('liabilities/{liability}/write-off', [\App\Http\Controllers\LiabilityController::class, 'writeOff']);

    Route::get('advance-payments', [\App\Http\Controllers\AdvancePaymentController::class, 'index']);
    Route::post('advance-payments', [\App\Http\Controllers\AdvancePaymentController::class, 'store']);
    Route::delete('advance-payments/{id}', [\App\Http\Controllers\AdvancePaymentController::class, 'destroy']);
    Route::get('cheque-registry', [\App\Http\Controllers\ChequeRegistryController::class, 'index']);
    Route::post('cheque-registry/register', [\App\Http\Controllers\ChequeRegistryController::class, 'registerReceived']);
    Route::post('cheque-registry/{id}/deposit', [\App\Http\Controllers\ChequeRegistryController::class, 'deposit']);
    Route::post('cheque-registry/{id}/return', [\App\Http\Controllers\ChequeRegistryController::class, 'returnCheque']);
    Route::post('cheque-registry/{id}/end-clearance', [\App\Http\Controllers\ChequeRegistryController::class, 'endClearance']);
    Route::post('cheque-registry/issue', [\App\Http\Controllers\ChequeRegistryController::class, 'issueCheque']);
    Route::get('cheque-print-formats', [\App\Http\Controllers\ChequePrintFormatController::class, 'index']);
    Route::post('cheque-print-formats', [\App\Http\Controllers\ChequePrintFormatController::class, 'store']);
    Route::post('cheque-print-formats/{id}', [\App\Http\Controllers\ChequePrintFormatController::class, 'update']);
    Route::delete('cheque-print-formats/{id}', [\App\Http\Controllers\ChequePrintFormatController::class, 'destroy']);
    Route::get('system-settings', [SystemSettingController::class, 'show']);
    Route::put('system-settings', [SystemSettingController::class, 'update']);
    Route::get('security-settings', [SecuritySettingController::class, 'show']);
    Route::put('security-settings', [SecuritySettingController::class, 'update']);
    Route::get('backup-settings', [BackupRestoreSettingController::class, 'show']);
    Route::put('backup-settings', [BackupRestoreSettingController::class, 'update']);
    Route::get('database-backup/download', [\App\Http\Controllers\DatabaseBackupController::class, 'download']);
    Route::post('system/maintenance', [SystemMaintenanceController::class, 'run']);
    Route::post('system/reset', [SystemResetController::class, 'reset']);
    Route::get('system/reset/sections', [SystemResetController::class, 'sections']);
    Route::post('system/reset/sections/plan', [SystemResetController::class, 'sectionsPlan']);
    Route::post('system/reset/sections', [SystemResetController::class, 'resetSections']);

    // HRM Routes
    Route::prefix('hr')->group(function () {
        Route::post('departments/save-default-list', [DepartmentController::class, 'storeDefaultList']);
        Route::apiResource('departments', DepartmentController::class);
        Route::apiResource('designations', DesignationController::class);
        Route::apiResource('employees', EmployeeController::class);
        Route::post('employees/{employee}/resign', [EmployeeController::class, 'resign']);
        Route::post('employees/{employee}/reset-password', [EmployeeController::class, 'resetPassword']);
        Route::post('employees/{employee}/wallet', [EmployeeController::class, 'createWallet']);
        Route::get('employees/{employee}/attendance-calendar', [\App\Http\Controllers\Api\HR\EmployeeCalendarController::class, 'show']);
        Route::get('employees/{employee}/photo', [\App\Http\Controllers\Api\HR\EmployeePhotoController::class, 'show']);
        Route::post('employees/{employee}/photo', [\App\Http\Controllers\Api\HR\EmployeePhotoController::class, 'store']);
        Route::delete('employees/{employee}/photo', [\App\Http\Controllers\Api\HR\EmployeePhotoController::class, 'destroy']);
        Route::apiResource('candidates', CandidateController::class);
        // Candidate nested resources
        Route::get('candidates/{candidate}/documents', [CandidateDocumentController::class, 'index']);
        Route::post('candidates/{candidate}/documents', [CandidateDocumentController::class, 'store']);
        Route::delete('candidates/{candidate}/documents/{document}', [CandidateDocumentController::class, 'destroy']);
        Route::get('candidates/{candidate}/documents/{document}/download', [CandidateDocumentController::class, 'download']);

        Route::get('candidates/{candidate}/educations', [CandidateEducationController::class, 'index']);
        Route::post('candidates/{candidate}/educations', [CandidateEducationController::class, 'store']);
        Route::put('candidates/{candidate}/educations/{education}', [CandidateEducationController::class, 'update']);
        Route::delete('candidates/{candidate}/educations/{education}', [CandidateEducationController::class, 'destroy']);

        Route::get('candidates/{candidate}/experiences', [CandidateExperienceController::class, 'index']);
        Route::post('candidates/{candidate}/experiences', [CandidateExperienceController::class, 'store']);
        Route::put('candidates/{candidate}/experiences/{experience}', [CandidateExperienceController::class, 'update']);
        Route::delete('candidates/{candidate}/experiences/{experience}', [CandidateExperienceController::class, 'destroy']);
        Route::post('candidates/{candidate}/generate-appointment-letter', [CandidateController::class, 'generateAppointmentLetter']);
        Route::post('candidates/{candidate}/convert-to-employee', [CandidateController::class, 'convertToEmployee']);
        Route::post('candidates/{candidate}/schedule-interview', [CandidateController::class, 'scheduleInterview']);
        // Multiple interviews per candidate
        Route::get('candidates/{candidate}/interviews', [CandidateInterviewController::class, 'index']);
        Route::post('candidates/{candidate}/interviews', [CandidateInterviewController::class, 'store']);
        Route::put('candidates/{candidate}/interviews/{interview}', [CandidateInterviewController::class, 'update']);
        Route::get('interviews/upcoming', [CandidateInterviewController::class, 'upcoming']);
        Route::get('candidates/{candidate}/download-cv', [CandidateController::class, 'downloadCv']);
        Route::get('candidates/{candidate}/download-appointment-letter', [CandidateController::class, 'downloadAppointmentLetter']);

        // Employee nested resources
        Route::get('employees/{employee}/documents', [EmployeeDocumentController::class, 'index']);
        Route::post('employees/{employee}/documents', [EmployeeDocumentController::class, 'store']);
        Route::delete('employees/{employee}/documents/{document}', [EmployeeDocumentController::class, 'destroy']);
        Route::get('employees/{employee}/documents/{document}/download', [EmployeeDocumentController::class, 'download']);

        Route::get('employees/{employee}/education', [EmployeeEducationController::class, 'index']);
        Route::post('employees/{employee}/education', [EmployeeEducationController::class, 'store']);
        Route::put('employees/{employee}/education/{education}', [EmployeeEducationController::class, 'update']);
        Route::delete('employees/{employee}/education/{education}', [EmployeeEducationController::class, 'destroy']);

        Route::get('employees/{employee}/experience', [EmployeeExperienceController::class, 'index']);
        Route::post('employees/{employee}/experience', [EmployeeExperienceController::class, 'store']);
        Route::put('employees/{employee}/experience/{experience}', [EmployeeExperienceController::class, 'update']);
        Route::delete('employees/{employee}/experience/{experience}', [EmployeeExperienceController::class, 'destroy']);

        // Employee Allowances and Deductions
        Route::get('employees/{employee}/allowances-deductions', [EmployeeAllowanceDeductionController::class, 'index']);
        Route::post('employees/{employee}/allowances-deductions', [EmployeeAllowanceDeductionController::class, 'store']);
        Route::put('employees/{employee}/allowances-deductions/{allowanceDeduction}', [EmployeeAllowanceDeductionController::class, 'update']);
        Route::delete('employees/{employee}/allowances-deductions/{allowanceDeduction}', [EmployeeAllowanceDeductionController::class, 'destroy']);

        Route::get('attendance/device-settings', [AttendanceController::class, 'getDeviceSettings']);
        Route::put('attendance/device-settings', [AttendanceController::class, 'saveDeviceSettings']);
        Route::post('attendance/device-settings/test', [AttendanceController::class, 'testDeviceConnection']);
        Route::post('attendance/device-events', [AttendanceController::class, 'syncDeviceEvents']);
        Route::get('attendance/device-status', [AttendanceController::class, 'getDeviceStatus']);
        Route::get('attendance/device-punch-logs', [AttendanceController::class, 'getPunchLogs']);
        Route::post('attendance/device-punch-logs/reprocess', [AttendanceController::class, 'reprocessUnmatchedPunches']);
        Route::get('attendance/device-packets', [AttendanceController::class, 'getDevicePackets']);
        Route::post('attendance/device-test/punch', [AttendanceController::class, 'testDevicePunch']);
        Route::post('attendance/device-test/packet', [AttendanceController::class, 'testDevicePacket']);
        Route::post('attendance/mark', [AttendanceController::class, 'markBasic']);
        Route::post('attendance/mark-out', [AttendanceController::class, 'markOut']);
        Route::post('attendance/upload-csv', [AttendanceController::class, 'uploadCsv']);
        Route::get('attendance/employee/{employeeId}', [AttendanceController::class, 'getEmployeeAttendance']);
        Route::apiResource('attendance', AttendanceController::class);
        Route::apiResource('leaves', LeaveController::class);
        Route::post('leaves/{leave}/section-head-approve', [LeaveController::class, 'sectionHeadApprove']);
        Route::post('leaves/{leave}/hr-approve', [LeaveController::class, 'hrApprove']);
        Route::apiResource('leave-types', LeaveTypeController::class);
        Route::get('payroll-settings', [PayrollSettingController::class, 'show']);
        Route::put('payroll-settings', [PayrollSettingController::class, 'update']);
        Route::apiResource('payrolls', PayrollController::class);
        // EPF / ETF / APIT statutory returns.
        Route::get('statutory/epf-etf', [\App\Http\Controllers\Api\HR\StatutoryReturnController::class, 'epfEtf']);
        Route::get('statutory/etf-half-year', [\App\Http\Controllers\Api\HR\StatutoryReturnController::class, 'etfHalfYear']);
        Route::get('statutory/apit-month', [\App\Http\Controllers\Api\HR\StatutoryReturnController::class, 'apitMonth']);
        Route::get('statutory/apit-year', [\App\Http\Controllers\Api\HR\StatutoryReturnController::class, 'apitYear']);
        Route::post('payrolls/generate', [PayrollController::class, 'generate']);
        Route::post('payrolls/recalculate', [PayrollController::class, 'recalculate']);
        Route::post('payrolls/payslips/print', [PayrollController::class, 'bulkPayslips']);
        Route::get('payrolls/{payroll}/payslip', [PayrollController::class, 'payslip']);
    });

    // Role and Permission Management Routes
    Route::post('roles/save-default-list', [\App\Http\Controllers\RoleController::class, 'storeDefaultList']);
    Route::apiResource('roles', \App\Http\Controllers\RoleController::class);
    Route::apiResource('permissions', \App\Http\Controllers\PermissionController::class);
    Route::get('permissions-modules', [\App\Http\Controllers\PermissionController::class, 'modules']);
    Route::get('permissions/by-module/{module}', [\App\Http\Controllers\PermissionController::class, 'byModule']);
    Route::post('permissions/bulk-upsert', [\App\Http\Controllers\PermissionController::class, 'bulkUpsert']);
    Route::post('permissions/assign-to-role', [\App\Http\Controllers\PermissionController::class, 'assignToRole']);
    Route::post('permissions/remove-from-role', [\App\Http\Controllers\PermissionController::class, 'removeFromRole']);
    Route::put('roles/{role}/permissions', [\App\Http\Controllers\RoleController::class, 'updatePermissions']);
    Route::post('roles/assign-to-user', [\App\Http\Controllers\RoleController::class, 'assignToUser']);
    Route::post('roles/remove-from-user', [\App\Http\Controllers\RoleController::class, 'removeFromUser']);
    Route::get('users/{userId}/roles', [\App\Http\Controllers\RoleController::class, 'getUserRoles']);

    // Stock Management Routes
    Route::get('stock/suppliers/{supplier}/summary', [\App\Http\Controllers\SupplierController::class, 'summary']);
    Route::apiResource('stock/suppliers', \App\Http\Controllers\SupplierController::class);
    // Ceylon ERP supplier directory (approved suppliers from the website): browse and add to this company's list.
    Route::get('stock/supplier-directory', [\App\Http\Controllers\SupplierDirectoryController::class, 'index'])->middleware('supplier.directory');
    Route::post('stock/supplier-directory/{id}/add', [\App\Http\Controllers\SupplierDirectoryController::class, 'add'])->whereNumber('id')->middleware('supplier.directory');
    // Goods in: the store keeper accepts GRNs into stock or sends them back to purchasing.
    Route::get('stock/goods-in', [\App\Http\Controllers\Api\Stock\StoreReceiptController::class, 'index']);
    Route::post('stock/goods-in/{grn}/accept', [\App\Http\Controllers\Api\Stock\StoreReceiptController::class, 'accept']);
    Route::post('stock/goods-in/{grn}/reject', [\App\Http\Controllers\Api\Stock\StoreReceiptController::class, 'reject']);
    // Outlet returns: leftovers and spoiled goods sent back by outlets, counted in by the store.
    Route::get('stock/outlet-returns', [\App\Http\Controllers\Api\Stock\OutletReturnController::class, 'index']);
    Route::post('stock/outlet-returns/{id}/receive', [\App\Http\Controllers\Api\Stock\OutletReturnController::class, 'receive'])->whereNumber('id');
    Route::apiResource('stock/inventory', \App\Http\Controllers\InventoryController::class);
    Route::get('stock/inventory-categories', [\App\Http\Controllers\InventoryCategoryController::class, 'index']);
    Route::post('stock/inventory-categories', [\App\Http\Controllers\InventoryCategoryController::class, 'store']);
    Route::apiResource('stock/transfers', \App\Http\Controllers\StockTransferController::class)->only(['index', 'store']);
    Route::get('stock/transfers/reference/{reference}', [\App\Http\Controllers\StockTransferController::class, 'detailsByReference']);

    // Outlets Management Routes
    Route::apiResource('outlets', \App\Http\Controllers\OutletController::class);
    Route::get('outlets/{outlet}/stock-report', [\App\Http\Controllers\OutletController::class, 'stockReport']);
    // One outlet at a glance in the ERP: details, business, stock, expenses, returns (same figures as its POS reports).
    Route::get('outlets/{outlet}/overview', [\App\Http\Controllers\OutletOverviewController::class, 'show'])->whereNumber('outlet')->middleware('throttle:120,1');
    // Cashiers at an outlet: each has a login and a counter with its own POS hardware.
    Route::get('outlets/{outlet}/cashiers', [\App\Http\Controllers\OutletCashierController::class, 'index'])->whereNumber('outlet');
    Route::post('outlets/{outlet}/cashiers', [\App\Http\Controllers\OutletCashierController::class, 'store'])->whereNumber('outlet');
    Route::put('outlets/{outlet}/cashiers/{cashier}', [\App\Http\Controllers\OutletCashierController::class, 'update'])->whereNumber(['outlet', 'cashier']);
    Route::delete('outlets/{outlet}/cashiers/{cashier}', [\App\Http\Controllers\OutletCashierController::class, 'destroy'])->whereNumber(['outlet', 'cashier']);
    // A new POS link for an outlet (the old link stops working).
    Route::post('outlets/{outlet}/pos-link', [\App\Http\Controllers\OutletController::class, 'newPosLink'])->whereNumber('outlet');
    // Outlet POS app (/outlet-pos): who is signed in, the dashboard, and bill search.
    Route::get('outlet-pos/session', [\App\Http\Controllers\OutletPosAppController::class, 'session']);
    Route::get('outlet-pos/dashboard', [\App\Http\Controllers\OutletPosAppController::class, 'dashboard']);
    Route::get('outlet-pos/bills', [\App\Http\Controllers\OutletPosAppController::class, 'bills']);
    Route::get('outlet-pos/customers', [\App\Http\Controllers\OutletPosCustomersController::class, 'index']);
    Route::post('outlet-pos/customers', [\App\Http\Controllers\OutletPosCustomersController::class, 'store'])->middleware('throttle:60,1');
    Route::get('outlet-pos/customers/{id}', [\App\Http\Controllers\OutletPosCustomersController::class, 'show'])->whereNumber('id');
    Route::patch('outlet-pos/customers/{id}', [\App\Http\Controllers\OutletPosCustomersController::class, 'update'])->whereNumber('id');
    Route::get('outlet-pos/bills/list', [\App\Http\Controllers\OutletPosBillsController::class, 'index']);
    Route::get('outlet-pos/bills/{id}', [\App\Http\Controllers\OutletPosBillsController::class, 'show'])->whereNumber('id');
    // Selling at the counter: items, prices and stock; saving a bill.
    Route::get('outlet-pos/catalog', [\App\Http\Controllers\OutletPosSaleController::class, 'catalog']);
    Route::get('outlet-pos/drawer', [\App\Http\Controllers\OutletPosDrawerController::class, 'show']);
    Route::get('outlet-pos/stock', [\App\Http\Controllers\OutletPosSaleController::class, 'stockList']);
    Route::post('outlet-pos/sell', [\App\Http\Controllers\OutletPosSaleController::class, 'sell'])->middleware('throttle:60,1');
    // Receiving stock sent from the factory.
    // Table bills: open a table, add rounds as guests order, pay at the end of the meal.
    Route::get('outlet-pos/tables', [\App\Http\Controllers\OutletPosTableController::class, 'index']);
    Route::post('outlet-pos/tables', [\App\Http\Controllers\OutletPosTableController::class, 'open'])->middleware('throttle:60,1');
    Route::patch('outlet-pos/tables/{id}', [\App\Http\Controllers\OutletPosTableController::class, 'update'])->whereNumber('id');
    Route::post('outlet-pos/tables/{id}/items', [\App\Http\Controllers\OutletPosTableController::class, 'addItems'])->whereNumber('id')->middleware('throttle:120,1');
    Route::post('outlet-pos/tables/{id}/lines/{line}/void', [\App\Http\Controllers\OutletPosTableController::class, 'voidLine'])->whereNumber('id')->whereNumber('line');
    Route::post('outlet-pos/tables/{id}/cancel', [\App\Http\Controllers\OutletPosTableController::class, 'cancel'])->whereNumber('id');
    Route::post('outlet-pos/tables/{id}/settle', [\App\Http\Controllers\OutletPosTableController::class, 'settle'])->whereNumber('id')->middleware('throttle:60,1');

    Route::get('outlet-pos/transfers', [\App\Http\Controllers\OutletPosReceivingController::class, 'index']);
    Route::post('outlet-pos/transfers/{reference}/accept', [\App\Http\Controllers\OutletPosReceivingController::class, 'accept'])->where('reference', '[A-Za-z0-9_-]{1,64}');
    Route::post('outlet-pos/transfers/{reference}/send-back', [\App\Http\Controllers\OutletPosReceivingController::class, 'sendBack'])->where('reference', '[A-Za-z0-9_-]{1,64}');
    // Returning leftovers (and expired or damaged goods) to the factory.
    // Reports: sales (overview, daily, items, categories, hours, cashiers, payments).
    Route::get('outlet-pos/reports/sales', [\App\Http\Controllers\OutletPosReportsController::class, 'sales'])->middleware('throttle:60,1');
    // Reports: stock (on hand, movement, received, returns, reorder, slow movers).
    Route::get('outlet-pos/reports/stock', [\App\Http\Controllers\OutletPosStockReportsController::class, 'index'])->middleware('throttle:60,1');
    // Reports: cash & expenses (overview, daily, drawer cash-ups, expenses, monthly bills, handovers).
    Route::get('outlet-pos/reports/cash', [\App\Http\Controllers\OutletPosCashReportsController::class, 'index'])->middleware('throttle:60,1');
    // Reports: returns & waste (overview, returns, waste, items, delivery issues, voids & free items).
    Route::get('outlet-pos/reports/returns', [\App\Http\Controllers\OutletPosWasteReportsController::class, 'index'])->middleware('throttle:60,1');
    // Reports: the outlet balance sheet (what it holds and owes at the end of a day).
    Route::get('outlet-pos/reports/balance', [\App\Http\Controllers\OutletPosBalanceSheetController::class, 'index'])->middleware('throttle:60,1');
    // Reports: the outlet profit & loss for a period.
    Route::get('outlet-pos/reports/profit-loss', [\App\Http\Controllers\OutletPosProfitLossController::class, 'index'])->middleware('throttle:60,1');
    // Counters & cashiers: everyone can look; only the outlet's own login can change them.
    Route::get('outlet-pos/counters', [\App\Http\Controllers\OutletPosCountersController::class, 'index']);
    Route::post('outlet-pos/counters', [\App\Http\Controllers\OutletPosCountersController::class, 'store'])->middleware('throttle:30,1');
    Route::put('outlet-pos/counters/{id}', [\App\Http\Controllers\OutletPosCountersController::class, 'update'])->whereNumber('id')->middleware('throttle:60,1');
    Route::delete('outlet-pos/counters/{id}', [\App\Http\Controllers\OutletPosCountersController::class, 'destroy'])->whereNumber('id');
    Route::post('outlet-pos/counters/{id}/sign-out', [\App\Http\Controllers\OutletPosCountersController::class, 'signOut'])->whereNumber('id');
    // Outlet expenses: rent, electricity and other running costs.
    Route::get('outlet-pos/expenses', [\App\Http\Controllers\OutletPosExpensesController::class, 'index']);
    Route::post('outlet-pos/expenses', [\App\Http\Controllers\OutletPosExpensesController::class, 'store'])->middleware('throttle:30,1');
    Route::post('outlet-pos/expenses/{id}/void', [\App\Http\Controllers\OutletPosExpensesController::class, 'void'])->whereNumber('id');
    Route::get('outlet-pos/returns', [\App\Http\Controllers\OutletPosReturnsController::class, 'index']);
    Route::post('outlet-pos/returns', [\App\Http\Controllers\OutletPosReturnsController::class, 'store'])->middleware('throttle:30,1');
    Route::post('outlet-pos/returns/{id}/cancel', [\App\Http\Controllers\OutletPosReturnsController::class, 'cancel'])->whereNumber('id');
    Route::get('orders',[\App\Http\Controllers\OrderController::class, 'index']);
    Route::post('orders', [\App\Http\Controllers\OrderController::class, 'store']);
    Route::post('orders/{orderId}/accept', [\App\Http\Controllers\OrderController::class, 'acceptOrder']);
    Route::post('orders/{orderId}/reject', [\App\Http\Controllers\OrderController::class, 'rejectOrder']);
    Route::delete('orders/{orderId}', [\App\Http\Controllers\OrderController::class, 'destroy']);
    Route::post('orders/{orderId}/create-do', [\App\Http\Controllers\OrderController::class, 'createDoFromOrder']);
    Route::post('orders/{orderId}/create-invoice', [\App\Http\Controllers\OrderController::class, 'createInvoiceFromOrder']);
    Route::get('outlet-pos/me', [\App\Http\Controllers\OutletPosController::class, 'me']);
    Route::get('outlet-pos/sales', [\App\Http\Controllers\OutletPosController::class, 'index']);
    Route::post('outlet-pos/sales', [\App\Http\Controllers\OutletPosController::class, 'store']);
    Route::post('outlet-pos/orders/{orderId}/accept', [\App\Http\Controllers\OutletPosController::class, 'acceptOrder']);
    Route::post('outlet-pos/orders/{orderId}/reject', [\App\Http\Controllers\OutletPosController::class, 'rejectOrder']);
    Route::post('outlet-pos/orders/{orderId}/create-do', [\App\Http\Controllers\OutletPosController::class, 'createDoFromOrder']);
    Route::post('outlet-pos/orders/{orderId}/create-invoice', [\App\Http\Controllers\OutletPosController::class, 'createInvoiceFromOrder']);
    Route::post('outlet-pos/cash-drawer-balance', [\App\Http\Controllers\OutletPosController::class, 'setCashDrawerBalance']);
    Route::get('outlet-pos/cash-drawer-status', [\App\Http\Controllers\OutletPosController::class, 'cashDrawerStatus']);
    Route::post('outlet-pos/cash-drawer-open', [\App\Http\Controllers\OutletPosController::class, 'openCashDrawer']);
    Route::post('outlet-pos/cash-drawer-close', [\App\Http\Controllers\OutletPosController::class, 'closeCashDrawer']);
    Route::get('outlet-pos/cash-drawer-balance-sheet', [\App\Http\Controllers\OutletPosController::class, 'cashDrawerBalanceSheet']);
    Route::get('outlet-pos/cash-drawer-transactions', [\App\Http\Controllers\OutletPosController::class, 'cashDrawerTransactionRecords']);
    Route::get('outlet-pos/loyalty-customers', [\App\Http\Controllers\OutletPosController::class, 'loyaltyCustomers']);
    Route::post('outlet-pos/loyalty-customers', [\App\Http\Controllers\OutletPosController::class, 'storeLoyaltyCustomer']);
    Route::get('outlet-pos/sales-summary', [\App\Http\Controllers\OutletPosController::class, 'summary']);
    Route::get('outlet-pos/outlets/{outlet}/sales-report', [\App\Http\Controllers\OutletPosController::class, 'outletSalesReport']);

    // Purchasing Routes
    // Route::apiResource('purchasing/purchase-orders', PurchaseOrderController::class);
    Route::get('purchasing/purchase-orders/{purchaseOrder}/print', [\App\Http\Controllers\Api\Purchasing\PurchaseOrderController::class, 'printPdf']);
    Route::apiResource('purchasing/purchase-orders', \App\Http\Controllers\Api\Purchasing\PurchaseOrderController::class);
    Route::post('purchasing/grn/{grn}/payment', [GRNController::class, 'recordPayment']);
    // Goods received without a purchase order (a direct purchase).
    Route::post('purchasing/grn/direct', [GRNController::class, 'storeDirect']);
    // GRN payments wait here until the main account approves them; money leaves only on approval.
    Route::get('accounts/reports/profit-loss', [\App\Http\Controllers\Api\Accounts\ProfitAndLossController::class, 'show']);
    Route::get('accounts/bank-reconciliation/accounts', [\App\Http\Controllers\Api\Accounts\BankReconciliationController::class, 'accounts']);
    Route::get('accounts/bank-reconciliation/{account}', [\App\Http\Controllers\Api\Accounts\BankReconciliationController::class, 'workspace'])->whereNumber('account');
    Route::post('accounts/bank-reconciliation/{account}', [\App\Http\Controllers\Api\Accounts\BankReconciliationController::class, 'complete'])->whereNumber('account');
    Route::post('accounts/bank-reconciliation/{account}/undo', [\App\Http\Controllers\Api\Accounts\BankReconciliationController::class, 'undo'])->whereNumber('account');
    Route::get('accounts/reports/production-cost', [\App\Http\Controllers\Api\Accounts\ProductProfitabilityController::class, 'productionCost']);
    Route::get('accounts/reports/product-margin', [\App\Http\Controllers\Api\Accounts\ProductProfitabilityController::class, 'grossMargin']);
    Route::get('accounts/reports/aged-receivables', [\App\Http\Controllers\Api\Accounts\AgedBalancesController::class, 'receivables']);
    Route::get('accounts/reports/aged-payables', [\App\Http\Controllers\Api\Accounts\AgedBalancesController::class, 'payables']);
    Route::get('accounts/reports/exceptions', [\App\Http\Controllers\Api\Accounts\ExceptionsReportController::class, 'show']);
    // General ledger
    Route::get('company-letterhead', [\App\Http\Controllers\CompanyController::class, 'letterhead']);
    // Internal messages
    Route::get('messages/users', [\App\Http\Controllers\Api\MessageController::class, 'users']);
    Route::get('messages/unread', [\App\Http\Controllers\Api\MessageController::class, 'unread']);
    Route::get('messages/conversations', [\App\Http\Controllers\Api\MessageController::class, 'conversations']);
    Route::post('messages/conversations', [\App\Http\Controllers\Api\MessageController::class, 'start'])->middleware('throttle:30,1');
    Route::get('messages/conversations/{id}', [\App\Http\Controllers\Api\MessageController::class, 'show'])->whereNumber('id');
    Route::post('messages/conversations/{id}', [\App\Http\Controllers\Api\MessageController::class, 'send'])->whereNumber('id')->middleware('throttle:60,1');
    Route::post('messages/conversations/{id}/read', [\App\Http\Controllers\Api\MessageController::class, 'markRead'])->whereNumber('id');
    Route::post('messages/conversations/{id}/people', [\App\Http\Controllers\Api\MessageController::class, 'addPeople'])->whereNumber('id');
    Route::delete('messages/conversations/{id}/people/{userId}', [\App\Http\Controllers\Api\MessageController::class, 'removePerson'])->whereNumber('id')->whereNumber('userId');
    Route::put('messages/conversations/{id}', [\App\Http\Controllers\Api\MessageController::class, 'rename'])->whereNumber('id');
    Route::put('messages/{messageId}', [\App\Http\Controllers\Api\MessageController::class, 'edit'])->whereNumber('messageId');
    Route::delete('messages/{messageId}', [\App\Http\Controllers\Api\MessageController::class, 'destroy'])->whereNumber('messageId');

    // Notifications for the signed-in user's job role
    Route::get('notifications', [\App\Http\Controllers\Api\NotificationController::class, 'index']);
    Route::get('notifications/count', [\App\Http\Controllers\Api\NotificationController::class, 'count']);
    Route::post('notifications/read', [\App\Http\Controllers\Api\NotificationController::class, 'markRead']);
    Route::post('notifications/read-all', [\App\Http\Controllers\Api\NotificationController::class, 'markAllRead']);
    Route::post('notifications/dismiss', [\App\Http\Controllers\Api\NotificationController::class, 'dismiss']);
    Route::post('notifications/restore', [\App\Http\Controllers\Api\NotificationController::class, 'restore']);
    Route::get('ledger/trial-balance', [\App\Http\Controllers\Api\Accounts\LedgerController::class, 'trialBalance']);
    Route::get('ledger/vat-return', [\App\Http\Controllers\Api\Accounts\LedgerController::class, 'vatReturn']);
    Route::get('ledger/accounts', [\App\Http\Controllers\Api\Accounts\LedgerController::class, 'accounts']);
    Route::post('ledger/accounts', [\App\Http\Controllers\Api\Accounts\LedgerController::class, 'storeAccount']);
    Route::put('ledger/accounts/{id}', [\App\Http\Controllers\Api\Accounts\LedgerController::class, 'updateAccount'])->whereNumber('id');
    Route::get('ledger/accounts/{id}/lines', [\App\Http\Controllers\Api\Accounts\LedgerController::class, 'accountLines'])->whereNumber('id');
    Route::get('ledger/journals', [\App\Http\Controllers\Api\Accounts\LedgerController::class, 'journals']);
    Route::post('ledger/journals', [\App\Http\Controllers\Api\Accounts\LedgerController::class, 'storeJournal']);
    Route::get('ledger/journals/{id}', [\App\Http\Controllers\Api\Accounts\LedgerController::class, 'journal'])->whereNumber('id');
    Route::post('ledger/journals/{id}/reverse', [\App\Http\Controllers\Api\Accounts\LedgerController::class, 'reverseJournal'])->whereNumber('id');
    Route::post('ledger/sync', [\App\Http\Controllers\Api\Accounts\LedgerController::class, 'sync']);
    Route::get('ledger/periods', [\App\Http\Controllers\Api\Accounts\LedgerController::class, 'periods']);
    Route::post('ledger/periods', [\App\Http\Controllers\Api\Accounts\LedgerController::class, 'setPeriod']);
    Route::get('accounts/grn-payment-approvals',[\App\Http\Controllers\Api\Accounts\GrnPaymentApprovalController::class, 'index']);
    Route::post('accounts/grn-payment-approvals/{grnPayment}/approve', [\App\Http\Controllers\Api\Accounts\GrnPaymentApprovalController::class, 'approve']);
    Route::post('accounts/grn-payment-approvals/{grnPayment}/reject', [\App\Http\Controllers\Api\Accounts\GrnPaymentApprovalController::class, 'reject']);
    Route::apiResource('purchasing/grn', \App\Http\Controllers\Api\Purchasing\GRNController::class);

    // Production - Formula Management (BOM)
    Route::get('production/products', [\App\Http\Controllers\Production\BomController::class, 'products']);
    Route::post('production/products', [\App\Http\Controllers\Production\BomController::class, 'storeProduct']);
    Route::delete('production/products/{product}', [\App\Http\Controllers\Production\BomController::class, 'destroyProduct']);
    Route::get('production/raw-materials', [\App\Http\Controllers\Production\BomController::class, 'rawMaterials']);
    Route::post('production/raw-materials', [\App\Http\Controllers\Production\BomController::class, 'storeRawMaterial']);
    Route::delete('production/raw-materials/{rawMaterial}', [\App\Http\Controllers\Production\BomController::class, 'destroyRawMaterial']);
    Route::get('production/boms', [\App\Http\Controllers\Production\BomController::class, 'boms']);
    Route::post('production/boms', [\App\Http\Controllers\Production\BomController::class, 'storeBom']);
    Route::get('production/boms/{bomId}', [\App\Http\Controllers\Production\BomController::class, 'showBom']);
    Route::delete('production/boms/{bomId}', [\App\Http\Controllers\Production\BomController::class, 'destroyBom'])->whereNumber('bomId');
    Route::post('production/boms/calculate-materials', [\App\Http\Controllers\Production\BomController::class, 'calculateMaterials']);
    Route::post('production/orders/start', [\App\Http\Controllers\Production\BomController::class, 'startProduction']);
    Route::get('production/plans', [\App\Http\Controllers\Production\ProductionPlanningController::class, 'index']);
    Route::post('production/plans', [\App\Http\Controllers\Production\ProductionPlanningController::class, 'store']);
    Route::put('production/plans/{id}', [\App\Http\Controllers\Production\ProductionPlanningController::class, 'update']);
    Route::delete('production/plans/{id}', [\App\Http\Controllers\Production\ProductionPlanningController::class, 'destroy']);
    Route::post('production/plans/{id}/create-order', [\App\Http\Controllers\Production\ProductionPlanningController::class, 'createOrder']);
    Route::get('production/execution/queue', [\App\Http\Controllers\Production\ProductionExecutionController::class, 'queue']);
    Route::get('production/execution/active-batches', [\App\Http\Controllers\Production\ProductionExecutionController::class, 'activeBatches']);
    Route::get('production/execution/batch-history', [\App\Http\Controllers\Production\ProductionExecutionController::class, 'batchHistory']);
    Route::post('production/execution/start-batch', [\App\Http\Controllers\Production\ProductionExecutionController::class, 'startBatch']);
    Route::put('production/execution/batches/{id}', [\App\Http\Controllers\Production\ProductionExecutionController::class, 'updateBatch']);
    Route::get('production/qc-inspections', [\App\Http\Controllers\Production\QualityControlController::class, 'index']);
    Route::post('production/qc-inspections', [\App\Http\Controllers\Production\QualityControlController::class, 'store']);
    Route::put('production/qc-inspections/{id}', [\App\Http\Controllers\Production\QualityControlController::class, 'update']);
    Route::delete('production/qc-inspections/{id}', [\App\Http\Controllers\Production\QualityControlController::class, 'destroy']);
    Route::get('production/packaging/approved-qc-batches', [\App\Http\Controllers\Production\PackagingManagementController::class, 'approvedQcBatches']);
    Route::post('production/packaging/transfer-qc-balance', [\App\Http\Controllers\Production\PackagingManagementController::class, 'transferQcBalance']);
    Route::get('production/packaging/batches', [\App\Http\Controllers\Production\PackagingManagementController::class, 'index']);
    Route::post('production/packaging/batches', [\App\Http\Controllers\Production\PackagingManagementController::class, 'store']);
    Route::put('production/packaging/batches/{id}', [\App\Http\Controllers\Production\PackagingManagementController::class, 'update']);
    Route::delete('production/packaging/batches/{id}', [\App\Http\Controllers\Production\PackagingManagementController::class, 'destroy']);

    // Vehicle Loading Routes
    Route::apiResource('vehicle-loading/vehicles', \App\Http\Controllers\VehicleController::class);
    Route::apiResource('vehicle-loading/routes', \App\Http\Controllers\RouteController::class);
    Route::apiResource('vehicle-loading/loads', LoadController::class);
    Route::post('vehicle-loading/loads/{load}/routes', [LoadController::class, 'addRoute']);
    Route::delete('vehicle-loading/loads/{load}/routes/{loadRoute}', [LoadController::class, 'removeRoute']);
    Route::post('vehicle-loading/loads/{load}/complete', [LoadController::class, 'complete']);
    Route::get('vehicle-loading/loads/{load}/delivery-summary', [LoadController::class, 'deliverySummary']);
    Route::get('vehicle-loading/loads/{load}/expenses', [LoadExpenseController::class, 'index']);
    Route::post('vehicle-loading/loads/{load}/expenses', [LoadExpenseController::class, 'store']);
    Route::apiResource('vehicle-loading/load-items', \App\Http\Controllers\LoadItemController::class);
    Route::post('vehicle-loading/load-items/upload-csv', [\App\Http\Controllers\LoadItemController::class, 'uploadCsv']);

    // Distribution Routes
    Route::apiResource('distribution/customers', \App\Http\Controllers\DistributionCustomerController::class);
    Route::apiResource('distribution/dos', \App\Http\Controllers\DistributionDoController::class)->only(['index', 'store', 'show']);
    Route::get('distribution/dos/{do}/receipt', [\App\Http\Controllers\DistributionDoController::class, 'receipt']);
    Route::get('distribution/invoices/{invoice}/receipt', [\App\Http\Controllers\DistributionInvoiceController::class, 'receipt']);
    Route::apiResource('distribution/invoices', \App\Http\Controllers\DistributionInvoiceController::class);
    Route::apiResource('distribution/returns', \App\Http\Controllers\DistributionReturnController::class);
    Route::get('distribution/payments/pending-bank-transfers', [\App\Http\Controllers\DistributionPaymentController::class, 'pendingBankTransfers']);
    Route::post('distribution/payments/{id}/accept-main-account', [\App\Http\Controllers\DistributionPaymentController::class, 'acceptPendingBankTransfer']);
    Route::post('distribution/payments/{id}/reject-main-account', [\App\Http\Controllers\DistributionPaymentController::class, 'rejectPendingBankTransfer']);
    Route::post('distribution/payments/bulk', [\App\Http\Controllers\DistributionPaymentController::class, 'bulkStore']);
    Route::apiResource('distribution/payments', \App\Http\Controllers\DistributionPaymentController::class);
    Route::get('distribution/live-locations', [\App\Http\Controllers\DistributionLiveLocationController::class, 'index']);
    Route::post('distribution/live-locations/ping', [\App\Http\Controllers\DistributionLiveLocationController::class, 'ping']);

    // Dashboard widget visibility permissions
    Route::get('dashboard/widgets/me', [\App\Http\Controllers\DashboardWidgetPermissionController::class, 'me']);
    Route::put('dashboard/widgets/me', [\App\Http\Controllers\DashboardWidgetPermissionController::class, 'updateMe']);
    Route::get('dashboard/widgets/users', [\App\Http\Controllers\DashboardWidgetPermissionController::class, 'users']);
    Route::get('dashboard/widgets/users/{userId}', [\App\Http\Controllers\DashboardWidgetPermissionController::class, 'show']);
    Route::put('dashboard/widgets/users/{userId}', [\App\Http\Controllers\DashboardWidgetPermissionController::class, 'update']);

    // AI Assistant
    Route::post('assistant/query', [\App\Http\Controllers\AssistantController::class, 'query'])->middleware('throttle:assistant');
});