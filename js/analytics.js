// Thin wrapper so the rest of the app never calls gtag directly.
// Send only action names and counts/sizes. Never board names, file names, or image data.
export function track(name, params = {}) {
  if (typeof window.gtag !== 'function') return;
  window.gtag('event', name, params);
}

// Records every tap on a button or file picker by its id (or a generic label).
export function initClickTracking() {
  document.addEventListener('click', (e) => {
    const el = e.target.closest('button, label.file-btn');
    if (!el) return;
    const label = el.id || (el.classList.contains('board-open') ? 'board_open' : el.className || 'unknown');
    track('ui_click', { control: label });
  }, true);
}