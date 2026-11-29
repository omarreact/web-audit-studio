/* Passive, evidence-based endpoint inventory. Never executes imported source. */
(function(root,factory){
  const api=factory();
  if(typeof module==="object"&&module.exports)module.exports=api;
  else root.ApiIntelligence=api;
})(typeof globalThis==="object"?globalThis:this,function(){
  "use strict";
  const allowed=new Set(["server","x-powered-by","content-type","strict-transport-security","x-content-type-options","x-frame-options","referrer-policy","access-control-allow-origin","cache-control","via"]);
  const methods=new Set(["GET","POST","PUT","PATCH","DELETE","HEAD","OPTIONS"]);
  function scope(value){
    const u=new URL(value);
    if(!["http:","https:"].includes(u.protocol)||u.username||u.password)throw Error("Enter an HTTP(S) origin without credentials.");
    return u.origin;
  }
  function clean(value,base,origin){
    if(typeof value!=="string"||value.length>2048||/[<>{}\x00-\x20]/.test(value))return null;
    try{
      const u=new URL(value,base);
      if(u.origin!==origin||u.username||u.password)return null;
      const path=u.pathname.split("/").map(s=>/^(?:\d+|[a-f0-9-]{32,}|[A-Za-z0-9_-]{40,})$/i.test(s)?"{redacted}":s).join("/");
      const parameters=[...new Set(u.searchParams.keys())].filter(k=>/^[a-zA-Z_][a-zA-Z0-9_.-]{0,63}$/.test(k)).sort().slice(0,50);
      return {url:u.origin+path,parameters};
    }catch{return null;}
  }
  function headers(input){
    const out=Object.create(null);
    const pairs=Array.isArray(input)?input.map(x=>[x?.name,x?.value]):Object.entries(input||{});
    for(const [name,value] of pairs){
      if(typeof name!=="string"||typeof value!=="string")continue;
      const k=name.toLowerCase();
      if(allowed.has(k))out[k]=value.replace(/[\x00-\x1f\x7f]/g," ").slice(0,240);
    }
    return out;
  }
  function analyze({base,source="",har=null,responseHeaders={}}){
    const origin=scope(base), rows=new Map(), observedHeaders=[];
    const limitations=["Static references are candidates, not verified live APIs.","HAR status represents the supplied recording, not current availability.","Query values, credentials, bodies and most headers are omitted; review paths before sharing.","Computed URLs, server-only routes and private APIs are not discoverable from this evidence."];
    function add(raw,method,kind,evidence,status,documentBase=base){
      const url=clean(raw,documentBase,origin);
      if(!url||rows.size>=2000)return;
      method=String(method||"UNKNOWN").toUpperCase();
      if(!methods.has(method))method="UNKNOWN";
      const key=method+" "+url.url;
      let row=rows.get(key);
      if(!row){row={method,url:url.url,kind,parameters:[],evidence:[],statuses:[]};rows.set(key,row);}
      row.parameters=[...new Set([...row.parameters,...url.parameters])].slice(0,50);
      if(!row.evidence.includes(evidence))row.evidence.push(evidence);
      if(Number.isInteger(status)&&status>=100&&status<=599&&!row.statuses.includes(status))row.statuses.push(status);
    }
    const src=String(source).slice(0,2000000);
    // Literal fetch URLs; method remains unknown when an options object is present.
    for(const m of src.matchAll(/\bfetch\s*\(\s*(['"])([^'"\r\n]+)\1\s*([,)])/g))add(m[2],m[3]===")"?"GET":"UNKNOWN","API candidate","fetch literal");
    for(const m of src.matchAll(/\baxios\.(get|post|put|patch|delete|head|options)\s*\(\s*(['"])([^'"\r\n]+)\2/g))add(m[3],m[1],"API candidate","axios literal");
    for(const m of src.matchAll(/\b\w+\.open\s*\(\s*(['"])(GET|POST|PUT|PATCH|DELETE|HEAD|OPTIONS)\1\s*,\s*(['"])([^'"\r\n]+)\3/gi))add(m[4],m[2],"API candidate","XHR literal");
    for(const m of src.matchAll(/<form\b([^>]{0,2000})>/gi)){
      const action=m[1].match(/\baction\s*=\s*(['"])([^'"]*)\1/i), method=m[1].match(/\bmethod\s*=\s*(['"])([^'"]*)\1/i);
      if(action)add(action[2]||base,method?.[2]||"GET","Form action","HTML form");
    }
    const entries=har?.log?.entries;
    if(har&&!Array.isArray(entries))throw Error("Invalid HAR: log.entries must be an array.");
    for(const e of (entries||[]).slice(0,5000)){
      const req=e?.request, res=e?.response;
      if(!clean(req?.url,base,origin))continue;
      const type=String(e._resourceType||"").toLowerCase();
      const mime=String(res?.content?.mimeType||"");
      if(["fetch","xhr"].includes(type)||/json|graphql|xml/i.test(mime)){
        add(req.url,req.method,"Recorded API traffic","HAR",res?.status);
      }
      const h=headers(res?.headers);
      if(Object.keys(h).length&&observedHeaders.length<100)observedHeaders.push({url:clean(req.url,base,origin).url,headers:h});
    }
    const h=headers(responseHeaders);
    if(Object.keys(h).length)observedHeaders.unshift({url:clean(base,base,origin)?.url||origin,headers:h});
    const signals=new Map();
    function signal(name,evidence){if(!signals.has(name))signals.set(name,{technology:name,evidence});}
    for(const item of observedHeaders){
      const s=(item.headers.server||"")+" "+(item.headers["x-powered-by"]||"");
      for(const [re,name] of [[/nginx/i,"NGINX"],[/litespeed/i,"LiteSpeed"],[/apache/i,"Apache"],[/cloudflare/i,"Cloudflare"],[/php/i,"PHP"],[/express/i,"Express"],[/asp\.net/i,"ASP.NET"]])if(re.test(s))signal(name,"Reported response header (not proof of origin infrastructure)");
    }
    for(const [re,name] of [[/\/_next\/|__NEXT_DATA__/i,"Next.js"],[/wp-content\/|wp-includes\//i,"WordPress"],[/\bdata-v-[a-f0-9]+/i,"Vue"],[/\.php\b/i,"PHP route convention"]])if(re.test(src))signal(name,"Source marker; inference only");
    return {version:1,origin,endpoints:[...rows.values()],headers:observedHeaders,technology:[...signals.values()],limitations};
  }
  return {analyze,scope,headers};
});
