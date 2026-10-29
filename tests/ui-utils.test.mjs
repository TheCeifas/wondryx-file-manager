import { test } from "node:test";
import assert from "node:assert/strict";
import {
  formatDate, validateEndpoint, readFavorites, nameOf, joinPath, parentPath, breadcrumbs,
  validateName, formatSize, fileKind, isPreviewable, sortItems, uniqueName,
  selectRange, publicUrl, foundryPath, parseTags, tagHex, parseTheme, themeImageUrl, THEME_DEFAULTS,
} from "../scripts/ui-utils.mjs";

const ORIGIN = "https://foundry.example";

for (const bad of ["/\\attacker.example/api", "//attacker.example/api", "https://attacker.example/api", "/api\n", "/api?token=x", "/api#f", "/\t/attacker.example/api", "", null, 3])
  test(`validateEndpoint recusa ${JSON.stringify(bad)}`, () =>
    assert.throws(() => validateEndpoint(bad, ORIGIN)));
test("validateEndpoint aceita caminho da mesma origem", () =>
  assert.equal(validateEndpoint("/wondryx-files-api/api", ORIGIN), "/wondryx-files-api/api"));

test("readFavorites: inválidos, duplicados, raiz e fora da raiz são descartados", () => {
  const st = (v) => ({ getItem: () => v });
  assert.deepEqual(readFavorites(st(null)), []);
  assert.deepEqual(readFavorites(st("{bad")), []);
  assert.deepEqual(readFavorites(st("42")), []);
  assert.deepEqual(readFavorites(st('["", "a", "a", "../x", "/abs", "b\\\\c", 3, "ok/sub"]')), ["a", "ok/sub"]);
  assert.deepEqual(readFavorites({ getItem: () => { throw Error("denied"); } }), []);
  assert.equal(readFavorites(st(JSON.stringify(Array.from({ length: 300 }, (_, i) => `p${i}`)))).length, 100);
});

test("caminhos", () => {
  assert.equal(nameOf("a/b/c.png"), "c.png");
  assert.equal(nameOf(""), "Data");
  assert.equal(joinPath("", "x"), "x");
  assert.equal(joinPath("a/b", "x"), "a/b/x");
  assert.equal(parentPath("a/b/c"), "a/b");
  assert.equal(parentPath("a"), "");
  assert.deepEqual(breadcrumbs("a/b"), [
    { label: "Data", path: "" }, { label: "a", path: "a" }, { label: "b", path: "a/b" },
  ]);
  assert.deepEqual(breadcrumbs(""), [{ label: "Data", path: "" }]);
});

test("validateName", () => {
  assert.equal(validateName("  ação.txt "), "ação.txt");
  for (const bad of ["", "   ", ".", "..", "a/b", "a\\b", "a\0b", "a\nb", null, "x".repeat(256)])
    assert.throws(() => validateName(bad), undefined, JSON.stringify(bad));
  assert.equal(validateName("é".repeat(127)).length, 127); // 254 bytes
  assert.throws(() => validateName("é".repeat(128))); // 256 bytes
});

test("formatSize", () => {
  assert.equal(formatSize(0), "0 B");
  assert.equal(formatSize(1023), "1023 B");
  assert.equal(formatSize(1536), "1,5 KB");
  assert.equal(formatSize(5 * 1024 * 1024), "5,0 MB");
  assert.equal(formatSize(300 * 1024 * 1024), "300 MB");
  assert.equal(formatSize(3 * 1024 ** 3), "3,0 GB");
  assert.equal(formatSize(-1), "—");
  assert.equal(formatSize(NaN), "—");
});

test("fileKind / isPreviewable", () => {
  assert.equal(fileKind("MAPA.WEBP"), "image");
  assert.equal(fileKind("a.mp3"), "audio");
  assert.equal(fileKind("a.webm"), "video");
  assert.equal(fileKind("system.json"), "code");
  assert.equal(fileKind(".gitignore"), "file");
  assert.equal(fileKind("semextensao"), "file");
  assert.equal(isPreviewable("a.png"), true);
  assert.equal(isPreviewable("a.json"), false);
});

test("sortItems: pastas primeiro, ordem natural, tamanho e data", () => {
  const items = [
    { name: "img10.png", dir: false, size: 5, modified: "2026-01-02T00:00:00Z" },
    { name: "img2.png", dir: false, size: 50, modified: "2026-01-01T00:00:00Z" },
    { name: "zeta", dir: true, size: 4096, modified: "2026-01-03T00:00:00Z" },
    { name: "Alfa", dir: true, size: 4096, modified: "2026-01-04T00:00:00Z" },
  ];
  assert.deepEqual(sortItems(items).map((i) => i.name), ["Alfa", "zeta", "img2.png", "img10.png"]);
  assert.deepEqual(sortItems(items, "name", "desc").map((i) => i.name), ["zeta", "Alfa", "img10.png", "img2.png"]);
  assert.deepEqual(sortItems(items, "size", "desc").filter((i) => !i.dir).map((i) => i.name), ["img2.png", "img10.png"]);
  assert.deepEqual(sortItems(items, "modified").filter((i) => !i.dir).map((i) => i.name), ["img2.png", "img10.png"]);
  assert.equal(items[0].name, "img10.png", "não muta o original");
});

test("uniqueName", () => {
  assert.equal(uniqueName("a.png", new Set()), "a - cópia.png");
  assert.equal(uniqueName("a.png", new Set(["a - cópia.png"])), "a - cópia 2.png");
  assert.equal(uniqueName("pasta", new Set(["pasta - cópia", "pasta - cópia 2"])), "pasta - cópia 3");
  assert.equal(uniqueName(".env", new Set()), ".env - cópia");
});

test("selectRange", () => {
  const o = ["a", "b", "c", "d"];
  assert.deepEqual(selectRange(o, "b", "d"), ["b", "c", "d"]);
  assert.deepEqual(selectRange(o, "d", "b"), ["b", "c", "d"]);
  assert.deepEqual(selectRange(o, "zz", "c"), ["c"]);
  assert.deepEqual(selectRange(o, "a", "zz"), []);
});

test("publicUrl codifica nomes e respeita o prefixo", () => {
  assert.equal(publicUrl("/media-afm/", "mapas/ação #1.webp", ORIGIN), `${ORIGIN}/media-afm/mapas/a%C3%A7%C3%A3o%20%231.webp`);
  assert.equal(publicUrl("/", "a.png", ORIGIN), `${ORIGIN}/a.png`);
  assert.equal(publicUrl(null, "a.png", ORIGIN), null);
});

test("foundryPath: caminho Data para upload/campos do Foundry", () => {
  assert.equal(foundryPath("/", "assets/mapas"), "assets/mapas");
  assert.equal(foundryPath("/", ""), "");
  assert.equal(foundryPath("/media-afm/", "mapas"), "media-afm/mapas");
  assert.equal(foundryPath("/media%20afm/", "x"), "media afm/x");
  assert.equal(foundryPath("/foundry/media-afm/", "x", "foundry"), "media-afm/x");
  assert.equal(foundryPath("/foundry/", "x", "/foundry/"), "x");
  assert.equal(foundryPath("/outro/media/", "x", "foundry"), "outro/media/x");
  assert.equal(foundryPath(null, "x"), null);
});

test("formatDate: ausência de data (modo nativo) vira traço, não 1970", () => {
  assert.equal(formatDate(null), "—");
  assert.equal(formatDate(undefined), "—");
  assert.equal(formatDate("lixo"), "—");
  assert.match(formatDate("2026-10-27T12:00:00Z", "pt-BR"), /27\/10\/2026/);
});

test("parseTags descarta lixo e limita etiqueta", () => {
  assert.deepEqual(parseTags("{"), {});
  assert.deepEqual(parseTags("[1]"), {});
  const t = parseTags(JSON.stringify({ a: { c: "red", l: "  x".padEnd(60, "y") }, b: { c: "nope", l: "" }, c: 5, d: { c: "blue" } }));
  assert.equal(t.a.c, "red");
  assert.equal(t.a.l.length, 24);
  assert.ok(!("b" in t) && !("c" in t));
  assert.deepEqual(t.d, { c: "blue", l: "" });
  assert.equal(tagHex({ c: "red" }), "#ef5a6f");
  assert.equal(tagHex({ c: "" }), null);
});
test("parseTheme aplica limites e recusa imagem com aspas", () => {
  assert.deepEqual(parseTheme("lixo"), THEME_DEFAULTS);
  const t = parseTheme(JSON.stringify({ img: "worlds/a b/c.webp", blur: 999, opacity: -5, grad: "x" }));
  assert.equal(t.img, "worlds/a b/c.webp");
  assert.equal(t.blur, 40);
  assert.equal(t.opacity, 20);
  assert.equal(t.grad, THEME_DEFAULTS.grad);
  assert.equal(parseTheme(JSON.stringify({ img: 'x");background:url("y' })).img, "");
});
test("themeImageUrl codifica segmentos sem duplicar a codificação", () => {
  assert.equal(themeImageUrl("worlds/a b/c%20d.webp"), "/worlds/a%20b/c%20d.webp");
  assert.equal(themeImageUrl("/Mestre NÃO MEXER./x.png"), "/Mestre%20N%C3%83O%20MEXER./x.png");
  assert.equal(themeImageUrl("https://x.test/a.png"), "https://x.test/a.png");
  assert.equal(themeImageUrl(""), "");
  assert.equal(themeImageUrl("a/%E0%A4%A.png"), "/a/%25E0%25A4%25A.png");
});
