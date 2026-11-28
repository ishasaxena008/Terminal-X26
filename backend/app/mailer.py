"""Send email with a free service. Configure ONE of these in .env:

    BREVO_API_KEY=...            free plan: 300 emails/day (brevo.com -> SMTP & API -> API keys)
    MAIL_FROM=you@yourcafe.com   must be a sender you verified in Brevo; replies come back here

    SMTP_HOST=smtp.gmail.com     or any SMTP server, e.g. Gmail with an app password (free)
    SMTP_PORT=587
    SMTP_USER=you@gmail.com
    SMTP_PASSWORD=app-password
    MAIL_FROM=you@gmail.com

With neither, the dashboard still offers "Open in my email app" (a mailto: link, no key needed).
"""
from __future__ import annotations

import asyncio
import smtplib
from email.message import EmailMessage
from typing import Optional

import httpx

from .config import env


def provider() -> Optional[str]:
    if env("BREVO_API_KEY") and env("MAIL_FROM"):
        return "brevo"
    if env("SMTP_HOST") and env("SMTP_USER") and env("SMTP_PASSWORD"):
        return "smtp"
    return None


def sender() -> Optional[str]:
    return env("MAIL_FROM") or env("SMTP_USER") or None


async def send(to: str, subject: str, body: str, from_name: str) -> None:
    """Raises on failure with a short, human-readable reason."""
    p = provider()
    if p == "brevo":
        async with httpx.AsyncClient(timeout=20) as c:
            r = await c.post("https://api.brevo.com/v3/smtp/email",
                             headers={"api-key": env("BREVO_API_KEY"), "accept": "application/json"},
                             json={"sender": {"email": env("MAIL_FROM"), "name": from_name},
                                   "to": [{"email": to}], "replyTo": {"email": env("MAIL_FROM")},
                                   "subject": subject, "textContent": body})
        if r.status_code >= 300:
            try:
                msg = r.json().get("message") or r.text
            except Exception:
                msg = r.text
            raise RuntimeError(f"Brevo refused it: {msg[:200]}")
        return
    if p == "smtp":
        msg = EmailMessage()
        msg["From"] = f"{from_name} <{sender()}>"
        msg["To"] = to
        msg["Reply-To"] = sender()
        msg["Subject"] = subject
        msg.set_content(body)

        def _go() -> None:
            port = int(env("SMTP_PORT", "587") or 587)
            if port == 465:
                with smtplib.SMTP_SSL(env("SMTP_HOST"), port, timeout=20) as s:
                    s.login(env("SMTP_USER"), env("SMTP_PASSWORD"))
                    s.send_message(msg)
            else:
                with smtplib.SMTP(env("SMTP_HOST"), port, timeout=20) as s:
                    s.starttls()
                    s.login(env("SMTP_USER"), env("SMTP_PASSWORD"))
                    s.send_message(msg)
        await asyncio.to_thread(_go)
        return
    raise RuntimeError("No email service set up. Add BREVO_API_KEY and MAIL_FROM to .env, or use your email app.")
