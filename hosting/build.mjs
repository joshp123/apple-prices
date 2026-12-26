import { build } from 'esbuild';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { copyFile, mkdir, readFile, readdir, utimes, writeFile } from 'node:fs/promises';

await mkdir('dist/lambda', { recursive: true });
await mkdir('dist/static', { recursive: true });

async function asset(name, extension, bytes) {
  const version = createHash('sha256').update(bytes).digest('hex').slice(0, 16);
  const path = '/static/' + name + '-' + version + '.' + extension;
  await writeFile('dist' + path, bytes);
  return path;
}

const flags = {};
const flagStyles = [];
for (const file of await readdir('assets/flags')) {
  const [code, extension] = file.split('.');
  if (!['svg', 'png'].includes(extension)) continue;
  const format = extension === 'svg' ? 'image/svg+xml' : 'image/png';
  const bytes = await readFile('assets/flags/' + file);
  flags[code] = 'data:' + format + ';base64,' + bytes.toString('base64');
  const url = extension === 'svg' ? 'data:image/svg+xml,' + encodeURIComponent(bytes.toString()) : flags[code];
  flagStyles.push('.flag-' + code + '{background-image:url("' + url + '")}');
}

const map = await asset('places', 'json', await readFile('assets/map/places.topojson'));
const page = await build({
  entryPoints: ['web/page.ts'], bundle: true, format: 'esm', target: 'es2022', write: false, minify: true,
  define: {
    PRICE_SNAPSHOT_PATH: JSON.stringify('/data/price-snapshot.binpb'),
    MAP_PLACES_PATH: JSON.stringify(map),
  },
});
const css = await build({ entryPoints: ['web/style.css'], bundle: true, minify: true, write: false });
const html = (await readFile('web/index.html', 'utf8'))
  .replace('/page.js', await asset('page', 'js', page.outputFiles[0].contents))
  .replace('/flags.css', await asset('flags', 'css', flagStyles.join('\n')))
  .replace('/page.css', await asset('page', 'css', css.outputFiles[0].contents));

const photos = {};
for (const file of await readdir('assets/product-photos')) {
  photos[file.replace('.jpg', '')] = await readFile('assets/product-photos/' + file, 'base64');
}
const fonts = await Promise.all(['Inter-Regular.ttf', 'Inter-SemiBold.ttf', 'Inter-Bold.ttf'].map(name => readFile('assets/fonts/' + name, 'base64')));
await build({
  entryPoints: ['hosting/lambda.ts'], bundle: true, format: 'esm', platform: 'node', target: 'node24',
  outfile: 'dist/lambda/index.mjs', external: ['@aws-sdk/client-s3'],
  define: {
    PAGE_HTML: JSON.stringify(html),
    FLAG_PATHS: JSON.stringify(flags),
    SHARE_CARD_PRODUCT_PHOTOS_BASE64: JSON.stringify(photos),
    SHARE_CARD_FONTS_BASE64: JSON.stringify(fonts),
  },
});
await copyFile('node_modules/@resvg/resvg-wasm/index_bg.wasm', 'dist/lambda/resvg.wasm');
for (const file of ['index.mjs', 'resvg.wasm']) await utimes('dist/lambda/' + file, 946684800, 946684800);
execFileSync('zip', ['-qX', '../function.zip', 'index.mjs', 'resvg.wasm'], { cwd: 'dist/lambda', env: { ...process.env, TZ: 'UTC' } });
