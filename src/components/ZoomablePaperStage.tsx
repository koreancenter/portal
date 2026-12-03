import React, { useEffect, useRef, useState } from 'react';

interface ZoomablePaperStageProps {
  zoomPercent: number;
  children: React.ReactNode;
}

/**
 * Renders an official document canvas at full available container width (100%)
 * and scales smoothly between 50% and 150% while keeping layout height synced
 * via ResizeObserver so surrounding sections never overlap or leave dead gaps.
 */
export const ZoomablePaperStage: React.FC<ZoomablePaperStageProps> = ({
  zoomPercent,
  children,
}) => {
  const viewportRef = useRef<HTMLDivElement>(null);
  const contentRef = useRef<HTMLDivElement>(null);
  const [viewportWidth, setViewportWidth] = useState(0);
  const [contentHeight, setContentHeight] = useState(0);

  const clampedZoom = Math.min(150, Math.max(50, zoomPercent));
  const scale = clampedZoom / 100;
  const isScaled = clampedZoom !== 100;

  useEffect(() => {
    const vp = viewportRef.current;
    const ct = contentRef.current;
    if (!vp || !ct) return;

    const measure = () => {
      setViewportWidth(vp.clientWidth);
      setContentHeight(ct.offsetHeight);
    };

    measure();

    if (typeof ResizeObserver === 'undefined') return;

    const vpObserver = new ResizeObserver((entries) => {
      const width = entries[0]?.contentRect.width;
      if (typeof width === 'number' && width > 0) {
        setViewportWidth(width);
      }
    });
    const ctObserver = new ResizeObserver(() => {
      setContentHeight(ct.offsetHeight);
    });

    vpObserver.observe(vp);
    ctObserver.observe(ct);

    return () => {
      vpObserver.disconnect();
      ctObserver.disconnect();
    };
  }, []);

  const canApplyTransform = isScaled && viewportWidth > 0 && contentHeight > 0;
  const scaledWidth = Math.round(viewportWidth * scale);
  const scaledHeight = Math.round(contentHeight * scale);

  return (
    <div
      ref={viewportRef}
      className={`w-full min-w-0 ${scale > 1 ? 'overflow-x-auto pb-2' : 'overflow-x-visible'}`}
    >
      <div
        className={`kcn-zoom-reset-print ${scale < 1 ? 'mx-auto' : ''}`}
        style={
          canApplyTransform
            ? {
                width: `${scaledWidth}px`,
                height: `${scaledHeight}px`,
              }
            : { width: '100%' }
        }
      >
        <div
          ref={contentRef}
          className="kcn-zoom-reset-print"
          style={
            canApplyTransform
              ? {
                  width: `${viewportWidth}px`,
                  transform: `scale(${scale})`,
                  transformOrigin: 'top left',
                }
              : { width: '100%' }
          }
        >
          {children}
        </div>
      </div>
    </div>
  );
};
