#!/usr/bin/env python3
"""Local HTTP API for the isolated Resolve SQLite CRUD demonstration."""

import json
import logging
import os
import re
import sqlite3
from contextlib import contextmanager
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import parse_qs, urlsplit


ROOT = Path(__file__).resolve().parents[1]
DEFAULT_DB_PATH = ROOT / "data" / "resolve_demo.db"
RECORDS_PATH = "/api/demo-records"
EMAIL_PATTERN = re.compile(r"^[^\s@]+@[^\s@]+\.[^\s@]+$")
FIELDS = ("name", "email", "department", "designation")
SEED_RECORDS = (
    ("Avery Chen", "avery.chen@resolve.example", "Engineering", "Software Engineer", "Active"),
    ("Jordan Patel", "jordan.patel@resolve.example", "Security", "Security Analyst", "Active"),
    ("Morgan Reed", "morgan.reed@resolve.example", "IT Operations", "Administrator", "Active"),
    ("Taylor Brooks", "taylor.brooks@resolve.example", "Compliance", "Compliance Officer", "Active"),
    ("Casey Morgan", "casey.morgan@resolve.example", "Human Resources", "HR Manager", "Active"),
    ("Riley Kim", "riley.kim@resolve.example", "Engineering", "Platform Engineer", "Active"),
    ("Quinn Davis", "quinn.davis@resolve.example", "Security", "Security Engineer", "Inactive"),
    ("Jamie Rivera", "jamie.rivera@resolve.example", "IT Operations", "Operations Manager", "Active"),
    ("Cameron Lee", "cameron.lee@resolve.example", "Compliance", "Risk Specialist", "Inactive"),
    ("Drew Wilson", "drew.wilson@resolve.example", "Human Resources", "People Operations Partner", "Active"),
)


class DuplicateEmailError(ValueError):
    """Raised when a record email is already in use."""


@contextmanager
def database(db_path):
    connection = sqlite3.connect(db_path, timeout=10)
    connection.row_factory = sqlite3.Row
    try:
        yield connection
    finally:
        connection.close()


def initialize_database(db_path=DEFAULT_DB_PATH):
    db_path = Path(db_path)
    db_path.parent.mkdir(parents=True, exist_ok=True)
    with database(db_path) as connection:
        connection.execute(
            """
            CREATE TABLE IF NOT EXISTS demo_records (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                name TEXT NOT NULL,
                email TEXT COLLATE NOCASE UNIQUE NOT NULL,
                department TEXT NOT NULL,
                designation TEXT NOT NULL,
                status TEXT NOT NULL DEFAULT 'Active'
                    CHECK (status IN ('Active', 'Inactive')),
                created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
                updated_at DATETIME
            )
            """
        )
        connection.execute(
            """
            CREATE TABLE IF NOT EXISTS demo_metadata (
                key TEXT PRIMARY KEY,
                value TEXT NOT NULL
            )
            """
        )
        seeded = connection.execute(
            "SELECT 1 FROM demo_metadata WHERE key = 'seeded'"
        ).fetchone()
        count = connection.execute("SELECT COUNT(*) FROM demo_records").fetchone()[0]
        if not seeded and count == 0:
            connection.executemany(
                """
                INSERT INTO demo_records (name, email, department, designation, status)
                VALUES (?, ?, ?, ?, ?)
                """,
                SEED_RECORDS,
            )
        if not seeded:
            connection.execute(
                "INSERT INTO demo_metadata (key, value) VALUES ('seeded', 'true')"
            )
        connection.commit()


def validate_record(data):
    if not isinstance(data, dict):
        raise ValueError("Request body must be a JSON object.")

    record = {}
    for field in FIELDS:
        value = data.get(field)
        if not isinstance(value, str) or not value.strip():
            raise ValueError(f"{field.capitalize()} is required.")
        value = value.strip()
        if len(value) > 200:
            raise ValueError(f"{field.capitalize()} must be 200 characters or fewer.")
        record[field] = value

    record["email"] = record["email"].lower()
    if not EMAIL_PATTERN.fullmatch(record["email"]):
        raise ValueError("Enter a valid email address.")

    status = data.get("status", "Active")
    if not isinstance(status, str) or status not in ("Active", "Inactive"):
        raise ValueError("Status must be Active or Inactive.")
    record["status"] = status
    return record


def list_records(db_path, search="", department="", status=""):
    conditions = []
    parameters = []
    if search:
        conditions.append("(name LIKE ? COLLATE NOCASE OR email LIKE ? COLLATE NOCASE)")
        pattern = f"%{search}%"
        parameters.extend((pattern, pattern))
    if department:
        conditions.append("department = ?")
        parameters.append(department)
    if status:
        conditions.append("status = ?")
        parameters.append(status)
    where_clause = f" WHERE {' AND '.join(conditions)}" if conditions else ""

    with database(db_path) as connection:
        records = connection.execute(
            f"SELECT * FROM demo_records{where_clause} ORDER BY name COLLATE NOCASE",
            parameters,
        ).fetchall()
        total = connection.execute("SELECT COUNT(*) FROM demo_records").fetchone()[0]
        active = connection.execute(
            "SELECT COUNT(*) FROM demo_records WHERE status = 'Active'"
        ).fetchone()[0]
        departments = connection.execute(
            """
            SELECT department, COUNT(*) AS count
            FROM demo_records
            GROUP BY department
            ORDER BY department COLLATE NOCASE
            """
        ).fetchall()
    return {
        "records": [dict(record) for record in records],
        "summary": {
            "total": total,
            "active": active,
            "departments": [dict(item) for item in departments],
        },
    }


def get_record(db_path, record_id):
    with database(db_path) as connection:
        record = connection.execute(
            "SELECT * FROM demo_records WHERE id = ?", (record_id,)
        ).fetchone()
    return dict(record) if record else None


def create_record(db_path, data):
    record = validate_record(data)
    with database(db_path) as connection:
        try:
            cursor = connection.execute(
                """
                INSERT INTO demo_records (name, email, department, designation, status)
                VALUES (:name, :email, :department, :designation, :status)
                """,
                record,
            )
            connection.commit()
        except sqlite3.IntegrityError as error:
            if "demo_records.email" in str(error):
                raise DuplicateEmailError("A record with this email already exists.") from error
            raise
    return get_record(db_path, cursor.lastrowid)


def update_record(db_path, record_id, data):
    record = validate_record(data)
    with database(db_path) as connection:
        if not connection.execute(
            "SELECT 1 FROM demo_records WHERE id = ?", (record_id,)
        ).fetchone():
            return None
        try:
            connection.execute(
                """
                UPDATE demo_records
                SET name = :name, email = :email, department = :department,
                    designation = :designation, status = :status,
                    updated_at = CURRENT_TIMESTAMP
                WHERE id = :id
                """,
                {**record, "id": record_id},
            )
            connection.commit()
        except sqlite3.IntegrityError as error:
            if "demo_records.email" in str(error):
                raise DuplicateEmailError("A record with this email already exists.") from error
            raise
    return get_record(db_path, record_id)


def delete_record(db_path, record_id):
    with database(db_path) as connection:
        cursor = connection.execute("DELETE FROM demo_records WHERE id = ?", (record_id,))
        connection.commit()
    return cursor.rowcount > 0


def make_handler(db_path):
    class DemoRecordsHandler(BaseHTTPRequestHandler):
        def _set_cors_headers(self):
            origin = self.headers.get("Origin")
            if not origin:
                return
            parsed = urlsplit(origin)
            if parsed.scheme == "http" and parsed.hostname in ("localhost", "127.0.0.1"):
                self.send_header("Access-Control-Allow-Origin", origin)
                self.send_header("Vary", "Origin")
                self.send_header("Access-Control-Allow-Methods", "GET, POST, PUT, DELETE, OPTIONS")
                self.send_header("Access-Control-Allow-Headers", "Content-Type")

        def _send_json(self, status_code, payload):
            body = json.dumps(payload, ensure_ascii=False).encode("utf-8")
            self.send_response(status_code)
            self._set_cors_headers()
            self.send_header("Content-Type", "application/json; charset=utf-8")
            self.send_header("Content-Length", str(len(body)))
            self.end_headers()
            self.wfile.write(body)

        def _send_error(self, status_code, code, message):
            self._send_json(status_code, {"error": {"code": code, "message": message}})

        def _read_json(self):
            try:
                length = int(self.headers.get("Content-Length", "0"))
            except ValueError as error:
                raise ValueError("Invalid Content-Length header.") from error
            if length <= 0 or length > 1_000_000:
                raise ValueError("Request body must be between 1 byte and 1 MB.")
            try:
                return json.loads(self.rfile.read(length).decode("utf-8"))
            except (json.JSONDecodeError, UnicodeDecodeError) as error:
                raise ValueError("Request body must contain valid JSON.") from error

        def _record_id(self, path):
            match = re.fullmatch(r"/api/demo-records/([0-9]+)", path)
            if not match or int(match.group(1)) < 1:
                return None
            return int(match.group(1))

        def do_OPTIONS(self):
            self.send_response(204)
            self._set_cors_headers()
            self.send_header("Content-Length", "0")
            self.end_headers()

        def do_GET(self):
            parsed = urlsplit(self.path)
            try:
                if parsed.path == RECORDS_PATH:
                    query = parse_qs(parsed.query)
                    result = list_records(
                        db_path,
                        query.get("search", [""])[0].strip(),
                        query.get("department", [""])[0].strip(),
                        query.get("status", [""])[0].strip(),
                    )
                    self._send_json(200, result)
                    return

                record_id = self._record_id(parsed.path)
                if record_id is not None:
                    record = get_record(db_path, record_id)
                    if record is None:
                        self._send_error(404, "not_found", "Record not found.")
                    else:
                        self._send_json(200, {"record": record})
                    return
                self._send_error(404, "not_found", "Endpoint not found.")
            except sqlite3.Error:
                logging.exception("SQLite read failed")
                self._send_error(500, "database_error", "The database request failed.")

        def do_POST(self):
            if urlsplit(self.path).path != RECORDS_PATH:
                self._send_error(404, "not_found", "Endpoint not found.")
                return
            try:
                record = create_record(db_path, self._read_json())
                self._send_json(201, {"record": record})
            except DuplicateEmailError as error:
                self._send_error(409, "duplicate_email", str(error))
            except ValueError as error:
                self._send_error(400, "validation_error", str(error))
            except sqlite3.Error:
                logging.exception("SQLite create failed")
                self._send_error(500, "database_error", "The database request failed.")

        def do_PUT(self):
            record_id = self._record_id(urlsplit(self.path).path)
            if record_id is None:
                self._send_error(404, "not_found", "Endpoint not found.")
                return
            try:
                record = update_record(db_path, record_id, self._read_json())
                if record is None:
                    self._send_error(404, "not_found", "Record not found.")
                else:
                    self._send_json(200, {"record": record})
            except DuplicateEmailError as error:
                self._send_error(409, "duplicate_email", str(error))
            except ValueError as error:
                self._send_error(400, "validation_error", str(error))
            except sqlite3.Error:
                logging.exception("SQLite update failed")
                self._send_error(500, "database_error", "The database request failed.")

        def do_DELETE(self):
            record_id = self._record_id(urlsplit(self.path).path)
            if record_id is None:
                self._send_error(404, "not_found", "Endpoint not found.")
                return
            try:
                if not delete_record(db_path, record_id):
                    self._send_error(404, "not_found", "Record not found.")
                else:
                    self._send_json(200, {"message": "Record deleted."})
            except sqlite3.Error:
                logging.exception("SQLite delete failed")
                self._send_error(500, "database_error", "The database request failed.")

        def log_message(self, format_string, *args):
            logging.info("%s - %s", self.address_string(), format_string % args)

    return DemoRecordsHandler


def main():
    logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(message)s")
    db_path = Path(os.environ.get("RESOLVE_DEMO_DB", DEFAULT_DB_PATH)).resolve()
    initialize_database(db_path)

    if os.environ.get("RESOLVE_DEMO_INIT_ONLY") == "1":
        print(f"SQLite demo database initialized at {db_path}")
        return

    host = os.environ.get("RESOLVE_DEMO_HOST", "127.0.0.1")
    port = int(os.environ.get("RESOLVE_DEMO_PORT", "8001"))
    server = ThreadingHTTPServer((host, port), make_handler(db_path))
    logging.info("Resolve SQLite demo API listening on http://%s:%s", host, port)
    logging.info("SQLite database: %s", db_path)
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        logging.info("Stopping Resolve SQLite demo API")
    finally:
        server.server_close()


if __name__ == "__main__":
    main()
