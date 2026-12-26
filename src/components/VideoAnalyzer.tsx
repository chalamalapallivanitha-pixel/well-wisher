import { useEffect, useRef, useState } from 'react';
import {
  Upload,
  Camera,
  CameraOff,
  ScanSearch,
  AlertTriangle,
  CheckCircle2,
  ShieldAlert,
  Play,
  Square,
  Send,
} from 'lucide-react';
import type { FrameAnalysisResult, IncidentAlert, RoadsideCamera } from '../types';
import { AnnotatedSnapshot } from './AnnotatedSnapshot';

interface VideoAnalyzerProps {
  cameras: RoadsideCamera[];
  cooldownSeconds: number;
  onUpdateCooldown: (seconds: number) => Promise<void>;
  onJumpToIncident: (id: string) => void;
}

const TEST_PRESETS = [
  {
    id: 'night-collision',
    title: 'Night Rain Collision',
    subtitle: 'Two sedans stopped in merge lane under glare',
    cameraId: 'CAM-HWY-01',
    url: '/src/assets/images/cctv_car_collision_night_1798254446591.jpg',
  },
  {
    id: 'normal-rain',
    title: 'Rainy Highway (Clear Control)',
    subtitle: 'Normal moving cars and commuter bike',
    cameraId: 'CAM-HWY-02',
    url: '/src/assets/images/cctv_rain_traffic_normal_1798254448264.jpg',
  },
  {
    id: 'crowded-junction',
    title: 'Crowded Junction (Occlusion Test)',
    subtitle: 'Dense buses & scooters stopped at signal',
    cameraId: 'CAM-JCT-03',
    url: '/src/assets/images/cctv_crowded_junction_1798254449239.jpg',
  },
];

type InputMode = 'preset' | 'image' | 'video' | 'webcam';

async function imageUrlToDataUrl(url: string): Promise<string> {
  const res = await fetch(url);
  if (!res.ok) throw new Error('Could not load preset camera frame.');
  const blob = await res.blob();
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onloadend = () => resolve(String(reader.result));
    reader.onerror = () => reject(new Error('Failed to encode image frame.'));
    reader.readAsDataURL(blob);
  });
}

export function VideoAnalyzer({
  cameras,
  cooldownSeconds,
  onUpdateCooldown,
  onJumpToIncident,
}: VideoAnalyzerProps) {
  const [inputMode, setInputMode] = useState<InputMode>('preset');
  const [selectedPresetId, setSelectedPresetId] = useState(TEST_PRESETS[0].id);
  const [selectedCameraId, setSelectedCameraId] = useState(cameras[0]?.id || 'CAM-HWY-01');
  const [threshold, setThreshold] = useState(0.65);
  const [autoCreateAlert, setAutoCreateAlert] = useState(true);
  const [localCooldown, setLocalCooldown] = useState(cooldownSeconds);

  const [uploadedImageDataUrl, setUploadedImageDataUrl] = useState<string | null>(null);
  const [videoObjectUrl, setVideoObjectUrl] = useState<string | null>(null);
  const [webcamActive, setWebcamActive] = useState(false);
  const [autoScanning, setAutoScanning] = useState(false);

  const [analyzing, setAnalyzing] = useState(false);
  const [capturedPreviewUrl, setCapturedPreviewUrl] = useState<string>(TEST_PRESETS[0].url);
  const [analysis, setAnalysis] = useState<FrameAnalysisResult | null>(null);
  const [alertFeedback, setAlertFeedback] = useState<{
    kind: 'created' | 'deduped' | 'clear' | 'error';
    message: string;
    incidentId?: string;
  } | null>(null);

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const webcamStreamRef = useRef<MediaStream | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const autoScanTimerRef = useRef<number | null>(null);

  useEffect(() => {
    setLocalCooldown(cooldownSeconds);
  }, [cooldownSeconds]);

  useEffect(() => {
    return () => {
      if (webcamStreamRef.current) {
        webcamStreamRef.current.getTracks().forEach((t) => t.stop());
      }
      if (autoScanTimerRef.current) {
        window.clearInterval(autoScanTimerRef.current);
      }
      if (videoObjectUrl) {
        URL.revokeObjectURL(videoObjectUrl);
      }
    };
  }, [videoObjectUrl]);

  function stopWebcam() {
    if (webcamStreamRef.current) {
      webcamStreamRef.current.getTracks().forEach((t) => t.stop());
      webcamStreamRef.current = null;
    }
    setWebcamActive(false);
    setAutoScanning(false);
  }

  async function startWebcam() {
    setAlertFeedback(null);
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: 'environment', width: { ideal: 1280 }, height: { ideal: 720 } },
        audio: false,
      });
      webcamStreamRef.current = stream;
      setWebcamActive(true);
      setInputMode('webcam');
      requestAnimationFrame(() => {
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          videoRef.current.play().catch(() => {});
        }
      });
    } catch (err) {
      setAlertFeedback({
        kind: 'error',
        message:
          err instanceof Error
            ? `Webcam unavailable: ${err.message}. You can upload a video/image or use the CCTV presets.`
            : 'Webcam permission denied.',
      });
    }
  }

  function handleSelectMode(mode: InputMode) {
    if (mode !== 'webcam' && webcamActive) {
      stopWebcam();
    }
    setAutoScanning(false);
    setInputMode(mode);
    setAnalysis(null);
    setAlertFeedback(null);
    if (mode === 'preset') {
      const preset = TEST_PRESETS.find((p) => p.id === selectedPresetId) || TEST_PRESETS[0];
      setCapturedPreviewUrl(preset.url);
      setSelectedCameraId(preset.cameraId);
    }
  }

  function handleImageUpload(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const dataUrl = String(reader.result);
      setUploadedImageDataUrl(dataUrl);
      setCapturedPreviewUrl(dataUrl);
      setAnalysis(null);
      setAlertFeedback(null);
    };
    reader.readAsDataURL(file);
  }

  function handleVideoUpload(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    if (videoObjectUrl) URL.revokeObjectURL(videoObjectUrl);
    const url = URL.createObjectURL(file);
    setVideoObjectUrl(url);
    setAnalysis(null);
    setAlertFeedback(null);
  }

  function captureVideoElementFrame(): string | null {
    const video = videoRef.current;
    const canvas = canvasRef.current;
    if (!video || !canvas || video.readyState < 2) return null;
    const targetWidth = Math.min(960, video.videoWidth || 640);
    const scale = targetWidth / (video.videoWidth || 640);
    canvas.width = targetWidth;
    canvas.height = Math.round((video.videoHeight || 360) * scale);
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;
    ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
    return canvas.toDataURL('image/jpeg', 0.85);
  }

  async function scanCurrentFrame(bypassCooldown = false) {
    if (analyzing) return;
    setAnalyzing(true);
    setAlertFeedback(null);

    try {
      let frameDataUrl: string | null = null;
      if (inputMode === 'preset') {
        const preset = TEST_PRESETS.find((p) => p.id === selectedPresetId) || TEST_PRESETS[0];
        frameDataUrl = await imageUrlToDataUrl(preset.url);
        setCapturedPreviewUrl(preset.url);
      } else if (inputMode === 'image') {
        if (!uploadedImageDataUrl) {
          throw new Error('Upload a roadside photo first.');
        }
        frameDataUrl = uploadedImageDataUrl;
        setCapturedPreviewUrl(uploadedImageDataUrl);
      } else if (inputMode === 'video' || inputMode === 'webcam') {
        frameDataUrl = captureVideoElementFrame();
        if (!frameDataUrl) {
          throw new Error(
            inputMode === 'webcam'
              ? 'Webcam stream is still initializing. Wait a moment and try again.'
              : 'Upload and load a video file before scanning a frame.'
          );
        }
        setCapturedPreviewUrl(frameDataUrl);
      }

      if (!frameDataUrl) throw new Error('No frame available to scan.');
      const mimeMatch = frameDataUrl.match(/^data:([^;]+);base64,/);
      const mimeType = mimeMatch ? mimeMatch[1] : 'image/jpeg';

      const response = await fetch('/api/analyze-frame', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          imageBase64: frameDataUrl,
          mimeType,
          cameraId: selectedCameraId,
          confidenceThreshold: threshold,
          autoCreateAlert,
          bypassCooldown,
        }),
      });

      const data = await response.json();
      if (!response.ok) {
        throw new Error(data.error || 'AI frame analysis failed.');
      }

      const result = data.analysis as FrameAnalysisResult;
      setAnalysis(result);

      if (data.alertOutcome?.created && data.alertOutcome.incident) {
        const inc = data.alertOutcome.incident as IncidentAlert;
        setAlertFeedback({
          kind: 'created',
          message: `Live alert ${inc.id} sent to dashboard for ${inc.cameraId} (${Math.round(inc.confidence * 100)}% confidence).`,
          incidentId: inc.id,
        });
      } else if (data.alertOutcome?.reason) {
        setAlertFeedback({
          kind: 'deduped',
          message: data.alertOutcome.reason,
          incidentId: data.alertOutcome.incident?.id,
        });
      } else if (result.accidentDetected && result.confidence < threshold) {
        setAlertFeedback({
          kind: 'clear',
          message: `Possible incident detected at ${Math.round(result.confidence * 100)}%, below your ${Math.round(threshold * 100)}% alert threshold.`,
        });
      } else if (result.accidentDetected && !autoCreateAlert) {
        setAlertFeedback({
          kind: 'clear',
          message: 'Accident detected (auto-alert is switched off). Enable auto-alert to send to the dashboard.',
        });
      } else {
        setAlertFeedback({
          kind: 'clear',
          message: 'No accident detected above threshold — traffic looks clear or routine.',
        });
      }
    } catch (err) {
      setAlertFeedback({
        kind: 'error',
        message: err instanceof Error ? err.message : 'Frame scan failed.',
      });
    } finally {
      setAnalyzing(false);
    }
  }

  // Optional auto-scan loop for video or webcam feeds
  useEffect(() => {
    if (!autoScanning) {
      if (autoScanTimerRef.current) {
        window.clearInterval(autoScanTimerRef.current);
        autoScanTimerRef.current = null;
      }
      return;
    }

    autoScanTimerRef.current = window.setInterval(() => {
      scanCurrentFrame(false);
    }, 6000);

    return () => {
      if (autoScanTimerRef.current) {
        window.clearInterval(autoScanTimerRef.current);
        autoScanTimerRef.current = null;
      }
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [autoScanning, inputMode, selectedCameraId, threshold, autoCreateAlert]);

  async function triggerSimulatedYoloWebhook(bypassCooldown = false) {
    setAlertFeedback(null);
    const cam = cameras.find((c) => c.id === selectedCameraId) || cameras[0];
    try {
      const res = await fetch('/api/alerts', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          cameraId: cam.id,
          incidentType: 'Fallen Motorcycle',
          severity: 'Critical',
          confidence: 0.89,
          weatherCondition: 'Simulated YOLO rule trigger',
          summary: `Simulated Python/YOLO webhook event at ${cam.name}: motorcycle aspect ratio flipped horizontally and rider remained stationary for 5.2s.`,
          ruleTriggers: [
            'Motorcycle bounding-box aspect ratio > 1.65',
            'Person stationary near lane shoulder for 5.2s',
            'Zero velocity spike detected by ByteTrack',
          ],
          snapshotUrl: cam.previewImageUrl || TEST_PRESETS[0].url,
          detections: [
            { id: 'sim-1', label: 'bike (fallen)', category: 'bike', confidence: 0.89, box: [515, 295, 675, 485] },
            { id: 'sim-2', label: 'person (down)', category: 'person', confidence: 0.84, box: [545, 475, 650, 610] },
          ],
          source: 'Python YOLO Webhook',
          alertDelaySeconds: 1.9,
          bypassCooldown,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Webhook failed.');
      if (data.created) {
        setAlertFeedback({
          kind: 'created',
          message: `Simulated YOLO alert ${data.incident.id} pushed live over Socket.IO.`,
          incidentId: data.incident.id,
        });
      } else {
        setAlertFeedback({
          kind: 'deduped',
          message: data.reason || 'Duplicate alert suppressed.',
          incidentId: data.incident?.id,
        });
      }
    } catch (err) {
      setAlertFeedback({
        kind: 'error',
        message: err instanceof Error ? err.message : 'Failed to send test alert.',
      });
    }
  }

  return (
    <div className="space-y-6">
      {/* Hidden capture canvas */}
      <canvas ref={canvasRef} className="hidden" />

      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h2 className="text-xl font-semibold text-slate-900">Video & Frame Detection Lab</h2>
          <p className="mt-1 text-sm text-slate-600">
            Test accident detection on a roadside CCTV preset, uploaded highway video/image, or your live webcam.
          </p>
        </div>

        {/* Source mode segmented control */}
        <div className="flex items-center gap-1 rounded-lg border border-slate-200 bg-slate-100 p-1">
          {([
            ['preset', 'CCTV Presets'],
            ['video', 'Video File'],
            ['image', 'Road Photo'],
            ['webcam', 'Webcam'],
          ] as Array<[InputMode, string]>).map(([mode, label]) => (
            <button
              key={mode}
              type="button"
              onClick={() => handleSelectMode(mode)}
              className={`whitespace-nowrap shrink-0 rounded-md px-3 py-1.5 text-xs font-medium transition-colors ${
                inputMode === mode
                  ? 'bg-white text-slate-900 shadow-sm'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      <div className="grid grid-cols-1 gap-6 xl:grid-cols-12">
        {/* Left: Input Feed & Detection Controls */}
        <div className="space-y-5 xl:col-span-7">
          {inputMode === 'preset' && (
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              {TEST_PRESETS.map((preset) => {
                const active = selectedPresetId === preset.id;
                return (
                  <button
                    key={preset.id}
                    type="button"
                    onClick={() => {
                      setSelectedPresetId(preset.id);
                      setCapturedPreviewUrl(preset.url);
                      setSelectedCameraId(preset.cameraId);
                      setAnalysis(null);
                      setAlertFeedback(null);
                    }}
                    className={`overflow-hidden rounded-lg border text-left transition-colors ${
                      active
                        ? 'border-slate-900 bg-slate-50'
                        : 'border-slate-200 bg-white hover:border-slate-300'
                    }`}
                  >
                    <div className="aspect-video w-full overflow-hidden bg-slate-900">
                      <img
                        src={preset.url}
                        alt={preset.title}
                        referrerPolicy="no-referrer"
                        className="h-full w-full object-cover"
                      />
                    </div>
                    <div className="p-2.5">
                      <p className="text-xs font-semibold text-slate-900">{preset.title}</p>
                      <p className="mt-0.5 text-[11px] text-slate-500">{preset.subtitle}</p>
                    </div>
                  </button>
                );
              })}
            </div>
          )}

          {inputMode === 'image' && (
            <label className="flex cursor-pointer flex-col items-center justify-center rounded-lg border border-dashed border-slate-300 bg-white px-6 py-8 text-center transition-colors hover:border-slate-500 hover:bg-slate-50">
              <Upload className="h-6 w-6 text-slate-500" aria-hidden="true" />
              <span className="mt-2 text-sm font-medium text-slate-800">
                Upload a highway photo or CCTV frame
              </span>
              <span className="mt-1 text-xs text-slate-500">JPG, PNG, or WebP</span>
              <input type="file" accept="image/*" onChange={handleImageUpload} className="hidden" />
            </label>
          )}

          {inputMode === 'video' && (
            <div className="space-y-3 rounded-lg border border-slate-200 bg-white p-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <label className="inline-flex cursor-pointer items-center gap-2 rounded-md border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50">
                  <Upload className="h-4 w-4" aria-hidden="true" />
                  Choose Video File (.mp4 / .webm)
                  <input type="file" accept="video/*" onChange={handleVideoUpload} className="hidden" />
                </label>
                {videoObjectUrl && (
                  <button
                    type="button"
                    onClick={() => setAutoScanning((v) => !v)}
                    className={`inline-flex items-center gap-1.5 rounded-md px-3 py-2 text-xs font-semibold transition-colors ${
                      autoScanning
                        ? 'bg-red-600 text-white hover:bg-red-700'
                        : 'border border-slate-300 bg-white text-slate-700 hover:bg-slate-50'
                    }`}
                  >
                    {autoScanning ? <Square className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5" />}
                    {autoScanning ? 'Stop Auto-Scan (6s)' : 'Auto-Scan Every 6s'}
                  </button>
                )}
              </div>
              {videoObjectUrl ? (
                <video
                  ref={videoRef}
                  src={videoObjectUrl}
                  controls
                  playsInline
                  className="aspect-video w-full rounded-lg bg-slate-950 object-contain"
                />
              ) : (
                <p className="py-6 text-center text-xs text-slate-500">
                  Select a local road video to pause on any frame and run AI accident inspection.
                </p>
              )}
            </div>
          )}

          {inputMode === 'webcam' && (
            <div className="space-y-3 rounded-lg border border-slate-200 bg-white p-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                {webcamActive ? (
                  <button
                    type="button"
                    onClick={stopWebcam}
                    className="inline-flex items-center gap-2 rounded-md border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                  >
                    <CameraOff className="h-4 w-4" aria-hidden="true" />
                    Stop Webcam
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={startWebcam}
                    className="inline-flex items-center gap-2 rounded-md bg-slate-900 px-3.5 py-2 text-xs font-semibold text-white hover:bg-slate-800"
                  >
                    <Camera className="h-4 w-4" aria-hidden="true" />
                    Enable Webcam Feed
                  </button>
                )}
                {webcamActive && (
                  <button
                    type="button"
                    onClick={() => setAutoScanning((v) => !v)}
                    className={`inline-flex items-center gap-1.5 rounded-md px-3 py-2 text-xs font-semibold transition-colors ${
                      autoScanning
                        ? 'bg-red-600 text-white hover:bg-red-700'
                        : 'border border-slate-300 bg-white text-slate-700 hover:bg-slate-50'
                    }`}
                  >
                    {autoScanning ? <Square className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5" />}
                    {autoScanning ? 'Stop Auto-Scan (6s)' : 'Auto-Scan Every 6s'}
                  </button>
                )}
              </div>
              {webcamActive ? (
                <video
                  ref={videoRef}
                  autoPlay
                  playsInline
                  muted
                  className="aspect-video w-full rounded-lg bg-slate-950 object-cover"
                />
              ) : (
                <p className="py-8 text-center text-xs text-slate-500">
                  Webcam acts as a live roadside camera stand-in for student demonstrations.
                </p>
              )}
            </div>
          )}

          {/* Annotated Analysis Frame Output */}
          <div className="space-y-2">
            <div className="flex items-center justify-between text-xs text-slate-600">
              <span className="font-semibold text-slate-800">Detection preview</span>
              {analysis && (
                <span className="font-mono text-slate-500 tabular-nums">
                  {analysis.detections.length} objects · {analysis.processingTimeMs} ms
                </span>
              )}
            </div>
            <AnnotatedSnapshot
              src={capturedPreviewUrl}
              alt="Analyzed roadside camera frame"
              detections={analysis?.detections || []}
              showBoxes={Boolean(analysis && analysis.detections.length > 0)}
              cameraId={selectedCameraId}
            />
          </div>
        </div>

        {/* Right: Parameters, Scan Action & Results */}
        <div className="space-y-5 xl:col-span-5">
          <div className="space-y-4 rounded-lg border border-slate-200 bg-white p-5">
            <h3 className="text-sm font-semibold text-slate-900">Camera & Detection Settings</h3>

            <label className="block space-y-1">
              <span className="text-xs font-medium text-slate-700">Assigned Roadside Camera ID</span>
              <select
                value={selectedCameraId}
                onChange={(e) => setSelectedCameraId(e.target.value)}
                className="w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 focus:border-slate-500 focus:outline-none"
              >
                {cameras.map((cam) => (
                  <option key={cam.id} value={cam.id}>
                    {cam.id} — {cam.name} ({cam.lat.toFixed(4)}, {cam.lng.toFixed(4)})
                  </option>
                ))}
              </select>
            </label>

            <label className="block space-y-1">
              <div className="flex items-center justify-between text-xs">
                <span className="font-medium text-slate-700">Minimum alert confidence</span>
                <span className="font-mono font-semibold text-slate-900 tabular-nums">
                  {Math.round(threshold * 100)}%
                </span>
              </div>
              <input
                type="range"
                min={0.35}
                max={0.95}
                step={0.05}
                value={threshold}
                onChange={(e) => setThreshold(Number(e.target.value))}
                className="w-full accent-slate-900"
              />
            </label>

            <div className="flex items-end gap-3">
              <label className="flex-1 space-y-1">
                <span className="text-xs font-medium text-slate-700">
                  Duplicate cooldown per camera (seconds)
                </span>
                <input
                  type="number"
                  min={10}
                  max={600}
                  value={localCooldown}
                  onChange={(e) => setLocalCooldown(Number(e.target.value))}
                  className="w-full rounded-md border border-slate-300 px-3 py-1.5 font-mono text-xs text-slate-900 tabular-nums focus:border-slate-500 focus:outline-none"
                />
              </label>
              <button
                type="button"
                onClick={() => onUpdateCooldown(localCooldown)}
                className="whitespace-nowrap shrink-0 rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
              >
                Save Cooldown
              </button>
            </div>

            <label className="flex cursor-pointer items-center gap-2 text-xs text-slate-700">
              <input
                type="checkbox"
                checked={autoCreateAlert}
                onChange={(e) => setAutoCreateAlert(e.target.checked)}
                className="h-4 w-4 rounded border-slate-300 accent-slate-900"
              />
              Send real-time dashboard alert automatically when threshold is exceeded
            </label>

            <div className="space-y-2 border-t border-slate-100 pt-3">
              <button
                type="button"
                disabled={analyzing}
                onClick={() => scanCurrentFrame(false)}
                className="flex min-h-[42px] w-full items-center justify-center gap-2 rounded-md bg-slate-900 px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-slate-800 disabled:opacity-60"
              >
                <ScanSearch className="h-4 w-4" aria-hidden="true" />
                {analyzing ? 'Inspecting Frame with AI...' : 'Analyze Frame with AI'}
              </button>

              <button
                type="button"
                onClick={() => triggerSimulatedYoloWebhook(false)}
                className="flex min-h-[40px] w-full items-center justify-center gap-2 rounded-md border border-slate-300 bg-white px-4 py-2 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50"
              >
                <Send className="h-3.5 w-3.5" aria-hidden="true" />
                Send Test YOLO Webhook Alert
              </button>
              <p className="text-[11px] text-slate-500">
                Click twice on the same camera inside the cooldown window to test duplicate suppression.
              </p>
            </div>
          </div>

          {alertFeedback && (
            <div
              role="status"
              className={`space-y-2 rounded-lg border p-4 text-xs ${
                alertFeedback.kind === 'created'
                  ? 'border-red-200 bg-red-50 text-red-900'
                  : alertFeedback.kind === 'deduped'
                  ? 'border-amber-200 bg-amber-50 text-amber-900'
                  : alertFeedback.kind === 'error'
                  ? 'border-red-200 bg-red-50 text-red-800'
                  : 'border-emerald-200 bg-emerald-50 text-emerald-900'
              }`}
            >
              <div className="flex items-start gap-2">
                {alertFeedback.kind === 'created' ? (
                  <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-red-700" aria-hidden="true" />
                ) : alertFeedback.kind === 'clear' ? (
                  <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-700" aria-hidden="true" />
                ) : (
                  <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-700" aria-hidden="true" />
                )}
                <span>{alertFeedback.message}</span>
              </div>
              {alertFeedback.incidentId && (
                <button
                  type="button"
                  onClick={() => onJumpToIncident(alertFeedback.incidentId!)}
                  className="font-semibold underline underline-offset-2"
                >
                  Open {alertFeedback.incidentId} in Command Dashboard
                </button>
              )}
            </div>
          )}

          {analysis && (
            <div className="space-y-3 rounded-lg border border-slate-200 bg-white p-5">
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-sm font-semibold text-slate-900">AI Inspection Summary</h3>
                <span
                  className={`text-xs font-semibold ${
                    analysis.accidentDetected ? 'text-red-700' : 'text-emerald-700'
                  }`}
                >
                  {analysis.accidentDetected ? `Flagged · ${analysis.incidentType}` : 'Normal Traffic'}
                </span>
              </div>

              <div className="grid grid-cols-2 gap-3 border-y border-slate-100 py-3 text-xs">
                <div>
                  <p className="text-slate-500">Confidence</p>
                  <p className="font-mono text-sm font-semibold text-slate-900 tabular-nums">
                    {Math.round(analysis.confidence * 100)}%
                  </p>
                </div>
                <div>
                  <p className="text-slate-500">Severity</p>
                  <p className="text-sm font-semibold text-slate-900">{analysis.severity}</p>
                </div>
                <div className="col-span-2">
                  <p className="text-slate-500">Conditions</p>
                  <p className="text-slate-800">{analysis.weatherCondition}</p>
                </div>
              </div>

              <p className="text-xs leading-relaxed text-slate-700">{analysis.summary}</p>

              {analysis.visibilityWarning && (
                <p className="rounded-md bg-amber-50 px-3 py-2 text-xs text-amber-900">
                  <strong>Visibility note:</strong> {analysis.visibilityWarning}
                </p>
              )}

              {analysis.ruleTriggers.length > 0 && (
                <div>
                  <p className="text-xs font-semibold text-slate-700">Observed triggers</p>
                  <ul className="mt-1 space-y-1 text-xs text-slate-600">
                    {analysis.ruleTriggers.map((r, i) => (
                      <li key={i}>• {r}</li>
                    ))}
                  </ul>
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
