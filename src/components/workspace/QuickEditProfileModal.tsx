import { useEffect, useState, type FormEvent } from 'react';
import { Building2, CalendarClock, CheckCircle2, Landmark, Plus, Trash2, X } from 'lucide-react';
import type {
  BankingMode,
  CompanyReceivable,
  CompanyRecord,
  CompanyRecordPatch,
  CompanyVariablePayable,
  Locale,
} from '../../types/seola';
import { formatOmr } from '../../engine/seolaMath';

export type QuickEditSection = 'payroll_fixed' | 'suppliers_receivables' | 'banking_guardrails';

interface QuickEditProfileModalProps {
  locale: Locale;
  isOpen: boolean;
  initialSection: QuickEditSection;
  record: CompanyRecord;
  onClose: () => void;
  onSavePatch: (patch: CompanyRecordPatch) => Promise<void>;
}

export function QuickEditProfileModal({
  locale,
  isOpen,
  initialSection,
  record,
  onClose,
  onSavePatch,
}: QuickEditProfileModalProps) {
  const isAr = locale === 'ar';
  const [section, setSection] = useState<QuickEditSection>(initialSection);
  const [isSaving, setIsSaving] = useState(false);

  // Module 2 & 3
  const [employeeCount, setEmployeeCount] = useState(String(record.employeeCount));
  const [monthlyPayroll, setMonthlyPayroll] = useState(String(record.monthlyPayrollOMR));
  const [payrollDay, setPayrollDay] = useState(String(record.payrollDayOfMonth));
  const [monthlyRent, setMonthlyRent] = useState(String(record.monthlyRentOMR));
  const [utilitiesFixed, setUtilitiesFixed] = useState(String(record.utilitiesAndFixedOMR));

  // Module 4 & 5
  const [suppliers, setSuppliers] = useState<CompanyVariablePayable[]>(record.variablePayables);
  const [receivables, setReceivables] = useState<CompanyReceivable[]>(record.receivables);
  const [newClientName, setNewClientName] = useState('');
  const [newClientAmount, setNewClientAmount] = useState('');
  const [newClientExpectedDate, setNewClientExpectedDate] = useState(() =>
    new Date(Date.now() + 7 * 86400000).toISOString().slice(0, 10)
  );

  // Module 1 & 6
  const [bankingMode, setBankingMode] = useState<BankingMode>(record.bankingMode);
  const [maxAutoLoan, setMaxAutoLoan] = useState(String(record.maxAutoLoanOMR));

  useEffect(() => {
    if (!isOpen) return;
    setSection(initialSection);
    setEmployeeCount(String(record.employeeCount));
    setMonthlyPayroll(String(record.monthlyPayrollOMR));
    setPayrollDay(String(record.payrollDayOfMonth));
    setMonthlyRent(String(record.monthlyRentOMR));
    setUtilitiesFixed(String(record.utilitiesAndFixedOMR));
    setSuppliers(record.variablePayables);
    setReceivables(record.receivables);
    setBankingMode(record.bankingMode);
    setMaxAutoLoan(String(record.maxAutoLoanOMR));
    setNewClientName('');
    setNewClientAmount('');
  }, [isOpen, initialSection, record]);

  if (!isOpen) return null;

  const computeExpectedDays = (isoDate: string): number => {
    const parsedMs = new Date(`${isoDate}T00:00:00Z`).getTime();
    if (!Number.isFinite(parsedMs)) return 7;
    const todayIso = new Date().toISOString().slice(0, 10);
    const todayMs = new Date(`${todayIso}T00:00:00Z`).getTime();
    return Math.max(0, Math.round((parsedMs - todayMs) / 86400000));
  };

  const handleAddReceivableRow = () => {
    const amt = Number(newClientAmount);
    if (!Number.isFinite(amt) || amt <= 0) return;
    const label = newClientName.trim() || (isAr ? 'فاتورة عميل مضافة' : 'Added Client Invoice');
    setReceivables((prev) => [
      {
        id: `INV-EDIT-${Date.now().toString(36).toUpperCase()}`,
        clientName: label,
        clientNameEn: label,
        amountOMR: Math.round(amt * 1000) / 1000,
        dueInDays: -3,
        expectedSettlementDate: newClientExpectedDate || undefined,
        expectedDaysFromNow: newClientExpectedDate ? computeExpectedDays(newClientExpectedDate) : undefined,
        isVip: false,
        status: 'OVERDUE',
        nboPaymentLink: `https://pay.nbo.om/sme/${Date.now().toString(36).toUpperCase()}`,
      },
      ...prev,
    ]);
    setNewClientName('');
    setNewClientAmount('');
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setIsSaving(true);
    const patch: CompanyRecordPatch = {
      employeeCount: Math.max(1, Math.round(Number(employeeCount) || record.employeeCount)),
      monthlyPayrollOMR: Math.max(0, Number(monthlyPayroll) || 0),
      payrollDayOfMonth: Math.min(31, Math.max(1, Math.round(Number(payrollDay) || 28))),
      monthlyRentOMR: Math.max(0, Number(monthlyRent) || 0),
      utilitiesAndFixedOMR: Math.max(0, Number(utilitiesFixed) || 0),
      replaceSuppliers: suppliers,
      replaceReceivables: receivables,
      bankingMode,
      maxAutoLoanOMR: Math.max(500, Number(maxAutoLoan) || record.maxAutoLoanOMR),
    };
    await onSavePatch(patch);
    setIsSaving(false);
    onClose();
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={isAr ? 'تعديل سريع لبيانات المنشأة' : 'Quick Edit Company Profile'}
      data-testid="quick-edit-profile-modal"
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-[#061124]/60 backdrop-blur-sm"
    >
      <div className="w-full max-w-2xl rounded-[28px] bg-white dark:bg-[#0C1D3A] border border-blue-100 dark:border-blue-900/60 shadow-2xl overflow-hidden flex flex-col max-h-[88dvh]">
        <div className="px-5 py-4 border-b border-slate-100 dark:border-white/10 flex items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-extrabold text-[#0A192F] dark:text-white">
              {isAr ? 'تعديل سريع لبيانات الشركة الموحدة' : 'Quick Edit Unified Company Profile'}
            </h2>
            <p className="text-xs text-[#64748B] dark:text-slate-400 mt-0.5">
              {record.companyName} · CR {record.crNumber}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={isAr ? 'إغلاق' : 'Close'}
            className="w-8 h-8 rounded-xl border border-slate-200 dark:border-white/15 flex items-center justify-center text-[#334155] dark:text-slate-300 hover:border-[#D91E2A] hover:text-[#D91E2A] cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Section Tabs */}
        <div className="px-5 pt-3 flex flex-wrap gap-2 border-b border-slate-100 dark:border-white/10 pb-3 bg-[#F4F7FB] dark:bg-[#061124]">
          <button
            type="button"
            onClick={() => setSection('payroll_fixed')}
            data-testid="quick-edit-tab-payroll"
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-bold transition-colors cursor-pointer ${
              section === 'payroll_fixed'
                ? 'bg-[#0F52BA] text-white'
                : 'bg-white dark:bg-[#0C1D3A] text-[#334155] dark:text-slate-300 border border-slate-200 dark:border-white/15'
            }`}
          >
            <CalendarClock className="w-3.5 h-3.5" />
            <span>{isAr ? 'الرواتب والالتزامات الثابتة' : 'Payroll & Fixed'}</span>
          </button>
          <button
            type="button"
            onClick={() => setSection('suppliers_receivables')}
            data-testid="quick-edit-tab-receivables"
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-bold transition-colors cursor-pointer ${
              section === 'suppliers_receivables'
                ? 'bg-[#0F52BA] text-white'
                : 'bg-white dark:bg-[#0C1D3A] text-[#334155] dark:text-slate-300 border border-slate-200 dark:border-white/15'
            }`}
          >
            <Building2 className="w-3.5 h-3.5" />
            <span>{isAr ? 'فواتير العملاء والموردون' : 'Invoices & Suppliers'}</span>
          </button>
          <button
            type="button"
            onClick={() => setSection('banking_guardrails')}
            data-testid="quick-edit-tab-guardrails"
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-bold transition-colors cursor-pointer ${
              section === 'banking_guardrails'
                ? 'bg-[#0F52BA] text-white'
                : 'bg-white dark:bg-[#0C1D3A] text-[#334155] dark:text-slate-300 border border-slate-200 dark:border-white/15'
            }`}
          >
            <Landmark className="w-3.5 h-3.5" />
            <span>{isAr ? 'التمويل وضوابط الوكيل' : 'Banking & Guardrails'}</span>
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-5 space-y-4 overflow-y-auto scrollbar-none flex-1">
          {section === 'payroll_fixed' && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
              <div>
                <label className="block text-xs font-bold text-[#334155] dark:text-slate-300 mb-1">
                  {isAr ? 'عدد الموظفين (WPS)' : 'Employees (WPS)'}
                </label>
                <input
                  type="number"
                  min={1}
                  value={employeeCount}
                  onChange={(e) => setEmployeeCount(e.target.value)}
                  data-testid="quick-edit-employee-count"
                  className="w-full rounded-xl px-3 py-2 bg-[#F4F7FB] dark:bg-[#061124] border border-slate-200 dark:border-white/15 text-sm font-mono font-bold"
                />
              </div>
              <div>
                <label className="block text-xs font-bold text-[#334155] dark:text-slate-300 mb-1">
                  {isAr ? 'إجمالي الرواتب الشهرية (OMR)' : 'Monthly WPS Payroll (OMR)'}
                </label>
                <input
                  type="number"
                  step="0.001"
                  min={0}
                  value={monthlyPayroll}
                  onChange={(e) => setMonthlyPayroll(e.target.value)}
                  data-testid="quick-edit-monthly-payroll"
                  className="w-full rounded-xl px-3 py-2 bg-[#F4F7FB] dark:bg-[#061124] border border-slate-200 dark:border-white/15 text-sm font-mono font-bold"
                />
              </div>
              <div>
                <label className="block text-xs font-bold text-[#334155] dark:text-slate-300 mb-1">
                  {isAr ? 'يوم صرف الرواتب شهرياً' : 'Payroll Day of Month'}
                </label>
                <input
                  type="number"
                  min={1}
                  max={31}
                  value={payrollDay}
                  onChange={(e) => setPayrollDay(e.target.value)}
                  className="w-full rounded-xl px-3 py-2 bg-[#F4F7FB] dark:bg-[#061124] border border-slate-200 dark:border-white/15 text-sm font-mono font-bold"
                />
              </div>
              <div>
                <label className="block text-xs font-bold text-[#334155] dark:text-slate-300 mb-1">
                  {isAr ? 'الإيجار الشهري الثابت (OMR)' : 'Monthly Rent (OMR)'}
                </label>
                <input
                  type="number"
                  step="0.001"
                  min={0}
                  value={monthlyRent}
                  onChange={(e) => setMonthlyRent(e.target.value)}
                  data-testid="quick-edit-monthly-rent"
                  className="w-full rounded-xl px-3 py-2 bg-[#F4F7FB] dark:bg-[#061124] border border-slate-200 dark:border-white/15 text-sm font-mono font-bold"
                />
              </div>
              <div className="sm:col-span-2">
                <label className="block text-xs font-bold text-[#334155] dark:text-slate-300 mb-1">
                  {isAr ? 'مصروفات ثابتة وتشغيلية أخرى (OMR)' : 'Utilities & Other Fixed Commitments (OMR)'}
                </label>
                <input
                  type="number"
                  step="0.001"
                  min={0}
                  value={utilitiesFixed}
                  onChange={(e) => setUtilitiesFixed(e.target.value)}
                  data-testid="quick-edit-utilities-fixed"
                  className="w-full rounded-xl px-3 py-2 bg-[#F4F7FB] dark:bg-[#061124] border border-slate-200 dark:border-white/15 text-sm font-mono font-bold"
                />
              </div>
            </div>
          )}

          {section === 'suppliers_receivables' && (
            <div className="space-y-4">
              <div>
                <h3 className="text-xs font-extrabold text-[#0A192F] dark:text-white mb-2">
                  {isAr ? 'فواتير العملاء المستحقة' : 'Client Receivables'}
                </h3>
                <div className="flex flex-col sm:flex-row gap-2 mb-2.5">
                  <input
                    type="text"
                    value={newClientName}
                    onChange={(e) => setNewClientName(e.target.value)}
                    placeholder={isAr ? 'اسم العميل (مثلاً: شركة التطوير)' : 'Client name'}
                    className="flex-1 rounded-xl px-3 py-2 bg-[#F4F7FB] dark:bg-[#061124] border border-slate-200 dark:border-white/15 text-xs font-bold"
                  />
                  <input
                    type="number"
                    step="0.001"
                    value={newClientAmount}
                    onChange={(e) => setNewClientAmount(e.target.value)}
                    placeholder="OMR"
                    className="w-28 rounded-xl px-3 py-2 bg-[#F4F7FB] dark:bg-[#061124] border border-slate-200 dark:border-white/15 text-xs font-mono font-bold"
                  />
                  <input
                    type="date"
                    value={newClientExpectedDate}
                    onChange={(e) => setNewClientExpectedDate(e.target.value)}
                    aria-label={isAr ? 'تاريخ توقع السداد' : 'Expected settlement date'}
                    className="rounded-xl px-2.5 py-2 bg-[#F4F7FB] dark:bg-[#061124] border border-slate-200 dark:border-white/15 text-xs font-mono font-bold"
                  />
                  <button
                    type="button"
                    onClick={handleAddReceivableRow}
                    className="inline-flex items-center justify-center gap-1 px-3 py-2 rounded-xl bg-[#008751] text-white text-xs font-extrabold cursor-pointer"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>{isAr ? 'إضافة فاتورة' : 'Add'}</span>
                  </button>
                </div>

                <div className="space-y-1.5 max-h-48 overflow-y-auto scrollbar-none">
                  {receivables.map((r) => (
                    <div
                      key={r.id}
                      className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 rounded-xl bg-[#F4F7FB] dark:bg-[#061124] border border-slate-200/80 dark:border-white/10 text-xs"
                    >
                      <span className="font-bold truncate max-w-[180px]">
                        {isAr ? r.clientName : r.clientNameEn || r.clientName}
                      </span>
                      <div className="flex items-center gap-2 shrink-0">
                        <input
                          type="date"
                          value={r.expectedSettlementDate || ''}
                          onChange={(e) => {
                            const val = e.target.value;
                            setReceivables((prev) =>
                              prev.map((x) =>
                                x.id === r.id
                                  ? {
                                      ...x,
                                      expectedSettlementDate: val || undefined,
                                      expectedDaysFromNow: val ? computeExpectedDays(val) : undefined,
                                    }
                                  : x
                              )
                            );
                          }}
                          aria-label={isAr ? 'تاريخ توقع السداد' : 'Expected settlement date'}
                          className="rounded-lg px-2 py-1 bg-white dark:bg-[#0C1D3A] border border-slate-200 dark:border-white/15 text-[10.5px] font-mono"
                        />
                        <span dir="ltr" className="font-mono font-black text-[#008751] dark:text-emerald-300">
                          {formatOmr(r.amountOMR)}
                        </span>
                        <button
                          type="button"
                          onClick={() => setReceivables((prev) => prev.filter((x) => x.id !== r.id))}
                          aria-label="Remove invoice"
                          className="text-slate-400 hover:text-[#D91E2A] cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              </div>

              <div>
                <h3 className="text-xs font-extrabold text-[#0A192F] dark:text-white mb-2">
                  {isAr ? 'مستحقات الموردين (مرونة التأجيل)' : 'Supplier Payables (Grace Period)'}
                </h3>
                <div className="space-y-1.5 max-h-36 overflow-y-auto scrollbar-none">
                  {suppliers.map((s) => (
                    <div
                      key={s.id}
                      className="flex items-center justify-between gap-2 px-3 py-2 rounded-xl bg-[#F4F7FB] dark:bg-[#061124] border border-slate-200/80 dark:border-white/10 text-xs"
                    >
                      <span className="font-bold truncate">
                        {isAr ? s.supplierName : s.supplierNameEn || s.supplierName}
                      </span>
                      <div className="flex items-center gap-2 shrink-0">
                        <span dir="ltr" className="font-mono font-bold">
                          {formatOmr(s.amountOMR)}
                        </span>
                        <button
                          type="button"
                          onClick={() =>
                            setSuppliers((prev) =>
                              prev.map((x) =>
                                x.id === s.id ? { ...x, isFlexible: !x.isFlexible } : x
                              )
                            )
                          }
                          className={`px-2 py-0.5 rounded-lg text-[10px] font-extrabold cursor-pointer ${
                            s.isFlexible
                              ? 'bg-[#ECFDF5] text-[#008751] border border-[#A7F3D0]'
                              : 'bg-slate-200 text-slate-600'
                          }`}
                        >
                          {s.isFlexible
                            ? isAr
                              ? 'مرن 7 أيام'
                              : 'Flexible 7d'
                            : isAr
                            ? 'ثابت'
                            : 'Fixed'}
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}

          {section === 'banking_guardrails' && (
            <div className="space-y-4">
              <div>
                <label className="block text-xs font-bold text-[#334155] dark:text-slate-300 mb-2">
                  {isAr ? 'نمط التمويل المصرفي (NBO / مُزن)' : 'Banking Mode (NBO / Muzn)'}
                </label>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => setBankingMode('NBO_CONVENTIONAL')}
                    className={`py-2.5 px-3 rounded-xl text-xs font-extrabold border cursor-pointer ${
                      bankingMode === 'NBO_CONVENTIONAL'
                        ? 'bg-[#0F52BA] text-white border-[#0F52BA]'
                        : 'bg-[#F4F7FB] dark:bg-[#061124] border-slate-200 dark:border-white/15'
                    }`}
                  >
                    {isAr ? 'تمويل NBO التقليدي' : 'Conventional NBO'}
                  </button>
                  <button
                    type="button"
                    onClick={() => setBankingMode('MUZN_ISLAMIC')}
                    className={`py-2.5 px-3 rounded-xl text-xs font-extrabold border cursor-pointer ${
                      bankingMode === 'MUZN_ISLAMIC'
                        ? 'bg-[#008751] text-white border-[#008751]'
                        : 'bg-[#F4F7FB] dark:bg-[#061124] border-slate-200 dark:border-white/15'
                    }`}
                  >
                    {isAr ? 'مرابحة إسلامية عبر مُزن' : 'Muzn Islamic Murabaha'}
                  </button>
                </div>
              </div>

              <div>
                <label className="block text-xs font-bold text-[#334155] dark:text-slate-300 mb-1">
                  {isAr ? 'سقف القرض التلقائي الأقصى (OMR)' : 'Max Auto-Loan Cap (OMR)'}
                </label>
                <input
                  type="number"
                  step="250"
                  min={500}
                  value={maxAutoLoan}
                  onChange={(e) => setMaxAutoLoan(e.target.value)}
                  className="w-full rounded-xl px-3 py-2 bg-[#F4F7FB] dark:bg-[#061124] border border-slate-200 dark:border-white/15 text-sm font-mono font-bold"
                />
              </div>
            </div>
          )}

          <div className="pt-3 border-t border-slate-100 dark:border-white/10 flex items-center justify-end gap-2">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 rounded-xl border border-slate-200 dark:border-white/15 text-xs font-bold text-[#334155] dark:text-slate-300 cursor-pointer"
            >
              {isAr ? 'إلغاء' : 'Cancel'}
            </button>
            <button
              type="submit"
              disabled={isSaving}
              data-testid="quick-edit-save-btn"
              className="inline-flex items-center gap-1.5 px-5 py-2.5 rounded-xl bg-[#0F52BA] hover:bg-[#0B4F9F] text-white text-xs font-extrabold cursor-pointer disabled:opacity-60"
            >
              <CheckCircle2 className="w-3.5 h-3.5" />
              <span>
                {isSaving
                  ? isAr
                    ? 'جاري الحفظ...'
                    : 'Saving...'
                  : isAr
                  ? 'حفظ وإعادة فحص السيولة'
                  : 'Save & Re-Run Monitor'}
              </span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
