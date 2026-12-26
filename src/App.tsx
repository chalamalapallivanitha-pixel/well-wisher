/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { useEffect, useRef, useState } from 'react';
import { io, type Socket } from 'socket.io-client';
import {
  Activity,
  Video,
  Map as MapIcon,
  BarChart3,
  Menu,
  X,
  RotateCcw,
  ShieldAlert,
  Volume2,
  VolumeX,
} from 'lucide-react';
import type {
  Hospital,
  IncidentAlert,
  InitialStatePayload,
  RoadsideCamera,
  SystemMetrics,
} from './types';
import { CommandDashboard } from './components/CommandDashboard';
import { VideoAnalyzer } from './components/VideoAnalyzer';
import { CameraRegistry } from './components/CameraRegistry';
import { MetricsAndHistory } from './components/MetricsAndHistory';
import {
  playAlarmPulse,
  startAlarmSound,
  stopAlarmSound,
  unlockAlarmAudio,
} from './utils/alarmAudio';

type ViewId = 'dashboard' | 'analyzer' | 'cameras' | 'metrics';

const NAV_ITEMS: Array<{ id: ViewId; label: string; icon: typeof Activity }> = [
  { id: 'dashboard', label: 'Command Dashboard', icon: Activity },
  { id: 'analyzer', label: 'Video Analyzer', icon: Video },
  { id: 'cameras', label: 'Cameras & Map', icon: MapIcon },
  { id: 'metrics', label: 'Metrics & History', icon: BarChart3 },
];

const EMPTY_METRICS: SystemMetrics = {
  truePositives: 0,
  falsePositives: 0,
  falseNegatives: 0,
  pendingReview: 0,
  deduplicatedCount: 0,
  totalAlerts: 0,
  precision: null,
  recall: null,
  f1Score: null,
  falseAlarmRate: null,
  avgAlertDelaySeconds: 0,
  avgVerifyToDispatchSeconds: null,
};

export default function App() {
  const [view, setView] = useState<ViewId>('dashboard');
  const [mobileNavOpen, setMobileNavOpen] = useState(false);

  const [cameras, setCameras] = useState<RoadsideCamera[]>([]);
  const [hospitals, setHospitals] = useState<Hospital[]>([]);
  const [incidents, setIncidents] = useState<IncidentAlert[]>([]);
  const [cooldownSeconds, setCooldownSeconds] = useState(90);
  const [metrics, setMetrics] = useState<SystemMetrics>(EMPTY_METRICS);
  const [selectedIncidentId, setSelectedIncidentId] = useState<string | null>(null);

  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [socketConnected, setSocketConnected] = useState(false);
  const [liveToast, setLiveToast] = useState<{ text: string; tone: 'alert' | 'info' } | null>(null);
  const [alarmMuted, setAlarmMuted] = useState(false);
  const [alarmRinging, setAlarmRinging] = useState(false);

  const socketRef = useRef<Socket | null>(null);
  const toastTimerRef = useRef<number | null>(null);
  const alarmMutedRef = useRef(alarmMuted);

  useEffect(() => {
    alarmMutedRef.current = alarmMuted;
    if (alarmMuted) {
      stopAlarmSound();
      setAlarmRinging(false);
    }
  }, [alarmMuted]);

  function silenceAlarm() {
    stopAlarmSound();
    setAlarmRinging(false);
  }

  function handleToggleAlarmMute() {
    unlockAlarmAudio();
    if (alarmRinging) {
      silenceAlarm();
      showToast('Active alarm silenced. Future alerts remain audible.', 'info');
      return;
    }
    if (alarmMuted) {
      setAlarmMuted(false);
      playAlarmPulse();
      showToast('Alarm sound enabled.', 'info');
    } else {
      setAlarmMuted(true);
      silenceAlarm();
      showToast('Alarm sound muted.', 'info');
    }
  }

  function showToast(text: string, tone: 'alert' | 'info' = 'info') {
    setLiveToast({ text, tone });
    if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
    toastTimerRef.current = window.setTimeout(() => setLiveToast(null), 5000);
  }

  function applyStatePayload(payload: InitialStatePayload) {
    setCameras(payload.cameras);
    setHospitals(payload.hospitals);
    setIncidents(payload.incidents);
    setCooldownSeconds(payload.cooldownSeconds);
    setMetrics(payload.metrics);
    setSelectedIncidentId((prev) => prev || payload.incidents[0]?.id || null);
    setLoading(false);
    setLoadError(null);
  }

  useEffect(() => {
    let active = true;

    fetch('/api/state')
      .then(async (res) => {
        if (!res.ok) throw new Error('Failed to load RoadGuard state.');
        return res.json() as Promise<InitialStatePayload>;
      })
      .then((data) => {
        if (active) applyStatePayload(data);
      })
      .catch((err) => {
        if (active) {
          setLoadError(err instanceof Error ? err.message : 'Unable to reach server.');
          setLoading(false);
        }
      });

    const socket = io({ transports: ['websocket', 'polling'], reconnection: true });
    socketRef.current = socket;

    socket.on('connect', () => setSocketConnected(true));
    socket.on('disconnect', () => setSocketConnected(false));

    socket.on('state:sync', (payload: InitialStatePayload) => {
      applyStatePayload(payload);
    });

    socket.on('alert:created', (incident: IncidentAlert) => {
      setIncidents((prev) => {
        if (prev.some((i) => i.id === incident.id)) return prev;
        return [incident, ...prev];
      });
      setSelectedIncidentId(incident.id);
      if (!alarmMutedRef.current) {
        setAlarmRinging(true);
        startAlarmSound(6, () => setAlarmRinging(false));
      }
      showToast(
        `New alert ${incident.id} · ${incident.incidentType} on ${incident.cameraId}`,
        'alert'
      );
    });

    socket.on('alert:updated', (updated: IncidentAlert) => {
      setIncidents((prev) => prev.map((i) => (i.id === updated.id ? updated : i)));
    });

    socket.on('alert:deduped', (info: { cameraId: string; existingIncidentId: string }) => {
      showToast(
        `Duplicate alert suppressed on ${info.cameraId} (active: ${info.existingIncidentId})`,
        'info'
      );
    });

    socket.on('camera:created', (cam: RoadsideCamera) => {
      setCameras((prev) => (prev.some((c) => c.id === cam.id) ? prev : [...prev, cam]));
    });

    socket.on('metrics:updated', (nextMetrics: SystemMetrics) => {
      setMetrics(nextMetrics);
    });

    return () => {
      active = false;
      socket.disconnect();
      stopAlarmSound();
      if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
    };
  }, []);

  async function handleVerify(id: string, decision: 'Verified' | 'False Alarm', note: string) {
    silenceAlarm();
    const res = await fetch(`/api/alerts/${encodeURIComponent(id)}/verify`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ decision, note }),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'Verification failed.');
    setIncidents((prev) => prev.map((i) => (i.id === id ? data : i)));
    showToast(
      decision === 'Verified'
        ? `${id} verified — simulated dispatch unlocked.`
        : `${id} rejected as False Alarm.`,
      'info'
    );
  }

  async function handleDispatch(id: string) {
    const res = await fetch(`/api/alerts/${encodeURIComponent(id)}/dispatch`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'Simulated dispatch failed.');
    setIncidents((prev) => prev.map((i) => (i.id === id ? data : i)));
    showToast(`Simulated ambulance dispatch sent for ${id}.`, 'info');
  }

  async function handleResolve(id: string, note: string) {
    const res = await fetch(`/api/alerts/${encodeURIComponent(id)}/resolve`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ note }),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'Failed to resolve incident.');
    setIncidents((prev) => prev.map((i) => (i.id === id ? data : i)));
    showToast(`${id} marked Resolved.`, 'info');
  }

  async function handleAddCamera(camera: {
    id: string;
    name: string;
    roadSegment: string;
    lat: number;
    lng: number;
    speedLimitKmh: number;
    direction: string;
    conditionsNote: string;
  }) {
    const res = await fetch('/api/cameras', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(camera),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'Failed to add camera.');
    setCameras((prev) => (prev.some((c) => c.id === data.id) ? prev : [...prev, data]));
    showToast(`Registered roadside camera ${data.id}.`, 'info');
  }

  async function handleUpdateCooldown(seconds: number) {
    const res = await fetch('/api/settings', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ cooldownSeconds: seconds }),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'Could not update cooldown.');
    setCooldownSeconds(data.cooldownSeconds);
    setMetrics(data.metrics);
    showToast(`Duplicate cooldown saved (${data.cooldownSeconds}s).`, 'info');
  }

  async function handleUpdateFalseNegatives(fn: number) {
    const res = await fetch('/api/settings', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ falseNegatives: fn }),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'Could not update false negatives.');
    setMetrics(data.metrics);
    showToast(`Recall updated with ${fn} missed test accident(s).`, 'info');
  }

  async function handleResetDemo() {
    const res = await fetch('/api/reset', { method: 'POST' });
    const data = (await res.json()) as InitialStatePayload;
    applyStatePayload(data);
    setSelectedIncidentId(data.incidents[0]?.id || null);
    showToast('Demo incidents and camera registry reset.', 'info');
  }

  function handleJumpToIncident(id: string) {
    setSelectedIncidentId(id);
    setView('dashboard');
    setMobileNavOpen(false);
  }

  const activeNav = NAV_ITEMS.find((n) => n.id === view) || NAV_ITEMS[0];

  return (
    <div className="flex min-h-screen bg-slate-50 text-slate-900">
      {/* Desktop Sidebar */}
      <aside className="hidden w-60 shrink-0 flex-col border-r border-slate-200 bg-white lg:flex">
        <div className="flex h-16 items-center border-b border-slate-200 px-5">
          <span className="font-display text-lg font-bold tracking-tight text-slate-900 whitespace-nowrap">
            RoadGuard
          </span>
        </div>

        <nav className="flex-1 space-y-1 p-3" aria-label="Primary navigation">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const active = view === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setView(item.id)}
                className={`flex w-full items-center gap-3 rounded-md px-3 py-2.5 text-left text-sm font-medium transition-colors whitespace-nowrap ${
                  active
                    ? 'bg-slate-900 text-white'
                    : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
                }`}
              >
                <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
                <span className="truncate">{item.label}</span>
                {item.id === 'dashboard' && metrics.pendingReview > 0 && (
                  <span
                    className={`ml-auto font-mono text-xs tabular-nums ${
                      active ? 'text-red-300' : 'text-red-700'
                    }`}
                  >
                    {metrics.pendingReview}
                  </span>
                )}
              </button>
            );
          })}
        </nav>

        <div className="space-y-3 border-t border-slate-200 p-4 text-xs">
          <p className="leading-relaxed text-slate-500">
            Student prototype. Emergency dispatch actions are simulated and never contact real services.
          </p>
          <button
            type="button"
            onClick={handleResetDemo}
            className="inline-flex w-full items-center justify-center gap-2 rounded-md border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50"
          >
            <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
            Reset Demo Data
          </button>
        </div>
      </aside>

      {/* Mobile Drawer */}
      {mobileNavOpen && (
        <div className="fixed inset-0 z-50 flex lg:hidden">
          <div
            className="fixed inset-0 bg-slate-900/40"
            onClick={() => setMobileNavOpen(false)}
            aria-hidden="true"
          />
          <aside className="relative flex w-64 flex-col bg-white shadow-xl">
            <div className="flex h-14 items-center justify-between border-b border-slate-200 px-4">
              <span className="font-display text-base font-bold text-slate-900">RoadGuard</span>
              <button
                type="button"
                onClick={() => setMobileNavOpen(false)}
                aria-label="Close menu"
                className="rounded-md p-1.5 text-slate-600 hover:bg-slate-100"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <nav className="flex-1 space-y-1 p-3">
              {NAV_ITEMS.map((item) => {
                const Icon = item.icon;
                const active = view === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => {
                      setView(item.id);
                      setMobileNavOpen(false);
                    }}
                    className={`flex w-full items-center gap-3 rounded-md px-3 py-2.5 text-left text-sm font-medium ${
                      active ? 'bg-slate-900 text-white' : 'text-slate-700 hover:bg-slate-100'
                    }`}
                  >
                    <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
                    <span>{item.label}</span>
                  </button>
                );
              })}
            </nav>
            <div className="border-t border-slate-200 p-4">
              <button
                type="button"
                onClick={handleResetDemo}
                className="inline-flex w-full items-center justify-center gap-2 rounded-md border border-slate-300 px-3 py-2 text-xs font-medium text-slate-700"
              >
                <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                Reset Demo Data
              </button>
            </div>
          </aside>
        </div>
      )}

      {/* Main Content Shell */}
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-30 flex h-16 items-center justify-between gap-4 border-b border-slate-200 bg-white px-4 lg:px-8">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileNavOpen(true)}
              aria-label="Open navigation menu"
              className="rounded-md p-2 text-slate-600 hover:bg-slate-100 lg:hidden"
            >
              <Menu className="h-5 w-5" />
            </button>
            <div className="flex items-center gap-2 text-sm min-w-0">
              <span className="hidden text-slate-400 sm:inline">Operations</span>
              <span className="hidden text-slate-300 sm:inline">/</span>
              <span className="font-semibold text-slate-900 truncate">{activeNav.label}</span>
            </div>
          </div>

          <div className="flex items-center gap-3 shrink-0">
            <div className="hidden items-center gap-1.5 text-xs text-slate-600 md:flex whitespace-nowrap">
              <span
                className={`inline-block h-2 w-2 rounded-full ${
                  socketConnected ? 'bg-emerald-600' : 'bg-slate-300'
                }`}
                aria-hidden="true"
              />
              <span>{socketConnected ? 'Live stream connected' : 'Connecting...'}</span>
            </div>
            <button
              type="button"
              onClick={handleToggleAlarmMute}
              title={alarmMuted ? 'Unmute emergency alarm sound' : 'Mute emergency alarm sound'}
              className={`inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 rounded-md border px-3 py-2 text-xs font-medium transition-colors ${
                alarmRinging
                  ? 'border-red-300 bg-red-50 text-red-700 hover:bg-red-100'
                  : alarmMuted
                  ? 'border-slate-300 bg-white text-slate-500 hover:bg-slate-50'
                  : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-50'
              }`}
            >
              {alarmMuted ? (
                <VolumeX className="h-4 w-4 shrink-0" aria-hidden="true" />
              ) : (
                <Volume2 className="h-4 w-4 shrink-0" aria-hidden="true" />
              )}
              <span className="hidden sm:inline">
                {alarmRinging ? 'Stop Alarm' : alarmMuted ? 'Alarm Muted' : 'Alarm On'}
              </span>
            </button>
            <button
              type="button"
              onClick={() => {
                unlockAlarmAudio();
                setView('analyzer');
              }}
              className="whitespace-nowrap shrink-0 rounded-md bg-slate-900 px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-slate-800"
            >
              Analyze Feed
            </button>
          </div>
        </header>

        {liveToast && (
          <div
            role="status"
            className={`flex items-center justify-between gap-3 border-b px-4 py-2.5 text-xs lg:px-8 ${
              liveToast.tone === 'alert'
                ? 'border-red-200 bg-red-50 text-red-900'
                : 'border-slate-200 bg-slate-100 text-slate-800'
            }`}
          >
            <span className="inline-flex items-center gap-2 font-medium">
              <ShieldAlert className="h-4 w-4 shrink-0" aria-hidden="true" />
              {liveToast.text}
            </span>
            <div className="flex items-center gap-3 shrink-0">
              {alarmRinging && (
                <button
                  type="button"
                  onClick={silenceAlarm}
                  className="font-semibold text-red-800 underline underline-offset-2"
                >
                  Silence Alarm
                </button>
              )}
              <button
                type="button"
                onClick={() => {
                  silenceAlarm();
                  setLiveToast(null);
                }}
                className="text-slate-600 underline underline-offset-2"
              >
                Dismiss
              </button>
            </div>
          </div>
        )}

        <main className="mx-auto w-full max-w-[1360px] flex-1 px-4 py-6 lg:px-8 lg:py-8">
          {loading ? (
            <div className="space-y-4">
              <div className="h-24 animate-pulse rounded-lg bg-slate-200/70" />
              <div className="grid grid-cols-1 gap-6 xl:grid-cols-12">
                <div className="h-96 animate-pulse rounded-lg bg-slate-200/70 xl:col-span-5" />
                <div className="h-96 animate-pulse rounded-lg bg-slate-200/70 xl:col-span-7" />
              </div>
            </div>
          ) : loadError ? (
            <div className="rounded-lg border border-red-200 bg-red-50 p-6 text-sm text-red-800">
              {loadError}
            </div>
          ) : view === 'dashboard' ? (
            <CommandDashboard
              incidents={incidents}
              cameras={cameras}
              hospitals={hospitals}
              metrics={metrics}
              selectedIncidentId={selectedIncidentId}
              onSelectIncident={setSelectedIncidentId}
              onVerify={handleVerify}
              onDispatch={handleDispatch}
              onResolve={handleResolve}
              onNavigateAnalyzer={() => setView('analyzer')}
            />
          ) : view === 'analyzer' ? (
            <VideoAnalyzer
              cameras={cameras}
              cooldownSeconds={cooldownSeconds}
              onUpdateCooldown={handleUpdateCooldown}
              onJumpToIncident={handleJumpToIncident}
            />
          ) : view === 'cameras' ? (
            <CameraRegistry
              cameras={cameras}
              hospitals={hospitals}
              incidents={incidents}
              onAddCamera={handleAddCamera}
            />
          ) : (
            <MetricsAndHistory
              incidents={incidents}
              metrics={metrics}
              onUpdateFalseNegatives={handleUpdateFalseNegatives}
              onJumpToIncident={handleJumpToIncident}
            />
          )}
        </main>
      </div>
    </div>
  );
}
