#!/usr/bin/env python3
"""PC-side command bridge for ChatterUI (Dev Mode).

The app long-polls GET /next, runs the command, and POSTs to /result/<id>.
Agents send commands with the CLI below, which blocks until the app answers.

  adb reverse tcp:8766 tcp:8766
  tools/chatterui_bridge.py serve &
  tools/chatterui_bridge.py status
  tools/chatterui_bridge.py regen            # refresh last reply, print the new text
  tools/chatterui_bridge.py response         # current last reply
  tools/chatterui_bridge.py get-preset > p.json
  tools/chatterui_bridge.py set-preset p.json [--as-new]
"""
import argparse
import json
import queue
import sys
import threading
import urllib.request
import uuid
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

PORT = 8766
POLL_HOLD_SECONDS = 25


def serve(port: int) -> None:
    pending: "queue.Queue[dict]" = queue.Queue()
    waiters: dict[str, "queue.Queue[dict]"] = {}
    lock = threading.Lock()

    class Handler(BaseHTTPRequestHandler):
        def send_json(self, status: int, value: object = None) -> None:
            body = b"" if value is None else json.dumps(value, ensure_ascii=False).encode()
            self.send_response(status)
            self.send_header("Content-Type", "application/json; charset=utf-8")
            self.send_header("Content-Length", str(len(body)))
            self.end_headers()
            self.wfile.write(body)

        def read_json(self) -> dict:
            length = int(self.headers.get("Content-Length", "0"))
            return json.loads(self.rfile.read(length) or b"{}")

        def do_GET(self) -> None:
            if self.path == "/health":
                self.send_json(200, {"ok": True, "queued": pending.qsize()})
            elif self.path == "/next":
                try:
                    self.send_json(200, pending.get(timeout=POLL_HOLD_SECONDS))
                except queue.Empty:
                    self.send_json(204)
            else:
                self.send_json(404, {"error": "not found"})

        def do_POST(self) -> None:
            if self.path == "/cmd":
                command = self.read_json()
                command["id"] = uuid.uuid4().hex
                box: "queue.Queue[dict]" = queue.Queue()
                with lock:
                    waiters[command["id"]] = box
                pending.put(command)
                timeout = float(command.get("args", {}).get("timeoutMs", 600000)) / 1000 + 60
                try:
                    self.send_json(200, box.get(timeout=timeout))
                except queue.Empty:
                    self.send_json(504, {"ok": False, "error": "app did not answer"})
                finally:
                    with lock:
                        waiters.pop(command["id"], None)
            elif self.path.startswith("/result/"):
                with lock:
                    box = waiters.get(self.path.removeprefix("/result/"))
                if box:
                    box.put(self.read_json())
                self.send_json(200, {"ok": True})
            else:
                self.send_json(404, {"error": "not found"})

        def log_message(self, format: str, *values: object) -> None:
            return

    print(f"ChatterUI bridge on http://127.0.0.1:{port}", flush=True)
    ThreadingHTTPServer(("127.0.0.1", port), Handler).serve_forever()


def send(port: int, type_: str, args: dict) -> dict:
    request = urllib.request.Request(
        f"http://127.0.0.1:{port}/cmd",
        data=json.dumps({"type": type_, "args": args}).encode(),
        headers={"Content-Type": "application/json"},
    )
    with urllib.request.urlopen(request, timeout=None) as response:
        return json.loads(response.read())


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--port", type=int, default=PORT)
    sub = parser.add_subparsers(dest="cmd", required=True)
    sub.add_parser("serve")
    sub.add_parser("status")
    sub.add_parser("response")
    sub.add_parser("get-preset")
    regen = sub.add_parser("regen")
    regen.add_argument("--keep-cache", action="store_true")
    regen.add_argument("--timeout", type=float, default=600, help="seconds")
    regen.add_argument("--json", action="store_true", help="print full result, not just text")
    setp = sub.add_parser("set-preset")
    setp.add_argument("file", help="bundle JSON file, or - for stdin")
    setp.add_argument("--as-new", action="store_true", help="import as new presets instead of overwriting active")
    args = parser.parse_args()

    if args.cmd == "serve":
        serve(args.port)
        return

    command_args: dict = {}
    if args.cmd == "regen":
        command_args = {"keepCache": args.keep_cache, "timeoutMs": int(args.timeout * 1000)}
    elif args.cmd == "set-preset":
        raw = sys.stdin.read() if args.file == "-" else open(args.file).read()
        command_args = {"bundle": json.loads(raw), "asNew": args.as_new}

    result = send(args.port, args.cmd, command_args)
    if not result.get("ok"):
        print(result.get("error"), file=sys.stderr)
        sys.exit(1)
    value = result.get("value")
    if args.cmd in ("regen", "response") and not getattr(args, "json", False):
        print(value.get("text", ""))
    else:
        print(json.dumps(value, ensure_ascii=False, indent=2))


if __name__ == "__main__":
    main()
