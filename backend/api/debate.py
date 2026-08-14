"""
Debate API - MindTable time-based simulation endpoints
"""

import os
import tempfile
from pathlib import Path
from typing import List, Optional, Dict

from fastapi import APIRouter, File, UploadFile
from pydantic import BaseModel, Field

from services.debate_engine import (
    DebateEngine,
    ENV_DEFAULTS,
    VALID_ENVIRONMENTS,
    calculate_meetings,
)
from services.model_registry import ModelRegistry
from utils.file_parser import FileParser

debate_router = APIRouter()
engine = DebateEngine()


# ── Request Models ──

class SuggestAgentsRequest(BaseModel):
    user_role: str
    environment: str = 'boardroom'
    session_mode: str = 'debate'
    topic: str
    available_roles: List[str] = []
    documents: str = ''


class CreateSessionRequest(BaseModel):
    user_role: str
    environment: str = 'boardroom'
    session_mode: str = 'debate'
    topic: str
    agents: List[dict]
    documents: str = ''
    schedule: Optional[Dict] = None


class UserMessageRequest(BaseModel):
    content: str = Field(..., min_length=1, max_length=8000)


class InjectEventRequest(BaseModel):
    event: str = Field(..., min_length=1, max_length=2000)


# ── Endpoints ──

@debate_router.get("/env-defaults")
async def get_environment_defaults():
    """Get default simulation schedules for all environments"""
    return {"success": True, "data": ENV_DEFAULTS}


@debate_router.get("/env-defaults/{environment}")
async def get_environment_default(environment: str):
    """Get default schedule for a specific environment"""
    defaults = ENV_DEFAULTS.get(environment, ENV_DEFAULTS['custom'])
    return {"success": True, "data": defaults}


@debate_router.get("/models")
async def get_available_models():
    """Get all available LLM models for per-agent assignment"""
    models = ModelRegistry.get_available_models()
    return {"success": True, "data": models}


@debate_router.post("/parse-documents")
async def parse_documents(files: List[UploadFile] = File(...)):
    """Extract text from uploaded PDF, Markdown, or TXT files."""
    if not files:
        return {"success": False, "error": "No files uploaded"}

    texts = []
    filenames = []
    for upload in files[:8]:
        filename = upload.filename or "document.txt"
        suffix = Path(filename).suffix.lower() or ".txt"
        if suffix not in FileParser.SUPPORTED_EXTENSIONS:
            return {"success": False, "error": f"Unsupported file type: {filename}"}

        tmp_path = None
        try:
            with tempfile.NamedTemporaryFile(delete=False, suffix=suffix) as tmp:
                tmp.write(await upload.read())
                tmp_path = tmp.name
            extracted = FileParser.extract_text(tmp_path)
            texts.append(f"=== {filename} ===\n{extracted}")
            filenames.append(filename)
        except Exception as e:
            return {"success": False, "error": f"Failed to parse {filename}: {e}"}
        finally:
            if tmp_path and os.path.exists(tmp_path):
                os.unlink(tmp_path)

    combined = "\n\n".join(texts)
    return {
        "success": True,
        "data": {
            "text": combined[:15000],
            "filenames": filenames,
            "truncated": len(combined) > 15000,
        },
    }


@debate_router.post("/suggest-agents")
async def suggest_agents(req: SuggestAgentsRequest):
    """AI suggests who should be in the room"""
    environment = req.environment if req.environment in VALID_ENVIRONMENTS else 'custom'
    agents = engine.suggest_agents(
        user_role=req.user_role, environment=environment,
        session_mode=req.session_mode, topic=req.topic,
        available_roles=req.available_roles, documents=req.documents,
    )
    return {"success": True, "data": agents}


@debate_router.post("/create")
async def create_session(req: CreateSessionRequest):
    """Create a new simulation session"""
    if len(req.agents) < 2:
        return {"success": False, "error": "At least 2 participants are required"}
    if not req.user_role.strip() or not req.topic.strip():
        return {"success": False, "error": "user_role and topic are required"}

    schedule = req.schedule or {}
    duration = schedule.get('duration', '1 month')
    frequency = schedule.get('frequency', 'Weekly')
    environment = req.environment if req.environment in VALID_ENVIRONMENTS else 'custom'

    session_id = engine.create_session(
        user_role=req.user_role, environment=environment,
        session_mode=req.session_mode, topic=req.topic,
        agents=req.agents, documents=req.documents,
        simulate_duration=duration,
        meeting_frequency=frequency,
    )
    return {
        "success": True,
        "data": {
            "session_id": session_id,
            "total_meetings": calculate_meetings(duration, frequency),
            "simulate_duration": duration,
            "meeting_frequency": frequency,
        },
    }


@debate_router.get("/{session_id}")
async def get_session(session_id: str):
    """Get full session data"""
    session = engine.get_session(session_id)
    if not session:
        return {"success": False, "error": "Session not found"}
    return {"success": True, "data": session}


@debate_router.post("/{session_id}/meeting")
async def run_meeting(session_id: str):
    """Run a full meeting session with multiple exchanges"""
    try:
        result = engine.run_meeting(session_id)
        return {"success": True, "data": result}
    except ValueError as e:
        return {"success": False, "error": str(e)}


@debate_router.post("/{session_id}/round")
async def run_round(session_id: str):
    """Alias for /meeting — backward compatible"""
    try:
        result = engine.run_meeting(session_id)
        return {"success": True, "data": result}
    except ValueError as e:
        return {"success": False, "error": str(e)}


@debate_router.post("/{session_id}/message")
async def user_message(session_id: str, req: UserMessageRequest):
    """User interjects; one or two agents reply in character."""
    try:
        result = engine.add_user_message(session_id, req.content.strip(), generate_replies=True)
        return {"success": True, "data": result}
    except ValueError as e:
        return {"success": False, "error": str(e)}


@debate_router.post("/{session_id}/inject-event")
async def inject_event(session_id: str, req: InjectEventRequest):
    """Inject an external event between meetings"""
    try:
        result = engine.inject_event(session_id, req.event.strip())
        return {"success": True, "data": result}
    except ValueError as e:
        return {"success": False, "error": str(e)}


@debate_router.post("/{session_id}/summary")
async def generate_summary(session_id: str):
    """Generate decision summary from the full simulation"""
    try:
        summary = engine.generate_summary(session_id)
        return {"success": True, "data": summary}
    except Exception as e:
        return {"success": False, "error": str(e)}


@debate_router.post("/{session_id}/report")
async def generate_report(session_id: str):
    """Generate full markdown report from the simulation"""
    try:
        report = engine.generate_report(session_id)
        return {"success": True, "data": report}
    except Exception as e:
        return {"success": False, "error": str(e)}
