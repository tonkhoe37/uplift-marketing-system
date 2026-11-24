from fastapi.testclient import TestClient

from app.main import create_app


def test_app_starts_and_serves_documentation():
    with TestClient(create_app()) as client:
        assert client.get("/docs").status_code == 200
        schema = client.get("/openapi.json").json()
        assert schema["paths"] == {}


def test_default_frontend_origin_is_allowed(monkeypatch):
    monkeypatch.delenv("CORS_ALLOWED_ORIGINS", raising=False)
    with TestClient(create_app()) as client:
        response = client.options(
            "/api/v1/config",
            headers={
                "Origin": "http://localhost:5173",
                "Access-Control-Request-Method": "GET",
            },
        )
    assert response.status_code == 200
    assert response.headers["access-control-allow-origin"] == "http://localhost:5173"


def test_configured_origins_replace_default(monkeypatch):
    monkeypatch.setenv(
        "CORS_ALLOWED_ORIGINS", "http://localhost:5174, http://localhost:5175"
    )
    with TestClient(create_app()) as client:
        for origin in ["http://localhost:5174", "http://localhost:5175"]:
            response = client.options(
                "/api/v1/config",
                headers={"Origin": origin, "Access-Control-Request-Method": "POST"},
            )
            assert response.headers["access-control-allow-origin"] == origin
        rejected = client.options(
            "/api/v1/config",
            headers={
                "Origin": "http://localhost:5173",
                "Access-Control-Request-Method": "GET",
            },
        )
    assert rejected.status_code == 400
    assert "access-control-allow-origin" not in rejected.headers
