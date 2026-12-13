const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const http = require('node:http');
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright-core');
const root = path.join(__dirname, '..');
const cases = {
  'muguruza-fm-40-tour-la-laguna-04-03-2027':'tickety',
  'muguruza-fm-40-tour-las-palmas-06-03-2027':'tomaticket',
  'andrew-collins-trio-gira-espana-2027/madrid':'ticketandroll',
  'andrew-collins-trio-gira-espana-2027/barcelona':'aclam',
  'acantha-lang-el-sauzal-23-01-2027':'tickety',
  'acantha-lang-lanzarote-21-01-2027':'cultura_lanzarote',
  'acantha-lang-las-palmas-22-01-2027':'auditorio_alfredo_kraus',
  'xoel-lopez-telde-02-04-2027':'tureservaonline',
  'mala-gestion-gran-canaria-03-04-2027':'tickety',
  'poseidon-rock-fest-telde-12-06-2027':'tickety'
};
const locales = [['es','/conciertos/2027/', '/','/proximos-conciertos/'], ['en','/en/concerts/2027/', '/en/','/en/upcoming-concerts/'], ['de','/de/konzerte/2027/', '/de/','/de/kommende-konzerte/']];
const ext = {'.js':'text/javascript','.css':'text/css','.html':'text/html; charset=utf-8','.json':'application/json','.webp':'image/webp'};
const handler = async (req,res) => {
  try { const u = new URL(req.url, 'http://localhost'); const file = path.resolve(root, '.' + u.pathname + (u.pathname.endsWith('/') ? 'index.html' : '')); if (!file.startsWith(root+'/')) throw Error();
  const body = await fs.readFile(file); res.writeHead(200, {'Content-Type': ext[path.extname(file)] || 'application/octet-stream'}); res.end(body); }
  catch {res.writeHead(404);res.end();}
};
async function main() {
  const server = http.createServer(handler); await new Promise(resolve => server.listen(0,'127.0.0.1',resolve));
  const host = `http://127.0.0.1:${server.address().port}`;
  let browser; const reports=[];
  try {
    browser = await chromium.launch({executablePath: process.env.CHROME || '/usr/bin/google-chrome', headless:true,args:['--no-sandbox']});
    for (const [lang, prefix, home, agenda] of locales) {
      for (const mobile of [false,true]) {
        const ctx = await browser.newContext({viewport: mobile?{width:390,height:844}:{width:1366,height:900},isMobile:mobile,hasTouch:mobile, serviceWorkers:'block'});
        const network = [];
        await ctx.route('**/*', async route => {
          const url = new URL(route.request().url());
          if(url.origin===host) return route.continue();
          network.push(url.hostname);
          // Every third-party request is intercepted, including the first navigation to a ticket seller.
          return route.fulfill({status:200,contentType:route.request().isNavigationRequest()?'text/html':'text/javascript',body:route.request().isNavigationRequest()?'<p>Isolated navigation test</p>':''});
        });
        const page = await ctx.newPage();
        page.setDefaultTimeout(7500);
        const events = () => page.evaluate(() => (window.dataLayer||[]).filter(x=>x.event==='salan_ticket_outbound_v1'));
        const visit = x => page.goto(host+x,{waitUntil:'domcontentloaded'});
        const activate = async (locator, options={})=>{
          const link = await locator.getAttribute('href'); const expected = new URL(link);
          // Keep the tested document in place when following links that are same-tab in production.
          await locator.evaluate(a=>a.target='_blank');
          const [popup] = await Promise.all([ctx.waitForEvent('page',{timeout:4500}),locator.click(options)]);
          await popup.waitForURL(u=>u.hostname===expected.hostname,{timeout:4500}); assert.equal(popup.url(),expected.href);
          await popup.close();
        };
        await visit(prefix+'muguruza-fm-40-tour-las-palmas-06-03-2027/');
        assert.equal(await page.locator('#cookie-banner').isVisible(),true);
        assert.equal(await page.locator('#salan-gtm').count(),0);
        await page.locator('#ck-accept-necessary').click();
        await activate(page.locator('a[data-salan-ticket]').first());
        assert.deepEqual(await events(), []);
        assert.equal(network.some(h=>/googletagmanager|facebook/.test(h)),false);
        await page.locator('footer a[onclick*="salanCookiesOpen"]').click();
        assert.equal(await page.locator('#cookie-banner').isVisible(),true);
        await page.locator('#ck-accept-all').click();
        assert.equal(await page.locator('#salan-gtm').count(),1);
        assert.equal(await page.evaluate(()=>window.dataLayer.filter(x=>x.event==='gtm.js').length),1);
        for (const [slug,provider] of Object.entries(cases)) {
          await visit(prefix+slug+'/');
          const link = page.locator('a[data-salan-ticket]').first();
          await link.evaluate(a=>{a.href += (a.href.includes('?')?'&':'?')+'qa_private_probe=do-not-send#not-for-analytics'});
          const count = (await events()).length;
          await link.evaluate(a=>{const target=a.target;a.target='_blank';const evt=new MouseEvent('click',{bubbles:true,cancelable:true});a.addEventListener('click',e=>e.preventDefault(),{once:true});a.dispatchEvent(evt);a.target=target;});
          assert.equal((await events()).length,count);
          if(slug.includes('barcelona')){
            await link.evaluate(a=>a.addEventListener('click',e=>e.preventDefault(),{once:true}));
            await link.click(); assert.equal((await events()).length,count);
          }
          await activate(link);
          const calls = await events(); assert.equal(calls.length,count+1);
          const [entry] = calls;
          assert.equal(entry.concert_id,slug.replace('/','-'));assert.equal(entry.ticket_provider,provider);assert.equal(entry.page_language,lang);assert.match(entry.event_date,/^2027-/);assert.ok(entry.artist && entry.event_city);
          assert.ok(!JSON.stringify(entry).includes('qa_private_probe'));assert.deepEqual(Object.keys(entry).sort(),['artist','button_location','concert_id','event','event_city','event_date','page_language','ticket_provider']);
        }
        await visit(prefix+'andrew-collins-trio-gira-espana-2027/');
        const dateLinks=page.locator('a[data-salan-location="tour_date"]');assert.equal(await dateLinks.count(),2);
        await activate(dateLinks.first()); assert.equal((await events())[0].button_location,'tour_date');
        await visit(prefix+'andrew-collins-trio-gira-espana-2027/lanzarote/');assert.equal(await page.locator('a[data-salan-ticket]').count(),0);assert.deepEqual(await events(),[]);
        await visit(prefix+'muguruza-fm-40-tour-las-palmas-06-03-2027/');
        await page.locator('footer a[onclick*="salanCookiesOpen"]').click();
        await Promise.all([page.waitForNavigation({waitUntil:'domcontentloaded'}),page.locator('#ck-accept-necessary').click()]);
        assert.equal(await page.locator('#salan-gtm').count(),0);assert.equal(await page.evaluate(()=>localStorage.getItem('salan_consent')),'necessary');
        await page.evaluate(()=>localStorage.setItem('salan_consent','all'));
        for (const [url,loc] of [[home,'home_card'],[agenda,'agenda_card']]) {
          let mockedFeed=0; const feedRoute = async route=>{ const r=await route.fetch();const data=await r.json();await route.fulfill({json:data.filter(x=>!x.id.includes('acantha-lang-el-sauzal-23-01-2027'))});mockedFeed++;};
          await page.route(/\/(conciertos|concerts\.(en|de))\.json$/,feedRoute);
          await visit(url); const card=page.locator(`a[data-salan-location="${loc}"][data-salan-ticket^="muguruza"]`).first();
          await page.waitForFunction(()=>![...document.querySelectorAll('#upcoming-grid [data-event-id], #agenda-grid [data-event-id]')].some(x=>x.dataset.eventId.includes('acantha-lang-el-sauzal')));
          assert.equal(mockedFeed,1);
          if (await card.isVisible()) {await activate(card);assert.equal((await events())[0].button_location,loc);}
          else {assert.ok(await card.count());} // mobile homepage uses carousel links to fichas, not direct sales
          const info=page.locator('.carousel-item[href*="andrew-collins"], a.concert-card-info[href*="andrew-collins"]').filter({visible:true}).first();
          if(await info.count()) assert.equal(await info.getAttribute('data-salan-ticket'),null);
          await page.unroute(/\/(conciertos|concerts\.(en|de))\.json$/,feedRoute);
        }
        reports.push(`${lang} ${mobile?'móvil':'ordenador'}: diez fichas, gira, venta pendiente, portada/agenda, consentimiento, navegación y privacidad`);
        console.log('PASS',reports.at(-1));
        await ctx.close();
      }
    }
  } finally {if(browser) await browser.close();await new Promise(resolve=>server.close(resolve));}
}
main().catch(e=>{console.error(e);process.exit(1);});
