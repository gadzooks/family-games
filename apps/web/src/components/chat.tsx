import { MAX_CHAT_LENGTH, type PublicPlayer } from "@fg/protocol";
import { type FormEvent, useEffect, useRef, useState } from "react";
import { useRoom } from "../store/room";

/** Floating chat button + bottom sheet. */
export function ChatPanel({ players, me }: { players: PublicPlayer[]; me: string }) {
  const { chat, unread, chatOpen, setChatOpen, send, conn } = useRoom();
  const [text, setText] = useState("");
  const listRef = useRef<HTMLOListElement>(null);
  const nameOf = (id: string) => players.find((p) => p.id === id)?.name ?? "Someone";

  // Keep the newest message in view.
  // biome-ignore lint/correctness/useExhaustiveDependencies: scroll when messages change.
  useEffect(() => {
    listRef.current?.scrollTo({ top: listRef.current.scrollHeight });
  }, [chat.length, chatOpen]);

  function submit(e: FormEvent) {
    e.preventDefault();
    const t = text.trim();
    if (t && send({ type: "chat", text: t })) setText("");
  }

  if (!chatOpen) {
    return (
      <button
        type="button"
        onClick={() => setChatOpen(true)}
        className="fixed right-4 bottom-[max(1rem,env(safe-area-inset-bottom))] z-20 flex size-14 items-center justify-center rounded-full bg-ink text-2xl text-paper shadow-lg"
        aria-label={unread ? `Chat, ${unread} unread` : "Chat"}
      >
        💬
        {unread > 0 && (
          <span className="absolute -top-1 -right-1 flex size-6 items-center justify-center rounded-full bg-berry text-xs font-bold text-white">
            {unread > 9 ? "9+" : unread}
          </span>
        )}
      </button>
    );
  }

  return (
    <div className="fixed inset-x-0 bottom-0 z-20 mx-auto flex max-h-[60dvh] max-w-md flex-col rounded-t-3xl bg-white shadow-2xl ring-2 ring-ink/10">
      <div className="flex items-center justify-between px-4 pt-3 pb-2">
        <span className="font-display text-lg font-bold">Chat</span>
        <button
          type="button"
          onClick={() => setChatOpen(false)}
          className="rounded-full px-3 py-1 text-sm font-semibold text-ink/60 ring-2 ring-ink/10"
        >
          Close
        </button>
      </div>
      <ol ref={listRef} className="flex flex-1 flex-col gap-2 overflow-y-auto px-4 py-2">
        {chat.length === 0 && <li className="text-center text-sm text-ink/40">Say hello 👋</li>}
        {chat.map((m) => {
          const mine = m.from === me;
          return (
            <li
              key={`${m.at}-${m.from}`}
              className={`max-w-[80%] rounded-2xl px-3 py-2 ${
                mine ? "self-end bg-ink text-paper" : "self-start bg-paper"
              }`}
            >
              {!mine && <div className="text-xs font-bold opacity-60">{nameOf(m.from)}</div>}
              <div className="break-words">{m.text}</div>
            </li>
          );
        })}
      </ol>
      <form
        onSubmit={submit}
        className="flex gap-2 p-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]"
      >
        <input
          value={text}
          onChange={(e) => setText(e.target.value)}
          maxLength={MAX_CHAT_LENGTH}
          placeholder="Message"
          aria-label="Chat message"
          className="flex-1 rounded-2xl bg-paper px-4 py-2 outline-none ring-2 ring-ink/10 focus:ring-ink/30"
        />
        <button
          type="submit"
          disabled={!text.trim() || conn !== "open"}
          className="rounded-2xl bg-ink px-4 font-bold text-paper disabled:opacity-40"
        >
          Send
        </button>
      </form>
    </div>
  );
}
