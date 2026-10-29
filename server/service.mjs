import http from "node:http";
import fs from "node:fs/promises";
import { constants } from "node:fs";
import { timingSafeEqual, randomBytes, createHmac, createHash } from "node:crypto";
import { TextDecoder } from "node:util";

export const VERSION = "0.6.0";
const MAX_BODY = 65536;
const DEFAULT_MAX_ENTRIES = 200000;
const MAX_DEPTH = 64;
const ID_PATTERN = /^\d{8}-\d{6}-[0-9a-f]{4}$/;
const META = ".origem.json";
const PATH_ACTIONS = new Set(["list", "mkdir", "copy", "move", "rename", "delete"]);
const TRASH_ACTIONS = new Set(["trash", "restore", "purge", "empty"]);
// Só o token mestre emite/revoga tokens limitados (ver "tokens limitados" abaixo).
const AUTH_ACTIONS = new Set(["mint", "revoke"]);
const SCOPED_TTL = { min: 60, dflt: 3 * 3600, max: 12 * 3600 };
const MAX_SCOPE_ROOTS = 12;
// Erros que indicam "não dá para mover sem copiar" (outro volume, hardlink proibido, etc.).
const NO_FAST_MOVE = new Set(["EXDEV", "EPERM", "EMLINK", "ENOTSUP", "EOPNOTSUPP"]);

export function fail(status, message) {
  throw Object.assign(new Error(message), { status });
}
function segments(input) {
  if (
    typeof input !== "string" ||
    input.includes("\\") ||
    /[\x00-\x1f\x7f]/.test(input) ||
    input.startsWith("/") ||
    /^[a-zA-Z]:/.test(input)
  )
    fail(400, "Caminho inválido");
  const parts = input.split("/").filter((p) => p !== "" && p !== ".");
  if (parts.some((p) => p === "..")) fail(400, "Caminho fora da raiz");
  return parts;
}
const same = (a, b) => a.dev === b.dev && a.ino === b.ino && a.mode === b.mode;
const unchanged = (a, b) =>
  same(a, b) &&
  a.size === b.size &&
  a.mtimeMs === b.mtimeMs &&
  a.ctimeMs === b.ctimeMs;
const fdPath = (handle) => `/proc/self/fd/${handle.fd}`;
const childPath = (handle, name) => `${fdPath(handle)}/${name}`;
async function exists(p) {
  try {
    await fs.lstat(p);
    return true;
  } catch (e) {
    if (e.code === "ENOENT") return false;
    throw e;
  }
}

/**
 * Linux: cada ancestral é aberto com O_NOFOLLOW. Operações usam o pai fixado por
 * descritor, não o caminho validado antes de um await.
 *
 * Opções:
 *  - fastMove (padrão true): mover/renomear usa link()+unlink() (arquivo) ou
 *    mkdir()+rename() (pasta) — atômico, instantâneo e sem sobrescrever. Se o
 *    sistema recusar (outro volume etc.) cai para cópia exclusiva + remoção.
 *  - maxEntries: limite de itens planejados para copiar/excluir recursivamente.
 *  - log: função chamada com um objeto por operação que altera arquivos.
 */
export async function createService({
  dataDir,
  token,
  host = "127.0.0.1",
  port = 37841,
  publicBase = null,
  fastMove = true,
  maxEntries = DEFAULT_MAX_ENTRIES,
  log = null,
  protect = [],
  pinned = [],
  trashDir = null,
  maxDeleteEntries = 2000,
}) {
  if (process.platform !== "linux")
    throw Error(`O serviço ${VERSION} requer Linux e /proc/self/fd.`);
  if (typeof token !== "string" || Buffer.byteLength(token) < 32)
    throw Error("AFM_API_TOKEN precisa de pelo menos 32 bytes.");
  if (typeof dataDir !== "string" || !dataDir)
    throw Error("Configure AFM_DATA_DIR.");
  if (
    publicBase !== null &&
    (typeof publicBase !== "string" ||
      !publicBase.startsWith("/") ||
      publicBase.startsWith("//") ||
      /[\\\s?#\x00-\x1f\x7f]/.test(publicBase))
  )
    throw Error(
      "AFM_PUBLIC_BASE precisa ser um caminho público da mesma origem.",
    );
  // Padrões relativos à raiz; "*" casa qualquer nome de um nível (ex.: "worlds/*/data").
  //  - protect: subárvore somente leitura (nada nela, nem acima dela, é excluído/movido/renomeado;
  //    nada é criado dentro). Listar e copiar DE lá continuam permitidos.
  //  - pinned: o item em si não pode ser excluído/movido/renomeado; o conteúdo dele pode.
  //  - trashDir: pasta da lixeira; "delete" move para lá e só "restore/purge/empty" mexem nela.
  const toPatterns = (list) => list.map((p) => segments(p)).filter((p) => p.length);
  const protectedParts = toPatterns(protect);
  const pinnedParts = toPatterns(pinned);
  const trashParts = trashDir ? segments(trashDir) : null;
  if (trashDir && !trashParts.length) throw Error("AFM_TRASH_DIR inválido.");
  const segMatch = (part, pattern) => pattern === "*" || pattern === part;
  const startsWith = (parts, pattern) =>
    pattern.length <= parts.length && pattern.every((x, i) => segMatch(parts[i], x));
  const isAncestor = (parts, pattern) =>
    parts.length < pattern.length && parts.every((x, i) => segMatch(x, pattern[i]));
  const insideProtected = (parts) => protectedParts.some((p) => startsWith(parts, p));
  const touchesProtected = (parts) =>
    protectedParts.some((p) => startsWith(parts, p) || isAncestor(parts, p));
  const isPinned = (parts) =>
    pinnedParts.some((p) => p.length === parts.length && startsWith(parts, p));
  const locked = (parts) => touchesProtected(parts) || isPinned(parts);
  const touchesTrash = (parts) =>
    !!trashParts && (startsWith(parts, trashParts) || isAncestor(parts, trashParts));
  const denyProtected = () => fail(403, "Item protegido: não pode ser alterado por aqui");
  const denyTrash = () => fail(403, "A lixeira só é alterada pelas ações da lixeira");
  // Tokens limitados: "v1.<payload>.<hmac>", assinados com uma chave derivada do token mestre.
  // Dão acesso só a list/mkdir/copy/move/rename/delete dentro de UMA pasta (ex.: o mundo ativo),
  // por tempo limitado, e só quem tem o token mestre consegue emiti-los. As travas (protect/pinned/lixeira) continuam valendo.
  const scopeKey = createHash("sha256").update(`afm-scope-key:${token}`).digest();
  const revokedAt = new Map(); // sub -> instante; tokens emitidos antes disso deixam de valer (memória: some ao reiniciar)
  const sign = (body) => createHmac("sha256", scopeKey).update(`v1.${body}`).digest();
  function verifyScoped(provided) {
    const m = /^v1\.([A-Za-z0-9_-]{1,2048})\.([A-Za-z0-9_-]{1,128})$/.exec(provided);
    if (!m) return null;
    const expected = sign(m[1]);
    const got = Buffer.from(m[2], "base64url");
    if (got.length !== expected.length || !timingSafeEqual(got, expected)) return null;
    let payload;
    try {
      payload = JSON.parse(Buffer.from(m[1], "base64url").toString("utf8"));
    } catch {
      return null;
    }
    const names = Array.isArray(payload?.roots) ? payload.roots : typeof payload?.root === "string" ? [payload.root] : null;
    if (!payload || typeof payload.sub !== "string" || !names?.length || names.length > MAX_SCOPE_ROOTS || !(payload.exp > Date.now())) return null;
    if ((revokedAt.get(payload.sub) ?? 0) > payload.iat) return null;
    let roots;
    try {
      roots = names.map((n) => segments(n));
    } catch {
      return null;
    }
    return roots.every((r) => r.length) ? { sub: payload.sub, roots } : null;
  }
  const inScope = (scope, parts) => scope.roots.some((r) => r.length <= parts.length && r.every((x, i) => x === parts[i]));
  async function authAction(q) {
    if (typeof q.sub !== "string" || !/^[A-Za-z0-9]{8,32}$/.test(q.sub)) fail(400, "Usuário inválido");
    if (q.action === "revoke") {
      revokedAt.set(q.sub, Date.now());
      return { ok: true };
    }
    const wanted = Array.isArray(q.roots) ? q.roots : [q.root];
    if (!wanted.length || wanted.length > MAX_SCOPE_ROOTS) fail(400, "Pastas do escopo inválidas");
    const rootNames = [];
    for (const w of wanted) {
      const parts = segments(w);
      if (!parts.length) fail(400, "Pasta do escopo inválida");
      try {
        await list(parts); // precisa existir e ser uma pasta; as que ainda não existem ficam de fora
        rootNames.push(parts.join("/"));
      } catch (e) {
        if (e.status && e.status !== 404 && e.code !== "ENOENT") throw e;
      }
    }
    if (!rootNames.length) fail(404, "Nenhuma pasta liberada existe");
    const ttl = Math.min(Math.max(Number(q.ttl) || SCOPED_TTL.dflt, SCOPED_TTL.min), SCOPED_TTL.max);
    const iat = Date.now();
    const payload = { sub: q.sub, roots: rootNames, iat, exp: iat + ttl * 1000 };
    const body = Buffer.from(JSON.stringify(payload)).toString("base64url");
    return { token: `v1.${body}.${sign(body).toString("base64url")}`, exp: payload.exp, roots: rootNames };
  }
  const root = await fs.realpath(dataDir);
  const rootHandle = await fs.open(
    root,
    constants.O_RDONLY | constants.O_DIRECTORY | constants.O_NOFOLLOW,
  );
  await fs.stat(fdPath(rootHandle));
  let tail = Promise.resolve();
  const exclusive = (fn) => {
    const result = tail.then(fn, fn);
    tail = result.catch(() => {});
    return result;
  };
  async function parentOf(parts) {
    let handle = rootHandle;
    const handles = [];
    try {
      for (const name of parts.slice(0, -1)) {
        handle = await fs.open(
          childPath(handle, name),
          constants.O_RDONLY | constants.O_DIRECTORY | constants.O_NOFOLLOW,
        );
        handles.push(handle);
      }
      return {
        handle,
        name: parts.at(-1),
        close: async () => {
          for (const h of handles.reverse()) await h.close();
        },
      };
    } catch (e) {
      for (const h of handles.reverse()) await h.close();
      throw e;
    }
  }
  async function withParent(parts, fn) {
    const parent = await parentOf(parts);
    try {
      return await fn(parent);
    } finally {
      await parent.close();
    }
  }
  async function inspect(parent, name, expected, { links = false } = {}) {
    const st = await fs.lstat(childPath(parent, name));
    if (st.isSymbolicLink()) {
      // Exclusão pode remover o próprio link (nunca o segue); cópia/listagem não.
      if (!links) fail(403, "Links simbólicos não são permitidos");
    } else if (!st.isDirectory() && !st.isFile())
      fail(400, "Tipo de arquivo não suportado");
    if (expected && !unchanged(expected, st))
      fail(409, "O item mudou durante a operação; atualize a pasta.");
    return st;
  }
  async function openDirectory(parent, name, expected) {
    const h = await fs.open(
      childPath(parent, name),
      constants.O_RDONLY | constants.O_DIRECTORY | constants.O_NOFOLLOW,
    );
    if (expected && !same(expected, await h.stat())) {
      await h.close();
      fail(409, "A pasta mudou durante a operação.");
    }
    return h;
  }
  // Planeja antes de copiar ou apagar. Arquivos especiais recusam a árvore inteira;
  // links só são aceitos quando `links` é true (exclusão).
  async function scan(parent, name, opts = {}, budget = { count: 0 }, depth = 0) {
    const limit = budget.max ?? maxEntries;
    if (++budget.count > limit || depth > MAX_DEPTH)
      fail(413, `Árvore excede o limite de ${limit} itens ou ${MAX_DEPTH} níveis.`);
    const st = await inspect(parent, name, undefined, opts);
    const plan = { name, st, children: null, link: st.isSymbolicLink() };
    if (st.isDirectory()) {
      const h = await openDirectory(parent, name, st);
      try {
        plan.children = [];
        for (const entry of await fs.readdir(fdPath(h)))
          plan.children.push(await scan(h, entry, opts, budget, depth + 1));
      } finally {
        await h.close();
      }
    }
    return plan;
  }
  async function copyPlan(sourceParent, plan, targetParent, targetName) {
    await inspect(sourceParent, plan.name, plan.st);
    const target = childPath(targetParent, targetName);
    if (plan.children) {
      const source = await openDirectory(sourceParent, plan.name, plan.st);
      let dest;
      try {
        // mkdir é a reserva exclusiva: uma pasta existente nunca é mesclada nem substituída.
        // Modo temporário gravável; o modo original é aplicado ao final.
        await fs.mkdir(target, { mode: 0o755 });
        dest = await openDirectory(targetParent, targetName);
        for (const child of plan.children)
          await copyPlan(source, child, dest, child.name);
        await dest.chmod(plan.st.mode & 0o7777);
        await dest.utimes(plan.st.atime, plan.st.mtime);
      } finally {
        await dest?.close();
        await source.close();
      }
    } else {
      const source = await fs.open(
        childPath(sourceParent, plan.name),
        constants.O_RDONLY | constants.O_NOFOLLOW,
      );
      let dest;
      try {
        if (!unchanged(plan.st, await source.stat()))
          fail(409, "O arquivo mudou durante a operação.");
        dest = await fs.open(
          target,
          constants.O_WRONLY |
            constants.O_CREAT |
            constants.O_EXCL |
            constants.O_NOFOLLOW,
          0o644,
        );
        const buffer = Buffer.alloc(256 * 1024);
        let position = 0;
        for (;;) {
          const { bytesRead } = await source.read(
            buffer,
            0,
            buffer.length,
            position,
          );
          if (!bytesRead) break;
          let offset = 0;
          while (offset < bytesRead) {
            const { bytesWritten } = await dest.write(
              buffer,
              offset,
              bytesRead - offset,
              position + offset,
            );
            if (!bytesWritten)
              throw Error("Não foi possível concluir a escrita.");
            offset += bytesWritten;
          }
          position += bytesRead;
        }
        if (!unchanged(plan.st, await source.stat()))
          fail(
            409,
            "O arquivo mudou durante a cópia; a origem foi preservada.",
          );
        await dest.sync();
        // Preserva permissões da origem: o Foundry (outro usuário/grupo) precisa continuar lendo.
        await dest.chmod(plan.st.mode & 0o7777);
        await dest.utimes(plan.st.atime, plan.st.mtime);
      } finally {
        await dest?.close();
        await source.close();
      }
    }
  }
  async function verifyPlan(parent, plan) {
    await inspect(parent, plan.name, plan.st, { links: plan.link });
    if (!plan.children) return;
    const h = await openDirectory(parent, plan.name, plan.st);
    try {
      const names = await fs.readdir(fdPath(h));
      if (
        names.length !== plan.children.length ||
        names.some((n) => !plan.children.some((c) => c.name === n))
      )
        fail(409, "O conteúdo da pasta mudou; a origem foi preservada.");
      for (const child of plan.children) await verifyPlan(h, child);
    } finally {
      await h.close();
    }
  }
  async function removePlan(parent, plan) {
    // Não usa rm recursive: itens novos após o planejamento nunca entram implicitamente na exclusão.
    const st = await inspect(parent, plan.name, undefined, { links: plan.link });
    if (!same(st, plan.st) || (!plan.children && !unchanged(st, plan.st)))
      fail(409, "O item mudou antes da exclusão.");
    if (plan.children) {
      const h = await openDirectory(parent, plan.name, plan.st);
      try {
        for (const child of plan.children) await removePlan(h, child);
      } finally {
        await h.close();
      }
      await fs.rmdir(childPath(parent, plan.name)); // ENOTEMPTY preserva itens que surgiram depois.
    } else await fs.unlink(childPath(parent, plan.name));
  }
  /**
   * Move sem copiar. Retorna true se moveu, false se o sistema exige cópia.
   * Arquivo: link() falha com EEXIST se o destino existe (reserva atômica) e depois unlink().
   * Pasta: mkdir() reserva o destino e rename() o substitui — o Linux só aceita se estiver vazio.
   */
  async function tryFastMove(srcParent, name, st, dstParent, dstName) {
    const from = childPath(srcParent, name);
    const to = childPath(dstParent, dstName);
    if (st.isDirectory()) {
      await fs.mkdir(to, { mode: 0o755 }); // EEXIST => 409, nada foi alterado
      try {
        await fs.rename(from, to);
        return true;
      } catch (e) {
        await fs.rmdir(to).catch(() => {});
        if (NO_FAST_MOVE.has(e.code)) return false;
        throw e;
      }
    }
    try {
      await fs.link(from, to);
    } catch (e) {
      if (NO_FAST_MOVE.has(e.code)) return false;
      throw e;
    }
    try {
      await fs.unlink(from);
    } catch (e) {
      await fs.unlink(to).catch(() => {});
      throw e;
    }
    return true;
  }
  async function list(parts) {
    let handle = rootHandle;
    let owned = false;
    if (parts.length) {
      handle = await withParent(parts, async (p) =>
        openDirectory(p.handle, p.name),
      );
      owned = true;
    }
    try {
      const items = [];
      for (const name of await fs.readdir(fdPath(handle))) {
        try {
          const st = await fs.lstat(childPath(handle, name));
          if (st.isSymbolicLink() || (!st.isDirectory() && !st.isFile()))
            continue;
          items.push({
            name,
            path: [...parts, name].join("/"),
            dir: st.isDirectory(),
            size: st.size,
            modified: st.mtime.toISOString(),
            ...(locked([...parts, name]) ? { locked: true } : {}),
          });
        } catch (e) {
          if (e.code !== "ENOENT") throw e;
        }
      }
      items.sort(
        (a, b) =>
          Number(b.dir) - Number(a.dir) ||
          a.name.localeCompare(b.name, "pt-BR"),
      );
      return { path: parts.join("/"), items, publicBase, version: VERSION, trash: !!trashParts };
    } finally {
      if (owned) await handle.close();
    }
  }
  async function hardDelete(src) {
    const plan = await scan(src.handle, src.name, { links: true });
    await verifyPlan(src.handle, plan);
    try {
      await removePlan(src.handle, plan);
    } catch (e) {
      e.partial = true;
      throw e;
    }
    return { ok: true };
  }
  /* ---- lixeira: <trashDir>/<id>/{.origem.json, <nome>} ---- */
  const trashPath = (...rest) => [...trashParts, ...rest].join("/");
  const newId = () => {
    const d = new Date().toISOString().replace(/[-:T]/g, "").slice(0, 14);
    return `${d.slice(0, 8)}-${d.slice(8)}-${randomBytes(2).toString("hex")}`;
  };
  async function readMeta(id) {
    return withParent([...trashParts, id, META], async (p) => {
      const h = await fs.open(childPath(p.handle, p.name), constants.O_RDONLY | constants.O_NOFOLLOW);
      try {
        return JSON.parse(await h.readFile("utf8"));
      } finally {
        await h.close();
      }
    });
  }
  async function writeMeta(id, meta) {
    await withParent([...trashParts, id, META], async (p) => {
      const h = await fs.open(
        childPath(p.handle, p.name),
        constants.O_WRONLY | constants.O_CREAT | constants.O_EXCL | constants.O_NOFOLLOW,
        0o644,
      );
      try {
        await h.writeFile(JSON.stringify(meta));
      } finally {
        await h.close();
      }
    });
  }
  async function toTrash(parts) {
    try {
      await operate({ action: "mkdir", path: trashPath() }, true);
    } catch (e) {
      if (e.code !== "EEXIST") throw e;
    }
    const id = newId();
    const name = parts.at(-1);
    await operate({ action: "mkdir", path: trashPath(id) }, true);
    try {
      await writeMeta(id, { path: parts.join("/"), name, deletedAt: new Date().toISOString() });
      await operate({ action: "move", path: parts.join("/"), destination: trashPath(id, name) }, true);
    } catch (e) {
      await withParent([...trashParts, id], hardDelete).catch(() => {});
      throw e;
    }
    return { ok: true, trashed: id };
  }
  async function trashIds() {
    let handle;
    try {
      handle = await withParent(trashParts, (p) => openDirectory(p.handle, p.name));
    } catch (e) {
      if (e.code === "ENOENT") return [];
      throw e;
    }
    try {
      return (await fs.readdir(fdPath(handle))).filter((n) => ID_PATTERN.test(n)).sort().reverse();
    } finally {
      await handle.close();
    }
  }
  async function trashEntry(id) {
    const meta = await readMeta(id);
    let item = {};
    await withParent([...trashParts, id], async (p) => {
      const h = await openDirectory(p.handle, p.name);
      try {
        const name = (await fs.readdir(fdPath(h))).find((n) => n !== META);
        if (name) {
          const st = await fs.lstat(childPath(h, name));
          item = { name, dir: st.isDirectory(), size: st.isDirectory() ? null : st.size };
        }
      } finally {
        await h.close();
      }
    });
    return { id, original: meta.path, deletedAt: meta.deletedAt, ...item };
  }
  async function trashAction(q) {
    if (!trashParts) fail(400, "A lixeira está desativada");
    if (q.action === "trash") {
      const items = [];
      for (const id of await trashIds())
        items.push(await trashEntry(id).catch(() => ({ id, original: null, deletedAt: null, name: id })));
      return { items };
    }
    const purgeOne = (id) => withParent([...trashParts, id], hardDelete);
    if (q.action === "empty") {
      let removed = 0;
      for (const id of await trashIds()) {
        await purgeOne(id);
        removed++;
      }
      return { ok: true, removed };
    }
    if (typeof q.id !== "string" || !ID_PATTERN.test(q.id)) fail(400, "Identificador da lixeira inválido");
    if (q.action === "purge") return purgeOne(q.id);
    // restore
    let meta;
    try {
      meta = await readMeta(q.id);
    } catch {
      fail(404, "Item da lixeira não encontrado");
    }
    const original = segments(meta.path);
    if (!original.length || insideProtected(original) || touchesTrash(original)) denyProtected();
    try {
      await operate({ action: "move", path: trashPath(q.id, meta.name), destination: original.join("/") }, true);
    } catch (e) {
      if (e.code === "ENOENT") fail(404, "A pasta original não existe mais; recrie-a e tente de novo");
      throw e;
    }
    await purgeOne(q.id); // sobrou só o .origem.json
    return { ok: true, restored: original.join("/") };
  }
  async function operate(q, trusted = false, scope = null) {
    if (
      !q ||
      typeof q !== "object" ||
      Array.isArray(q) ||
      !(PATH_ACTIONS.has(q.action) || TRASH_ACTIONS.has(q.action) || AUTH_ACTIONS.has(q.action))
    )
      fail(400, "Requisição inválida");
    const allowed = [
      "action",
      ...(PATH_ACTIONS.has(q.action) ? ["path"] : []),
      ...(["copy", "move", "rename"].includes(q.action) ? ["destination"] : []),
      ...(["restore", "purge"].includes(q.action) ? ["id"] : []),
      ...(AUTH_ACTIONS.has(q.action) ? ["sub", "root", "roots", "ttl"] : []),
    ];
    if (Object.keys(q).some((k) => !allowed.includes(k)))
      fail(400, "Campo não permitido");
    if (scope && !PATH_ACTIONS.has(q.action)) fail(403, "Esta ação é só do mestre");
    if (AUTH_ACTIONS.has(q.action)) return authAction(q);
    if (TRASH_ACTIONS.has(q.action)) return trashAction(q);
    const parts = segments(
      q.path === undefined && q.action === "list" ? "" : q.path,
    );
    if (scope && !inScope(scope, parts)) fail(403, "Fora da pasta liberada para este usuário");
    if (q.action === "list") return list(parts);
    if (!parts.length) fail(403, "Raiz protegida");
    if (scope && q.action !== "mkdir" && scope.roots.some((r) => r.length === parts.length)) fail(403, "A pasta liberada não pode ser alterada por inteiro");
    return withParent(parts, async (src) => {
      if (q.action === "mkdir") {
        if (!trusted && insideProtected(parts)) denyProtected();
        if (!trusted && touchesTrash(parts)) denyTrash();
        await fs.mkdir(childPath(src.handle, src.name), { mode: 0o755 });
        return { ok: true };
      }
      if (q.action === "delete") {
        if (!trusted && locked(parts)) denyProtected();
        if (!trusted && touchesTrash(parts)) denyTrash();
        const st = await fs.lstat(childPath(src.handle, src.name));
        // Sem lixeira (ou só um link simbólico): exclusão direta, como antes.
        if (!trashParts || st.isSymbolicLink()) return hardDelete(src);
        // Confere tipos e tamanho da árvore antes de mover para a lixeira.
        await scan(src.handle, src.name, { links: true }, { count: 0, max: maxDeleteEntries });
        return toTrash(parts);
      }
      const targetParts = segments(q.destination);
      if (!targetParts.length) fail(403, "Raiz protegida");
      if (scope && !inScope(scope, targetParts)) fail(403, "Fora da pasta liberada para este usuário");
      if (!trusted) {
        if (q.action !== "copy" && locked(parts)) denyProtected();
        if (insideProtected(targetParts)) denyProtected();
        if (touchesTrash(targetParts) || (q.action !== "copy" && touchesTrash(parts))) denyTrash();
      }
      if (targetParts.join("/") === parts.join("/"))
        fail(409, "Origem e destino iguais");
      if (targetParts.join("/").startsWith(parts.join("/") + "/"))
        fail(400, "Não é permitido colocar uma pasta dentro dela mesma");
      return withParent(targetParts, async (dst) => {
        if (await exists(childPath(dst.handle, dst.name)))
          fail(409, "O destino já existe");
        const moving = q.action !== "copy";
        if (moving && fastMove) {
          // Mover/renomear não precisa varrer a árvore: o rename leva tudo junto.
          const st = await inspect(src.handle, src.name);
          if (await tryFastMove(src.handle, src.name, st, dst.handle, dst.name))
            return { ok: true };
        }
        const plan = await scan(src.handle, src.name);
        try {
          await copyPlan(src.handle, plan, dst.handle, dst.name);
          if (moving) {
            await verifyPlan(src.handle, plan);
            await removePlan(src.handle, plan);
          }
        } catch (e) {
          e.partial = true;
          e.destination = targetParts.join("/");
          throw e;
        }
        return { ok: true };
      });
    });
  }
  const server = http.createServer(async (req, res) => {
    const respond = (status, data) => {
      if (res.destroyed || res.writableEnded) return;
      res.writeHead(status, {
        "Content-Type": "application/json; charset=utf-8",
        "Cache-Control": "no-store",
        "X-Content-Type-Options": "nosniff",
      });
      res.end(JSON.stringify(data));
    };
    let q;
    let scopeInfo = null;
    try {
      if (req.method !== "POST" || req.url !== "/api")
        fail(404, "Endpoint não encontrado");
      const provided = req.headers.authorization;
      if (typeof provided !== "string" || !provided.startsWith("Bearer "))
        fail(401, "Token inválido");
      const bearer = provided.slice(7);
      const a = Buffer.from(bearer),
        b = Buffer.from(token);
      let scope = null;
      if (a.length !== b.length || !timingSafeEqual(a, b)) {
        scope = verifyScoped(bearer);
        if (!scope) fail(401, "Token inválido");
        scopeInfo = scope.sub;
      }
      const chunks = [];
      let length = 0;
      let oversized = false;
      for await (const chunk of req) {
        length += chunk.length;
        if (length > MAX_BODY) {
          oversized = true;
          chunks.length = 0;
        } else if (!oversized) chunks.push(chunk);
      }
      if (oversized) fail(413, "Requisição muito grande");
      try {
        q = JSON.parse(
          new TextDecoder("utf-8", { fatal: true }).decode(
            Buffer.concat(chunks),
          ),
        );
      } catch {
        fail(400, "JSON ou UTF-8 inválido");
      }
      const result = await exclusive(() => operate(q, false, scope));
      if (log && q?.action !== "list")
        log({ ok: true, action: q.action, ...(AUTH_ACTIONS.has(q.action) ? { sub: q.sub, roots: q.roots ?? q.root } : { path: q.path, destination: q.destination, id: q.id, trashed: result?.trashed }), ...(scope ? { as: scope.sub } : {}) });
      respond(200, result);
    } catch (e) {
      const status =
        e.status ||
        {
          ENOENT: 404,
          EEXIST: 409,
          ELOOP: 403,
          ENOTDIR: 400,
          ENOTEMPTY: 409,
          EACCES: 403,
          EPERM: 403,
        }[e.code] ||
        500;
      const message = e.status
        ? e.message
        : {
            ENOENT: "Item não encontrado",
            EEXIST: "O destino já existe",
            ELOOP: "Links simbólicos não são permitidos",
            ENOTDIR: "Diretório inválido",
            ENOTEMPTY: "A pasta mudou e não está vazia",
            EACCES: "Permissão negada",
            EPERM: "Permissão negada",
          }[e.code] || "Erro interno";
      if (log && q && q.action && q.action !== "list")
        log({ ok: false, action: q.action, path: q.path, destination: q.destination, id: q.id, status, error: message, ...(scopeInfo ? { as: scopeInfo } : {}) });
      respond(status, {
        error: message,
        ...(e.partial ? { partial: true, destination: e.destination } : {}),
      });
    }
  });
  server.requestTimeout = 30000;
  server.headersTimeout = 15000;
  const start = () =>
    new Promise((resolve, reject) => {
      server.once("error", reject);
      server.listen(port, host, () => {
        server.removeListener("error", reject);
        resolve(server.address());
      });
    });
  const close = async () => {
    await new Promise((resolve) => server.close(resolve));
    await tail;
    await rootHandle.close();
  };
  return { server, start, close, root };
}
