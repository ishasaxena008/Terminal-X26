"""Person 3 owns this: The Brain (`backend/app/brain/`).

Public interface matching §C.8 of the SignalGrid contract:
- `on_change(session, change) -> Insight`
- `select_action(session, action_id: int | None, option_text: str | None) -> Action`
- `approve(session, action_id: int | None) -> Action`
- `deny(session, action_id: int | None) -> Action`
- `ask(session, question: str, hover: dict | None, prev_hover: dict | None) -> dict`
- `parse_ui_command(text: str) -> dict`
- `recompute_threats(session) -> list[Threat]`
- `briefing(session) -> dict`
"""

from .actions import approve, deny, select_action
from .ask import ask
from .briefing import briefing
from .insights import on_change
from .threats import compute_threat_breakdown, recompute_threats
from .ui_commands import parse_ui_command

__all__ = [
    "on_change",
    "select_action",
    "approve",
    "deny",
    "ask",
    "parse_ui_command",
    "recompute_threats",
    "compute_threat_breakdown",
    "briefing",
]
