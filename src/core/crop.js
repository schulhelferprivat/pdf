import { displayedSize, normalizeAngle } from "./model.js";
import { displayPoint, pagePoint } from "./geometry.js";
export const cropSides = ["top", "bottom", "left", "right"];
export const maximumMargin = 95;
const opposite = { top: "bottom", bottom: "top", left: "right", right: "left" };
export const emptyMargins = () => ({ top: 0, bottom: 0, left: 0, right: 0 });
export const hasMargins = (margins) =>
  cropSides.some((side) => margins[side] > 0);
export function withMargin(margins, side, value) {
  const limit = maximumMargin - margins[opposite[side]],
    rounded = Math.round((Number(value) || 0) * 10) / 10;
  return { ...margins, [side]: Math.min(limit, Math.max(0, rounded)) };
}
export function croppedBox(page, margins) {
  const { width, height } = displayedSize(page),
    [startX, startY] = pagePoint(
      page,
      (width * margins.left) / 100,
      (height * margins.top) / 100,
    ),
    [endX, endY] = pagePoint(
      page,
      width * (1 - margins.right / 100),
      height * (1 - margins.bottom / 100),
    );
  return {
    x: Math.min(startX, endX),
    y: Math.min(startY, endY),
    width: Math.abs(endX - startX),
    height: Math.abs(endY - startY),
  };
}
function pointsOutside(box, points) {
  if (!box) return false;
  const xs = points.map(([x]) => x),
    ys = points.map(([, y]) => y);
  return (
    Math.max(...xs) <= box.x ||
    Math.min(...xs) >= box.x + box.width ||
    Math.max(...ys) <= box.y ||
    Math.min(...ys) >= box.y + box.height
  );
}
export const rectOutside = (box, [x1, y1, x2, y2]) =>
  pointsOutside(box, [
    [x1, y1],
    [x2, y2],
  ]);
function corners(x, y, [rightX, rightY], [upX, upY]) {
  return [
    [x, y],
    [x + rightX, y + rightY],
    [x + upX, y + upY],
    [x + rightX + upX, y + rightY + upY],
  ];
}
export function elementOutside(box, element) {
  const angle = (element.angle * Math.PI) / 180,
    cos = Math.cos(angle),
    sin = Math.sin(angle);
  return pointsOutside(
    box,
    corners(
      element.x,
      element.y,
      [cos * element.width, sin * element.width],
      [sin * element.height, -cos * element.height],
    ),
  );
}
export function textOutside(box, item) {
  const [a, b, c, d, x, y] = item.transform,
    direction = Math.hypot(a, b) || 1,
    ascent = Math.hypot(c, d) || 1,
    height = item.height || ascent;
  return pointsOutside(
    box,
    corners(
      x,
      y,
      [(a / direction) * item.width, (b / direction) * item.width],
      [(c / ascent) * height, (d / ascent) * height],
    ),
  );
}
export const visibleText = (items, box) =>
  items.filter((item) => item.str === undefined || !textOutside(box, item));
export function applyCrop(page, margins) {
  page.crop = croppedBox(page, margins);
  page.elements = page.elements.filter(
    (element) => !elementOutside(page.crop, element),
  );
}
export function replaceWithImage(page, { sourceId, index, formGroup }) {
  const { width, height } = displayedSize(page),
    turn = (page.baseRotation || 0) + page.rotation,
    comments = page.elements
      .filter((element) => element.type === "comment")
      .map((element) => {
        const [x, y] = displayPoint(page, element.x, element.y);
        return {
          ...element,
          x,
          y: height - y,
          angle: normalizeAngle(element.angle - turn),
        };
      });
  Object.assign(page, {
    sourceId,
    index,
    formGroup,
    width,
    height,
    crop: { x: 0, y: 0, width, height },
    baseRotation: 0,
    rotation: 0,
    widgets: [],
    elements: comments,
  });
}
