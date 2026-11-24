from datetime import datetime, timezone

from sqlalchemy import Boolean, DateTime, Float, ForeignKey, Integer, String, Text, UniqueConstraint
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.database import Base


def utc_now() -> datetime:
    return datetime.now(timezone.utc)


class Batch(Base):
    __tablename__ = "batches"

    batch_id: Mapped[str] = mapped_column(String(32), primary_key=True)
    name: Mapped[str] = mapped_column(String(200), nullable=False)
    feature_schema_version: Mapped[str] = mapped_column(String(255), nullable=False)
    total_customers: Mapped[int] = mapped_column(Integer, nullable=False)
    eligible_customers: Mapped[int] = mapped_column(Integer, nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utc_now, nullable=False)
    customers: Mapped[list["BatchCustomer"]] = relationship(back_populates="batch", order_by="BatchCustomer.input_order")


class BatchCustomer(Base):
    __tablename__ = "batch_customers"
    __table_args__ = (
        UniqueConstraint("batch_id", "customer_id"),
        UniqueConstraint("batch_id", "input_order"),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    batch_id: Mapped[str] = mapped_column(ForeignKey("batches.batch_id"), nullable=False, index=True)
    customer_id: Mapped[str] = mapped_column(String(128), nullable=False)
    eligible: Mapped[bool] = mapped_column(Boolean, nullable=False)
    features: Mapped[dict] = mapped_column(JSONB, nullable=False)
    input_order: Mapped[int] = mapped_column(Integer, nullable=False)
    batch: Mapped[Batch] = relationship(back_populates="customers")


class Campaign(Base):
    __tablename__ = "campaigns"

    campaign_id: Mapped[str] = mapped_column(String(32), primary_key=True)
    name: Mapped[str] = mapped_column(String(200), nullable=False)
    description: Mapped[str | None] = mapped_column(Text)
    treatment_id: Mapped[str] = mapped_column(String(255), nullable=False)
    budget: Mapped[dict] = mapped_column(JSONB, nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utc_now, nullable=False)


class Allocation(Base):
    __tablename__ = "allocations"

    allocation_id: Mapped[str] = mapped_column(String(32), primary_key=True)
    campaign_id: Mapped[str] = mapped_column(ForeignKey("campaigns.campaign_id"), nullable=False, index=True)
    batch_id: Mapped[str] = mapped_column(ForeignKey("batches.batch_id"), nullable=False, index=True)
    status: Mapped[str] = mapped_column(String(16), nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utc_now, nullable=False)
    approved_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    method: Mapped[str] = mapped_column(String(16), nullable=False)
    variant: Mapped[str | None] = mapped_column(String(32))
    seed: Mapped[int] = mapped_column(Integer, nullable=False)
    model_version: Mapped[str] = mapped_column(String(255), nullable=False)
    feature_schema_version: Mapped[str] = mapped_column(String(255), nullable=False)
    score_type: Mapped[str] = mapped_column(String(64), nullable=False)
    mock_model: Mapped[bool] = mapped_column(Boolean, nullable=False)
    budget: Mapped[dict] = mapped_column(JSONB, nullable=False)
    k_effective: Mapped[int] = mapped_column(Integer, nullable=False)
    total_customers: Mapped[int] = mapped_column(Integer, nullable=False)
    eligible_customers: Mapped[int] = mapped_column(Integer, nullable=False)
    selected_count: Mapped[int] = mapped_column(Integer, nullable=False)
    stats: Mapped[dict] = mapped_column(JSONB, nullable=False)
    results: Mapped[list["AllocationResult"]] = relationship(back_populates="allocation", order_by="AllocationResult.input_order")


class AllocationResult(Base):
    __tablename__ = "allocation_results"
    __table_args__ = (
        UniqueConstraint("allocation_id", "customer_id"),
        UniqueConstraint("allocation_id", "input_order"),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    allocation_id: Mapped[str] = mapped_column(ForeignKey("allocations.allocation_id"), nullable=False, index=True)
    customer_id: Mapped[str] = mapped_column(String(128), nullable=False)
    input_order: Mapped[int] = mapped_column(Integer, nullable=False)
    eligible: Mapped[bool] = mapped_column(Boolean, nullable=False)
    score: Mapped[float | None] = mapped_column(Float(precision=53))
    p_treated: Mapped[float | None] = mapped_column(Float(precision=53))
    p_control: Mapped[float | None] = mapped_column(Float(precision=53))
    rank: Mapped[int | None] = mapped_column(Integer)
    selected: Mapped[bool] = mapped_column(Boolean, nullable=False)
    reason: Mapped[str] = mapped_column(String(32), nullable=False)
    allocation: Mapped[Allocation] = relationship(back_populates="results")
