import { Activity, ArrowRight, CheckCircle2, Cpu, Eye, Radio, XCircle } from 'lucide-react';
import type { DefectHunterFrameResult, SoftwareSensorConfig } from '../types';

interface ConveyorScannerVisualizerProps {
  conveyorRunning: boolean;
  isScanning: boolean;
  sensorConfig: SoftwareSensorConfig;
  latestResult: DefectHunterFrameResult | null;
  totalFramesInspected: number;
  totalProductsDetected: number;
  passCount: number;
  rejectCount: number;
}

export function ConveyorScannerVisualizer({
  conveyorRunning,
  isScanning,
  sensorConfig,
  latestResult,
  totalFramesInspected,
  totalProductsDetected,
  passCount,
  rejectCount,
}: ConveyorScannerVisualizerProps) {
  const verdict = latestResult?.verdict ?? null;
  const speedSec = Math.max(0.35, 16 / Math.max(4, sensorConfig.conveyorSpeedMpm));
  const diverterLabel =
    verdict === 'PASS'
      ? 'PASS CHUTE'
      : verdict === 'REJECT'
        ? 'REJECT BIN'
        : 'STANDBY';

  return (
    <section className="bg-[#FFFFFF] dark:bg-[#111622] border border-[#CBD5E1] dark:border-[#222C40] rounded-xl p-5 space-y-4">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-3 border-b border-[#CBD5E1] dark:border-[#222C40]">
        <div>
          <div className="flex items-center gap-2 text-xs font-medium text-[#F59E0B] dark:text-[#EAB308]">
            <Activity className="w-3.5 h-3.5" />
            <span>Stage 1 Software Conveyor &amp; Optical Gate Visualization</span>
          </div>
          <h3 className="font-display text-base font-semibold text-[#111622] dark:text-[#F8FAFC] mt-0.5">
            Simulated Industrial Inspection Line (Hardware-Free Demo)
          </h3>
        </div>

        <div className="flex flex-wrap items-center gap-4 text-xs font-mono-tabular text-[#64748B] dark:text-[#94A3B8]">
          <span>
            Line: <strong className="text-[#111622] dark:text-[#F8FAFC]">{conveyorRunning || isScanning ? 'RUNNING' : 'IDLE'}</strong>
          </span>
          <span aria-hidden="true">·</span>
          <span>
            Speed: <strong className="text-[#111622] dark:text-[#F8FAFC]">{sensorConfig.conveyorSpeedMpm} m/min</strong>
          </span>
          <span aria-hidden="true">·</span>
          <span>
            Diverter:{' '}
            <strong
              className={
                verdict === 'PASS'
                  ? 'text-[#10B981]'
                  : verdict === 'REJECT'
                    ? 'text-[#E11D48]'
                    : 'text-[#111622] dark:text-[#F8FAFC]'
              }
            >
              {diverterLabel}
            </strong>
          </span>
        </div>
      </div>

      {/* Industrial Conveyor & Gantry Schematic */}
      <div className="relative rounded-xl border border-[#CBD5E1] dark:border-[#222C40] bg-[#090C12] text-[#F8FAFC] p-4 overflow-hidden">
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-center">
          {/* Left: Entry & Photoelectric Trigger Sensor */}
          <div className="lg:col-span-3 flex items-center justify-between lg:justify-start gap-3">
            <div className="p-2.5 rounded-lg border border-[#222C40] bg-[#111622] space-y-1 min-w-[140px]">
              <div className="flex items-center gap-1.5 text-[10px] uppercase tracking-wider text-[#94A3B8]">
                <Radio className="w-3 h-3 text-[#EAB308]" />
                <span>IR Trigger Sensor</span>
              </div>
              <div className="font-mono-tabular text-xs font-semibold text-[#F8FAFC]">
                {isScanning
                  ? 'GATE TRIGGERED'
                  : latestResult?.sensorSnapshot.photoelectricTriggered
                    ? 'PRODUCT SENSED'
                    : sensorConfig.autoTriggerEnabled
                      ? 'ARMED (AUTO)'
                      : 'MANUAL TRIGGER'}
              </div>
            </div>
            <ArrowRight className="w-4 h-4 text-[#94A3B8] hidden lg:block shrink-0" />
          </div>

          {/* Center: Optical Camera Housing + Belt Track */}
          <div className="lg:col-span-6 space-y-3">
            {/* Overhead Optical Camera Housing */}
            <div className="relative flex flex-col items-center">
              <div className="flex items-center gap-2 px-3 py-1.5 rounded-md border border-[#EAB308]/40 bg-[#111622] text-xs">
                <Eye className="w-3.5 h-3.5 text-[#EAB308]" />
                <span className="font-medium text-[#F8FAFC]">Optical Vision Gate</span>
                <span className="font-mono-tabular text-[11px] text-[#EAB308]">
                  {isScanning ? 'SCANNING' : conveyorRunning ? 'READY' : 'STANDBY'}
                </span>
              </div>

              {/* Laser Beam Cone */}
              <div className="relative w-full max-w-[260px] h-14 overflow-hidden border-x border-[#EAB308]/25 bg-gradient-to-b from-[#EAB308]/15 to-transparent flex items-center justify-center">
                {isScanning && (
                  <div
                    className="dv-laser-line absolute inset-x-0 top-0 h-0.5 bg-[#EAB308]"
                  />
                )}
                {latestResult ? (
                  <div className="flex items-center gap-2 px-2.5 py-1 rounded border border-[#222C40] bg-[#111622]/95 text-[11px] font-mono-tabular">
                    {latestResult.verdict === 'PASS' ? (
                      <CheckCircle2 className="w-3.5 h-3.5 text-[#10B981] shrink-0" />
                    ) : (
                      <XCircle className="w-3.5 h-3.5 text-[#E11D48] shrink-0" />
                    )}
                    <span className="truncate max-w-[175px]">
                      {latestResult.detectedProductName || 'Inspected Unit'}
                    </span>
                  </div>
                ) : (
                  <span className="text-[11px] font-mono-tabular text-[#94A3B8]">
                    {conveyorRunning ? 'Awaiting frame capture' : 'Start camera or load video'}
                  </span>
                )}
              </div>
            </div>

            {/* Moving Conveyor Belt Track */}
            <div className="relative h-7 rounded-md border border-[#222C40] bg-[#111622] overflow-hidden flex items-center">
              <div
                className={`flex items-center gap-6 whitespace-nowrap ${
                  conveyorRunning || isScanning ? 'dv-conveyor-track' : ''
                }`}
                style={{
                  animationDuration: `${speedSec.toFixed(2)}s`,
                }}
              >
                {Array.from({ length: 24 }).map((_, idx) => (
                  <span
                    key={idx}
                    className="inline-block w-6 h-2 rounded-xs bg-[#222C40] border border-[#182030]"
                  />
                ))}
              </div>
            </div>
          </div>

          {/* Right: Diverter Gate Output (PASS Chute vs REJECT Bin) */}
          <div className="lg:col-span-3 flex items-center justify-between lg:justify-end gap-3">
            <ArrowRight className="w-4 h-4 text-[#94A3B8] hidden lg:block shrink-0" />
            <div className="grid grid-cols-2 gap-2 w-full lg:w-auto min-w-[200px]">
              <div
                className={`p-2 rounded-lg border text-center transition-colors ${
                  verdict === 'PASS'
                    ? 'border-[#10B981] bg-[#10B981]/20 text-[#F8FAFC]'
                    : 'border-[#222C40] bg-[#111622] text-[#94A3B8]'
                }`}
              >
                <div className="text-[10px] uppercase tracking-wider">Pass Chute</div>
                <div className="font-mono-tabular text-sm font-semibold mt-0.5 text-[#34D399]">
                  {passCount}
                </div>
              </div>
              <div
                className={`p-2 rounded-lg border text-center transition-colors ${
                  verdict === 'REJECT'
                    ? 'border-[#E11D48] bg-[#E11D48]/25 text-[#F8FAFC]'
                    : 'border-[#222C40] bg-[#111622] text-[#94A3B8]'
                }`}
              >
                <div className="text-[10px] uppercase tracking-wider">Reject Bin</div>
                <div className="font-mono-tabular text-sm font-semibold mt-0.5 text-[#E88495]">
                  {rejectCount}
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Live Numeric Telemetry Strip */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
        <div className="px-3 py-2.5 rounded-lg bg-[#F1F5F9] dark:bg-[#182030] border border-[#CBD5E1] dark:border-[#222C40]">
          <div className="text-[11px] text-[#64748B] dark:text-[#94A3B8]">Frames Inspected</div>
          <div className="font-mono-tabular text-lg font-semibold text-[#111622] dark:text-[#F8FAFC] mt-0.5">
            {totalFramesInspected}
          </div>
        </div>
        <div className="px-3 py-2.5 rounded-lg bg-[#F1F5F9] dark:bg-[#182030] border border-[#CBD5E1] dark:border-[#222C40]">
          <div className="text-[11px] text-[#64748B] dark:text-[#94A3B8]">Products Detected</div>
          <div className="font-mono-tabular text-lg font-semibold text-[#111622] dark:text-[#F8FAFC] mt-0.5">
            {totalProductsDetected}
          </div>
        </div>
        <div className="px-3 py-2.5 rounded-lg bg-[#F1F5F9] dark:bg-[#182030] border border-[#CBD5E1] dark:border-[#222C40]">
          <div className="text-[11px] text-[#64748B] dark:text-[#94A3B8]">Illumination Target</div>
          <div className="font-mono-tabular text-lg font-semibold text-[#111622] dark:text-[#F8FAFC] mt-0.5">
            {sensorConfig.lightingLux} lx
          </div>
        </div>
        <div className="px-3 py-2.5 rounded-lg bg-[#F1F5F9] dark:bg-[#182030] border border-[#CBD5E1] dark:border-[#222C40]">
          <div className="text-[11px] text-[#64748B] dark:text-[#94A3B8]">Stage 1 Bus Mode</div>
          <div className="flex items-center gap-1.5 text-xs font-semibold text-[#F59E0B] dark:text-[#EAB308] mt-1.5">
            <Cpu className="w-3.5 h-3.5 shrink-0" />
            <span className="truncate">Software Simulation</span>
          </div>
        </div>
      </div>
    </section>
  );
}
