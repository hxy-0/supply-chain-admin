#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
: "${DEPLOY_HOST:?Missing DEPLOY_HOST}" "${DEPLOY_USER:?Missing DEPLOY_USER}"
: "${DEPLOY_SSH_KEY:?Missing DEPLOY_SSH_KEY}" "${DEPLOY_KNOWN_HOSTS:?Missing DEPLOY_KNOWN_HOSTS}"
[[ "${APP_IMAGE:-}" =~ ^ghcr\.io/[a-z0-9_./-]+:[0-9a-f]{40}$ ]]
[[ "${IMAGE_DIGEST:-}" =~ ^sha256:[0-9a-f]{64}$ ]]
umask 077
ssh_dir=$(mktemp -d)
trap 'rm -rf "$ssh_dir"' EXIT
printf '%s\n' "$DEPLOY_SSH_KEY" > "$ssh_dir/key"
printf '%s\n' "$DEPLOY_KNOWN_HOSTS" > "$ssh_dir/known_hosts"
ssh_options=(-i "$ssh_dir/key" -p "${DEPLOY_PORT:-22}" -o BatchMode=yes
    -o IdentitiesOnly=yes -o StrictHostKeyChecking=yes
    -o "UserKnownHostsFile=$ssh_dir/known_hosts" -- "$DEPLOY_USER@$DEPLOY_HOST")
source_image="${APP_IMAGE%:*}@$IMAGE_DIGEST"
docker pull "$source_image"
docker tag "$source_image" "$APP_IMAGE"
docker save "$APP_IMAGE" | gzip -1 | ssh "${ssh_options[@]}" 'docker load'
tar -cf - -C deploy docker-compose.yml |
    ssh "${ssh_options[@]}" \
        "set -eu; cd '/opt/1panel/apps/supply-chain-admin/supply-chain-admin'; tar -xf -; export APP_IMAGE='$APP_IMAGE'; docker compose config --quiet; docker compose up -d --wait --wait-timeout 90; printf 'APP_IMAGE=%s\\n' \"\$APP_IMAGE\" > .env"
