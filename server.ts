import 'dotenv/config';
import express from 'express';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { Server as SocketIOServer } from 'socket.io';
import { GoogleGenAI } from '@google/genai';
import type {
  RoadsideCamera,
  Hospital,
  IncidentAlert,
  IncidentStatus,
  IncidentType,
  IncidentSeverity,
  DetectionBox,
  SystemMetrics,
  FrameAnalysisResult,
} from './src/types.ts';

const PORT = Number(process.env.PORT || 3000);
const isProduction = process.env.NODE_ENV === 'production';

// Initialize server-side Gemini client using the recommended Interactions API pattern
const geminiApiKey = process.env.GEMINI_API_KEY;
const ai = geminiApiKey
  ? new GoogleGenAI({
      apiKey: geminiApiKey,
      httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
    })
  : null;

const DATA_DIR = path.resolve(process.cwd(), 'data');
const DATA_FILE = path.join(DATA_DIR, 'roadguard-state.json');

interface PersistedState {
  cameras: RoadsideCamera[];
  hospitals: Hospital[];
  incidents: IncidentAlert[];
  cooldownSeconds: number;
  deduplicatedCount: number;
  falseNegatives: number;
}

const DEFAULT_HOSPITALS: Hospital[] = [
  {
    id: 'HOSP-01',
    name: 'Metro General Trauma Center',
    address: '420 Outer Ring Rd, Sector 7',
    lat: 12.9762,
    lng: 77.6033,
    traumaLevel: 'Level 1 Trauma',
    availableUnits: ['AMB-104 (ALS)', 'AMB-109 (BLS)'],
    simDispatchLine: 'SIM-EXT-1081',
  },
  {
    id: 'HOSP-02',
    name: 'City Highway Emergency Hospital',
    address: '18 NH-44 Service Lane, North Gate',
    lat: 12.9918,
    lng: 77.5892,
    traumaLevel: 'Level 1 Trauma',
    availableUnits: ['AMB-202 (ALS)', 'AMB-215 (BLS)'],
    simDispatchLine: 'SIM-EXT-1082',
  },
  {
    id: 'HOSP-03',
    name: 'St. Jude Acute Care & Orthopedics',
    address: '77 East Arterial Ave, Junction 4',
    lat: 12.9615,
    lng: 77.6248,
    traumaLevel: 'Level 2 Trauma',
    availableUnits: ['AMB-308 (BLS)'],
    simDispatchLine: 'SIM-EXT-1083',
  },
  {
    id: 'HOSP-04',
    name: 'Greenfield Medical Relief Center',
    address: '910 South Bypass Flyover',
    lat: 12.9489,
    lng: 77.5955,
    traumaLevel: 'Level 2 Trauma',
    availableUnits: ['AMB-411 (ALS)'],
    simDispatchLine: 'SIM-EXT-1084',
  },
];

const DEFAULT_CAMERAS: RoadsideCamera[] = [
  {
    id: 'CAM-HWY-01',
    name: 'NH-44 Overpass Southbound',
    roadSegment: 'KM 14.2 · Express Merge Lane',
    lat: 12.9845,
    lng: 77.5968,
    speedLimitKmh: 80,
    direction: 'Southbound',
    status: 'Low Visibility',
    conditionsNote: 'Night glare on wet tarmac; rain drops may lower small-bike recall.',
    nearestHospitalId: 'HOSP-02',
    previewImageUrl: '/src/assets/images/cctv_car_collision_night_1798254446591.jpg',
  },
  {
    id: 'CAM-HWY-02',
    name: 'Outer Ring Mile 9 Curve',
    roadSegment: 'KM 9.4 · Two-Wheeler Shoulder',
    lat: 12.9718,
    lng: 77.6095,
    speedLimitKmh: 65,
    direction: 'Eastbound',
    status: 'Active',
    conditionsNote: 'Clear daytime view; guardrail edge can partially hide fallen riders.',
    nearestHospitalId: 'HOSP-01',
    previewImageUrl: '/src/assets/images/cctv_rain_traffic_normal_1798254448264.jpg',
  },
  {
    id: 'CAM-JCT-03',
    name: 'Central Arterial Crosswalk',
    roadSegment: 'Junction 4 · Bus Priority Lane',
    lat: 12.9665,
    lng: 77.6194,
    speedLimitKmh: 40,
    direction: 'Multi-lane',
    status: 'Occluded View',
    conditionsNote: 'Heavy bus and scooter occlusion during rush hour; higher false alarm risk.',
    nearestHospitalId: 'HOSP-03',
    previewImageUrl: '/src/assets/images/cctv_crowded_junction_1798254449239.jpg',
  },
  {
    id: 'CAM-HWY-04',
    name: 'North Toll Plaza Approach',
    roadSegment: 'KM 21.0 · Deceleration Zone',
    lat: 12.9964,
    lng: 77.5844,
    speedLimitKmh: 50,
    direction: 'Northbound',
    status: 'Active',
    conditionsNote: 'Overhead floodlights present; queues trigger sudden-stop rules if untuned.',
    nearestHospitalId: 'HOSP-02',
    previewImageUrl: '/src/assets/images/cctv_rain_traffic_normal_1798254448264.jpg',
  },
  {
    id: 'CAM-BYP-05',
    name: 'South Bypass Flyover Ramp',
    roadSegment: 'KM 4.8 · Blind Exit Curve',
    lat: 12.9532,
    lng: 77.5991,
    speedLimitKmh: 60,
    direction: 'Westbound',
    status: 'Low Visibility',
    conditionsNote: 'Concrete pillar creates a 12-meter blind spot on the inner lane.',
    nearestHospitalId: 'HOSP-04',
    previewImageUrl: '/src/assets/images/cctv_car_collision_night_1798254446591.jpg',
  },
  {
    id: 'CAM-IND-06',
    name: 'East Tech Corridor Gate',
    roadSegment: 'KM 12.6 · Mixed Bike & Truck Lane',
    lat: 12.9692,
    lng: 77.6295,
    speedLimitKmh: 55,
    direction: 'Eastbound',
    status: 'Active',
    conditionsNote: 'Frequent parked delivery vans on shoulder; verify before dispatch.',
    nearestHospitalId: 'HOSP-03',
    previewImageUrl: '/src/assets/images/cctv_crowded_junction_1798254449239.jpg',
  },
];

function createSeedIncidents(): IncidentAlert[] {
  const now = Date.now();
  const minsAgo = (m: number) => new Date(now - m * 60_000).toISOString();

  return [
    {
      id: 'INC-2026-1042',
      cameraId: 'CAM-HWY-01',
      cameraName: 'NH-44 Overpass Southbound',
      locationName: 'KM 14.2 · Express Merge Lane',
      lat: 12.9845,
      lng: 77.5968,
      detectedAt: minsAgo(4),
      alertDelaySeconds: 2.8,
      incidentType: 'Vehicle Collision',
      severity: 'Critical',
      confidence: 0.91,
      status: 'Detected',
      weatherCondition: 'Night · Wet asphalt / Light rain',
      summary:
        'Two passenger vehicles abruptly stopped with overlapping front-rear bounding boxes in the center merge lane. Hazard lights active; approaching traffic diverting.',
      ruleTriggers: [
        'Bounding-box IoU overlap > 0.32 for 4.2s',
        'Sudden speed drop: 58 km/h → 0 km/h',
        'Stationary vehicles obstructing live lane',
      ],
      snapshotUrl: '/src/assets/images/cctv_car_collision_night_1798254446591.jpg',
      detections: [
        { id: 'd1', label: 'SUV (impact)', category: 'vehicle', confidence: 0.94, box: [500, 280, 685, 495] },
        { id: 'd2', label: 'Sedan (impact)', category: 'vehicle', confidence: 0.92, box: [478, 476, 658, 622] },
        { id: 'd3', label: 'Collision zone', category: 'hazard', confidence: 0.91, box: [485, 435, 625, 535] },
        { id: 'd4', label: 'Approaching bus', category: 'vehicle', confidence: 0.87, box: [240, 438, 305, 515] },
      ],
      source: 'Simulated Camera Feed',
      auditLog: [
        {
          id: 'a1',
          timestamp: minsAgo(4),
          actor: 'Detection Engine',
          action: 'Alert created',
          note: 'Flagged by collision overlap + sudden-stop rule on CAM-HWY-01. Awaiting human verification.',
        },
      ],
    },
    {
      id: 'INC-2026-1041',
      cameraId: 'CAM-JCT-03',
      cameraName: 'Central Arterial Crosswalk',
      locationName: 'Junction 4 · Bus Priority Lane',
      lat: 12.9665,
      lng: 77.6194,
      detectedAt: minsAgo(19),
      verifiedAt: minsAgo(17),
      alertDelaySeconds: 3.1,
      incidentType: 'Obstruction / Crowd Stop',
      severity: 'Low',
      confidence: 0.62,
      status: 'False Alarm',
      weatherCondition: 'Daylight · Heavy traffic',
      summary:
        'Cluster of stopped motorcycles beside turning city buses triggered proximity and sudden-stop rules during red signal phase.',
      ruleTriggers: [
        'Low relative velocity across 14 tracked bikes',
        'Partial bus occlusion reduced tracker ID stability',
      ],
      snapshotUrl: '/src/assets/images/cctv_crowded_junction_1798254449239.jpg',
      detections: [
        { id: 'd5', label: 'Bus (transit)', category: 'vehicle', confidence: 0.95, box: [402, 255, 588, 445] },
        { id: 'd6', label: 'Bus (loop)', category: 'vehicle', confidence: 0.93, box: [460, 448, 690, 675] },
        { id: 'd7', label: 'Scooter cluster', category: 'bike', confidence: 0.78, box: [505, 138, 868, 468] },
        { id: 'd8', label: 'Stationary SUV', category: 'vehicle', confidence: 0.89, box: [675, 575, 922, 772] },
      ],
      source: 'Simulated Camera Feed',
      operatorNote: 'Normal signal stop with heavy bus occlusion. No fall or collision observed.',
      auditLog: [
        {
          id: 'a2',
          timestamp: minsAgo(19),
          actor: 'Detection Engine',
          action: 'Alert created',
          note: 'Low-confidence congestion stop flagged on CAM-JCT-03.',
        },
        {
          id: 'a3',
          timestamp: minsAgo(17),
          actor: 'Operator Desk',
          action: 'Marked False Alarm',
          note: 'Confirmed routine traffic signal queue; dispatch withheld.',
        },
      ],
    },
    {
      id: 'INC-2026-1040',
      cameraId: 'CAM-BYP-05',
      cameraName: 'South Bypass Flyover Ramp',
      locationName: 'KM 4.8 · Blind Exit Curve',
      lat: 12.9532,
      lng: 77.5991,
      detectedAt: minsAgo(46),
      verifiedAt: minsAgo(45),
      dispatchedAt: minsAgo(44),
      alertDelaySeconds: 2.5,
      incidentType: 'Vehicle Collision',
      severity: 'High',
      confidence: 0.88,
      status: 'Dispatched',
      weatherCondition: 'Night · Light drizzle',
      summary:
        'Stationary angled sedans near inner exit curve after wet-road braking. Confirmed by operator; simulated ambulance unit en route.',
      ruleTriggers: [
        'Vehicle heading angle deviation > 38°',
        'Zero displacement for 6.5s in active lane',
      ],
      snapshotUrl: '/src/assets/images/cctv_car_collision_night_1798254446591.jpg',
      detections: [
        { id: 'd9', label: 'Blue wagon', category: 'vehicle', confidence: 0.91, box: [500, 280, 685, 495] },
        { id: 'd10', label: 'Silver sedan', category: 'vehicle', confidence: 0.89, box: [478, 476, 658, 622] },
      ],
      source: 'Simulated Camera Feed',
      operatorNote: 'Minor impact confirmed visually. Requesting simulated ambulance assessment.',
      dispatch: {
        simulated: true,
        ambulanceUnitId: 'AMB-411 (ALS)',
        ambulanceEtaMinutes: 7,
        hospitalId: 'HOSP-04',
        hospitalName: 'Greenfield Medical Relief Center',
        hospitalPhoneSim: 'SIM-EXT-1084',
        hospitalDistanceKm: 2.9,
        dispatchedAt: minsAgo(44),
      },
      auditLog: [
        {
          id: 'a4',
          timestamp: minsAgo(46),
          actor: 'Detection Engine',
          action: 'Alert created',
          note: 'Flagged stationary impact posture on CAM-BYP-05.',
        },
        {
          id: 'a5',
          timestamp: minsAgo(45),
          actor: 'Operator Desk',
          action: 'Verified incident',
          note: 'Human verification confirmed lane blockage and vehicle damage.',
        },
        {
          id: 'a6',
          timestamp: minsAgo(44),
          actor: 'Dispatch Module (Simulated)',
          action: 'Ambulance dispatched',
          note: 'Simulated alert sent to AMB-411 (ALS) and Greenfield Medical Relief Center (ETA 7 min).',
        },
      ],
    },
    {
      id: 'INC-2026-1039',
      cameraId: 'CAM-HWY-02',
      cameraName: 'Outer Ring Mile 9 Curve',
      locationName: 'KM 9.4 · Two-Wheeler Shoulder',
      lat: 12.9718,
      lng: 77.6095,
      detectedAt: minsAgo(118),
      verifiedAt: minsAgo(116),
      dispatchedAt: minsAgo(115),
      resolvedAt: minsAgo(92),
      alertDelaySeconds: 2.4,
      incidentType: 'Fallen Motorcycle',
      severity: 'High',
      confidence: 0.86,
      status: 'Resolved',
      weatherCondition: 'Daylight · Light rain',
      summary:
        'Motorcycle skid near wet shoulder divider followed by rider remaining stationary beside bike. Emergency team cleared scene (simulated drill).',
      ruleTriggers: [
        'Bike aspect ratio changed (vertical → horizontal > 1.6)',
        'Person bounding box remained low near ground for 5.0s',
      ],
      snapshotUrl: '/src/assets/images/cctv_rain_traffic_normal_1798254448264.jpg',
      detections: [
        { id: 'd11', label: 'Motorcycle', category: 'bike', confidence: 0.86, box: [635, 695, 818, 762] },
        { id: 'd12', label: 'Blue car', category: 'vehicle', confidence: 0.93, box: [570, 560, 725, 645] },
      ],
      source: 'Simulated Camera Feed',
      operatorNote: 'Resolved — rider assisted during student drill simulation; road reopened.',
      dispatch: {
        simulated: true,
        ambulanceUnitId: 'AMB-104 (ALS)',
        ambulanceEtaMinutes: 6,
        hospitalId: 'HOSP-01',
        hospitalName: 'Metro General Trauma Center',
        hospitalPhoneSim: 'SIM-EXT-1081',
        hospitalDistanceKm: 2.1,
        dispatchedAt: minsAgo(115),
        resolvedAt: minsAgo(92),
      },
      auditLog: [
        {
          id: 'a7',
          timestamp: minsAgo(118),
          actor: 'Detection Engine',
          action: 'Alert created',
          note: 'Fallen bike aspect-ratio heuristic triggered on CAM-HWY-02.',
        },
        {
          id: 'a8',
          timestamp: minsAgo(116),
          actor: 'Operator Desk',
          action: 'Verified incident',
          note: 'Confirmed rider down near wet shoulder lane.',
        },
        {
          id: 'a9',
          timestamp: minsAgo(115),
          actor: 'Dispatch Module (Simulated)',
          action: 'Ambulance dispatched',
          note: 'Simulated notice dispatched to Metro General Trauma Center.',
        },
        {
          id: 'a10',
          timestamp: minsAgo(92),
          actor: 'Operator Desk',
          action: 'Marked Resolved',
          note: 'Scene cleared and victim transferred in simulation log.',
        },
      ],
    },
  ];
}

function loadState(): PersistedState {
  try {
    if (fs.existsSync(DATA_FILE)) {
      const raw = fs.readFileSync(DATA_FILE, 'utf-8');
      const parsed = JSON.parse(raw) as Partial<PersistedState>;
      if (Array.isArray(parsed.cameras) && Array.isArray(parsed.hospitals) && Array.isArray(parsed.incidents)) {
        return {
          cameras: parsed.cameras,
          hospitals: parsed.hospitals,
          incidents: parsed.incidents,
          cooldownSeconds: typeof parsed.cooldownSeconds === 'number' ? parsed.cooldownSeconds : 90,
          deduplicatedCount: typeof parsed.deduplicatedCount === 'number' ? parsed.deduplicatedCount : 2,
          falseNegatives: typeof parsed.falseNegatives === 'number' ? parsed.falseNegatives : 1,
        };
      }
    }
  } catch (err) {
    console.warn('Could not load persisted state, initializing defaults:', err);
  }

  return {
    cameras: DEFAULT_CAMERAS,
    hospitals: DEFAULT_HOSPITALS,
    incidents: createSeedIncidents(),
    cooldownSeconds: 90,
    deduplicatedCount: 2,
    falseNegatives: 1,
  };
}

let state: PersistedState = loadState();

function saveState() {
  try {
    fs.mkdirSync(DATA_DIR, { recursive: true });
    fs.writeFileSync(DATA_FILE, JSON.stringify(state, null, 2), 'utf-8');
  } catch (err) {
    console.warn('Failed to persist state:', err);
  }
}

// Haversine distance in km
function haversineKm(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const R = 6371;
  const dLat = ((lat2 - lat1) * Math.PI) / 180;
  const dLon = ((lon2 - lon1) * Math.PI) / 180;
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos((lat1 * Math.PI) / 180) *
      Math.cos((lat2 * Math.PI) / 180) *
      Math.sin(dLon / 2) ** 2;
  return Number((R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a))).toFixed(2));
}

function findNearestHospital(lat: number, lng: number): { hospital: Hospital; distanceKm: number } {
  let best = state.hospitals[0];
  let minDist = haversineKm(lat, lng, best.lat, best.lng);
  for (const h of state.hospitals.slice(1)) {
    const d = haversineKm(lat, lng, h.lat, h.lng);
    if (d < minDist) {
      minDist = d;
      best = h;
    }
  }
  return { hospital: best, distanceKm: minDist };
}

function computeMetrics(): SystemMetrics {
  let truePositives = 0;
  let falsePositives = 0;
  let pendingReview = 0;
  let delaySum = 0;
  let verifyDispatchSum = 0;
  let verifyDispatchCount = 0;

  for (const inc of state.incidents) {
    delaySum += inc.alertDelaySeconds;
    if (inc.status === 'Detected') {
      pendingReview += 1;
    } else if (inc.status === 'False Alarm') {
      falsePositives += 1;
    } else {
      // Verified, Dispatched, Resolved count as human-confirmed true positives
      truePositives += 1;
    }

    if (inc.verifiedAt && inc.dispatchedAt) {
      const diffSec = Math.max(
        0,
        (new Date(inc.dispatchedAt).getTime() - new Date(inc.verifiedAt).getTime()) / 1000
      );
      verifyDispatchSum += diffSec;
      verifyDispatchCount += 1;
    }
  }

  const fn = Math.max(0, state.falseNegatives);
  const precision =
    truePositives + falsePositives > 0 ? truePositives / (truePositives + falsePositives) : null;
  const recall = truePositives + fn > 0 ? truePositives / (truePositives + fn) : null;
  const f1Score =
    precision !== null && recall !== null && precision + recall > 0
      ? (2 * precision * recall) / (precision + recall)
      : null;
  const falseAlarmRate =
    truePositives + falsePositives > 0
      ? falsePositives / (truePositives + falsePositives)
      : null;

  return {
    truePositives,
    falsePositives,
    falseNegatives: fn,
    pendingReview,
    deduplicatedCount: state.deduplicatedCount,
    totalAlerts: state.incidents.length,
    precision,
    recall,
    f1Score,
    falseAlarmRate,
    avgAlertDelaySeconds:
      state.incidents.length > 0 ? Number((delaySum / state.incidents.length).toFixed(2)) : 0,
    avgVerifyToDispatchSeconds:
      verifyDispatchCount > 0 ? Number((verifyDispatchSum / verifyDispatchCount).toFixed(1)) : null,
  };
}

function makeIncidentId(): string {
  const num = 1043 + state.incidents.length;
  const suffix = crypto.randomBytes(1).toString('hex').toUpperCase();
  return `INC-2026-${num}${suffix}`;
}

function checkDuplicateOnCamera(cameraId: string, cooldownSeconds: number): IncidentAlert | null {
  const now = Date.now();
  const activeStatuses: IncidentStatus[] = ['Detected', 'Verified', 'Dispatched'];
  for (const inc of state.incidents) {
    if (inc.cameraId !== cameraId) continue;
    if (!activeStatuses.includes(inc.status)) continue;
    const ageSeconds = (now - new Date(inc.detectedAt).getTime()) / 1000;
    if (ageSeconds < cooldownSeconds) {
      return inc;
    }
  }
  return null;
}

function createOrDeduplicateAlert(params: {
  cameraId: string;
  incidentType: IncidentType;
  severity: IncidentSeverity;
  confidence: number;
  weatherCondition: string;
  summary: string;
  ruleTriggers: string[];
  snapshotUrl: string;
  detections: DetectionBox[];
  source: IncidentAlert['source'];
  alertDelaySeconds: number;
  bypassCooldown?: boolean;
  io: SocketIOServer;
}): { created: boolean; incident: IncidentAlert; reason?: string } {
  const camera = state.cameras.find((c) => c.id === params.cameraId) ?? state.cameras[0];
  if (!params.bypassCooldown) {
    const duplicate = checkDuplicateOnCamera(camera.id, state.cooldownSeconds);
    if (duplicate) {
      state.deduplicatedCount += 1;
      saveState();
      params.io.emit('metrics:updated', computeMetrics());
      params.io.emit('alert:deduped', {
        cameraId: camera.id,
        existingIncidentId: duplicate.id,
        cooldownSeconds: state.cooldownSeconds,
        deduplicatedCount: state.deduplicatedCount,
      });
      return {
        created: false,
        incident: duplicate,
        reason: `Duplicate suppressed for ${camera.id}: active alert ${duplicate.id} was created within the ${state.cooldownSeconds}s cooldown window.`,
      };
    }
  }

  const nowIso = new Date().toISOString();
  const incident: IncidentAlert = {
    id: makeIncidentId(),
    cameraId: camera.id,
    cameraName: camera.name,
    locationName: camera.roadSegment,
    lat: camera.lat,
    lng: camera.lng,
    detectedAt: nowIso,
    alertDelaySeconds: Number(params.alertDelaySeconds.toFixed(2)),
    incidentType: params.incidentType,
    severity: params.severity,
    confidence: Math.min(0.99, Math.max(0.05, Number(params.confidence.toFixed(2)))),
    status: 'Detected',
    weatherCondition: params.weatherCondition,
    summary: params.summary,
    ruleTriggers: params.ruleTriggers,
    snapshotUrl: params.snapshotUrl,
    detections: params.detections,
    source: params.source,
    auditLog: [
      {
        id: crypto.randomUUID(),
        timestamp: nowIso,
        actor: params.source,
        action: 'Alert created',
        note: `Automated detection flagged ${params.incidentType.toLowerCase()} on ${camera.id} (${Math.round(params.confidence * 100)}% confidence). Awaiting operator review.`,
      },
    ],
  };

  state.incidents.unshift(incident);
  saveState();
  params.io.emit('alert:created', incident);
  params.io.emit('metrics:updated', computeMetrics());
  return { created: true, incident };
}

async function startServer() {
  const app = express();
  const server = http.createServer(app);
  const io = new SocketIOServer(server, {
    cors: { origin: '*' },
  });

  app.use(express.json({ limit: '15mb' }));

  // Socket.IO live alert channel
  io.on('connection', (socket) => {
    socket.emit('state:sync', {
      cameras: state.cameras,
      hospitals: state.hospitals,
      incidents: state.incidents,
      cooldownSeconds: state.cooldownSeconds,
      deduplicatedCount: state.deduplicatedCount,
      falseNegatives: state.falseNegatives,
      metrics: computeMetrics(),
    });
  });

  // Initial state API
  app.get('/api/state', (_req, res) => {
    res.json({
      cameras: state.cameras,
      hospitals: state.hospitals,
      incidents: state.incidents,
      cooldownSeconds: state.cooldownSeconds,
      deduplicatedCount: state.deduplicatedCount,
      falseNegatives: state.falseNegatives,
      metrics: computeMetrics(),
    });
  });

  // Real AI Vision frame analyzer powered by Gemini Interactions API
  app.post('/api/analyze-frame', async (req, res) => {
    if (!ai) {
      return res.status(503).json({
        error:
          'GEMINI_API_KEY is not configured on the server. Add it in Settings > Secrets to run live AI frame analysis.',
      });
    }

    const { imageBase64, mimeType, cameraId, confidenceThreshold, autoCreateAlert, bypassCooldown } =
      req.body ?? {};

    if (!imageBase64 || typeof imageBase64 !== 'string') {
      return res.status(400).json({ error: 'Missing imageBase64 frame payload.' });
    }

    // Strip data URL prefix if provided
    const cleanBase64 = imageBase64.replace(/^data:[^;]+;base64,/, '');
    const safeMime =
      typeof mimeType === 'string' && mimeType.startsWith('image/') ? mimeType : 'image/jpeg';
    const threshold =
      typeof confidenceThreshold === 'number'
        ? Math.min(0.95, Math.max(0.2, confidenceThreshold))
        : 0.65;

    const camera = state.cameras.find((c) => c.id === cameraId) ?? state.cameras[0];
    const startedAt = Date.now();

    try {
      const prompt = `Analyze this roadside highway CCTV frame as an automated road accident detection model.
Camera location: ${camera.name} (${camera.roadSegment}), speed limit ${camera.speedLimitKmh} km/h.
Known environmental note: ${camera.conditionsNote}.

Inspect for:
1. Road users: cars, buses, trucks, vans, motorcycles/bikes/scooters, pedestrians.
2. Accident indicators: vehicle-to-vehicle collision or awkward impact angle, fallen motorcycle/bike, person lying on the road, stopped/damaged vehicle blocking an active lane, hazard lights after abrupt stop.
3. Environmental challenges: night glare, rain/wet asphalt reflections, crowded traffic occlusion, blind spots.

Important: Normal flowing traffic or a routine red-light queue with upright riders and no impact should return accidentDetected: false.
For every detected key object (up to 10 objects), provide bounding box coordinates normalized in [ymin, xmin, ymax, xmax] from 0 to 1000.`;

      const interaction = await ai.interactions.create({
        model: 'gemini-helium',
        input: [
          {
            type: 'image',
            mime_type: safeMime,
            data: cleanBase64,
          },
          {
            type: 'text',
            text: prompt,
          },
        ],
        system_instruction:
          'You are a careful computer vision accident-detection classifier for roadside highway cameras. Prefer honest confidence scores and explain visibility limitations.',
        generation_config: {
          thinking_level: 'low',
        },
        response_format: {
          type: 'text',
          mime_type: 'application/json',
          schema: {
            type: 'object',
            properties: {
              accidentDetected: { type: 'boolean' },
              incidentType: {
                type: 'string',
                enum: [
                  'None',
                  'Vehicle Collision',
                  'Fallen Motorcycle',
                  'Person Lying on Road',
                  'Sudden Stop / Stall',
                  'Obstruction / Crowd Stop',
                ],
              },
              severity: {
                type: 'string',
                enum: ['Critical', 'High', 'Moderate', 'Low'],
              },
              confidence: { type: 'number', description: 'Confidence score between 0.0 and 1.0' },
              weatherCondition: { type: 'string' },
              visibilityWarning: { type: 'string' },
              summary: { type: 'string' },
              ruleTriggers: {
                type: 'array',
                items: { type: 'string' },
              },
              detections: {
                type: 'array',
                items: {
                  type: 'object',
                  properties: {
                    label: { type: 'string' },
                    category: {
                      type: 'string',
                      enum: ['vehicle', 'bike', 'person', 'hazard'],
                    },
                    confidence: { type: 'number' },
                    box: {
                      type: 'array',
                      items: { type: 'number' },
                      description: '[ymin, xmin, ymax, xmax] normalized 0 to 1000',
                    },
                  },
                  required: ['label', 'category', 'confidence', 'box'],
                },
              },
            },
            required: [
              'accidentDetected',
              'incidentType',
              'severity',
              'confidence',
              'weatherCondition',
              'summary',
              'ruleTriggers',
              'detections',
            ],
          },
        },
        store: false,
      });

      const rawText = interaction.output_text?.trim();
      if (!rawText) {
        return res.status(502).json({ error: 'No structured analysis returned by AI model.' });
      }

      const parsed = JSON.parse(rawText);
      const elapsedMs = Date.now() - startedAt;

      const detections: DetectionBox[] = Array.isArray(parsed.detections)
        ? parsed.detections
            .filter(
              (d: unknown): d is { label: string; category: string; confidence: number; box: number[] } =>
                typeof d === 'object' &&
                d !== null &&
                Array.isArray((d as { box?: unknown }).box) &&
                (d as { box: number[] }).box.length === 4
            )
            .slice(0, 12)
            .map((d: { label: string; category: string; confidence: number; box: number[] }, idx: number) => ({
              id: `ai-${idx}-${Date.now()}`,
              label: String(d.label || 'object'),
              category:
                d.category === 'bike' || d.category === 'person' || d.category === 'hazard'
                  ? d.category
                  : 'vehicle',
              confidence: Math.min(0.99, Math.max(0.05, Number(d.confidence) || 0.7)),
              box: [
                Math.max(0, Math.min(1000, Number(d.box[0]) || 0)),
                Math.max(0, Math.min(1000, Number(d.box[1]) || 0)),
                Math.max(0, Math.min(1000, Number(d.box[2]) || 0)),
                Math.max(0, Math.min(1000, Number(d.box[3]) || 0)),
              ] as [number, number, number, number],
            }))
        : [];

      const analysis: FrameAnalysisResult = {
        accidentDetected: Boolean(parsed.accidentDetected),
        incidentType: parsed.incidentType || 'None',
        severity: parsed.severity || 'Low',
        confidence: Math.min(0.99, Math.max(0.01, Number(parsed.confidence) || 0.5)),
        weatherCondition: parsed.weatherCondition || 'Unknown',
        visibilityWarning: parsed.visibilityWarning ? String(parsed.visibilityWarning) : null,
        summary: String(parsed.summary || 'Frame inspected.'),
        ruleTriggers: Array.isArray(parsed.ruleTriggers)
          ? parsed.ruleTriggers.map((t: unknown) => String(t)).slice(0, 6)
          : [],
        detections,
        processingTimeMs: elapsedMs,
        model: 'gemini-helium',
      };

      let alertOutcome: { created: boolean; incident?: IncidentAlert; reason?: string } = {
        created: false,
      };

      if (autoCreateAlert && analysis.accidentDetected && analysis.confidence >= threshold) {
        const snapshotUrl = `data:${safeMime};base64,${cleanBase64}`;
        const result = createOrDeduplicateAlert({
          cameraId: camera.id,
          incidentType:
            analysis.incidentType === 'None' ? 'Vehicle Collision' : analysis.incidentType,
          severity: analysis.severity,
          confidence: analysis.confidence,
          weatherCondition: analysis.weatherCondition,
          summary: analysis.summary,
          ruleTriggers:
            analysis.ruleTriggers.length > 0
              ? analysis.ruleTriggers
              : ['Vision model accident threshold exceeded'],
          snapshotUrl,
          detections: analysis.detections,
          source: 'AI Vision Scan',
          alertDelaySeconds: elapsedMs / 1000,
          bypassCooldown: Boolean(bypassCooldown),
          io,
        });
        alertOutcome = result;
      }

      return res.json({ analysis, alertOutcome });
    } catch (err) {
      console.error('Frame analysis error:', err);
      const message = err instanceof Error ? err.message : 'Failed to analyze frame.';
      return res.status(502).json({ error: message });
    }
  });

  // Webhook endpoint matching the Python YOLO + OpenCV client contract
  app.post('/api/alerts', (req, res) => {
    const body = req.body ?? {};
    const cameraId = String(body.cameraId || state.cameras[0].id);
    const confidence = Number(body.confidence ?? 0.8);
    if (Number.isNaN(confidence) || confidence < 0 || confidence > 1) {
      return res.status(400).json({ error: 'confidence must be between 0 and 1.' });
    }

    const validTypes: IncidentType[] = [
      'Vehicle Collision',
      'Fallen Motorcycle',
      'Person Lying on Road',
      'Sudden Stop / Stall',
      'Obstruction / Crowd Stop',
    ];
    const incidentType: IncidentType = validTypes.includes(body.incidentType)
      ? body.incidentType
      : 'Vehicle Collision';

    const validSeverities: IncidentSeverity[] = ['Critical', 'High', 'Moderate', 'Low'];
    const severity: IncidentSeverity = validSeverities.includes(body.severity)
      ? body.severity
      : confidence >= 0.85
      ? 'Critical'
      : 'High';

    const result = createOrDeduplicateAlert({
      cameraId,
      incidentType,
      severity,
      confidence,
      weatherCondition: String(body.weatherCondition || 'Roadside feed'),
      summary: String(body.summary || 'Automated event submitted from external detector.'),
      ruleTriggers: Array.isArray(body.ruleTriggers)
        ? body.ruleTriggers.map(String)
        : ['External rule trigger'],
      snapshotUrl:
        typeof body.snapshotUrl === 'string' && body.snapshotUrl.length > 0
          ? body.snapshotUrl
          : '/src/assets/images/cctv_car_collision_night_1798254446591.jpg',
      detections: Array.isArray(body.detections) ? body.detections : [],
      source: body.source === 'Python YOLO Webhook' ? 'Python YOLO Webhook' : 'Simulated Camera Feed',
      alertDelaySeconds: Number(body.alertDelaySeconds) || 2.1,
      bypassCooldown: Boolean(body.bypassCooldown),
      io,
    });

    res.status(result.created ? 201 : 200).json(result);
  });

  // Human verification: Confirm (Verified) or Reject (False Alarm)
  app.post('/api/alerts/:id/verify', (req, res) => {
    const incident = state.incidents.find((i) => i.id === req.params.id);
    if (!incident) {
      return res.status(404).json({ error: 'Incident not found.' });
    }
    const { decision, note } = req.body ?? {};
    if (decision !== 'Verified' && decision !== 'False Alarm') {
      return res.status(400).json({ error: 'decision must be "Verified" or "False Alarm".' });
    }

    const nowIso = new Date().toISOString();
    incident.status = decision;
    incident.verifiedAt = nowIso;
    if (typeof note === 'string' && note.trim()) {
      incident.operatorNote = note.trim();
    }
    incident.auditLog.push({
      id: crypto.randomUUID(),
      timestamp: nowIso,
      actor: 'Operator Desk',
      action: decision === 'Verified' ? 'Verified incident' : 'Marked False Alarm',
      note:
        incident.operatorNote ||
        (decision === 'Verified'
          ? 'Human operator confirmed incident. Ready for simulated dispatch.'
          : 'Human operator rejected alert as false alarm. No emergency team notified.'),
    });

    saveState();
    io.emit('alert:updated', incident);
    io.emit('metrics:updated', computeMetrics());
    return res.json(incident);
  });

  // SIMULATED ambulance & nearest hospital dispatch — strictly allowed ONLY after Verified
  app.post('/api/alerts/:id/dispatch', (req, res) => {
    const incident = state.incidents.find((i) => i.id === req.params.id);
    if (!incident) {
      return res.status(404).json({ error: 'Incident not found.' });
    }
    if (incident.status !== 'Verified') {
      return res.status(409).json({
        error:
          'Human verification required: an alert must be marked Verified before simulated dispatch can run.',
      });
    }

    const { hospital, distanceKm } = findNearestHospital(incident.lat, incident.lng);
    const nowIso = new Date().toISOString();
    const eta = Math.max(4, Math.round(distanceKm * 2.4 + 2));
    const unitId = hospital.availableUnits[0] || 'AMB-SIM-01';

    incident.status = 'Dispatched';
    incident.dispatchedAt = nowIso;
    incident.dispatch = {
      simulated: true,
      ambulanceUnitId: unitId,
      ambulanceEtaMinutes: eta,
      hospitalId: hospital.id,
      hospitalName: hospital.name,
      hospitalPhoneSim: hospital.simDispatchLine,
      hospitalDistanceKm: distanceKm,
      dispatchedAt: nowIso,
    };

    incident.auditLog.push({
      id: crypto.randomUUID(),
      timestamp: nowIso,
      actor: 'Dispatch Module (Simulated)',
      action: 'Ambulance dispatched',
      note: `SIMULATED notification sent to ${unitId} and ${hospital.name} (${distanceKm} km, ETA ${eta} min). No real emergency services were contacted.`,
    });

    saveState();
    io.emit('alert:updated', incident);
    io.emit('metrics:updated', computeMetrics());
    return res.json(incident);
  });

  // Mark dispatched incident resolved
  app.post('/api/alerts/:id/resolve', (req, res) => {
    const incident = state.incidents.find((i) => i.id === req.params.id);
    if (!incident) {
      return res.status(404).json({ error: 'Incident not found.' });
    }
    if (incident.status !== 'Dispatched' && incident.status !== 'Verified') {
      return res.status(409).json({ error: 'Only Verified or Dispatched incidents can be resolved.' });
    }

    const nowIso = new Date().toISOString();
    incident.status = 'Resolved';
    incident.resolvedAt = nowIso;
    if (incident.dispatch) {
      incident.dispatch.resolvedAt = nowIso;
    }
    const note =
      typeof req.body?.note === 'string' && req.body.note.trim()
        ? req.body.note.trim()
        : 'Incident closed after simulated response completion.';
    incident.operatorNote = note;
    incident.auditLog.push({
      id: crypto.randomUUID(),
      timestamp: nowIso,
      actor: 'Operator Desk',
      action: 'Marked Resolved',
      note,
    });

    saveState();
    io.emit('alert:updated', incident);
    io.emit('metrics:updated', computeMetrics());
    return res.json(incident);
  });

  // Register a new roadside camera
  app.post('/api/cameras', (req, res) => {
    const { id, name, roadSegment, lat, lng, speedLimitKmh, direction, conditionsNote } = req.body ?? {};
    if (!id || !name || typeof lat !== 'number' || typeof lng !== 'number') {
      return res.status(400).json({ error: 'id, name, lat, and lng are required.' });
    }
    if (state.cameras.some((c) => c.id === id)) {
      return res.status(409).json({ error: `Camera ID ${id} is already registered.` });
    }

    const { hospital } = findNearestHospital(lat, lng);
    const cam: RoadsideCamera = {
      id: String(id).trim().toUpperCase(),
      name: String(name).trim(),
      roadSegment: String(roadSegment || 'Registered highway segment').trim(),
      lat,
      lng,
      speedLimitKmh: Number(speedLimitKmh) || 60,
      direction: String(direction || 'Bidirectional'),
      status: 'Active',
      conditionsNote: String(conditionsNote || 'Verify night and rain performance during calibration.'),
      nearestHospitalId: hospital.id,
      previewImageUrl: '/src/assets/images/cctv_rain_traffic_normal_1798254448264.jpg',
    };

    state.cameras.push(cam);
    saveState();
    io.emit('camera:created', cam);
    return res.status(201).json(cam);
  });

  // Update cooldown window or false-negative count for evaluation metrics
  app.patch('/api/settings', (req, res) => {
    const { cooldownSeconds, falseNegatives } = req.body ?? {};
    if (typeof cooldownSeconds === 'number' && cooldownSeconds >= 10 && cooldownSeconds <= 600) {
      state.cooldownSeconds = Math.round(cooldownSeconds);
    }
    if (typeof falseNegatives === 'number' && falseNegatives >= 0 && falseNegatives <= 1000) {
      state.falseNegatives = Math.round(falseNegatives);
    }
    saveState();
    const metrics = computeMetrics();
    io.emit('metrics:updated', metrics);
    res.json({
      cooldownSeconds: state.cooldownSeconds,
      falseNegatives: state.falseNegatives,
      metrics,
    });
  });

  // Reset demo data cleanly
  app.post('/api/reset', (_req, res) => {
    state = {
      cameras: DEFAULT_CAMERAS,
      hospitals: DEFAULT_HOSPITALS,
      incidents: createSeedIncidents(),
      cooldownSeconds: 90,
      deduplicatedCount: 2,
      falseNegatives: 1,
    };
    saveState();
    const payload = {
      cameras: state.cameras,
      hospitals: state.hospitals,
      incidents: state.incidents,
      cooldownSeconds: state.cooldownSeconds,
      deduplicatedCount: state.deduplicatedCount,
      falseNegatives: state.falseNegatives,
      metrics: computeMetrics(),
    };
    io.emit('state:sync', payload);
    res.json(payload);
  });

  if (!isProduction) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  server.listen(PORT, '0.0.0.0', () => {
    console.log(`RoadGuard server running on http://localhost:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start RoadGuard server:', err);
  process.exit(1);
});
