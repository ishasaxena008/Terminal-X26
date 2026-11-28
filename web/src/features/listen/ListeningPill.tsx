import { useEffect, useRef, useState } from "react";

type Props = { onChange?: (on: boolean) => void; apiUrl?: string; apiToken?: string };

export function ListeningPill({ onChange, apiUrl = "", apiToken = import.meta.env.VITE_API_TOKEN || "devtoken" }: Props) {
  const [on, setOn] = useState(false);
  const [caption, setCaption] = useState("");
  const recognition = useRef<any>(null);

  useEffect(() => () => recognition.current?.stop(), []);

  const toggle = () => {
    const next = !on;
    setOn(next);
    onChange?.(next);
    const headers = { "Content-Type": "application/json", Authorization: `Bearer ${apiToken}` };
    if (apiUrl) void fetch(`${apiUrl}/api/listen`, { method: "POST", headers, body: JSON.stringify({ on: next }) });
    if (!next) { recognition.current?.stop(); return; }
    const SpeechRecognition = (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
    if (!SpeechRecognition) return;
    const speech = new SpeechRecognition();
    speech.continuous = true;
    speech.interimResults = true;
    speech.onresult = (event: any) => {
      const result = event.results[event.results.length - 1];
      const value = result[0].transcript.trim();
      setCaption(value.split(/\s+/).slice(-8).join(" "));
      if (result.isFinal && value) void fetch(`${apiUrl}/api/mentions`, { method: "POST", headers, body: JSON.stringify({ text: value, source: "listen" }) });
    };
    speech.onend = () => { if (next) try { speech.start(); } catch { /* browser is already restarting */ } };
    recognition.current = speech;
    speech.start();
  };

  return <button aria-pressed={on} onClick={toggle} className={`listening-pill ${on ? "listening-pill--on" : ""}`}>
    <span className="listening-pill__dot" aria-hidden="true" />
    {on ? `Listening${caption ? ` · ${caption}` : ""}` : "Start listening"}
  </button>;
}
