"""A small server around the application."""

import json
from http.server import BaseHTTPRequestHandler, HTTPServer


def serve(application, port: int = 8080) -> None:
    class Handler(BaseHTTPRequestHandler):
        def _answer(self, method: str) -> None:
            status, body = application(method, self.path)
            data = json.dumps(body).encode()
            self.send_response(status)
            self.send_header("Content-Type", "application/json")
            self.send_header("Content-Length", str(len(data)))
            self.end_headers()
            self.wfile.write(data)

        def do_GET(self) -> None:
            self._answer("GET")

        def do_POST(self) -> None:
            self._answer("POST")

    HTTPServer(("127.0.0.1", port), Handler).serve_forever()
