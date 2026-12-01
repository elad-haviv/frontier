import { renderToStaticMarkup } from "react-dom/server";
import { MemoryRouter } from "react-router-dom";
import { describe, expect, it } from "vitest";
import { createEngine } from "../../../wizard/engine/index.ts";
import { defaultInputs } from "../../../wizard/index.ts";
import { addCompanion, editSystem, patchStar } from "../../../wizard/system/index.ts";
import { WizardSession, recordOf } from "../session.ts";
import { SystemScreen } from "./SystemScreen.tsx";

async function session(): Promise<WizardSession> {
  const world = {
    id: "w1",
    name: "Aldmere",
    createdAt: "",
    updatedAt: "",
    revision: 1,
    inputs: recordOf(defaultInputs(3, "Aldmere"), false),
  };
  const s = new WizardSession({
    worldId: "w1",
    api: { world: async () => ({ world }), saveWorld: async () => ({ world }) },
    engine: createEngine({ mode: "inline" }),
    refine: false,
  });
  await s.load();
  return s;
}

const html = (s: WizardSession) =>
  renderToStaticMarkup(
    <MemoryRouter>
      <SystemScreen
        session={s}
        state={s.state}
        onSurface={() => undefined}
        onSpace={() => undefined}
        onOpenCard={() => undefined}
      />
    </MemoryRouter>,
  );

describe("the system screen renders", () => {
  it("a default world: stages, orbit view, star controls, bodies", async () => {
    const s = await session();
    const out = html(s);
    expect(out).toContain("Solar system of Aldmere");
    expect(out).toContain("Coming later");
    expect(out).toContain('data-testid="orbit-view"');
    expect(out).toContain("Named stars");
    expect(out).toContain("Add a second star");
    expect(out).toContain("Advanced");
    expect(out).toContain("this world");
    s.dispose();
  });

  it("two stars and several planets", async () => {
    const s = await session();
    await s.edit("x", (d) =>
      editSystem(d, (sys) => {
        patchStar(sys, { massSolar: 0.5 });
        addCompanion(sys, { separationAU: 0.2 });
      }),
    );
    const out = html(s);
    expect(out).toContain("Second star");
    expect(out).toContain('data-body="companion"');
    s.dispose();
  });
});

describe("the planet panel", () => {
  it("shows orbit controls and the planet card for any planet of a generated system", async () => {
    const { PlanetPanel } = await import("./PlanetPanel.tsx");
    const { deriveSources, generateSystem } = await import("../../../wizard/system/index.ts");
    const w = defaultInputs(9, "Gen");
    const sys = generateSystem(w.seed, w.system!, false);
    const sources = deriveSources(sys);
    for (const p of sys.planets) {
      for (const stage of ["planets", "card"] as const) {
        for (const simple of [false, true]) {
          const out = renderToStaticMarkup(
            <PlanetPanel
              inputs={{ ...w, system: sys }}
              system={sys}
              sources={sources}
              planet={p}
              simple={simple}
              stage={stage}
              change={() => undefined}
              hostLabel="Gen"
              onRemoved={() => undefined}
              onAdd={() => undefined}
              onOpenCard={() => undefined}
            />,
          );
          expect(out).toContain("light");
          expect(out.includes("Advanced")).toBe(!simple);
        }
      }
    }
  });
});
