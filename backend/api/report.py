"""
Report API Routes
Provides endpoints for simulation report generation, retrieval, and chat
"""

import os
import uuid
import tempfile
import traceback
import threading
from typing import Optional, List

from fastapi import Query
from fastapi.responses import JSONResponse, FileResponse
from pydantic import BaseModel

from api import report_router
from config import Config
from services.report_agent import ReportAgent, ReportManager, ReportStatus
from services.simulation_manager import SimulationManager
from models.project import ProjectManager
from models.task import TaskManager, TaskStatus
from utils.logger import get_logger

logger = get_logger('mindtable.api.report')


# ============== Pydantic Request Models ==============

class GenerateReportRequest(BaseModel):
    simulation_id: str
    force_regenerate: bool = False


class GenerateStatusRequest(BaseModel):
    task_id: Optional[str] = None
    simulation_id: Optional[str] = None


class ChatRequest(BaseModel):
    simulation_id: str
    message: str
    chat_history: Optional[List[dict]] = []


class SearchGraphToolRequest(BaseModel):
    graph_id: str
    query: str
    limit: int = 10


class GraphStatisticsRequest(BaseModel):
    graph_id: str


# ============== Report Generation Endpoints ==============

@report_router.post('/generate')
async def generate_report(req: GenerateReportRequest):
    """
    Generate simulation analysis report (async task)

    This is a time-consuming operation. The endpoint returns a task_id immediately.
    Use POST /api/report/generate/status to query progress.
    """
    try:
        simulation_id = req.simulation_id
        force_regenerate = req.force_regenerate

        # Get simulation info
        manager = SimulationManager()
        state = manager.get_simulation(simulation_id)

        if not state:
            return JSONResponse(
                status_code=404,
                content={"success": False, "error": f"Simulation not found: {simulation_id}"}
            )

        # Check if report already exists
        if not force_regenerate:
            existing_report = ReportManager.get_report_by_simulation(simulation_id)
            if existing_report and existing_report.status == ReportStatus.COMPLETED:
                return {
                    "success": True,
                    "data": {
                        "simulation_id": simulation_id,
                        "report_id": existing_report.report_id,
                        "status": "completed",
                        "message": "Report already exists",
                        "already_generated": True
                    }
                }

        # Get project info
        project = ProjectManager.get_project(state.project_id)
        if not project:
            return JSONResponse(
                status_code=404,
                content={"success": False, "error": f"Project not found: {state.project_id}"}
            )

        graph_id = state.graph_id or project.graph_id
        if not graph_id:
            return JSONResponse(
                status_code=400,
                content={"success": False, "error": "Missing graph ID. Please ensure the graph has been built"}
            )

        simulation_requirement = project.simulation_requirement
        if not simulation_requirement:
            return JSONResponse(
                status_code=400,
                content={"success": False, "error": "Missing simulation requirement description"}
            )

        # Pre-generate report_id
        report_id = f"report_{uuid.uuid4().hex[:12]}"

        # Create async task
        task_manager = TaskManager()
        task_id = task_manager.create_task(
            task_type="report_generate",
            metadata={
                "simulation_id": simulation_id,
                "graph_id": graph_id,
                "report_id": report_id
            }
        )

        # Define background task
        def run_generate():
            try:
                task_manager.update_task(
                    task_id,
                    status=TaskStatus.PROCESSING,
                    progress=0,
                    message="Initializing Report Agent..."
                )

                agent = ReportAgent(
                    graph_id=graph_id,
                    simulation_id=simulation_id,
                    simulation_requirement=simulation_requirement
                )

                def progress_callback(stage, progress, message):
                    task_manager.update_task(
                        task_id,
                        progress=progress,
                        message=f"[{stage}] {message}"
                    )

                report = agent.generate_report(
                    progress_callback=progress_callback,
                    report_id=report_id
                )

                ReportManager.save_report(report)

                if report.status == ReportStatus.COMPLETED:
                    task_manager.complete_task(
                        task_id,
                        result={
                            "report_id": report.report_id,
                            "simulation_id": simulation_id,
                            "status": "completed"
                        }
                    )
                else:
                    task_manager.fail_task(task_id, report.error or "Report generation failed")

            except Exception as e:
                logger.error(f"Report generation failed: {str(e)}")
                task_manager.fail_task(task_id, str(e))

        # Start background thread
        thread = threading.Thread(target=run_generate, daemon=True)
        thread.start()

        return {
            "success": True,
            "data": {
                "simulation_id": simulation_id,
                "report_id": report_id,
                "task_id": task_id,
                "status": "generating",
                "message": "Report generation task started. Query progress via /api/report/generate/status",
                "already_generated": False
            }
        }

    except Exception as e:
        logger.error(f"Failed to start report generation task: {str(e)}")
        return JSONResponse(
            status_code=500,
            content={"success": False, "error": str(e), "traceback": traceback.format_exc()}
        )


@report_router.post('/generate/status')
async def get_generate_status(req: GenerateStatusRequest):
    """
    Query report generation task progress
    """
    try:
        task_id = req.task_id
        simulation_id = req.simulation_id

        # If simulation_id is provided, first check if a completed report exists
        if simulation_id:
            existing_report = ReportManager.get_report_by_simulation(simulation_id)
            if existing_report and existing_report.status == ReportStatus.COMPLETED:
                return {
                    "success": True,
                    "data": {
                        "simulation_id": simulation_id,
                        "report_id": existing_report.report_id,
                        "status": "completed",
                        "progress": 100,
                        "message": "Report has been generated",
                        "already_completed": True
                    }
                }

        if not task_id:
            return JSONResponse(
                status_code=400,
                content={"success": False, "error": "Please provide task_id or simulation_id"}
            )

        task_manager = TaskManager()
        task = task_manager.get_task(task_id)

        if not task:
            return JSONResponse(
                status_code=404,
                content={"success": False, "error": f"Task not found: {task_id}"}
            )

        return {"success": True, "data": task.to_dict()}

    except Exception as e:
        logger.error(f"Failed to query task status: {str(e)}")
        return JSONResponse(
            status_code=500,
            content={"success": False, "error": str(e)}
        )


# ============== Report Retrieval Endpoints ==============
# NOTE: Static paths must come before /{report_id} to avoid route conflicts

@report_router.get('/by-simulation/{simulation_id}')
async def get_report_by_simulation(simulation_id: str):
    """
    Get report by simulation ID
    """
    try:
        report = ReportManager.get_report_by_simulation(simulation_id)

        if not report:
            return JSONResponse(
                status_code=404,
                content={
                    "success": False,
                    "error": f"No report available for this simulation: {simulation_id}",
                    "has_report": False
                }
            )

        return {
            "success": True,
            "data": report.to_dict(),
            "has_report": True
        }

    except Exception as e:
        logger.error(f"Failed to get report: {str(e)}")
        return JSONResponse(
            status_code=500,
            content={"success": False, "error": str(e), "traceback": traceback.format_exc()}
        )


@report_router.get('/list')
async def list_reports(
    simulation_id: Optional[str] = Query(None),
    limit: int = Query(50)
):
    """
    List all reports
    """
    try:
        reports = ReportManager.list_reports(
            simulation_id=simulation_id,
            limit=limit
        )

        return {
            "success": True,
            "data": [r.to_dict() for r in reports],
            "count": len(reports)
        }

    except Exception as e:
        logger.error(f"Failed to list reports: {str(e)}")
        return JSONResponse(
            status_code=500,
            content={"success": False, "error": str(e), "traceback": traceback.format_exc()}
        )


@report_router.get('/{report_id}')
async def get_report(report_id: str):
    """
    Get report details
    """
    try:
        report = ReportManager.get_report(report_id)

        if not report:
            return JSONResponse(
                status_code=404,
                content={"success": False, "error": f"Report not found: {report_id}"}
            )

        return {"success": True, "data": report.to_dict()}

    except Exception as e:
        logger.error(f"Failed to get report: {str(e)}")
        return JSONResponse(
            status_code=500,
            content={"success": False, "error": str(e), "traceback": traceback.format_exc()}
        )


@report_router.get('/{report_id}/download')
async def download_report(report_id: str):
    """
    Download report (Markdown format)
    """
    try:
        report = ReportManager.get_report(report_id)

        if not report:
            return JSONResponse(
                status_code=404,
                content={"success": False, "error": f"Report not found: {report_id}"}
            )

        md_path = ReportManager._get_report_markdown_path(report_id)

        if not os.path.exists(md_path):
            # If MD file does not exist, generate a temporary file
            with tempfile.NamedTemporaryFile(mode='w', suffix='.md', delete=False) as f:
                f.write(report.markdown_content)
                temp_path = f.name

            return FileResponse(
                path=temp_path,
                filename=f"{report_id}.md",
                media_type="text/markdown"
            )

        return FileResponse(
            path=md_path,
            filename=f"{report_id}.md",
            media_type="text/markdown"
        )

    except Exception as e:
        logger.error(f"Failed to download report: {str(e)}")
        return JSONResponse(
            status_code=500,
            content={"success": False, "error": str(e), "traceback": traceback.format_exc()}
        )


@report_router.delete('/{report_id}')
async def delete_report(report_id: str):
    """Delete a report"""
    try:
        success = ReportManager.delete_report(report_id)

        if not success:
            return JSONResponse(
                status_code=404,
                content={"success": False, "error": f"Report not found: {report_id}"}
            )

        return {"success": True, "message": f"Report deleted: {report_id}"}

    except Exception as e:
        logger.error(f"Failed to delete report: {str(e)}")
        return JSONResponse(
            status_code=500,
            content={"success": False, "error": str(e), "traceback": traceback.format_exc()}
        )


# ============== Report Agent Chat Endpoints ==============

@report_router.post('/chat')
async def chat_with_report_agent(req: ChatRequest):
    """
    Chat with Report Agent

    The Report Agent can autonomously call retrieval tools during conversation to answer questions.
    """
    try:
        simulation_id = req.simulation_id
        message = req.message
        chat_history = req.chat_history or []

        # Get simulation and project info
        manager = SimulationManager()
        state = manager.get_simulation(simulation_id)

        if not state:
            return JSONResponse(
                status_code=404,
                content={"success": False, "error": f"Simulation not found: {simulation_id}"}
            )

        project = ProjectManager.get_project(state.project_id)
        if not project:
            return JSONResponse(
                status_code=404,
                content={"success": False, "error": f"Project not found: {state.project_id}"}
            )

        graph_id = state.graph_id or project.graph_id
        if not graph_id:
            return JSONResponse(
                status_code=400,
                content={"success": False, "error": "Missing graph ID"}
            )

        simulation_requirement = project.simulation_requirement or ""

        agent = ReportAgent(
            graph_id=graph_id,
            simulation_id=simulation_id,
            simulation_requirement=simulation_requirement
        )

        result = agent.chat(message=message, chat_history=chat_history)

        return {"success": True, "data": result}

    except Exception as e:
        logger.error(f"Chat failed: {str(e)}")
        return JSONResponse(
            status_code=500,
            content={"success": False, "error": str(e), "traceback": traceback.format_exc()}
        )


# ============== Report Progress and Section Endpoints ==============

@report_router.get('/{report_id}/progress')
async def get_report_progress(report_id: str):
    """
    Get report generation progress (real-time)
    """
    try:
        progress = ReportManager.get_progress(report_id)

        if not progress:
            return JSONResponse(
                status_code=404,
                content={"success": False, "error": f"Report not found or progress info unavailable: {report_id}"}
            )

        return {"success": True, "data": progress}

    except Exception as e:
        logger.error(f"Failed to get report progress: {str(e)}")
        return JSONResponse(
            status_code=500,
            content={"success": False, "error": str(e), "traceback": traceback.format_exc()}
        )


@report_router.get('/{report_id}/sections')
async def get_report_sections(report_id: str):
    """
    Get list of generated sections (section-by-section output)
    """
    try:
        sections = ReportManager.get_generated_sections(report_id)

        report = ReportManager.get_report(report_id)
        is_complete = report is not None and report.status == ReportStatus.COMPLETED

        return {
            "success": True,
            "data": {
                "report_id": report_id,
                "sections": sections,
                "total_sections": len(sections),
                "is_complete": is_complete
            }
        }

    except Exception as e:
        logger.error(f"Failed to get section list: {str(e)}")
        return JSONResponse(
            status_code=500,
            content={"success": False, "error": str(e), "traceback": traceback.format_exc()}
        )


@report_router.get('/{report_id}/section/{section_index}')
async def get_single_section(report_id: str, section_index: int):
    """
    Get single section content
    """
    try:
        section_path = ReportManager._get_section_path(report_id, section_index)

        if not os.path.exists(section_path):
            return JSONResponse(
                status_code=404,
                content={"success": False, "error": f"Section not found: section_{section_index:02d}.md"}
            )

        with open(section_path, 'r', encoding='utf-8') as f:
            content = f.read()

        return {
            "success": True,
            "data": {
                "filename": f"section_{section_index:02d}.md",
                "section_index": section_index,
                "content": content
            }
        }

    except Exception as e:
        logger.error(f"Failed to get section content: {str(e)}")
        return JSONResponse(
            status_code=500,
            content={"success": False, "error": str(e), "traceback": traceback.format_exc()}
        )


# ============== Report Status Check Endpoints ==============

@report_router.get('/check/{simulation_id}')
async def check_report_status(simulation_id: str):
    """
    Check if a simulation has a report and its status

    Used by the frontend to determine whether to unlock the Interview feature
    """
    try:
        report = ReportManager.get_report_by_simulation(simulation_id)

        has_report = report is not None
        report_status = report.status.value if report else None
        report_id = report.report_id if report else None

        interview_unlocked = has_report and report.status == ReportStatus.COMPLETED

        return {
            "success": True,
            "data": {
                "simulation_id": simulation_id,
                "has_report": has_report,
                "report_status": report_status,
                "report_id": report_id,
                "interview_unlocked": interview_unlocked
            }
        }

    except Exception as e:
        logger.error(f"Failed to check report status: {str(e)}")
        return JSONResponse(
            status_code=500,
            content={"success": False, "error": str(e), "traceback": traceback.format_exc()}
        )


# ============== Agent Log Endpoints ==============

@report_router.get('/{report_id}/agent-log')
async def get_agent_log(report_id: str, from_line: int = Query(0)):
    """
    Get detailed Report Agent execution log
    """
    try:
        log_data = ReportManager.get_agent_log(report_id, from_line=from_line)

        return {"success": True, "data": log_data}

    except Exception as e:
        logger.error(f"Failed to get Agent log: {str(e)}")
        return JSONResponse(
            status_code=500,
            content={"success": False, "error": str(e), "traceback": traceback.format_exc()}
        )


@report_router.get('/{report_id}/agent-log/stream')
async def stream_agent_log(report_id: str):
    """
    Get complete Agent log (fetch all at once)
    """
    try:
        logs = ReportManager.get_agent_log_stream(report_id)

        return {
            "success": True,
            "data": {
                "logs": logs,
                "count": len(logs)
            }
        }

    except Exception as e:
        logger.error(f"Failed to get Agent log: {str(e)}")
        return JSONResponse(
            status_code=500,
            content={"success": False, "error": str(e), "traceback": traceback.format_exc()}
        )


# ============== Console Log Endpoints ==============

@report_router.get('/{report_id}/console-log')
async def get_console_log(report_id: str, from_line: int = Query(0)):
    """
    Get Report Agent console output log
    """
    try:
        log_data = ReportManager.get_console_log(report_id, from_line=from_line)

        return {"success": True, "data": log_data}

    except Exception as e:
        logger.error(f"Failed to get console log: {str(e)}")
        return JSONResponse(
            status_code=500,
            content={"success": False, "error": str(e), "traceback": traceback.format_exc()}
        )


@report_router.get('/{report_id}/console-log/stream')
async def stream_console_log(report_id: str):
    """
    Get complete console log (fetch all at once)
    """
    try:
        logs = ReportManager.get_console_log_stream(report_id)

        return {
            "success": True,
            "data": {
                "logs": logs,
                "count": len(logs)
            }
        }

    except Exception as e:
        logger.error(f"Failed to get console log: {str(e)}")
        return JSONResponse(
            status_code=500,
            content={"success": False, "error": str(e), "traceback": traceback.format_exc()}
        )


# ============== Tool Call Endpoints (for debugging) ==============

@report_router.post('/tools/search')
async def search_graph_tool(req: SearchGraphToolRequest):
    """
    Graph search tool endpoint (for debugging)
    """
    try:
        from services.zep_tools import ZepToolsService

        tools = ZepToolsService()
        result = tools.search_graph(
            graph_id=req.graph_id,
            query=req.query,
            limit=req.limit
        )

        return {"success": True, "data": result.to_dict()}

    except Exception as e:
        logger.error(f"Graph search failed: {str(e)}")
        return JSONResponse(
            status_code=500,
            content={"success": False, "error": str(e), "traceback": traceback.format_exc()}
        )


@report_router.post('/tools/statistics')
async def get_graph_statistics_tool(req: GraphStatisticsRequest):
    """
    Graph statistics tool endpoint (for debugging)
    """
    try:
        from services.zep_tools import ZepToolsService

        tools = ZepToolsService()
        result = tools.get_graph_statistics(req.graph_id)

        return {"success": True, "data": result}

    except Exception as e:
        logger.error(f"Failed to get graph statistics: {str(e)}")
        return JSONResponse(
            status_code=500,
            content={"success": False, "error": str(e), "traceback": traceback.format_exc()}
        )
