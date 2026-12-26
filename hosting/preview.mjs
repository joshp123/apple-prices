import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { serve } from '../dist/lambda/index.mjs';

const types = { js: 'text/javascript', css: 'text/css', json: 'application/json' };
createServer(async (req, res) => {
  try {
    const url = new URL(req.url, 'http://' + req.headers.host);
    const asset = /^\/static\/[\w-]+\.(js|css|json)$/.exec(url.pathname);
    if (asset) {
      const bytes = await readFile('dist' + asset[0]);
      res.writeHead(200, { 'Content-Type': types[asset[1]] }).end(bytes);
      return;
    }
    const result = await serve(url, req.headers['cloudfront-viewer-country']);
    res.writeHead(result.status, Object.fromEntries(result.headers)).end(Buffer.from(await result.arrayBuffer()));
  } catch (error) {
    console.error(error);
    res.writeHead(500).end();
  }
}).listen(Number(process.argv[2] ?? 8787), '127.0.0.1');
