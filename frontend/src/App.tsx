import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import MapView from './components/MapView';
import RouteCard from './components/RouteCard';
import CheckpointTable from './components/CheckpointTable';
import { fetchHeatmap, fetchPlan, type HeatmapBounds } from './api';
import type { HeatmapCell, PlanResponse } from './types';
import { RISK_COLORS } from './types';

const PRESETS = [
  { label: 'Chicago → St. Louis', origin: 'Chicago, IL', destination: 'St. Louis, MO' },
  { label: 'Denver → Kansas City', origin: 'Denver, CO', destination: 'Kansas City, MO' },
  { label: 'Atlanta → Nashville', origin: 'Atlanta, GA', destination: 'Nashville, TN' },
  { label: 'Dallas → Houston', origin: 'Dallas, TX', destination: 'Houston, TX' },
];

function defaultDeparture(): string {
  const d = new Date(Date.now() + 2 * 3600_000);
  d.setMinutes(0, 0, 0);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:00`;
}

export default function App() {
  const [origin, setOrigin] = useState('Chicago, IL');
  const [destination, setDestination] = useState('St. Louis, MO');
  const [departure, setDeparture] = useState(defaultDeparture());
  const [loadLb, setLoadLb] = useState(42000);
  const [intervalMiles, setIntervalMiles] = useState(25);
  const [plan, setPlan] = useState<PlanResponse | null>(null);
  const [selectedRouteId, setSelectedRouteId] = useState<number | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [heatmapVisible, setHeatmapVisible] = useState(true);
  const [hourOffset, setHourOffset] = useState(0);
  const [heatmapCells, setHeatmapCells] = useState<HeatmapCell[] | null>(null);
  const [heatmapValidAt, setHeatmapValidAt] = useState<string | null>(null);
  const [heatmapLoading, setHeatmapLoading] = useState(false);
  const boundsRef = useRef<HeatmapBounds | null>(null);
  const heatTimer = useRef<number | null>(null);

  const selectedRoute = useMemo(
    () => plan?.routes.find((r) => r.id === selectedRouteId) ?? null,
    [plan, selectedRouteId],
  );

  const loadHeatmap = useCallback(async () => {
    const bounds = boundsRef.current;
    if (!bounds) return;
    setHeatmapLoading(true);
    try {
      const data = await fetchHeatmap(bounds, hourOffset, loadLb);
      setHeatmapCells(data.cells);
      setHeatmapValidAt(data.valid_at);
    } catch {
      setHeatmapCells(null);
    } finally {
      setHeatmapLoading(false);
    }
  }, [hourOffset, loadLb]);

  // Debounce heatmap refreshes while the slider or map moves.
  useEffect(() => {
    if (!heatmapVisible) return;
    if (heatTimer.current) window.clearTimeout(heatTimer.current);
    heatTimer.current = window.setTimeout(() => void loadHeatmap(), 350);
    return () => {
      if (heatTimer.current) window.clearTimeout(heatTimer.current);
    };
  }, [loadHeatmap, heatmapVisible]);

  const onBoundsChange = useCallback((bounds: HeatmapBounds) => {
    boundsRef.current = bounds;
    if (heatTimer.current) window.clearTimeout(heatTimer.current);
    heatTimer.current = window.setTimeout(() => void loadHeatmap(), 500);
  }, [loadHeatmap]);

  async function handlePlan() {
    setLoading(true);
    setError(null);
    try {
      const data = await fetchPlan({
        origin,
        destination,
        departure: new Date(departure).toISOString(),
        load_lb: loadLb,
        interval_miles: intervalMiles,
      });
      setPlan(data);
      setSelectedRouteId(data.recommended_route_id);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Planning failed.');
    } finally {
      setLoading(false);
    }
  }

  // Plan the default corridor on first load so the map is never empty.
  useEffect(() => {
    void handlePlan();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <div className="layout">
      <aside className="panel">
        <header>
          <h1>Weather-Aware Truck Routing</h1>
          <p className="sub">
            Three route options scored against the weather your truck will
            actually meet, checkpoint by checkpoint.
          </p>
        </header>

        <div className="presets">
          {PRESETS.map((p) => (
            <button
              key={p.label}
              type="button"
              className="preset"
              onClick={() => { setOrigin(p.origin); setDestination(p.destination); }}
            >
              {p.label}
            </button>
          ))}
        </div>

        <form
          onSubmit={(e) => { e.preventDefault(); void handlePlan(); }}
          className="form"
        >
          <label>
            Origin
            <input value={origin} onChange={(e) => setOrigin(e.target.value)} required />
          </label>
          <label>
            Destination
            <input value={destination} onChange={(e) => setDestination(e.target.value)} required />
          </label>
          <label>
            Departure
            <input
              type="datetime-local"
              value={departure}
              onChange={(e) => setDeparture(e.target.value)}
              required
            />
          </label>
          <label>
            Load weight: <strong>{loadLb.toLocaleString()} lb</strong>
            <input
              type="range"
              min={0}
              max={60000}
              step={1000}
              value={loadLb}
              onChange={(e) => setLoadLb(Number(e.target.value))}
            />
            <span className="hint">
              Load rules: 45+ mph wind with over 30,000 lb is No Travel;
              35+ mph with over 40,000 lb is Severe.
            </span>
          </label>
          <label>
            Weather checkpoints every
            <select value={intervalMiles} onChange={(e) => setIntervalMiles(Number(e.target.value))}>
              <option value={10}>10 miles</option>
              <option value={25}>25 miles</option>
              <option value={50}>50 miles</option>
            </select>
          </label>
          <button type="submit" className="primary" disabled={loading}>
            {loading ? 'Planning…' : 'Plan routes'}
          </button>
          {error && <p className="error">{error}</p>}
        </form>

        {plan && (
          <>
            <p className="reason">{plan.recommendation_reason}</p>
            <div className="routes">
              {plan.routes.map((route) => (
                <RouteCard
                  key={route.id}
                  route={route}
                  selected={route.id === selectedRouteId}
                  onSelect={setSelectedRouteId}
                />
              ))}
            </div>
            {selectedRoute && (
              <>
                <h2>{selectedRoute.name} checkpoints</h2>
                <CheckpointTable route={selectedRoute} />
              </>
            )}
          </>
        )}

        <section className="heatmap-controls">
          <h2>Weather heatmap</h2>
          <label className="toggle">
            <input
              type="checkbox"
              checked={heatmapVisible}
              onChange={(e) => setHeatmapVisible(e.target.checked)}
            />
            Show risk heatmap over the map
          </label>
          <label>
            Forecast: <strong>+{hourOffset}h</strong>
            {heatmapValidAt && (
              <span className="hint">
                {' '}({new Date(heatmapValidAt).toLocaleString([], { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })})
              </span>
            )}
            <input
              type="range"
              min={0}
              max={48}
              step={1}
              value={hourOffset}
              onChange={(e) => setHourOffset(Number(e.target.value))}
              disabled={!heatmapVisible}
            />
          </label>
          {heatmapLoading && <p className="hint">Updating heatmap…</p>}
          <div className="legend">
            {(Object.keys(RISK_COLORS) as (keyof typeof RISK_COLORS)[]).map((level) => (
              <span key={level}>
                <i style={{ background: RISK_COLORS[level] }} /> {level}
              </span>
            ))}
          </div>
          <p className="hint">
            Heatmap cells are scored with the same wind/rain/snow and load
            rules as the checkpoints, at the selected forecast hour.
          </p>
        </section>

        <footer>
          <p>
            Routes: OSRM · Weather: Open-Meteo · Geocoding: Nominatim.
            Risk rules and recommendation order follow the assessment brief.
          </p>
        </footer>
      </aside>

      <main className="map-wrap">
        <MapView
          plan={plan}
          selectedRouteId={selectedRouteId}
          onSelectRoute={setSelectedRouteId}
          heatmapCells={heatmapCells}
          heatmapVisible={heatmapVisible}
          onBoundsChange={onBoundsChange}
        />
      </main>
    </div>
  );
}
