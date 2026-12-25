import type { FastifyReply } from "fastify";

/** An answer sent as server-sent events while the work goes on. */
export interface EventAnswer {
  send(event: string, data: unknown): void;
  /** Ends it; `onClose` is not called for an answer that ended this way. */
  end(): void;
}

/** Starts such an answer. `onClose` is called when the browser goes away before the end. */
export function answerWithEvents(reply: FastifyReply, onClose: () => void): EventAnswer {
  reply.hijack();
  const res = reply.raw;
  res.writeHead(200, {
    "content-type": "text/event-stream; charset=utf-8",
    // No proxy may hold the events back to compress or gather them (nginx reads the last one).
    "cache-control": "no-cache, no-transform",
    "x-accel-buffering": "no",
    "x-content-type-options": "nosniff",
  });
  let open = true;
  let ended = false;
  const write = (text: string) => {
    if (open) res.write(text);
  };
  // Some proxies hold back the first few kilobytes; a comment that long gets the events moving.
  write(`: ${" ".repeat(2048)}\n\n`);
  // A comment now and then keeps the proxies in front from closing a quiet connection.
  const beat = setInterval(() => write(": keep-alive\n\n"), 15_000);
  res.on("close", () => {
    open = false;
    clearInterval(beat);
    if (!ended) onClose();
  });
  return {
    send: (event, data) => write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`),
    end: () => {
      ended = true;
      clearInterval(beat);
      if (open) res.end();
    },
  };
}
