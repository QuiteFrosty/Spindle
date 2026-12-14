"""The local server refuses requests from other websites (spindle.security)."""

from spindle.security import LocalOnlyMiddleware, host_name, note_bind_host


def test_host_name_parsing():
    assert host_name("127.0.0.1:8000") == "127.0.0.1"
    assert host_name("Localhost.") == "localhost"
    assert host_name("[::1]:8000") == "::1"
    assert host_name("evil.example:8000") == "evil.example"


def test_normal_use_still_works(client):
    assert client.get("/api/health").status_code == 200
    # same-origin request from the app itself
    r = client.put("/api/settings", json={}, headers={"Origin": "http://127.0.0.1:8000", "Sec-Fetch-Site": "same-origin"})
    assert r.status_code == 200
    # the Vite dev server
    assert client.get("/api/health", headers={"Origin": "http://localhost:5173"}).status_code == 200
    # typed in the address bar
    assert client.get("/api/health", headers={"Sec-Fetch-Site": "none"}).status_code == 200


def test_dns_rebinding_is_refused(client):
    r = client.get("/api/library", headers={"Host": "attacker.example:8000"})
    assert r.status_code == 403
    assert client.get("/", headers={"Host": "attacker.example"}).status_code == 403


def test_cross_site_requests_are_refused(client, tmp_path):
    evil = {"Origin": "https://attacker.example", "Sec-Fetch-Site": "cross-site"}
    assert client.post("/api/library/scan", json={"path": str(tmp_path)}, headers=evil).status_code == 403
    assert client.get("/api/library", headers=evil).status_code == 403
    # sandboxed iframes and file:// pages send "null"
    assert client.post("/api/discs", json={}, headers={"Origin": "null"}).status_code == 403
    # another local web app on a different port is another origin
    assert client.post("/api/discs", json={}, headers={"Origin": "http://localhost:3000"}).status_code == 403
    # <img>/<audio> embeds from other sites carry no Origin but are marked by the browser
    assert client.get("/api/library", headers={"Sec-Fetch-Site": "cross-site"}).status_code == 403


def test_extra_hosts_and_wildcard_bind(monkeypatch):
    monkeypatch.delenv("SPINDLE_ALLOWED_HOSTS", raising=False)
    note_bind_host("192.168.1.20")
    assert LocalOnlyMiddleware(None).hosts >= {"192.168.1.20", "127.0.0.1"}
    monkeypatch.delenv("SPINDLE_ALLOWED_HOSTS")
    note_bind_host("0.0.0.0")
    assert LocalOnlyMiddleware(None).hosts is None
    monkeypatch.setenv("SPINDLE_ALLOWED_HOSTS", "mybox.local")
    note_bind_host("0.0.0.0")  # an explicit setting wins
    assert "mybox.local" in LocalOnlyMiddleware(None).hosts
