(() => {
  "use strict";
  const $ = (id) => document.getElementById(id);
  const fileInput = $("fileInput"), dropZone = $("dropZone"), preview = $("sourcePreview");
  const emptyState = $("emptyState"), chooseButton = $("chooseButton"), clearButton = $("clearButton");
  const exportButton = $("exportButton"), copyButton = $("copyButton"), statusMessage = $("statusMessage");
  const zoomOut = $("zoomOut"), zoomIn = $("zoomIn"), zoomFit = $("zoomFit"), zoomValue = $("zoomValue");
  const resetAdjustments = $("resetAdjustments"), bgCustom = $("bgCustom");

  const GRADIENTS = {
    sunset: { angle: 135, stops: [[0, "#ff9a56"], [1, "#ff6b95"]] },
    ocean: { angle: 135, stops: [[0, "#43cea2"], [1, "#185a9d"]] },
    violet: { angle: 135, stops: [[0, "#8e2de2"], [1, "#4a00e0"]] },
  };
  const DEFAULT_ADJUSTMENTS = { brightness: 100, contrast: 100, saturation: 100 };
  const ZOOM_MIN = 0.5, ZOOM_MAX = 2, ZOOM_STEP = 0.25;

  let currentFile = null, currentUrl = null, currentImage = null;
  let background = { kind: "transparent", value: null }; // transparent | color | gradient
  let adjustments = { ...DEFAULT_ADJUSTMENTS };
  let zoom = 1;
  let exportFormat = "png"; // png | jpg
  let exportScale = 1;

  const announce = (message) => { statusMessage.textContent = message; };
  const openPicker = () => fileInput.click();
  const baseName = () => (currentFile?.name || "imagem").replace(/\.[^.]+$/, "") || "imagem";
  const filterString = () =>
    `brightness(${adjustments.brightness}%) contrast(${adjustments.contrast}%) saturate(${adjustments.saturation}%)`;
  const adjustmentsChanged = () =>
    adjustments.brightness !== 100 || adjustments.contrast !== 100 || adjustments.saturation !== 100;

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

  function applyPreview() {
    preview.style.filter = adjustmentsChanged() ? filterString() : "";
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

  // ---------- carregar / limpar ----------

  function clearImage() {
    if (currentUrl) URL.revokeObjectURL(currentUrl);
    currentUrl = null; currentFile = null; currentImage = null;
    preview.removeAttribute("src"); preview.classList.add("hidden"); emptyState.classList.remove("hidden");
    preview.style.filter = ""; preview.style.transform = "";
    $("imageDimensions").textContent = "Nenhuma imagem"; $("fileName").textContent = "Nenhum arquivo carregado";
    clearButton.disabled = true; exportButton.disabled = true; copyButton.disabled = true;
    zoom = 1; applyPreview();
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
      currentImage = image; preview.src = currentUrl; preview.classList.remove("hidden"); emptyState.classList.add("hidden");
      $("imageDimensions").textContent = image.naturalWidth + " × " + image.naturalHeight + " px";
      $("fileName").textContent = file.name; clearButton.disabled = false; exportButton.disabled = false; copyButton.disabled = false;
      zoom = 1; applyPreview();
      $("exportNote").textContent = "Exportação local com o fundo e os ajustes escolhidos. A remoção por IA será adicionada na próxima etapa.";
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
    if ("filter" in context && adjustmentsChanged()) context.filter = filterString();
    context.drawImage(currentImage, 0, 0, canvas.width, canvas.height);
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
      announce(`${exportFormat.toUpperCase()} exportado no seu dispositivo. Nesta versão, o fundo original é preservado.`);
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
    ["tabExportar", "panelExportar"],
  ];
  function selectTab(activeId) {
    tabPairs.forEach(([tabId, panelId]) => {
      const active = tabId === activeId;
      $(tabId).classList.toggle("selected", active);
      $(tabId).setAttribute("aria-selected", String(active));
      $(panelId).classList.toggle("hidden", !active);
    });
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
  window.addEventListener("beforeunload", () => { if (currentUrl) URL.revokeObjectURL(currentUrl); });

  applyBackground();
  applyPreview();
})();
