#!/bin/sh
set -eu
SCRIPT_DIR=$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)
PROJECT_DIR=$(dirname -- "$SCRIPT_DIR")
LOG_DIR="$PROJECT_DIR/logs"
mkdir -p "$LOG_DIR"
umask 077
# SSH host (an alias from ~/.ssh/config) of the machine that runs your own Ollama.
SSH_HOST=${READING_GLOSS_SSH_HOST:?set READING_GLOSS_SSH_HOST to the SSH host that runs your Ollama}

if ! curl --noproxy '*' --fail --silent --max-time 3 http://127.0.0.1:18001/api/tags >/dev/null; then
  ssh -f -N -L 127.0.0.1:18001:127.0.0.1:11434 \
    -o BatchMode=yes -o ConnectTimeout=8 -o ExitOnForwardFailure=yes \
    -o ServerAliveInterval=30 -o ServerAliveCountMax=3 "$SSH_HOST"
fi
if ! curl --noproxy '*' --fail --silent --max-time 5 http://127.0.0.1:18001/api/tags >/dev/null; then
  echo 'SSH隧道未就绪：127.0.0.1:18001/api/tags' >&2
  exit 1
fi

# Probe ownership without stopping or replacing an existing listener.
BRIDGE_STATE=$(python3 - <<'PY'
import socket
from urllib import request
sock = socket.socket()
sock.settimeout(1)
occupied = sock.connect_ex(('127.0.0.1', 18000)) == 0
sock.close()
if not occupied:
    print('free')
else:
    try:
        opener = request.build_opener(request.ProxyHandler({}))
        with opener.open('http://127.0.0.1:18000/api/tags', timeout=3) as response:
            print('bridge' if response.headers.get('X-Local-Reading-Bridge') == 'local-reading-bridge/1' else 'occupied')
    except Exception:
        print('occupied')
PY
)
case "$BRIDGE_STATE" in
  bridge)
    echo '本地翻译桥接已运行：127.0.0.1:18000'
    exit 0
    ;;
  occupied)
    echo '18000端口已被其他服务占用，未覆盖或停止任何进程。请先确认该服务。' >&2
    exit 1
    ;;
  free) ;;
  *) echo '无法确认18000端口状态' >&2; exit 1 ;;
esac

# start_new_session detaches from terminal/execution-runner process groups.
# nohup additionally preserves the process when an interactive shell exits.
BRIDGE_PID=$(python3 - "$SCRIPT_DIR/local_bridge.py" "$LOG_DIR/local-bridge.log" <<'PYLAUNCH'
import os
import subprocess
import sys
with open(sys.argv[2], 'ab') as log, open(os.devnull, 'rb') as null:
    process = subprocess.Popen(['nohup', sys.executable, sys.argv[1]],
                               stdin=null, stdout=log, stderr=log,
                               start_new_session=True, close_fds=True)
print(process.pid)
PYLAUNCH
)
# Wait at most five seconds and verify that the identified bridge responds.
ATTEMPT=0
while [ "$ATTEMPT" -lt 5 ]; do
  if curl --noproxy '*' --silent --fail --max-time 2 -D "$LOG_DIR/local-bridge-check.headers" \
      http://127.0.0.1:18000/api/tags >/dev/null; then
    if rg -qi '^X-Local-Reading-Bridge: local-reading-bridge/1' "$LOG_DIR/local-bridge-check.headers"; then
      printf '%s\n' "$BRIDGE_PID" >"$LOG_DIR/local-bridge.pid"
      echo '本地翻译已就绪：扩展 -> 18000桥接 -> 18001隧道 -> 自有Ollama'
      exit 0
    fi
  fi
  ATTEMPT=$((ATTEMPT + 1))
  sleep 1
done
echo "桥接未就绪，请检查 $LOG_DIR/local-bridge.log；未停止任何进程。" >&2
exit 1
