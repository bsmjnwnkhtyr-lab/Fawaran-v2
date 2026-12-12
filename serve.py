"""Local server for the virtual boiling lab (ES modules need http://, not file://).

Usage:  python serve.py [port]
"""
import http.server
import os
import sys
import threading
import webbrowser

PORT = int(sys.argv[1]) if len(sys.argv) > 1 else 8765
ROOT = os.path.dirname(os.path.abspath(__file__))


class NoCacheHandler(http.server.SimpleHTTPRequestHandler):
    protocol_version = "HTTP/1.1"      # keep-alive: far fewer connections for ~40 files
    extensions_map = {**http.server.SimpleHTTPRequestHandler.extensions_map,
                      ".js": "text/javascript", ".mjs": "text/javascript",
                      ".woff2": "font/woff2", ".svg": "image/svg+xml"}

    def __init__(self, *a, **kw):
        super().__init__(*a, directory=ROOT, **kw)

    def end_headers(self):
        self.send_header("Cache-Control", "no-store, must-revalidate")
        super().end_headers()

    def log_message(self, fmt, *args):  # keep the console quiet
        pass


class Server(http.server.ThreadingHTTPServer):
    request_queue_size = 128      # the page requests ~40 files at once; the default (5) drops some
    daemon_threads = True


if __name__ == "__main__":
    srv = Server(("127.0.0.1", PORT), NoCacheHandler)
    url = f"http://127.0.0.1:{PORT}/"
    print(f"Virtual boiling lab running at {url}  (Ctrl+C to stop)")
    if "--no-browser" not in sys.argv:
        threading.Timer(0.8, lambda: webbrowser.open(url)).start()
    try:
        srv.serve_forever()
    except KeyboardInterrupt:
        pass
