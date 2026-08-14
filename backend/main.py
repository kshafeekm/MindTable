"""
MindTable Backend - FastAPI Application
"""

import os
import sys
from contextlib import asynccontextmanager

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from config import Config
from api import graph_router, simulation_router, report_router
from api.debate import debate_router


@asynccontextmanager
async def lifespan(app: FastAPI):
    """Application startup and shutdown events"""
    # Startup
    errors = Config.validate()
    if errors:
        print("Configuration errors:")
        for err in errors:
            print(f"  - {err}")
        print("\nPlease check the .env file configuration")
        sys.exit(1)

    print("=" * 50)
    print("MindTable Backend starting...")
    print("=" * 50)

    yield

    # Shutdown
    print("MindTable Backend shutting down...")


def create_app() -> FastAPI:
    """Create and configure the FastAPI application"""
    app = FastAPI(
        title="MindTable API",
        description="AI-powered multi-agent simulation engine",
        version="0.1.0",
        lifespan=lifespan,
    )

    app.add_middleware(
        CORSMiddleware,
        allow_origins=Config.CORS_ORIGINS,
        allow_credentials=True,
        allow_methods=["*"],
        allow_headers=["*"],
    )

    # Mount routers
    # Core debate API (new MindTable flow)
    app.include_router(debate_router, prefix="/api/debate", tags=["Debate"])

    # Legacy simulation APIs (for public opinion check feature)
    app.include_router(graph_router, prefix="/api/graph", tags=["Graph"])
    app.include_router(simulation_router, prefix="/api/simulation", tags=["Simulation"])
    app.include_router(report_router, prefix="/api/report", tags=["Report"])

    # Health check
    @app.get("/health")
    async def health_check():
        return {"status": "ok", "service": "MindTable Backend"}

    return app


app = create_app()

if __name__ == "__main__":
    import uvicorn

    host = os.environ.get("HOST", "0.0.0.0")
    port = int(os.environ.get("PORT", 5001))
    uvicorn.run("main:app", host=host, port=port, reload=True)
