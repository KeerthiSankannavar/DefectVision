import { useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Download,
  ExternalLink,
  FolderUp,
  ArrowRight,
  Layers,
  Loader2,
  Play,
  Trash2,
  X,
} from 'lucide-react';
import { api } from '../api/client';
import { useAuth } from '../context/AuthContext';
import { recordBatchSummaryToCloud } from '../lib/firestoreStore';
import { UploadZone, type SelectedImageState } from './UploadZone';
import {
  formatVerdictLabel,
  PRODUCT_VIEW_ANGLES,
  type BatchInspectionItem,
  type InspectionBatch,
  type ProductViewAngle,
  type SeverityCriteria,
} from '../types';

interface QueuedTestFile {
  localId: string;
  file: File;
  name: string;
  sizeBytes: number;
  previewUrl: string;
  state: 'queued' | 'processing' | 'done' | 'error';
  resultItem?: BatchInspectionItem;
  errorMsg?: string;
}

interface BatchInspectionPanelProps {
  productName: string;
  productSku: string;
  productCategory: string;
  viewAngle: ProductViewAngle;
  onChangeViewAngle: (angle: ProductViewAngle) => void;
  sensitivity: number;
  criteria: SeverityCriteria;
  onOpenReport: (reportId: string) => void;
  onGoToDashboard: () => void;
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function escapeCsv(val: string | number): string {
  const s = String(val ?? '');
  if (/[",\n]/.test(s)) {
    return `"${s.replace(/"/g, '""')}"`;
  }
  return s;
}

export function BatchInspectionPanel({
  productName,
  productSku,
  productCategory,
  viewAngle,
  onChangeViewAngle,
  sensitivity,
  criteria,
  onOpenReport,
  onGoToDashboard,
}: BatchInspectionPanelProps) {
  const { firebaseUser, user } = useAuth();
  const multiInputRef = useRef<HTMLInputElement>(null);

  const [masterImg, setMasterImg] = useState<SelectedImageState | null>(null);
  const [queue, setQueue] = useState<QueuedTestFile[]>([]);
  const [dragOverQueue, setDragOverQueue] = useState(false);

  const [running, setRunning] = useState(false);
  const [progressIndex, setProgressIndex] = useState(0);
  const [batchError, setBatchError] = useState<string | null>(null);
  const [activeBatch, setActiveBatch] = useState<InspectionBatch | null>(null);
  const [recentBatches, setRecentBatches] = useState<InspectionBatch[]>([]);
  const [loadingBatches, setLoadingBatches] = useState(false);

  const refreshBatches = async () => {
    setLoadingBatches(true);
    try {
      const res = await api.listBatches();
      setRecentBatches(Array.isArray(res?.batches) ? res.batches : []);
    } catch {
      // Ignore silent list error
    } finally {
      setLoadingBatches(false);
    }
  };

  useEffect(() => {
    void refreshBatches();
  }, []);

  const appendFilesToQueue = (files: FileList | File[]) => {
    const allowed = new Set(['image/jpeg', 'image/jpg', 'image/png', 'image/webp']);
    const incoming: QueuedTestFile[] = [];
    Array.from(files).forEach((file) => {
      if (!allowed.has(file.type.toLowerCase()) && !/\.(jpe?g|png|webp)$/i.test(file.name)) {
        return;
      }
      incoming.push({
        localId: `q_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
        file,
        name: file.name,
        sizeBytes: file.size,
        previewUrl: URL.createObjectURL(file),
        state: 'queued',
      });
    });

    if (incoming.length === 0) {
      setBatchError('Please select valid JPG, PNG, or WEBP product images.');
      return;
    }
    setBatchError(null);
    setQueue((prev) => [...prev, ...incoming].slice(0, 30));
  };

  const removeQueuedFile = (localId: string) => {
    setQueue((prev) => prev.filter((q) => q.localId !== localId));
  };

  const clearQueue = () => {
    setQueue([]);
    setBatchError(null);
  };

  const handleRunBatch = async () => {
    if (!masterImg || queue.length === 0 || running) return;
    setRunning(true);
    setBatchError(null);
    setProgressIndex(0);

    try {
      const initFd = new FormData();
      if (masterImg.file) {
        initFd.append('originalImage', masterImg.file);
      } else if (masterImg.serverUrl) {
        initFd.append('originalImageUrl', masterImg.serverUrl);
      }
      initFd.append('productId', 'dynamic');
      initFd.append('productName', productName.trim() || 'Batch Inspected Product');
      initFd.append('productSku', productSku.trim().toUpperCase() || 'CUSTOM-UNIT');
      initFd.append('productCategory', productCategory);
      initFd.append('viewAngle', viewAngle);
      initFd.append('sensitivity', String(sensitivity));
      initFd.append('severityCriteria', JSON.stringify(criteria));
      initFd.append('totalItems', String(queue.length));

      const createdRes = await api.createBatch(initFd);
      let currentBatch = createdRes.batch;
      setActiveBatch(currentBatch);

      for (let i = 0; i < queue.length; i += 1) {
        const entry = queue[i];
        setProgressIndex(i + 1);
        setQueue((prev) =>
          prev.map((q) => (q.localId === entry.localId ? { ...q, state: 'processing' } : q)),
        );

        try {
          const itemFd = new FormData();
          itemFd.append('actualImage', entry.file);
          itemFd.append('filename', entry.name);
          itemFd.append('totalItems', String(queue.length));

          const itemRes = await api.processBatchItem(currentBatch.id, itemFd);
          currentBatch = itemRes.batch;
          setActiveBatch(currentBatch);

          setQueue((prev) =>
            prev.map((q) =>
              q.localId === entry.localId
                ? { ...q, state: 'done', resultItem: itemRes.item }
                : q,
            ),
          );
        } catch (itemErr: any) {
          setQueue((prev) =>
            prev.map((q) =>
              q.localId === entry.localId
                ? { ...q, state: 'error', errorMsg: itemErr?.message || 'Inspection error' }
                : q,
            ),
          );
        }
      }

      const finalized = await api.finalizeBatch(currentBatch.id);
      currentBatch = finalized.batch;
      setActiveBatch(currentBatch);
      await refreshBatches();

      if (firebaseUser?.uid) {
        void recordBatchSummaryToCloud(
          firebaseUser.uid,
          firebaseUser.displayName || user?.name || 'Inspector',
          {
            batchId: currentBatch.id,
            batchCode: currentBatch.batchCode,
            productName: currentBatch.productName,
            productSku: currentBatch.productSku,
            totalItems: currentBatch.completedCount || currentBatch.totalItems,
            passCount: currentBatch.passCount,
            manualReviewCount: currentBatch.manualReviewCount,
            failCount: currentBatch.failCount,
            avgDifference: currentBatch.avgDifference,
          },
        ).catch(() => {
          // Non-blocking cloud sync
        });
      }
    } catch (err: any) {
      setBatchError(err?.message || 'Batch processing failed.');
    } finally {
      setRunning(false);
    }
  };

  const handleDownloadBatchCsv = (batch: InspectionBatch) => {
    const header = [
      'Batch Code',
      'Unit Filename',
      'Report Code',
      'Status',
      'Visual Delta (%)',
      'Flagged Defects',
      'Critical',
      'High',
      'Moderate',
      'Low',
      'Conformity Mismatches',
      'Primary Defect',
      'Expiry Status',
      'Detected Expiry Date',
      'Rationale',
    ];
    const rows = batch.items.map((item) => [
      batch.batchCode,
      item.filename,
      item.reportCode,
      formatVerdictLabel(item.overallVerdict),
      item.differencePercentage.toFixed(2),
      item.flaggedCount,
      item.criticalCount,
      item.highCount,
      item.moderateCount,
      item.lowCount,
      item.conformityCount,
      item.topDefect,
      item.expiryStatus || 'not_applicable',
      item.parsedExpiryIsoDate || item.detectedExpiryText || '',
      item.verdictRationale,
    ]);
    const csv = [header, ...rows].map((r) => r.map(escapeCsv).join(',')).join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `${batch.batchCode}_summary.csv`;
    link.click();
    URL.revokeObjectURL(url);
  };

  const handleDeleteBatch = async (batchId: string) => {
    await api.deleteBatch(batchId);
    if (activeBatch?.id === batchId) {
      setActiveBatch(null);
    }
    setRecentBatches((prev) => prev.filter((b) => b.id !== batchId));
  };

  const canStart = Boolean(masterImg && queue.length > 0) && !running;
  const displayedBatch = activeBatch;

  return (
    <div className="space-y-6">
      {/* Batch Configuration & Launch Bar */}
      <section className="bg-[var(--bg-surface)] border border-[var(--border-color)] rounded-xl p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="space-y-1">
          <div className="flex items-center gap-2 text-xs font-medium text-[var(--accent-gold)]">
            <Layers className="w-4 h-4" />
            <span>High-Throughput Batch Inspection Pipeline</span>
          </div>
          <h3 className="font-display text-lg font-semibold text-[var(--text-primary)]">
            Inspect multiple test units against a single Master Reference
          </h3>
          <p className="text-xs text-[var(--text-secondary)]">
            Drop up to 30 production unit photos at once. Each unit receives alignment, lighting normalization, AI defect classification, a saved audit report, and live Dashboard aggregation.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3 shrink-0">
          <div>
            <label className="block text-[10px] uppercase tracking-wider text-[var(--text-secondary)] mb-1">
              Batch View Angle
            </label>
            <select
              value={viewAngle}
              disabled={running}
              onChange={(e) => onChangeViewAngle(e.target.value as ProductViewAngle)}
              className="px-3 py-2 rounded-lg text-xs bg-[var(--bg-surface-elevated)] border border-[var(--border-color)] text-[var(--text-primary)]"
            >
              {PRODUCT_VIEW_ANGLES.map((v) => (
                <option key={v.id} value={v.id}>
                  {v.label} View
                </option>
              ))}
            </select>
          </div>

          <button
            type="button"
            disabled={!canStart}
            onClick={() => void handleRunBatch()}
            className="flex items-center gap-2 px-5 py-2.5 rounded-lg text-xs font-semibold bg-[var(--btn-primary-bg)] text-[var(--btn-primary-text)] hover:opacity-90 transition-colors cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed whitespace-nowrap mt-3 lg:mt-0"
          >
            {running ? (
              <>
                <Loader2 className="w-4 h-4 animate-spin" />
                <span>
                  Inspecting {progressIndex} / {queue.length}...
                </span>
              </>
            ) : (
              <>
                <Play className="w-4 h-4" />
                <span>Run Batch Inspection ({queue.length})</span>
              </>
            )}
          </button>
        </div>
      </section>

      {batchError && (
        <div className="flex items-center gap-2.5 px-4 py-3 rounded-xl border border-[#E11D48]/40 bg-[#E11D48]/10 text-xs text-[#E11D48]">
          <AlertCircle className="w-4 h-4 shrink-0" />
          <span>{batchError}</span>
        </div>
      )}

      {/* Upload Stage: Left = Master Reference, Right = Multi-File Test Queue */}
      <section className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        <div className="lg:col-span-5">
          <UploadZone
            label="Master / Reference Product Image"
            subtitle={`Golden standard (${viewAngle.toUpperCase()} view) compared against every unit`}
            image={masterImg}
            onSelect={(img) => {
              setMasterImg(img);
              setBatchError(null);
            }}
            onRemove={() => {
              setMasterImg(null);
              setBatchError(null);
            }}
            accent="gold"
          />
        </div>

        <div className="lg:col-span-7 bg-[var(--bg-surface)] border border-[var(--border-color)] rounded-xl p-5 space-y-4">
          <div className="flex items-center justify-between gap-3">
            <div>
              <h4 className="text-sm font-semibold text-[var(--text-primary)]">
                Test / Inspected Product Batch Queue ({queue.length}/30)
              </h4>
              <p className="text-xs text-[var(--text-secondary)]">
                Drag &amp; drop multiple unit photos here or select multiple files at once
              </p>
            </div>
            <div className="flex items-center gap-2">
              {queue.length > 0 && !running && (
                <button
                  type="button"
                  onClick={clearQueue}
                  className="px-2.5 py-1.5 rounded-lg text-xs font-medium border border-[var(--border-color)] text-[var(--text-secondary)] hover:text-[#E11D48] cursor-pointer"
                >
                  Clear Queue
                </button>
              )}
              <button
                type="button"
                disabled={running}
                onClick={() => multiInputRef.current?.click()}
                className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-[var(--bg-surface-elevated)] border border-[var(--border-color)] text-[var(--accent-gold)] hover:border-[#F59E0B] cursor-pointer disabled:opacity-50"
              >
                <FolderUp className="w-3.5 h-3.5" />
                <span>Add Test Images</span>
              </button>
            </div>
          </div>

          <input
            ref={multiInputRef}
            type="file"
            multiple
            accept="image/png,image/jpeg,image/webp"
            className="hidden"
            onChange={(e) => {
              if (e.target.files?.length) {
                appendFilesToQueue(e.target.files);
                e.target.value = '';
              }
            }}
          />

          <div
            onDragOver={(e) => {
              e.preventDefault();
              if (!running) setDragOverQueue(true);
            }}
            onDragLeave={() => setDragOverQueue(false)}
            onDrop={(e) => {
              e.preventDefault();
              setDragOverQueue(false);
              if (!running && e.dataTransfer.files?.length) {
                appendFilesToQueue(e.dataTransfer.files);
              }
            }}
            className={`rounded-xl border-2 border-dashed transition-colors ${
              dragOverQueue
                ? 'border-[var(--accent-gold)] bg-[#F59E0B]/10'
                : 'border-[var(--border-color)] bg-[var(--bg-surface-elevated)]'
            }`}
          >
            {queue.length === 0 ? (
              <button
                type="button"
                disabled={running}
                onClick={() => multiInputRef.current?.click()}
                className="w-full py-14 px-6 flex flex-col items-center justify-center text-center cursor-pointer"
              >
                <div className="w-11 h-11 rounded-xl bg-[var(--bg-surface)] border border-[var(--border-color)] flex items-center justify-center text-[var(--accent-gold)] mb-3">
                  <FolderUp className="w-5 h-5" />
                </div>
                <p className="text-sm font-medium text-[var(--text-primary)]">
                  Drop multiple inspected unit images here
                </p>
                <p className="text-xs text-[var(--text-secondary)] mt-1">
                  Supports multi-select JPG, PNG, and WEBP (up to 30 images per batch)
                </p>
              </button>
            ) : (
              <div className="p-3 space-y-2 max-h-[340px] overflow-y-auto">
                {running && (
                  <div className="mb-2 p-2.5 rounded-lg bg-[var(--bg-surface)] border border-[var(--border-color)]">
                    <div className="flex items-center justify-between text-xs mb-1.5">
                      <span className="font-medium text-[var(--text-primary)]">
                        Batch Progress: {progressIndex} of {queue.length} units
                      </span>
                      <span className="font-mono-tabular text-[var(--accent-gold)]">
                        {Math.round((progressIndex / queue.length) * 100)}%
                      </span>
                    </div>
                    <div className="h-2 rounded-full bg-[var(--border-color)] overflow-hidden">
                      <div
                        className="h-full bg-[var(--accent-gold)] transition-all duration-300"
                        style={{ width: `${Math.round((progressIndex / queue.length) * 100)}%` }}
                      />
                    </div>
                  </div>
                )}

                {queue.map((entry, idx) => {
                  const verdict = entry.resultItem?.overallVerdict;
                  const statusTone =
                    entry.state === 'error'
                      ? 'text-[#E11D48]'
                      : verdict === 'pass'
                        ? 'text-[#10B981]'
                        : verdict === 'fail'
                          ? 'text-[#E11D48]'
                          : verdict === 'manual_review' || verdict === 'conditional'
                            ? 'text-[var(--accent-gold)]'
                            : 'text-[var(--text-secondary)]';

                  return (
                    <div
                      key={entry.localId}
                      className="flex items-center justify-between gap-3 p-2.5 rounded-lg bg-[var(--bg-surface)] border border-[var(--border-color)]"
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <span className="text-[11px] font-mono-tabular text-[var(--text-secondary)] w-5 text-right shrink-0">
                          {idx + 1}.
                        </span>
                        <img
                          src={entry.previewUrl}
                          alt={entry.name}
                          className="w-10 h-10 rounded-md object-cover border border-[var(--border-color)] shrink-0"
                        />
                        <div className="min-w-0">
                          <div className="text-xs font-medium text-[var(--text-primary)] truncate">
                            {entry.name}
                          </div>
                          <div className="text-[11px] font-mono-tabular text-[var(--text-secondary)]">
                            {entry.resultItem
                              ? `${entry.resultItem.reportCode} · Δ ${entry.resultItem.differencePercentage.toFixed(2)}% · ${entry.resultItem.flaggedCount} defects`
                              : formatBytes(entry.sizeBytes)}
                          </div>
                        </div>
                      </div>

                      <div className="flex items-center gap-2 shrink-0">
                        {entry.state === 'processing' && (
                          <span className="inline-flex items-center gap-1 text-xs font-medium text-[var(--accent-gold)]">
                            <Loader2 className="w-3.5 h-3.5 animate-spin" />
                            <span>Inspecting</span>
                          </span>
                        )}
                        {entry.state === 'queued' && (
                          <span className="text-xs font-mono-tabular text-[var(--text-secondary)]">
                            Queued
                          </span>
                        )}
                        {entry.state === 'done' && entry.resultItem && (
                          <>
                            <span className={`text-xs font-semibold ${statusTone}`}>
                              {formatVerdictLabel(entry.resultItem.overallVerdict)}
                            </span>
                            <button
                              type="button"
                              onClick={() => onOpenReport(entry.resultItem!.reportId)}
                              className="p-1.5 rounded-md border border-[var(--border-color)] text-[var(--accent-gold)] hover:border-[#F59E0B] cursor-pointer"
                              title="Open Full Report"
                            >
                              <ExternalLink className="w-3.5 h-3.5" />
                            </button>
                          </>
                        )}
                        {entry.state === 'error' && (
                          <span className="text-xs text-[#E11D48]" title={entry.errorMsg}>
                            Error
                          </span>
                        )}

                        {!running && entry.state === 'queued' && (
                          <button
                            type="button"
                            onClick={() => removeQueuedFile(entry.localId)}
                            className="p-1 text-[#64748B] hover:text-[#E11D48] cursor-pointer"
                            aria-label="Remove file"
                          >
                            <X className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      </section>

      {/* Active / Selected Batch Summary Overview */}
      {displayedBatch && (
        <section className="bg-[var(--bg-surface)] border border-[var(--border-color)] rounded-xl overflow-hidden">
          <div className="p-5 border-b border-[var(--border-color)] flex flex-col md:flex-row md:items-center justify-between gap-4">
            <div>
              <div className="flex flex-wrap items-center gap-2 text-xs font-mono-tabular text-[var(--accent-gold)]">
                <span>{displayedBatch.batchCode}</span>
                <span>·</span>
                <span>{displayedBatch.productSku}</span>
                <span>·</span>
                <span className="uppercase">{displayedBatch.viewAngle} view</span>
                <span>·</span>
                <span className="uppercase">
                  {displayedBatch.status === 'completed' ? 'Completed' : 'Processing'}
                </span>
              </div>
              <h4 className="font-display text-base font-semibold mt-0.5 text-[var(--text-primary)]">
                {displayedBatch.productName} — Batch Status Summary
              </h4>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => handleDownloadBatchCsv(displayedBatch)}
                className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium border border-[var(--border-color)] hover:border-[var(--accent-gold)] cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" />
                <span>Export CSV</span>
              </button>
              <button
                type="button"
                onClick={onGoToDashboard}
                className="flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg text-xs font-semibold bg-[#10B981] text-white hover:bg-[#059669] cursor-pointer"
              >
                <span>Proceed to Overview</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>

          {/* Batch KPIs & Proportional Bar */}
          <div className="p-5 border-b border-[var(--border-color)] space-y-4">
            <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
              <div className="p-3 rounded-lg bg-[var(--bg-surface-elevated)] border border-[var(--border-color)]">
                <div className="text-[11px] text-[var(--text-secondary)]">Units Processed</div>
                <div className="font-mono-tabular text-xl font-semibold mt-1">
                  {displayedBatch.completedCount}/{displayedBatch.totalItems}
                </div>
              </div>
              <div className="p-3 rounded-lg bg-[#10B981]/10 border border-[#10B981]/30">
                <div className="text-[11px] text-[#10B981] font-medium">PASS</div>
                <div className="font-mono-tabular text-xl font-semibold text-[#10B981] mt-1">
                  {displayedBatch.passCount}
                </div>
              </div>
              <div className="p-3 rounded-lg bg-[#F59E0B]/10 border border-[#F59E0B]/30">
                <div className="text-[11px] text-[var(--accent-gold)] font-medium">
                  MANUAL REVIEW
                </div>
                <div className="font-mono-tabular text-xl font-semibold text-[var(--accent-gold)] mt-1">
                  {displayedBatch.manualReviewCount}
                </div>
              </div>
              <div className="p-3 rounded-lg bg-[#E11D48]/10 border border-[#E11D48]/30">
                <div className="text-[11px] text-[#E11D48] font-medium">FAIL</div>
                <div className="font-mono-tabular text-xl font-semibold text-[#E11D48] mt-1">
                  {displayedBatch.failCount}
                </div>
              </div>
              <div className="p-3 rounded-lg bg-[var(--bg-surface-elevated)] border border-[var(--border-color)]">
                <div className="text-[11px] text-[var(--text-secondary)]">
                  Mean Delta · Defects
                </div>
                <div className="font-mono-tabular text-xl font-semibold mt-1">
                  {displayedBatch.avgDifference.toFixed(2)}% · {displayedBatch.totalDefects}
                </div>
              </div>
            </div>

            {displayedBatch.completedCount > 0 && (
              <div className="space-y-1.5">
                <div className="h-2.5 w-full rounded-full overflow-hidden flex bg-[var(--border-color)]">
                  <div
                    className="bg-[#10B981] transition-all"
                    style={{
                      width: `${(displayedBatch.passCount / displayedBatch.completedCount) * 100}%`,
                    }}
                  />
                  <div
                    className="bg-[#EAB308] transition-all"
                    style={{
                      width: `${(displayedBatch.manualReviewCount / displayedBatch.completedCount) * 100}%`,
                    }}
                  />
                  <div
                    className="bg-[#E11D48] transition-all"
                    style={{
                      width: `${(displayedBatch.failCount / displayedBatch.completedCount) * 100}%`,
                    }}
                  />
                </div>
                <div className="flex items-center justify-between text-[11px] font-mono-tabular text-[var(--text-secondary)]">
                  <span>
                    Pass Rate:{' '}
                    {((displayedBatch.passCount / displayedBatch.completedCount) * 100).toFixed(1)}%
                  </span>
                  <span>
                    Detected products &amp; units stored in Overview &amp; inspection dossiers
                    {firebaseUser ? ' + Firestore cloud summary' : ''}
                  </span>
                </div>
              </div>
            )}
          </div>

          {/* Per-Unit Inspection Breakdown Table */}
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-[var(--border-color)] text-[11px] uppercase tracking-wider text-[var(--text-secondary)] bg-[var(--bg-surface-elevated)]">
                  <th className="py-3 px-4 font-semibold">Unit Image</th>
                  <th className="py-3 px-4 font-semibold">Report Code</th>
                  <th className="py-3 px-4 font-semibold">Primary Finding</th>
                  <th className="py-3 px-4 font-semibold">Expiry Date</th>
                  <th className="py-3 px-4 font-semibold text-right">Delta %</th>
                  <th className="py-3 px-4 font-semibold text-right">Defects (C/H/M/L)</th>
                  <th className="py-3 px-4 font-semibold">Status</th>
                  <th className="py-3 px-4 font-semibold text-right">Report</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border-color)] text-xs">
                {displayedBatch.items.map((item) => {
                  const tone =
                    item.overallVerdict === 'pass'
                      ? 'text-[#10B981]'
                      : item.overallVerdict === 'fail'
                        ? 'text-[#E11D48]'
                        : 'text-[var(--accent-gold)]';
                  const expTone =
                    item.expiryStatus === 'expired' || item.expiryStatus === 'unreadable'
                      ? 'text-[#E11D48] font-semibold'
                      : item.expiryStatus === 'expiring_soon'
                        ? 'text-[var(--accent-gold)] font-semibold'
                        : item.expiryStatus === 'valid'
                          ? 'text-[#10B981] font-semibold'
                          : 'text-[var(--text-secondary)]';

                  return (
                    <tr
                      key={item.id}
                      onClick={() => onOpenReport(item.reportId)}
                      className="hover:bg-[var(--bg-surface-elevated)]/75 transition-colors cursor-pointer"
                    >
                      <td className="py-3 px-4">
                        <div className="flex items-center gap-2.5">
                          <img
                            src={item.diffOverlayUrl || item.actualImageUrl}
                            alt={item.filename}
                            className="w-9 h-9 rounded-md object-cover border border-[var(--border-color)] shrink-0"
                          />
                          <span className="font-medium text-[var(--text-primary)] truncate max-w-[180px]">
                            {item.filename}
                          </span>
                        </div>
                      </td>
                      <td className="py-3 px-4 font-mono-tabular text-[var(--accent-gold)]">
                        {item.reportCode}
                      </td>
                      <td className="py-3 px-4 text-[var(--text-secondary)] max-w-[240px] truncate">
                        {item.topDefect}
                      </td>
                      <td className={`py-3 px-4 font-mono-tabular whitespace-nowrap ${expTone}`}>
                        {item.parsedExpiryIsoDate || item.detectedExpiryText
                          ? `${item.detectedExpiryText || item.parsedExpiryIsoDate}${
                              item.expiryStatus === 'expired'
                                ? ' (EXPIRED)'
                                : item.expiryStatus === 'expiring_soon'
                                  ? ' (SOON)'
                                  : ''
                            }`
                          : item.expiryStatus && item.expiryStatus !== 'not_applicable'
                            ? item.expiryStatus.replace('_', ' ').toUpperCase()
                            : '—'}
                      </td>
                      <td className="py-3 px-4 text-right font-mono-tabular">
                        {item.differencePercentage.toFixed(2)}%
                      </td>
                      <td className="py-3 px-4 text-right font-mono-tabular">
                        {item.flaggedCount} ({item.criticalCount}/{item.highCount}/
                        {item.moderateCount}/{item.lowCount})
                      </td>
                      <td className={`py-3 px-4 font-semibold ${tone}`}>
                        {formatVerdictLabel(item.overallVerdict)}
                      </td>
                      <td
                        className="py-3 px-4 text-right"
                        onClick={(e) => e.stopPropagation()}
                      >
                        <button
                          type="button"
                          onClick={() => onOpenReport(item.reportId)}
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md border border-[var(--border-color)] text-[var(--text-primary)] hover:border-[#F59E0B] cursor-pointer"
                        >
                          <ExternalLink className="w-3 h-3" />
                          <span>Open</span>
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {/* Previous Saved Batch Runs */}
      {recentBatches.length > 0 && (
        <section className="bg-[var(--bg-surface)] border border-[var(--border-color)] rounded-xl overflow-hidden">
          <div className="px-5 py-3.5 border-b border-[var(--border-color)] flex items-center justify-between">
            <div className="flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 text-[var(--accent-gold)]" />
              <h4 className="text-sm font-semibold text-[var(--text-primary)]">
                Saved Batch Inspection Runs ({recentBatches.length})
              </h4>
            </div>
            {loadingBatches && <Loader2 className="w-3.5 h-3.5 animate-spin text-[#F59E0B]" />}
          </div>
          <div className="divide-y divide-[var(--border-color)]">
            {recentBatches.map((b) => (
              <div
                key={b.id}
                onClick={() => setActiveBatch(b)}
                className={`px-5 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3 cursor-pointer transition-colors ${
                  displayedBatch?.id === b.id
                    ? 'bg-[var(--bg-surface-elevated)]'
                    : 'hover:bg-[var(--bg-surface-elevated)]/75'
                }`}
              >
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2 text-xs">
                    <span className="font-mono-tabular font-semibold text-[var(--accent-gold)]">
                      {b.batchCode}
                    </span>
                    <span className="font-medium text-[var(--text-primary)]">
                      {b.productName}
                    </span>
                    <span className="text-[11px] font-mono-tabular text-[var(--text-secondary)]">
                      ({b.completedCount} units · {new Date(b.createdAt).toLocaleString()})
                    </span>
                  </div>
                </div>

                <div
                  className="flex items-center gap-3 shrink-0 text-xs font-mono-tabular"
                  onClick={(e) => e.stopPropagation()}
                >
                  <span className="text-[#10B981]">{b.passCount} PASS</span>
                  <span className="text-[var(--accent-gold)]">
                    {b.manualReviewCount} REVIEW
                  </span>
                  <span className="text-[#E11D48]">{b.failCount} FAIL</span>
                  <button
                    type="button"
                    onClick={() => void handleDeleteBatch(b.id)}
                    className="p-1.5 rounded-md border border-[var(--border-color)] text-[#E11D48] hover:bg-[#E11D48]/10 cursor-pointer"
                    title="Delete Batch Record"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}
