import { useMemo, useState } from 'react';
import {
  CheckCircle2,
  XCircle,
  Ambulance,
  MapPin,
  Clock,
  Eye,
  EyeOff,
  CheckCheck,
  AlertTriangle,
  Hospital as HospitalIcon,
} from 'lucide-react';
import type { IncidentAlert, IncidentStatus, RoadsideCamera, Hospital, SystemMetrics } from '../types';
import { AnnotatedSnapshot } from './AnnotatedSnapshot';
import { IncidentMap } from './IncidentMap';

interface CommandDashboardProps {
  incidents: IncidentAlert[];
  cameras: RoadsideCamera[];
  hospitals: Hospital[];
  metrics: SystemMetrics;
  selectedIncidentId: string | null;
  onSelectIncident: (id: string) => void;
  onVerify: (id: string, decision: 'Verified' | 'False Alarm', note: string) => Promise<void>;
  onDispatch: (id: string) => Promise<void>;
  onResolve: (id: string, note: string) => Promise<void>;
  onNavigateAnalyzer: () => void;
}

const FILTER_OPTIONS: Array<'All' | IncidentStatus> = [
  'All',
  'Detected',
  'Verified',
  'Dispatched',
  'Resolved',
  'False Alarm',
];

function statusTextColor(status: IncidentStatus): string {
  switch (status) {
    case 'Detected':
      return 'text-red-700';
    case 'Verified':
      return 'text-amber-700';
    case 'Dispatched':
      return 'text-blue-700';
    case 'Resolved':
      return 'text-emerald-700';
    case 'False Alarm':
      return 'text-slate-500';
  }
}

function formatTime(iso: string): string {
  try {
    return new Date(iso).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' });
  } catch {
    return iso;
  }
}

function findNearestHospitalForIncident(inc: IncidentAlert, hospitals: Hospital[]) {
  if (inc.dispatch) {
    return hospitals.find((h) => h.id === inc.dispatch?.hospitalId) || null;
  }
  let best = hospitals[0];
  let bestD = Infinity;
  for (const h of hospitals) {
    const d = Math.hypot(h.lat - inc.lat, h.lng - inc.lng);
    if (d < bestD) {
      bestD = d;
      best = h;
    }
  }
  return best || null;
}

export function CommandDashboard({
  incidents,
  cameras,
  hospitals,
  metrics,
  selectedIncidentId,
  onSelectIncident,
  onVerify,
  onDispatch,
  onResolve,
  onNavigateAnalyzer,
}: CommandDashboardProps) {
  const [filter, setFilter] = useState<'All' | IncidentStatus>('All');
  const [showBoxes, setShowBoxes] = useState(true);
  const [operatorNote, setOperatorNote] = useState('');
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  const filteredIncidents = useMemo(() => {
    if (filter === 'All') return incidents;
    return incidents.filter((i) => i.status === filter);
  }, [incidents, filter]);

  const selectedIncident = useMemo(() => {
    if (selectedIncidentId) {
      const found = incidents.find((i) => i.id === selectedIncidentId);
      if (found) return found;
    }
    return filteredIncidents[0] || incidents[0] || null;
  }, [incidents, filteredIncidents, selectedIncidentId]);

  const nearestHospital = selectedIncident
    ? findNearestHospitalForIncident(selectedIncident, hospitals)
    : null;

  async function runAction(key: string, fn: () => Promise<void>) {
    setActionError(null);
    setBusyAction(key);
    try {
      await fn();
      setOperatorNote('');
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Action failed.');
    } finally {
      setBusyAction(null);
    }
  }

  return (
    <div className="space-y-6">
      {/* KPI summary row with hairline dividers (zero nested card clutter) */}
      <section className="grid grid-cols-2 divide-y divide-slate-200 rounded-lg border border-slate-200 bg-white sm:grid-cols-3 lg:grid-cols-5 lg:divide-x lg:divide-y-0">
        <div className="px-5 py-4">
          <p className="text-xs font-medium text-slate-500">Pending Review</p>
          <p className="mt-1 font-mono text-2xl font-semibold text-red-700 tabular-nums">
            {metrics.pendingReview}
          </p>
          <p className="mt-0.5 text-xs text-slate-500">Awaiting operator check</p>
        </div>
        <div className="px-5 py-4">
          <p className="text-xs font-medium text-slate-500">Confirmed Incidents</p>
          <p className="mt-1 font-mono text-2xl font-semibold text-slate-900 tabular-nums">
            {metrics.truePositives}
          </p>
          <p className="mt-0.5 text-xs text-slate-500">Verified, dispatched, resolved</p>
        </div>
        <div className="px-5 py-4">
          <p className="text-xs font-medium text-slate-500">False Alarms Rejected</p>
          <p className="mt-1 font-mono text-2xl font-semibold text-slate-900 tabular-nums">
            {metrics.falsePositives}
          </p>
          <p className="mt-0.5 text-xs text-slate-500">Dispatch safely withheld</p>
        </div>
        <div className="px-5 py-4">
          <p className="text-xs font-medium text-slate-500">Avg. Alert Delay</p>
          <p className="mt-1 font-mono text-2xl font-semibold text-slate-900 tabular-nums">
            {metrics.avgAlertDelaySeconds.toFixed(1)}s
          </p>
          <p className="mt-0.5 text-xs text-slate-500">Detection to dashboard</p>
        </div>
        <div className="px-5 py-4">
          <p className="text-xs font-medium text-slate-500">Duplicates Suppressed</p>
          <p className="mt-1 font-mono text-2xl font-semibold text-slate-900 tabular-nums">
            {metrics.deduplicatedCount}
          </p>
          <p className="mt-0.5 text-xs text-slate-500">Repeat camera alerts blocked</p>
        </div>
      </section>

      {/* Main 2-column Emergency Operations layout */}
      <div className="grid grid-cols-1 gap-6 xl:grid-cols-12">
        {/* Left Queue: Live Alerts */}
        <section className="flex flex-col rounded-lg border border-slate-200 bg-white xl:col-span-5">
          <div className="flex items-center justify-between border-b border-slate-200 px-4 py-3">
            <div>
              <h2 className="text-sm font-semibold text-slate-900">Live Alert Queue</h2>
              <p className="text-xs text-slate-500 tabular-nums">
                {filteredIncidents.length} of {incidents.length} incidents shown
              </p>
            </div>
            <button
              type="button"
              onClick={onNavigateAnalyzer}
              className="whitespace-nowrap shrink-0 rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50"
            >
              Scan New Feed
            </button>
          </div>

          {/* Interactive segmented filter bar */}
          <div className="flex flex-wrap gap-1 border-b border-slate-100 bg-slate-50/70 px-3 py-2">
            {FILTER_OPTIONS.map((opt) => (
              <button
                key={opt}
                type="button"
                onClick={() => setFilter(opt)}
                className={`whitespace-nowrap shrink-0 rounded-md px-2.5 py-1 text-xs font-medium transition-colors ${
                  filter === opt
                    ? 'bg-slate-900 text-white'
                    : 'text-slate-600 hover:bg-slate-200/70 hover:text-slate-900'
                }`}
              >
                {opt}
              </button>
            ))}
          </div>

          <div className="divide-y divide-slate-100 overflow-y-auto xl:max-h-[680px]">
            {filteredIncidents.length === 0 ? (
              <div className="flex flex-col items-center justify-center px-6 py-12 text-center">
                <p className="text-sm font-medium text-slate-700">No alerts match this filter</p>
                <p className="mt-1 text-xs text-slate-500">
                  Switch filter back to All or scan a highway video frame.
                </p>
              </div>
            ) : (
              filteredIncidents.map((inc) => {
                const isSelected = selectedIncident?.id === inc.id;
                return (
                  <button
                    key={inc.id}
                    type="button"
                    onClick={() => {
                      onSelectIncident(inc.id);
                      setActionError(null);
                    }}
                    className={`block w-full px-4 py-3.5 text-left transition-colors ${
                      isSelected ? 'bg-slate-100/90' : 'hover:bg-slate-50'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-sm font-semibold text-slate-900 truncate">
                        {inc.incidentType}
                      </span>
                      <span className={`shrink-0 text-xs font-semibold ${statusTextColor(inc.status)}`}>
                        {inc.status}
                      </span>
                    </div>
                    <div className="mt-1 flex flex-wrap items-center gap-x-2 text-xs text-slate-600">
                      <span className="font-mono">{inc.cameraId}</span>
                      <span aria-hidden="true">·</span>
                      <span className="truncate">{inc.cameraName}</span>
                    </div>
                    <div className="mt-1.5 flex items-center justify-between text-xs text-slate-500 tabular-nums">
                      <span>
                        Confidence {Math.round(inc.confidence * 100)}% · {inc.severity}
                      </span>
                      <span className="font-mono">{formatTime(inc.detectedAt)}</span>
                    </div>
                  </button>
                );
              })
            )}
          </div>
        </section>

        {/* Right Inspection Panel: Snapshot, Human Verification, Simulated Dispatch & Map */}
        <section className="space-y-6 xl:col-span-7">
          {selectedIncident ? (
            <>
              <div className="rounded-lg border border-slate-200 bg-white">
                <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-200 px-5 py-4">
                  <div>
                    <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500 tabular-nums">
                      <span className="font-mono">{selectedIncident.id}</span>
                      <span aria-hidden="true">·</span>
                      <span className="font-mono">{selectedIncident.cameraId}</span>
                      <span aria-hidden="true">·</span>
                      <span>{selectedIncident.source}</span>
                    </div>
                    <h2 className="mt-1 text-lg font-semibold text-slate-900">
                      {selectedIncident.incidentType} — {selectedIncident.cameraName}
                    </h2>
                    <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-600">
                      <span className="inline-flex items-center gap-1">
                        <MapPin className="h-3.5 w-3.5 text-slate-400" aria-hidden="true" />
                        {selectedIncident.locationName} (
                        <span className="font-mono tabular-nums">
                          {selectedIncident.lat.toFixed(4)}, {selectedIncident.lng.toFixed(4)}
                        </span>
                        )
                      </span>
                      <span className="inline-flex items-center gap-1 tabular-nums">
                        <Clock className="h-3.5 w-3.5 text-slate-400" aria-hidden="true" />
                        Detected {formatTime(selectedIncident.detectedAt)} · Delay{' '}
                        {selectedIncident.alertDelaySeconds}s
                      </span>
                    </div>
                  </div>
                  <div className="text-right">
                    <p className={`text-sm font-semibold ${statusTextColor(selectedIncident.status)}`}>
                      {selectedIncident.status}
                    </p>
                    <p className="font-mono text-xs text-slate-500 tabular-nums">
                      {Math.round(selectedIncident.confidence * 100)}% confidence ·{' '}
                      {selectedIncident.severity}
                    </p>
                  </div>
                </div>

                <div className="space-y-4 p-5">
                  <div className="flex items-center justify-between">
                    <p className="text-xs font-medium text-slate-600">
                      Roadside snapshot · {selectedIncident.weatherCondition}
                    </p>
                    <button
                      type="button"
                      onClick={() => setShowBoxes((b) => !b)}
                      className="inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 rounded-md px-2 py-1 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-100"
                    >
                      {showBoxes ? (
                        <EyeOff className="h-3.5 w-3.5" aria-hidden="true" />
                      ) : (
                        <Eye className="h-3.5 w-3.5" aria-hidden="true" />
                      )}
                      {showBoxes ? 'Hide Boxes' : 'Show Boxes'}
                    </button>
                  </div>

                  <AnnotatedSnapshot
                    src={selectedIncident.snapshotUrl}
                    alt={`${selectedIncident.incidentType} captured by ${selectedIncident.cameraId}`}
                    detections={selectedIncident.detections}
                    showBoxes={showBoxes}
                    cameraId={`${selectedIncident.cameraId} · ${selectedIncident.cameraName}`}
                    timestamp={formatTime(selectedIncident.detectedAt)}
                  />

                  <p className="text-sm leading-relaxed text-slate-700">{selectedIncident.summary}</p>

                  {selectedIncident.ruleTriggers.length > 0 && (
                    <div className="border-t border-slate-100 pt-3">
                      <p className="text-xs font-semibold text-slate-700">Detection rules triggered</p>
                      <ul className="mt-1.5 space-y-1 text-xs text-slate-600">
                        {selectedIncident.ruleTriggers.map((rule, idx) => (
                          <li key={idx} className="flex items-start gap-2">
                            <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-slate-400" aria-hidden="true" />
                            <span>{rule}</span>
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}

                  {actionError && (
                    <div
                      role="alert"
                      className="flex items-start gap-2 rounded-md border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-800"
                    >
                      <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-red-600" aria-hidden="true" />
                      <span>{actionError}</span>
                    </div>
                  )}

                  {/* Operator Human Verification & Simulated Dispatch Gate */}
                  <div className="space-y-3 border-t border-slate-200 pt-4">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <p className="text-xs font-semibold text-slate-800">
                        Human verification & simulated emergency dispatch
                      </p>
                      <span className="text-[11px] text-slate-500">
                        Simulation mode — real emergency services are never contacted
                      </span>
                    </div>

                    {selectedIncident.status === 'Detected' && (
                      <>
                        <textarea
                          rows={2}
                          value={operatorNote}
                          onChange={(e) => setOperatorNote(e.target.value)}
                          placeholder="Optional verification note (e.g., rider confirmed down, clear lane blockage, glare artifact)..."
                          className="w-full rounded-md border border-slate-300 px-3 py-2 text-xs text-slate-900 placeholder:text-slate-400 focus:border-slate-500 focus:outline-none focus:ring-2 focus:ring-slate-200"
                        />
                        <div className="flex flex-wrap items-center gap-3">
                          <button
                            type="button"
                            disabled={busyAction !== null}
                            onClick={() =>
                              runAction('verify', () =>
                                onVerify(selectedIncident.id, 'Verified', operatorNote)
                              )
                            }
                            className="inline-flex min-h-[40px] items-center gap-2 whitespace-nowrap shrink-0 rounded-md bg-slate-900 px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-slate-800 disabled:opacity-60"
                          >
                            <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
                            {busyAction === 'verify' ? 'Confirming...' : 'Confirm Incident'}
                          </button>
                          <button
                            type="button"
                            disabled={busyAction !== null}
                            onClick={() =>
                              runAction('reject', () =>
                                onVerify(selectedIncident.id, 'False Alarm', operatorNote)
                              )
                            }
                            className="inline-flex min-h-[40px] items-center gap-2 whitespace-nowrap shrink-0 rounded-md border border-slate-300 bg-white px-4 py-2 text-xs font-semibold text-slate-700 transition-colors hover:bg-slate-50 disabled:opacity-60"
                          >
                            <XCircle className="h-4 w-4 text-slate-500" aria-hidden="true" />
                            {busyAction === 'reject' ? 'Rejecting...' : 'Reject (False Alarm)'}
                          </button>
                        </div>
                      </>
                    )}

                    {selectedIncident.status === 'Verified' && (
                      <div className="space-y-3 rounded-md border border-amber-200 bg-amber-50/60 p-3.5">
                        <div className="flex flex-wrap items-start justify-between gap-2">
                          <div className="text-xs text-slate-800">
                            <p className="font-semibold text-amber-900">
                              Verified by operator — ready for simulated dispatch
                            </p>
                            {nearestHospital && (
                              <p className="mt-1 inline-flex items-center gap-1.5 text-slate-700">
                                <HospitalIcon className="h-3.5 w-3.5 text-blue-700" aria-hidden="true" />
                                Nearest trauma center: <strong>{nearestHospital.name}</strong> (
                                {nearestHospital.traumaLevel})
                              </p>
                            )}
                          </div>
                        </div>
                        <div className="flex flex-wrap items-center gap-3">
                          <button
                            type="button"
                            disabled={busyAction !== null}
                            onClick={() =>
                              runAction('dispatch', () => onDispatch(selectedIncident.id))
                            }
                            className="inline-flex min-h-[40px] items-center gap-2 whitespace-nowrap shrink-0 rounded-md bg-blue-700 px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-blue-800 disabled:opacity-60"
                          >
                            <Ambulance className="h-4 w-4" aria-hidden="true" />
                            {busyAction === 'dispatch'
                              ? 'Notifying (Simulated)...'
                              : 'Dispatch Ambulance & Notify Hospital (Simulated)'}
                          </button>
                          <button
                            type="button"
                            disabled={busyAction !== null}
                            onClick={() =>
                              runAction('resolve', () =>
                                onResolve(selectedIncident.id, 'Closed after operator review without dispatch.')
                              )
                            }
                            className="inline-flex min-h-[40px] items-center gap-2 whitespace-nowrap shrink-0 rounded-md border border-slate-300 bg-white px-4 py-2 text-xs font-semibold text-slate-700 transition-colors hover:bg-slate-50 disabled:opacity-60"
                          >
                            Mark Resolved
                          </button>
                        </div>
                      </div>
                    )}

                    {(selectedIncident.status === 'Dispatched' ||
                      selectedIncident.status === 'Resolved') &&
                      selectedIncident.dispatch && (
                        <div className="space-y-3 rounded-md border border-blue-200 bg-blue-50/50 p-3.5 text-xs">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <p className="font-semibold text-blue-900">
                              Simulated dispatch record · {selectedIncident.dispatch.ambulanceUnitId}
                            </p>
                            <span className="font-mono text-blue-800 tabular-nums">
                              ETA {selectedIncident.dispatch.ambulanceEtaMinutes} min ·{' '}
                              {selectedIncident.dispatch.hospitalDistanceKm} km
                            </span>
                          </div>
                          <p className="text-slate-700">
                            Notified hospital: <strong>{selectedIncident.dispatch.hospitalName}</strong>{' '}
                            <span className="font-mono text-slate-500">
                              ({selectedIncident.dispatch.hospitalPhoneSim})
                            </span>
                          </p>
                          {selectedIncident.status === 'Dispatched' && (
                            <div className="flex flex-wrap items-center gap-3 pt-1">
                              <input
                                type="text"
                                value={operatorNote}
                                onChange={(e) => setOperatorNote(e.target.value)}
                                placeholder="Closing note (e.g., lane cleared, simulated handoff complete)..."
                                className="min-w-[200px] flex-1 rounded-md border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 focus:border-slate-500 focus:outline-none"
                              />
                              <button
                                type="button"
                                disabled={busyAction !== null}
                                onClick={() =>
                                  runAction('resolve', () =>
                                    onResolve(selectedIncident.id, operatorNote)
                                  )
                                }
                                className="inline-flex min-h-[38px] items-center gap-1.5 whitespace-nowrap shrink-0 rounded-md bg-emerald-700 px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-emerald-800 disabled:opacity-60"
                              >
                                <CheckCheck className="h-4 w-4" aria-hidden="true" />
                                {busyAction === 'resolve' ? 'Closing...' : 'Mark Resolved'}
                              </button>
                            </div>
                          )}
                        </div>
                      )}

                    {selectedIncident.status === 'False Alarm' && (
                      <div className="rounded-md border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-xs text-slate-600">
                        <strong>Rejected as False Alarm.</strong> No ambulance or hospital was notified.{' '}
                        {selectedIncident.operatorNote && <span>Note: {selectedIncident.operatorNote}</span>}
                      </div>
                    )}
                  </div>

                  {/* Audit Timeline */}
                  <div className="border-t border-slate-100 pt-3">
                    <p className="text-xs font-semibold text-slate-700">Incident timeline</p>
                    <ol className="mt-2 space-y-2 text-xs">
                      {selectedIncident.auditLog.map((entry) => (
                        <li
                          key={entry.id}
                          className="flex flex-col gap-0.5 sm:flex-row sm:items-baseline sm:gap-3"
                        >
                          <span className="shrink-0 font-mono text-[11px] text-slate-400 tabular-nums">
                            {formatTime(entry.timestamp)}
                          </span>
                          <div className="text-slate-700">
                            <span className="font-semibold text-slate-900">{entry.action}</span>
                            <span className="text-slate-500"> · {entry.actor} — </span>
                            <span>{entry.note}</span>
                          </div>
                        </li>
                      ))}
                    </ol>
                  </div>
                </div>
              </div>

              {/* Embedded Interactive Incident Location Map */}
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <h3 className="text-sm font-semibold text-slate-900">
                    Registered Camera Location & Nearest Hospital
                  </h3>
                  <span className="font-mono text-xs text-slate-500 tabular-nums">
                    {selectedIncident.cameraId} · {selectedIncident.lat.toFixed(4)},{' '}
                    {selectedIncident.lng.toFixed(4)}
                  </span>
                </div>
                <IncidentMap
                  cameras={cameras}
                  hospitals={hospitals}
                  incidents={incidents}
                  selectedIncident={selectedIncident}
                  onSelectIncident={onSelectIncident}
                  heightClass="h-72"
                />
              </div>
            </>
          ) : (
            <div className="rounded-lg border border-slate-200 bg-white p-10 text-center">
              <p className="text-sm font-semibold text-slate-800">No incident selected</p>
              <p className="mt-1 text-xs text-slate-500">
                Select an alert from the queue or run the Video Analyzer to generate one.
              </p>
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
