import type { HeatmapResponse, PlanRequest, PlanResponse } from './types';

async function readJson<T>(resp: Response): Promise<T> {
  const data = (await resp.json().catch(() => ({}))) as T & { error?: string };
  if (!resp.ok) {
    throw new Error(data.error || `Request failed (${resp.status})`);
  }
  return data;
}

export async function fetchPlan(body: PlanRequest): Promise<PlanResponse> {
  const resp = await fetch('/api/plan', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  return readJson<PlanResponse>(resp);
}

export interface HeatmapBounds {
  min_lat: number;
  min_lon: number;
  max_lat: number;
  max_lon: number;
}

export async function fetchHeatmap(
  bounds: HeatmapBounds,
  hourOffset: number,
  loadLb: number,
): Promise<HeatmapResponse> {
  const params = new URLSearchParams({
    min_lat: String(bounds.min_lat),
    min_lon: String(bounds.min_lon),
    max_lat: String(bounds.max_lat),
    max_lon: String(bounds.max_lon),
    hour_offset: String(hourOffset),
    load_lb: String(loadLb),
  });
  const resp = await fetch(`/api/heatmap?${params.toString()}`);
  return readJson<HeatmapResponse>(resp);
}
