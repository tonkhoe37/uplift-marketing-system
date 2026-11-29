import os
from collections.abc import Iterator
from pathlib import Path

from fastapi import Request
from dotenv import load_dotenv
from sqlalchemy import create_engine
from sqlalchemy.engine import Engine
from sqlalchemy.orm import DeclarativeBase, Session


class Base(DeclarativeBase):
    pass


def create_database_engine() -> Engine:
    load_dotenv(Path(__file__).resolve().parents[1] / ".env", override=False)
    database_url = os.getenv("DATABASE_URL")
    if not database_url:
        raise RuntimeError("DATABASE_URL must be configured before connecting to PostgreSQL")
    return create_engine(database_url, pool_pre_ping=True)


def get_session(request: Request) -> Iterator[Session]:
    with request.app.state.session_factory() as session:
        yield session
