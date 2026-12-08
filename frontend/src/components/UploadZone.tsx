import React, { useEffect, useRef, useState } from 'react';
import {
  Upload,
  RefreshCw,
  Trash2,
  Image as ImageIcon,
  AlertCircle,
  Camera,
  X,
  FlipHorizontal,
} from 'lucide-react';

export interface SelectedImageState {
  file: File | null;
  previewUrl: string;
  serverUrl?: string;
  name: string;
  sizeBytes: number;
  width: number;
  height: number;
  format: string;
}

interface UploadZoneProps {
  label: string;
  subtitle: string;
  image: SelectedImageState | null;
  onSelect: (next: SelectedImageState) => void;
  onRemove: () => void;
  accent?: 'gold' | 'burgundy';
}

const ACCEPTED_TYPES = ['image/jpeg', 'image/jpg', 'image/png', 'image/webp'];
const MAX_SIZE_BYTES = 15 * 1024 * 1024; // 15 MB

function formatBytes(bytes: number): string {
  if (!bytes) return 'Reference asset';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function UploadZone({
  label,
  subtitle,
  image,
  onSelect,
  onRemove,
  accent = 'gold',
}: UploadZoneProps) {
  const inputRef = useRef<HTMLInputElement>(null);
  const cameraFallbackRef = useRef<HTMLInputElement>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const streamRef = useRef<MediaStream | null>(null);

  const [dragActive, setDragActive] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [cameraOpen, setCameraOpen] = useState(false);
  const [cameraLoading, setCameraLoading] = useState(false);
  const [facingMode, setFacingMode] = useState<'environment' | 'user'>('environment');

  const stopStream = () => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((track) => track.stop());
      streamRef.current = null;
    }
  };

  useEffect(() => {
    return () => {
      stopStream();
    };
  }, []);

  const startCameraStream = async (preferredFacing: 'environment' | 'user') => {
    setErrorMsg(null);
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      cameraFallbackRef.current?.click();
      return;
    }

    stopStream();
    setCameraLoading(true);
    setCameraOpen(true);

    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: {
          facingMode: { ideal: preferredFacing },
          width: { ideal: 1280 },
          height: { ideal: 960 },
        },
        audio: false,
      });
      streamRef.current = stream;
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        await videoRef.current.play().catch(() => undefined);
      }
    } catch {
      stopStream();
      setCameraOpen(false);
      // Fallback to native device camera file capture if live stream permission is unavailable
      setErrorMsg(
        'Live camera stream unavailable or denied. Use Upload Photo or allow camera access in browser permissions.',
      );
    } finally {
      setCameraLoading(false);
    }
  };

  useEffect(() => {
    if (cameraOpen && streamRef.current && videoRef.current && !videoRef.current.srcObject) {
      videoRef.current.srcObject = streamRef.current;
      void videoRef.current.play().catch(() => undefined);
    }
  }, [cameraOpen]);

  const handleCaptureFrame = () => {
    const video = videoRef.current;
    if (!video || !video.videoWidth || !video.videoHeight) return;

    const canvas = document.createElement('canvas');
    canvas.width = video.videoWidth;
    canvas.height = video.videoHeight;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
    canvas.toBlob(
      (blob) => {
        if (!blob) {
          setErrorMsg('Failed to capture camera frame.');
          return;
        }
        const filename = `camera_capture_${Date.now()}.jpg`;
        const file = new File([blob], filename, { type: 'image/jpeg' });
        const previewUrl = URL.createObjectURL(file);
        onSelect({
          file,
          previewUrl,
          name: filename,
          sizeBytes: file.size,
          width: canvas.width,
          height: canvas.height,
          format: 'JPEG',
        });
        stopStream();
        setCameraOpen(false);
      },
      'image/jpeg',
      0.92,
    );
  };

  const validateAndLoadFile = (file: File) => {
    setErrorMsg(null);
    if (!ACCEPTED_TYPES.includes(file.type.toLowerCase())) {
      setErrorMsg('Unsupported format. Please upload JPG, JPEG, PNG, or WEBP.');
      return;
    }
    if (file.size > MAX_SIZE_BYTES) {
      setErrorMsg('File exceeds 15 MB limit. Please upload a smaller image.');
      return;
    }

    const objectUrl = URL.createObjectURL(file);
    const probe = new Image();
    probe.onload = () => {
      onSelect({
        file,
        previewUrl: objectUrl,
        name: file.name,
        sizeBytes: file.size,
        width: probe.naturalWidth,
        height: probe.naturalHeight,
        format: file.type.replace('image/', '').toUpperCase(),
      });
    };
    probe.onerror = () => {
      URL.revokeObjectURL(objectUrl);
      setErrorMsg('Unable to decode image file. Please verify the file is not corrupted.');
    };
    probe.src = objectUrl;
  };

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) validateAndLoadFile(file);
    e.target.value = '';
  };

  const handleDrop = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.stopPropagation();
    setDragActive(false);
    const file = e.dataTransfer.files?.[0];
    if (file) validateAndLoadFile(file);
  };

  const borderHoverClass =
    accent === 'gold'
      ? 'hover:border-[var(--accent-gold)]'
      : 'hover:border-[#E11D48]';

  return (
    <div className="bg-[var(--bg-surface)] border border-[var(--border-color)] rounded-xl p-4 flex flex-col gap-3">
      <div className="flex items-start justify-between gap-3">
        <div>
          <h3 className="font-display text-sm font-semibold text-[var(--text-primary)]">
            {label}
          </h3>
          <p className="text-xs text-[var(--text-secondary)] mt-0.5">{subtitle}</p>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          {!cameraOpen && (
            <button
              type="button"
              onClick={() => void startCameraStream(facingMode)}
              className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium border border-[var(--border-color)] text-[var(--text-primary)] hover:border-[var(--accent-gold)] transition-colors cursor-pointer whitespace-nowrap"
              title="Capture from camera"
            >
              <Camera className="w-3.5 h-3.5 text-[var(--accent-gold)]" />
              <span>Camera</span>
            </button>
          )}

          {image && !cameraOpen && (
            <>
              <button
                type="button"
                onClick={() => inputRef.current?.click()}
                className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium border border-[var(--border-color)] text-[var(--text-primary)] hover:border-[var(--accent-gold)] transition-colors cursor-pointer whitespace-nowrap"
              >
                <RefreshCw className="w-3.5 h-3.5" />
                <span>Replace</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setErrorMsg(null);
                  onRemove();
                }}
                className="flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-medium border border-[var(--border-color)] text-[#E11D48] hover:bg-[#E11D48]/10 transition-colors cursor-pointer whitespace-nowrap"
                aria-label={`Remove ${label}`}
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>Remove</span>
              </button>
            </>
          )}
        </div>
      </div>

      <input
        ref={inputRef}
        type="file"
        accept=".jpg,.jpeg,.png,.webp,image/jpeg,image/png,image/webp"
        onChange={handleFileChange}
        className="hidden"
      />
      <input
        ref={cameraFallbackRef}
        type="file"
        accept="image/*"
        capture="environment"
        onChange={handleFileChange}
        className="hidden"
      />

      {cameraOpen ? (
        <div className="rounded-lg overflow-hidden border border-[var(--accent-gold)]/60 bg-[var(--bg-surface-elevated)]">
          <div className="relative h-56 w-full flex items-center justify-center bg-black">
            <video
              ref={videoRef}
              autoPlay
              playsInline
              muted
              className="w-full h-full object-contain"
            />
            {cameraLoading && (
              <div className="absolute inset-0 flex items-center justify-center bg-black/70 text-xs text-[#F8FAFC]">
                Initializing camera...
              </div>
            )}
          </div>
          <div className="px-3 py-2.5 bg-[var(--bg-surface)] border-t border-[var(--border-color)] flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => {
                  const next = facingMode === 'environment' ? 'user' : 'environment';
                  setFacingMode(next);
                  void startCameraStream(next);
                }}
                className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium border border-[var(--border-color)] text-[var(--text-primary)] hover:border-[#EAB308] cursor-pointer whitespace-nowrap"
              >
                <FlipHorizontal className="w-3.5 h-3.5" />
                <span>Flip</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  stopStream();
                  setCameraOpen(false);
                }}
                className="flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-medium border border-[var(--border-color)] text-[var(--text-secondary)] hover:text-[#F8FAFC] cursor-pointer whitespace-nowrap"
              >
                <X className="w-3.5 h-3.5" />
                <span>Cancel</span>
              </button>
            </div>
            <button
              type="button"
              onClick={handleCaptureFrame}
              className="flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg text-xs font-semibold bg-[var(--btn-primary-bg)] text-[var(--btn-primary-text)] cursor-pointer whitespace-nowrap"
            >
              <Camera className="w-3.5 h-3.5" />
              <span>Capture Frame</span>
            </button>
          </div>
        </div>
      ) : !image ? (
        <div
          onDragEnter={(e) => {
            e.preventDefault();
            setDragActive(true);
          }}
          onDragOver={(e) => {
            e.preventDefault();
            setDragActive(true);
          }}
          onDragLeave={(e) => {
            e.preventDefault();
            setDragActive(false);
          }}
          onDrop={handleDrop}
          onClick={() => inputRef.current?.click()}
          role="button"
          tabIndex={0}
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === ' ') inputRef.current?.click();
          }}
          className={`h-52 rounded-lg border border-dashed transition-colors flex flex-col items-center justify-center text-center px-4 cursor-pointer ${
            dragActive
              ? 'border-[var(--accent-gold)] bg-[#F59E0B]/10 dark:bg-[#EAB308]/10'
              : `border-[var(--border-color)] bg-[var(--bg-surface-elevated)] ${borderHoverClass}`
          }`}
        >
          <div className="w-10 h-10 rounded-lg bg-[var(--bg-surface)] border border-[var(--border-color)] flex items-center justify-center mb-3 text-[var(--accent-gold)]">
            <Upload className="w-5 h-5" />
          </div>
          <p className="text-sm font-medium text-[var(--text-primary)]">
            Drop product photo here or click to browse
          </p>
          <p className="text-xs text-[var(--text-secondary)] mt-1">
            JPG, JPEG, PNG, WEBP · Maximum 15 MB · Or use Camera above
          </p>
        </div>
      ) : (
        <div
          onDragOver={(e) => {
            e.preventDefault();
            setDragActive(true);
          }}
          onDragLeave={() => setDragActive(false)}
          onDrop={handleDrop}
          className={`rounded-lg overflow-hidden border transition-colors ${
            dragActive
              ? 'border-[var(--accent-gold)]'
              : 'border-[var(--border-color)]'
          } bg-[var(--bg-surface-elevated)]`}
        >
          <div className="h-44 w-full flex items-center justify-center overflow-hidden bg-[var(--bg-surface-elevated)]">
            <img
              src={image.previewUrl}
              alt={label}
              referrerPolicy="no-referrer"
              className="w-full h-full object-contain"
            />
          </div>
          <div className="px-3 py-2 border-t border-[var(--border-color)] flex items-center justify-between gap-2 text-xs text-[var(--text-secondary)]">
            <div className="flex items-center gap-2 min-w-0">
              <ImageIcon className="w-3.5 h-3.5 shrink-0 text-[var(--accent-gold)]" />
              <span className="truncate font-medium text-[var(--text-primary)]">
                {image.name}
              </span>
            </div>
            <div className="font-mono-tabular shrink-0">
              {image.width}×{image.height} · {image.format} · {formatBytes(image.sizeBytes)}
            </div>
          </div>
        </div>
      )}

      {errorMsg && (
        <div className="flex items-center gap-2 text-xs text-[#E11D48] bg-[#E11D48]/10 border border-[#E11D48]/30 rounded-lg px-3 py-2">
          <AlertCircle className="w-4 h-4 shrink-0" />
          <span>{errorMsg}</span>
        </div>
      )}
    </div>
  );
}
