#!/usr/bin/env python3
"""Checks private cloning against a real HTTPS Git server with a password, and a hostile redirect.

Usage: python3 e2e/private_clone.py <path to the gittimemachine binary>
Needs git, openssl and python3. Everything runs on this computer.
"""
import base64, http.server, json, os, shutil, ssl, subprocess, sys, tempfile, threading, time, urllib.error, urllib.request

TOKEN, D = "s3cret-token-value", tempfile.mkdtemp()
hits = {"evil": 0, "auth_on_evil": 0}
root = os.path.join(D, "srv")
sh = lambda *a, **k: subprocess.run(a, check=True, capture_output=True, text=True, **k).stdout.strip()
sh(sys.executable, os.path.join(os.path.dirname(os.path.abspath(__file__)), "../sample/make_sample.py"), os.path.join(D, "src"))
os.makedirs(root); sh("git", "clone", "-q", "--bare", os.path.join(D, "src"), os.path.join(root, "private.git"))
sh("openssl", "req", "-x509", "-newkey", "rsa:2048", "-nodes", "-days", "2", "-subj", "/CN=localhost", "-addext", "subjectAltName=DNS:localhost,IP:127.0.0.1", "-keyout", f"{D}/k.pem", "-out", f"{D}/c.pem")


class Git(http.server.BaseHTTPRequestHandler):
    protocol_version = "HTTP/1.1"
    def log_message(self, *a): pass
    def answer(self, code, body=b"", **h):
        self.send_response(code)
        for k, v in h.items(): self.send_header(k.replace("_", "-"), v)
        self.send_header("Content-Length", str(len(body))); self.end_headers(); self.wfile.write(body)
    def do(self):
        if self.server.evil:
            hits["evil"] += 1; hits["auth_on_evil"] += "Authorization" in self.headers
            return self.answer(404)
        body = self.rfile.read(int(self.headers.get("Content-Length") or 0))
        path, _, q = self.path.partition("?")
        if path.startswith("/redirect.git"):
            return self.answer(302, Location=f"https://127.0.0.1:{evil.server_port}{self.path}")
        if self.headers.get("Authorization") != "Basic " + base64.b64encode(f"x-access-token:{TOKEN}".encode()).decode():
            return self.answer(401, WWW_Authenticate='Basic realm="git"')
        env = {**os.environ, "GIT_PROJECT_ROOT": root, "GIT_HTTP_EXPORT_ALL": "1", "PATH_INFO": path, "QUERY_STRING": q, "REQUEST_METHOD": self.command, "CONTENT_TYPE": self.headers.get("Content-Type", ""), "CONTENT_LENGTH": str(len(body)), "GIT_CONFIG_COUNT": "1", "GIT_CONFIG_KEY_0": "safe.directory", "GIT_CONFIG_VALUE_0": "*"}
        out = subprocess.run(["git", "http-backend"], input=body, env=env, capture_output=True).stdout
        head, _, data = out.partition(b"\r\n\r\n")
        h = dict(l.split(": ", 1) for l in head.decode().split("\r\n"))
        self.answer(int(h.pop("Status", "200").split()[0]), data, **{k.replace("-", "_"): v for k, v in h.items()})
    do_GET = do_POST = do


def serve(evil=False):
    s = http.server.ThreadingHTTPServer(("127.0.0.1", 0), Git); s.evil = evil
    c = ssl.SSLContext(ssl.PROTOCOL_TLS_SERVER); c.load_cert_chain(f"{D}/c.pem", f"{D}/k.pem")
    s.socket = c.wrap_socket(s.socket, server_side=True)
    threading.Thread(target=s.serve_forever, daemon=True).start()
    return s


evil = serve(True); good = serve()
host = f"localhost:{good.server_port}"
os.makedirs(f"{D}/repos")
log = open(f"{D}/log", "w")
app = subprocess.Popen([sys.argv[1]], stdout=log, stderr=log, env={"PATH": os.environ["PATH"], "GTM_BIND": "127.0.0.1:18083", "GTM_REPOS_DIR": f"{D}/repos", "GTM_DATA_DIR": f"{D}/data", "GTM_RECOVERED_DIR": f"{D}/rec", "GTM_WEB_DIR": D, "GTM_TRUSTED_GIT_HOSTS": host, "SSL_CERT_FILE": f"{D}/c.pem", "GTM_LOG": "debug"})
time.sleep(1.5)


def api(m, p, b=None):
    r = urllib.request.Request("http://127.0.0.1:18083/api" + p, method=m, data=json.dumps(b).encode() if b is not None else None, headers={"X-GTM-Request": "1", "Content-Type": "application/json"})
    try: return json.load(urllib.request.urlopen(r))
    except urllib.error.HTTPError as e: return json.load(e)
def clone(**b):
    j = api("POST", "/repos/clone", b)
    if "job" not in j: return j
    while (s := api("GET", "/jobs/" + j["job"]))["status"] == "running": time.sleep(.1)
    return s
def check(name, ok, extra=""):
    print(("ok   " if ok else "FAIL ") + name, extra); bad.append(name) if not ok else None


bad = []
try:
    s = clone(url=f"https://{host}/private.git", token=TOKEN)
    n = sh("git", "-C", f"{D}/src", "rev-list", "--all", "--count")
    check("private clone with a token", s["status"] == "done", s.get("error") or "")
    if s["status"] == "done": check("all commits arrived", str(api("GET", f"/repos/{s['repo']}/overview")["commits"]) == n, n)
    s = clone(url=f"https://{host}/private.git"); check("refused without a token", s["status"] == "failed" and "refused access" in s["error"])
    s = clone(url=f"https://{host}/private.git", token="wrong"); check("refused with a wrong token", s["status"] == "failed" and "refused access" in s["error"])
    s = clone(url=f"https://{host}/redirect.git", token=TOKEN); check("redirect to a private address is refused", s["status"] == "failed", s["error"])
    check("the redirect target was never contacted", hits["evil"] == 0 and hits["auth_on_evil"] == 0, str(hits))
    s = clone(url=f"https://127.0.0.1:{good.server_port}/private.git", token=TOKEN); check("the same server is refused under an untrusted name", "error" in s)
    app.terminate(); app.wait(15)
    found = [os.path.join(d, f) for d, _, fs in os.walk(D) for f in fs if not d.startswith(root) and TOKEN.encode() in open(os.path.join(d, f), "rb").read()]
    check("the token is in no file and no log line", not found, str(found or ""))
finally:
    app.kill(); shutil.rmtree(D, ignore_errors=True)
sys.exit(1 if bad else 0)
