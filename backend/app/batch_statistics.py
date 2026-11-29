"""Descriptive statistics over stored input rows; no predictions or training."""
from statistics import mean


def summarize_features(rows: list[dict]) -> dict:
    names = sorted({name for row in rows for name in row})
    n = len(rows)
    features = []
    for name in names:
        values = [row[name] for row in rows if row.get(name) is not None]
        features.append({"name": name, "valid_count": len(values), "missing_count": n-len(values),
                         "mean": mean(values) if values else None,
                         "min": min(values) if values else None, "max": max(values) if values else None})
    age_bins = [{"label": label, "count": 0} for label in ("<25", "25–34", "35–44", "45–54", "55+", "Thiếu")]
    if "age" in names:
        for row in rows:
            age = row.get("age")
            i = 5 if age is None else 0 if age < 25 else 1 if age < 35 else 2 if age < 45 else 3 if age < 55 else 4
            age_bins[i]["count"] += 1
    else:
        age_bins = []
    return {"total_customers": n, "features": features, "age_distribution": age_bins}
