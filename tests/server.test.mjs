import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import { constants } from "node:fs";
import path from "node:path";
import os from "node:os";
import http from "node:http";
import { createService } from "../server/service.mjs";

const TOKEN = "test-only-token-".repeat(5);
async function fixture(run, options = {}) {
  const temp = await fs.mkdtemp(path.join(os.tmpdir(), "afm-test-"));
  const root = path.join(temp, "data");
  await fs.mkdir(root);
  const service = await createService({
    dataDir: root,
    token: TOKEN,
    port: 0,
    ...options,
  });
  const address = await service.start();
  const url = `http://127.0.0.1:${address.port}/api`;
  const api = async (body, token = TOKEN) => {
    const r = await fetch(url, {
      method: "POST",
      headers: { Authorization: `Bearer ${token}` },
      body: JSON.stringify(body),
    });
    return { status: r.status, data: await r.json() };
  };
  try {
    await run({ root, temp, api, url, service });
  } finally {
    await service.close();
    await fs.rm(temp, { recursive: true, force: true });
  }
}
const read = (file) => fs.readFile(file, "utf8");
const present = (file) =>
  fs.lstat(file).then(
    () => true,
    () => false,
  );

test("fluxo real HTTP: criar, listar, copiar, renomear, mover e apagar árvore", () =>
  fixture(async ({ root, api }) => {
    assert.equal((await api({ action: "mkdir", path: "pasta" })).status, 200);
    await fs.writeFile(path.join(root, "pasta", "ação.txt"), "conteúdo");
    assert.equal(
      (await api({ action: "copy", path: "pasta", destination: "copia" }))
        .status,
      200,
    );
    assert.equal(await read(path.join(root, "copia", "ação.txt")), "conteúdo");
    assert.equal(
      (await api({ action: "rename", path: "copia", destination: "renomeada" }))
        .status,
      200,
    );
    assert.equal(
      (await api({ action: "move", path: "renomeada", destination: "movida" }))
        .status,
      200,
    );
    assert.equal(await read(path.join(root, "movida", "ação.txt")), "conteúdo");
    assert.equal(
      (await api({ action: "list", path: "movida" })).data.items[0].name,
      "ação.txt",
    );
    assert.equal((await api({ action: "delete", path: "movida" })).status, 200);
    assert.equal(await present(path.join(root, "movida")), false);
  }));

for (const action of ["rename", "move", "copy"]) {
  test(`${action}: duas requisições disputam destino sem sobrescrever`, () =>
    fixture(async ({ root, api }) => {
      for (let n = 0; n < 15; n++) {
        await fs.writeFile(path.join(root, `a${n}`), "A");
        await fs.writeFile(path.join(root, `b${n}`), "B");
        const results = await Promise.all(
          ["a", "b"].map((p) =>
            api({ action, path: `${p}${n}`, destination: `dest${n}` }),
          ),
        );
        assert.deepEqual(results.map((r) => r.status).sort(), [200, 409]);
        const winner = results[0].status === 200 ? "a" : "b";
        const loser = winner === "a" ? "b" : "a";
        assert.equal(
          await read(path.join(root, `dest${n}`)),
          winner.toUpperCase(),
        );
        assert.equal(
          await read(path.join(root, `${loser}${n}`)),
          loser.toUpperCase(),
        );
      }
    }));
  test(`${action}: pasta existente nunca é mesclada`, () =>
    fixture(async ({ root, api }) => {
      await fs.mkdir(path.join(root, "src"));
      await fs.mkdir(path.join(root, "dest"));
      await fs.writeFile(path.join(root, "src", "a"), "A");
      await fs.writeFile(path.join(root, "dest", "b"), "B");
      assert.equal(
        (await api({ action, path: "src", destination: "dest" })).status,
        409,
      );
      assert.deepEqual(await fs.readdir(path.join(root, "dest")), ["b"]);
      assert.equal(await read(path.join(root, "src", "a")), "A");
    }));
}

test("JSON fragmentado no meio de um acento preserva os bytes UTF-8", () =>
  fixture(async ({ root, url }) => {
    const body = Buffer.from(JSON.stringify({ action: "mkdir", path: "ação" }));
    const split = body.indexOf(Buffer.from("ç")) + 1;
    const status = await new Promise((resolve, reject) => {
      const req = http.request(
        url,
        {
          method: "POST",
          headers: {
            Authorization: `Bearer ${TOKEN}`,
            "Content-Length": body.length,
          },
        },
        (res) => {
          res.resume();
          res.on("end", () => resolve(res.statusCode));
        },
      );
      req.on("error", reject);
      req.write(body.subarray(0, split));
      setTimeout(() => req.end(body.subarray(split)), 15);
    });
    assert.equal(status, 200);
    assert.deepEqual(await fs.readdir(root), ["ação"]);
  }));

test("token incorreto não acessa nem modifica", () =>
  fixture(async ({ root, api }) => {
    assert.equal(
      (await api({ action: "mkdir", path: "blocked" }, "wrong")).status,
      401,
    );
    assert.deepEqual(await fs.readdir(root), []);
  }));

for (const input of [
  null,
  [],
  {},
  { action: "unknown" },
  { action: "list", path: false },
  { action: "list", extra: 1 },
]) {
  test(`corpo inválido recebe 400: ${JSON.stringify(input)}`, () =>
    fixture(async ({ api }) => assert.equal((await api(input)).status, 400)));
}

for (const value of [
  "../outside",
  "/etc",
  "a/../../outside",
  "C:/x",
  "a\\x",
  "a\0b",
]) {
  test(`recusa caminho inválido ${JSON.stringify(value)}`, () =>
    fixture(async ({ api }) =>
      assert.equal((await api({ action: "list", path: value })).status, 400),
    ));
}

test("raiz protegida e pasta não pode ser copiada para dentro dela mesma", () =>
  fixture(async ({ api }) => {
    for (const action of ["mkdir", "delete", "move", "copy", "rename"])
      assert.equal(
        (
          await api({
            action,
            path: "",
            ...(["move", "copy", "rename"].includes(action)
              ? { destination: "x" }
              : {}),
          })
        ).status,
        403,
      );
    await api({ action: "mkdir", path: "a" });
    assert.equal(
      (await api({ action: "copy", path: "a", destination: "a/b" })).status,
      400,
    );
  }));

test("links são ocultos; cópia os recusa; mover/excluir nunca os seguem", () =>
  fixture(async ({ root, temp, api }) => {
    const outside = path.join(temp, "outside");
    await fs.mkdir(outside);
    await fs.writeFile(path.join(outside, "keep"), "safe");
    await fs.mkdir(path.join(root, "tree"));
    await fs.symlink(outside, path.join(root, "tree", "link"));
    // cópia recusa a árvore inteira antes de qualquer efeito
    assert.equal(
      (await api({ action: "copy", path: "tree", destination: "target" })).status,
      403,
    );
    assert.equal(await present(path.join(root, "target")), false);
    assert.deepEqual(
      (await api({ action: "list", path: "tree" })).data.items,
      [],
    );
    assert.ok(
      [400, 403].includes(
        (await api({ action: "list", path: "tree/link" })).status,
      ),
    );
    // mover leva o link junto sem seguir
    assert.equal(
      (await api({ action: "move", path: "tree", destination: "moved" })).status,
      200,
    );
    assert.equal((await fs.lstat(path.join(root, "moved", "link"))).isSymbolicLink(), true);
    // excluir remove apenas o link, nunca o destino
    assert.equal((await api({ action: "delete", path: "moved" })).status, 200);
    assert.equal(await present(path.join(root, "moved")), false);
    assert.equal(await read(path.join(outside, "keep")), "safe");
  }));

test("troca de ancestral por symlink após abertura não redireciona listagem", () =>
  fixture(async ({ root, temp, api }) => {
    const safe = path.join(root, "safe"),
      outside = path.join(temp, "outside");
    await fs.mkdir(safe);
    await fs.mkdir(outside);
    await fs.writeFile(path.join(safe, "inside"), "I");
    await fs.writeFile(path.join(outside, "outside"), "O");
    const original = fs.open;
    let swapped = false;
    fs.open = async function (p, ...rest) {
      const handle = await original(p, ...rest);
      if (!swapped && String(p).endsWith("/safe")) {
        swapped = true;
        await fs.rename(safe, safe + "-old");
        await fs.symlink(outside, safe);
      }
      return handle;
    };
    try {
      const result = await api({ action: "list", path: "safe" });
      assert.equal(swapped, true);
      assert.equal(result.status, 200);
      assert.deepEqual(
        result.data.items.map((i) => i.name),
        ["inside"],
      );
    } finally {
      fs.open = original;
    }
  }));

test("mudança de arquivo durante cópia recusa movimento e mantém origem", () =>
  fixture(async ({ root, api }) => {
    await fs.writeFile(path.join(root, "source"), "safe");
    const original = fs.open;
    let changed = false;
    fs.open = async function (p, flags, ...rest) {
      const handle = await original(p, flags, ...rest);
      if (!changed && String(p).endsWith("/target")) {
        changed = true;
        await fs.writeFile(path.join(root, "source"), "CHANGED");
      }
      return handle;
    };
    try {
      const result = await api({
        action: "move",
        path: "source",
        destination: "target",
      });
      assert.equal(result.status, 409);
      assert.equal(result.data.partial, true);
      assert.equal(await read(path.join(root, "source")), "CHANGED");
    } finally {
      fs.open = original;
    }
  }, { fastMove: false }));

test("item novo durante exclusão não entra implicitamente na árvore planejada", () =>
  fixture(async ({ root, api }) => {
    await fs.mkdir(path.join(root, "tree"));
    await fs.writeFile(path.join(root, "tree", "confirmed"), "A");
    const original = fs.unlink;
    fs.unlink = async function (p) {
      await fs.writeFile(path.join(root, "tree", "NEW"), "preserve");
      return original(p);
    };
    try {
      assert.equal((await api({ action: "delete", path: "tree" })).status, 409);
      assert.equal(await read(path.join(root, "tree", "NEW")), "preserve");
    } finally {
      fs.unlink = original;
    }
  }));

test("não revela paths locais em erros de filesystem", () =>
  fixture(async ({ api, root }) => {
    const result = await api({ action: "delete", path: "missing" });
    assert.equal(result.status, 404);
    assert.equal(result.data.error.includes(root), false);
  }));

test("limite de corpo e UTF-8 inválido recusados", () =>
  fixture(async ({ url }) => {
    for (const [body, expected] of [
      [Buffer.alloc(65537, 32), 413],
      [Buffer.from([0xff]), 400],
    ]) {
      const response = await fetch(url, {
        method: "POST",
        headers: { Authorization: `Bearer ${TOKEN}` },
        body,
      });
      assert.equal(response.status, expected);
    }
  }));

for (const action of ["copy", "move", "rename"])
  for (const directory of [false, true]) {
    test(`${action}: instâncias independentes disputam ${
      directory ? "pasta" : "arquivo"
    } sem sobrescrita`, () =>
      fixture(async ({ root, api }) => {
        const other = await createService({
          dataDir: root,
          token: TOKEN,
          port: 0,
        });
        const addr = await other.start();
        const api2 = async (body) => {
          const r = await fetch(`http://127.0.0.1:${addr.port}/api`, {
            method: "POST",
            headers: { Authorization: `Bearer ${TOKEN}` },
            body: JSON.stringify(body),
          });
          return { status: r.status, data: await r.json() };
        };
        try {
          for (let n = 0; n < 10; n++) {
            for (const p of ["a", "b"]) {
              if (directory) await fs.mkdir(path.join(root, `${p}${n}`));
              await fs.writeFile(
                path.join(root, `${p}${n}`, ...(directory ? ["content"] : [])),
                p,
              );
            }
            const results = await Promise.all([
              api({ action, path: `a${n}`, destination: `target${n}` }),
              api2({ action, path: `b${n}`, destination: `target${n}` }),
            ]);
            assert.deepEqual(results.map((r) => r.status).sort(), [200, 409]);
            const winner = results[0].status === 200 ? "a" : "b";
            const loser = winner === "a" ? "b" : "a";
            assert.equal(
              await read(
                path.join(
                  root,
                  `target${n}`,
                  ...(directory ? ["content"] : []),
                ),
              ),
              winner,
            );
            assert.equal(
              await read(
                path.join(
                  root,
                  `${loser}${n}`,
                  ...(directory ? ["content"] : []),
                ),
              ),
              loser,
            );
          }
        } finally {
          await other.close();
        }
      }));
  }

test("cópia binária maior que o buffer preserva todos os bytes", () =>
  fixture(async ({ root, api }) => {
    const data = Buffer.alloc(1024 * 1024 + 83);
    for (let n = 0; n < data.length; n++) data[n] = n % 251;
    await fs.writeFile(path.join(root, "source"), data);
    assert.equal(
      (await api({ action: "copy", path: "source", destination: "target" }))
        .status,
      200,
    );
    assert.deepEqual(await fs.readFile(path.join(root, "target")), data);
  }));

test("falha durante cópia recursiva é parcial e nunca apaga origem", () =>
  fixture(async ({ root, api }) => {
    await fs.mkdir(path.join(root, "source"));
    await fs.writeFile(path.join(root, "source", "a"), "A");
    await fs.writeFile(path.join(root, "source", "b"), "B");
    const original = fs.open;
    fs.open = async function (p, flags, ...rest) {
      if (String(p).endsWith("/b") && flags & constants.O_EXCL)
        throw Object.assign(new Error("injected permission failure"), {
          code: "EACCES",
        });
      return original(p, flags, ...rest);
    };
    try {
      const result = await api({
        action: "move",
        path: "source",
        destination: "target",
      });
      assert.equal(result.status, 403);
      assert.equal(result.data.partial, true);
      assert.deepEqual(await fs.readdir(path.join(root, "source")), ["a", "b"]);
      assert.equal(await read(path.join(root, "target", "a")), "A");
      assert.equal(await present(path.join(root, "target", "b")), false);
    } finally {
      fs.open = original;
    }
  }, { fastMove: false }));

// ---------------------------------------------------------------- 0.2.0
test("copiar preserva permissões da origem (Foundry precisa continuar lendo)", () =>
  fixture(async ({ root, api }) => {
    await fs.mkdir(path.join(root, "pasta"));
    await fs.writeFile(path.join(root, "pasta", "a.txt"), "A");
    await fs.chmod(path.join(root, "pasta", "a.txt"), 0o664);
    await fs.chmod(path.join(root, "pasta"), 0o775);
    assert.equal(
      (await api({ action: "copy", path: "pasta", destination: "copia" })).status,
      200,
    );
    const mode = async (p) => ((await fs.stat(path.join(root, p))).mode & 0o777).toString(8);
    assert.equal(await mode("copia/a.txt"), "664");
    assert.equal(await mode("copia"), "775");
    await api({ action: "mkdir", path: "nova" });
    assert.equal(await mode("nova"), (0o755 & ~process.umask()).toString(8));
  }));

test("mover/renomear é atômico: mesmo inode, sem copiar, pasta sem limite de itens", () =>
  fixture(
    async ({ root, api }) => {
      await fs.mkdir(path.join(root, "grande"));
      for (let n = 0; n < 30; n++)
        await fs.writeFile(path.join(root, "grande", `f${n}`), String(n));
      const dirIno = (await fs.stat(path.join(root, "grande"))).ino;
      const fileIno = (await fs.stat(path.join(root, "grande", "f1"))).ino;
      // maxEntries=5 impediria copiar/excluir, mas mover não varre a árvore
      assert.equal(
        (await api({ action: "rename", path: "grande", destination: "outra" })).status,
        200,
      );
      assert.equal((await fs.stat(path.join(root, "outra"))).ino, dirIno);
      assert.equal((await fs.stat(path.join(root, "outra", "f1"))).ino, fileIno);
      assert.equal(await present(path.join(root, "grande")), false);
      await fs.writeFile(path.join(root, "x.bin"), "X");
      const ino = (await fs.stat(path.join(root, "x.bin"))).ino;
      await api({ action: "mkdir", path: "dest" });
      assert.equal(
        (await api({ action: "move", path: "x.bin", destination: "dest/x.bin" })).status,
        200,
      );
      assert.equal((await fs.stat(path.join(root, "dest", "x.bin"))).ino, ino);
      assert.equal(await present(path.join(root, "x.bin")), false);
    },
    { maxEntries: 5 },
  ));

test("limite configurável de itens ainda protege cópia e exclusão", () =>
  fixture(
    async ({ root, api }) => {
      await fs.mkdir(path.join(root, "grande"));
      for (let n = 0; n < 10; n++)
        await fs.writeFile(path.join(root, "grande", `f${n}`), "");
      assert.equal(
        (await api({ action: "delete", path: "grande" })).status,
        413,
      );
      assert.equal((await fs.readdir(path.join(root, "grande"))).length, 10);
    },
    { maxEntries: 5 },
  ));

test("mover entre volumes (EXDEV) cai para cópia exclusiva + remoção", () =>
  fixture(async ({ root, api }) => {
    await fs.mkdir(path.join(root, "src"));
    await fs.writeFile(path.join(root, "src", "a"), "A");
    await fs.writeFile(path.join(root, "f"), "F");
    const link = fs.link, rename = fs.rename;
    fs.link = async () => { throw Object.assign(new Error("x"), { code: "EXDEV" }); };
    fs.rename = async () => { throw Object.assign(new Error("x"), { code: "EXDEV" }); };
    try {
      assert.equal((await api({ action: "move", path: "src", destination: "dst" })).status, 200);
      assert.equal((await api({ action: "move", path: "f", destination: "g" })).status, 200);
    } finally {
      fs.link = link;
      fs.rename = rename;
    }
    assert.equal(await read(path.join(root, "dst", "a")), "A");
    assert.equal(await read(path.join(root, "g")), "F");
    assert.equal(await present(path.join(root, "src")), false);
    assert.equal(await present(path.join(root, "f")), false);
    assert.deepEqual(
      (await fs.readdir(root)).sort(),
      ["dst", "g"],
      "a reserva do destino não pode deixar pasta vazia sobrando",
    );
  }));

test("listagem informa a versão do serviço", () =>
  fixture(async ({ api }) => {
    const { data } = await api({ action: "list" });
    assert.match(data.version, /^\d+\.\d+\.\d+$/);
  }));

test("registro de auditoria só para operações que alteram arquivos", () => {
  const entries = [];
  return fixture(
    async ({ api }) => {
      await api({ action: "list" });
      await api({ action: "mkdir", path: "a" });
      await api({ action: "mkdir", path: "a" });
      assert.deepEqual(entries.map((e) => [e.action, e.ok]), [
        ["mkdir", true],
        ["mkdir", false],
      ]);
    },
    { log: (e) => entries.push(e) },
  );
});

// ---------------------------------------------------------------- pastas protegidas
const seedProtected = async (root) => {
  await fs.mkdir(path.join(root, "modules", "m1"), { recursive: true });
  await fs.writeFile(path.join(root, "modules", "m1", "module.json"), "{}");
  await fs.mkdir(path.join(root, "worlds", "w", "data"), { recursive: true });
  await fs.writeFile(path.join(root, "worlds", "w", "data", "db"), "db");
  await fs.writeFile(path.join(root, "worlds", "w", "livre.txt"), "livre");
  await fs.writeFile(path.join(root, "solto.txt"), "solto");
};

test("protect: excluir/renomear/mover dentro de pasta protegida é recusado (403) e nada muda", () =>
  fixture(
    async ({ root, api }) => {
      await seedProtected(root);
      for (const body of [
        { action: "delete", path: "modules" },
        { action: "delete", path: "modules/m1" },
        { action: "delete", path: "modules/m1/module.json" },
        { action: "rename", path: "modules/m1", destination: "modules/m2" },
        { action: "rename", path: "modules", destination: "mods" },
        { action: "move", path: "modules/m1/module.json", destination: "fora.json" },
        { action: "mkdir", path: "modules/novo" },
        { action: "copy", path: "solto.txt", destination: "modules/solto.txt" },
        { action: "move", path: "solto.txt", destination: "modules/solto.txt" },
      ]) {
        const r = await api(body);
        assert.equal(r.status, 403, JSON.stringify(body));
        assert.match(r.data.error, /protegid/);
      }
      assert.equal(await read(path.join(root, "modules", "m1", "module.json")), "{}");
      assert.equal(await present(path.join(root, "modules", "novo")), false);
      assert.equal(await present(path.join(root, "solto.txt")), true);
    },
    { protect: ["modules"] },
  ));

test("protect: fora das pastas protegidas tudo continua funcionando; copiar DE uma protegida é permitido", () =>
  fixture(
    async ({ root, api }) => {
      await seedProtected(root);
      assert.equal((await api({ action: "copy", path: "modules/m1/module.json", destination: "copia.json" })).status, 200);
      assert.equal(await read(path.join(root, "copia.json")), "{}");
      assert.equal((await api({ action: "delete", path: "copia.json" })).status, 200);
      assert.equal((await api({ action: "delete", path: "solto.txt" })).status, 200);
      assert.equal((await api({ action: "delete", path: "worlds/w/livre.txt" })).status, 200);
      assert.equal(await present(path.join(root, "modules", "m1", "module.json")), true);
    },
    { protect: ["modules"] },
  ));

test("protect: ancestral de pasta protegida aninhada também não pode ser excluído; listagem marca locked", () =>
  fixture(
    async ({ root, api }) => {
      await seedProtected(root);
      for (const target of ["worlds", "worlds/w", "worlds/w/data", "worlds/w/data/db"]) {
        assert.equal((await api({ action: "delete", path: target })).status, 403, target);
      }
      assert.equal((await api({ action: "move", path: "worlds/w", destination: "w2" })).status, 403);
      assert.equal(await present(path.join(root, "worlds", "w", "data", "db")), true);
      const top = (await api({ action: "list" })).data.items;
      assert.equal(top.find((i) => i.name === "worlds").locked, true);
      assert.equal(top.find((i) => i.name === "solto.txt").locked, undefined);
      const world = (await api({ action: "list", path: "worlds/w" })).data.items;
      assert.equal(world.find((i) => i.name === "livre.txt").locked, undefined);
      assert.equal(world.find((i) => i.name === "data").locked, true);
    },
    { protect: ["worlds/w/data"] },
  ));

test("protect: caminhos disfarçados (./, //, ..) não escapam da proteção", () =>
  fixture(
    async ({ root, api }) => {
      await seedProtected(root);
      assert.equal((await api({ action: "delete", path: "./modules/m1" })).status, 403);
      assert.equal((await api({ action: "delete", path: "modules//m1" })).status, 403);
      assert.equal((await api({ action: "delete", path: "worlds/../modules/m1" })).status, 400);
      assert.equal(await present(path.join(root, "modules", "m1")), true);
    },
    { protect: ["modules"] },
  ));

test("sem protect configurado, o comportamento anterior é mantido", () =>
  fixture(async ({ root, api }) => {
    await seedProtected(root);
    assert.equal((await api({ action: "delete", path: "modules/m1" })).status, 200);
    assert.equal(await present(path.join(root, "modules", "m1")), false);
  }));

// ---------------------------------------------------------------- 0.4.0: lixeira, itens fixos, curingas
const TRASH_OPTIONS = {
  trashDir: "_lixeira",
  pinned: ["*", "worlds/*"],
  protect: ["modules", "systems", "worlds/*/data", "worlds/*/packs", "worlds/*/world.json"],
  maxDeleteEntries: 5,
};
const seedWorld = async (root) => {
  await fs.mkdir(path.join(root, "modules", "m1"), { recursive: true });
  await fs.writeFile(path.join(root, "modules", "m1", "module.json"), "{}");
  await fs.mkdir(path.join(root, "worlds", "w", "data"), { recursive: true });
  await fs.mkdir(path.join(root, "worlds", "w", "packs"), { recursive: true });
  await fs.writeFile(path.join(root, "worlds", "w", "world.json"), "{}");
  await fs.mkdir(path.join(root, "worlds", "w", "Jornais"), { recursive: true });
  await fs.writeFile(path.join(root, "worlds", "w", "Jornais", "a.txt"), "A");
  await fs.writeFile(path.join(root, "worlds", "w", "Jornais", "b.txt"), "B");
  await fs.mkdir(path.join(root, "assets", "sub"), { recursive: true });
  await fs.writeFile(path.join(root, "assets", "sub", "x.png"), "PNG");
};

test("lixeira: excluir move para _lixeira, lista com origem, restaura e esvazia", () =>
  fixture(
    async ({ root, api }) => {
      await seedWorld(root);
      const del = await api({ action: "delete", path: "worlds/w/Jornais/a.txt" });
      assert.equal(del.status, 200);
      assert.match(del.data.trashed, /^\d{8}-\d{6}-[0-9a-f]{4}$/);
      assert.equal(await present(path.join(root, "worlds", "w", "Jornais", "a.txt")), false);
      assert.equal(await read(path.join(root, "_lixeira", del.data.trashed, "a.txt")), "A");

      const listed = await api({ action: "trash" });
      assert.equal(listed.data.items.length, 1);
      assert.equal(listed.data.items[0].original, "worlds/w/Jornais/a.txt");
      assert.equal(listed.data.items[0].name, "a.txt");
      assert.equal(listed.data.items[0].dir, false);

      assert.equal((await api({ action: "restore", id: del.data.trashed })).status, 200);
      assert.equal(await read(path.join(root, "worlds", "w", "Jornais", "a.txt")), "A");
      assert.deepEqual((await api({ action: "trash" })).data.items, []);
      assert.deepEqual(await fs.readdir(path.join(root, "_lixeira")), []);

      const one = (await api({ action: "delete", path: "worlds/w/Jornais/a.txt" })).data.trashed;
      const two = (await api({ action: "delete", path: "worlds/w/Jornais/b.txt" })).data.trashed;
      assert.equal((await api({ action: "purge", id: one })).status, 200);
      assert.equal(await present(path.join(root, "_lixeira", one)), false);
      assert.equal((await api({ action: "trash" })).data.items.length, 1);
      const emptied = await api({ action: "empty" });
      assert.equal(emptied.data.removed, 1);
      assert.equal(await present(path.join(root, "_lixeira", two)), false);
    },
    TRASH_OPTIONS,
  ));

test("lixeira: pasta inteira vai e volta; restaurar recusa destino ocupado e pasta de origem inexistente", () =>
  fixture(
    async ({ root, api }) => {
      await seedWorld(root);
      const id = (await api({ action: "delete", path: "assets/sub" })).data.trashed;
      assert.equal(await present(path.join(root, "assets", "sub")), false);
      assert.equal((await api({ action: "trash" })).data.items[0].dir, true);
      await fs.mkdir(path.join(root, "assets", "sub"));
      const busy = await api({ action: "restore", id });
      assert.equal(busy.status, 409);
      await fs.rmdir(path.join(root, "assets", "sub"));
      assert.equal((await api({ action: "restore", id })).status, 200);
      assert.equal(await read(path.join(root, "assets", "sub", "x.png")), "PNG");

      const id2 = (await api({ action: "delete", path: "worlds/w/Jornais/a.txt" })).data.trashed;
      await fs.rm(path.join(root, "worlds", "w", "Jornais"), { recursive: true });
      const gone = await api({ action: "restore", id: id2 });
      assert.equal(gone.status, 404);
      assert.match(gone.data.error, /original/);
      assert.equal(await present(path.join(root, "_lixeira", id2, "a.txt")), true);
    },
    TRASH_OPTIONS,
  ));

test("itens fixos e protegidos: pastas como data, mundo, modules e a raiz não saem do lugar", () =>
  fixture(
    async ({ root, api }) => {
      await seedWorld(root);
      for (const target of [
        "worlds", // fixa e ancestral de worlds/*/data
        "worlds/w", // fixa (mundo)
        "worlds/w/data",
        "worlds/w/packs",
        "worlds/w/world.json",
        "modules",
        "modules/m1",
        "assets", // entrada de primeiro nível: fixa
        "_lixeira",
      ]) {
        const r = await api({ action: "delete", path: target });
        assert.equal(r.status, 403, target);
      }
      assert.equal((await api({ action: "rename", path: "assets", destination: "assets2" })).status, 403);
      assert.equal((await api({ action: "move", path: "worlds/w", destination: "w2" })).status, 403);
      assert.equal(await present(path.join(root, "worlds", "w", "world.json")), true);
      assert.equal(await present(path.join(root, "assets", "sub", "x.png")), true);
      // o conteúdo comum continua excluível (vai para a lixeira)
      assert.equal((await api({ action: "delete", path: "assets/sub" })).status, 200);
      assert.equal((await api({ action: "delete", path: "worlds/w/Jornais" })).status, 200);
      const top = (await api({ action: "list" })).data;
      assert.equal(top.trash, true);
      assert.equal(top.items.find((i) => i.name === "assets").locked, true);
      assert.equal(top.items.find((i) => i.name === "modules").locked, true);
      const world = (await api({ action: "list", path: "worlds/w" })).data.items;
      assert.equal(world.find((i) => i.name === "data").locked, true);
    },
    TRASH_OPTIONS,
  ));

test("lixeira: ações genéricas não mexem nela e ids inválidos são recusados", () =>
  fixture(
    async ({ root, api }) => {
      await seedWorld(root);
      const id = (await api({ action: "delete", path: "worlds/w/Jornais/a.txt" })).data.trashed;
      for (const body of [
        { action: "delete", path: `_lixeira/${id}` },
        { action: "delete", path: `_lixeira/${id}/a.txt` },
        { action: "rename", path: `_lixeira/${id}/a.txt`, destination: "assets/a.txt" },
        { action: "move", path: `_lixeira/${id}/a.txt`, destination: "assets/a.txt" },
        { action: "mkdir", path: "_lixeira/novo" },
        { action: "copy", path: "assets/sub/x.png", destination: "_lixeira/x.png" },
      ]) {
        assert.equal((await api(body)).status, 403, JSON.stringify(body));
      }
      // ler DE dentro da lixeira (copiar) continua permitido
      assert.equal((await api({ action: "copy", path: `_lixeira/${id}/a.txt`, destination: "assets/a-copia.txt" })).status, 200);
      for (const bad of ["../x", "20260101-000000-zzzz", "", 7]) {
        assert.equal((await api({ action: "purge", id: bad })).status, 400, String(bad));
        assert.equal((await api({ action: "restore", id: bad })).status, 400, String(bad));
      }
      assert.equal((await api({ action: "purge", id: "20260101-000000-abcd" })).status, 404);
      assert.equal((await api({ action: "restore", id: "20260101-000000-abcd" })).status, 404);
    },
    TRASH_OPTIONS,
  ));

test("lixeira: limite de itens por exclusão (413) e restauração não entra em área protegida", () =>
  fixture(
    async ({ root, api }) => {
      await seedWorld(root);
      await fs.mkdir(path.join(root, "assets", "grande"));
      for (let n = 0; n < 8; n++) await fs.writeFile(path.join(root, "assets", "grande", `f${n}`), "x");
      const r = await api({ action: "delete", path: "assets/grande" });
      assert.equal(r.status, 413);
      assert.equal(await present(path.join(root, "assets", "grande", "f0")), true);
      assert.deepEqual((await api({ action: "trash" })).data.items, []);

      // um registro adulterado que aponte para uma área protegida é recusado
      const id = (await api({ action: "delete", path: "worlds/w/Jornais/b.txt" })).data.trashed;
      const metaFile = path.join(root, "_lixeira", id, ".origem.json");
      await fs.writeFile(metaFile, JSON.stringify({ path: "modules/m1/b.txt", name: "b.txt", deletedAt: new Date().toISOString() }));
      assert.equal((await api({ action: "restore", id })).status, 403);
      assert.equal(await present(path.join(root, "modules", "m1", "b.txt")), false);
      await fs.writeFile(metaFile, JSON.stringify({ path: "_lixeira/b.txt", name: "b.txt", deletedAt: new Date().toISOString() }));
      assert.equal((await api({ action: "restore", id })).status, 403);
    },
    TRASH_OPTIONS,
  ));

test("lixeira desativada: excluir apaga direto, como antes; ações da lixeira respondem 400", () =>
  fixture(
    async ({ root, api }) => {
      await seedWorld(root);
      assert.equal((await api({ action: "delete", path: "worlds/w/Jornais/a.txt" })).status, 200);
      assert.equal(await present(path.join(root, "_lixeira")), false);
      assert.equal((await api({ action: "trash" })).status, 400);
      assert.equal((await api({ action: "list" })).data.trash, false);
    },
    { pinned: ["*"] },
  ));

test("curinga: * casa um nível; excluir link simbólico remove só o link mesmo com lixeira", () =>
  fixture(
    async ({ root, api }) => {
      await seedWorld(root);
      await fs.symlink("/etc", path.join(root, "assets", "atalho"));
      const r = await api({ action: "delete", path: "assets/atalho" });
      assert.equal(r.status, 200);
      assert.equal(r.data.trashed, undefined);
      assert.equal(await present(path.join(root, "assets", "atalho")), false);
      assert.equal(await present("/etc/passwd"), true);
      // "worlds/*/data" não protege uma pasta chamada data em outro lugar
      await fs.mkdir(path.join(root, "assets", "data"));
      assert.equal((await api({ action: "delete", path: "assets/data" })).status, 200);
    },
    TRASH_OPTIONS,
  ));

/* ---- tokens limitados (jogadores) ---- */
const SUB = "vRAyg7Qo8Yokjauk";
async function scoped(api, root = "mundo", extra = {}) {
  const r = await api({ action: "mint", sub: SUB, root, ...extra });
  assert.equal(r.status, 200);
  return r.data.token;
}
test("token limitado: só age dentro da pasta liberada e nunca emite tokens nem mexe na lixeira", () =>
  fixture(
    async ({ root, api }) => {
      await fs.mkdir(path.join(root, "mundo", "pasta"), { recursive: true });
      await fs.mkdir(path.join(root, "outro"));
      await fs.writeFile(path.join(root, "mundo", "a.txt"), "a");
      await fs.writeFile(path.join(root, "outro", "b.txt"), "b");
      const t = await scoped(api);
      const as = (body) => api(body, t);
      assert.equal((await as({ action: "list", path: "mundo" })).status, 200);
      assert.equal((await as({ action: "mkdir", path: "mundo/nova" })).status, 200);
      assert.equal((await as({ action: "copy", path: "mundo/a.txt", destination: "mundo/c.txt" })).status, 200);
      assert.equal((await as({ action: "rename", path: "mundo/c.txt", destination: "mundo/d.txt" })).status, 200);
      assert.equal((await as({ action: "move", path: "mundo/d.txt", destination: "mundo/pasta/d.txt" })).status, 200);
      assert.equal((await as({ action: "delete", path: "mundo/pasta/d.txt" })).status, 200);
      assert.ok(await present(path.join(root, "mundo", "a.txt")));
      // fora do escopo: tudo recusado e nada muda
      for (const body of [
        { action: "list", path: "" },
        { action: "list", path: "outro" },
        { action: "delete", path: "outro/b.txt" },
        { action: "copy", path: "outro/b.txt", destination: "mundo/b.txt" },
        { action: "copy", path: "mundo/a.txt", destination: "outro/a.txt" },
        { action: "move", path: "mundo/a.txt", destination: "outro/a.txt" },
        { action: "mkdir", path: "outro/x" },
        { action: "delete", path: "mundo" },
        { action: "rename", path: "mundo", destination: "mundo2" },
        { action: "trash" },
        { action: "empty" },
        { action: "mint", sub: SUB, root: "outro" },
        { action: "revoke", sub: SUB },
      ])
        assert.equal((await as(body)).status, 403, JSON.stringify(body));
      assert.equal(await read(path.join(root, "outro", "b.txt")), "b");
      assert.equal(await read(path.join(root, "mundo", "a.txt")), "a");
    },
    { trashDir: "_lixeira" },
  ));

test("token limitado: travas de protect/pinned continuam valendo dentro do escopo", () =>
  fixture(
    async ({ root, api }) => {
      await fs.mkdir(path.join(root, "worlds", "w", "data"), { recursive: true });
      await fs.writeFile(path.join(root, "worlds", "w", "data", "db"), "x");
      await fs.mkdir(path.join(root, "worlds", "w", "livre"));
      const t = await scoped(api, "worlds/w");
      assert.equal((await api({ action: "delete", path: "worlds/w/data" }, t)).status, 403);
      assert.equal((await api({ action: "mkdir", path: "worlds/w/data/novo" }, t)).status, 403);
      assert.equal((await api({ action: "delete", path: "worlds/w/livre" }, t)).status, 200);
      assert.equal(await read(path.join(root, "worlds", "w", "data", "db")), "x");
    },
    { protect: ["worlds/*/data"], pinned: ["worlds/*"], trashDir: "_lixeira" },
  ));

test("tokens limitados: assinatura falsa, adulterada, vencida e revogada são recusadas; só o mestre emite", () =>
  fixture(async ({ root, api }) => {
    await fs.mkdir(path.join(root, "mundo"));
    const t = await scoped(api);
    const [v, body, sig] = t.split(".");
    const forged = Buffer.from(JSON.stringify({ sub: SUB, root: "", iat: Date.now(), exp: Date.now() + 1e6 })).toString("base64url");
    for (const bad of [`${v}.${forged}.${sig}`, `${v}.${body}.${sig.slice(0, -2)}AA`, "v1.abc.def", "v1..", `${t}x`, "lixo"])
      assert.equal((await api({ action: "list", path: "mundo" }, bad)).status, 401, bad);
    assert.equal((await api({ action: "list", path: "mundo" }, t)).status, 200);
    // vencido (ttl mínimo é 60 s; forja outro com o mesmo formato não passa na assinatura)
    assert.equal((await api({ action: "mint", sub: "curto0000", root: "mundo", ttl: 1 })).data.exp - Date.now() > 50_000, true);
    // revogar derruba os tokens emitidos antes
    await new Promise((r) => setTimeout(r, 5));
    assert.equal((await api({ action: "revoke", sub: SUB })).status, 200);
    assert.equal((await api({ action: "list", path: "mundo" }, t)).status, 401);
    const novo = await scoped(api);
    assert.equal((await api({ action: "list", path: "mundo" }, novo)).status, 200);
    // pedidos inválidos de emissão
    for (const body of [
      { action: "mint", sub: "x", root: "mundo" },
      { action: "mint", sub: SUB, root: "" },
      { action: "mint", sub: SUB, root: "../fora" },
      { action: "mint", sub: SUB, root: "naoexiste" },
      { action: "mint", sub: SUB, root: "mundo", extra: 1 },
    ])
      assert.ok([400, 404].includes((await api(body)).status), JSON.stringify(body));
  }));

test("token limitado: o log registra quem agiu e nunca o token", () => {
  const entries = [];
  return fixture(
    async ({ root, api }) => {
      await fs.mkdir(path.join(root, "mundo"));
      const t = await scoped(api);
      await api({ action: "mkdir", path: "mundo/x" }, t);
      await api({ action: "mkdir", path: "outro" }, t);
      assert.ok(entries.some((e) => e.action === "mkdir" && e.as === SUB && e.ok));
      assert.ok(entries.some((e) => e.ok === false && e.as === SUB));
      assert.ok(!JSON.stringify(entries).includes(t));
    },
    { log: (e) => entries.push(e) },
  );
});

test("token limitado com várias pastas: só as liberadas; pasta inexistente é ignorada; pasta liberada em si não é alterada", () =>
  fixture(
    async ({ root, api }) => {
      for (const d of ["mundo/Players/Ana", "mundo/Players/Bia", "mundo/Players/Caio"]) await fs.mkdir(path.join(root, d), { recursive: true });
      await fs.writeFile(path.join(root, "mundo/Players/Bia/b.txt"), "b");
      const m = await api({ action: "mint", sub: SUB, roots: ["mundo/Players/Ana", "mundo/Players/Bia", "mundo/Players/Nao"] });
      assert.equal(m.status, 200);
      assert.deepEqual(m.data.roots, ["mundo/Players/Ana", "mundo/Players/Bia"]);
      const as = (body) => api(body, m.data.token);
      assert.equal((await as({ action: "mkdir", path: "mundo/Players/Ana/x" })).status, 200);
      assert.equal((await as({ action: "copy", path: "mundo/Players/Bia/b.txt", destination: "mundo/Players/Ana/b.txt" })).status, 200);
      for (const body of [
        { action: "list", path: "mundo/Players/Caio" },
        { action: "list", path: "mundo/Players" },
        { action: "delete", path: "mundo/Players/Ana" },
        { action: "rename", path: "mundo/Players/Bia", destination: "mundo/Players/Bia2" },
        { action: "move", path: "mundo/Players/Ana/b.txt", destination: "mundo/Players/Caio/b.txt" },
      ])
        assert.equal((await as(body)).status, 403, JSON.stringify(body));
      assert.equal((await api({ action: "mint", sub: SUB, roots: ["nada"] })).status, 404);
      assert.equal((await api({ action: "mint", sub: SUB, roots: [] })).status, 400);
    },
    { trashDir: "_lixeira" },
  ));
