import json
import tempfile
import threading
import unittest
from http.server import ThreadingHTTPServer
from pathlib import Path
from urllib.error import HTTPError
from urllib.request import Request, urlopen

from server import initialize_database, make_handler


class DemoRecordsApiTests(unittest.TestCase):
    def setUp(self):
        self.temp_dir = tempfile.TemporaryDirectory()
        self.db_path = Path(self.temp_dir.name) / "demo.db"
        initialize_database(self.db_path)
        self.server = ThreadingHTTPServer(("127.0.0.1", 0), make_handler(self.db_path))
        self.thread = threading.Thread(target=self.server.serve_forever, daemon=True)
        self.thread.start()
        self.base_url = f"http://127.0.0.1:{self.server.server_port}/api/demo-records"

    def tearDown(self):
        self.server.shutdown()
        self.server.server_close()
        self.thread.join()
        self.temp_dir.cleanup()

    def request(self, method="GET", path="", payload=None):
        body = json.dumps(payload).encode("utf-8") if payload is not None else None
        request = Request(f"{self.base_url}{path}", data=body, method=method)
        if body is not None:
            request.add_header("Content-Type", "application/json")
        try:
            with urlopen(request) as response:
                return response.status, json.loads(response.read())
        except HTTPError as error:
            return error.code, json.loads(error.read())

    def test_create_update_read_delete_persists(self):
        initial_status, initial = self.request()
        self.assertEqual(initial_status, 200)
        self.assertEqual(initial["summary"]["total"], 10)

        new_record = {
            "name": "Demo Examiner",
            "email": "examiner@example.com",
            "department": "Engineering",
            "designation": "Software Engineer",
        }
        status, created = self.request("POST", payload=new_record)
        self.assertEqual(status, 201)
        record_id = created["record"]["id"]

        updated_record = {**new_record, "name": "Updated Examiner", "status": "Inactive"}
        status, updated = self.request("PUT", f"/{record_id}", updated_record)
        self.assertEqual(status, 200)
        self.assertEqual(updated["record"]["name"], "Updated Examiner")
        self.assertIsNotNone(updated["record"]["updated_at"])

        initialize_database(self.db_path)
        status, read = self.request("GET", f"/{record_id}")
        self.assertEqual(status, 200)
        self.assertEqual(read["record"]["name"], "Updated Examiner")

        status, _ = self.request("DELETE", f"/{record_id}")
        self.assertEqual(status, 200)
        status, error = self.request("GET", f"/{record_id}")
        self.assertEqual(status, 404)
        self.assertEqual(error["error"]["code"], "not_found")

    def test_validation_duplicate_and_filters(self):
        status, error = self.request("POST", payload={"name": "Missing fields"})
        self.assertEqual(status, 400)
        self.assertEqual(error["error"]["code"], "validation_error")

        record = {
            "name": "Duplicate Test",
            "email": "AVERY.CHEN@RESOLVE.EXAMPLE",
            "department": "Engineering",
            "designation": "Engineer",
        }
        status, error = self.request("POST", payload=record)
        self.assertEqual(status, 409)
        self.assertEqual(error["error"]["code"], "duplicate_email")

        status, filtered = self.request(
            "GET", "?search=jordan&department=Security&status=Active"
        )
        self.assertEqual(status, 200)
        self.assertEqual(len(filtered["records"]), 1)
        self.assertEqual(filtered["records"][0]["name"], "Jordan Patel")

    def test_seed_data_is_not_restored_after_being_deleted(self):
        status, initial = self.request()
        self.assertEqual(status, 200)
        for record in initial["records"]:
            self.request("DELETE", f"/{record['id']}")

        initialize_database(self.db_path)
        status, after_restart = self.request()
        self.assertEqual(status, 200)
        self.assertEqual(after_restart["summary"]["total"], 0)


if __name__ == "__main__":
    unittest.main()
