const {_android}=require('playwright-core'),fs=require('fs');(async()=>{const [d]=await _android.devices();d.setDefaultTimeout(30000);
const v=await d.webView({pkg:'com.terit.app'});const p=await v.page();p.on('console',m=>console.log('LOG',m.text().slice(0,400)));
console.log('platform',await p.evaluate(()=>Capacitor.getPlatform()+' plugin='+Capacitor.isPluginAvailable('GoogleSignIn')));
await p.locator('button',{hasText:'Continue with Google'}).click();await new Promise(r=>setTimeout(r,5000));fs.writeFileSync('and-click.png',await d.screenshot());
console.log('TOP',String(await d.shell('dumpsys activity activities | grep -m1 -i topResumedActivity')).trim());
await d.shell('uiautomator dump /sdcard/u.xml');console.log('TEXTS',[...String(await d.shell('cat /sdcard/u.xml')).matchAll(/text="([^"]+)"/g)].map(m=>m[1]).slice(0,12).join(' | '));
await new Promise(r=>setTimeout(r,3000));await d.shell('input keyevent 4');await new Promise(r=>setTimeout(r,2500));fs.writeFileSync('and-back.png',await d.screenshot());
console.log('BODY',(await p.locator('body').innerText()).slice(-260).replace(/\n/g,' | '));console.log('BUTTON USABLE',await p.locator('button',{hasText:'Continue with Google'}).isEnabled());await d.close()})().catch(e=>console.log('FAIL',e.message));
