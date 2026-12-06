import { useEffect, useRef } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import type { HeatmapCell, PlanResponse, RouteOption } from '../types';
import { RISK_COLORS, ROUTE_COLORS } from '../types';

interface Props {
  plan: PlanResponse | null;
  selectedRouteId: number | null;
  onSelectRoute: (id: number) => void;
  heatmapCells: HeatmapCell[] | null;
  heatmapVisible: boolean;
  onBoundsChange: (bounds: { min_lat: number; min_lon: number; max_lat: number; max_lon: number }) => void;
}

function checkpointPopup(route: RouteOption, cpIndex: number): string {
  const cp = route.checkpoints[cpIndex];
  const eta = new Date(cp.eta).toLocaleString([], {
    month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit',
  });
  const drivers = cp.drivers.length ? cp.drivers.join(', ') : 'none';
  return `<div class="cp-popup">
    <strong>${route.name} · mile ${cp.distance_miles.toFixed(0)}</strong><br/>
    ETA ${eta}<br/>
    Wind ${cp.wind_mph.toFixed(0)} mph · Rain ${cp.rain_in_hr.toFixed(2)} in/hr · Snow ${cp.snow_in_hr.toFixed(2)} in/hr<br/>
    Risk <strong>${cp.risk}</strong> (drivers: ${drivers})
  </div>`;
}

export default function MapView({ plan, selectedRouteId, onSelectRoute, heatmapCells, heatmapVisible, onBoundsChange }: Props) {
  const mapRef = useRef<L.Map | null>(null);
  const layersRef = useRef<L.LayerGroup | null>(null);
  const heatRef = useRef<L.LayerGroup | null>(null);
  const boundsCbRef = useRef(onBoundsChange);
  boundsCbRef.current = onBoundsChange;

  useEffect(() => {
    if (mapRef.current) return;
    const map = L.map('map', { zoomControl: true }).setView([39.5, -98.35], 5);
    L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
      attribution: '&copy; OpenStreetMap contributors',
      maxZoom: 18,
    }).addTo(map);
    layersRef.current = L.layerGroup().addTo(map);
    heatRef.current = L.layerGroup().addTo(map);
    const report = () => {
      const b = map.getBounds();
      boundsCbRef.current({
        min_lat: b.getSouth(), min_lon: b.getWest(),
        max_lat: b.getNorth(), max_lon: b.getEast(),
      });
    };
    map.on('moveend', report);
    report();
    mapRef.current = map;
  }, []);

  useEffect(() => {
    const map = mapRef.current;
    const group = layersRef.current;
    if (!map || !group) return;
    group.clearLayers();
    if (!plan) return;

    const allPoints: L.LatLngExpression[] = [];
    for (const route of plan.routes) {
      const selected = route.id === selectedRouteId;
      const latlngs = route.geometry as L.LatLngExpression[];
      allPoints.push(...latlngs);

      // Base line in the route colour; the selected route gets risk
      // coloured segments on top, one per checkpoint leg.
      const base = L.polyline(latlngs, {
        color: ROUTE_COLORS[route.id % ROUTE_COLORS.length],
        weight: selected ? 3 : 5,
        opacity: selected ? 0.35 : 0.75,
      }).addTo(group);
      base.on('click', () => onSelectRoute(route.id));
      base.bindTooltip(`${route.name}${route.recommended ? ' (recommended)' : ''}`, { sticky: true });

      if (selected) {
        const cps = route.checkpoints;
        for (let i = 0; i < cps.length; i++) {
          const from = cps[i];
          const to = cps[i + 1];
          const startIdx = nearestIndex(route.geometry, from.lat, from.lon);
          const endIdx = to ? nearestIndex(route.geometry, to.lat, to.lon) : route.geometry.length - 1;
          const slice = route.geometry.slice(Math.min(startIdx, endIdx), Math.max(startIdx, endIdx) + 1);
          if (slice.length > 1) {
            L.polyline(slice as L.LatLngExpression[], {
              color: RISK_COLORS[from.risk],
              weight: 7,
              opacity: 0.9,
            }).addTo(group);
          }
        }
        cps.forEach((cp, i) => {
          const marker = L.circleMarker([cp.lat, cp.lon], {
            radius: 6,
            color: '#111827',
            weight: 1.5,
            fillColor: RISK_COLORS[cp.risk],
            fillOpacity: 0.95,
          }).addTo(group);
          marker.bindPopup(checkpointPopup(route, i));
        });
      }
    }

    const originIcon = L.divIcon({ className: 'pin pin-origin', html: 'A', iconSize: [26, 26] });
    const destIcon = L.divIcon({ className: 'pin pin-dest', html: 'B', iconSize: [26, 26] });
    L.marker([plan.origin.lat, plan.origin.lon], { icon: originIcon }).addTo(group)
      .bindTooltip(plan.origin.label);
    L.marker([plan.destination.lat, plan.destination.lon], { icon: destIcon }).addTo(group)
      .bindTooltip(plan.destination.label);

    if (allPoints.length) {
      map.fitBounds(L.latLngBounds(allPoints), { padding: [40, 40] });
    }
  }, [plan, selectedRouteId, onSelectRoute]);

  useEffect(() => {
    const group = heatRef.current;
    if (!group) return;
    group.clearLayers();
    if (!heatmapVisible || !heatmapCells?.length) return;
    // Cell size from neighbour spacing so rectangles tile the corridor.
    const lats = [...new Set(heatmapCells.map((c) => c.lat))].sort((a, b) => a - b);
    const lons = [...new Set(heatmapCells.map((c) => c.lon))].sort((a, b) => a - b);
    const dLat = lats.length > 1 ? (lats[1] - lats[0]) / 2 : 0.25;
    const dLon = lons.length > 1 ? (lons[1] - lons[0]) / 2 : 0.25;
    for (const cell of heatmapCells) {
      L.rectangle(
        [[cell.lat - dLat, cell.lon - dLon], [cell.lat + dLat, cell.lon + dLon]],
        {
          color: RISK_COLORS[cell.risk],
          weight: 0,
          fillColor: RISK_COLORS[cell.risk],
          // Low cells stay faintly visible so the corridor coverage and
          // slider movement read clearly; worse cells get stronger.
          fillOpacity: cell.score === 0 ? 0.07 : 0.18 + cell.score * 0.13,
          interactive: false,
        },
      ).addTo(group);
    }
  }, [heatmapCells, heatmapVisible]);

  return <div id="map" className="map" />;
}

function nearestIndex(geometry: [number, number][], lat: number, lon: number): number {
  let best = 0;
  let bestDist = Infinity;
  for (let i = 0; i < geometry.length; i++) {
    const d = (geometry[i][0] - lat) ** 2 + (geometry[i][1] - lon) ** 2;
    if (d < bestDist) {
      bestDist = d;
      best = i;
    }
  }
  return best;
}
