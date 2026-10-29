#!/usr/bin/env bash
# Wondryx File Manager: cria o contêiner "afm" (recursos completos) ao lado do Foundry, atrás do mesmo Traefik.
# Sem argumentos = SIMULAÇÃO (não altera nada). Use  --apply  para criar de verdade.
# Pasta gerenciada: tudo em Data. Para limitar (recomendado): SUBDIR=assets bash afm-setup.sh --apply
set -euo pipefail
SUBDIR="${SUBDIR:-}"; APPLY=0; [ "${1:-}" = "--apply" ] && APPLY=1
die(){ echo "ERRO: $*" >&2; exit 1; }

F=$(docker ps -qf name=foundryvtt | head -1); [ -n "$F" ] || die "contêiner do Foundry não encontrado"
SRC=$(docker inspect "$F" --format '{{range .Mounts}}{{if eq .Destination "/data"}}{{.Source}}{{end}}{{end}}')
[ -d "$SRC/Data" ] || die "pasta de dados não encontrada em '$SRC' (esperado $SRC/Data)"
[ -f "$SRC/Data/modules/wondryx-file-manager/server/index.js" ] || die "instale o módulo (com a pasta server/) em $SRC/Data/modules/wondryx-file-manager"
OWN=$(stat -c %u:%g "$SRC/Data")
T=$(docker ps -qf name=traefik | head -1); [ -n "$T" ] || die "Traefik não encontrado"
NET=""; for n in $(docker inspect "$F" --format '{{range $k,$v := .NetworkSettings.Networks}}{{$k}} {{end}}'); do
  docker inspect "$T" --format '{{range $k,$v := .NetworkSettings.Networks}}{{$k}} {{end}}' | grep -qw "$n" && NET="$n" && break; done
[ -n "$NET" ] || die "Foundry e Traefik não compartilham rede Docker"

# Lê do Foundry como o Traefik o expõe (domínio, entrypoint, certificado)
LBL=$(docker inspect "$F" --format '{{json .Config.Labels}}')
eval "$(LBL="$LBL" python3 - <<'PY'
import json, os, re, shlex
l = json.loads(os.environ["LBL"] or "{}")
r = next((k for k in l if re.fullmatch(r"traefik\.http\.routers\.[^.]+\.rule", k)), None)
if not r: print('die "o Foundry não tem rótulos de roteador Traefik (traefik.http.routers.*.rule)"'); raise SystemExit
p = r[:-5]
out = {"RULE": l[r], "EP": l.get(p+".entrypoints", ""), "RES": l.get(p+".tls.certresolver", ""), "TLS": l.get(p+".tls", "")}
for k, v in out.items(): print(f"{k}={shlex.quote(v)}")
PY
)"
HOST=$(echo "$RULE" | sed -n 's/.*Host(`\([^`]*\)`).*/\1/p' | head -1)
TOKEN=$(openssl rand -hex 32)
BASE="/"; [ -n "$SUBDIR" ] && BASE="/$SUBDIR/"
L=(--label traefik.enable=true --label "traefik.docker.network=$NET"
   --label "traefik.http.routers.afm.rule=($RULE) && Path(\`/wondryx-files-api/api\`)"
   --label traefik.http.routers.afm.priority=100
   --label traefik.http.routers.afm.service=afm
   --label traefik.http.routers.afm.middlewares=afm-strip
   --label traefik.http.middlewares.afm-strip.stripprefix.prefixes=/wondryx-files-api
   --label traefik.http.services.afm.loadbalancer.server.port=37841)
[ -n "$EP" ] && L+=(--label "traefik.http.routers.afm.entrypoints=$EP")
[ -n "$RES" ] && L+=(--label "traefik.http.routers.afm.tls.certresolver=$RES")
{ [ -n "$RES" ] || [ -n "$TLS" ]; } && L+=(--label traefik.http.routers.afm.tls=true)
CMD=(docker run -d --name afm --restart unless-stopped --user "$OWN" --network "$NET"
  --read-only --cap-drop ALL --security-opt no-new-privileges -v "$SRC:/data"
  -e "AFM_DATA_DIR=/data/Data${SUBDIR:+/$SUBDIR}" -e "AFM_API_TOKEN=$TOKEN" -e AFM_HOST=0.0.0.0
  -e AFM_PORT=37841 -e "AFM_PUBLIC_BASE=$BASE" -e "AFM_PROTECT=${PROTECT:-modules,systems,worlds/*/data,worlds/*/packs,worlds/*/world.json}" -e "AFM_PINNED=${PINNED:-*,worlds/*}" "${L[@]}"
  node:22-alpine node /data/Data/modules/wondryx-file-manager/server/index.js)

echo "Foundry: $F | dados: $SRC | usuário: $OWN | rede: $NET"
echo "Domínio: ${HOST:-?} | entrypoint: ${EP:-?} | certresolver: ${RES:-nenhum} | pasta gerenciada: Data${SUBDIR:+/$SUBDIR} | AFM_PUBLIC_BASE=$BASE"
if [ $APPLY -eq 0 ]; then echo; echo "SIMULAÇÃO: nada foi criado. Se estiver certo, rode de novo com --apply"; exit 0; fi
docker rm -f afm >/dev/null 2>&1 || true
"${CMD[@]}" >/dev/null; sleep 4
echo "--- logs do afm:"; docker logs afm 2>&1 | tail -3
echo "--- teste interno:"; docker exec afm wget -qO- --header "Authorization: Bearer $TOKEN" --post-data '{"action":"list"}' http://127.0.0.1:37841/api | head -c 200; echo
[ -n "$HOST" ] && { echo "--- teste pelo domínio:"; curl -sk -X POST "https://$HOST/wondryx-files-api/api" -H "Authorization: Bearer $TOKEN" -d '{"action":"list"}' | head -c 200; echo; }
echo; echo "TOKEN (cole no módulo; guarde, não será mostrado de novo): $TOKEN"
