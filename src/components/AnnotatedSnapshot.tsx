import { useState } from 'react';
import { CameraOff } from 'lucide-react';
import type { DetectionBox } from '../types';

interface AnnotatedSnapshotProps {
  src: string;
  alt: string;
  detections: DetectionBox[];
  showBoxes: boolean;
  cameraId?: string;
  timestamp?: string;
  className?: string;
}

const BOX_COLORS: Record<DetectionBox['category'], { stroke: string; fill: string; labelBg: string }> = {
  hazard: { stroke: '#DC2626', fill: 'rgba(220, 38, 38, 0.14)', labelBg: '#DC2626' },
  person: { stroke: '#D97706', fill: 'rgba(217, 119, 6, 0.14)', labelBg: '#B45309' },
  bike: { stroke: '#0284C7', fill: 'rgba(2, 132, 199, 0.12)', labelBg: '#0369A1' },
  vehicle: { stroke: '#10B981', fill: 'rgba(16, 185, 129, 0.10)', labelBg: '#047857' },
};

export function AnnotatedSnapshot({
  src,
  alt,
  detections,
  showBoxes,
  cameraId,
  timestamp,
  className = '',
}: AnnotatedSnapshotProps) {
  const [failed, setFailed] = useState(false);

  return (
    <div
      className={`relative aspect-video w-full overflow-hidden rounded-lg border border-slate-200 bg-slate-900 ${className}`}
    >
      {failed ? (
        <div className="flex h-full w-full flex-col items-center justify-center gap-2 bg-slate-900 px-6 text-center text-slate-300">
          <CameraOff className="h-7 w-7 text-slate-400" aria-hidden="true" />
          <p className="text-sm font-medium text-slate-200">Camera snapshot unavailable</p>
          <p className="text-xs text-slate-400">{cameraId || 'Roadside CCTV feed'}</p>
        </div>
      ) : (
        <img
          src={src}
          alt={alt}
          referrerPolicy="no-referrer"
          onError={() => setFailed(true)}
          className="h-full w-full object-cover"
        />
      )}

      {/* YOLO-style normalized SVG bounding box overlay (0..1000 viewBox) */}
      {showBoxes && detections.length > 0 && !failed && (
        <svg
          viewBox="0 0 1000 1000"
          preserveAspectRatio="none"
          className="pointer-events-none absolute inset-0 h-full w-full"
          aria-label="Object detection bounding boxes"
        >
          {detections.map((d) => {
            const [ymin, xmin, ymax, xmax] = d.box;
            const w = Math.max(12, xmax - xmin);
            const h = Math.max(12, ymax - ymin);
            const style = BOX_COLORS[d.category] || BOX_COLORS.vehicle;
            const labelText = `${d.label} ${Math.round(d.confidence * 100)}%`;
            const labelWidth = Math.min(340, Math.max(90, labelText.length * 10.5));
            const labelY = ymin > 36 ? ymin - 32 : ymin + 4;

            return (
              <g key={d.id}>
                <rect
                  x={xmin}
                  y={ymin}
                  width={w}
                  height={h}
                  fill={style.fill}
                  stroke={style.stroke}
                  strokeWidth={4}
                  rx={3}
                />
                <rect
                  x={xmin}
                  y={labelY}
                  width={labelWidth}
                  height={28}
                  fill={style.labelBg}
                  rx={3}
                />
                <text
                  x={xmin + 8}
                  y={labelY + 19}
                  fill="#FFFFFF"
                  fontSize="16"
                  fontWeight="600"
                  fontFamily="JetBrains Mono, monospace"
                >
                  {labelText}
                </text>
              </g>
            );
          })}
        </svg>
      )}

      {/* Measured contrast scrim for quiet camera reference caption */}
      {(cameraId || timestamp) && (
        <div className="pointer-events-none absolute inset-x-0 bottom-0 flex items-center justify-between bg-gradient-to-t from-slate-950/85 via-slate-950/40 to-transparent px-3 pb-2.5 pt-8 font-mono text-[11px] text-slate-100 tabular-nums">
          <span>{cameraId}</span>
          {timestamp && <span>{timestamp}</span>}
        </div>
      )}
    </div>
  );
}
