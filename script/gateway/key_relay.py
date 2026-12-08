#!/usr/bin/env python3
"""A small relay that looks like an official OpenAI-compatible API with its own key.

    client --Bearer RELAY_KEY-->  this relay  --Bearer UPSTREAM_KEY-->  upstream chat-completions

Use: test the extension's "third-party API key" mode against a model you can already reach, without
putting the upstream key in the browser. Standard library only.

Config comes from an env file (mode 600) given as argv[1], or from the environment:
    RELAY_KEY        key clients must present (required)
    UPSTREAM_URL     full upstream chat-completions address (required)
    UPSTREAM_KEY     key for the upstream (required)
    RELAY_MODELS     comma-separated model names listed by /v1/models and accepted in requests (optional)
    RELAY_HOST/PORT  listen address (default 0.0.0.0:31880)
    RELAY_MAX_ACTIVE concurrent upstream calls (default 4)
Nothing from request or response bodies, and no key, is ever logged.
"""
import hmac, json, os, ssl, sys, threading, time, urllib.error, urllib.request
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer


def load(path):
    for line in open(path, encoding='utf-8'):
        line = line.strip()
        if line and not line.startswith('#') and '=' in line:
            name, value = line.split('=', 1)
            os.environ[name.strip()] = value.strip()


if len(sys.argv) > 1:
    load(sys.argv[1])
RELAY_KEY, UPSTREAM_URL, UPSTREAM_KEY = (os.environ.get(name, '') for name in ('RELAY_KEY', 'UPSTREAM_URL', 'UPSTREAM_KEY'))
MODELS = [item.strip() for item in os.environ.get('RELAY_MODELS', '').split(',') if item.strip()]
SLOTS = threading.BoundedSemaphore(int(os.environ.get('RELAY_MAX_ACTIVE', '4')))
MAX_BODY = 2 * 1024 * 1024
CONTEXT = ssl.create_default_context()


class Handler(BaseHTTPRequestHandler):
    protocol_version = 'HTTP/1.1'
    server_version = 'key-relay'
    sys_version = ''

    def log_message(self, *_):
        pass

    def record(self, status, started, note=''):
        sys.stderr.write('%s %s %s %d %.0fms %s\n' % (time.strftime('%Y-%m-%d %H:%M:%S'), self.command, self.path.split('?')[0][:60], status, (time.time() - started) * 1000, note))
        sys.stderr.flush()

    def reply(self, status, value, started, note=''):
        data = json.dumps(value, ensure_ascii=False).encode()
        self.send_response(status)
        self.send_header('Content-Type', 'application/json; charset=utf-8')
        self.send_header('Content-Length', str(len(data)))
        # One request per connection: an error may be sent before the request body was read, and on a kept-alive
        # connection those unread bytes would be parsed as the next request.
        self.send_header('Connection', 'close')
        self.end_headers()
        self.wfile.write(data)
        self.close_connection = True
        self.record(status, started, note)

    def fail(self, status, kind, text, started):
        self.reply(status, {'error': {'message': text, 'type': kind}}, started, kind)

    def authorized(self):
        given = self.headers.get('Authorization', '')
        return given.startswith('Bearer ') and hmac.compare_digest(given[7:].strip().encode(), RELAY_KEY.encode())

    def do_GET(self):
        started = time.time()
        path = self.path.split('?')[0].rstrip('/')
        if path == '/healthz':
            return self.reply(200, {'ok': True}, started)
        if not self.authorized():
            return self.fail(401, 'invalid_api_key', 'Incorrect API key provided.', started)
        if path == '/v1/models':
            return self.reply(200, {'object': 'list', 'data': [{'id': name, 'object': 'model', 'owned_by': 'relay'} for name in MODELS]}, started)
        self.fail(404, 'not_found', 'Unknown path.', started)

    def do_POST(self):
        started = time.time()
        if not self.authorized():
            return self.fail(401, 'invalid_api_key', 'Incorrect API key provided.', started)
        if self.path.split('?')[0].rstrip('/') != '/v1/chat/completions':
            return self.fail(404, 'not_found', 'Unknown path.', started)
        try:
            length = int(self.headers.get('Content-Length', ''))
        except ValueError:
            return self.fail(411, 'invalid_request_error', 'Content-Length required.', started)
        if not 0 < length <= MAX_BODY:
            return self.fail(413, 'invalid_request_error', 'Request body too large.', started)
        body = self.rfile.read(length)
        try:
            request = json.loads(body)
            model = request.get('model') if isinstance(request, dict) else None
        except ValueError:
            return self.fail(400, 'invalid_request_error', 'Body is not JSON.', started)
        if not isinstance(model, str) or (MODELS and model not in MODELS):
            return self.fail(404, 'model_not_found', 'The model does not exist or you do not have access to it.', started)
        if not SLOTS.acquire(timeout=20):
            return self.fail(429, 'rate_limit_exceeded', 'Too many concurrent requests.', started)
        try:
            upstream = urllib.request.Request(UPSTREAM_URL, data=body, method='POST', headers={
                'Content-Type': 'application/json', 'Authorization': 'Bearer ' + UPSTREAM_KEY, 'Accept': self.headers.get('Accept', '*/*')})
            try:
                response = urllib.request.urlopen(upstream, timeout=120, context=CONTEXT)
            except urllib.error.HTTPError as error:
                response = error
            except Exception:
                return self.fail(502, 'upstream_error', 'Upstream is unreachable.', started)
            status = response.status if hasattr(response, 'status') else response.code
            # An upstream 401/403 means the relay's own credential is wrong; do not present it as the caller's fault.
            if status in (401, 403):
                response.read()
                return self.fail(502, 'upstream_error', 'Upstream rejected the relay credential.', started)
            self.send_response(status)
            self.send_header('Content-Type', response.headers.get('Content-Type', 'application/json'))
            self.send_header('Connection', 'close')
            self.end_headers()
            self.close_connection = True
            while True:
                chunk = response.read1(65536) if hasattr(response, 'read1') else response.read(65536)
                if not chunk:
                    break
                self.wfile.write(chunk)
                self.wfile.flush()
            self.record(status, started, model)
        except (BrokenPipeError, ConnectionResetError):
            self.record(499, started, 'client_closed')
        finally:
            SLOTS.release()


def main():
    missing = [name for name, value in (('RELAY_KEY', RELAY_KEY), ('UPSTREAM_URL', UPSTREAM_URL), ('UPSTREAM_KEY', UPSTREAM_KEY)) if not value]
    if missing:
        sys.exit('Missing configuration: ' + ', '.join(missing))
    if len(RELAY_KEY) < 24:
        sys.exit('RELAY_KEY must be at least 24 characters')
    address = (os.environ.get('RELAY_HOST', '0.0.0.0'), int(os.environ.get('RELAY_PORT', '31880')))
    server = ThreadingHTTPServer(address, Handler)
    server.daemon_threads = True
    sys.stderr.write('key-relay listening on %s:%d, models=%s\n' % (address[0], address[1], ','.join(MODELS) or '(any)'))
    sys.stderr.flush()
    server.serve_forever()


if __name__ == '__main__':
    main()
