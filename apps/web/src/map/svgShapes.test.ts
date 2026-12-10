// @vitest-environment happy-dom
import { describe, expect, it } from "vitest";
import { nameFromId, parsePathData, parseTransform, readSvgShapes, thin } from "./svgShapes.ts";

const svg = (body: string, box = 'viewBox="0 0 100 50"') =>
  `<svg xmlns="http://www.w3.org/2000/svg" xmlns:inkscape="http://www.inkscape.org/namespaces/inkscape" ${box}>${body}</svg>`;

describe("shapes from an SVG file (stage 52)", () => {
  it("reads closed shapes as rings and open lines as lines, in the file's box", () => {
    const read = readSvgShapes(
      svg(`
        <polygon id="Kingdom_of_Vey" points="0,0 50,0 50,25"/>
        <polyline id="path1234" points="0,50 100,50"/>
        <rect inkscape:label="Saltlands" x="50" y="25" width="50" height="25"/>
        <path d="M10 10 L20 10 L20 20 Z"><title>Isle</title></path>`),
    );
    expect(read.aspect).toBe(2);
    expect(read.shapes.map((s) => [s.name, s.closed])).toEqual([
      ["Kingdom of Vey", true],
      [null, false],
      ["Saltlands", true],
      ["Isle", true],
    ]);
    expect(read.shapes[0]!.points).toEqual([
      [0, 0],
      [0.5, 0],
      [0.5, 0.5],
    ]);
    expect(read.shapes[1]!.points).toEqual([
      [0, 1],
      [1, 1],
    ]);
  });

  it("applies transforms, its own and its groups'", () => {
    const read = readSvgShapes(
      svg(
        `<g transform="translate(10 5)"><line x1="0" y1="0" x2="10" y2="0" transform="scale(2)"/></g>`,
      ),
    );
    expect(read.shapes[0]!.points).toEqual([
      [0.1, 0.1],
      [0.3, 0.1],
    ]);
  });

  it("leaves out pictures, text and defs, and keeps holes in a shape (stage 55)", () => {
    const read = readSvgShapes(
      svg(`
        <defs><rect width="10" height="10"/></defs>
        <text>Sea</text><image href="x.png"/>
        <path d="M0 0 H40 V40 H0 Z M10 10 H20 V20 H10 Z"/>`),
    );
    expect(read.shapes).toHaveLength(1);
    expect(read.skipped).toBe(2);
    expect(read.holes).toBe(1);
    expect(read.shapes[0]!.holes).toHaveLength(1);
  });

  it("numbers shapes that share a name, and names them after their group", () => {
    const read = readSvgShapes(
      svg(
        `<g inkscape:label="Isles"><circle cx="5" cy="5" r="2"/><circle cx="20" cy="5" r="2"/></g>`,
      ),
    );
    expect(read.shapes.map((s) => s.name)).toEqual(["Isles", "Isles 2"]);
  });

  it("refuses a file that is not SVG", () => {
    expect(() => readSvgShapes("<html><body/></html>")).toThrow("not an SVG file");
  });
});

describe("path data", () => {
  it("follows relative moves, lines, closes and curves", () => {
    const pieces = parsePathData("m 0 0 10 0 0 10 z m 20 0 h 5 v 5");
    expect(pieces).toHaveLength(2);
    expect(pieces[0]).toEqual({
      points: [
        [0, 0],
        [10, 0],
        [10, 10],
      ],
      closed: true,
    });
    expect(pieces[1]!.points).toEqual([
      [20, 0],
      [25, 0],
      [25, 5],
    ]);
    const curve = parsePathData("M0 0 C 0 10 10 10 10 0")[0]!;
    expect(curve.points.at(-1)).toEqual([10, 0]);
    expect(Math.max(...curve.points.map((p) => p[1]))).toBeCloseTo(7.5, 1);
  });

  it("draws arcs through their ends", () => {
    const arc = parsePathData("M0 0 A 5 5 0 0 1 10 0")[0]!;
    expect(arc.points.at(-1)).toEqual([10, 0]);
    expect(Math.min(...arc.points.map((p) => p[1]))).toBeCloseTo(-5, 1);
  });
});

describe("helpers", () => {
  it("turns ids into names only when they read as words", () => {
    expect(nameFromId("Grey-March")).toBe("Grey March");
    expect(nameFromId("path4532")).toBeNull();
    expect(nameFromId("g12")).toBeNull();
    expect(nameFromId("x")).toBeNull();
  });

  it("rotates about a point", () => {
    const m = parseTransform("rotate(90 10 10)");
    expect(m[4]).toBeCloseTo(20);
    expect(m[5]).toBeCloseTo(0);
  });

  it("thins a straight run to its ends", () => {
    expect(
      thin(
        [
          [0, 0],
          [1, 0.0001],
          [2, 0],
          [3, 0],
        ],
        0.01,
      ),
    ).toEqual([
      [0, 0],
      [3, 0],
    ]);
  });
});
