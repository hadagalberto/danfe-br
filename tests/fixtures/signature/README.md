# Fixtures de assinatura XMLDSig

- `cert.pem` / `key.pem`: certificado autoassinado RSA 2048 **sintético**
  (`CN=danfe-br test signer`), gerado uma única vez com
  `openssl req -x509 -newkey rsa:2048 -sha256`. Não pertence a nenhum
  contribuinte; serve só para testes.
- `signxml-*.xml`: NF-e/NFC-e assinados por uma implementação independente,
  o [signxml](https://github.com/XML-Security/signxml) 5.4.0 (Python, lxml
  6.2.1 / libxml2 C14N). São o oráculo de `tests/assinatura-externa.test.ts`.

Os três primeiros foram assinados a partir da versão do corpus anterior à
assinatura sintética da fábrica (a que ainda não trazia `Signature`). Hoje o
corpus já sai assinado com esta mesma chave (`src/fixtures/assinatura.ts`), e
`tests/fixtures-assinatura.test.ts` confere que, retirado o `Signature` de
cada `signxml-*.xml`, o assinador da fábrica reproduz byte a byte o
`DigestValue` e o `SignatureValue` do signxml. Para regenerar a partir do
corpus atual, retire antes o `Signature` dos arquivos de entrada.

| Arquivo                                | Origem do XML                                          |
| -------------------------------------- | ------------------------------------------------------ |
| `signxml-nfe-cst-00.xml`               | `tests/fixtures/nfe-cst-00.xml`                        |
| `signxml-nfe-duplicatas.xml`           | `tests/fixtures/nfe-duplicatas.xml`                    |
| `signxml-nfce-anonima.xml`             | `tests/fixtures/nfce-anonima.xml`                      |
| `signxml-sped-da-nfe-rtc-completa.xml` | `tests/fixtures/externos/sped-da-nfe-rtc-completa.xml` |

Parâmetros (os do leiaute da NF-e): `SignatureMethod.RSA_SHA1`,
`DigestAlgorithm.SHA1`, `CanonicalizationMethod.CANONICAL_XML_1_0`,
transforms enveloped-signature + C14N, `signer.namespaces = {None: xmldsig}`,
`reference_uri = "#" + infNFe/@Id`, `Signature` como último filho de `<NFe>`.
Cada arquivo gerado é conferido pelo `XMLVerifier` do próprio signxml antes de
ser gravado.

## Como regenerar

Fora do repositório, num ambiente virtual descartável:

```sh
python -m venv sxenv
sxenv/bin/pip install signxml==5.4.0   # Windows: sxenv\Scripts\pip
# da raiz do repositório, com o script abaixo salvo como assinar_signxml.py:
sxenv/bin/python assinar_signxml.py tests/fixtures/signature \
  tests/fixtures/nfe-cst-00.xml tests/fixtures/nfe-duplicatas.xml \
  tests/fixtures/nfce-anonima.xml tests/fixtures/externos/sped-da-nfe-rtc-completa.xml
```

A assinatura RSA PKCS#1 v1.5 é determinística, então os arquivos se repetem
byte a byte com a mesma chave e as mesmas entradas.

## Script exato

```python
"""Assina fixtures NF-e com signxml (libxml2 C14N 1.0, RSA-SHA1, SHA-1).

Uso (a partir da raiz do repositório):
    python assinar_signxml.py tests/fixtures/signature tests/fixtures/<arquivo>.xml ...

Para cada XML de entrada, o elemento <NFe> é assinado (Reference URI
"#" + infNFe/@Id, transforms enveloped-signature + C14N 1.0) e o <Signature>
fica como último filho de <NFe>, como exige o leiaute da NF-e. O restante do
documento (nfeProc/protNFe, espaços em branco) é preservado. O resultado é
gravado em <saida>/signxml-<arquivo>.xml e conferido com o XMLVerifier do
próprio signxml.
"""

import sys
from pathlib import Path

from lxml import etree
from signxml import (
    CanonicalizationMethod,
    DigestAlgorithm,
    SignatureConstructionMethod,
    SignatureMethod,
    XMLSigner,
    XMLVerifier,
)
from signxml.verifier import SignatureConfiguration

NS_NFE = "http://www.portalfiscal.inf.br/nfe"
NS_DSIG = "http://www.w3.org/2000/09/xmldsig#"


class SignerNFe(XMLSigner):
    # O leiaute da NF-e exige RSA-SHA1/SHA-1; o signxml os bloqueia por padrão.
    def check_deprecated_methods(self):
        pass


def main() -> None:
    saida = Path(sys.argv[1])
    chave = (saida / "key.pem").read_bytes()
    cert = (saida / "cert.pem").read_bytes()
    parser = etree.XMLParser(remove_blank_text=False)

    for entrada in map(Path, sys.argv[2:]):
        arvore = etree.parse(str(entrada), parser)
        raiz = arvore.getroot()
        nfe = raiz if raiz.tag == f"{{{NS_NFE}}}NFe" else raiz.find(f"{{{NS_NFE}}}NFe")
        inf = nfe.find(f"{{{NS_NFE}}}infNFe")

        signer = SignerNFe(
            method=SignatureConstructionMethod.enveloped,
            signature_algorithm=SignatureMethod.RSA_SHA1,
            digest_algorithm=DigestAlgorithm.SHA1,
            c14n_algorithm=CanonicalizationMethod.CANONICAL_XML_1_0,
        )
        signer.namespaces = {None: NS_DSIG}
        assinado = signer.sign(nfe, key=chave, cert=cert, reference_uri="#" + inf.get("Id"))
        assert etree.QName(assinado[-1]).localname == "Signature"

        if nfe is raiz:
            arvore = etree.ElementTree(assinado)
        else:
            raiz.replace(nfe, assinado)

        destino = saida / f"signxml-{entrada.name}"
        arvore.write(str(destino), xml_declaration=True, encoding="UTF-8")

        # Conferência independente com o verificador do próprio signxml.
        config = SignatureConfiguration(
            signature_methods=[SignatureMethod.RSA_SHA1],
            digest_algorithms=[DigestAlgorithm.SHA1],
            require_x509=True,
        )
        relido = etree.parse(str(destino), parser).getroot()
        alvo = relido if relido.tag == f"{{{NS_NFE}}}NFe" else relido.find(f"{{{NS_NFE}}}NFe")
        XMLVerifier().verify(alvo, x509_cert=cert, expect_config=config)
        print("ok", destino)


if __name__ == "__main__":
    main()
```
