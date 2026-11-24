import { execFileSync } from "node:child_process";
import { writeFile } from "node:fs/promises";
import { join } from "node:path";

export async function createBenchCertificate(directory, hostname) {
  const ca = join(directory, "ca.pem");
  const cert = join(directory, "server.pem");
  const key = join(directory, "server.key");
  function openssl(...args) {
    execFileSync("openssl", args, { cwd: directory, stdio: ["ignore", "ignore", "pipe"] });
  }
  openssl("req", "-x509", "-newkey", "rsa:2048", "-nodes", "-days", "7", "-sha256",
    "-keyout", "ca.key", "-out", ca, "-subj", "/CN=Printswarm local bench CA",
    "-addext", "basicConstraints=critical,CA:TRUE", "-addext", "keyUsage=critical,keyCertSign");
  openssl("req", "-new", "-newkey", "rsa:2048", "-nodes", "-keyout", key, "-out", "server.csr",
    "-subj", `/CN=${hostname}`);
  await writeFile(join(directory, "server.ext"), `basicConstraints=CA:FALSE\nsubjectAltName=DNS:${hostname}\nextendedKeyUsage=serverAuth\nkeyUsage=digitalSignature,keyEncipherment\n`);
  openssl("x509", "-req", "-in", "server.csr", "-CA", ca, "-CAkey", "ca.key", "-CAcreateserial",
    "-days", "7", "-sha256", "-out", cert, "-extfile", "server.ext");
  return { ca, cert, key };
}
