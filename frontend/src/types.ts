export type RiskLevel = 'Low' | 'Moderate' | 'High' | 'Severe' | 'No Travel';

export interface Checkpoint {
  lat: number;
  lon: number;
  distance_miles: number;
  eta: string;
  wind_mph: number;
  rain_in_hr: number;
  snow_in_hr: number;
  risk: RiskLevel;
  score: number;
  drivers: string[];
}

export interface RouteSummary {
  distance_miles: number;
  duration_minutes: number;
  eta: string;
  miles_by_level: Record<RiskLevel, number>;
  average_risk: number;
  worst_level: RiskLevel;
}

export interface RouteOption {
  id: number;
  name: string;
  geometry: [number, number][];
  checkpoints: Checkpoint[];
  summary: RouteSummary;
  recommended: boolean;
}

export interface PlanResponse {
  origin: { label: string; lat: number; lon: number };
  destination: { label: string; lat: number; lon: number };
  departure: string;
  load_lb: number;
  interval_miles: number;
  routes: RouteOption[];
  recommended_route_id: number;
  recommendation_reason: string;
}

export interface HeatmapCell {
  lat: number;
  lon: number;
  risk: RiskLevel;
  score: number;
  wind_mph: number;
  rain_in_hr: number;
  snow_in_hr: number;
}

export interface HeatmapResponse {
  valid_at: string;
  hour_offset: number;
  grid: { rows: number; cols: number };
  cells: HeatmapCell[];
}

export interface PlanRequest {
  origin: string;
  destination: string;
  departure: string;
  load_lb: number;
  interval_miles: number;
}

export const RISK_COLORS: Record<RiskLevel, string> = {
  Low: '#22c55e',
  Moderate: '#eab308',
  High: '#f97316',
  Severe: '#ef4444',
  'No Travel': '#7f1d1d',
};

export const ROUTE_COLORS = ['#2563eb', '#9333ea', '#0d9488'];
