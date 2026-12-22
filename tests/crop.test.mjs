import test from "node:test";
import assert from "node:assert/strict";
import {
  applyCrop,
  croppedBox,
  elementOutside,
  emptyMargins,
  hasMargins,
  rectOutside,
  replaceWithImage,
  visibleText,
  withMargin,
} from "../src/core/crop.js";
import { displayPoint } from "../src/core/geometry.js";
import { displayedSize } from "../src/core/model.js";

const page = (values = {}) => ({
  width: 200,
  height: 400,
  crop: { x: 0, y: 0, width: 200, height: 400 },
  baseRotation: 0,
  rotation: 0,
  widgets: [],
  elements: [],
  ...values,
});
const near = (actual, expected) => {
  for (const key of ["x", "y", "width", "height"])
    assert.ok(
      Math.abs(actual[key] - expected[key]) < 1e-9,
      `${key}: ${actual[key]} statt ${expected[key]}`,
    );
};
const margins = { top: 10, bottom: 20, left: 5, right: 15 };

test("Zuschnitt folgt der angezeigten Ausrichtung", () => {
  const expected = {
    0: { x: 10, y: 80, width: 160, height: 280 },
    90: { x: 20, y: 20, width: 140, height: 320 },
    180: { x: 30, y: 40, width: 160, height: 280 },
    270: { x: 40, y: 60, width: 140, height: 320 },
  };
  for (const rotation of [0, 90, 180, 270]) {
    near(croppedBox(page({ rotation }), margins), expected[rotation]);
    near(croppedBox(page({ baseRotation: rotation }), margins), expected[rotation]);
  }
});

test("Zuschnitt baut auf einem versetzten sichtbaren Bereich auf", () => {
  const source = page({ crop: { x: 50, y: 100, width: 100, height: 200 } });
  near(croppedBox(source, margins), { x: 55, y: 140, width: 80, height: 140 });
  applyCrop(source, { ...emptyMargins(), bottom: 50 });
  near(source.crop, { x: 50, y: 200, width: 100, height: 100 });
  applyCrop(source, { ...emptyMargins(), bottom: 50 });
  near(source.crop, { x: 50, y: 250, width: 100, height: 50 });
});

test("Seiten ohne CropBox lassen sich zuschneiden", () => {
  near(croppedBox(page({ crop: undefined }), margins), {
    x: 10,
    y: 80,
    width: 160,
    height: 280,
  });
});

test("Ränder bleiben in gültigen Grenzen", () => {
  let values = withMargin(emptyMargins(), "bottom", 60);
  values = withMargin(values, "top", 80);
  assert.equal(values.top, 35);
  assert.equal(withMargin(values, "left", 80).left, 80);
  assert.equal(withMargin(values, "top", -4).top, 0);
  assert.equal(withMargin(values, "top", "").top, 0);
  assert.equal(withMargin(values, "top", "6.24").top, 6.2);
  assert.equal(hasMargins(values), true);
  assert.equal(hasMargins(emptyMargins()), false);
});

test("Nur vollständig abgeschnittene Inhalte gelten als außerhalb", () => {
  const box = { x: 10, y: 80, width: 160, height: 280 },
    text = (x, y, turned = false) => ({
      str: "Beispiel",
      transform: turned ? [0, 12, -12, 0, x, y] : [12, 0, 0, 12, x, y],
      width: 40,
      height: 12,
    });
  assert.equal(rectOutside(box, [20, 20, 60, 80]), true);
  assert.equal(rectOutside(box, [20, 20, 60, 81]), false);
  assert.equal(rectOutside(undefined, [0, 0, 1, 1]), false);
  const marker = { type: "beginMarkedContent" };
  assert.deepEqual(
    visibleText(
      [text(20, 60), text(20, 100), marker, text(20, 50, true), text(20, 30, true)],
      box,
    ).map((item) => item.transform?.slice(4) ?? "marker"),
    [[20, 100], "marker", [20, 50]],
  );
  const element = { x: 20, y: 70, width: 30, height: 20, angle: 0 };
  assert.equal(elementOutside(box, element), true);
  assert.equal(elementOutside(box, { ...element, y: 90 }), false);
  assert.equal(elementOutside(box, { ...element, angle: 90 }), false);
});

test("Bildseiten behalten Kommentare an ihrer sichtbaren Stelle", () => {
  for (const rotation of [0, 90, 180, 270]) {
    const comment = {
        id: "kommentar",
        type: "comment",
        x: 100,
        y: 200,
        width: 20,
        height: 20,
        angle: rotation,
      },
      source = page({
        id: "seite",
        rotation,
        elements: [comment, { ...comment, id: "text", type: "text" }],
      });
    applyCrop(source, margins);
    const before = displayPoint(source, 100, 200),
      size = displayedSize(source);
    replaceWithImage(source, { sourceId: "bild", index: 3, formGroup: "neu" });
    assert.equal(source.id, "seite");
    assert.deepEqual(displayedSize(source), size);
    assert.deepEqual(source.elements.map((element) => element.id), ["kommentar"]);
    const [moved] = source.elements,
      after = displayPoint(source, moved.x, moved.y);
    after.forEach((value, i) => assert.ok(Math.abs(value - before[i]) < 1e-9));
    assert.equal(moved.angle, 0);
  }
});
