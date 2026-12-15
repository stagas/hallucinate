#!/usr/bin/env bash
# Run as root on the target, with an already built release archive.
set -euo pipefail
archive="${1:?Usage: release.sh /path/to/party.tar.gz}"
test -r "$archive"
test -x /usr/local/bin/bun
root=/srv/party
install -d -m 755 "$root/releases"
release=$(mktemp -d "$root/releases/$(date -u +%Y%m%d-%H%M%S)-XXXXXX")
tar --no-same-owner -xzf "$archive" -C "$release"
for name in server.ts dist/index.html dist/party-source.tar.gz deploy/party.service; do
  test -s "$release/$name"
done
chmod -R a+rX "$release"
previous=$(readlink "$root/current" || true)
activate() {
  install -m 644 "$1/deploy/party.service" /etc/systemd/system/party.service
  ln -s "$1" "$root/next-$$"
  mv -Tf "$root/next-$$" "$root/current"
  systemctl daemon-reload
  systemctl enable party.service
}
healthy() {
  for attempt in {1..15}; do
    if curl --silent --fail --max-time 2 http://127.0.0.1:3041/api/health | grep -q '"protocol"'; then
      return 0
    fi
    sleep 1
  done
  return 1
}
activate "$release"
if ! systemctl restart party.service || ! healthy; then
  echo 'hallucinate failed its health check.' >&2
  if [[ -n "$previous" ]]; then
    echo "Restoring $previous" >&2
    activate "$previous"
    systemctl restart party.service
    healthy
  fi
  exit 1
fi
echo "hallucinate is running from $release"
