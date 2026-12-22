import { togglePin } from "./helpers/panels.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import { browser } from "./helpers/browser.mjs";

async function move(b, x, y) {
  await b.command("Input.dispatchMouseEvent", { type: "mouseMoved", x, y });
}

async function visible(b, id, shown) {
  await b.wait(({ id, shown }) => {
    const element = document.getElementById(id);
    return getComputedStyle(element).opacity === (shown ? "1" : "0") && element.getAnimations().length === 0;
  }, 5000, { id, shown });
}

async function setup(t, reducedMotion = true) {
  const b = await browser(t, { toolbarPinned: false, reducedMotion });
  await togglePin(b, "sidebar");
  await move(b, 700, 400);
  await visible(b, "editor-topbar", false);
  await visible(b, "pages-panel", false);
  return b;
}

test("Browser: Toolbar und Sidebar erscheinen bei Randnähe aus jeder Richtung", { timeout: 60000 }, async (t) => {
  const b = await setup(t);
  for (const [from, to] of [
    [[500, 300], [500, 80]],
    [[500, -10], [500, 20]],
    [[-10, 80], [10, 80]],
    [[1450, 80], [1400, 80]],
  ]) {
    await move(b, 700, 400);
    await visible(b, "editor-topbar", false);
    await move(b, ...from);
    await move(b, ...to);
    await visible(b, "editor-topbar", true);
  }
  for (const [from, to] of [
    [[300, 250], [80, 250]],
    [[80, -10], [80, 20]],
    [[80, 970], [80, 900]],
    [[-10, 250], [20, 250]],
  ]) {
    await move(b, 700, 400);
    await visible(b, "pages-panel", false);
    await move(b, ...from);
    await move(b, ...to);
    await visible(b, "pages-panel", true);
  }
  assert.deepEqual(b.errors, []);
});

test("Browser: Dokumentelemente können die Randerkennung nicht durch gestoppte Mausereignisse blockieren", { timeout: 30000 }, async (t) => {
  const b = await setup(t);
  await b.evaluate(() => {
    for (const type of ["pointermove", "pointerover"])
      document.querySelector("#editor").addEventListener(type, (event) => event.stopPropagation());
  });
  await move(b, 500, 80);
  await visible(b, "editor-topbar", true);
  await move(b, 700, 400);
  await visible(b, "editor-topbar", false);
  await move(b, 80, 250);
  await visible(b, "pages-panel", true);
  await move(b, 700, 400);
  await visible(b, "pages-panel", false);
  assert.deepEqual(b.errors, []);
});

test("Browser: Eintritt in den Randbereich reicht ohne zusätzliches Bewegungsereignis", { timeout: 30000 }, async (t) => {
  const b = await setup(t);
  for (const [id, x, y] of [["editor-topbar", 500, 80], ["pages-panel", 80, 250]]) {
    await b.evaluate(({ x, y }) => document.querySelector("#editor").dispatchEvent(new PointerEvent("pointerover", {
      bubbles: true, pointerType: "mouse", clientX: x, clientY: y,
    })), { x, y });
    await visible(b, id, true);
    await move(b, 701, 400);
    await move(b, 700, 400);
    await visible(b, id, false);
  }
  assert.deepEqual(b.errors, []);
});

test("Browser: Schneller Wechsel vom Rand auf die einfahrende Sidebar hält sie sichtbar", { timeout: 30000 }, async (t) => {
  const b = await setup(t, false);
  await move(b, 80, 250);
  await move(b, 140, 250);
  await visible(b, "pages-panel", true);
  assert.equal(await b.evaluate(() => document.querySelector("#pages-panel").dataset.pinned), "false");
  await move(b, 700, 400);
  await visible(b, "pages-panel", false);
  assert.deepEqual(b.errors, []);
});

test("Browser: Die Sidebar fährt bei frühem Verlassen der Randzone vollständig aus", { timeout: 30000 }, async (t) => {
  const b = await setup(t, false);
  for (const returnsToSidebar of [false, true]) {
    const opening = await b.evaluate(async (returnsToSidebar) => {
      const editor = document.querySelector("#editor");
      const panel = document.querySelector("#pages-panel");
      const workspace = document.querySelector("#workspace");
      const movePointer = (x) => editor.dispatchEvent(new PointerEvent("pointermove", {
        bubbles: true, pointerType: "mouse", clientX: x, clientY: 250,
      }));
      movePointer(80);
      const transition = panel.getAnimations().find((animation) => animation.transitionProperty === "transform");
      movePointer(700);
      const continuesOpening = workspace.classList.contains("sidebar-visible") && panel.getAnimations().includes(transition);
      await transition.finished.catch(() => {});
      const fullyOpen = getComputedStyle(panel).opacity === "1" && workspace.classList.contains("sidebar-visible");
      if (returnsToSidebar) {
        movePointer(140);
        await new Promise((resolve) => setTimeout(resolve, 150));
      }
      return {
        continuesOpening,
        fullyOpen,
        openingDuration: transition.effect.getTiming().duration,
        visible: workspace.classList.contains("sidebar-visible"),
      };
    }, returnsToSidebar);
    assert.deepEqual(opening, { continuesOpening: true, fullyOpen: true, openingDuration: 450, visible: true });
    if (returnsToSidebar) {
      await move(b, 701, 250);
    }
    await visible(b, "pages-panel", false);
    assert.equal(await b.evaluate(() => getComputedStyle(document.querySelector("#pages-panel")).transitionDuration), "0.5s, 0s");
  }
  assert.deepEqual(b.errors, []);
});

test("Browser: Die Sidebar bleibt neben ihrer Kante offen und schließt erst nach deutlicher Entfernung verzögert", { timeout: 30000 }, async (t) => {
  const b = await setup(t);
  await move(b, 80, 250);
  await visible(b, "pages-panel", true);
  const result = await b.evaluate(async () => {
    const editor = document.querySelector("#editor");
    const workspace = document.querySelector("#workspace");
    const edge = document.querySelector("#pages-panel").offsetWidth;
    const movePointer = (x) => editor.dispatchEvent(new PointerEvent("pointermove", {
      bubbles: true, pointerType: "mouse", clientX: x, clientY: 250,
    }));
    const pause = (duration) => new Promise((resolve) => setTimeout(resolve, duration));
    const isOpen = () => workspace.classList.contains("sidebar-visible");
    movePointer(edge + 100);
    await pause(700);
    const nearby = isOpen();
    movePointer(700);
    await pause(200);
    const brieflyAway = isOpen();
    movePointer(edge + 50);
    await pause(700);
    const returned = isOpen();
    const leftAt = performance.now();
    while (isOpen() && performance.now() - leftAt < 3000) {
      movePointer(700);
      await pause(20);
    }
    const delay = performance.now() - leftAt;
    return { nearby, brieflyAway, returned, closed: !isOpen(), delayed: delay >= 480 };
  });
  assert.deepEqual(result, { nearby: true, brieflyAway: true, returned: true, closed: true, delayed: true });
  assert.deepEqual(b.errors, []);
});
