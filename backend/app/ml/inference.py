"""Runtime ML inference and graceful fallback for Model A and Model B."""
from __future__ import annotations

import json
from pathlib import Path
from typing import Any

import joblib
import numpy as np

from app.config import ML_ARTIFACTS_DIR
from app.ml.features import (
    compute_distance_to_danger_hops,
    deterministic_triage_policy,
    extract_model_a_features,
    extract_model_b_features,
)
from app.services.simulation import derive_zone_status


class ModelRegistry:
    """Loads Model A and Model B artifacts and provides active inference or canonical fallback."""

    def __init__(self, artifacts_dir: Path | None = None) -> None:
        self.artifacts_dir = artifacts_dir or ML_ARTIFACTS_DIR
        self.model_a: Any = None
        self.model_b: Any = None
        self.model_a_meta: dict[str, Any] = {}
        self.model_b_meta: dict[str, Any] = {}
        self.metrics: dict[str, Any] = {}
        self.model_a_status: str = "fallback"
        self.model_b_status: str = "fallback"
        self.reload()

    def reload(self) -> None:
        """Load .pkl models and metadata; fall back cleanly if missing or corrupted."""
        a_path = self.artifacts_dir / "zone_risk_model.pkl"
        a_meta_path = self.artifacts_dir / "zone_risk_model.meta.json"
        b_path = self.artifacts_dir / "sos_triage_model.pkl"
        b_meta_path = self.artifacts_dir / "sos_triage_model.meta.json"
        metrics_path = self.artifacts_dir / "metrics.json"

        try:
            if a_path.exists():
                self.model_a = joblib.load(a_path)
                self.model_a_status = "active"
                if a_meta_path.exists():
                    self.model_a_meta = json.loads(a_meta_path.read_text(encoding="utf-8"))
            else:
                self.model_a = None
                self.model_a_status = "fallback"
        except Exception:
            self.model_a = None
            self.model_a_status = "fallback"

        try:
            if b_path.exists():
                self.model_b = joblib.load(b_path)
                self.model_b_status = "active"
                if b_meta_path.exists():
                    self.model_b_meta = json.loads(b_meta_path.read_text(encoding="utf-8"))
            else:
                self.model_b = None
                self.model_b_status = "fallback"
        except Exception:
            self.model_b = None
            self.model_b_status = "fallback"

        try:
            if metrics_path.exists():
                self.metrics = json.loads(metrics_path.read_text(encoding="utf-8"))
            else:
                self.metrics = {}
        except Exception:
            self.metrics = {}

    def predict_zone_risk(
        self, zone: dict[str, Any], thresholds: dict[str, Any] | None = None
    ) -> dict[str, Any]:
        """Predict next-step zone status and class probabilities."""
        current_status = derive_zone_status(float(zone["hazard_intensity"]), thresholds)
        if self.model_a is not None and self.model_a_status == "active":
            try:
                feats = np.array([extract_model_a_features(zone)], dtype=float)
                probs_raw = self.model_a.predict_proba(feats)[0]
                classes = list(self.model_a.classes_)
                prob_map = {c: float(probs_raw[i]) for i, c in enumerate(classes)}
                p_safe = prob_map.get("safe", 0.0)
                p_warning = prob_map.get("warning", 0.0)
                p_dangerous = prob_map.get("dangerous", 0.0)
                total = p_safe + p_warning + p_dangerous
                if total > 0:
                    p_safe /= total
                    p_warning /= total
                    p_dangerous /= total
                else:
                    p_safe, p_warning, p_dangerous = 1.0, 0.0, 0.0
                # Ensure exact sum ~1.0
                best_class = max(
                    [("safe", p_safe), ("warning", p_warning), ("dangerous", p_dangerous)],
                    key=lambda kv: kv[1],
                )[0]
                risk_confidence = max(p_safe, p_warning, p_dangerous)
                return {
                    "predicted_next_status": best_class,
                    "p_safe": round(p_safe, 6),
                    "p_warning": round(p_warning, 6),
                    "p_dangerous": round(p_dangerous, 6),
                    "risk_confidence": round(risk_confidence, 6),
                    "model_status": "active",
                }
            except Exception:
                pass

        # Persistence fallback: one-hot on physical current_status, risk_confidence = 0.0
        return {
            "predicted_next_status": current_status,
            "p_safe": 1.0 if current_status == "safe" else 0.0,
            "p_warning": 1.0 if current_status == "warning" else 0.0,
            "p_dangerous": 1.0 if current_status == "dangerous" else 0.0,
            "risk_confidence": 0.0,
            "model_status": "fallback",
        }

    def predict_sos_triage(
        self,
        sos: dict[str, Any],
        zones: list[dict[str, Any]],
        roads: list[dict[str, Any]],
    ) -> dict[str, Any]:
        """Predict SOS urgency priority, triage_score, triage_confidence, and needs_manual_review."""
        hops = compute_distance_to_danger_hops(sos["zone_id"], zones, roads)
        feats = extract_model_b_features(sos, hops)
        policy_label, policy_score = deterministic_triage_policy(feats)

        if self.model_b is not None and self.model_b_status == "active":
            try:
                X = np.array([feats], dtype=float)
                probs_raw = self.model_b.predict_proba(X)[0]
                classes = list(self.model_b.classes_)
                prob_map = {c: float(probs_raw[i]) for i, c in enumerate(classes)}
                predicted = max(
                    [(c, prob_map.get(c, 0.0)) for c in ("routine", "urgent", "immediate")],
                    key=lambda kv: kv[1],
                )[0]
                confidence = max(prob_map.values())
                # Continuous triage_score weighted by class probabilities
                triage_score = (
                    0.2 * prob_map.get("routine", 0.0)
                    + 0.55 * prob_map.get("urgent", 0.0)
                    + 0.95 * prob_map.get("immediate", 0.0)
                )
                return {
                    "predicted_priority": predicted,
                    "triage_score": round(max(0.0, min(1.0, triage_score)), 6),
                    "triage_confidence": round(max(0.0, min(1.0, confidence)), 6),
                    "needs_manual_review": confidence < 0.65,
                    "model_status": "active",
                }
            except Exception:
                pass

        return {
            "predicted_priority": policy_label,
            "triage_score": round(policy_score, 6),
            "triage_confidence": 0.0,
            "needs_manual_review": True,
            "model_status": "fallback",
        }


registry = ModelRegistry()
