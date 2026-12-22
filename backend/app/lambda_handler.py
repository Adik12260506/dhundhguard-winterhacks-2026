"""AWS Lambda ASGI entrypoint for the existing DHUNDHGUARD FastAPI application."""

from mangum import Mangum

from app.main import app

# lifespan="off" avoids running ASGI lifespan startup/shutdown hooks on every Lambda invocation.
handler = Mangum(app, lifespan="off")
