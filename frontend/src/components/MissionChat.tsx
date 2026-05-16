import { FormEvent, useState } from "react";
import { api, type MissionBrief, type MissionPlan } from "../api";
import { useStore } from "../store";

type Message = { role: "assistant" | "user"; content: string };

export function MissionChat({ onClose }: { onClose: () => void }) {
  const region = useStore((s) => s.region);
  const [brief, setBrief] = useState<MissionBrief>({});
  const [plan, setPlan] = useState<MissionPlan>();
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
    if (!draft.trim() || pending) return;

    const next = draft.trim();
    setMessages((items) => [...items, { role: "user", content: next }]);
    setDraft("");
    setPending(true);

    try {
      const response = await api.chat(next, region, brief);
      setBrief(response.brief);
      if (response.plan) setPlan(response.plan);
      setMessages((items) => [...items, { role: "assistant", content: response.reply }]);
    } catch {
      setMessages((items) => [
        ...items,
        {
          role: "assistant",
          content: "Mission chat is unavailable until the MVP API is running on port 8000.",
        },
      ]);
    } finally {
      setPending(false);
    }
  }

  return (
    <section className="panel chat-panel">
      <div>
        <div className="chat-header">
          <h2>Mission AI</h2>
          <button className="chat-close" type="button" aria-label="Close mission chat" onClick={onClose}>
            x
          </button>
        </div>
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

      <form className="chat-form" onSubmit={submit}>
        <input
          value={draft}
          onChange={(event) => setDraft(event.target.value)}
          placeholder="Describe the mission..."
        />
        <button aria-label="Send message" disabled={pending}>
          Send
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
