"""Weather risk classification, implementing the assessment rules exactly.

Thresholds (from the assessment brief):

    Condition   Low        Moderate    High        Severe      No Travel
    Wind        <25 mph    25-34       35-44       45-54       >=55 mph
    Rain        <0.10      0.10-0.25   0.25-0.50   0.50-1.00   >1.00 in/hr
    Snow        <0.5       0.5-1.0     1.0-2.0     2.0-3.0     >3.0 in/hr

Load rules:
    * >=55 mph wind            -> No Travel for any load
    * 45-54 mph + >30,000 lb   -> No Travel
    * 35-44 mph + >40,000 lb   -> Severe

A checkpoint's risk is the worst of its wind, rain and snow levels after
the load rules are applied to the wind level. Numeric scores (Low=0 ...
No Travel=4) feed the distance-weighted average risk used in route
recommendation.
"""

LEVELS = ['Low', 'Moderate', 'High', 'Severe', 'No Travel']
SCORE = {name: i for i, name in enumerate(LEVELS)}


def _band(value, thresholds):
    """thresholds: ascending lower bounds for Moderate, High, Severe, No Travel."""
    level = 0
    for bound in thresholds:
        if value >= bound:
            level += 1
    return level


def wind_level(wind_mph, load_lb):
    level = _band(wind_mph, [25, 35, 45, 55])
    # Load rules only ever raise the wind level.
    if 45 <= wind_mph < 55 and load_lb > 30_000:
        level = max(level, SCORE['No Travel'])
    elif 35 <= wind_mph < 45 and load_lb > 40_000:
        level = max(level, SCORE['Severe'])
    return level


def rain_level(rain_in_hr):
    # Severe band ends at 1.00 inclusive; strictly above is No Travel.
    if rain_in_hr > 1.00:
        return SCORE['No Travel']
    return _band(rain_in_hr, [0.10, 0.25, 0.50])


def snow_level(snow_in_hr):
    if snow_in_hr > 3.0:
        return SCORE['No Travel']
    return _band(snow_in_hr, [0.5, 1.0, 2.0])


def classify(wind_mph, rain_in_hr, snow_in_hr, load_lb):
    """Return (level_name, score, drivers) for one checkpoint's weather."""
    parts = {
        'wind': wind_level(wind_mph, load_lb),
        'rain': rain_level(rain_in_hr),
        'snow': snow_level(snow_in_hr),
    }
    score = max(parts.values())
    drivers = [name for name, lvl in parts.items() if lvl == score and score > 0]
    return LEVELS[score], score, drivers


def recommendation_key(summary):
    """Lexicographic route ranking from the brief.

    Prefer fewest Severe miles, then fewest High miles, then lowest
    average risk, then shortest travel time. No Travel miles rank ahead
    of Severe miles because No Travel is strictly worse than Severe; a
    route the brief says not to travel cannot win on Severe miles alone.
    """
    return (
        summary['miles_by_level'].get('No Travel', 0.0),
        summary['miles_by_level'].get('Severe', 0.0),
        summary['miles_by_level'].get('High', 0.0),
        summary['average_risk'],
        summary['duration_minutes'],
    )
