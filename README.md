# Weather-Aware Truck Routing

A React + Django web app that helps a truck driver choose the safest
route based on weather, load weight, and travel time. Built for the
Spotter full-stack assessment.

**Live app:** https://weather-aware-truck-routing-liard-psi.vercel.app

## What it does

Enter an origin, destination, departure date/time, and load weight.
The app:

1. Generates **3 route options** with the OSRM routing API (when OSRM
   returns fewer than three alternatives, extra corridors are generated
   via an offset waypoint and screened for out-and-back spurs).
2. Places **weather checkpoints every 10 / 25 / 50 miles** (your
   choice) and samples the forecast at the truck's **estimated arrival
   time at each checkpoint**, derived from OSRM step durations — not
   at departure time.
3. Classifies each checkpoint with the assessment's **risk rules**
   (wind / rain / snow bands plus the three load rules).
4. **Recommends the best route**: fewest No Travel miles, then fewest
   Severe miles, fewest High miles, lowest distance-weighted average
   risk, then shortest travel time. (No Travel ranks ahead of Severe
   because it is strictly worse; a route the brief says not to travel
   cannot win on Severe miles alone.)
5. Shows all routes, checkpoints, risk levels, ETAs and summaries on
   an interactive map, with the selected route coloured by leg risk.
6. Renders a **weather-risk heatmap** over the map corridor with a
   **0–48 hour forecast slider**; cells use the same risk and load
   rules as the checkpoints.

## Risk rules (implemented exactly as specified)

| Condition | Low | Moderate | High | Severe | No Travel |
|---|---|---|---|---|---|
| Wind | <25 mph | 25–34 | 35–44 | 45–54 | ≥55 mph |
| Rain | <0.10 | 0.10–0.25 | 0.25–0.50 | 0.50–1.00 | >1.00 in/hr |
| Snow | <0.5 | 0.5–1.0 | 1.0–2.0 | 2.0–3.0 | >3.0 in/hr |

Load rules: ≥55 mph → No Travel for any load; 45–54 mph with
>30,000 lb → No Travel; 35–44 mph with >40,000 lb → Severe. A
checkpoint's risk is the worst of its wind, rain and snow levels after
the load rules adjust the wind level. Each route leg inherits the risk
of the checkpoint at its start; miles per level and the
distance-weighted average risk come from those legs.

## Architecture

```
frontend/   React + TypeScript + Vite, Leaflet map
backend/    Django JSON API (stateless, no database writes)
api/        Vercel serverless entry point wrapping the Django app
```

- `POST /api/plan` — geocode (Nominatim) → 3 routes (OSRM) →
  checkpoints with ETAs → weather per checkpoint at ETA (Open-Meteo
  hourly, wind in mph, precipitation/snowfall converted to in/hr) →
  risk classification → recommendation.
- `GET /api/heatmap` — 9×12 risk grid over a bounding box at
  now + 0–48h, scored with the same rules and load.
- Third-party responses are cached in memory (geocoding 1h, weather
  15min) so slider moves and re-plans stay fast.

All three external APIs are free and need no keys.

## Run locally

```bash
# Backend (terminal 1)
cd backend
pip install -r ../requirements.txt
python manage.py runserver          # http://127.0.0.1:8000

# Frontend (terminal 2)
cd frontend
npm install
npm run dev                          # http://localhost:5173 (proxies /api)
```

## Tests

```bash
cd backend && python manage.py test routing
```

Ten tests cover the risk band boundaries, the load rules, the
recommendation ordering, checkpoint spacing/ETAs, and weather-hour
sampling.

## Deployment

One Vercel project serves both tiers: the Vite build as static output
and the Django app as a Python serverless function under `/api/*`
(see `vercel.json`). The same Django project runs unchanged locally
with `runserver`.

## Notes and limits

- Weather is sampled at the forecast hour containing each ETA
  (Open-Meteo hourly resolution); departures beyond the 7-day forecast
  window clamp to the last forecast hour.
- Checkpoint ETAs assume OSRM driving pace with no stops; a real
  deployment would add rest-break and traffic models.
- Risk uses sustained wind speed (the brief's thresholds), not gusts.
