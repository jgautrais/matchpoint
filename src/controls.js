// controls.js builds the parameter panel from CONTROL_SCHEMA (data-driven).
// It owns no state: it reads/writes the params object it is given and calls
// onChange after every edit so main.js can re-render.

export function buildControls(container, schema, params, onChange, onReset) {
  container.innerHTML = "";
  schema.forEach((field) => container.appendChild(buildField(field, params, onChange)));
  if (onReset) container.appendChild(buildResetButton(onReset));
}

// A full-width button at the end of the panel that restores DEFAULT_PARAMS.
function buildResetButton(onReset) {
  const btn = document.createElement("button");
  btn.type = "button";
  btn.id = "resetParams";
  btn.className = "btn-primary btn-secondary";
  btn.textContent = "Reset to defaults";
  btn.addEventListener("click", onReset);
  return btn;
}

function buildField(field, params, onChange) {
  // Button groups use a <div>, not a <label>: a label would forward clicks and
  // hovers from its whole area to the first button, making it look active.
  const isButtons = field.type === "buttons";
  const row = document.createElement(isButtons ? "div" : "label");
  row.className = isButtons ? "control control--stack" : "control";

  const caption = document.createElement("span");
  caption.className = "control-label";
  caption.textContent = field.label;
  row.appendChild(caption);

  const input = makeInput(field, params, onChange);
  row.appendChild(input);
  return row;
}

function makeInput(field, params, onChange) {
  if (field.type === "buttons") return makeButtons(field, params, onChange);
  if (field.type === "select") return makeSelect(field, params, onChange);
  if (field.type === "checkbox") return makeCheckbox(field, params, onChange);
  return makeNumeric(field, params, onChange);
}

// A segmented group of clickable buttons — exactly one active, like radios but
// styled as buttons. Selecting one updates the active state and commits.
// If field.swatch(opt) returns a palette, each button carries that palette's
// colors as CSS vars so the stylesheet can preview the scheme on hover.
function makeButtons(field, params, onChange) {
  const group = document.createElement("div");
  group.className = field.swatch ? "btn-group btn-group--grid" : "btn-group";
  field.options.forEach((opt) => {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "seg-btn";

    const label = document.createElement("span"); // sits above the color preview
    label.textContent = opt;
    btn.appendChild(label);

    if (field.swatch) {
      btn.classList.add("seg-btn--palette");
      const colors = field.swatch(opt);
      btn.style.setProperty("--p-bg", colors.bg);
      btn.style.setProperty("--p-court", colors.court);
      btn.style.setProperty("--p-ink", colors.ink);
    }

    if (params[field.key] === opt) btn.classList.add("is-active");
    btn.addEventListener("click", () => {
      group.querySelectorAll(".seg-btn").forEach((b) => b.classList.toggle("is-active", b === btn));
      commit(params, field.key, opt, onChange);
    });
    group.appendChild(btn);
  });
  return group;
}

function makeSelect(field, params, onChange) {
  const el = document.createElement("select");
  field.options.forEach((opt) => {
    const o = document.createElement("option");
    o.value = opt;
    o.textContent = opt;
    el.appendChild(o);
  });
  el.value = params[field.key];
  el.addEventListener("change", () => commit(params, field.key, el.value, onChange));
  return el;
}

function makeCheckbox(field, params, onChange) {
  const el = document.createElement("input");
  el.type = "checkbox";
  el.checked = Boolean(params[field.key]);
  el.addEventListener("change", () => commit(params, field.key, el.checked, onChange));
  return el;
}

function makeNumeric(field, params, onChange) {
  const el = document.createElement("input");
  el.type = field.type; // "range" or "number"
  el.min = field.min;
  el.max = field.max;
  el.step = field.step;
  el.value = params[field.key];
  el.addEventListener("input", () => commit(params, field.key, Number(el.value), onChange));
  return el;
}

function commit(params, key, value, onChange) {
  params[key] = value;
  onChange();
}
