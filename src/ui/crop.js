import { displayedSize } from "../core/model.js";
import {
  cropSides,
  croppedBox,
  elementOutside,
  emptyMargins,
  hasMargins,
  withMargin,
} from "../core/crop.js";
import { icon } from "./icons.js";
const sideNames = {
  top: "Oben",
  bottom: "Unten",
  left: "Links",
  right: "Rechts",
};
const number = new Intl.NumberFormat("de-DE", { maximumFractionDigits: 1 });
const thumbnailBox = { width: 72, height: 96 };
const pageCount = (count) => `${count} ${count === 1 ? "Seite" : "Seiten"}`;
export function setupCropDialog({ renderer, onApply }) {
  const $ = (id) => document.getElementById(id),
    dialog = $("crop-dialog"),
    view = $("crop-view"),
    paper = $("crop-paper"),
    list = $("crop-pages"),
    fields = Object.fromEntries(
      cropSides.map((side) => [
        side,
        {
          input: $(`crop-${side}`),
          length: dialog.querySelector(`[data-crop-length="${side}"]`),
        },
      ]),
    ),
    presets = [...dialog.querySelectorAll("[data-crop-preset]")];
  let doc = null,
    pages = [],
    excluded = new Set(),
    margins = emptyMargins(),
    side = "bottom",
    index = 0,
    session = null,
    previewJob = null,
    observer = null,
    thumbnailQueue = [],
    drawingThumbnail = false,
    drag = null;
  const page = () => pages[index];
  const includedPages = () => pages.filter(({ id }) => !excluded.has(id));

  function fittedSize(target, box) {
    const size = displayedSize(target),
      factor = Math.min(box.width / size.width, box.height / size.height);
    return {
      width: size.width * factor,
      height: size.height * factor,
      factor,
    };
  }
  function droppedElements() {
    if (!hasMargins(margins)) return 0;
    return includedPages().reduce((count, target) => {
      if (!target.elements.length) return count;
      const box = croppedBox(target, margins);
      return (
        count +
        target.elements.filter((element) => elementOutside(box, element)).length
      );
    }, 0);
  }
  function syncMargins({ keep = null } = {}) {
    const size = displayedSize(page());
    for (const name of cropSides) {
      const { input, length } = fields[name],
        extent = name === "top" || name === "bottom" ? size.height : size.width;
      if (input !== keep) input.value = String(margins[name]);
      length.textContent = `${number.format((extent * margins[name] * 25.4) / 7200)} mm`;
      dialog.style.setProperty(`--crop-${name}`, `${margins[name]}%`);
    }
    $("crop-presets-label").textContent = `Schnellwerte: ${sideNames[side]}`;
    for (const button of presets)
      button.setAttribute(
        "aria-pressed",
        String(Number(button.dataset.cropPreset) === margins[side]),
      );
    syncSummary();
  }
  function syncSummary() {
    const count = includedPages().length,
      dropped = droppedElements(),
      ready = hasMargins(margins) && count > 0;
    $("crop-submit").disabled = !ready;
    $("crop-reset").disabled = !hasMargins(margins);
    $("crop-summary").textContent = !count
      ? "Keine Seite ausgewählt."
      : !hasMargins(margins)
        ? "Ziehe am Rahmen oder gib einen Rand ein."
        : `${count} von ${pageCount(pages.length)} ${count === 1 ? "wird" : "werden"} zugeschnitten.`;
    $("crop-dropped").hidden = !dropped;
    $("crop-dropped").textContent =
      dropped === 1
        ? "Eine Anmerkung liegt im abgeschnittenen Bereich und wird entfernt."
        : `${dropped} Anmerkungen liegen im abgeschnittenen Bereich und werden entfernt.`;
  }
  function syncPages() {
    for (const item of list.children) {
      const included = !excluded.has(item.dataset.page),
        shown = item.dataset.page === page().id;
      item.classList.toggle("excluded", !included);
      item.classList.toggle("current", shown);
      item.querySelector("input").checked = included;
      item
        .querySelector("button")
        .setAttribute("aria-current", shown ? "page" : "false");
    }
    const included = !excluded.has(page().id);
    paper.classList.toggle("excluded", !included);
    $("crop-include").checked = included;
    $("crop-page-label").textContent = `${index + 1} / ${pages.length}`;
    $("crop-previous").disabled = index === 0;
    $("crop-next").disabled = index === pages.length - 1;
    $("crop-all").disabled = !excluded.size;
    $("crop-none").disabled = excluded.size === pages.length;
    syncSummary();
  }
  function setIncluded(id, included) {
    if (included) excluded.delete(id);
    else excluded.add(id);
    syncPages();
  }
  function setMargin(name, value, options) {
    side = name;
    margins = withMargin(margins, name, value);
    syncMargins(options);
  }
  function fitPaper() {
    if (!page()) return null;
    const style = getComputedStyle(view),
      size = fittedSize(page(), {
        width:
          view.clientWidth -
          parseFloat(style.paddingLeft) -
          parseFloat(style.paddingRight),
        height:
          view.clientHeight -
          parseFloat(style.paddingTop) -
          parseFloat(style.paddingBottom),
      });
    if (!(size.factor > 0)) return null;
    paper.style.width = `${size.width}px`;
    paper.style.height = `${size.height}px`;
    return size;
  }
  async function drawPreview() {
    previewJob?.abort();
    const controller = new AbortController(),
      canvas = document.createElement("canvas"),
      size = fitPaper();
    previewJob = controller;
    if (!size) return;
    try {
      await renderer.render(
        page(),
        canvas,
        size.factor * Math.min(devicePixelRatio || 1, 2),
        { preview: true, document: doc, signal: controller.signal },
      );
      if (controller.signal.aborted) return;
      $("crop-error").textContent = "";
      const previous = paper.querySelector("canvas");
      if (previous) previous.width = previous.height = 0;
      previous?.remove();
      paper.prepend(canvas);
    } catch {
      if (!controller.signal.aborted)
        $("crop-error").textContent =
          "Die Vorschau dieser Seite konnte nicht geladen werden.";
    }
  }
  function showPage(next, { focus = false } = {}) {
    index = Math.max(0, Math.min(pages.length - 1, next));
    const old = paper.querySelector("canvas");
    if (old) old.width = old.height = 0;
    old?.remove();
    syncPages();
    syncMargins();
    const item = list.children[index];
    item.scrollIntoView({ block: "nearest", inline: "nearest" });
    if (focus) item.querySelector("button").focus();
    void drawPreview();
  }
  async function drawThumbnails(current) {
    if (drawingThumbnail) return;
    drawingThumbnail = true;
    try {
      while (thumbnailQueue.length) {
        const { target, button, signal } = thumbnailQueue.shift();
        if (signal.aborted) continue;
        const canvas = document.createElement("canvas");
        try {
          await renderer.render(
            target,
            canvas,
            fittedSize(target, thumbnailBox).factor *
              Math.min(devicePixelRatio || 1, 2),
            { document: current, signal },
          );
          if (!signal.aborted) {
            button.querySelector(".icon")?.remove();
            button.prepend(canvas);
          }
        } catch {
          canvas.width = canvas.height = 0;
        }
      }
    } finally {
      drawingThumbnail = false;
    }
  }
  function pageItem(target, position) {
    const item = document.createElement("li"),
      button = document.createElement("button"),
      shade = document.createElement("span"),
      label = document.createElement("label"),
      check = document.createElement("input"),
      size = fittedSize(target, thumbnailBox);
    item.className = "crop-page";
    item.dataset.page = target.id;
    button.type = "button";
    button.className = "crop-thumbnail";
    button.style.width = `${size.width}px`;
    button.style.height = `${size.height}px`;
    button.setAttribute("aria-label", `Seite ${position + 1} anzeigen`);
    button.innerHTML = icon("file");
    shade.className = "crop-shade";
    button.append(shade);
    button.addEventListener("click", () => showPage(position));
    label.className = "crop-page-check";
    check.type = "checkbox";
    check.setAttribute("aria-label", `Seite ${position + 1} zuschneiden`);
    check.addEventListener("change", () =>
      setIncluded(target.id, check.checked),
    );
    label.append(check, String(position + 1));
    item.append(button, label);
    return item;
  }
  function buildPages() {
    const current = doc,
      { signal } = session;
    list.replaceChildren(...pages.map(pageItem));
    observer = new IntersectionObserver(
      (entries) => {
        for (const { isIntersecting, target } of entries) {
          if (!isIntersecting) continue;
          observer.unobserve(target);
          thumbnailQueue.push({
            target: pages.find(({ id }) => id === target.dataset.page),
            button: target.querySelector("button"),
            signal,
          });
        }
        void drawThumbnails(current);
      },
      { root: list, rootMargin: "200px" },
    );
    for (const item of list.children) observer.observe(item);
  }
  function open(nextDocument) {
    release();
    doc = nextDocument;
    pages = doc.pages;
    excluded = new Set();
    margins = emptyMargins();
    side = "bottom";
    session = new AbortController();
    $("crop-permanent").checked = true;
    $("crop-permanent-note").hidden = false;
    $("crop-new-file").checked = true;
    $("crop-error").textContent = "";
    dialog.returnValue = "cancel";
    dialog.showModal();
    buildPages();
    showPage(
      Math.max(
        0,
        pages.findIndex(({ id }) => id === doc.current),
      ),
    );
    fields.bottom.input.focus({ preventScroll: true });
    fields.bottom.input.select();
  }
  function release() {
    session?.abort();
    previewJob?.abort();
    observer?.disconnect();
    thumbnailQueue = [];
    drag = null;
    for (const canvas of dialog.querySelectorAll("canvas")) {
      canvas.width = canvas.height = 0;
      canvas.remove();
    }
    list.replaceChildren();
    doc = null;
    pages = [];
  }
  dialog.addEventListener("close", () => {
    if (!dialog.open) release();
  });
  $("crop-form").addEventListener("submit", (event) => {
    event.preventDefault();
    if ($("crop-submit").disabled) return;
    const request = {
      document: doc,
      ids: includedPages().map(({ id }) => id),
      margins,
      permanent: $("crop-permanent").checked,
      newFile: $("crop-new-file").checked,
    };
    dialog.close("crop");
    release();
    onApply(request);
  });
  for (const name of cropSides) {
    const { input } = fields[name];
    input.addEventListener("focus", () => {
      side = name;
      syncMargins({ keep: input });
    });
    input.addEventListener("input", () =>
      setMargin(name, input.value, { keep: input }),
    );
    input.addEventListener("change", () => syncMargins());
  }
  for (const button of presets)
    button.addEventListener("click", () =>
      setMargin(side, button.dataset.cropPreset),
    );
  $("crop-reset").addEventListener("click", () => {
    margins = emptyMargins();
    syncMargins();
    fields[side].input.focus();
  });
  $("crop-all").addEventListener("click", () => {
    excluded.clear();
    syncPages();
  });
  $("crop-none").addEventListener("click", () => {
    excluded = new Set(pages.map(({ id }) => id));
    syncPages();
  });
  $("crop-include").addEventListener("change", (event) =>
    setIncluded(page().id, event.target.checked),
  );
  $("crop-permanent").addEventListener("change", (event) => {
    $("crop-permanent-note").hidden = !event.target.checked;
  });
  $("crop-previous").addEventListener("click", () => showPage(index - 1));
  $("crop-next").addEventListener("click", () => showPage(index + 1));
  list.addEventListener("keydown", (event) => {
    const step = { ArrowUp: -1, ArrowLeft: -1, ArrowDown: 1, ArrowRight: 1 }[
      event.key
    ];
    if (!step || !event.target.closest(".crop-thumbnail")) return;
    event.preventDefault();
    showPage(index + step, { focus: true });
  });
  paper.addEventListener("pointerdown", (event) => {
    const handle = event.target.closest("[data-crop-edges]");
    if (!handle || event.button !== 0) return;
    event.preventDefault();
    handle.setPointerCapture(event.pointerId);
    drag = {
      pointerId: event.pointerId,
      edges: handle.dataset.cropEdges.split(" "),
      x: event.clientX,
      y: event.clientY,
      margins,
    };
  });
  paper.addEventListener("pointermove", (event) => {
    if (event.pointerId !== drag?.pointerId) return;
    const bounds = paper.getBoundingClientRect(),
      horizontal = ((event.clientX - drag.x) / bounds.width) * 100,
      vertical = ((event.clientY - drag.y) / bounds.height) * 100,
      change = {
        top: vertical,
        bottom: -vertical,
        left: horizontal,
        right: -horizontal,
      };
    for (const name of drag.edges)
      setMargin(name, drag.margins[name] + change[name]);
  });
  for (const type of ["pointerup", "pointercancel", "lostpointercapture"])
    paper.addEventListener(type, (event) => {
      if (event.pointerId === drag?.pointerId) drag = null;
    });
  let resizeTimer = 0;
  new ResizeObserver(() => {
    if (!dialog.open || !page()) return;
    fitPaper();
    clearTimeout(resizeTimer);
    resizeTimer = setTimeout(() => {
      if (dialog.open && page()) void drawPreview();
    }, 150);
  }).observe(view);
  return { open };
}
