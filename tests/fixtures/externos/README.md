# XMLs de terceiros (oráculo independente)

Estes arquivos **não** foram gerados por esta biblioteca. Eles servem de
oráculo independente para `tests/externos.test.ts`: o parser e os
renderizadores são exercitados com XML escrito por outra implementação, e os
valores esperados (chave, `cProd`, `nDup`) são lidos do próprio XML no teste.

Os arquivos são cópias byte a byte (SHA-256 abaixo) do projeto
[nfephp-org/sped-da](https://github.com/nfephp-org/sped-da), no commit
`75bc2452d9d1c95bd647a2386267fe70dc9cafac`.

| Arquivo local                       | Origem (`tests/fixtures/xml/` no commit acima)                                                                                                                  | SHA-256                                                            |
| ----------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------ |
| `sped-da-nfe.xml`                   | [`nfe.xml`](https://github.com/nfephp-org/sped-da/blob/75bc2452d9d1c95bd647a2386267fe70dc9cafac/tests/fixtures/xml/nfe.xml)                                     | `c52281b2b25fd50961359e8ee17b37add1c69a887f01e72def1e5ab06c89adfc` |
| `sped-da-nfe-rtc-completa.xml`      | [`nfe_rtc_completa.xml`](https://github.com/nfephp-org/sped-da/blob/75bc2452d9d1c95bd647a2386267fe70dc9cafac/tests/fixtures/xml/nfe_rtc_completa.xml)           | `6549d9fc0e673c80619032d5f822c242c619e21a1de280412d673a00f24c6bbf` |
| `sped-da-nfe-rtc-regime-normal.xml` | [`nfe_rtc_regime_normal.xml`](https://github.com/nfephp-org/sped-da/blob/75bc2452d9d1c95bd647a2386267fe70dc9cafac/tests/fixtures/xml/nfe_rtc_regime_normal.xml) | `f67e4f8e3d62f58b4917c5e8f1059855a0d590facf6d5e8ae6ae59abe2e49adf` |

## Licença

O `composer.json` do sped-da declara a licença como uma escolha entre
`LGPL-3.0-or-later`, `GPL-3.0-or-later` e `MIT`. Estes arquivos são
redistribuídos aqui sob a opção **MIT**, compatível com a licença deste
repositório. Copyright dos autores do projeto nfephp-org/sped-da.

## Observações

- Os dados são fictícios ou anonimizados na origem (razões sociais como
  "FULANO & DE TAL LTDA" e "EMPRESA EXEMPLO LTDA"). `sped-da-nfe.xml` tem
  chave e assinatura propositalmente inválidas; a biblioteca aponta
  `CHAVE_CONSISTENCIA` na validação, mas o DANFE é impresso normalmente.
- Os dois arquivos RTC são da reforma tributária (grupos IBS/CBS), em
  ambiente de homologação.
- Não há NFC-e (modelo 65) versão 4.00 com dados fictícios no sped-da: os
  exemplos de NFC-e disponíveis são da versão 3.10 ou contêm dados de um
  contribuinte real e por isso não foram copiados.
- Não altere estes arquivos: atualize a partir da origem e registre o novo
  commit e os novos SHA-256.
