import { useEffect, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { ArrowLeft, Download, FileText, AlertCircle } from 'lucide-react';
import { api } from '../api/client';
import { getPdfDownloadFilename } from '../utils/pdfReportGenerator';
import { formatVerdictLabel, type InspectionReport } from '../types';

export function ReportDetailPage() {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();

  const [report, setReport] = useState<InspectionReport | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!id) return;
    api
      .getReport(id)
      .then((res) => {
        if (!res?.report) {
          setError('PDF report not found.');
          return;
        }
        setReport(res.report);
      })
      .catch((err) => setError(err?.message || 'Unable to load PDF report.'))
      .finally(() => setLoading(false));
  }, [id]);

  if (loading) {
    return (
      <div className="space-y-4 animate-pulse">
        <div className="h-24 rounded-xl bg-[var(--bg-surface)] border border-[var(--border-color)]" />
      </div>
    );
  }

  if (!report) {
    return (
      <div className="bg-[var(--bg-surface)] border border-[#E11D48]/40 rounded-xl p-8 text-center space-y-3">
        <AlertCircle className="w-8 h-8 text-[#E11D48] mx-auto" />
        <p className="text-sm text-[#E11D48]">{error || 'PDF report not found.'}</p>
        <button
          type="button"
          onClick={() => navigate('/reports')}
          className="px-4 py-2 rounded-lg text-xs font-medium border border-[var(--border-color)] cursor-pointer"
        >
          Back to Reports
        </button>
      </div>
    );
  }

  const pdfFilename = getPdfDownloadFilename(report);
  const verdictColor =
    report.overallVerdict === 'pass'
      ? 'text-[#10B981] border-[#10B981]/40 bg-[#10B981]/10'
      : report.overallVerdict === 'fail'
        ? 'text-[#E11D48] border-[#E11D48]/40 bg-[#E11D48]/10'
        : 'text-[var(--accent-gold)] border-[#F59E0B]/40 bg-[#F59E0B]/10';

  return (
    <div className="max-w-2xl mx-auto space-y-5">
      <div className="flex items-center gap-3">
        <button
          type="button"
          onClick={() => navigate('/reports')}
          className="p-2 rounded-lg border border-[var(--border-color)] bg-[var(--bg-surface)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer shrink-0"
          aria-label="Back to reports"
        >
          <ArrowLeft className="w-4 h-4" />
        </button>
        <div>
          <h2 className="font-display text-lg font-semibold text-[var(--text-primary)]">
            PDF Inspection Report
          </h2>
          <p className="text-xs text-[var(--text-secondary)]">
            {report.reportCode} · {new Date(report.createdAt).toLocaleString()}
          </p>
        </div>
      </div>

      <div className="bg-[var(--bg-surface)] border border-[var(--border-color)] rounded-xl p-6 space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-5 border-b border-[var(--border-color)]">
          <div className="flex items-center gap-3.5 min-w-0">
            <div className="w-12 h-12 rounded-xl bg-[#F59E0B]/10 border border-[#F59E0B]/30 flex items-center justify-center text-[var(--accent-gold)] shrink-0">
              <FileText className="w-6 h-6" />
            </div>
            <div className="min-w-0">
              <div className="font-mono-tabular text-sm font-semibold text-[var(--text-primary)] truncate">
                {pdfFilename}
              </div>
              <div className="text-xs text-[var(--text-secondary)] mt-0.5 truncate">
                {report.productName} ({report.productSku}) · {(report.viewAngle || 'front').toUpperCase()} View
              </div>
            </div>
          </div>

          <span
            className={`px-3 py-1 rounded-md text-xs font-semibold border whitespace-nowrap self-start sm:self-center ${verdictColor}`}
          >
            {formatVerdictLabel(report.overallVerdict)}
          </span>
        </div>

        <div className="flex items-center justify-between gap-4">
          <p className="text-xs text-[var(--text-secondary)]">
            Ready for external download as a formatted A4 PDF report.
          </p>
          <button
  type="button"
  onClick={() => void api.downloadReport(report.id, 'pdf', pdfFilename)}
  className="inline-flex items-center gap-2 px-5 py-2.5 rounded-lg text-xs font-semibold bg-[var(--btn-primary-bg)] text-[var(--btn-primary-text)] hover:opacity-90 transition-colors whitespace-nowrap shrink-0"
>
  <Download className="w-4 h-4" />
  <span>Download PDF Report</span>
</button>
        </div>
      </div>
    </div>
  );
}
