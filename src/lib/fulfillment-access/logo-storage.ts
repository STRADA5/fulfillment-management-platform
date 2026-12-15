import "server-only";
import { z } from "zod";
import { settlementClient } from "@/lib/integrations/stripe";
import { CLIENT_LOGO_BUCKET, MAX_LOGO_BYTES } from "./branding-contracts";

export async function logoDigest(bytes: Uint8Array): Promise<string> {
  return Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", Uint8Array.from(bytes))), b => b.toString(16).padStart(2, "0")).join("");
}
export async function storePreparedClientLogo(path: string, bytes: Uint8Array, expectedHash: string) {
  if (!/^[a-f0-9-]{36}\/[a-f0-9-]{36}\.png$/i.test(path) || bytes.byteLength > MAX_LOGO_BYTES || await logoDigest(bytes) !== expectedHash) throw new Error("Client logo reservation is invalid.");
  const client = settlementClient();
  let bucket = await client.storage.getBucket(CLIENT_LOGO_BUCKET);
  if (bucket.error) {
    // This runs only after the actor's logo reservation succeeds. The fixed private
    // bucket can be initialized with the deployed server credential; no credential
    // needs to be exported. Concurrent creation is recovered by rereading it.
    await client.storage.createBucket(CLIENT_LOGO_BUCKET, { public: false, fileSizeLimit: MAX_LOGO_BYTES, allowedMimeTypes: ["image/png"] });
    bucket = await client.storage.getBucket(CLIENT_LOGO_BUCKET);
  }
  if (bucket.error || bucket.data?.public !== false || bucket.data.file_size_limit !== MAX_LOGO_BYTES || bucket.data.allowed_mime_types?.length !== 1 || bucket.data.allowed_mime_types[0] !== "image/png") throw new Error("Client branding storage is unavailable.");
  const result = await client.storage.from(CLIENT_LOGO_BUCKET).upload(path, bytes, { upsert: false, contentType: "image/png", cacheControl: "3600" });
  if (result.error) {
    // Upload may have succeeded before a timeout. Recover only the exact reserved bytes.
    const previous = await client.storage.from(CLIENT_LOGO_BUCKET).download(path);
    if (previous.error || !previous.data || previous.data.size !== bytes.byteLength || await logoDigest(new Uint8Array(await previous.data.arrayBuffer())) !== expectedHash) throw new Error("Client logo upload is unconfirmed.");
  }
}

/** Only explicitly committed logos can be served publicly; uncommitted uploads stay private. */
export async function loadPublishedClientLogo(tenant: string, logo: string): Promise<Uint8Array | null> {
  if (!z.uuid().safeParse(tenant).success || !z.uuid().safeParse(logo).success) return null;
  const client = settlementClient();
  const result = await client.rpc("resolve_published_client_logo", { p_tenant: tenant, p_logo: logo });
  if (result.error || !result.data) return null;
  const record = result.data;
  if (record.object_path !== `${tenant}/${logo}.png` || !/^[a-f0-9]{64}$/.test(record.sha256) || !Number.isSafeInteger(record.byte_size) || record.byte_size < 1 || record.byte_size > MAX_LOGO_BYTES) return null;
  const download = await client.storage.from(CLIENT_LOGO_BUCKET).download(record.object_path);
  if (download.error || !download.data || download.data.size !== record.byte_size) return null;
  const bytes = new Uint8Array(await download.data.arrayBuffer());
  return await logoDigest(bytes) === record.sha256 ? bytes : null;
}
