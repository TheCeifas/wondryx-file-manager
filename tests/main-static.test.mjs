import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const root = new URL("../", import.meta.url);
const read = (path) => readFileSync(new URL(path, root), "utf8");
const main = read("scripts/main.js");
const css = read("styles/main.css");
const manifest = JSON.parse(read("module.json"));

test("versão do módulo e da interface coincidem", () => {
  assert.equal(main.match(/const VERSION = "([^"]+)"/)[1], manifest.version);
});

test("o id do módulo continua o mesmo e o nome exibido é Wondryx File Manager", () => {
  assert.equal(manifest.id, "wondryx-file-manager");
  assert.equal(manifest.title, "Wondryx File Manager");
  assert.ok(!/Arcane File Manager/.test(main + css + read("README.md")));
});

test("this.$ já é o .afm-shell (não procurar .afm-shell dentro dele)", () => {
  assert.ok(!main.includes('this.q(".afm-shell")'));
  assert.ok(main.includes('this.$.classList.toggle("afm-picking"'));
});

test("o reset de botões não atinge os controles do cabeçalho da janela (ícone do X)", () => {
  // :where() mantém a especificidade antiga (as regras de .afm-btn continuam vencendo) e deixa o cabeçalho de fora.
  assert.match(css, /^\.afm-app button:where\(:not\(\.header-control\)\) \{\s*all: unset;/m);
  assert.ok(!/^\.afm-app button \{\s*all: unset;/m.test(css));
});

test("modo Selecionar: barra, ações e seletor de pasta existem", () => {
  for (const act of ["pick", "pickall", "pickclear", "copyto", "moveto"]) assert.ok(main.includes(`case "${act}"`), act);
  assert.ok(main.includes("data-pickbar") && main.includes("async chooseFolder("));
  assert.ok(main.includes("else if (e.ctrlKey || e.metaKey || this.s.pick)"));
});

test("diálogos com callback render usam DialogV2.wait/prompt (new DialogV2 ignora o render)", () => {
  assert.ok(!/new D\(\{[^}]*render:/s.test(main));
  assert.ok((main.match(/D\.wait\(\{/g) ?? []).length >= 2);
});

test("ícone na barra lateral: botão só para GM, no lugar do antigo, com hook de renderização", () => {
  assert.ok(main.includes("function mountSidebarButton()"));
  assert.ok(main.includes('Hooks.on("renderSidebar", mountSidebarButton)'));
  assert.ok(css.includes("#sidebar-tabs .wfm-sidebar-launcher::before"));
});

test("todo diálogo do módulo usa a classe afm-popup (estilo do Wondryx)", () => {
  const calls = (main.match(/D\.(wait|prompt|confirm)\(\{/g) ?? []).length;
  const themed = (main.match(/(D\.(wait|prompt|confirm)\(\{\s*classes: \["afm-popup"\])/g) ?? []).length;
  assert.ok(calls >= 7);
  assert.equal(themed, calls);
  assert.ok(css.includes(".afm-popup .form-footer button"));
});

test("cores/etiquetas e personalização: ações, armazenamento e camada de fundo", () => {
  for (const a of ["tag", "theme"]) assert.ok(main.includes(`case "${a}"`), a);
  assert.ok(main.includes('"afm-tags"') && main.includes('"afm-theme"'));
  assert.ok(main.includes("data-bg-img") && css.includes(".afm-bg-img") && css.includes("blur(var(--afm-blur"));
  assert.ok(css.includes(".afm-item.afm-tagged"));
});

test("o módulo não referencia mais o id antigo", () => {
  assert.ok(!/arcane/i.test(main + read("module.json") + read("deploy/afm.compose.yml").replace(/arcane-files-api/g, "")));
});

test("acesso por usuário: configuração do mundo, atalho liberado e serviço só para o mestre", () => {
  assert.ok(main.includes('game.settings.register(ID, "access"') && main.includes("const canUse ="));
  assert.ok(main.includes("function openAccessDialog()") || main.includes("async function openAccessDialog()"));
  assert.ok(main.includes("function loadSession()") && main.includes('"afm-stoken"')); // jogador nunca herda o token do mestre
  assert.ok(!/restricted: true,\s*onDown/.test(main));
});

test("seletor de arquivos do Foundry é substituído só quando seguro", () => {
  assert.ok(main.includes("class WondryxFilePicker extends Base") && main.includes("function shouldTakePicker("));
  assert.ok(main.includes("fp.options?.tileSize") && main.includes("PUBLIC_DIRS"));
  assert.ok(main.includes('fp.field.dispatchEvent(new Event("change"'));
});

test("mundo ativo: tudo passa por clampPath/inRoot e a chave do jogador vem do mestre pelo socket", () => {
  assert.ok(main.includes("function rootsFor(") && main.includes("const clampPath =") && main.includes("const inRoot ="));
  assert.ok(main.includes("path = clampPath(path ??") && main.includes("if (!inRoot(folder) || !paths.every(inRoot))"));
  assert.ok(main.includes('call("mint"') && main.includes("async function grantFor(user)") && main.includes("!canManage(user)"));
  assert.ok(main.includes("AES-GCM") && main.includes('name: "ECDH"') && !main.includes("game.socket")); // entrega cifrada por flags, sem socket
  assert.ok(main.includes('game.settings.register(ID, "manage"') && main.includes('game.settings.register(ID, "restrictWorld"'));
});

test("pasta por ficha: criada pelo GM, jogador só enxerga a própria; chave vale só para essas pastas", () => {
  assert.ok(main.includes("const actorFolder =") && main.includes("async function ensureActorFolder(actor)"));
  assert.ok(main.includes('Hooks.on("createActor"') && main.includes("a.ownership?.[user.id] === owner"));
  assert.ok(main.includes("call(\"mint\", { sub: user.id, roots, ttl") && main.includes("if (!roots.length) return"));
  assert.ok(main.includes('game.settings.register(ID, "folders"'));
});

test("chave do mestre: lembrada no navegador do GM/assistente, entregue cifrada a outro GM online, nunca em documento do mundo; só o GM mexe em permissões", () => {
  assert.ok(main.includes('"afm-gmtoken"') && main.includes("payload = { master: session.token }") && main.includes("typeof data.master"));
  assert.ok(!/JournalEntry\.create|game\.journal/.test(main)); // o Foundry envia documentos (até os "ocultos") aos jogadores
  assert.ok(main.includes("const isRealGM =") && main.includes('a === "access" && !isRealGM()') && main.includes("if (!isRealGM()) return notify"));
});
