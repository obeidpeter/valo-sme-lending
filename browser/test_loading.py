"""V10 and V17: compressed size of the first view, and cold loading under two throttled networks.
Also the demo's second file: it is asked for only when an evidence page is opened."""

import gzip
import http.server
import os
import threading

from common import DEMO, Suite, chromium

RUNS = int(os.getenv("VALO_RUNS", "10"))
raw = DEMO.read_bytes()
zipped = gzip.compress(raw, 9)
SECOND = "/Valo-Evidence.js"
second = gzip.compress((DEMO.parent / SECOND[1:]).read_bytes(), 9)
asked = []
# Every request as it arrived: method, full path with any query, and the size of any body.
lines = []


class Host(http.server.BaseHTTPRequestHandler):
    protocol_version = "HTTP/1.1"

    def do_GET(self):
        path = self.path.split("?")[0]
        asked.append(path)
        lines.append((self.command, self.path, self.headers.get("Content-Length", "0")))
        body = zipped if path == "/" else second if path == SECOND else b""
        self.send_response(200 if body else 404)
        if body:
            kind = "text/html" if path == "/" else "text/javascript"
            self.send_header("Content-Type", kind + "; charset=utf-8")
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

    # ---- The second file ----
    s.check(
        f"V10 the evidence pages are a second file of {len(second):,} compressed bytes",
        0 < len(second) <= 40000,
        len(second),
    )
    page = b.new_context(viewport={"width": 390, "height": 844}).new_page()
    page.set_default_timeout(8000)
    errors = []
    page.on("pageerror", lambda e: errors.append(str(e)))
    page.goto(url, wait_until="load")
    # A visitor types figures, then opens an evidence page. The request carries none of them.
    page.fill("#f-sales", "3,333,000")
    del asked[:], lines[:]
    page.locator('a[href^="#/library/"]:visible').first.click()
    page.locator(".shelf").wait_for()
    for name in ("triage", "facilities", "routes", "decisions", "lab"):
        page.evaluate("n => { location.hash = '#/library/' + n }", name)
        page.locator(f'.shelf a[href="#/library/{name}"][aria-current="page"]').wait_for()
    s.check(
        "V17 opening the evidence pages asks once for the second file, with nothing typed in the request",
        lines == [("GET", SECOND, "0")] and not errors,
        [lines, errors],
    )
    page.context.close()

    # A slow line: the visitor leaves the evidence page before its file has arrived. The page they went to stays.
    context = b.new_context(viewport={"width": 390, "height": 844})
    page = context.new_page()
    page.set_default_timeout(8000)
    errors = []
    page.on("pageerror", lambda e: errors.append(str(e)))
    page.goto(url, wait_until="load")
    cdp = context.new_cdp_session(page)
    cdp.send("Network.enable")
    cdp.send(
        "Network.emulateNetworkConditions",
        {"offline": False, "latency": 600, "downloadThroughput": 60000, "uploadThroughput": 60000},
    )
    del asked[:]
    page.evaluate("location.hash = '#/library/lab'")
    page.wait_for_timeout(100)
    waiting = page.locator(".shelf").count() == 0 and asked == [SECOND]
    page.evaluate("location.hash = '#/data'")
    page.wait_for_function("typeof ValoEvidence === 'function'")
    page.wait_for_timeout(300)
    stayed = page.locator("#root h1").first.inner_text()
    page.evaluate("location.hash = '#/library/lab'")
    page.locator(".shelf").wait_for()
    s.check(
        "V17 leaving before the second file arrives keeps the page the visitor went to",
        waiting
        and "data" in stayed.lower()
        and page.locator("#root h1").first.inner_text() == "Check the Cedar receipts"
        and asked == [SECOND]
        and not errors,
        [waiting, stayed, asked, errors],
    )
    context.close()

    # The server has no second file: its pages say so.
    held, second = second, b""
    page = b.new_context(viewport={"width": 390, "height": 844}).new_page()
    page.set_default_timeout(8000)
    page.goto(url + "#/library/lab", wait_until="load")
    page.locator("#root h1").wait_for()
    s.check(
        "V17 a server without the second file gets the plain explanation",
        "was not found beside this page" in page.locator("#root").inner_text(),
        page.locator("#root").inner_text()[:200],
    )
    second = held
    page.context.close()
s.done()
