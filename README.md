# danfe-br

[![CI](https://github.com/hadagalberto/danfe-br/actions/workflows/ci.yml/badge.svg)](https://github.com/hadagalberto/danfe-br/actions/workflows/ci.yml)
[![Licença: MIT](https://img.shields.io/badge/licen%C3%A7a-MIT-blue.svg)](LICENSE)

**danfe-br** é uma biblioteca TypeScript (pura, sem dependências nativas) para
documentos fiscais eletrônicos brasileiros — **NF-e (modelo 55)** e
**NFC-e (modelo 65)** — que parseia o XML autorizado, valida o documento e
renderiza os documentos auxiliares oficiais em PDF: **DANFE** (retrato e
paisagem) e **DANFE NFC-e** (80 mm e 58 mm, com QR Code), além de saída
**ESC/POS** para impressoras térmicas.

> Status: **Marcos 1 a 6 concluídos** — modelo tipado, parser, validação
> (inclusive **hook opcional de XSD**), fábrica de fixtures, códigos de barras
> (Code 128 / QR Code), verificação da assinatura XMLDSig do `infNFe`,
> **DANFE retrato e paisagem**, **DANFE NFC-e 80/58 mm**, **ESC/POS**,
> composição de eventos (cancelamento e CC-e) e a **CLI `danfe`** (arquivo
> único, lote, `--layout`, `--logo`, `--json`, `--validate`). O build ESM também
> é verificado em um contexto de navegador. O marco 6 auditou cada item da
> SPEC e registrou o resultado em [`docs/SPEC-CHECKLIST.md`](docs/SPEC-CHECKLIST.md).

## Galeria

Imagens geradas das rasterizações douradas dos testes (`npm run docs:images`):

<p align="center">
  <img src="docs/images/danfe-retrato.png" width="280" alt="DANFE retrato">
  <img src="docs/images/danfe-paisagem.png" width="380" alt="DANFE paisagem">
</p>
<p align="center"><em>DANFE retrato e paisagem (MOC 7.0 — Anexo II).</em></p>

<p align="center">
  <img src="docs/images/danfe-nfce-80.png" width="180" alt="DANFE NFC-e 80 mm">
  <img src="docs/images/danfe-nfce-58.png" width="140" alt="DANFE NFC-e 58 mm">
  <img src="docs/images/danfe-homologacao.png" width="180" alt="DANFE de homologação">
  <img src="docs/images/evento-cancelamento.png" width="180" alt="Comprovante de cancelamento">
</p>
<p align="center"><em>NFC-e 80/58 mm, marca d'água de homologação e comprovante de cancelamento.</em></p>

## Instalação

O pacote **ainda não está publicado no npm** e o repositório não tem releases
nem tags. Hoje há duas formas de instalar.

Direto do GitHub (o script `prepare` compila o pacote durante a instalação):

```bash
npm install github:hadagalberto/danfe-br
```

A partir do código-fonte:

```bash
git clone https://github.com/hadagalberto/danfe-br
cd danfe-br
npm install   # instala as dependências e já compila (script prepare)
```

Quando o pacote for publicado, bastará `npm install danfe-br`. A publicação é
sempre manual: o workflow [`release`](.github/workflows/release.yml) só roda
por `workflow_dispatch` e, a menos que quem o dispara marque `publicar`, faz
apenas `npm publish --dry-run`.

Requer **Node.js ≥ 20**. Funciona em Node e no navegador (TypeScript puro,
sem dependências nativas). A biblioteca sai em ESM + CJS; a CLI é ESM, em
`dist/cli.js` (use `node dist/cli.js ...` nos exemplos abaixo). Os
renderizadores são carregados sob demanda: um bundle que importa só o parser
ou os validadores não inclui o `pdf-lib` (orçamento verificado na CI por
`scripts/bundle-size.mjs`).

Os exemplos `ts` abaixo leem as fixtures de `tests/fixtures/` e rodam como
estão, a partir da raiz de um clone: `tests/readme.test.ts` faz o typecheck e
executa cada um.

## Uso

### Parse do XML autorizado

```ts
import { readFileSync } from 'node:fs';
import { parseNFe } from 'danfe-br';

// Texto ou bytes: com bytes, vale a codificação declarada no <?xml ...?>
// (UTF-8, ISO-8859-1 ou windows-1252).
const proc = parseNFe(readFileSync('tests/fixtures/nfe-cst-00.xml'));

proc.nfe.chave; // chave de acesso (44 posições)
proc.nfe.ide.nNF; // número da nota
proc.nfe.det[0]?.imposto.icms; // grupo de ICMS tipado (união por CST/CSOSN)
proc.protNFe?.cStat; // 100 = uso autorizado
```

Aceita `nfeProc` e `NFe` (com ou sem protocolo). Eventos:

```ts
import { readFileSync } from 'node:fs';
import { parseEventoNFe } from 'danfe-br';

const evento = parseEventoNFe(readFileSync('tests/fixtures/evento-cancelamento.xml'));
// raiz procEventoNFe, procEventoCancNFe (cancelamento, 110111)
// ou procCCeNFe (Carta de Correção, 110110)
evento.evento.infEvento.detEvento; // tipado por tpEvento
```

### Validação (reporta, nunca lança)

```ts
import { readFileSync } from 'node:fs';
import { parseNFe, validateNFe } from 'danfe-br';

const proc = parseNFe(readFileSync('tests/fixtures/nfe-cst-00.xml'));
const resultado = validateNFe(proc);

resultado.valido; // sem erros?
resultado.problemas; // erros + avisos, com regra e cStat oficiais
resultado.situacaoProtocolo.autorizada; // cStat 100/150
resultado.situacaoProtocolo.semValorFiscal; // homologação/não autorizada
```

O que é validado neste marco (cada item cita a fonte oficial no código):

| Verificação                                             | Fonte oficial                                           |
| ------------------------------------------------------- | ------------------------------------------------------- |
| DV da chave de acesso (módulo 11)                       | MOC 7.0 — Visão Geral 2.2.6.2; regra B23-10 (cStat 253) |
| Consistência da chave com `ide`/emitente                | MOC 7.0 — Anexo I, regra A03-10 (cStat 502)             |
| CNPJ numérico **e alfanumérico** (ASCII−48, A=17..Z=42) | NT 2025.001 + RFB; MOC C02-10/E02-10 (cStat 207/208)    |
| CPF (rejeita zeros e dígitos repetidos)                 | MOC cStat 401/237 (NT 2012/003)                         |
| Recomputação de totais (vProd, vICMS, vST, ...)         | MOC 7.0 — Anexo I, regras W (cStat 531-609)             |
| Fórmula do vNF (W16-10, tolerância R$ 0,50)             | MOC 7.0 — Anexo I, cStat 610 (nota *3, NT 2012/003)     |
| Item: vProd = qCom × vUnCom (tolerância R$ 0,01)        | MOC cStat 629/630 (nota *4)                             |
| Item: vICMS = vBC × pICMS (CST 00/10/20/70)             | MOC regra N17-20, cStat 528                             |
| CST 51: vICMS = vICMSOp − vICMSDif                      | MOC regra N17-10, cStat 353                             |
| Situação do protocolo (100/150/110/301-303)             | MOC 7.0 — Anexo I, seções 4.4.1/4.4.3                   |
| Homologação → “SEM VALOR FISCAL”                        | MOC 7.0 — Anexo II                                      |

### Hook opcional de validação XSD

O núcleo **não** exige libxml nativo (a SPEC limita as dependências de runtime
a `pdf-lib`, um parser XML puro e os códigos de barras próprios). Em vez disso,
o integrador injeta o validador XSD que quiser (libxml, Xerces, serviço da
SEFAZ etc.). Os XSDs oficiais PL 009q / PL 010b já estão vendados em
[`schemas/`](schemas/README.md) e `detectaEsquemaXsd` informa qual aplicar:

```ts
import { readFileSync, readdirSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { detectaEsquemaXsd, validaNFeComXsd } from 'danfe-br';
import { validateXML } from 'xmllint-wasm'; // libxml2 em WebAssembly (npm i -D xmllint-wasm)

// Os XSDs oficiais vêm no pacote, em `schemas/`.
const raizPacote = dirname(createRequire(import.meta.url).resolve('danfe-br/package.json'));
const xml = readFileSync('tests/fixtures/externos/sped-da-nfe.xml', 'utf8');

detectaEsquemaXsd(xml)?.arquivo;
// 'schemas/PL_009q_NT2025_001_v1.00/procNFe_v4.00.xsd'

const resultado = await validaNFeComXsd(xml, async (conteudo, esquema) => {
  const caminho = join(raizPacote, esquema.arquivo);
  const pasta = dirname(caminho);
  const { valid, errors } = await validateXML({
    xml: { fileName: 'nfe.xml', contents: conteudo },
    schema: { fileName: caminho.slice(pasta.length + 1), contents: readFileSync(caminho, 'utf8') },
    // o XSD principal importa os demais da mesma pasta (tipos, xmldsig)
    preload: readdirSync(pasta)
      .filter((nome) => nome.endsWith('.xsd'))
      .map((nome) => ({ fileName: nome, contents: readFileSync(join(pasta, nome), 'utf8') })),
  });
  return {
    valido: valid,
    problemas: errors.map((erro) => ({ message: erro.message, linha: erro.loc?.lineNumber })),
  };
});

resultado.xsd.valido; // true: este XML de terceiros segue o XSD
resultado.valido; // false: a chave do exemplo não confere com ide/emit (CHAVE_CONSISTENCIA)
resultado.xsd.problemas; // problemas do XSD normalizados (código XSD_*)
```

O hook pode ser síncrono ou assíncrono. Falhas do validador são reportadas
como problemas `XSD_HOOK_FALHA` — nunca lançadas. Fontes: Portal NF-e SVRS
<https://dfe-portal.svrs.rs.gov.br/NFe/Documentos> (MOC 7.00 e pacotes de
schemas) e `schemas/README.md`.

### Fábrica de fixtures (`danfe-br/fixtures`)

Gera XMLs sintéticos **realistas** (empresas fictícias, chaves com DV válidos,
totais recomputados que passam na validação) — útil para testes de
integrações:

```ts
import {
  montaNFe,
  montaNFeProc,
  nfeProcToXml,
  itemSintetico,
  protNFeSintetico,
  montaEvento,
  eventoToXml,
  cnpjSintetico,
} from 'danfe-br/fixtures';

const nfe = montaNFe({
  seed: 'minha-nota',
  itens: [
    itemSintetico({
      seed: 'item-1',
      icms: { grupo: 'ICMS00', orig: 0, cst: '00', modBC: 3, vBC: 1000, pICMS: 18, vICMS: 0 },
    }),
  ],
});
const xml = nfeProcToXml(montaNFeProc(nfe, protNFeSintetico(nfe)));
```

Determinística: a mesma `seed` produz os mesmos bytes.

### Códigos de barras (marco 2)

```ts
import { readFileSync } from 'node:fs';
import { encodeCode128, encodeQrCode, parseNFe } from 'danfe-br';

const nfce = parseNFe(readFileSync('tests/fixtures/nfce-anonima.xml'));

const barcode = encodeCode128(nfce.nfe.chave); // Code 128C com fallback em B
barcode.larguras; // módulos barra/espaço para rasterização
barcode.larguraModulos; // largura sem zona de silêncio

const qr = encodeQrCode(nfce.infNFeSupl!.qrCode, { nivelCorrecao: 'M' });
qr.versao; // 1–40 (automaticamente a menor que caiba)
qr.mascara; // 0–7, escolhida pela menor penalidade N1–N4 (ISO/IEC 18004)
qr.modulos; // matriz [y][x], `true` = escuro
qr.paraSvg(4, 4); // SVG com zona de silêncio
```

Ambos são puro TS, sem dependências de runtime. Os testes decodificam os
símbolos gerados com decodificadores independentes (`@zxing/library` para
Code 128 e `jsQR` para QR), incluindo as 40 versões do QR.

### Verificação da assinatura XMLDSig (marco 2)

```ts
import { readFileSync } from 'node:fs';
import { verificaAssinaturaNFe } from 'danfe-br';

// Assinado com o signxml (Python) — ver tests/fixtures/signature/README.md.
const xmlAssinado = readFileSync('tests/fixtures/signature/signxml-nfe-cst-00.xml', 'utf8');
const resultado = verificaAssinaturaNFe(xmlAssinado);

resultado.valido; // DigestValue (C14N + SHA-1) e SignatureValue (RSA-SHA1) conferem?
resultado.erros; // razões da falha — nunca lança em assinatura inválida
resultado.detalhes.digestValido;
resultado.detalhes.assinaturaValida;
resultado.detalhes.certificado.bitsModulo; // chave RSA extraída do X.509
```

Perfil NF-e: C14N 1.0 sem comentários, SHA-1, RSA-SHA1 (PKCS#1 v1.5) e
certificado X.509 em `KeyInfo/X509Data/X509Certificate`. A cadeia ICP-Brasil
e a validade temporal do certificado **não** são avaliadas — apenas a
integridade criptográfica do `infNFe`.

### DANFE retrato (marco 3)

```ts
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { parseEventoNFe, parseNFe, renderDanfe } from 'danfe-br';

const proc = parseNFe(readFileSync('tests/fixtures/nfe-cst-00.xml'));
const cancelamento = parseEventoNFe(readFileSync('tests/fixtures/evento-cancelamento.xml'));

const pdf: Uint8Array = await renderDanfe(proc, {
  logo: readFileSync('docs/images/danfe-retrato.png'), // PNG ou JPEG, opcional (MOC §3.1.3)
  eventos: [cancelamento], // opcional: o evento 110111 imprime "CANCELADA"
  onAviso: (aviso) => console.warn(aviso.mensagem), // caractere sem glifo na fonte
});
mkdirSync('.tmp', { recursive: true });
writeFileSync('.tmp/nota.pdf', pdf);
```

O PDF é A4 retrato, com canhoto, cabeçalho com chave em Code 128C, todos os
quadros do Anexo II, tamanhos mínimos de fonte da MOC §3.7, paginação
automática de produtos com `FOLHA X/Y` nas folhas de continuação, transbordo
de informações complementares e marcas d'água (homologação → `SEM VALOR
FISCAL`, `CANCELADA`, `DENEGADA`, `CONTINGÊNCIA`). Posições e regras vêm do
[MOC 7.00 — Anexo II](https://www.confaz.fazenda.gov.br/legislacao/arquivo-manuais/moc7-anexo-ii-manual-especificacoes-tecnicas-danfe-codigo-barras.pdf),
citadas nos comentários de `src/render/`. A fonte embutida é a **DANFE Sans**
(derivada da Liberation Sans, SIL OFL 1.1 — ver `assets/fonts/`). O
`@pdf-lib/fontkit` é o acompanhante oficial do `pdf-lib` necessário para
incorporar fontes TrueType; é a única dependência de runtime além do próprio
`pdf-lib` e do parser XML.

### DANFE paisagem, NFC-e, ESC/POS e eventos (marco 4)

```ts
import { readFileSync } from 'node:fs';
import {
  parseEventoNFe,
  parseNFe,
  renderDanfe,
  renderDanfeNfce,
  renderEvento,
  toEscPos,
} from 'danfe-br';

const proc = parseNFe(readFileSync('tests/fixtures/nfe-cst-00.xml'));
const procNfce = parseNFe(readFileSync('tests/fixtures/nfce-anonima.xml'));
const procCancelamento = parseEventoNFe(readFileSync('tests/fixtures/evento-cancelamento.xml'));
const procCCe = parseEventoNFe(readFileSync('tests/fixtures/evento-cce.xml'));

// DANFE A4 paisagem — MOC 7.0 Anexo II §3.8.2 / Anexo III.04
const paisagem = await renderDanfe(proc, { layout: 'paisagem' });

// DANFE NFC-e térmico — QR Code lido de infNFeSupl/qrCode, chave em 11 blocos de 4
const cupom80 = await renderDanfeNfce(procNfce);
const cupom58 = await renderDanfeNfce(procNfce, { larguraMm: 58 });

// ESC/POS: comando nativo GS ( k para QR Code, PC860, corte parcial
const bytes = toEscPos(procNfce, { larguraMm: 80 });

// Comprovantes de eventos: carimbo CANCELADO e Carta de Correção
const cancelado = await renderEvento(procCancelamento);
const cce = await renderEvento(procCCe);
```

A NFC-e segue o
[Manual de Padrões Técnicos do DANFE-NFC-e e QR Code v5.1](https://dfe-portal.svrs.rs.gov.br/Nfce/Documentos)
(divisões I–IX, margens de 2 mm, QR de 25 × 25 mm com nível M/UTF-8) e o
[Manual de Especificações Técnicas do DANFE NFC-e e QR Code v5.0](https://dfe-portal.svrs.rs.gov.br/Nfce/Documentos),
com as URLs de download oficiais citadas em `src/render/nfce-conteudo.ts`. O
QR Code é codificado **exatamente** a partir do campo `qrCode` do XML — sem
recalcular parâmetros —, portanto aceita o leiaute versão 1/2 e a **versão 3**
definida pela [NT 2025.001 v1.01 — “NFC-e: Leiaute do QR-Code versão 3”](https://www.nfe.fazenda.gov.br/portal/exibirArquivo.aspx?conteudo=trSXReoZPuY=)
(26/06/2025; ato técnico conjunto 2/2026). Há teste de ida e volta com um
payload versão 3. O ESC/POS usa os comandos Epson documentados em
`src/render/escppos.ts`; a sequência de bytes é verificada com vetores exatos
nos testes.

### CLI `danfe` (marco 5)

O pacote instala o binário `danfe`:

Exemplos **executados e verificados** neste repositório (saídas em `.tmp/`):

```bash
node dist/cli.js tests/fixtures/nfe-cst-00.xml -o .tmp/nota.pdf
# exit 0 → .tmp/nota.pdf (%PDF-)

node dist/cli.js tests/fixtures/nfe-cst-00.xml \
  --layout paisagem --logo docs/images/danfe-retrato.png -o .tmp/nota-paisagem.pdf
# exit 0 → PDF A4 paisagem com logotipo

node dist/cli.js tests/fixtures/nfce-anonima.xml --papel 58 -o .tmp/cupom.pdf
# exit 0 → DANFE NFC-e em papel térmico de 58 mm (modelo 65 detectado)

node dist/cli.js tests/fixtures/nfe-cst-00.xml --validate
# exit 0, sem saída: nota autorizada e consistente

mkdir -p .tmp/notas && cp tests/fixtures/nfe-cst-00.xml tests/fixtures/nfe-duplicatas.xml .tmp/notas/
node dist/cli.js .tmp/notas -o .tmp/pdfs/
# exit 0 → .tmp/pdfs/nfe-cst-00.pdf e .tmp/pdfs/nfe-duplicatas.pdf

node dist/cli.js tests/fixtures/nfe-cst-00.xml --validate --json
# exit 0 → JSON com chave, modelo, número, série, emitente e validação

node dist/cli.js --help          # exit 0
node dist/cli.js --version       # exit 0 → danfe-br 0.1.0
```

`--json` imprime, entre outros campos:
`"chave": "35260110562655620245550280000217691341262140"`,
`"modelo": 55`, `"emitente": "Indústria Vale Verde Ltda"` e
`"validacao": { "valido": true, ... }`. Combinado com `--validate`, nenhum
PDF é gravado. Para ver um erro real de validação, altere o DV da chave em
uma cópia do XML e rode `--validate`: o resultado é `exit 1` com
`erro CHAVE_DV [B23-10] (cStat 253): Dígito verificador ... inválido`.

- `--layout` aceita `retrato` (padrão), `paisagem` e `nfce`; sem ele, notas
  modelo 65 usam NFC-e automaticamente. `--papel` escolhe 80 mm (padrão) ou
  58 mm.
- `--logo` aceita PNG ou JPEG (assinatura de arquivo verificada).
- `--json` imprime chave, modelo, número, série, emitente e o resultado completo
  da validação; pode ser combinado com a geração do PDF.
- `--validate` não gera PDF e retorna **1** se houver qualquer erro de
  validação (DV da chave, CNPJ/CPF, totais, protocolo), **0** caso contrário.
  Avisos (ex.: homologação "SEM VALOR FISCAL") não alteram o código.
- Códigos de saída: **0** sucesso, **1** documento/processamento inválido,
  **2** uso inválido (opção desconhecida, `--output` inadequado para lote etc.).
- O lote ignora arquivos que não sejam `.xml` e cria o diretório de saída se
  necessário. Sem `-o`, cada PDF é gravado ao lado do XML de origem.

### Testes de renderização

```bash
npm run golden   # regenera tests/golden/*.png (após mudanças de leiaute)
```

A suíte rasteriza os PDFs com `pdfjs-dist` + `@napi-rs/canvas` (binários para
todos os SOs), compara com imagens douradas com tolerância e verifica por
extração de texto que cada campo cai no seu quadro. `npm run docs:images`
copia as mesmas rasterizações para `docs/images/` (usadas neste README e no
README.en.md).

Há ainda um smoke test de navegador: `tests/browser-esm.test.ts` roda com
`happy-dom`, importa o **build ESM publicado** (`dist/index.js`) e renderiza um
DANFE e um NFC-e, validando a estrutura do PDF com `pdf-lib`. O binário é
exercitado por `tests/cli.test.ts`, inclusive com processos reais e códigos de
saída (0/1/2).

## Cobertura do modelo tipado

Layout **4.00** conforme os XSDs oficiais (vendados em [`schemas/`](schemas/)):

- `ide` (incluindo `NFref`), `emit`, `dest`;
- `det/prod` e `det/imposto`: **todos os grupos de ICMS** (CST 00, 02, 10, 15,
  20, 30, 40/41/50, 51, 53, 60, 61, 70, 90 + `ICMSPart` + `ICMSST`) e
  **todos os CSOSN** (101, 102/103/300/400, 201, 202/203, 500, 900), `IPI`
  (IPITrib/IPINT), `PIS`/`COFINS` (Aliq/Qtde/NT/Outr), `ICMSUFDest`, `II`,
  `ISSQN` por item e os grupos `IS` e `IBSCBS` da **Reforma Tributária** no
  leiaute publicado (NT 2025.002-RTC v1.30, XSD `PL_010b`), mais `vItem`;
- `total` (`ICMSTot`, `ISSQNtot`, `retTrib`, `ISTot`, `IBSCBSTot`, `vNFTot`);
- `transp` (transporta, `retTransp`, veículo, reboques, volumes com lacres);
- `cobr` (fatura e duplicatas), `pag` (todas as formas de pagamento, cartões,
  troco), `infAdic`, `infRespTec`, `autXML` e `infNFeSupl` (QR Code da NFC-e,
  em CDATA);
- protocolo `protNFe` e eventos (`procEventoNFe`, cancelamento e CC-e),
  incluindo o `detEvento` genérico (`xs:anyType`).

## Desenvolvimento

```bash
npm install        # dependências
npm run verify     # typecheck + lint + format + build + testes
npm run fixtures   # regenera o corpus em tests/fixtures/ (determinístico)
npm run golden     # regenera as imagens douradas em tests/golden/
npm run docs:images # regenera docs/images/ a partir de tests/golden/
```

- Testes: **vitest**, incluindo o corpus de XMLs sintéticos em
  `tests/fixtures/` (uma nota por CST/CSOSN, 10/20/60/95/120 itens —
  1/2/3/4/5 folhas, duplicatas, transporte, homologação, denegada, sem
  protocolo, CNPJ alfanumérico, DIFAL, ISSQN conjugado, IBS/CBS, NFC-e,
  cancelamento e CC-e), XMLs de terceiros em `tests/fixtures/externos/`
  (oráculo independente), assinaturas feitas pelo signxml em
  `tests/fixtures/signature/`, a CLI com processos reais, o build ESM em
  happy-dom, o hook XSD e os exemplos deste README.
- Finais de linha: **LF** (`.gitattributes`).
- CI: GitHub Actions em ubuntu/windows/macos × Node 20/22/24.

## Limitações conhecidas

- **Não há** DANFE Simplificado nem DANFE Simplificado – Etiqueta (MOC
  Anexo II §3.11 e §3.12).
- Os grupos `retirada` e `entrega` não fazem parte do modelo tipado; os
  quadros "Local de retirada" e "Local de entrega" (MOC §3.1.4 e §3.1.5) não
  são impressos.
- Os grupos IS/IBS/CBS da Reforma Tributária (leiaute da NT 2025.002-RTC
  v1.30) são lidos e os totais `ISTot`/`IBSCBSTot` são conferidos contra os
  itens, mas **não são impressos** no DANFE: a própria NT, no capítulo 9
  ("DANFE"), diz que as alterações do DANFE para os novos tributos "estão em
  estudo" (texto igual nas versões 1.30, 1.34 e 1.53). Elementos fora do XSD
  `PL_010b` e os nomes do rascunho da NT 2024.002 (`IBSCBSSel`,
  `IBSCBSSelTot`) não são lidos e geram aviso (`RTC_GRUPO_DESCONHECIDO`,
  `RTC_LEIAUTE_RASCUNHO`) em `validateNFe().avisos` e na CLI.
- **Fonte:** a MOC §3.7 pede Times New Roman ou Courier New. Para sair igual
  em qualquer sistema, a biblioteca embute a **DANFE Sans** (Liberation Sans,
  métrica Arial), mais larga; textos que não caberiam são comprimidos na
  horizontal (operador `Tz`, até 70% nos valores e 80% nos rótulos — a §3.7
  admite a densidade "17 CPP"), sem reduzir a altura mínima nem truncar.
- A fonte embutida cobre U+0020–007E, U+00A0–017F e alguns símbolos (travessão,
  aspas simples, €, ™). Outros caracteres são impressos com um substituto
  (aspas tipográficas → aspas retas, "≥" → ">=", demais → "?") e informados
  em `opcoes.onAviso`.
- No leiaute paisagem as alíquotas de ICMS e IPI ficam sob um único cabeçalho
  "ALÍQUOTAS ICMS IPI".
- A validação XSD depende de um validador fornecido pelo integrador (exemplo
  completo com `xmllint-wasm` acima).
- A verificação da assinatura não avalia a cadeia ICP-Brasil nem a validade
  temporal do certificado.
- Os XMLs da fábrica `danfe-br/fixtures` passam no XSD oficial vendado
  (`tests/xsd-corpus.test.ts`, libxml2 via `xmllint-wasm`) e levam uma
  assinatura XMLDSig **sintética**: válida criptograficamente, mas feita com a
  chave de teste pública de `tests/fixtures/signature/` — sem valor jurídico.
  Exceção: o fixture de CNPJ alfanumérico, porque nenhum XSD vendado aceita
  letras em `TCnpj` nem na chave (`[0-9]{14}`/`[0-9]{44}` no PL 009q e no
  PL 010b).
- `detectaEsquemaXsd` escolhe o PL 009q para `nfeProc`/`NFe` mesmo quando há
  grupos IS/IBS/CBS. Para esses documentos, valide o elemento `<NFe>` contra
  `schemas/PL_010b_NT2025_002_v1.30_RTC/nfe_v4.00.xsd` (o pacote PL 010b não
  traz `procNFe`).

## Fontes oficiais

- [MOC 7.0 e anexos](https://www.confaz.fazenda.gov.br/legislacao/arquivo-manuais)
  (Ato COTEPE ICMS 69/20) — Visão Geral, Anexo I (leiaute e regras de
  validação) e Anexo II (DANFE, inclusive §3.8.2/Anexo III.04 paisagem).
- [Portal NFC-e da SVRS — Manuais](https://dfe-portal.svrs.rs.gov.br/Nfce/Documentos)
  — Manual de Padrões Técnicos do DANFE-NFC-e e QR Code v5.1 e Manual de
  Especificações Técnicas do DANFE NFC-e e QR Code v5.0.
- [Portal Nacional da NF-e](https://www.nfe.fazenda.gov.br) e
  [Portal DFe da SVRS](https://dfe-portal.svrs.rs.gov.br/NFe/Documentos)
  (schemas XSD PL_009q/PL_010b e notas técnicas 2024.002, 2025.001 etc.).
- [NT 2025.001 v1.01 — NFC-e: Leiaute do QR-Code versão 3](https://www.nfe.fazenda.gov.br/portal/exibirArquivo.aspx?conteudo=trSXReoZPuY=)
  (26/06/2025): `https://endereco-consulta-QRCode?p=|<chave>|...`.
- XSDs oficiais vendados em [`schemas/`](schemas/README.md) com fonte e data.

## Licença

[MIT](LICENSE) © Hadagalberto Junior.
