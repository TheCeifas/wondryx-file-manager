import { createService, VERSION } from "./service.mjs";

const list = (value, fallback) => (value ?? fallback).split(",").map((p) => p.trim()).filter(Boolean);

try {
  const service = await createService({
    dataDir: process.env.AFM_DATA_DIR,
    token: process.env.AFM_API_TOKEN,
    host: process.env.AFM_HOST || "127.0.0.1",
    port: Number(process.env.AFM_PORT || 37841),
    publicBase: process.env.AFM_PUBLIC_BASE || null,
    fastMove: process.env.AFM_FAST_MOVE !== "0",
    maxEntries: Number(process.env.AFM_MAX_ENTRIES || 200000),
    // Travas (padrões relativos a AFM_DATA_DIR; "*" = qualquer nome de um nível):
    //  protect = subárvore somente leitura; pinned = o item em si não sai do lugar, o conteúdo pode.
    protect: list(process.env.AFM_PROTECT, "modules,systems,worlds/*/data,worlds/*/packs,worlds/*/world.json"),
    pinned: list(process.env.AFM_PINNED, "*,worlds/*"),
    // Lixeira: excluir move para lá. AFM_TRASH=0 volta à exclusão direta.
    trashDir: process.env.AFM_TRASH === "0" ? null : process.env.AFM_TRASH_DIR || "_lixeira",
    maxDeleteEntries: Number(process.env.AFM_MAX_DELETE_ENTRIES || 2000),
    // Registro de auditoria das operações que alteram arquivos (journalctl -u wondryx-file-manager).
    log: process.env.AFM_LOG === "0" ? null : (e) => console.log(JSON.stringify({ t: new Date().toISOString(), ...e })),
  });
  const address = await service.start();
  console.log(
    `Wondryx File Manager ${VERSION} — API em http://${address.address}:${address.port}/api; raiz ${service.root}`,
  );
  let closing = false;
  const shutdown = async () => {
    if (closing) return;
    closing = true;
    await service.close();
  };
  process.on("SIGINT", shutdown);
  process.on("SIGTERM", shutdown);
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
