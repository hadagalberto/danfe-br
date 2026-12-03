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
- **12.** Não é barato: retirada/entrega exigem modelo, parser e quadros novos
  e o DANFE Simplificado/Etiqueta é um renderizador novo. Registrado em
  "Limitações conhecidas" nos READMEs. A **leitura** de IBS/CBS/IS no leiaute
  publicado foi feita depois (item R1 abaixo); a **impressão** continua fora,
  porque a própria NT 2025.002, capítulo 9, diz que as mudanças no DANFE
  "estão em estudo".

## Revisão independente (2026-12-03)

Uma revisão independente depois deste plano confirmou quatro achados. Todos
os valores esperados vêm de fontes externas: XSDs vendados, NT, MOC, XMLs de
terceiros, outra implementação ou conta escrita no próprio teste.

| #   | Gravidade | Achado                                                            | Status  | Testes                                                                                                   |
| --- | --------- | ----------------------------------------------------------------- | ------- | -------------------------------------------------------------------------------------------------------- |
| R1  | média     | IBS/CBS/IS do leiaute publicado não eram lidos nem avisados       | DONE    | `tests/rtc-ibscbs.test.ts`, `tests/parse-nfe.test.ts`                                                    |
| R1b | —         | Imprimir IBS/CBS/IS no DANFE                                      | SKIPPED | — (a NT 2025.002 §9 diz que o DANFE "está em estudo": v1.30, v1.34 e v1.53)                              |
| R2  | média     | Fixtures e fábrica `danfe-br/fixtures` fora do XSD oficial        | DONE    | `tests/xsd-corpus.test.ts`, `tests/fixtures-assinatura.test.ts`, `tests/render-fixtures-validos.test.ts` |
| R3  | incerta   | Marca d'água "CONTINGÊNCIA" na SVC (tpEmis 6/7)                   | DONE    | `tests/contingencia-danfe.test.ts`                                                                       |
| R4  | baixa     | `npm audit`: cross-spawn, tinypool, @vitest/mocker, esbuild (dev) | DONE    | `npm audit` = 0; `npm run verify` e jobs de pacote                                                       |

- **R1.** Modelo e parser seguem o XSD `PL_010b_NT2025_002_v1.30_RTC` (tipos
  `TIS`, `TTribNFe`, `TCIBS`, `TMonofasia`, `TIBSCBSMonoTot`) e a NT
  2025.002-RTC v1.30, Grupos UB e W03. Oráculo: os XMLs de terceiros
  `sped-da-nfe-rtc-*.xml`, com os valores conferidos à mão no teste. `vNF`
  (regra W16-10) não soma mais IBS/CBS/IS; eles vão para `vNFTot`. Elementos
  fora do XSD e os nomes do rascunho geram avisos em vez de sumirem. Cópia da
  NT usada: espelho não oficial
  `reformatributaria.com/.../NT_2025.002_v1.30_RTC_NF-e_IBS_CBS_IS.pdf`,
  SHA-256 `9ed8761fd2b6375e76a19be20a86aa8a64f88849b20683b605c7c1a71d3b93e0`;
  o texto do §9 foi conferido também nas versões 1.34 e 1.53.
- **R2.** Com libxml2 (`xmllint-wasm`) e conferido também com lxml, todo o
  corpus e a saída padrão da fábrica passam no XSD. Há controles negativos
  (`verProc` longo, sem `Signature`, `pICMSInter` fora da enumeração) e um
  controle positivo de terceiros (`sped-da-nfe.xml`).
  - A assinatura XMLDSig sintética (TypeScript puro) é conferida pelo
    `node:crypto`. Retirado o `Signature` dos quatro `signxml-*.xml`, ela
    reproduz byte a byte o `DigestValue` e o `SignatureValue` do signxml.
  - Exceção nomeada: `nfe-cnpj-alfanumerico.xml`. Nenhum XSD vendado aceita
    letras em `TCnpj` nem na chave. O teste exige que ele falhe só nesses três
    padrões.
  - Os XMLs `sped-da` de reforma tributária ficam fora do "todos válidos": são
    de terceiros, não têm `Signature` e um deles usa nomes antigos.
  - DIFAL, FCP e ISSQN foram reconferidos nos arquivos já válidos. O DIFAL
    tinha valores errados: 7% (alíquota de S/SE para N/NE/CO/ES, não para
    SP→PR) e partilha de 40% (regra de 2016), com destino 44,00 e
    remetente 28,00. Pela própria regra de 2016 o remetente seria 66,00. Agora usa 12% SP→PR (Res. Senado
    22/1989), partilha 100% ao destino (ADCT art. 99, EC 87/2015): 60,00 e
    0,00.
  - Lacuna documentada: `detectaEsquemaXsd` não escolhe o PL 010b para NF-e
    com IBS/CBS (o PL 010b não tem `procNFe`).
- **R3.** O MOC 7.0, Anexo III (Manual de Contingência,
  `confaz.fazenda.gov.br/.../moc7-anexo-iii-manual-contingencia-nf-e.pdf`,
  SHA-256 `e1cfb9b6c5adc6a67062f66fd1699495fdec5dfdb93025768f87fe3782918dde`),
  não manda tirar a marca d'água:
  - o §1 lista a SVC como modalidade de contingência;
  - o Anexo II §3.10.1 admite marca d'água legível.
    A marca fica, com a justificativa num comentário em `situacao.ts`. O mesmo
    Anexo III exige imprimir `xJust` e `dhCont` (§2.1.3.5, SVC; §2.1.2, FS-DA),
    o que não era feito. Agora o renderizador imprime esses campos no começo das
    informações complementares.
- **R4.** O `npm audit fix --force` proposto (vitest 5) exige Node ≥ 22.12 e
  derrubaria a perna Node 20 da CI. Por isso a escolha foi a vitest 4.1.12, que
  já corrige @vitest/mocker e não usa tinypool, junto com esbuild 0.28.2 e
  cross-spawn 7.1.2. O ambiente de desenvolvimento passa a exigir Node 20.19+
  (vite 8). O `setup-node` com "20" já resolve para essa versão.

## Encontrado e não corrigido

- Nada pendente dos achados acima. O item da fábrica fora do XSD, que estava
  aqui, foi resolvido em R2.
