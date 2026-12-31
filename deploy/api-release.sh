# Run by agents.py under bash on the API test host. Stdout is the control channel.
set -euo pipefail
fail() { echo "$1" >&2; exit 1; }
base=$1 revision=$2 port=$3
[[ $base =~ ^[0-9a-f]{40}$ && $revision =~ ^[0-9a-f]{40}$ && $port =~ ^[0-9]{4,5}$ ]] || fail "Invalid revision or port"
root=/opt/spice-jam-test
cd "$root"
exec 9>.agent-release.lock
flock -w 900 9 || fail "API release lock timed out"
previous=$(readlink -e current)
[[ $previous == "$root"/releases/* && $(cat current/REVISION) == "$base" ]] || fail "Active release differs from requested base"
upload=$(mktemp -d "$root/.incoming-XXXXXXXXXX")
unit=spice-jam-test-preview-${upload##*-}
release=
switched=false
accepted=false
export PATH=/opt/node-v22/bin:$PATH
umask 022

switch_to() {
    ln -s "$1" "$upload/next" || return 1
    mv -Tf "$upload/next" "$root/current"
}

cleanup() {
    set +e
    systemctl stop "$unit.service" >/dev/null 2>&1
    if $switched && ! $accepted && [[ $(readlink -e current) == "$release" ]]; then
        echo "Verification interrupted. Restoring $previous" >&2
        switch_to "$previous" && systemctl restart spice-jam-test.service
    fi
    # Only clean directories created by this run. Keep every release that went live.
    if ! $switched && [[ -n $release && $release == "$root"/releases/* && $(readlink -e current) != "$release" ]]; then
        rm -rf -- "$release"
    fi
    rm -rf -- "$upload"
}
trap cleanup EXIT
trap 'exit 1' HUP INT TERM

read_command() {
    IFS= read -r -t 600 command || fail "Release client disconnected or timed out"
}
echo "$upload"
read_command
[[ $command == stage ]] || fail "Expected staging command"
(cd "$previous" && sha256sum -c --strict --quiet "$upload/base.sha256") >&2
release=$(mktemp -d "$root/releases/$(date -u +%Y%m%d-%H%M%S)-${revision:0:8}-XXXXXX")
chmod 755 "$release"
(
    cd "$release"
    tar --no-same-owner -xzf "$upload/api.tar.gz"
    [[ $(cat REVISION) == "$revision" ]] || fail "Archive revision mismatch"
    sha256sum -c --strict --quiet "$upload/release.sha256"
    npm ci --omit=dev --ignore-scripts --no-audit --no-fund
    systemd-run --quiet --collect --unit="$unit" --uid=spice-jam --gid=spice-jam \
        -p WorkingDirectory="$release" -p RuntimeMaxSec=600 -p NoNewPrivileges=yes \
        -p ProtectSystem=strict -p ProtectHome=yes -p PrivateTmp=yes \
        -E NODE_ENV=production -E HOST=127.0.0.1 -E PORT="$port" \
        /opt/node-v22/bin/node "$release/server.js"
) >&2
echo staged
read_command
if [[ $command == discard ]]; then echo done; exit 0; fi
[[ $command == switch && $revision != "$base" ]] || fail "Unexpected switch request"
systemctl stop "$unit.service"
(cd "$previous" && sha256sum -c --strict --quiet "$upload/base.sha256") >&2
[[ $(cat current/REVISION) == "$base" ]] || fail "Revision changed during verification"
[[ $(readlink -e current) == "$previous" ]] || fail "Release changed during verification"
switched=true
switch_to "$release"
systemctl restart spice-jam-test.service
for i in {1..40}; do
    if curl -fsSI --max-time 2 http://127.0.0.1:3003/seed.js 2>/dev/null | tr -d '\r' | grep -ix "X-Spice-Revision: $revision"; then
        break
    fi
    sleep 0.5
done >&2
curl -fsSI --max-time 3 http://127.0.0.1:3003/seed.js | tr -d '\r' | grep -ix "X-Spice-Revision: $revision" >&2
echo switched
read_command
[[ $command == accept && $(readlink -e current) == "$release" ]] || fail "Acceptance failed"
accepted=true
echo done
