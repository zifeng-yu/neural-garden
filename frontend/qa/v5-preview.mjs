// Isolated frontend QA only: serve a production build and optional fixed HTTP
// fixtures. No real knowledge base, backend code, database or models are used.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { answerFixture } from './v5-answer-fixture.mjs';

const [rootArg, portArg, fixturePath, logPath] = process.argv.slice(2);
if (!rootArg || !portArg)
  throw new Error('usage: node qa/v5-preview.mjs DIST PORT [FIXTURES_JSON REQUEST_LOG]');
const root = path.resolve(rootArg);
const fixture = fixturePath ? JSON.parse(fs.readFileSync(fixturePath, 'utf8')) : undefined;
const types = {
  '.js': 'text/javascript',
  '.css': 'text/css',
  '.html': 'text/html',
  '.svg': 'image/svg+xml',
};
http
  .createServer((request, response) => {
    const url = new URL(request.url, 'http://localhost');
    if (fixture && url.pathname.startsWith('/api/')) {
      fs.appendFileSync(
        logPath,
        JSON.stringify({ method: request.method, path: url.pathname, query: url.search }) + '\n',
      );
      response.setHeader('Content-Type', 'application/json');
      const p = url.pathname.slice(4),
        id = p.split('/')[2];
      const doc = fixture.documents.find((d) => d.id === id);
      let value;
      if (/^\/notes(?:\/|$)/.test(p)) {
        response.statusCode = 500;
        value = { error: 'V5 QA: note requests forbidden' };
      } else if (p === '/documents') {
        const ids = url.searchParams.get('ids')?.split(',');
        const items = fixture.documents.filter((d) => !ids || ids.includes(d.id));
        value = { items, total: items.length };
      } else if (p.endsWith('/concepts') && doc)
        value = {
          identity: doc.identity,
          version: doc.version,
          items: fixture.concepts.slice(0, 6),
          total: 6,
        };
      else if (p.includes('/chunks/'))
        value = fixture.sources.find((s) => s.documentId === id && s.chunkId === p.split('/')[4]);
      else if (p.startsWith('/documents/')) value = doc;
      else if (p === '/search')
        value = fixture.sources.map((s, i) => ({
          ...s,
          rank: i + 1,
          summary: '用于前端接口边界验证的演示摘要。',
        }));
      else if (p === '/answers') value = answerFixture(fixture.sources);
      else if (p === '/concepts')
        value = { items: fixture.concepts.slice(0, 1), hasMore: false, empty: false };
      else if (p.endsWith('/neighborhood'))
        value = {
          center: id,
          nodes: fixture.concepts,
          relations: fixture.relations.filter((r) => r.source === id || r.target === id),
          version: 'qa-v5',
          truncated: false,
        };
      else if (p.endsWith('/evidence'))
        value = { relationId: id, state: 'none', items: [], total: 0 };
      else if (p.endsWith('/documents')) value = { items: [], total: 0 };
      else if (p === '/health') value = { status: 'ok' };
      if (value === undefined) {
        response.statusCode = 404;
        value = { error: 'QA fixture unavailable' };
      }
      response.end(JSON.stringify(value));
      return;
    }
    const requested = path.resolve(root, '.' + decodeURIComponent(url.pathname));
    if (!requested.startsWith(root + path.sep) && requested !== root) {
      response.writeHead(403);
      response.end();
      return;
    }
    const file =
      fs.existsSync(requested) && fs.statSync(requested).isFile()
        ? requested
        : path.join(root, 'index.html');
    response.setHeader('Content-Type', types[path.extname(file)] ?? 'application/octet-stream');
    response.setHeader('Cache-Control', 'no-store');
    fs.createReadStream(file).pipe(response);
  })
  .listen(Number(portArg), '127.0.0.1', () =>
    console.log(
      `V5 frontend QA: http://127.0.0.1:${portArg} (${fixture ? 'API fixtures' : 'Mock build'})`,
    ),
  );
