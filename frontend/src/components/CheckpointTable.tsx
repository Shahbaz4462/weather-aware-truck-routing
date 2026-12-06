import type { RouteOption } from '../types';
import { RISK_COLORS } from '../types';

export default function CheckpointTable({ route }: { route: RouteOption }) {
  return (
    <div className="table-wrap">
      <table className="cp-table">
        <thead>
          <tr>
            <th>Mile</th>
            <th>ETA</th>
            <th>Wind</th>
            <th>Rain</th>
            <th>Snow</th>
            <th>Risk</th>
          </tr>
        </thead>
        <tbody>
          {route.checkpoints.map((cp, i) => (
            <tr key={i}>
              <td>{cp.distance_miles.toFixed(0)}</td>
              <td>
                {new Date(cp.eta).toLocaleString([], {
                  month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit',
                })}
              </td>
              <td>{cp.wind_mph.toFixed(0)} mph</td>
              <td>{cp.rain_in_hr.toFixed(2)} in/h</td>
              <td>{cp.snow_in_hr.toFixed(2)} in/h</td>
              <td>
                <span className="risk-chip" style={{ background: RISK_COLORS[cp.risk] }}>
                  {cp.risk}
                </span>
                {cp.drivers.length > 0 && <span className="drivers">{cp.drivers.join(', ')}</span>}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
