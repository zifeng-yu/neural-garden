// Frontend transport QA with fixed fixtures only. This is NOT a real backend
// or an acceptance test against the user's knowledge base/model services.
import assert from 'node:assert/strict';
import http from 'node:http';
import { once } from 'node:events';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';
import { answerFixture } from './v5-answer-fixture.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
let fixtures;
const requests = [];
const upstream = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://localhost');
  let body = '';
  for await (const chunk of req) body += chunk;
  requests.push({
    method: req.method,
    path: url.pathname,
    query: Object.fromEntries(url.searchParams),
    ...(body ? { body: JSON.parse(body) } : {}),
  });
  const { doc, source, concept, relation, graph } = fixtures;
  const path = url.pathname;
  let value;
  if (path === '/health') value = { status: 'ok' };
  else if (path === '/search') value = [{ ...source, summary: '固定契约摘要', rank: 1 }];
  else if (path === '/answers') value = answerFixture([source]);
  else if (path === '/documents') value = { items: [doc], total: 1 };
  else if (path === `/documents/${doc.id}`) value = doc;
  else if (path === `/documents/${doc.id}/chunks/${source.chunkId}`) value = source;
  else if (path === `/documents/${doc.id}/assets/proxy-test`) {
    res.writeHead(200, { 'Content-Type': 'image/png' });
    res.end(
      Buffer.from(
        'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aX1sAAAAASUVORK5CYII=',
        'base64',
      ),
    );
    return;
  } else if (path === '/graph/overview') value = fixtures.overview;
  else if (path === `/graph/groups/${fixtures.group.groupId}/concepts`) value = fixtures.group;
  else if (path === '/concepts') value = { items: [concept], hasMore: false, empty: false };
  else if (path === `/concepts/${concept.id}/neighborhood`) value = graph;
  else if (path === `/concepts/${concept.id}/documents`)
    value = { items: [{ ...doc, mention: source }], total: 1 };
  else if (path === `/relations/${relation.id}/evidence`)
    value = {
      relationId: relation.id,
      state: 'available',
      items: [{ relationId: relation.id, source, roles: ['both'], availability: 'available' }],
      total: 1,
    };
  else if (path === `/documents/${doc.id}/concepts`)
    value = { identity: doc.identity, version: doc.version, items: [concept], total: 1 };
  res.writeHead(value === undefined ? 404 : 200, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify(value ?? { code: 'not_found', message: 'QA fixture missing' }));
});
let vite;
const previousTarget = process.env.API_PROXY_TARGET;
const realFetch = globalThis.fetch;
const previousWindow = globalThis.window;
try {
  upstream.listen(0, '127.0.0.1');
  await once(upstream, 'listening');
  process.env.API_PROXY_TARGET = `http://127.0.0.1:${upstream.address().port}`;
  vite = await createServer({
    root,
    mode: 'development',
    server: { host: '127.0.0.1', port: 0, strictPort: false, watch: null, hmr: false },
    logLevel: 'error',
  });
  await vite.listen();
  const origin = `http://127.0.0.1:${vite.httpServer.address().port}`;
  // Node fetch lacks browser-relative URL resolution. All requests still cross
  // the actual Vite /api proxy and the local HTTP fixture server.
  globalThis.fetch = (input, options) =>
    realFetch(
      typeof input === 'string' && input.startsWith('/') ? new URL(input, origin) : input,
      options,
    );
  globalThis.window = { location: { origin } };
  const { documents, sources } = await vite.ssrLoadModule('/src/services/fixtures.ts');
  const { concepts, relations } = await vite.ssrLoadModule('/src/services/graph-fixtures.ts');
  const { createMockGraph } = await vite.ssrLoadModule('/src/services/graph-mock.ts');
  const mockGraph = createMockGraph(() => 'normal');
  const overview = await mockGraph.overview(1);
  const group = await mockGraph.groupConcepts(overview.items[0].id, '检索', 1);
  const concept = concepts.find((c) => c.id === 'retrieval');
  const relation = relations.find((r) => r.id === 'r-check');
  fixtures = {
    overview,
    group,
    doc: documents[0],
    source: sources[0],
    concept,
    relation,
    graph: {
      center: concept.id,
      nodes: concepts,
      relations: relations.filter((r) => r.source === concept.id || r.target === concept.id),
      version: 'proxy-fixture-v1',
      truncated: false,
    },
  };
  const { service, isDemo } = await vite.ssrLoadModule('/src/services/index.ts');
  assert.equal(isDemo, false, 'smoke must exercise the API adapter');
  const { doc, source } = fixtures;
  await service.health();
  assert.equal(
    (await service.documents({ name: '', sort: 'updated', page: 1, pageSize: 1 })).total,
    1,
  );
  assert.equal((await service.search('核查原文'))[0].excerpt, source.excerpt);
  assert.equal((await service.answer('如何核查？')).status, 'ok');
  assert.equal((await service.document(doc.id)).identity, doc.identity);
  assert.equal((await service.chunk(source)).hash, source.hash);
  const firstGroup = (await service.graph.overview(1)).items[0];
  assert.equal(firstGroup.id, group.groupId);
  const members = await service.graph.groupConcepts(firstGroup.id, '检索', 1);
  assert.ok(members.items.length > 0);
  assert.deepEqual(requests.find((r) => r.path === '/graph/overview').query, {
    page: '1',
    page_size: '8',
  });
  assert.deepEqual(requests.find((r) => r.path.startsWith('/graph/groups/')).query, {
    name: '检索',
    page: '1',
    page_size: '20',
  });
  assert.equal((await service.graph.concepts('检索')).items[0].id, concept.id);
  assert.equal((await service.graph.neighborhood(concept.id)).center, concept.id);
  assert.equal(
    (await service.graph.conceptDocuments(concept.id, 1)).items[0].mention.identity,
    doc.identity,
  );
  assert.equal((await service.graph.evidence(relation.id, 1)).relationId, relation.id);
  assert.equal(
    (await service.graph.documentConcepts(doc.id, doc.identity, doc.version, '', 1)).identity,
    doc.identity,
  );
  const image = await realFetch(await service.asset(doc.id, 'proxy-test'));
  assert.equal(image.headers.get('Content-Type'), 'image/png');
  assert.ok((await image.arrayBuffer()).byteLength > 0);
  assert.equal(requests.length, 14);
  assert.ok(requests.every((r) => !r.path.startsWith('/api') && !r.path.includes('/notes')));
  assert.deepEqual(requests.find((r) => r.path === '/search').body, {
    query: '核查原文',
    top_k: 5,
  });
  assert.deepEqual(requests.find((r) => r.path === '/answers').body, {
    question: '如何核查？',
    top_k: 5,
  });
  console.log(
    JSON.stringify(
      {
        mode: 'fixed-frontend-fixtures',
        checks: `${requests.length} endpoint types through Vite proxy, binary image, zero notes`,
        requests,
      },
      null,
      2,
    ),
  );
} finally {
  globalThis.fetch = realFetch;
  if (previousWindow === undefined) delete globalThis.window;
  else globalThis.window = previousWindow;
  if (previousTarget === undefined) delete process.env.API_PROXY_TARGET;
  else process.env.API_PROXY_TARGET = previousTarget;
  await vite?.close();
  upstream.closeAllConnections();
  await new Promise((resolve) => upstream.close(resolve));
}
