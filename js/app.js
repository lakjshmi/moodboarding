import { track, initClickTracking } from "./analytics.js";
import { boardRepository } from "./repositories/boardRepository.js";
import { exportAllData } from "./data/exportAllData.js";
import { openBoard } from "./editor.js";
import { clamp, downloadBlob } from "./utils.js";

const $ = (sel) => document.querySelector(sel);
const boardList = $("#board-list");
const emptyState = $("#empty-state");
const newDialog = $("#new-board-dialog");
const presetSelect = $("#preset");
const customSize = $("#custom-size");

initClickTracking();

async function renderHome() {
  const boards = await boardRepository.getAll();
  boards.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  boardList.replaceChildren(...boards.map(renderCard));
  emptyState.classList.toggle("hidden", boards.length > 0);
}

function renderCard(board) {
  const li = document.createElement("li");
  li.className = "board-card";

  const open = document.createElement("button");
  open.className = "board-open";
  const title = document.createElement("strong");
  title.textContent = board.name;
  const meta = document.createElement("small");
  meta.textContent = `${board.width} × ${board.height}`;
  open.append(title, meta);
  open.addEventListener("click", () => openBoard(board.id, renderHome));

  const del = document.createElement("button");
  del.className = "ghost danger";
  del.textContent = "Delete";
  del.addEventListener("click", async () => {
    if (!confirm(`Delete "${board.name}" and all its images?`)) return;
    await boardRepository.delete(board.id);
    track("delete_board");
    renderHome();
  });

  li.append(open, del);
  return li;
}

function readSize() {
  if (presetSelect.value !== "custom") {
    return presetSelect.value.split("x").map(Number);
  }
  return [
    clamp(Number($("#custom-w").value) || 1080, 100, 8000),
    clamp(Number($("#custom-h").value) || 1080, 100, 8000),
  ];
}

presetSelect.addEventListener("change", () => {
  customSize.classList.toggle("hidden", presetSelect.value !== "custom");
});

$("#new-board").addEventListener("click", () => newDialog.showModal());
$("#cancel-new").addEventListener("click", () => newDialog.close());

let creating = false;

$('#create-board').addEventListener('click', async () => {
  if (creating) return; // ignore extra taps while a board is being created
  creating = true;
  const btn = $('#create-board');
  btn.disabled = true;

  try {
    const [width, height] = readSize();
    const name = $('#board-name').value.trim() || 'Untitled board';
    const board = await boardRepository.create({ name, width, height, color: '#fbf8f2' });
    track('create_board', { width, height });
    newDialog.close();
    await openBoard(board.id, renderHome);
  } catch (err) {
    console.error(err);
    alert('Could not create the board. Please try again.');
  } finally {
    creating = false;
    btn.disabled = false;
  }
});

$("#export-data").addEventListener("click", async () => {
  track("export_data");
  const data = await exportAllData();

  const json = new Blob([JSON.stringify(data, null, 2)], {
    type: "application/json",
  });
  downloadBlob(json, `moodboard-export-${Date.now()}.json`);
});

if ("serviceWorker" in navigator) {
  navigator.serviceWorker.register("sw.js");
}

renderHome();
