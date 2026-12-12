import json, re, threading, time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
PAGE = ROOT / "web" / "index.html"
STORE = Path(__file__).resolve().parent / "leads.jsonl"
EMAIL = re.compile(r"^[^\s@]+@[^\s@]+\.[^\s@]{2,}$")
TIERS = {"eau", "extrait", "reserve"}
LOCK = threading.Lock()
HITS: dict[str, list[float]] = {}


def limited(ip: str, cap: int = 5, window: float = 60.0) -> bool:
    now = time.monotonic()
    with LOCK:
        recent = [t for t in HITS.get(ip, []) if now - t < window]
        recent.append(now)
        HITS[ip] = recent
        return len(recent) > cap


class Handler(BaseHTTPRequestHandler):
    def _send(self, code: int, body: bytes, ctype: str) -> None:
        self.send_response(code)
        self.send_header("Content-Type", ctype)
        self.send_header("Content-Length", str(len(body)))
        self.send_header("X-Content-Type-Options", "nosniff")
        self.end_headers()
        self.wfile.write(body)

    def _json(self, code: int, obj: dict) -> None:
        self._send(code, json.dumps(obj).encode(), "application/json")

    def do_GET(self) -> None:
        if self.path in ("/", "/index.html"):
            self._send(200, PAGE.read_bytes(), "text/html; charset=utf-8")
        elif self.path == "/api/health":
            self._json(200, {"ok": True})
        else:
            self._json(404, {"error": "not found"})

    def do_POST(self) -> None:
        if self.path != "/api/leads":
            return self._json(404, {"error": "not found"})
        if limited(self.client_address[0]):
            return self._json(429, {"error": "too many requests"})
        try:
            size = int(self.headers.get("Content-Length", "0"))
            if not 0 < size <= 2048:
                raise ValueError
            data = json.loads(self.rfile.read(size))
            name, email, tier = str(data["name"]).strip(), str(data["email"]).strip().lower(), data["tier"]
        except (ValueError, KeyError, TypeError):
            return self._json(400, {"error": "invalid payload"})
        if not (2 <= len(name) <= 80 and EMAIL.match(email) and len(email) <= 120 and tier in TIERS):
            return self._json(422, {"error": "validation failed"})
        row = json.dumps({"name": name, "email": email, "tier": tier, "at": time.time()})
        with LOCK:
            STORE.parent.mkdir(exist_ok=True)
            with STORE.open("a", encoding="utf-8") as fh:
                fh.write(row + "\n")
        self._json(201, {"ok": True})

    def log_message(self, *a) -> None:
        pass


if __name__ == "__main__":
    print("http://127.0.0.1:8080")
    ThreadingHTTPServer(("127.0.0.1", 8080), Handler).serve_forever()
