"""Vercel serverless entry point for the Django API.

Vercel's Python runtime serves the WSGI callable named `app`. The
Django project lives in ../backend; this shim puts it on sys.path and
exposes the application. All /api/* requests are rewritten here by
vercel.json.
"""
import os
import sys

sys.path.insert(0, os.path.join(os.path.dirname(__file__), '..', 'backend'))
os.environ.setdefault('DJANGO_SETTINGS_MODULE', 'config.settings')

from django.core.wsgi import get_wsgi_application  # noqa: E402

app = get_wsgi_application()
