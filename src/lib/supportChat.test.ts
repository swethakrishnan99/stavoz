import { chatTime, chatUrl, mergeMsgs, type ChatMsg } from "./supportChat";

const m = (id: number, extra: Partial<ChatMsg> = {}): ChatMsg => ({ id, from: "owner", name: "Alex", text: `m${id}`, at: id, ...extra });

describe("support chat in the app", () => {
  it("keeps one copy of each message, in order, with the ones still sending last", () => {
    const pending = m(Number.MAX_SAFE_INTEGER, { cid: "c3", pending: true, text: "new" });
    const list = mergeMsgs([m(2), m(1)], [pending]);
    expect(list.map((x) => x.text)).toEqual(["m1", "m2", "new"]);
    // The server's copy replaces the one being sent; a repeat changes nothing
    const sent = mergeMsgs(list, [m(3, { cid: "c3", text: "new" }), m(1)]);
    expect(sent.map((x) => [x.id, !!x.pending])).toEqual([
      [1, false],
      [2, false],
      [3, false],
    ]);
  });

  it("uses wss on https", () => {
    expect(chatUrl("/api/support/chat?b=1", "https://stavoz.app")).toBe("wss://stavoz.app/api/support/chat?b=1");
    expect(chatUrl("/x", "http://localhost:5173")).toBe("ws://localhost:5173/x");
  });

  it("shows times like a chat app", () => {
    const now = new Date(2026, 11, 11, 21, 30).getTime();
    expect(chatTime(new Date(2026, 11, 11, 9, 41).getTime(), now)).toMatch(/^9:41/);
    expect(chatTime(new Date(2026, 11, 10, 9, 0).getTime(), now)).toBe("Yesterday");
    expect(chatTime(new Date(2026, 10, 2).getTime(), now)).toMatch(/Nov/);
  });
});
