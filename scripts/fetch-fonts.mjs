// Downloads licensed fonts (Berkeley Mono) from a private Vercel Blob store into public/font/.
// The font files are not redistributable, so they are kept out of the repo. Without
// BLOB_READ_WRITE_TOKEN this is a no-op and the CSS falls back to the system monospace stack.
import { existsSync } from "node:fs";
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";

const token = process.env.BLOB_READ_WRITE_TOKEN;
const outDir = path.join(process.cwd(), "public", "font");
const prefix = "fonts/";

if (!token) {
  console.log("fetch-fonts: BLOB_READ_WRITE_TOKEN not set, skipping licensed fonts.");
  process.exit(0);
}

const headers = { authorization: `Bearer ${token}` };
const list = await fetch(`https://blob.vercel-storage.com?prefix=${encodeURIComponent(prefix)}`, { headers });
if (!list.ok) throw new Error(`fetch-fonts: listing blobs failed (${list.status})`);
const { blobs } = await list.json();

await mkdir(outDir, { recursive: true });
for (const blob of blobs) {
  const dest = path.join(outDir, path.basename(blob.pathname));
  if (existsSync(dest)) continue;
  const res = await fetch(blob.url, { headers });
  if (!res.ok) throw new Error(`fetch-fonts: downloading ${blob.pathname} failed (${res.status})`);
  await writeFile(dest, Buffer.from(await res.arrayBuffer()));
  console.log(`fetch-fonts: ${path.basename(dest)}`);
}
