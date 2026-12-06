# danfe-br (English)

[![CI](https://github.com/hadagalberto/danfe-br/actions/workflows/ci.yml/badge.svg)](https://github.com/hadagalberto/danfe-br/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)

**danfe-br** is a pure-TypeScript library (no native dependencies) for
Brazilian electronic invoices — **NF-e (model 55)** and **NFC-e (model 65)**.
It parses the authorized XML, validates the document and renders the official
auxiliary documents as PDF: **DANFE** (portrait and landscape) and
**DANFE NFC-e** (80 mm and 58 mm, with the QR Code), plus an **ESC/POS** byte
stream for thermal printers.

> Status: **Milestones 1–6 complete** — typed model, parser, validation
> (including an **optional XSD hook**), fixture factory, barcodes (Code 128 /
> QR Code), XMLDSig verification of `infNFe`, portrait **and landscape DANFE**,
> NFC-e (80/58 mm), ESC/POS output, event documents (cancellation and
> correction letter) and the **`danfe` CLI** (single file, batch, `--layout`,
> `--logo`, `--json`, `--validate`). The ESM build is also smoke-tested in a
> browser-like context. Milestone 6 audited every SPEC item and recorded the
> result in [`docs/SPEC-CHECKLIST.md`](docs/SPEC-CHECKLIST.md).

## Gallery

Images generated from the visual regression goldens (`npm run docs:images`):

<p align="center">
  <img src="docs/images/danfe-retrato.png" width="280" alt="Portrait DANFE">
  <img src="docs/images/danfe-paisagem.png" width="380" alt="Landscape DANFE">
</p>
<p align="center"><em>Portrait and landscape DANFE (MOC 7.0 — Anexo II).</em></p>

<p align="center">
  <img src="docs/images/danfe-nfce-80.png" width="180" alt="80 mm NFC-e DANFE">
  <img src="docs/images/danfe-nfce-58.png" width="140" alt="58 mm NFC-e DANFE">
  <img src="docs/images/danfe-homologacao.png" width="180" alt="Homologation DANFE">
  <img src="docs/images/evento-cancelamento.png" width="180" alt="Cancellation receipt">
</p>
<p align="center"><em>80/58 mm NFC-e, homologation watermark and cancellation receipt.</em></p>

## Install

The package is **not published to npm yet**, and the repository has no
releases or tags. Today there are two ways to install it.

Straight from GitHub (the `prepare` script builds the package on install):

```bash
npm install github:hadagalberto/danfe-br
```

From source:

```bash
git clone https://github.com/hadagalberto/danfe-br
cd danfe-br
npm install   # installs dependencies and builds (prepare script)
```

Once the package is published, `npm install danfe-br` will be enough.
Publishing is always manual: the [`release`](.github/workflows/release.yml)
workflow only runs on `workflow_dispatch` and, unless whoever dispatches it
ticks `publicar`, it only runs `npm publish --dry-run`.

The `ts` examples below read fixtures from `tests/fixtures/` and run as written
from the root of a clone: `tests/readme.test.ts` typechecks and executes each
one.

Requires **Node.js ≥ 20**. Works in Node and the browser (pure TS, no native
deps). The library ships as ESM + CJS; renderers are loaded on demand, so a
bundle that imports only the parser or validators does not include `pdf-lib`
(budget checked in CI by `scripts/bundle-size.mjs`). The CLI is ESM, at
`dist/cli.js` (use
`node dist/cli.js ...` in the examples below).

## Usage

### Parsing the authorized XML

```ts
import { readFileSync } from 'node:fs';
import { parseNFe } from 'danfe-br';

// Text or bytes: bytes are decoded by the encoding declared in <?xml ...?>
// (UTF-8, ISO-8859-1 or windows-1252).
const proc = parseNFe(readFileSync('tests/fixtures/nfe-cst-00.xml'));

proc.nfe.chave; // access key (44 digits)
proc.nfe.ide.nNF; // invoice number
proc.nfe.det[0]?.imposto.icms; // typed ICMS group (union by CST/CSOSN)
proc.protNFe?.cStat; // 100 = authorized
```

Events (cancellation and correction letter):

```ts
import { readFileSync } from 'node:fs';
import { parseEventoNFe } from 'danfe-br';

const evento = parseEventoNFe(readFileSync('tests/fixtures/evento-cancelamento.xml'));
// root procEventoNFe, procEventoCancNFe (cancellation, 110111)
// or procCCeNFe (correction letter, 110110)
evento.evento.infEvento.detEvento; // typed by tpEvento
```

### Validation (reports, never throws)

```ts
import { readFileSync } from 'node:fs';
import { parseNFe, validateNFe } from 'danfe-br';

const proc = parseNFe(readFileSync('tests/fixtures/nfe-cst-00.xml'));
const resultado = validateNFe(proc);

resultado.valido; // no errors?
resultado.problemas; // errors + warnings, with official rule and cStat
resultado.situacaoProtocolo.autorizada; // cStat 100/150 with a protocol matching the invoice
resultado.situacaoProtocolo.semValorFiscal; // homologation/not authorized
```

Validations in this milestone (each cites its official source in code):
access-key check digit (module 11, per MOC 7.0 — Visão Geral 2.2.6.2, rule
B23-10/cStat 253) and consistency with `ide` (A03-10/cStat 502); numeric and
**alphanumeric CNPJ** (ASCII−48 per NT 2025.001, cStat 207/208); CPF (cStat
401/237); totals recomputation (cStat 531-609) including the official `vNF`
formula (W16-10/cStat 610, R$ 0.50 tolerance); per-item recomputation (cStat
629/630, 528, 353); protocol status (cStat 100/150/110/301-303) and the
“SEM VALOR FISCAL” (no fiscal value) rules for homologation.

### Optional XSD validation hook

The core **does not** require native libxml (the SPEC restricts runtime deps to
`pdf-lib`, a pure-JS XML parser and the in-house barcodes). Instead, callers
inject any validator they choose (libxml, Xerces, a SEFAZ service, etc.). The
official PL 009q / PL 010b XSDs are already vendored in
[`schemas/`](schemas/README.md) and `detectaEsquemaXsd` reports which one applies:

```ts
import { readFileSync, readdirSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { detectaEsquemaXsd, validaNFeComXsd } from 'danfe-br';
import { validateXML } from 'xmllint-wasm'; // libxml2 in WebAssembly (npm i -D xmllint-wasm)

// The official XSDs ship with the package, in `schemas/`.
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
    // the main XSD imports the others from the same folder (types, xmldsig)
    preload: readdirSync(pasta)
      .filter((nome) => nome.endsWith('.xsd'))
      .map((nome) => ({ fileName: nome, contents: readFileSync(join(pasta, nome), 'utf8') })),
  });
  return {
    valido: valid,
    problemas: errors.map((erro) => ({ message: erro.message, linha: erro.loc?.lineNumber })),
  };
});

resultado.xsd.valido; // true: this third-party XML follows the XSD
resultado.valido; // false: the sample's key does not match ide/emit (CHAVE_CONSISTENCIA)
resultado.xsd.problemas; // normalized XSD problems (XSD_* codes)
```

The hook may be synchronous or asynchronous. Validator failures are reported
as `XSD_HOOK_FALHA` problems — never thrown. Sources: NF-e SVRS portal
<https://dfe-portal.svrs.rs.gov.br/NFe/Documentos> (MOC 7.00 and schema
packages) and `schemas/README.md`.

### Fixture factory (`danfe-br/fixtures`)

Generates **realistic** synthetic XMLs (fictional companies, valid check
digits, totals recomputed to pass validation):

```ts
import {
  montaNFe,
  montaNFeProc,
  nfeProcToXml,
  itemSintetico,
  protNFeSintetico,
} from 'danfe-br/fixtures';

const nfe = montaNFe({
  seed: 'my-invoice',
  itens: [
    itemSintetico({
      seed: 'item-1',
      icms: { grupo: 'ICMS00', orig: 0, cst: '00', modBC: 3, vBC: 1000, pICMS: 18, vICMS: 0 },
    }),
  ],
});
const xml = nfeProcToXml(montaNFeProc(nfe, protNFeSintetico(nfe)));
```

Deterministic: the same `seed` produces identical bytes.

### Barcodes (milestone 2)

```ts
import { readFileSync } from 'node:fs';
import { encodeCode128, encodeQrCode, parseNFe } from 'danfe-br';

const nfce = parseNFe(readFileSync('tests/fixtures/nfce-anonima.xml'));

const barcode = encodeCode128(nfce.nfe.chave); // Code 128C with fallback to B
barcode.larguras; // bar/space modules for rasterization
barcode.larguraModulos; // width without quiet zone

const qr = encodeQrCode(nfce.infNFeSupl!.qrCode, { nivelCorrecao: 'M' });
qr.versao; // 1–40 (smallest that fits)
qr.mascara; // 0–7, lowest N1–N4 penalty (ISO/IEC 18004)
qr.modulos; // [y][x] matrix, `true` = dark
qr.paraSvg(4, 4); // SVG with quiet zone
```

Both are pure TS with no runtime dependencies. Tests decode the generated
symbols with independent decoders (`@zxing/library` for Code 128, `jsQR` for
QR), including all 40 QR versions.

### XMLDSig verification (milestone 2)

```ts
import { readFileSync } from 'node:fs';
import { verificaAssinaturaNFe } from 'danfe-br';

// Signed with signxml (Python) — see tests/fixtures/signature/README.md.
const xmlAssinado = readFileSync('tests/fixtures/signature/signxml-nfe-cst-00.xml', 'utf8');
const resultado = verificaAssinaturaNFe(xmlAssinado);

resultado.valido; // DigestValue (C14N + SHA-1) and SignatureValue (RSA-SHA1) match?
resultado.erros; // failure reasons — never throws on an invalid signature
resultado.detalhes.digestValido;
resultado.detalhes.assinaturaValida;
resultado.detalhes.certificado.bitsModulo; // RSA key extracted from the X.509
```

NF-e profile: C14N 1.0 without comments, SHA-1, RSA-SHA1 (PKCS#1 v1.5) and the
X.509 certificate in `KeyInfo/X509Data/X509Certificate`. The ICP-Brasil trust
chain and certificate validity period are **not** evaluated — only the
cryptographic integrity of `infNFe`.

### Portrait DANFE (milestone 3)

```ts
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { parseNFe, renderDanfe } from 'danfe-br';

const proc = parseNFe(readFileSync('tests/fixtures/nfe-cst-00.xml'));

const pdf: Uint8Array = await renderDanfe(proc, {
  logo: readFileSync('docs/images/danfe-retrato.png'), // PNG or JPEG, optional (MOC §3.1.3)
  onAviso: (aviso) => console.warn(aviso.mensagem), // character with no glyph in the font
});
mkdirSync('.tmp', { recursive: true });
writeFileSync('.tmp/nota.pdf', pdf);
```

A4 portrait PDF following MOC 7.00 Anexo II: canhoto, optional logo, Code 128C
chave barcode, all quadros, minimum font sizes, automatic product pagination
with `FOLHA X/Y` continuation sheets, additional-information overflow and the
`SEM VALOR FISCAL` / `CANCELADA` / `DENEGADA` / `CONTINGÊNCIA` watermarks. The
embedded font is DANFE Sans (subset of Liberation Sans, SIL OFL 1.1 — see
`assets/fonts/`). Visual regression tests rasterize with `pdfjs-dist` +
`@napi-rs/canvas` and compare against `tests/golden/`; regenerate with
`npm run golden`.

### Landscape DANFE, NFC-e, ESC/POS and events (milestone 4)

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

// Thermal NFC-e — QR Code read from infNFeSupl/qrCode, key in 11 groups of 4
const cupom80 = await renderDanfeNfce(procNfce);
const cupom58 = await renderDanfeNfce(procNfce, { larguraMm: 58 });

// ESC/POS: native GS ( k QR command, PC860, partial cut
const bytes = toEscPos(procNfce, { larguraMm: 80 });

// Event receipts: CANCELADO stamp and correction letter
const cancelado = await renderEvento(procCancelamento);
const cce = await renderEvento(procCCe);
```

The NFC-e follows the [official DANFE NFC-e and QR Code manual v6.0](https://www.nfe.fazenda.gov.br/PORTAl/exibirArquivo.aspx?conteudo=k%2FIuuaW4YiY%3D).
It uses divisions I–IX, 2 mm side margins, a QR Code with level M/UTF-8, and
the access key in 11 groups of 4 digits. The manual specifies a minimum
QR Code size of 25 mm.
The QR Code is encoded **verbatim** from the XML `qrCode` field — no parameters
are recomputed — so layouts v1/v2 and the **version 3** payload defined by
[NT 2025.001 v1.01 — “NFC-e: Leiaute do QR-Code versão 3”](https://www.nfe.fazenda.gov.br/portal/exibirArquivo.aspx?conteudo=trSXReoZPuY=)
(26/06/2025, joint technical act 2/2026) are both supported. A round-trip test
uses a version-3 payload. ESC/POS command bytes are asserted with exact vectors
in the test suite; the Epson references are cited in `src/render/escppos.ts`.

### `danfe` CLI (milestone 5)

The package installs the `danfe` binary:

Examples **executed and verified** in this repository (outputs under `.tmp/`):

```bash
node dist/cli.js tests/fixtures/nfe-cst-00.xml -o .tmp/nota.pdf
# exit 0 → .tmp/nota.pdf (%PDF-)

node dist/cli.js tests/fixtures/nfe-cst-00.xml \
  --layout paisagem --logo docs/images/danfe-retrato.png -o .tmp/nota-paisagem.pdf
# exit 0 → landscape A4 PDF with logo

node dist/cli.js tests/fixtures/nfce-anonima.xml --papel 58 -o .tmp/cupom.pdf
# exit 0 → 58 mm thermal NFC-e (model 65 auto-detected)

node dist/cli.js tests/fixtures/nfe-cst-00.xml --validate
# exit 0, no output: authorized and consistent invoice

mkdir -p .tmp/notas && cp tests/fixtures/nfe-cst-00.xml tests/fixtures/nfe-duplicatas.xml .tmp/notas/
node dist/cli.js .tmp/notas -o .tmp/pdfs/
# exit 0 → .tmp/pdfs/nfe-cst-00.pdf and .tmp/pdfs/nfe-duplicatas.pdf

node dist/cli.js tests/fixtures/nfe-cst-00.xml --validate --json
# exit 0 → JSON with key, model, number, series, issuer and validation

node dist/cli.js --help          # exit 0
node dist/cli.js --version       # exit 0 → danfe-br 0.1.0
```

`--json` includes, among other fields,
`"chave": "35260110562655620245550280000217691341262140"`,
`"modelo": 55`, `"emitente": "Indústria Vale Verde Ltda"` and
`"validacao": { "valido": true, ... }`. Combined with `--validate`, no PDF is
written. To see a real validation error, change the check digit in a copy of
the XML and run `--validate`: the result is `exit 1` with
`erro CHAVE_DV [B23-10] (cStat 253): Dígito verificador ... inválido`.

- `--layout` accepts `retrato` (default), `paisagem` and `nfce`; when omitted,
  model 65 documents are rendered as NFC-e automatically. `--papel` selects
  80 mm (default) or 58 mm.
- `--logo` accepts PNG or JPEG (file signature checked).
- `--json` prints the key, model, number, series, issuer and the full validation
  result; it can be combined with PDF generation.
- `--validate` writes no PDF and exits **1** on any validation error (access
  key digit, CNPJ/CPF, totals, protocol), **0** otherwise. Warnings (e.g.
  homologation "SEM VALOR FISCAL") do not change the exit code.
- Exit codes: **0** success, **1** invalid document/processing error,
  **2** invalid usage (unknown option, `--output` unsuitable for a batch, etc.).
- Batch mode ignores non-`.xml` files and creates the output directory if
  needed. Without `-o`, each PDF is written next to its source XML.

## Development

```bash
npm install
npm run verify     # typecheck + lint + format + build + tests
npm run fixtures   # regenerate the corpus in tests/fixtures/ (deterministic)
npm run golden     # regenerate tests/golden/
npm run docs:images # regenerate docs/images/ from tests/golden/
```

Tests run on **vitest**, including a committed corpus of synthetic XML
fixtures in `tests/fixtures/` (one invoice per CST/CSOSN family,
10/20/60/95/120 items → 1/2/3/4/5 sheets, installments, transport,
homologation, denied, no-protocol, alphanumeric CNPJ, DIFAL, mixed ISSQN,
IBS/CBS, NFC-e, cancellation and correction-letter events), third-party XMLs
in `tests/fixtures/externos/` (independent oracle), signxml-signed files in
`tests/fixtures/signature/`, the CLI as real processes, the ESM build in
happy-dom, the XSD hook and the examples in this README.
The browser test imports the **published ESM bundle** (`dist/index.js`) inside
happy-dom and validates real rendered PDFs with `pdf-lib`; the CLI suite also
spawns the actual binary to assert exit codes 0/1/2.

## Known limitations

- **No** simplified DANFE ("DANFE Simplificado") or label DANFE ("Etiqueta")
  (MOC Annex II §3.11 and §3.12).
- The `retirada` and `entrega` groups are not part of the typed model; the
  pick-up and delivery location boxes (MOC §3.1.4 and §3.1.5) are not printed.
- The IS/IBS/CBS groups from the tax reform (layout of NT 2025.002-RTC
  v1.30) are parsed and the `ISTot`/`IBSCBSTot` totals are checked against the
  items, but they are **not printed** on the DANFE: chapter 9 ("DANFE") of the
  NT says the DANFE changes for the new taxes are still "em estudo" (under
  study; same text in versions 1.30, 1.34 and 1.53). Elements outside the
  `PL_010b` XSD and the NT 2024.002 draft names (`IBSCBSSel`,
  `IBSCBSSelTot`) are not read and raise a warning (`RTC_GRUPO_DESCONHECIDO`,
  `RTC_LEIAUTE_RASCUNHO`) in `validateNFe().avisos` and in the CLI.
- **Font:** MOC §3.7 asks for Times New Roman or Courier New. For identical
  output on every OS the library embeds **DANFE Sans** (Liberation Sans, Arial
  metrics), which is wider; text that would not fit is condensed horizontally
  (`Tz` operator, down to 70% for values and 80% for labels — §3.7 allows the
  "17 CPP" density), never shrunk below the minimum height or truncated.
- The embedded font covers U+0020–007E, U+00A0–017F and a few symbols (dash,
  single quotes, €, ™). Other characters are printed as a substitute (curly
  quotes → straight quotes, "≥" → ">=", anything else → "?") and reported via
  `opcoes.onAviso`.
- In the landscape layout the ICMS and IPI rates share a single "ALÍQUOTAS
  ICMS IPI" header.
- XSD validation needs a validator supplied by the integrator (full
  `xmllint-wasm` example above).
- Signature verification does not check the ICP-Brasil chain or the
  certificate's validity period.
- XMLs from the `danfe-br/fixtures` factory pass the vendored official XSD
  (`tests/xsd-corpus.test.ts`, libxml2 via `xmllint-wasm`) and carry a
  **synthetic** XMLDSig signature: cryptographically valid, but made with the
  public test key in `tests/fixtures/signature/`, so it has no legal value.
  Exception: the alphanumeric-CNPJ fixture, because no vendored XSD accepts
  letters in `TCnpj` or in the access key (`[0-9]{14}`/`[0-9]{44}` in both
  PL 009q and PL 010b).
- The XSD hook selects PL 010b for documents with IS/IBS/CBS fields or totals.
  The local `nfeProc` XSD entry point exposes the official PL 010b `TNfeProc` type.
- The parser rejects DTDs and limits input to 16 MiB for bytes or 16 Mi UTF-16
  code units for text. The CLI reads up to 16 MiB per XML or logo file.
  PNG logos can have up to 4096 pixels per side.
- Pass `eventos` to print `CANCELADA` when an accepted `110111` event and its
  response match the invoice's access key and environment.

## Official sources

- MOC 7.0 and annexes (CONFAZ, Ato COTEPE ICMS 69/20), including the landscape
  layout in Anexo II §3.8.2 / Anexo III.04.
- [DANFE NFC-e and QR Code manual v6.0](https://www.nfe.fazenda.gov.br/PORTAl/exibirArquivo.aspx?conteudo=k%2FIuuaW4YiY%3D).
- National NF-e portal and SVRS DFe portal (XSD packages PL_009q / PL_010b,
  technical notes 2024.002 / 2025.001 etc.).
- [NT 2025.001 v1.01 — NFC-e QR Code version 3](https://www.nfe.fazenda.gov.br/portal/exibirArquivo.aspx?conteudo=trSXReoZPuY=)
  (26/06/2025): `https://consulta.invalid/nfce?p=<chave>|3|<tpAmb>` for online issuance.
- Official XSDs vendored under [`schemas/`](schemas/README.md) with source
  URLs and versions.

## License

[MIT](LICENSE) © Hadagalberto Junior.
