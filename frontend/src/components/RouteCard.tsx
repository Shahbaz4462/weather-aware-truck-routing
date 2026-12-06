import type { RouteOption } from '../types';
import { RISK_COLORS, ROUTE_COLORS } from '../types';

interface Props {
  route: RouteOption;
  selected: boolean;
  onSelect: (id: number) => void;
}

function fmtDuration(minutes: number): string {
  return `${Math.floor(minutes / 60)}h ${String(minutes % 60).padStart(2, '0')}m`;
}

function fmtEta(iso: string): string {
  return new Date(iso).toLocaleString([], {
    month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit',
  });
}

export default function RouteCard({ route, selected, onSelect }: Props) {
  const s = route.summary;
  const total = s.distance_miles || 1;
  const levels = ['Low', 'Moderate', 'High', 'Severe', 'No Travel'] as const;
  return (
    <button
      type="button"
      className={`route-card${selected ? ' selected' : ''}`}
      onClick={() => onSelect(route.id)}
    >
      <div className="route-card-head">
        <span className="route-dot" style={{ background: ROUTE_COLORS[route.id % ROUTE_COLORS.length] }} />
        <strong>{route.name}</strong>
        {route.recommended && <span className="badge">Recommended</span>}
        <span className="route-eta">ETA {fmtEta(s.eta)}</span>
      </div>
      <div className="route-stats">
        <span>{s.distance_miles.toFixed(0)} mi</span>
        <span>{fmtDuration(s.duration_minutes)}</span>
        <span>avg risk {s.average_risk.toFixed(2)}</span>
        <span>worst: {s.worst_level}</span>
      </div>
      <div className="risk-bar" title="Miles by risk level">
        {levels.map((level) => {
          const miles = s.miles_by_level[level];
          if (!miles) return null;
          return (
            <div
              key={level}
              className="risk-bar-seg"
              style={{ width: `${(miles / total) * 100}%`, background: RISK_COLORS[level] }}
              title={`${level}: ${miles.toFixed(0)} mi`}
            />
          );
        })}
      </div>
      <div className="risk-miles">
        {levels.filter((l) => s.miles_by_level[l] > 0).map((level) => (
          <span key={level}>
            <i style={{ background: RISK_COLORS[level] }} />
            {level} {s.miles_by_level[level].toFixed(0)} mi
          </span>
        ))}
      </div>
    </button>
  );
}
