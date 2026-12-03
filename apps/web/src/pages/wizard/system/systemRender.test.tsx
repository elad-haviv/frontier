import { renderToStaticMarkup } from "react-dom/server";
import { MemoryRouter } from "react-router-dom";
import { describe, expect, it } from "vitest";
import { createEngine } from "../../../wizard/engine/index.ts";
import { defaultInputs } from "../../../wizard/index.ts";
import { addCompanion, editSystem, patchStar } from "../../../wizard/system/index.ts";
import {
  defineSystem,
  editSpace,
  makeContextOf,
  makeStage,
  neighbourhoodOf,
} from "../../../wizard/space/index.ts";
import { WizardSession, recordOf } from "../session.ts";
import { removeWords } from "./OtherBodies.tsx";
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

describe("another star's system screen", () => {
  const otherHtml = (s: WizardSession, starId: string) =>
    renderToStaticMarkup(
      <MemoryRouter>
        <SystemScreen
          session={s}
          state={s.state}
          starId={starId}
          onSurface={() => undefined}
          onSpace={() => undefined}
          onOpenCard={() => undefined}
        />
      </MemoryRouter>,
    );

  it("is titled for the star, says it is another star's, and leaves the home-only parts out", async () => {
    const s = await session();
    await s.edit("space", (d) => editSpace(d, (sp) => makeStage(sp, "stars", makeContextOf(d))));
    const star = neighbourhoodOf(s.state.inputs.space!, makeContextOf(s.state.inputs))[3]!;
    await s.edit("sys", (d) => editSpace(d, (sp) => defineSystem(sp, star, d.seed, false)));
    const out = otherHtml(s, star.id);
    expect(out).toContain(`Solar system of ${star.name}`);
    expect(out).toContain('data-testid="other-star-note"');
    expect(out).toContain("Nothing here changes Aldmere or its checks");
    expect(out).toContain("Home world only");
    expect(out).toContain("Back to the neighbourhood");
    expect(out).not.toContain("this world");
    expect(out).not.toContain("Generate system");
    expect(out).not.toContain("Myth mode");
    expect(out).not.toContain("Sky and calendar");
    expect(out).not.toContain("Surface out of date");
    s.dispose();
  });

  it("star=home is the home system, with its locks, worlds link and this-world tag", async () => {
    const s = await session();
    const out = renderToStaticMarkup(
      <MemoryRouter>
        <SystemScreen
          session={s}
          state={s.state}
          starId="home"
          onSurface={() => undefined}
          onSpace={() => undefined}
          onOpenCard={() => undefined}
        />
      </MemoryRouter>,
    );
    expect(out).toContain("Solar system of Aldmere");
    expect(out).not.toContain("no system now");
    expect(out).toContain("this world");
    s.dispose();
  });

  it("has no locks, no Worlds link, and says only what is on this screen about the sky", async () => {
    const s = await session();
    await s.edit("space", (d) => editSpace(d, (sp) => makeStage(sp, "stars", makeContextOf(d))));
    const star = neighbourhoodOf(s.state.inputs.space!, makeContextOf(s.state.inputs))[3]!;
    await s.edit("sys", (d) => editSpace(d, (sp) => defineSystem(sp, star, d.seed, false)));
    const out = otherHtml(s, star.id);
    expect(out).not.toContain('class="ww-lock"');
    expect(out).not.toContain("Worlds");
    expect(out).not.toContain("and the sky come after");
    expect(out).toContain("Moons, belts and comets come after the planets.");
    s.dispose();
  });

  it("the remove button is off for the last planet of another star's system", async () => {
    const { PlanetPanel } = await import("./PlanetPanel.tsx");
    const { deriveSources, generateSystem } = await import("../../../wizard/system/index.ts");
    const w = defaultInputs(9, "Gen");
    const sys = generateSystem(w.seed, w.system!, false);
    const render = (planets: typeof sys.planets) => {
      const one = { ...sys, planets, hostId: planets[0]!.id, moons: [], rings: [] };
      return renderToStaticMarkup(
        <PlanetPanel
          inputs={{ ...w, system: one }}
          system={one}
          sources={deriveSources(one)}
          planet={planets[0]!}
          simple={false}
          stage="planets"
          change={() => undefined}
          hostLabel="Gen"
          onRemoved={() => undefined}
          onAdd={() => undefined}
          onOpenCard={() => undefined}
          home={false}
        />,
      );
    };
    const disabled = /<button[^>]*disabled=""[^>]*>[^]*?Remove planet/;
    expect(render(sys.planets.slice(0, 1))).toMatch(disabled);
    expect(render(sys.planets.slice(0, 2))).not.toMatch(
      /<button[^>]*disabled=""[^>]*>(?:(?!<button)[^])*?Remove planet/,
    );
  });

  it("a star that is not in the neighbourhood is said so in the heading", async () => {
    const s = await session();
    const out = otherHtml(s, "s0.9.9.9.0");
    expect(out).toContain("This star is not in the neighbourhood now");
    expect(out).not.toContain("Solar system of this star");
    s.dispose();
  });

  it("the question before removing a planet reads well for one and for several", () => {
    expect(removeWords(0, 1)).toBe("A ring goes with it. You can undo this.");
    expect(removeWords(1, 0)).toBe("1 moon goes with it. You can undo this.");
    expect(removeWords(2, 1)).toBe("2 moons and a ring go with it. You can undo this.");
    expect(removeWords(0, 2)).toBe("2 rings go with it. You can undo this.");
  });

  it("a star with no system says so and offers to make one", async () => {
    const s = await session();
    await s.edit("space", (d) => editSpace(d, (sp) => makeStage(sp, "stars", makeContextOf(d))));
    const star = neighbourhoodOf(s.state.inputs.space!, makeContextOf(s.state.inputs))[3]!;
    const out = otherHtml(s, star.id);
    expect(out).toContain("This star has no system now.");
    expect(out).toContain("Make its system");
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
