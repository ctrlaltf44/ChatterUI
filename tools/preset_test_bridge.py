#!/usr/bin/env python3
import argparse
import json
from datetime import datetime, timezone
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path


def main() -> None:
    parser = argparse.ArgumentParser(description="ChatterUI development preset test bridge")
    parser.add_argument("preset", type=Path, help="Generation settings bundle served at /preset")
    parser.add_argument("--output", type=Path, default=Path("/tmp/chatterui-test-responses.jsonl"))
    parser.add_argument("--port", type=int, default=8765)
    args = parser.parse_args()

    class Handler(BaseHTTPRequestHandler):
        def send_json(self, status: int, value: object) -> None:
            body = json.dumps(value, ensure_ascii=False).encode()
            self.send_response(status)
            self.send_header("Content-Type", "application/json; charset=utf-8")
            self.send_header("Content-Length", str(len(body)))
            self.end_headers()
            self.wfile.write(body)

        def do_GET(self) -> None:
            if self.path == "/health":
                self.send_json(200, {"ok": True, "preset": str(args.preset)})
                return
            if self.path != "/preset":
                self.send_json(404, {"error": "not found"})
                return
            try:
                self.send_json(200, json.loads(args.preset.read_text()))
                print(f"Served {args.preset}", flush=True)
            except Exception as error:
                self.send_json(500, {"error": str(error)})

        def do_POST(self) -> None:
            if self.path != "/response":
                self.send_json(404, {"error": "not found"})
                return
            try:
                length = int(self.headers.get("Content-Length", "0"))
                payload = json.loads(self.rfile.read(length))
                record = {
                    "receivedAt": datetime.now(timezone.utc).isoformat(),
                    **payload,
                }
                args.output.parent.mkdir(parents=True, exist_ok=True)
                with args.output.open("a") as output:
                    output.write(json.dumps(record, ensure_ascii=False) + "\n")
                print(f"\n--- RESPONSE {record.get('swipeIndex', 0) + 1} ---")
                print(record.get("text", ""), flush=True)
                self.send_json(200, {"ok": True})
            except Exception as error:
                self.send_json(400, {"error": str(error)})

        def log_message(self, format: str, *values: object) -> None:
            return

    server = ThreadingHTTPServer(("127.0.0.1", args.port), Handler)
    print(f"Serving {args.preset} on http://127.0.0.1:{args.port}")
    print(f"Writing responses to {args.output}", flush=True)
    server.serve_forever()


if __name__ == "__main__":
    main()
