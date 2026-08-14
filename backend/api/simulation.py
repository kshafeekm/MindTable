"""
Simulation-related API routes
Step2: Zep entity reading and filtering, OASIS simulation preparation and execution (fully automated)
"""

import os
import json
import csv
import sqlite3
import traceback
import threading
from typing import Optional, List
from datetime import datetime

from fastapi import Query
from fastapi.responses import JSONResponse, FileResponse
from pydantic import BaseModel

from api import simulation_router
from config import Config
from services.zep_entity_reader import ZepEntityReader
from services.oasis_profile_generator import OasisProfileGenerator
from services.simulation_manager import SimulationManager, SimulationStatus
from services.simulation_runner import SimulationRunner, RunnerStatus
from utils.logger import get_logger
from models.project import ProjectManager

logger = get_logger('mindtable.api.simulation')


# Interview prompt optimization prefix
# Adding this prefix prevents Agent from calling tools and replies with text directly
INTERVIEW_PROMPT_PREFIX = "Based on your persona, all past memories and actions, reply directly with text without calling any tools: "


def optimize_interview_prompt(prompt: str) -> str:
    """
    Optimize Interview prompt by adding prefix to prevent Agent from calling tools
    """
    if not prompt:
        return prompt
    if prompt.startswith(INTERVIEW_PROMPT_PREFIX):
        return prompt
    return f"{INTERVIEW_PROMPT_PREFIX}{prompt}"


# ============== Pydantic Request Models ==============

class CreateSimulationRequest(BaseModel):
    project_id: str
    graph_id: Optional[str] = None
    enable_twitter: bool = True
    enable_reddit: bool = True


class PrepareSimulationRequest(BaseModel):
    simulation_id: str
    entity_types: Optional[List[str]] = None
    use_llm_for_profiles: bool = True
    parallel_profile_count: int = 5
    force_regenerate: bool = False


class PrepareStatusRequest(BaseModel):
    task_id: Optional[str] = None
    simulation_id: Optional[str] = None


class StartSimulationRequest(BaseModel):
    simulation_id: str
    platform: str = "parallel"
    max_rounds: Optional[int] = None
    enable_graph_memory_update: bool = False
    force: bool = False


class StopSimulationRequest(BaseModel):
    simulation_id: str


class GenerateProfilesRequest(BaseModel):
    graph_id: str
    entity_types: Optional[List[str]] = None
    use_llm: bool = True
    platform: str = "reddit"


class InterviewRequest(BaseModel):
    simulation_id: str
    agent_id: int
    prompt: str
    platform: Optional[str] = None
    timeout: int = 60


class BatchInterviewRequest(BaseModel):
    simulation_id: str
    interviews: List[dict]
    platform: Optional[str] = None
    timeout: int = 120


class AllInterviewRequest(BaseModel):
    simulation_id: str
    prompt: str
    platform: Optional[str] = None
    timeout: int = 180


class InterviewHistoryRequest(BaseModel):
    simulation_id: str
    platform: Optional[str] = None
    agent_id: Optional[int] = None
    limit: int = 100


class EnvStatusRequest(BaseModel):
    simulation_id: str


class CloseEnvRequest(BaseModel):
    simulation_id: str
    timeout: int = 30


# ============== Entity Reading API ==============

@simulation_router.get('/entities/{graph_id}')
async def get_graph_entities(
    graph_id: str,
    entity_types: str = Query('', description="Comma-separated list of entity types"),
    enrich: str = Query('true', description="Whether to get related edge information")
):
    """
    Get all entities in the graph (filtered)

    Only returns nodes matching predefined entity types (nodes with Labels beyond just Entity)
    """
    try:
        if not Config.ZEP_API_KEY:
            return JSONResponse(
                status_code=500,
                content={"success": False, "error": "ZEP_API_KEY is not configured"}
            )

        entity_types_list = [t.strip() for t in entity_types.split(',') if t.strip()] if entity_types else None
        enrich_bool = enrich.lower() == 'true'

        logger.info(f"Fetching graph entities: graph_id={graph_id}, entity_types={entity_types_list}, enrich={enrich_bool}")

        reader = ZepEntityReader()
        result = reader.filter_defined_entities(
            graph_id=graph_id,
            defined_entity_types=entity_types_list,
            enrich_with_edges=enrich_bool
        )

        return {"success": True, "data": result.to_dict()}

    except Exception as e:
        logger.error(f"Fetching graph entities failed: {str(e)}")
        return JSONResponse(
            status_code=500,
            content={"success": False, "error": str(e), "traceback": traceback.format_exc()}
        )


@simulation_router.get('/entities/{graph_id}/{entity_uuid}')
async def get_entity_detail(graph_id: str, entity_uuid: str):
    """Get detailed information for a single entity"""
    try:
        if not Config.ZEP_API_KEY:
            return JSONResponse(
                status_code=500,
                content={"success": False, "error": "ZEP_API_KEY is not configured"}
            )

        reader = ZepEntityReader()
        entity = reader.get_entity_with_context(graph_id, entity_uuid)

        if not entity:
            return JSONResponse(
                status_code=404,
                content={"success": False, "error": f"Entity not found: {entity_uuid}"}
            )

        return {"success": True, "data": entity.to_dict()}

    except Exception as e:
        logger.error(f"Failed to get entity details: {str(e)}")
        return JSONResponse(
            status_code=500,
            content={"success": False, "error": str(e), "traceback": traceback.format_exc()}
        )


@simulation_router.get('/entities/{graph_id}/by-type/{entity_type}')
async def get_entities_by_type(
    graph_id: str,
    entity_type: str,
    enrich: str = Query('true')
):
    """Get all entities of the specified type"""
    try:
        if not Config.ZEP_API_KEY:
            return JSONResponse(
                status_code=500,
                content={"success": False, "error": "ZEP_API_KEY is not configured"}
            )

        enrich_bool = enrich.lower() == 'true'

        reader = ZepEntityReader()
        entities = reader.get_entities_by_type(
            graph_id=graph_id,
            entity_type=entity_type,
            enrich_with_edges=enrich_bool
        )

        return {
            "success": True,
            "data": {
                "entity_type": entity_type,
                "count": len(entities),
                "entities": [e.to_dict() for e in entities]
            }
        }

    except Exception as e:
        logger.error(f"Failed to get entities: {str(e)}")
        return JSONResponse(
            status_code=500,
            content={"success": False, "error": str(e), "traceback": traceback.format_exc()}
        )


# ============== Simulation Management API ==============

@simulation_router.post('/create')
async def create_simulation(req: CreateSimulationRequest):
    """
    Create a new simulation
    """
    try:
        project = ProjectManager.get_project(req.project_id)
        if not project:
            return JSONResponse(
                status_code=404,
                content={"success": False, "error": f"Project not found: {req.project_id}"}
            )

        graph_id = req.graph_id or project.graph_id
        if not graph_id:
            return JSONResponse(
                status_code=400,
                content={"success": False, "error": "Project has not built a graph yet, please call /api/graph/build"}
            )

        manager = SimulationManager()
        state = manager.create_simulation(
            project_id=req.project_id,
            graph_id=graph_id,
            enable_twitter=req.enable_twitter,
            enable_reddit=req.enable_reddit,
        )

        return {"success": True, "data": state.to_dict()}

    except Exception as e:
        logger.error(f"Failed to create simulation: {str(e)}")
        return JSONResponse(
            status_code=500,
            content={"success": False, "error": str(e), "traceback": traceback.format_exc()}
        )


def _check_simulation_prepared(simulation_id: str) -> tuple:
    """
    Check if simulation preparation is complete
    """
    simulation_dir = os.path.join(Config.OASIS_SIMULATION_DATA_DIR, simulation_id)

    if not os.path.exists(simulation_dir):
        return False, {"reason": "Simulation directory does not exist"}

    required_files = [
        "state.json",
        "simulation_config.json",
        "reddit_profiles.json",
        "twitter_profiles.csv"
    ]

    existing_files = []
    missing_files = []
    for f in required_files:
        file_path = os.path.join(simulation_dir, f)
        if os.path.exists(file_path):
            existing_files.append(f)
        else:
            missing_files.append(f)

    if missing_files:
        return False, {
            "reason": "Missing required files",
            "missing_files": missing_files,
            "existing_files": existing_files
        }

    state_file = os.path.join(simulation_dir, "state.json")
    try:
        with open(state_file, 'r', encoding='utf-8') as f:
            state_data = json.load(f)

        status = state_data.get("status", "")
        config_generated = state_data.get("config_generated", False)

        logger.debug(f"Detecting simulation preparation status: {simulation_id}, status={status}, config_generated={config_generated}")

        prepared_statuses = ["ready", "preparing", "running", "completed", "stopped", "failed"]
        if status in prepared_statuses and config_generated:
            profiles_file = os.path.join(simulation_dir, "reddit_profiles.json")

            profiles_count = 0
            if os.path.exists(profiles_file):
                with open(profiles_file, 'r', encoding='utf-8') as f:
                    profiles_data = json.load(f)
                    profiles_count = len(profiles_data) if isinstance(profiles_data, list) else 0

            if status == "preparing":
                try:
                    state_data["status"] = "ready"
                    state_data["updated_at"] = datetime.now().isoformat()
                    with open(state_file, 'w', encoding='utf-8') as f:
                        json.dump(state_data, f, ensure_ascii=False, indent=2)
                    logger.info(f"Automatically updated simulation status: {simulation_id} preparing -> ready")
                    status = "ready"
                except Exception as e:
                    logger.warning(f"Failed to auto-update status: {e}")

            logger.info(f"Simulation {simulation_id} detection result: preparation complete (status={status}, config_generated={config_generated})")
            return True, {
                "status": status,
                "entities_count": state_data.get("entities_count", 0),
                "profiles_count": profiles_count,
                "entity_types": state_data.get("entity_types", []),
                "config_generated": config_generated,
                "created_at": state_data.get("created_at"),
                "updated_at": state_data.get("updated_at"),
                "existing_files": existing_files
            }
        else:
            logger.warning(f"Simulation {simulation_id} detection result: preparation not complete (status={status}, config_generated={config_generated})")
            return False, {
                "reason": f"Status not in prepared list or config_generated is false: status={status}, config_generated={config_generated}",
                "status": status,
                "config_generated": config_generated
            }

    except Exception as e:
        return False, {"reason": f"Failed to read state file: {str(e)}"}


@simulation_router.post('/prepare')
async def prepare_simulation(req: PrepareSimulationRequest):
    """
    Prepare simulation environment (async task, all parameters intelligently generated by LLM)
    """
    from models.task import TaskManager, TaskStatus

    try:
        simulation_id = req.simulation_id

        manager = SimulationManager()
        state = manager.get_simulation(simulation_id)

        if not state:
            return JSONResponse(
                status_code=404,
                content={"success": False, "error": f"Simulation not found: {simulation_id}"}
            )

        force_regenerate = req.force_regenerate
        logger.info(f"Processing /prepare request: simulation_id={simulation_id}, force_regenerate={force_regenerate}")

        # Check if already prepared
        if not force_regenerate:
            logger.debug(f"Checking simulation {simulation_id} whether preparation is complete...")
            is_prepared, prepare_info = _check_simulation_prepared(simulation_id)
            logger.debug(f"Check result: is_prepared={is_prepared}, prepare_info={prepare_info}")
            if is_prepared:
                logger.info(f"Simulation {simulation_id} already prepared, skipping redundant generation")
                return {
                    "success": True,
                    "data": {
                        "simulation_id": simulation_id,
                        "status": "ready",
                        "message": "Preparation already complete, no need to regenerate",
                        "already_prepared": True,
                        "prepare_info": prepare_info
                    }
                }
            else:
                logger.info(f"Simulation {simulation_id} not prepared, will start preparation task")

        # Get necessary information from project
        project = ProjectManager.get_project(state.project_id)
        if not project:
            return JSONResponse(
                status_code=404,
                content={"success": False, "error": f"Project not found: {state.project_id}"}
            )

        simulation_requirement = project.simulation_requirement or ""
        if not simulation_requirement:
            return JSONResponse(
                status_code=400,
                content={"success": False, "error": "Project is missing simulation requirement description (simulation_requirement)"}
            )

        document_text = ProjectManager.get_extracted_text(state.project_id) or ""

        entity_types_list = req.entity_types
        use_llm_for_profiles = req.use_llm_for_profiles
        parallel_profile_count = req.parallel_profile_count

        # Synchronously get entity count (before starting background task)
        try:
            logger.info(f"Synchronously getting entity count: graph_id={state.graph_id}")
            reader = ZepEntityReader()
            filtered_preview = reader.filter_defined_entities(
                graph_id=state.graph_id,
                defined_entity_types=entity_types_list,
                enrich_with_edges=False
            )
            state.entities_count = filtered_preview.filtered_count
            state.entity_types = list(filtered_preview.entity_types)
            logger.info(f"Expected entity count: {filtered_preview.filtered_count}, types: {filtered_preview.entity_types}")
        except Exception as e:
            logger.warning(f"Synchronously getting entity count failed (will retry in background task): {e}")

        # Create async task
        task_manager = TaskManager()
        task_id = task_manager.create_task(
            task_type="simulation_prepare",
            metadata={
                "simulation_id": simulation_id,
                "project_id": state.project_id
            }
        )

        # Update simulation status
        state.status = SimulationStatus.PREPARING
        manager._save_simulation_state(state)

        # Define background task
        def run_prepare():
            try:
                task_manager.update_task(
                    task_id,
                    status=TaskStatus.PROCESSING,
                    progress=0,
                    message="Starting simulation environment preparation..."
                )

                stage_details = {}

                def progress_callback(stage, progress, message, **kwargs):
                    stage_weights = {
                        "reading": (0, 20),
                        "generating_profiles": (20, 70),
                        "generating_config": (70, 90),
                        "copying_scripts": (90, 100)
                    }

                    start, end = stage_weights.get(stage, (0, 100))
                    current_progress = int(start + (end - start) * progress / 100)

                    stage_names = {
                        "reading": "Reading graph entities",
                        "generating_profiles": "Generating Agent personas",
                        "generating_config": "Generating simulation config",
                        "copying_scripts": "Preparing simulation scripts"
                    }

                    stage_index = list(stage_weights.keys()).index(stage) + 1 if stage in stage_weights else 1
                    total_stages = len(stage_weights)

                    stage_details[stage] = {
                        "stage_name": stage_names.get(stage, stage),
                        "stage_progress": progress,
                        "current": kwargs.get("current", 0),
                        "total": kwargs.get("total", 0),
                        "item_name": kwargs.get("item_name", "")
                    }

                    detail = stage_details[stage]
                    progress_detail_data = {
                        "current_stage": stage,
                        "current_stage_name": stage_names.get(stage, stage),
                        "stage_index": stage_index,
                        "total_stages": total_stages,
                        "stage_progress": progress,
                        "current_item": detail["current"],
                        "total_items": detail["total"],
                        "item_description": message
                    }

                    if detail["total"] > 0:
                        detailed_message = (
                            f"[{stage_index}/{total_stages}] {stage_names.get(stage, stage)}: "
                            f"{detail['current']}/{detail['total']} - {message}"
                        )
                    else:
                        detailed_message = f"[{stage_index}/{total_stages}] {stage_names.get(stage, stage)}: {message}"

                    task_manager.update_task(
                        task_id,
                        progress=current_progress,
                        message=detailed_message,
                        progress_detail=progress_detail_data
                    )

                result_state = manager.prepare_simulation(
                    simulation_id=simulation_id,
                    simulation_requirement=simulation_requirement,
                    document_text=document_text,
                    defined_entity_types=entity_types_list,
                    use_llm_for_profiles=use_llm_for_profiles,
                    progress_callback=progress_callback,
                    parallel_profile_count=parallel_profile_count
                )

                task_manager.complete_task(
                    task_id,
                    result=result_state.to_simple_dict()
                )

            except Exception as e:
                logger.error(f"Failed to prepare simulation: {str(e)}")
                task_manager.fail_task(task_id, str(e))

                state = manager.get_simulation(simulation_id)
                if state:
                    state.status = SimulationStatus.FAILED
                    state.error = str(e)
                    manager._save_simulation_state(state)

        # Start background thread
        thread = threading.Thread(target=run_prepare, daemon=True)
        thread.start()

        return {
            "success": True,
            "data": {
                "simulation_id": simulation_id,
                "task_id": task_id,
                "status": "preparing",
                "message": "Preparation task started, check progress via /api/simulation/prepare/status",
                "already_prepared": False,
                "expected_entities_count": state.entities_count,
                "entity_types": state.entity_types
            }
        }

    except ValueError as e:
        return JSONResponse(status_code=404, content={"success": False, "error": str(e)})

    except Exception as e:
        logger.error(f"Failed to start preparation task: {str(e)}")
        return JSONResponse(
            status_code=500,
            content={"success": False, "error": str(e), "traceback": traceback.format_exc()}
        )


@simulation_router.post('/prepare/status')
async def get_prepare_status(req: PrepareStatusRequest):
    """
    Check preparation task progress
    """
    from models.task import TaskManager

    try:
        task_id = req.task_id
        simulation_id = req.simulation_id

        # If simulation_id provided, first check if preparation is complete
        if simulation_id:
            is_prepared, prepare_info = _check_simulation_prepared(simulation_id)
            if is_prepared:
                return {
                    "success": True,
                    "data": {
                        "simulation_id": simulation_id,
                        "status": "ready",
                        "progress": 100,
                        "message": "Preparation already complete",
                        "already_prepared": True,
                        "prepare_info": prepare_info
                    }
                }

        if not task_id:
            if simulation_id:
                return {
                    "success": True,
                    "data": {
                        "simulation_id": simulation_id,
                        "status": "not_started",
                        "progress": 0,
                        "message": "Preparation not started, please call /api/simulation/prepare to begin",
                        "already_prepared": False
                    }
                }
            return JSONResponse(
                status_code=400,
                content={"success": False, "error": "Please provide task_id or simulation_id"}
            )

        task_manager = TaskManager()
        task = task_manager.get_task(task_id)

        if not task:
            if simulation_id:
                is_prepared, prepare_info = _check_simulation_prepared(simulation_id)
                if is_prepared:
                    return {
                        "success": True,
                        "data": {
                            "simulation_id": simulation_id,
                            "task_id": task_id,
                            "status": "ready",
                            "progress": 100,
                            "message": "Task completed (preparation already exists)",
                            "already_prepared": True,
                            "prepare_info": prepare_info
                        }
                    }

            return JSONResponse(
                status_code=404,
                content={"success": False, "error": f"Task not found: {task_id}"}
            )

        task_dict = task.to_dict()
        task_dict["already_prepared"] = False

        return {"success": True, "data": task_dict}

    except Exception as e:
        logger.error(f"Failed to query task status: {str(e)}")
        return JSONResponse(
            status_code=500,
            content={"success": False, "error": str(e)}
        )


def _get_report_id_for_simulation(simulation_id: str) -> str:
    """
    Get the latest report_id for the simulation
    """
    reports_dir = os.path.join(os.path.dirname(__file__), '../uploads/reports')
    if not os.path.exists(reports_dir):
        return None

    matching_reports = []

    try:
        for report_folder in os.listdir(reports_dir):
            report_path = os.path.join(reports_dir, report_folder)
            if not os.path.isdir(report_path):
                continue

            meta_file = os.path.join(report_path, "meta.json")
            if not os.path.exists(meta_file):
                continue

            try:
                with open(meta_file, 'r', encoding='utf-8') as f:
                    meta = json.load(f)

                if meta.get("simulation_id") == simulation_id:
                    matching_reports.append({
                        "report_id": meta.get("report_id"),
                        "created_at": meta.get("created_at", ""),
                        "status": meta.get("status", "")
                    })
            except Exception:
                continue

        if not matching_reports:
            return None

        matching_reports.sort(key=lambda x: x.get("created_at", ""), reverse=True)
        return matching_reports[0].get("report_id")

    except Exception as e:
        logger.warning(f"Finding simulation {simulation_id}'s report failed: {e}")
        return None


@simulation_router.get('/list')
async def list_simulations(project_id: Optional[str] = Query(None)):
    """
    List all simulations
    """
    try:
        manager = SimulationManager()
        simulations = manager.list_simulations(project_id=project_id)

        return {
            "success": True,
            "data": [s.to_dict() for s in simulations],
            "count": len(simulations)
        }

    except Exception as e:
        logger.error(f"Failed to list simulations: {str(e)}")
        return JSONResponse(
            status_code=500,
            content={"success": False, "error": str(e), "traceback": traceback.format_exc()}
        )


@simulation_router.get('/history')
async def get_simulation_history(limit: int = Query(20)):
    """
    Get historical simulation list (with project details)

    For homepage historical project display
    """
    try:
        manager = SimulationManager()
        simulations = manager.list_simulations()[:limit]

        enriched_simulations = []
        for sim in simulations:
            sim_dict = sim.to_dict()

            config = manager.get_simulation_config(sim.simulation_id)
            if config:
                sim_dict["simulation_requirement"] = config.get("simulation_requirement", "")
                time_config = config.get("time_config", {})
                sim_dict["total_simulation_hours"] = time_config.get("total_simulation_hours", 0)
                recommended_rounds = int(
                    time_config.get("total_simulation_hours", 0) * 60 /
                    max(time_config.get("minutes_per_round", 60), 1)
                )
            else:
                sim_dict["simulation_requirement"] = ""
                sim_dict["total_simulation_hours"] = 0
                recommended_rounds = 0

            run_state = SimulationRunner.get_run_state(sim.simulation_id)
            if run_state:
                sim_dict["current_round"] = run_state.current_round
                sim_dict["runner_status"] = run_state.runner_status.value
                sim_dict["total_rounds"] = run_state.total_rounds if run_state.total_rounds > 0 else recommended_rounds
            else:
                sim_dict["current_round"] = 0
                sim_dict["runner_status"] = "idle"
                sim_dict["total_rounds"] = recommended_rounds

            project = ProjectManager.get_project(sim.project_id)
            if project and hasattr(project, 'files') and project.files:
                sim_dict["files"] = [
                    {"filename": f.get("filename", "Unknown file")}
                    for f in project.files[:3]
                ]
            else:
                sim_dict["files"] = []

            sim_dict["report_id"] = _get_report_id_for_simulation(sim.simulation_id)
            sim_dict["version"] = "v1.0.2"

            try:
                created_date = sim_dict.get("created_at", "")[:10]
                sim_dict["created_date"] = created_date
            except Exception:
                sim_dict["created_date"] = ""

            enriched_simulations.append(sim_dict)

        return {
            "success": True,
            "data": enriched_simulations,
            "count": len(enriched_simulations)
        }

    except Exception as e:
        logger.error(f"Failed to get historical simulations: {str(e)}")
        return JSONResponse(
            status_code=500,
            content={"success": False, "error": str(e), "traceback": traceback.format_exc()}
        )


@simulation_router.get('/{simulation_id}')
async def get_simulation(simulation_id: str):
    """Get simulation status"""
    try:
        manager = SimulationManager()
        state = manager.get_simulation(simulation_id)

        if not state:
            return JSONResponse(
                status_code=404,
                content={"success": False, "error": f"Simulation not found: {simulation_id}"}
            )

        result = state.to_dict()

        if state.status == SimulationStatus.READY:
            result["run_instructions"] = manager.get_run_instructions(simulation_id)

        return {"success": True, "data": result}

    except Exception as e:
        logger.error(f"Failed to get simulation status: {str(e)}")
        return JSONResponse(
            status_code=500,
            content={"success": False, "error": str(e), "traceback": traceback.format_exc()}
        )


@simulation_router.get('/{simulation_id}/profiles')
async def get_simulation_profiles(
    simulation_id: str,
    platform: str = Query('reddit')
):
    """
    Get simulation Agent Profiles
    """
    try:
        manager = SimulationManager()
        profiles = manager.get_profiles(simulation_id, platform=platform)

        return {
            "success": True,
            "data": {
                "platform": platform,
                "count": len(profiles),
                "profiles": profiles
            }
        }

    except ValueError as e:
        return JSONResponse(status_code=404, content={"success": False, "error": str(e)})

    except Exception as e:
        logger.error(f"Failed to get Profiles: {str(e)}")
        return JSONResponse(
            status_code=500,
            content={"success": False, "error": str(e), "traceback": traceback.format_exc()}
        )


@simulation_router.get('/{simulation_id}/profiles/realtime')
async def get_simulation_profiles_realtime(
    simulation_id: str,
    platform: str = Query('reddit')
):
    """
    Real-time simulation Agent Profiles (for real-time progress viewing during generation)
    """
    try:
        sim_dir = os.path.join(Config.OASIS_SIMULATION_DATA_DIR, simulation_id)

        if not os.path.exists(sim_dir):
            return JSONResponse(
                status_code=404,
                content={"success": False, "error": f"Simulation not found: {simulation_id}"}
            )

        if platform == "reddit":
            profiles_file = os.path.join(sim_dir, "reddit_profiles.json")
        else:
            profiles_file = os.path.join(sim_dir, "twitter_profiles.csv")

        file_exists = os.path.exists(profiles_file)
        profiles = []
        file_modified_at = None

        if file_exists:
            file_stat = os.stat(profiles_file)
            file_modified_at = datetime.fromtimestamp(file_stat.st_mtime).isoformat()

            try:
                if platform == "reddit":
                    with open(profiles_file, 'r', encoding='utf-8') as f:
                        profiles = json.load(f)
                else:
                    with open(profiles_file, 'r', encoding='utf-8') as f:
                        reader = csv.DictReader(f)
                        profiles = list(reader)
            except (json.JSONDecodeError, Exception) as e:
                logger.warning(f"Failed to read profiles file (may be writing): {e}")
                profiles = []

        is_generating = False
        total_expected = None

        state_file = os.path.join(sim_dir, "state.json")
        if os.path.exists(state_file):
            try:
                with open(state_file, 'r', encoding='utf-8') as f:
                    state_data = json.load(f)
                    status = state_data.get("status", "")
                    is_generating = status == "preparing"
                    total_expected = state_data.get("entities_count")
            except Exception:
                pass

        return {
            "success": True,
            "data": {
                "simulation_id": simulation_id,
                "platform": platform,
                "count": len(profiles),
                "total_expected": total_expected,
                "is_generating": is_generating,
                "file_exists": file_exists,
                "file_modified_at": file_modified_at,
                "profiles": profiles
            }
        }

    except Exception as e:
        logger.error(f"Real-time failed to get Profiles: {str(e)}")
        return JSONResponse(
            status_code=500,
            content={"success": False, "error": str(e), "traceback": traceback.format_exc()}
        )


@simulation_router.get('/{simulation_id}/config/realtime')
async def get_simulation_config_realtime(simulation_id: str):
    """
    Real-time simulation config (for viewing progress during generation)
    """
    try:
        sim_dir = os.path.join(Config.OASIS_SIMULATION_DATA_DIR, simulation_id)

        if not os.path.exists(sim_dir):
            return JSONResponse(
                status_code=404,
                content={"success": False, "error": f"Simulation not found: {simulation_id}"}
            )

        config_file = os.path.join(sim_dir, "simulation_config.json")

        file_exists = os.path.exists(config_file)
        config = None
        file_modified_at = None

        if file_exists:
            file_stat = os.stat(config_file)
            file_modified_at = datetime.fromtimestamp(file_stat.st_mtime).isoformat()

            try:
                with open(config_file, 'r', encoding='utf-8') as f:
                    config = json.load(f)
            except (json.JSONDecodeError, Exception) as e:
                logger.warning(f"Failed to read config file (may be writing): {e}")
                config = None

        is_generating = False
        generation_stage = None
        config_generated = False

        state_file = os.path.join(sim_dir, "state.json")
        if os.path.exists(state_file):
            try:
                with open(state_file, 'r', encoding='utf-8') as f:
                    state_data = json.load(f)
                    status = state_data.get("status", "")
                    is_generating = status == "preparing"
                    config_generated = state_data.get("config_generated", False)

                    if is_generating:
                        if state_data.get("profiles_generated", False):
                            generation_stage = "generating_config"
                        else:
                            generation_stage = "generating_profiles"
                    elif status == "ready":
                        generation_stage = "completed"
            except Exception:
                pass

        response_data = {
            "simulation_id": simulation_id,
            "file_exists": file_exists,
            "file_modified_at": file_modified_at,
            "is_generating": is_generating,
            "generation_stage": generation_stage,
            "config_generated": config_generated,
            "config": config
        }

        if config:
            response_data["summary"] = {
                "total_agents": len(config.get("agent_configs", [])),
                "simulation_hours": config.get("time_config", {}).get("total_simulation_hours"),
                "initial_posts_count": len(config.get("event_config", {}).get("initial_posts", [])),
                "hot_topics_count": len(config.get("event_config", {}).get("hot_topics", [])),
                "has_twitter_config": "twitter_config" in config,
                "has_reddit_config": "reddit_config" in config,
                "generated_at": config.get("generated_at"),
                "llm_model": config.get("llm_model")
            }

        return {"success": True, "data": response_data}

    except Exception as e:
        logger.error(f"Failed to get real-time Config: {str(e)}")
        return JSONResponse(
            status_code=500,
            content={"success": False, "error": str(e), "traceback": traceback.format_exc()}
        )


@simulation_router.get('/{simulation_id}/config')
async def get_simulation_config(simulation_id: str):
    """
    Get simulation config (complete config intelligently generated by LLM)
    """
    try:
        manager = SimulationManager()
        config = manager.get_simulation_config(simulation_id)

        if not config:
            return JSONResponse(
                status_code=404,
                content={"success": False, "error": "Simulation config does not exist, please call /prepare endpoint first"}
            )

        return {"success": True, "data": config}

    except Exception as e:
        logger.error(f"Failed to get config: {str(e)}")
        return JSONResponse(
            status_code=500,
            content={"success": False, "error": str(e), "traceback": traceback.format_exc()}
        )


@simulation_router.get('/{simulation_id}/config/download')
async def download_simulation_config(simulation_id: str):
    """Download simulation config file"""
    try:
        manager = SimulationManager()
        sim_dir = manager._get_simulation_dir(simulation_id)
        config_path = os.path.join(sim_dir, "simulation_config.json")

        if not os.path.exists(config_path):
            return JSONResponse(
                status_code=404,
                content={"success": False, "error": "Config file does not exist, please call /prepare endpoint first"}
            )

        return FileResponse(
            path=config_path,
            filename="simulation_config.json",
            media_type="application/json"
        )

    except Exception as e:
        logger.error(f"Failed to download config: {str(e)}")
        return JSONResponse(
            status_code=500,
            content={"success": False, "error": str(e), "traceback": traceback.format_exc()}
        )


@simulation_router.get('/script/{script_name}/download')
async def download_simulation_script(script_name: str):
    """
    Download simulation run script files (common scripts, located in backend/scripts/)
    """
    try:
        scripts_dir = os.path.abspath(os.path.join(os.path.dirname(__file__), '../scripts'))

        allowed_scripts = [
            "run_twitter_simulation.py",
            "run_reddit_simulation.py",
            "run_parallel_simulation.py",
            "action_logger.py"
        ]

        if script_name not in allowed_scripts:
            return JSONResponse(
                status_code=400,
                content={"success": False, "error": f"Unknown script: {script_name}, options: {allowed_scripts}"}
            )

        script_path = os.path.join(scripts_dir, script_name)

        if not os.path.exists(script_path):
            return JSONResponse(
                status_code=404,
                content={"success": False, "error": f"Script file does not exist: {script_name}"}
            )

        return FileResponse(
            path=script_path,
            filename=script_name,
            media_type="text/x-python"
        )

    except Exception as e:
        logger.error(f"Failed to download script: {str(e)}")
        return JSONResponse(
            status_code=500,
            content={"success": False, "error": str(e), "traceback": traceback.format_exc()}
        )


# ============== Profile Generation API (standalone use) ==============

@simulation_router.post('/generate-profiles')
async def generate_profiles(req: GenerateProfilesRequest):
    """
    Generate OASIS Agent Profiles directly from graph (without creating simulation)
    """
    try:
        reader = ZepEntityReader()
        filtered = reader.filter_defined_entities(
            graph_id=req.graph_id,
            defined_entity_types=req.entity_types,
            enrich_with_edges=True
        )

        if filtered.filtered_count == 0:
            return JSONResponse(
                status_code=400,
                content={"success": False, "error": "No entities matching the criteria were found"}
            )

        generator = OasisProfileGenerator()
        profiles = generator.generate_profiles_from_entities(
            entities=filtered.entities,
            use_llm=req.use_llm
        )

        if req.platform == "reddit":
            profiles_data = [p.to_reddit_format() for p in profiles]
        elif req.platform == "twitter":
            profiles_data = [p.to_twitter_format() for p in profiles]
        else:
            profiles_data = [p.to_dict() for p in profiles]

        return {
            "success": True,
            "data": {
                "platform": req.platform,
                "entity_types": list(filtered.entity_types),
                "count": len(profiles_data),
                "profiles": profiles_data
            }
        }

    except Exception as e:
        logger.error(f"Failed to generate Profiles: {str(e)}")
        return JSONResponse(
            status_code=500,
            content={"success": False, "error": str(e), "traceback": traceback.format_exc()}
        )


# ============== Simulation Run Control API ==============

@simulation_router.post('/start')
async def start_simulation(req: StartSimulationRequest):
    """
    Start running simulation
    """
    try:
        simulation_id = req.simulation_id
        platform = req.platform
        max_rounds = req.max_rounds
        enable_graph_memory_update = req.enable_graph_memory_update
        force = req.force

        # Validate max_rounds parameter
        if max_rounds is not None:
            if max_rounds <= 0:
                return JSONResponse(
                    status_code=400,
                    content={"success": False, "error": "max_rounds must be a positive integer"}
                )

        if platform not in ['twitter', 'reddit', 'parallel']:
            return JSONResponse(
                status_code=400,
                content={"success": False, "error": f"Invalid platform type: {platform}, options: twitter/reddit/parallel"}
            )

        manager = SimulationManager()
        state = manager.get_simulation(simulation_id)

        if not state:
            return JSONResponse(
                status_code=404,
                content={"success": False, "error": f"Simulation not found: {simulation_id}"}
            )

        force_restarted = False

        # Smart status handling: allow restart if preparation is complete
        if state.status != SimulationStatus.READY:
            is_prepared, prepare_info = _check_simulation_prepared(simulation_id)

            if is_prepared:
                if state.status == SimulationStatus.RUNNING:
                    run_state = SimulationRunner.get_run_state(simulation_id)
                    if run_state and run_state.runner_status.value == "running":
                        if force:
                            logger.info(f"Force mode: stop running simulation {simulation_id}")
                            try:
                                SimulationRunner.stop_simulation(simulation_id)
                            except Exception as e:
                                logger.warning(f"Warning while stopping simulation: {str(e)}")
                        else:
                            return JSONResponse(
                                status_code=400,
                                content={"success": False, "error": "Simulation is running, please call /stop endpoint first, or use force=true to force restart"}
                            )

                if force:
                    logger.info(f"Force mode: clean up simulation logs {simulation_id}")
                    cleanup_result = SimulationRunner.cleanup_simulation_logs(simulation_id)
                    if not cleanup_result.get("success"):
                        logger.warning(f"Warning while cleaning logs: {cleanup_result.get('errors')}")
                    force_restarted = True

                logger.info(f"Simulation {simulation_id} preparation complete, resetting status to ready (original status: {state.status.value})")
                state.status = SimulationStatus.READY
                manager._save_simulation_state(state)
            else:
                return JSONResponse(
                    status_code=400,
                    content={"success": False, "error": f"Simulation not ready, current status: {state.status.value}, please call /prepare endpoint first"}
                )

        # Get graph ID (for graph memory update)
        graph_id = None
        if enable_graph_memory_update:
            graph_id = state.graph_id
            if not graph_id:
                project = ProjectManager.get_project(state.project_id)
                if project:
                    graph_id = project.graph_id

            if not graph_id:
                return JSONResponse(
                    status_code=400,
                    content={"success": False, "error": "Enabling graph memory update requires a valid graph_id, please ensure the project has built a graph"}
                )

            logger.info(f"Enabling graph memory update: simulation_id={simulation_id}, graph_id={graph_id}")

        # Start simulation
        run_state = SimulationRunner.start_simulation(
            simulation_id=simulation_id,
            platform=platform,
            max_rounds=max_rounds,
            enable_graph_memory_update=enable_graph_memory_update,
            graph_id=graph_id
        )

        # Update simulation status
        state.status = SimulationStatus.RUNNING
        manager._save_simulation_state(state)

        response_data = run_state.to_dict()
        if max_rounds:
            response_data['max_rounds_applied'] = max_rounds
        response_data['graph_memory_update_enabled'] = enable_graph_memory_update
        response_data['force_restarted'] = force_restarted
        if enable_graph_memory_update:
            response_data['graph_id'] = graph_id

        return {"success": True, "data": response_data}

    except ValueError as e:
        return JSONResponse(status_code=400, content={"success": False, "error": str(e)})

    except Exception as e:
        logger.error(f"Failed to start simulation: {str(e)}")
        return JSONResponse(
            status_code=500,
            content={"success": False, "error": str(e), "traceback": traceback.format_exc()}
        )


@simulation_router.post('/stop')
async def stop_simulation(req: StopSimulationRequest):
    """
    Stop simulation
    """
    try:
        run_state = SimulationRunner.stop_simulation(req.simulation_id)

        manager = SimulationManager()
        state = manager.get_simulation(req.simulation_id)
        if state:
            state.status = SimulationStatus.PAUSED
            manager._save_simulation_state(state)

        return {"success": True, "data": run_state.to_dict()}

    except ValueError as e:
        return JSONResponse(status_code=400, content={"success": False, "error": str(e)})

    except Exception as e:
        logger.error(f"Failed to stop simulation: {str(e)}")
        return JSONResponse(
            status_code=500,
            content={"success": False, "error": str(e), "traceback": traceback.format_exc()}
        )


# ============== Real-time Status Monitoring API ==============

@simulation_router.get('/{simulation_id}/run-status')
async def get_run_status(simulation_id: str):
    """
    Get simulation real-time status (for frontend polling)
    """
    try:
        run_state = SimulationRunner.get_run_state(simulation_id)

        if not run_state:
            return {
                "success": True,
                "data": {
                    "simulation_id": simulation_id,
                    "runner_status": "idle",
                    "current_round": 0,
                    "total_rounds": 0,
                    "progress_percent": 0,
                    "twitter_actions_count": 0,
                    "reddit_actions_count": 0,
                    "total_actions_count": 0,
                }
            }

        return {"success": True, "data": run_state.to_dict()}

    except Exception as e:
        logger.error(f"Failed to get run status: {str(e)}")
        return JSONResponse(
            status_code=500,
            content={"success": False, "error": str(e), "traceback": traceback.format_exc()}
        )


@simulation_router.get('/{simulation_id}/run-status/detail')
async def get_run_status_detail(
    simulation_id: str,
    platform: Optional[str] = Query(None)
):
    """
    Get detailed simulation run status (with all actions)
    """
    try:
        run_state = SimulationRunner.get_run_state(simulation_id)

        if not run_state:
            return {
                "success": True,
                "data": {
                    "simulation_id": simulation_id,
                    "runner_status": "idle",
                    "all_actions": [],
                    "twitter_actions": [],
                    "reddit_actions": []
                }
            }

        all_actions = SimulationRunner.get_all_actions(
            simulation_id=simulation_id,
            platform=platform
        )

        twitter_actions = SimulationRunner.get_all_actions(
            simulation_id=simulation_id,
            platform="twitter"
        ) if not platform or platform == "twitter" else []

        reddit_actions = SimulationRunner.get_all_actions(
            simulation_id=simulation_id,
            platform="reddit"
        ) if not platform or platform == "reddit" else []

        current_round = run_state.current_round
        recent_actions = SimulationRunner.get_all_actions(
            simulation_id=simulation_id,
            platform=platform,
            round_num=current_round
        ) if current_round > 0 else []

        result = run_state.to_dict()
        result["all_actions"] = [a.to_dict() for a in all_actions]
        result["twitter_actions"] = [a.to_dict() for a in twitter_actions]
        result["reddit_actions"] = [a.to_dict() for a in reddit_actions]
        result["rounds_count"] = len(run_state.rounds)
        result["recent_actions"] = [a.to_dict() for a in recent_actions]

        return {"success": True, "data": result}

    except Exception as e:
        logger.error(f"Failed to get detailed status: {str(e)}")
        return JSONResponse(
            status_code=500,
            content={"success": False, "error": str(e), "traceback": traceback.format_exc()}
        )


@simulation_router.get('/{simulation_id}/actions')
async def get_simulation_actions(
    simulation_id: str,
    limit: int = Query(100),
    offset: int = Query(0),
    platform: Optional[str] = Query(None),
    agent_id: Optional[int] = Query(None),
    round_num: Optional[int] = Query(None)
):
    """
    Get Agent action history in simulation
    """
    try:
        actions = SimulationRunner.get_actions(
            simulation_id=simulation_id,
            limit=limit,
            offset=offset,
            platform=platform,
            agent_id=agent_id,
            round_num=round_num
        )

        return {
            "success": True,
            "data": {
                "count": len(actions),
                "actions": [a.to_dict() for a in actions]
            }
        }

    except Exception as e:
        logger.error(f"Failed to get action history: {str(e)}")
        return JSONResponse(
            status_code=500,
            content={"success": False, "error": str(e), "traceback": traceback.format_exc()}
        )


@simulation_router.get('/{simulation_id}/timeline')
async def get_simulation_timeline(
    simulation_id: str,
    start_round: int = Query(0),
    end_round: Optional[int] = Query(None)
):
    """
    Get simulation timeline (summarized by round)
    """
    try:
        timeline = SimulationRunner.get_timeline(
            simulation_id=simulation_id,
            start_round=start_round,
            end_round=end_round
        )

        return {
            "success": True,
            "data": {
                "rounds_count": len(timeline),
                "timeline": timeline
            }
        }

    except Exception as e:
        logger.error(f"Failed to get timeline: {str(e)}")
        return JSONResponse(
            status_code=500,
            content={"success": False, "error": str(e), "traceback": traceback.format_exc()}
        )


@simulation_router.get('/{simulation_id}/agent-stats')
async def get_agent_stats(simulation_id: str):
    """
    Get statistics for each Agent
    """
    try:
        stats = SimulationRunner.get_agent_stats(simulation_id)

        return {
            "success": True,
            "data": {
                "agents_count": len(stats),
                "stats": stats
            }
        }

    except Exception as e:
        logger.error(f"Failed to get Agent statistics: {str(e)}")
        return JSONResponse(
            status_code=500,
            content={"success": False, "error": str(e), "traceback": traceback.format_exc()}
        )


# ============== Database Query API ==============

@simulation_router.get('/{simulation_id}/posts')
async def get_simulation_posts(
    simulation_id: str,
    platform: str = Query('reddit'),
    limit: int = Query(50),
    offset: int = Query(0)
):
    """
    Get posts in simulation (read from SQLite database)
    """
    try:
        sim_dir = os.path.join(Config.OASIS_SIMULATION_DATA_DIR, simulation_id)

        db_file = f"{platform}_simulation.db"
        db_path = os.path.join(sim_dir, db_file)

        if not os.path.exists(db_path):
            return {
                "success": True,
                "data": {
                    "platform": platform,
                    "count": 0,
                    "posts": [],
                    "message": "Database does not exist, simulation may not have been run yet"
                }
            }

        conn = sqlite3.connect(db_path)
        conn.row_factory = sqlite3.Row
        cursor = conn.cursor()

        try:
            cursor.execute("""
                SELECT * FROM post
                ORDER BY created_at DESC
                LIMIT ? OFFSET ?
            """, (limit, offset))

            posts = [dict(row) for row in cursor.fetchall()]

            cursor.execute("SELECT COUNT(*) FROM post")
            total = cursor.fetchone()[0]

        except sqlite3.OperationalError:
            posts = []
            total = 0

        conn.close()

        return {
            "success": True,
            "data": {
                "platform": platform,
                "total": total,
                "count": len(posts),
                "posts": posts
            }
        }

    except Exception as e:
        logger.error(f"Failed to get posts: {str(e)}")
        return JSONResponse(
            status_code=500,
            content={"success": False, "error": str(e), "traceback": traceback.format_exc()}
        )


@simulation_router.get('/{simulation_id}/comments')
async def get_simulation_comments(
    simulation_id: str,
    post_id: Optional[str] = Query(None),
    limit: int = Query(50),
    offset: int = Query(0)
):
    """
    Get comments in simulation (Reddit only)
    """
    try:
        sim_dir = os.path.join(Config.OASIS_SIMULATION_DATA_DIR, simulation_id)

        db_path = os.path.join(sim_dir, "reddit_simulation.db")

        if not os.path.exists(db_path):
            return {
                "success": True,
                "data": {
                    "count": 0,
                    "comments": []
                }
            }

        conn = sqlite3.connect(db_path)
        conn.row_factory = sqlite3.Row
        cursor = conn.cursor()

        try:
            if post_id:
                cursor.execute("""
                    SELECT * FROM comment
                    WHERE post_id = ?
                    ORDER BY created_at DESC
                    LIMIT ? OFFSET ?
                """, (post_id, limit, offset))
            else:
                cursor.execute("""
                    SELECT * FROM comment
                    ORDER BY created_at DESC
                    LIMIT ? OFFSET ?
                """, (limit, offset))

            comments = [dict(row) for row in cursor.fetchall()]

        except sqlite3.OperationalError:
            comments = []

        conn.close()

        return {
            "success": True,
            "data": {
                "count": len(comments),
                "comments": comments
            }
        }

    except Exception as e:
        logger.error(f"Failed to get comments: {str(e)}")
        return JSONResponse(
            status_code=500,
            content={"success": False, "error": str(e), "traceback": traceback.format_exc()}
        )


# ============== Interview API ==============

@simulation_router.post('/interview')
async def interview_agent(req: InterviewRequest):
    """
    Interview a single Agent
    """
    try:
        # Validate platform parameter
        if req.platform and req.platform not in ("twitter", "reddit"):
            return JSONResponse(
                status_code=400,
                content={"success": False, "error": "platform parameter can only be 'twitter' or 'reddit'"}
            )

        # Check environment status
        if not SimulationRunner.check_env_alive(req.simulation_id):
            return JSONResponse(
                status_code=400,
                content={"success": False, "error": "Simulation environment is not running or has been closed. Please ensure the simulation is complete and in command-waiting mode."}
            )

        optimized_prompt = optimize_interview_prompt(req.prompt)

        result = SimulationRunner.interview_agent(
            simulation_id=req.simulation_id,
            agent_id=req.agent_id,
            prompt=optimized_prompt,
            platform=req.platform,
            timeout=req.timeout
        )

        return {"success": result.get("success", False), "data": result}

    except ValueError as e:
        return JSONResponse(status_code=400, content={"success": False, "error": str(e)})

    except TimeoutError as e:
        return JSONResponse(
            status_code=504,
            content={"success": False, "error": f"Timed out waiting for Interview response: {str(e)}"}
        )

    except Exception as e:
        logger.error(f"Interview failed: {str(e)}")
        return JSONResponse(
            status_code=500,
            content={"success": False, "error": str(e), "traceback": traceback.format_exc()}
        )


@simulation_router.post('/interview/batch')
async def interview_agents_batch(req: BatchInterviewRequest):
    """
    Batch interview multiple Agents
    """
    try:
        if req.platform and req.platform not in ("twitter", "reddit"):
            return JSONResponse(
                status_code=400,
                content={"success": False, "error": "platform parameter can only be 'twitter' or 'reddit'"}
            )

        for i, interview in enumerate(req.interviews):
            if 'agent_id' not in interview:
                return JSONResponse(
                    status_code=400,
                    content={"success": False, "error": f"Interview list item {i+1} is missing agent_id"}
                )
            if 'prompt' not in interview:
                return JSONResponse(
                    status_code=400,
                    content={"success": False, "error": f"Interview list item {i+1} is missing prompt"}
                )
            item_platform = interview.get('platform')
            if item_platform and item_platform not in ("twitter", "reddit"):
                return JSONResponse(
                    status_code=400,
                    content={"success": False, "error": f"Interview list item {i+1}'s platform can only be 'twitter' or 'reddit'"}
                )

        if not SimulationRunner.check_env_alive(req.simulation_id):
            return JSONResponse(
                status_code=400,
                content={"success": False, "error": "Simulation environment is not running or has been closed. Please ensure the simulation is complete and in command-waiting mode."}
            )

        optimized_interviews = []
        for interview in req.interviews:
            optimized_interview = interview.copy()
            optimized_interview['prompt'] = optimize_interview_prompt(interview.get('prompt', ''))
            optimized_interviews.append(optimized_interview)

        result = SimulationRunner.interview_agents_batch(
            simulation_id=req.simulation_id,
            interviews=optimized_interviews,
            platform=req.platform,
            timeout=req.timeout
        )

        return {"success": result.get("success", False), "data": result}

    except ValueError as e:
        return JSONResponse(status_code=400, content={"success": False, "error": str(e)})

    except TimeoutError as e:
        return JSONResponse(
            status_code=504,
            content={"success": False, "error": f"Timed out waiting for batch Interview response: {str(e)}"}
        )

    except Exception as e:
        logger.error(f"Batch Interview failed: {str(e)}")
        return JSONResponse(
            status_code=500,
            content={"success": False, "error": str(e), "traceback": traceback.format_exc()}
        )


@simulation_router.post('/interview/all')
async def interview_all_agents(req: AllInterviewRequest):
    """
    Global interview - interview all Agents with the same question
    """
    try:
        if req.platform and req.platform not in ("twitter", "reddit"):
            return JSONResponse(
                status_code=400,
                content={"success": False, "error": "platform parameter can only be 'twitter' or 'reddit'"}
            )

        if not SimulationRunner.check_env_alive(req.simulation_id):
            return JSONResponse(
                status_code=400,
                content={"success": False, "error": "Simulation environment is not running or has been closed. Please ensure the simulation is complete and in command-waiting mode."}
            )

        optimized_prompt = optimize_interview_prompt(req.prompt)

        result = SimulationRunner.interview_all_agents(
            simulation_id=req.simulation_id,
            prompt=optimized_prompt,
            platform=req.platform,
            timeout=req.timeout
        )

        return {"success": result.get("success", False), "data": result}

    except ValueError as e:
        return JSONResponse(status_code=400, content={"success": False, "error": str(e)})

    except TimeoutError as e:
        return JSONResponse(
            status_code=504,
            content={"success": False, "error": f"Timed out waiting for global Interview response: {str(e)}"}
        )

    except Exception as e:
        logger.error(f"Global Interview failed: {str(e)}")
        return JSONResponse(
            status_code=500,
            content={"success": False, "error": str(e), "traceback": traceback.format_exc()}
        )


@simulation_router.post('/interview/history')
async def get_interview_history(req: InterviewHistoryRequest):
    """
    Get Interview history
    """
    try:
        history = SimulationRunner.get_interview_history(
            simulation_id=req.simulation_id,
            platform=req.platform,
            agent_id=req.agent_id,
            limit=req.limit
        )

        return {
            "success": True,
            "data": {
                "count": len(history),
                "history": history
            }
        }

    except Exception as e:
        logger.error(f"Failed to get Interview history: {str(e)}")
        return JSONResponse(
            status_code=500,
            content={"success": False, "error": str(e), "traceback": traceback.format_exc()}
        )


@simulation_router.post('/env-status')
async def get_env_status(req: EnvStatusRequest):
    """
    Get simulation environment status
    """
    try:
        env_alive = SimulationRunner.check_env_alive(req.simulation_id)
        env_status = SimulationRunner.get_env_status_detail(req.simulation_id)

        if env_alive:
            message = "Environment is running and can receive Interview commands"
        else:
            message = "Environment is not running or has been closed"

        return {
            "success": True,
            "data": {
                "simulation_id": req.simulation_id,
                "env_alive": env_alive,
                "twitter_available": env_status.get("twitter_available", False),
                "reddit_available": env_status.get("reddit_available", False),
                "message": message
            }
        }

    except Exception as e:
        logger.error(f"Get environment status failed: {str(e)}")
        return JSONResponse(
            status_code=500,
            content={"success": False, "error": str(e), "traceback": traceback.format_exc()}
        )


@simulation_router.post('/close-env')
async def close_simulation_env(req: CloseEnvRequest):
    """
    Close simulation environment

    Send close environment command to simulation for graceful exit from command-waiting mode.
    """
    try:
        result = SimulationRunner.close_simulation_env(
            simulation_id=req.simulation_id,
            timeout=req.timeout
        )

        manager = SimulationManager()
        state = manager.get_simulation(req.simulation_id)
        if state:
            state.status = SimulationStatus.COMPLETED
            manager._save_simulation_state(state)

        return {"success": result.get("success", False), "data": result}

    except ValueError as e:
        return JSONResponse(status_code=400, content={"success": False, "error": str(e)})

    except Exception as e:
        logger.error(f"Close environment failed: {str(e)}")
        return JSONResponse(
            status_code=500,
            content={"success": False, "error": str(e), "traceback": traceback.format_exc()}
        )
