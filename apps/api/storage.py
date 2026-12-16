import os
from datetime import datetime, timezone
from uuid import uuid4

from sqlalchemy import JSON, String, create_engine, select
from sqlalchemy.orm import DeclarativeBase, Mapped, Session, mapped_column
from sqlalchemy.pool import StaticPool


class Base(DeclarativeBase):
    pass


class Scenario(Base):
    __tablename__ = 'scenarios'
    id: Mapped[str] = mapped_column(String(36), primary_key=True)
    name: Mapped[str] = mapped_column(String(80))
    saved_at: Mapped[str] = mapped_column(String(40))
    snapshot: Mapped[dict] = mapped_column(JSON)


class ScenarioStore:
    def __init__(self, url: str | None = None):
        database = url or os.environ.get('TERRAFORGE_DATABASE_URL', 'sqlite:///terraforge.sqlite3')
        if database == 'sqlite://':
            self.engine = create_engine(database, poolclass=StaticPool, connect_args={'check_same_thread': False})
        else:
            self.engine = create_engine(database)

    def initialize(self):
        Base.metadata.create_all(self.engine)

    @staticmethod
    def summary(item: Scenario):
        return dict(id=item.id, name=item.name, saved_at=item.saved_at,
                    preset=item.snapshot['config']['preset'], seed=item.snapshot['config']['seed'])

    def save(self, name: str, snapshot: dict):
        with Session(self.engine) as session:
            item = Scenario(id=str(uuid4()), name=name, snapshot=snapshot,
                            saved_at=datetime.now(timezone.utc).isoformat())
            session.add(item)
            session.flush()
            summary = self.summary(item)
            session.commit()
            return summary

    def list(self):
        with Session(self.engine) as session:
            return [self.summary(item) for item in session.scalars(select(Scenario).order_by(Scenario.saved_at.desc()))]

    def load(self, key: str):
        with Session(self.engine) as session:
            item = session.get(Scenario, key)
            return item.snapshot if item else None

    def delete(self, key: str):
        with Session(self.engine) as session:
            item = session.get(Scenario, key)
            if not item:
                return False
            session.delete(item)
            session.commit()
            return True
