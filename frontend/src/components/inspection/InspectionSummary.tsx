import { useState } from "react";
import {
  AlertTriangle,
  CheckCircle2,
  ClipboardCheck,
  Download,
  FileText,
  ShieldAlert,
  Sparkles,
  X,
} from "lucide-react";
import type {
  DefectMarkerItem,
  InspectionPointId,
  OverallInspectionSummary,
  PointInspectionResult,
} from "./inspectionTypes";

interface InspectionSummaryProps {
  summary: OverallInspectionSummary;
  results: Record<InspectionPointId, PointInspectionResult>;
  defects: DefectMarkerItem[];
  onInspectAll: () => void;
  onNavigateReports?: () => void;
  externalReportOpen?: boolean;
  onSetExternalReportOpen?: (open: boolean) => void;
}

export function InspectionSummary({
  summary,
  results,
  defects,
  onInspectAll,
  onNavigateReports,
  externalReportOpen,
  onSetExternalReportOpen,
}: InspectionSummaryProps) {
  const [internalOpen, setInternalOpen] = useState(false);
  const reportOpen = externalReportOpen ?? internalOpen;
  const setReportOpen = onSetExternalReportOpen ?? setInternalOpen;

  const isAllComplete = summary.completedPoints === summary.totalPoints;
  const ordered = Object.values(results);

  const decisionClass =
    summary.decision === "PASS"
      ? "dec-pass"
      : summary.decision === "REJECT"
        ? "dec-reject"
        : "dec-review";

  const downloadJsonReport = () => {
    const payload = {
      product: "Nature's Best Orange Juice 100% Natural (250 ml Glass Bottle)",
      batchNo: "ON2506",
      mfgDate: "01-06-2025",
      expiryDate: "31-05-2026",
      generatedAt: summary.generatedAt,
      dataSourceDisclosure:
        summary.dataSource === "AI_BACKEND"
          ? "Verified by DEFECTVISION AI backend frame inspection"
          : "Simulated demonstration metrics (not unverified hardware/AI readings)",
      summary,
      points: ordered,
      detectedDefects: defects,
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], {
      type: "application/json",
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `natures-best-inspection-report-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 2000);
  };

  return (
    <>
      <section className="dv-summary-bar" aria-label="Final inspection summary">
        <div className="dv-summary-left">
          <div className="dv-summary-kicker">
            <ClipboardCheck size={14} />
            <span>4-POINT QUALITY SUMMARY</span>
            <span className="dv-demo-pill">
              <Sparkles size={10} />
              {summary.dataSource === "AI_BACKEND" ? "AI VERIFIED" : "DEMO DATA"}
            </span>
          </div>
          <div className="dv-summary-stats">
            <div>
              <span>Points</span>
              <strong>
                {summary.completedPoints}/{summary.totalPoints}
              </strong>
            </div>
            <div>
              <span>Passed</span>
              <strong className="text-emerald-400">{summary.passedCount}</strong>
            </div>
            <div>
              <span>Failed / Check</span>
              <strong className={summary.failedCount > 0 ? "text-rose-400" : "text-amber-400"}>
                {summary.failedCount + summary.reviewCount}
              </strong>
            </div>
            <div>
              <span>Avg Score</span>
              <strong>{summary.averageScorePct.toFixed(1)}%</strong>
            </div>
            <div>
              <span>Quality Grade</span>
              <strong>{isAllComplete ? summary.qualityGrade : "In Progress"}</strong>
            </div>
          </div>
        </div>

        <div className="dv-summary-right">
          {isAllComplete ? (
            <>
              <div className={`dv-decision-badge ${decisionClass}`}>
                {summary.decision === "PASS" ? (
                  <CheckCircle2 size={16} />
                ) : summary.decision === "REJECT" ? (
                  <ShieldAlert size={16} />
                ) : (
                  <AlertTriangle size={16} />
                )}
                <div>
                  <small>FINAL DECISION</small>
                  <strong>{summary.decision}</strong>
                </div>
              </div>
              <button
                type="button"
                className="button button-primary dv-report-btn"
                onClick={() => setReportOpen(true)}
              >
                <FileText size={15} /> VIEW INSPECTION REPORT
              </button>
            </>
          ) : (
            <button
              type="button"
              className="button button-primary dv-report-btn"
              onClick={onInspectAll}
            >
              Run Full 4-Point Sequence ({summary.completedPoints}/4)
            </button>
          )}
        </div>
      </section>

      {reportOpen && (
        <div
          className="dv-report-modal-backdrop"
          role="dialog"
          aria-modal="true"
          aria-label="Nature's Best Inspection Report"
          onClick={() => setReportOpen(false)}
        >
          <div className="dv-report-modal" onClick={(e) => e.stopPropagation()}>
            <div className="dv-report-modal-head">
              <div>
                <span className="eyebrow-inline">DEFECTVISION INSPECTION CERTIFICATE</span>
                <h2>Nature&apos;s Best Orange Juice · 250 ml</h2>
                <p>
                  Batch ON2506 · Mfg 01-06-2025 · Exp 31-05-2026 · Generated{" "}
                  {new Date(summary.generatedAt).toLocaleString()}
                </p>
              </div>
              <button
                type="button"
                className="dv-report-close"
                onClick={() => setReportOpen(false)}
                aria-label="Close report"
              >
                <X size={18} />
              </button>
            </div>

            <div className="dv-report-disclosure">
              {summary.dataSource === "AI_BACKEND"
                ? "Includes live telemetry analyzed via DEFECTVISION AI backend frame inspection."
                : "Demonstration Mode Notice: Percentages and sample annotations shown below reflect simulated workstation telemetry rather than unverified camera inference."}
            </div>

            <div className="dv-report-kpi-row">
              <div>
                <span>Final Decision</span>
                <strong className={decisionClass}>{summary.decision}</strong>
              </div>
              <div>
                <span>Average Score</span>
                <strong>{summary.averageScorePct.toFixed(1)}%</strong>
              </div>
              <div>
                <span>Passed Points</span>
                <strong>
                  {summary.passedCount} / {summary.totalPoints}
                </strong>
              </div>
              <div>
                <span>Product Grade</span>
                <strong>{summary.qualityGrade}</strong>
              </div>
            </div>

            <div className="dv-report-table">
              {ordered.map((pt) => (
                <div key={pt.id} className="dv-report-point-row">
                  <div className="dv-rp-head">
                    <strong>
                      {pt.code} · {pt.name}
                    </strong>
                    <span className={`dv-status-pill st-${pt.status.toLowerCase()}`}>
                      {pt.status} · {pt.scorePct !== null ? `${pt.scorePct.toFixed(1)}%` : "--"}
                    </span>
                  </div>
                  <p>{pt.summaryNote}</p>
                  <div className="dv-rp-metrics">
                    {pt.metrics.map((m) => (
                      <span key={m.label}>
                        {m.label}: <b>{m.value}</b>
                      </span>
                    ))}
                  </div>
                  <small>
                    Timestamp: {pt.completedAt ? new Date(pt.completedAt).toLocaleTimeString() : "N/A"}
                  </small>
                </div>
              ))}
            </div>

            {defects.length > 0 && (
              <div className="dv-report-defects">
                <h3>Flagged Defect Annotations ({defects.length})</h3>
                {defects.map((d) => (
                  <div key={d.id} className="dv-report-def-row">
                    <div>
                      <strong>{d.name}</strong> ({d.regionLabel} · {d.severity.toUpperCase()} ·{" "}
                      {d.confidence.toFixed(1)}%)
                    </div>
                    <p>{d.recommendedAction}</p>
                  </div>
                ))}
              </div>
            )}

            <div className="dv-report-modal-foot">
              <button type="button" className="button button-secondary" onClick={downloadJsonReport}>
                <Download size={14} /> Download JSON Report
              </button>
              {onNavigateReports && (
                <button
                  type="button"
                  className="button button-primary"
                  onClick={() => {
                    setReportOpen(false);
                    onNavigateReports();
                  }}
                >
                  Open Industry Report Logs
                </button>
              )}
            </div>
          </div>
        </div>
      )}
    </>
  );
}
