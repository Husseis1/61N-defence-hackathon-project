import { SendHorizonal } from "lucide-react";
import { FormEvent, useState } from "react";

import type { MissionBrief, MissionPlan } from "../types";

type Message = { role: "assistant" | "user"; content: string };

export function MissionChat({
  brief,
  plan,
  onSend,
}: {
  brief: MissionBrief;
  plan?: MissionPlan;
  onSend: (message: string) => Promise<string>;
}) {
  const [messages, setMessages] = useState<Message[]>([
    {
      role: "assistant",
      content: "State the mission objective and I will collect the remaining planning constraints.",
    },
  ]);
  const [draft, setDraft] = useState("");
  const [pending, setPending] = useState(false);

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!draft.trim()) return;
    const next = draft.trim();
    setMessages((items) => [...items, { role: "user", content: next }]);
    setDraft("");
    setPending(true);
    try {
      const reply = await onSend(next);
      setMessages((items) => [...items, { role: "assistant", content: reply }]);
    } finally {
      setPending(false);
    }
  }

  return (
    <section className="panel chat-panel">
      <div>
        <h2>Mission AI</h2>
        <div className="brief-grid">
          {(["objective", "forces", "roe", "timeline"] as const).map((field) => (
            <div key={field}>
              <span>{field}</span>
              <strong>{brief[field] ? "Set" : "Missing"}</strong>
            </div>
          ))}
        </div>
      </div>

      <div className="messages">
        {messages.map((message, index) => (
          <p className={message.role} key={`${message.role}-${index}`}>
            {message.content}
          </p>
        ))}
      </div>

      <form onSubmit={submit}>
        <input
          value={draft}
          onChange={(event) => setDraft(event.target.value)}
          placeholder="Describe the mission..."
        />
        <button aria-label="Send message" disabled={pending}>
          <SendHorizonal size={18} />
        </button>
      </form>

      {plan && (
        <div className="plan-summary">
          <h3>Initial Plan</h3>
          <p>{plan.summary}</p>
        </div>
      )}
    </section>
  );
}
