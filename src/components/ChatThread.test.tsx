import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import ChatThread from "./ChatThread";

describe("a chat thread", () => {
  it("sends with Enter, starts a new line with Shift+Enter, and shows ticks", async () => {
    const onSend = vi.fn();
    const at = new Date(2026, 11, 11, 9, 41).getTime();
    render(
      <ChatThread
        msgs={[
          { id: 1, from: "owner", name: "Alex", text: "Orders are missing", at },
          { id: 2, from: "owner", name: "Alex", text: "Since this morning", at },
          { id: 9e15, from: "owner", name: "Alex", text: "Hello?", at, cid: "c", pending: true },
        ]}
        me="owner"
        otherRead={1}
        typing
        typingName="Stavoz support"
        onSend={onSend}
        onTyping={() => {}}
        placeholder="Write a message"
      />
    );
    expect(screen.getByLabelText("Seen")).toBeInTheDocument();
    expect(screen.getByLabelText("Sent")).toBeInTheDocument();
    expect(screen.getByLabelText("Sending")).toBeInTheDocument();
    expect(screen.getByText("Stavoz support is typing…")).toBeInTheDocument();
    const box = screen.getByRole("textbox", { name: "Message" });
    await userEvent.type(box, "Line one{Shift>}{Enter}{/Shift}line two{Enter}");
    expect(onSend).toHaveBeenCalledWith("Line one\nline two");
    expect(box).toHaveValue("");
  });

  it("on a phone, the keyboard's return key starts a new line and the send button sends", async () => {
    vi.stubGlobal("matchMedia", (q: string) => ({ matches: q === "(pointer: coarse)", media: q, addEventListener() {}, removeEventListener() {} }));
    const onSend = vi.fn();
    render(<ChatThread msgs={[]} me="owner" otherRead={0} typing={false} typingName="" onSend={onSend} onTyping={() => {}} placeholder="Write a message" />);
    const box = screen.getByRole("textbox", { name: "Message" });
    expect(box).toHaveAttribute("enterkeyhint", "enter");
    await userEvent.type(box, "Line one{Enter}line two");
    expect(onSend).not.toHaveBeenCalled();
    expect(box).toHaveValue("Line one\nline two");
    await userEvent.click(screen.getByRole("button", { name: "Send" }));
    expect(onSend).toHaveBeenCalledWith("Line one\nline two");
    vi.unstubAllGlobals();
  });

  it("leaves names out of a one-to-one chat, and cuts long messages with Show more", async () => {
    const at = new Date(2026, 11, 12, 13, 26).getTime();
    const pasted = ["Dashboard", ...Array.from({ length: 20 }, (_, i) => `Line ${i}`)].join("\n");
    render(
      <ChatThread
        msgs={[
          { id: 1, from: "agent", name: "Stavoz support", text: "Give me 10 minutes", at },
          { id: 2, from: "owner", name: "Swetha Krishnan", text: pasted, at },
        ]}
        me="agent"
        otherRead={0}
        typing={false}
        typingName=""
        onSend={() => {}}
        onTyping={() => {}}
        placeholder="Write a reply"
      />
    );
    expect(screen.queryByText("Swetha Krishnan")).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Show more" }));
    expect(screen.queryByRole("button", { name: "Show more" })).not.toBeInTheDocument();
  });
});
