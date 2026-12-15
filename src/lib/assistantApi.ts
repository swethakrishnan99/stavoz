// Asks Stavoz's server (worker/assistant.ts) a question about the business.

export interface AssistantTurn {
  role: "user" | "assistant";
  text: string;
}

export interface AssistantReply {
  answer?: string;
  error?: string;
  remaining?: number;
  limit?: number;
  step?: string; // for the agent's second step, when the first answer was a tool call
}

export async function askAssistant(
  input: { question: string; context: string; history: AssistantTurn[]; businessId: string | null; tools?: boolean; observation?: string; step?: string },
  token: string | null,
): Promise<AssistantReply> {
  try {
    const res = await fetch("/api/assistant/ask", {
      method: "POST",
      headers: { "Content-Type": "application/json", ...(token && input.businessId ? { Authorization: `Bearer ${token}` } : {}) },
      body: JSON.stringify({ ...input, businessId: token ? input.businessId : null }),
    });
    if (!(res.headers.get("Content-Type") ?? "").includes("json")) return { error: "The assistant isn't available here." };
    const data = (await res.json()) as AssistantReply;
    return res.ok ? data : { ...data, error: data.error ?? "Something went wrong. Try again." };
  } catch {
    return { error: "Can't reach Stavoz. Check your connection and try again." };
  }
}
