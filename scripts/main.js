/**
 * Wondryx File Manager 0.2.0 — interface (Foundry VTT v14, ApplicationV2).
 * Fala com o serviço Node da pasta server/ (mesma origem, via proxy reverso).
 * Uploads usam o próprio FilePicker do Foundry; o restante usa o serviço.
 */
import {
  validateEndpoint,
  readFavorites,
  nameOf,
  joinPath,
  parentPath,
  breadcrumbs,
  validateName,
  formatSize,
  formatDate,
  fileKind,
  isPreviewable,
  sortItems,
  uniqueName,
  selectRange,
  publicUrl,
  foundryPath,
  TAG_COLORS,
  parseTags,
  tagHex,
  parseTheme,
  themeImageUrl,
  THEME_DEFAULTS,
} from "./ui-utils.mjs";

const ID = "wondryx-file-manager";
const VERSION = "0.8.0";
const DEFAULT_ENDPOINT = "/wondryx-files-api/api";
const THUMB_MAX = 5 * 1024 * 1024; // miniaturas só para imagens até 5 MB

/* ------------------------------------------------------------------ util */
const esc = (s) =>
  String(s).replace(
    /[&<>"']/g,
    (c) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[
        c
      ],
  );
const safe = (fn, fallback = null) => {
  try {
    return fn();
  } catch {
    return fallback;
  }
};
const local = () => safe(() => window.localStorage);
const tab = () => safe(() => window.sessionStorage);
const notify = (msg, type = "info") => ui.notifications?.[type]?.(msg);
const isGM = () => !!game.user?.isGM;
/** Usuários liberados pelo mestre (configuração do mundo). GM e assistentes sempre têm acesso. */
const accessList = () => safe(() => game.settings.get(ID, "access"), []) ?? [];
const manageList = () => safe(() => game.settings.get(ID, "manage"), []) ?? [];
const canManage = (user = game.user) => !!user && (user.isGM || manageList().includes(user.id)); // excluir/mover/renomear
const canUse = (user = game.user) => !!user && (user.isGM || accessList().includes(user.id) || manageList().includes(user.id));
/** Pasta do mundo ativo: com a restrição ligada (padrão), tudo no gerenciador fica dentro dela. */
const isRealGM = () => (game.user?.role ?? 0) >= CONST.USER_ROLES.GAMEMASTER; // só o GM de verdade mexe nas permissões; assistente não
const PLAYERS_DIR = "Players";
const worldDir = () => (game.world?.id ? `worlds/${game.world.id}` : "");
const safeFolderName = (n) => String(n ?? "").replace(/[\\/:*?"<>|\u0000-\u001f]/g, " ").replace(/\s+/g, " ").trim().slice(0, 80) || "Sem nome";
/** Pasta automática da ficha: worlds/<mundo>/Players/<nome do actor>. */
const actorFolder = (actor) => `${worldDir()}/${PLAYERS_DIR}/${safeFolderName(actor.name)}`;
const extraFolders = (userId) => safe(() => game.settings.get(ID, "folders")?.[userId], []) ?? [];
/** Pastas que o usuário enxerga. Mestre/assistente: o mundo ativo (ou a Data inteira, com a restrição desligada).
 *  Jogador: só a pasta de cada ficha dele (dono) + as que o mestre liberou. */
function rootsFor(user = game.user) {
  if (!user) return [];
  if (user.isGM) return [safe(() => game.settings.get(ID, "restrictWorld"), true) ? worldDir() : ""];
  const owner = CONST.DOCUMENT_OWNERSHIP_LEVELS.OWNER;
  const own = game.actors.filter((a) => a.ownership?.[user.id] === owner).map(actorFolder);
  return [...new Set([...own, ...extraFolders(user.id)].filter((r) => r && !r.includes("..")))];
}
const viewRoots = () => rootsFor();
const restricted = () => !viewRoots().includes("");
const inRoot = (p) => viewRoots().some((r) => !r || p === r || String(p).startsWith(`${r}/`));
const homeRoot = () => viewRoots()[0] ?? "";
const atRoot = (p) => viewRoots().includes(p);
const rootOf = (p) => viewRoots().find((r) => r && (p === r || String(p).startsWith(`${r}/`))) ?? homeRoot();
const clampPath = (p) => (inRoot(p ?? "") ? (p ?? "") : homeRoot());
const ROLE_NAMES = { 0: "Nenhum", 1: "Jogador", 2: "Jogador confiável", 3: "Assistente do mestre", 4: "Mestre" };
const PUBLIC_DIRS = ["icons", "lang", "scripts", "ui"]; // fontes "Core Data" do seletor do Foundry: ficam com o seletor original

/* Ícones SVG embutidos (não dependem de Font Awesome) */
const PATHS = {
  folder: "M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z",
  file: "M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z M14 3v5h5",
  image: "M4 5h16v14H4z M4 16l5-5 4 4 3-3 4 4 M9 9.5h.01",
  audio: "M9 18V5l11-2v13 M9 18a3 3 0 1 1-3-3 3 3 0 0 1 3 3z M20 16a3 3 0 1 1-3-3 3 3 0 0 1 3 3z",
  video: "M3 6h13v12H3z M16 10l5-3v10l-5-3",
  code: "M8 7l-5 5 5 5 M16 7l5 5-5 5 M14 4l-4 16",
  font: "M5 20l6-16 6 16 M7.5 14h7",
  pdf: "M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z M14 3v5h5 M8 15h8 M8 18h5",
  up: "M12 19V5 M5 12l7-7 7 7",
  refresh: "M20 11a8 8 0 1 0-2.3 5.7 M20 4v7h-7",
  grid: "M4 4h6v6H4z M14 4h6v6h-6z M4 14h6v6H4z M14 14h6v6h-6z",
  list: "M8 6h13 M8 12h13 M8 18h13 M3 6h.01 M3 12h.01 M3 18h.01",
  upload: "M12 16V4 M6 10l6-6 6 6 M4 20h16",
  download: "M12 4v12 M6 10l6 6 6-6 M4 20h16",
  folderPlus: "M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z M12 10v6 M9 13h6",
  trash: "M4 7h16 M10 11v6 M14 11v6 M6 7l1 13h10l1-13 M9 7V4h6v3",
  copy: "M9 9h11v11H9z M5 15V4h11",
  scissors: "M6 9a3 3 0 1 0 0-6 3 3 0 0 0 0 6z M6 21a3 3 0 1 0 0-6 3 3 0 0 0 0 6z M20 4L8.1 15.9 M14.5 14.5L20 20 M8.1 8.1L12 12",
  paste: "M9 4h6v3H9z M7 5H5v16h14V5h-2",
  pencil: "M4 20l4-1 11-11-3-3L5 16z M14 6l3 3",
  star: "M12 3l2.7 5.6 6.1.9-4.4 4.3 1 6.1L12 17l-5.4 2.9 1-6.1L3.2 9.5l6.1-.9z",
  search: "M11 4a7 7 0 1 0 0 14 7 7 0 0 0 0-14z M21 21l-5-5",
  plug: "M9 3v5 M15 3v5 M6 8h12v3a6 6 0 0 1-12 0z M12 17v4",
  x: "M6 6l12 12 M18 6L6 18",
  link: "M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1 M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1",
  home: "M3 11l9-8 9 8 M5 10v10h14V10",
  open: "M14 4h6v6 M20 4l-9 9 M18 14v6H4V6h6",
  wfm: "M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z M7.2 10.6L9.2 15.8 12 11.2 14.8 15.8 16.8 10.6",
  check: "M5 12.5l4.5 4.5L19 7",
  spark: "M12 3l1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8z M19 16l.8 2.2L22 19l-2.2.8L19 22l-.8-2.2L16 19l2.2-.8z",
  asc: "M7 14l5-5 5 5",
  desc: "M7 10l5 5 5-5",
  chevron: "M9 6l6 6-6 6",
  tag: "M3 12V4h8l10 10-8 8z M7.5 8h.01",
  users: "M9 11a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7z M2.5 20a6.5 6.5 0 0 1 13 0 M16 4.5a3.5 3.5 0 0 1 0 6.5 M18 14a6.5 6.5 0 0 1 3.5 6",
  palette: "M12 3a9 9 0 1 0 0 18c1.1 0 1.5-.8 1.2-1.6-.4-1 .2-2.4 1.6-2.4H17a4 4 0 0 0 4-4c0-5-4-10-9-10z M7.5 11h.01 M10 7.5h.01 M14.5 7.5h.01",
};
const icon = (name) =>
  `<svg class="afm-i" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round">${PATHS[
    name
  ]
    .split(" M")
    .map((d, i) => `<path d="${i ? "M" : ""}${d}"/>`)
    .join("")}</svg>`;
const kindIcon = (it) => (it.dir ? "folder" : { image: "image", audio: "audio", video: "video", code: "code", font: "font", pdf: "pdf" }[fileKind(it.name)] ?? "file");

/* --------------------------------------------------------- sessão/serviço */
// O token só existe em memória; "lembrar nesta aba" usa sessionStorage (some ao fechar a aba).
const session = {
  token: "", // mestre: token do serviço; jogador: chave temporária limitada ao mundo (vem do mestre)
  exp: 0,
  endpoint: DEFAULT_ENDPOINT,
  down: false, // serviço falhou nesta página: usa o modo nativo até reconectar
};
const hasService = () => !!session.token && !session.down;
/** Mestre e jogador guardam o token em chaves diferentes; trocar de usuário na mesma aba nunca herda o token do mestre. */
function loadSession() {
  if (isGM()) {
    session.token = safe(() => tab()?.getItem("afm-token")) || safe(() => local()?.getItem("afm-gmtoken")) || "";
    return;
  }
  safe(() => tab()?.removeItem("afm-token"));
  safe(() => local()?.removeItem("afm-gmtoken")); // um jogador neste navegador nunca herda a chave do mestre
  const exp = Number(safe(() => tab()?.getItem("afm-sexp"))) || 0;
  const t = safe(() => tab()?.getItem("afm-stoken")) || "";
  if (t && exp > Date.now()) Object.assign(session, { token: t, exp });
  else clearToken();
}
function clearToken() {
  session.token = "";
  session.exp = 0;
  for (const k of isGM() ? ["afm-token"] : ["afm-stoken", "afm-sexp"]) safe(() => tab()?.removeItem(k));
  if (isGM()) safe(() => local()?.removeItem("afm-gmtoken"));
}
const needsMsg = () => (isGM() ? NEEDS_SERVICE_MSG : "O mestre precisa estar online com os recursos completos ligados para liberar esta ação.");

/* Jogador com permissão de excluir/mover recebe do mestre uma chave temporária (3 h), limitada à pasta do mundo.
 * A entrega usa flags do próprio usuário (sem socket, sem reiniciar o Foundry) e vai CIFRADA: o jogador gera um par de chaves ECDH,
 * publica só a chave pública, e o mestre devolve a chave do serviço cifrada (ECDH + AES-GCM). Os outros jogadores só veem texto cifrado. */
const ECDH = { name: "ECDH", namedCurve: "P-256" };
const b64 = (buf) => btoa(String.fromCharCode(...new Uint8Array(buf)));
const unb64 = (str) => Uint8Array.from(atob(str), (c) => c.charCodeAt(0));
const flagKey = (name) => `flags.${ID}.${name}`;
async function sharedKey(privateKey, publicJwk) {
  const pub = await crypto.subtle.importKey("jwk", publicJwk, ECDH, false, []);
  return crypto.subtle.deriveKey({ name: "ECDH", public: pub }, privateKey, { name: "AES-GCM", length: 256 }, false, ["encrypt", "decrypt"]);
}
let tokenWaiters = [];
let tokenTried = 0;
async function requestPlayerToken() {
  const pair = await crypto.subtle.generateKey(ECDH, true, ["deriveKey"]);
  const t = Date.now();
  const priv = await crypto.subtle.exportKey("jwk", pair.privateKey);
  safe(() => tab()?.setItem("afm-skey", JSON.stringify({ t, priv })));
  await game.user.update({ [flagKey("req")]: { t, pub: await crypto.subtle.exportKey("jwk", pair.publicKey) }, [flagKey("-=grant")]: null });
  return new Promise((resolve) => {
    const done = (ok) => {
      clearTimeout(timer);
      tokenWaiters = tokenWaiters.filter((w) => w !== done);
      resolve(ok);
    };
    const timer = setTimeout(() => done(false), 6000); // sem mestre online: segue no modo nativo e a chave chega depois, se vier
    tokenWaiters.push(done);
  });
}
async function ensurePlayerToken() {
  if (isGM()) {
    if (session.token) return; // GM/assistente sem chave neste navegador: pede a outro GM online (ou digita uma vez)
  } else {
    if (!canManage() || !viewRoots().length) return;
    if (session.token && session.exp > Date.now() + 5 * 60_000) return;
  }
  if (Date.now() - tokenTried < 60_000) return; // tentou há pouco: não insiste
  tokenTried = Date.now();
  session.token = "";
  await requestPlayerToken().catch(() => false);
}
/** Mestre: atende o pedido de um jogador liberado (se o serviço estiver ligado neste navegador). */
async function grantFor(user) {
  if (!isGM() || !hasService() || !user || user.id === game.user.id) return;
  const req = user.getFlag(ID, "req");
  if (!req?.pub || !req.t || user.getFlag(ID, "grant")?.t === req.t) return;
  try {
    let payload;
    if (user.isGM) {
      payload = { master: session.token }; // outro GM/assistente (o role vem do documento do usuário, que o jogador não consegue alterar)
    } else {
      if (!canManage(user)) return;
      const roots = rootsFor(user);
      if (!roots.length) return; // jogador sem pasta liberada: nada a entregar
      const minted = await call("mint", { sub: user.id, roots, ttl: 3 * 3600 });
      payload = { token: minted.token, exp: minted.exp };
    }
    const eph = await crypto.subtle.generateKey(ECDH, true, ["deriveKey"]);
    const key = await sharedKey(eph.privateKey, req.pub);
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const ct = await crypto.subtle.encrypt({ name: "AES-GCM", iv }, key, new TextEncoder().encode(JSON.stringify(payload)));
    await user.update({ [flagKey("grant")]: { t: req.t, epk: await crypto.subtle.exportKey("jwk", eph.publicKey), iv: b64(iv), ct: b64(ct) } });
  } catch {
    /* sem serviço agora: o pedido fica na fila até o mestre ligar os recursos completos */
  }
}
const grantAll = () => game.users.forEach((u) => grantFor(u));
/** Jogador: abre a chave recebida com a chave privada que só esta aba tem. */
async function receiveGrant(user) {
  const grant = user.getFlag(ID, "grant");
  const saved = safe(() => JSON.parse(tab()?.getItem("afm-skey")));
  if (!grant || !saved?.priv || saved.t !== grant.t) return;
  try {
    const priv = await crypto.subtle.importKey("jwk", saved.priv, ECDH, false, ["deriveKey"]);
    const plain = await crypto.subtle.decrypt({ name: "AES-GCM", iv: unb64(grant.iv) }, await sharedKey(priv, grant.epk), unb64(grant.ct));
    const data = JSON.parse(new TextDecoder().decode(plain));
    if (isGM()) {
      if (typeof data.master !== "string" || !data.master) return;
      Object.assign(session, { token: data.master, down: false });
      safe(() => local()?.setItem("afm-gmtoken", data.master));
    } else {
      if (!canManage() || typeof data.token !== "string") return;
      Object.assign(session, { token: data.token, exp: Number(data.exp) || 0, down: false });
      safe(() => tab()?.setItem("afm-stoken", session.token));
      safe(() => tab()?.setItem("afm-sexp", String(session.exp)));
    }
    safe(() => tab()?.removeItem("afm-skey"));
    await user.update({ [flagKey("-=req")]: null, [flagKey("-=grant")]: null }); // limpa o que sobrou nos dados do usuário
    tokenWaiters.slice().forEach((w) => w(true));
    App?.instance?.go?.();
  } catch {
    /* chave de outra aba ou adulterada: ignora */
  }
}
Hooks.on("updateUser", (user, changes) => {
  const mine = changes?.flags?.[ID];
  if (!mine) return;
  if (mine.req && isGM()) grantFor(user);
  if (mine.grant && user.id === game.user.id) receiveGrant(user);
});
{
  const saved = safe(() => local()?.getItem("afm-endpoint"));
  if (saved && safe(() => validateEndpoint(saved, location.origin))) session.endpoint = saved;
}
// Área de transferência interna (copiar/mover); sobrevive a fechar/abrir a janela.
let clipboard = null;

function coded(message, status, code) {
  return Object.assign(Error(message), { status, code });
}
async function call(action, more = {}) {
  if (!session.token) throw coded("Conecte-se ao serviço primeiro.", 0, "noauth");
  const url = validateEndpoint(session.endpoint, location.origin);
  let response;
  try {
    response = await fetch(url, {
      redirect: "error",
      method: "POST",
      credentials: "same-origin",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${session.token}` },
      body: JSON.stringify({ action, ...more }),
    });
  } catch {
    throw coded(
      "Não foi possível falar com o serviço. Confira se ele está rodando e se o proxy reverso aponta para ele (veja o README).",
      0,
      "network",
    );
  }
  let json;
  try {
    json = await response.json();
  } catch {
    throw coded(
      `Resposta inválida da API (HTTP ${response.status}). ${
        response.status === 404 ? "O proxy reverso do endpoint está configurado?" : ""
      }`.trim(),
      response.status,
      "badresponse",
    );
  }
  if (!response.ok)
    throw coded(
      (json.error || `Erro HTTP ${response.status}`) +
        (json.partial
          ? " A operação pode estar parcial; atualize e confira os arquivos antes de repetir."
          : ""),
      response.status,
      json.partial ? "partial" : "http",
    );
  return json;
}

/* ----------------------------------------- modo nativo (API do próprio Foundry) */
// Funciona sem serviço: listar, criar pasta, enviar e copiar. Não existe API do Foundry
// para excluir, renomear ou mover — isso exige o serviço (recursos completos).
const FP = () =>
  foundry.applications?.apps?.FilePicker?.implementation ?? globalThis.FilePicker?.implementation ?? globalThis.FilePicker;
const decodePath = (p) =>
  String(p).split("/").map((s) => safe(() => decodeURIComponent(s), s)).join("/");
const routePrefix = () => safe(() => game.data.options.routePrefix, "") || "";
const nativeBase = () => safe(() => foundry.utils.getRoute("x").slice(0, -1), "/") || "/";
const NEEDS_SERVICE = new Set(["cut", "rename", "delete"]);
const NEEDS_SERVICE_MSG =
  "Esta função precisa do serviço auxiliar. Clique em “Ativar recursos completos”.";
const NATIVE_COPY_LIMIT = 2000;

const native = {
  api() {
    const fp = FP();
    if (!fp?.browse) throw Error("O FilePicker do Foundry não está disponível nesta versão.");
    return fp;
  },
  async list(path) {
    const r = await native.api().browse("data", path, {});
    const mk = (raw, dir) => {
      const p = decodePath(typeof raw === "string" ? raw : (raw?.path ?? ""));
      return { name: nameOf(p), path: p, dir, size: null, modified: null };
    };
    const items = [
      ...(r.dirs ?? []).map((d) => mk(d, true)),
      ...(r.files ?? []).map((f) => mk(f, false)),
    ].filter((i) => i.path && i.name !== "Data");
    return { path, items, publicBase: nativeBase(), version: null };
  },
  async kind(path) {
    const parent = await native.list(parentPath(path));
    const hit = parent.items.find((i) => i.path === path);
    return hit ? (hit.dir ? "dir" : "file") : null;
  },
  async mkdir(path) {
    await native.api().createDirectory("data", path, {});
  },
  /** Copia arquivo ou pasta: o navegador lê o arquivo e o envia de novo pelo upload do Foundry. */
  async copy(src, dest) {
    const kind = await native.kind(src);
    if (!kind) throw Error("Item de origem não encontrado.");
    if (await native.kind(dest)) throw Error("O destino já existe.");
    let count = 0;
    const tick = () => {
      if (++count > NATIVE_COPY_LIMIT)
        throw Error(`Pasta grande demais para copiar no modo nativo (limite de ${NATIVE_COPY_LIMIT} itens). Ative os recursos completos.`);
    };
    const copyFile = async (s, d) => {
      tick();
      const res = await fetch(publicUrl(nativeBase(), s, location.origin), { credentials: "same-origin" });
      if (!res.ok) throw Error(`Não foi possível ler "${nameOf(s)}" (HTTP ${res.status}).`);
      const blob = await res.blob();
      const file = new File([blob], nameOf(d), { type: blob.type });
      const target = foundryPath(nativeBase(), parentPath(d), routePrefix());
      const out = await native.api().upload("data", target, file, {}, { notify: false });
      if (!out || out.error) throw Error(`Falha ao enviar "${nameOf(d)}" (tipo de arquivo não permitido?).`);
    };
    const copyDir = async (s, d) => {
      tick();
      await native.mkdir(d);
      for (const it of (await native.list(s)).items)
        await (it.dir ? copyDir : copyFile)(it.path, joinPath(d, it.name));
    };
    await (kind === "dir" ? copyDir : copyFile)(src, dest);
  },
};

/* --------------------------------------------------------------- diálogos */
const DialogV2 = () => foundry.applications?.api?.DialogV2;
async function askConfirm({ title, html, yes = "Confirmar", danger = false }) {
  const D = DialogV2();
  if (!D) return window.confirm(`${title}\n\n${html.replace(/<[^>]+>/g, "")}`);
  const result = await D.confirm({
    classes: ["afm-popup"],
    window: { title, icon: danger ? "fa-solid fa-triangle-exclamation" : "fa-solid fa-circle-question" },
    position: { width: 440 },
    content: `<div class="afm-dialog ${danger ? "afm-danger" : ""}">${html}</div>`,
    yes: { label: yes, default: false, icon: "fa-solid fa-check", class: danger ? "afm-yes-danger" : "afm-yes" },
    no: { label: "Cancelar", default: true, icon: "fa-solid fa-xmark" },
    rejectClose: false,
    modal: true,
  });
  return result === true;
}
async function askText({ title, label, value = "", ok = "OK" }) {
  const D = DialogV2();
  if (!D) return window.prompt(label, value);
  return D.prompt({
    classes: ["afm-popup"],
    window: { title, icon: "fa-solid fa-pen" },
    content: `<div class="afm-dialog"><label>${esc(label)}<input type="text" name="value" value="${esc(value)}" autocomplete="off" spellcheck="false"></label></div>`,
    ok: { label: ok, callback: (event, button) => button.form.elements.value.value },
    render: (event, dialog) => {
      const input = dialog.element.querySelector("input[name=value]");
      input?.focus();
      const dot = value.lastIndexOf(".");
      input?.setSelectionRange(0, dot > 0 ? dot : value.length);
    },
    rejectClose: false,
    modal: true,
  });
}
async function askConnect() {
  const D = DialogV2();
  const remembered = !!safe(() => local()?.getItem("afm-gmtoken"));
  if (!D) {
    const endpoint = window.prompt("Endpoint da API (mesma origem):", session.endpoint);
    if (endpoint === null) return null;
    const token = window.prompt("Token do serviço:");
    return token === null ? null : { endpoint, token, remember: false };
  }
  return D.prompt({
    classes: ["afm-popup"],
    window: { title: "Conectar ao serviço", icon: "fa-solid fa-plug" },
    content: `<div class="afm-dialog">
      <p>Informe o endereço do serviço auxiliar (mesma origem do Foundry) e o token definido em <code>AFM_API_TOKEN</code>.</p>
      <label>Endpoint<input type="text" name="endpoint" value="${esc(session.endpoint)}" autocomplete="off" spellcheck="false"></label>
      <label>Token<input type="password" name="token" autocomplete="off" spellcheck="false"></label>
      <label class="afm-check"><input type="checkbox" name="remember" ${remembered || isGM() ? "checked" : ""}> Lembrar neste navegador (GM e assistentes entram conectados; outros navegadores deles recebem a chave de um GM online, cifrada)</label>
    </div>`,
    ok: {
      label: "Conectar",
      callback: (event, button) => {
        const f = button.form.elements;
        return { endpoint: f.endpoint.value.trim(), token: f.token.value, remember: f.remember.checked };
      },
    },
    render: (event, dialog) => dialog.element.querySelector("input[name=token]")?.focus(),
    rejectClose: false,
    modal: true,
  });
}

/* ------------------------------------------------------------- aplicação */
function createApp() {
  const { ApplicationV2 } = foundry.applications.api;
  return class WondryxFileManager extends ApplicationV2 {
    static instance = null;
    static DEFAULT_OPTIONS = {
      id: "wondryx-file-manager",
      classes: ["afm-app"],
      tag: "div",
      window: { title: "Wondryx File Manager", icon: "fa-solid fa-folder-tree", resizable: true, minimizable: true },
      position: { width: 1080, height: 700 },
    };

    s = {
      path: "",
      items: [],
      sel: new Set(),
      anchor: null,
      view: safe(() => local()?.getItem("afm-view")) === "list" ? "list" : "grid",
      sortKey: "name",
      sortDir: "asc",
      search: "",
      busy: false,
      progress: "",
      ver: 0,
      publicBase: null,
      serviceVersion: null,
      trash: false,
      pick: false, // modo Selecionar: clicar marca/desmarca vários itens
      connected: false,
      error: "",
      favorites: readFavorites({ getItem: (k) => local()?.getItem(k) ?? null }),
      tags: parseTags(safe(() => local()?.getItem("afm-tags"))), // shortcut: etiquetas ligadas ao caminho; mover/renomear não as acompanha
      theme: parseTheme(safe(() => local()?.getItem("afm-theme"))),
      preview: null,
      pendingSelect: null,
    };
    nodes = new Map();
    picker = null; // modo seletor: { type, field, callback, instance } (quem abriu o seletor de arquivos do Foundry)
    startPath = "";
    menu = null;
    #ready = false;

    /* ---- ciclo de vida do ApplicationV2 ---- */
    async _renderHTML() {
      return null;
    }
    _replaceHTML(result, content) {
      if (!this.#ready) {
        this.#ready = true;
        content.classList.add("afm-root");
        content.innerHTML = this.#shell();
        this.#bind(content);
        this.drawAll();
        this.go(this.startPath);
      } else this.drawAll();
    }
    async _onClose() {
      this.closeMenu();
      if (WondryxFileManager.instance === this) WondryxFileManager.instance = null;
    }

    /* ---- estrutura fixa ---- */
    #shell() {
      const act = (a, i, label, extra = "") =>
        `<button type="button" class="afm-btn" data-act="${a}" title="${esc(label)}" ${extra}>${icon(i)}<span>${esc(label)}</span></button>`;
      return `<div class="afm-shell">
  <div class="afm-bg" aria-hidden="true"><div class="afm-bg-img" data-bg-img></div></div>
  <div class="afm-top">
    <span class="afm-brand"><span class="afm-brand-mark">${icon("wfm")}</span><span class="afm-brand-text"><span>WONDRYX <em>FILE MANAGER</em></span><small>Explorador de arquivos do Foundry · v${VERSION}</small></span></span>
    <span class="afm-top-right"><span class="afm-pill" data-pill></span><button type="button" class="afm-btn afm-ghost" data-act="access" data-accessbtn hidden title="Quem pode usar o Wondryx File Manager">${icon("users")}<span>Permissões</span></button><button type="button" class="afm-btn afm-ghost" data-act="theme" title="Personalizar: imagem de fundo">${icon("palette")}<span>Personalizar</span></button><button type="button" class="afm-btn afm-ghost" data-act="connect">${icon("plug")}<span data-connect-label>Ativar recursos completos</span></button><button type="button" class="afm-btn afm-ghost" data-act="disconnect" data-disconnect hidden title="Voltar ao modo nativo">${icon("x")}<span>Desconectar</span></button></span>
  </div>
  <div class="afm-bar">
    <button type="button" class="afm-btn afm-icon" data-act="up" title="Subir uma pasta (Backspace)">${icon("up")}</button>
    <button type="button" class="afm-btn afm-icon" data-act="refresh" title="Atualizar (F5)">${icon("refresh")}</button>
    <nav class="afm-crumbs" data-crumbs aria-label="Caminho"></nav>
    <label class="afm-search">${icon("search")}<input type="search" data-search placeholder="Filtrar nesta pasta…  ( / )" autocomplete="off"></label>
    <select class="afm-select" data-sortsel title="Ordenar por" aria-label="Ordenar por">
      <option value="name">Nome</option><option value="size">Tamanho</option><option value="modified">Modificado</option>
    </select>
    <button type="button" class="afm-btn afm-icon" data-act="sortdir" title="Inverter ordem">${icon("asc")}</button>
    <button type="button" class="afm-btn afm-icon" data-act="view" title="Alternar grade/lista" data-viewbtn></button>
    ${act("upload", "upload", "Enviar")}
    ${act("new", "folderPlus", "Nova pasta")}
    ${act("pick", "check", "Selecionar", 'data-pickbtn aria-pressed="false"')}
    ${act("trashbin", "trash", "Lixeira", "data-trashbtn hidden")}
    <input type="file" multiple hidden data-fileinput>
  </div>
  <div class="afm-pickbar" data-pickbar hidden>
    <span class="afm-pickcount" data-pickcount></span>
    ${act("pickall", "list", "Selecionar tudo")}${act("pickclear", "x", "Limpar seleção")}
    <span class="afm-pickgap"></span>
    ${act("copyto", "copy", "Copiar para…")}${act("moveto", "scissors", "Mover para…")}${act("tag", "tag", "Cor e etiqueta")}${act("delete", "trash", "Excluir")}
    ${act("pick", "check", "Concluir")}
  </div>
  <div class="afm-pickerbar" data-pickerbar hidden>
    <span class="afm-pickerlabel" data-pickerlabel></span>
    <button type="button" class="afm-btn" data-act="pickercancel">${icon("x")}<span>Cancelar</span></button>
    <button type="button" class="afm-btn afm-primary" data-act="pickerok" data-pickerok>${icon("check")}<span>Selecionar</span></button>
  </div>
  <div class="afm-notice" data-notice hidden><span><strong>Modo nativo:</strong> navegar, enviar, criar pasta e copiar já funcionam. Para <strong>excluir, renomear e mover</strong>, ative os recursos completos (serviço auxiliar).</span><button type="button" class="afm-btn" data-act="connect">${icon("plug")}<span>Ativar recursos completos</span></button></div>
  <div class="afm-body">
    <aside class="afm-side" data-side></aside>
    <main class="afm-main" data-drop data-main tabindex="-1"><div class="afm-content" data-content></div></main>
  </div>
  <footer class="afm-foot">
    <span class="afm-count" data-count></span>
    <span class="afm-actions">
      ${act("copy", "copy", "Copiar")}${act("cut", "scissors", "Mover")}${act("paste", "paste", "Colar")}
      ${act("rename", "pencil", "Renomear")}${act("tag", "tag", "Cor")}${act("download", "download", "Baixar")}${act("delete", "trash", "Excluir")}
    </span>
  </footer>
  <div class="afm-overlay" data-overlay hidden></div>
  <div class="afm-dropveil" data-veil hidden>${icon("upload")}<span>Solte para enviar</span></div>
</div>`;
    }

    /* ---- dados ---- */
    visible() {
      const q = this.s.search.toLocaleLowerCase();
      return sortItems(
        this.s.items.filter((i) => (!q || i.name.toLocaleLowerCase().includes(q)) && (!this.picker || i.dir || this.pickerAccepts(i.name))),
        this.s.sortKey,
        this.s.sortDir,
      );
    }
    get $() {
      return this.element?.querySelector(".afm-shell");
    }
    q(sel) {
      return this.$?.querySelector(sel) ?? null;
    }
    byPath(path) {
      return this.s.items.find((i) => i.path === path);
    }
    selectedItems() {
      return [...this.s.sel].map((p) => this.byPath(p)).filter(Boolean);
    }
    baseUrl(path) {
      return publicUrl(this.s.publicBase, path, location.origin);
    }
    fpath(path) {
      return foundryPath(this.s.publicBase, path, safe(() => game.data.options.routePrefix, ""));
    }

    async go(path = this.s.path) {
      if (!isGM() && !viewRoots().length) {
        // jogador sem ficha/pasta liberada: nada para mostrar até o mestre liberar
        Object.assign(this.s, { path: "", items: [], sel: new Set(), connected: true, error: "", noFolder: true, loading: false });
        return this.drawAll();
      }
      this.s.noFolder = false;
      path = clampPath(path ?? "");
      const v = ++this.s.ver;
      this.s.loading = true;
      this.drawStatus();
      try {
        await ensurePlayerToken();
        const data = await this.list(path);
        if (v !== this.s.ver) return;
        this.s.mode = hasService() ? "service" : "native";
        this.s.publicBase = typeof data.publicBase === "string" ? safe(() => validateEndpoint(data.publicBase, location.origin)) : null;
        this.s.serviceVersion = data.version ?? null;
        this.s.trash = !!data.trash; // o serviço move "excluir" para a lixeira
        this.s.path = data.path;
        this.s.items = data.items;
        this.s.connected = true;
        this.s.error = "";
        const keep = this.s.pendingSelect;
        this.s.pendingSelect = null;
        this.s.sel = new Set((keep ?? []).filter((p) => this.byPath(p)));
        this.s.anchor = [...this.s.sel][0] ?? null;
      } catch (e) {
        if (v !== this.s.ver) return;
        if (path && !atRoot(path) && (e.status === 404 || !hasService())) {
          this.s.loading = false;
          return this.go(parentPath(path)); // pasta sumiu: volta para o pai
        }
        this.s.connected = false;
        this.s.error = e.message;
        notify(e.message, "error");
      }
      this.s.loading = false;
      this.drawAll();
    }

    /** Lista pelo serviço (recursos completos) ou pela API nativa; se o serviço cair, volta ao nativo. */
    async list(path) {
      if (hasService()) {
        try {
          return await call("list", { path });
        } catch (e) {
          const unreachable = e.code === "network" || e.code === "badresponse";
          if (!isGM() && e.status === 403) return native.list(path); // fora da pasta liberada ao jogador: só o modo nativo
          if (!unreachable && e.status !== 401) throw e; // ex.: pasta inexistente
          session.down = true;
          if (e.status === 401) clearToken();
          notify(`${e.message} Usando o modo nativo.`, "warn");
        }
      }
      return native.list(path);
    }
    /** Operação de arquivo: serviço quando conectado; senão só o que a API nativa permite. */
    async op(action, args) {
      if (hasService()) return call(action, args);
      if (action === "mkdir") return native.mkdir(args.path);
      if (action === "copy") return native.copy(args.path, args.destination);
      throw Error(needsMsg());
    }

    /** Executa uma alteração: trava a interface, repete a listagem ao final. */
    async mutate(fn, { select = null } = {}) {
      if (this.s.busy) return;
      const folder = this.s.path;
      this.s.busy = true;
      ++this.s.ver;
      this.s.pendingSelect = select;
      this.drawBusy();
      try {
        return await fn();
      } catch (e) {
        notify(e.message, "error");
      } finally {
        this.s.busy = false;
        this.s.progress = "";
        await this.go(folder);
        this.drawBusy();
      }
    }
    async batch(paths, fn, verb) {
      const failures = [];
      const done = [];
      for (const p of paths) {
        try {
          await fn(p);
          done.push(p);
        } catch (e) {
          failures.push(`${nameOf(p)}: ${e.message}`);
        }
      }
      if (failures.length)
        notify(`${done.length}/${paths.length} item(ns) ${verb}. ${failures.join("; ")}`, "error");
      else if (paths.length > 1) notify(`${done.length} itens ${verb}.`);
      return { done, failures };
    }

    /* ---- desenho ---- */
    drawAll() {
      if (!this.$) return;
      this.drawTop();
      this.drawCrumbs();
      this.drawSide();
      this.drawContent();
      this.q("[data-main]").dataset.drop = this.s.path; // soltar na área vazia = pasta atual
      this.drawBusy();
      this.applyTheme();
    }
    drawTop() {
      const pill = this.q("[data-pill]");
      const full = hasService() && this.s.connected;
      pill.className = `afm-pill ${full ? "ok" : "native"}`;
      pill.textContent = full
        ? `● Recursos completos${this.s.serviceVersion ? ` · serviço v${this.s.serviceVersion}` : ""}`
        : "◐ Modo nativo";
      this.q("[data-connect-label]").textContent = hasService() ? "Reconectar" : "Ativar recursos completos";
      const gm = isGM();
      const picking = !!this.picker;
      this.q("[data-disconnect]").hidden = !hasService() || !gm;
      this.q('.afm-top [data-act="connect"]').hidden = !hasService() || !gm; // no modo nativo o botão fica no aviso
      this.q("[data-notice]").hidden = hasService() || !gm || picking;
      this.q("[data-trashbtn]").hidden = !(hasService() && this.s.trash && gm);
      this.q("[data-accessbtn]").hidden = !isRealGM() || picking;
      this.q("[data-pickbtn]").hidden = picking;
      this.q("[data-pickerbar]").hidden = !picking;
      this.q("[data-pickbar]").hidden = !this.s.pick || picking;
      this.$.classList.toggle("afm-picker", picking);
      this.$.classList.toggle("afm-player", !gm && !hasService()); // jogador sem a permissão de excluir/mover: esses botões somem
      this.$.classList.toggle("afm-picking", this.s.pick);
      this.q("[data-pickbtn]").setAttribute("aria-pressed", String(this.s.pick));
      const view = this.q("[data-viewbtn]");
      view.innerHTML = icon(this.s.view === "grid" ? "list" : "grid");
      this.q("[data-sortsel]").value = this.s.sortKey;
      this.q('[data-act="sortdir"]').innerHTML = icon(this.s.sortDir === "asc" ? "asc" : "desc");
    }
    /** Migalhas a partir da pasta do mundo (ou da Data, com a restrição desligada). */
    crumbList() {
      const r = rootOf(this.s.path);
      const all = breadcrumbs(this.s.path);
      const label = isGM() ? safe(() => game.world.title, "") || nameOf(r) : nameOf(r);
      return r ? [{ label, path: r }, ...all.filter((c) => c.path.startsWith(`${r}/`))] : all;
    }
    drawCrumbs() {
      this.q("[data-crumbs]").innerHTML = this.crumbList()
        .map(
          (c, i, a) =>
            `<button type="button" class="afm-crumb ${i === a.length - 1 ? "current" : ""}" data-go="${esc(c.path)}" data-drop="${esc(c.path)}">${i === 0 ? icon("home") : ""}${esc(c.label)}</button>${i < a.length - 1 ? `<span class="afm-sep">${icon("chevron")}</span>` : ""}`,
        )
        .join("");
    }
    drawSide() {
      const here = this.s.path;
      const isFav = this.s.favorites.includes(here);
      const folders = this.s.items.filter((i) => i.dir);
      this.q("[data-side]").innerHTML = `
        <div class="afm-sh">Explorador</div>
        ${viewRoots()
          .map((r) => `<button type="button" class="afm-sbtn ${here === r ? "active" : ""}" data-go="${esc(r)}" data-drop="${esc(r)}" title="${esc(r)}">${icon("home")}<span>${isGM() ? (r ? "Pasta do mundo" : "Pasta Data") : nameOf(r)}</span></button>`)
          .join("") || '<p class="afm-hint">Sem pasta liberada.</p>'}
        <div class="afm-sh">Favoritos</div>
        ${
          this.s.favorites
            .filter((f) => inRoot(f))
            .map(
              (f) =>
                `<div class="afm-fav"><button type="button" class="afm-sbtn ${here === f ? "active" : ""}" data-go="${esc(f)}" data-drop="${esc(f)}" title="${esc(f)}">${icon("star")}<span>${esc(nameOf(f))}</span></button><button type="button" class="afm-unfav" data-act="unfav" data-path="${esc(f)}" title="Remover dos favoritos">${icon("x")}</button></div>`,
            )
            .join("") || '<p class="afm-hint">Nenhum favorito ainda.</p>'
        }
        ${here ? `<button type="button" class="afm-sbtn afm-soft" data-act="favorite">${icon("star")}<span>${isFav ? "Remover favorito" : "Favoritar esta pasta"}</span></button>` : ""}
        <div class="afm-sh">Nesta pasta</div>
        ${
          folders
            .map(
              (f) =>
                `<button type="button" class="afm-sbtn ${tagHex(this.s.tags[f.path]) ? "afm-tagged" : ""}" ${tagHex(this.s.tags[f.path]) ? `style="--tag:${tagHex(this.s.tags[f.path])}"` : ""} data-go="${esc(f.path)}" data-drop="${esc(f.path)}" title="${esc(f.path)}">${icon("folder")}<span>${esc(f.name)}</span></button>`,
            )
            .join("") || '<p class="afm-hint">Sem subpastas.</p>'
        }`;
    }
    /** Re-render troca os itens (e o foco com eles): devolve o foco à área principal para os atalhos continuarem valendo. */
    #refocus(had) {
      if (had) this.q("[data-main]")?.focus({ preventScroll: true });
    }
    drawContent() {
      const box = this.q("[data-content]");
      const active = document.activeElement;
      const had = !active || active === document.body || this.$.contains(active);
      this.nodes.clear();
      if (!this.s.connected) {
        box.innerHTML = `<div class="afm-empty-state">
          <div class="afm-empty-art">${icon("plug")}</div>
          <h3>Não foi possível listar os arquivos</h3>
          <p>${esc(this.s.error || "Tente novamente.")}</p>
          <button type="button" class="afm-btn afm-primary" data-act="refresh">${icon("refresh")}<span>Tentar de novo</span></button></div>`;
        this.drawStatus();
        return this.#refocus(had);
      }
      const list = this.visible();
      const listView = this.s.view === "list";
      const head = listView
        ? `<div class="afm-lhead">${[["name", "Nome"], ["size", "Tamanho"], ["modified", "Modificado"]]
            .map(
              ([k, l]) =>
                `<button type="button" data-sort="${k}" class="${this.s.sortKey === k ? "on" : ""}">${l}${this.s.sortKey === k ? icon(this.s.sortDir === "asc" ? "asc" : "desc") : ""}</button>`,
            )
            .join("")}</div>`
        : "";
      box.innerHTML = `${head}<div class="afm-grid ${listView ? "afm-list" : ""}">${
        list.map((it) => this.#item(it)).join("") ||
        `<p class="afm-empty">${this.s.noFolder ? "O mestre ainda não liberou uma pasta para você. Ela é criada quando você tem uma ficha (actor); peça ao mestre se precisar de outra." : this.s.search ? "Nenhum item corresponde ao filtro." : "Esta pasta está vazia. Arraste arquivos para cá para enviar."}</p>`
      }</div>`;
      box.querySelectorAll("[data-item]").forEach((n) => this.nodes.set(n.dataset.item, n));
      this.drawStatus();
      this.#refocus(had);
    }
    #item(it) {
      const url = this.baseUrl(it.path);
      const thumb = !it.dir && url && fileKind(it.name) === "image" && it.size <= THUMB_MAX
        ? `${url}?m=${Date.parse(it.modified) || 0}` : null;
      const kind = it.dir ? "folder" : fileKind(it.name);
      const tag = this.s.tags[it.path];
      const hex = tagHex(tag);
      return `<div class="afm-item afm-k-${kind} ${hex ? "afm-tagged" : ""} ${this.s.sel.has(it.path) ? "selected" : ""}" ${hex ? `style="--tag:${hex}"` : ""} tabindex="0" draggable="true" data-item="${esc(it.path)}" data-dir="${it.dir ? 1 : 0}" ${it.dir ? `data-drop="${esc(it.path)}"` : ""} title="${esc(it.name)}">
        <div class="afm-art">${thumb ? `<img src="${esc(thumb)}" loading="lazy" decoding="async" alt="" draggable="false">` : icon(kindIcon(it))}</div>
        <div class="afm-name">${esc(it.name)}${tag?.l ? `<span class="afm-tagchip">${esc(tag.l)}</span>` : ""}</div>
        <div class="afm-size">${it.dir ? "—" : formatSize(it.size)}</div>
        <div class="afm-date">${formatDate(it.modified)}</div>
      </div>`;
    }
    drawSelection() {
      for (const [p, n] of this.nodes) n.classList.toggle("selected", this.s.sel.has(p));
      this.drawStatus();
      this.closeMenu();
    }
    drawStatus() {
      if (!this.$) return;
      const sel = this.selectedItems();
      const total = sel.filter((i) => !i.dir).reduce((a, i) => a + i.size, 0);
      const parts = [`${this.s.items.length} itens`];
      if (this.s.search) parts.push(`${this.visible().length} no filtro`);
      if (sel.length) parts.push(`${sel.length} selecionado(s)${total ? ` · ${formatSize(total)}` : ""}`);
      if (clipboard) parts.push(`${clipboard.paths.length} na área de transferência (${clipboard.mode === "copy" ? "copiar" : "mover"})`);
      if (this.s.progress) parts.push(this.s.progress);
      else if (this.s.loading) parts.push("carregando…");
      this.q("[data-count]").textContent = parts.join(" · ");
      const dis = (a, v) => {
        for (const b of this.$.querySelectorAll(`.afm-foot [data-act="${a}"], .afm-pickbar [data-act="${a}"]`))
          b.disabled = v || this.s.busy || !this.s.connected;
      };
      const svc = hasService();
      this.q("[data-pickcount]").textContent = sel.length ? `${sel.length} selecionado(s)${total ? ` · ${formatSize(total)}` : ""}` : "Nenhum item selecionado";
      dis("copyto", !sel.length);
      dis("moveto", !sel.length || !svc || sel.some((i) => i.locked));
      {
        const one = sel.length === 1 ? sel[0] : null;
        const folderMode = this.picker?.type === "folder";
        const ok = this.q("[data-pickerok]");
        if (ok) ok.disabled = !this.picker || !this.s.connected || this.s.busy || (!folderMode && !(one && !one.dir && this.pickerAccepts(one.name)));
        const label = this.q("[data-pickerlabel]");
        if (label)
          label.textContent = folderMode
            ? `Pasta: ${one?.dir ? one.path : this.s.path || "Data"}`
            : one && !one.dir ? one.name : "Selecione um arquivo (clique duas vezes para escolher)";
      }
      dis("pickall", !this.visible().length);
      dis("pickclear", !sel.length);
      dis("copy", !sel.length);
      const locked = sel.some((i) => i.locked); // pasta protegida pelo serviço (ex.: modules)
      dis("cut", !sel.length || !svc || locked);
      dis("paste", !clipboard);
      dis("rename", sel.length !== 1 || !svc || locked);
      dis("tag", !sel.length);
      dis("download", !sel.some((i) => !i.dir));
      dis("delete", !sel.length || !svc || locked);
      for (const a of NEEDS_SERVICE) {
        const b = this.q(`.afm-foot [data-act="${a}"]`);
        if (!b) continue;
        b.dataset.t ??= b.title;
        b.title = svc ? b.dataset.t : `${b.dataset.t} — requer o serviço auxiliar`;
      }
      for (const a of ["new", "upload", "up", "refresh"]) {
        const b = this.q(`.afm-bar [data-act="${a}"]`);
        if (b) b.disabled = this.s.busy || !this.s.connected || (a === "up" && atRoot(this.s.path));
      }
    }
    drawBusy() {
      const o = this.q("[data-overlay]");
      if (!o) return;
      o.hidden = !this.s.busy;
      o.innerHTML = this.s.busy ? `<span class="afm-spin"></span><span>${esc(this.s.progress || "Trabalhando…")}</span>` : "";
      this.$.setAttribute("aria-busy", String(this.s.busy));
      this.drawStatus();
    }

    /* ---- eventos (delegação, ligados uma vez) ---- */
    #bind(root) {
      const on = (type, fn, opts) => root.addEventListener(type, fn, opts);
      on("click", (e) => this.#onClick(e));
      on("dblclick", (e) => {
        const n = e.target.closest("[data-item]");
        if (n && !this.s.busy) this.open(this.byPath(n.dataset.item));
      });
      on("contextmenu", (e) => {
        if (!this.s.connected) return;
        e.preventDefault();
        if (this.s.busy) return;
        const n = e.target.closest("[data-item]");
        if (n) {
          if (!this.s.sel.has(n.dataset.item)) {
            this.s.sel = new Set([n.dataset.item]);
            this.s.anchor = n.dataset.item;
            this.drawSelection();
          }
          this.showMenu(e.clientX, e.clientY, "item");
        } else if (e.target.closest("[data-main]")) this.showMenu(e.clientX, e.clientY, "empty");
      });
      on("input", (e) => {
        if (e.target.matches("[data-search]")) {
          this.s.search = e.target.value;
          this.drawContent();
        }
      });
      on("change", (e) => {
        if (e.target.matches("[data-sortsel]")) {
          this.s.sortKey = e.target.value;
          this.drawContent();
        } else if (e.target.matches("[data-fileinput]")) {
          const files = [...e.target.files];
          e.target.value = "";
          if (files.length) this.upload(files, this.s.path);
        }
      });
      on("keydown", (e) => this.#onKey(e));
      on("error", (e) => {
        // miniatura quebrada: volta para o ícone
        if (e.target.tagName === "IMG" && e.target.closest(".afm-art")) {
          const it = this.byPath(e.target.closest("[data-item]")?.dataset.item);
          if (it) e.target.closest(".afm-art").innerHTML = icon(kindIcon(it));
        }
      }, true);
      // arrastar/soltar
      on("dragstart", (e) => {
        const n = e.target.closest?.("[data-item]");
        if (!n || this.s.busy) return e.preventDefault();
        if (!this.s.sel.has(n.dataset.item)) {
          this.s.sel = new Set([n.dataset.item]);
          this.drawSelection();
        }
        e.dataTransfer.setData("application/x-afm-paths", JSON.stringify([...this.s.sel]));
        e.dataTransfer.effectAllowed = "copyMove";
      });
      on("dragover", (e) => {
        const t = e.target.closest?.("[data-drop]");
        if (!t || this.s.busy || !this.s.connected) return;
        const internal = e.dataTransfer.types.includes("application/x-afm-paths");
        const external = e.dataTransfer.types.includes("Files");
        if (!internal && !external) return;
        e.preventDefault();
        e.dataTransfer.dropEffect = internal ? (e.ctrlKey ? "copy" : "move") : "copy";
        this.#dropMark(t);
        this.q("[data-veil]").hidden = !(external && t.matches("[data-main]"));
      });
      on("dragleave", (e) => {
        if (!root.contains(e.relatedTarget)) this.#dropMark(null);
      });
      on("dragend", () => this.#dropMark(null));
      on("drop", (e) => {
        const t = e.target.closest?.("[data-drop]");
        this.#dropMark(null);
        if (!t || this.s.busy) return;
        e.preventDefault();
        const dest = t.dataset.drop;
        const raw = e.dataTransfer.getData("application/x-afm-paths");
        if (raw) {
          const paths = safe(() => JSON.parse(raw), []).filter((p) => typeof p === "string");
          this.transfer(paths, dest, e.ctrlKey ? "copy" : "move");
        } else if (e.dataTransfer.files.length) this.upload([...e.dataTransfer.files], dest);
      });
    }
    #dropMark(target) {
      this.$?.querySelectorAll(".afm-drop").forEach((n) => n !== target && n.classList.remove("afm-drop"));
      target?.classList.add("afm-drop");
      if (!target) this.q("[data-veil]").hidden = true;
    }
    #onClick(e) {
      const t = e.target;
      const act = t.closest("[data-act]");
      if (act && !act.disabled) return this.act(act.dataset.act, act.dataset);
      const go = t.closest("[data-go]");
      if (go) return this.s.busy ? null : this.go(go.dataset.go);
      const sort = t.closest("[data-sort]");
      if (sort) {
        const k = sort.dataset.sort;
        if (this.s.sortKey === k) this.s.sortDir = this.s.sortDir === "asc" ? "desc" : "asc";
        else Object.assign(this.s, { sortKey: k, sortDir: "asc" });
        return this.drawAll();
      }
      const ov = t.closest("[data-pv]");
      if (ov) return this.preview(ov.dataset.pv);
      if (t.closest(".afm-preview") && !t.closest(".afm-pv-stage, .afm-pv-bar")) return this.closePreview();
      const n = t.closest("[data-item]");
      if (this.s.busy || !this.s.connected) return;
      if (!n) {
        if (t.closest("[data-main]") && this.s.sel.size) {
          this.s.sel.clear();
          this.drawSelection();
        }
        return;
      }
      const p = n.dataset.item;
      if (this.picker) {
        this.s.sel = new Set([p]); // seletor: um item por vez
        this.s.anchor = p;
      } else if (e.shiftKey && this.s.anchor)
        this.s.sel = new Set(selectRange(this.visible().map((i) => i.path), this.s.anchor, p));
      else if (e.ctrlKey || e.metaKey || this.s.pick) {
        this.s.sel.has(p) ? this.s.sel.delete(p) : this.s.sel.add(p);
        this.s.anchor = p;
      } else {
        this.s.sel = new Set([p]);
        this.s.anchor = p;
      }
      this.drawSelection();
    }
    #cols() {
      if (this.s.view === "list") return 1;
      const nodes = [...this.nodes.values()];
      if (!nodes.length) return 1;
      const top = nodes[0].offsetTop;
      return Math.max(1, nodes.filter((n) => n.offsetTop === top).length);
    }
    #move(delta, extend) {
      const order = this.visible().map((i) => i.path);
      if (!order.length) return;
      const cur = order.indexOf([...this.s.sel].at(-1) ?? this.s.anchor);
      const next = order[Math.max(0, Math.min(order.length - 1, (cur < 0 ? (delta > 0 ? -1 : order.length) : cur) + delta))];
      if (extend && this.s.anchor) this.s.sel = new Set(selectRange(order, this.s.anchor, next));
      else {
        this.s.sel = new Set([next]);
        this.s.anchor = next;
      }
      this.drawSelection();
      const n = this.nodes.get(next);
      n?.focus({ preventScroll: true });
      n?.scrollIntoView({ block: "nearest" });
    }
    #onKey(e) {
      // Tudo que tratamos aqui NÃO pode chegar nos atalhos do Foundry (ex.: Delete apagaria objetos da cena).
      if (e.target.closest("input, textarea, select")) {
        if (e.key === "Escape" && e.target.matches("[data-search]")) {
          e.target.value = "";
          this.s.search = "";
          this.drawContent();
          e.target.blur();
          e.stopPropagation();
        }
        e.stopPropagation();
        return;
      }
      const mod = e.ctrlKey || e.metaKey;
      const k = e.key;
      let handled = true;
      if (this.s.preview) {
        if (k === "Escape") this.closePreview();
        else if (k === "ArrowRight") this.preview(null, 1);
        else if (k === "ArrowLeft") this.preview(null, -1);
        else handled = false;
      } else if (this.s.busy || !this.s.connected) handled = k !== "Escape" ? false : (this.closeMenu(), true);
      else if (mod && k.toLowerCase() === "a") {
        this.s.sel = new Set(this.visible().map((i) => i.path));
        this.drawSelection();
      } else if (mod && k.toLowerCase() === "c") this.act("copy");
      else if (mod && k.toLowerCase() === "x") this.act("cut");
      else if (mod && k.toLowerCase() === "v") this.act("paste");
      else if (mod && e.shiftKey && k.toLowerCase() === "n") this.act("new");
      else if (k === "Delete") this.act("delete");
      else if (k === "F2") this.act("rename");
      else if (k === "F5") this.act("refresh");
      else if (k === "Enter") {
        const items = this.selectedItems();
        if (items.length === 1) this.open(items[0]);
      } else if (k === "Backspace" || (e.altKey && k === "ArrowUp")) this.act("up");
      else if (k === "ArrowRight") this.#move(1, e.shiftKey);
      else if (k === "ArrowLeft") this.#move(-1, e.shiftKey);
      else if (k === "ArrowDown") this.#move(this.#cols(), e.shiftKey);
      else if (k === "ArrowUp") this.#move(-this.#cols(), e.shiftKey);
      else if (k === "/" || (mod && k.toLowerCase() === "f")) this.q("[data-search]")?.focus();
      else if (k === "Escape") {
        this.closeMenu();
        if (this.s.sel.size) {
          this.s.sel.clear();
          this.drawSelection();
        }
      } else handled = false;
      if (handled) {
        e.preventDefault();
        e.stopPropagation();
      }
    }

    /* ---- ações ---- */
    async act(a, data = {}) {
      this.closeMenu();
      try {
        if (!isGM() && ["connect", "disconnect", "trashbin", "access"].includes(a)) return;
        if (a === "access" && !isRealGM()) return notify("Só o GM pode alterar as permissões do Wondryx.", "warn");
        if (a === "pickercancel") return void (await this.close());
        if (a === "connect") return await this.connect();
        if (a === "access") return await openAccessDialog();
        if (this.s.busy) return;
        if (NEEDS_SERVICE.has(a) && !hasService()) return notify(needsMsg(), "warn");
        const sel = this.selectedItems();
        if (NEEDS_SERVICE.has(a) && sel.some((i) => i.locked)) return notify("Item protegido: pastas como modules, sistemas, mundos e o banco do mundo não podem ser alteradas aqui.", "warn");
        switch (a) {
          case "disconnect":
            clearToken();
            session.down = false;
            notify("Voltou ao modo nativo.");
            return await this.go();
          case "up":
            return this.s.path && !atRoot(this.s.path) ? await this.go(parentPath(this.s.path)) : null;
          case "refresh":
            return await this.go();
          case "view":
            this.s.view = this.s.view === "grid" ? "list" : "grid";
            safe(() => local()?.setItem("afm-view", this.s.view));
            return this.drawAll();
          case "sortdir":
            this.s.sortDir = this.s.sortDir === "asc" ? "desc" : "asc";
            return this.drawAll();
          case "favorite":
            return this.toggleFavorite(this.s.path);
          case "unfav":
            return this.toggleFavorite(data.path);
          case "upload":
            return this.q("[data-fileinput]").click();
          case "new": {
            const raw = await askText({ title: "Nova pasta", label: "Nome da nova pasta", value: "Nova pasta", ok: "Criar" });
            if (raw === null || raw === undefined) return;
            const name = validateName(raw);
            if (this.s.items.some((i) => i.name === name)) throw Error(`Já existe um item chamado "${name}" nesta pasta.`);
            const path = joinPath(this.s.path, name);
            return await this.mutate(() => this.op("mkdir", { path }), { select: [path] });
          }
          case "copy":
          case "cut":
            if (!sel.length) return notify("Selecione arquivos ou pastas.", "warn");
            clipboard = { mode: a === "copy" ? "copy" : "cut", paths: sel.map((i) => i.path) };
            this.drawStatus();
            return notify(`${sel.length} item(ns) ${a === "copy" ? "copiado(s)" : "marcado(s) para mover"}. Abra a pasta de destino e use Colar.`);
          case "paste": {
            if (!clipboard) return notify("Nada para colar.", "warn");
            // pasta selecionada = destino; senão a pasta atual
            const target = sel.length === 1 && sel[0].dir && !clipboard.paths.includes(sel[0].path) ? sel[0].path : this.s.path;
            return await this.transfer([...clipboard.paths], target, clipboard.mode === "copy" ? "copy" : "move", true);
          }
          case "rename": {
            if (sel.length !== 1) return notify("Selecione exatamente um item.", "warn");
            const item = sel[0];
            const raw = await askText({ title: "Renomear", label: `Novo nome para "${item.name}"`, value: item.name, ok: "Renomear" });
            if (raw === null || raw === undefined) return;
            const name = validateName(raw);
            if (name === item.name) return;
            if (this.s.items.some((i) => i.name === name)) throw Error(`Já existe um item chamado "${name}" nesta pasta.`);
            const destination = joinPath(parentPath(item.path), name);
            return await this.mutate(() => call("rename", { path: item.path, destination }), { select: [destination] });
          }
          case "pickerok":
            return await this.acceptPicker();
          case "trashbin":
            return await this.openTrash();
          case "tag":
            if (!sel.length) return notify("Selecione arquivos ou pastas.", "warn");
            return await this.tagDialog(sel);
          case "theme":
            return await this.themeDialog();
          case "pick":
            this.s.pick = !this.s.pick;
            return this.drawAll();
          case "pickall":
            this.s.sel = new Set(this.visible().filter((i) => !i.locked).map((i) => i.path)); // itens protegidos ficam de fora
            return this.drawSelection();
          case "pickclear":
            this.s.sel.clear();
            return this.drawSelection();
          case "copyto":
          case "moveto": {
            if (!sel.length) return notify("Selecione arquivos ou pastas.", "warn");
            const mode = a === "copyto" ? "copy" : "move";
            if (mode === "move" && sel.some((i) => i.locked)) return notify("Há itens protegidos na seleção; eles não podem ser movidos.", "warn");
            const folder = await this.chooseFolder(mode === "copy" ? "Copiar para…" : "Mover para…", this.s.path);
            if (folder === null) return;
            return await this.transfer(sel.map((i) => i.path), folder, mode);
          }
          case "download":
            return this.download(sel.filter((i) => !i.dir));
          case "delete":
            return await this.remove(sel);
          case "open":
            return this.open(sel[0]);
          case "copypath": {
            const p = this.fpath(sel[0]?.path ?? this.s.path);
            if (p === null) return notify("Configure AFM_PUBLIC_BASE no serviço para obter o caminho do Foundry.", "warn");
            await navigator.clipboard.writeText(p);
            return notify(`Caminho copiado: ${p}`);
          }
          case "pastehere":
            return await this.transfer([...clipboard.paths], this.s.path, clipboard.mode === "copy" ? "copy" : "move", true);
        }
      } catch (e) {
        notify(e.message, "error");
      }
    }

    async connect() {
      const r = await askConnect();
      if (!r) return;
      const endpoint = validateEndpoint(r.endpoint, location.origin);
      if (new TextEncoder().encode(r.token).length < 32) throw Error("O token precisa de pelo menos 32 bytes.");
      const before = { ...session };
      Object.assign(session, { endpoint, token: r.token, down: false });
      try {
        await call("list", { path: "" }); // só ativa se o serviço realmente responder
      } catch (e) {
        Object.assign(session, before); // continua no modo anterior
        throw e;
      }
      safe(() => local()?.setItem("afm-endpoint", endpoint));
      safe(() => tab()?.removeItem("afm-token"));
      safe(() => (r.remember ? local()?.setItem("afm-gmtoken", r.token) : local()?.removeItem("afm-gmtoken")));
      this.s.error = "";
      notify("Recursos completos ativados.");
      grantAll(); // atende pedidos de jogadores que esperavam o mestre
      await this.go("");
    }
    toggleFavorite(path) {
      const f = this.s.favorites;
      this.s.favorites = f.includes(path) ? f.filter((x) => x !== path) : [...f, path].slice(0, 100);
      try {
        local().setItem("afm-favorites", JSON.stringify(this.s.favorites));
      } catch {
        notify("Favoritos valem apenas nesta página: armazenamento local indisponível.", "warn");
      }
      this.drawSide();
    }
    open(item) {
      if (!item) return;
      if (item.dir) return this.go(item.path);
      if (this.picker) return this.pickerAccepts(item.name) ? this.acceptPicker(item) : notify("Este tipo de arquivo não serve para este campo.", "warn");
      if (this.s.publicBase === null)
        return notify("Para abrir arquivos, configure AFM_PUBLIC_BASE no serviço com a URL pública da pasta gerenciada.", "warn");
      if (isPreviewable(item.name)) return this.preview(item.path);
      window.open(this.baseUrl(item.path), "_blank", "noopener");
    }
    download(files) {
      if (!files.length) return notify("Selecione ao menos um arquivo (pastas não podem ser baixadas).", "warn");
      if (this.s.publicBase === null) return notify("Configure AFM_PUBLIC_BASE no serviço para baixar arquivos.", "warn");
      files.forEach((f, i) =>
        setTimeout(() => {
          const a = document.createElement("a");
          a.href = this.baseUrl(f.path);
          a.download = f.name;
          a.rel = "noopener";
          document.body.appendChild(a);
          a.click();
          a.remove();
        }, i * 250),
      );
    }

    /** Copiar/mover itens para uma pasta. mode: copy | move. */
    async transfer(paths, folder, mode, fromClipboard = false) {
      if (!inRoot(folder) || !paths.every(inRoot)) return notify(isGM() ? "Só dá para mexer nos arquivos do mundo ativo." : "Só dá para mexer nas suas pastas.", "warn");
      if (mode === "move" && !hasService()) return notify(`${needsMsg()} Segure Ctrl ao arrastar para copiar.`, "warn");
      paths = paths.filter((p) => !(folder === p || folder.startsWith(`${p}/`))); // pasta dentro dela mesma
      if (mode === "move") paths = paths.filter((p) => parentPath(p) !== folder); // já está lá
      if (!paths.length) return notify(mode === "move" ? "Os itens já estão nessa pasta." : "Nada para copiar aqui.", "warn");
      const taken = folder === this.s.path ? new Set(this.s.items.map((i) => i.name)) : new Set();
      const verb = mode === "copy" ? "copiado(s)" : "movido(s)";
      await this.mutate(async () => {
        const { done } = await this.batch(
          paths,
          (p) => {
            let name = nameOf(p);
            if (mode === "copy" && (parentPath(p) === folder || taken.has(name))) {
              name = uniqueName(name, taken);
              taken.add(name);
            }
            return this.op(mode === "copy" ? "copy" : "move", { path: p, destination: joinPath(folder, name) });
          },
          verb,
        );
        if (fromClipboard && mode === "move") {
          const left = clipboard.paths.filter((p) => !done.includes(p));
          clipboard = left.length ? { mode: "cut", paths: left } : null;
        }
      });
    }

    /* ---- cores/etiquetas e personalização (guardadas no navegador) ---- */
    #persist(key, value) {
      try {
        local().setItem(key, JSON.stringify(value));
      } catch {
        notify("Não foi possível salvar: armazenamento local indisponível. Vale só para esta página.", "warn");
      }
    }
    async tagDialog(items) {
      const D = DialogV2();
      if (!D) return notify("Esta versão do Foundry não tem DialogV2.", "warn");
      const paths = items.map((i) => i.path);
      const first = items.length === 1 ? this.s.tags[paths[0]] : null;
      const swatches = TAG_COLORS.map(
        (c) => `<label class="afm-swatch" title="${c.name}" style="--sw:${c.hex}"><input type="radio" name="color" value="${c.id}" ${first?.c === c.id ? "checked" : ""}><span></span><em>${c.name}</em></label>`,
      ).join("");
      const r = await D.wait({
        classes: ["afm-popup"],
        window: { title: "Cor e etiqueta", icon: "fa-solid fa-tag" },
        position: { width: 460 },
        content: `<div class="afm-dialog afm-tagdlg">
          <p>${items.length === 1 ? `<strong>${esc(items[0].name)}</strong>` : `<strong>${items.length}</strong> itens selecionados`}</p>
          <div class="afm-swatches" role="radiogroup" aria-label="Cor">${swatches}</div>
          <label>Etiqueta (opcional)<input type="text" name="label" maxlength="24" value="${esc(first?.l ?? "")}" placeholder="Ex.: Mapas, Música, Rascunho" autocomplete="off"></label>
          <p class="afm-hint">Cores e etiquetas servem só para organizar e ficam salvas neste navegador.</p>
        </div>`,
        buttons: [
          {
            action: "save",
            label: "Aplicar",
            icon: "fa-solid fa-check",
            default: true,
            callback: (event, button) => {
              const root = button.closest(".application");
              return { color: root.querySelector("input[name=color]:checked")?.value ?? "", label: root.querySelector("input[name=label]").value };
            },
          },
          { action: "clear", label: "Remover cor", icon: "fa-solid fa-eraser", callback: () => ({ clear: true }) },
          { action: "cancel", label: "Cancelar", icon: "fa-solid fa-xmark" },
        ],
        rejectClose: false,
        modal: true,
      });
      if (!r || typeof r !== "object") return;
      const tags = { ...this.s.tags };
      const next = parseTags(JSON.stringify({ x: { c: r.color, l: r.label } })).x; // mesma validação do carregamento
      for (const p of paths) {
        if (r.clear || !next) delete tags[p];
        else tags[p] = { ...next };
      }
      this.s.tags = tags;
      this.#persist("afm-tags", tags);
      this.drawSide();
      this.drawContent();
    }

    /** Aplica o tema (imagem de fundo desfocada + degradê) na janela; usado também na prévia ao vivo. */
    applyTheme(t = this.s.theme) {
      const shell = this.$;
      if (!shell) return;
      const url = themeImageUrl(t.img);
      shell.classList.toggle("afm-has-bg", !!url);
      const img = this.q("[data-bg-img]");
      if (img) img.style.backgroundImage = url ? `url("${url}")` : "";
      shell.style.setProperty("--afm-blur", `${t.blur}px`);
      shell.style.setProperty("--afm-bg-op", String(t.opacity / 100));
      shell.style.setProperty("--afm-grad", String(t.grad / 100));
    }
    async themeDialog() {
      const D = DialogV2();
      if (!D) return notify("Esta versão do Foundry não tem DialogV2.", "warn");
      const app = this;
      const draft = { ...this.s.theme };
      const one = this.selectedItems().length === 1 ? this.selectedItems()[0] : null;
      const canUseSel = one && !one.dir && fileKind(one.name) === "image";
      const slider = (name, label, min, max, unit) =>
        `<label class="afm-range">${label}<output data-out="${name}">${draft[name]}${unit}</output><input type="range" name="${name}" min="${min}" max="${max}" value="${draft[name]}" data-unit="${unit}"></label>`;
      const r = await D.wait({
        classes: ["afm-popup"],
        window: { title: "Personalizar", icon: "fa-solid fa-palette" },
        position: { width: 500 },
        content: `<div class="afm-dialog afm-themedlg">
          <p>Escolha uma imagem de fundo para o gerenciador. Ela fica desfocada, com opacidade alta e um degradê para manter a leitura.</p>
          <label>Imagem de fundo
            <span class="afm-row"><input type="text" name="img" value="${esc(draft.img)}" placeholder="worlds/meu-mundo/fundo.webp ou https://…" autocomplete="off" spellcheck="false">
            <button type="button" class="afm-pbtn" data-pickimg>Escolher…</button></span></label>
          ${canUseSel ? `<button type="button" class="afm-pbtn" data-usesel>Usar a imagem selecionada (${esc(one.name)})</button>` : ""}
          ${slider("blur", "Desfoque", 0, 40, "px")}
          ${slider("opacity", "Opacidade da imagem", 20, 100, "%")}
          ${slider("grad", "Intensidade do degradê", 0, 100, "%")}
        </div>`,
        buttons: [
          { action: "save", label: "Salvar", icon: "fa-solid fa-check", default: true, callback: () => ({ save: true }) },
          { action: "reset", label: "Remover fundo", icon: "fa-solid fa-eraser", callback: () => ({ reset: true }) },
          { action: "cancel", label: "Cancelar", icon: "fa-solid fa-xmark" },
        ],
        render: (event, dlg) => {
          const root = dlg.element;
          if (root.dataset.bound) return;
          root.dataset.bound = "1";
          const live = () => {
            const v = parseTheme(JSON.stringify(draft));
            if (v.img !== draft.img.trim()) return; // imagem inválida: não mexe na prévia
            app.applyTheme(v);
          };
          const setImg = (path) => {
            draft.img = path;
            root.querySelector("input[name=img]").value = path;
            live();
          };
          root.addEventListener("input", (e) => {
            const t = e.target;
            if (t.name === "img") draft.img = t.value;
            else if (t.type === "range") {
              draft[t.name] = Number(t.value);
              root.querySelector(`[data-out="${t.name}"]`).textContent = `${t.value}${t.dataset.unit}`;
            } else return;
            live();
          });
          root.addEventListener("click", (e) => {
            if (e.target.closest("[data-usesel]")) return setImg(app.fpath(one.path) ?? one.path);
            if (!e.target.closest("[data-pickimg]")) return;
            const FP = foundry.applications?.apps?.FilePicker?.implementation ?? globalThis.FilePicker?.implementation ?? globalThis.FilePicker;
            if (!FP) return notify("FilePicker do Foundry indisponível nesta versão.", "error");
            new FP({ type: "image", current: draft.img, callback: (path) => setImg(path) }).render(true);
          });
        },
        rejectClose: false,
        modal: false, // o FilePicker do Foundry precisa ficar clicável por cima,
      });
      if (r && typeof r === "object" && r.save) {
        this.s.theme = parseTheme(JSON.stringify(draft));
        this.#persist("afm-theme", this.s.theme);
      } else if (r && typeof r === "object" && r.reset) {
        this.s.theme = { ...THEME_DEFAULTS };
        this.#persist("afm-theme", this.s.theme);
      }
      this.applyTheme(); // cancelar/fechar volta ao tema salvo
    }

    /* ---- modo seletor (substitui o seletor de arquivos do Foundry) ---- */
    pickerAccepts(name) {
      const t = this.picker?.type ?? "any";
      if (t === "any") return true;
      const groups = { image: ["IMAGE"], imagevideo: ["IMAGE", "VIDEO"], texture: ["IMAGE", "VIDEO"], audio: ["AUDIO"], video: ["VIDEO"], text: ["TEXT"], font: ["FONT"], graphics: ["GRAPHICS"] }[t] ?? [];
      const ext = String(name).split(".").pop().toLowerCase();
      return groups.some((g) => ext in (CONST[`${g}_FILE_EXTENSIONS`] ?? {}));
    }
    /** Entrega a escolha como o seletor original: campo + evento change + callback, e fecha. */
    async acceptPicker(item = null) {
      const fp = this.picker;
      if (!fp) return;
      const sel = item ?? (this.selectedItems().length === 1 ? this.selectedItems()[0] : null);
      let path;
      let dir;
      if (fp.type === "folder") {
        path = dir = sel?.dir ? sel.path : this.s.path;
      } else {
        if (!sel || sel.dir || !this.pickerAccepts(sel.name)) return notify("Selecione um arquivo.", "warn");
        path = sel.path.split("/").map(encodeURIComponent).join("/");
        dir = parentPath(sel.path);
      }
      safe(() => {
        FP().LAST_BROWSED_DIRECTORY = dir;
      });
      this.picker = null; // evita escolher duas vezes
      if (fp.field) {
        fp.field.value = path;
        fp.field.dispatchEvent(new Event("change", { bubbles: true, cancelable: true }));
      }
      if (fp.callback) fp.callback(path, fp.instance);
      await this.close();
    }

    /** Escolhe a pasta de destino navegando pelas subpastas. Devolve o caminho ("" = Data) ou null se cancelar. */
    async chooseFolder(title, start = "") {
      const D = DialogV2();
      if (!D) return window.prompt("Pasta de destino (caminho dentro de Data):", start);
      const app = this;
      const state = { path: clampPath(start) };
      const draw = async (root) => {
        const box = root.querySelector("[data-fp-list]");
        const crumbs = root.querySelector("[data-fp-path]");
        crumbs.textContent = state.path ? `Data / ${state.path.split("/").join(" / ")}` : "Data";
        box.innerHTML = '<p class="afm-muted">Carregando…</p>';
        try {
          const data = await app.list(state.path);
          const dirs = data.items.filter((i) => i.dir && !(hasService() && app.s.trash && !state.path && i.name === "_lixeira"));
          box.innerHTML =
            (state.path && !atRoot(state.path) ? `<button type="button" class="afm-fp-row" data-fp-go="${esc(parentPath(state.path))}">${icon("up")}<span>.. (subir uma pasta)</span></button>` : "") +
            (dirs.map((d) => `<button type="button" class="afm-fp-row" data-fp-go="${esc(d.path)}">${icon("folder")}<span>${esc(d.name)}</span></button>`).join("") ||
              '<p class="afm-muted">Sem subpastas aqui.</p>');
        } catch (e) {
          box.innerHTML = `<p class="afm-warn">${esc(e.message)}</p>`;
        }
      };
      const result = await D.wait({
        classes: ["afm-popup"],
        window: { title, icon: "fa-solid fa-folder-open" },
        position: { width: 520 },
        content: `<div class="afm-dialog afm-fp"><p class="afm-fp-path" data-fp-path></p><div class="afm-fp-list" data-fp-list></div></div>`,
        buttons: [
          { action: "choose", label: "Escolher esta pasta", default: true, callback: () => ({ folder: state.path }) },
          { action: "cancel", label: "Cancelar" },
        ],
        render: (event, dlg) => {
          const root = dlg.element;
          if (!root.dataset.bound) {
            root.dataset.bound = "1";
            root.addEventListener("click", (e) => {
              const row = e.target.closest("[data-fp-go]");
              if (!row) return;
              state.path = row.dataset.fpGo;
              draw(root);
            });
          }
          draw(root);
        },
        rejectClose: false,
        modal: true,
      });
      return result && typeof result === "object" ? result.folder : null;
    }

    /** Janela da lixeira: restaurar, excluir de vez ou esvaziar. Só existe com o serviço conectado. */
    async openTrash() {
      const D = DialogV2();
      if (!D) return notify("Esta versão do Foundry não tem DialogV2.", "warn");
      const app = this;
      let shownIds = [];
      const draw = async (root) => {
        const box = root.querySelector("[data-trash-list]");
        box.innerHTML = '<p class="afm-muted">Carregando…</p>';
        let data;
        try {
          data = await call("trash");
        } catch (e) {
          box.innerHTML = `<p class="afm-warn">${esc(e.message)}</p>`;
          return;
        }
        data.items = data.items.filter((i) => (i.original ? inRoot(i.original) : !restricted())); // só o que veio das pastas visíveis
        shownIds = data.items.map((i) => i.id);
        root.querySelector("[data-trash-empty]").disabled = !data.items.length;
        box.innerHTML = data.items.length
          ? `<table class="afm-trash-table"><thead><tr><th>Item</th><th>Origem</th><th>Excluído em</th><th></th></tr></thead><tbody>${data.items
              .map(
                (i) => `<tr><td>${icon(i.dir ? "folder" : "file")} ${esc(i.name ?? i.id)}${i.size != null ? ` <small>${esc(formatSize(i.size))}</small>` : ""}</td>
                <td><small>${esc(i.original ?? "—")}</small></td><td><small>${i.deletedAt ? esc(formatDate(i.deletedAt)) : "—"}</small></td>
                <td class="afm-trash-actions"><button type="button" class="afm-btn" data-restore="${esc(i.id)}" ${i.original ? "" : "disabled"}>Restaurar</button>
                <button type="button" class="afm-btn afm-danger" data-purge="${esc(i.id)}" data-name="${esc(i.name ?? i.id)}">Excluir de vez</button></td></tr>`,
              )
              .join("")}</tbody></table>`
          : '<p class="afm-muted">A lixeira está vazia.</p>';
      };
      const bind = (root) => {
        if (root.dataset.bound) return;
        root.dataset.bound = "1";
        draw(root);
        root.addEventListener("click", async (e) => {
          const button = e.target.closest("button");
          if (!button || button.disabled) return;
          try {
            if (button.dataset.restore) {
              await call("restore", { id: button.dataset.restore });
              notify("Item restaurado para o local original.");
            } else if (button.dataset.purge) {
              const sure = await askConfirm({
                title: "Excluir de vez",
                yes: "Excluir definitivamente",
                danger: true,
                html: `<p>Excluir <strong>${button.dataset.name}</strong> definitivamente? Não dá para desfazer.</p>`,
              });
              if (!sure) return;
              await call("purge", { id: button.dataset.purge });
              notify("Excluído definitivamente.");
            } else if ("trashEmpty" in button.dataset) {
              const sure = await askConfirm({
                title: "Esvaziar a lixeira",
                yes: "Esvaziar",
                danger: true,
                html: "<p>Excluir <strong>tudo</strong> o que está na lixeira, definitivamente? Não dá para desfazer.</p>",
              });
              if (!sure) return;
              if (restricted()) {
                for (const id of shownIds) await call("purge", { id });
                notify(`Lixeira do mundo esvaziada (${shownIds.length} item(ns)).`);
              } else {
                const r = await call("empty");
                notify(`Lixeira esvaziada (${r.removed} item(ns)).`);
              }
            } else return;
            await draw(root);
            app.go(); // atualiza a pasta aberta
          } catch (err) {
            notify(err.message, "error");
          }
        });
      };
      // D.wait (e não new D): só os métodos estáticos ligam o callback "render".
      await D.wait({
        classes: ["afm-popup"],
        window: { title: "Lixeira", icon: "fa-solid fa-trash-can" },
        position: { width: 720 },
        content: `<div class="afm-dialog afm-trash"><p>Os itens excluídos ficam aqui até você restaurar ou excluir de vez.</p><div data-trash-list></div><p><button type="button" class="afm-btn afm-danger" data-trash-empty>Esvaziar lixeira</button></p></div>`,
        buttons: [{ action: "close", label: "Fechar", default: true }],
        render: (event, dlg) => bind(dlg.element),
        rejectClose: false,
        modal: false,
      });
    }

    async remove(items) {
      if (!items.length) return notify("Selecione arquivos ou pastas.", "warn");
      // Fixa os caminhos ANTES de qualquer await: a seleção não pode mudar sob a confirmação.
      const paths = items.map((i) => i.path);
      const folders = items.filter((i) => i.dir).length;
      const shown = items.slice(0, 8).map((i) => `<li>${icon(i.dir ? "folder" : "file")}${esc(i.name)}</li>`).join("");
      const trash = this.s.trash;
      const ok = await askConfirm({
        title: trash ? "Mover para a lixeira" : "Excluir permanentemente",
        yes: trash ? "Mover para a lixeira" : "Excluir",
        danger: !trash,
        html: `<p>${trash ? "Mover" : "Excluir"} <strong>${items.length}</strong> item(ns)${folders ? `, incluindo <strong>${folders}</strong> pasta(s) com todo o conteúdo` : ""}${trash ? " para a lixeira" : ""}?</p>
               <ul class="afm-dlist">${shown}${items.length > 8 ? `<li>… e mais ${items.length - 8}</li>` : ""}</ul>
               <p class="${trash ? "" : "afm-warn"}">${trash ? (isGM() ? "Dá para restaurar ou excluir de vez pelo botão Lixeira." : "O mestre consegue restaurar pela Lixeira.") : "Não existe lixeira: esta ação não pode ser desfeita."}</p>`,
      });
      if (!ok) return;
      await this.mutate(async () => {
        const { done } = await this.batch(paths, (p) => call("delete", { path: p }), trash ? "movido(s) para a lixeira" : "excluído(s)");
        if (clipboard) {
          const left = clipboard.paths.filter((p) => !done.includes(p));
          clipboard = left.length ? { ...clipboard, paths: left } : null;
        }
      });
    }

    async upload(files, folder) {
      if (this.s.busy) return;
      if (this.s.publicBase === null)
        return notify("Para enviar arquivos, configure AFM_PUBLIC_BASE no serviço (ele diz ao módulo onde a pasta fica no Foundry).", "warn");
      const FP = foundry.applications?.apps?.FilePicker?.implementation ?? globalThis.FilePicker?.implementation ?? globalThis.FilePicker;
      if (!FP?.upload) return notify("FilePicker do Foundry indisponível nesta versão.", "error");
      const target = this.fpath(folder);
      if (folder === this.s.path) {
        const names = new Set(this.s.items.map((i) => i.name));
        const clash = files.filter((f) => names.has(f.name));
        if (clash.length) {
          const ok = await askConfirm({
            title: "Substituir arquivos?",
            yes: "Substituir",
            danger: true,
            html: `<p>Já existem nesta pasta:</p><ul class="afm-dlist">${clash.slice(0, 8).map((f) => `<li>${icon("file")}${esc(f.name)}</li>`).join("")}</ul><p class="afm-warn">Os arquivos existentes serão sobrescritos.</p>`,
          });
          if (!ok) return;
        }
      }
      await this.mutate(async () => {
        let n = 0;
        const failed = [];
        for (const f of files) {
          this.s.progress = `Enviando ${++n}/${files.length}: ${f.name}`;
          this.drawBusy();
          try {
            const res = await FP.upload("data", target, f, {}, { notify: false });
            if (!res || res.error) failed.push(f.name);
          } catch {
            failed.push(f.name);
          }
        }
        if (failed.length) notify(`Falha ao enviar: ${failed.join(", ")}. Verifique o tipo de arquivo e a permissão de upload.`, "error");
        else notify(`${files.length} arquivo(s) enviado(s).`);
      });
    }

    /* ---- pré-visualização ---- */
    preview(path, step = 0) {
      const list = this.visible().filter((i) => !i.dir && isPreviewable(i.name));
      let i = list.findIndex((x) => x.path === (path ?? this.s.preview));
      if (i < 0) return;
      i = (i + step + list.length) % list.length;
      const it = list[i];
      this.s.preview = it.path;
      const url = this.baseUrl(it.path);
      const kind = fileKind(it.name);
      const media =
        kind === "image" ? `<img src="${esc(url)}" alt="${esc(it.name)}">`
        : kind === "audio" ? `<audio controls autoplay src="${esc(url)}"></audio>`
        : `<video controls autoplay src="${esc(url)}"></video>`;
      const box = document.createElement("div");
      this.closePreview(false);
      box.className = "afm-preview";
      box.innerHTML = `<div class="afm-pv-bar"><strong>${esc(it.name)}</strong><span>${formatSize(it.size)} · ${i + 1}/${list.length}</span>
        <span class="afm-pv-btns"><button type="button" class="afm-btn" data-pv="${esc(list[(i - 1 + list.length) % list.length].path)}">‹</button><button type="button" class="afm-btn" data-pv="${esc(list[(i + 1) % list.length].path)}">›</button>
        <button type="button" class="afm-btn" data-pvopen>${icon("open")}<span>Nova aba</span></button><button type="button" class="afm-btn" data-pvclose>${icon("x")}</button></span></div>
        <div class="afm-pv-stage">${media}</div>`;
      box.querySelector("[data-pvopen]").onclick = () => window.open(url, "_blank", "noopener");
      box.querySelector("[data-pvclose]").onclick = () => this.closePreview();
      this.$.appendChild(box);
    }
    closePreview(clear = true) {
      this.q(".afm-preview")?.remove();
      if (clear) this.s.preview = null;
    }

    /* ---- menu de contexto ---- */
    showMenu(x, y, kind) {
      this.closeMenu();
      const sel = this.selectedItems();
      const one = sel.length === 1 ? sel[0] : null;
      const e = [];
      const add = (act, i, label, disabled = false) => e.push({ act, i, label, disabled });
      if (kind === "item") {
        if (one) add("open", one.dir ? "folder" : "open", one.dir ? "Abrir pasta" : "Abrir");
        add("copy", "copy", "Copiar");
        const svc = hasService();
        const sfx = svc ? "" : " — requer serviço";
        add("cut", "scissors", `Mover (recortar)${sfx}`, !svc);
        add("paste", "paste", one?.dir ? "Colar dentro da pasta" : "Colar aqui", !clipboard);
        if (one) add("rename", "pencil", `Renomear${sfx}`, !svc);
        if (sel.some((i) => !i.dir)) add("download", "download", "Baixar");
        if (one) add("copypath", "link", "Copiar caminho do Foundry");
        add("tag", "tag", "Cor e etiqueta…");
        if (one?.dir) add("favoritedir", "star", this.s.favorites.includes(one.path) ? "Remover favorito" : "Favoritar pasta");
        add("delete", "trash", `Excluir…${sfx}`, !svc);
      } else {
        add("new", "folderPlus", "Nova pasta");
        add("upload", "upload", "Enviar arquivos…");
        add("pastehere", "paste", "Colar aqui", !clipboard);
        add("copypath", "link", "Copiar caminho desta pasta");
        add("refresh", "refresh", "Atualizar");
      }
      const m = document.createElement("div");
      m.className = "afm-ctx";
      m.setAttribute("role", "menu");
      m.innerHTML = e
        .map((x) => `<button type="button" role="menuitem" data-m="${x.act}" class="${x.act === "delete" ? "danger" : ""}" ${x.disabled ? "disabled" : ""}>${icon(x.i)}<span>${esc(x.label)}</span></button>`)
        .join("");
      document.body.appendChild(m);
      const r = m.getBoundingClientRect();
      m.style.left = `${Math.max(4, Math.min(x, innerWidth - r.width - 4))}px`;
      m.style.top = `${Math.max(4, Math.min(y, innerHeight - r.height - 4))}px`;
      m.addEventListener("click", (ev) => {
        const b = ev.target.closest("[data-m]");
        if (!b || b.disabled) return;
        const a = b.dataset.m;
        this.closeMenu();
        if (a === "favoritedir") this.toggleFavorite(one.path);
        else if (a === "paste" && one?.dir) this.act("paste");
        else this.act(a);
      });
      const away = (ev) => {
        if (!m.contains(ev.target)) this.closeMenu();
      };
      const esc_ = (ev) => ev.key === "Escape" && this.closeMenu();
      setTimeout(() => {
        document.addEventListener("pointerdown", away, true);
        document.addEventListener("keydown", esc_, true);
        window.addEventListener("blur", () => this.closeMenu(), { once: true });
      }, 0);
      this.menu = { el: m, cleanup: () => { document.removeEventListener("pointerdown", away, true); document.removeEventListener("keydown", esc_, true); } };
      m.querySelector("button:not([disabled])")?.focus();
    }
    closeMenu() {
      if (!this.menu) return;
      this.menu.cleanup();
      this.menu.el.remove();
      this.menu = null;
    }
  };
}

/** Entrada das configurações do módulo: só abre o gerenciador (não cria janela própria). */
function createLauncher(open = () => openManager()) {
  const { ApplicationV2 } = foundry.applications.api;
  return class WondryxFileManagerLauncher extends ApplicationV2 {
    async render() {
      open();
      return this;
    }
  };
}

let App = null;
function openManager() {
  if (!canUse()) return notify("Você não tem acesso ao Wondryx File Manager. Peça ao mestre para liberar.", "warn");
  if (App.instance?.rendered) {
    App.instance.bringToFront?.();
    return App.instance;
  }
  App.instance = new App();
  App.instance.render({ force: true });
  return App.instance;
}
const closeManager = () => App?.instance?.close();

/** Abre o Wondryx como seletor de arquivos, no lugar da janela original do Foundry. */
function openPicker(fp) {
  const app = new App({
    id: `wondryx-file-manager-picker-${foundry.utils.randomID(4)}`,
    window: { title: fp.type === "folder" ? "Escolher pasta" : "Escolher arquivo", icon: "fa-solid fa-folder-open" },
    position: { width: 980, height: 660 },
  });
  app.picker = { type: fp.type ?? "any", field: fp.field ?? null, callback: fp.callback ?? null, instance: fp };
  const current = decodePath(fp.request || "");
  const last = decodePath(FP()?.LAST_BROWSED_DIRECTORY || "");
  app.startPath = current && !/^https?:/.test(current) ? (/\.[A-Za-z0-9]{1,5}$/.test(current) ? parentPath(current) : current) : last;
  app.startPath = clampPath(app.startPath);
  app.render({ force: true });
}
/** Só assume o seletor quando é seguro: usuário liberado, fonte Data, sem modo de tiles. */
function shouldTakePicker(fp) {
  if (!App || !canUse() || !safe(() => game.settings.get(ID, "replacePicker"), true)) return false;
  if (fp.options?.tileSize) return false;
  if (PUBLIC_DIRS.includes(String(fp.request ?? "").split("/")[0]) || /^https?:/.test(fp.request ?? "")) return false;
  if (fp.activeSource && fp.activeSource !== "data") return false;
  if (game.user.can("FILES_BROWSE") === false) {
    notify("O Foundry não deixa este usuário navegar pelos arquivos. Peça ao mestre para liberar “Usar o navegador de arquivos” nas permissões.", "warn");
    return false;
  }
  return true;
}
function installPickerOverride() {
  const Base = CONFIG.ux?.FilePicker;
  if (!Base || Base.wondryxPicker) return;
  CONFIG.ux.FilePicker = class WondryxFilePicker extends Base {
    static wondryxPicker = true;
    async render(...args) {
      if (shouldTakePicker(this)) {
        openPicker(this);
        return this;
      }
      return super.render(...args);
    }
  };
}

/** Janela do mestre: quem pode usar o Wondryx e quem também pode excluir/mover/renomear. */
async function openAccessDialog() {
  if (!isGM()) return notify("Somente o mestre pode alterar as permissões do Wondryx.", "warn");
  const D = DialogV2();
  if (!D) return notify("Esta versão do Foundry não tem DialogV2.", "warn");
  if (!isRealGM()) return notify("Só o GM pode alterar as permissões do Wondryx.", "warn");
  const allowed = new Set(accessList());
  const managers = new Set(manageList());
  const extra = Object.fromEntries(game.users.filter((u) => !u.isGM).map((u) => [u.id, [...extraFolders(u.id)]]));
  const own = (u) => game.actors.filter((a) => a.ownership?.[u.id] === CONST.DOCUMENT_OWNERSHIP_LEVELS.OWNER).map((a) => `${PLAYERS_DIR}/${safeFolderName(a.name)}`);
  const need = { FILES_BROWSE: "navegar", FILES_UPLOAD: "enviar" };
  const rows =
    game.users
      .filter((u) => !u.isGM)
      .map((u) => {
        const missing = Object.entries(need).filter(([perm]) => !game.permissions[perm]?.includes(u.role)).map(([, w]) => w);
        const warn = missing.length ? `<span class="afm-uwarn" title="Em Configurações → Configurar permissões, libere para esta função">Foundry não deixa ${missing.join(" nem ")}</span>` : "";
        return `<div class="afm-userrow"><span class="afm-uname"><strong>${esc(u.name)}</strong><small>${esc(ROLE_NAMES[u.role] ?? "")}${u.character ? ` · ${esc(u.character.name)}` : ""}</small></span>${warn}
          <label class="afm-perm" title="Abrir o Wondryx, navegar, enviar, criar pasta e copiar"><input type="checkbox" name="u" value="${esc(u.id)}" ${allowed.has(u.id) || managers.has(u.id) ? "checked" : ""}><span>Usar</span></label>
          <label class="afm-perm" title="Excluir (vai para a lixeira), mover e renomear dentro das pastas dele"><input type="checkbox" name="m" value="${esc(u.id)}" ${managers.has(u.id) ? "checked" : ""}><span>Excluir / mover</span></label>
          <div class="afm-xfolders" data-user="${esc(u.id)}"><span class="afm-xlabel">Pastas:</span>${own(u).map((f) => `<span class="afm-chip afm-chip-own" title="Criada pela ficha">${esc(f)}</span>`).join("") || '<span class="afm-xnone" data-none>nenhuma ficha</span>'}<span data-extra></span><button type="button" class="afm-chipbtn" data-addfolder="${esc(u.id)}">+ pasta</button></div></div>`;
      })
      .join("") || '<p class="afm-hint">Não há jogadores cadastrados.</p>';
  const r = await D.wait({
    classes: ["afm-popup"],
    window: { title: "Permissões do Wondryx", icon: "fa-solid fa-users" },
    position: { width: 700 },
    content: `<div class="afm-dialog afm-accessdlg">
      <p>GM e assistentes já têm acesso (só o GM altera permissões). Cada jogador enxerga <strong>apenas a pasta da própria ficha</strong>, criada sozinha em <code>Players/&lt;nome do actor&gt;</code>; use <strong>+ pasta</strong> para liberar outras. Para cada jogador, <strong>Usar</strong> libera abrir o Wondryx, navegar, enviar, criar pasta e copiar; <strong>Excluir / mover</strong> libera também excluir (vai para a lixeira, que só o mestre esvazia), mover e renomear.</p>
      <div class="afm-userlist">${rows}</div>
      <label class="afm-check"><input type="checkbox" name="restrict" ${safe(() => game.settings.get(ID, "restrictWorld"), true) ? "checked" : ""}> Limitar GM e assistentes ao mundo ativo (<code>worlds/${esc(game.world.id)}</code>)</label>
      <label class="afm-check"><input type="checkbox" name="replace" ${safe(() => game.settings.get(ID, "replacePicker"), true) ? "checked" : ""}> Abrir o Wondryx no lugar do seletor de arquivos do Foundry (fichas, mapas, cenas…)</label>
      <p class="afm-hint">Excluir / mover do jogador usa uma chave temporária (3 h), só da pasta do mundo, entregue pelo mestre; o mestre precisa estar online com os recursos completos ligados. O Foundry continua mandando: quem não tiver “navegar” e “enviar” arquivos nas permissões do mundo não consegue, mesmo liberado aqui.</p>
    </div>`,
    buttons: [
      {
        action: "save",
        label: "Salvar",
        icon: "fa-solid fa-check",
        default: true,
        callback: (event, button) => {
          const root = button.closest(".application");
          const ids = (name) => [...root.querySelectorAll(`input[name=${name}]:checked`)].map((i) => i.value);
          const manage = ids("m");
          return { users: [...new Set([...ids("u"), ...manage])], manage, folders: extra, restrict: root.querySelector("input[name=restrict]").checked, replace: root.querySelector("input[name=replace]").checked };
        },
        },
      { action: "cancel", label: "Cancelar", icon: "fa-solid fa-xmark" },
    ],
    render: (event, dlg) => {
      const root = dlg.element;
      const drawChips = (uid) => {
        const box = root.querySelector(`.afm-xfolders[data-user="${uid}"] [data-extra]`);
        if (box) box.innerHTML = extra[uid].map((f, i) => `<span class="afm-chip" title="${esc(f)}">${esc(f.replace(`${worldDir()}/`, ""))}<button type="button" data-rmfolder="${esc(uid)}:${i}" aria-label="Remover">×</button></span>`).join("");
      };
      Object.keys(extra).forEach(drawChips);
      root.addEventListener("click", async (e) => {
        const rm = e.target.closest("[data-rmfolder]");
        if (rm) {
          const [uid, i] = rm.dataset.rmfolder.split(":");
          extra[uid].splice(Number(i), 1);
          return drawChips(uid);
        }
        const add = e.target.closest("[data-addfolder]");
        if (!add) return;
        const uid = add.dataset.addfolder;
        const pick = await (App.instance ?? new App()).chooseFolder("Liberar pasta para este jogador", `${worldDir()}/${PLAYERS_DIR}`);
        if (pick && !extra[uid].includes(pick)) {
          extra[uid].push(pick);
          drawChips(uid);
        }
      });
      root.addEventListener("change", (e) => {
        const row = e.target.closest(".afm-userrow");
        if (!row) return;
        const use = row.querySelector("input[name=u]");
        const man = row.querySelector("input[name=m]");
        if (e.target === man && man.checked) use.checked = true; // excluir/mover implica usar
        if (e.target === use && !use.checked) man.checked = false;
      });
    },
    rejectClose: false,
    modal: true,
  });
  if (!r || typeof r !== "object" || !r.users) return;
  const dropped = [...managers].filter((id) => !r.manage.includes(id));
  await game.settings.set(ID, "access", r.users);
  await game.settings.set(ID, "manage", r.manage);
  await game.settings.set(ID, "folders", Object.fromEntries(Object.entries(r.folders).filter(([, v]) => v.length)));
  await game.settings.set(ID, "restrictWorld", r.restrict);
  await game.settings.set(ID, "replacePicker", r.replace);
  for (const id of dropped) {
    // quem perdeu a permissão perde também a chave já emitida
    if (hasService()) await call("revoke", { sub: id }).catch(() => {});
  }
  notify("Permissões do Wondryx salvas.");
  App?.instance?.go?.();
}

/** Reage a mudança de permissão: mostra/some o botão da barra lateral e fecha a janela de quem perdeu o acesso. */
let lastRoots = "";
function refreshAccess() {
  mountSidebarButton();
  const now = JSON.stringify(rootsFor());
  if (!isGM() && now !== lastRoots) {
    lastRoots = now;
    clearToken(); // a chave vale só para as pastas de quando foi emitida: pede outra
    tokenTried = 0;
  }
  if (!canUse()) App?.instance?.close();
  if (!isGM() && !canManage()) clearToken();
  App?.instance?.go?.();
}
const toggleManager = () => (App?.instance?.rendered ? closeManager() : openManager());

/* ---------------------------------------------------------------- Foundry */
Hooks.once("init", () => {
  App = createApp();
  const Launcher = createLauncher();
  const AccessLauncher = createLauncher(openAccessDialog);
  game.settings.register(ID, "access", { scope: "world", config: false, type: Array, default: [], onChange: refreshAccess });
  game.settings.register(ID, "manage", { scope: "world", config: false, type: Array, default: [], onChange: refreshAccess });
  game.settings.register(ID, "folders", { scope: "world", config: false, type: Object, default: {}, onChange: refreshAccess });
  game.settings.register(ID, "restrictWorld", { scope: "world", config: false, type: Boolean, default: true, onChange: refreshAccess });
  game.settings.register(ID, "replacePicker", { scope: "world", config: false, type: Boolean, default: true });
  game.settings.registerMenu(ID, "open", {
    name: "Wondryx File Manager",
    label: "Abrir gerenciador de arquivos",
    hint: "Abre o explorador de arquivos (GM e usuários liberados pelo mestre). Atalho padrão: Alt+Shift+F.",
    icon: "fa-solid fa-folder-tree",
    type: Launcher,
    restricted: false,
  });
  game.settings.registerMenu(ID, "access", {
    name: "Permissões do Wondryx",
    label: "Quem pode usar",
    hint: "O mestre escolhe quais jogadores podem abrir o Wondryx File Manager e se ele substitui o seletor de arquivos do Foundry.",
    icon: "fa-solid fa-users",
    type: AccessLauncher,
    restricted: true,
  });
  game.keybindings.register(ID, "toggle", {
    name: "Abrir/fechar Wondryx File Manager",
    editable: [{ key: "KeyF", modifiers: ["Alt", "Shift"] }],
    restricted: false,
    onDown: () => {
      if (!canUse()) return false;
      toggleManager();
      return true;
    },
  });
  const mod = game.modules.get(ID);
  if (mod) mod.api = { open: openManager, close: closeManager, toggle: toggleManager, version: VERSION };
});

// Botão na barra de ferramentas da cena (grupo "Tokens"), visível só ao GM.
Hooks.on("getSceneControlButtons", (controls) => {
  if (!canUse()) return;
  const tools = controls?.tokens?.tools;
  if (!tools || tools.afmFiles) return;
  tools.afmFiles = {
    name: "afmFiles",
    title: "Wondryx File Manager",
    icon: "fa-solid fa-folder-tree",
    order: Object.keys(tools).length,
    button: true,
    visible: true,
    onChange: () => openManager(),
  };
});

// Ícone na barra lateral (no lugar do botão do File Manager antigo): abre/fecha o gerenciador. Só GM.
function mountSidebarButton() {
  const menu = document.querySelector("#sidebar-tabs menu");
  if (!menu) return;
  const existing = menu.querySelector(".wfm-sidebar-launcher");
  if (!canUse()) return existing?.closest("li")?.remove();
  if (existing) return;
  const item = document.createElement("li");
  item.innerHTML = `<button type="button" class="ui-control plain icon wfm-sidebar-launcher" aria-label="Wondryx File Manager" data-tooltip="Wondryx File Manager" data-tooltip-direction="LEFT"></button>`;
  item.firstElementChild.addEventListener("click", () => toggleManager());
  const collapse = menu.querySelector('[data-action="toggleState"]')?.closest("li");
  if (collapse) collapse.before(item);
  else menu.append(item);
}
Hooks.on("renderSidebar", mountSidebarButton);
/** GM/assistente: cria worlds/<mundo>/Players/<nome da ficha> quando um jogador passa a ser dono de um actor. */
async function dirExists(path) {
  try {
    const b = await FP().browse("data", parentPath(path), {});
    return (b.dirs ?? []).some((d) => decodePath(d) === path);
  } catch {
    return false;
  }
}
async function ensureActorFolder(actor) {
  if (!isGM() || !worldDir()) return;
  const owner = CONST.DOCUMENT_OWNERSHIP_LEVELS.OWNER;
  if (!game.users.some((u) => !u.isGM && actor.ownership?.[u.id] === owner)) return;
  const parts = actorFolder(actor).split("/");
  for (let i = 3; i <= parts.length; i++) {
    const dir = parts.slice(0, i).join("/");
    if (await dirExists(dir)) continue;
    try {
      await FP().createDirectory("data", dir, {});
    } catch {
      /* criada por outro mestre ao mesmo tempo, ou sem permissão */
    }
  }
}
Hooks.on("createActor", (actor) => ensureActorFolder(actor));
Hooks.on("updateActor", (actor, changes) => {
  if (changes?.ownership) ensureActorFolder(actor);
  if (changes?.ownership || changes?.name) refreshAccess();
});
Hooks.on("createActor", () => refreshAccess());
Hooks.on("deleteActor", () => refreshAccess());
Hooks.once("ready", () => {
  loadSession();
  if (isGM() && !session.token) ensurePlayerToken(); // pede a chave a outro GM/assistente online (cifrada)
  lastRoots = JSON.stringify(rootsFor());
  if (isGM()) game.actors.forEach((a) => ensureActorFolder(a));
  grantAll(); // pedidos que chegaram com o mestre offline
  installPickerOverride(); // depois de todos os módulos, para valer por cima de outros seletores
  mountSidebarButton();
});
