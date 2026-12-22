"""Pure helpers: URL canonicalization, version flags, peer policy.
The app mirrors canon_url / split_version_flags (src/editor/federation/
address.ts); tests/federation/address.test.ts pins the same vectors."""
import os
import sys
from pathlib import Path

import pytest

os.environ.setdefault("DATABASE_URL", "postgresql://unused@localhost/unused")
sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
import server  # noqa: E402  (engine creation is lazy; nothing connects)


@pytest.mark.parametrize("raw,want", [
    ("https://Relay.Example.org/relay", "https://relay.example.org/relay"),
    ("https://relay.example.org/relay/", "https://relay.example.org/relay"),
    ("https://relay.example.org:443/relay", "https://relay.example.org/relay"),
    ("http://relay.example.org:80/relay", "http://relay.example.org/relay"),
    ("https://relay.example.org:8443/relay", "https://relay.example.org:8443/relay"),
    ("HTTPS://relay.example.org//a//b/", "https://relay.example.org/a/b"),
    ("https://relay.example.org", "https://relay.example.org"),
    ("https://[::1]:8000/relay", "https://[::1]:8000/relay"),
    ("  https://relay.example.org/relay  ", "https://relay.example.org/relay"),
    ("https://relay.example.org/Relay", "https://relay.example.org/Relay"),  # path case kept
])
def test_canon_url(raw, want):
    assert server.canon_url(raw) == want


@pytest.mark.parametrize("raw", [
    "", "relay.example.org", "ftp://relay.example.org", "https://user@relay.example.org/relay",
    "https://relay.example.org/relay?x=1", "https://relay.example.org/relay#f",
    "https://relay.example.org:99999/relay", "https://rel ay.example.org", None, 42,
    "https://relay.example.org/re@lay",
])
def test_canon_url_rejects(raw):
    assert server.canon_url(raw) is None


@pytest.mark.parametrize("v,core,flags", [
    ("1.15.0-f", "1.15.0", {"f"}),
    ("1.15-f", "1.15", {"f"}),
    ("1.15.0", "1.15.0", set()),
    ("1.16.0-beta.2-f", "1.16.0-beta.2", {"f"}),
    ("1.16.0-beta", "1.16.0-beta", set()),
    ("1.16.0-rc", "1.16.0-rc", set()),
    ("1.15.0-fx", "1.15.0", {"f", "x"}),
])
def test_split_version_flags(v, core, flags):
    assert server.split_version_flags(v) == (core, frozenset(flags))


def test_flags_never_affect_ordering():
    p = server._parse_version
    assert p("1.15.0-f") == p("1.15.0") == p("1.15-f") == p("1.15")
    assert p("1.16.0-beta.2-f") == p("1.16.0-beta.2") < p("1.16.0")
    assert p("1.14.9-f") < p("1.15.0")
    assert p("garbage") is None


def test_named_peers_skip_the_address_check(monkeypatch):
    """Tailscale Funnel peers on one tailnet resolve to 100.64/10: naming
    them in the allow list admits them; open federation still refuses."""
    peer = "https://127.0.0.1/relay"  # loopback: never a "global" address
    monkeypatch.setattr(server, "FEDERATION", server.FederationConfig(
        enabled=True, url="https://me.example/relay", allow=("127.0.0.1",)))
    assert server._refusal(peer) is None
    monkeypatch.setattr(server, "FEDERATION", server.FederationConfig(
        enabled=True, url="https://me.example/relay"))
    assert server._refusal(peer) == "private-address"


def test_peer_policy():
    cfg = server.FederationConfig(
        enabled=True, url="https://me.example/relay",
        allow=("*.friends.org", "https://solo.example/relay"), deny=("bad.friends.org",),
    )
    assert cfg.permits("https://a.friends.org/relay")
    assert cfg.permits("https://solo.example/relay")
    assert not cfg.permits("https://solo.example/other")      # URL entries are exact
    assert not cfg.permits("https://bad.friends.org/relay")   # deny wins
    assert not cfg.permits("https://stranger.example/relay")  # not on the allow list
    assert not cfg.permits("https://me.example/relay")        # never ourselves
    assert not cfg.permits("http://a.friends.org/relay")      # http needs the opt-in
    open_cfg = server.FederationConfig(enabled=True, url="https://me.example/relay")
    assert open_cfg.permits("https://anyone.example/relay")
    assert not server.FederationConfig().permits("https://anyone.example/relay")  # off


# ── room passes ──


def test_room_pass_round_trip(monkeypatch):
    monkeypatch.setenv("RELAY_TOKEN", "tok")
    p = server.mint_room_pass("ab" * 16, "v", now=1000)
    assert p.startswith("cmrp1." + "ab" * 16 + ".v.")
    assert server.parse_room_pass(p, now=1001) == ("ab" * 16, "view")
    assert server.parse_room_pass(server.mint_room_pass("cd" * 16, "g", now=0), now=1) == ("cd" * 16, "guest")


def test_room_pass_expires(monkeypatch):
    monkeypatch.setenv("RELAY_TOKEN", "tok")
    p = server.mint_room_pass("ab" * 16, "g", now=0)
    assert server.parse_room_pass(p, now=server.LIMITS.room_pass_ttl_seconds + 1) is None


def test_room_pass_rejects_tampering_and_other_keys(monkeypatch):
    monkeypatch.setenv("RELAY_TOKEN", "tok")
    p = server.mint_room_pass("ab" * 16, "v", now=0)
    assert server.parse_room_pass(p.replace(".v.", ".g."), now=1) is None
    assert server.parse_room_pass(p[:-2] + "AA", now=1) is None
    assert server.parse_room_pass("cmrp1.x.v.1", now=0) is None
    assert server.parse_room_pass("tok", now=0) is None
    # A new relay token (or RELAY_PASS_SECRET) revokes every pass.
    monkeypatch.setenv("RELAY_TOKEN", "rotated")
    assert server.parse_room_pass(p, now=1) is None
    monkeypatch.setenv("RELAY_PASS_SECRET", "separate")
    q = server.mint_room_pass("ab" * 16, "v", now=0)
    monkeypatch.setenv("RELAY_TOKEN", "rotated-again")
    assert server.parse_room_pass(q, now=1) == ("ab" * 16, "view")


def test_stream_lifetime_limit_takes_upstreams_name_and_zero(monkeypatch):
    for var in [v for v in os.environ if v.startswith("RELAY_MAX_") or v == "MAX_STREAM_LIFETIME_SECONDS"]:
        monkeypatch.delenv(var)
    assert server.Limits.from_env().max_stream_lifetime_seconds == 1800
    monkeypatch.setenv("MAX_STREAM_LIFETIME_SECONDS", "0")  # upstream's name; 0 = off
    assert server.Limits.from_env().max_stream_lifetime_seconds == 0
    monkeypatch.setenv("RELAY_MAX_STREAM_LIFETIME_SECONDS", "60")  # ours wins
    assert server.Limits.from_env().max_stream_lifetime_seconds == 60
    monkeypatch.setenv("RELAY_MAX_STREAMS_PER_ROOM", "0")  # other limits still must be positive
    with pytest.raises(RuntimeError):
        server.Limits.from_env()
    monkeypatch.delenv("RELAY_MAX_STREAMS_PER_ROOM")
    monkeypatch.setenv("RELAY_MAX_STREAM_LIFETIME_SECONDS", "-1")
    with pytest.raises(RuntimeError):
        server.Limits.from_env()
    assert "maxStreamLifetimeSeconds" not in server.Limits().public()
