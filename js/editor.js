import { track } from "./analytics.js";
import { boardRepository } from "./repositories/boardRepository.js";
import { itemRepository } from "./repositories/itemRepository.js";
import { clamp, downloadBlob } from "./utils.js";

const LONG_PRESS_MS = 450;
const MOVE_TOLERANCE_PX = 8;
const MIN_SCALE = 0.1;
const MAX_SCALE = 4;
const ITEM_MAX_EDGE = 280;
const FRAME = 8; // white border around each photo, in px

const $ = (sel) => document.querySelector(sel);
const home = $("#home");
const editor = $("#editor");
const viewport = $("#viewport");
const world = $("#world");
const boardEl = $("#board");
const titleEl = $("#board-title");
const fileInput = $("#file-input");
const hint = $("#pin-hint");
const exportDialog = $("#export-dialog");
const shareBtn = $("#share-btn");

let board = null;
let onClosed = () => {};
let view = { x: 0, y: 0, scale: 1 };
const items = new Map(); // id -> item record
const nodes = new Map(); // id -> { el, url }
const pointers = new Map(); // pointerId -> { x, y }
let gesture = null; // single-pointer gesture: pan | item | pin
let pinch = null; // two-pointer gesture
let offerId = null; // item currently showing its hover pin
let zTop = 0;

viewport.addEventListener("pointerdown", onPointerDown);
viewport.addEventListener("pointermove", onPointerMove);
viewport.addEventListener("pointerup", onPointerEnd);
viewport.addEventListener("pointercancel", onPointerEnd);
viewport.addEventListener("contextmenu", (e) => e.preventDefault());
viewport.addEventListener("wheel", onWheel, { passive: false });
fileInput.addEventListener("change", onFilesPicked);
$("#back").addEventListener("click", closeEditor);
$("#done").addEventListener("click", openExport);
$("#download-btn").addEventListener("click", downloadPng);
shareBtn.addEventListener("click", sharePng);
$("#close-export").addEventListener("click", () => exportDialog.close());
window.addEventListener("resize", () => board && applyView());

/* ---------- Open / close ---------- */

export async function openBoard(boardId, onClose) {
  const loaded = await boardRepository.getById(boardId);
  if (!loaded) return;

  clearNodes();
  board = loaded;
  onClosed = onClose;

  Object.assign(boardEl.style, {
    width: `${board.width}px`,
    height: `${board.height}px`,
    backgroundColor: board.color,
  });
  titleEl.textContent = board.name;
  track("open_board");

  const list = await itemRepository.getByBoard(board.id);
  zTop = list.reduce((max, item) => Math.max(max, item.zIndex), 0);
  list.forEach(addNode);

  home.classList.remove("active");
  editor.classList.add("active");
  fitBoard();
}

async function closeEditor() {
  track("close_board");
  clearNodes();
  board = null;
  exportDialog.close();
  editor.classList.remove("active");
  home.classList.add("active");
  await onClosed();
}

function clearNodes() {
  hidePinOffer();
  track("pin_toggle", { state: item.pinned ? "pinned" : "unpinned" });
  for (const { el, url } of nodes.values()) {
    el.remove();
    URL.revokeObjectURL(url);
  }
  nodes.clear();
  items.clear();
  pointers.clear();
  gesture = null;
  pinch = null;
  zTop = 0;
}

/* ---------- View (pan / zoom) ---------- */

function applyView() {
  world.style.transform = `translate(${view.x}px, ${view.y}px) scale(${view.scale})`;
}

function fitBoard() {
  const r = viewport.getBoundingClientRect();
  const pad = 40;
  const scale = clamp(
    Math.min(
      (r.width - pad * 2) / board.width,
      (r.height - pad * 2) / board.height,
    ),
    MIN_SCALE,
    1,
  );
  view = {
    scale,
    x: (r.width - board.width * scale) / 2,
    y: (r.height - board.height * scale) / 2,
  };
  applyView();
}

function toLocal(p) {
  const r = viewport.getBoundingClientRect();
  return { x: p.clientX - r.left, y: p.clientY - r.top };
}

function screenToWorld(p) {
  return { x: (p.x - view.x) / view.scale, y: (p.y - view.y) / view.scale };
}

function zoomAt(p, factor) {
  const w = screenToWorld(p);
  view.scale = clamp(view.scale * factor, MIN_SCALE, MAX_SCALE);
  view.x = p.x - w.x * view.scale;
  view.y = p.y - w.y * view.scale;
  applyView();
}

function onWheel(e) {
  e.preventDefault();
  zoomAt(toLocal(e), Math.exp(-e.deltaY * 0.0015));
}

/* ---------- Nodes ---------- */

function addNode(item) {
  items.set(item.id, item);

  const el = document.createElement("div");
  el.className = "item";
  el.dataset.id = item.id;

  const img = document.createElement("img");
  const url = URL.createObjectURL(item.blob);
  img.src = url;
  img.alt = item.name || "Moodboard image";
  img.draggable = false;

  const pin = document.createElement("span");
  pin.className = "pin";
  const handle = document.createElement("span");
  handle.className = "resize-handle";
  const del = document.createElement("span");
  del.className = "del";
  del.textContent = "×";
  el.append(img, pin, handle, del);
  world.append(el);
  nodes.set(item.id, { el, url });
  placeNode(item);
}

function placeNode(item) {
  const { el } = nodes.get(item.id);
  Object.assign(el.style, {
    width: `${item.width}px`,
    height: `${item.height}px`,
    transform: `translate(${item.x}px, ${item.y}px) rotate(${item.rotation}deg)`,
    zIndex: item.zIndex,
  });
  el.classList.toggle("pinned", item.pinned);
}

/* ---------- Pointer gestures ---------- */

const point = (e) => ({ x: e.clientX, y: e.clientY });

function onPointerDown(e) {
  if (!board) return;
  const delEl = e.target.closest(".del");
  if (delEl) {
    deleteItem(delEl.closest(".item").dataset.id);
    return;
  }
  if (e.pointerType === "mouse" && e.button !== 0) return;

  viewport.setPointerCapture(e.pointerId);
  pointers.set(e.pointerId, point(e));

  if (pointers.size === 2) return startPinch();
  if (pointers.size > 2) return;

  const pinEl = e.target.closest(".pin");
  const itemEl = e.target.closest(".item");
  if (itemEl && e.target.closest(".resize-handle")) {
    const item = items.get(itemEl.dataset.id);
    gesture = {
      type: "resize",
      id: item.id,
      start: point(e),
      origin: { w: item.width, h: item.height },
      moved: false,
    };
    return;
  }

  if (pinEl && itemEl) {
    gesture = {
      type: "pin",
      id: itemEl.dataset.id,
      start: point(e),
      moved: false,
    };
    return;
  }

  if (itemEl) {
    const id = itemEl.dataset.id;
    const item = items.get(id);
    if (offerId !== id) hidePinOffer();
    gesture = {
      type: "item",
      id,
      start: point(e),
      origin: { x: item.x, y: item.y },
      moved: false,
      dragged: false,
      pinOffer: offerId === id,
    };
    gesture.timer = setTimeout(() => showPinOffer(id), LONG_PRESS_MS);
    return;
  }

  hidePinOffer();
  gesture = {
    type: "pan",
    start: point(e),
    origin: { x: view.x, y: view.y },
    moved: false,
  };
}

function onPointerMove(e) {
  if (!pointers.has(e.pointerId)) return;
  pointers.set(e.pointerId, point(e));

  if (pinch) return updatePinch();
  if (!gesture) return;

  const dx = e.clientX - gesture.start.x;
  const dy = e.clientY - gesture.start.y;

  if (!gesture.moved) {
    if (Math.hypot(dx, dy) < MOVE_TOLERANCE_PX) return;
    gesture.moved = true;
    clearTimeout(gesture.timer);
  }

  if (gesture.type === "pan") {
    view.x = gesture.origin.x + dx;
    view.y = gesture.origin.y + dy;
    applyView();
    return;
  }
  if (gesture.type === "resize") {
    const item = items.get(gesture.id);
    const ratio = gesture.origin.w / gesture.origin.h;
    item.width = clamp(gesture.origin.w + dx / view.scale, 60, 2000);
    item.height = item.width / ratio;
    placeNode(item);
    return;
  }
  if (gesture.type === "item") {
    const item = items.get(gesture.id);

    if (item.pinned) return; // stuck images do not move

    if (!gesture.dragged) {
      gesture.dragged = true;
      item.zIndex = ++zTop;
    }
    item.x = gesture.origin.x + dx / view.scale;
    item.y = gesture.origin.y + dy / view.scale;
    placeNode(item);
  }
}

function onPointerEnd(e) {
  if (!pointers.has(e.pointerId)) return;
  pointers.delete(e.pointerId);

  if (pinch) {
    if (pointers.size < 2) pinch = null;
    return;
  }

  const g = gesture;
  gesture = null;
  if (!g) return;

  clearTimeout(g.timer);
  if (g.type === "pin" && !g.moved) togglePin(g.id);
  if (g.type === "item" && g.dragged) persistPosition(g.id);
  if (g.type === "resize") {
    persistSize(g.id);
    track("resize_image");
  }
}

function startPinch() {
  if (gesture) {
    clearTimeout(gesture.timer);
    if (gesture.type === "item" && gesture.dragged) persistPosition(gesture.id);
    gesture = null;
  }
  hidePinOffer();

  const [a, b] = [...pointers.values()].map((p) => toLocal(p));
  pinch = {
    startDist: Math.max(1, dist(a, b)),
    startScale: view.scale,
    anchor: screenToWorld(mid(a, b)),
  };
}

function updatePinch() {
  const [a, b] = [...pointers.values()].map((p) => toLocal(p));
  const m = mid(a, b);
  view.scale = clamp(
    pinch.startScale * (dist(a, b) / pinch.startDist),
    MIN_SCALE,
    MAX_SCALE,
  );
  view.x = m.x - pinch.anchor.x * view.scale;
  view.y = m.y - pinch.anchor.y * view.scale;
  applyView();
}

const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
const mid = (a, b) => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });

/* ---------- Pinning ---------- */

function showPinOffer(id) {
  hidePinOffer();
  const node = nodes.get(id);
  if (!node) return;

  if (gesture?.type === "item" && gesture.id === id) gesture.pinOffer = true;

  node.el.classList.add("pin-offer");
  offerId = id;
  hint.textContent = items.get(id).pinned
    ? "Tap the pin to lift it off the board"
    : "Tap the pin to stick it to the board";
  hint.classList.remove("hidden");
  navigator.vibrate?.(12);
}

function hidePinOffer() {
  if (offerId === null) return;
  nodes.get(offerId)?.el.classList.remove("pin-offer");
  offerId = null;
  hint.classList.add("hidden");
}

async function togglePin(id) {
  const item = items.get(id);
  if (!item) return;

  item.pinned = !item.pinned;
  placeNode(item);
  hidePinOffer();
  await itemRepository.update(id, { pinned: item.pinned });
}

function persistPosition(id) {
  const item = items.get(id);
  itemRepository
    .update(id, { x: item.x, y: item.y, zIndex: item.zIndex })
    .catch(console.error);
}
function persistSize(id) {
  const item = items.get(id);
  itemRepository
    .update(id, { width: item.width, height: item.height })
    .catch(console.error);
}
async function deleteItem(id) {
  track('delete_image');
  const node = nodes.get(id);
  hidePinOffer();
  if (node) {
    node.el.remove();
    URL.revokeObjectURL(node.url);
  }
  nodes.delete(id);
  items.delete(id);
  await itemRepository.delete(id);
}

/* ---------- Adding images ---------- */

function fitSize(w, h, max) {
  const s = Math.min(1, max / Math.max(w, h));
  return { w: Math.round(w * s), h: Math.round(h * s) };
}

const jitter = () => (Math.random() - 0.5) * 40;

async function onFilesPicked() {
  const files = [...fileInput.files];
  fileInput.value = "";
  if (!files.length || !board) return;

  const drafts = [];
  for (const file of files) {
    const bitmap = await createImageBitmap(file).catch(() => null);
    if (!bitmap) continue;
    const { w, h } = fitSize(bitmap.width, bitmap.height, ITEM_MAX_EDGE);
    bitmap.close();
    drafts.push({ file, w, h });
  }

  const cx = board.width / 2;
  const cy = board.height / 2;

  const records = await itemRepository.createMany(
    drafts.map(({ file, w, h }) => {
      const width = w + FRAME * 2;
      const height = h + FRAME * 2;
      return {
        boardId: board.id,
        blob: file,
        name: file.name,
        mimeType: file.type,
        width,
        height,
        x: cx - width / 2 + jitter(),
        y: cy - height / 2 + jitter(),
        rotation: (Math.random() - 0.5) * 6,
        pinned: false,
        zIndex: ++zTop,
      };
    }),
  );
  track('add_images', { count: records.length });

  records.forEach((item) => addNode(item));
}

/* ---------- Done: share / download ---------- */

function openExport() {
  hidePinOffer();
  const probe = new File([new Blob()], "probe.png", { type: "image/png" });
  shareBtn.hidden = !navigator.canShare?.({ files: [probe] });
  exportDialog.showModal();
}

const slugify = (s) =>
  s
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "") || "moodboard";

async function buildPng() {
  const scale = Math.min(2, 4096 / Math.max(board.width, board.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(board.width * scale);
  canvas.height = Math.round(board.height * scale);

  const ctx = canvas.getContext("2d");
  ctx.fillStyle = board.color;
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  const ordered = [...items.values()].sort((a, b) => a.zIndex - b.zIndex);
  for (const item of ordered) {
    const bitmap = await createImageBitmap(item.blob);
    const w = item.width * scale;
    const h = item.height * scale;
    const f = FRAME * scale;

    ctx.save();
    ctx.translate(
      (item.x + item.width / 2) * scale,
      (item.y + item.height / 2) * scale,
    );
    ctx.rotate((item.rotation * Math.PI) / 180);
    ctx.shadowColor = "rgba(0, 0, 0, 0.28)";
    ctx.shadowBlur = 14 * scale;
    ctx.shadowOffsetY = 6 * scale;
    ctx.fillStyle = "#fff";
    ctx.fillRect(-w / 2, -h / 2, w, h);
    ctx.shadowColor = "transparent";
    ctx.drawImage(bitmap, -w / 2 + f, -h / 2 + f, w - f * 2, h - f * 2);
    ctx.restore();
    bitmap.close();
  }

  const blob = await new Promise((resolve) =>
    canvas.toBlob(resolve, "image/png"),
  );
  return new File([blob], `${slugify(board.name)}.png`, { type: "image/png" });
}

async function downloadPng() {
  track('download_png');
  const file = await buildPng();
  downloadBlob(file, file.name);
}

async function sharePng() {
  track('share_png');
  const file = await buildPng();
  if (!navigator.canShare?.({ files: [file] })) return downloadPng();
  try {
    await navigator.share({ files: [file], title: board.name });
  } catch (err) {
    if (err.name !== "AbortError") console.error(err);
  }
}
