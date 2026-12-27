import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { type ProjectRole, ROLE_RANK } from "@frontier/schema";
import { ROUTE_ROLES } from "../src/projects/roles.js";
import { addMember, addPerson, type Client, makeTestApp, type TestApp } from "./helpers/app.js";

let t: TestApp;
const people = {} as Record<ProjectRole, Client>;

beforeAll(async () => {
  t = await makeTestApp();
  // A route registered behind the facade's back, as a mistake would (before the server starts).
  t.app.get("/api/p/:project/stray", async () => ({ leaked: true }));
  await t.login();
  const first = (await t.server.projects.all())[0]!;
  people.owner = await addPerson(t, "Olive Owner", "owner@example.com");
  people.writer = await addPerson(t, "Wren Writer", "writer@example.com");
  people.reader = await addPerson(t, "Reed Reader", "reader@example.com");
  for (const role of ["owner", "writer", "reader"] as const) {
    await addMember(t, first.id, people[role].id, role);
  }
  await t.app.listen({ port: 0, host: "127.0.0.1" });
});
afterAll(() => t.close());

/** A concrete address for a route pattern: its parameters filled with something of the right shape. */
const concrete = (pattern: string) =>
  pattern
    .replace(":id", "abcdefghij12")
    .replace(":name", "folders")
    .replace(":run", "run")
    .replace(":n", "0")
    .replace(":d", "d")
    .replace(":finding", "f")
    .replace(":op", "op");

/**
 * The answer's status and error code. A route that streams for ever is read only as far as its
 * headers, over a real connection.
 */
async function probe(role: ProjectRole, method: string, url: string) {
  if (url.endsWith("/status/events")) {
    const port = (t.app.server.address() as { port: number }).port;
    const stop = new AbortController();
    const res = await fetch(`http://127.0.0.1:${port}${url}`, {
      headers: { cookie: people[role].cookie },
      signal: stop.signal,
    });
    const code =
      res.status === 200
        ? undefined
        : ((await res.json()) as { error: { code: string } }).error.code;
    stop.abort();
    return { status: res.status, code };
  }
  const res = await t.app.inject({
    method: method as "GET",
    url,
    headers: { cookie: people[role].cookie },
    ...(method === "GET" || method === "DELETE" ? {} : { payload: {} }),
  });
  const json = String(res.headers["content-type"]).startsWith("application/json");
  return {
    status: res.statusCode,
    code: json ? (res.json() as { error?: { code: string } } | null)?.error?.code : undefined,
  };
}

describe("the role table", () => {
  it("has an entry for every registered project route, and no entry for a route that is not there", () => {
    const registered = new Set(t.routes.map((r) => `${r.method} ${r.pattern}`));
    // Project routes plus the project's own three.
    expect([...registered].sort()).toEqual(Object.keys(ROUTE_ROLES).sort());
    expect(t.routes.length).toBeGreaterThan(100);
    for (const r of t.routes) expect(ROUTE_ROLES[`${r.method} ${r.pattern}`]).toBe(r.role);
  });

  it("lets a reader do only what is read, asked or kept for themselves", () => {
    const readerWrites = t.routes
      .filter((r) => r.role === "reader" && r.method !== "GET")
      .map((r) => `${r.method} ${r.pattern}`)
      .sort();
    expect(readerWrites).toEqual(
      [
        // Stage 31e: a reader comments and replies, and changes or deletes their own; the rules
        // that are more than the role (own, owner, writer) are in the route, tried in comments27e.
        "DELETE /comments/:id",
        "DELETE /comments/:id/replies/:rid",
        "PATCH /comments/:id",
        "PATCH /comments/:id/replies/:rid",
        "POST /comments",
        "POST /comments/:id/reopen",
        "POST /comments/:id/replies",
        "POST /comments/:id/resolve",
        // Stage 84: Undo of a delete, only for the person who deleted it (in the store).
        "POST /comments/:id/restore",
        "DELETE /lore/:id",
        // Stage 77: a reader checks a text with their own key and keeps the check for themselves;
        // changing an entry from one is a writer's (in the route, tried in loreCheck.test).
        "DELETE /lore/checks/:id",
        "PATCH /lore/checks/:id/findings/:finding",
        "POST /lore/checks",
        "POST /lore/checks/:id/run",
        // Stage 80: a reader is questioned with their own key, and the sessions, marks and
        // rulings are their own; changing an entry from one is a writer's (in the route, tried
        // in questioning.test).
        "DELETE /lore/questions/:id",
        "POST /lore/questions",
        "POST /lore/questions/:id/act",
        "POST /lore/questions/:id/added",
        "POST /lore/questions/:id/answer",
        "POST /lore/questions/:id/finish",
        "POST /lore/questions/:id/next",
        "POST /lore/questions/:id/prepare",
        "POST /lore/questions/:id/reading",
        "POST /lore/questions/:id/tap",
        "POST /lore/questions/:id/undo",
        "POST /lore/questions/:id/write",
        "DELETE /pins",
        // Stage 27 (talking with a character): a reader talks to a character with their own key,
        // and deletes their own talks. Nothing a reader says goes into an entry (`/characters/line`
        // is a writer's).
        "DELETE /characters/talks/:id",
        "POST /characters/say",
        "POST /characters/ideas",
        "PUT /characters/talks/:id",
        "POST /characters/say/stream",
        "POST /characters/runs/:run/stop",
        // Stage 69: whether they are looking at the answer being written for them.
        "POST /characters/runs/:run/seen",
        // Stage 66: talking out loud, with their own key; each exchange is saved to their own talk.
        "POST /characters/voice/end",
        "POST /characters/voice/look-up",
        "POST /characters/voice/session",
        "POST /characters/voice/turn",
        "POST /export/docx",
        "POST /export/json",
        "POST /export/markdown",
        "POST /export/pdf",
        "POST /export/preview",
        "POST /export/site",
        "POST /export/slides",
        "POST /keep-going/question",
        "POST /keep-going/spark",
        "POST /keep-going/spark/voice",
        "POST /lore",
        "POST /lore/runs/:run/stop",
        "POST /lore/stream",
        "POST /members/leave",
        // Stage 73: the address an interactive page opens at; a reader's shows the saved page.
        "POST /media/web-link",
        "POST /pins",
        // Stage 31d: a reader reads, and says which entry they have open for the writers to see.
        "POST /presence/leave",
        "PUT /pins",
        "PUT /presence",
      ].sort(),
    );
    // Only an owner changes the project itself, its members, its invitation links and its types.
    expect(
      t.routes
        .filter((r) => r.role === "owner")
        .map((r) => `${r.method} ${r.pattern}`)
        .sort(),
    ).toEqual([
      "DELETE /invites/:id",
      "DELETE /members/:id",
      "DELETE /project",
      "GET /invites",
      "POST /invites",
      "POST /invites/:id/resend",
      // Stage 35: types and dates belong to the project.
      "POST /types/rename",
      "PUT /members/:id",
      "PUT /project",
    ]);
  });
});

describe("every project route, as owner, writer and reader", () => {
  const routes = () => t.routes;
  it("lets in the roles the table names and refuses the rest with a typed error, on both addresses", async () => {
    let checked = 0;
    for (const route of routes()) {
      // Leaving takes the caller out of the project, which would end this walk; it is tried in
      // members.test.ts, as each role, instead.
      if (route.pattern === "/members/leave") continue;
      const pattern = concrete(route.pattern);
      // The old, unprefixed address of the same route works on the same rule (not the project's
      // own: the record, the members and the invitations have no alias).
      const addresses = /^\/(project|members|invites)/.test(route.pattern)
        ? [`/api/p/avalymia${pattern}`]
        : [`/api/p/avalymia${pattern}`, `/api/${pattern.slice(1)}`];
      for (const url of addresses) {
        for (const role of ["owner", "writer", "reader"] as const) {
          const answer = await probe(role, route.method, url);
          const allowed = ROLE_RANK[role] >= ROLE_RANK[route.role];
          const where = `${role} ${route.method} ${url}`;
          if (allowed) {
            expect(answer.code, where).not.toBe("role_too_low");
            expect(answer.code, where).not.toBe("no_project");
          } else {
            expect(answer.status, where).toBe(403);
            expect(answer.code, where).toBe("role_too_low");
          }
          checked++;
        }
      }
    }
    expect(checked).toBeGreaterThan(600);
  }, 120_000);

  it("refuses a route that has no entry in the table, instead of letting it through", async () => {
    const res = await t.app.inject({
      method: "GET",
      url: "/api/p/avalymia/stray",
      headers: { cookie: people.owner.cookie },
    });
    expect(res.statusCode).toBe(403);
    expect(res.json().error.code).toBe("not_allowed");
    // An address with no route at all is the ordinary not-found answer, for a member.
    const none = await t.app.inject({
      method: "GET",
      url: "/api/p/avalymia/nothing-here",
      headers: { cookie: people.reader.cookie },
    });
    expect(none.statusCode).toBe(404);
  });

  it("stops a route from being registered without an entry, so the server does not start", async () => {
    const { projectApp, RouteBook } = await import("../src/projects/facade.js");
    const fake = projectApp(t.app, new RouteBook());
    expect(() => fake.get("/api/not-in-the-table", async () => ({}))).toThrow(
      /no entry in the role table/,
    );
  });
});
