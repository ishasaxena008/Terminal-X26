"""Send email from the owner's own account (free), configured in the dashboard (Email settings):

  - Your email + an app password -> SMTP. Gmail, Outlook/Hotmail, Yahoo and iCloud servers are filled in
    from the address; anything else takes a server and port.
  - Or a free Brevo API key (300 emails/day) with a sender you verified there.

.env still works as a fallback (BREVO_API_KEY + MAIL_FROM, or SMTP_HOST/SMTP_PORT/SMTP_USER/SMTP_PASSWORD).
With nothing set up, the dashboard offers "Open in my email app" (mailto:, no account needed).
"""
from __future__ import annotations

import asyncio
import smtplib
import ssl
from dataclasses import dataclass
from email.message import EmailMessage
from typing import Optional

import httpx
from sqlmodel import select

from .config import env

# well-known free providers: (host, port). All need an "app password", not the normal one.
KNOWN_SMTP = {
    "gmail.com": ("smtp.gmail.com", 587), "googlemail.com": ("smtp.gmail.com", 587),
    "outlook.com": ("smtp-mail.outlook.com", 587), "hotmail.com": ("smtp-mail.outlook.com", 587),
    "live.com": ("smtp-mail.outlook.com", 587), "msn.com": ("smtp-mail.outlook.com", 587),
    "yahoo.com": ("smtp.mail.yahoo.com", 587), "yahoo.ca": ("smtp.mail.yahoo.com", 587),
    "icloud.com": ("smtp.mail.me.com", 587), "me.com": ("smtp.mail.me.com", 587),
    "aol.com": ("smtp.aol.com", 587), "zoho.com": ("smtp.zoho.com", 587), "gmx.com": ("mail.gmx.com", 587),
}
APP_PASSWORD_HELP = {
    "smtp.gmail.com": "https://myaccount.google.com/apppasswords",
    "smtp-mail.outlook.com": "https://account.live.com/proofs/AppPassword",
    "smtp.mail.yahoo.com": "https://login.yahoo.com/account/security/app-passwords",
    "smtp.mail.me.com": "https://account.apple.com/account/manage",
}


def guess_smtp(email: str) -> Optional[tuple[str, int]]:
    return KNOWN_SMTP.get(email.rsplit("@", 1)[-1].lower().strip())


@dataclass
class Account:
    provider: str            # smtp | brevo
    email: str
    name: Optional[str]
    host: Optional[str] = None
    port: int = 587
    user: Optional[str] = None
    secret: str = ""


def account() -> Optional[Account]:
    """The dashboard-configured account first, then .env."""
    try:
        from .db import session_scope
        from .models import EmailAccount
        with session_scope() as s:
            a = s.exec(select(EmailAccount)).first()
            if a:
                return Account(a.provider, a.email, a.display_name, a.smtp_host, a.smtp_port, a.smtp_user or a.email, a.secret)
    except Exception:
        pass
    if env("BREVO_API_KEY") and env("MAIL_FROM"):
        return Account("brevo", env("MAIL_FROM"), None, secret=env("BREVO_API_KEY"))
    if env("SMTP_HOST") and env("SMTP_USER") and env("SMTP_PASSWORD"):
        return Account("smtp", env("MAIL_FROM") or env("SMTP_USER"), None, env("SMTP_HOST"),
                       int(env("SMTP_PORT", "587") or 587), env("SMTP_USER"), env("SMTP_PASSWORD"))
    return None


def provider() -> Optional[str]:
    a = account()
    return a.provider if a else None


def sender() -> Optional[str]:
    a = account()
    return a.email if a else None


def _smtp_send(a: Account, msg: Optional[EmailMessage]) -> None:
    """Log in (and send `msg` if given). Raises with a readable reason."""
    ctx = ssl.create_default_context()           # verify the server's certificate...
    if a.host in ("127.0.0.1", "localhost"):     # ...except a test server on this machine
        ctx.check_hostname, ctx.verify_mode = False, ssl.CERT_NONE
    try:
        if a.port == 465:
            server = smtplib.SMTP_SSL(a.host, a.port, timeout=20, context=ctx)
        else:
            server = smtplib.SMTP(a.host, a.port, timeout=20)
            server.starttls(context=ctx)
        with server as s:
            s.login(a.user or a.email, a.secret)
            if msg is not None:
                s.send_message(msg)
    except smtplib.SMTPAuthenticationError:
        raise RuntimeError("The email server rejected the login. Most providers need an app password, "
                           "not your normal password.") from None
    except (OSError, smtplib.SMTPException) as e:
        raise RuntimeError(f"Couldn't reach {a.host}:{a.port} ({e})") from None


async def verify(a: Account) -> None:
    """Check the login works without sending anything (SMTP), or that the Brevo key is valid."""
    if a.provider == "brevo":
        async with httpx.AsyncClient(timeout=15) as c:
            r = await c.get("https://api.brevo.com/v3/account", headers={"api-key": a.secret, "accept": "application/json"})
        if r.status_code >= 300:
            raise RuntimeError("Brevo didn't accept that API key.")
        return
    await asyncio.to_thread(_smtp_send, a, None)


async def send(to: str, subject: str, body: str, from_name: str, acct: Optional[Account] = None) -> None:
    """Raises on failure with a short, human-readable reason."""
    a = acct or account()
    if a is None:
        raise RuntimeError("No email account set up. Add yours under Email settings, or use your email app.")
    name = a.name or from_name
    if a.provider == "brevo":
        async with httpx.AsyncClient(timeout=20) as c:
            r = await c.post("https://api.brevo.com/v3/smtp/email",
                             headers={"api-key": a.secret, "accept": "application/json"},
                             json={"sender": {"email": a.email, "name": name}, "to": [{"email": to}],
                                   "replyTo": {"email": a.email}, "subject": subject, "textContent": body})
        if r.status_code >= 300:
            try:
                msg = r.json().get("message") or r.text
            except Exception:
                msg = r.text
            raise RuntimeError(f"Brevo refused it: {msg[:200]}")
        return
    msg = EmailMessage()
    msg["From"] = f"{name} <{a.email}>"
    msg["To"] = to
    msg["Reply-To"] = a.email
    msg["Subject"] = subject
    msg.set_content(body)
    await asyncio.to_thread(_smtp_send, a, msg)
