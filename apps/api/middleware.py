import logging
import os
from time import monotonic
from uuid import uuid4

from starlette.responses import JSONResponse

LOG = logging.getLogger('uvicorn.error.terraforge.http')


def workspace_origins():
    return [item.strip() for item in os.getenv('TERRAFORGE_ALLOWED_ORIGINS', 'http://127.0.0.1:3000,http://localhost:3000').split(',') if item.strip()]


class LocalRequestLimits:
    def __init__(self, app, max_body=262_144):
        self.app = app
        self.max_body = max_body
        self.origins = set(workspace_origins())

    async def __call__(self, scope, receive, send):
        if scope['type'] != 'http' or not scope['path'].startswith('/api/'):
            await self.app(scope, receive, send)
            return
        started = monotonic()
        request_id = uuid4().hex[:12]
        status = 500

        async def reply(message):
            nonlocal status
            if message['type'] == 'http.response.start':
                status = message['status']
                headers = [*message.get('headers', []), (b'x-request-id', request_id.encode()), (b'x-content-type-options', b'nosniff')]
                # Tell the local proxy to discard each upstream socket before Uvicorn closes it.
                if scope.get('http_version') == '1.1':
                    headers.append((b'connection', b'close'))
                message['headers'] = headers
            await send(message)

        try:
            if scope['method'] in ('POST', 'PATCH', 'PUT', 'DELETE'):
                origin = dict(scope.get('headers', [])).get(b'origin')
                if origin is not None and origin.decode('latin-1') not in self.origins:
                    await JSONResponse({'detail': 'Origin is outside the local workspace'}, status_code=403)(scope, receive, reply)
                    return
                chunks = bytearray()
                while True:
                    event = await receive()
                    if event['type'] == 'http.disconnect':
                        return
                    chunks.extend(event.get('body', b''))
                    if len(chunks) > self.max_body:
                        await JSONResponse({'detail': 'Request body exceeds the local API limit'}, status_code=413)(scope, receive, reply)
                        return
                    if not event.get('more_body'):
                        break
                sent = False

                async def replay():
                    nonlocal sent
                    if sent:
                        return await receive()
                    sent = True
                    return {'type': 'http.request', 'body': bytes(chunks), 'more_body': False}

                await self.app(scope, replay, reply)
            else:
                await self.app(scope, receive, reply)
        finally:
            route = getattr(scope.get('route'), 'path', '/api/*')
            LOG.info('request_id=%s method=%s route=%s status=%d duration_ms=%d', request_id, scope['method'], route, status, (monotonic() - started) * 1000)
