/* Funções puras da interface (sem DOM/Foundry) — cobertas por tests/ui-utils.test.mjs */

/** Valida antes de enviar o token; redirects também são proibidos no fetch. */
export function validateEndpoint(value, origin) {
  if (
    typeof value !== "string" ||
    !value.startsWith("/") ||
    value.startsWith("//") ||
    /[\\\s\x00-\x1f\x7f]/.test(value)
  )
    throw Error(
      "Use um caminho da mesma origem, por exemplo /wondryx-files-api/api",
    );
  const url = new URL(value, origin);
  if (
    url.origin !== origin ||
    url.username ||
    url.password ||
    url.hash ||
    url.search
  )
    throw Error("Endpoint inválido: use somente um caminho da mesma origem.");
  return url.pathname;
}

const badPath = (p) =>
  typeof p !== "string" ||
  p === "" ||
  /[\\\x00-\x1f\x7f]/.test(p) ||
  p.startsWith("/") ||
  p.split("/").includes("..");

/** Favoritos = pastas (a raiz já tem atalho próprio, então "" é descartado). */
export function readFavorites(storage) {
  try {
    const value = JSON.parse(storage.getItem("afm-favorites") || "[]");
    if (!Array.isArray(value)) return [];
    return [...new Set(value.filter((p) => !badPath(p)))].slice(0, 100);
  } catch {
    return [];
  }
}

export const nameOf = (p) => String(p).split("/").pop() || "Data";
export const joinPath = (a, b) => [a, b].filter(Boolean).join("/");
export const parentPath = (p) => String(p).split("/").slice(0, -1).join("/");

/** Migalhas de pão: [{label, path}], começando pela raiz. */
export function breadcrumbs(path) {
  const out = [{ label: "Data", path: "" }];
  let acc = "";
  for (const part of String(path || "").split("/").filter(Boolean)) {
    acc = joinPath(acc, part);
    out.push({ label: part, path: acc });
  }
  return out;
}

/** Valida e devolve o nome (sem espaços nas pontas). Lança Error em português. */
export function validateName(value) {
  const n = typeof value === "string" ? value.trim() : "";
  if (!n) throw Error("Informe um nome.");
  if (n === "." || n === "..") throw Error("Nome inválido.");
  if (/[\/\\\x00-\x1f\x7f]/.test(n))
    throw Error('O nome não pode conter "/", "\\" ou caracteres de controle.');
  if (new TextEncoder().encode(n).length > 255)
    throw Error("Nome longo demais (máximo 255 bytes).");
  return n;
}

export function formatSize(bytes) {
  if (!Number.isFinite(bytes) || bytes < 0) return "—";
  if (bytes < 1024) return `${bytes} B`;
  const units = ["KB", "MB", "GB", "TB"];
  let v = bytes / 1024;
  let i = 0;
  while (v >= 1024 && i < units.length - 1) {
    v /= 1024;
    i++;
  }
  return `${v >= 100 ? Math.round(v) : v.toFixed(1).replace(".", ",")} ${units[i]}`;
}

export function formatDate(iso, locale) {
  if (iso === null || iso === undefined || iso === "") return "—";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "—";
  return d.toLocaleString(locale, { dateStyle: "short", timeStyle: "short" });
}

const KINDS = {
  image: ["png", "jpg", "jpeg", "webp", "gif", "svg", "avif", "bmp"],
  audio: ["mp3", "ogg", "wav", "flac", "m4a", "opus", "aac"],
  video: ["mp4", "webm", "m4v", "ogv", "mov"],
  code: ["json", "js", "mjs", "css", "html", "hbs", "md", "txt", "yml", "yaml"],
  font: ["ttf", "otf", "woff", "woff2"],
  pdf: ["pdf"],
};
export function fileKind(name) {
  const i = String(name).lastIndexOf(".");
  if (i <= 0) return "file";
  const ext = name.slice(i + 1).toLowerCase();
  return Object.keys(KINDS).find((k) => KINDS[k].includes(ext)) ?? "file";
}
export const isPreviewable = (name) =>
  ["image", "audio", "video"].includes(fileKind(name));

/** Pastas primeiro; depois pela chave. key: name | size | modified. */
export function sortItems(items, key = "name", dir = "asc") {
  const f = dir === "desc" ? -1 : 1;
  const byName = (a, b) =>
    a.name.localeCompare(b.name, "pt-BR", { numeric: true, sensitivity: "base" });
  return [...items].sort((a, b) => {
    if (a.dir !== b.dir) return a.dir ? -1 : 1;
    let c = 0;
    if (key === "size") c = a.size - b.size;
    else if (key === "modified") c = Date.parse(a.modified) - Date.parse(b.modified);
    return (c || byName(a, b)) * f;
  });
}

/** "a.png" -> "a - cópia.png" -> "a - cópia 2.png" evitando nomes já usados. */
export function uniqueName(name, existing, label = "cópia") {
  const dot = name.lastIndexOf(".");
  const stem = dot > 0 ? name.slice(0, dot) : name;
  const ext = dot > 0 ? name.slice(dot) : "";
  for (let n = 1; ; n++) {
    const candidate = `${stem} - ${label}${n > 1 ? ` ${n}` : ""}${ext}`;
    if (!existing.has(candidate)) return candidate;
  }
}

/** Seleção por intervalo (Shift) sobre a ordem visível. */
export function selectRange(order, anchor, target) {
  const a = order.indexOf(anchor);
  const b = order.indexOf(target);
  if (b < 0) return [];
  if (a < 0) return [target];
  return order.slice(Math.min(a, b), Math.max(a, b) + 1);
}

/** URL pública (mesma origem) de um arquivo gerenciado. null se não houver publicBase. */
export function publicUrl(base, path, origin) {
  if (typeof base !== "string") return null;
  const prefix = base.replace(/\/?$/, "/");
  return new URL(
    prefix + String(path).split("/").map(encodeURIComponent).join("/"),
    origin,
  ).href;
}

/**
 * Caminho no formato do Foundry (relativo à pasta Data) para uma pasta/arquivo gerenciado:
 * é o valor que o Foundry espera em campos de imagem/áudio e no FilePicker.
 * routePrefix: prefixo de rota configurado no Foundry (ex.: "foundry"), removido se presente.
 */
export function foundryPath(base, path, routePrefix = "") {
  if (typeof base !== "string") return null;
  let prefix = base
    .split("/")
    .filter(Boolean)
    .map((p) => {
      try {
        return decodeURIComponent(p);
      } catch {
        return p;
      }
    });
  const rp = String(routePrefix || "").split("/").filter(Boolean);
  if (rp.length && rp.every((p, i) => prefix[i] === p)) prefix = prefix.slice(rp.length);
  return [...prefix, ...String(path || "").split("/").filter(Boolean)].join("/");
}

/* ---- cores/etiquetas e tema personalizado (guardados no navegador) ---- */
export const TAG_COLORS = [
  { id: "red", name: "Vermelho", hex: "#ef5a6f" },
  { id: "orange", name: "Laranja", hex: "#f0914a" },
  { id: "yellow", name: "Amarelo", hex: "#e9c44f" },
  { id: "green", name: "Verde", hex: "#5fcf8f" },
  { id: "cyan", name: "Ciano", hex: "#4cc9d6" },
  { id: "blue", name: "Azul", hex: "#5b8def" },
  { id: "purple", name: "Roxo", hex: "#b284f5" },
  { id: "pink", name: "Rosa", hex: "#ee7bc0" },
  { id: "gray", name: "Cinza", hex: "#9b94b5" },
];
const TAG_IDS = new Set(TAG_COLORS.map((c) => c.id));
const LABEL_MAX = 24;

/** JSON do localStorage → { caminho: { c: idDaCor, l: etiqueta } }. Descarta qualquer coisa fora do formato. */
export function parseTags(raw) {
  let data;
  try {
    data = JSON.parse(raw);
  } catch {
    return {};
  }
  const out = {};
  if (!data || typeof data !== "object" || Array.isArray(data)) return out;
  for (const [path, v] of Object.entries(data)) {
    if (!v || typeof v !== "object") continue;
    const c = TAG_IDS.has(v.c) ? v.c : "";
    const l = typeof v.l === "string" ? v.l.trim().slice(0, LABEL_MAX) : "";
    if (c || l) out[path] = { c, l };
  }
  return out;
}
export const tagHex = (tag) => TAG_COLORS.find((c) => c.id === tag?.c)?.hex ?? null;

export const THEME_DEFAULTS = { img: "", blur: 14, opacity: 85, grad: 55 };
const clampInt = (v, min, max, dflt) => {
  const n = Math.round(Number(v));
  return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : dflt;
};
/** JSON do localStorage → tema válido (limites garantidos; imagem só como caminho/URL http(s) sem aspas). */
export function parseTheme(raw) {
  let d;
  try {
    d = JSON.parse(raw);
  } catch {
    d = null;
  }
  d = d && typeof d === "object" ? d : {};
  const img = typeof d.img === "string" && !/["\\<>\u0000-\u001f]/.test(d.img) ? d.img.trim() : "";
  return {
    img,
    blur: clampInt(d.blur, 0, 40, THEME_DEFAULTS.blur),
    opacity: clampInt(d.opacity, 20, 100, THEME_DEFAULTS.opacity),
    grad: clampInt(d.grad, 0, 100, THEME_DEFAULTS.grad),
  };
}
const safeDecode = (s) => {
  try {
    return decodeURIComponent(s);
  } catch {
    return s;
  }
};
/** Caminho de Data (ou URL) → valor seguro para url(...) com os segmentos codificados. */
export function themeImageUrl(img) {
  if (!img) return "";
  if (/^https?:\/\//i.test(img)) return img;
  return "/" + img.replace(/^\/+/, "").split("/").map((s) => encodeURIComponent(safeDecode(s))).join("/");
}
