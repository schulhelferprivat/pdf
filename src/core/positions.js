const storageKey = "pdfhelper:reading-positions";
export const positionLimit = 100;

function readAll() {
  try {
    const parsed = JSON.parse(localStorage.getItem(storageKey) ?? "{}");
    return parsed && typeof parsed === "object" && !Array.isArray(parsed)
      ? parsed
      : {};
  } catch {
    return {};
  }
}

function writeAll(entries) {
  try {
    localStorage.setItem(storageKey, JSON.stringify(entries));
  } catch {}
}

const finite = (value) => (Number.isFinite(value) ? value : 0);

export function readPosition(key) {
  if (!key) return null;
  const entry = readAll()[key];
  if (!entry || typeof entry !== "object") return null;
  if (typeof entry.cfi === "string" && entry.cfi) return { cfi: entry.cfi };
  if (!Number.isInteger(entry.page) || entry.page < 0) return null;
  return { page: entry.page, top: finite(entry.top), left: finite(entry.left) };
}

export function writePosition(key, position) {
  if (!key || !position) return;
  const others = readAll();
  delete others[key];
  const older = Object.entries(others)
    .sort(([, a], [, b]) => (b?.savedAt ?? 0) - (a?.savedAt ?? 0))
    .slice(0, positionLimit - 1);
  writeAll(
    Object.fromEntries([[key, { ...position, savedAt: Date.now() }], ...older]),
  );
}

export function clearPositions() {
  try {
    localStorage.removeItem(storageKey);
  } catch {}
}
