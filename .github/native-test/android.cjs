const {_android}=require('playwright-core');(async()=>{const [d]=await _android.devices();d.setDefaultTimeout(30000);console.log('device',d.model(),await d.shell('getprop ro.build.version.release').then(String));
const v=await d.webView({pkg:'com.terit.app'});const p=await v.page();p.on('console',m=>console.log('LOG',m.text().replace(/key=[^&"\s]*/gi,'key=…').slice(0,300)));p.on('framenavigated',f=>console.log('NAV',f.url().split('?')[0]));
console.log('origin',await p.evaluate(()=>location.origin),'ua',await p.evaluate(()=>navigator.userAgent));
await p.locator('button',{hasText:'Continue with Google'}).click();await new Promise(r=>setTimeout(r,15000));
require('fs').writeFileSync('and-2.png',await d.screenshot());console.log('AFTER',p.url().split('?')[0]);console.log('BODY',(await p.locator('body').innerText().catch(e=>e.message)).slice(0,700));
await d.close()})().catch(e=>{console.log('FAIL',e.message)});
