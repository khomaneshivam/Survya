/* Browser-only fixtures. No live backend, no real users, and no outgoing messages. */
const { chromium } = require('playwright');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = process.env.SURVYA_PREVIEW_URL || 'http://127.0.0.1:3100';
const account = { id:99, name:'Demo Operator', email:'operator@example.invalid', role:'SUPER_ADMIN', tenant_id:2, tenant:{ id:2, name:'Demo Workspace' } };
const old = new Date(Date.now() - 15*24*60*60*1000).toISOString();
const fresh = new Date(Date.now() - 2*24*60*60*1000).toISOString();
const campaigns = [
  {id:2,name:'Weekend offers',template:'Offers',created_at:fresh,status:'COMPLETED',valid_contacts:160,sent_count:154,failed_count:6},
  {id:1,name:'April update',template:'Updates',created_at:old,status:'COMPLETED',valid_contacts:100,sent_count:97,failed_count:3}
];
const leads = Array.from({length:14}, (_, n) => ({
  id:100+n, guest_name:['Aarav Mehta','Diya Shah','Ishaan Rao','Meera Joshi','Neel Patil','Riya Iyer','Sara Desai','Tara Nair','Vihaan Joshi','Yash Shah','Zara Kulkarni','Anya Rao','Kabir Shah','Naina Mehta'][n],
  phone_e164:`+120255501${String(n).padStart(2,'0')}`, check_in:'2026-12-19',check_out:'2026-12-21',
  room_type_name:['Deluxe','Garden view','Sea view'][n%3],adults:2,children:n%2,rooms_requested:1,
  status:['NEW','QUOTED','WON','LOST'][n%4],latest_quote_total:n%3===0 ? 0 : 4500+n*650,
  availability_check:{available:true,nights:2,min_available_qty:3}, notes:'Guest asked for a quiet room and a late check-in.'
}));
const ok = data => ({success:true,data});
const fixtures = {
  '/api/auth/me': {success:true,user:account},
  '/api/health': {success:true,status:'healthy'},
  '/api/settings/verify-meta': {success:true},
  '/api/reports/overview': ok({totalRecipients:260,totalDelivered:251,totalRead:193}),
  '/api/campaigns': ok(campaigns),
  '/api/reports/campaigns': ok([{id:22, contact_name:'Demo Recipient', phone_number:'12025550140', status:'DELIVERED', campaign_name:'Weekend offers', template_name:'Offers', sent_at:fresh}]),
  '/api/v1/dashboard/summary': ok({counts:{NEW:9,QUALIFIED:6,QUOTED:3,WON:12,LOST:2}}),
  '/api/settings': ok({}),
  '/api/auth/workspaces': ok([])
};
const errors = [];
const errorBanner = /Something went wrong rendering this view|Unable to display "|New Release Available/;

async function setup(browser, options, role) {
  const {fixtureDelay, ...viewportOptions} = options;
  const ctx = await browser.newContext({serviceWorkers:'block',...viewportOptions});
  await ctx.addInitScript(() => { localStorage.setItem('token','visual-fixture-not-a-real-token'); });
  await ctx.route('**/*', async route => {
    const url = new URL(route.request().url());
    if (url.origin !== new URL(root).origin) return route.abort();
    if (!url.pathname.startsWith('/api/')) return route.continue();
    const method = route.request().method();
    if (method !== 'GET' && method !== 'HEAD') return route.fulfill({status:405,json:{success:false,message:'Fixture: writes blocked'}});
    if (route.request().headers().accept?.includes('text/event-stream')) return route.fulfill({status:200,contentType:'text/event-stream',body:': fixture\n\n'});
    if (url.pathname === '/api/auth/me' && role === 'agent') return route.fulfill({json:{success:true,user:{...account,role:'USER',allowed_domains:['HOSPITALITY']}}});
    if (url.pathname === '/api/v1/enquiries') {
      const search = url.searchParams.get('search');
      if (search === 'fixture offline') return route.fulfill({status:503,json:{success:false}});
      if (fixtureDelay) await new Promise(resolve => setTimeout(resolve,fixtureDelay));
      return route.fulfill({json:{success:true,enquiries:search ? leads.filter(row => row.guest_name.toLowerCase().includes(search.toLowerCase())) : leads}});
    }
    if (url.pathname.startsWith('/api/v1/enquiries/')) {
      return route.fulfill({json:ok(leads.find(item => item.id === Number(url.pathname.split('/').at(-1))))});
    }
    return route.fulfill({json:fixtures[url.pathname] ?? ok([])});
  });
  const page = await ctx.newPage();
  page.on('pageerror', error => errors.push(error.message));
  return {ctx,page};
}

(async () => {
  const browser = await chromium.launch(process.env.CHROMIUM_PATH ? {executablePath:process.env.CHROMIUM_PATH,args:['--no-sandbox']} : {});
  const captures = process.env.SURVYA_CAPTURE_DIR;
  async function screenshot(page,name) {
    if (!captures) return;
    fs.mkdirSync(captures,{recursive:true});
    await page.screenshot({path:path.join(captures,name),animations:'disabled',fullPage:name==='05-crm-table.png'});
  }
  try {
    const {ctx,page} = await setup(browser,{viewport:{width:1440,height:1000},fixtureDelay:1600});
    await page.goto(root);
    await page.getByRole('heading',{name:'Workspace overview'}).waitFor();
    await page.getByText('April update',{exact:true}).first().waitFor();
    await page.getByRole('button',{name:'Last 7 days'}).click();
    assert.equal(await page.getByRole('button',{name:'Last 7 days'}).getAttribute('aria-pressed'),'true');
    await page.getByRole('button',{name:'Last 30 days'}).click();
    await page.getByRole('button',{name:'Quick guide'}).click();
    assert.equal(await page.locator('#module-guide-detail').isVisible(),true);
    await page.getByRole('button',{name:'Hide guides',exact:true}).click();
    await page.reload();
    await page.getByRole('button',{name:'Show page guides'}).waitFor();
    await page.getByRole('button',{name:'Show page guides'}).click();
    await page.getByRole('heading',{name:'Workspace overview'}).waitFor();
    await page.getByText('April update',{exact:true}).first().waitFor();
    await screenshot(page,'01-desktop-overview.png');

    const sidebar = page.getByRole('complementary',{name:'Workspace navigation'});
    const filter = sidebar.getByRole('textbox',{name:'Filter navigation'});
    await filter.fill('campaigns');
    await sidebar.getByRole('button',{name:'Campaigns',exact:true}).click();
    await page.getByRole('heading',{name:'WhatsApp campaigns'}).waitFor();
    assert.equal(await page.getByRole('button',{name:'Template & Mapping'}).isDisabled(),true);
    assert.equal(await page.getByRole('button',{name:'Audience & Campaign'}).getAttribute('aria-current'),'step');
    await screenshot(page,'02-campaign-setup.png');
    const spreadsheet = await page.request.get(root+'/Sample_WhatsApp_Contacts.xlsx'); assert(spreadsheet.ok() && (await spreadsheet.body()).subarray(0,2).toString() === 'PK');

    for (const [label,hash] of [
      ['Inbox','inbox'],['CRM & Leads','enquiries'],['Flow Builder','flows'],
      ['Automation Studio','autoreply'],['Catalog & Menu','catalog'],['Hospitality','inventory'],
      ['Products & SKUs','ecom_catalog'],['Store Overview','ecom_dashboard'],['Stock & Warehouses','ecom_inventory'],['System Admin','admin']
    ]) {
      await filter.fill(label);
      await sidebar.getByRole('button',{name:label,exact:true}).click();
      await page.waitForURL('**/#'+hash);
      await page.waitForFunction(() => !document.querySelector('[role="status"][aria-label^="Loading"]'));
      assert.equal(await page.getByText(errorBanner).count(),0,label);
    }
    await filter.fill('CRM & Leads');
    await sidebar.getByRole('button',{name:'CRM & Leads',exact:true}).click();
    await page.getByRole('heading',{name:'CRM & leads'}).waitFor();
    const table = page.getByRole('table',{name:'Booking lead pipeline table'});
    await table.locator('.enterprise-skeleton-row').first().waitFor();
    assert.equal(await table.getByRole('columnheader',{name:'Guest',exact:true}).isVisible(),true);
    await screenshot(page,'04-crm-table-loading.png');
    await table.getByText('Aarav Mehta',{exact:true}).waitFor();
    await screenshot(page,'05-crm-table.png');
    assert.equal(await page.getByRole('button',{name:'Previous page'}).isDisabled(),true);
    await page.getByRole('button',{name:'Next page'}).click();
    await page.getByText('Page 2 of 2').waitFor();
    await page.getByRole('combobox',{name:'Rows per page'}).selectOption('25');
    assert.equal(await table.locator('tbody tr').count(),14);
    await table.getByRole('button',{name:'Guest',exact:true}).click();
    await table.getByRole('button',{name:'Guest',exact:true}).click();
    assert.equal(await table.getByRole('columnheader',{name:'Guest',exact:true}).getAttribute('aria-sort'),'descending');
    assert.match(await table.locator('tbody tr').first().innerText(),/Zara Kulkarni/);
    const detailTrigger = table.getByRole('button',{name:'Open details for Aarav Mehta'});
    await detailTrigger.press('Enter');
    const details = page.getByRole('dialog',{name:'Aarav Mehta'});
    await details.waitFor();
    const footer = details.getByRole('button',{name:'Create & Send Quote'});
    assert(await footer.isVisible());
    await screenshot(page,'06-crm-detail-drawer.png');
    await footer.click();
    await page.getByRole('dialog',{name:'Itemized Quotation Builder'}).waitFor();
    await page.keyboard.press('Escape');
    await page.getByRole('dialog',{name:'Itemized Quotation Builder'}).waitFor({state:'hidden'});
    assert(await details.isVisible());
    await page.keyboard.press('Escape');
    await details.waitFor({state:'hidden'});
    assert.equal(await detailTrigger.evaluate(e=>document.activeElement===e),true,'drawer restores focus to row action');
    const guestSearch = page.getByPlaceholder('Search guest, phone, room...');
    await guestSearch.fill('fixture offline');
    await table.getByText('Couldn’t load records').waitFor();
    assert(await table.getByRole('button',{name:'Try again'}).isVisible());
    await guestSearch.fill('nobody in this list');
    await table.getByText('No enquiries match these filters').waitFor();
    await page.getByRole('button',{name:'Back to top'}).click();
    assert.equal(await page.locator('#workspace-main').evaluate(e=>document.activeElement===e),true);
    await filter.fill('Reports');
    await sidebar.getByRole('button',{name:'Reports',exact:true}).click();
    await page.getByRole('heading',{name:'Delivery reports'}).waitFor();
    await page.getByRole('button',{name:/Recipient Delivery Logs/}).click();
    await page.getByRole('button',{name:'Open details for Demo Recipient'}).click();
    const reportDetails = page.getByRole('dialog',{name:'Demo Recipient'});
    await reportDetails.waitFor();
    await reportDetails.getByRole('button',{name:'Close',exact:true}).click();
    await reportDetails.waitFor({state:'hidden'});
    await ctx.close();

    const mobile = await setup(browser,{viewport:{width:390,height:844},isMobile:true,deviceScaleFactor:1},'agent');
    await mobile.page.goto(root);
    await mobile.page.getByRole('heading',{name:'Workspace overview'}).waitFor();
    await mobile.page.getByText('251',{exact:true}).waitFor();
    await screenshot(mobile.page,'03-mobile-overview.png');
    await mobile.page.getByRole('button',{name:'Open navigation menu'}).click();
    const drawer = mobile.page.getByRole('dialog',{name:'Workspace navigation'});
    await drawer.getByRole('textbox',{name:'Filter navigation'}).waitFor();
    assert.equal(await drawer.getByRole('button',{name:'System Admin',exact:true}).count(),0);
    await drawer.getByRole('textbox',{name:'Filter navigation'}).fill('campaign');
    await drawer.getByRole('button',{name:'Campaigns',exact:true}).click();
    await mobile.page.getByRole('heading',{name:'WhatsApp campaigns'}).waitFor();
    assert.equal(await mobile.page.getByRole('dialog',{name:'Workspace navigation'}).count(),0);
    assert.equal(await mobile.page.locator('header.app-topbar').evaluate(h=>h.scrollWidth <= h.clientWidth + 1),true,'mobile header must fit');
    await mobile.page.getByRole('button',{name:'Open navigation menu'}).click();
    await mobile.page.keyboard.press('Escape');
    await mobile.page.getByRole('dialog',{name:'Workspace navigation'}).waitFor({state:'hidden'});
    await mobile.page.goto(root+'/#enquiries');
    const mobileTable = mobile.page.getByRole('region',{name:'Booking lead pipeline table scroll area'});
    await mobileTable.getByText('Aarav Mehta',{exact:true}).waitFor();
    assert.equal(await mobileTable.evaluate(e=>e.scrollWidth > e.clientWidth),true,'table scrolls horizontally');
    assert.equal(await mobile.page.locator('body').evaluate(e=>e.scrollWidth <= window.innerWidth+1),true,'page stays within mobile viewport');
    await mobileTable.getByRole('button',{name:'Open details for Aarav Mehta'}).click();
    const mobileDetails = mobile.page.getByRole('dialog',{name:'Aarav Mehta'});
    await mobileDetails.waitFor();
    const bounds = await mobileDetails.boundingBox();
    assert.equal(bounds.width,390,'mobile drawer fills viewport');
    await screenshot(mobile.page,'07-mobile-detail-drawer.png');
    await mobileDetails.getByRole('button',{name:'Close panel'}).click();
    await mobileDetails.waitFor({state:'hidden'});
    await mobile.page.goto(root+'/#admin');
    await mobile.page.getByRole('heading',{name:'Workspace overview'}).waitFor();
    assert.equal(await mobile.page.getByText(errorBanner).count(),0);
    assert.deepEqual(errors,[]);
    await mobile.ctx.close();
    console.log('PASS: workspace routes, campaign stepper, table skeleton/sort/pagination, empty/error, details and nested modal, focus restoration and mobile layout. All API calls used fixtures.');
  } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exitCode=1; });
