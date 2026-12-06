# Corpus de fixtures

XMLs sintéticos gerados por `npm run fixtures` (scripts/generate-fixtures.ts,
via `src/fixtures/factory.ts`). **Determinístico**: reexecutar o gerador
reproduz estes arquivos byte a byte — `tests/corpus.test.ts` verifica isso.

- Os documentos têm chaves e CNPJs/CPFs com DV válidos e totais recomputados.
  O manifesto inclui casos de denegação e ausência de protocolo, que devem
  ser rejeitados pela validação semântica. Os XMLs passam no XSD aplicável
  em `schemas/` (`tests/xsd-corpus.test.ts`),
  com uma assinatura XMLDSig sintética feita com a chave de teste de
  `signature/`. Única exceção ao XSD: `nfe-cnpj-alfanumerico.xml` (nenhum XSD
  vendado aceita letras no CNPJ nem na chave).
  Vetores inválidos vivem nos testes unitários, não aqui.
- `manifest.json` descreve cada arquivo e as expectativas verificadas
  (tipo, chave, modelo, ambiente, cStat, itens, validade e códigos de
  problema esperados).
- Empresas, pessoas e valores são fictícios (seeds determinísticas).

## Cobertura

| Grupo                                                           | Arquivos                                     |
| --------------------------------------------------------------- | -------------------------------------------- |
| CST 00/02/10/15/20/30/40/41/50/51/53/60/61/70/90                | `nfe-cst-*.xml`                              |
| ICMSPart (10) e ICMSST (60)                                     | `nfe-icms-part-10.xml`, `nfe-icms-st-60.xml` |
| CSOSN 101/102/103/201/202/203/300/400/500/900                   | `nfe-csosn-*.xml`                            |
| Muitos itens (10/20/60/95/120 → 1/2/3/4/5 páginas)              | `nfe-muitos-itens-*.xml`                     |
| Fatura + 3 duplicatas                                           | `nfe-duplicatas.xml`                         |
| Transporte completo                                             | `nfe-transporte.xml`                         |
| Homologação (tpAmb = 2)                                         | `nfe-homologacao.xml`                        |
| Fora de prazo (cStat 150) / denegada (cStat 110)                | `nfe-fora-prazo.xml`, `nfe-denegada.xml`     |
| Sem protocolo (raiz `NFe`)                                      | `nfe-sem-protocolo.xml`                      |
| CNPJ alfanumérico (NT 2025.001)                                 | `nfe-cnpj-alfanumerico.xml`                  |
| DIFAL (ICMSUFDest)                                              | `nfe-difal.xml`                              |
| ISSQN conjugado (peça + serviço)                                | `nfe-issqn-conjugada.xml`                    |
| IS/IBS/CBS (NT 2025.002 v1.30)                                  | `nfe-rtc-ibscbs.xml`                         |
| NFC-e (CPF + cartão + QR Code, anônima + PIX, 20 itens + troco) | `nfce-*.xml`                                 |
| Eventos: cancelamento (110111) e CC-e (110110)                  | `evento-*.xml`                               |

Observações honestas sobre o que é sintético de propósito neste marco:

- O campo `qrCode` dos cupons do corpus usa parâmetros de consulta sintéticos.
  O renderizador imprime o valor literal do XML, inclusive quando vem em CDATA.
  `tests/hardening.test.ts` cobre vetores separados das versões 2 e 3.
- Os XMLs saem assinados pela fábrica com o certificado autoassinado de
  `signature/`. A mesma pasta contém exemplos independentes assinados com
  signxml, usados para conferir a implementação TypeScript.
