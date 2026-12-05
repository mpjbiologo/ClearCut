"use strict";
importScripts("https://cdn.jsdelivr.net/npm/onnxruntime-web@1.22.0/dist/ort.min.js");

// O runtime foi carregado por CDN, portanto seus artefatos WASM também
// precisam apontar explicitamente para a mesma versão/build.
const ORT_DIST = "https://cdn.jsdelivr.net/npm/onnxruntime-web@1.22.0/dist/";
ort.env.wasm.wasmPaths = {
  mjs: ORT_DIST + "ort-wasm-simd-threaded.jsep.mjs",
  wasm: ORT_DIST + "ort-wasm-simd-threaded.jsep.wasm"
};
// Um único thread evita depender de SharedArrayBuffer/COOP/COEP no Pages.
ort.env.wasm.numThreads = 1;

// BiRefNet Lite Web (clevr-tools/birefnet-lite-web), revisão fixada.
// Licença MIT (a mesma do BiRefNet original). Pesos sem alterações, exportados
// para rodar no navegador com ONNX Runtime Web (WebGPU ou WASM).
// ATENÇÃO: a validação de hash SHA-256 dos pesos ainda está pendente — o
// manifesto de hashes do projeto clevr.tools não foi localizado (o link do
// repositório na página do modelo retorna 404). A revisão fixada no Hugging
// Face é a âncora de integridade por enquanto; ver docs/MODEL-RESEARCH.md.
const MODEL_REVISION = "f01535dcce4c28a8688ee631ca15719b779b3f86";
const MODEL_BASE = "https://huggingface.co/clevr-tools/birefnet-lite-web/resolve/" + MODEL_REVISION + "/";
const VARIANTS = {
  webgpu: { file: "birefnet_lite_768_fp16w.onnx", size: 768, bytes: 104329641 },
  wasm: { file: "birefnet_lite_512_fp16w.onnx", size: 512, bytes: 101066931 },
};
// Normalização ImageNet (média/desvio por canal), conforme a documentação do modelo.
const MEAN = [0.485, 0.456, 0.406];
const STD = [0.229, 0.224, 0.225];

let sessions = new Map(), modelBuffers = new Map();
const send = (type, data={}, transfer=[]) => self.postMessage({type,...data}, transfer);
async function getModel(provider) {
  if (modelBuffers.has(provider)) return modelBuffers.get(provider);
  const variant = VARIANTS[provider];
  const started = performance.now();
  send("download-progress", { loaded: 0, total: variant.bytes });
  const response = await fetch(MODEL_BASE + variant.file);
  if (!response.ok) throw new Error("Falha ao baixar o modelo BiRefNet: " + variant.file + " (" + response.status + ")");
  const buffer = await response.arrayBuffer();
  send("download-progress", { loaded: buffer.byteLength, total: variant.bytes });
  modelBuffers.set(provider, buffer);
  send("model-ready", { bytes: buffer.byteLength, downloadMs: performance.now() - started });
  return buffer;
}
async function getSession(provider) {
  if (sessions.has(provider)) return sessions.get(provider);
  const buffer = await getModel(provider);
  const started = performance.now();
  const session = await ort.InferenceSession.create(buffer, { executionProviders: [provider], graphOptimizationLevel: "all" });
  sessions.set(provider, session);
  send("session-ready", { provider, sessionMs: performance.now() - started, inputNames: session.inputNames, outputNames: session.outputNames });
  return session;
}
self.onmessage = async (event) => {
  const { type, provider, pixels, width, height } = event.data || {};
  if (type !== "run") return;
  try {
    if (provider === "webgpu" && !("gpu" in self.navigator)) throw new Error("WebGPU não está disponível neste navegador/worker. Use o teste WASM.");
    const variant = VARIANTS[provider];
    if (!variant) throw new Error("Provedor desconhecido: " + provider);
    const session = await getSession(provider);
    const size = variant.size, count = size * size;
    const input = new Float32Array(3 * count);
    const source = new Uint8ClampedArray(pixels);
    for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
      const sx = Math.min(width - 1, Math.floor(x * width / size)), sy = Math.min(height - 1, Math.floor(y * height / size));
      const si = (sy * width + sx) * 4, di = y * size + x;
      input[di] = (source[si] / 255 - MEAN[0]) / STD[0];
      input[count + di] = (source[si + 1] / 255 - MEAN[1]) / STD[1];
      input[2 * count + di] = (source[si + 2] / 255 - MEAN[2]) / STD[2];
    }
    const started = performance.now();
    const outputs = await session.run({ input_image: new ort.Tensor("float32", input, [1, 3, size, size]) });
    const inferenceMs = performance.now() - started;
    const output = outputs.output_image;
    if (!output || !output.data || output.data.length !== count) throw new Error("Formato de saída inesperado do BiRefNet.");
    // A saída são logits: sigmoid converte em matte 0..1, sem esticar mínimo/máximo.
    // Isso difere do ISNet, que normaliza min-max — aqui o fundo confiante fica ~0.
    const alpha = new Uint8ClampedArray(count);
    let min = Infinity, max = -Infinity;
    for (let i = 0; i < count; i++) {
      const v = 1 / (1 + Math.exp(-Number(output.data[i])));
      if (v < min) min = v;
      if (v > max) max = v;
      alpha[i] = Math.round(Math.max(0, Math.min(1, v)) * 255);
    }
    const modelBytes = modelBuffers.get(provider).byteLength;
    send("result", { provider, width: size, height: size, alpha: alpha.buffer, inferenceMs, modelBytes, estimatedBufferBytes: modelBytes + input.byteLength + output.data.byteLength + alpha.byteLength, min, max }, [alpha.buffer]);
  } catch (error) {
    send("error", { provider, message: error && error.message ? error.message : String(error) });
  }
};
