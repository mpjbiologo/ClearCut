(() => {
"use strict";
const $=id=>document.getElementById(id);
const input=$("imageInput"),wasm=$("runWasm"),gpu=$("runWebGpu"),download=$("downloadPng");
const status=$("status"),log=$("log"),progress=$("progress"),original=$("originalPreview"),resultCanvas=$("resultCanvas");
const editor=$("editorCanvas"),stage=$("editorStage"),brushCursor=$("brushCursor");
// Keep the fixed brush indicator outside the scrolling editor so viewport coordinates stay aligned.
if(brushCursor&&brushCursor.parentElement!==document.body)document.body.appendChild(brushCursor);
let worker=null,file=null,image=null,objectUrl=null,lastAlpha=null,lastMetrics=null,maskAlpha=null,tool="remove",drawing=false,strokeChanged=false;
let undoStack=[],redoStack=[],lastPoint=null,originalMaskAlpha=null,inferenceRect=null,cursorPosition=null;
const say=m=>status.textContent=m,record=m=>{log.textContent+="\n"+m;log.scrollTop=log.scrollHeight;};
const clamp=(v,a,b)=>Math.max(a,Math.min(b,v));
function setBusy(v){wasm.disabled=v||!image;gpu.disabled=v||!image||!("gpu" in navigator);input.disabled=v;download.disabled=v||!maskAlpha;}
function memoryText(bytes=0){const m=performance.memory;if(m&&Number.isFinite(m.usedJSHeapSize))return(m.usedJSHeapSize/1048576).toFixed(1)+" MB heap";return bytes?"~"+(bytes/1048576).toFixed(1)+" MB buffers":"não exposta";}
function initWorker(){if(worker)worker.terminate();worker=new Worker("./isnet-worker.js");worker.onmessage=onWorkerMessage;worker.onerror=e=>{say("Falha no worker: "+e.message);record("Worker error: "+e.message);setBusy(false);};}
function onWorkerMessage(event){const d=event.data;
 if(d.type==="download-progress"){progress.style.width=Math.min(100,d.loaded/d.total*100)+"%";say("Baixando modelo: "+(d.loaded/1048576).toFixed(1)+" MB");}
 if(d.type==="model-ready"){$("downloadMetric").textContent=(d.bytes/1048576).toFixed(1)+" MB";record("Modelo baixado: "+(d.bytes/1048576).toFixed(2)+" MB em "+Math.round(d.downloadMs)+" ms.");}
 if(d.type==="session-ready"){$("sessionMetric").textContent=Math.round(d.sessionMs)+" ms";record("Sessão "+d.provider+": "+Math.round(d.sessionMs)+" ms. Entradas: "+d.inputNames.join(", ")+"; saídas: "+d.outputNames.join(", "));}
 if(d.type==="result"){lastAlpha=new Uint8ClampedArray(d.alpha);lastMetrics=d;$("inferenceMetric").textContent=Math.round(d.inferenceMs)+" ms";$("memoryMetric").textContent=memoryText(d.estimatedBufferBytes);createNativeMask();paintRawResult();say("Concluído com "+d.provider+". Ajuste a máscara no refinador abaixo.");record("Inferência "+d.provider+": "+Math.round(d.inferenceMs)+" ms; buffers estimados: "+(d.estimatedBufferBytes/1048576).toFixed(1)+" MB; faixa de saída: "+d.min.toFixed(4)+"–"+d.max.toFixed(4)+".");setBusy(false);}
 if(d.type==="error"){say("Falha no backend "+d.provider+": "+d.message+(d.provider==="webgpu"?" · tente WASM.":""));record("ERRO "+d.provider+": "+d.message);setBusy(false);if(worker){worker.terminate();worker=null;}}
}
function createNativeMask(){
 const w=image.naturalWidth,h=image.naturalHeight,tmp=document.createElement("canvas");tmp.width=1024;tmp.height=1024;
 const t=tmp.getContext("2d"),id=t.createImageData(1024,1024);
 for(let i=0;i<lastAlpha.length;i++){const p=i*4;id.data[p]=id.data[p+1]=id.data[p+2]=255;id.data[p+3]=lastAlpha[i];}
 t.putImageData(id,0,0);const scaled=document.createElement("canvas");scaled.width=w;scaled.height=h;
 const s=scaled.getContext("2d",{willReadFrequently:true});s.imageSmoothingEnabled=true;s.imageSmoothingQuality="high";const r=inferenceRect||{x:0,y:0,width:1024,height:1024};s.drawImage(tmp,r.x,r.y,r.width,r.height,0,0,w,h);
 const pixels=s.getImageData(0,0,w,h).data;maskAlpha=new Uint8ClampedArray(w*h);for(let i=0;i<maskAlpha.length;i++)maskAlpha[i]=pixels[i*4+3];
 originalMaskAlpha=maskAlpha.slice();undoStack=[];redoStack=[];$("editorEmpty").hidden=true;syncHistory();renderEditor();
}
function processedMask(){
 const w=image.naturalWidth,h=image.naturalHeight,threshold=Number($("maskThreshold").value),opacity=Number($("resultOpacity").value)/100;
 const c=document.createElement("canvas");c.width=w;c.height=h;const ctx=c.getContext("2d");
 const id=ctx.createImageData(w,h),soft=Number($("edgeSoftness").value);
 for(let i=0;i<maskAlpha.length;i++){let a=maskAlpha[i];if(threshold)a=clamp((a-threshold*2.55)/(255-threshold*2.55)*255,0,255);id.data[i*4]=id.data[i*4+1]=id.data[i*4+2]=255;id.data[i*4+3]=Math.round(a*opacity);}
 ctx.putImageData(id,0,0);
 if(soft>0){const blurred=document.createElement("canvas");blurred.width=w;blurred.height=h;const b=blurred.getContext("2d");b.filter="blur("+soft+"px)";b.drawImage(c,0,0);return blurred;}
 return c;
}
function drawComposite(target,includeBackground,overlay){
 const w=image.naturalWidth,h=image.naturalHeight,ctx=target.getContext("2d");if(target.width!==w)target.width=w;if(target.height!==h)target.height=h;ctx.clearRect(0,0,w,h);
 if(includeBackground){const mode=$("previewBackground").value;if(mode==="custom"||mode!=="checker"){ctx.fillStyle=mode==="custom"?$("customBackground").value:mode;ctx.fillRect(0,0,w,h);}}
 ctx.drawImage(image,0,0,w,h);ctx.globalCompositeOperation="destination-in";ctx.drawImage(processedMask(),0,0);ctx.globalCompositeOperation="source-over";
 if(overlay&&$("showMaskOverlay").checked){const tint=ctx.createImageData(w,h);for(let i=0;i<maskAlpha.length;i++){const p=i*4;tint.data[p]=255;tint.data[p+1]=45;tint.data[p+2]=45;tint.data[p+3]=Math.round((255-maskAlpha[i])*.42);}const layer=document.createElement("canvas");layer.width=w;layer.height=h;layer.getContext("2d").putImageData(tint,0,0);ctx.drawImage(layer,0,0);}
}
function paintRawResult(){if(!maskAlpha||!image)return;drawComposite(resultCanvas,false,false);renderEditor();}
function renderEditor(){if(!maskAlpha||!image)return;drawComposite(editor,true,true);const z=Number($("zoomRange").value)/100;editor.style.width=(image.naturalWidth*z)+"px";editor.style.height=(image.naturalHeight*z)+"px";$("zoomValue").textContent=Math.round(z*100)+"%";stage.classList.toggle("solid",$("previewBackground").value!=="checker");updateBrushCursor();}
function saveUndo(){if(!maskAlpha)return;undoStack.push(maskAlpha.slice());if(undoStack.length>8)undoStack.shift();redoStack=[];syncHistory();}
function syncHistory(){$("undoEdit").disabled=!undoStack.length;$("redoEdit").disabled=!redoStack.length;$("resetMask").disabled=!lastAlpha;["invertMask","fillMask","clearMask","smoothMask"].forEach(id=>$(id).disabled=!maskAlpha);}
function restoreMask(arr){maskAlpha=arr.slice();renderEditor();syncHistory();}
function undo(){if(!undoStack.length)return;redoStack.push(maskAlpha.slice());restoreMask(undoStack.pop());}
function redo(){if(!redoStack.length)return;undoStack.push(maskAlpha.slice());restoreMask(redoStack.pop());}
function pointFromEvent(e){const r=editor.getBoundingClientRect();if(!r.width||!r.height)return{x:0,y:0};const sx=editor.width/r.width,sy=editor.height/r.height;return{x:clamp((e.clientX-r.left)*sx,0,editor.width),y:clamp((e.clientY-r.top)*sy,0,editor.height)};}
function updateBrushCursor(e){if(!brushCursor)return;if(e){const r=editor.getBoundingClientRect();if(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom){cursorPosition=null;brushCursor.hidden=true;return;}cursorPosition={x:e.clientX,y:e.clientY};}if(!maskAlpha||!image||!cursorPosition){brushCursor.hidden=true;return;}const r=editor.getBoundingClientRect(),scaleX=r.width/editor.width,scaleY=r.height/editor.height,diameter=Number($("brushSize").value)*(scaleX+scaleY)/2;brushCursor.style.left=cursorPosition.x+"px";brushCursor.style.top=cursorPosition.y+"px";brushCursor.style.width=diameter+"px";brushCursor.style.height=diameter+"px";brushCursor.dataset.tool=tool;brushCursor.hidden=false;}
function dab(x,y){
 const size=Number($("brushSize").value),radius=size/2,hard=Number($("brushHardness").value)/100,force=Number($("brushOpacity").value)/100;
 const w=maskAlpha.length?image.naturalWidth:0,h=image.naturalHeight, minX=clamp(Math.floor(x-radius),0,w-1),maxX=clamp(Math.ceil(x+radius),0,w-1),minY=clamp(Math.floor(y-radius),0,h-1),maxY=clamp(Math.ceil(y+radius),0,h-1),target=tool==="restore"?255:0;
 for(let py=minY;py<=maxY;py++)for(let px=minX;px<=maxX;px++){const dist=Math.hypot(px+.5-x,py+.5-y);if(dist>radius)continue;const t=dist/radius,edge=t<=hard?1:hard>=.999?1:1-(t-hard)/(1-hard),smooth=edge*edge*(3-2*edge),amount=force*smooth,idx=py*w+px;maskAlpha[idx]=Math.round(maskAlpha[idx]+(target-maskAlpha[idx])*amount);}
}
function strokeTo(p){if(!lastPoint){dab(p.x,p.y);lastPoint=p;return;}const dx=p.x-lastPoint.x,dy=p.y-lastPoint.y,dist=Math.hypot(dx,dy),step=Math.max(1,Number($("brushSize").value)*.18),n=Math.ceil(dist/step);for(let i=1;i<=n;i++)dab(lastPoint.x+dx*i/n,lastPoint.y+dy*i/n);lastPoint=p;}
editor.addEventListener("pointerdown",e=>{if(!maskAlpha)return;e.preventDefault();editor.focus({preventScroll:true});saveUndo();drawing=true;strokeChanged=true;lastPoint=null;editor.setPointerCapture(e.pointerId);cursorPosition={x:e.clientX,y:e.clientY};updateBrushCursor();strokeTo(pointFromEvent(e));renderEditor();});
editor.addEventListener("pointermove",e=>{updateBrushCursor(e);if(!drawing)return;strokeTo(pointFromEvent(e));renderEditor();});
editor.addEventListener("pointerenter",e=>updateBrushCursor(e));
editor.addEventListener("pointerleave",()=>{if(!drawing){cursorPosition=null;brushCursor.hidden=true;}});
editor.addEventListener("pointerdown",e=>updateBrushCursor(e));
function endStroke(){if(!drawing)return;drawing=false;lastPoint=null;if(strokeChanged){paintRawResult();record("Máscara refinada manualmente ("+(tool==="remove"?"remoção":"restauração")+").");}strokeChanged=false;}
editor.addEventListener("pointerup",e=>{endStroke();updateBrushCursor(e);});editor.addEventListener("pointercancel",endStroke);editor.addEventListener("lostpointercapture",endStroke);
$("brushRemove").addEventListener("click",()=>setTool("remove"));$("brushRestore").addEventListener("click",()=>setTool("restore"));
function setTool(t){tool=t;$("brushRemove").classList.toggle("active",t==="remove");$("brushRestore").classList.toggle("active",t==="restore");editor.style.cursor="none";if(!brushCursor.hidden)brushCursor.dataset.tool=tool;}
$("undoEdit").addEventListener("click",undo);$("redoEdit").addEventListener("click",redo);
document.addEventListener("keydown",e=>{const mod=e.ctrlKey||e.metaKey;if(!mod||e.altKey)return;const el=e.target,tag=el&&el.tagName?el.tagName.toLowerCase():"",type=el&&el.type?el.type.toLowerCase():"";const textEntry=(tag==="textarea"||(tag==="input"&&["text","search","url","email","password","tel"].includes(type))||(el&&el.isContentEditable));if(textEntry)return;const key=e.key.toLowerCase();if(key==="z"){e.preventDefault();e.stopPropagation();if(e.shiftKey)redo();else undo();}else if(key==="y"){e.preventDefault();e.stopPropagation();redo();}},true);
$("resetMask").addEventListener("click",()=>{if(!lastAlpha||!confirm("Restaurar a máscara original gerada pelo ISNet?"))return;saveUndo();maskAlpha=originalMaskAlpha.slice();renderEditor();syncHistory();});
function applyMaskAction(label,operation){if(!maskAlpha)return;saveUndo();operation();renderEditor();paintRawResult();syncHistory();record("Ação aplicada à máscara: "+label+".");}
$("invertMask").addEventListener("click",()=>applyMaskAction("inverter",()=>{for(let i=0;i<maskAlpha.length;i++)maskAlpha[i]=255-maskAlpha[i];}));
$("fillMask").addEventListener("click",()=>applyMaskAction("preencher tudo",()=>maskAlpha.fill(255)));
$("clearMask").addEventListener("click",()=>applyMaskAction("limpar tudo",()=>maskAlpha.fill(0)));
$("smoothMask").addEventListener("click",()=>applyMaskAction("suavizar bordas",()=>{const w=image.naturalWidth,h=image.naturalHeight,scale=Math.min(1,2048/Math.max(w,h)),sw=Math.max(1,Math.round(w*scale)),sh=Math.max(1,Math.round(h*scale)),c=document.createElement("canvas");c.width=sw;c.height=sh;const ctx=c.getContext("2d",{willReadFrequently:true}),pixels=ctx.createImageData(sw,sh);for(let y=0;y<sh;y++)for(let x=0;x<sw;x++){const src=Math.min(h-1,Math.floor(y/scale))*w+Math.min(w-1,Math.floor(x/scale)),p=(y*sw+x)*4;pixels.data[p]=pixels.data[p+1]=pixels.data[p+2]=255;pixels.data[p+3]=maskAlpha[src];}ctx.putImageData(pixels,0,0);const blurred=document.createElement("canvas");blurred.width=sw;blurred.height=sh;const b=blurred.getContext("2d",{willReadFrequently:true});b.filter="blur(2px)";b.drawImage(c,0,0);const data=b.getImageData(0,0,sw,sh).data;for(let y=0;y<h;y++)for(let x=0;x<w;x++){const src=(Math.min(sh-1,Math.floor(y*scale))*sw+Math.min(sw-1,Math.floor(x*scale)))*4;maskAlpha[y*w+x]=data[src+3];}}));
["brushSize","brushHardness","brushOpacity","maskThreshold","edgeSoftness","resultOpacity"].forEach(id=>$(id).addEventListener("input",()=>{const map={brushSize:["brushSizeValue",v=>v+" px"],brushHardness:["brushHardnessValue",v=>v+"%"],brushOpacity:["brushOpacityValue",v=>v+"%"],maskThreshold:["maskThresholdValue",v=>v],edgeSoftness:["edgeSoftnessValue",v=>v+" px"],resultOpacity:["resultOpacityValue",v=>v+"%"]};const [out,fmt]=map[id];$(out).textContent=fmt($(id).value);if(maskAlpha)renderEditor();updateBrushCursor();}));
["previewBackground","customBackground","showMaskOverlay","zoomRange"].forEach(id=>$(id).addEventListener("input",()=>{if(maskAlpha)renderEditor();}));
$("zoom100").addEventListener("click",()=>{$("zoomRange").value="100";if(maskAlpha)renderEditor();});
$("zoomFit").addEventListener("click",()=>{if(!image)return;const availableW=Math.max(100,stage.clientWidth-36),availableH=Math.max(100,stage.clientHeight-36);const fit=Math.min(availableW/image.naturalWidth,availableH/image.naturalHeight)*100;$("zoomRange").value=String(clamp(Math.floor(fit),25,400));if(maskAlpha)renderEditor();});
$("previewBackground").addEventListener("change",()=>{if(maskAlpha)renderEditor();});
input.addEventListener("change",()=>{file=input.files&&input.files[0];if(!file)return;if(!file.type.startsWith("image/")){say("Selecione um arquivo de imagem.");return;}if(objectUrl)URL.revokeObjectURL(objectUrl);objectUrl=URL.createObjectURL(file);image=new Image();image.onload=()=>{original.src=objectUrl;$("fileInfo").textContent=file.name+" · "+image.naturalWidth+" × "+image.naturalHeight+" px";lastAlpha=null;maskAlpha=null;originalMaskAlpha=null;undoStack=[];redoStack=[];download.disabled=true;resultCanvas.width=resultCanvas.height=0;editor.width=editor.height=0;$("editorEmpty").hidden=false;syncHistory();say("Imagem carregada. Iniciando automaticamente o teste WASM…");run("wasm");};image.onerror=()=>say("Não foi possível decodificar a imagem.");image.src=objectUrl;});
async function run(provider){if(!image)return;setBusy(true);progress.style.width="0%";say("Preparando imagem para "+provider+"…");record("\n--- "+provider.toUpperCase()+" · "+new Date().toLocaleString()+" ---");$("memoryMetric").textContent=memoryText();const c=document.createElement("canvas");c.width=1024;c.height=1024;const ctx=c.getContext("2d",{willReadFrequently:true});const scale=Math.min(1024/image.naturalWidth,1024/image.naturalHeight),dw=image.naturalWidth*scale,dh=image.naturalHeight*scale,ox=(1024-dw)/2,oy=(1024-dh)/2;inferenceRect={x:ox,y:oy,width:dw,height:dh};ctx.fillStyle="#808080";ctx.fillRect(0,0,1024,1024);ctx.drawImage(image,ox,oy,dw,dh);const pixels=ctx.getImageData(0,0,1024,1024).data,copy=pixels.slice();record("Pré-processamento: proporção preservada; área útil "+Math.round(dw)+" × "+Math.round(dh)+" px.");if(!worker)initWorker();worker.postMessage({type:"run",provider,pixels:copy.buffer,width:1024,height:1024},[copy.buffer]);}
wasm.addEventListener("click",()=>run("wasm"));gpu.addEventListener("click",()=>run("webgpu"));
download.addEventListener("click",()=>{if(!maskAlpha||!image)return;const out=document.createElement("canvas");drawComposite(out,false,false);out.toBlob(blob=>{if(!blob)return;const url=URL.createObjectURL(blob),a=document.createElement("a");a.href=url;a.download=(file.name.replace(/\.[^.]+$/,"")||"imagem")+"-clearcut.png";a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);},"image/png");});
if(!("gpu" in navigator))gpu.disabled=true;
window.addEventListener("beforeunload",()=>{if(worker)worker.terminate();if(objectUrl)URL.revokeObjectURL(objectUrl);});
})();