import { randomBytes } from "node:crypto";
import { describe, expect, it } from "vitest";
import {
  ImageFromUrlRequest,
  ApplyTypeResponse,
  AttentionResponse,
  AWAY_KEEP_DAYS,
  DraftCompareResponse,
  HistoryResponse,
  PresenceRequest,
  PublishConfirmResponse,
  RemoveMemberResponse,
  DeleteFolderRefusal,
  DeleteFolderRequest,
  LibraryFileResponse,
  SaveLibraryFileRequest,
  BackupState,
  DraftRecord,
  DraftVersionsResponse,
  EntryResponse,
  ERROR_STATUS,
  ErrorBody,
  GraphResponse,
  Health,
  Id,
  ImageQuery,
  KeptCopy,
  makeId,
  mergeItemLists,
  PublishConfirmRequest,
  PublishPlan,
  RenameIntent,
  SaveDraftRequest,
  Settings,
  StatusSnapshot,
  statusOf,
  TreeResponse,
  VaultPath,
  PasswordRequest,
  PeopleFile,
  Person,
  ProfileRequest,
  LoginRequest,
  emailKey,
} from "../src/index.js";

/** The worked example from the design document. */
const record = {
  id: "k3f9x2ab7qpd",
  revision: 4,
  path: "03 Gazetteer (Places & Locations)/Planes of Existence/Ezob/Ezob.md",
  kind: "edit",
  baseBlob: "9c1e0f",
  lineEnding: "lf",
  binary: false,
  updatedAt: "2026-11-20T18:04:11Z",
};

describe("stored files", () => {
  it("accepts the worked draft record and rejects one with a field missing", () => {
    // A record written before origins existed reads as a draft the author typed.
    expect(DraftRecord.parse(record)).toEqual({ ...record, origins: [] });
    const accepted = {
      ...record,
      origins: [
        { kind: "branch", ref: "proposal/architect/x", tip: "8a41" },
        { kind: "fields", ref: "p4k2m9x0aa7q", model: "some/model" },
      ],
    };
    expect(DraftRecord.parse(accepted)).toEqual(accepted);
    expect(DraftRecord.safeParse({ ...record, origins: [{ kind: "other" }] }).success).toBe(false);
    for (const key of Object.keys(record)) {
      const copy: Record<string, unknown> = { ...record };
      delete copy[key];
      expect(DraftRecord.safeParse(copy).success, key).toBe(false);
    }
  });

  it("reads a draft record with the last op, and a kept copy's record", () => {
    expect(DraftRecord.parse({ ...record, lastOp: "op0000000001" }).lastOp).toBe("op0000000001");
    expect(DraftRecord.parse(record).lastOp).toBeUndefined();
    const kept = {
      device: "dev000000001",
      deviceName: "Safari on iPhone",
      savedAt: record.updatedAt,
    };
    expect(KeptCopy.parse(kept)).toEqual(kept);
    expect(KeptCopy.safeParse({ ...kept, savedAt: "yesterday" }).success).toBe(false);
  });

  it("rejects a mixed line ending, a negative revision and an unknown kind", () => {
    expect(DraftRecord.safeParse({ ...record, lineEnding: "mixed" }).success).toBe(false);
    expect(DraftRecord.safeParse({ ...record, revision: -1 }).success).toBe(false);
    expect(DraftRecord.safeParse({ ...record, kind: "rename" }).success).toBe(false);
  });

  it("accepts a rename intent, settings and backup state", () => {
    const intent = {
      id: "abcdefgh1234",
      from: "a/Old.md",
      to: "a/New.md",
      createdAt: "2026-11-20T18:04:11Z",
    };
    expect(RenameIntent.parse(intent)).toEqual(intent);
    expect(RenameIntent.safeParse({ ...intent, to: "" }).success).toBe(false);
    expect(Settings.parse({ passwordHash: "$argon2id$..." })).toBeTruthy();
    expect(Settings.safeParse({}).success).toBe(false);
    expect(BackupState.parse({ lastSuccessAt: null, lastError: null })).toBeTruthy();
    expect(BackupState.safeParse({ lastSuccessAt: "yesterday", lastError: null }).success).toBe(
      false,
    );
  });
});

describe("paths and ids", () => {
  it("keeps paths inside the vault", () => {
    expect(VaultPath.safeParse("a/b.md").success).toBe(true);
    expect(VaultPath.safeParse("/a/b.md").success).toBe(false);
    expect(VaultPath.safeParse("a/../../b.md").success).toBe(false);
    expect(VaultPath.safeParse("").success).toBe(false);
  });

  it("makes ids of 12 lower-case letters and digits", () => {
    for (let i = 0; i < 50; i++) expect(Id.safeParse(makeId(randomBytes)).success).toBe(true);
    expect(Id.safeParse("SHORT").success).toBe(false);
  });

  it("redraws bytes that would favour some characters", () => {
    let call = 0;
    const id = makeId((n) => new Uint8Array(n).fill(call++ === 0 ? 255 : 0));
    expect(id).toBe("aaaaaaaaaaaa");
    expect(call).toBe(2);
  });
});

describe("API shapes", () => {
  it("accepts a save and rejects one without an id", () => {
    const save = { id: "k3f9x2ab7qpd", path: "a/b.md", kind: "edit", text: "x", revision: 0 };
    expect(SaveDraftRequest.parse(save)).toEqual(save);
    expect(SaveDraftRequest.safeParse({ ...save, id: undefined }).success).toBe(false);
  });

  it("accepts a save that says what it started from, and one from an older build without it", () => {
    const old = { id: "k3f9x2ab7qpd", path: "a/b.md", kind: "edit", text: "x", revision: 2 };
    const now = { ...old, baseBlob: "9c1e0f", op: "op0000000001" };
    expect(SaveDraftRequest.parse(old)).toEqual(old);
    expect(SaveDraftRequest.parse(now)).toEqual(now);
    expect(SaveDraftRequest.parse({ ...now, baseBlob: "" }).baseBlob).toBe("");
    // An op is an id made on the device, like a draft id.
    expect(SaveDraftRequest.safeParse({ ...now, op: "../../etc" }).success).toBe(false);
  });

  it("lists every kept copy beside the draft, and the drafts that have them", () => {
    const versions = {
      current: { text: "two\n", revision: 2 },
      others: [
        {
          device: "dev000000001",
          deviceName: "Safari on iPhone",
          savedAt: "2026-11-20T18:04:11Z",
          text: "from the phone\n",
        },
      ],
    };
    expect(DraftVersionsResponse.parse(versions)).toEqual(versions);
    expect(
      DraftVersionsResponse.safeParse({ current: versions.current, other: { text: "" } }).success,
    ).toBe(false);
    const attention = {
      ambiguousLinks: [],
      duplicateImages: [],
      mixedEndings: [],
      brokenAppendixLinks: [],
      nearFolderNotes: [],
      unreadableFields: [],
      duplicateIds: [],
      versions: [{ draftId: "k3f9x2ab7qpd", path: "a/b.md", count: 2 }],
    };
    expect(AttentionResponse.parse(attention)).toEqual(attention);
    expect(
      AttentionResponse.safeParse({
        ...attention,
        versions: [{ ...attention.versions[0], count: 0 }],
      }).success,
    ).toBe(false);
  });

  it("gives an entry the blob of its library file", () => {
    const entry = {
      path: "a/b.md",
      text: "x",
      lineEnding: "lf",
      readOnly: false,
      state: "published",
      links: [],
      backlinks: [],
      headings: [],
      draft: null,
      id: null,
      fields: {
        type: null,
        typeFrom: "none",
        typeKnown: true,
        time: [],
        problems: [],
        props: [],
        chattable: false,
        proposed: [],
      },
      maps: [],
      chronicles: [],
      blob: "9c1e0f",
      rename: null,
    };
    expect(EntryResponse.parse(entry).blob).toBe("9c1e0f");
    expect(EntryResponse.safeParse({ ...entry, blob: undefined }).success).toBe(false);
    // The one rename waiting for it, if any.
    const renamed = { ...entry, rename: { id: "abcdefabcdef", to: "c/d.md" } };
    expect(EntryResponse.parse(renamed).rename).toEqual({ id: "abcdefabcdef", to: "c/d.md" });
    expect(EntryResponse.safeParse({ ...entry, rename: undefined }).success).toBe(false);
  });

  it("merges lists by another key when one is given", () => {
    const base = [
      { path: "a", n: 1 },
      { path: "b", n: 1 },
    ];
    const mine = [
      { path: "a", n: 2 },
      { path: "b", n: 1 },
      { path: "c", n: 1 },
    ];
    const theirs = [
      { path: "a", n: 1 },
      { path: "b", n: 3 },
    ];
    expect(mergeItemLists(base, mine, theirs, (f) => f.path)).toEqual({
      items: [
        { path: "a", n: 2 },
        { path: "b", n: 3 },
        { path: "c", n: 1 },
      ],
      clashes: [],
    });
    const clash = mergeItemLists(base, [{ path: "a", n: 5 }], [{ path: "a", n: 6 }], (f) => f.path);
    expect(clash.clashes).toEqual(["a"]);
  });

  it("accepts the worked publish plan", () => {
    const plan = {
      planId: "p7d2k1m9x0aa",
      mainCommit: "4e1b",
      ready: ["k3f9x2ab7qpd"],
      merges: [
        {
          id: "m1",
          draftId: "k3f9x2ab7qpd",
          path: "a.md",
          mergedText: "m",
          mainText: "t",
          baseText: "b",
        },
      ],
      conflicts: [
        {
          draftId: "k3f9x2ab7qpd",
          path: "b.md",
          reason: "overlap",
          mine: "1",
          theirs: "2",
          base: "0",
        },
      ],
      renames: [{ id: "abcdefgh1234", from: "a/Old.md", to: "a/New.md", affected: ["c.md"] }],
      groups: [["k3f9x2ab7qpd", "abcdefgh1234"]],
    };
    expect(PublishPlan.parse(plan)).toEqual({ ...plan, decisions: [] });
    expect(PublishPlan.safeParse({ ...plan, mainCommit: undefined }).success).toBe(false);
  });

  it("requires a publish message", () => {
    const base = { planId: "p7d2k1m9x0aa", confirmedMergeIds: [] };
    expect(PublishConfirmRequest.safeParse({ ...base, message: "   " }).success).toBe(false);
    expect(PublishConfirmRequest.parse({ ...base, message: " Add Harbor " }).message).toBe(
      "Add Harbor",
    );
  });

  it("accepts a nested tree", () => {
    const tree = {
      folders: [
        {
          path: "01 Places",
          folders: [{ path: "01 Places/Harbor", folders: [], notes: [] }],
          notes: [{ path: "01 Places/Unwritten.md", title: "Unwritten", state: "published" }],
        },
      ],
      notes: [{ path: "README.md", title: "README", state: "unpublished" }],
    };
    expect(TreeResponse.parse(tree)).toEqual(tree);
  });

  it("accepts a graph and refuses an edge to a node it lacks", () => {
    const graph = {
      nodes: [
        { path: "01 Places/Harbor/Harbor.md", title: "Harbor", type: "place", aliases: ["Port"] },
        {
          path: "02 People/Gull.md",
          title: "Gull",
          type: null,
          unpublished: true,
          id: "gull",
          v: ".2",
        },
      ],
      edges: [[1, 0]],
      folders: [
        { path: "01 Places", color: "sea" },
        { path: "02 People", color: null },
      ],
      nested: [{ path: "01 Places/Harbor", color: "teal" }],
      files: ["99 Appendices/Images/lamp.png"],
    };
    expect(GraphResponse.parse(graph)).toEqual(graph);
    expect(GraphResponse.safeParse({ ...graph, edges: [[0, 2]] }).success).toBe(false);
    expect(GraphResponse.safeParse({ ...graph, edges: [[-1, 0]] }).success).toBe(false);
    expect(
      GraphResponse.safeParse({ ...graph, folders: [{ path: "01 Places", color: "blue" }] })
        .success,
    ).toBe(false);
  });

  it("allows only the fixed image widths", () => {
    expect(ImageQuery.parse({ path: "a.png", w: "640" }).w).toBe(640);
    expect(ImageQuery.parse({ path: "a.png" }).w).toBeUndefined();
    expect(ImageQuery.safeParse({ path: "a.png", w: "999" }).success).toBe(false);
  });

  it("accepts a status snapshot and a health reply", () => {
    const snapshot = {
      library: "own",
      backupOutside: false,
      lastFetchAt: "2026-11-20T18:04:11Z",
      lastPushAt: null,
      failedPush: null,
      unpublished: 2,
      conflicts: 0,
      indexCommit: "4e1b",
      indexStale: false,
      lastBackupAt: null,
      backupError: "bucket unreachable",
      inbox: { branches: 1, operations: 2, quarantined: 0 },
      notices: { keysRemoved: null },
      serverDraftChanges: 0,
      drafts: 7,
      problems: [],
      attention: {
        ambiguousLinks: 0,
        duplicateImages: 12,
        mixedEndings: 0,
        brokenAppendixLinks: 0,
        nearFolderNotes: 5,
        unreadableFields: 0,
        duplicateIds: 0,
        keptCopies: 1,
      },
    };
    expect(StatusSnapshot.parse(snapshot)).toEqual(snapshot);
    expect(StatusSnapshot.safeParse({ ...snapshot, attention: {} }).success).toBe(false);
    expect(
      Health.parse({ ok: true, indexCommit: null, lastFetchAt: null, lastBackupAt: null }).ok,
    ).toBe(true);
  });
});

describe("errors", () => {
  it("maps every code to a status", () => {
    expect(statusOf("main_moved")).toBe(409);
    expect(statusOf("git_busy")).toBe(503);
    expect(statusOf("proposal_moved")).toBe(409);
    expect(statusOf("not_allowed")).toBe(403);
    expect(statusOf("changed")).toBe(409);
    expect(statusOf("has_drafts")).toBe(409);
    expect(statusOf("has_images")).toBe(409);
    expect(statusOf("image_fetch_failed")).toBe(422);
    expect(statusOf("ai_stopped")).toBe(409);
    // Stage 31a added email_taken.
    expect(statusOf("email_taken")).toBe(409);
    expect(statusOf("ai_key_missing")).toBe(409);
    expect(statusOf("ai_key_rejected")).toBe(409);
    // The web app asks the person to log in again for this one.
    expect(statusOf("recent_login_needed")).toBe(403);
    // 30 before stage 31c, which added seven (below), 31d one more, stage 32 four, and stage 69
    // one (a test notification the push service did not take).
    expect(Object.keys(ERROR_STATUS)).toHaveLength(43);
    expect(statusOf("notify_failed")).toBe(502);
    // Stage 31b: a project that is not there for the person, a role too low, an address taken.
    expect(statusOf("no_project")).toBe(403);
    expect(statusOf("role_too_low")).toBe(403);
    expect(statusOf("slug_taken")).toBe(409);
    expect(statusOf("project_not_deletable")).toBe(409);
    // Stage 31c: the last owner, and the typed answers about an invitation link.
    expect(statusOf("last_owner")).toBe(409);
    expect(statusOf("invite_unknown")).toBe(404);
    for (const code of ["invite_used", "invite_cancelled", "invite_expired"] as const) {
      expect(statusOf(code)).toBe(410);
    }
    expect(statusOf("already_member")).toBe(409);
    expect(statusOf("account_exists")).toBe(409);
    // Stage 31d: an entry in a save was saved by someone else since the plan.
    expect(statusOf("saved_by_other")).toBe(409);
  });

  it("takes a web address of at most 2,048 characters for an image", () => {
    const url = `https://example.org/${"a".repeat(2028)}`;
    expect(ImageFromUrlRequest.parse({ url })).toEqual({ url });
    expect(ImageFromUrlRequest.safeParse({ url: `${url}b` }).success).toBe(false);
  });

  it("accepts an error body with a known code only", () => {
    expect(
      ErrorBody.parse({ error: { code: "stale_revision", message: "older", id: "k3f9x2ab7qpd" } }),
    ).toBeTruthy();
    expect(ErrorBody.safeParse({ error: { code: "nope", message: "x" } }).success).toBe(false);
  });
});

describe("accounts", () => {
  it("reads a person from a file that holds little, and keeps room for more", () => {
    const person = Person.parse({ id: "p1", createdAt: "2026-11-26T10:00:00Z" });
    expect(person).toEqual({
      id: "p1",
      name: "",
      email: "",
      passwordHash: "",
      passwordOff: false,
      passkeys: [],
      identities: [],
      createdAt: "2026-11-26T10:00:00Z",
      admin: false,
      sessionEpoch: 0,
      lastProject: null,
      // Stage 32: an account from before it is unconfirmed, with nothing waiting.
      emailConfirmedAt: null,
      emailConfirmedBy: null,
      emailCode: null,
      emailPending: null,
      resetCode: null,
      emailDisplaced: false,
      emailSetBySelf: false,
      emailLinkSentUntil: null,
      emailUsed: null,
    });
    expect(PeopleFile.parse({})).toEqual({ version: 1, people: [] });
  });

  it("takes the email in any case, and an empty one at login", () => {
    expect(emailKey("  Elad@Example.COM ")).toBe("elad@example.com");
    // Full-width letters and ligatures are the plain letters.
    expect(emailKey("ＥＬＡＤ＠example.com")).toBe("elad@example.com");
    expect(LoginRequest.parse({ password: "x" })).toEqual({ email: "", password: "x" });
    expect(LoginRequest.parse({ email: " a@b.co ", password: "x" }).email).toBe("a@b.co");
    expect(LoginRequest.safeParse({ email: "a@b.co", password: "" }).success).toBe(false);
  });

  it("checks a profile and a new password", () => {
    expect(ProfileRequest.parse({ name: " Elad ", email: " e@x.co " })).toEqual({
      name: "Elad",
      email: "e@x.co",
    });
    expect(ProfileRequest.safeParse({ name: "", email: "e@x.co" }).success).toBe(false);
    expect(ProfileRequest.safeParse({ name: "E", email: "nope" }).success).toBe(false);
    expect(PasswordRequest.safeParse({ password: "short" }).success).toBe(false);
    expect(PasswordRequest.parse({ password: "long enough pass" }).password).toBe(
      "long enough pass",
    );
  });
});

describe("folders and library files", () => {
  it("reads a tree with the folder file's marks, and one without them", () => {
    const tree = {
      folders: [
        {
          path: "Islands",
          folders: [],
          notes: [{ path: "Islands/A.md", title: "A", state: "published", moved: "Old/A.md" }],
          icon: "waves",
          color: "sea",
          order: "V",
          type: "place",
          moved: "Old",
          renameId: "aaaaaaaaaaaa",
        },
        { path: "Empty", folders: [], notes: [], empty: true },
      ],
      notes: [],
    };
    expect(TreeResponse.parse(tree)).toEqual(tree);
    expect(
      TreeResponse.parse({ folders: [{ path: "A", folders: [], notes: [] }], notes: [] }),
    ).toBeTruthy();
  });

  it("reads the requests and answers of the folder routes", () => {
    expect(DeleteFolderRequest.parse({ path: "A/B" })).toEqual({ path: "A/B", dryRun: false });
    expect(DeleteFolderRequest.safeParse({ path: "../A" }).success).toBe(false);
    expect(DeleteFolderRefusal.options).toEqual([
      "has_drafts",
      "has_images",
      "append_only",
      "read_only_file",
    ]);
    expect(ApplyTypeResponse.parse({ made: 3 })).toEqual({ made: 3 });
    expect(
      SaveLibraryFileRequest.parse({
        file: { version: 1, folders: [] },
        revision: 0,
        op: "aaaaaaaaaaaa",
      }),
    ).toBeTruthy();
    expect(SaveLibraryFileRequest.safeParse({ file: {}, revision: -1 }).success).toBe(false);
    expect(LibraryFileResponse.parse({ file: {}, revision: 2, blob: "" }).revision).toBe(2);
  });
});

describe("stage 31d: people's unsaved changes, authors and who is reading", () => {
  it("lets an older record (no owner) and a new one (an owner and a start) parse", () => {
    const old = {
      id: "aaaaaaaaaaaa",
      revision: 1,
      path: "A.md",
      kind: "edit",
      baseBlob: "",
      lineEnding: "lf",
      binary: false,
      updatedAt: "2026-11-01T10:00:00.000Z",
    };
    expect(DraftRecord.parse(old).person).toBeUndefined();
    const now = DraftRecord.parse({ ...old, person: "p1", startedAt: "2026-11-01T09:00:00.000Z" });
    expect(now.person).toBe("p1");
    expect(
      RenameIntent.parse({ id: "aaaaaaaaaaaa", from: "A.md", to: "B.md", createdAt: old.updatedAt })
        .person,
    ).toBeUndefined();
    expect(
      RenameIntent.parse({
        id: "aaaaaaaaaaaa",
        from: "A.md",
        to: "B.md",
        createdAt: old.updatedAt,
        person: "p1",
      }).person,
    ).toBe("p1");
  });

  it("says who saved the other version and when, in a conflict and in a merge, and reads one that does not", () => {
    const conflict = {
      draftId: "aaaaaaaaaaaa",
      path: "A.md",
      reason: "saved_by_other",
      mine: "m",
      theirs: "t",
      base: "b",
    };
    const plain = PublishPlan.parse({
      planId: "bbbbbbbbbbbb",
      mainCommit: "abc",
      ready: [],
      merges: [],
      conflicts: [conflict],
      renames: [],
      groups: [],
    });
    expect(plain.conflicts[0]!.theirsBy).toBeUndefined();
    const told = PublishPlan.parse({
      planId: "bbbbbbbbbbbb",
      mainCommit: "abc",
      ready: [],
      merges: [
        {
          id: "m-1",
          draftId: "aaaaaaaaaaaa",
          path: "A.md",
          mergedText: "x",
          mainText: "y",
          baseText: "z",
          theirsBy: { id: null, name: "Seed" },
          theirsAt: "2026-11-01T10:00:00Z",
        },
      ],
      conflicts: [
        { ...conflict, theirsBy: { id: "p1", name: "Wren" }, theirsAt: "2026-11-01T10:00:00Z" },
      ],
      renames: [],
      groups: [],
    });
    expect(told.conflicts[0]!.theirsBy).toEqual({ id: "p1", name: "Wren" });
    expect(told.merges[0]!.theirsBy).toEqual({ id: null, name: "Seed" });
    expect(PublishConfirmResponse.parse({ commit: "abc" }).conflicts).toEqual([]);
    expect(
      PublishConfirmResponse.parse({ commit: "abc", conflicts: [conflict] }).conflicts,
    ).toHaveLength(1);
    expect(
      DraftCompareResponse.safeParse({
        draftId: "aaaaaaaaaaaa",
        path: "A.md",
        outcome: "conflict",
        conflict,
      }).success,
    ).toBe(true);
    expect(
      DraftCompareResponse.safeParse({ draftId: "aaaaaaaaaaaa", path: "A.md", outcome: "maybe" })
        .success,
    ).toBe(false);
  });

  it("has the history carry an author and never an email", () => {
    const version = {
      commit: "abc",
      at: "2026-11-01T10:00:00Z",
      message: "m",
      paths: ["A.md"],
      by: { id: "p1", name: "Wren" },
    };
    expect(HistoryResponse.parse({ versions: [version] }).versions[0]!.by.name).toBe("Wren");
    expect(
      HistoryResponse.parse({ versions: [{ ...version, by: { id: null, name: "Seed" } }] })
        .versions[0]!.by.id,
    ).toBeNull();
    expect(HistoryResponse.safeParse({ versions: [{ ...version, by: undefined }] }).success).toBe(
      false,
    );
  });

  it("checks what a device says it is reading", () => {
    expect(PresenceRequest.parse({ path: "02 People/Mira.md", client: "tab-1_a" })).toEqual({
      path: "02 People/Mira.md",
      client: "tab-1_a",
    });
    expect(PresenceRequest.parse({ path: null }).path).toBeNull();
    for (const bad of [
      { path: "../x.md" },
      { path: "/x.md" },
      { path: "a".repeat(1100) },
      { path: "A.md", client: "no spaces" },
      { client: "x" },
      {},
    ]) {
      expect(PresenceRequest.safeParse(bad).success, JSON.stringify(bad)).toBe(false);
    }
  });

  it("reads a status with and without the notice and the readers", () => {
    const snapshot = {
      library: "own",
      backupOutside: false,
      lastFetchAt: null,
      lastPushAt: null,
      failedPush: null,
      unpublished: 0,
      conflicts: 0,
      indexCommit: null,
      indexStale: false,
      lastBackupAt: null,
      backupError: null,
      inbox: { branches: 0, operations: 0, quarantined: 0 },
      notices: { keysRemoved: null },
      serverDraftChanges: 0,
      drafts: 0,
      problems: [],
      attention: {
        ambiguousLinks: 0,
        duplicateImages: 0,
        mixedEndings: 0,
        brokenAppendixLinks: 0,
        nearFolderNotes: 0,
        unreadableFields: 0,
        duplicateIds: 0,
        keptCopies: 0,
      },
    };
    expect(StatusSnapshot.parse(snapshot).othersUnsaved).toBeUndefined();
    const full = StatusSnapshot.parse({
      ...snapshot,
      othersUnsaved: [
        { path: "A.md", people: [{ id: "p1", name: "Wren", since: "2026-11-01T10:00:00.000Z" }] },
      ],
      presence: [{ id: "p1", name: "Wren", path: "A.md", since: "2026-11-01T10:00:00.000Z" }],
    });
    expect(full.othersUnsaved![0]!.people[0]!.name).toBe("Wren");
    expect(full.presence![0]!.path).toBe("A.md");
  });

  it("tells how many unsaved changes stay behind when a person goes", () => {
    expect(AWAY_KEEP_DAYS).toBe(30);
    expect(RemoveMemberResponse.parse({ ok: true, unsavedKept: 2, keptDays: 30 }).unsavedKept).toBe(
      2,
    );
    expect(RemoveMemberResponse.safeParse({ ok: true }).success).toBe(false);
  });

  it("marks a tree entry and an entry with other people's unsaved changes", () => {
    const tree = TreeResponse.parse({
      folders: [],
      notes: [{ path: "A.md", title: "A", state: "published", othersUnsaved: true }],
    });
    expect(tree.notes[0]!.othersUnsaved).toBe(true);
    expect(
      TreeResponse.parse({ folders: [], notes: [{ path: "A.md", title: "A", state: "published" }] })
        .notes[0]!.othersUnsaved,
    ).toBeUndefined();
  });
});
