"""
Espaço de palavras do mapa 3D (modo "Palavras"), usado por atualizar_grafo.py.

- Lê o texto das apresentações interativas (index.html de cada trabalho, PT e EN),
  só o que está dentro dos slides.
- Escolhe as ~40 palavras ou expressões mais distintivas de cada trabalho (TF-IDF entre
  os trabalhos), sem nomes de pessoas.
- Calcula o embedding de cada palavra com o mesmo modelo dos trabalhos (bge-m3), então
  palavras e trabalhos vivem no mesmo espaço de sentido.
- Projeta as pesquisas em 3D com UMAP sobre os embeddings dos textos (bons para sentido).
- Cada palavra fica entre as pesquisas que a usam e as que mais se parecem com ela, com um
  pequeno deslocamento pelo próprio sentido (embeddings de palavras soltas são bons para
  vizinhança local, mas fracos para organizar o espaço todo, por isso não definem o layout).
- Atualização: pesquisas já posicionadas ficam paradas; as novas entram pela média das
  posições das mais parecidas. As palavras são recalculadas a partir das pesquisas.
  `--refazer` ajusta o UMAP de novo.
"""
from __future__ import annotations

import json
import re
import unicodedata
from html.parser import HTMLParser
from pathlib import Path

import numpy as np

POR_TRABALHO = 40
RAIO_U = 100.0

STOP_PT_EXTRA = set("""capítulo capítulos seção seções tela telas slide começar role voltar próximo anterior
resultados resultado tese dissertação autor autora orientador orientadora coorientador coorientadora programa
mackenzie presbiteriana universidade pós-graduação administração empresas doutorado mestrado ppga interativo
prof dr dra explicada ods onu objetivo objetivos desenvolvimento sustentável direto ponto partida mostra mostrou
mostram mostrar mostrando usou usando usa usam medir mediu mede medida medidas encontrou achado achados figura
gráfico tabela quadro exemplo exemplos parte partes ainda sempre nunca cerca vez vezes número números valor
valores pessoa pessoas coisa coisas lado lados quanto quanta quantos quantas jeito jeitos algum alguma alguns
algumas nenhum nenhuma dia dias mês meses semana capa versão interativa embaixo acima nossos nossas nosso
nossa identifico fato fatos listas lista vias virem preferem avaliam vigiam disseram proposta depois antes cada
outro outra tela texto textos página clique toque passe mouse cor cores barra barras linha linhas ponto pontos""".split())
STOP_EN_EXTRA = set("""chapter chapters section sections screen screens slide start scroll back next previous
results result thesis dissertation author advisor co-advisor program mackenzie presbyterian university graduate
business administration doctoral doctorate master ppga interactive prof dr explained sdg sdgs un goal goals
development sustainable straight starting point shows showed show used uses using measured measure measures
found finding findings figure chart table example examples part parts still always never around time times
number numbers value values person people thing things way ways day days month months week cover version
interactive below above click tap hover color colors bar bars line lines dot dots page text""".split())


class _Slides(HTMLParser):
    """Texto de dentro de <section class="slide">, sem script/style."""

    def __init__(self):
        super().__init__()
        self.prof = 0          # profundidade dentro de um slide
        self.pula = 0
        self.out: list[str] = []

    def handle_starttag(self, tag, attrs):
        if tag in ("script", "style", "noscript"):
            self.pula += 1
        if self.prof:
            self.prof += tag not in VOID
        elif tag == "section" and "slide" in (dict(attrs).get("class") or ""):
            self.prof = 1

    def handle_endtag(self, tag):
        if tag in ("script", "style", "noscript"):
            self.pula = max(0, self.pula - 1)
        if self.prof and tag not in VOID:
            self.prof -= 1

    def handle_data(self, d):
        if self.prof and not self.pula and d.strip():
            self.out.append(d.strip())


VOID = {"br", "img", "hr", "input", "meta", "link", "source", "wbr", "col", "area", "base", "embed", "param", "track"}


def texto_da_pagina(caminho: Path) -> str:
    if not caminho.exists():
        return ""
    p = _Slides()
    p.feed(caminho.read_text("utf-8", errors="ignore"))
    return " \n ".join(p.out)


def _sem_acento(s: str) -> str:
    return unicodedata.normalize("NFKD", s).encode("ascii", "ignore").decode().lower()


def _singular(termo: str) -> str:
    out = []
    for w in termo.split():
        for suf, rep in (("ies", "y"), ("ões", "ão"), ("ães", "ão"), ("ais", "al"), ("eis", "el"), ("es", ""), ("s", "")):
            if w.endswith(suf) and len(w) > len(suf) + 2:
                w = w[: -len(suf)] + rep
                break
        out.append(w)
    return " ".join(out)


def nomes_de_pessoas(trabalhos) -> set[str]:
    nomes = set()
    for m in trabalhos:
        for campo in ("autor", "orientador", "coorientador"):
            for parte in re.split(r"[\s.]+", m.get(campo) or ""):
                if len(parte) > 2 and parte.lower() not in {"da", "de", "do", "dos", "das", "e"}:
                    nomes.add(_sem_acento(parte))
    return nomes


VERBAIS = ("aram", "eram", "iram", "avam", "iam", "ava", "ou", "iu", "eu", "amos", "emos", "imos",
           "ando", "endo", "indo", "ado", "ados", "ida", "idas", "ido", "idos", "ed", "ing")
CONECTORES = {"de", "do", "da", "dos", "das", "e", "em", "no", "na", "of", "and", "for", "in", "on"}


def _analisador(stop: set[str]):
    """Palavras e expressões de até 3 palavras que aparecem lado a lado no texto, dentro da
    mesma frase. Nas pontas não pode haver palavra vazia; no meio de 3, só um conector
    (\"estrutura de capital\", \"capacidade de absorção\")."""
    def ok(t):
        return len(t) >= 3 and t not in stop

    def ok_sozinha(t):
        # palavra solta: pelo menos 4 letras e sem cara de verbo conjugado (usavam, subiu, disseram, used)
        return ok(t) and len(t) >= 4 and not t.endswith(VERBAIS)
    def analisa(texto: str):
        out = []
        for trecho in re.split(r"[.,;:!?()\[\]\"“”‘’'\n·•–—/|=+<>%→↑↓]+", texto.lower()):
            toks = re.findall(r"[^\W\d_][\w-]*", trecho)
            for i, t in enumerate(toks):
                if ok(t):
                    if ok_sozinha(t):
                        out.append(t)
                    if i + 1 < len(toks) and ok(toks[i + 1]):
                        out.append(f"{t} {toks[i + 1]}")
                    if i + 2 < len(toks) and ok(toks[i + 2]) and toks[i + 1] in CONECTORES:
                        out.append(f"{t} {toks[i + 1]} {toks[i + 2]}")
        return out
    return analisa


def palavras_por_trabalho(textos: list[str], stop: set[str], nomes: set[str]) -> list[list[str]]:
    """As POR_TRABALHO palavras/expressões mais distintivas de cada texto."""
    from sklearn.feature_extraction.text import CountVectorizer
    cv = CountVectorizer(analyzer=_analisador(stop), max_df=0.2)
    X = cv.fit_transform(textos).tocsr().astype(float)
    voc = cv.get_feature_names_out()
    n_pal = np.array([len(v.split()) for v in voc])
    df = np.asarray((X > 0).sum(0)).ravel()
    idf = np.log((1 + X.shape[0]) / (1 + df)) + 1
    tem_nome = np.array([any(t in nomes for t in _sem_acento(v).split()) for v in voc])
    saida = []
    for i in range(X.shape[0]):
        lin = X.getrow(i)
        idx, tf = lin.indices, lin.data
        ok = (tf >= 2) & ~tem_nome[idx]
        idx, tf = idx[ok], tf[ok]
        nota = (1 + np.log(tf)) * idf[idx] * (1 + 0.3 * (n_pal[idx] - 1))
        escolhidos: list[str] = []
        for j in idx[np.argsort(-nota)]:
            termo = voc[j]
            if any(_singular(termo) == _singular(e) for e in escolhidos):
                continue
            if any(f" {termo} " in f" {e} " for e in escolhidos):
                continue
            dentro = [e for e in escolhidos if f" {e} " in f" {termo} "]
            if dentro:
                escolhidos[escolhidos.index(dentro[0])] = termo
                escolhidos = [e for e in escolhidos if e not in dentro[1:]]
            else:
                escolhidos.append(termo)
            if len(escolhidos) == POR_TRABALHO:
                break
        saida.append(escolhidos)
    return saida


# ------------------------------------------------------------------ projeção
def _interpola(V_novos: np.ndarray, V_base: np.ndarray, P_base: np.ndarray, k: int = 8) -> np.ndarray:
    """Posição de itens novos: média das posições dos k vizinhos mais parecidos (pesos sim^6)."""
    S = V_novos @ V_base.T
    viz = np.argsort(-S, axis=1)[:, :k]
    w = np.take_along_axis(S, viz, 1).clip(1e-3) ** 6
    return (P_base[viz] * w[..., None]).sum(1) / w.sum(1, keepdims=True)


def projeta_trabalhos(slugs: list[str], E: np.ndarray, anterior: dict[str, list], refazer: bool) -> np.ndarray:
    """Posições 3D das pesquisas: UMAP sobre os embeddings dos textos (na primeira vez ou com
    --refazer). Depois, quem já tem posição fica parado e pesquisas novas entram pela média
    das posições das pesquisas mais parecidas."""
    conhecidos = np.array([not refazer and s in anterior for s in slugs])
    if conhecidos.sum() >= 50:
        P = np.zeros((len(slugs), 3))
        P[conhecidos] = np.array([anterior[s] for s, k in zip(slugs, conhecidos) if k])
        if (~conhecidos).any():
            print(f"Espaço de palavras: {int((~conhecidos).sum())} pesquisa(s) nova(s) posicionadas pelas vizinhas")
            P[~conhecidos] = _interpola(E[~conhecidos], E[conhecidos], P[conhecidos], k=5)
        return P
    import umap
    print(f"Espaço de palavras: ajustando UMAP 3D com {len(slugs)} pesquisas…")
    P = umap.UMAP(n_components=3, n_neighbors=12, min_dist=0.35, metric="cosine", random_state=42).fit_transform(E)
    P = P - P.mean(0)
    return P * RAIO_U / np.sqrt((P ** 2).sum(1).mean())


def posiciona_palavras(chaves: list[str], usos: dict[str, list[int]], V: np.ndarray, E: np.ndarray,
                       Pt: np.ndarray, base: np.ndarray) -> np.ndarray:
    """Cada palavra fica entre as pesquisas que a usam (peso 1) e as 3 pesquisas cujo texto mais
    se parece com ela (peso 0,5), com um pequeno deslocamento que vem do próprio sentido da
    palavra (3 componentes principais dos vetores, base fixa), para as palavras não se empilharem.
    Palavras de uma pesquisa só formam um halo em volta dela; palavras usadas por várias
    vão para o grupo mais denso das pesquisas que as usam."""
    S = V @ E.T
    top = np.argsort(-S, axis=1)[:, :3]
    desloc = (V - V.mean(0)) @ base.T
    desloc /= np.sqrt((desloc ** 2).sum(1).mean())
    P = np.zeros((len(chaves), 3))
    for i, c in enumerate(chaves):
        idx = list(usos.get(c, [])) + list(top[i])
        w = np.array([1.0] * len(usos.get(c, [])) + [0.5] * 3)
        pts = Pt[idx]
        # a média de pesquisas espalhadas cairia no vazio do centro: usa o grupo mais denso delas
        perto = np.linalg.norm(pts[:, None] - pts[None], axis=-1) < 35
        m = perto[int(np.argmax((perto * w[None, :]).sum(1)))]
        P[i] = (pts[m] * w[m, None]).sum(0) / w[m].sum() + desloc[i] * 7.0
    return P


# ------------------------------------------------------------------ principal
def gera(raiz: Path, trabalhos: list[dict], E: np.ndarray, rotulos: np.ndarray, emb, refazer: bool,
         stop_pt: set[str], stop_en: set[str]) -> dict[str, list]:
    """Escreve dados/palavras-pt.json e dados/palavras-en.json; devolve slug -> posição no espaço."""
    from sklearn.feature_extraction.text import ENGLISH_STOP_WORDS
    nomes = nomes_de_pessoas(trabalhos)
    cache_dir = raiz / "dados" / "cache"
    cache_dir.mkdir(exist_ok=True)
    cache_arq = cache_dir / "vetores-palavras.npz"
    cache: dict[str, np.ndarray] = {}
    if cache_arq.exists():
        z = np.load(cache_arq, allow_pickle=False)
        if str(z["modelo"]) == emb.modelo:
            cache = dict(zip(z["chaves"].tolist(), z["vetores"].astype(np.float32)))

    listas = {}
    for lang in ("pt", "en"):
        textos = []
        for m in trabalhos:
            pasta = raiz / (m["_pasta"] if lang == "pt" else f"en/{m['_pasta']}") / m["slug"]
            t = texto_da_pagina(pasta / "index.html")
            if not t and lang == "en":                     # sem versão em inglês: fica sem palavras EN
                t = ""
            textos.append(t)
        stop = (stop_pt | STOP_PT_EXTRA) if lang == "pt" else (set(ENGLISH_STOP_WORDS) | stop_en | STOP_EN_EXTRA)
        listas[lang] = palavras_por_trabalho(textos, stop, nomes)

    # vetores das palavras (cache local, fora do git)
    todas = sorted({f"{lang}:{w}" for lang in listas for ws in listas[lang] for w in ws})
    faltam = [c for c in todas if c not in cache]
    if faltam:
        print(f"Palavras: {len(faltam)} nova(s) de {len(todas)}")
        novos = emb([c.split(":", 1)[1] for c in faltam])
        cache.update(zip(faltam, np.asarray(novos, np.float32)))
    np.savez_compressed(cache_arq, modelo=emb.modelo, chaves=np.array(todas),
                        vetores=np.stack([cache[c] for c in todas]).astype(np.float16))

    # projeção: pesquisas por UMAP; palavras entre as pesquisas que as usam
    pos_arq = raiz / "dados" / "palavras-posicoes.json"
    anterior = json.loads(pos_arq.read_text("utf-8")) if pos_arq.exists() else {}
    slugs = [m["slug"] for m in trabalhos]
    Pt = projeta_trabalhos(slugs, E, anterior.get("pesquisas", {}), refazer)
    V = np.stack([cache[c] for c in todas]).astype(np.float32)
    V /= np.linalg.norm(V, axis=1, keepdims=True).clip(1e-9)
    if "base" in anterior and not refazer:
        base = np.array(anterior["base"], np.float32)
    else:                                            # base fixa para o deslocamento das palavras
        _, _, Vt = np.linalg.svd(V - V.mean(0), full_matrices=False)
        base = Vt[:3]
    usos = {f"{lang}:{w}": [i for i, ws in enumerate(listas[lang]) if w in ws] for lang in listas for w in {x for ws in listas[lang] for x in ws}}
    Pw = posiciona_palavras(todas, usos, V, E, Pt, base)
    pos_arq.write_text(json.dumps({"pesquisas": {s_: [round(float(x), 2) for x in p] for s_, p in zip(slugs, Pt)},
                                   "base": base.round(5).tolist()}, separators=(",", ":")), "utf-8")
    pos = {c: [round(float(x), 2) for x in p] for c, p in zip(todas, Pw)}
    for s_, p in zip(slugs, Pt):
        pos[f"t:{s_}"] = [round(float(x), 2) for x in p]

    # arquivos do mapa: cada palavra com posição, trabalhos de origem e tema (para a cor clara)
    for lang in ("pt", "en"):
        origem: dict[str, list[int]] = {}
        for i, ws in enumerate(listas[lang]):
            for w in ws:
                origem.setdefault(w, []).append(i)
        itens = []
        for w, idx in sorted(origem.items()):
            temas_w = np.bincount(rotulos[idx], minlength=int(rotulos.max()) + 1)
            itens.append({"t": w, "p": pos[f"{lang}:{w}"], "w": idx, "c": int(temas_w.argmax())})
        (raiz / "dados" / f"palavras-{lang}.json").write_text(
            json.dumps(itens, ensure_ascii=False, separators=(",", ":")), "utf-8")
        print(f"Palavras {lang.upper()}: {len(itens)} no mapa")
    return {m["slug"]: pos[f"t:{m['slug']}"] for m in trabalhos}
