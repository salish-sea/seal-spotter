"""Reviewers sign in with Google. Everyone else needs no account."""

import base64
import hashlib
import hmac
import json
import time

from .config import Settings

COOKIE = "sealspotter_session"
LIFETIME = 14 * 24 * 3600


def verify_google(credential: str, nonce: str, settings: Settings) -> str:
    """The verified email in a Google ID token, or ValueError."""
    from google.auth.transport import requests
    from google.oauth2 import id_token

    if not settings.google_client_id:
        raise ValueError("Sign-in is not set up.")
    claims = id_token.verify_oauth2_token(credential, requests.Request(), settings.google_client_id)
    if claims.get("nonce") != hashlib.sha256(nonce.encode()).hexdigest():
        raise ValueError("The sign-in did not start on this site.")
    if not claims.get("email_verified"):
        raise ValueError("Google has not verified that email address.")
    return claims["email"].lower()


def _sign(body: str, settings: Settings) -> str:
    return hmac.new(settings.session_key.encode(), body.encode(), hashlib.sha256).hexdigest()


def make_session(email: str, settings: Settings) -> str:
    claims = json.dumps({"email": email, "until": int(time.time()) + LIFETIME})
    body = base64.urlsafe_b64encode(claims.encode()).decode()
    return f"{body}.{_sign(body, settings)}"


def read_session(cookie: str | None, settings: Settings) -> str | None:
    """The signed-in reviewer's email. Taking someone off REVIEWERS ends their session at once."""
    if not cookie or "." not in cookie:
        return None
    body, signature = cookie.rsplit(".", 1)
    if not hmac.compare_digest(signature.encode(), _sign(body, settings).encode()):
        return None
    claims = json.loads(base64.urlsafe_b64decode(body))
    if claims["until"] < time.time() or claims["email"] not in settings.reviewers:
        return None
    return claims["email"]
