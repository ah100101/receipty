// Supply two operator-verified origins and temporary grants for the same UUID.
import assert from "node:assert/strict";
import { generateKeyPairSync } from "node:crypto";
import { openSession } from "../lib/virtual-printer/bridge.ts";
const [originA, originB] = process.argv.slice(2);
const { PRINTSWARM_ISOLATION_DEVICE_ID:deviceId, PRINTSWARM_ISOLATION_GRANT_A:grantA, PRINTSWARM_ISOLATION_GRANT_B:grantB,
  VERCEL_AUTOMATION_BYPASS_SECRET:bypass, PRINTSWARM_BENCH_PUBLISH_KEY:publisher } = process.env;
if (!bypass || !publisher || !deviceId || !grantA || !grantB || originA === originB)
  throw new Error("Two verified deployments, their distinct grants, a publisher key and the bypass are required");
async function client(origin, grant) {
  if (new URL(origin).protocol !== "https:" || new URL(origin).origin !== origin) throw new Error("Expected exact HTTPS origin");
  async function call(route, body, token) {
    const headers = { "x-vercel-protection-bypass":bypass, "content-type":"application/json" };
    if (token) headers.authorization = "Bearer " + token;
    const path = route === "health" ? "/api/health" : route === "publish" ? "/api/bench/receipt" : "/api/device/" + route;
    return fetch(origin + path, { method:body?"POST":"GET", headers, body:JSON.stringify(body), redirect:"error" });
  }
  const privateKey = generateKeyPairSync("ec",{namedCurve:"prime256v1"}).privateKey.export({type:"pkcs8",format:"pem"});
  const token = await openSession(origin,{deviceId,grant,privateKey},call);
  return { call, token, own: (route,body) => call(route,body,token) };
}
const [a,b] = await Promise.all([client(originA,grantA),client(originB,grantB)]);
assert.equal((await b.call("poll",{},a.token)).status,401);
assert.equal((await a.call("poll",{},b.token)).status,401);
for (const [sender,other] of [[a,b],[b,a]]) {
  const published = await sender.call("publish",{deviceId},publisher);
  assert.equal(published.status,201);
  const {jobId, marker} = await published.json();
  let polled;
  for(let i=0;i<12;i++) {
    polled=await sender.own("poll",{});
    if(polled.status===200) break;
    assert.equal(polled.status,204);
    await new Promise(r=>setTimeout(r,1000));
  }
  assert.equal((await polled.json()).jobId,jobId);
  assert.equal((await other.own("poll",{})).status,204);
  const wrong = await other.own("download",{jobId});
  assert.equal(wrong.status,404);
  assert.equal((await wrong.arrayBuffer()).byteLength,0);
  const receipt=await sender.own("download",{jobId});
  assert.equal(receipt.status,200);
  assert.ok((await receipt.text()).includes(marker));
  const lease=receipt.headers.get("x-printswarm-lease");
  assert.ok(lease);
  assert.equal((await other.own("acknowledge",{lease})).status,409);
  assert.equal((await sender.own("acknowledge",{lease})).status,204);
  assert.equal((await sender.own("poll",{})).status,204);
}
console.log("PASS  Both isolated deployments printed under the same device UUID with their own keys. Cross-session polls, job downloads and lease acknowledgments were denied.");
