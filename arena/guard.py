"""Small persistent rate limits for expensive operations. No raw IPs in storage."""

import hashlib
import hmac
from ipaddress import ip_address, ip_network
import os
import secrets
import time

from fastapi import HTTPException


def network(request):
    """Only our configured reverse proxy may replace the transport peer."""
    peer = request.client.host if request.client else ""
    trusted = os.getenv("ARENA_PROXY_IP")
    if trusted and peer == trusted:
        # nginx must overwrite, never append to, X-Forwarded-For.
        forwarded = request.headers.getlist("x-forwarded-for")
        if len(forwarded) == 1 and "," not in forwarded[0]:
            try:
                peer = str(ip_address(forwarded[0]))
            except ValueError:
                pass
    try:
        addr = ip_address(peer)
        if addr.version == 6:
            addr = (
                addr.ipv4_mapped or ip_network((addr, 64), strict=False).network_address
            )
        return str(addr)
    except ValueError:
        return "local"


def opaque(db, subject):
    row = db.execute("SELECT secret FROM guard_secret WHERE id=1").fetchone()
    if not row:
        db.execute(
            "INSERT OR IGNORE INTO guard_secret VALUES (1,?)",
            (secrets.token_bytes(32),),
        )
        row = db.execute("SELECT secret FROM guard_secret WHERE id=1").fetchone()
    return hmac.new(row[0], subject.encode(), hashlib.sha256).hexdigest()


def retry(message, seconds, status=429):
    return HTTPException(
        status, message, headers={"Retry-After": str(max(1, int(seconds) + 1))}
    )


def throttle(request, *rules):
    """Rules are (operation, allowed attempts, seconds[, identity]).

    The rolling-window check and insert share one SQLite write transaction.
    Run it separately from the actual operation so failed attempts count too.
    """
    from .accounts import connection

    now = time.time()
    with connection() as db:
        db.execute("BEGIN IMMEDIATE")
        db.execute("DELETE FROM attempts WHERE expires<=?", (now,))
        for operation, limit, seconds, *identity in rules:
            subject = identity[0] if identity else network(request)
            key = opaque(db, operation + ":" + subject)
            count, oldest = db.execute(
                "SELECT count(*),min(expires) FROM attempts WHERE bucket=?", (key,)
            ).fetchone()
            if count >= limit:
                delay = int(oldest - now) + 1
                raise retry(
                    f"Слишком много попыток. Попробуй через {delay} сек.", oldest - now
                )
            db.execute("INSERT INTO attempts VALUES(?,?)", (key, now + seconds))
