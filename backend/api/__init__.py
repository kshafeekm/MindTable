"""
MindTable API Routers
"""

from fastapi import APIRouter

graph_router = APIRouter()
simulation_router = APIRouter()
report_router = APIRouter()

# Legacy APIs - disabled for now (require Zep + old service dependencies)
# These will be re-enabled when Public Opinion feature is implemented
# from api import graph  # noqa: F401, E402
# from api import simulation  # noqa: F401, E402
# from api import report  # noqa: F401, E402

# Stub endpoints for legacy routes
@graph_router.get("/status")
async def graph_status():
    return {"success": True, "message": "Graph API - available when Public Opinion feature is enabled"}

@simulation_router.get("/status")
async def simulation_status():
    return {"success": True, "message": "Simulation API - available when Public Opinion feature is enabled"}

@report_router.get("/status")
async def report_status():
    return {"success": True, "message": "Report API - available when Public Opinion feature is enabled"}
