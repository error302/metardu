"""
METARDU Python Compute Worker
FastAPI service for heavy survey computations.
Invoked by Next.js via callPythonCompute() from @/lib/pythonService.
"""

import logging
import time
import uuid
import asyncio
from logging.handlers import RotatingFileHandler
from fastapi import FastAPI, HTTPException, Request, Response
from pydantic import BaseModel
from typing import Optional, Any
from starlette.responses import JSONResponse
import hmac
import math
import json
import os
from pathlib import Path

# This is wire/implementation compatibility, never a field-accuracy certificate.
# Shared with the application so an older healthy worker cannot silently stand
# in for a task whose input/result semantics have changed.
COMPUTE_CONTRACT = json.loads(Path(__file__).with_name("compute-contract.json").read_text(encoding="utf-8"))

# ─── Structured Logging ──────────────────────────────────────────────────────
# Emits JSON lines to stdout so `docker compose logs -f metardu-worker` is
# machine-parseable (surveys observability: request IDs, latency, task names,
# status codes). Also writes a rotating file inside the container for
# long-term retention without unbounded disk growth.
class JsonFormatter(logging.Formatter):
    def format(self, record: logging.LogRecord) -> str:
        entry = {
            "ts": self.formatTime(record, "%Y-%m-%dT%H:%M:%S%z"),
            "level": record.levelname,
            "logger": record.name,
            "msg": record.getMessage(),
        }
        for key in ("request_id", "task", "path", "method", "status", "latency_ms", "points"):
            val = getattr(record, key, None)
            if val is not None:
                entry[key] = val
        if record.exc_info:
            entry["exc"] = self.formatException(record.exc_info)
        return json.dumps(entry)


def setup_logging() -> logging.Logger:
    logger = logging.getLogger("metardu.worker")
    if logger.handlers:
        return logger
    logger.setLevel(logging.INFO)

    console = logging.StreamHandler()
    console.setFormatter(JsonFormatter())
    logger.addHandler(console)

    try:
        handler = RotatingFileHandler(
            "/tmp/metardu-worker.log", maxBytes=5 * 1024 * 1024, backupCount=2, encoding="utf-8"
        )
        handler.setFormatter(JsonFormatter())
        logger.addHandler(handler)
    except OSError:
        pass  # read-only FS — console only

    return logger


logger = setup_logging()

# ─── OSM Feature Servers (Pyrosm, Pyosmium, OSMPythonTools) ────────────────
# These routers add OSM data capabilities:
#   - /osm/features      — Pyrosm local PBF parsing (buildings, roads, POIs)
#   - /osm/stream-extract — optional local-PBF extract (unprovisioned by default)
#   - /osm/nearby-features — OSMPythonTools Overpass queries for deed plans
#   - /osm/auto-abuttals  — Auto-populate deed plan abuttals from OSM
try:
    from osm_feature_server import router as osm_features_router
    app_osm_features = osm_features_router
except ImportError as e:
    logger.warning("OSM feature server not available", exc_info=e)
    app_osm_features = None

try:
    from osm_streaming import stream_router as osm_stream_router
    app_osm_stream = osm_stream_router
except ImportError as e:
    logger.warning("OSM streaming not available", exc_info=e)
    app_osm_stream = None

try:
    from osm_overpass import overpass_router as osm_overpass_router
    app_osm_overpass = osm_overpass_router
except ImportError as e:
    logger.warning("OSM Overpass not available", exc_info=e)
    app_osm_overpass = None

app = FastAPI(title="METARDU Compute Worker", version="0.1.0")

# ─── Register OSM Routers ───────────────────────────────────────────────────
if app_osm_features:
    app.include_router(app_osm_features)
if app_osm_stream:
    app.include_router(app_osm_stream)
if app_osm_overpass:
    app.include_router(app_osm_overpass)

# --- Worker Secret: MUST be set via environment variable ---
WORKER_SECRET = os.environ.get("WORKER_SECRET", "")
if not WORKER_SECRET:
    # In development, allow a default. In production, this MUST be set.
    if os.environ.get("ENVIRONMENT", "production") == "development":
        WORKER_SECRET = "dev-worker-secret"
    else:
        logger.warning("WORKER_SECRET not set — all compute requests will be rejected")

# --- Constants (Kenya Survey Regulations 1994) ---
LEVELLING_TOLERANCE_MM_PER_SQRTKM = 10  # 10√K mm — RDM 1.1 (2025) Table 5.1
ANGULAR_MISCLOSURE_COEFFICIENT = 15     # 15″√N seconds
LINEAR_MISCLOSURE_URBAN = 10000          # 1:10000
LINEAR_MISCLOSURE_RURAL = 5000           # 1:5000

# --- Task Registry ---
TASK_REGISTRY: dict[str, callable] = {}

def register_task(name: str):
    """Decorator to register a computation task."""
    def decorator(func):
        TASK_REGISTRY[name] = func
        return func
    return decorator


from pointcloud_processor import parse_lidar_payload


@register_task("parse_lidar")
async def parse_lidar(params: dict[str, Any]) -> Any:
    """Read bounded LAS/LAZ point previews without guessing their source CRS."""
    return await asyncio.to_thread(parse_lidar_payload, params)

# --- Auth Middleware ---
@app.middleware("http")
async def verify_worker_secret(request: Request, call_next):
    request_id = request.headers.get("X-Request-Id") or uuid.uuid4().hex[:12]
    start = time.perf_counter()
    status_code = None
    try:
        if request.url.path == "/health":
            return await call_next(request)
        if not WORKER_SECRET:
            status_code = 503
            return JSONResponse(status_code=503, content={"detail": "Worker secret not configured"})
        secret = request.headers.get("X-Worker-Secret", "")
        # Use constant-time comparison to prevent timing attacks
        if not hmac.compare_digest(secret, WORKER_SECRET):
            logger.warning(
                "auth_rejected",
                extra={"request_id": request_id, "path": request.url.path, "method": request.method},
            )
            status_code = 403
            return JSONResponse(status_code=403, content={"detail": "Invalid worker secret"})
        response = await call_next(request)
        status_code = response.status_code
        return response
    finally:
        latency_ms = round((time.perf_counter() - start) * 1000, 2)
        logger.info(
            "request",
            extra={
                "request_id": request_id,
                "path": request.url.path,
                "method": request.method,
                "status": status_code,
                "latency_ms": latency_ms,
            },
        )

# --- Models ---
class ComputeRequest(BaseModel):
    task: str
    params: dict[str, Any]
    contract: Optional[str] = None

class ComputeResponse(BaseModel):
    success: bool
    data: Optional[Any] = None
    error: Optional[str] = None
    task: Optional[str] = None
    contract: Optional[str] = None

# --- Health Check ---
@app.get("/health")
async def health():
    return {"status": "ok", "service": "metardu-compute-worker", "version": "0.1.0"}


@app.get("/capabilities")
async def capabilities(response: Response):
    # Authentication is enforced by the same middleware as /compute. Expose
    # only contracts for handlers actually registered in this process.
    response.headers["Cache-Control"] = "private, no-store"
    return {
        "protocol": COMPUTE_CONTRACT["protocol"],
        "tasks": {name: contract for name, contract in COMPUTE_CONTRACT["tasks"].items()
                  if name in TASK_REGISTRY},
    }

# --- Task Dispatcher ---
@app.post("/compute")
async def compute(request: ComputeRequest):
    start = time.perf_counter()
    task_name = request.task
    contract = COMPUTE_CONTRACT["tasks"].get(task_name)
    if request.contract is not None and (contract is None or request.contract != contract):
        return JSONResponse(status_code=409, content={
            "success": False, "error": "Compute task contract is incompatible; review the application/worker release.",
        })
    if task_name not in TASK_REGISTRY:
        available = list(TASK_REGISTRY.keys())
        logger.warning("unknown_task", extra={"task": task_name})
        return ComputeResponse(
            success=False,
            error=f"Unknown task: {request.task}. Available: {available}"
        )
    try:
        result = await TASK_REGISTRY[task_name](request.params)
        latency_ms = round((time.perf_counter() - start) * 1000, 2)
        points = None
        if isinstance(result, dict):
            points = result.get("pointCount") or result.get("points")
            if isinstance(points, (list, dict)):
                points = len(points) if isinstance(points, list) else None
        logger.info(
            "compute_ok",
            extra={"task": task_name, "latency_ms": latency_ms, "points": points},
        )
        return ComputeResponse(success=True, data=result, task=task_name, contract=contract)
    except Exception as e:
        latency_ms = round((time.perf_counter() - start) * 1000, 2)
        logger.error(
            "compute_error",
            exc_info=e,
            extra={"task": task_name, "latency_ms": latency_ms},
        )
        return ComputeResponse(success=False, error=str(e))

# --- List Tasks ---
@app.get("/tasks")
async def list_tasks():
    return {"tasks": list(TASK_REGISTRY.keys())}

# ============================================================
# REGISTERED COMPUTATION TASKS
# ============================================================

@register_task("bowditch_traverse")
async def bowditch_traverse(params: dict):
    """Bowditch Compass Rule traverse adjustment per Survey Regulations 1994."""
    observations = params.get("observations", [])
    start_e = params.get("start_easting", 0)
    start_n = params.get("start_northing", 0)
    close_e = params.get("closing_easting", None)
    close_n = params.get("closing_northing", None)
    n = len(observations)
    if n == 0:
        raise ValueError("No observations provided")

    total_dist = 0
    sum_dn = 0
    sum_de = 0
    legs = []

    curr_e, curr_n = start_e, start_n

    for i, obs in enumerate(observations):
        bearing_rad = math.radians(obs["bearing"])
        dist = obs["distance"]
        dn = dist * math.cos(bearing_rad)
        de = dist * math.sin(bearing_rad)

        total_dist += dist
        sum_dn += dn
        sum_de += de

        curr_n += dn
        curr_e += de

        legs.append({
            "from": obs.get("from", f"P{i}"),
            "to": obs.get("to", f"P{i+1}"),
            "distance": dist,
            "bearing": obs["bearing"],
            "raw_delta_n": dn,
            "raw_delta_e": de,
            "easting": curr_e,
            "northing": curr_n,
            "correction_n": 0,
            "correction_e": 0,
            "adj_easting": curr_e,
            "adj_northing": curr_n,
        })

    # Closing error
    error_n = (close_n - curr_n) if close_n is not None else -sum_dn
    error_e = (close_e - curr_e) if close_e is not None else -sum_de
    linear_error = math.sqrt(error_n**2 + error_e**2)
    precision = total_dist / linear_error if linear_error > 0 else float('inf')

    # Angular misclosure (if angles provided)
    angles = [obs.get("angle") for obs in observations if obs.get("angle") is not None]
    ea = 0
    if len(angles) == n:
        ea_deg = sum(angles) - (2 * n - 4) * 90
        ea = ea_deg * 3600  # convert to seconds
        tolerance_ea = ANGULAR_MISCLOSURE_COEFFICIENT * math.sqrt(n)

    # Bowditch corrections
    curr_e, curr_n = start_e, start_n
    for leg in legs:
        corr_n = -(error_n * leg["distance"] / total_dist) if total_dist > 0 else 0
        corr_e = -(error_e * leg["distance"] / total_dist) if total_dist > 0 else 0
        leg["correction_n"] = corr_n
        leg["correction_e"] = corr_e
        curr_n += leg["raw_delta_n"] + corr_n
        curr_e += leg["raw_delta_e"] + corr_e
        leg["adj_northing"] = curr_n
        leg["adj_easting"] = curr_e

    # Area via Shoelace
    area = 0
    adj_coords = [(leg["adj_easting"], leg["adj_northing"]) for leg in legs]
    for i in range(len(adj_coords)):
        j = (i + 1) % len(adj_coords)
        area += adj_coords[i][0] * adj_coords[j][1]
        area -= adj_coords[i][1] * adj_coords[j][0]
    area = abs(area) / 2

    return {
        "legs": legs,
        "closing_error_e": error_e,
        "closing_error_n": error_n,
        "linear_misclosure_m": linear_error,
        "precision_ratio": precision,
        "total_distance": total_dist,
        "area_sqm": area,
        "area_ha": area / 10000,
        "angular_misclosure_sec": ea if angles else None,
        "angular_tolerance_sec": ANGULAR_MISCLOSURE_COEFFICIENT * math.sqrt(n) if angles else None,
        "passes_urban": precision >= LINEAR_MISCLOSURE_URBAN,
        "passes_rural": precision >= LINEAR_MISCLOSURE_RURAL,
    }

def _levelling_reading(obs: dict, key: str):
    """Return a staff reading, preserving an absent value as None (never zero)."""
    value = obs.get(key)
    if value is None or value == "":
        return None
    try:
        reading = float(value)
    except (TypeError, ValueError):
        return None
    return reading


@register_task("levelling_closure")
async def levelling_closure(params: dict):
    """Rise & Fall level book with a 10√K mm closure check.

    Intermediate sights (IS) are reduced from the current instrument height but
    are not turning points: they never change the height of collimation or the
    ΣBS − ΣFS check. A missing closing RL (or an unreducible row) yields an
    explicit not-evaluated verdict instead of a pass.
    """
    observations = params.get("observations", [])
    start_rl = params.get("start_rl", 0)
    close_rl = params.get("closing_rl", None)
    total_distance_m = params.get("total_distance_m", 0)

    K = total_distance_m / 1000  # km
    tolerance_mm = LEVELLING_TOLERANCE_MM_PER_SQRTKM * math.sqrt(K) if K > 0 else None

    current_rl = float(start_rl)
    hi = None  # height of instrument (collimation)
    rf_results = []
    sum_bs = 0.0
    sum_fs = 0.0
    sum_rise = 0.0
    sum_fall = 0.0
    unresolved = False

    for obs in observations:
        bs = _levelling_reading(obs, "backsight")
        fs = _levelling_reading(obs, "foresight")
        is_ = _levelling_reading(obs, "intermediate")

        rl = current_rl
        diff = None

        # A foresight closes the setup: reduce it against the current HI first.
        if fs is not None:
            sum_fs += fs
            if hi is None:
                unresolved = True
                rl = None
            else:
                rl = hi - fs
            hi = None

        # A backsight opens the next setup from the (new) reduced level.
        if bs is not None:
            sum_bs += bs
            hi = (rl if rl is not None else current_rl) + bs

        # An intermediate sight is reduced from the HI but never moves it.
        if is_ is not None and fs is None:
            if hi is None:
                unresolved = True
                rl = None
            else:
                rl = hi - is_

        if rl is not None:
            diff = rl - current_rl
            current_rl = rl
            if diff > 0:
                sum_rise += diff
            elif diff < 0:
                sum_fall += -diff

        rf_results.append({
            "station": obs.get("station", ""),
            "bs": bs, "is": is_, "fs": fs,
            "rise": diff if diff is not None and diff > 0 else (0.0 if diff is not None else None),
            "fall": -diff if diff is not None and diff < 0 else (0.0 if diff is not None else None),
            "rl": rl,
            "distance": obs.get("distance", 0),
        })

    check1 = sum_bs - sum_fs
    check2 = sum_rise - sum_fall
    check3 = current_rl - start_rl

    if close_rl is None:
        closure_mm = None
        passes = None
        closure_status = "not_evaluated"
        not_evaluated_reason = "No closing RL was supplied."
    elif unresolved:
        closure_mm = None
        passes = None
        closure_status = "not_evaluated"
        not_evaluated_reason = "A sight could not be reduced (missing instrument height)."
    else:
        closure_mm = abs(current_rl - close_rl) * 1000
        if tolerance_mm is None:
            passes = None
            closure_status = "not_evaluated"
            not_evaluated_reason = "Run length is required to compute the closure tolerance."
        else:
            passes = closure_mm <= tolerance_mm
            closure_status = "acceptable" if passes else "excessive"
            not_evaluated_reason = None

    return {
        "method": "rise_fall",
        "results": rf_results,
        "sums": {
            "sum_bs": sum_bs, "sum_fs": sum_fs,
            "sum_rise": sum_rise, "sum_fall": sum_fall,
            "check_bs_minus_fs": check1,
            "check_rise_minus_fall": check2,
            "check_last_minus_first": check3,
            "arithmetic_agree": not unresolved and abs(check1 - check2) < 0.001 and abs(check2 - check3) < 0.001,
        },
        "closure_mm": closure_mm,
        "tolerance_mm": tolerance_mm,
        "passes": passes,
        "closure_status": closure_status,
        "not_evaluated_reason": not_evaluated_reason,
        "k_km": K,
    }


# ============================================================
# GNSS BASELINE PROCESSING (RTKLIB integration — audit C9)
# ============================================================

from rtklib_baseline import process_rnx2rtkp_baseline

@register_task("gnss_baseline_process")
async def gnss_baseline_process(params: dict):
    """
    Process a GNSS baseline using RTKLIB's rnx2rtkp.

    Parameters:
      rover_rinex: str — Rover station RINEX observation file content
      base_rinex:  str — Base station RINEX observation file content
      nav_rinex:   str — RINEX navigation file content
      base_position: known latitude, longitude, and ellipsoidal height
      options:     dict — mode, frequency, elevation_mask, ambiguity_resolution

    Returns: dict with rover position, sigmas, quality, sat_count, ratio
    """
    return await asyncio.to_thread(process_rnx2rtkp_baseline, params)


# ─── GNSS RINEX Processing (Task 2: country-boundary-grade trust) ───────────
# Registered as: gnss_process_rinex / gnss_process_rinex_multi
# Provides: RINEX parsing → SPP position with full covariance matrix.
# See gnss_processor.py for the full implementation (audit C9 follow-up:
# the SPP engine is real — IS-GPS-200 satellite positions, WLS solver,
# SP3 precise ephemeris support, honest SPP/SPP-IF/SPP-SP3 labelling).

from gnss_processor import (
    process_rinex as _process_rinex,
    process_rinex_multi as _process_rinex_multi,
)


@register_task("gnss_process_rinex")
async def gnss_process_rinex(params: dict[str, Any]) -> Any:
    """
    Process a RINEX observation file and compute a position via SPP.

    Params:
      - rinex_obs: base64-encoded RINEX observation file
      - rinex_nav: (optional) base64-encoded RINEX navigation file
      - use_precise_ephemeris: bool (default: false) — fetch IGS SP3
      - station_name: optional station identifier

    Returns:
      { latitude, longitude, height, ecef, covariance, rms, n_satellites,
        method, n_epochs, station_name, sigma_m, dop, satellites,
        ephemeris, accuracy_note, warnings, ... }

    CPU/network-bound (ephemeris auto-download + per-epoch least squares),
    so it runs in a worker thread to keep the event loop responsive.
    """
    return await asyncio.to_thread(_process_rinex, params)


@register_task("gnss_process_rinex_multi")
async def gnss_process_rinex_multi(params: dict[str, Any]) -> Any:
    """
    Multi-station SPP: solve every uploaded observation file, then report
    pairwise station baselines (differential SPP — metre-level, honestly
    labelled, with a pointer to the RTKLIB processor for survey grade).

    Params:
      - files: list of { filename, stationId, fileType: 'OBS'|'NAV',
                         content: base64 }
      - use_precise_ephemeris: bool (optional)

    Returns:
      { stations: [...], baselines: [...], notes: [...] }
    """
    return await asyncio.to_thread(_process_rinex_multi, params)


if __name__ == "__main__":
    import uvicorn
    uvicorn.run(app, host="0.0.0.0", port=8000)
