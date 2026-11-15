import test from "node:test";
import assert from "node:assert/strict";
import { browser } from "./helpers/browser.mjs";

const fixedTime = 1700000000000;

async function pdfBytes(b, pages) {
  return b.evaluate(async (pages) => {
    const { pdfLib } = await import("./src/pdf/vendors.js");
    const lib = await pdfLib(), pdf = await lib.PDFDocument.create();
    for (let i = 0; i < pages; i++) pdf.addPage([595.3, 841.9]);
    return [...await pdf.save()];
  }, pages);
}

async function openFile(b, bytes, name, type) {
  await b.evaluate(({ bytes, name, type, fixedTime }) => {
    const transfer = new DataTransfer();
    transfer.items.add(new File([new Uint8Array(bytes)], name, { type, lastModified: fixedTime }));
    const input = document.querySelector("#file-input");
    input.files = transfer.files;
    input.dispatchEvent(new Event("change"));
  }, { bytes, name, type, fixedTime });
}

async function openPdf(b, bytes) {
  await openFile(b, bytes, "Lesen.pdf", "application/pdf");
  await b.wait(() =>
    document.querySelector("#file-list [aria-current=true]")?.textContent === "Lesen" &&
    !document.querySelector("#busy-dialog").open &&
    document.querySelector("#page-canvas").width > 0 &&
    document.querySelector("#page-loading").hidden,
  );
}

async function scrollIntoPage(b, number, ratio) {
  await b.evaluate(({ number, ratio }) => {
    const slot = document.querySelectorAll("#page-flow .page-slot")[number - 1];
    document.querySelector("#page-scroll").scrollTop = slot.offsetTop + ratio * slot.offsetHeight;
  }, { number, ratio });
  await b.wait((number) => document.querySelector("#current-page").value === String(number), 10000, number);
}

const pagePosition = (b) => b.evaluate(() => {
  const slot = document.querySelector("#page-stage").parentElement;
  return {
    page: document.querySelector("#current-page").value,
    ratio: (document.querySelector("#page-scroll").scrollTop - slot.offsetTop) / slot.offsetHeight,
  };
});

const savedPage = (b, page) => b.wait((page) => {
  const entries = JSON.parse(localStorage.getItem("pdfhelper:reading-positions") ?? "{}");
  return Object.values(entries).some((entry) => entry.page === page);
}, 10000, page);

const closeActive = (b) => b.evaluate(() =>
  document.querySelector('#file-list li.active [data-action="close-document"]').click(),
);

const waitWelcome = (b) => b.wait(() => !document.querySelector("#welcome").hidden && !document.querySelectorAll("#file-list li").length);

test("Browser: PDF öffnet sich wieder an der zuletzt gelesenen Stelle", { timeout: 90000 }, async (t) => {
  const b = await browser(t, { prefix: "/PDFHelper/" });
  const bytes = await pdfBytes(b, 5);
  await openPdf(b, bytes);
  assert.equal((await pagePosition(b)).page, "1");
  await scrollIntoPage(b, 3, 0.4);
  await savedPage(b, 2);
  await closeActive(b);
  await waitWelcome(b);
  await openPdf(b, bytes);
  await b.wait(() => document.querySelector("#current-page").value === "3");
  const reopened = await pagePosition(b);
  assert.equal(reopened.page, "3");
  assert.ok(Math.abs(reopened.ratio - 0.4) < 0.05, `Position auf der Seite: ${reopened.ratio}`);

  await scrollIntoPage(b, 4, 0.2);
  await b.navigate();
  await b.wait(() => document.readyState === "complete" && document.querySelector("#welcome .icon"));
  await openPdf(b, bytes);
  await b.wait(() => document.querySelector("#current-page").value === "4");
  assert.ok(Math.abs((await pagePosition(b)).ratio - 0.2) < 0.05);
  assert.deepEqual(b.errors, []);
});

test("Browser: ungültige gespeicherte Positionen werden abgefangen", { timeout: 90000 }, async (t) => {
  const b = await browser(t, { prefix: "/PDFHelper/" });
  const bytes = await pdfBytes(b, 3);
  const epub = await b.evaluate(async () => {
    const { epubFixture } = await import("./tests/helpers/formats.mjs");
    return [...await epubFixture()];
  });
  await b.evaluate((entries) => {
    localStorage.setItem("pdfhelper:reading-positions", JSON.stringify(entries));
  }, {
    [`Lesen.pdf:${bytes.length}:${fixedTime}`]: { page: 99, top: "kaputt", savedAt: 1 },
    [`Testbuch.epub:${epub.length}:${fixedTime}`]: { cfi: "epubcfi(/99!/4/2)", savedAt: 2 },
  });
  await openPdf(b, bytes);
  await b.wait(() => document.querySelector("#current-page").value === "3");
  await openFile(b, epub, "Testbuch.epub", "application/epub+zip");
  await b.wait(() => document.querySelector(".epub-book iframe")?.contentDocument?.querySelector("h1")?.textContent === "Erstes Kapitel");
  assert.deepEqual(b.errors, []);
});

test("Browser: EPUB öffnet sich wieder im zuletzt gelesenen Kapitel", { timeout: 90000 }, async (t) => {
  const b = await browser(t, { prefix: "/PDFHelper/" });
  const bytes = await b.evaluate(async () => {
    const { epubFixture } = await import("./tests/helpers/formats.mjs");
    return [...await epubFixture()];
  });
  await openFile(b, bytes, "Testbuch.epub", "application/epub+zip");
  await b.wait(() => document.querySelector(".epub-book iframe")?.contentDocument?.querySelector("h1")?.textContent === "Erstes Kapitel");
  await b.evaluate(() => document.querySelector("#epub-next").click());
  await b.wait(() => document.querySelector(".epub-book iframe")?.contentDocument?.querySelector("h1")?.textContent === "Zweites Kapitel");
  await b.wait(() => Object.values(JSON.parse(localStorage.getItem("pdfhelper:reading-positions") ?? "{}")).some((entry) => entry.cfi));
  await closeActive(b);
  await waitWelcome(b);
  await openFile(b, bytes, "Testbuch.epub", "application/epub+zip");
  await b.wait(() => document.querySelector(".epub-book iframe")?.contentDocument?.querySelector("h1")?.textContent === "Zweites Kapitel");
  assert.deepEqual(b.errors, []);
});
