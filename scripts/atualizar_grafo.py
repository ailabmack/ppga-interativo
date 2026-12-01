# /// script
# requires-python = ">=3.10"
# dependencies = ["sentence-transformers>=3", "numpy", "scikit-learn", "umap-learn"]
# ///
"""
Mapa 3D das pesquisas: gera dados/grafo.json a partir dos meta.json.

Uso (na raiz do repositório):
    uv run scripts/atualizar_grafo.py               # atualização incremental
    uv run scripts/atualizar_grafo.py --refazer     # recalcula layout e temas do zero

Como funciona
- Cada trabalho vira um vetor (embedding) do texto em português: título,
  palavras-chave e resumo, com o modelo local BAAI/bge-m3.
- Os vetores ficam em cache em dados/embeddings.json, com a impressão digital
  do texto. Só trabalhos novos ou com resumo alterado são recalculados.
  Se o modelo mudar, tudo é recalculado (vetores de modelos diferentes não se misturam).
- Ligações: cada trabalho se liga aos mais parecidos (similaridade de cosseno).
- Temas: agrupamento k-means dos vetores. Na atualização, começa dos centros
  anteriores, então os temas (e suas cores) ficam estáveis.
- Posições 3D: layout de forças. Na atualização, quem já estava no mapa
  fica parado (só os vizinhos diretos do novo se ajeitam, no máximo 3 unidades num mapa
  de raio ~100); o trabalho novo nasce no meio dos seus vizinhos e se acomoda.
"""
from __future__ import annotations

import argparse
import base64
import datetime as dt
import hashlib
import json
import re
import unicodedata
from pathlib import Path

import numpy as np

MODELO = "BAAI/bge-m3"
VIZINHOS_LINK = 4      # ligações desenhadas por trabalho
VIZINHOS_LISTA = 8     # "trabalhos parecidos" no painel
TEMAS_K = None         # None = escolhe pelo índice de silhueta na primeira vez
RAIO = 100.0           # escala do layout
MAX_DESVIO = 3.0       # na atualização, quanto um trabalho já posicionado pode se mover

RAIZ = Path(__file__).resolve().parent.parent
CACHE = RAIZ / "dados" / "embeddings.json"
SAIDA = RAIZ / "dados" / "grafo.json"


# ---------------------------------------------------------------- utilidades
def hash_texto(s: str) -> str:
    return hashlib.sha1(s.encode("utf-8")).hexdigest()[:16]


def vet_b64(v: np.ndarray) -> str:
    # meia precisão: metade do tamanho, diferença desprezível na similaridade
    return base64.b64encode(v.astype(np.float16).tobytes()).decode()


def b64_vet(s: str) -> np.ndarray:
    return np.frombuffer(base64.b64decode(s), dtype=np.float16).astype(np.float32)


def chave(s: str) -> str:
    s = unicodedata.normalize("NFKD", s).encode("ascii", "ignore").decode().lower()
    return re.sub(r"[^a-z0-9]+", " ", s).strip()


def normaliza(m: np.ndarray) -> np.ndarray:
    return m / np.linalg.norm(m, axis=1, keepdims=True).clip(1e-9)


# ---------------------------------------------------------------- dados
def carrega_trabalhos() -> list[dict]:
    trabalhos = []
    for pasta in ("teses", "dissertacoes"):
        for f in sorted((RAIZ / pasta).glob("*/meta.json")):
            m = json.loads(f.read_text("utf-8"))
            m["_pasta"] = pasta
            m["_tem_en"] = (RAIZ / "en" / pasta / f.parent.name / "index.html").exists()
            m["slug"] = f.parent.name
            trabalhos.append(m)
    trabalhos.sort(key=lambda m: m["slug"])
    return trabalhos


def texto_embedding(m: dict) -> str:
    return "\n".join([m["titulo"], "; ".join(m.get("palavras_chave", [])), m.get("resumo", "")])


class Embedder:
    modelo = MODELO

    def __init__(self):
        self._m = None

    def __call__(self, textos: list[str]) -> np.ndarray:
        if not textos:
            return np.zeros((0, 1024), np.float32)
        if self._m is None:
            from sentence_transformers import SentenceTransformer
            print(f"Carregando {MODELO}…")
            self._m = SentenceTransformer(MODELO)
        return self._m.encode(textos, batch_size=8, normalize_embeddings=True, show_progress_bar=len(textos) > 8)


def carrega_cache() -> dict:
    if CACHE.exists():
        c = json.loads(CACHE.read_text("utf-8"))
        if c.get("modelo") == MODELO and c.get("formato") == "float16":
            return c
        print(f"Modelo mudou ({c.get('modelo')} → {MODELO}): recalculando todos os vetores.")
    return {"modelo": MODELO, "formato": "float16", "trabalhos": {}, "temas": None}


def vetores(itens: dict[str, str], guardado: dict, emb: Embedder, rotulo: str) -> dict[str, np.ndarray]:
    """itens: id -> texto. guardado: id -> {hash, v}. Atualiza `guardado` no lugar."""
    faltam = [k for k, t in itens.items() if guardado.get(k, {}).get("hash") != hash_texto(t)]
    if faltam:
        print(f"{rotulo}: {len(faltam)} novo(s) ou alterado(s) de {len(itens)}")
        novos = emb([itens[k] for k in faltam])
        for k, v in zip(faltam, novos):
            guardado[k] = {"hash": hash_texto(itens[k]), "v": vet_b64(v)}
    for k in list(guardado):
        if k not in itens:
            del guardado[k]
    return {k: b64_vet(guardado[k]["v"]) for k in itens}


# ---------------------------------------------------------------- temas
def escolhe_k(E: np.ndarray) -> int:
    from sklearn.cluster import KMeans
    from sklearn.metrics import silhouette_score
    melhor, kmelhor = -1, 10
    for k in range(7, 15):
        lab = KMeans(k, n_init=20, random_state=0).fit_predict(E)
        s = silhouette_score(E, lab, metric="cosine")
        print(f"  k={k:2d} silhueta={s:.4f}")
        if s > melhor:
            melhor, kmelhor = s, k
    return kmelhor


def temas(E: np.ndarray, anterior: list | None, refazer: bool):
    from sklearn.cluster import KMeans
    if anterior and not refazer:
        C0 = np.array([b64_vet(c) for c in anterior])
        km = KMeans(len(C0), init=C0, n_init=1, random_state=0).fit(E)
    else:
        k = TEMAS_K or escolhe_k(E)
        print(f"Temas: k={k}")
        km = KMeans(k, n_init=50, random_state=0).fit(E)
    return km.labels_, normaliza(km.cluster_centers_)


STOP_PT = set("""a à ao aos as às o os um uma uns umas de do da dos das em no na nos nas por pelo pela pelos
pelas para com sem sob sobre entre até após e ou mas nem que se como quando onde quem qual quais cujo mais menos
muito muita muitos muitas pouco pouca poucos poucas já não sim também só ainda então assim isso isto esse essa esses
essas este esta estes estas aquele aquela aqueles aquelas ele ela eles elas seu sua seus suas lhe lhes nosso nossa ser
é são foi foram era eram sido sendo ter tem têm teve tinha tinham havia há estar está estão esteve estava fazer faz fez
feito feita pode podem poderia deve devem cada todo toda todos todas outro outra outros outras mesmo mesma tanto tanta
quanto quanta vez vezes ano anos dois duas três quatro cinco seis primeiro primeira segundo segunda terceiro terceira
tese teses dissertação estudo estudos pesquisa pesquisas artigo artigos resultado resultados análise dados mostra
mostrou mostram usou usando uso partir forma maior menor parte base modelo modelos efeito efeitos relação relações
nível níveis grupo grupos tipo tipos caso casos quase bem melhor pior qualquer meio sobretudo apenas porque pois
enquanto tal tais grande grandes alto alta altos altas novo nova novos novas num numa diz dizem empresa empresas
brasil brasileiras brasileiros brasileira brasileiro entrevistas questionário respondentes amostra variáveis""".split())
STOP_EN_EXTRA = {"thesis", "dissertation", "study", "studies", "research", "results", "result", "data", "analysis",
                 "shows", "showed", "used", "using", "firms", "firm", "companies", "company", "brazil", "brazilian",
                 "years", "year", "model", "models", "effect", "effects", "article", "articles", "interviews",
                 "questionnaire", "respondents", "sample", "variables"}
N_PALAVRAS = 7         # palavras mostradas por tema
N_TITULO = 7           # máximo de palavras no título de um tema


def singular(termo: str) -> str:
    """Forma aproximada no singular, só para juntar plurais repetidos (PT e EN)."""
    out = []
    for w in termo.split():
        for suf, rep in (("ies", "y"), ("ões", "ão"), ("ães", "ão"), ("ais", "al"), ("eis", "el"), ("es", ""), ("s", "")):
            if w.endswith(suf) and len(w) > len(suf) + 2:
                w = w[: -len(suf)] + rep
                break
        out.append(w)
    return " ".join(out)


def palavras_dos_temas(trabalhos, rotulos, k_temas, lang: str) -> list[list[str]]:
    """As N_PALAVRAS palavras (ou expressões de até 3 palavras) mais típicas de cada tema:
    frequentes nos trabalhos do tema e raras nos outros temas (c-TF-IDF, como no BERTopic).
    Uma expressão só vale se aparece em pelo menos 2 trabalhos do tema."""
    from sklearn.feature_extraction.text import CountVectorizer, ENGLISH_STOP_WORDS

    def texto(m):
        x = (m.get("en") or {}) if lang == "en" else m
        kws = x.get("palavras_chave") or m.get("palavras_chave", [])
        return " . ".join([x.get("titulo") or m["titulo"], x.get("titulo_curto") or m["titulo_curto"],
                           " . ".join(kws), " . ".join(kws), x.get("resumo") or m.get("resumo", "")]).lower()

    docs = [[texto(trabalhos[i]) for i in np.where(rotulos == t)[0]] for t in range(k_temas)]
    stop = (set(ENGLISH_STOP_WORDS) | STOP_EN_EXTRA) if lang == "en" else STOP_PT
    cv = CountVectorizer(ngram_range=(1, 3), stop_words=list(stop), lowercase=True,
                         token_pattern=r"(?u)\b[^\W\d_][\w-]{2,}\b")
    X = cv.fit_transform([" \n ".join(d) for d in docs]).toarray().astype(float)
    voc = cv.get_feature_names_out()
    tf = X / X.sum(1, keepdims=True).clip(1)
    W = tf * np.log(1 + X.sum(1).mean() / X.sum(0).clip(1))
    W *= np.array([1 + 0.25 * (len(v.split()) - 1) for v in voc])      # expressões valem um pouco mais
    saida = []
    for t in range(k_temas):
        escolhidos: list[str] = []
        for j in np.argsort(-W[t])[:300]:
            termo = voc[j]
            if sum(f" {termo} " in f" {d} " for d in docs[t]) < 2:
                continue
            if any(singular(termo) == singular(e) for e in escolhidos):
                continue                       # erro/erros, aliança/alianças, capability/capabilities
            dentro = [e for e in escolhidos if f" {e} " in f" {termo} "]
            if any(f" {termo} " in f" {e} " for e in escolhidos):
                continue                       # já coberto por uma expressão maior
            if dentro:                         # a expressão maior substitui a palavra
                escolhidos[escolhidos.index(dentro[0])] = termo
                escolhidos = [e for e in escolhidos if e not in dentro[1:]]
            else:
                escolhidos.append(termo)
            if len(escolhidos) == N_PALAVRAS:
                break
        saida.append(escolhidos)
    return saida


def rotula_temas(trabalhos, rotulos, k_temas):
    """Cada tema recebe suas palavras típicas (automáticas, PT e EN) e um título curto.
    O título vem de dados/temas_nomes.json, escrito por uma pessoa a partir dessas palavras:
        {"3": {"pt": "...", "en": "...", "palavras": ["...", ...]}}
    "palavras" guarda as palavras que o tema tinha quando o título foi escrito. Se o tema
    mudar muito numa atualização, o script avisa para revisar o título.
    Sem título escrito, usa as 3 primeiras palavras."""
    pal_pt = palavras_dos_temas(trabalhos, rotulos, k_temas, "pt")
    pal_en = palavras_dos_temas(trabalhos, rotulos, k_temas, "en")
    arq = RAIZ / "dados" / "temas_nomes.json"
    nomes = json.loads(arq.read_text("utf-8")) if arq.exists() else {}
    if nomes and len(nomes) != k_temas:
        print(f"AVISO: dados/temas_nomes.json tem {len(nomes)} títulos, mas há {k_temas} temas. Revise os títulos.")
    saida = []
    for t in range(k_temas):
        m = nomes.get(str(t), {})
        for lg in ("pt", "en"):
            if m.get(lg) and len(m[lg].split()) > N_TITULO:
                print(f"AVISO: título do tema {t} ({lg}) tem mais de {N_TITULO} palavras: {m[lg]!r}")
        base = set(m.get("palavras", []))
        if base and len(base & set(pal_pt[t])) < 4:
            print(f"AVISO: o tema {t} mudou. Título: {m.get('pt')!r}\n"
                  f"   palavras quando foi escrito: {', '.join(m['palavras'])}\n"
                  f"   palavras agora:              {', '.join(pal_pt[t])}\n"
                  f"   Revise o título em dados/temas_nomes.json (e atualize \"palavras\").")
        saida.append({"id": t, "n": int((rotulos == t).sum()),
                      "pt": m.get("pt") or " · ".join(pal_pt[t][:3]),
                      "en": m.get("en") or " · ".join(pal_en[t][:3]),
                      "palavras": {"pt": pal_pt[t], "en": pal_en[t]}})
    return saida


# ---------------------------------------------------------------- layout
def layout(E, arestas, rotulos, anterior: dict[str, list] | None, slugs, refazer: bool):
    n = len(E)
    rng = np.random.default_rng(7)
    S = E @ E.T
    conhecidos = np.array([bool(anterior) and not refazer and s in anterior for s in slugs])

    if conhecidos.any():
        P = np.zeros((n, 3))
        for i, s in enumerate(slugs):
            if conhecidos[i]:
                P[i] = anterior[s]
        for i in np.where(~conhecidos)[0]:
            viz = [j for j in np.argsort(-S[i]) if j != i and conhecidos[j]][:5]
            w = np.array([S[i, j] for j in viz])
            P[i] = (P[viz] * w[:, None]).sum(0) / w.sum() + rng.normal(0, 2, 3)
        # quem já estava fica parado; só os vizinhos diretos dos novos podem se ajeitar um pouco
        novos = set(np.where(~conhecidos)[0])
        vizinhos_novos = {b for a, b, _ in arestas if a in novos} | {a for a, b, _ in arestas if b in novos}
        mobilidade = np.array([1.0 if i in novos else 0.1 if i in vizinhos_novos else 0.0 for i in range(n)])
        iteracoes = 150
    else:
        # início: PCA 3D dos vetores
        X = E - E.mean(0)
        _, _, Vt = np.linalg.svd(X, full_matrices=False)
        P = X @ Vt[:3].T
        P *= RAIO / np.sqrt((P ** 2).sum(1).mean())
        iteracoes, mobilidade = 900, np.ones(n)

    I = np.array([a[0] for a in arestas])
    J = np.array([a[1] for a in arestas])
    W = np.array([a[2] for a in arestas])
    w_norm = (W - W.min()) / max(W.max() - W.min(), 1e-6)
    repouso = RAIO * (0.18 + 0.25 * (1 - w_norm))
    k_rep = (RAIO * 0.22) ** 3
    k_tema = (RAIO * 0.9) ** 3
    temas_ids = np.unique(rotulos)
    mesmo = np.where(rotulos[I] == rotulos[J], 1.0, 0.35)   # ligações entre temas puxam menos
    incremental = bool(conhecidos.any())  # forças de grupo só no layout do zero

    for it in range(iteracoes):
        temp = 1.0 - it / iteracoes
        F = np.zeros_like(P)
        D = P[:, None, :] - P[None, :, :]
        d2 = (D ** 2).sum(-1) + 1.0
        F += (D * (k_rep / (d2 ** 1.5))[..., None]).sum(1) * 0.02          # repulsão
        V = P[J] - P[I]
        d = np.linalg.norm(V, axis=1).clip(1e-6)
        f = ((d - repouso) * (0.25 + w_norm) * mesmo)[:, None] * V / d[:, None] * 0.08  # molas
        np.add.at(F, I, f)
        np.add.at(F, J, -f)
        Ct = np.stack([P[rotulos == t].mean(0) for t in temas_ids])
        for k, t in enumerate(temas_ids):                                  # coesão do tema
            m = rotulos == t
            F[m] += (Ct[k] - P[m]) * 0.03
            if not incremental:                                            # temas se afastam
                Dc = Ct[k] - Ct
                dc = np.sqrt((Dc ** 2).sum(1) + 1.0)
                F[m] += (Dc * (k_tema / dc ** 3)[:, None]).sum(0) * 0.02
        if not incremental:
            F -= P * 0.004                                                 # gravidade
        passo = np.linalg.norm(F, axis=1, keepdims=True).clip(1e-9)
        F = F / passo * np.minimum(passo, RAIO * 0.05 * (0.2 + temp))
        P += F * mobilidade[:, None]

    if conhecidos.any():
        # limite: nenhum trabalho antigo anda mais que MAX_DESVIO
        for i in np.where(conhecidos)[0]:
            d = P[i] - np.array(anterior[slugs[i]])
            nd = np.linalg.norm(d)
            if nd > MAX_DESVIO:
                P[i] = np.array(anterior[slugs[i]]) + d * MAX_DESVIO / nd
    else:
        P -= P.mean(0)
        P *= RAIO / np.sqrt((P ** 2).sum(1).mean())
    return P


# ---------------------------------------------------------------- principal
def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--refazer", action="store_true", help="recalcula layout e temas do zero")
    args = ap.parse_args()

    trabalhos = carrega_trabalhos()
    slugs = [m["slug"] for m in trabalhos]
    cache = carrega_cache()
    emb = Embedder()

    # vetores dos trabalhos
    vt = vetores({m["slug"]: texto_embedding(m) for m in trabalhos}, cache["trabalhos"], emb, "Trabalhos")
    E = normaliza(np.stack([vt[s] for s in slugs]))

    # ligações: os mais parecidos de cada trabalho
    S = E @ E.T
    np.fill_diagonal(S, -1)
    ordem = np.argsort(-S, axis=1)
    arestas = {}
    for i in range(len(E)):
        for j in ordem[i, :VIZINHOS_LINK]:
            a, b = sorted((i, int(j)))
            arestas[(a, b)] = round(float(S[a, b]), 4)
    arestas = [[a, b, w] for (a, b), w in sorted(arestas.items())]

    # temas
    rotulos, C = temas(E, cache.get("temas"), args.refazer)
    cache["temas"] = [vet_b64(c) for c in C]
    info_temas = rotula_temas(trabalhos, rotulos, len(C))

    # espaço de palavras (modo "Palavras" do mapa): trabalhos + palavras das apresentações, UMAP 3D
    import palavras_mapa
    pos_u = palavras_mapa.gera(RAIZ, trabalhos, E, np.asarray(rotulos), emb, args.refazer, STOP_PT, STOP_EN_EXTRA)

    # layout
    anterior = None
    if SAIDA.exists():
        g = json.loads(SAIDA.read_text("utf-8"))
        anterior = {n["id"]: n["p"] for n in g["nos"]}
    P = layout(E, arestas, rotulos, anterior, slugs, args.refazer)

    nos = []
    for i, m in enumerate(trabalhos):
        en = m.get("en") or {}
        nos.append({
            "id": m["slug"],
            "url": f"{m['_pasta']}/{m['slug']}/",
            "en": m["_tem_en"],
            "nivel": m["nivel"],
            "ano": m["ano"],
            "linha": m["linha"],
            "autor": m["autor"],
            "orientador": m["orientador"],
            "coorientador": m.get("coorientador"),
            "titulo": {"pt": m["titulo_curto"], "en": en.get("titulo_curto") or m["titulo_curto"]},
            "chamada": {"pt": m["chamada"], "en": en.get("chamada") or m["chamada"]},
            "kw": {"pt": m.get("palavras_chave", []), "en": en.get("palavras_chave") or m.get("palavras_chave", [])},
            "ods": [o["n"] for o in m.get("ods", [])],
            "tema": int(rotulos[i]),
            "p": [round(float(x), 2) for x in P[i]],
            "u": pos_u[m["slug"]],
            "viz": [[int(j), round(float(S[i, j]), 3)] for j in ordem[i, :VIZINHOS_LISTA]],
        })

    grafo = {
        "gerado": dt.date.today().isoformat(),
        "modelo": MODELO,
        "temas": info_temas,
        "nos": nos,
        "arestas": arestas,
    }
    SAIDA.write_text(json.dumps(grafo, ensure_ascii=False, separators=(",", ":")), "utf-8")
    CACHE.write_text(json.dumps(cache, ensure_ascii=False, separators=(",", ":")), "utf-8")
    print(f"OK: {len(nos)} trabalhos, {len(arestas)} ligações, {len(info_temas)} temas → {SAIDA.relative_to(RAIZ)}")
    for t in info_temas:
        print(f"  tema {t['id']:2d} ({t['n']:3d}): {t['pt']}\n           {' · '.join(t['palavras']['pt'])}")


if __name__ == "__main__":
    main()
