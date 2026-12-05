# Laboratório ISNet int8 — protocolo de validação

Status: integrado ao editor principal em 2026-12-05 (PR #13). Os portões abaixo registram o que foi validado e o que segue aberto — a integração não significa que todos foram concluídos.

Portões concluídos na integração:
- Execução em Worker sem bloquear a interface.
- Pré-processamento com preservação de proporção (letterbox 1024 × 1024 com preenchimento cinza) — o documento antigo descrevia o protótipo inicial sem essa preservação; o código do laboratório já a implementa.
- CORS e revisão imutável verificados para os arquivos do modelo (`cda7d26`) e do runtime (ONNX Runtime Web 1.22.0 via jsDelivr).
- Download sob demanda com progresso e comportamento de falha definido (a imagem original é mantida e o erro é informado).
- Licença Apache-2.0 do modelo registrada; nenhuma imagem do usuário é transmitida.

Portões que seguem abertos:
- [ ] Hash SHA-256 dos três fragmentos publicado e validado em tempo de execução.
- [ ] Cache persistente dos pesos (hoje o modelo é baixado de novo a cada visita) e comportamento offline.
- [ ] Matriz de qualidade completa (pessoas, cabelo, animais, produtos, vidro, fundos complexos) com amostras de referência.
- [ ] Testes de desempenho e memória em Chrome, Edge e Firefox, desktop e dispositivos móveis com pouca RAM.

## Modelo e dependências

- Modelo: [chenjindu/isnet-web](https://huggingface.co/chenjindu/isnet-web)
- Revisão fixada no protótipo: `cda7d26`
- Arquivos: `isnet-w8.part00`, `part01`, `part02`, reagrupados no navegador.
- Tamanho publicado: aproximadamente 44 MB.
- Licença declarada pelo repositório do modelo: Apache-2.0.
- Runtime: ONNX Runtime Web 1.22.0, carregado do jsDelivr.
- Entrada declarada pelo modelo: RGB 1024 × 1024; saída: matte alfa de um canal.
- Referência de implementação e licença: [browser-remove-background](https://github.com/chenjindu/browser-remove-background).

A revisão é fixada para evitar que a aplicação consuma silenciosamente arquivos alterados na branch principal do provedor. Antes de produção, registrar SHA-256 dos três fragmentos e validar os arquivos servidos por HTTPS/CORS.

## Como executar

1. Abra `isnet-lab.html` pelo GitHub Pages ou por servidor HTTP local.
2. Selecione uma imagem local.
3. Execute WASM e/ou WebGPU.
4. Repita cada provedor pelo menos três vezes, distinguindo download, criação de sessão/compilação e inferência aquecida.
5. Faça a avaliação visual dos critérios e repita em navegadores/dispositivos diferentes.
6. Exporte PNG apenas para inspecionar o resultado experimental.

## Métricas coletadas

- Bytes recebidos do modelo e tempo de download.
- Tempo de criação da sessão.
- Tempo de uma inferência.
- Heap JS, quando `performance.memory` está disponível.
- Estimativa de buffers conhecidos: modelo + tensor de entrada + tensor de saída + máscara.

A estimativa de buffers não é uma medição do pico total de RAM/VRAM. O navegador não expõe uma API portátil para isso. Anotar também travamentos, aba encerrada, falha de alocação, aquecimento e consumo observado pelo sistema operacional.

## Matriz de qualidade

Testar, no mínimo:
- Pessoa em fundo simples e complexo.
- Cabelo, barba, pelos e bordas finas.
- Animais.
- Produtos e objetos pequenos.
- Objetos com cor semelhante ao fundo.
- Vidro/transparências, quando aplicável.
- Imagens com proporções e resoluções variadas.

Avaliar contorno, objetos apagados, fundo residual, halos, suavidade e transparência. A checklist na página é manual e não constitui métrica objetiva de benchmark. Guardar amostras de entrada e resultados de referência localmente, com autorização do titular, sem upload.

## Limitações conhecidas desta prova de conceito

- O pré-processamento atual redimensiona a imagem para 1024 × 1024 sem preservar a proporção; isso pode distorcer objetos. É intencionalmente uma primeira bancada de compatibilidade, não o pipeline final.
- A máscara é normalizada pelo mínimo/máximo da saída, conforme o protótipo de referência. A semântica e calibração da saída devem ser validadas contra amostras antes de produção.
- O teste atual não faz cache persistente dos pesos, não funciona offline na primeira versão e não calcula SHA-256 em runtime.
- WebGPU pode não estar disponível em todos os navegadores/dispositivos; WASM é a rota de compatibilidade.
- Memória é aproximada e pode subestimar alocações internas do runtime/GPU.

## Portões antes de integrar

- [ ] CORS, estabilidade e revisão imutável dos arquivos verificados.
- [ ] Hash SHA-256 dos três fragmentos publicado e validado.
- [ ] Pré-processamento com preservação de proporção e tratamento de orientação EXIF.
- [ ] Pós-processamento validado com imagens de referência e métricas de máscara.
- [ ] Testes de desempenho WASM/WebGPU em Chrome, Edge e Firefox.
- [ ] Testes de memória em desktop e dispositivos móveis com pouca RAM.
- [ ] Cache local, download sob demanda, progresso, cancelamento e comportamento offline definidos.
- [ ] Execução em Worker sem bloquear a interface.
- [ ] Licença Apache-2.0 e avisos de atribuição incluídos na distribuição.
- [ ] Nenhuma imagem do usuário transmitida.
- [ ] Aprovação manual dos resultados e documentação dos limites.

Não habilitar a remoção de fundo no editor principal enquanto os portões acima não forem concluídos — nota de 2026-12-05: a integração foi feita com os portões abertos listados no início deste documento, por decisão do mantenedor, com as limitações registradas no README e neste arquivo. Os portões abertos continuam valendo como trabalho pendente.
