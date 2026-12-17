# PPGA Interativo

Teses e dissertações do Programa de Pós-Graduação em Administração da Universidade Presbiteriana Mackenzie, transformadas em apresentações interativas em linguagem simples.

Site: https://ailabmack.github.io/ppga-interativo/

## Estrutura

```
index.html            página do projeto e índice de trabalhos
sobre/                página "Sobre o projeto"
en/                   versão em inglês, espelhando a mesma estrutura (en/index.html, en/sobre/, en/teses/...)
assets/               motor compartilhado das apresentações (motor.css, motor.js)
dados/linhas.json     linhas de pesquisa e docentes do PPGA
dados/grafo.json      dados do mapa 3D (gerado, não editar à mão)
dados/embeddings.json cache dos vetores do mapa (gerado)
dados/palavras-*.json espaço de palavras do mapa (gerado)
mapa/                 mapa 3D das pesquisas (en/mapa/ em inglês)
scripts/              atualizar_grafo.py, que gera o mapa (e palavras_mapa.py, o modo Palavras)
teses/                uma pasta por tese de doutorado
dissertacoes/         uma pasta por dissertação de mestrado
```

Cada trabalho fica em sua própria pasta, nomeada `ANO-sobrenome-tema`, com:

- `index.html`: a apresentação interativa (HTML, CSS e JS puros, sem build), que carrega o motor de `../../assets/`
- `meta.json`: os metadados usados no índice (título, autor, orientador, linha, ano, nível, palavras-chave, resumo)
- `tese.pdf` ou `dissertacao.pdf` (opcional): o texto completo. Se não houver PDF, preencha `link` no `meta.json` com o endereço do repositório institucional.

### Campos do `meta.json`

| Campo | Exemplo |
|---|---|
| `slug` | `2025-garran-reputacao-legitimidade` (igual ao nome da pasta) |
| `nivel` | `doutorado` ou `mestrado` |
| `titulo`, `titulo_curto`, `chamada` | título completo, título da capa e uma frase de chamada |
| `autor`, `orientador`, `coorientador` | nomes completos (`coorientador` pode ser `null`) |
| `linha` | `FE`, `GHSO` ou `CEI` (ver `dados/linhas.json`) |
| `ano` | `2025` |
| `palavras_chave` | lista de termos |
| `resumo` | um parágrafo em linguagem simples |
| `ods` | até 3 ODS da ONU, do mais próximo ao menos: `[{"n": 9, "meta": "9.5", "motivo": "..."}]` (aparecem no card e na capa) |
| `en` | textos em inglês: `titulo`, `titulo_curto`, `chamada`, `resumo`, `palavras_chave`, `ods_motivo` (um por item de `ods`) |
| `pdf` | caminho relativo do PDF, ex. `tese.pdf`, ou `null` |
| `link` | URL externa do texto completo, ou `null` |

## Mapa 3D das pesquisas

Em `mapa/` (e `en/mapa/`), cada trabalho é uma esfera, ligada aos de conteúdo mais parecido. O mapa pode ser organizado por tema, ODS, orientador(a), linha de pesquisa ou ano.

A semelhança vem de *embeddings*, vetores que resumem o sentido do texto (título, palavras-chave e resumo em português). Eles são calculados no próprio computador pelo modelo aberto `BAAI/bge-m3`, sem chave de API nem custo. Os temas são grupos de trabalhos parecidos (k-means sobre os vetores).

Cada tema tem:
- **palavras do tema** (automáticas, PT e EN): as 7 palavras ou expressões mais típicas do tema, frequentes nos seus trabalhos e raras nos outros temas (c-TF-IDF);
- **um título** de até 7 palavras, escrito por uma pessoa a partir dessas palavras, em `dados/temas_nomes.json`:
  `{"3": {"pt": "ESG nas empresas de países emergentes", "en": "...", "palavras": [as palavras do tema quando o título foi escrito]}}`.
  Sem título, o mapa usa as 3 primeiras palavras do tema.

**Modo Palavras.** Um espaço 3D no estilo do Embedding Projector: as pesquisas (esferas fortes, coloridas pelo tema) são posicionadas por UMAP sobre os embeddings dos seus textos; em volta delas ficam, em cores claras, as cerca de 40 palavras e expressões mais típicas de cada apresentação interativa (o texto dos slides, não o PDF), escolhidas por TF-IDF e sem nomes de pessoas. Cada palavra fica entre as pesquisas que a usam. Os losangos marcam cada orientador(a), no centro das suas pesquisas. A busca acende as palavras que batem e as pesquisas que as usam; Enter leva até a palavra. Arquivos: `dados/palavras-pt.json`, `dados/palavras-en.json` e `dados/palavras-posicoes.json` (posições fixas das pesquisas nesse espaço). Os vetores das palavras ficam em `dados/cache/` (fora do git, cerca de 30 MB): num clone novo são recalculados na primeira execução.

**Depois de publicar um trabalho novo** (ou alterar um resumo), atualize o mapa na raiz do repositório:

```
uv run scripts/atualizar_grafo.py
```

- Só os trabalhos novos ou alterados são recalculados (cache em `dados/embeddings.json`). Na primeira vez, o modelo (cerca de 2 GB) é baixado.
- Quem já estava no mapa quase não se mexe: o trabalho novo nasce perto dos seus vizinhos e se acomoda. Os temas mantêm número e cores.
- Para recalcular tudo do zero (posições, temas e o espaço de palavras), use `--refazer`. Atenção: isso refaz os temas, e os títulos em `dados/temas_nomes.json` precisam ser conferidos. Faça isso de vez em quando, por exemplo depois de muitos trabalhos novos.
- Se um tema mudar muito (menos de 4 das 7 palavras em comum com as que estavam em `palavras` quando o título foi escrito), o script avisa para revisar o título. Ele também avisa se um título passar de 7 palavras ou se o número de temas mudar (por exemplo, depois de um `--refazer`).
- Não troque o modelo sem recalcular: vetores de modelos diferentes não se misturam (o script detecta e recalcula tudo).

## Visualizar localmente

Abra `index.html` no navegador ou sirva a pasta com `python3 -m http.server`.

## Licença

A infraestrutura é de código aberto, sob a [Licença MIT](LICENSE): motor das apresentações, estilos, mapa 3D e scripts, para quem quer fazer um projeto parecido. O conteúdo (textos, resumos, visualizações, desenhos e dados), as teses originais, as fotos do campus e as marcas não estão incluídos: todos os direitos reservados. Detalhes em [LICENCA.md](LICENCA.md).
