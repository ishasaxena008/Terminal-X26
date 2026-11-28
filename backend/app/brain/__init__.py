"""The brain: insights, actions + approval, ask-the-analyst, voice UI commands, threat score, briefing.

PERSON 3 OWNS THIS PACKAGE (written by Person 4's agent at the user's request; it builds on Person 1's template-only stub). Gemini via app.llm on top, validated; templates underneath so everything
works with no API key. See README.md in this folder for the rules and the threat formula.
"""
from .actions import approve, deny, select_action
from .ask import ask
from .briefing import briefing
from .insights import on_change
from .threat import recompute_threats
from .ui import parse_ui_command

__all__ = ["on_change", "select_action", "approve", "deny", "ask", "parse_ui_command", "recompute_threats", "briefing"]
