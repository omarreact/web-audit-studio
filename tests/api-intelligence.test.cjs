const test=require("node:test"), assert=require("node:assert/strict");
const {analyze}=require("../assets/api-intelligence.js");
test("static source: literal evidence only, no off-origin URLs or query values",()=>{
 const r=analyze({base:"https://example.com/page",source:"fetch('/api/items?search=private'); axios.post('/api/orders'); xhr.open('GET','/api/items'); fetch('https://other.example/api'); <form action='/submit' method='post'>"});
 assert.equal(r.endpoints.length,3);
 assert.ok(r.endpoints.some(x=>x.method==="POST"&&x.url.endsWith("/api/orders")));
 // Inspect extracted evidence only; the fixed limitations text legitimately mentions "private APIs".
 const evidence=JSON.stringify({endpoints:r.endpoints,headers:r.headers});
 assert.ok(!evidence.includes("private"));
 assert.ok(!evidence.includes("other.example"));
});
test("HAR imports metadata only, redacts numeric path and filters headers",()=>{
 const r=analyze({base:"https://example.com/",har:{log:{entries:[{_resourceType:"xhr",request:{url:"https://example.com/api/123?token=secret",method:"GET",headers:[{name:"Authorization",value:"secret"}]},response:{status:200,headers:[{name:"Server",value:"nginx"},{name:"Set-Cookie",value:"secret"}],content:{mimeType:"application/json",text:"secret"}}}]}}});
 assert.equal(r.endpoints[0].url,"https://example.com/api/{redacted}");
 assert.deepEqual(r.endpoints[0].statuses,[200]);
 assert.equal(r.technology[0].technology,"NGINX");
 assert.ok(!JSON.stringify(r).includes("secret"));
});
test("reject invalid origin and HAR",()=>{
 assert.throws(()=>analyze({base:"file:///tmp/x"}));
 assert.throws(()=>analyze({base:"https://example.com",har:{}}));
});
