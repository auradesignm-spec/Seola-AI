import { useRef, useState } from 'react';
import {
  FileSpreadsheet,
  Plus,
  Sparkles,
  UploadCloud,
  X,
} from 'lucide-react';
import type { CashflowItem, CashflowType, Locale } from '../../types/seola';
import { getCopy } from '../../data/i18n';

interface SmartInputModalProps {
  locale: Locale;
  companyId: string;
  isOpen: boolean;
  onClose: () => void;
  onAddItem: (item: Omit<CashflowItem, 'id'>) => Promise<void>;
}

export function SmartInputModal({
  locale,
  companyId,
  isOpen,
  onClose,
  onAddItem,
}: SmartInputModalProps) {
  const t = getCopy(locale).workspace.modal;
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [activeTab, setActiveTab] = useState<'invoice' | 'obligation'>('invoice');
  const [isSubmitting, setIsSubmitting] = useState(false);

  // Tab B: Fixed / Variable Obligation 3-field form
  const [obligationKind, setObligationKind] = useState<'FIXED_EXPENSE' | 'VARIABLE_EXPENSE'>(
    'FIXED_EXPENSE'
  );
  const [counterparty, setCounterparty] = useState('');
  const [amountOmr, setAmountOmr] = useState('');
  const [daysFromNow, setDaysFromNow] = useState('7');
  const [error, setError] = useState('');

  if (!isOpen) return null;

  const handleSimulateAiExtract = async () => {
    setIsSubmitting(true);
    await onAddItem({
      companyId,
      type: 'RECEIVABLE',
      counterpartyNameAr: 'شركة مسقط القابضة للتطوير (مستخلصة ذكياً)',
      counterpartyNameEn: 'Muscat Holding Development Co. (AI Extracted)',
      isVip: true,
      amountOmr: 1500.0,
      dueDate: new Date(Date.now() - 5 * 86400000).toISOString().slice(0, 10),
      daysFromNow: -5,
      status: 'OVERDUE',
      canDelayWithoutPenalty: false,
      nboPaymentLink: `https://pay.nbo.om/sme/AI-${Date.now().toString(36).slice(-4).toUpperCase()}`,
    });
    setIsSubmitting(false);
    onClose();
  };

  const handleFileUpload = async (files: FileList | null) => {
    if (!files || files.length === 0) return;
    const file = files[0];
    setIsSubmitting(true);
    await onAddItem({
      companyId,
      type: 'RECEIVABLE',
      counterpartyNameAr: `فاتورة عميل مستخرجة (${file.name})`,
      counterpartyNameEn: `Extracted Client Invoice (${file.name})`,
      isVip: false,
      amountOmr: 1500.0,
      dueDate: new Date(Date.now() - 4 * 86400000).toISOString().slice(0, 10),
      daysFromNow: -4,
      status: 'OVERDUE',
      canDelayWithoutPenalty: false,
      nboPaymentLink: `https://pay.nbo.om/sme/DOC-${Date.now().toString(36).slice(-4).toUpperCase()}`,
    });
    setIsSubmitting(false);
    onClose();
  };

  const handleSubmitObligation = async (e: React.FormEvent) => {
    e.preventDefault();
    const numericAmount = Number(amountOmr);
    const numericDays = Number(daysFromNow);
    if (!Number.isFinite(numericAmount) || numericAmount <= 0) {
      setError(t.validationErr);
      return;
    }
    setError('');
    setIsSubmitting(true);

    const type: CashflowType = obligationKind;
    const defaultLabelAr =
      obligationKind === 'FIXED_EXPENSE'
        ? 'التزام شهري ثابت (إيجار / تشغيل)'
        : 'التزام متغير (مورد / مواد)';
    const defaultLabelEn =
      obligationKind === 'FIXED_EXPENSE'
        ? 'Fixed Monthly Obligation (Rent / Ops)'
        : 'Variable Obligation (Supplier / Materials)';

    await onAddItem({
      companyId,
      type,
      counterpartyNameAr: counterparty.trim() || defaultLabelAr,
      counterpartyNameEn: counterparty.trim() || defaultLabelEn,
      isVip: false,
      amountOmr: Math.round(numericAmount * 1000) / 1000,
      dueDate: new Date(Date.now() + (Number.isFinite(numericDays) ? numericDays : 7) * 86400000)
        .toISOString()
        .slice(0, 10),
      daysFromNow: Number.isFinite(numericDays) ? numericDays : 7,
      status: 'PENDING',
      canDelayWithoutPenalty: obligationKind === 'VARIABLE_EXPENSE',
    });

    setIsSubmitting(false);
    setCounterparty('');
    setAmountOmr('');
    onClose();
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={t.title}
      data-testid="smart-input-modal"
      className="no-print fixed inset-0 z-50 flex items-center justify-center p-4 bg-[#061124]/60 backdrop-blur-sm"
    >
      <div className="w-full max-w-xl rounded-[28px] bg-white dark:bg-[#0C1D3A] border border-[#0F52BA]/20 dark:border-white/15 shadow-2xl p-6 space-y-5">
        <div className="flex items-start justify-between gap-3">
          <div>
            <h2 className="text-lg font-extrabold text-[#0A192F] dark:text-white">{t.title}</h2>
            <p className="text-xs text-[#334155] dark:text-slate-300 mt-1">{t.subtitle}</p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={t.closeBtn}
            className="w-9 h-9 rounded-xl bg-[#F4F7FB] dark:bg-[#061124] flex items-center justify-center text-[#334155] dark:text-slate-300 hover:text-[#0A192F] dark:hover:text-white cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* 2-Tab Switcher inside Modal */}
        <div className="grid grid-cols-2 gap-2 p-1 rounded-2xl bg-[#F4F7FB] dark:bg-[#061124] border border-slate-200 dark:border-white/10">
          <button
            type="button"
            onClick={() => setActiveTab('invoice')}
            data-testid="modal-tab-invoice"
            className={`py-2.5 px-3 rounded-xl text-xs font-extrabold transition-all cursor-pointer ${
              activeTab === 'invoice'
                ? 'bg-[#0F52BA] text-white shadow-sm'
                : 'text-[#334155] dark:text-slate-300'
            }`}
          >
            {t.tabInvoice}
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('obligation')}
            data-testid="modal-tab-obligation"
            className={`py-2.5 px-3 rounded-xl text-xs font-extrabold transition-all cursor-pointer ${
              activeTab === 'obligation'
                ? 'bg-[#0F52BA] text-white shadow-sm'
                : 'text-[#334155] dark:text-slate-300'
            }`}
          >
            {t.tabObligation}
          </button>
        </div>

        {activeTab === 'invoice' ? (
          <div className="space-y-4">
            <div
              role="button"
              tabIndex={0}
              onClick={() => fileInputRef.current?.click()}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') fileInputRef.current?.click();
              }}
              className="rounded-2xl border-2 border-dashed border-[#BFDBFE] dark:border-[#1D4ED8]/50 bg-[#EFF6FF]/60 dark:bg-[#061124]/60 p-6 text-center space-y-2 cursor-pointer hover:border-[#0F52BA] transition-colors"
            >
              <UploadCloud className="w-8 h-8 text-[#0F52BA] dark:text-blue-300 mx-auto" />
              <div className="text-sm font-extrabold text-[#0A192F] dark:text-white">
                {t.dropzoneTitle}
              </div>
              <p className="text-xs text-[#334155] dark:text-slate-300">{t.dropzoneHint}</p>
              <input
                ref={fileInputRef}
                type="file"
                accept=".pdf,.png,.jpg,.jpeg,.csv,.xlsx"
                onChange={(e) => handleFileUpload(e.target.files)}
                className="hidden"
              />
            </div>

            <button
              type="button"
              onClick={handleSimulateAiExtract}
              disabled={isSubmitting}
              data-testid="simulate-ai-invoice-btn"
              className="w-full py-3.5 px-5 rounded-2xl bg-[#008751] hover:bg-[#007043] disabled:opacity-70 text-white text-xs sm:text-sm font-extrabold flex items-center justify-center gap-2 shadow-lg shadow-emerald-900/20 cursor-pointer"
            >
              <Sparkles className="w-4 h-4 shrink-0" />
              <span>{t.aiExtractBtn}</span>
            </button>
          </div>
        ) : (
          <form onSubmit={handleSubmitObligation} className="space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <label className="block text-[11px] font-bold text-[#64748B] dark:text-slate-300 mb-1">
                  {t.fieldType}
                </label>
                <select
                  value={obligationKind}
                  onChange={(e) =>
                    setObligationKind(e.target.value as 'FIXED_EXPENSE' | 'VARIABLE_EXPENSE')
                  }
                  className="w-full rounded-xl px-3 py-2.5 bg-[#F4F7FB] dark:bg-[#061124] border border-slate-200 dark:border-white/15 text-xs font-bold text-[#0A192F] dark:text-white"
                >
                  <option value="FIXED_EXPENSE">{t.typeFixed}</option>
                  <option value="VARIABLE_EXPENSE">{t.typeVariable}</option>
                </select>
              </div>

              <div>
                <label className="block text-[11px] font-bold text-[#64748B] dark:text-slate-300 mb-1">
                  {t.fieldAmount}
                </label>
                <input
                  type="number"
                  step="0.001"
                  min="0.001"
                  value={amountOmr}
                  onChange={(e) => setAmountOmr(e.target.value)}
                  placeholder="750.000"
                  data-testid="modal-amount-input"
                  className="w-full rounded-xl px-3 py-2.5 bg-[#F4F7FB] dark:bg-[#061124] border border-slate-200 dark:border-white/15 text-xs font-mono text-[#0A192F] dark:text-white"
                />
              </div>

              <div>
                <label className="block text-[11px] font-bold text-[#64748B] dark:text-slate-300 mb-1">
                  {t.fieldDueDays}
                </label>
                <input
                  type="number"
                  min="0"
                  max="60"
                  value={daysFromNow}
                  onChange={(e) => setDaysFromNow(e.target.value)}
                  className="w-full rounded-xl px-3 py-2.5 bg-[#F4F7FB] dark:bg-[#061124] border border-slate-200 dark:border-white/15 text-xs font-mono text-[#0A192F] dark:text-white"
                />
              </div>
            </div>

            <div>
              <label className="block text-[11px] font-bold text-[#64748B] dark:text-slate-300 mb-1">
                {t.fieldDescription}
              </label>
              <input
                type="text"
                value={counterparty}
                onChange={(e) => setCounterparty(e.target.value)}
                placeholder={t.fieldDescriptionPlaceholder}
                className="w-full rounded-xl px-3 py-2.5 bg-[#F4F7FB] dark:bg-[#061124] border border-slate-200 dark:border-white/15 text-xs text-[#0A192F] dark:text-white"
              />
            </div>

            {error && <p className="text-xs font-bold text-[#D91E2A]">{error}</p>}

            <button
              type="submit"
              disabled={isSubmitting}
              data-testid="modal-submit-obligation-btn"
              className="w-full py-3.5 px-5 rounded-2xl bg-[#0F52BA] hover:bg-[#0B4F9F] disabled:opacity-70 text-white text-xs sm:text-sm font-extrabold flex items-center justify-center gap-2 shadow-lg shadow-blue-900/20 cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              <span>{t.submitObligationBtn}</span>
            </button>
          </form>
        )}

        <div className="pt-2 border-t border-slate-200 dark:border-white/10 flex items-center gap-2 text-[11px] text-[#64748B] dark:text-slate-400">
          <FileSpreadsheet className="w-3.5 h-3.5 text-[#0F52BA] dark:text-blue-300 shrink-0" />
          <span>{t.autoRecalcNote}</span>
        </div>
      </div>
    </div>
  );
}
