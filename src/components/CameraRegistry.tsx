import { useState } from 'react';
import { Plus, X } from 'lucide-react';
import type { Hospital, IncidentAlert, RoadsideCamera } from '../types';
import { IncidentMap } from './IncidentMap';

interface CameraRegistryProps {
  cameras: RoadsideCamera[];
  hospitals: Hospital[];
  incidents: IncidentAlert[];
  onAddCamera: (camera: {
    id: string;
    name: string;
    roadSegment: string;
    lat: number;
    lng: number;
    speedLimitKmh: number;
    direction: string;
    conditionsNote: string;
  }) => Promise<void>;
}

export function CameraRegistry({ cameras, hospitals, incidents, onAddCamera }: CameraRegistryProps) {
  const [selectedCameraId, setSelectedCameraId] = useState<string | null>(cameras[0]?.id || null);
  const [showForm, setShowForm] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const [form, setForm] = useState({
    id: 'CAM-HWY-07',
    name: '',
    roadSegment: '',
    lat: '12.9785',
    lng: '77.6142',
    speedLimitKmh: '60',
    direction: 'Eastbound',
    conditionsNote: '',
  });

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    const lat = Number(form.lat);
    const lng = Number(form.lng);
    if (!form.id.trim() || !form.name.trim() || Number.isNaN(lat) || Number.isNaN(lng)) {
      setError('Enter a valid Camera ID, name, latitude, and longitude.');
      return;
    }
    setSubmitting(true);
    try {
      await onAddCamera({
        id: form.id.trim(),
        name: form.name.trim(),
        roadSegment: form.roadSegment.trim() || 'Registered highway zone',
        lat,
        lng,
        speedLimitKmh: Number(form.speedLimitKmh) || 60,
        direction: form.direction.trim() || 'Bidirectional',
        conditionsNote:
          form.conditionsNote.trim() || 'Field test night glare and rain sensitivity before live rollout.',
      });
      setShowForm(false);
      setSelectedCameraId(form.id.trim().toUpperCase());
      setForm({
        id: `CAM-HWY-0${cameras.length + 2}`,
        name: '',
        roadSegment: '',
        lat: '12.9785',
        lng: '77.6142',
        speedLimitKmh: '60',
        direction: 'Eastbound',
        conditionsNote: '',
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not register camera.');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h2 className="text-xl font-semibold text-slate-900">Camera Registry & Hospital Map</h2>
          <p className="mt-1 text-sm text-slate-600">
            Predefined GPS coordinates let the system pinpoint accidents immediately without relying on the victim's phone.
          </p>
        </div>
        <button
          type="button"
          onClick={() => setShowForm((s) => !s)}
          className="inline-flex min-h-[40px] items-center gap-2 whitespace-nowrap shrink-0 rounded-md bg-slate-900 px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-slate-800"
        >
          {showForm ? <X className="h-4 w-4" aria-hidden="true" /> : <Plus className="h-4 w-4" aria-hidden="true" />}
          {showForm ? 'Close Form' : 'Register Camera'}
        </button>
      </div>

      {showForm && (
        <form onSubmit={handleSubmit} className="space-y-4 rounded-lg border border-slate-200 bg-white p-5">
          <h3 className="text-sm font-semibold text-slate-900">Add Roadside Camera Coordinates</h3>
          {error && <p className="text-xs font-medium text-red-700">{error}</p>}
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <label className="space-y-1 text-xs">
              <span className="font-medium text-slate-700">Camera ID</span>
              <input
                type="text"
                value={form.id}
                onChange={(e) => setForm({ ...form, id: e.target.value })}
                className="w-full rounded-md border border-slate-300 px-3 py-2 font-mono text-slate-900 focus:border-slate-500 focus:outline-none"
                required
              />
            </label>
            <label className="space-y-1 text-xs lg:col-span-2">
              <span className="font-medium text-slate-700">Location Name</span>
              <input
                type="text"
                placeholder="e.g., West Express Ramp Km 6"
                value={form.name}
                onChange={(e) => setForm({ ...form, name: e.target.value })}
                className="w-full rounded-md border border-slate-300 px-3 py-2 text-slate-900 focus:border-slate-500 focus:outline-none"
                required
              />
            </label>
            <label className="space-y-1 text-xs">
              <span className="font-medium text-slate-700">Speed Limit (km/h)</span>
              <input
                type="number"
                value={form.speedLimitKmh}
                onChange={(e) => setForm({ ...form, speedLimitKmh: e.target.value })}
                className="w-full rounded-md border border-slate-300 px-3 py-2 font-mono text-slate-900 tabular-nums focus:border-slate-500 focus:outline-none"
              />
            </label>
            <label className="space-y-1 text-xs">
              <span className="font-medium text-slate-700">Latitude</span>
              <input
                type="text"
                value={form.lat}
                onChange={(e) => setForm({ ...form, lat: e.target.value })}
                className="w-full rounded-md border border-slate-300 px-3 py-2 font-mono text-slate-900 tabular-nums focus:border-slate-500 focus:outline-none"
                required
              />
            </label>
            <label className="space-y-1 text-xs">
              <span className="font-medium text-slate-700">Longitude</span>
              <input
                type="text"
                value={form.lng}
                onChange={(e) => setForm({ ...form, lng: e.target.value })}
                className="w-full rounded-md border border-slate-300 px-3 py-2 font-mono text-slate-900 tabular-nums focus:border-slate-500 focus:outline-none"
                required
              />
            </label>
            <label className="space-y-1 text-xs lg:col-span-2">
              <span className="font-medium text-slate-700">Road Segment / Milestone</span>
              <input
                type="text"
                placeholder="e.g., KM 6.2 · Merge Shoulder"
                value={form.roadSegment}
                onChange={(e) => setForm({ ...form, roadSegment: e.target.value })}
                className="w-full rounded-md border border-slate-300 px-3 py-2 text-slate-900 focus:border-slate-500 focus:outline-none"
              />
            </label>
            <label className="space-y-1 text-xs sm:col-span-2 lg:col-span-4">
              <span className="font-medium text-slate-700">Visibility / Blind-Spot Note</span>
              <input
                type="text"
                placeholder="e.g., Overhead tree canopy may obscure rain shots at dusk."
                value={form.conditionsNote}
                onChange={(e) => setForm({ ...form, conditionsNote: e.target.value })}
                className="w-full rounded-md border border-slate-300 px-3 py-2 text-slate-900 focus:border-slate-500 focus:outline-none"
              />
            </label>
          </div>
          <div className="flex justify-end">
            <button
              type="submit"
              disabled={submitting}
              className="rounded-md bg-slate-900 px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-60"
            >
              {submitting ? 'Saving...' : 'Save Camera'}
            </button>
          </div>
        </form>
      )}

      <IncidentMap
        cameras={cameras}
        hospitals={hospitals}
        incidents={incidents}
        selectedCameraId={selectedCameraId}
        onSelectCamera={(id) => setSelectedCameraId(id)}
        heightClass="h-[380px]"
      />

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        <section className="overflow-hidden rounded-lg border border-slate-200 bg-white lg:col-span-8">
          <div className="border-b border-slate-200 px-5 py-3.5">
            <h3 className="text-sm font-semibold text-slate-900">Registered Roadside Cameras ({cameras.length})</h3>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-slate-200 bg-slate-50 text-slate-600">
                <tr>
                  <th className="px-4 py-2.5 font-semibold">Camera ID</th>
                  <th className="px-4 py-2.5 font-semibold">Location & Segment</th>
                  <th className="px-4 py-2.5 font-semibold">GPS Coordinates</th>
                  <th className="px-4 py-2.5 font-semibold">Condition</th>
                  <th className="px-4 py-2.5 font-semibold">Nearest Hospital</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {cameras.map((cam) => {
                  const hosp = hospitals.find((h) => h.id === cam.nearestHospitalId);
                  const active = selectedCameraId === cam.id;
                  return (
                    <tr
                      key={cam.id}
                      onClick={() => setSelectedCameraId(cam.id)}
                      className={`cursor-pointer transition-colors ${
                        active ? 'bg-slate-100/80' : 'hover:bg-slate-50'
                      }`}
                    >
                      <td className="px-4 py-3 font-mono font-semibold text-slate-900 whitespace-nowrap">
                        {cam.id}
                      </td>
                      <td className="px-4 py-3">
                        <p className="font-medium text-slate-900">{cam.name}</p>
                        <p className="text-[11px] text-slate-500">{cam.roadSegment}</p>
                        <p className="mt-0.5 text-[11px] text-slate-500">{cam.conditionsNote}</p>
                      </td>
                      <td className="px-4 py-3 font-mono text-[11px] text-slate-600 whitespace-nowrap tabular-nums">
                        {cam.lat.toFixed(4)}, {cam.lng.toFixed(4)}
                      </td>
                      <td className="px-4 py-3 whitespace-nowrap">
                        <span
                          className={`font-medium ${
                            cam.status === 'Active' ? 'text-emerald-700' : 'text-amber-700'
                          }`}
                        >
                          {cam.status}
                        </span>
                      </td>
                      <td className="px-4 py-3 text-slate-700">{hosp?.name || '—'}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </section>

        <section className="rounded-lg border border-slate-200 bg-white lg:col-span-4">
          <div className="border-b border-slate-200 px-5 py-3.5">
            <h3 className="text-sm font-semibold text-slate-900">Simulated Hospital Directory</h3>
          </div>
          <ul className="divide-y divide-slate-100">
            {hospitals.map((h) => (
              <li key={h.id} className="space-y-1 px-5 py-3.5 text-xs">
                <div className="flex items-center justify-between gap-2">
                  <p className="font-semibold text-slate-900">{h.name}</p>
                  <span className="font-mono text-[11px] text-blue-700">{h.traumaLevel}</span>
                </div>
                <p className="text-slate-600">{h.address}</p>
                <p className="font-mono text-[11px] text-slate-500 tabular-nums">
                  {h.simDispatchLine} · Units: {h.availableUnits.join(', ')}
                </p>
              </li>
            ))}
          </ul>
        </section>
      </div>
    </div>
  );
}
