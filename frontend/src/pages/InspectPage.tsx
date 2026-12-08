import { useEffect, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import {
  ScanSearch,
  Sparkles,
  Save,
  FileText,
  CheckCircle2,
  AlertCircle,
  Loader2,
  FileCheck2,
  Sliders,
  ChevronDown,
  ChevronUp,
  Layers,
  ArrowRight,
  PackageCheck,
} from 'lucide-react';
import { api } from '../api/client';
import { useAuth } from '../context/AuthContext';
import { recordDetectedProductToCloud } from '../lib/firestoreStore';
import { UploadZone, type SelectedImageState } from '../components/UploadZone';
import { ComparisonStage } from '../components/ComparisonStage';
import { DefectAnalysisPanel } from '../components/DefectAnalysisPanel';
import { BatchInspectionPanel } from '../components/BatchInspectionPanel';
import { DefectReportPanel } from '../components/DefectReportPanel';
import {
  generateInspectionPdfReport,
  getPdfDownloadFilename,
} from '../utils/pdfReportGenerator';
import {
  formatVerdictLabel,
  PRODUCT_CATEGORIES,
  PRODUCT_VIEW_ANGLES,
  type BoundingBox,
  type DefectRegion,
  type ExpiryDateInspection,
  type InspectionReport,
  type OverallVerdict,
  type ProductViewAngle,
  type SeverityCriteria,
  type VisionAnalysisResult,
  type VisionCapabilities,
} from '../types';

interface ViewInspectionState {
  originalImg: SelectedImageState | null;
  actualImg: SelectedImageState | null;
  analysis: VisionAnalysisResult | null;
  regions: DefectRegion[];
  selectedRegionId: string | null;
  overallVerdict: OverallVerdict;
  verdictRationale: string;
  summaryNotes: string;
  savedReport: InspectionReport | null;
  hasUnsavedChanges: boolean;
}

const createEmptyViewState = (): ViewInspectionState => ({
  originalImg: null,
  actualImg: null,
  analysis: null,
  regions: [],
  selectedRegionId: null,
  overallVerdict: 'pending',
  verdictRationale: '',
  summaryNotes: '',
  savedReport: null,
  hasUnsavedChanges: false,
});

const DEFAULT_CRITERIA: SeverityCriteria = {
  lowMaxAreaPct: 0.45,
  moderateMaxAreaPct: 2.0,
  highMaxAreaPct: 5.0,
  maxAllowedDiffPct: 1.5,
  maxLowDefectsBeforeReview: 3,
  ignoreLightingAndBackground: true,
  strictConformityCheck: true,
  expiringSoonDays: 30,
  mandatoryExpiryRequired: true,
};

function computeClientSideVerdict(
  regions: DefectRegion[],
  diffPct: number,
  criteria: SeverityCriteria,
  expiry?: ExpiryDateInspection | null,
): { verdict: OverallVerdict; rationale: string } {
  if (expiry?.status === 'expired' || expiry?.status === 'date_mismatch') {
    return {
      verdict: 'fail',
      rationale: `FAIL: ${expiry.note}`,
    };
  }

  const active = regions.filter((r) => r.status !== 'rejected');
  const critCount = active.filter((r) => r.severity === 'critical').length;
  const highCount = active.filter((r) => r.severity === 'high').length;
  const modCount = active.filter((r) => r.severity === 'moderate').length;
  const lowCount = active.filter((r) => r.severity === 'low').length;
  const conformityCount = active.filter((r) => r.isConformityIssue).length;
  const maxDiff = criteria.maxAllowedDiffPct ?? 1.5;
  const maxLow = criteria.maxLowDefectsBeforeReview ?? 3;

  if (critCount > 0 || highCount > 0) {
    return {
      verdict: 'fail',
      rationale: `FAIL: ${critCount} critical and ${highCount} high-severity defects exceed acceptance criteria.`,
    };
  }
  if (conformityCount > 0 && criteria.strictConformityCheck !== false) {
    return {
      verdict: 'manual_review',
      rationale: `MANUAL REVIEW: ${conformityCount} product conformity mismatch${conformityCount === 1 ? '' : 'es'} detected.`,
    };
  }
  if (modCount >= 3 || (active.length > 0 && diffPct > maxDiff * 3)) {
    return {
      verdict: 'fail',
      rationale: `FAIL: ${modCount} moderate defects / ${diffPct.toFixed(2)}% delta exceeds fail limit.`,
    };
  }
  if (
    expiry &&
    (expiry.status === 'expiring_soon' ||
      expiry.status === 'manual_review' ||
      expiry.status === 'unreadable' ||
      (expiry.status === 'date_missing' && criteria.mandatoryExpiryRequired !== false))
  ) {
    return {
      verdict: 'manual_review',
      rationale: `MANUAL REVIEW: ${expiry.note}`,
    };
  }
  if (modCount > 0 || lowCount > maxLow || (active.length > 0 && diffPct > maxDiff)) {
    return {
      verdict: 'manual_review',
      rationale: `MANUAL REVIEW: ${modCount} moderate and ${lowCount} low-severity findings require inspector sign-off.`,
    };
  }
  return {
    verdict: 'pass',
    rationale:
      active.length === 0
        ? `PASS: No physical or specification conformity defects detected (${diffPct.toFixed(2)}% compensated delta).`
        : `PASS: ${lowCount} minor cosmetic issue${lowCount === 1 ? '' : 's'} within acceptance limits.`,
  };
}

export function InspectPage() {
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  const { firebaseUser, user } = useAuth();

  const [customProductName, setCustomProductName] = useState<string>('');
  const [customProductSku, setCustomProductSku] = useState<string>('');
  const [customProductCategory, setCustomProductCategory] = useState<string>(PRODUCT_CATEGORIES[0]);
  const [capabilities, setCapabilities] = useState<VisionCapabilities | null>(null);

  const [activeView, setActiveView] = useState<ProductViewAngle>('front');
  const [views, setViews] = useState<Record<ProductViewAngle, ViewInspectionState>>({
    front: createEmptyViewState(),
    back: createEmptyViewState(),
    left: createEmptyViewState(),
    right: createEmptyViewState(),
    top: createEmptyViewState(),
    bottom: createEmptyViewState(),
  });

  const [sensitivity, setSensitivity] = useState<number>(32);
  const [criteriaOpen, setCriteriaOpen] = useState<boolean>(false);
  const [criteria, setCriteria] = useState<SeverityCriteria>(DEFAULT_CRITERIA);

  const [inspectionMode, setInspectionMode] = useState<'single' | 'batch'>(() =>
    searchParams.get('mode') === 'batch' ? 'batch' : 'single',
  );
  const [analyzing, setAnalyzing] = useState(false);
  const [analysisError, setAnalysisError] = useState<string | null>(null);
  const [savingReport, setSavingReport] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [exportingPdf, setExportingPdf] = useState(false);
  const [activeTab, setActiveTab] = useState<'compare' | 'report'>('compare');

  useEffect(() => {
    if (searchParams.get('mode') === 'batch') {
      setInspectionMode('batch');
    }
  }, [searchParams]);

  const currentViewState = views[activeView];

  const updateViewState = (
    angle: ProductViewAngle,
    updater: (prev: ViewInspectionState) => ViewInspectionState,
  ) => {
    setViews((prev) => ({
      ...prev,
      [angle]: updater(prev[angle]),
    }));
  };

  useEffect(() => {
    api
      .getVisionCapabilities()
      .then((capRes) => {
        setCapabilities(capRes || null);
      })
      .catch((err) => {
        setAnalysisError(err?.message || 'Failed to load vision engine capabilities.');
      });
  }, []);

  const resolveProductFields = (
    detectedName?: string | null,
    detectedModel?: string | null,
    detectedCategory?: string | null,
  ) => {
    const baseFilename = currentViewState.originalImg?.name?.replace(/\.[^.]+$/, '') || '';
    const resolvedName =
      customProductName.trim() || detectedName?.trim() || baseFilename || 'Uploaded Product';
    const resolvedSku =
      customProductSku.trim().toUpperCase() ||
      detectedModel?.trim().toUpperCase() ||
      'CUSTOM-UNIT';
    const resolvedCategory =
      customProductCategory.trim() || detectedCategory?.trim() || 'Industrial Product';
    return {
      productId: 'dynamic',
      productSku: resolvedSku,
      productName: resolvedName,
      productCategory: resolvedCategory,
    };
  };

  const runAnalysisForView = async (angle: ProductViewAngle, viewData: ViewInspectionState) => {
    if (!viewData.originalImg || !viewData.actualImg) return;

    const fd = new FormData();
    if (viewData.originalImg.file) {
      fd.append('originalImage', viewData.originalImg.file);
    } else if (viewData.originalImg.serverUrl) {
      fd.append('originalImageUrl', viewData.originalImg.serverUrl);
    }

    if (viewData.actualImg.file) {
      fd.append('actualImage', viewData.actualImg.file);
    } else if (viewData.actualImg.serverUrl) {
      fd.append('actualImageUrl', viewData.actualImg.serverUrl);
    }

    fd.append('sensitivity', String(sensitivity));
    fd.append('viewAngle', angle);
    fd.append('severityCriteria', JSON.stringify(criteria));

    if (customProductName.trim()) fd.append('hintProductName', customProductName.trim());
    if (customProductSku.trim()) fd.append('hintProductModel', customProductSku.trim());
    if (customProductCategory.trim()) fd.append('hintProductCategory', customProductCategory.trim());

    const res = await api.analyzeInspection(fd);
    const nextRegions = Array.isArray(res?.regions) ? res.regions : [];
    const diffPct = Number.isFinite(Number(res?.differencePercentage))
      ? Number(res.differencePercentage)
      : 0;

    const normalizedAnalysis: VisionAnalysisResult = {
      ...res,
      regions: nextRegions,
      differencePercentage: diffPct,
    };

    if (res.storedProduct && firebaseUser?.uid) {
      void recordDetectedProductToCloud(
        firebaseUser.uid,
        firebaseUser.displayName || user?.name || 'Inspector',
        res.storedProduct,
      ).catch(() => {});
    }

    const resolvedProduct = resolveProductFields(
      normalizedAnalysis.detectedProductName,
      normalizedAnalysis.detectedProductModel,
      normalizedAnalysis.detectedProductCategory,
    );

    if (!customProductName.trim() && normalizedAnalysis.detectedProductName) {
      setCustomProductName(normalizedAnalysis.detectedProductName);
    }
    if (!customProductSku.trim() && normalizedAnalysis.detectedProductModel) {
      setCustomProductSku(normalizedAnalysis.detectedProductModel);
    }

    const verdictCalc =
      normalizedAnalysis.recommendedVerdict && normalizedAnalysis.recommendedVerdict !== 'pending'
        ? {
            verdict: normalizedAnalysis.recommendedVerdict,
            rationale: normalizedAnalysis.verdictRationale || '',
          }
        : computeClientSideVerdict(nextRegions, diffPct, criteria);

    const activeDefectCount = nextRegions.filter((r) => r.status !== 'rejected').length;
    const engineLabel =
      normalizedAnalysis.detectionEngine === 'yolo'
        ? `YOLO (${normalizedAnalysis.modelName || 'configured weights'})`
        : normalizedAnalysis.aiEnrichmentModel
          ? `Aligned CV + ${normalizedAnalysis.aiEnrichmentModel}`
          : 'Aligned CV Pixel Difference';
    const productLabel = `${resolvedProduct.productSku} (${resolvedProduct.productName})`;
    const expirySummaryNote =
      normalizedAnalysis.expiryInspection &&
      normalizedAnalysis.expiryInspection.status !== 'not_applicable'
        ? ` Expiry check: ${normalizedAnalysis.expiryInspection.note}`
        : '';
    const autoNotes = `Industrial inspection completed for ${productLabel} [${angle.toUpperCase()} view] via ${engineLabel}. ${verdictCalc.rationale} Active defects: ${activeDefectCount}, compensated difference area: ${diffPct.toFixed(2)}%.${expirySummaryNote}`;

    let savedReport: InspectionReport | null = null;
    try {
    const saved = await api.saveReport({
        productId: resolvedProduct.productId,
        productSku: resolvedProduct.productSku,
        productName: resolvedProduct.productName,
        productCategory: resolvedProduct.productCategory,
        viewAngle: angle,
        originalImageUrl: normalizedAnalysis.originalImageUrl,
        actualImageUrl: normalizedAnalysis.actualImageUrl,
        diffOverlayUrl: normalizedAnalysis.diffOverlayUrl,
        diffImageUrl: normalizedAnalysis.diffImageUrl,
        imageWidth: normalizedAnalysis.imageWidth,
        imageHeight: normalizedAnalysis.imageHeight,
        detectionEngine: normalizedAnalysis.detectionEngine,
        modelName: normalizedAnalysis.modelName,
        aiEnrichmentModel: normalizedAnalysis.aiEnrichmentModel,
        alignmentApplied: normalizedAnalysis.alignmentApplied,
        lightingNormalized: normalizedAnalysis.lightingNormalized,
        sensitivity,
        differencePercentage: normalizedAnalysis.differencePercentage,
        regions: nextRegions,
        overallVerdict: verdictCalc.verdict,
        verdictRationale: verdictCalc.rationale,
        severityCriteria: criteria,
        expiryInspection: normalizedAnalysis.expiryInspection || null,
        reviewerSummaryNotes: autoNotes,
        status: 'draft',
      });
      savedReport = saved.report;
    } catch (reportErr: any) {
      setSaveError(
        reportErr?.message ||
          'Analysis completed, but automatic report creation failed. You can save manually below.',
      );
    }

    updateViewState(angle, (prev) => ({
      ...prev,
      analysis: normalizedAnalysis,
      regions: nextRegions,
      selectedRegionId: nextRegions[0]?.id || null,
      overallVerdict: verdictCalc.verdict,
      verdictRationale: verdictCalc.rationale,
      summaryNotes: autoNotes,
      savedReport,
      hasUnsavedChanges: false,
    }));
  };

  const handleCompareAndDetect = async () => {
    if (!currentViewState.originalImg || !currentViewState.actualImg) return;
    setAnalyzing(true);
    setAnalysisError(null);
    setSaveError(null);
    try {
      await runAnalysisForView(activeView, currentViewState);
    } catch (err: any) {
      setAnalysisError(err?.message || 'Defect detection analysis failed.');
    } finally {
      setAnalyzing(false);
    }
  };

  const pairedViews = PRODUCT_VIEW_ANGLES.filter(
    (v) => Boolean(views[v.id].originalImg && views[v.id].actualImg),
  );

  const handleAnalyzeAllPairedViews = async () => {
    if (pairedViews.length === 0) return;
    setAnalyzing(true);
    setAnalysisError(null);
    setSaveError(null);
    try {
      for (const v of pairedViews) {
        await runAnalysisForView(v.id, views[v.id]);
      }
    } catch (err: any) {
      setAnalysisError(err?.message || 'Multi-view inspection failed.');
    } finally {
      setAnalyzing(false);
    }
  };

  const handleUpdateRegion = (id: string, patch: Partial<DefectRegion>) => {
    updateViewState(activeView, (prev) => {
      const nextRegions = prev.regions.map((r) => (r.id === id ? { ...r, ...patch } : r));
      const recalc = prev.analysis
        ? computeClientSideVerdict(
            nextRegions,
            prev.analysis.differencePercentage,
            criteria,
            prev.analysis.expiryInspection,
          )
        : { verdict: prev.overallVerdict, rationale: prev.verdictRationale };
      return {
        ...prev,
        regions: nextRegions,
        overallVerdict: recalc.verdict,
        verdictRationale: recalc.rationale,
        hasUnsavedChanges: Boolean(prev.savedReport),
      };
    });
  };

  const handleCreateManualRegion = (bbox: BoundingBox, customLabel?: string) => {
    const newId = `man_${Date.now().toString(36)}`;
    const imgW = currentViewState.analysis?.imageWidth || currentViewState.actualImg?.width || 960;
    const imgH = currentViewState.analysis?.imageHeight || currentViewState.actualImg?.height || 720;
    const areaPx = Math.round(bbox.width * imgW * bbox.height * imgH);
    const labelText = customLabel?.trim() || 'Manual Defect';
    const manual: DefectRegion = {
      id: newId,
      source: 'manual',
      bbox,
      pixelArea: areaPx,
      areaRatio: Number((bbox.width * bbox.height * 100).toFixed(2)),
      areaName: 'Manual Selection',
      locationDescription: `Manual region (${Math.round(bbox.x * 100)}%, ${Math.round(bbox.y * 100)}%)`,
      defectCategory: 'Surface',
      classification: labelText,
      isConformityIssue: false,
      confidence: null,
      severity: 'moderate',
      status: 'manual',
      expectedCondition: 'Matches Master Reference surface finish.',
      actualCondition: `Manually flagged defect region (${labelText}) during inspection review.`,
      recommendedAction: 'Inspect flagged region and verify against acceptance spec.',
      measurementStatus: 'Measurement unavailable',
      reviewerNotes: 'Manually annotated by inspector',
      createdBy: 'Human Reviewer',
    };
    updateViewState(activeView, (prev) => {
      const nextRegions = [manual, ...prev.regions];
      const recalc = prev.analysis
        ? computeClientSideVerdict(
            nextRegions,
            prev.analysis.differencePercentage,
            criteria,
            prev.analysis.expiryInspection,
          )
        : { verdict: prev.overallVerdict, rationale: prev.verdictRationale };
      return {
        ...prev,
        regions: nextRegions,
        selectedRegionId: newId,
        overallVerdict: recalc.verdict,
        verdictRationale: recalc.rationale,
        hasUnsavedChanges: Boolean(prev.savedReport),
      };
    });
  };

  const handleDeleteManualRegion = (id: string) => {
    updateViewState(activeView, (prev) => {
      const nextRegions = prev.regions.filter((r) => r.id !== id);
      return {
        ...prev,
        regions: nextRegions,
        selectedRegionId: prev.selectedRegionId === id ? null : prev.selectedRegionId,
        hasUnsavedChanges: Boolean(prev.savedReport),
      };
    });
  };

  const handleSaveReport = async (finalize: boolean): Promise<InspectionReport | null> => {
    const { analysis, regions, overallVerdict, verdictRationale, summaryNotes, savedReport } =
      currentViewState;
    if (!analysis) return null;
    setSavingReport(true);
    setSaveError(null);
    const nextStatus = finalize ? 'finalized' : 'draft';
    const resolvedProduct = resolveProductFields(
      analysis.detectedProductName,
      analysis.detectedProductModel,
      analysis.detectedProductCategory,
    );
    try {
      const res = savedReport
        ? await api.updateReport(savedReport.id, {
            productId: resolvedProduct.productId,
            productSku: resolvedProduct.productSku,
            productName: resolvedProduct.productName,
            productCategory: resolvedProduct.productCategory,
            viewAngle: activeView,
            regions,
            overallVerdict,
            verdictRationale,
            expiryInspection: analysis.expiryInspection || null,
            reviewerSummaryNotes: summaryNotes,
            status: nextStatus,
          })
        : await api.saveReport({
            productId: resolvedProduct.productId,
            productSku: resolvedProduct.productSku,
            productName: resolvedProduct.productName,
            productCategory: resolvedProduct.productCategory,
            viewAngle: activeView,
            originalImageUrl: analysis.originalImageUrl,
            actualImageUrl: analysis.actualImageUrl,
            diffOverlayUrl: analysis.diffOverlayUrl,
            diffImageUrl: analysis.diffImageUrl,
            imageWidth: analysis.imageWidth,
            imageHeight: analysis.imageHeight,
            detectionEngine: analysis.detectionEngine,
            modelName: analysis.modelName,
            aiEnrichmentModel: analysis.aiEnrichmentModel,
            alignmentApplied: analysis.alignmentApplied,
            lightingNormalized: analysis.lightingNormalized,
            sensitivity,
            differencePercentage: analysis.differencePercentage,
            regions,
            overallVerdict,
            verdictRationale,
            severityCriteria: criteria,
            expiryInspection: analysis.expiryInspection || null,
            reviewerSummaryNotes: summaryNotes,
            status: nextStatus,
          });

      updateViewState(activeView, (prev) => ({
        ...prev,
        savedReport: res.report,
        hasUnsavedChanges: false,
      }));
      return res.report;
    } catch (err: any) {
      setSaveError(err?.message || 'Failed to save inspection report.');
      return null;
    } finally {
      setSavingReport(false);
    }
  };

  const handleDownloadPdf = async () => {
    const { analysis, regions, overallVerdict, verdictRationale, summaryNotes, savedReport } =
      currentViewState;
    if (!analysis || exportingPdf) return;
    setExportingPdf(true);
    setSaveError(null);
    try {
      const resolvedProduct = resolveProductFields(
        analysis.detectedProductName,
        analysis.detectedProductModel,
        analysis.detectedProductCategory,
      );
      const reportObj: InspectionReport = savedReport
        ? {
            ...savedReport,
            productName: resolvedProduct.productName,
            productSku: resolvedProduct.productSku,
            productCategory: resolvedProduct.productCategory,
            viewAngle: activeView,
            regions,
            overallVerdict,
            verdictRationale,
            expiryInspection: analysis.expiryInspection || savedReport.expiryInspection || null,
            reviewerSummaryNotes: summaryNotes,
          }
        : {
            id: 'preview',
            reportCode: `DV-${new Date().getFullYear()}-PREVIEW`,
            productId: resolvedProduct.productId,
            productSku: resolvedProduct.productSku,
            productName: resolvedProduct.productName,
            productCategory: resolvedProduct.productCategory,
            viewAngle: activeView,
            inspectorId: 'workspace_inspector',
            inspectorName: 'Robert Chen',
            originalImageUrl: analysis.originalImageUrl,
            actualImageUrl: analysis.actualImageUrl,
            diffOverlayUrl: analysis.diffOverlayUrl,
            diffImageUrl: analysis.diffImageUrl,
            imageWidth: analysis.imageWidth,
            imageHeight: analysis.imageHeight,
            detectionEngine: analysis.detectionEngine,
            modelName: analysis.modelName,
            aiEnrichmentModel: analysis.aiEnrichmentModel,
            alignmentApplied: analysis.alignmentApplied,
            lightingNormalized: analysis.lightingNormalized,
            sensitivity,
            differencePercentage: analysis.differencePercentage,
            flaggedCount: regions.length,
            regions,
            overallVerdict,
            verdictRationale,
            severityCriteria: criteria,
            expiryInspection: analysis.expiryInspection || null,
            reviewerSummaryNotes: summaryNotes,
            status: 'draft',
            createdAt: new Date().toISOString(),
            updatedAt: new Date().toISOString(),
          };

      await generateInspectionPdfReport({
        report: reportObj,
        regions,
        overallVerdict,
        summaryNotes,
      });
    } catch (err: any) {
      setSaveError(err?.message || 'Unable to build PDF report.');
    } finally {
      setExportingPdf(false);
    }
  };

  const canAnalyze = Boolean(currentViewState.originalImg && currentViewState.actualImg) && !analyzing;
  const activeOrigUrl =
    currentViewState.analysis?.originalImageUrl || currentViewState.originalImg?.previewUrl || '';
  const activeActUrl =
    currentViewState.analysis?.actualImageUrl || currentViewState.actualImg?.previewUrl || '';
  const activeProductDisplay = `${
    customProductSku.trim().toUpperCase() ||
    currentViewState.analysis?.detectedProductModel ||
    'CUSTOM-UNIT'
  } — ${
    customProductName.trim() ||
    currentViewState.analysis?.detectedProductName ||
    'Uploaded Product'
  }`;

  const panelProductName =
    customProductName.trim() ||
    currentViewState.analysis?.detectedProductName ||
    currentViewState.savedReport?.productName ||
    'Uploaded Product';
  const panelProductSku =
    customProductSku.trim().toUpperCase() ||
    currentViewState.analysis?.detectedProductModel ||
    currentViewState.savedReport?.productSku ||
    'CUSTOM-UNIT';

  const handlePanelDownloadPdf = async () => {
    const saved = currentViewState.savedReport;
    if (saved && !currentViewState.hasUnsavedChanges) {
      setExportingPdf(true);
      setSaveError(null);
      try {
        await api.downloadReport(saved.id, 'pdf', getPdfDownloadFilename(saved));
      } catch (err: any) {
        setSaveError(err?.message || 'Unable to download PDF report.');
      } finally {
        setExportingPdf(false);
      }
      return;
    }
    await handleDownloadPdf();
  };

  return (
    <div className="space-y-6">
      {/* Top Mode Switcher, Product, Category, Calibration & Primary Action Bar */}
      <section className="bg-[var(--bg-surface)] border border-[var(--border-color)] rounded-xl p-5 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-[var(--border-color)]">
          <div className="inline-flex items-center p-1 rounded-lg bg-[var(--bg-surface-elevated)] border border-[var(--border-color)] self-start">
            <button
              type="button"
              onClick={() => setInspectionMode('single')}
              className={`px-3.5 py-1.5 rounded-md text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                inspectionMode === 'single'
                  ? 'bg-[var(--btn-primary-bg)] text-[var(--btn-primary-text)] shadow-xs'
                  : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
              }`}
            >
              Single / Multi-View Comparison
            </button>
            <button
              type="button"
              onClick={() => setInspectionMode('batch')}
              className={`px-3.5 py-1.5 rounded-md text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                inspectionMode === 'batch'
                  ? 'bg-[var(--btn-primary-bg)] text-[var(--btn-primary-text)] shadow-xs'
                  : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
              }`}
            >
              Batch Processing Mode
            </button>
          </div>

          <div className="text-xs text-[var(--text-secondary)] font-mono-tabular">
            {capabilities?.geminiVisionConfigured
              ? 'AI Vision + Aligned CV Active'
              : 'Aligned Pixel Difference Active'}
          </div>
        </div>

        <div className="flex flex-col xl:flex-row xl:items-end justify-between gap-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 flex-1">
            <div>
              <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1.5">
                Product Name (Optional)
              </label>
              <input
                type="text"
                value={customProductName}
                onChange={(e) => setCustomProductName(e.target.value)}
                placeholder="Auto-detected if blank"
                className="w-full px-3 py-2 rounded-lg text-sm bg-[var(--bg-surface-elevated)] border border-[var(--border-color)] text-[var(--text-primary)]"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1.5">
                Model / SKU (Optional)
              </label>
              <input
                type="text"
                value={customProductSku}
                onChange={(e) => setCustomProductSku(e.target.value)}
                placeholder="e.g. CTRL-408"
                className="w-full px-3 py-2 rounded-lg text-sm bg-[var(--bg-surface-elevated)] border border-[var(--border-color)] text-[var(--text-primary)]"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1.5">
                Industrial Product Category
              </label>
              <select
                value={customProductCategory}
                onChange={(e) => setCustomProductCategory(e.target.value)}
                className="w-full px-3 py-2 rounded-lg text-sm bg-[var(--bg-surface-elevated)] border border-[var(--border-color)] text-[var(--text-primary)]"
              >
                {PRODUCT_CATEGORIES.map((cat) => (
                  <option key={cat} value={cat}>
                    {cat}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <div className="flex items-center justify-between text-xs font-medium text-[var(--text-secondary)] mb-1.5">
                <span>Pixel Sensitivity</span>
                <span className="font-mono-tabular text-[var(--accent-gold)]">
                  Δ ≥ {sensitivity} px
                </span>
              </div>
              <input
                type="range"
                min={16}
                max={64}
                step={2}
                value={sensitivity}
                onChange={(e) => setSensitivity(Number(e.target.value))}
                className="w-full accent-[var(--accent-gold)] cursor-pointer mt-2"
              />
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2.5 shrink-0">

            <button
              type="button"
              onClick={() => setCriteriaOpen((v) => !v)}
              className="flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-medium border border-[var(--border-color)] text-[var(--text-primary)] hover:border-[var(--accent-gold)] transition-colors cursor-pointer whitespace-nowrap"
            >
              <Sliders className="w-3.5 h-3.5 text-[var(--accent-gold)]" />
              <span>Acceptance Criteria</span>
              {criteriaOpen ? (
                <ChevronUp className="w-3.5 h-3.5" />
              ) : (
                <ChevronDown className="w-3.5 h-3.5" />
              )}
            </button>

            {inspectionMode === 'single' && pairedViews.length > 1 && (
              <button
                type="button"
                disabled={analyzing}
                onClick={() => void handleAnalyzeAllPairedViews()}
                className="flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-semibold border border-[var(--accent-gold)] text-[var(--accent-gold)] hover:bg-[#F59E0B]/10 transition-colors cursor-pointer disabled:opacity-45 whitespace-nowrap"
              >
                <Layers className="w-3.5 h-3.5" />
                <span>Inspect All Views ({pairedViews.length})</span>
              </button>
            )}

            {inspectionMode === 'single' && (
              <button
                type="button"
                disabled={!canAnalyze}
                onClick={() => void handleCompareAndDetect()}
                className="flex items-center gap-2 px-5 py-2.5 rounded-lg text-xs font-semibold bg-[var(--btn-primary-bg)] text-[var(--btn-primary-text)] hover:opacity-90 transition-colors cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed whitespace-nowrap"
              >
                {analyzing ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    <span>Comparing &amp; Detecting...</span>
                  </>
                ) : (
                  <>
                    <ScanSearch className="w-4 h-4" />
                    <span>Compare &amp; Detect</span>
                  </>
                )}
              </button>
            )}
          </div>
        </div>

        {/* Configurable Acceptance Criteria Drawer */}
        {criteriaOpen && (
          <div className="pt-3 border-t border-[var(--border-color)] space-y-3">
            <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
              <div>
                <label className="block text-[11px] text-[var(--text-secondary)] mb-1">
                  Max Allowed Delta (%)
                </label>
                <input
                  type="number"
                  step="0.1"
                  min="0.1"
                  max="20"
                  value={criteria.maxAllowedDiffPct ?? 1.5}
                  onChange={(e) =>
                    setCriteria((c) => ({ ...c, maxAllowedDiffPct: Number(e.target.value) }))
                  }
                  className="w-full px-2.5 py-1.5 rounded-lg text-xs font-mono-tabular bg-[var(--bg-surface-elevated)] border border-[var(--border-color)]"
                />
              </div>
              <div>
                <label className="block text-[11px] text-[var(--text-secondary)] mb-1">
                  Low Max Area (%)
                </label>
                <input
                  type="number"
                  step="0.05"
                  min="0.05"
                  max="10"
                  value={criteria.lowMaxAreaPct}
                  onChange={(e) =>
                    setCriteria((c) => ({ ...c, lowMaxAreaPct: Number(e.target.value) }))
                  }
                  className="w-full px-2.5 py-1.5 rounded-lg text-xs font-mono-tabular bg-[var(--bg-surface-elevated)] border border-[var(--border-color)]"
                />
              </div>
              <div>
                <label className="block text-[11px] text-[var(--text-secondary)] mb-1">
                  Moderate Max Area (%)
                </label>
                <input
                  type="number"
                  step="0.1"
                  min="0.2"
                  max="25"
                  value={criteria.moderateMaxAreaPct}
                  onChange={(e) =>
                    setCriteria((c) => ({ ...c, moderateMaxAreaPct: Number(e.target.value) }))
                  }
                  className="w-full px-2.5 py-1.5 rounded-lg text-xs font-mono-tabular bg-[var(--bg-surface-elevated)] border border-[var(--border-color)]"
                />
              </div>
              <div>
                <label className="block text-[11px] text-[var(--text-secondary)] mb-1">
                  High Max Area (%)
                </label>
                <input
                  type="number"
                  step="0.5"
                  min="1"
                  max="50"
                  value={criteria.highMaxAreaPct ?? 5.0}
                  onChange={(e) =>
                    setCriteria((c) => ({ ...c, highMaxAreaPct: Number(e.target.value) }))
                  }
                  className="w-full px-2.5 py-1.5 rounded-lg text-xs font-mono-tabular bg-[var(--bg-surface-elevated)] border border-[var(--border-color)]"
                />
              </div>
              <div>
                <label className="block text-[11px] text-[var(--text-secondary)] mb-1">
                  Max Low Issues (PASS)
                </label>
                <input
                  type="number"
                  step="1"
                  min="0"
                  max="20"
                  value={criteria.maxLowDefectsBeforeReview ?? 3}
                  onChange={(e) =>
                    setCriteria((c) => ({
                      ...c,
                      maxLowDefectsBeforeReview: Number(e.target.value),
                    }))
                  }
                  className="w-full px-2.5 py-1.5 rounded-lg text-xs font-mono-tabular bg-[var(--bg-surface-elevated)] border border-[var(--border-color)]"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-[11px] text-[var(--text-secondary)] mb-1">
                  Expiring Soon Threshold (days)
                </label>
                <input
                  type="number"
                  step="1"
                  min="1"
                  max="180"
                  value={criteria.expiringSoonDays ?? 30}
                  onChange={(e) =>
                    setCriteria((c) => ({ ...c, expiringSoonDays: Number(e.target.value) }))
                  }
                  className="w-full px-2.5 py-1.5 rounded-lg text-xs font-mono-tabular bg-[var(--bg-surface-elevated)] border border-[var(--border-color)]"
                />
              </div>
              <div className="flex items-end pb-1">
                <label className="inline-flex items-center gap-2 text-xs text-[var(--text-primary)] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={criteria.mandatoryExpiryRequired !== false}
                    onChange={(e) =>
                      setCriteria((c) => ({ ...c, mandatoryExpiryRequired: e.target.checked }))
                    }
                    className="accent-[var(--accent-gold)]"
                  />
                  <span>Mandatory expiry date check</span>
                </label>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-5 text-xs text-[var(--text-primary)]">
              <label className="inline-flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={criteria.ignoreLightingAndBackground !== false}
                  onChange={(e) =>
                    setCriteria((c) => ({
                      ...c,
                      ignoreLightingAndBackground: e.target.checked,
                    }))
                  }
                  className="accent-[var(--accent-gold)]"
                />
                <span>Compensate lighting, camera angle &amp; background differences</span>
              </label>

              <label className="inline-flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={criteria.strictConformityCheck !== false}
                  onChange={(e) =>
                    setCriteria((c) => ({ ...c, strictConformityCheck: e.target.checked }))
                  }
                  className="accent-[var(--accent-gold)]"
                />
                <span>Treat brand, model &amp; label mismatches as conformity review triggers</span>
              </label>
            </div>
          </div>
        )}
      </section>

      {/* Inline tabs: keep the full comparison workflow and the structured report together. */}
      <div className="inline-flex items-center p-1 rounded-lg bg-[var(--bg-surface-elevated)] border border-[var(--border-color)]">
        <button
          type="button"
          onClick={() => setActiveTab('compare')}
          className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-md text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap ${
            activeTab === 'compare'
              ? 'bg-[var(--btn-primary-bg)] text-[var(--btn-primary-text)] shadow-xs'
              : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
          }`}
        >
          <ScanSearch className="w-3.5 h-3.5" />
          <span>Comparison &amp; Detection</span>
        </button>
        <button
          type="button"
          onClick={() => setActiveTab('report')}
          className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-md text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap ${
            activeTab === 'report'
              ? 'bg-[var(--btn-primary-bg)] text-[var(--btn-primary-text)] shadow-xs'
              : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
          }`}
        >
          <FileText className="w-3.5 h-3.5" />
          <span>Defect Report</span>
          {currentViewState.regions.length > 0 && (
            <span className="ml-0.5 px-1.5 py-0.5 rounded-full bg-[#F59E0B]/15 text-[var(--accent-gold)] text-[10px] font-mono-tabular">
              {currentViewState.regions.filter((r) => r.status !== 'rejected').length}
            </span>
          )}
        </button>
      </div>

      {activeTab === 'report' ? (
        <DefectReportPanel
          report={currentViewState.savedReport}
          regions={currentViewState.regions}
          overallVerdict={currentViewState.overallVerdict}
          verdictRationale={currentViewState.verdictRationale}
          productName={panelProductName}
          productSku={panelProductSku}
          batchCode={currentViewState.savedReport?.reportCode || 'LIVE-INSPECTION'}
          operatorName={currentViewState.savedReport?.inspectorName || user?.name || 'Inspector'}
          viewAngle={activeView}
          canDownload={Boolean(currentViewState.analysis || currentViewState.savedReport)}
          downloadingPdf={exportingPdf}
          onDownloadPdf={handlePanelDownloadPdf}
          onOpenReport={(id) => navigate(`/reports/${id}`)}
        />
      ) : inspectionMode === 'batch' ? (
        <BatchInspectionPanel
          productName={customProductName}
          productSku={customProductSku}
          productCategory={customProductCategory}
          viewAngle={activeView}
          onChangeViewAngle={setActiveView}
          sensitivity={sensitivity}
          criteria={criteria}
          onOpenReport={(id) => navigate(`/reports/${id}`)}
          onGoToDashboard={() => navigate('/dashboard')}
        />
      ) : (
        <>
          {/* Multi-View Product Angle Switcher (Front, Back, Left, Right, Top, Bottom) */}
          <section className="bg-[var(--bg-surface)] border border-[var(--border-color)] rounded-xl p-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-1.5">
          {PRODUCT_VIEW_ANGLES.map((v) => {
            const state = views[v.id];
            const isActive = activeView === v.id;
            const hasPair = Boolean(state.originalImg && state.actualImg);
            const verdict = state.analysis ? state.overallVerdict : null;

            return (
              <button
                key={v.id}
                type="button"
                onClick={() => setActiveView(v.id)}
                className={`flex items-center gap-2 px-3.5 py-2 rounded-lg text-xs font-medium border transition-colors cursor-pointer whitespace-nowrap ${
                  isActive
                    ? 'bg-[var(--btn-primary-bg)] text-[var(--btn-primary-text)] border-[var(--accent-gold)]'
                    : 'bg-[var(--bg-surface-elevated)] text-[var(--text-secondary)] border-[var(--border-color)] hover:text-[var(--text-primary)]'
                }`}
              >
                <span>{v.label} View</span>
                {verdict && verdict !== 'pending' ? (
                  <span
                    className={`font-mono-tabular text-[10px] font-semibold ${
                      isActive
                        ? 'opacity-90'
                        : verdict === 'pass'
                          ? 'text-[#10B981]'
                          : verdict === 'fail'
                            ? 'text-[#E11D48]'
                            : 'text-[var(--accent-gold)]'
                    }`}
                  >
                    · {formatVerdictLabel(verdict)}
                  </span>
                ) : hasPair ? (
                  <span className="font-mono-tabular text-[10px] opacity-80">· Ready</span>
                ) : null}
              </button>
            );
          })}
        </div>

        <div className="text-xs text-[var(--text-secondary)] font-mono-tabular shrink-0 px-1">
          {capabilities?.geminiVisionConfigured
            ? 'AI Vision + Aligned CV Active'
            : 'Aligned Pixel Difference Active'}
        </div>
      </section>

      {/* Saved / Auto-Created Report Banner */}
      {currentViewState.analysis && !analyzing && (
        <section
          className={`rounded-xl border p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-4 ${
            currentViewState.overallVerdict === 'pass'
              ? 'border-[#10B981]/45 bg-[#10B981]/10'
              : currentViewState.overallVerdict === 'fail'
                ? 'border-[#E11D48]/45 bg-[#E11D48]/10'
                : 'border-[#F59E0B]/45 bg-[#F59E0B]/10'
          }`}
        >
          <div className="flex items-start gap-3 min-w-0">
            <div className="w-9 h-9 rounded-lg bg-[var(--bg-surface)] border border-[var(--border-color)] flex items-center justify-center text-[var(--accent-gold)] shrink-0">
              <FileCheck2 className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-sm font-semibold text-[var(--text-primary)]">
                  Overall Inspection Result: {formatVerdictLabel(currentViewState.overallVerdict)}
                </span>
                {currentViewState.savedReport && (
                  <span className="font-mono-tabular text-xs text-[var(--text-secondary)]">
                    · {currentViewState.savedReport.reportCode} (
                    {currentViewState.savedReport.status === 'finalized' ? 'Finalized' : 'Draft'})
                  </span>
                )}
                {currentViewState.analysis.expiryInspection &&
                  (currentViewState.analysis.expiryInspection.status !== 'not_applicable' ||
                    currentViewState.analysis.expiryInspection.ocrApplied) && (
                    <span
                      className={`px-2 py-0.5 rounded text-[10px] font-mono-tabular font-semibold uppercase border ${
                        currentViewState.analysis.expiryInspection.status === 'expired' ||
                        currentViewState.analysis.expiryInspection.status === 'unreadable'
                          ? 'bg-[#E11D48] text-white border-[#E11D48]'
                          : currentViewState.analysis.expiryInspection.status === 'expiring_soon'
                            ? 'bg-[#F59E0B] text-white border-[#F59E0B]'
                            : currentViewState.analysis.expiryInspection.status === 'valid'
                              ? 'bg-[#10B981] text-white border-[#10B981]'
                              : 'bg-[var(--bg-surface-elevated)] text-[var(--text-secondary)] border-[var(--border-color)]'
                      }`}
                    >
                      {currentViewState.analysis.expiryInspection.ocrApplied ? 'OCR EXP: ' : 'EXP: '}
                      {currentViewState.analysis.expiryInspection.detectedExpiryText ||
                        currentViewState.analysis.expiryInspection.status.replace('_', ' ')}
                      {currentViewState.analysis.expiryInspection.parsedExpiryIsoDate
                        ? ` (${currentViewState.analysis.expiryInspection.parsedExpiryIsoDate})`
                        : ''}
                    </span>
                  )}
              </div>
              <p className="text-xs text-[var(--text-secondary)] mt-0.5">
                {currentViewState.verdictRationale ||
                  `${activeProductDisplay} · ${activeView.toUpperCase()} view · ${currentViewState.analysis.differencePercentage.toFixed(2)}% delta`}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            {currentViewState.savedReport && !currentViewState.hasUnsavedChanges ? (
              <button
  type="button"
  onClick={() => void api.downloadReport(currentViewState.savedReport!.id, 'pdf', getPdfDownloadFilename(currentViewState.savedReport!))}
  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-semibold bg-[var(--btn-primary-bg)] text-[var(--btn-primary-text)] hover:opacity-90 transition-colors whitespace-nowrap"
>
  <FileText className="w-3.5 h-3.5" />
  <span>Download PDF Report</span>
</button>
            ) : (
              <button
                type="button"
                disabled={exportingPdf}
                onClick={() => void handleDownloadPdf()}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-semibold bg-[var(--btn-primary-bg)] text-[var(--btn-primary-text)] hover:opacity-90 transition-colors cursor-pointer disabled:opacity-60 whitespace-nowrap"
              >
                {exportingPdf ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <FileText className="w-3.5 h-3.5" />
                )}
                <span>{exportingPdf ? 'Building PDF...' : 'Download PDF Report'}</span>
              </button>
            )}
          </div>
        </section>
      )}

      {/* MODULE 1: MASTER REFERENCE & TEST IMAGE UPLOAD + CAMERA CAPTURE */}
      <section className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-2.5 rounded-xl bg-[var(--bg-surface)] border border-[var(--border-color)]">
          <div className="flex items-center gap-3 min-w-0">
            <img
              src="/images/natures-best-bottle.png"
              alt="Nature's Best 250 ml Crystal Glass Reference"
              className="w-8 h-12 object-contain rounded bg-[var(--bg-surface-elevated)] border border-[var(--border-color)] p-0.5 shrink-0"
            />
            <div className="min-w-0">
              <div className="text-xs font-semibold text-[var(--text-primary)] truncate">
                Nature&apos;s Best 250 ml Crystal Glass Master Reference
              </div>
              <div className="text-[11px] text-[var(--text-secondary)] truncate">
                Clear flint glass · Natural amber-orange #D46F14 / #E5881E core · Brushed gold #D4AF37 cap · Batch ON2506
              </div>
            </div>
          </div>
          <button
            type="button"
            onClick={async () => {
              try {
                const res = await fetch('/images/natures-best-bottle.jpg');
                const blob = await res.blob();
                const file = new File([blob], 'natures-best-250ml-master.jpg', { type: 'image/jpeg' });
                const previewUrl = URL.createObjectURL(blob);
                const imgEl = new Image();
                imgEl.onload = () => {
                  updateViewState(activeView, () => ({
                    ...createEmptyViewState(),
                    originalImg: {
                      file,
                      previewUrl,
                      name: 'natures-best-250ml-master.jpg',
                      sizeBytes: blob.size,
                      width: imgEl.naturalWidth || 571,
                      height: imgEl.naturalHeight || 1024,
                      format: 'JPEG',
                    },
                    actualImg: currentViewState.actualImg,
                  }));
                  if (!customProductName.trim()) {
                    setCustomProductName("Nature's Best Orange Juice (250 ml)");
                  }
                  if (!customProductSku.trim()) {
                    setCustomProductSku('NB-OJ-250');
                  }
                };
                imgEl.src = previewUrl;
              } catch {
                /* ignore */
              }
            }}
            className="px-3 py-1.5 rounded-lg text-xs font-semibold bg-[#F59E0B]/15 text-[#F59E0B] border border-[#F59E0B]/40 hover:bg-[#F59E0B]/25 transition-colors cursor-pointer shrink-0"
          >
            Load Nature&apos;s Best Glass Master
          </button>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        <UploadZone
          label={`01. Master / Reference Product Image (${activeView.toUpperCase()})`}
          subtitle="Upload or capture the golden reference unit for this view angle"
          image={currentViewState.originalImg}
          onSelect={(next) => {
            updateViewState(activeView, () => ({
              ...createEmptyViewState(),
              originalImg: next,
              actualImg: currentViewState.actualImg,
            }));
          }}
          onRemove={() => {
            updateViewState(activeView, () => ({
              ...createEmptyViewState(),
              originalImg: null,
              actualImg: currentViewState.actualImg,
            }));
          }}
          accent="gold"
        />

        <UploadZone
          label={`02. Test / Inspected Product Image (${activeView.toUpperCase()})`}
          subtitle="Upload or capture the test unit to inspect against Master Reference"
          image={currentViewState.actualImg}
          onSelect={(next) => {
            updateViewState(activeView, () => ({
              ...createEmptyViewState(),
              originalImg: currentViewState.originalImg,
              actualImg: next,
            }));
          }}
          onRemove={() => {
            updateViewState(activeView, () => ({
              ...createEmptyViewState(),
              originalImg: currentViewState.originalImg,
              actualImg: null,
            }));
          }}
          accent="burgundy"
        />
        </div>
      </section>

      {analysisError && (
        <div className="flex items-center gap-2 text-sm text-[#E11D48] bg-[#E11D48]/10 border border-[#E11D48]/30 rounded-xl p-4">
          <AlertCircle className="w-4 h-4 shrink-0" />
          <span>{analysisError}</span>
        </div>
      )}

      {/* MODULE 2: INTERACTIVE COMPARISON & DEFECT VISUALIZATION STAGE */}
      {activeOrigUrl && activeActUrl && (
        <section className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="font-display text-lg font-semibold text-[var(--text-primary)]">
              Interactive Comparison &amp; Defect Localization ({activeView.toUpperCase()} View)
            </h2>
            {!currentViewState.analysis && !analyzing && (
              <span className="text-xs text-[var(--text-secondary)]">
                Click{' '}
                <strong className="text-[var(--accent-gold)]">Compare &amp; Detect</strong>{' '}
                above to align images, detect defects, and classify conformity.
              </span>
            )}
          </div>

          <ComparisonStage
            originalUrl={activeOrigUrl}
            actualUrl={activeActUrl}
            diffOverlayUrl={currentViewState.analysis?.diffOverlayUrl || null}
            diffImageUrl={currentViewState.analysis?.diffImageUrl || null}
            imageWidth={
              currentViewState.analysis?.imageWidth || currentViewState.originalImg?.width || 960
            }
            imageHeight={
              currentViewState.analysis?.imageHeight || currentViewState.originalImg?.height || 720
            }
            regions={currentViewState.regions}
            selectedRegionId={currentViewState.selectedRegionId}
            onSelectRegion={(id) =>
              updateViewState(activeView, (prev) => ({ ...prev, selectedRegionId: id }))
            }
            onCreateManualRegion={handleCreateManualRegion}
          />
        </section>
      )}

      {/* Analyzing Loading State */}
      {analyzing && (
        <section className="bg-[var(--bg-surface)] border border-[var(--border-color)] rounded-xl p-8 flex flex-col items-center justify-center text-center gap-3">
          <Loader2 className="w-8 h-8 animate-spin text-[var(--accent-gold)]" />
          <div>
            <p className="font-display text-base font-semibold">
              Aligning Images, Running AI Defect Inspection &amp; OCR Expiry Validation
            </p>
            <p className="text-xs text-[var(--text-secondary)] mt-1">
              Evaluating dimensional, surface, assembly conformity, and extracting expiry dates for juice &amp; beauty products...
            </p>
          </div>
        </section>
      )}

      {/* MODULES 3, 4 & 5: DEFECT DETAILS & INSPECTION REPORT SIGN-OFF */}
      {currentViewState.analysis && !analyzing && (
        <section className="space-y-5">
          {/* Stored-in-Overview Confirmation & Proceed Bar */}
          <div className="bg-[var(--bg-surface)] border border-[#10B981]/45 rounded-xl px-5 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex items-center gap-2.5 text-xs">
              <PackageCheck className="w-4 h-4 text-[#10B981] shrink-0" />
              <span className="text-[var(--text-primary)]">
                Detected product{' '}
                <strong>
                  {currentViewState.analysis.storedProduct?.name ||
                    currentViewState.analysis.detectedProductName ||
                    customProductName.trim() ||
                    'Inspected Product'}
                </strong>{' '}
                is stored in <strong>Overview</strong>.
              </span>
            </div>
            <button
              type="button"
              disabled={savingReport}
              onClick={async () => {
                if (currentViewState.hasUnsavedChanges) {
                  await handleSaveReport(false);
                }
                navigate('/dashboard');
              }}
              className="flex items-center justify-center gap-2 px-4 py-2 rounded-lg text-xs font-semibold bg-[#10B981] text-white hover:bg-[#059669] transition-colors cursor-pointer whitespace-nowrap shrink-0"
            >
              <span>Proceed to Overview</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>

          <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
          <div className="xl:col-span-7">
            <DefectAnalysisPanel
              detectionEngine={currentViewState.analysis.detectionEngine}
              modelName={currentViewState.analysis.modelName}
              runtimeBackend={currentViewState.analysis.runtimeBackend}
              alignmentApplied={currentViewState.analysis.alignmentApplied}
              lightingNormalized={currentViewState.analysis.lightingNormalized}
              differencePercentage={currentViewState.analysis.differencePercentage}
              imageWidth={currentViewState.analysis.imageWidth}
              imageHeight={currentViewState.analysis.imageHeight}
              detectedProductName={currentViewState.analysis.detectedProductName}
              detectedProductModel={currentViewState.analysis.detectedProductModel}
              detectedProductCategory={currentViewState.analysis.detectedProductCategory}
              aiEnrichmentApplied={currentViewState.analysis.aiEnrichmentApplied}
              aiEnrichmentModel={currentViewState.analysis.aiEnrichmentModel}
              aiEnrichmentNote={currentViewState.analysis.aiEnrichmentNote}
              environmentalVarianceNote={currentViewState.analysis.environmentalVarianceNote}
              severityCriteria={currentViewState.analysis.severityCriteria}
              expiryInspection={currentViewState.analysis.expiryInspection}
              regions={currentViewState.regions}
              selectedRegionId={currentViewState.selectedRegionId}
              onSelectRegion={(id) =>
                updateViewState(activeView, (prev) => ({ ...prev, selectedRegionId: id }))
              }
              onUpdateRegion={handleUpdateRegion}
              onDeleteManualRegion={handleDeleteManualRegion}
            />
          </div>

          <div className="xl:col-span-5 bg-[var(--bg-surface)] border border-[var(--border-color)] rounded-xl p-5 space-y-4">
            <div className="pb-3 border-b border-[var(--border-color)]">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 text-xs font-medium text-[var(--accent-gold)]">
                  <Sparkles className="w-3.5 h-3.5" />
                  <span>Inspection Report &amp; Disposition ({activeView.toUpperCase()})</span>
                </div>
                {currentViewState.savedReport && (
                  <span className="font-mono-tabular text-[11px] font-semibold text-[#10B981] dark:text-[#34D399]">
                    {currentViewState.savedReport.reportCode}
                  </span>
                )}
              </div>
              <h3 className="font-display text-lg font-semibold mt-1">
                Overall Status &amp; Report Export
              </h3>
            </div>

            <div>
              <label className="block text-xs font-medium text-[var(--text-secondary)] mb-2">
                Overall Inspection Result
              </label>
              <div className="grid grid-cols-3 gap-2">
                {(['pass', 'manual_review', 'fail'] as OverallVerdict[]).map((verdict) => {
                  const active =
                    currentViewState.overallVerdict === verdict ||
                    (verdict === 'manual_review' &&
                      currentViewState.overallVerdict === 'conditional');
                  const activeClasses =
                    verdict === 'pass'
                      ? 'bg-[#10B981] text-white border-[#10B981]'
                      : verdict === 'fail'
                        ? 'bg-[#E11D48] text-white border-[#E11D48]'
                        : 'bg-[var(--accent-gold)] text-white dark:text-[#090C12] border-[var(--accent-gold)]';

                  return (
                    <button
                      key={verdict}
                      type="button"
                      onClick={() =>
                        updateViewState(activeView, (prev) => ({
                          ...prev,
                          overallVerdict: verdict,
                          hasUnsavedChanges: Boolean(prev.savedReport),
                        }))
                      }
                      className={`py-2 px-2.5 rounded-lg text-xs font-semibold border transition-colors cursor-pointer whitespace-nowrap ${
                        active
                          ? activeClasses
                          : 'border-[var(--border-color)] bg-[var(--bg-surface-elevated)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                      }`}
                    >
                      {formatVerdictLabel(verdict)}
                    </button>
                  );
                })}
              </div>
            </div>

            <div>
              <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1.5">
                Inspector Summary &amp; Corrective Notes
              </label>
              <textarea
                rows={4}
                value={currentViewState.summaryNotes}
                onChange={(e) =>
                  updateViewState(activeView, (prev) => ({
                    ...prev,
                    summaryNotes: e.target.value,
                    hasUnsavedChanges: Boolean(prev.savedReport),
                  }))
                }
                placeholder="Document final disposition, corrective actions, or conformity notes..."
                className="w-full px-3 py-2.5 rounded-lg text-sm bg-[var(--bg-surface-elevated)] border border-[var(--border-color)] text-[var(--text-primary)]"
              />
            </div>

            {saveError && (
              <div className="flex items-center gap-2 text-xs text-[#E11D48] bg-[#E11D48]/10 border border-[#E11D48]/30 rounded-lg px-3 py-2">
                <AlertCircle className="w-4 h-4 shrink-0" />
                <span>{saveError}</span>
              </div>
            )}

            <div className="flex flex-col sm:flex-row gap-2.5 pt-1">
              <button
                type="button"
                disabled={savingReport}
                onClick={() => void handleSaveReport(true)}
                className="flex-1 flex items-center justify-center gap-2 px-4 py-2.5 rounded-lg text-xs font-semibold bg-[var(--btn-primary-bg)] text-[var(--btn-primary-text)] hover:opacity-90 transition-colors cursor-pointer disabled:opacity-60 whitespace-nowrap"
              >
                <Save className="w-4 h-4" />
                <span>
                  {savingReport
                    ? 'Saving...'
                    : currentViewState.savedReport?.status === 'finalized'
                      ? 'Update Finalized Report'
                      : 'Finalize Inspection Report'}
                </span>
              </button>

              <button
                type="button"
                disabled={savingReport}
                onClick={() => void handleSaveReport(false)}
                className="px-4 py-2.5 rounded-lg text-xs font-medium border border-[var(--border-color)] hover:border-[var(--accent-gold)] transition-colors cursor-pointer disabled:opacity-60 whitespace-nowrap"
              >
                {currentViewState.savedReport ? 'Update Draft' : 'Save Draft'}
              </button>
            </div>

            <div className="p-4 rounded-xl bg-[#10B981]/10 border border-[#10B981]/40 space-y-3">
              <div className="flex items-center gap-2 text-xs font-semibold text-[#10B981] dark:text-[#34D399]">
                <CheckCircle2 className="w-4 h-4 shrink-0" />
                <span>
                  {currentViewState.savedReport
                    ? `${currentViewState.savedReport.status === 'finalized' ? 'Finalized' : 'Saved'} ${currentViewState.savedReport.reportCode}${currentViewState.hasUnsavedChanges ? ' (unsaved edits)' : ''}`
                    : 'Ready to export inspection report'}
                </span>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                {currentViewState.savedReport && !currentViewState.hasUnsavedChanges ? (
                  <button
  type="button"
  onClick={() => void api.downloadReport(currentViewState.savedReport!.id, 'pdf', getPdfDownloadFilename(currentViewState.savedReport!))}
  className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-[#10B981] text-white hover:opacity-90 transition-opacity whitespace-nowrap"
>
  <FileText className="w-3.5 h-3.5" />
  <span>Download PDF Report</span>
</button>
                ) : (
                  <button
                    type="button"
                    disabled={exportingPdf}
                    onClick={() => void handleDownloadPdf()}
                    className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-[#10B981] text-white hover:opacity-90 transition-opacity cursor-pointer whitespace-nowrap"
                  >
                    <FileText className="w-3.5 h-3.5" />
                    <span>{exportingPdf ? 'Building PDF...' : 'Download PDF Report'}</span>
                  </button>
                )}

                <button
                  type="button"
                  disabled={savingReport}
                  onClick={async () => {
                    if (currentViewState.hasUnsavedChanges) {
                      await handleSaveReport(false);
                    }
                    navigate('/dashboard');
                  }}
                  className="flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg text-xs font-semibold bg-[var(--btn-primary-bg)] text-[var(--btn-primary-text)] hover:opacity-90 transition-colors cursor-pointer whitespace-nowrap"
                >
                  <span>Proceed</span>
                  <ArrowRight className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          </div>
          </div>
        </section>
      )}
        </>
      )}
    </div>
  );
}
