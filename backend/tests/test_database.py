import os
from unittest.mock import MagicMock

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import text

from app.database import create_database_engine
from app.main import create_app


def test_missing_database_url_is_reported(monkeypatch):
    monkeypatch.delenv("DATABASE_URL", raising=False)
    monkeypatch.setattr("app.database.load_dotenv", lambda *args, **kwargs: None)
    with pytest.raises(RuntimeError, match="DATABASE_URL must be configured"):
        create_database_engine()


def test_engine_is_disposed_after_application_shutdown(monkeypatch):
    engine = MagicMock()
    monkeypatch.setattr("app.main.create_database_engine", lambda: engine)
    app = create_app()
    with TestClient(app):
        assert app.state.engine is engine
        engine.dispose.assert_not_called()
    engine.dispose.assert_called_once()


@pytest.mark.skipif(
    os.getenv("RUN_DATABASE_TESTS") != "1",
    reason="Set RUN_DATABASE_TESTS=1 with the local PostgreSQL container running",
)
def test_application_session_connects_to_postgres():
    app = create_app()
    with TestClient(app):
        with app.state.session_factory() as session:
            assert session.execute(text("SELECT 1")).scalar_one() == 1
            assert session.execute(text("SELECT current_database()")).scalar_one() == "uplift"
