(() => {
  "use strict";
  const $ = (id) => document.getElementById(id);
  const imageInput = $("imageInput"), runWebGpu = $("runWebGpu"), runWasm = $("runWasm");
  const downloadPng = $("downloadPng"), statusEl = $("status"), progressEl = $("progress");
  const fileInfo = $("fileInfo"), originalPreview = $("originalPreview"), resultCanvas = $("resultCanvas");
  const downloadMetric = $("downloadMetric"), sessionMetric = $("sessionMetric");
  const inferenceMetric = $("inferenceMetric"), memoryMetric = $("memoryMetric"), logEl = $("log");

  let currentImage = null, currentFile = null, currentUrl = null;
  let worker = null, busy = false;
  let lastAlpha = null, lastSize = 0, lastProvider = null;

  const fmtMB = (b) => (b / 1048576).toFixed(1) + " MB";
  const fmtMs = (ms) => Math.round(ms) + " ms";
  const log = (msg) => { logEl.textContent += "\n" + msg; logEl.scrollTop = logEl.scrollHeight; };
  const setStatus = (msg) => { statusEl.textContent = msg; };
  const setBusy = (v) => {
    busy = v;
    runWebGpu.disabled = v || !currentImage || !("gpu" in navigator);
    runWasm.disabled = v || !currentImage;
    downloadPng.disabled = v || !lastAlpha;
  };
  const memoryText = (estimated) => {
    const m = performance.memory;
    if (m && m.usedJSHeapSize) return fmtMB(m.usedJSHeapSize) + " (heap JS)";
    return fmtMB(estimated) + " (estimativa)";
  };

  function initWorker() {
    if (worker) return worker;
    worker = new Worker("./birefnet-worker.js");
    worker.onmessage = onWorkerMessage;
    worker.onerror = (e) => fail("Falha ao iniciar o motor BiRefNet: " + (e.message || "erro no worker"));
    return worker;
  }

  function fail(message) {
    busy = false;
    setBusy(false);
    progressEl.style.width = "0%";
    setStatus(message);
    log("ERRO: " + message);
    if (worker) { worker.terminate(); worker = null; }
  }

  function onWorkerMessage(event) {
    const d = event.data;
    if (d.type === "download-progress") {
      progressEl.style.width = Math.min(100, (d.loaded / d.total) * 100) + "%";
      setStatus("Baixando modelo BiRefNet (" + lastProvider + "): " + fmtMB(d.loaded) + " de ~" + fmtMB(d.total) + "…");
    } else if (d.type === "model-ready") {
      downloadMetric.textContent = fmtMB(d.bytes) + " (" + fmtMs(d.downloadMs) + ")";
      setStatus("Modelo baixado (" + fmtMB(d.bytes) + "). Preparando sessão…");
      log("modelo baixado: " + fmtMB(d.bytes) + " em " + fmtMs(d.downloadMs));
    } else if (d.type === "session-ready") {
      sessionMetric.textContent = fmtMs(d.sessionMs);
      setStatus("Sessão " + d.provider + " pronta (" + fmtMs(d.sessionMs) + "). Segmentando…");
      log("sessão " + d.provider + " pronta em " + fmtMs(d.sessionMs) + "; entradas: " + d.inputNames + "; saídas: " + d.outputNames);
    } else if (d.type === "result") {
      lastAlpha = new Uint8ClampedArray(d.alpha);
      lastSize = d.width;
      busy = false;
      setBusy(false);
      progressEl.style.width = "0%";
      inferenceMetric.textContent = fmtMs(d.inferenceMs);
      memoryMetric.textContent = memoryText(d.estimatedBufferBytes);
      setStatus("Fundo removido com " + d.provider + " em " + fmtMs(d.inferenceMs) + ".");
      log("inferência " + d.provider + ": " + fmtMs(d.inferenceMs) + "; matte sigmoid min=" + d.min.toFixed(3) + " max=" + d.max.toFixed(3) + "; memória estimada " + fmtMB(d.estimatedBufferBytes));
      renderResult();
      downloadPng.disabled = false;
    } else if (d.type === "error") {
      fail("Falha na remoção (" + d.provider + "): " + d.message);
    }
  }

  function renderResult() {
    if (!currentImage || !lastAlpha) return;
    const w = currentImage.naturalWidth, h = currentImage.naturalHeight;
    resultCanvas.width = w; resultCanvas.height = h;
    const tmp = document.createElement("canvas");
    tmp.width = lastSize; tmp.height = lastSize;
    const t = tmp.getContext("2d");
    const data = t.createImageData(lastSize, lastSize);
    for (let i = 0; i < lastAlpha.length; i++) {
      const p = i * 4;
      data.data[p] = data.data[p + 1] = data.data[p + 2] = 255;
      data.data[p + 3] = lastAlpha[i];
    }
    t.putImageData(data, 0, 0);
    const mask = document.createElement("canvas");
    mask.width = w; mask.height = h;
    const m = mask.getContext("2d");
    m.imageSmoothingEnabled = true;
    m.imageSmoothingQuality = "high";
    m.drawImage(tmp, 0, 0, w, h);
    const ctx = resultCanvas.getContext("2d");
    ctx.clearRect(0, 0, w, h);
    ctx.drawImage(currentImage, 0, 0, w, h);
    ctx.globalCompositeOperation = "destination-in";
    ctx.drawImage(mask, 0, 0);
    ctx.globalCompositeOperation = "source-over";
  }

  function run(provider) {
    if (!currentImage || busy) return;
    lastProvider = provider;
    const size = provider === "webgpu" ? 768 : 512;
    busy = true;
    setBusy(true);
    progressEl.style.width = "0%";
    setStatus("Preparando imagem para " + provider + " (" + size + "×" + size + ")…");
    const canvas = document.createElement("canvas");
    canvas.width = size; canvas.height = size;
    const ctx = canvas.getContext("2d", { willReadFrequently: true });
    // O BiRefNet recebe a imagem redimensionada para S×S, sem preservar a
    // proporção; a máscara volta ao tamanho original em renderResult().
    ctx.drawImage(currentImage, 0, 0, size, size);
    const pixels = ctx.getImageData(0, 0, size, size).data;
    const copy = pixels.slice();
    try {
      initWorker();
      worker.postMessage({ type: "run", provider, pixels: copy.buffer, width: size, height: size }, [copy.buffer]);
    } catch {
      fail("Não foi possível iniciar o motor BiRefNet neste navegador.");
    }
  }

  function loadFile(file) {
    if (!file) return;
    const supported = ["image/jpeg", "image/png", "image/webp", "image/avif"];
    if (!supported.includes(file.type)) { setStatus("Formato inválido. Use JPG, PNG, WebP ou AVIF."); return; }
    if (currentUrl) URL.revokeObjectURL(currentUrl);
    currentFile = file; currentUrl = URL.createObjectURL(file);
    const image = new Image();
    image.onload = () => {
      currentImage = image;
      lastAlpha = null; lastSize = 0;
      originalPreview.src = currentUrl;
      fileInfo.textContent = file.name + " — " + image.naturalWidth + " × " + image.naturalHeight + " px";
      downloadMetric.textContent = "—"; sessionMetric.textContent = "—";
      inferenceMetric.textContent = "—"; memoryMetric.textContent = "—";
      resultCanvas.width = 0; resultCanvas.height = 0;
      setStatus("Imagem carregada. Escolha WebGPU (768) ou WASM (512) para testar.");
      log("imagem carregada: " + file.name + " (" + image.naturalWidth + "×" + image.naturalHeight + ")");
      setBusy(false);
    };
    image.onerror = () => { URL.revokeObjectURL(currentUrl); currentUrl = null; currentFile = null; setStatus("Não foi possível abrir esta imagem."); };
    image.src = currentUrl;
  }

  imageInput.addEventListener("change", () => loadFile(imageInput.files?.[0]));
  runWebGpu.addEventListener("click", () => run("webgpu"));
  runWasm.addEventListener("click", () => run("wasm"));
  downloadPng.addEventListener("click", () => {
    if (!lastAlpha) return;
    resultCanvas.toBlob((blob) => {
      if (!blob) { setStatus("Falha ao gerar o PNG."); return; }
      const url = URL.createObjectURL(blob), link = document.createElement("a");
      link.href = url;
      link.download = (currentFile?.name || "imagem").replace(/\.[^.]+$/, "") + "-birefnet.png";
      document.body.appendChild(link); link.click(); link.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      setStatus("PNG transparente exportado.");
    }, "image/png");
  });
  window.addEventListener("beforeunload", () => {
    if (currentUrl) URL.revokeObjectURL(currentUrl);
    if (worker) worker.terminate();
  });
  if (!("gpu" in navigator)) runWebGpu.title = "WebGPU não disponível neste navegador";
  setBusy(false);
})();
