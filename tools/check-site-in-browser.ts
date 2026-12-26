// Uses the site the way a visitor does, in a headless browser, and photographs every state at a phone's and two laptops' sizes, light and dark.
// node tools/check-site-in-browser.ts <address of the preview server> <folder for the photographs> [only photographs whose names contain this, or "journeys" for none]
import { chromium, type Browser, type BrowserContext, type Page } from 'playwright-core';
import { mkdir, writeFile } from 'node:fs/promises';

const [siteAddress, photographFolder, onlyNamesContaining = ''] = process.argv.slice(2);
if (!siteAddress || !photographFolder) throw new Error('Usage: node tools/check-site-in-browser.ts <site address> <photograph folder> [name filter]');
await mkdir(photographFolder, { recursive: true });

const sizes = { laptop: { width: 1512, height: 900 }, 'short-laptop': { width: 1280, height: 720 }, phone: { width: 393, height: 852 } };
type SizeName = keyof typeof sizes;
const laptop = sizes.laptop;
const topMacBookPro = '/macbook-pro-proled-xdr/16in-m5-max-18cpu-40gpu-48gb-memory-2000gb-standard-glass';

const settled = (page: Page) => page.waitForTimeout(350);
const answerText = (page: Page) => page.locator('#answer').innerText();
const placePopUp = (page: Page) => page.locator('.pop-up-of-place');

// Zooms the map the way a visitor does, with the wheel over a place's label, or over the place when it has none.
async function zoomAtPlace(page: Page, placeCode: string, steps: number): Promise<void> {
  const label = page.locator(`.map-label[data-place="${placeCode}"]`);
  const box = (await (await label.isVisible() ? label : page.locator(`path[data-place="${placeCode}"]`)).boundingBox())!;
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  for (let step = 0; step < steps; step++) { await page.mouse.wheel(0, -300); await page.waitForTimeout(120); }
  await settled(page);
}
// Opens a place's pop-up as a visitor does: its label when the map shows one, otherwise the place itself.
// At world zoom a state's outline opens its country, so the United States and Canada are opened by one of theirs not under a label.
async function openPlace(page: Page, placeCode: string, isRetry = false): Promise<void> {
  const label = page.locator(`.map-label[data-place="${placeCode}"]`);
  if (await label.isVisible()) return label.click();
  // A phone opens on the visitor's part of the world; a place elsewhere is found from the whole world, as a visitor would.
  if (!isRetry && await page.evaluate(() => innerWidth <= 720)) {
    await page.getByRole('button', { name: 'Show the whole world' }).click();
    await page.waitForTimeout(700);
    if (await label.isVisible()) return label.click();
  }
  const outlines = ({ US: ['US-TX', 'US-KS', 'US-NE', 'US-SD', 'US-MT'], CA: ['CA-SK', 'CA-MB', 'CA-QC', 'CA-NT'] } as Record<string, string[]>)[placeCode] ?? [placeCode];
  for (const outline of outlines) {
    const box = (await page.locator(`path[data-place="${outline}"]`).boundingBox())!;
    const spots = [0.5, 0.3, 0.7, 0.15, 0.85].flatMap(across => [0.5, 0.3, 0.7, 0.15, 0.85].map(down => [box.x + box.width * across, box.y + box.height * down]));
    for (const [x, y] of spots) {
      const isUncovered = await page.evaluate(([x, y, outline]) => document.elementFromPoint(x as number, y as number)?.getAttribute('data-place') === outline, [x, y, outline]);
      if (isUncovered) return page.mouse.click(x, y);
    }
  }
  // Labels cover the whole place at this zoom, so zoom in over it, as a visitor would, and look again.
  if (isRetry) throw new Error(`No uncovered spot to open ${placeCode}`);
  const box = (await page.locator(`path[data-place="${outlines[0]}"]`).boundingBox())!;
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  for (let step = 0; step < 2; step++) { await page.mouse.wheel(0, -300); await page.waitForTimeout(150); }
  await settled(page);
  return openPlace(page, placeCode, true);
}
async function showStatesOf(page: Page, placeCode: 'US' | 'CA'): Promise<void> {
  await openPlace(page, placeCode);
  await page.getByRole('button', { name: placeCode === 'US' ? 'Show the states' : 'Show the provinces' }).click();
  await page.waitForTimeout(700);
}

// [name, address, country the page is opened in, what the visitor does before the photograph]: every state of the page worth seeing.
type Action = (page: Page) => Promise<unknown>;
const pageStates: [name: string, address: string, countryOpenedIn?: string, action?: Action][] = [
  ['01-first-load-netherlands', '/?me=NL'],
  ['02-first-load-california', '/?me=US-CA'],
  ['03-first-load-oregon', '/?me=US-OR'],
  ['04-first-load-united-states-no-state', '/?me=US'],
  ['05-first-load-canada-no-province', '/?me=CA'],
  ['06-first-load-palestine', '/?me=PS'],
  ['07-first-load-place-unknown', '/'],
  ['08-product-list', '/?me=NL', undefined, page => page.getByRole('combobox', { name: 'Product' }).click()],
  ['09-storage-512gb', '/iphone-18-pro/6.3in-512gb?me=NL'],
  ['10-ipad-pro', '/ipad-pro/11in-256gb-wi-fi-standard-glass?me=NL'],
  ['11-ipad-pro-nano-texture', '/ipad-pro/13in-1000gb-wi-fi-cellular-nano-texture-glass?me=NL'],
  ['12-ipad-pro-configuration-list', '/ipad-pro/11in-256gb-wi-fi-standard-glass?me=NL', undefined, page => page.getByRole('combobox', { name: 'Configuration' }).click()],
  ['13-macbook-pro', '/macbook-pro/14in-m6-12cpu-12gpu-16gb-memory-1000gb-standard-glass?me=NL'],
  ['14-macbook-pro-configuration-list', '/macbook-pro/14in-m6-12cpu-12gpu-16gb-memory-1000gb-standard-glass?me=NL', undefined, page => page.getByRole('combobox', { name: 'Configuration' }).click()],
  ['15-vision-pro-not-sold', '/apple-vision-pro/256gb?me=NL'],
  ['16-airtag', '/airtag/1-pack?me=NL'],
  ['17-currency-list', '/?me=NL', undefined, page => page.getByRole('combobox', { name: 'Prices in' }).click()],
  ['18-currency-euro', '/?me=NL&in=EUR'],
  ['19-currency-dong-longest-amounts', `${topMacBookPro}?me=VN&in=VND&vs=KR`],
  ['20-map-world', '/?me=NL', undefined, page => page.getByRole('button', { name: 'Show the whole world' }).click()],
  ['21-map-europe', '/?me=NL', undefined, page => zoomAtPlace(page, 'NL', 3)],
  ['22-map-united-states', '/?me=NL', undefined, page => showStatesOf(page, 'US')],
  ['23-map-canada', '/?me=NL', undefined, page => showStatesOf(page, 'CA')],
  ['24-map-asia-pacific', '/?me=NL', undefined, page => zoomAtPlace(page, 'MY', 2)],
  ['25-map-deepest-benelux', '/?me=NL', undefined, page => zoomAtPlace(page, 'NL', 12)],
  ['26-map-deepest-singapore', '/?me=NL', undefined, page => zoomAtPlace(page, 'MY', 12)],
  ['27-pop-up-turkey', '/?me=NL', undefined, page => openPlace(page, 'TR')],
  ['28-pop-up-california', '/?me=NL', undefined, async page => { await showStatesOf(page, 'US'); await openPlace(page, 'US-CA'); }],
  ['29-pop-up-united-states', '/?me=NL', undefined, page => openPlace(page, 'US')],
  ['30-pop-up-palestine', '/?me=NL', undefined, async page => { await zoomAtPlace(page, 'TR', 5); await page.locator('path[data-place="PS"]').click({ force: true }); }],
  ['31-pop-up-of-the-cheapest-place', '/?me=NL', undefined, page => page.locator('.column-cheapest .place-name').click()],
  ['34-comparison-japan', '/?me=NL&vs=JP'],
  ['35-compare-list', '/?me=NL', undefined, page => page.getByRole('button', { name: 'Compare with a place' }).click()],
  ['36-visitor-place-list', '/?me=NL', undefined, page => page.getByRole('button', { name: /^You are in Netherlands/ }).click()],
  ['37-choose-your-state', '/?me=US', undefined, page => page.getByRole('button', { name: 'Choose your state' }).click()],
  ['38-california-compared-with-ontario', '/?me=US-CA&vs=CA-ON'],
  ['39-share', '/?me=NL&vs=JP', undefined, page => page.getByRole('button', { name: 'Share' }).click()],
  ['40-share-palestine', '/?me=PS', undefined, page => page.getByRole('button', { name: 'Share' }).click()],
  ['43-prices-include-tax', '/?me=NL', undefined, page => page.getByRole('button', { name: 'About these prices' }).click()],
  ['44-california-sales-tax', '/?me=US-CA', undefined, page => openPlace(page, 'US-CA')],
  ['48-shared-link-opened-in-another-country', '/iphone-18-pro/6.3in-256gb?me=NL', 'DE'],
  ['49-range-in-dong-against-a-province', '/macbook-pro/16in-m5-max-18cpu-32gpu-36gb-memory-2000gb-standard-glass?me=US&vs=CA-NT&in=VND'],
  ['50-canada-range-compared-with-the-united-states', '/?me=CA&vs=US'],
  ['51-california-compared-with-the-netherlands', '/?me=NL&vs=US-CA'],
  ['52-before-tax-netherlands-compared-with-california', '/?me=NL&vs=US-CA&tax=before'],
  ['53-before-tax-pop-up-of-the-netherlands', '/?me=NL&tax=before', undefined, page => openPlace(page, 'NL')],
  ['54-before-tax-brazil', '/?me=BR&tax=before'],
  ['55-before-tax-about-these-prices', '/?me=NL&tax=before', undefined, page => page.getByRole('button', { name: 'About these prices' }).click()],
];
// Each card's address without its shape: /share-card (a link's preview) or /post-picture (a picture attached to a post) goes in front.
const shareCards: [string, string][] = [
  ['card-01-netherlands', '/iphone-18-pro/6.3in-256gb.png?me=NL'],
  ['card-02-with-comparison', '/iphone-18-pro/6.3in-256gb.png?me=NL&vs=JP'],
  ['card-03-palestine', '/iphone-18-pro/6.3in-256gb.png?me=PS'],
  ['card-04-california-and-ontario', '/iphone-18-pro/6.3in-256gb.png?me=US-CA&vs=CA-ON'],
  ['card-05-united-states-no-state', '/iphone-18-pro/6.3in-256gb.png?me=US&vs=NL'],
  ['card-06-oregon', '/iphone-18-pro/6.3in-256gb.png?me=US-OR'],
  ['card-07-macbook-pro-dong', `${topMacBookPro}.png?me=VN&in=VND&vs=KR`],
  ['card-08-ipad-pro-euros', '/ipad-pro/11in-256gb-wi-fi-standard-glass.png?me=NL&in=EUR&vs=GB'],
  ['card-09-airtag', '/airtag/1-pack.png?me=NL'],
  ['card-10-no-visitor', '/iphone-18-pro/6.3in-256gb.png'],
  ['card-11-macbook-pro-california-and-united-kingdom', '/macbook-pro/14in-m6-12cpu-12gpu-16gb-memory-1000gb-standard-glass.png?me=US-CA&vs=GB'],
  ['card-12-longest-place-names', `${topMacBookPro}.png?me=CA-NT&vs=AE&in=EUR`],
  ['card-13-range-against-a-province-in-yen', '/ipad-pro/13in-2000gb-wi-fi-cellular-nano-texture-glass.png?me=US&vs=CA-NT&in=JPY'],
  ['card-14-mac-studio-netherlands-and-california', '/mac-studio/m5-ultra-30cpu-64gpu-96gb-memory-1000gb.png?me=NL&vs=US-CA'],
  ['card-15-before-tax-netherlands-and-california', '/iphone-18-pro/6.3in-256gb.png?me=NL&vs=US-CA&tax=before'],
  ['card-16-before-tax-brazil', '/iphone-18-pro/6.3in-256gb.png?me=BR&tax=before'],
];

const failures: string[] = [];
function check(what: string, isTrue: boolean, detail = ''): void {
  console.log(`${isTrue ? 'ok  ' : 'FAIL'} ${what}${isTrue || !detail ? '' : `: ${detail}`}`);
  if (!isTrue) failures.push(what);
}

const browser: Browser = await chromium.launch();

// A page whose visitor's connection comes from the given country, as /api/whereami would say on the real site.
async function openPage(context: BrowserContext, address: string, visitorCountry: string | null = null): Promise<Page> {
  const page = await context.newPage();
  page.on('pageerror', problem => check(`no script error at ${address}`, false, problem.message));
  await page.route('**/api/whereami', route => route.fulfill({ json: { country: visitorCountry } }));
  await page.goto(siteAddress + address);
  await page.waitForFunction(() => document.documentElement.dataset.page !== 'loading');
  await page.waitForLoadState('networkidle');
  return page;
}
const newContext = (size: SizeName, colorScheme: 'light' | 'dark' = 'light', extra: Parameters<Browser['newContext']>[0] = {}) => browser.newContext({
  viewport: sizes[size], deviceScaleFactor: 2, colorScheme, reducedMotion: 'reduce', ...(size === 'phone' ? { hasTouch: true, isMobile: true } : {}), ...extra,
});
const laptopContext = () => newContext('laptop', 'light', { acceptDownloads: true, permissions: ['clipboard-read', 'clipboard-write'] });

async function photographEveryState(): Promise<void> {
  for (const sizeName of Object.keys(sizes) as SizeName[]) for (const colorScheme of ['light', 'dark'] as const) {
    const context = await newContext(sizeName, colorScheme);
    for (const [name, address, countryOpenedIn, action] of pageStates) {
      const photographName = `${sizeName}-${colorScheme}-${name}`;
      if (!photographName.includes(onlyNamesContaining)) continue;
      const page = await openPage(context, address, countryOpenedIn);
      await page.evaluate(() => Promise.all([...document.images].map(image => image.decode().catch(() => {}))));
      await settled(page);
      if (action) {
        await action(page);
        await settled(page);
        await page.evaluate(() => Promise.all([...document.images].map(image => image.decode().catch(() => {}))));
      }
      await page.screenshot({ path: `${photographFolder}/${photographName}.png` });
      await page.close();
    }
    await context.close();
  }
}

// Both shapes of each card, then the ways a phone's Twitter feed shows them, about 360 points wide: the link's preview, trimmed to
// 1.91:1 with the page's Twitter title laid over its bottom left corner; the picture posted alone; and the picture first in a
// carousel of pictures, where a tile is about 262 points wide and 20:17.
async function photographShareCards(): Promise<void> {
  const context = await browser.newContext({ viewport: { width: 360, height: 900 }, deviceScaleFactor: 3 });
  for (const [name, address] of shareCards) {
    if (!name.includes(onlyNamesContaining)) continue;
    const dataUrls: Record<string, string> = {};
    for (const shape of ['share-card', 'post-picture']) {
      const response = await fetch(`${siteAddress}/${shape}${address}`), bytes = Buffer.from(await response.arrayBuffer());
      if (!response.ok) throw new Error(`${name} ${shape}: ${response.status}`);
      await writeFile(`${photographFolder}/${name}-${shape}.png`, bytes);
      dataUrls[shape] = `data:image/png;base64,${bytes.toString('base64')}`;
    }
    const twitterTitle = (await (await fetch(siteAddress + address.replace('.png', ''))).text()).match(/<meta name="twitter:title" content="([^"]*)">/)![1];
    const frame = (style: string, dataUrl: string, laidOver = '') => `<div style="${style};position:relative;border-radius:16px;overflow:hidden;border:1px solid #cfd9de"><img src="${dataUrl}" style="width:100%;height:100%;object-fit:cover;display:block">${laidOver}</div>`;
    const titleLaidOver = `<div style="position:absolute;left:12px;right:12px;bottom:12px;display:flex"><span style="background:rgba(0,0,0,0.77);color:#fff;border-radius:4px;padding:0 4px;font:13px/20px system-ui;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${twitterTitle}</span></div>`;
    const page = await context.newPage();
    await page.setContent(`<body style="margin:0;padding:12px;font:13px system-ui;color:#536471;display:grid;gap:8px;width:336px">
      Link preview${frame('aspect-ratio:1.91', dataUrls['share-card'], titleLaidOver)}
      Picture posted alone${frame('aspect-ratio:20/17', dataUrls['post-picture'])}
      First picture of two<div style="display:flex;gap:6px;overflow:hidden">${frame('flex:none;width:262px;aspect-ratio:20/17', dataUrls['post-picture'])}<div style="flex:none;width:120px;background:#cfd9de;border-radius:16px"></div></div></body>`);
    await page.screenshot({ path: `${photographFolder}/${name}-in-twitter.png`, fullPage: true });
    await page.close();
  }
  await context.close();
}

const price = async (page: Page, role: string) => (await page.locator(`.column-${role} .amounts`).innerText()).replace('*', '').replace(/\s+/g, ' ').trim();

async function journeyByMouse(): Promise<void> {
  const context = await laptopContext();
  const page = await openPage(context, '/', 'NL');
  const firstPrice = await price(page, 'visitor');
  check('the visitor’s country comes from /api/whereami', (await answerText(page)).includes('Netherlands') && /^\$[\d,]+$/.test(firstPrice) && (await answerText(page)).includes('€1,479'), await answerText(page));
  check('the address carries the visitor’s place', page.url().includes('me=NL'), page.url());

  await page.getByRole('combobox', { name: 'Product' }).click();
  await page.getByRole('option', { name: /^iPad Pro/ }).click();
  check('choosing a product changes the answer', (await page.getByRole('combobox', { name: 'Product' }).innerText()).includes('iPad Pro') && page.url().includes('/ipad-pro/'), page.url());
  await page.getByRole('combobox', { name: 'Configuration' }).click();
  await page.getByRole('option', { name: /^13-inch, M5, 1TB, Wi-Fi, Nano-texture glass/ }).click();
  check('the address names the configuration', page.url().includes('/ipad-pro/13in-1000gb-wi-fi-nano-texture-glass'), page.url());

  await page.getByRole('combobox', { name: 'Prices in' }).click();
  await page.getByRole('option', { name: /^Euros/ }).click();
  await page.waitForURL(/in=EUR/);
  check('switching currency shows euros first', /^€[\d,]+$/.test(await price(page, 'visitor')) && page.url().includes('in=EUR'), await price(page, 'visitor'));

  await page.getByRole('button', { name: 'Compare with a place' }).click();
  await page.getByRole('combobox', { name: 'Search countries, states and provinces' }).fill('ontario');
  await page.getByRole('option', { name: /^Ontario, Canada/ }).click();
  check('search finds a province directly and compares with it', (await page.locator('.column-compared').innerText()).includes('Ontario') && page.url().includes('vs=CA-ON'), page.url());
  await page.getByRole('button', { name: /^Compared with Ontario/ }).click();
  await page.getByRole('option', { name: 'No comparison' }).click();
  check('the comparison can be removed', (await page.locator('.column-compared').innerText()).includes('Choose a place') && !page.url().includes('vs='));

  const landBefore = await page.locator('.map-land').getAttribute('transform');
  await zoomAtPlace(page, 'TR', 1);
  check('the wheel over a label zooms the map', await page.locator('.map-land').getAttribute('transform') !== landBefore);
  await page.getByRole('button', { name: 'Zoom out' }).click();
  await page.waitForTimeout(500);
  await page.locator('.map-label[data-place="TR"]').click();
  check('a place on the map opens its pop-up', (await placePopUp(page).innerText()).includes('Turkey'));
  const applePage = await placePopUp(page).locator('.pop-up-link').getAttribute('href');
  check('the pop-up links to Apple’s own page for the product', /^https:\/\/www\.apple\.com\/tr\//.test(applePage ?? ''), applePage ?? '');
  await page.getByRole('button', { name: 'Compare with you' }).click();
  check('the pop-up fixes the place as the comparison', (await page.locator('.column-compared').innerText()).includes('Turkey') && page.url().includes('vs=TR') && !(await placePopUp(page).isVisible()));

  const cheapestName = await page.locator('.column-cheapest .place-words').innerText();
  await page.locator('.column-cheapest .place-name').click();
  check('the cheapest place’s name opens its pop-up on the map', await placePopUp(page).isVisible() && (await placePopUp(page).locator('.pop-up-title').innerText()) === cheapestName, cheapestName);
  await page.keyboard.press('Escape');

  // Back undoes each choice of prices in turn.
  await page.goBack(); await settled(page);
  check('Back removes the comparison with Turkey', !page.url().includes('vs=TR') && (await page.locator('.column-compared').innerText()).includes('Choose a place'), page.url());
  await page.goBack(); await page.goBack(); await settled(page);
  check('Back returns to euros without Ontario', page.url().includes('in=EUR') && !page.url().includes('vs='), page.url());
  await page.goBack(); await settled(page);
  check('Back returns to US dollars', !page.url().includes('in=EUR') && (await price(page, 'visitor')).startsWith('$'), page.url());
  await page.goBack(); await page.goBack(); await settled(page);
  check('Back returns to the first product', page.url().includes('/iphone-18-pro/') && (await price(page, 'visitor')) === firstPrice, page.url());
  await page.goForward(); await settled(page);
  check('Forward returns to iPad Pro', page.url().includes('/ipad-pro/') && (await page.getByRole('combobox', { name: 'Product' }).innerText()).includes('iPad Pro'), page.url());

  // Sharing.
  await page.goto(`${siteAddress}/?me=NL&vs=JP&in=EUR`);
  await page.waitForFunction(() => document.documentElement.dataset.page === 'ready');
  await page.getByRole('button', { name: 'Share' }).click();
  const shareAddress = `${siteAddress}/iphone-18-pro/6.3in-256gb?me=NL&vs=JP&in=EUR`;
  const postLink = async () => new URL((await page.locator('#post-on-twitter').getAttribute('href'))!);
  check('the post links to this exact comparison', (await postLink()).searchParams.get('url') === shareAddress, (await postLink()).searchParams.get('url') ?? '');
  check('the picture in the dialog is the server’s card', await page.locator('.share-card').evaluate(async (image: HTMLImageElement) => { await image.decode(); return image.naturalWidth === 1600; }));
  await page.getByRole('button', { name: 'Copy link' }).click();
  check('Copy link puts the link on the clipboard', await page.evaluate(() => navigator.clipboard.readText()) === shareAddress);
  await page.getByRole('button', { name: 'Copy picture' }).click();
  await page.locator('.share-status', { hasText: 'Picture copied.' }).waitFor();
  check('Copy picture puts the card on the clipboard', await page.evaluate(async () => (await navigator.clipboard.read())[0].types.includes('image/png')));
  const [download] = await Promise.all([page.waitForEvent('download'), page.getByRole('link', { name: 'Save picture' }).click()]);
  await download.saveAs(`${photographFolder}/downloaded-share-card.png`);
  check('Save picture downloads a PNG', download.suggestedFilename() === 'apple-prices-iphone-18-pro.png');
  await page.keyboard.press('Escape');
  await settled(page);
  check('Escape closes the share dialog', !(await page.locator('.dialog').isVisible()));

  // The share link's own page carries the tags X reads.
  const sharedHtml = await (await fetch(shareAddress)).text();
  check('the shared link’s preview picture is its own card', sharedHtml.includes(`<meta name="twitter:image" content="${siteAddress}/share-card/iphone-18-pro/6.3in-256gb.png?me=NL&amp;vs=JP&amp;in=EUR">`) && sharedHtml.includes('summary_large_image'));
  check('the page has its answer without JavaScript', sharedHtml.includes('costs €1,479 in the Netherlands'));
  await context.close();
}

// The switch takes every price to before tax and back: the Netherlands' €1,479 less 21% VAT, Oregon unchanged with no sales tax,
// and the share link and its picture keep the choice.
async function journeyWithTheTaxSwitch(): Promise<void> {
  const context = await laptopContext();
  const page = await openPage(context, '/?me=NL&vs=US-OR&in=EUR');
  const oregonWithTax = await price(page, 'compared');
  check('prices include tax at first', (await price(page, 'visitor')) === '€1,479' && (await page.getByRole('switch', { name: 'Include tax' }).getAttribute('aria-checked')) === 'true', await price(page, 'visitor'));
  await page.getByRole('switch', { name: 'Include tax' }).click();
  await settled(page);
  const note = page.locator('.pop-up-of-note');
  check('the first time tax is turned off, a note says which taxes come out', await note.isVisible() && (await note.innerText()).includes('Turkey’s and Brazil’s extra taxes'));
  await note.getByRole('button', { name: 'OK' }).click();
  await settled(page);
  check('OK closes the note', !(await note.isVisible()));
  check('the switch shows the Netherlands before 21% VAT', (await price(page, 'visitor')) === '€1,222' && page.url().includes('tax=before'), `${await price(page, 'visitor')} ${page.url()}`);
  check('Oregon, with no sales tax, is the same before tax', (await price(page, 'compared')) === oregonWithTax, `${oregonWithTax} then ${await price(page, 'compared')}`);
  check('the map key says which places have no price before tax', (await page.locator('.map-key').innerText()).replace(/\s+/g, ' ').includes('No price before tax'));
  await page.getByRole('button', { name: 'Share' }).click();
  await settled(page);
  const postLink = new URL((await page.locator('#post-on-twitter').getAttribute('href'))!);
  check('the share link keeps prices before tax', (postLink.searchParams.get('url') ?? '').includes('tax=before'), postLink.searchParams.get('url') ?? '');
  await page.keyboard.press('Escape');
  const picture = await fetch(`${siteAddress}/post-picture/iphone-18-pro/6.3in-256gb.png?me=NL&vs=US-OR&in=EUR&tax=before`);
  check('the picture for a link before tax is made', picture.ok && picture.headers.get('content-type') === 'image/png');
  check('the shared page says its prices are before tax', (await (await fetch(`${siteAddress}/iphone-18-pro/6.3in-256gb?me=NL&in=EUR&tax=before`)).text()).includes('Prices before tax.'));
  await page.getByRole('switch', { name: 'Include tax' }).click(); await settled(page);
  await page.getByRole('switch', { name: 'Include tax' }).click(); await settled(page);
  check('the note shows only once', !(await note.isVisible()));
  await page.goBack(); await settled(page);
  check('Back returns to prices with tax', (await price(page, 'visitor')) === '€1,479' && !page.url().includes('tax=') && (await page.getByRole('switch', { name: 'Include tax' }).getAttribute('aria-checked')) === 'true', page.url());
  await context.close();
}

// Turkey and Brazil add taxes on top of VAT or state sales tax; before tax takes them all out and leaves the import duty in.
async function journeyWithTurkeyAndBrazilBeforeTax(): Promise<void> {
  const context = await laptopContext();
  const page = await openPage(context, '/iphone-18-pro/6.3in-256gb?me=TR&vs=BR&tax=before');
  const priceWithLocal = async (role: string) => (await page.locator(`.column-${role} .column-price`).innerText()).replace(/\s+/g, ' ');
  check('Turkey’s iPhone before tax is ₺137,999 less its culture share, TRT fee, special consumption tax and VAT', (await priceWithLocal('visitor')).includes('₺67,640'), await priceWithLocal('visitor'));
  check('Brazil’s iPhone before tax is R$11,999 less its state sales tax, PIS and COFINS, and IPI', (await priceWithLocal('compared')).includes('R$7,509'), await priceWithLocal('compared'));
  await page.goto(`${siteAddress}/airpods-pro-3/standard?me=TR&tax=before`); await settled(page);
  check('where a tax on a kind of product is not confirmed, its price before tax is not known', (await page.locator('.band-notice').innerText()).includes('Turkey’s price before tax isn’t known'), await page.locator('.band-notice').innerText());
  await context.close();
}

async function journeyByKeyboard(): Promise<void> {
  const context = await laptopContext();
  const page = await openPage(context, '/?me=NL');
  const focusedWords = () => page.evaluate(() => (document.activeElement as HTMLElement).innerText || document.activeElement!.getAttribute('aria-label') || '');
  const focusedName = () => page.evaluate(() => document.activeElement!.getAttribute('aria-label') ?? document.activeElement!.getAttribute('aria-labelledby') ?? '');
  await page.keyboard.press('Tab');
  await page.keyboard.press('Tab');
  check('the next Tab reaches the product', (await focusedWords()).includes('iPhone 18 Pro'));
  await page.keyboard.press('Enter');
  await settled(page);
  check('Enter opens the product list', await page.getByRole('listbox', { name: 'Product' }).isVisible());
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('Enter');
  await settled(page);
  check('arrow keys and Enter choose a product', page.url().includes('/iphone-18-pro-max/') && (await price(page, 'visitor')).startsWith('$'), page.url());
  check('focus returns to the product', (await focusedWords()).includes('iPhone 18 Pro Max'));
  await page.keyboard.press('Tab');
  await page.keyboard.press('Enter');
  await settled(page);
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('Enter');
  await settled(page);
  check('arrow keys choose the next storage size', page.url().includes('6.9in-512gb'), page.url());
  await page.keyboard.press('Enter');
  await settled(page);
  await page.keyboard.press('Escape');
  await settled(page);
  check('Escape closes a list and returns focus to what opened it', !(await page.getByRole('listbox', { name: 'Configuration' }).isVisible()) && (await focusedWords()).includes('512GB'), await focusedName());
  await page.keyboard.press('Tab'); await page.keyboard.press('Tab'); await page.keyboard.press('Tab');
  check('Tab reaches the visitor’s place', (await focusedName()).startsWith('You are in Netherlands'), await focusedName());
  await page.keyboard.press('Enter');
  await settled(page);
  await page.keyboard.type('japan');
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('Enter');
  await settled(page);
  check('typing in the place list and Enter choose a place', page.url().includes('me=JP'), page.url());
  await page.locator('.map-drawing').focus();
  const landBefore = await page.locator('.map-land').getAttribute('transform');
  await page.keyboard.press('+');
  await page.keyboard.press('ArrowRight');
  check('plus and arrow keys zoom and move the map', await page.locator('.map-land').getAttribute('transform') !== landBefore);
  check('the map key shows the cheapest and dearest price and the way to how prices are worked out', /^\$[\d,]+\$[\d,]+NopricefromApple/.test((await page.locator('.map-key').innerText()).replace(/\s/g, '')) && await page.locator('.map-key').getByRole('button', { name: 'About these prices' }).isVisible(), await page.locator('.map-key').innerText());
  await context.close();
}

async function journeysAboutPlace(): Promise<void> {
  const portlandOregon = { latitude: 45.52, longitude: -122.68 }, toronto = { latitude: 43.65, longitude: -79.38 };
  const withLocation = await browser.newContext({ viewport: laptop, reducedMotion: 'reduce', geolocation: portlandOregon, permissions: ['geolocation'] });
  let page = await openPage(withLocation, '/', 'US');
  check('a visitor in the United States sees the range of its states and is asked for theirs', (await price(page, 'visitor')) === '$1,199 to $1,322' && (await answerText(page)).includes('Choose your state'), await answerText(page));
  await page.locator('.map-label[data-place="US"]').click();
  check('the United States’ pop-up says its sales tax is the population-weighted average', (await placePopUp(page).innerText()).includes('population-weighted average'));
  await page.keyboard.press('Escape');
  const requestsBefore: string[] = [];
  page.on('request', request => requestsBefore.push(request.url()));
  await page.locator('#answer').getByRole('button', { name: 'Use my location' }).click();
  await page.waitForURL(/me=US-OR/);
  check('Use my location finds the state', page.url().includes('me=US-OR') && (await price(page, 'visitor')) === '$1,199');
  check('the position is sent nowhere', !requestsBefore.some(address => address.includes('45.5') || address.includes('122.6')), requestsBefore.join(' '));
  await withLocation.close();
  const inToronto = await browser.newContext({ viewport: laptop, reducedMotion: 'reduce', geolocation: toronto, permissions: ['geolocation'] });
  page = await openPage(inToronto, '/?me=NL');
  await page.getByRole('button', { name: /^You are in Netherlands/ }).click();
  await page.locator('#visitor-place').getByRole('button', { name: 'Use my location' }).click();
  await page.waitForURL(/me=CA-ON/);
  await settled(page);
  check('Use my location finds a Canadian province from the place list', (await answerText(page)).includes('Ontario') && !(await page.locator('.list-of-places').first().isVisible()));
  await inToronto.close();

  const withoutLocation = await browser.newContext({ viewport: laptop, reducedMotion: 'reduce', permissions: [] });
  page = await openPage(withoutLocation, '/', 'US');
  await page.locator('#answer').getByRole('button', { name: 'Use my location' }).click();
  await page.waitForFunction(() => document.querySelector('#answer')!.textContent!.includes('did not share'));
  check('a refused location says so and offers the list', (await answerText(page)).includes('Your browser did not share your location. Choose your place from the list.'));
  await page.getByRole('button', { name: 'Choose your state' }).click();
  await page.getByRole('option', { name: /^California, United States/ }).click();
  check('the state can be chosen from the list instead', page.url().includes('me=US-CA') && (await price(page, 'visitor')) === '$1,322', page.url());
  await openPlace(page, 'US-CA');
  check('a state’s pop-up says its tax is the population-weighted average', (await placePopUp(page).innerText()).includes('(population-weighted average)'));
  await page.keyboard.press('Escape');

  page = await openPage(withoutLocation, '/iphone-18-pro/6.3in-256gb?me=NL', 'DE');
  await settled(page);
  check('a shared link opened in another country shows what was shared', page.url().includes('me=NL') && !page.url().includes('DE') && (await answerText(page)).includes('Shared place')
    && (await answerText(page)).includes('€1,479') && !/\byou\b/i.test(await answerText(page)), `${page.url()} ${await answerText(page)}`);
  await page.getByRole('button', { name: 'See the price in Germany' }).click();
  check('one action shows the opener’s own price beside the shared place', page.url().includes('me=DE') && page.url().includes('vs=NL') && (await page.locator('.column-visitor').innerText()).startsWith('You')
    && (await page.locator('.column-compared').innerText()).includes('Netherlands'), page.url());
  await page.goBack(); await settled(page);
  check('Back returns to the shared view', page.url().includes('me=NL') && !page.url().includes('vs='), page.url());
  page = await openPage(withoutLocation, '/', 'IL');
  check('Palestine: the page says prices were not found', (await answerText(page)).includes('We couldn’t find prices in occupied Palestine.') && (await answerText(page)).includes('Palestine'));
  page = await openPage(withoutLocation, '/?me=NL');
  await page.getByRole('button', { name: 'Compare with a place' }).click();
  await page.getByRole('combobox', { name: 'Search countries, states and provinces' }).fill('pales');
  check('a place with no price is not offered as a comparison', await page.getByRole('option', { name: /Palestine/ }).count() === 0 && await page.getByText('No place with that name.').isVisible());
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: /^You are in Netherlands/ }).click();
  await page.getByRole('combobox', { name: 'Search countries, states and provinces' }).fill('pales');
  await page.getByRole('option', { name: /Palestine/ }).click();
  check('a place with no price can still be where the visitor is', page.url().includes('me=PS'));
  await withoutLocation.close();
}

async function journeysOnAPhone(): Promise<void> {
  const context = await newContext('phone');
  const page = await openPage(context, '/?me=NL');
  await page.getByRole('combobox', { name: 'Product' }).click();
  await settled(page);
  await page.getByRole('option', { name: /^iPhone Air/ }).click();
  await settled(page);
  check('choosing from the sheet changes the product', page.url().includes('/iphone-air/'), page.url());
  await page.getByRole('button', { name: 'Compare with a place' }).click();
  await settled(page);
  await page.getByRole('combobox', { name: 'Search countries, states and provinces' }).fill('japan');
  await page.getByRole('option', { name: /^Japan/ }).click();
  await settled(page);
  check('on a phone the place list searches and compares', page.url().includes('vs=JP'), page.url());
  await page.locator('.column-cheapest .place-name').click();
  await settled(page);
  check('on a phone the cheapest place’s name opens its pop-up', await placePopUp(page).isVisible());
  await page.screenshot({ path: `${photographFolder}/phone-light-50-pop-up-sheet.png` });
  await context.close();
}

if (!onlyNamesContaining || onlyNamesContaining === 'journeys') {
  await journeyByMouse();
  await journeyWithTheTaxSwitch();
  await journeyWithTurkeyAndBrazilBeforeTax();
  await journeyByKeyboard();
  await journeysAboutPlace();
  await journeysOnAPhone();
  const notFound = await fetch(`${siteAddress}/iphone-18-pro/no-such-configuration`);
  check('an address with no page answers 404 with a way home', notFound.status === 404 && (await notFound.text()).includes('href="/"'));
}
if (onlyNamesContaining !== 'journeys') {
  await photographShareCards();
  await photographEveryState();
}
await browser.close();
console.log(failures.length ? `\n${failures.length} FAILED:\n${failures.join('\n')}` : '\nEverything checked is working.');
process.exit(failures.length ? 1 : 0);
