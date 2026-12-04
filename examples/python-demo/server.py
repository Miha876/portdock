"""Minimal zero-dependency Python HTTP server for testing PortDock."""

import datetime
import http.server
import os
import socketserver

PORT = int(os.environ.get("PORT", "8000"))

HTML = """<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <title>PortDock — Python Demo</title>
  <style>
    body {{
      margin: 0; min-height: 100vh; display: grid; place-items: center;
      background: #12171c; color: #e8ecf0;
      font: 400 15px/1.6 system-ui, -apple-system, sans-serif;
    }}
    .box {{
      max-width: 480px; padding: 32px; border-radius: 14px;
      background: #1b2229; border: 1px solid #2b3540;
    }}
    h1 {{ margin: 0 0 8px; font-size: 24px; }}
    p {{ margin: 0 0 16px; color: #9aa6b2; }}
    code {{
      padding: 2px 6px; border-radius: 5px;
      background: #11161b; color: #f2a93b;
      font-family: ui-monospace, Consolas, monospace;
    }}
  </style>
</head>
<body>
  <div class="box">
    <h1>Python Demo Server</h1>
    <p>Running on <code>http://127.0.0.1:{port}</code> via stdlib <code>http.server</code>.</p>
    <p>Server time: <code>{now}</code></p>
  </div>
</body>
</html>
"""


class Handler(http.server.BaseHTTPRequestHandler):
    def do_GET(self):
        body = HTML.format(
            port=PORT,
            now=datetime.datetime.now().strftime("%H:%M:%S"),
        ).encode("utf-8")
        self.send_response(200)
        self.send_header("Content-Type", "text/html; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def log_message(self, fmt, *args):
        print(f"[python-demo] {self.address_string()} - {fmt % args}", flush=True)


if __name__ == "__main__":
    print(f"[python-demo] listening on http://127.0.0.1:{PORT}", flush=True)
    with socketserver.TCPServer(("127.0.0.1", PORT), Handler) as httpd:
        httpd.serve_forever()
