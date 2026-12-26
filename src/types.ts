export type IncidentStatus =
  | 'Detected'
  | 'Verified'
  | 'Dispatched'
  | 'Resolved'
  | 'False Alarm';

export type IncidentSeverity = 'Critical' | 'High' | 'Moderate' | 'Low';

export type IncidentType =
  | 'Vehicle Collision'
  | 'Fallen Motorcycle'
  | 'Person Lying on Road'
  | 'Sudden Stop / Stall'
  | 'Obstruction / Crowd Stop';

export interface DetectionBox {
  id: string;
  label: string;
  category: 'vehicle' | 'bike' | 'person' | 'hazard';
  confidence: number;
  /** Normalized coordinates [ymin, xmin, ymax, xmax] in 0..1000 range */
  box: [number, number, number, number];
}

export interface AuditEntry {
  id: string;
  timestamp: string;
  actor: string;
  action: string;
  note: string;
}

export interface DispatchInfo {
  simulated: true;
  ambulanceUnitId: string;
  ambulanceEtaMinutes: number;
  hospitalId: string;
  hospitalName: string;
  hospitalPhoneSim: string;
  hospitalDistanceKm: number;
  dispatchedAt: string;
  resolvedAt?: string;
}

export interface RoadsideCamera {
  id: string;
  name: string;
  roadSegment: string;
  lat: number;
  lng: number;
  speedLimitKmh: number;
  direction: string;
  status: 'Active' | 'Low Visibility' | 'Occluded View';
  conditionsNote: string;
  nearestHospitalId: string;
  previewImageUrl?: string;
}

export interface Hospital {
  id: string;
  name: string;
  address: string;
  lat: number;
  lng: number;
  traumaLevel: string;
  availableUnits: string[];
  simDispatchLine: string;
}

export interface IncidentAlert {
  id: string;
  cameraId: string;
  cameraName: string;
  locationName: string;
  lat: number;
  lng: number;
  detectedAt: string;
  verifiedAt?: string;
  dispatchedAt?: string;
  resolvedAt?: string;
  alertDelaySeconds: number;
  incidentType: IncidentType;
  severity: IncidentSeverity;
  confidence: number;
  status: IncidentStatus;
  weatherCondition: string;
  summary: string;
  ruleTriggers: string[];
  snapshotUrl: string;
  detections: DetectionBox[];
  source: 'AI Vision Scan' | 'Simulated Camera Feed' | 'Python YOLO Webhook';
  operatorNote?: string;
  dispatch?: DispatchInfo;
  auditLog: AuditEntry[];
}

export interface FrameAnalysisResult {
  accidentDetected: boolean;
  incidentType: IncidentType | 'None';
  severity: IncidentSeverity;
  confidence: number;
  weatherCondition: string;
  visibilityWarning: string | null;
  summary: string;
  ruleTriggers: string[];
  detections: DetectionBox[];
  processingTimeMs: number;
  model: string;
}

export interface SystemMetrics {
  truePositives: number;
  falsePositives: number;
  falseNegatives: number;
  pendingReview: number;
  deduplicatedCount: number;
  totalAlerts: number;
  precision: number | null;
  recall: number | null;
  f1Score: number | null;
  falseAlarmRate: number | null;
  avgAlertDelaySeconds: number;
  avgVerifyToDispatchSeconds: number | null;
}

export interface InitialStatePayload {
  cameras: RoadsideCamera[];
  hospitals: Hospital[];
  incidents: IncidentAlert[];
  cooldownSeconds: number;
  deduplicatedCount: number;
  falseNegatives: number;
  metrics: SystemMetrics;
}
