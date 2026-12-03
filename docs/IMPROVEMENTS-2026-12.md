# Melhorias de 2026-12

Execução do plano de melhorias de 2026-12-03 (nota de partida: 5/10). O oráculo
de leiaute é o MOC 7.0 — Anexo II (DANFE) e o Anexo III.04 (modelo paisagem);
os códigos de barras são decodificados por implementações independentes
(`@zxing/library` nos testes, zxing-cpp nas conferências manuais); cada imagem
dourada regenerada foi lida e comparada com o MOC antes de ser gravada.

| #   | Prioridade | Item                                                                  | Status  | Testes                                                                                                                          |
| --- | ---------- | --------------------------------------------------------------------- | ------- | ------------------------------------------------------------------------------------------------------------------------------- |
| 1   | P1         | Fatura/Duplicatas truncada em uma linha                               | DONE    | `tests/fatura-duplicatas.test.ts`                                                                                               |
| 2   | P1         | infAdProd e FCP truncados e cruzando colunas                          | DONE    | `tests/itens-info-adicional.test.ts`                                                                                            |
| 3   | P1         | Cabeçalho de contingência FS/FS-DA, SVC e EPEC                        | DONE    | `tests/contingencia-danfe.test.ts`                                                                                              |
| 4   | P1         | Paisagem: valores riscados pela borda, títulos verticais sobrepostos  | DONE    | `tests/paisagem-geometria.test.ts`, `tests/geometria.test.ts`                                                                   |
| 5   | P1         | Folhas de continuação ("CONTINUAÇÃO" sobre a IE)                      | DONE    | `tests/folhas-continuacao.test.ts`; `tests/hardening.test.ts` e `tests/review-regressions.test.ts` corrigidos (95 itens → 4)    |
| 6   | P1         | `danfe-br/fixtures` apontava para arquivos inexistentes               | DONE    | `scripts/smoke-consumer.mjs` (CI, job Package)                                                                                  |
| 7   | P1         | Oráculos circulares (goldens, corpus, assinaturas)                    | DONE    | `tests/externos.test.ts`, `tests/assinatura-externa.test.ts`, `tests/geometria.test.ts`, guarda em `scripts/generate-golden.ts` |
| 8   | P2         | Cabeçalho fora do modelo do MOC (canhoto, tpNF, chave em duas linhas) | DONE    | `tests/cabecalho-moc.test.ts`; `tests/review-regressions.test.ts` corrigido                                                     |
| 9   | P2         | Empacotamento: tree-shaking, tarball, CLI duplicada                   | DONE    | `scripts/bundle-size.mjs`, `scripts/pack-check.mjs` (CI); `tests/browser-esm.test.ts` inalterado                                |
| 10  | P2         | Codificação ISO-8859-1 e glifos ausentes                              | DONE    | `tests/codificacao.test.ts`                                                                                                     |
| 11  | P2         | README desatualizado e caminho de instalação                          | DONE    | `tests/readme.test.ts`; passo de CI `docs:images` + `git diff --exit-code docs/images`                                          |
| 12  | P3         | DANFE Simplificado/Etiqueta, retirada/entrega, impressão de IBS/CBS   | SKIPPED | —                                                                                                                               |

## Notas por item

- **5.** As folhas adicionais seguem o MOC §3.5: só cabeçalho, itens restantes
  e informações complementares restantes. Com mais área por folha, 20/60/95/120
  itens passaram de 2/6/10/12 para 2/3/4/5 folhas (derivação manual nos
  comentários de `tests/folhas-continuacao.test.ts`); as asserções antigas que
  codificavam o leiaute errado foram corrigidas com comentário citando o item.
- **7.** Três XMLs do nfephp-org/sped-da (commit e SHA-256 em
  `tests/fixtures/externos/README.md`) e quatro arquivos assinados pelo
  `signxml` 5.4.0 (script exato em `tests/fixtures/signature/README.md`;
  conferidos também pelo `XMLVerifier` do signxml). O sped-da não tem NFC-e
  4.00 com dados fictícios, então não há NFC-e de terceiros no corpus. Esse
  XML de terceiros expôs um defeito extra, corrigido: o nome longo do
  emitente era truncado; agora quebra em duas linhas.
- **9.** Os renderizadores são carregados com `import()`; `validaChaveNFe`
  isolado passou de 1.447.817 para 3.873 bytes e `parseNFe` de 1.466.495 para
  ~88.000 bytes (minificado). A CLI é construída uma vez, em ESM, e reutiliza
  os chunks da biblioteca; o pacote não traz mais source maps nem
  `docs/images` (6,1 MB → 2,2 MB descompactado). `publint --strict` e
  `attw --pack` continuam limpos.
- **10.** Além da decodificação, foi corrigido o próprio sanitizador: ele
  aceitava faixas que a fonte embutida não cobre (aspas duplas tipográficas,
  U+0180–024F), que saíam como `.notdef` e sumiam. A tabela de cobertura agora
  é conferida contra o `cmap` lido pelo fontkit. `ISO-8859-1` declarado é
  lido como windows-1252, como manda o Encoding Standard (WHATWG): exportações
  "ISO-8859-1" de ERPs Windows trazem aspas e travessões em 0x80–0x9F. A
  tabela de 0x80–0x9F é explícita (conferida contra o codec cp1252 do Python)
  porque o `TextDecoder('windows-1252')` do Node 20 decodifica essa faixa como
  ISO-8859-1 — a matriz da CI pegou a diferença.
- **11.** Conforme o BRIEF (que prevalece sobre o plano): o workflow de release
  usa `workflow_dispatch` e só publica com a opção `publicar` marcada; não há
  linha de instalação `#v0.1.0`, porque não existem tags nem releases. A
  instalação por `npm install github:hadagalberto/danfe-br` foi verificada
  com um clone `git+file://` (o script `prepare` compila o pacote).
- **12.** Não é barato: retirada/entrega exigem modelo, parser e quadros novos;
  IBS/CBS exige implementar a NT 2025.002 e o DANFE Simplificado/Etiqueta é um
  renderizador novo. Registrado em "Limitações conhecidas" nos READMEs.

## Encontrado e não corrigido

- A fábrica `danfe-br/fixtures` gera XML que não passa no XSD oficial:
  `verProc` com 23 caracteres (máximo 20), IE do emitente com prefixo "P"
  (padrão `[0-9]{2,14}|ISENTO`) e QR Code de NFC-e no formato antigo. Detectado
  com `xmllint-wasm` ao escrever o exemplo de XSD do README. Corrigir muda os
  bytes de todo o corpus e as imagens douradas; fica como próximo passo e está
  documentado em "Limitações conhecidas".
