"""Pydantic request schemas for SANCTUARY OS REST Contract v1.0.2."""
from __future__ import annotations

from typing import Any, Literal
from pydantic import BaseModel, Field


class SimulationControlRequest(BaseModel):
    action: Literal["start", "pause"]
    tick_interval_ms: int = Field(default=5000, ge=1000, le=60000)
    expected_state_version: int = Field(ge=1)
    scenario_generation: int = Field(ge=1)
    client_id: str = Field(min_length=1)
    idempotency_key: str = Field(min_length=1)


class SimulationStepRequest(BaseModel):
    expected_state_version: int = Field(ge=1)
    scenario_generation: int = Field(ge=1)
    client_id: str = Field(min_length=1)
    idempotency_key: str = Field(min_length=1)


class ScenarioApplyRequest(BaseModel):
    expected_state_version: int = Field(ge=1)
    scenario_generation: int = Field(ge=1)
    client_id: str = Field(min_length=1)
    idempotency_key: str = Field(min_length=1)
    event_type: Literal[
        "zone_hazard_set",
        "zone_status_override",
        "road_block",
        "shelter_status",
        "shelter_capacity",
        "population_surge",
        "stock_shock",
        "comms_blackout",
        "mitigation_set",
        "add_hazard_type",
    ]
    payload: dict[str, Any]


class DemoResetRequest(BaseModel):
    confirm: bool
    expected_state_version: int = Field(ge=1)
    scenario_generation: int = Field(ge=1)
    client_id: str = Field(min_length=1)
    idempotency_key: str = Field(min_length=1)


class ZoneOverrideRequest(BaseModel):
    override_status: Literal["safe", "warning", "dangerous"] | None = None
    reason: str = ""
    expected_state_version: int = Field(ge=1)
    scenario_generation: int = Field(ge=1)
    client_id: str = Field(min_length=1)
    idempotency_key: str = Field(min_length=1)


class SOSCreateRequest(BaseModel):
    client_id: str = Field(min_length=1)
    idempotency_key: str = Field(min_length=1)
    scenario_generation: int = Field(ge=1)
    zone_id: str = Field(min_length=1)
    group_size: int = Field(ge=1, le=500)
    injury_level: int = Field(ge=0, le=3)
    mobility_limit: int = Field(default=0, ge=0, le=1)
    supply_need: Literal["none", "food", "energy", "medical", "all"] = "none"
    note: str = ""


class SOSOverrideRequest(BaseModel):
    manual_priority: Literal["routine", "urgent", "immediate"] | None = None
    reason: str = ""
    expected_state_version: int = Field(ge=1)
    scenario_generation: int = Field(ge=1)
    client_id: str = Field(min_length=1)
    idempotency_key: str = Field(min_length=1)


class RoutePlanRequest(BaseModel):
    zone_id: str = Field(min_length=1)
    group_size: int = Field(ge=1, le=500)
    preferred_shelter_id: str | None = None


class AssignmentUpdateRequest(BaseModel):
    client_id: str = Field(min_length=1)
    idempotency_key: str = Field(min_length=1)
    scenario_generation: int = Field(ge=1)
    expected_state_version: int = Field(ge=1)
    status: Literal["en_route", "arrived", "cancelled"]
    responder_id: str | None = None


class HazardReportCreateRequest(BaseModel):
    client_id: str = Field(min_length=1)
    idempotency_key: str = Field(min_length=1)
    scenario_generation: int = Field(ge=1)
    zone_id: str = Field(min_length=1)
    road_id: str | None = None
    hazard_type: str = Field(min_length=1)
    severity: int = Field(ge=1, le=5)
    note: str = ""


class HazardReportReviewRequest(BaseModel):
    review_status: Literal["approved", "rejected"]
    expected_state_version: int = Field(ge=1)
    scenario_generation: int = Field(ge=1)
    client_id: str = Field(min_length=1)
    idempotency_key: str = Field(min_length=1)


class ShelterOccupancyRequest(BaseModel):
    client_id: str = Field(min_length=1)
    idempotency_key: str = Field(min_length=1)
    scenario_generation: int = Field(ge=1)
    expected_state_version: int = Field(ge=1)
    occupancy_delta: int
    reason: str = ""


class ResourceAllocateRequest(BaseModel):
    commit: bool = False
    expected_state_version: int | None = Field(default=None, ge=1)
    scenario_generation: int | None = Field(default=None, ge=1)
    client_id: str | None = None
    idempotency_key: str | None = None
