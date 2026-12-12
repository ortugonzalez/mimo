#!/bin/sh
# Installed as a systemd oneshot on the MIMO VPS. Deploy public main.
set -eu
cd /opt/mimo-pilot
exec 9>deployment.lock
flock -n 9 || exit 0
checkout=public-source
if [ ! -d "$checkout/.git" ]; then
  git clone --depth 1 --single-branch --branch main https://github.com/ortugonzalez/mimo.git "$checkout"
fi
git -C "$checkout" fetch -q origin main
sha=$(git -C "$checkout" rev-parse FETCH_HEAD)
previous=$(cat active-release 2>/dev/null || true)
if [ "$sha" = "$previous" ] && [ "$(docker inspect -f '{{.State.Health.Status}}' mimo-pilot-web 2>/dev/null || true)" = healthy ]; then exit 0; fi
git -C "$checkout" checkout --quiet --detach "$sha"
image="mimo-pilot:$sha"
docker build -q -t "$image" "$checkout"
docker run --rm --network none "$image" npm test
run() {
  docker run -d --name mimo-pilot-web --restart unless-stopped --network easypanel \
    --cap-drop ALL --security-opt no-new-privileges --read-only --tmpfs /tmp:rw,noexec,nosuid,size=32m \
    --pids-limit 96 --memory 384m --cpus 1 --log-opt max-size=2m --log-opt max-file=2 \
    --env-file /opt/mimo-pilot/runtime.env --mount type=bind,source=/opt/mimo-pilot/data,target=/app/.data \
    --health-interval 4s --health-timeout 3s --health-retries 5 "$1"
}
if docker inspect mimo-pilot-web >/dev/null 2>&1; then docker rm -f mimo-pilot-web >/dev/null; fi
if run "$image"; then
  for i in $(seq 1 20); do
    if [ "$(docker inspect -f '{{.State.Health.Status}}' mimo-pilot-web)" = healthy ]; then
      printf '%s\n' "$sha" > active-release
      exit 0
    fi
    sleep 2
  done
fi
docker rm -f mimo-pilot-web >/dev/null 2>&1 || true
if [ -n "$previous" ]; then run "mimo-pilot:$previous"; fi
exit 1
