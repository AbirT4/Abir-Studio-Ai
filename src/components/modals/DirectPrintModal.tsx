import React, { useState } from 'react';
import { Download, FileDown, Printer, X } from 'lucide-react';
import { PrintJobPayload } from '../../types/studio';
import {
  CashMemoPrintableSheet,
  CvPrintableSheet,
} from '../print/PrintableTemplates';
import { downloadAutoPrintPdf } from '../../utils/directPrint';

interface DirectPrintModalProps {
  open: boolean;
  job: PrintJobPayload | null;
  onClose: () => void;
  onRetryDirectPrint: () => Promise<void>;
}

export const DirectPrintModal: React.FC<DirectPrintModalProps> = ({
  open,
  job,
  onClose,
  onRetryDirectPrint,
}) => {
  const [printing, setPrinting] = useState(false);

  if (!open || !job) return null;

  const isSheet = job.type === 'sheet-image';
  const title =
    job.type === 'sheet-image'
      ? job.title
      : job.type === 'cv-html'
      ? job.template === 'biodata'
        ? 'Marriage Biodata (A4)'
        : 'Curriculum Vitae (A4)'
      : `Cash Memo #${job.receipt.invoiceNo}`;

  const handleDirectPrintClick = async () => {
    setPrinting(true);
    try {
      await onRetryDirectPrint();
    } finally {
      setPrinting(false);
    }
  };

  const handleAutoPrintPdf = () => {
    if (job.type !== 'sheet-image') return;
    const safeName = job.title.toLowerCase().replace(/[^a-z0-9]+/g, '-');
    downloadAutoPrintPdf(job.dataUrl, job.pageSize, `${safeName}-print.pdf`);
  };

  const handleDownloadPng = () => {
    if (job.type !== 'sheet-image') return;
    const safeName = job.title.toLowerCase().replace(/[^a-z0-9]+/g, '-');
    const a = document.createElement('a');
    a.href = job.dataUrl;
    a.download = `${safeName}-300dpi.png`;
    a.click();
  };

  return (
    <div className="no-print fixed inset-0 z-50 flex items-center justify-center bg-slate-950/75 p-3 sm:p-5 backdrop-blur-xs">
      <div className="flex max-h-[92vh] w-full max-w-3xl flex-col overflow-hidden rounded-xl border border-slate-200 bg-white shadow-2xl dark:border-slate-700 dark:bg-slate-900">
        {/* Header */}
        <div className="flex items-center justify-between gap-3 border-b border-slate-200 px-4 py-3 dark:border-slate-800">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[#0F4C81] text-white">
              <Printer className="h-4 w-4 text-[#F4B400]" />
            </div>
            <div className="min-w-0">
              <h3 className="truncate text-sm font-semibold text-slate-900 dark:text-white">
                Direct Print Ready · {title}
              </h3>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                Press <kbd className="rounded border border-slate-300 bg-slate-100 px-1 py-0.5 font-mono text-[10px] font-semibold text-slate-800 dark:border-slate-600 dark:bg-slate-800 dark:text-slate-200">Ctrl + P</kbd> anytime or click Print Now below (prints only this page at 100% scale)
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 hover:text-slate-900 dark:hover:bg-slate-800 dark:hover:text-white cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Exact Printable Preview */}
        <div className="flex-1 overflow-auto bg-slate-100 p-4 dark:bg-slate-950">
          <div className="mx-auto flex justify-center">
            {job.type === 'sheet-image' && (
              <img
                src={job.dataUrl}
                alt={job.title}
                className="max-h-[60vh] w-auto rounded border border-slate-300 bg-white shadow-md dark:border-slate-700"
              />
            )}
            {job.type === 'cv-html' && (
              <div className="w-full max-w-[794px] rounded border border-slate-300 bg-white shadow-md">
                <CvPrintableSheet data={job.cvData} template={job.template} />
              </div>
            )}
            {job.type === 'receipt-html' && (
              <div className="w-full max-w-[540px] rounded border border-slate-300 bg-white shadow-md">
                <CashMemoPrintableSheet
                  receipt={job.receipt}
                  shopProfile={job.shopProfile}
                />
              </div>
            )}
          </div>
        </div>

        {/* Footer Actions */}
        <div className="flex flex-wrap items-center justify-between gap-2.5 border-t border-slate-200 bg-white px-4 py-3 dark:border-slate-800 dark:bg-slate-900">
          <span className="text-[11px] text-slate-500 dark:text-slate-400">
            {isSheet
              ? `${job.pageSize} · 300 DPI Exact Physical Size`
              : 'A4 Portrait · Clean Print Layout'}
          </span>

          <div className="flex flex-wrap items-center gap-2">
            {isSheet && (
              <>
                <button
                  type="button"
                  onClick={handleDownloadPng}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 cursor-pointer whitespace-nowrap"
                >
                  <Download className="h-3.5 w-3.5" />
                  Save PNG
                </button>
                <button
                  type="button"
                  onClick={handleAutoPrintPdf}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-[#0F4C81] bg-[#0F4C81]/10 px-3.5 py-2 text-xs font-semibold text-[#0F4C81] hover:bg-[#0F4C81]/20 dark:border-[#F4B400] dark:bg-[#F4B400]/15 dark:text-[#F4B400] cursor-pointer whitespace-nowrap"
                >
                  <FileDown className="h-3.5 w-3.5" />
                  Auto-Print PDF
                </button>
              </>
            )}

            <button
              type="button"
              disabled={printing}
              onClick={handleDirectPrintClick}
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#0F4C81] px-4 py-2 text-xs font-semibold text-white hover:bg-[#0c3d68] disabled:opacity-60 cursor-pointer whitespace-nowrap"
            >
              <Printer className="h-3.5 w-3.5 text-[#F4B400]" />
              {printing ? 'Opening Printer...' : 'Direct Print Now'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
