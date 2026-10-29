// Desktop only: drag the strip on the sidebar's right edge to resize the menu.
// The width lives in the --sidebar-w CSS variable (grid column + fixed dock),
// and is remembered in localStorage. An inline script in index.html applies the
// saved width before first paint; this module re-applies it clamped. On mobile
// the strip is hidden by CSS and the variable is ignored, so nothing to undo.

const STORAGE_KEY = "matchpoint.sidebarWidth"; // also read inline in index.html
const DEFAULT_W = 340;
const MIN_W = 300; // narrowest that still fits the control rows and palette grid
const MAX_W = 600;
const KEY_STEP = 16;

// Never let the menu take more than half the window: the poster keeps the rest.
const clamp = (w) => Math.round(Math.max(MIN_W, Math.min(w, MAX_W, window.innerWidth / 2)));

export function setupSidebarResize(handle) {
  const root = document.documentElement;
  let width = DEFAULT_W;

  function apply(w) {
    width = clamp(w);
    root.style.setProperty("--sidebar-w", `${width}px`);
    handle.setAttribute("aria-valuenow", width);
    handle.setAttribute("aria-valuemax", clamp(MAX_W));
  }
  function save() {
    try {
      if (width === DEFAULT_W) localStorage.removeItem(STORAGE_KEY);
      else localStorage.setItem(STORAGE_KEY, width);
    } catch {}
  }

  let saved = NaN;
  try {
    saved = Number(localStorage.getItem(STORAGE_KEY));
  } catch {}
  handle.setAttribute("aria-valuemin", MIN_W);
  apply(saved || DEFAULT_W);

  handle.addEventListener("pointerdown", (e) => {
    if (e.button !== 0) return;
    e.preventDefault();
    handle.setPointerCapture(e.pointerId);
    document.body.classList.add("is-resizing");
  });
  handle.addEventListener("pointermove", (e) => {
    if (handle.hasPointerCapture(e.pointerId)) apply(e.clientX);
  });
  const endDrag = (e) => {
    if (!handle.hasPointerCapture(e.pointerId)) return;
    handle.releasePointerCapture(e.pointerId);
    document.body.classList.remove("is-resizing");
    save();
  };
  handle.addEventListener("pointerup", endDrag);
  handle.addEventListener("pointercancel", endDrag);

  handle.addEventListener("dblclick", () => {
    apply(DEFAULT_W);
    save();
  });

  handle.addEventListener("keydown", (e) => {
    const next = {
      ArrowLeft: width - KEY_STEP,
      ArrowRight: width + KEY_STEP,
      Home: DEFAULT_W,
    }[e.key];
    if (next === undefined) return;
    e.preventDefault();
    apply(next);
    save();
  });

  // A width saved on a big screen mustn't swallow a smaller window.
  window.addEventListener("resize", () => apply(width));
}
