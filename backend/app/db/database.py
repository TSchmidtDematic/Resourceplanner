from sqlalchemy import create_engine, event
from sqlalchemy.orm import DeclarativeBase, sessionmaker

from app.core.config import settings

_IS_SQLITE = settings.database_url.startswith("sqlite")

engine = create_engine(
    settings.database_url,
    connect_args={"check_same_thread": False} if _IS_SQLITE else {},
)


if _IS_SQLITE:
    @event.listens_for(engine, "connect")
    def _apply_sqlite_pragmas(dbapi_connection, _connection_record):
        """Pragmas, die SQLite pro Verbindung neu erwartet.

        Ohne sie läuft die Datenbank im Auslieferungszustand, und der ist für
        einen Mehrbenutzerbetrieb ungeeignet:

        - journal_mode=WAL: Im Default (`delete`) blockiert ein Schreiber alle
          Leser. FastAPI führt die synchronen Endpunkte in einem Threadpool
          aus, mehrere gleichzeitig buchende Planer liefen daher in
          "database is locked". WAL lässt Leser während eines Schreibvorgangs
          weiterarbeiten. Die Einstellung wird in der Datei gespeichert und
          gilt damit dauerhaft, das erneute Setzen ist nur ein No-op.
        - synchronous=NORMAL: Der zu WAL passende Kompromiss — sicher gegen
          Anwendungsabstürze, deutlich weniger fsync-Aufrufe als FULL.
        - busy_timeout: Wartet, statt sofort mit einem Fehler abzubrechen,
          wenn doch einmal gesperrt ist.
        - foreign_keys=ON: SQLite prüft Fremdschlüssel im Default *nicht*.
          Sämtliche Constraints des Modells waren damit wirkungslos, inklusive
          aller `ondelete="CASCADE"`-Angaben: Das Löschen einer Abteilung ließ
          verwaiste `employees.department_id` zurück, mit denen die
          Auslastungsauswertung anschließend falsch rechnete.

        WAL setzt funktionierendes Datei-Locking voraus. Das ist ein weiterer
        Grund, warum die Live-Datenbank nicht auf einem CIFS-/NFS-Netzlaufwerk
        liegen darf (siehe DEPLOYMENT.md).
        """
        cursor = dbapi_connection.cursor()
        try:
            cursor.execute("PRAGMA journal_mode=WAL")
            cursor.execute("PRAGMA synchronous=NORMAL")
            cursor.execute("PRAGMA busy_timeout=10000")
            cursor.execute("PRAGMA foreign_keys=ON")
        finally:
            cursor.close()


SessionLocal = sessionmaker(autocommit=False, autoflush=False, bind=engine)


class Base(DeclarativeBase):
    pass


def get_db():
    db = SessionLocal()
    try:
        yield db
    finally:
        db.close()
