import { useEffect, useRef } from 'react';
import L from 'leaflet';
import type { RoadsideCamera, Hospital, IncidentAlert } from '../types';

interface IncidentMapProps {
  cameras: RoadsideCamera[];
  hospitals: Hospital[];
  incidents: IncidentAlert[];
  selectedIncident?: IncidentAlert | null;
  selectedCameraId?: string | null;
  onSelectCamera?: (cameraId: string) => void;
  onSelectIncident?: (incidentId: string) => void;
  heightClass?: string;
}

function escapeHtml(value: string): string {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

function createPin(bg: string, border: string, label: string, size = 28): L.DivIcon {
  return L.divIcon({
    className: 'roadguard-map-pin',
    html: `<div style="
      width:${size}px;
      height:${size}px;
      border-radius:9999px;
      background:${bg};
      border:2px solid ${border};
      color:#ffffff;
      font-family:JetBrains Mono,monospace;
      font-size:10px;
      font-weight:700;
      display:flex;
      align-items:center;
      justify-content:center;
      box-shadow:0 2px 8px rgba(15,23,42,0.28);
    ">${escapeHtml(label)}</div>`,
    iconSize: [size, size],
    iconAnchor: [size / 2, size / 2],
  });
}

export function IncidentMap({
  cameras,
  hospitals,
  incidents,
  selectedIncident,
  selectedCameraId,
  onSelectCamera,
  onSelectIncident,
  heightClass = 'h-72',
}: IncidentMapProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<L.Map | null>(null);
  const layerGroupRef = useRef<L.LayerGroup | null>(null);

  useEffect(() => {
    if (!containerRef.current || mapRef.current) return;

    const map = L.map(containerRef.current, {
      center: [12.9718, 77.6065],
      zoom: 13,
      zoomControl: true,
    });

    L.tileLayer('https://{s}.basemaps.cartocdn.com/light_all/{z}/{x}/{y}{r}.png', {
      attribution: '&copy; OpenStreetMap &copy; CARTO',
      maxZoom: 19,
    }).addTo(map);

    layerGroupRef.current = L.layerGroup().addTo(map);
    mapRef.current = map;

    return () => {
      map.remove();
      mapRef.current = null;
      layerGroupRef.current = null;
    };
  }, []);

  useEffect(() => {
    const map = mapRef.current;
    const group = layerGroupRef.current;
    if (!map || !group) return;

    group.clearLayers();

    // Hospitals
    for (const h of hospitals) {
      const marker = L.marker([h.lat, h.lng], {
        icon: createPin('#1D4ED8', '#FFFFFF', 'H', 26),
      }).addTo(group);

      marker.bindPopup(
        `<div style="font-size:12px;line-height:1.4">
          <div style="font-weight:700;color:#0F172A">${escapeHtml(h.name)}</div>
          <div style="color:#475569">${escapeHtml(h.traumaLevel)}</div>
          <div style="color:#64748B;font-family:JetBrains Mono,monospace;font-size:10px;margin-top:4px">${h.lat.toFixed(4)}, ${h.lng.toFixed(4)}</div>
          <div style="color:#1D4ED8;font-size:11px;margin-top:4px">Simulated units: ${escapeHtml(h.availableUnits.join(', '))}</div>
        </div>`
      );
    }

    // Registered roadside cameras
    for (const cam of cameras) {
      const isSelected = selectedCameraId === cam.id;
      const fill = isSelected ? '#0F172A' : cam.status === 'Active' ? '#334155' : '#D97706';
      const marker = L.marker([cam.lat, cam.lng], {
        icon: createPin(fill, '#FFFFFF', 'C', isSelected ? 30 : 22),
      }).addTo(group);

      marker.bindPopup(
        `<div style="font-size:12px;line-height:1.4">
          <div style="font-weight:700;color:#0F172A">${escapeHtml(cam.id)} · ${escapeHtml(cam.name)}</div>
          <div style="color:#475569">${escapeHtml(cam.roadSegment)}</div>
          <div style="color:#64748B;font-family:JetBrains Mono,monospace;font-size:10px;margin-top:4px">${cam.lat.toFixed(4)}, ${cam.lng.toFixed(4)}</div>
          <div style="color:#64748B;font-size:11px;margin-top:4px">${escapeHtml(cam.conditionsNote)}</div>
        </div>`
      );

      if (onSelectCamera) {
        marker.on('click', () => onSelectCamera(cam.id));
      }
    }

    // Active / pending incidents
    const visibleIncidents = incidents.filter((i) => i.status !== 'False Alarm' && i.status !== 'Resolved');
    for (const inc of visibleIncidents) {
      const isFocused = selectedIncident?.id === inc.id;
      const bg =
        inc.status === 'Detected'
          ? '#DC2626'
          : inc.status === 'Verified'
          ? '#D97706'
          : '#0284C7';
      const marker = L.marker([inc.lat, inc.lng], {
        icon: createPin(bg, '#FFFFFF', '!', isFocused ? 34 : 28),
        zIndexOffset: isFocused ? 1000 : 500,
      }).addTo(group);

      marker.bindPopup(
        `<div style="font-size:12px;line-height:1.4">
          <div style="font-weight:700;color:${bg}">${escapeHtml(inc.status)} · ${escapeHtml(inc.incidentType)}</div>
          <div style="color:#0F172A;font-weight:600">${escapeHtml(inc.cameraId)} · ${escapeHtml(inc.cameraName)}</div>
          <div style="color:#475569">Confidence: ${Math.round(inc.confidence * 100)}%</div>
          <div style="color:#64748B;font-family:JetBrains Mono,monospace;font-size:10px;margin-top:4px">${inc.lat.toFixed(4)}, ${inc.lng.toFixed(4)}</div>
        </div>`
      );

      if (onSelectIncident) {
        marker.on('click', () => onSelectIncident(inc.id));
      }
    }

    // Draw simulated dispatch route between incident and assigned nearest hospital
    if (selectedIncident) {
      const targetHospital = selectedIncident.dispatch
        ? hospitals.find((h) => h.id === selectedIncident.dispatch?.hospitalId)
        : (() => {
            const cam = cameras.find((c) => c.id === selectedIncident.cameraId);
            return hospitals.find((h) => h.id === cam?.nearestHospitalId) ?? hospitals[0];
          })();

      if (targetHospital) {
        const lineColor = selectedIncident.status === 'Dispatched' ? '#1D4ED8' : '#64748B';
        L.polyline(
          [
            [targetHospital.lat, targetHospital.lng],
            [selectedIncident.lat, selectedIncident.lng],
          ],
          {
            color: lineColor,
            weight: selectedIncident.status === 'Dispatched' ? 3 : 2,
            dashArray: selectedIncident.status === 'Dispatched' ? '8 6' : '4 6',
            opacity: 0.85,
          }
        ).addTo(group);

        const bounds = L.latLngBounds([
          [selectedIncident.lat, selectedIncident.lng],
          [targetHospital.lat, targetHospital.lng],
        ]);
        map.fitBounds(bounds.pad(0.45), { maxZoom: 15, animate: true });
      } else {
        map.setView([selectedIncident.lat, selectedIncident.lng], 14, { animate: true });
      }
    } else if (selectedCameraId) {
      const cam = cameras.find((c) => c.id === selectedCameraId);
      if (cam) {
        map.setView([cam.lat, cam.lng], 14, { animate: true });
      }
    }
  }, [cameras, hospitals, incidents, selectedIncident, selectedCameraId, onSelectCamera, onSelectIncident]);

  return (
    <div className="overflow-hidden rounded-lg border border-slate-200 bg-white">
      <div ref={containerRef} className={`w-full ${heightClass}`} />
      <div className="flex flex-wrap items-center gap-x-5 gap-y-1 border-t border-slate-100 bg-slate-50 px-3 py-2 text-[11px] text-slate-600">
        <span className="inline-flex items-center gap-1.5">
          <span className="inline-block h-2.5 w-2.5 rounded-full bg-red-600" aria-hidden="true" />
          Detected alert
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="inline-block h-2.5 w-2.5 rounded-full bg-amber-600" aria-hidden="true" />
          Verified / Caution camera
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="inline-block h-2.5 w-2.5 rounded-full bg-sky-600" aria-hidden="true" />
          Dispatched (Simulated)
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="inline-block h-2.5 w-2.5 rounded-full bg-blue-700" aria-hidden="true" />
          Nearest trauma hospital
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="inline-block h-2.5 w-2.5 rounded-full bg-slate-700" aria-hidden="true" />
          Roadside camera
        </span>
      </div>
    </div>
  );
}
