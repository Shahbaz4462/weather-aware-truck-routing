"""JSON API: route planning with weather risk, corridor heatmap, health."""
import json
from datetime import datetime, timedelta, timezone

from django.http import JsonResponse
from django.views.decorators.csrf import csrf_exempt
from django.views.decorators.http import require_GET, require_POST

from . import risk, services

VALID_INTERVALS = (10, 25, 50)


def _route_summary(checkpoints, total_miles, total_seconds, departure):
    """Per-level miles + distance-weighted average risk for one route.

    Each leg between consecutive checkpoints inherits the risk of the
    checkpoint at its start (the weather the truck drives into).
    """
    miles_by_level = {name: 0.0 for name in risk.LEVELS}
    weighted = 0.0
    for i, cp in enumerate(checkpoints):
        if i + 1 < len(checkpoints):
            leg = checkpoints[i + 1]['distance_miles'] - cp['distance_miles']
        else:
            leg = max(0.0, total_miles - cp['distance_miles'])
        miles_by_level[cp['risk']] += leg
        weighted += leg * cp['score']
    return {
        'distance_miles': round(total_miles, 1),
        'duration_minutes': round(total_seconds / 60),
        'eta': (departure + timedelta(seconds=total_seconds)).isoformat(),
        'miles_by_level': {k: round(v, 1) for k, v in miles_by_level.items()},
        'average_risk': round(weighted / total_miles, 3) if total_miles else 0.0,
        'worst_level': max(checkpoints, key=lambda c: c['score'])['risk'] if checkpoints else 'Low',
    }


@csrf_exempt
@require_POST
def plan(request):
    try:
        body = json.loads(request.body or b'{}')
    except json.JSONDecodeError:
        return JsonResponse({'error': 'Request body must be JSON.'}, status=400)

    origin_text = body.get('origin', '')
    destination_text = body.get('destination', '')
    try:
        load_lb = float(body.get('load_lb', 0))
    except (TypeError, ValueError):
        return JsonResponse({'error': 'load_lb must be a number.'}, status=400)
    interval = body.get('interval_miles', 25)
    if interval not in VALID_INTERVALS:
        return JsonResponse({'error': 'interval_miles must be one of 10, 25, 50.'}, status=400)
    try:
        departure = services.parse_departure(body.get('departure'))
    except ValueError:
        return JsonResponse({'error': 'departure must be an ISO datetime.'}, status=400)

    origin = services.geocode(origin_text)
    if not origin:
        return JsonResponse({'error': f'Could not find origin "{origin_text}".'}, status=400)
    destination = services.geocode(destination_text)
    if not destination:
        return JsonResponse({'error': f'Could not find destination "{destination_text}".'}, status=400)

    try:
        routes = services.fetch_routes(origin[:2], destination[:2])
    except Exception as exc:
        return JsonResponse({'error': f'Routing failed: {exc}'}, status=502)

    # Build checkpoints for every route first, then fetch all weather in
    # as few Open-Meteo calls as possible (one multi-point call per route).
    prepared = []
    for route in routes:
        checkpoints, total_miles, total_seconds = services.build_checkpoints(
            route, departure, interval
        )
        prepared.append((route, checkpoints, total_miles, total_seconds))

    route_payloads = []
    for idx, (route, checkpoints, total_miles, total_seconds) in enumerate(prepared):
        points = [(c['lat'], c['lon']) for c in checkpoints]
        try:
            weather_rows = services._weather_for_points(points)
        except Exception as exc:
            return JsonResponse({'error': f'Weather service failed: {exc}'}, status=502)
        for cp, rows in zip(checkpoints, weather_rows):
            wind, rain, snow = services.weather_at(rows, cp['eta'])
            level, score, drivers = risk.classify(wind, rain, snow, load_lb)
            cp.update(
                {
                    'eta': cp['eta'].isoformat(),
                    'wind_mph': round(wind, 1),
                    'rain_in_hr': round(rain, 3),
                    'snow_in_hr': round(snow, 3),
                    'risk': level,
                    'score': score,
                    'drivers': drivers,
                }
            )
        summary = _route_summary(checkpoints, total_miles, total_seconds, departure)
        route_payloads.append(
            {
                'id': idx,
                'name': f'Route {chr(65 + idx)}',
                'geometry': [[c[1], c[0]] for c in route['geometry']['coordinates']],
                'checkpoints': checkpoints,
                'summary': summary,
            }
        )

    recommended = min(route_payloads, key=lambda r: risk.recommendation_key(r['summary']))
    for payload in route_payloads:
        payload['recommended'] = payload['id'] == recommended['id']

    return JsonResponse(
        {
            'origin': {'label': origin[2], 'lat': origin[0], 'lon': origin[1]},
            'destination': {'label': destination[2], 'lat': destination[0], 'lon': destination[1]},
            'departure': departure.isoformat(),
            'load_lb': load_lb,
            'interval_miles': interval,
            'routes': route_payloads,
            'recommended_route_id': recommended['id'],
            'recommendation_reason': _recommendation_reason(recommended, route_payloads),
        }
    )


def _recommendation_reason(recommended, routes):
    s = recommended['summary']
    parts = [
        f"{recommended['name']} is recommended: "
        f"{s['miles_by_level']['No Travel']:.0f} No Travel miles, "
        f"{s['miles_by_level']['Severe']:.0f} Severe miles and "
        f"{s['miles_by_level']['High']:.0f} High miles, "
        f"average risk {s['average_risk']:.2f}, "
        f"{s['duration_minutes'] // 60}h {s['duration_minutes'] % 60:02d}m driving."
    ]
    others = [r for r in routes if r['id'] != recommended['id']]
    if others:
        worst = max(others, key=lambda r: risk.recommendation_key(r['summary']))
        ws = worst['summary']
        parts.append(
            f"By comparison {worst['name']} has "
            f"{ws['miles_by_level']['No Travel']:.0f} No Travel and "
            f"{ws['miles_by_level']['Severe']:.0f} Severe miles."
        )
    return ' '.join(parts)


@require_GET
def heatmap(request):
    """Weather-risk grid over a bounding box at now + hour_offset (0-48)."""
    try:
        min_lat = float(request.GET['min_lat'])
        min_lon = float(request.GET['min_lon'])
        max_lat = float(request.GET['max_lat'])
        max_lon = float(request.GET['max_lon'])
        hour_offset = int(request.GET.get('hour_offset', 0))
        load_lb = float(request.GET.get('load_lb', 0))
    except (KeyError, TypeError, ValueError):
        return JsonResponse({'error': 'min_lat, min_lon, max_lat, max_lon are required numbers.'}, status=400)
    hour_offset = max(0, min(48, hour_offset))

    rows_n, cols_n = 9, 12
    points = []
    for r in range(rows_n):
        lat = min_lat + (max_lat - min_lat) * (r / (rows_n - 1))
        for c in range(cols_n):
            lon = min_lon + (max_lon - min_lon) * (c / (cols_n - 1))
            points.append((round(lat, 4), round(lon, 4)))

    try:
        weather_rows = services._weather_for_points(points)
    except Exception as exc:
        return JsonResponse({'error': f'Weather service failed: {exc}'}, status=502)

    when = datetime.now(timezone.utc) + timedelta(hours=hour_offset)
    cells = []
    for (lat, lon), rows in zip(points, weather_rows):
        wind, rain, snow = services.weather_at(rows, when)
        level, score, _ = risk.classify(wind, rain, snow, load_lb)
        cells.append(
            {
                'lat': lat,
                'lon': lon,
                'risk': level,
                'score': score,
                'wind_mph': round(wind, 1),
                'rain_in_hr': round(rain, 3),
                'snow_in_hr': round(snow, 3),
            }
        )
    return JsonResponse(
        {
            'valid_at': when.isoformat(),
            'hour_offset': hour_offset,
            'grid': {'rows': rows_n, 'cols': cols_n},
            'cells': cells,
        }
    )


@require_GET
def health(request):
    return JsonResponse({'status': 'ok'})
