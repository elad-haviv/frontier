/**
 * The World Wizard's worker: it owns the pipeline off the page's thread, so a stage that takes a
 * second or two at full size never blocks drawing or typing. All the logic is in host.ts; this file
 * only connects it to the page. The page's side is client.ts.
 */
import { EngineHost } from "./host.ts";
import type { Envelope, Reply } from "./protocol.ts";

interface Scope {
  onmessage: ((e: MessageEvent<Envelope>) => void) | null;
  postMessage(message: Reply, transfer?: Transferable[]): void;
}
const scope = self as unknown as Scope;

// Copies are sent and transferred away, so what the pipeline caches is never the thing that travels.
// A worker named "moon" builds a moon's surface (see client.ts), otherwise a planet's.
const host = new EngineHost({
  copy: true,
  ...(self.name === "moon" ? { body: "moon" as const } : {}),
});
scope.onmessage = (e) =>
  host.receive(e.data, (reply, transfer) => scope.postMessage(reply, transfer));
