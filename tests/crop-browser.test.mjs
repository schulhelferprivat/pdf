import test from "node:test";
import assert from "node:assert/strict";
import { browser } from "./helpers/browser.mjs";

async function openSample(b, { pages = 3 } = {}) {
  const opened = (await documentNames(b)).length;
  await b.evaluate(async (pages) => {
    const { pdfLib } = await import("./src/pdf/vendors.js");
    const lib = await pdfLib(),
      pdf = await lib.PDFDocument.create(),
      canvas = document.createElement("canvas");
    canvas.width = canvas.height = 20;
    const context = canvas.getContext("2d");
    context.fillStyle = "#ffffff";
    context.fillRect(0, 0, 20, 20);
    const image = await pdf.embedPng(canvas.toDataURL());
    for (let i = 0; i < pages; i++) {
      const page = pdf.addPage(i === 1 ? [400, 300] : [300, 400]),
        { height } = page.getSize();
      page.drawText("Kopfbereich", { x: 40, y: height - 60, size: 18 });
      page.drawText("Fussbereich", { x: 40, y: 20, size: 18 });
      page.drawImage(image, { x: 150, y: 150, width: 60, height: 60 });
      if (i) continue;
      const field = pdf.getForm().createTextField("Pflicht");
      field.enableRequired();
      field.addToPage(page, { x: 160, y: 10, width: 100, height: 20 });
      page.node.addAnnot(
        pdf.context.register(
          pdf.context.obj({
            Type: "Annot",
            Subtype: "Link",
            Rect: [40, 15, 120, 35],
            A: { S: "URI", URI: lib.PDFString.of("https://example.test/") },
          }),
        ),
      );
    }
    const transfer = new DataTransfer();
    transfer.items.add(
      new File([await pdf.save()], "beispiel.pdf", { type: "application/pdf" }),
    );
    const input = document.querySelector("#file-input");
    input.files = transfer.files;
    input.dispatchEvent(new Event("change"));
  }, pages);
  await b.wait(
    (opened) => document.querySelectorAll("#file-list .file-open").length > opened,
    30000,
    opened,
  );
  await settled(b);
  await b.wait(
    (pages) => document.querySelectorAll("#page-list .page-item").length === pages,
    30000,
    pages,
  );
}
const settled = (b) =>
  b.wait(
    () =>
      document.querySelector("#page-loading").hidden &&
      document.querySelector("#page-canvas").width > 0 &&
      !document.querySelector("dialog[open]") &&
      !!document.querySelector("#text-layer").dataset.page,
  );
const click = (b, selector) =>
  b.evaluate((selector) => document.querySelector(selector).click(), selector);
const enter = (b, side, value) =>
  b.evaluate(
    ({ side, value }) => {
      const input = document.querySelector(`#crop-${side}`);
      input.focus();
      input.value = value;
      input.dispatchEvent(new Event("input", { bubbles: true }));
      input.dispatchEvent(new Event("change", { bubbles: true }));
    },
    { side, value },
  );
async function openDialog(b) {
  await click(b, '[data-action="open-crop"]');
  await b.wait(
    () =>
      document.querySelector("#crop-dialog").open &&
      document.querySelector("#crop-paper canvas"),
  );
}
const choose = (b, permanent, newFile) =>
  b.evaluate(
    (choices) => {
      for (const [id, checked] of Object.entries(choices)) {
        const input = document.querySelector(`#${id}`);
        if (input.checked !== checked) input.click();
      }
    },
    { "crop-permanent": permanent, "crop-new-file": newFile },
  );
const documentNames = (b) =>
  b.evaluate(() =>
    [...document.querySelectorAll("#file-list .file-open")].map((item) => item.textContent),
  );
const ratios = (b) =>
  b.evaluate(() =>
    [...document.querySelectorAll("#page-flow > *")].map((slot) =>
      Number((parseFloat(slot.style.width) / parseFloat(slot.style.height)).toFixed(3)),
    ),
  );
const pageText = (b) =>
  b.evaluate(() => document.querySelector("#text-layer").textContent);
async function searchCount(b, query) {
  await b.evaluate((query) => {
    if (document.querySelector("#search-bar").hidden)
      document.querySelector("#search-button").click();
    const input = document.querySelector("#search-input");
    input.value = query;
    input.dispatchEvent(new Event("input", { bubbles: true }));
  }, query);
  await new Promise((resolve) => setTimeout(resolve, 700));
  const text = await b.evaluate(
    () => document.querySelector("#search-count").textContent,
  );
  await click(b, '[data-action="search-close"]');
  return text;
}

test("Browser: Zuschneiden kürzt gewählte Seiten, nimmt andere aus und lässt sich zurücknehmen", { timeout: 120000 }, async (t) => {
  const b = await browser(t);
  await openSample(b);
  assert.deepEqual(await ratios(b), [0.75, 1.333, 0.75]);
  assert.equal(await b.evaluate(() => document.querySelectorAll("#form-layer input, #link-layer a").length), 2);
  await openDialog(b);
  assert.equal(await b.evaluate(() => document.querySelector("#crop-submit").disabled), true);
  await enter(b, "bottom", "20");
  await enter(b, "left", "10");
  await choose(b, false, false);
  await b.evaluate(() => document.querySelectorAll("#crop-pages input")[2].click());
  assert.deepEqual(
    await b.evaluate(() => ({
      summary: document.querySelector("#crop-summary").textContent,
      excluded: [...document.querySelectorAll("#crop-pages li")].map((item) => item.classList.contains("excluded")),
      length: document.querySelector('[data-crop-length="bottom"]').textContent,
      disabled: document.querySelector("#crop-submit").disabled,
    })),
    {
      summary: "2 von 3 Seiten werden zugeschnitten.",
      excluded: [false, false, true],
      length: "28,2 mm",
      disabled: false,
    },
  );
  await click(b, "#crop-submit");
  await settled(b);
  assert.deepEqual(await ratios(b), [0.844, 1.5, 0.75]);
  assert.equal(await pageText(b), "Kopfbereich");
  assert.equal(await b.evaluate(() => document.querySelectorAll("#form-layer input, #link-layer a").length), 0);
  const offset = await b.evaluate(() => {
    const text = [...document.querySelectorAll("#text-layer span")].find((span) => span.textContent === "Kopfbereich").getBoundingClientRect(),
      page = document.querySelector("#page-stage").getBoundingClientRect();
    return (text.left - page.left) / page.width;
  });
  assert.ok(Math.abs(offset - 10 / 270) < 0.01, String(offset));
  await click(b, "#undo-button");
  await settled(b);
  assert.deepEqual(await ratios(b), [0.75, 1.333, 0.75]);
  assert.equal(await pageText(b), "KopfbereichFussbereich");
  await click(b, "#redo-button");
  await settled(b);
  assert.deepEqual(await ratios(b), [0.844, 1.5, 0.75]);
  assert.match(await searchCount(b, "Kopfbereich"), /3/);
  assert.match(await searchCount(b, "Fussbereich"), /1$/);
  assert.deepEqual(b.errors, []);
});

test("Browser: Rahmen ziehen, Schnellwerte und Seitenauswahl steuern den Zuschnitt", { timeout: 90000 }, async (t) => {
  const b = await browser(t);
  await openSample(b);
  await openDialog(b);
  const drag = async (edges, dx, dy) => {
    const { x, y, width, height } = await b.evaluate((edges) => {
      const handle = document.querySelector(`[data-crop-edges="${edges}"]`).getBoundingClientRect(),
        paper = document.querySelector("#crop-paper").getBoundingClientRect();
      return { x: handle.x + handle.width / 2, y: handle.y + handle.height / 2, width: paper.width, height: paper.height };
    }, edges);
    const mouse = (type, x, y) =>
      b.command("Input.dispatchMouseEvent", { type, x, y, button: "left", buttons: type === "mouseReleased" ? 0 : 1, clickCount: 1 });
    await mouse("mousePressed", x, y);
    await mouse("mouseMoved", x + (width * dx) / 2, y + (height * dy) / 2);
    await mouse("mouseMoved", x + width * dx, y + height * dy);
    await mouse("mouseReleased", x + width * dx, y + height * dy);
  };
  const values = () =>
    b.evaluate(() =>
      ["top", "bottom", "left", "right"].map((side) => Number(document.querySelector(`#crop-${side}`).value)),
    );
  await drag("top left", 0.2, 0.1);
  await drag("bottom", 0, -0.3);
  const dragged = await values();
  [10, 30, 20, 0].forEach((value, i) =>
    assert.ok(Math.abs(dragged[i] - value) <= 0.6, dragged.join()),
  );
  await b.evaluate(() => {
    document.querySelector("#crop-right").focus();
    document.querySelector('[data-crop-preset="6.2"]').click();
  });
  assert.equal((await values())[3], 6.2);
  await click(b, "#crop-none");
  assert.equal(await b.evaluate(() => document.querySelector("#crop-submit").disabled), true);
  await click(b, "#crop-next");
  await click(b, "#crop-include");
  assert.equal(await b.evaluate(() => document.querySelector("#crop-summary").textContent), "1 von 3 Seiten wird zugeschnitten.");
  await click(b, "#crop-reset");
  assert.deepEqual(await values(), [0, 0, 0, 0]);
  await click(b, "#crop-dialog [data-close]");
  await settled(b);
  assert.deepEqual(await ratios(b), [0.75, 1.333, 0.75]);
  assert.equal(await b.evaluate(() => document.querySelector("#undo-button").disabled), true);
  assert.deepEqual(b.errors, []);
});

test("Browser: Dark Mode hält Bilder nach dem Zuschneiden an der richtigen Stelle hell", { timeout: 90000 }, async (t) => {
  const b = await browser(t);
  await openSample(b);
  await click(b, "#pdf-dark-button");
  await settled(b);
  const sample = (x, y) =>
    b.evaluate(
      ({ x, y }) => {
        const canvas = document.querySelector("#page-canvas");
        return canvas.getContext("2d").getImageData(Math.floor(x * canvas.width), Math.floor(y * canvas.height), 1, 1).data[0];
      },
      { x, y },
    );
  assert.equal(await sample(180 / 300, 220 / 400), 255);
  await openDialog(b);
  await enter(b, "top", "40");
  await choose(b, false, false);
  await click(b, "#crop-submit");
  await settled(b);
  assert.equal(await sample(180 / 300, 60 / 240), 255);
  assert.equal(await sample(180 / 300, 125 / 240), 32);
  assert.deepEqual(b.errors, []);
});

test("Browser: Endgültiges Zuschneiden ersetzt nur gewählte Seiten durch Bilder und ist abbrechbar", { timeout: 120000 }, async (t) => {
  const b = await browser(t);
  await openSample(b);
  const start = async () => {
    await openDialog(b);
    await enter(b, "bottom", "20");
    await b.evaluate(() => document.querySelectorAll("#crop-pages input")[2].click());
    await choose(b, true, false);
    await click(b, "#crop-submit");
  };
  await start();
  await b.evaluate(() => document.querySelector("#cancel-job").click());
  await settled(b);
  assert.deepEqual(await ratios(b), [0.75, 1.333, 0.75]);
  assert.equal(await b.evaluate(() => document.querySelector("#undo-button").disabled), true);
  await start();
  await b.wait(() => !document.querySelector("dialog[open]") && !document.querySelector("#undo-button").disabled);
  await settled(b);
  assert.deepEqual(await ratios(b), [0.938, 1.667, 0.75]);
  assert.equal(await pageText(b), "");
  assert.match(await searchCount(b, "bereich"), /2$/);
  await b.evaluate(() => {
    window.exported = null;
    const original = URL.createObjectURL;
    URL.createObjectURL = (blob) => {
      window.exported = blob;
      return original(blob);
    };
    HTMLAnchorElement.prototype.click = () => {};
    document.querySelector('[data-action="export"]').click();
    document.querySelector("#export-form").requestSubmit();
  });
  await b.wait(() => window.exported && !document.querySelector("dialog[open]"));
  const result = await b.evaluate(async () => {
    const { pdfJs, renderOptions } = await import("./src/pdf/vendors.js");
    const lib = await pdfJs(),
      pdf = await lib.getDocument({ ...renderOptions(), data: await window.exported.arrayBuffer() }).promise,
      pages = [];
    for (let i = 1; i <= pdf.numPages; i++) {
      const page = await pdf.getPage(i),
        { width, height } = page.getViewport({ scale: 1 });
      pages.push({
        size: [Math.round(width), Math.round(height)],
        text: (await page.getTextContent()).items.map((item) => item.str).join(""),
      });
    }
    return pages;
  });
  assert.deepEqual(result, [
    { size: [300, 320], text: "" },
    { size: [400, 240], text: "" },
    { size: [300, 400], text: "KopfbereichFussbereich" },
  ]);
  await click(b, "#undo-button");
  await settled(b);
  assert.equal(await pageText(b), "KopfbereichFussbereich");
  assert.deepEqual(b.errors, []);
});

test("Browser: Standard öffnet das endgültig zugeschnittene Ergebnis als neue Datei und schließt die alte", { timeout: 90000 }, async (t) => {
  const b = await browser(t);
  await openSample(b);
  await openSample(b);
  await b.evaluate(() => document.querySelectorAll("#file-list .file-open")[0].click());
  await settled(b);
  await click(b, '[data-action="rotate-page"]');
  await settled(b);
  await openDialog(b);
  await choose(b, false, false);
  await click(b, "#crop-dialog [data-close]");
  await openDialog(b);
  assert.deepEqual(
    await b.evaluate(() => ["crop-permanent", "crop-new-file"].map((id) => document.getElementById(id).checked)),
    [true, true],
  );
  assert.equal(await b.evaluate(() => document.querySelector("#crop-permanent-note").hidden), false);
  await enter(b, "bottom", "20");
  await b.evaluate(() => document.querySelectorAll("#crop-pages input")[2].click());
  await click(b, "#crop-submit");
  await b.wait(() => document.querySelector("#document-title .document-title-name").textContent === "beispiel – zugeschnitten");
  await settled(b);
  assert.deepEqual(await documentNames(b), ["beispiel – zugeschnitten", "beispiel"]);
  assert.deepEqual(await ratios(b), [1.667, 1.667, 0.75]);
  assert.equal(await pageText(b), "");
  await click(b, "#undo-button");
  await settled(b);
  assert.deepEqual(await ratios(b), [1.333, 1.333, 0.75]);
  assert.equal(await pageText(b), "KopfbereichFussbereich");
  await click(b, "#undo-button");
  await settled(b);
  assert.deepEqual(await ratios(b), [0.75, 1.333, 0.75]);
  await click(b, '#file-list li [data-action="close-document"]');
  await b.wait(() => document.querySelector("#confirm-dialog").open);
  await click(b, '#confirm-dialog [value="cancel"]');
  assert.deepEqual(b.errors, []);
});

test("Browser: Neue Datei ohne endgültiges Entfernen behält Text, Abbruch behält die alte Datei", { timeout: 90000 }, async (t) => {
  const b = await browser(t);
  await openSample(b);
  await openDialog(b);
  await enter(b, "bottom", "20");
  await click(b, "#crop-submit");
  await click(b, "#cancel-job");
  await settled(b);
  assert.deepEqual(await documentNames(b), ["beispiel"]);
  assert.deepEqual(await ratios(b), [0.75, 1.333, 0.75]);
  for (let round = 0; round < 2; round++) {
    await openDialog(b);
    await enter(b, "bottom", "20");
    await choose(b, false, true);
    await click(b, "#crop-submit");
    await settled(b);
    assert.deepEqual(await documentNames(b), ["beispiel – zugeschnitten"]);
    assert.equal(await pageText(b), "Kopfbereich");
  }
  assert.deepEqual(await ratios(b), [1.172, 2.083, 1.172]);
  assert.deepEqual(b.errors, []);
});

test("Browser: Speichern der neuen Datei lässt das Original unberührt und behält den Passwortschutz", { timeout: 90000 }, async (t) => {
  const b = await browser(t);
  await b.evaluate(async () => {
    const { pdfLib } = await import("./src/pdf/vendors.js");
    const pdf = await (await pdfLib()).PDFDocument.create();
    pdf.addPage([300, 400]).drawText("Beispiel", { x: 40, y: 300 });
    pdf.encrypt({ userPassword: "test-secret", ownerPassword: "test-owner", algorithm: "AES-256" });
    const root = await navigator.storage.getDirectory(),
      handle = await root.getFileHandle("Original.pdf", { create: true }),
      stream = await handle.createWritable();
    window.originalBytes = String(await pdf.save());
    await stream.write(new Uint8Array(window.originalBytes.split(",")));
    await stream.close();
    window.showOpenFilePicker = async () => [handle];
    window.showSaveFilePicker = async ({ suggestedName }) => {
      window.suggestedName = suggestedName;
      return root.getFileHandle("Neu.pdf", { create: true });
    };
    document.querySelector('[data-action="open"]').click();
  });
  await b.wait(() => document.querySelector("#password-dialog").open);
  await b.evaluate(() => {
    document.querySelector("#input-password").value = "test-secret";
    document.querySelector("#password-form").requestSubmit();
  });
  await settled(b);
  await openDialog(b);
  await enter(b, "bottom", "20");
  await click(b, "#crop-submit");
  await b.wait(() => document.querySelector("#document-title .document-title-name").textContent === "Original – zugeschnitten");
  await settled(b);
  await click(b, "#save-button");
  await b.wait(() => document.querySelector("#toast").textContent.startsWith("Gespeichert"));
  const result = await b.evaluate(async () => {
    const root = await navigator.storage.getDirectory(),
      read = async (name) => new Uint8Array(await (await (await root.getFileHandle(name)).getFile()).arrayBuffer()),
      saved = await read("Neu.pdf"),
      { pdfLib } = await import("./src/pdf/vendors.js"),
      { PDFDocument } = await pdfLib();
    let locked = false;
    try {
      await PDFDocument.load(saved);
    } catch {
      locked = true;
    }
    const pdf = await PDFDocument.load(saved, { password: "test-secret" });
    return {
      name: window.suggestedName,
      untouched: String(await read("Original.pdf")) === window.originalBytes,
      locked,
      size: pdf.getPage(0).getSize(),
    };
  });
  assert.deepEqual(result, {
    name: "Original – zugeschnitten.pdf",
    untouched: true,
    locked: true,
    size: { width: 300, height: 320 },
  });
  assert.deepEqual(b.errors, []);
});
