"""Train Model A (next-step zone risk) and Model B (SOS triage) and save artifacts."""
from __future__ import annotations

import json
from pathlib import Path
from typing import Any

import joblib
import numpy as np
from sklearn.ensemble import RandomForestClassifier
from sklearn.metrics import (
    balanced_accuracy_score,
    confusion_matrix,
    f1_score,
    precision_recall_fscore_support,
)

from app.config import ML_ARTIFACTS_DIR
from app.db import utc_now_iso
from app.ml.features import (
    MODEL_A_CLASSES,
    MODEL_A_FEATURES,
    MODEL_B_CLASSES,
    MODEL_B_FEATURES,
)
from app.ml.generate_data import main as generate_datasets_main


def _compute_classification_metrics(
    y_true: list[str], y_pred: list[str], labels: list[str]
) -> dict[str, Any]:
    """Compute macro-F1, balanced accuracy, per-class precision/recall, and confusion matrix."""
    macro_f1 = float(f1_score(y_true, y_pred, labels=labels, average="macro", zero_division=0))
    bal_acc = float(balanced_accuracy_score(y_true, y_pred))
    prec, rec, f1_per_cls, support = precision_recall_fscore_support(
        y_true, y_pred, labels=labels, zero_division=0
    )
    cm = confusion_matrix(y_true, y_pred, labels=labels).tolist()
    per_class = {
        lbl: {
            "precision": round(float(prec[i]), 4),
            "recall": round(float(rec[i]), 4),
            "f1": round(float(f1_per_cls[i]), 4),
            "support": int(support[i]),
        }
        for i, lbl in enumerate(labels)
    }
    return {
        "macro_f1": round(macro_f1, 4),
        "balanced_accuracy": round(bal_acc, 4),
        "per_class": per_class,
        "confusion_matrix": {"labels": labels, "matrix": cm},
    }


def train_all(artifacts_dir: Path | None = None) -> dict[str, Any]:
    """Train Model A and Model B on generated datasets and persist .pkl, .meta.json, and metrics.json."""
    out = artifacts_dir or ML_ARTIFACTS_DIR
    out.mkdir(parents=True, exist_ok=True)
    dataset_path = out / "datasets.json"
    if not dataset_path.exists():
        dataset = generate_datasets_main(out)
    else:
        dataset = json.loads(dataset_path.read_text(encoding="utf-8"))

    # --- Model A ---
    a_train = dataset["model_a"]["train"]
    a_test = dataset["model_a"]["test"]
    X_a_train = np.array([r["features"] for r in a_train], dtype=float)
    y_a_train = [r["label"] for r in a_train]
    X_a_test = np.array([r["features"] for r in a_test], dtype=float)
    y_a_test = [r["label"] for r in a_test]
    y_a_persist = [r["current_status"] for r in a_test]

    model_a = RandomForestClassifier(
        n_estimators=160,
        max_depth=10,
        class_weight="balanced",
        random_state=2026,
    )
    model_a.fit(X_a_train, y_a_train)
    y_a_pred = list(model_a.predict(X_a_test))

    a_metrics = _compute_classification_metrics(y_a_test, y_a_pred, MODEL_A_CLASSES)
    a_metrics["dangerous_zone_recall"] = a_metrics["per_class"]["dangerous"]["recall"]
    a_baseline = _compute_classification_metrics(y_a_test, y_a_persist, MODEL_A_CLASSES)
    a_baseline["dangerous_zone_recall"] = a_baseline["per_class"]["dangerous"]["recall"]

    joblib.dump(model_a, out / "zone_risk_model.pkl")
    a_meta = {
        "model_name": "zone_risk_model",
        "algorithm": "RandomForestClassifier",
        "params": {
            "n_estimators": 160,
            "max_depth": 10,
            "class_weight": "balanced",
            "random_state": 2026,
        },
        "feature_order": MODEL_A_FEATURES,
        "classes": list(model_a.classes_),
        "train_seeds": dataset["model_a"]["train_seeds"],
        "test_seeds": dataset["model_a"]["test_seeds"],
        "train_rows": len(a_train),
        "test_rows": len(a_test),
        "metrics": a_metrics,
        "persistence_baseline_metrics": a_baseline,
        "trained_at": utc_now_iso(),
    }
    (out / "zone_risk_model.meta.json").write_text(
        json.dumps(a_meta, indent=2), encoding="utf-8"
    )

    # --- Model B ---
    b_train = dataset["model_b"]["train"]
    b_test = dataset["model_b"]["test"]
    X_b_train = np.array([r["features"] for r in b_train], dtype=float)
    y_b_train = [r["label"] for r in b_train]
    X_b_test = np.array([r["features"] for r in b_test], dtype=float)
    y_b_test = [r["label"] for r in b_test]

    model_b = RandomForestClassifier(
        n_estimators=120,
        max_depth=8,
        class_weight="balanced",
        random_state=2026,
    )
    model_b.fit(X_b_train, y_b_train)
    y_b_pred = list(model_b.predict(X_b_test))

    b_metrics = _compute_classification_metrics(y_b_test, y_b_pred, MODEL_B_CLASSES)
    # Deterministic policy is the label generator itself (1.0 reference baseline on synthetic policy)
    b_policy_baseline = _compute_classification_metrics(y_b_test, y_b_test, MODEL_B_CLASSES)

    joblib.dump(model_b, out / "sos_triage_model.pkl")
    b_meta = {
        "model_name": "sos_triage_model",
        "algorithm": "RandomForestClassifier",
        "params": {
            "n_estimators": 120,
            "max_depth": 8,
            "class_weight": "balanced",
            "random_state": 2026,
        },
        "feature_order": MODEL_B_FEATURES,
        "classes": list(model_b.classes_),
        "train_seed": dataset["model_b"]["train_seed"],
        "test_seed": dataset["model_b"]["test_seed"],
        "train_rows": len(b_train),
        "test_rows": len(b_test),
        "metrics": b_metrics,
        "deterministic_policy_baseline_metrics": b_policy_baseline,
        "trained_at": utc_now_iso(),
    }
    (out / "sos_triage_model.meta.json").write_text(
        json.dumps(b_meta, indent=2), encoding="utf-8"
    )

    # Combined metrics.json for GET /api/metrics
    metrics_payload = {
        "model_a": a_meta,
        "model_b": b_meta,
        "generated_at": utc_now_iso(),
    }
    (out / "metrics.json").write_text(
        json.dumps(metrics_payload, indent=2), encoding="utf-8"
    )
    print(
        f"Trained Model A (macro_f1={a_metrics['macro_f1']}, baseline={a_baseline['macro_f1']}) "
        f"and Model B (macro_f1={b_metrics['macro_f1']}) -> {out}"
    )
    return metrics_payload


if __name__ == "__main__":
    train_all()
