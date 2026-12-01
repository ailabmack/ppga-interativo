/* =====================================================================
   PPGA Interativo · Mapa 3D das pesquisas
   Lê dados/grafo.json (gerado por scripts/atualizar_grafo.py).
   Cada esfera é um trabalho; as linhas ligam os trabalhos de conteúdo
   mais parecido (embeddings do texto). As lentes reorganizam o mapa
   por tema, ODS, orientador(a), linha de pesquisa ou ano.
   ===================================================================== */
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';

const LANG = document.documentElement.lang.startsWith('en') ? 'en' : 'pt';
const RAIZ = document.body.dataset.raiz;          // caminho até a raiz do site
const RAIZ_LANG = document.body.dataset.raizLang; // raiz da versão no idioma da página

const T = {
  pt: {
    lentes: {temas:'Temas', palavras:'Palavras', ods:'ODS', orientador:'Orientadores', linha:'Linhas', ano:'Anos'},
    emN:(k)=> k === 1 ? 'em 1 pesquisa' : `em ${k} pesquisas`, legPal:'Palavras das apresentações (pontos claros)', legOri:'Orientador(a), no centro das suas pesquisas', orientDe:(k)=> `orientou ${k} ${k === 1 ? 'pesquisa' : 'pesquisas'} · clique para filtrar`,
    cor: {auto:'Automática', tema:'Tema', linha:'Linha de pesquisa', ods:'ODS principal', nivel:'Tipo'},
    nivel: {doutorado:'Tese de doutorado', mestrado:'Dissertação de mestrado'},
    nivelCurto: {doutorado:'Teses', mestrado:'Dissertações'},
    linha: {FE:'Finanças Estratégicas', GHSO:'Gestão Humana e Social nas Organizações', CEI:'Conhecimento, Estratégia e Inovação'},
    todos:'Todos', todas:'Todas', tipo:'Tipo', ano:'Ano', orientador:'Orientador(a)', linhaL:'Linha', odsL:'ODS',
    autor:(f)=> f ? 'Autora' : 'Autor', orient:'Orientação', coorient:'Coorientação',
    abrir:'Abrir a apresentação', parecidos:'Trabalhos mais parecidos', tema:'Tema', palavrasTema:'Palavras do tema',
    n:(k)=> k === 1 ? '1 pesquisa' : k + ' pesquisas',
    fechar:'Fechar', filtros:'Ocultar', abrirFiltros:'Filtros',
    ODS: {1:'Erradicação da pobreza',2:'Fome zero',3:'Saúde e bem-estar',4:'Educação de qualidade',5:'Igualdade de gênero',6:'Água potável e saneamento',7:'Energia limpa',8:'Trabalho decente e crescimento econômico',9:'Indústria, inovação e infraestrutura',10:'Redução das desigualdades',11:'Cidades sustentáveis',12:'Consumo e produção responsáveis',13:'Ação climática',14:'Vida na água',15:'Vida terrestre',16:'Paz, justiça e instituições',17:'Parcerias'},
  },
  en: {
    lentes: {temas:'Themes', palavras:'Words', ods:'SDGs', orientador:'Advisors', linha:'Lines', ano:'Years'},
    emN:(k)=> k === 1 ? 'in 1 study' : `in ${k} studies`, legPal:'Words from the presentations (light dots)', legOri:'Advisor, at the center of their studies', orientDe:(k)=> `advised ${k} ${k === 1 ? 'study' : 'studies'} · click to filter`,
    cor: {auto:'Automatic', tema:'Theme', linha:'Research line', ods:'Main SDG', nivel:'Type'},
    nivel: {doutorado:'Doctoral thesis', mestrado:'Master’s dissertation'},
    nivelCurto: {doutorado:'Theses', mestrado:'Dissertations'},
    linha: {FE:'Strategic Finance', GHSO:'Human and Social Management in Organizations', CEI:'Knowledge, Strategy and Innovation'},
    todos:'All', todas:'All', tipo:'Type', ano:'Year', orientador:'Advisor', linhaL:'Line', odsL:'SDG',
    autor:()=> 'Author', orient:'Advisor', coorient:'Co-advisor',
    abrir:'Open the presentation', parecidos:'Most similar works', tema:'Theme', palavrasTema:'Theme words',
    n:(k)=> k === 1 ? '1 study' : k + ' studies',
    fechar:'Close', filtros:'Hide', abrirFiltros:'Filters',
    ODS: {1:'No poverty',2:'Zero hunger',3:'Good health and well-being',4:'Quality education',5:'Gender equality',6:'Clean water and sanitation',7:'Clean energy',8:'Decent work and economic growth',9:'Industry, innovation and infrastructure',10:'Reduced inequalities',11:'Sustainable cities',12:'Responsible consumption and production',13:'Climate action',14:'Life below water',15:'Life on land',16:'Peace, justice and institutions',17:'Partnerships'},
  },
}[LANG];

const COR_ODS = {1:'#E5243B',2:'#DDA63A',3:'#4C9F38',4:'#C5192D',5:'#FF3A21',6:'#26BDE2',7:'#FCC30B',8:'#A21942',9:'#FD6925',10:'#DD1367',11:'#FD9D24',12:'#BF8B2E',13:'#3F7E44',14:'#0A97D9',15:'#56C02B',16:'#00689D',17:'#19486A'};
const COR_LINHA = {FE:'#1f3b73', GHSO:'#e80734', CEI:'#0f9488'};
const COR_NIVEL = {doutorado:'#e80734', mestrado:'#1f3b73'};
const COR_TEMA = ['#1f3b73','#e80734','#0f9488','#d97706','#7c3aed','#0284c7','#be185d','#4d7c0f','#b45309','#475569','#c2410c','#0e7490','#9333ea','#15803d'];
const COR_FUNDO = new THREE.Color('#f8fafc');
const COR_ARESTA = new THREE.Color('#94a3b8');

const $ = (s) => document.querySelector(s);
const semAcento = (s) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]));
const feminino = (nome) => /a$/i.test(nome.split(' ')[0]);

/* ------------------------------------------------------------------ dados */
const G = await fetch(RAIZ + 'dados/grafo.json').then((r) => r.json());
const NOS = G.nos;
const N = NOS.length;
NOS.forEach((n, i) => {
  n.i = i;
  n.base = new THREE.Vector3(...n.p);
  n.busca = semAcento([n.titulo.pt, n.titulo.en, n.autor, n.orientador, n.coorientador || '', ...n.kw.pt, ...n.kw.en, n.chamada[LANG]].join(' '));
});

/* ------------------------------------------------------------------ cena */
const palco = $('#palco');
const renderer = new THREE.WebGLRenderer({antialias:true});
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
renderer.setClearColor(COR_FUNDO);
palco.prepend(renderer.domElement);
const cena = new THREE.Scene();
cena.fog = new THREE.Fog(COR_FUNDO, 260, 620);
const camera = new THREE.PerspectiveCamera(45, 1, 1, 3000);
camera.position.set(0, 40, 320);
const controles = new OrbitControls(camera, renderer.domElement);
controles.enableDamping = true;
controles.dampingFactor = 0.08;
controles.autoRotate = true;
controles.autoRotateSpeed = 0.35;
controles.minDistance = 30;
controles.maxDistance = 900;
cena.add(new THREE.HemisphereLight('#ffffff', '#cbd5e1', 2.2));
const sol = new THREE.DirectionalLight('#ffffff', 1.4);
sol.position.set(120, 200, 160);
cena.add(sol);

const geo = {doutorado: new THREE.SphereGeometry(2.7, 24, 16), mestrado: new THREE.SphereGeometry(1.9, 20, 12)};
const esferas = NOS.map((n) => {
  const m = new THREE.Mesh(geo[n.nivel], new THREE.MeshStandardMaterial({roughness:.45, metalness:.05, transparent:true}));
  m.position.copy(n.base);
  m.userData.i = n.i;
  cena.add(m);
  return m;
});
const anel = new THREE.Mesh(new THREE.RingGeometry(4.2, 5.2, 40), new THREE.MeshBasicMaterial({color:'#e80734', side:THREE.DoubleSide, transparent:true, opacity:.9}));
anel.visible = false;
cena.add(anel);

/* arestas semânticas */
const A = G.arestas;
const wMin = Math.min(...A.map((a) => a[2])), wMax = Math.max(...A.map((a) => a[2]));
const arestaGeo = new THREE.BufferGeometry();
arestaGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(A.length * 6), 3));
arestaGeo.setAttribute('color', new THREE.BufferAttribute(new Float32Array(A.length * 6), 3));
const arestas = new THREE.LineSegments(arestaGeo, new THREE.LineBasicMaterial({vertexColors:true, fog:true}));
cena.add(arestas);

/* destaque das ligações do trabalho selecionado */
const destGeo = new THREE.BufferGeometry();
destGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(16 * 6), 3));
const destaque = new THREE.LineSegments(destGeo, new THREE.LineBasicMaterial({color:'#e80734', transparent:true, opacity:.85}));
destaque.visible = false;
cena.add(destaque);

/* raios: trabalho → âncora secundária (ODS secundários, coorientação) */
const raioGeo = new THREE.BufferGeometry();
raioGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(N * 3 * 6), 3));
raioGeo.setAttribute('color', new THREE.BufferAttribute(new Float32Array(N * 3 * 6), 3));
const raios = new THREE.LineSegments(raioGeo, new THREE.LineBasicMaterial({vertexColors:true, transparent:true, opacity:.55}));
cena.add(raios);

/* ------------------------------------------------------------------ lentes */
const temaCentro = G.temas.map((t) => {
  const c = new THREE.Vector3(); let k = 0;
  NOS.forEach((n) => { if (n.tema === t.id) { c.add(n.base); k++; } });
  return c.divideScalar(Math.max(k, 1));
});

function grupos(chave, ordem, disposicao) {
  const mapa = new Map();
  NOS.forEach((n) => { const g = chave(n); if (!mapa.has(g)) mapa.set(g, []); mapa.get(g).push(n.i); });
  const ids = [...mapa.keys()].sort(ordem);
  const info = ids.map((g) => {
    const m = mapa.get(g);
    const c = new THREE.Vector3(); m.forEach((i) => c.add(NOS[i].base)); c.divideScalar(m.length);
    let r = 0; m.forEach((i) => { r += NOS[i].base.distanceToSquared(c); }); r = Math.sqrt(r / m.length) || 1;
    return {id:g, membros:m, c, r, b: 7.5 * Math.cbrt(m.length) + 4};
  });
  /* âncoras: num anel (plano XY) ou numa linha (eixo X) */
  const vao = 10;
  const total = info.reduce((s, g) => s + 2 * g.b + vao, 0);
  if (disposicao === 'linha') {
    let x = -total / 2;
    info.forEach((g) => { x += g.b + vao / 2; g.ancora = new THREE.Vector3(x, 0, 0); g.rotulo = new THREE.Vector3(x, -g.b - 14, 0); x += g.b + vao / 2; });
  } else {
    const R = Math.max(total / (2 * Math.PI), info.length === 1 ? 0 : 60);
    let a = Math.PI / 2;
    info.forEach((g) => {
      const da = (2 * g.b + vao) / R;
      a -= da / 2;
      const dir = new THREE.Vector3(Math.cos(a), Math.sin(a), 0);
      g.ancora = dir.clone().multiplyScalar(R);
      g.rotulo = dir.clone().multiplyScalar(R + g.b + 14);
      a -= da / 2;
    });
  }
  const alvo = new Array(N);
  info.forEach((g) => g.membros.forEach((i) => {
    alvo[i] = NOS[i].base.clone().sub(g.c).multiplyScalar(g.b * 0.85 / g.r).add(g.ancora);
  }));
  return {alvo, info, porId: new Map(info.map((g) => [g.id, g]))};
}

const ORIENTADORES = [...new Set(NOS.map((n) => n.orientador))];
const LINHA_ORIENT = {};
NOS.forEach((n) => { LINHA_ORIENT[n.orientador] ??= {}; LINHA_ORIENT[n.orientador][n.linha] = (LINHA_ORIENT[n.orientador][n.linha] || 0) + 1; });
const linhaDe = (o) => Object.entries(LINHA_ORIENT[o]).sort((a, b) => b[1] - a[1])[0][0];
const ORDEM_LINHA = {CEI:0, FE:1, GHSO:2};

const LENTES = {
  temas: {alvo: NOS.map((n) => n.base.clone()), cor:'tema',
    rotulos: () => G.temas.map((t) => ({txt: t[LANG], pos: temaCentro[t.id].clone().add(new THREE.Vector3(0, 12, 0)), cls:'tema', cor: COR_TEMA[t.id % COR_TEMA.length]}))},
  ods: Object.assign(grupos((n) => n.ods[0] ?? 0, (a, b) => a - b, 'anel'), {cor:'ods',
    raio: (n) => n.ods.slice(1)}),
  orientador: Object.assign(grupos((n) => n.orientador, (a, b) => (ORDEM_LINHA[linhaDe(a)] - ORDEM_LINHA[linhaDe(b)]) || a.localeCompare(b, 'pt-BR'), 'anel'), {cor:'linha',
    raio: (n) => n.coorientador && ORIENTADORES.includes(n.coorientador) ? [n.coorientador] : []}),
  linha: Object.assign(grupos((n) => n.linha, (a, b) => ORDEM_LINHA[a] - ORDEM_LINHA[b], 'anel'), {cor:'linha'}),
  ano: rio(),
};

/* Anos: o tempo corre da esquerda para a direita; cada trabalho mantém a altura e a
   profundidade do seu tema, então cada tema vira uma faixa que surge, engrossa ou some */
function rio() {
  const anos = [...new Set(NOS.map((n) => n.ano))].sort((a, b) => a - b);
  const passo = 30, x0 = -(anos.length - 1) * passo / 2, esc = 0.9;
  const xAno = (a) => x0 + anos.indexOf(a) * passo;
  const alvo = NOS.map((n) => new THREE.Vector3(xAno(n.ano) + n.base.x * 0.07, n.base.y * esc, n.base.z * esc));
  const yMin = Math.min(...alvo.map((p) => p.y));
  return {alvo, cor:'tema',
    rotulos: () => [
      ...anos.map((a) => ({txt: String(a), pos: new THREE.Vector3(xAno(a), yMin - 16, 0), cls:'ano'})),
    ]};
}
/* ------------------------------------------------------------------ espaço de palavras
   Pontos claros: as ~40 palavras mais típicas de cada apresentação, no mesmo espaço de sentido
   das pesquisas (embeddings + UMAP, ver scripts/palavras_mapa.py). Esferas: as pesquisas, no meio
   do vocabulário mais parecido com elas. Losangos: cada orientador(a), no centro das suas pesquisas. */
const media = (lista) => lista.reduce((c, v) => c.add(v), new THREE.Vector3()).divideScalar(Math.max(lista.length, 1));
const U = NOS.map((n) => new THREE.Vector3(...n.u));
const temaCentroU = G.temas.map((t) => media(NOS.filter((n) => n.tema === t.id).map((n) => U[n.i])));
const ORIENT_U = ORIENTADORES.map((o) => {
  const ws = NOS.filter((n) => n.orientador === o);
  return {nome:o, n:ws.length, pos: media(ws.map((n) => U[n.i])), cor: COR_LINHA[linhaDe(o)]};
});
const losangos = ORIENT_U.map((o, k) => {
  const m = new THREE.Mesh(new THREE.OctahedronGeometry(4), new THREE.MeshStandardMaterial({color:o.cor, roughness:.35, metalness:.1}));
  m.position.copy(o.pos); m.visible = false; m.userData.orient = k;
  cena.add(m);
  return m;
});
let PAL = null, nuvem = null, marcas = null, marcados = [];
function disco() {
  const c = document.createElement('canvas'); c.width = c.height = 64;
  const g = c.getContext('2d'); g.fillStyle = '#fff'; g.beginPath(); g.arc(32, 32, 30, 0, 2 * Math.PI); g.fill();
  return new THREE.CanvasTexture(c);
}
async function carregaPalavras() {
  if (PAL) return;
  PAL = await fetch(RAIZ + `dados/palavras-${LANG}.json`).then((r) => r.json());
  PAL.forEach((w) => { w.s = semAcento(w.t); });
  const posA = new Float32Array(PAL.length * 3), corA = new Float32Array(PAL.length * 3), c = new THREE.Color();
  PAL.forEach((w, i) => {
    posA.set(w.p, i * 3);
    c.set(COR_TEMA[w.c % COR_TEMA.length]).lerp(COR_FUNDO, 0.65);
    corA.set([c.r, c.g, c.b], i * 3);
  });
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(posA, 3));
  g.setAttribute('color', new THREE.BufferAttribute(corA, 3));
  const tex = disco();
  nuvem = new THREE.Points(g, new THREE.PointsMaterial({size:2.4, vertexColors:true, map:tex, alphaTest:.4, transparent:true, opacity:.9, depthWrite:false}));
  cena.add(nuvem);
  const gm = new THREE.BufferGeometry();
  gm.setAttribute('position', new THREE.BufferAttribute(new Float32Array(600 * 3), 3));
  marcas = new THREE.Points(gm, new THREE.PointsMaterial({size:3.6, color:'#e80734', map:tex, alphaTest:.4, transparent:true}));
  marcas.renderOrder = 2;
  cena.add(marcas);
}
/* palavras que batem com a busca (só na lente Palavras) */
function buscaPalavras(q) {
  marcados = [];
  if (!PAL || E.lente !== 'palavras' || !q) return;
  const partes = q.split(/\s+/);
  PAL.forEach((w, i) => { if (partes.every((p) => w.s.includes(p))) marcados.push(i); });
  marcados.sort((a, b) => ((PAL[b].s === q) - (PAL[a].s === q)) || (PAL[b].w.length - PAL[a].w.length) || (PAL[a].t.length - PAL[b].t.length));
}
function desenhaMarcas() {
  if (!marcas) return;
  const arr = marcas.geometry.attributes.position.array;
  const k = Math.min(marcados.length, 600);
  for (let j = 0; j < k; j++) arr.set(PAL[marcados[j]].p, j * 3);
  marcas.geometry.setDrawRange(0, k);
  marcas.geometry.attributes.position.needsUpdate = true;
  marcas.geometry.computeBoundingSphere();
  nuvem.material.opacity = k ? 0.35 : 0.9;
}
LENTES.palavras = {alvo: U.map((v) => v.clone()), cor:'tema', margem:1.1,
  rotulos: () => [
    ...G.temas.map((t) => ({txt: t[LANG], pos: temaCentroU[t.id].clone().add(new THREE.Vector3(0, 9, 0)), cls:'tema', cor: COR_TEMA[t.id % COR_TEMA.length], prio:2})),
    ...ORIENT_U.map((o) => ({txt: o.nome, pos: o.pos.clone().add(new THREE.Vector3(0, -6.5, 0)), cls:'orient', cor:o.cor, prio:1})),
    ...marcados.slice(0, 14).map((i) => ({txt: PAL[i].t, pos: new THREE.Vector3(...PAL[i].p).add(new THREE.Vector3(0, 3, 0)), cls:'pal', prio:3})),
  ]};

const rotuloGrupo = {
  ods: (g) => ({txt: `${g.id} · ${T.ODS[g.id]}`, cls:'grupo', cor: COR_ODS[g.id]}),
  orientador: (g) => ({txt: g.id, cls:'grupo', cor: COR_LINHA[linhaDe(g.id)]}),
  linha: (g) => ({txt: `${g.id} · ${T.linha[g.id]}`, cls:'grupo', cor: COR_LINHA[g.id]}),
};
Object.entries(rotuloGrupo).forEach(([k, f]) => {
  LENTES[k].rotulos = () => LENTES[k].info.map((g) => Object.assign(f(g), {pos: g.rotulo}));
});

/* ------------------------------------------------------------------ cores */
const COR_POR = {
  tema: (n) => COR_TEMA[n.tema % COR_TEMA.length],
  linha: (n) => COR_LINHA[n.linha],
  ods: (n) => COR_ODS[n.ods[0]] || '#94a3b8',
  nivel: (n) => COR_NIVEL[n.nivel],
};
function legenda(modo) {
  if (E.lente === 'palavras') return [...legendaBase(modo), ['#cbd5e1', T.legPal], ['#334155', T.legOri]];
  return legendaBase(modo);
}
function legendaBase(modo) {
  if (modo === 'tema') return G.temas.map((t) => [COR_TEMA[t.id % COR_TEMA.length], t[LANG], `${T.palavrasTema}: ${t.palavras[LANG].join(' · ')}`]);
  if (modo === 'linha') return Object.keys(COR_LINHA).map((k) => [COR_LINHA[k], `${k} · ${T.linha[k]}`]);
  if (modo === 'ods') return [...new Set(NOS.map((n) => n.ods[0]))].filter(Boolean).sort((a, b) => a - b).map((k) => [COR_ODS[k], `${k} · ${T.ODS[k]}`]);
  return Object.keys(COR_NIVEL).map((k) => [COR_NIVEL[k], T.nivelCurto[k]]);
}

/* ------------------------------------------------------------------ estado */
const E = {lente:'temas', cor:'auto', busca:'', f:{nivel:'', ano:'', orientador:'', linha:'', ods:''}, sel:null, ligacoes:true};
const visivel = new Array(N).fill(true);
const pos = NOS.map((n) => n.base.clone());
let anim = null;

function corModo() { return E.cor === 'auto' ? LENTES[E.lente].cor : E.cor; }

function filtra() {
  const q = semAcento(E.busca.trim());
  buscaPalavras(q);
  const porPalavra = new Set(marcados.flatMap((i) => PAL[i].w));
  let k = 0;
  NOS.forEach((n, i) => {
    const f = E.f;
    const ok = (!q || q.split(/\s+/).every((p) => n.busca.includes(p)) || porPalavra.has(i)) &&
      (!f.nivel || n.nivel === f.nivel) && (!f.ano || String(n.ano) === f.ano) &&
      (!f.orientador || n.orientador === f.orientador || n.coorientador === f.orientador) &&
      (!f.linha || n.linha === f.linha) && (!f.ods || n.ods.includes(+f.ods));
    visivel[i] = ok; if (ok) k++;
  });
  $('#contagem').textContent = T.n(k);
  $('#limpar').hidden = !(q || Object.values(E.f).some(Boolean));
  desenhaMarcas();
  if (E.lente === 'palavras') montaRotulos();
  pinta();
}

function pinta() {
  const modo = corModo();
  const viz = E.sel != null ? new Set([E.sel, ...NOS[E.sel].viz.map((v) => v[0])]) : null;
  /* na lente Palavras as pesquisas ficam em tons pastel, para os orientadores (losangos) se
     destacarem; voltam à cor plena quando aparecem numa busca, num filtro ou numa seleção */
  const destacado = !!(E.busca.trim() || Object.values(E.f).some(Boolean) || viz);
  NOS.forEach((n, i) => {
    const m = esferas[i].material;
    m.color.set(COR_POR[modo](n));
    const ativo = visivel[i] && (!viz || viz.has(i));
    if (E.lente === 'palavras' && !(destacado && ativo)) m.color.lerp(COR_FUNDO, 0.3);
    m.opacity = ativo ? 1 : 0.1;
    m.depthWrite = ativo;
    esferas[i].renderOrder = ativo ? 1 : 0;
  });
  const cores = arestaGeo.attributes.color.array;
  const c = new THREE.Color();
  A.forEach(([a, b, w], k) => {
    const forca = (w - wMin) / (wMax - wMin);
    let alfa = E.ligacoes && visivel[a] && visivel[b] ? 0.25 + 0.45 * forca : 0;
    if (viz && !(viz.has(a) && viz.has(b))) alfa *= 0.15;
    else if (E.lente === 'palavras') alfa *= 0.35;
    else if (E.lente !== 'temas') alfa *= 0.6;   /* nas outras lentes as ligações cruzam o mapa: mais discretas */
    c.copy(COR_FUNDO).lerp(COR_ARESTA, alfa);
    cores.set([c.r, c.g, c.b, c.r, c.g, c.b], k * 6);
  });
  arestaGeo.attributes.color.needsUpdate = true;
  $('#legenda').innerHTML = legenda(modo).map(([cor, txt, dica]) => `<span style="--c:${cor}"${dica ? ` title="${esc(dica)}"` : ''}><i></i>${esc(txt)}</span>`).join('');
  atualizaGeometria();
}

function atualizaGeometria() {
  NOS.forEach((n, i) => esferas[i].position.copy(pos[i]));
  const p = arestaGeo.attributes.position.array;
  A.forEach(([a, b], k) => { p.set([pos[a].x, pos[a].y, pos[a].z, pos[b].x, pos[b].y, pos[b].z], k * 6); });
  arestaGeo.attributes.position.needsUpdate = true;
  arestaGeo.computeBoundingSphere();

  /* raios para âncoras secundárias */
  const L = LENTES[E.lente];
  const rp = raioGeo.attributes.position.array, rc = raioGeo.attributes.color.array;
  let k = 0;
  if (L.raio && !anim) {
    const c = new THREE.Color();
    NOS.forEach((n, i) => {
      if (!visivel[i]) return;
      L.raio(n).forEach((g) => {
        const grupo = L.porId.get(g); if (!grupo || k >= N * 3) return;
        c.set(E.lente === 'ods' ? COR_ODS[g] : COR_LINHA[linhaDe(g)]);
        rp.set([pos[i].x, pos[i].y, pos[i].z, grupo.ancora.x, grupo.ancora.y, grupo.ancora.z], k * 6);
        rc.set([c.r, c.g, c.b, c.r, c.g, c.b], k * 6);
        k++;
      });
    });
  }
  raioGeo.setDrawRange(0, k * 2);
  raioGeo.attributes.position.needsUpdate = true;
  raioGeo.attributes.color.needsUpdate = true;
  raioGeo.computeBoundingSphere();

  if (E.sel != null) {
    const s = pos[E.sel];
    const d = destGeo.attributes.position.array;
    NOS[E.sel].viz.forEach(([j], k2) => { d.set([s.x, s.y, s.z, pos[j].x, pos[j].y, pos[j].z], k2 * 6); });
    destGeo.setDrawRange(0, NOS[E.sel].viz.length * 2);
    destGeo.attributes.position.needsUpdate = true;
    destGeo.computeBoundingSphere();
    anel.position.copy(s);
  }
}

/* ------------------------------------------------------------------ rótulos */
const camadaRot = $('#rotulos');
let rotulos = [];
function montaRotulos() {
  camadaRot.innerHTML = '';
  rotulos = LENTES[E.lente].rotulos().map((r) => {
    const el = document.createElement('div');
    el.className = 'rot ' + r.cls;
    if (r.cor) el.style.setProperty('--c', r.cor);
    el.textContent = r.txt;
    el.title = r.txt;
    camadaRot.appendChild(el);
    return {el, pos: r.pos, fixo: r.lado, prio: r.prio || 0};
  });
}
const v3 = new THREE.Vector3();
function posicionaRotulos() {
  const w = palco.clientWidth, h = palco.clientHeight;
  const ocupados = [];
  const anelado = E.lente === 'ods' || E.lente === 'orientador' || E.lente === 'linha';
  v3.set(0, 0, 0).project(camera);
  const cx = (v3.x + 1) / 2 * w;
  rotulos.forEach((r) => {
    v3.copy(r.pos).project(camera);
    r.x = (v3.x + 1) / 2 * w; r.y = (1 - v3.y) / 2 * h; r.z = v3.z;
    r.w ??= r.el.offsetWidth; r.h ??= r.el.offsetHeight;
    /* nas lentes em anel, o rótulo cresce para fora do anel */
    r.lado = r.fixo ?? (anelado ? (r.x > cx + 30 ? 1 : r.x < cx - 30 ? -1 : 0) : 0);
  });
  /* os mais próximos da câmera primeiro; quem encostar num já posto fica oculto */
  rotulos.slice().sort((a, b) => (b.prio - a.prio) || (a.z - b.z)).forEach((r) => {
    const x0 = r.x - r.w / 2 * (1 - r.lado);
    const caixa = {x0: x0 - 4, x1: x0 + r.w + 4, y0: r.y - r.h / 2 - 2, y1: r.y + r.h / 2 + 2};
    r.el.style.transform = `translate(${-50 * (1 - r.lado)}%, -50%)`;
    const livre = r.z < 1 && !ocupados.some((o) => caixa.x0 < o.x1 && caixa.x1 > o.x0 && caixa.y0 < o.y1 && caixa.y1 > o.y0);
    if (livre) ocupados.push(caixa);
    r.el.style.left = r.x + 'px';
    r.el.style.top = r.y + 'px';
    r.el.style.opacity = anim || !livre ? 0 : 1;
  });
}

/* ------------------------------------------------------------------ lente */
function mudaLente(nome, instantaneo) {
  if (nome === 'palavras' && !PAL) { carregaPalavras().then(() => mudaLente(nome, instantaneo)); return; }
  E.lente = nome;
  if (nuvem) nuvem.visible = marcas.visible = nome === 'palavras';
  losangos.forEach((m) => { m.visible = nome === 'palavras'; });
  buscaPalavras(semAcento(E.busca.trim())); filtra();
  document.querySelectorAll('.lentes button').forEach((b) => b.setAttribute('aria-pressed', b.dataset.l === nome));
  const de = pos.map((p) => p.clone()), para = LENTES[nome].alvo;
  montaRotulos();
  if (instantaneo) { pos.forEach((p, i) => p.copy(para[i])); pinta(); enquadra(); return; }
  anim = {t0: performance.now(), dur: 1300, de, para};
  pinta();
  enquadra();
  guardaHash();
}

function enquadra() {
  const alvo = LENTES[E.lente].alvo;
  const box = new THREE.Box3().setFromPoints(alvo);
  let centro = box.getCenter(new THREE.Vector3());
  let raio = box.getSize(new THREE.Vector3()).length() / 2;
  if (LENTES[E.lente].margem) {             /* espaço de palavras: ignora pesquisas isoladas nas bordas */
    centro = media(alvo.map((v) => v.clone()));
    const d = alvo.map((v) => v.distanceTo(centro)).sort((a, b) => a - b);
    raio = d[Math.floor(d.length * 0.9)] * LENTES[E.lente].margem;
  }
  const w = palco.clientWidth, h = palco.clientHeight;
  const livre = w > 760 ? w - 332 : w;                       /* largura útil, sem o painel */
  const vfov = camera.fov * Math.PI / 180;
  const hfov = 2 * Math.atan(Math.tan(vfov / 2) * livre / h);
  const dist = raio / Math.sin(Math.min(vfov, hfov) / 2) * 0.92;
  voa(centro, centro.clone().add(new THREE.Vector3(0, dist * 0.12, dist)));
}

let voo = null;
function voa(alvo, posCam) {
  voo = {t0: performance.now(), dur: 1100, a0: controles.target.clone(), a1: alvo, c0: camera.position.clone(), c1: posCam};
}
const suave = (t) => t < .5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;

/* ------------------------------------------------------------------ seleção */
function seleciona(i, voar = true) {
  E.sel = i;
  const ficha = $('#ficha');
  if (i == null) {
    ficha.classList.remove('aberta');
    anel.visible = destaque.visible = false;
    pinta(); guardaHash();
    return;
  }
  const n = NOS[i];
  const link = n.en || LANG === 'pt' ? RAIZ_LANG + n.url : RAIZ + n.url;
  const ods = n.ods.map((k) => `<li class="ods-${k}" title="${esc(T.ODS[k])}"><b>${k}</b>${esc(T.ODS[k])}</li>`).join('');
  const viz = n.viz.map(([j, s]) => {
    const m = NOS[j];
    const pct = Math.round(Math.max(0, (s - 0.4) / 0.5) * 100);
    return `<li><button data-i="${j}"><i style="--c:${COR_POR[corModo()](m)}"></i><span>${esc(m.titulo[LANG])}</span><small>${m.ano}</small><span class="bar"><span style="width:${pct}%"></span></span></button></li>`;
  }).join('');
  $('#ficha-corpo').innerHTML = `
    <span class="tag">${T.nivel[n.nivel]} · ${n.ano}</span>
    <h2>${esc(n.titulo[LANG])}</h2>
    <p>${esc(n.chamada[LANG])}</p>
    <div class="who"><span><b>${T.autor(feminino(n.autor))}:</b> ${esc(n.autor)}</span>
      <span><b>${T.orient}:</b> ${esc(n.orientador)}</span>
      ${n.coorientador ? `<span><b>${T.coorient}:</b> ${esc(n.coorientador)}</span>` : ''}
      <span><b>${T.linhaL}:</b> ${n.linha} · ${T.linha[n.linha]}</span></div>
    <ul class="kws">${n.kw[LANG].map((k) => `<li>${esc(k)}</li>`).join('')}</ul>
    <div class="tema-f" style="--c:${COR_TEMA[n.tema % COR_TEMA.length]}"><b>${T.tema}:</b> ${esc(G.temas[n.tema][LANG])}<small>${T.palavrasTema}: ${esc(G.temas[n.tema].palavras[LANG].join(' · '))}</small></div>
    ${ods ? `<ul class="ods">${ods}</ul>` : ''}
    <a class="abrir" href="${link}">${T.abrir} →</a>
    <h3>${T.parecidos}</h3>
    <ul class="parecidos">${viz}</ul>`;
  ficha.classList.add('aberta');
  ficha.scrollTop = 0;
  anel.visible = destaque.visible = true;
  pinta();
  if (voar) {
    const p = pos[i];
    const dir = camera.position.clone().sub(controles.target).normalize();
    voa(p.clone(), p.clone().add(dir.multiplyScalar(190)));
  }
  controles.autoRotate = false;
  guardaHash();
}
$('#ficha').addEventListener('click', (e) => {
  const b = e.target.closest('button[data-i]');
  if (b) seleciona(+b.dataset.i);
  if (e.target.closest('.fechar')) seleciona(null);
});

/* ------------------------------------------------------------------ hover / clique */
const ray = new THREE.Raycaster();
const ptr = new THREE.Vector2();
let sobre = null, sobrePal = null, sobreOri = null, ptrPos = null, arrastou = false, ptrDown = null;
ray.params.Points.threshold = 0.9;
function vaiParaPalavra(i) {
  const p = new THREE.Vector3(...PAL[i].p);
  const dir = camera.position.clone().sub(controles.target).normalize();
  voa(p, p.clone().add(dir.multiplyScalar(130)));
  controles.autoRotate = false;
}
renderer.domElement.addEventListener('pointermove', (e) => {
  const r = renderer.domElement.getBoundingClientRect();
  ptrPos = {x: e.clientX - r.left, y: e.clientY - r.top};
  ptr.set(ptrPos.x / r.width * 2 - 1, -(ptrPos.y / r.height) * 2 + 1);
  if (ptrDown && Math.hypot(e.clientX - ptrDown.x, e.clientY - ptrDown.y) > 5) arrastou = true;
});
renderer.domElement.addEventListener('pointerleave', () => { ptrPos = null; });
renderer.domElement.addEventListener('pointerdown', (e) => { ptrDown = {x: e.clientX, y: e.clientY}; arrastou = false; controles.autoRotate = false; });
renderer.domElement.addEventListener('pointerup', () => {
  ptrDown = null;
  if (arrastou) return;
  if (sobre != null) seleciona(sobre);
  else if (sobreOri != null) {
    const sel = document.querySelector('#filtros select[data-f="orientador"]');
    const nome = ORIENT_U[sobreOri].nome;
    E.f.orientador = sel.value = E.f.orientador === nome ? '' : nome;
    oriPorClique = !!E.f.orientador;
    filtra();
  } else if (sobrePal != null) {
    E.busca = $('#busca').value = PAL[sobrePal].t;
    filtra();
    vaiParaPalavra(sobrePal);
  } else voltaAoInicio();
});
/* clique no vazio: fecha a ficha, limpa a busca e o filtro de orientador(a) ligado pelo losango
   e volta a câmera para a vista inteira (filtros escolhidos nas listas continuam) */
let oriPorClique = false;
function voltaAoInicio() {
  const tinhaAlgo = E.sel != null || E.busca || oriPorClique;
  if (!tinhaAlgo) return;
  if (E.sel != null) seleciona(null);
  E.busca = $('#busca').value = '';
  if (oriPorClique) {
    E.f.orientador = document.querySelector('#filtros select[data-f="orientador"]').value = '';
    oriPorClique = false;
  }
  filtra();
  enquadra();
}
function testaHover() {
  const dica = $('#dica-hover');
  sobrePal = sobreOri = null;
  if (!ptrPos || anim) { sobre = null; dica.style.opacity = 0; renderer.domElement.classList.remove('sobre'); return; }
  ray.setFromCamera(ptr, camera);
  const hit = ray.intersectObjects(esferas.filter((m) => m.material.opacity > .5), false)[0];
  sobre = hit ? hit.object.userData.i : null;
  if (sobre == null && E.lente === 'palavras') {
    const ho = ray.intersectObjects(losangos, false)[0];
    if (ho) sobreOri = ho.object.userData.orient;
    else if (nuvem) {
      const hp = ray.intersectObject(marcados.length ? marcas : nuvem, false)[0];
      if (hp) sobrePal = marcados.length ? marcados[hp.index] : hp.index;
    }
  }
  renderer.domElement.classList.toggle('sobre', sobre != null || sobrePal != null || sobreOri != null);
  if (sobre == null && sobrePal == null && sobreOri == null) { dica.style.opacity = 0; return; }
  if (sobreOri != null) {
    const o = ORIENT_U[sobreOri];
    dica.innerHTML = `${esc(o.nome)}<small>${T.orientDe(o.n)}</small>`;
  } else if (sobrePal != null) {
    const w = PAL[sobrePal];
    dica.innerHTML = `${esc(w.t)}<small>${T.emN(w.w.length)}</small>`;
  } else {
    const n = NOS[sobre];
    dica.innerHTML = `${esc(n.titulo[LANG])}<small>${esc(n.autor)} · ${n.ano} · ${n.linha}</small>`;
  }
  dica.style.left = Math.min(ptrPos.x + 14, palco.clientWidth - 290) + 'px';
  dica.style.top = (ptrPos.y + 14) + 'px';
  dica.style.opacity = 1;
}

/* ------------------------------------------------------------------ controles da página */
function montaControles() {
  $('#lentes').innerHTML = Object.entries(T.lentes).map(([k, v]) => `<button type="button" data-l="${k}" aria-pressed="false">${v}</button>`).join('');
  $('#lentes').addEventListener('click', (e) => { const b = e.target.closest('button'); if (b) mudaLente(b.dataset.l); });
  const cor = $('#cor');
  cor.innerHTML = Object.entries(T.cor).map(([k, v]) => `<option value="${k}">${v}</option>`).join('');
  cor.addEventListener('change', () => { E.cor = cor.value; pinta(); if (E.sel != null) seleciona(E.sel, false); });
  $('#busca').addEventListener('input', (e) => { E.busca = e.target.value; filtra(); });
  $('#busca').addEventListener('keydown', (e) => { if (e.key === 'Enter' && marcados.length) { e.preventDefault(); vaiParaPalavra(marcados[0]); } });
  const opcoes = {
    nivel: [['', T.todos], ...Object.entries(T.nivel)],
    ano: [['', T.todos], ...[...new Set(NOS.map((n) => n.ano))].sort((a, b) => b - a).map((a) => [a, a])],
    orientador: [['', T.todos], ...ORIENTADORES.slice().sort((a, b) => a.localeCompare(b, 'pt-BR')).map((o) => [o, o])],
    linha: [['', T.todas], ...Object.entries(T.linha).map(([k, v]) => [k, `${k} · ${v}`])],
    ods: [['', T.todos], ...[...new Set(NOS.flatMap((n) => n.ods))].sort((a, b) => a - b).map((k) => [k, `${k} · ${T.ODS[k]}`])],
  };
  const rot = {nivel:T.tipo, ano:T.ano, orientador:T.orientador, linha:T.linhaL, ods:T.odsL};
  $('#filtros').innerHTML = Object.keys(opcoes).map((f) =>
    `<select data-f="${f}" aria-label="${rot[f]}" class="${f === 'orientador' || f === 'ods' ? 'full' : ''}">${opcoes[f].map(([v, t], j) => `<option value="${v}">${j === 0 ? rot[f] + ': ' + t : esc(t)}</option>`).join('')}</select>`).join('');
  $('#filtros').addEventListener('change', (e) => { E.f[e.target.dataset.f] = e.target.value; filtra(); });
  $('#limpar').addEventListener('click', () => {
    E.busca = ''; $('#busca').value = '';
    Object.keys(E.f).forEach((k) => { E.f[k] = ''; });
    document.querySelectorAll('#filtros select').forEach((s) => { s.value = ''; });
    filtra();
  });
  $('#ligacoes').addEventListener('change', (e) => { E.ligacoes = e.target.checked; pinta(); });
  $('.ctl .tog').addEventListener('click', (e) => {
    const c = $('.ctl'); c.classList.toggle('aberto');
    e.target.textContent = c.classList.contains('aberto') ? T.filtros : T.abrirFiltros;
  });
  $('.ctl .tog').textContent = T.abrirFiltros;
}

function guardaHash() {
  const p = new URLSearchParams();
  if (E.lente !== 'temas') p.set('lente', E.lente);
  if (E.sel != null) p.set('t', NOS[E.sel].id);
  history.replaceState(null, '', p.toString() ? '#' + p : location.pathname);
}

/* ------------------------------------------------------------------ laço */
function redimensiona() {
  const w = palco.clientWidth, h = palco.clientHeight;
  renderer.setSize(w, h, false);
  camera.aspect = w / h;
  aplicaDesvio();
  rotulos.forEach((r) => { r.w = r.h = undefined; });
}
/* no computador, o centro do mapa fica na área livre entre o painel de controles (esq.)
   e a ficha do trabalho (dir., quando aberta); o desvio da direita desliza suavemente */
let desvioDir = 0;
function aplicaDesvio() {
  const w = palco.clientWidth, h = palco.clientHeight;
  if (w <= 760) { camera.clearViewOffset(); camera.updateProjectionMatrix(); return; }
  const L = 332;
  camera.setViewOffset(w + L + desvioDir, h, desvioDir, 0, w, h);
  camera.updateProjectionMatrix();
}
new ResizeObserver(redimensiona).observe(palco);
document.fonts?.ready.then(() => rotulos.forEach((r) => { r.w = r.h = undefined; }));

function quadro(agora) {
  if (anim) {
    const t = Math.min(1, (agora - anim.t0) / anim.dur), s = suave(t);
    pos.forEach((p, i) => p.lerpVectors(anim.de[i], anim.para[i], s));
    if (t >= 1) anim = null;
    atualizaGeometria();
  }
  if (voo) {
    const t = Math.min(1, (agora - voo.t0) / voo.dur), s = suave(t);
    controles.target.lerpVectors(voo.a0, voo.a1, s);
    camera.position.lerpVectors(voo.c0, voo.c1, s);
    if (t >= 1) voo = null;
  }
  if (anel.visible) anel.quaternion.copy(camera.quaternion);
  const alvoDesvio = E.sel != null ? 392 : 0;
  if (Math.abs(desvioDir - alvoDesvio) > 0.5) { desvioDir += (alvoDesvio - desvioDir) * 0.12; aplicaDesvio(); }
  controles.update();
  const dCam = camera.position.distanceTo(controles.target);
  cena.fog.near = dCam * 0.9;
  cena.fog.far = dCam * 2.8;
  testaHover();
  posicionaRotulos();
  renderer.render(cena, camera);
  requestAnimationFrame(quadro);
}

montaControles();
redimensiona();
const h = new URLSearchParams(location.hash.slice(1));
mudaLente(LENTES[h.get('lente')] ? h.get('lente') : 'temas', true);
filtra();
if (voo) { camera.position.copy(voo.c1); controles.target.copy(voo.a1); voo = null; }
const ini = NOS.findIndex((n) => n.id === h.get('t'));
if (ini >= 0) seleciona(ini);
$('#carregando').remove();
requestAnimationFrame(quadro);
