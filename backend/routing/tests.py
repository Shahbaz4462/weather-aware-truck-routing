from datetime import datetime, timezone

from django.test import SimpleTestCase

from . import risk, services


class RiskThresholdTests(SimpleTestCase):
    def test_wind_bands(self):
        cases = [
            (10, 'Low'), (24.9, 'Low'), (25, 'Moderate'), (34.9, 'Moderate'),
            (35, 'High'), (44.9, 'High'), (45, 'Severe'), (54.9, 'Severe'),
            (55, 'No Travel'), (80, 'No Travel'),
        ]
        for wind, expected in cases:
            level, _, _ = risk.classify(wind, 0, 0, 0)
            self.assertEqual(level, expected, f'wind={wind}')

    def test_rain_bands(self):
        cases = [
            (0.09, 'Low'), (0.10, 'Moderate'), (0.25, 'High'),
            (0.50, 'Severe'), (1.00, 'Severe'), (1.01, 'No Travel'),
        ]
        for rain, expected in cases:
            level, _, _ = risk.classify(0, rain, 0, 0)
            self.assertEqual(level, expected, f'rain={rain}')

    def test_snow_bands(self):
        cases = [
            (0.4, 'Low'), (0.5, 'Moderate'), (1.0, 'High'),
            (2.0, 'Severe'), (3.0, 'Severe'), (3.1, 'No Travel'),
        ]
        for snow, expected in cases:
            level, _, _ = risk.classify(0, 0, snow, 0)
            self.assertEqual(level, expected, f'snow={snow}')

    def test_load_rules(self):
        # 45-54 mph with >30,000 lb is No Travel.
        self.assertEqual(risk.classify(50, 0, 0, 30_001)[0], 'No Travel')
        self.assertEqual(risk.classify(50, 0, 0, 30_000)[0], 'Severe')
        # 35-44 mph with >40,000 lb is Severe.
        self.assertEqual(risk.classify(40, 0, 0, 40_001)[0], 'Severe')
        self.assertEqual(risk.classify(40, 0, 0, 40_000)[0], 'High')
        # >=55 mph is No Travel at any load, including empty.
        self.assertEqual(risk.classify(55, 0, 0, 0)[0], 'No Travel')

    def test_worst_condition_wins_and_drivers_named(self):
        level, score, drivers = risk.classify(10, 0.6, 0.2, 0)
        self.assertEqual(level, 'Severe')
        self.assertEqual(score, 3)
        self.assertEqual(drivers, ['rain'])


class RecommendationTests(SimpleTestCase):
    def _summary(self, no_travel, severe, high, avg, minutes):
        return {
            'miles_by_level': {'No Travel': no_travel, 'Severe': severe, 'High': high},
            'average_risk': avg,
            'duration_minutes': minutes,
        }

    def test_severe_miles_beat_speed(self):
        safer = self._summary(0, 5, 40, 1.2, 600)
        faster = self._summary(0, 25, 0, 0.8, 400)
        self.assertLess(risk.recommendation_key(safer), risk.recommendation_key(faster))

    def test_no_travel_miles_rank_first(self):
        no_travel = self._summary(10, 0, 0, 0.5, 300)
        severe_only = self._summary(0, 60, 0, 1.5, 700)
        self.assertLess(risk.recommendation_key(severe_only), risk.recommendation_key(no_travel))

    def test_average_risk_then_time_break_ties(self):
        a = self._summary(0, 10, 10, 1.0, 500)
        b = self._summary(0, 10, 10, 1.1, 300)
        c = self._summary(0, 10, 10, 1.0, 400)
        self.assertLess(risk.recommendation_key(a), risk.recommendation_key(b))
        self.assertLess(risk.recommendation_key(c), risk.recommendation_key(a))


class CheckpointTests(SimpleTestCase):
    def _route(self):
        # Straight 2-degree line east from (40, -100); two steps of
        # 1800s each so ETAs are easy to verify.
        coords = [[-100 + i * 0.1, 40.0] for i in range(21)]
        steps = [
            {'distance': 85_000, 'duration': 1800},
            {'distance': 85_000, 'duration': 1800},
        ]
        return {
            'geometry': {'coordinates': coords},
            'distance': 170_000,
            'duration': 3600,
            'legs': [{'steps': steps}],
        }

    def test_checkpoints_every_interval_with_etas(self):
        departure = datetime(2026, 12, 8, 12, 0, tzinfo=timezone.utc)
        checkpoints, total_miles, _ = services.build_checkpoints(self._route(), departure, 25)
        self.assertGreater(total_miles, 100)
        self.assertEqual(checkpoints[0]['distance_miles'], 0.0)
        self.assertEqual(checkpoints[-1]['distance_miles'], round(total_miles, 1))
        gaps = [
            b['distance_miles'] - a['distance_miles']
            for a, b in zip(checkpoints, checkpoints[1:])
        ]
        for gap in gaps[:-1]:
            self.assertAlmostEqual(gap, 25.0, delta=0.2)
        etas = [c['eta'] for c in checkpoints]
        self.assertEqual(etas, sorted(etas))
        self.assertEqual(etas[0], departure)


class WeatherSamplingTests(SimpleTestCase):
    def test_weather_at_picks_containing_hour_and_clamps(self):
        rows = {
            '2026-12-08T12:00': (10.0, 0.0, 0.0),
            '2026-12-08T13:00': (40.0, 0.0, 0.0),
        }
        inside = datetime(2026, 12, 8, 12, 45, tzinfo=timezone.utc)
        after = datetime(2026, 12, 9, 0, 0, tzinfo=timezone.utc)
        self.assertEqual(services.weather_at(rows, inside)[0], 10.0)
        self.assertEqual(services.weather_at(rows, after)[0], 40.0)
