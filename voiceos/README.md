# voiceos/ (owner: Person 4)
VoiceOS manifest + MCP server. Every backend call sends `X-Source: voiceos` and `Authorization: Bearer $API_TOKEN`.
Optionally send `X-Tool: <tool name>` so the dashboard toast shows the exact tool name.
