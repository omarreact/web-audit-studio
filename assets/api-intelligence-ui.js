(()=>{"use strict";
const $=id=>document.getElementById(id);
let report=null, capturedHeaders={}, capturedOrigin="";
function reset(){report=null;$("results").hidden=true;}
function notice(s){$("notice").textContent=s;}
function authorized(){if(!$("permission").checked)throw Error("Confirm authorization first.");return ApiIntelligence.scope($("base").value);}
$("base").addEventListener("input",()=>{capturedHeaders={};capturedOrigin="";reset();});
$("capture").addEventListener("click",async()=>{
  reset();capturedHeaders={};capturedOrigin="";
  const token=$("token").value; $("token").value="";
  try{
    const origin=authorized(), url=$("base").value;
    if(!token)throw Error("Capture token required.");
    $("capture").disabled=true;notice("Capturing authorized page...");
    const endpoint=new URL("api/capture",location.href);
    const check=await fetch(new URL("api/capture/status",location.href),{credentials:"omit",redirect:"error",signal:AbortSignal.timeout(8000)});
    if(!check.ok||!check.headers.get("content-type")?.includes("application/json")||!(await check.json()).enabled)throw Error("Authorized capture service is not configured here. Use offline import.");
    if($("base").value!==url||!$("permission").checked)throw Error("Capture scope changed.");
    const result=await fetch(endpoint,{method:"POST",credentials:"omit",redirect:"error",headers:{"Content-Type":"application/json","X-Audit-Token":token},body:JSON.stringify({url}),signal:AbortSignal.timeout(30000)});
    if(!result.ok)throw Error("Capture unavailable or rejected (HTTP "+result.status+"). Import source/HAR instead.");
    const payload=await result.json();
    if($("base").value!==url||!$("permission").checked)throw Error("Capture scope changed.");
    if(typeof payload.base64!=="string"||payload.base64.length>4200000)throw Error("Invalid capture response.");
    const binary=atob(payload.base64);
    $("source").value=new TextDecoder().decode(Uint8Array.from(binary,c=>c.charCodeAt(0))).slice(0,2000000);
    capturedHeaders=payload.headers||{};capturedOrigin=origin;
    notice("Page captured. Select Analyze evidence to inspect the source.");
  }catch(e){notice(e.message);}finally{$("capture").disabled=false;}
});
$("audit").addEventListener("submit",async e=>{
  e.preventDefault();reset();
  try{
    const origin=authorized(),base=$("base").value,file=$("har").files[0];
    let har=null;
    if(file){if(file.size>10000000)throw Error("HAR exceeds 10 MB.");har=JSON.parse(await file.text());}
    if($("base").value!==base||!$("permission").checked)throw Error("Analysis scope changed.");
    report=ApiIntelligence.analyze({base,source:$("source").value,har,responseHeaders:capturedOrigin===origin?capturedHeaders:{}});
    $("summary").textContent=report.endpoints.length+" endpoint records · "+report.technology.length+" technology signals · "+report.headers.length+" header records";
    $("report").textContent=JSON.stringify(report,null,2);$("results").hidden=false;notice("Analysis complete. Findings are evidence-based, not a security verdict.");
  }catch(e){notice(e.message);}
});
$("export").addEventListener("click",()=>{
  if(!report)return;
  const url=URL.createObjectURL(new Blob([JSON.stringify(report,null,2)],{type:"application/json"}));
  const a=document.createElement("a");a.href=url;a.download="api-intelligence.json";a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
});
})();