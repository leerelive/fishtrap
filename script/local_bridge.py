#!/usr/bin/env python3
"""Loopback-only extension bridge; no prompt logging or persistent request storage.

Python 3.7+. Upstream is a separate SSH tunnel; this process never manages SSH.
"""
import json
import socket
import sys
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib import error, request

BIND = ('127.0.0.1', 18000)
UPSTREAM = 'http://127.0.0.1:18001'
ALLOWED_ORIGIN = 'chrome-extension://lfdjklghmfnpoahophiboajlfcpiiife'
ALLOWED_HOST = '127.0.0.1:18000'
MAX_REQUEST = 128 * 1024
MAX_RESPONSE = 8 * 1024 * 1024
UPSTREAM_TIMEOUT = 35
BRIDGE_ID = 'local-reading-bridge/1'
OPENER = request.build_opener(request.ProxyHandler({}))


class BridgeHandler(BaseHTTPRequestHandler):
    server_version = 'LocalReadingBridge/1'
    sys_version = ''
    protocol_version = 'HTTP/1.0'

    def log_message(self, _format, *args):
        # BaseHTTPRequestHandler normally logs the complete request target.
        # Never log URLs, request bodies, Origin values, or model responses.
        pass

    def _reply(self, status, data, cors=False):
        if not isinstance(data, bytes):
            data = json.dumps(data, ensure_ascii=False).encode('utf-8')
        self.send_response(status)
        self.send_header('Content-Type', 'application/json; charset=utf-8')
        self.send_header('Content-Length', str(len(data)))
        self.send_header('Cache-Control', 'no-store')
        self.send_header('X-Local-Reading-Bridge', BRIDGE_ID)
        self.send_header('Vary', 'Origin')
        if cors:
            self.send_header('Access-Control-Allow-Origin', ALLOWED_ORIGIN)
            self.send_header('Access-Control-Allow-Methods', 'GET, POST, OPTIONS')
            self.send_header('Access-Control-Allow-Headers', 'Content-Type')
            self.send_header('Access-Control-Max-Age', '600')
        self.end_headers()
        try:
            self.wfile.write(data)
        except (BrokenPipeError, ConnectionResetError):
            pass

    def _error(self, status, message, cors=False):
        self._reply(status, {'ok': False, 'error': message}, cors=cors)

    def _authorized(self):
        if self.headers.get_all('Host', []) != [ALLOWED_HOST]:
            self._error(403, '拒绝访问：仅允许本机固定地址')
            return False
        origins = self.headers.get_all('Origin', [])
        if len(origins) > 1 or (origins and origins[0] != ALLOWED_ORIGIN):
            self._error(403, '拒绝访问：来源不在扩展白名单中')
            return False
        return True

    def _cors(self):
        return self.headers.get('Origin') == ALLOWED_ORIGIN

    def send_error(self, code, message=None, explain=None):
        self._error(code, '请求不受支持或格式不正确')

    def do_OPTIONS(self):
        if not self._authorized():
            return
        if not self._cors():
            self._error(403, '预检请求必须来自获准的浏览器扩展')
            return
        if self.path not in ('/api/tags', '/api/chat'):
            self._error(404, '此接口未开放', cors=True)
            return
        method = self.headers.get('Access-Control-Request-Method', '')
        expected = 'GET' if self.path == '/api/tags' else 'POST'
        header_names = [name.strip().lower() for name in self.headers.get('Access-Control-Request-Headers', '').split(',') if name.strip()]
        if method != expected or any(name != 'content-type' for name in header_names):
            self._error(403, '预检请求的方法或请求头未获准', cors=True)
            return
        self._reply(200, {'ok': True}, cors=True)

    def do_GET(self):
        if not self._authorized():
            return
        if self.path != '/api/tags':
            self._error(404, '仅开放模型列表和翻译接口', cors=self._cors())
            return
        self._forward('GET')

    def do_POST(self):
        if not self._authorized():
            return
        if self.path != '/api/chat':
            self._error(404, '仅开放模型列表和翻译接口', cors=self._cors())
            return
        if self.headers.get('Transfer-Encoding'):
            self._error(400, '不支持分块请求，请提供请求长度', cors=self._cors())
            return
        lengths = self.headers.get_all('Content-Length', [])
        try:
            if len(lengths) != 1:
                raise ValueError()
            length = int(lengths[0])
        except (ValueError, TypeError):
            self._error(411, '请求缺少有效的内容长度', cors=self._cors())
            return
        if length <= 0 or length > MAX_REQUEST:
            self._error(413, '请求必须大于零且不超过128KB', cors=self._cors())
            return
        if self.headers.get_content_type() != 'application/json':
            self._error(415, '翻译请求必须使用JSON格式', cors=self._cors())
            return
        self.connection.settimeout(10)
        try:
            body = self.rfile.read(length)
            if len(body) != length:
                raise ValueError()
            payload = json.loads(body.decode('utf-8'))
            if not isinstance(payload, dict) or payload.get('stream') is not False:
                self._error(400, '请求必须为JSON对象，且明确设置stream:false', cors=self._cors())
                return
        except (ValueError, UnicodeError, socket.timeout):
            self._error(400, '请求JSON不完整或格式错误', cors=self._cors())
            return
        self._forward('POST', body)

    def _forward(self, method, body=None):
        # Rebuild request headers deliberately: Origin is never forwarded.
        headers = {'Accept': 'application/json'}
        if body is not None:
            headers['Content-Type'] = 'application/json'
        upstream_request = request.Request(UPSTREAM + self.path, data=body, headers=headers, method=method)
        try:
            with OPENER.open(upstream_request, timeout=UPSTREAM_TIMEOUT) as response:
                result = response.read(MAX_RESPONSE + 1)
                if len(result) > MAX_RESPONSE:
                    self._error(502, '模型返回内容超过限制', cors=self._cors())
                    return
                json.loads(result.decode('utf-8'))
            self._reply(200, result, cors=self._cors())
        except error.HTTPError as exc:
            self._error(502, '模型服务返回HTTP {}，请检查服务状态'.format(exc.code), cors=self._cors())
        except (socket.timeout, TimeoutError):
            self._error(504, '模型服务超过35秒未响应，请稍后重试', cors=self._cors())
        except error.URLError as exc:
            timed_out = isinstance(exc.reason, (socket.timeout, TimeoutError))
            self._error(504 if timed_out else 502,
                        '模型服务超过35秒未响应，请稍后重试' if timed_out else '无法连接模型服务，请检查18001端口的SSH隧道',
                        cors=self._cors())
        except (ValueError, UnicodeError):
            self._error(502, '模型服务返回了无效JSON', cors=self._cors())
        except OSError:
            self._error(502, '模型服务连接中断，请重试', cors=self._cors())


if __name__ == '__main__':
    try:
        server = ThreadingHTTPServer(BIND, BridgeHandler)
        server.daemon_threads = True
    except OSError:
        print('无法启动本地翻译桥接：127.0.0.1:18000端口已占用。未停止任何现有进程。', file=sys.stderr)
        sys.exit(1)
    print('本地翻译桥接已启动：127.0.0.1:18000；仅允许指定扩展与无Origin本机请求。', flush=True)
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        pass
    finally:
        server.server_close()
