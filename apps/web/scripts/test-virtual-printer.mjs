import assert from "node:assert/strict";
import test from "node:test";
import sharp from "sharp";
import { openSession, pollOnce } from "../lib/virtual-printer/bridge.ts";
import { downloadLength, acceptTransfer } from "../lib/virtual-printer/transfer.ts";
import { renderPaper } from "../lib/virtual-printer/paper.ts";
import { generateKeyPairSync } from "node:crypto";

function readParts(...parts) {
  return new ReadableStream({ start(c) { parts.forEach(p => c.enqueue(Buffer.alloc(p))); c.close(); } });
}
const headers = { "content-type": "application/octet-stream", "x-printswarm-lease": "handle", "x-printswarm-bytes":"2048" };
test("A torn final block never counts as USB accepted", async () => {
  const result = await acceptTransfer(readParts(317, 800, 383), 2048);
  assert.equal(result.bytes.length, 1024);
  assert.equal(result.complete, false);
  assert.equal((await acceptTransfer(readParts(409, 113, 978), 1500)).bytes.length, 1500);
});
test("Board framing supports declared close-delimited bodies and rejects unusable headers", () => {
  assert.equal(downloadLength(new Headers(headers)), 2048);
  for (const override of [{"content-length":"2047"}, {"content-encoding":"gzip"}, {"transfer-encoding":"chunked"},
    {"x-printswarm-lease":""}, {"x-printswarm-bytes":"0"},{"content-type":"text/html"}])
    assert.throws(() => downloadLength(new Headers({...headers, ...override})));
});
test("An enrollment whose response was lost recovers by challenging with the saved key", async () => {
  const key = generateKeyPairSync("ec", {namedCurve:"prime256v1"}).privateKey.export({format:"pem",type:"pkcs8"});
  let enrolled = false;
  const routes = [];
  const call = async route => {
    routes.push(route);
    if (route === "health") return new Response();
    if (route === "enroll") { enrolled = true; throw new Error("Lost enrollment response"); }
    if (route === "challenge") return enrolled ? Response.json({challenge:"C".repeat(43)}) : new Response(null,{status:401});
    return Response.json({token:"T".repeat(43)});
  };
  const identity = {deviceId:"test",privateKey:key,grant:"initial",token:null};
  await assert.rejects(openSession("http://localhost", identity, call), /Lost enrollment response/);
  assert.equal(await openSession("http://localhost", identity, call),"T".repeat(43));
  assert.deepEqual(routes, ["health","challenge","enroll","health","challenge","session"]);
});
for (const [fault, expectedAck, accepted] of [["disconnect",false,14336],["drop-request",false,73790],["drop-response",true,73790],["normal",true,73790]]) {
  test(`${fault} records the accepted prefix before any acknowledgment`, async () => {
    let saved = false, ack = false;
    await pollOnce("token", async route => {
      if (route === "poll") return Response.json({jobId:"raster"});
      if (route === "download") return new Response(readParts(58, 3000, 70732), {headers:{...headers,"x-printswarm-bytes":"73790"}});
      assert.equal(route,"acknowledge");
      assert.equal(saved,true);
      ack = true;
      return new Response(null,{status:204});
    }, async (id,length,bytes) => {
      assert.equal(bytes.length,accepted);
      saved = true;
      return async () => {};
    },fault);
    assert.equal(saved,true);
    assert.equal(ack,expectedAck);
  });
}
test("Asymmetric two-row golden fixes pixel direction and cut position", async () => {
  const result = await renderPaper(Buffer.from("1b401d7630000100020080410a1d5600","hex"));
  const {data,info} = await sharp(result.png).removeAlpha().raw().toBuffer({resolveWithObject:true});
  const black = [];
  for (let i=0;i<info.width*info.height;i++) if (data[i*3]===0) black.push(i);
  assert.deepEqual(black,[0,577,583]); assert.deepEqual(result.cuts,[32]); assert.equal(result.feeds,1);
  await assert.rejects(renderPaper(Buffer.from([0x1c])),/byte 0/);
});

test("Printable text has distinct glyphs across a 48-column line wrap", async () => {
  const printable = Array.from({ length: 95 }, (_, index) => 32 + index);
  const result = await renderPaper(Buffer.from([...printable, 0x1d, 0x56, 0]));
  assert.deepEqual(result.cuts, [60]);
  const { data, info } = await sharp(result.png).greyscale().raw().toBuffer({ resolveWithObject: true });
  const glyphs = printable.map((_, index) => {
    const left = (index % 48) * 12;
    const top = Math.floor(index / 48) * 30;
    return Array.from({ length: 30 }, (_, row) => {
      const start = (top + row) * info.width + left;
      return [...data.subarray(start, start + 12)].map(pixel => pixel === 0 ? "#" : ".").join("");
    }).join("\n");
  });
  assert.doesNotMatch(glyphs[0], /#/); // space
  assert.equal(new Set(glyphs).size, printable.length);
  assert.deepEqual(glyphs["A".charCodeAt(0) - 32].split("\n").slice(4, 8), [
    "....##......", "....##......", "..##..##....", "..##..##....",
  ]);
});
