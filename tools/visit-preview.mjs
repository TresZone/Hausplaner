// Use the development server and the bundled public sample, never a saved project.
// Run with Node 22+, Playwright and Chrome. Usage is shown in visit-preview.yml.
import { createRequire } from 'node:module';
import { mkdirSync, writeFileSync } from 'node:fs';
import { createServer } from 'vite';
const { chromium } = createRequire(import.meta.url)('playwright-core');
const server = await createServer({server:{host:'127.0.0.1',port:5132,strictPort:true}});
await server.listen();
const browser=await chromium.launch({
  executablePath: process.env.CHROME_BIN || '/usr/bin/google-chrome',
  args:['--enable-unsafe-swiftshader','--use-angle=swiftshader','--disable-dev-shm-usage'],
  headless:true,
});
const folder='rendered';
mkdirSync(folder,{recursive:true});
let errors=0;

async function capture(mobile,time,views){
  const page=await browser.newPage({
    viewport:mobile?{width:350,height:458}:{width:924,height:580},
    isMobile:mobile,hasTouch:mobile,deviceScaleFactor:1,
    ...(mobile?{userAgent:'Mozilla/5.0 (iPhone; CPU iPhone OS 18_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.5 Mobile/15E148 Safari/604.1'}:{})
  });
  page.on('pageerror',e=>{errors++;console.error(String(e).slice(0,300));});
  page.on('console',m=>{if(m.type()==='error'){errors++;console.error(m.text().slice(0,400));}});
  await page.addInitScript(()=>{
    localStorage.setItem('hausplaner.settings',JSON.stringify({version:2,startView:'split'}));
    localStorage.setItem('hausplaner.welcomeSeen','1');
    localStorage.setItem('hausplaner.layoutChosen','1');
    localStorage.setItem('hausplaner.view3d',JSON.stringify({renderQuality:'medium',renderMode:'planning'}));
  });
  await page.goto('http://127.0.0.1:5132/#debug3d');
  await page.waitForFunction(()=>!!window.viewer3d,undefined,{timeout:60000});
  await page.keyboard.press('Escape');
  await page.evaluate(async ([hour,ultra])=>{
    const {loadSample}=await import('/src/editor2d/actions.ts');
    const v=window.viewer3d;
    loadSample(v.services);
    v.services.editor.set({viewMode:'3d',wholeHouse:true,renderMode:'realistic',renderQuality:ultra?'high':'medium',ultra,
      furnished:false,timeOfDay:hour,sunDay:172,lampMode:hour<19?'off':'on'});
  },[time,/^(ultra|upper)/.test(process.argv[2])]);
  if ((process.argv[2]||'').startsWith('upper')) {
    const elevation=await page.evaluate(async()=>{
      const {createSampleProject}=await import('/src/model/sampleProject.ts');
      return createSampleProject().floors[1].elevation/100;
    });
    for (const [,eye,target] of views) { eye[1]+=elevation; target[1]+=elevation; }
  }
  await page.waitForTimeout(500);
  await page.locator('.visit-loading').waitFor({state:'hidden',timeout:240000});
  await page.evaluate(()=>{
    const v=window.viewer3d;
    v.renderer.setAnimationLoop(null);
    v.requestRender=()=>{};
  });
  for(const [name,eye,target] of views){
    const shot=await page.evaluate(([eye,target])=>{
      const v=window.viewer3d;
      v.lookFrom(eye,target);
      v.draw();
      const gl=v.renderer.getContext();
      const jpeg=v.renderer.domElement.toDataURL('image/jpeg',.9).split(',')[1];
      const canvas=document.createElement('canvas');
      canvas.width=630;canvas.height=Math.round(630*gl.drawingBufferHeight/gl.drawingBufferWidth);
      const ctx=canvas.getContext('2d');
      ctx.drawImage(v.renderer.domElement,0,0,canvas.width,canvas.height);
      const pixels=ctx.getImageData(0,0,canvas.width,canvas.height).data;
      let hi=0,lo=255;
      for(let i=0;i<pixels.length;i+=44){
        const v=(pixels[i]+pixels[i+1]+pixels[i+2])/3;
        hi=Math.max(hi,v);lo=Math.min(lo,v);
      }
      return {jpeg,preview:canvas.toDataURL('image/jpeg',.81).split(',')[1],ok:!gl.isContextLost()&&gl.getError()===0&&hi-lo>8};
    },[eye,target]);
    if(!shot.ok)throw Error('WebGL failed or blank frame '+name);
    writeFileSync(folder+'/'+name+'.jpg',Buffer.from(shot.jpeg,'base64'));
    console.log('OK '+name);
    if(!mobile && process.env.VISIT_THUMBNAILS==='1'){
      // Compact review copies of this public example only.
      const chunks=shot.preview.match(/.{1,5000}/g);
      for(const [i,chunk] of chunks.entries())console.log('PREVIEW '+name+' '+i+' '+chunk);
    }
  }
  await page.close();
}
const interior=[
  ['living',[7.97,1.46,6.04],[10.45,.59,7.6]],
  ['kitchen',[10.05,1.58,8.94],[9.2,1.04,3.8]],
  ['dining',[12.84,1.6,4.35],[13,1.05,2.3]],
];
const upstairs=[
  ['bedroom',[10.64,1.42,3.79],[11.61,1.12,.75]],
  ['bathLeft',[6.38,1.56,1.86],[7.76,1.44,2.50]],
  ['bathRight',[6.38,1.56,3.14],[7.76,1.44,2.50]],
];
try{
  const mode=process.argv[2]||'day';
  if(mode==='phone'){
    await capture(true,22,Array.from({length:36},(_,i)=>{
      const a=i*Math.PI/18;
      return ['turn-'+i*10,[9.6,1.58,5.3],[9.6+Math.sin(a),1.45,5.3-Math.cos(a)]];
    }));
  }else await capture(false,mode.endsWith('night')?22:14,mode.startsWith('upper')?upstairs:interior);
  if(errors)throw Error(errors+' browser errors');
}finally{
  await browser.close();
  await server.close();
}
