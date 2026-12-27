"""V10 and V17: compressed size of the first view, and cold loading under two throttled networks."""

import gzip
import http.server
import os
import threading

from common import DEMO, Suite, chromium

RUNS = int(os.getenv("VALO_RUNS", "10"))
raw = DEMO.read_bytes()
zipped = gzip.compress(raw, 9)
asked = []


class Host(http.server.BaseHTTPRequestHandler):
    protocol_version = "HTTP/1.1"

    def do_GET(self):
        path = self.path.split("?")[0]
        asked.append(path)
        body = zipped if path == "/" else b""
        self.send_response(200 if body else 404)
        if body:
            self.send_header("Content-Type", "text/html; charset=utf-8")
            self.send_header("Content-Encoding", "gzip")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def log_message(self, *a):
        pass


LCP = """new Promise(done => { let last = {}; new PerformanceObserver(l => { for (const e of l.getEntries()) last = {t: e.startTime, tag: e.element?.tagName, alt: e.element?.alt || ''} })
 .observe({type: 'largest-contentful-paint', buffered: true}); setTimeout(() => done({...last, bytes: performance.getEntriesByType('navigation')[0].transferSize, cls: 0}), 300) })"""
CLS = "new Promise(done => { let n = 0; new PerformanceObserver(l => { for (const e of l.getEntries()) n += e.value }).observe({type: 'layout-shift', buffered: true}); setTimeout(() => done(n), 100) })"


def p75(x):
    x = sorted(x)
    k = 0.75 * (len(x) - 1)
    i = int(k)
    return x[i] + (x[min(i + 1, len(x) - 1)] - x[i]) * (k - i)


s = Suite("loading")
s.check(
    f"V10 compressed first view is {len(zipped):,} bytes, limit 200,000",
    len(zipped) <= 200000,
    len(zipped),
)
server = http.server.ThreadingHTTPServer(("127.0.0.1", 0), Host)
threading.Thread(target=server.serve_forever, daemon=True).start()
url = f"http://127.0.0.1:{server.server_port}/"
with chromium() as b:
    for label, kbps, rtt, limit in (
        ("4G phone, 9 Mbps, 170 ms round trip", 9000, 170, 2500),
        ("slow phone, 500 kbps, 150 ms round trip", 500, 150, 4000),
    ):
        times, shift, seen = [], 0, {}
        for _ in range(RUNS):
            context = b.new_context(viewport={"width": 390, "height": 844}, device_scale_factor=2)
            page = context.new_page()
            cdp = context.new_cdp_session(page)
            cdp.send("Network.enable")
            cdp.send("Network.setCacheDisabled", {"cacheDisabled": True})
            cdp.send(
                "Network.emulateNetworkConditions",
                {
                    "offline": False,
                    "latency": rtt,
                    "downloadThroughput": kbps * 125,
                    "uploadThroughput": kbps * 125,
                },
            )
            cdp.send("Emulation.setCPUThrottlingRate", {"rate": 4})
            page.goto(url, wait_until="load")
            seen = page.evaluate(LCP)
            times.append(seen["t"])
            shift = max(shift, page.evaluate(CLS))
            context.close()
        s.check(
            f"V10 {label}: p75 largest paint {p75(times):.0f} ms over {RUNS} cold runs, limit {limit} ms (max {max(times):.0f} ms, {seen.get('tag')} {seen.get('alt', '')[:30]})",
            p75(times) <= limit,
        )
        s.check(f"V10 {label}: layout shift {shift:.3f} stays under 0.1", shift < 0.1)
s.check(
    "V17 the first view asks for no 3D file and nothing else",
    set(asked) <= {"/", "/favicon.ico"},
    set(asked),
)
s.done()
