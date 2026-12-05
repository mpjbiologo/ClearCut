(() => {
  "use strict";
  const $ = (id) => document.getElementById(id);
  const fileInput = $("fileInput"), dropZone = $("dropZone"), preview = $("sourcePreview");
  const emptyState = $("emptyState"), chooseButton = $("chooseButton"), clearButton = $("clearButton");
  const exportButton = $("exportButton"), copyButton = $("copyButton"), statusMessage = $("statusMessage");
  const zoomOut = $("zoomOut"), zoomIn = $("zoomIn"), zoomFit = $("zoomFit"), zoomValue = $("zoomValue");
  const resetAdjustments = $("resetAdjustments"), bgCustom = $("bgCustom");
  const removeBackgroundButton = $("removeBackgroundButton"), restoreOriginalButton = $("restoreOriginalButton");
  const aiStatus = $("aiStatus"), aiProgress = $("aiProgress"), aiProgressBar = $("aiProgressBar");
  const tabRefinar = $("tabRefinar"), brushRemove = $("brushRemove"), brushRestore = $("brushRestore");
  const brushSizeRange = $("brushSizeRange"), brushSizeValue = $("brushSizeValue");
  const maskThresholdRange = $("maskThresholdRange"), maskThresholdValue = $("maskThresholdValue");
  const edgeSoftnessRange = $("edgeSoftnessRange"), edgeSoftnessValue = $("edgeSoftnessValue");
  const undoMask = $("undoMask"), redoMask = $("redoMask"), resetMaskButton = $("resetMaskButton");
  const cleanupToggle = $("cleanupToggle");

  const GRADIENTS = {
    sunset: { angle: 135, stops: [[0, "#ff9a56"], [1, "#ff6b95"]] },
    ocean: { angle: 135, stops: [[0, "#43cea2"], [1, "#185a9d"]] },
    violet: { angle: 135, stops: [[0, "#8e2de2"], [1, "#4a00e0"]] },
  };
  const DEFAULT_ADJUSTMENTS = { brightness: 100, contrast: 100, saturation: 100 };
  const ZOOM_MIN = 0.5, ZOOM_MAX = 2, ZOOM_STEP = 0.25;
  const AI_STATUS_DEFAULT = "Segmentação local no navegador (modelo ISNet, ~44 MB na primeira vez).";
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

  let currentFile = null, currentUrl = null, currentImage = null;
  let background = { kind: "transparent", value: null }; // transparent | color | gradient
  let adjustments = { ...DEFAULT_ADJUSTMENTS };
  let zoom = 1;
  let exportFormat = "png"; // png | jpg
  let exportScale = 1;

  // ---------- remoção de fundo com IA (ISNet) ----------
  let aiWorker = null, aiBusy = false, aiProvider = null, aiRetriedWasm = false;
  let maskAlpha = null, originalMaskAlpha = null, rawMaskAlpha = null, lastAlpha = null, inferenceRect = null;
  let undoStack = [], redoStack = [];
  let brushTool = "remove", brushDrawing = false, brushLastPoint = null, brushStrokeChanged = false;
  let brushCursor = null, brushCursorPosition = null;

  const announce = (message) => { statusMessage.textContent = message; };
  const openPicker = () => fileInput.click();
  const baseName = () => (currentFile?.name || "imagem").replace(/\.[^.]+$/, "") || "imagem";
  const filterString = () =>
    `brightness(${adjustments.brightness}%) contrast(${adjustments.contrast}%) saturate(${adjustments.saturation}%)`;
  const adjustmentsChanged = () =>
    adjustments.brightness !== 100 || adjustments.contrast !== 100 || adjustments.saturation !== 100;
  const isRefineTabActive = () => !tabRefinar.disabled && tabRefinar.classList.contains("selected");

  // ---------- pré-visualização ----------

  function applyBackground() {
    if (background.kind === "transparent") {
      dropZone.style.background = "";
      dropZone.style.backgroundImage = "";
      dropZone.style.backgroundColor = "";
      return;
    }
    if (background.kind === "color") {
      dropZone.style.backgroundImage = "none";
      dropZone.style.backgroundColor = background.value;
      return;
    }
    const gradient = GRADIENTS[background.value];
    const css = `linear-gradient(${gradient.angle}deg, ${gradient.stops.map(([at, color]) => `${color} ${at * 100}%`).join(", ")})`;
    dropZone.style.backgroundImage = css;
    dropZone.style.backgroundColor = gradient.stops[gradient.stops.length - 1][1];
  }

  function applyAdjustments(context) {
    context.filter = adjustmentsChanged() ? filterString() : "none";
  }

  // Máscara processada (limite + suavização) em resolução nativa.
  function processedMask() {
    const w = currentImage.naturalWidth, h = currentImage.naturalHeight;
    const threshold = Number(maskThresholdRange.value);
    const canvas = document.createElement("canvas");
    canvas.width = w; canvas.height = h;
    const context = canvas.getContext("2d");
    const data = context.createImageData(w, h);
    for (let i = 0; i < maskAlpha.length; i++) {
      let a = maskAlpha[i];
      if (threshold) a = clamp((a - threshold * 2.55) / (255 - threshold * 2.55) * 255, 0, 255);
      data.data[i * 4] = data.data[i * 4 + 1] = data.data[i * 4 + 2] = 255;
      data.data[i * 4 + 3] = Math.round(a);
    }
    context.putImageData(data, 0, 0);
    const soft = Number(edgeSoftnessRange.value);
    if (soft > 0) {
      const blurred = document.createElement("canvas");
      blurred.width = w; blurred.height = h;
      const b = blurred.getContext("2d");
      b.filter = `blur(${soft}px)`;
      b.drawImage(canvas, 0, 0);
      return blurred;
    }
    return canvas;
  }

  // Recorte (imagem + máscara, com transparência) num canvas novo.
  function drawCutout(target) {
    const w = currentImage.naturalWidth, h = currentImage.naturalHeight;
    target.width = w; target.height = h;
    const context = target.getContext("2d");
    context.clearRect(0, 0, w, h);
    applyAdjustments(context);
    context.drawImage(currentImage, 0, 0, w, h);
    context.filter = "none";
    context.globalCompositeOperation = "destination-in";
    context.drawImage(processedMask(), 0, 0);
    context.globalCompositeOperation = "source-over";
  }

  function renderPreview() {
    if (!currentImage) return;
    const w = currentImage.naturalWidth, h = currentImage.naturalHeight;
    if (preview.width !== w) preview.width = w;
    if (preview.height !== h) preview.height = h;
    const context = preview.getContext("2d");
    context.clearRect(0, 0, w, h);
    if (maskAlpha) {
      const cutout = document.createElement("canvas");
      drawCutout(cutout);
      context.drawImage(cutout, 0, 0);
    } else {
      applyAdjustments(context);
      context.drawImage(currentImage, 0, 0, w, h);
      context.filter = "none";
    }
  }

  function applyPreview() {
    renderPreview();
    preview.style.transform = zoom === 1 ? "" : `scale(${zoom})`;
    zoomValue.textContent = `${Math.round(zoom * 100)}%`;
    zoomOut.disabled = !currentImage || zoom <= ZOOM_MIN;
    zoomIn.disabled = !currentImage || zoom >= ZOOM_MAX;
    zoomFit.disabled = !currentImage || zoom === 1;
    resetAdjustments.disabled = !currentImage || !adjustmentsChanged();
  }

  function setZoom(next) {
    zoom = Math.min(ZOOM_MAX, Math.max(ZOOM_MIN, Math.round(next / ZOOM_STEP) * ZOOM_STEP));
    applyPreview();
  }

  function setBackground(kind, value) {
    background = { kind, value };
    document.querySelectorAll(".swatch[data-bg]").forEach((button) => {
      const active = (kind === "transparent" && button.dataset.bg === "transparent")
        || (kind === "color" && button.dataset.bg === value)
        || (kind === "gradient" && button.dataset.bg === `gradient:${value}`);
      button.classList.toggle("selected", active);
      button.setAttribute("aria-pressed", String(active));
    });
    document.querySelector(".swatch-custom")?.classList.toggle("selected", kind === "color" && !document.querySelector(`.swatch[data-bg="${value}"]`));
    applyBackground();
  }

  // ---------- IA: worker e inferência ----------

  function setAiControls() {
    removeBackgroundButton.disabled = aiBusy || !currentImage;
  }

  function syncRefineControls() {
    tabRefinar.disabled = !maskAlpha;
    cleanupToggle.disabled = !maskAlpha;
    undoMask.disabled = !undoStack.length;
    redoMask.disabled = !redoStack.length;
    resetMaskButton.disabled = !lastAlpha;
  }

  function initAiWorker() {
    if (aiWorker) return aiWorker;
    aiWorker = new Worker("./isnet-worker.js");
    aiWorker.onmessage = onAiWorkerMessage;
    aiWorker.onerror = (e) => aiFail("Falha ao iniciar o motor de IA: " + (e.message || "erro no worker"));
    return aiWorker;
  }

  function aiFail(message) {
    aiBusy = false;
    setAiControls();
    aiProgress.hidden = true;
    aiProgressBar.style.width = "0%";
    aiStatus.textContent = message;
    announce(message + " A imagem original foi mantida.");
    if (aiWorker) { aiWorker.terminate(); aiWorker = null; }
  }

  function onAiWorkerMessage(event) {
    const d = event.data;
    if (d.type === "download-progress") {
      aiProgress.hidden = false;
      aiProgressBar.style.width = Math.min(100, (d.loaded / d.total) * 100) + "%";
      aiStatus.textContent = "Baixando modelo ISNet: " + (d.loaded / 1048576).toFixed(1) + " MB de ~44 MB…";
    } else if (d.type === "model-ready") {
      aiStatus.textContent = "Modelo baixado (" + (d.bytes / 1048576).toFixed(1) + " MB). Preparando sessão…";
    } else if (d.type === "session-ready") {
      aiStatus.textContent = "Sessão " + d.provider + " pronta (" + Math.round(d.sessionMs) + " ms). Segmentando…";
    } else if (d.type === "result") {
      lastAlpha = new Uint8ClampedArray(d.alpha);
      createNativeMask();
      aiBusy = false;
      setAiControls();
      aiProgress.hidden = true;
      aiProgressBar.style.width = "0%";
      aiStatus.textContent = "Fundo removido com " + d.provider + " em " + Math.round(d.inferenceMs) + " ms. Refine na aba Refinar.";
      announce("Fundo removido. Use a aba Refinar para ajustar o recorte com o pincel.");
      restoreOriginalButton.hidden = false;
      syncRefineControls();
      selectTab("tabRefinar");
      applyPreview();
    } else if (d.type === "error") {
      if (aiProvider === "webgpu" && !aiRetriedWasm) {
        aiRetriedWasm = true;
        aiBusy = false; // libera a nova tentativa (runAi bloqueia enquanto aiBusy)
        aiStatus.textContent = "WebGPU falhou; tentando WASM…";
        runAi("wasm");
        return;
      }
      aiFail("Falha na remoção (" + d.provider + "): " + d.message);
    }
  }

  function runAi(provider) {
    if (!currentImage || aiBusy) return;
    aiBusy = true;
    aiProvider = provider;
    setAiControls();
    aiProgress.hidden = false;
    aiProgressBar.style.width = "0%";
    aiStatus.textContent = "Preparando imagem para " + provider + "…";
    const canvas = document.createElement("canvas");
    canvas.width = 1024; canvas.height = 1024;
    const context = canvas.getContext("2d", { willReadFrequently: true });
    const scale = Math.min(1024 / currentImage.naturalWidth, 1024 / currentImage.naturalHeight);
    const dw = currentImage.naturalWidth * scale, dh = currentImage.naturalHeight * scale;
    const ox = (1024 - dw) / 2, oy = (1024 - dh) / 2;
    inferenceRect = { x: ox, y: oy, width: dw, height: dh };
    context.fillStyle = "#808080";
    context.fillRect(0, 0, 1024, 1024);
    context.drawImage(currentImage, ox, oy, dw, dh);
    const pixels = context.getImageData(0, 0, 1024, 1024).data;
    const copy = pixels.slice();
    try {
      initAiWorker();
      aiWorker.postMessage({ type: "run", provider, pixels: copy.buffer, width: 1024, height: 1024 }, [copy.buffer]);
    } catch {
      aiFail("Não foi possível iniciar o motor de IA neste navegador.");
    }
  }

  function removeBackground() {
    if (!currentImage || aiBusy) return;
    aiRetriedWasm = false;
    runAi(("gpu" in navigator) ? "webgpu" : "wasm");
  }

  // Limpeza da máscara: mantém o maior componente conexo (a pessoa ou o objeto
  // principal) e os componentes com pelo menos 5% da área dele; apaga fragmentos
  // soltos de fundo e preenche buracos fechados dentro do recorte. Preserva o
  // alfa original dos pixels mantidos e zera por completo os fragmentos removidos.
  // O modelo ISNet foi treinado em fotos; em desenhos e imagens com fundo cheio
  // de objetos ele costuma deixar pedaços soltos — é o que esta limpeza corrige.
  // O corte de detecção é baixo (32) de propósito: o modelo devolve os restos
  // de fundo semitransparentes (alfa entre 30 e 127), e com o corte em 128 só o
  // núcleo do fragmento era apagado, sobrando o contorno como fantasma.
  const CLEANUP_ALPHA_MIN = 32;
  function cleanMask(alpha, w, h) {
    const n = w * h;
    const out = new Uint8ClampedArray(alpha);
    const labels = new Int32Array(n);
    const parent = [0]; // parent[0] = 0 (fundo); rótulos começam em 1
    let nextLabel = 1;
    const find = (x) => {
      let root = x;
      while (parent[root] !== root) root = parent[root];
      while (parent[x] !== root) { const p = parent[x]; parent[x] = root; x = p; }
      return root;
    };
    const union = (a, b) => {
      const ra = find(a), rb = find(b);
      if (ra !== rb) parent[Math.max(ra, rb)] = Math.min(ra, rb);
    };
    // Primeira passada: rótulos provisórios (vizinhos esquerda e acima).
    for (let y = 0; y < h; y++) {
      const row = y * w;
      for (let x = 0; x < w; x++) {
        const i = row + x;
        if (alpha[i] < CLEANUP_ALPHA_MIN) continue;
        const left = x > 0 ? labels[i - 1] : 0;
        const up = y > 0 ? labels[i - w] : 0;
        if (!left && !up) {
          parent.push(nextLabel);
          labels[i] = nextLabel++;
        } else if (left && up) {
          labels[i] = Math.min(left, up);
          if (left !== up) union(left, up);
        } else {
          labels[i] = left || up;
        }
      }
    }
    // Segunda passada: resolve as raízes e conta a área de cada componente.
    const sizes = new Map();
    for (let i = 0; i < n; i++) {
      if (!labels[i]) continue;
      const root = find(labels[i]);
      labels[i] = root;
      sizes.set(root, (sizes.get(root) || 0) + 1);
    }
    if (!sizes.size) return out;
    let largest = 0;
    for (const s of sizes.values()) if (s > largest) largest = s;
    const keepMin = Math.max(1, Math.floor(largest * 0.05));
    const keep = new Set();
    for (const [root, s] of sizes) if (s >= keepMin) keep.add(root);
    const isKept = (i) => labels[i] !== 0 && keep.has(labels[i]);
    // Apaga os fragmentos soltos.
    for (let i = 0; i < n; i++) if (labels[i] && !keep.has(labels[i])) out[i] = 0;
    // Preenche buracos: inunda o fundo a partir das bordas; o que não for
    // alcançado é um buraco fechado dentro do recorte e vira opaco.
    const seen = new Uint8Array(n);
    const stack = [];
    const pushIfBg = (i) => { if (!seen[i] && !isKept(i)) { seen[i] = 1; stack.push(i); } };
    for (let x = 0; x < w; x++) { pushIfBg(x); pushIfBg((h - 1) * w + x); }
    for (let y = 0; y < h; y++) { pushIfBg(y * w); pushIfBg(y * w + w - 1); }
    while (stack.length) {
      const i = stack.pop();
      const x = i % w, y = (i / w) | 0;
      if (x > 0) pushIfBg(i - 1);
      if (x < w - 1) pushIfBg(i + 1);
      if (y > 0) pushIfBg(i - w);
      if (y < h - 1) pushIfBg(i + w);
    }
    for (let i = 0; i < n; i++) if (!seen[i] && !isKept(i)) out[i] = 255;
    return out;
  }

  // Máscara base gerada pela IA: com a limpeza ligada, usa a máscara limpa;
  // desligada, usa a máscara original do modelo, sem alterações.
  function baseMaskAlpha() {
    if (!rawMaskAlpha) return null;
    if (!cleanupToggle.checked) return rawMaskAlpha.slice();
    return cleanMask(rawMaskAlpha, currentImage.naturalWidth, currentImage.naturalHeight);
  }

  // Reescala a máscara de 1024 × 1024 para a resolução nativa da imagem.
  function createNativeMask() {
    const w = currentImage.naturalWidth, h = currentImage.naturalHeight;
    const tmp = document.createElement("canvas");
    tmp.width = 1024; tmp.height = 1024;
    const t = tmp.getContext("2d");
    const data = t.createImageData(1024, 1024);
    for (let i = 0; i < lastAlpha.length; i++) {
      const p = i * 4;
      data.data[p] = data.data[p + 1] = data.data[p + 2] = 255;
      data.data[p + 3] = lastAlpha[i];
    }
    t.putImageData(data, 0, 0);
    const scaled = document.createElement("canvas");
    scaled.width = w; scaled.height = h;
    const s = scaled.getContext("2d", { willReadFrequently: true });
    s.imageSmoothingEnabled = true;
    s.imageSmoothingQuality = "high";
    const r = inferenceRect || { x: 0, y: 0, width: 1024, height: 1024 };
    s.drawImage(tmp, r.x, r.y, r.width, r.height, 0, 0, w, h);
    const pixels = s.getImageData(0, 0, w, h).data;
    rawMaskAlpha = new Uint8ClampedArray(w * h);
    for (let i = 0; i < rawMaskAlpha.length; i++) rawMaskAlpha[i] = pixels[i * 4 + 3];
    maskAlpha = baseMaskAlpha();
    originalMaskAlpha = maskAlpha.slice();
    undoStack = []; redoStack = [];
  }

  function clearMaskState() {
    maskAlpha = null; originalMaskAlpha = null; rawMaskAlpha = null; lastAlpha = null; inferenceRect = null;
    undoStack = []; redoStack = [];
    restoreOriginalButton.hidden = true;
    aiProgress.hidden = true;
    aiProgressBar.style.width = "0%";
    aiStatus.textContent = AI_STATUS_DEFAULT;
    syncRefineControls();
    if (tabRefinar.classList.contains("selected")) selectTab("tabFundo");
  }

  function restoreOriginal() {
    if (!maskAlpha) return;
    clearMaskState();
    applyPreview();
    announce("Imagem original restaurada.");
  }

  // ---------- IA: pincel de refinamento ----------

  function saveUndo() {
    if (!maskAlpha) return;
    undoStack.push(maskAlpha.slice());
    if (undoStack.length > 8) undoStack.shift();
    redoStack = [];
    syncRefineControls();
  }

  function restoreMask(arr) {
    maskAlpha = arr.slice();
    applyPreview();
    syncRefineControls();
  }

  function undoMaskEdit() {
    if (!undoStack.length) return;
    redoStack.push(maskAlpha.slice());
    restoreMask(undoStack.pop());
  }

  function redoMaskEdit() {
    if (!redoStack.length) return;
    undoStack.push(maskAlpha.slice());
    restoreMask(redoStack.pop());
  }

  function pointFromEvent(e) {
    const r = preview.getBoundingClientRect();
    if (!r.width || !r.height) return { x: 0, y: 0 };
    const sx = preview.width / r.width, sy = preview.height / r.height;
    return {
      x: clamp((e.clientX - r.left) * sx, 0, preview.width),
      y: clamp((e.clientY - r.top) * sy, 0, preview.height),
    };
  }

  function ensureBrushCursor() {
    if (brushCursor) return;
    brushCursor = document.createElement("div");
    brushCursor.className = "brush-cursor";
    brushCursor.setAttribute("aria-hidden", "true");
    brushCursor.hidden = true;
    document.body.appendChild(brushCursor);
  }

  function updateBrushCursor(e) {
    ensureBrushCursor();
    if (!isRefineTabActive() || !maskAlpha) { brushCursor.hidden = true; return; }
    if (e) {
      const r = preview.getBoundingClientRect();
      if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom) {
        brushCursorPosition = null; brushCursor.hidden = true; return;
      }
      brushCursorPosition = { x: e.clientX, y: e.clientY };
    }
    if (!brushCursorPosition) { brushCursor.hidden = true; return; }
    const r = preview.getBoundingClientRect();
    const scaleX = r.width / preview.width, scaleY = r.height / preview.height;
    const diameter = Number(brushSizeRange.value) * (scaleX + scaleY) / 2;
    brushCursor.style.left = brushCursorPosition.x + "px";
    brushCursor.style.top = brushCursorPosition.y + "px";
    brushCursor.style.width = diameter + "px";
    brushCursor.style.height = diameter + "px";
    brushCursor.dataset.tool = brushTool;
    brushCursor.hidden = false;
  }

  function dab(x, y) {
    const size = Number(brushSizeRange.value), radius = size / 2;
    const hard = 0.7, force = 1;
    const w = currentImage.naturalWidth, h = currentImage.naturalHeight;
    const minX = clamp(Math.floor(x - radius), 0, w - 1), maxX = clamp(Math.ceil(x + radius), 0, w - 1);
    const minY = clamp(Math.floor(y - radius), 0, h - 1), maxY = clamp(Math.ceil(y + radius), 0, h - 1);
    const target = brushTool === "restore" ? 255 : 0;
    for (let py = minY; py <= maxY; py++) {
      for (let px = minX; px <= maxX; px++) {
        const dist = Math.hypot(px + 0.5 - x, py + 0.5 - y);
        if (dist > radius) continue;
        const t = dist / radius;
        const edge = t <= hard ? 1 : hard >= 0.999 ? 1 : 1 - (t - hard) / (1 - hard);
        const smooth = edge * edge * (3 - 2 * edge);
        const amount = force * smooth;
        const idx = py * w + px;
        maskAlpha[idx] = Math.round(maskAlpha[idx] + (target - maskAlpha[idx]) * amount);
      }
    }
  }

  function strokeTo(p) {
    if (!brushLastPoint) { dab(p.x, p.y); brushLastPoint = p; return; }
    const dx = p.x - brushLastPoint.x, dy = p.y - brushLastPoint.y;
    const dist = Math.hypot(dx, dy);
    const step = Math.max(1, Number(brushSizeRange.value) * 0.18);
    const n = Math.ceil(dist / step);
    for (let i = 1; i <= n; i++) dab(brushLastPoint.x + (dx * i) / n, brushLastPoint.y + (dy * i) / n);
    brushLastPoint = p;
  }

  function endStroke() {
    if (!brushDrawing) return;
    brushDrawing = false;
    brushLastPoint = null;
    if (brushStrokeChanged) applyPreview();
    brushStrokeChanged = false;
  }

  preview.addEventListener("pointerdown", (e) => {
    if (!maskAlpha || !isRefineTabActive() || (e.button !== 0 && e.pointerType === "mouse")) return;
    e.preventDefault();
    try { preview.setPointerCapture(e.pointerId); } catch { /* sem captura */ }
    brushCursorPosition = { x: e.clientX, y: e.clientY };
    saveUndo();
    brushDrawing = true;
    brushStrokeChanged = true;
    brushLastPoint = null;
    updateBrushCursor();
    strokeTo(pointFromEvent(e));
    renderPreview();
  });
  preview.addEventListener("pointermove", (e) => {
    updateBrushCursor(e);
    if (!brushDrawing) return;
    strokeTo(pointFromEvent(e));
    renderPreview();
  });
  preview.addEventListener("pointerleave", () => {
    if (!brushDrawing) { brushCursorPosition = null; updateBrushCursor(); }
  });
  preview.addEventListener("pointerup", (e) => { endStroke(); updateBrushCursor(e); });
  preview.addEventListener("pointercancel", endStroke);
  preview.addEventListener("lostpointercapture", endStroke);

  function setBrushTool(tool) {
    brushTool = tool;
    brushRemove.classList.toggle("selected", tool === "remove");
    brushRestore.classList.toggle("selected", tool === "restore");
    brushRemove.setAttribute("aria-pressed", String(tool === "remove"));
    brushRestore.setAttribute("aria-pressed", String(tool === "restore"));
    updateBrushCursor();
  }
  brushRemove.addEventListener("click", () => setBrushTool("remove"));
  brushRestore.addEventListener("click", () => setBrushTool("restore"));
  brushSizeRange.addEventListener("input", () => {
    brushSizeValue.textContent = brushSizeRange.value + " px";
    updateBrushCursor();
  });
  maskThresholdRange.addEventListener("input", () => {
    maskThresholdValue.textContent = maskThresholdRange.value;
    if (maskAlpha) renderPreview();
  });
  edgeSoftnessRange.addEventListener("input", () => {
    edgeSoftnessValue.textContent = edgeSoftnessRange.value + " px";
    if (maskAlpha) renderPreview();
  });
  cleanupToggle.addEventListener("change", () => {
    if (!rawMaskAlpha) return;
    saveUndo(); // trocar a limpeza apaga as edições do pincel, como redefinir
    maskAlpha = baseMaskAlpha();
    originalMaskAlpha = maskAlpha.slice();
    applyPreview();
    syncRefineControls();
    announce(cleanupToggle.checked
      ? "Fragmentos soltos removidos da máscara."
      : "Máscara original da IA restaurada. As edições do pincel foram apagadas.");
  });
  undoMask.addEventListener("click", undoMaskEdit);
  redoMask.addEventListener("click", redoMaskEdit);
  resetMaskButton.addEventListener("click", () => {
    if (!lastAlpha || !confirm("Restaurar a máscara original gerada pelo ISNet?")) return;
    saveUndo();
    maskAlpha = originalMaskAlpha.slice();
    applyPreview();
    syncRefineControls();
  });
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && brushCursor && !brushCursor.hidden) { brushCursor.hidden = true; return; }
    const mod = e.ctrlKey || e.metaKey;
    if (!mod || e.altKey || !maskAlpha) return;
    const el = e.target, tag = el && el.tagName ? el.tagName.toLowerCase() : "";
    const type = el && el.type ? el.type.toLowerCase() : "";
    const textEntry = tag === "textarea"
      || (tag === "input" && ["text", "search", "url", "email", "password", "tel"].includes(type))
      || (el && el.isContentEditable);
    if (textEntry) return;
    const key = e.key.toLowerCase();
    if (key === "z") { e.preventDefault(); if (e.shiftKey) redoMaskEdit(); else undoMaskEdit(); }
    else if (key === "y") { e.preventDefault(); redoMaskEdit(); }
  }, true);

  // ---------- carregar / limpar ----------

  function clearImage() {
    if (currentUrl) URL.revokeObjectURL(currentUrl);
    currentUrl = null; currentFile = null; currentImage = null;
    clearMaskState();
    preview.width = 0; preview.height = 0;
    preview.classList.add("hidden"); emptyState.classList.remove("hidden");
    preview.style.transform = "";
    $("imageDimensions").textContent = "Nenhuma imagem"; $("fileName").textContent = "Nenhum arquivo carregado";
    clearButton.disabled = true; exportButton.disabled = true; copyButton.disabled = true;
    zoom = 1; applyPreview(); setAiControls();
    $("exportNote").textContent = "Carregue uma imagem para habilitar a exportação.";
    announce("Imagem removida da área de trabalho."); fileInput.value = "";
  }

  function loadFile(file) {
    if (!file) return;
    const supported = ["image/jpeg", "image/png", "image/webp", "image/avif"];
    if (!supported.includes(file.type)) { announce("Formato inválido. Use JPG, PNG, WebP ou AVIF."); return; }
    if (currentUrl) URL.revokeObjectURL(currentUrl);
    currentFile = file; currentUrl = URL.createObjectURL(file);
    const image = new Image();
    image.onload = () => {
      currentImage = image;
      clearMaskState();
      preview.classList.remove("hidden"); emptyState.classList.add("hidden");
      $("imageDimensions").textContent = image.naturalWidth + " × " + image.naturalHeight + " px";
      $("fileName").textContent = file.name; clearButton.disabled = false; exportButton.disabled = false; copyButton.disabled = false;
      zoom = 1; applyPreview(); setAiControls();
      $("exportNote").textContent = "Exportação local com o fundo, os ajustes e o recorte escolhidos.";
      announce("Imagem carregada localmente. Nenhum arquivo foi enviado.");
    };
    image.onerror = () => { URL.revokeObjectURL(currentUrl); currentUrl = null; currentFile = null; announce("Não foi possível abrir esta imagem."); };
    image.src = currentUrl;
  }

  // ---------- exportação ----------

  function paintBackground(context, width, height) {
    if (exportFormat === "jpg" && background.kind === "transparent") {
      context.fillStyle = "#ffffff"; context.fillRect(0, 0, width, height);
      return;
    }
    if (background.kind === "color") {
      context.fillStyle = background.value; context.fillRect(0, 0, width, height);
      return;
    }
    if (background.kind === "gradient") {
      const gradient = GRADIENTS[background.value];
      const angle = (gradient.angle * Math.PI) / 180;
      const x = Math.cos(angle), y = Math.sin(angle);
      const fill = context.createLinearGradient(width * (0.5 - x / 2), height * (0.5 - y / 2), width * (0.5 + x / 2), height * (0.5 + y / 2));
      gradient.stops.forEach(([at, color]) => fill.addColorStop(at, color));
      context.fillStyle = fill; context.fillRect(0, 0, width, height);
    }
  }

  function buildExportCanvas() {
    if (!currentImage) return null;
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(currentImage.naturalWidth * exportScale));
    canvas.height = Math.max(1, Math.round(currentImage.naturalHeight * exportScale));
    const context = canvas.getContext("2d");
    if (!context) return null;
    paintBackground(context, canvas.width, canvas.height);
    if (maskAlpha) {
      const cutout = document.createElement("canvas");
      drawCutout(cutout);
      context.drawImage(cutout, 0, 0, canvas.width, canvas.height);
    } else {
      if ("filter" in context && adjustmentsChanged()) context.filter = filterString();
      context.drawImage(currentImage, 0, 0, canvas.width, canvas.height);
    }
    return canvas;
  }

  function downloadBlob(blob, extension) {
    const url = URL.createObjectURL(blob), link = document.createElement("a");
    link.href = url; link.download = `${baseName()}-clearcut.${extension}`;
    document.body.appendChild(link); link.click(); link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  function exportImage() {
    if (!currentImage || !currentFile) return;
    const canvas = buildExportCanvas();
    if (!canvas) { announce("Seu navegador não disponibilizou o Canvas para exportação."); return; }
    const mime = exportFormat === "jpg" ? "image/jpeg" : "image/png";
    const quality = exportFormat === "jpg" ? 0.92 : undefined;
    canvas.toBlob((blob) => {
      if (!blob) { announce("Falha ao gerar o arquivo de exportação."); return; }
      downloadBlob(blob, exportFormat);
      announce(exportFormat.toUpperCase() + " exportado no seu dispositivo." + (maskAlpha ? " Fundo removido aplicado." : ""));
    }, mime, quality);
  }

  async function copyImage() {
    if (!currentImage) return;
    if (!navigator.clipboard?.write || !window.ClipboardItem) {
      announce("Seu navegador não permite copiar imagens para a área de transferência.");
      return;
    }
    const canvas = buildExportCanvas();
    if (!canvas) { announce("Seu navegador não disponibilizou o Canvas para copiar a imagem."); return; }
    canvas.toBlob(async (blob) => {
      if (!blob) { announce("Falha ao gerar a imagem para copiar."); return; }
      try {
        await navigator.clipboard.write([new ClipboardItem({ "image/png": blob })]);
        announce("Imagem copiada como PNG. Cole onde quiser.");
      } catch {
        announce("Não foi possível copiar. O navegador pode ter bloqueado o acesso à área de transferência.");
      }
    }, "image/png");
  }

  // ---------- eventos ----------

  chooseButton.addEventListener("click", openPicker);
  dropZone.addEventListener("click", (event) => { if (!event.target.closest("button") && !currentFile) openPicker(); });
  dropZone.addEventListener("keydown", (event) => {
    if ((event.key === "Enter" || event.key === " ") && !currentFile) { event.preventDefault(); openPicker(); }
  });
  fileInput.addEventListener("change", () => loadFile(fileInput.files?.[0]));
  clearButton.addEventListener("click", clearImage);
  ["dragenter", "dragover"].forEach((name) => dropZone.addEventListener(name, (event) => {
    event.preventDefault(); dropZone.classList.add("drag-over");
  }));
  ["dragleave", "drop"].forEach((name) => dropZone.addEventListener(name, (event) => {
    event.preventDefault(); dropZone.classList.remove("drag-over");
  }));
  dropZone.addEventListener("drop", (event) => { const file = event.dataTransfer?.files?.[0]; if (file) loadFile(file); });

  removeBackgroundButton.addEventListener("click", removeBackground);
  restoreOriginalButton.addEventListener("click", restoreOriginal);

  document.querySelectorAll(".swatch[data-bg]").forEach((button) => {
    button.addEventListener("click", () => {
      const value = button.dataset.bg;
      if (value === "transparent") setBackground("transparent", null);
      else if (value.startsWith("gradient:")) setBackground("gradient", value.slice("gradient:".length));
      else setBackground("color", value);
    });
  });
  bgCustom.addEventListener("input", () => setBackground("color", bgCustom.value));

  const sliders = [
    ["brightness", $("brightnessRange"), $("brightnessValue")],
    ["contrast", $("contrastRange"), $("contrastValue")],
    ["saturation", $("saturationRange"), $("saturationValue")],
  ];
  sliders.forEach(([key, input, label]) => {
    input.addEventListener("input", () => {
      adjustments[key] = Number(input.value);
      label.textContent = `${input.value}%`;
      applyPreview();
    });
  });
  resetAdjustments.addEventListener("click", () => {
    adjustments = { ...DEFAULT_ADJUSTMENTS };
    sliders.forEach(([key, input, label]) => { input.value = String(DEFAULT_ADJUSTMENTS[key]); label.textContent = "100%"; });
    applyPreview();
    announce("Ajustes redefinidos.");
  });

  zoomOut.addEventListener("click", () => setZoom(zoom - ZOOM_STEP));
  zoomIn.addEventListener("click", () => setZoom(zoom + ZOOM_STEP));
  zoomFit.addEventListener("click", () => setZoom(1));

  const tabPairs = [
    ["tabFundo", "panelFundo"],
    ["tabAjustes", "panelAjustes"],
    ["tabRefinar", "panelRefinar"],
    ["tabExportar", "panelExportar"],
  ];
  function selectTab(activeId) {
    tabPairs.forEach(([tabId, panelId]) => {
      const active = tabId === activeId;
      $(tabId).classList.toggle("selected", active);
      $(tabId).setAttribute("aria-selected", String(active));
      $(panelId).classList.toggle("hidden", !active);
    });
    preview.style.cursor = activeId === "tabRefinar" && maskAlpha ? "none" : "";
    if (activeId !== "tabRefinar" && brushCursor) brushCursor.hidden = true;
  }
  tabPairs.forEach(([tabId]) => $(tabId).addEventListener("click", () => selectTab(tabId)));

  $("formatPng").addEventListener("click", () => setFormat("png"));
  $("formatJpg").addEventListener("click", () => setFormat("jpg"));
  function setFormat(format) {
    exportFormat = format;
    $("formatPng").classList.toggle("selected", format === "png");
    $("formatJpg").classList.toggle("selected", format === "jpg");
    $("formatPng").setAttribute("aria-pressed", String(format === "png"));
    $("formatJpg").setAttribute("aria-pressed", String(format === "jpg"));
  }
  $("exportSize").addEventListener("change", (event) => { exportScale = Number(event.target.value); });

  exportButton.addEventListener("click", exportImage);
  copyButton.addEventListener("click", copyImage);
  window.addEventListener("beforeunload", () => {
    if (currentUrl) URL.revokeObjectURL(currentUrl);
    if (aiWorker) aiWorker.terminate();
  });

  applyBackground();
  applyPreview();
  setAiControls();
  syncRefineControls();
})();
