"""SQLite via SQLModel. Owner: Person 1.

- FastAPI routes: `session: Session = Depends(get_session)`
- Background work (watcher, research tasks): `with session_scope() as s: ...` (commits on exit)
Objects stay usable after commit (expire_on_commit=False).
"""
from contextlib import contextmanager

from sqlalchemy import event
from sqlmodel import Session, SQLModel, create_engine

from .config import DB_PATH

DB_PATH.parent.mkdir(parents=True, exist_ok=True)
engine = create_engine(f"sqlite:///{DB_PATH}", connect_args={"check_same_thread": False, "timeout": 15})


@event.listens_for(engine, "connect")
def _pragmas(conn, _):
    cur = conn.cursor()
    cur.execute("PRAGMA journal_mode=WAL")
    cur.execute("PRAGMA synchronous=NORMAL")
    cur.close()


def init_db() -> None:
    from . import models  # noqa: F401  (registers tables)
    SQLModel.metadata.create_all(engine)


KEEP_ON_WIPE = {"emailaccount"}   # the owner's email login survives "Change business" and reset


def wipe_db(session: Session) -> None:
    """Delete every row (faster and safer than drop/create while the watcher runs)."""
    for table in reversed(SQLModel.metadata.sorted_tables):
        if table.name in KEEP_ON_WIPE:
            continue
        session.execute(table.delete())
    session.commit()


def new_session() -> Session:
    return Session(engine, expire_on_commit=False)


def get_session():
    with new_session() as s:
        yield s


@contextmanager
def session_scope():
    s = new_session()
    try:
        yield s
        s.commit()
    except Exception:
        s.rollback()
        raise
    finally:
        s.close()
