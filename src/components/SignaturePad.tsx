import { useCallback, useEffect, useRef, useState } from 'react';
import { Eraser, Undo2 } from 'lucide-react';

interface SignaturePadProps {
  value: string;
  onChange: (dataUrl: string) => void;
  hasError?: boolean;
  emptyHint?: string;
  savedHint?: string;
}

interface StrokePoint {
  x: number;
  y: number;
}

export function SignaturePad({
  value,
  onChange,
  hasError,
  emptyHint = 'Wajib diisi sebelum menyimpan laporan pengawasan.',
  savedHint = 'Tanda tangan tersimpan dan akan disertakan pada dokumen PDF.',
}: SignaturePadProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const strokesRef = useRef<StrokePoint[][]>([]);
  const currentStrokeRef = useRef<StrokePoint[] | null>(null);
  const isDrawingRef = useRef(false);
  const [hasStroke, setHasStroke] = useState(Boolean(value));
  const [isRedrawing, setIsRedrawing] = useState(false);
  const showSavedPreview = Boolean(value) && strokesRef.current.length === 0 && !isRedrawing;

  const renderStrokes = useCallback((ctx: CanvasRenderingContext2D, width: number, height: number) => {
    ctx.clearRect(0, 0, width, height);

    // Subtle baseline guide
    ctx.save();
    ctx.strokeStyle = '#DFE5EC';
    ctx.lineWidth = 1;
    ctx.setLineDash([4, 4]);
    ctx.beginPath();
    ctx.moveTo(24, height - 30);
    ctx.lineTo(width - 24, height - 30);
    ctx.stroke();
    ctx.restore();

    // Draw saved strokes
    ctx.save();
    ctx.strokeStyle = '#0F1B2D';
    ctx.lineWidth = 2.4;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';

    for (const stroke of strokesRef.current) {
      if (stroke.length === 0) continue;
      ctx.beginPath();
      ctx.moveTo(stroke[0].x, stroke[0].y);
      if (stroke.length === 1) {
        ctx.lineTo(stroke[0].x + 0.5, stroke[0].y + 0.5);
      } else {
        for (let i = 1; i < stroke.length; i++) {
          const prev = stroke[i - 1];
          const cur = stroke[i];
          const midX = (prev.x + cur.x) / 2;
          const midY = (prev.y + cur.y) / 2;
          ctx.quadraticCurveTo(prev.x, prev.y, midX, midY);
        }
        const last = stroke[stroke.length - 1];
        ctx.lineTo(last.x, last.y);
      }
      ctx.stroke();
    }
    ctx.restore();
  }, []);

  const exportSignature = useCallback(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    if (strokesRef.current.length === 0) {
      setHasStroke(false);
      onChange('');
      return;
    }
    // Export clean transparent PNG without dashed baseline
    const exportCanvas = document.createElement('canvas');
    exportCanvas.width = canvas.width;
    exportCanvas.height = canvas.height;
    const ectx = exportCanvas.getContext('2d');
    if (!ectx) return;
    const dpr = window.devicePixelRatio || 1;
    ectx.scale(dpr, dpr);
    ectx.strokeStyle = '#0F1B2D';
    ectx.lineWidth = 2.4;
    ectx.lineCap = 'round';
    ectx.lineJoin = 'round';
    for (const stroke of strokesRef.current) {
      if (stroke.length === 0) continue;
      ectx.beginPath();
      ectx.moveTo(stroke[0].x, stroke[0].y);
      for (let i = 1; i < stroke.length; i++) {
        const prev = stroke[i - 1];
        const cur = stroke[i];
        ectx.quadraticCurveTo(prev.x, prev.y, (prev.x + cur.x) / 2, (prev.y + cur.y) / 2);
      }
      const last = stroke[stroke.length - 1];
      ectx.lineTo(last.x, last.y);
      ectx.stroke();
    }
    setHasStroke(true);
    onChange(exportCanvas.toDataURL('image/png'));
  }, [onChange]);

  const setupCanvasSize = useCallback(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    if (rect.width === 0 || rect.height === 0) return;
    const dpr = window.devicePixelRatio || 1;
    canvas.width = Math.round(rect.width * dpr);
    canvas.height = Math.round(rect.height * dpr);
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.scale(dpr, dpr);
    renderStrokes(ctx, rect.width, rect.height);
  }, [renderStrokes]);

  useEffect(() => {
    if (!showSavedPreview) {
      setupCanvasSize();
    }
    window.addEventListener('resize', setupCanvasSize);
    return () => window.removeEventListener('resize', setupCanvasSize);
  }, [setupCanvasSize, showSavedPreview]);

  useEffect(() => {
    if (!value && strokesRef.current.length > 0) {
      strokesRef.current = [];
      setHasStroke(false);
      setIsRedrawing(false);
      setupCanvasSize();
    } else if (value) {
      setHasStroke(true);
    }
  }, [value, setupCanvasSize]);

  const getPoint = (e: React.PointerEvent<HTMLCanvasElement>): StrokePoint => {
    const rect = e.currentTarget.getBoundingClientRect();
    return {
      x: e.clientX - rect.left,
      y: e.clientY - rect.top,
    };
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    e.currentTarget.setPointerCapture(e.pointerId);
    isDrawingRef.current = true;
    const pt = getPoint(e);
    const stroke: StrokePoint[] = [pt];
    currentStrokeRef.current = stroke;
    strokesRef.current.push(stroke);

    const canvas = canvasRef.current;
    const ctx = canvas?.getContext('2d');
    if (canvas && ctx) {
      const rect = canvas.getBoundingClientRect();
      renderStrokes(ctx, rect.width, rect.height);
    }
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!isDrawingRef.current || !currentStrokeRef.current) return;
    const pt = getPoint(e);
    currentStrokeRef.current.push(pt);
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext('2d');
    if (canvas && ctx) {
      const rect = canvas.getBoundingClientRect();
      renderStrokes(ctx, rect.width, rect.height);
    }
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!isDrawingRef.current) return;
    isDrawingRef.current = false;
    currentStrokeRef.current = null;
    try {
      e.currentTarget.releasePointerCapture(e.pointerId);
    } catch {
      // Ignore release errors
    }
    exportSignature();
  };

  const handleClear = () => {
    strokesRef.current = [];
    currentStrokeRef.current = null;
    setHasStroke(false);
    setIsRedrawing(false);
    onChange('');
    setTimeout(() => setupCanvasSize(), 0);
  };

  const handleStartRedraw = () => {
    strokesRef.current = [];
    currentStrokeRef.current = null;
    setIsRedrawing(true);
    setHasStroke(false);
    onChange('');
    setTimeout(() => setupCanvasSize(), 0);
  };

  const handleUndo = () => {
    if (strokesRef.current.length === 0) return;
    strokesRef.current.pop();
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext('2d');
    if (canvas && ctx) {
      const rect = canvas.getBoundingClientRect();
      renderStrokes(ctx, rect.width, rect.height);
    }
    exportSignature();
  };

  return (
    <div className="space-y-2.5">
      <div
        className={`relative overflow-hidden rounded-xl border bg-white transition-colors ${
          hasError
            ? 'border-rose-400 ring-2 ring-rose-100 dark:border-rose-500 dark:ring-rose-950/60'
            : 'border-[#CCE5EB] dark:border-[#274B58]'
        }`}
      >
        {showSavedPreview ? (
          <div className="flex h-44 w-full items-center justify-center bg-white p-4">
            <img
              src={value}
              alt="Pratinjau tanda tangan digital tersimpan"
              className="max-h-36 max-w-full object-contain"
            />
          </div>
        ) : (
          <>
            <canvas
              ref={canvasRef}
              data-testid="signature-canvas"
              aria-label="Area tanda tangan digital"
              onPointerDown={handlePointerDown}
              onPointerMove={handlePointerMove}
              onPointerUp={handlePointerUp}
              onPointerCancel={handlePointerUp}
              className="h-44 w-full touch-none cursor-crosshair select-none block"
            />
            {!hasStroke && (
              <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
                <span className="text-sm text-[#7FA2AD]">
                  Gambar tanda tangan Anda di sini menggunakan jari atau kursor
                </span>
              </div>
            )}
          </>
        )}
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[#4C717B] dark:text-[#9FC2CC]">
        <span>{hasStroke || Boolean(value) ? savedHint : emptyHint}</span>
        <div className="flex items-center gap-2">
          {showSavedPreview ? (
            <button
              type="button"
              onClick={handleStartRedraw}
              className="inline-flex min-h-[36px] items-center gap-1.5 rounded-xl border border-[#CCE5EB] bg-white px-3 py-1.5 text-xs font-medium text-[#15424E] transition-colors hover:bg-[#EFF9FB] whitespace-nowrap shrink-0 dark:border-[#274B58] dark:bg-[#132830] dark:text-[#EAF6F8] dark:hover:bg-[#0F2026]"
            >
              <Undo2 className="h-3.5 w-3.5" />
              Gambar Ulang
            </button>
          ) : (
            <button
              type="button"
              onClick={handleUndo}
              disabled={strokesRef.current.length === 0}
              className="inline-flex min-h-[36px] items-center gap-1.5 rounded-xl border border-[#CCE5EB] bg-white px-3 py-1.5 text-xs font-medium text-[#15424E] transition-colors hover:bg-[#EFF9FB] disabled:cursor-not-allowed disabled:opacity-45 whitespace-nowrap shrink-0 dark:border-[#274B58] dark:bg-[#132830] dark:text-[#EAF6F8] dark:hover:bg-[#0F2026]"
            >
              <Undo2 className="h-3.5 w-3.5" />
              Urungkan
            </button>
          )}
          <button
            type="button"
            onClick={handleClear}
            disabled={!hasStroke && !Boolean(value)}
            className="inline-flex min-h-[36px] items-center gap-1.5 rounded-xl border border-[#CCE5EB] bg-white px-3 py-1.5 text-xs font-medium text-rose-700 transition-colors hover:bg-rose-50 disabled:cursor-not-allowed disabled:opacity-45 whitespace-nowrap shrink-0 dark:border-[#274B58] dark:bg-[#132830] dark:text-rose-300 dark:hover:bg-rose-950/40"
          >
            <Eraser className="h-3.5 w-3.5" />
            Hapus
          </button>
        </div>
      </div>
    </div>
  );
}
