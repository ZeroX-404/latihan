import { defaultKeymap, history, historyKeymap } from "@codemirror/commands";
import { bracketMatching, indentOnInput, StreamLanguage } from "@codemirror/language";
import { json, jsonParseLinter } from "@codemirror/lang-json";
import { lintGutter, linter } from "@codemirror/lint";
import { Compartment, EditorState } from "@codemirror/state";
import { oneDark } from "@codemirror/theme-one-dark";
import { drawSelection, EditorView, highlightActiveLine, highlightActiveLineGutter, keymap, lineNumbers } from "@codemirror/view";

const rawHttp = StreamLanguage.define({
  startState: () => ({ inBody: false }),
  token(stream, state) {
    if (stream.sol()) {
      if (stream.match(/^\s*$/)) {
        state.inBody = true;
        return null;
      }
      if (!state.inBody && stream.match(/^(GET|POST|PUT|PATCH|DELETE|HEAD|OPTIONS)\b/)) return "keyword";
      if (!state.inBody && stream.match(/^HTTP\/\d(?:\.\d)?\s+\d{3}/)) return "keyword";
      if (!state.inBody && stream.match(/^[A-Za-z][A-Za-z-]*(?=:)/)) return "propertyName";
    }
    if (state.inBody) {
      if (stream.match(/^"(?:[^"\\]|\\.)*"(?=\s*:)/)) return "propertyName";
      if (stream.match(/^"(?:[^"\\]|\\.)*"/)) return "string";
      if (stream.match(/^-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][+-]?\d+)?/)) return "number";
      if (stream.match(/^(?:true|false|null)\b/)) return "atom";
      if (stream.match(/^[{}[\],:]/)) return "punctuation";
    }
    stream.next();
    return null;
  },
});
const editorSetup = [
  lineNumbers(), drawSelection(), highlightActiveLine(), highlightActiveLineGutter(),
  indentOnInput(), bracketMatching(), history(), keymap.of([...defaultKeymap, ...historyKeymap]),
];

const sandbox = document.getElementById("request-sandbox");
if (sandbox) startSandbox(sandbox);

function startSandbox(root) {
  const slug = root.dataset.slug;
  const username = root.dataset.username;
  const presets = JSON.parse(document.getElementById("sandbox-presets").textContent);
  const byId = (id) => document.getElementById(id);
  const methodInput = byId("sandbox-method");
  const pathInput = byId("sandbox-path");
  const presetSelect = byId("sandbox-preset");
  const headersRoot = byId("sandbox-headers");
  const jsonError = byId("sandbox-json-error");
  const sendButton = byId("sandbox-send");
  const sendState = byId("sandbox-send-state");
  const responseStatus = byId("response-status");
  const responseHeaders = byId("response-headers");
  const useFlagButton = byId("sandbox-use-flag");
  const stateOutput = byId("sandbox-state");
  const historyRoot = byId("sandbox-history");
  const bodyLanguage = new Compartment();
  const responseLanguage = new Compartment();
  const flagPattern = /SESSION2\{[A-Za-z0-9_:-]+\}/;
  const historyKey = `lks:sandbox:${username}:${slug}`;
  let currentResponse = null;
  let currentResponseText = "";

  const bodyEditor = new EditorView({
    state: EditorState.create({
      doc: "",
      extensions: [
        ...editorSetup,
        oneDark,
        EditorView.lineWrapping,
        bodyLanguage.of([]),
        EditorView.updateListener.of((update) => {
          if (update.docChanged) validateBody();
        }),
      ],
    }),
    parent: byId("sandbox-body-editor"),
  });

  const responseEditor = new EditorView({
    state: EditorState.create({
      doc: "Response akan tampil setelah request dikirim.",
      extensions: [
        ...editorSetup,
        oneDark,
        EditorState.readOnly.of(true),
        EditorView.editable.of(false),
        EditorView.lineWrapping,
        responseLanguage.of([]),
      ],
    }),
    parent: byId("sandbox-response-editor"),
  });

  function getBody() {
    return bodyEditor.state.doc.toString();
  }

  function getHeaders() {
    return Array.from(headersRoot.querySelectorAll(".header-row")).map((row) => ({
      name: row.querySelector("input[name=header-name]").value.trim(),
      value: row.querySelector("input[name=header-value]").value,
    })).filter((header) => header.name || header.value);
  }

  function contentType() {
    return (getHeaders().find((header) => header.name.toLowerCase() === "content-type")?.value || "")
      .split(";", 1)[0].trim().toLowerCase();
  }

  function setBodyLanguage() {
    const isJson = contentType() === "application/json";
    byId("body-mode-label").textContent = isJson ? "JSON" : "FORM / TEXT";
    bodyEditor.dispatch({ effects: bodyLanguage.reconfigure(isJson ? [json(), linter(jsonParseLinter()), lintGutter()] : []) });
    validateBody();
  }

  function validateBody() {
    const isJson = contentType() === "application/json";
    let valid = true;
    let message = "";
    const body = getBody();
    if (isJson && body.trim()) {
      try {
        JSON.parse(body);
      } catch (error) {
        valid = false;
        message = `JSON belum valid: ${error.message}`;
      }
    }
    jsonError.textContent = message;
    jsonError.classList.toggle("visible", !valid);
    sendButton.disabled = !valid;
    return valid;
  }

  function addHeader(name = "", value = "") {
    const row = document.createElement("div");
    row.className = "header-row";
    const key = document.createElement("input");
    key.name = "header-name";
    key.placeholder = "Header";
    key.autocomplete = "off";
    key.spellcheck = false;
    key.value = name;
    key.setAttribute("aria-label", "Nama header");
    const val = document.createElement("input");
    val.name = "header-value";
    val.placeholder = "Nilai";
    val.autocomplete = "off";
    val.spellcheck = false;
    val.value = value;
    val.setAttribute("aria-label", "Nilai header");
    const remove = document.createElement("button");
    remove.type = "button";
    remove.className = "remove-header";
    remove.textContent = "×";
    remove.title = "Hapus header";
    remove.setAttribute("aria-label", "Hapus header");
    remove.addEventListener("click", () => {
      row.remove();
      setBodyLanguage();
    });
    key.addEventListener("input", setBodyLanguage);
    val.addEventListener("input", setBodyLanguage);
    row.append(key, val, remove);
    headersRoot.append(row);
  }

  function applyPreset(index) {
    const preset = presets[Number(index)];
    if (!preset) return;
    methodInput.value = preset.method;
    pathInput.value = preset.path;
    headersRoot.replaceChildren();
    addHeader("Content-Type", preset.content_type || "application/json");
    addHeader("Accept", "application/json");
    bodyEditor.dispatch({
      changes: { from: 0, to: bodyEditor.state.doc.length, insert: preset.body || "" },
    });
    setBodyLanguage();
    sendState.textContent = `Template dipilih: ${preset.label}. Method, path, header, dan body tetap bisa kamu ubah.`;
  }

  presets.forEach((preset, index) => {
    const option = document.createElement("option");
    option.value = String(index);
    option.textContent = preset.label;
    presetSelect.append(option);
    const pathOption = document.createElement("option");
    pathOption.value = preset.path;
    byId("sandbox-path-options").append(pathOption);
  });
  presetSelect.addEventListener("change", () => applyPreset(presetSelect.value));
  byId("sandbox-add-header").addEventListener("click", () => addHeader());
  headersRoot.addEventListener("input", setBodyLanguage);
  pathInput.addEventListener("input", () => {
    sendState.textContent = "Path dapat diubah; server akan membatasi request pada endpoint challenge ini.";
  });
  applyPreset(0);

  function formatResponse(text, contentTypeHeader = "") {
    let formatted = text;
    let asJson = contentTypeHeader.toLowerCase().includes("application/json");
    if (!asJson) {
      try {
        JSON.parse(text);
        asJson = true;
      } catch (_) {
        asJson = false;
      }
    }
    if (asJson) {
      try { formatted = JSON.stringify(JSON.parse(text), null, 2); } catch (_) { /* preserve raw target output */ }
    }
    responseEditor.dispatch({
      changes: { from: 0, to: responseEditor.state.doc.length, insert: formatted || "(empty response)" },
      effects: responseLanguage.reconfigure(asJson ? [json()] : []),
    });
    currentResponseText = formatted;
  }

  function setStatus(code, gatewayError = false) {
    responseStatus.textContent = gatewayError ? `Proxy ${code}` : `HTTP ${code}`;
    responseStatus.className = "response-code";
    responseStatus.classList.add(code >= 200 && code < 300 ? "is-success" : code >= 400 ? "is-error" : "is-other");
  }

  function renderHeaders(headers = []) {
    responseHeaders.replaceChildren();
    if (!headers.length) {
      const empty = document.createElement("span");
      empty.className = "muted small";
      empty.textContent = "Target tidak mengirim header yang ditampilkan.";
      responseHeaders.append(empty);
      return;
    }
    headers.forEach((header) => {
      const row = document.createElement("div");
      row.className = "response-header-row";
      const name = document.createElement("b");
      const value = document.createElement("span");
      name.textContent = header.name;
      value.textContent = header.value;
      row.append(name, value);
      responseHeaders.append(row);
    });
  }

  function renderLiveState(text) {
    let data;
    try { data = JSON.parse(text); } catch (_) { data = null; }
    const stateKeys = ["balance", "total", "role", "success", "purchased"];
    const entries = data && typeof data === "object"
      ? stateKeys.filter((key) => Object.hasOwn(data, key)).map((key) => [key, data[key]])
      : [];
    stateOutput.replaceChildren();
    if (!entries.length) {
      stateOutput.hidden = true;
      return;
    }
    entries.forEach(([key, value]) => {
      const chip = document.createElement("span");
      chip.className = `state-chip ${key === "success" && value === true ? "state-good" : ""}`;
      const label = document.createElement("small");
      const content = document.createElement("b");
      label.textContent = key.replaceAll("_", " ");
      content.textContent = typeof value === "object" ? JSON.stringify(value) : String(value);
      chip.append(label, content);
      stateOutput.append(chip);
    });
    stateOutput.hidden = false;
  }

  function showTargetResponse(result) {
    currentResponse = result;
    setStatus(result.status);
    renderHeaders(result.headers);
    const contentTypeHeader = result.headers?.find((header) => header.name.toLowerCase() === "content-type")?.value || "";
    formatResponse(result.body || "", contentTypeHeader);
    renderLiveState(result.body || "");
    const match = (result.body || "").match(flagPattern);
    useFlagButton.hidden = !match;
    useFlagButton.dataset.flag = match ? match[0] : "";
  }

  function readHistory() {
    try {
      const parsed = JSON.parse(sessionStorage.getItem(historyKey) || "[]");
      return Array.isArray(parsed) ? parsed.slice(0, 8) : [];
    } catch (_) {
      return [];
    }
  }

  function paintHistory() {
    const history = readHistory();
    historyRoot.replaceChildren();
    if (!history.length) {
      const empty = document.createElement("span");
      empty.className = "muted small";
      empty.textContent = "Percobaan terakhir akan muncul di sini.";
      historyRoot.append(empty);
      return;
    }
    history.forEach((entry, index) => {
      const button = document.createElement("button");
      button.type = "button";
      button.className = "history-item";
      button.dataset.index = String(index);
      const request = document.createElement("code");
      request.textContent = `${entry.method} ${entry.path}`;
      const status = document.createElement("span");
      status.className = entry.status >= 200 && entry.status < 300 ? "history-ok" : "history-error";
      status.textContent = String(entry.status);
      button.append(request, status);
      historyRoot.append(button);
    });
  }

  function saveHistory(entry) {
    const next = [entry, ...readHistory()].slice(0, 8);
    try { sessionStorage.setItem(historyKey, JSON.stringify(next)); } catch (_) { /* history is best-effort */ }
    paintHistory();
  }

  historyRoot.addEventListener("click", (event) => {
    const button = event.target.closest(".history-item");
    if (!button) return;
    const entry = readHistory()[Number(button.dataset.index)];
    if (!entry) return;
    methodInput.value = entry.method;
    pathInput.value = entry.path;
    headersRoot.replaceChildren();
    entry.request.headers.forEach((header) => addHeader(header.name, header.value));
    bodyEditor.dispatch({ changes: { from: 0, to: bodyEditor.state.doc.length, insert: entry.request.body } });
    setBodyLanguage();
    showTargetResponse(entry.response);
    sendState.textContent = "Percobaan sebelumnya dipilih dari history.";
  });

  async function sendRequest() {
    if (!validateBody()) return;
    sendButton.disabled = true;
    sendButton.classList.add("is-loading");
    sendState.textContent = "Request dikirim ke instance lab kamu…";
    const requestData = {
      method: methodInput.value,
      path: pathInput.value.trim(),
      headers: getHeaders(),
      body: getBody(),
    };
    try {
      const response = await fetch(root.dataset.requestUrl, {
        method: "POST",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json", "X-CSRFToken": byId("sandbox-csrf").value },
        body: JSON.stringify(requestData),
      });
      const result = await response.json();
      if (!response.ok) {
        const message = result.message || result.error || "Request ditolak oleh server lab.";
        setStatus(response.status, true);
        renderHeaders([]);
        formatResponse(JSON.stringify({ error: result.error || "request_failed", message }, null, 2), "application/json");
        renderLiveState("");
        useFlagButton.hidden = true;
        sendState.textContent = message;
        return;
      }
      showTargetResponse(result);
      sendState.textContent = `Request selesai. Status target ${result.status}.`;
      saveHistory({ method: requestData.method, path: requestData.path, request: requestData, response: result, status: result.status, at: Date.now() });
    } catch (error) {
      setStatus("—", true);
      formatResponse(JSON.stringify({ error: "network_error", message: error.message }, null, 2), "application/json");
      sendState.textContent = "Koneksi ke sandbox terputus. Coba kirim ulang.";
    } finally {
      sendButton.disabled = false;
      sendButton.classList.remove("is-loading");
      validateBody();
    }
  }
  sendButton.addEventListener("click", sendRequest);
  useFlagButton.addEventListener("click", () => {
    byId("flag-input").value = useFlagButton.dataset.flag;
    byId("flag-input").focus();
  });
  paintHistory();

  // Keep the advanced raw HTTP example syntax-highlighted without executing it.
  document.querySelectorAll(".advanced-content pre.request").forEach((pre) => {
    const source = pre.textContent;
    const holder = document.createElement("div");
    holder.className = "advanced-http-editor";
    pre.replaceWith(holder);
    new EditorView({
      state: EditorState.create({
        doc: source,
        extensions: [...editorSetup, oneDark, rawHttp, EditorState.readOnly.of(true), EditorView.editable.of(false), EditorView.lineWrapping],
      }),
      parent: holder,
    });
  });

  bindFlagForm();
}

function bindFlagForm() {
  const form = document.getElementById("flag-form");
  if (!form) return;
  const toast = document.getElementById("flag-toast");
  const button = form.querySelector("button[type=submit],button:not([type])");
  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    toast.hidden = false;
    toast.className = "flag-toast is-pending";
    toast.textContent = "Memeriksa flag…";
    if (button) button.disabled = true;
    try {
      const response = await fetch(form.action, {
        method: "POST",
        credentials: "same-origin",
        headers: { "Accept": "application/json" },
        body: new FormData(form),
      });
      const result = await response.json();
      toast.className = `flag-toast ${result.accepted ? "is-success" : "is-error"}`;
      toast.textContent = result.message || (result.accepted ? "Flag benar." : "Flag belum cocok.");
      if (result.accepted) celebrate();
    } catch (_) {
      toast.className = "flag-toast is-error";
      toast.textContent = "Submit gagal tersambung. Coba lagi.";
    } finally {
      if (button) button.disabled = false;
    }
  });
}

function celebrate() {
  const layer = document.getElementById("confetti-layer");
  if (!layer) return;
  layer.replaceChildren();
  const colors = ["#b5f36d", "#76b7ff", "#f8c66d", "#ff737e", "#c5a1ff"];
  for (let index = 0; index < 36; index += 1) {
    const piece = document.createElement("i");
    piece.style.setProperty("--x", `${Math.random() * 100}vw`);
    piece.style.setProperty("--delay", `${Math.random() * 0.35}s`);
    piece.style.setProperty("--color", colors[index % colors.length]);
    layer.append(piece);
  }
  window.setTimeout(() => layer.replaceChildren(), 1800);
}
