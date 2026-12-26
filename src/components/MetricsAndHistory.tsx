import { useMemo, useState } from 'react';
import { Download, Search } from 'lucide-react';
import type { IncidentAlert, SystemMetrics } from '../types';

interface MetricsAndHistoryProps {
  incidents: IncidentAlert[];
  metrics: SystemMetrics;
  onUpdateFalseNegatives: (fn: number) => Promise<void>;
  onJumpToIncident: (id: string) => void;
}

function pct(value: number | null): string {
  if (value === null) return '—';
  return `${(value * 100).toFixed(1)}%`;
}

export function MetricsAndHistory({
  incidents,
  metrics,
  onUpdateFalseNegatives,
  onJumpToIncident,
}: MetricsAndHistoryProps) {
  const [query, setQuery] = useState('');
  const [fnInput, setFnInput] = useState(metrics.falseNegatives);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return incidents;
    return incidents.filter(
      (i) =>
        i.id.toLowerCase().includes(q) ||
        i.cameraId.toLowerCase().includes(q) ||
        i.cameraName.toLowerCase().includes(q) ||
        i.incidentType.toLowerCase().includes(q) ||
        i.status.toLowerCase().includes(q)
    );
  }, [incidents, query]);

  function exportCsv() {
    const headers = [
      'ID',
      'Camera ID',
      'Camera Name',
      'Latitude',
      'Longitude',
      'Detected At',
      'Type',
      'Severity',
      'Confidence',
      'Status',
      'Alert Delay (s)',
      'Hospital Notified (Sim)',
      'Ambulance Unit (Sim)',
    ];
    const rows = incidents.map((i) => [
      i.id,
      i.cameraId,
      `"${i.cameraName.replaceAll('"', '""')}"`,
      i.lat,
      i.lng,
      i.detectedAt,
      `"${i.incidentType}"`,
      i.severity,
      i.confidence,
      i.status,
      i.alertDelaySeconds,
      `"${i.dispatch?.hospitalName || ''}"`,
      `"${i.dispatch?.ambulanceUnitId || ''}"`,
    ]);
    const csv = [headers.join(','), ...rows.map((r) => r.join(','))].join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `roadguard-incident-history-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h2 className="text-xl font-semibold text-slate-900">Evaluation Metrics & Incident History</h2>
          <p className="mt-1 text-sm text-slate-600">
            Track precision, recall, false alarm rate, and alert delay directly from operator-verified alerts.
          </p>
        </div>
        <button
          type="button"
          onClick={exportCsv}
          className="inline-flex min-h-[40px] items-center gap-2 whitespace-nowrap shrink-0 rounded-md border border-slate-300 bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
        >
          <Download className="h-4 w-4" aria-hidden="true" />
          Export CSV
        </button>
      </div>

      {/* Live Model Evaluation Cards */}
      <section className="grid grid-cols-1 divide-y divide-slate-200 rounded-lg border border-slate-200 bg-white sm:grid-cols-2 lg:grid-cols-4 lg:divide-x lg:divide-y-0">
        <div className="p-5">
          <p className="text-xs font-medium text-slate-500">Precision</p>
          <p className="mt-1 font-mono text-2xl font-semibold text-slate-900 tabular-nums">
            {pct(metrics.precision)}
          </p>
          <p className="mt-1 font-mono text-[11px] text-slate-500">TP / (TP + FP)</p>
          <p className="mt-1 text-xs text-slate-600">
            Share of flagged alerts that were real accidents.
          </p>
        </div>
        <div className="p-5">
          <p className="text-xs font-medium text-slate-500">Recall (Sensitivity)</p>
          <p className="mt-1 font-mono text-2xl font-semibold text-slate-900 tabular-nums">
            {pct(metrics.recall)}
          </p>
          <p className="mt-1 font-mono text-[11px] text-slate-500">TP / (TP + FN)</p>
          <p className="mt-1 text-xs text-slate-600">
            Share of actual test-set accidents caught by the system.
          </p>
        </div>
        <div className="p-5">
          <p className="text-xs font-medium text-slate-500">False Alarm Rate</p>
          <p className="mt-1 font-mono text-2xl font-semibold text-slate-900 tabular-nums">
            {pct(metrics.falseAlarmRate)}
          </p>
          <p className="mt-1 font-mono text-[11px] text-slate-500">FP / (TP + FP)</p>
          <p className="mt-1 text-xs text-slate-600">
            How often operators reject routine stops as false alerts.
          </p>
        </div>
        <div className="p-5">
          <p className="text-xs font-medium text-slate-500">Average Alert Delay</p>
          <p className="mt-1 font-mono text-2xl font-semibold text-slate-900 tabular-nums">
            {metrics.avgAlertDelaySeconds.toFixed(2)}s
          </p>
          <p className="mt-1 font-mono text-[11px] text-slate-500">
            F1 Score: {pct(metrics.f1Score)}
          </p>
          <p className="mt-1 text-xs text-slate-600">
            Average time from event detection to dashboard display.
          </p>
        </div>
      </section>

      {/* Confusion Matrix Inputs for Student Testing */}
      <section className="flex flex-wrap items-center justify-between gap-4 rounded-lg border border-slate-200 bg-white px-5 py-4 text-xs">
        <div className="flex flex-wrap items-center gap-6 tabular-nums">
          <div>
            <span className="text-slate-500">True Positives (TP):</span>{' '}
            <strong className="font-mono text-slate-900">{metrics.truePositives}</strong>
          </div>
          <div>
            <span className="text-slate-500">False Positives (FP):</span>{' '}
            <strong className="font-mono text-slate-900">{metrics.falsePositives}</strong>
          </div>
          <div>
            <span className="text-slate-500">Duplicates Blocked:</span>{' '}
            <strong className="font-mono text-slate-900">{metrics.deduplicatedCount}</strong>
          </div>
          {metrics.avgVerifyToDispatchSeconds !== null && (
            <div>
              <span className="text-slate-500">Avg. Verify → Dispatch:</span>{' '}
              <strong className="font-mono text-slate-900">
                {metrics.avgVerifyToDispatchSeconds}s
              </strong>
            </div>
          )}
        </div>

        <div className="flex items-center gap-2">
          <label htmlFor="fn-input" className="text-slate-600">
            Missed test accidents (FN):
          </label>
          <input
            id="fn-input"
            type="number"
            min={0}
            max={1000}
            value={fnInput}
            onChange={(e) => setFnInput(Number(e.target.value))}
            className="w-20 rounded-md border border-slate-300 px-2.5 py-1.5 font-mono text-xs text-slate-900 tabular-nums focus:border-slate-500 focus:outline-none"
          />
          <button
            type="button"
            onClick={() => onUpdateFalseNegatives(fnInput)}
            className="rounded-md bg-slate-900 px-3 py-1.5 text-xs font-medium text-white hover:bg-slate-800"
          >
            Update Recall
          </button>
        </div>
      </section>

      {/* Searchable History Table */}
      <section className="overflow-hidden rounded-lg border border-slate-200 bg-white">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 px-5 py-3.5">
          <h3 className="text-sm font-semibold text-slate-900">Incident History ({filtered.length})</h3>
          <div className="relative w-full sm:w-64">
            <Search
              className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400"
              aria-hidden="true"
            />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search ID, camera, type, status..."
              className="w-full rounded-md border border-slate-300 py-1.5 pl-8 pr-3 text-xs text-slate-900 placeholder:text-slate-400 focus:border-slate-500 focus:outline-none"
            />
          </div>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-slate-200 bg-slate-50 text-slate-600">
              <tr>
                <th className="px-4 py-2.5 font-semibold">Incident ID</th>
                <th className="px-4 py-2.5 font-semibold">Time</th>
                <th className="px-4 py-2.5 font-semibold">Camera</th>
                <th className="px-4 py-2.5 font-semibold">Type</th>
                <th className="px-4 py-2.5 font-semibold text-right">Confidence</th>
                <th className="px-4 py-2.5 font-semibold text-right">Delay</th>
                <th className="px-4 py-2.5 font-semibold">Status</th>
                <th className="px-4 py-2.5 font-semibold">Simulated Dispatch</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {filtered.map((inc) => (
                <tr
                  key={inc.id}
                  onClick={() => onJumpToIncident(inc.id)}
                  className="cursor-pointer transition-colors hover:bg-slate-50"
                >
                  <td className="px-4 py-3 font-mono font-semibold text-slate-900 whitespace-nowrap">
                    {inc.id}
                  </td>
                  <td className="px-4 py-3 font-mono text-[11px] text-slate-500 whitespace-nowrap tabular-nums">
                    {new Date(inc.detectedAt).toLocaleString([], {
                      month: 'short',
                      day: 'numeric',
                      hour: '2-digit',
                      minute: '2-digit',
                    })}
                  </td>
                  <td className="px-4 py-3">
                    <span className="font-mono text-slate-900">{inc.cameraId}</span>{' '}
                    <span className="text-slate-500">{inc.cameraName}</span>
                  </td>
                  <td className="px-4 py-3 text-slate-800 whitespace-nowrap">{inc.incidentType}</td>
                  <td className="px-4 py-3 text-right font-mono text-slate-900 tabular-nums">
                    {Math.round(inc.confidence * 100)}%
                  </td>
                  <td className="px-4 py-3 text-right font-mono text-slate-600 tabular-nums">
                    {inc.alertDelaySeconds}s
                  </td>
                  <td className="px-4 py-3 whitespace-nowrap font-medium text-slate-800">
                    {inc.status}
                  </td>
                  <td className="px-4 py-3 text-slate-600">
                    {inc.dispatch ? `${inc.dispatch.ambulanceUnitId} → ${inc.dispatch.hospitalName}` : '—'}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
