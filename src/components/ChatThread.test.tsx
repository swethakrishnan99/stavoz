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
});
