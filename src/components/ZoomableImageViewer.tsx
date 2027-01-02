import React, { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  ZoomIn,
  ZoomOut,
  RotateCcw,
  Maximize2,
  Minimize2,
  X,
  Image as ImageIcon,
  Tv,
} from 'lucide-react';

interface ZoomableImageCanvasProps {
  src: string;
  alt: string;
  className?: string;
  minScale?: number;
  maxScale?: number;
  showFullscreenButton?: boolean;
  onRequestClose?: () => void;
}

const DEFAULT_MIN_SCALE = 1;
const DEFAULT_MAX_SCALE = 5;
const ZOOM_STEP = 0.5;

export const ZoomableImageCanvas: React.FC<ZoomableImageCanvasProps> = ({
  src,
  alt,
  className = 'h-[55vh] sm:h-[62vh] min-h-[260px]',
  minScale = DEFAULT_MIN_SCALE,
  maxScale = DEFAULT_MAX_SCALE,
  showFullscreenButton = true,
  onRequestClose,
}) => {
  const containerRef = useRef<HTMLDivElement>(null);
  const [scale, setScale] = useState(1);
  const [position, setPosition] = useState({ x: 0, y: 0 });
  const [isDragging, setIsDragging] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(false);

  const scaleRef = useRef(scale);
  const posRef = useRef(position);
  scaleRef.current = scale;
  posRef.current = position;

  const dragStartRef = useRef<{ x: number; y: number; originX: number; originY: number } | null>(null);
  const pinchRef = useRef<{
    distance: number;
    startScale: number;
    startPosX: number;
    startPosY: number;
    centerX: number;
    centerY: number;
  } | null>(null);
  const lastTapRef = useRef<number>(0);

  // Reset zoom whenever image src changes
  useEffect(() => {
    setScale(1);
    setPosition({ x: 0, y: 0 });
  }, [src]);

  const clampPosition = useCallback((x: number, y: number, targetScale: number) => {
    if (targetScale <= 1) return { x: 0, y: 0 };
    const el = containerRef.current;
    if (!el) return { x, y };
    const maxX = ((targetScale - 1) * el.clientWidth) / 2 + 80;
    const maxY = ((targetScale - 1) * el.clientHeight) / 2 + 80;
    return {
      x: Math.max(-maxX, Math.min(maxX, x)),
      y: Math.max(-maxY, Math.min(maxY, y)),
    };
  }, []);

  const applyZoomAtPoint = useCallback(
    (nextScaleRaw: number, clientX?: number, clientY?: number) => {
      const nextScale = Math.max(minScale, Math.min(maxScale, Number(nextScaleRaw.toFixed(2))));
      const prevScale = scaleRef.current;
      const prevPos = posRef.current;

      if (nextScale <= 1) {
        setScale(1);
        setPosition({ x: 0, y: 0 });
        return;
      }

      if (clientX !== undefined && clientY !== undefined && containerRef.current) {
        const rect = containerRef.current.getBoundingClientRect();
        const cx = clientX - (rect.left + rect.width / 2);
        const cy = clientY - (rect.top + rect.height / 2);
        const ratio = nextScale / prevScale;
        const nextX = cx - (cx - prevPos.x) * ratio;
        const nextY = cy - (cy - prevPos.y) * ratio;
        setScale(nextScale);
        setPosition(clampPosition(nextX, nextY, nextScale));
      } else {
        const ratio = nextScale / prevScale;
        setScale(nextScale);
        setPosition(clampPosition(prevPos.x * ratio, prevPos.y * ratio, nextScale));
      }
    },
    [clampPosition, maxScale, minScale]
  );

  const handleZoomIn = useCallback(() => {
    applyZoomAtPoint(scaleRef.current + ZOOM_STEP);
  }, [applyZoomAtPoint]);

  const handleZoomOut = useCallback(() => {
    applyZoomAtPoint(scaleRef.current - ZOOM_STEP);
  }, [applyZoomAtPoint]);

  const handleReset = useCallback(() => {
    setScale(1);
    setPosition({ x: 0, y: 0 });
  }, []);

  // Native non-passive wheel zoom listener so page/modal behind does not scroll
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      e.stopPropagation();
      const delta = e.deltaY < 0 ? 0.35 : -0.35;
      applyZoomAtPoint(scaleRef.current + delta, e.clientX, e.clientY);
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, [applyZoomAtPoint, isFullscreen]);

  // Keyboard shortcuts
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
      if (e.key === '+' || e.key === '=') {
        e.preventDefault();
        handleZoomIn();
      } else if (e.key === '-' || e.key === '_') {
        e.preventDefault();
        handleZoomOut();
      } else if (e.key === '0') {
        e.preventDefault();
        handleReset();
      } else if (e.key === 'Escape') {
        if (isFullscreen) {
          e.preventDefault();
          e.stopPropagation();
          setIsFullscreen(false);
        } else if (onRequestClose) {
          onRequestClose();
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [handleReset, handleZoomIn, handleZoomOut, isFullscreen, onRequestClose]);

  const handleMouseDown = (e: React.MouseEvent<HTMLDivElement>) => {
    if (e.button !== 0 || scaleRef.current <= 1) return;
    e.preventDefault();
    setIsDragging(true);
    dragStartRef.current = {
      x: e.clientX,
      y: e.clientY,
      originX: posRef.current.x,
      originY: posRef.current.y,
    };
  };

  useEffect(() => {
    if (!isDragging) return;
    const onMouseMove = (e: MouseEvent) => {
      if (!dragStartRef.current) return;
      const dx = e.clientX - dragStartRef.current.x;
      const dy = e.clientY - dragStartRef.current.y;
      setPosition(clampPosition(dragStartRef.current.originX + dx, dragStartRef.current.originY + dy, scaleRef.current));
    };
    const onMouseUp = () => {
      setIsDragging(false);
      dragStartRef.current = null;
    };
    window.addEventListener('mousemove', onMouseMove);
    window.addEventListener('mouseup', onMouseUp);
    return () => {
      window.removeEventListener('mousemove', onMouseMove);
      window.removeEventListener('mouseup', onMouseUp);
    };
  }, [clampPosition, isDragging]);

  const handleDoubleClick = (e: React.MouseEvent<HTMLDivElement>) => {
    e.stopPropagation();
    if (scaleRef.current > 1.05) {
      handleReset();
    } else {
      applyZoomAtPoint(2.5, e.clientX, e.clientY);
    }
  };

  const handleTouchStart = (e: React.TouchEvent<HTMLDivElement>) => {
    if (e.touches.length === 2) {
      e.stopPropagation();
      const [t1, t2] = [e.touches[0], e.touches[1]];
      const dist = Math.hypot(t2.clientX - t1.clientX, t2.clientY - t1.clientY);
      pinchRef.current = {
        distance: dist || 1,
        startScale: scaleRef.current,
        startPosX: posRef.current.x,
        startPosY: posRef.current.y,
        centerX: (t1.clientX + t2.clientX) / 2,
        centerY: (t1.clientY + t2.clientY) / 2,
      };
      dragStartRef.current = null;
    } else if (e.touches.length === 1) {
      const now = Date.now();
      const t = e.touches[0];
      if (now - lastTapRef.current < 280) {
        lastTapRef.current = 0;
        if (scaleRef.current > 1.05) {
          handleReset();
        } else {
          applyZoomAtPoint(2.5, t.clientX, t.clientY);
        }
        return;
      }
      lastTapRef.current = now;
      if (scaleRef.current > 1) {
        e.stopPropagation();
        dragStartRef.current = {
          x: t.clientX,
          y: t.clientY,
          originX: posRef.current.x,
          originY: posRef.current.y,
        };
      }
    }
  };

  const handleTouchMove = (e: React.TouchEvent<HTMLDivElement>) => {
    if (e.touches.length === 2 && pinchRef.current) {
      e.preventDefault();
      e.stopPropagation();
      const [t1, t2] = [e.touches[0], e.touches[1]];
      const dist = Math.hypot(t2.clientX - t1.clientX, t2.clientY - t1.clientY);
      const nextScale = Math.max(
        minScale,
        Math.min(maxScale, Number(((pinchRef.current.startScale * dist) / pinchRef.current.distance).toFixed(2)))
      );
      if (nextScale <= 1) {
        setScale(1);
        setPosition({ x: 0, y: 0 });
        return;
      }
      const dx = (t1.clientX + t2.clientX) / 2 - pinchRef.current.centerX;
      const dy = (t1.clientY + t2.clientY) / 2 - pinchRef.current.centerY;
      setScale(nextScale);
      setPosition(
        clampPosition(pinchRef.current.startPosX + dx, pinchRef.current.startPosY + dy, nextScale)
      );
    } else if (e.touches.length === 1 && dragStartRef.current && scaleRef.current > 1) {
      e.preventDefault();
      e.stopPropagation();
      const t = e.touches[0];
      const dx = t.clientX - dragStartRef.current.x;
      const dy = t.clientY - dragStartRef.current.y;
      setPosition(
        clampPosition(dragStartRef.current.originX + dx, dragStartRef.current.originY + dy, scaleRef.current)
      );
    }
  };

  const handleTouchEnd = () => {
    pinchRef.current = null;
    dragStartRef.current = null;
  };

  const percent = Math.round(scale * 100);

  const toolbar = (
    <div className="flex items-center justify-between gap-2 flex-wrap px-3 py-2 bg-slate-900/95 border-b border-slate-800 shrink-0">
      <div className="flex items-center gap-1.5">
        <button
          type="button"
          onClick={handleZoomOut}
          disabled={scale <= minScale}
          className="p-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 disabled:opacity-35 disabled:cursor-not-allowed text-slate-200 hover:text-amber-300 border border-slate-700 transition-colors cursor-pointer"
          title="Oddal (−)"
          aria-label="Oddal zdjęcie"
        >
          <ZoomOut className="w-4 h-4" />
        </button>

        <button
          type="button"
          onClick={handleReset}
          className="min-w-[56px] px-2 py-1 rounded-lg bg-slate-950 hover:bg-slate-800 border border-slate-700 text-amber-300 font-mono font-bold text-xs text-center transition-colors cursor-pointer"
          title="Przywróć 100% (0)"
        >
          {percent}%
        </button>

        <button
          type="button"
          onClick={handleZoomIn}
          disabled={scale >= maxScale}
          className="p-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 disabled:opacity-35 disabled:cursor-not-allowed text-slate-200 hover:text-amber-300 border border-slate-700 transition-colors cursor-pointer"
          title="Przybliż (+)"
          aria-label="Przybliż zdjęcie"
        >
          <ZoomIn className="w-4 h-4" />
        </button>

        {scale > 1.01 && (
          <button
            type="button"
            onClick={handleReset}
            className="px-2 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 hover:text-white border border-slate-700 text-[11px] font-semibold flex items-center gap-1 transition-colors cursor-pointer ml-1"
            title="Dopasuj do okna (0)"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">Dopasuj</span>
          </button>
        )}
      </div>

      <div className="flex items-center gap-2">
        <span className="text-[10px] sm:text-[11px] text-slate-400 hidden md:inline">
          Kółko myszy / 2× klik: przybliż • Przeciągnij: przesuń
        </span>
        {showFullscreenButton && (
          <button
            type="button"
            onClick={() => setIsFullscreen((prev) => !prev)}
            className="p-1.5 rounded-lg bg-slate-800 hover:bg-amber-500 text-slate-200 hover:text-slate-950 border border-slate-700 hover:border-amber-400 transition-colors cursor-pointer"
            title={isFullscreen ? 'Wyjdź z pełnego ekranu' : 'Pełny ekran'}
            aria-label={isFullscreen ? 'Wyjdź z pełnego ekranu' : 'Otwórz na pełnym ekranie'}
          >
            {isFullscreen ? <Minimize2 className="w-4 h-4" /> : <Maximize2 className="w-4 h-4" />}
          </button>
        )}
      </div>
    </div>
  );

  const canvasViewport = (
    <div
      ref={containerRef}
      onMouseDown={handleMouseDown}
      onDoubleClick={handleDoubleClick}
      onTouchStart={handleTouchStart}
      onTouchMove={handleTouchMove}
      onTouchEnd={handleTouchEnd}
      onTouchCancel={handleTouchEnd}
      className={`relative flex-1 w-full bg-slate-950 overflow-hidden select-none flex items-center justify-center touch-none ${
        scale > 1 ? (isDragging ? 'cursor-grabbing' : 'cursor-grab') : 'cursor-zoom-in'
      } ${isFullscreen ? 'h-full' : className}`}
    >
      <img
        src={src}
        alt={alt}
        draggable={false}
        referrerPolicy="no-referrer"
        style={{
          transform: `translate3d(${position.x}px, ${position.y}px, 0) scale(${scale})`,
          transition: isDragging || pinchRef.current ? 'none' : 'transform 140ms ease-out',
        }}
        className="max-w-full max-h-full object-contain pointer-events-none will-change-transform rounded-lg shadow-2xl p-2"
      />

      {scale <= 1.01 && (
        <div className="pointer-events-none absolute bottom-2.5 right-2.5 px-2 py-1 rounded-lg bg-slate-900/85 border border-slate-700/80 text-[10px] font-semibold text-slate-300 sm:hidden">
          Szczypnij lub 2× stuknij, aby przybliżyć
        </div>
      )}
    </div>
  );

  if (isFullscreen) {
    return createPortal(
      <div
        className="fixed inset-0 z-[100000] bg-slate-950/98 flex flex-col"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between gap-2 px-3 py-2 bg-slate-950 border-b border-slate-800 shrink-0">
          <span className="text-xs sm:text-sm font-bold text-white truncate">{alt}</span>
          <button
            type="button"
            onClick={() => setIsFullscreen(false)}
            className="p-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 hover:text-white border border-slate-700 cursor-pointer shrink-0"
            title="Zamknij pełny ekran"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
        {toolbar}
        {canvasViewport}
      </div>,
      document.body
    );
  }

  return (
    <div className="flex flex-col w-full overflow-hidden">
      {toolbar}
      {canvasViewport}
    </div>
  );
};

interface ZoomableImageLightboxModalProps {
  src: string;
  alt: string;
  title?: string;
  subtitle?: string;
  badgeText?: string;
  version?: string;
  variant?: 'lighting' | 'multimedia';
  onClose: () => void;
}

export const ZoomableImageLightboxModal: React.FC<ZoomableImageLightboxModalProps> = ({
  src,
  alt,
  title,
  subtitle,
  badgeText,
  version,
  variant = 'lighting',
  onClose,
}) => {
  return createPortal(
    <div
      className="fixed inset-0 z-[99999] bg-slate-950/90 backdrop-blur-md flex items-center justify-center p-2 sm:p-5 animate-in fade-in zoom-in-95 duration-150"
      onClick={(e) => {
        e.stopPropagation();
        onClose();
      }}
    >
      <div
        className="bg-slate-900 border-2 border-amber-400/50 rounded-2xl max-w-5xl w-full max-h-[94vh] overflow-hidden shadow-2xl flex flex-col pointer-events-auto"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="p-3 sm:p-4 bg-slate-950 border-b border-slate-800 flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-amber-400/10 border border-amber-400/30 flex items-center justify-center text-amber-400 shrink-0">
              {variant === 'multimedia' ? <Tv className="w-5 h-5" /> : <ImageIcon className="w-5 h-5" />}
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                {badgeText && (
                  <span className="text-[11px] font-extrabold text-amber-400 uppercase tracking-wider bg-amber-400/15 border border-amber-400/30 px-2 py-0.5 rounded-md">
                    {badgeText}
                  </span>
                )}
                {version && (
                  <span className="text-xs font-bold text-slate-200 bg-slate-800 px-2 py-0.5 rounded border border-slate-700 truncate">
                    {version}
                  </span>
                )}
              </div>
              {title && (
                <h4 className="text-sm sm:text-base font-extrabold text-white mt-0.5 truncate">
                  {title} {subtitle ? `(${subtitle})` : ''}
                </h4>
              )}
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="p-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300 hover:text-white transition-all cursor-pointer border border-slate-700 shrink-0"
            title="Zamknij podgląd (Esc)"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Interactive Zoom & Pan Canvas */}
        <ZoomableImageCanvas
          src={src}
          alt={alt}
          className="h-[62vh] sm:h-[68vh] min-h-[300px]"
          onRequestClose={onClose}
        />

        {/* Footer */}
        <div className="p-2.5 sm:px-4 bg-slate-900 border-t border-slate-800 flex items-center justify-between gap-2 text-xs text-slate-400 shrink-0">
          <span className="text-[11px] text-slate-400 truncate">
            Użyj przycisków + / −, kółka myszy lub szczypania, aby powiększać i przesuwać zdjęcie.
          </span>
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-1.5 bg-amber-500 hover:bg-amber-400 text-slate-950 font-extrabold rounded-xl text-xs transition-all cursor-pointer shadow-md shrink-0"
          >
            Zamknij
          </button>
        </div>
      </div>
    </div>,
    document.body
  );
};
