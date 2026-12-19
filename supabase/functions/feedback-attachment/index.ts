import { createClient } from "https://esm.sh/@supabase/supabase-js@2.108.0";
import { getSupabaseAdminKey, isInternalSupabaseRequest } from "../_shared/supabase-keys.ts";

const origin = Deno.env.get("SUPABASE_URL")!.replace(/\/$/, "");
const db = createClient(origin, getSupabaseAdminKey(), {
  auth: { persistSession: false, autoRefreshToken: false },
});
const bucket = "feedback-attachments";
const allowedTypes: Record<string, string> = {
  "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp", "image/gif": "gif",
  "image/heic": "heic", "image/heif": "heif", "image/bmp": "bmp", "image/tiff": "tiff",
  "video/mp4": "mp4", "video/quicktime": "mov", "video/webm": "webm",
  "video/x-m4v": "m4v", "video/x-msvideo": "avi", "video/3gpp": "3gp",
};

async function maintain() {
  const { data, error } = await db.rpc("feedback_attachment_maintenance");
  if (error) throw error;
  let processed = 0;
  const start = Date.now();
  for (const item of data ?? []) {
    if (Date.now() - start > 90_000) break;
    try {
      if (item.bucket === "covers" && item.referenced) {
        const path = "legacy/" + item.object_name;
        const destination = db.storage.from(bucket);
        const existing = await destination.info(path);
        if (existing.error) {
          const { error: copyError } = await db.storage.from("covers").copy(item.object_name, path, { destinationBucket: bucket });
          if (copyError) throw copyError;
        }
        const { error: rewriteError } = await db.rpc("finish_legacy_feedback_attachment", { p_name: item.object_name });
        if (rewriteError) throw rewriteError;
      }
      const { error: removeError } = await db.storage.from(item.bucket).remove([item.object_name]);
      if (removeError) throw removeError;
      processed++;
    } catch (error) {
      console.error("Feedback attachment maintenance failed", error);
    }
  }
  return Response.json({ processed, candidates: data?.length ?? 0 });
}

Deno.serve(async request => {
  if (request.method !== "POST") return Response.json({ error: "Method not allowed" }, { status: 405 });
  try {
    if (isInternalSupabaseRequest(request)) return await maintain();
    const token = request.headers.get("authorization")?.match(/^Bearer (\S+)$/i)?.[1];
    if (!token) return Response.json({ error: "Unauthorized" }, { status: 401 });
    const { data: { user }, error } = await db.auth.getUser(token);
    if (error || !user) return Response.json({ error: "Unauthorized" }, { status: 401 });
    const { data: profile } = await db.from("profiles").select("is_banned").eq("id", user.id).maybeSingle();
    if (!profile || profile.is_banned) return Response.json({ error: "Forbidden" }, { status: 403 });
    const { contentType, size } = await request.json();
    if (typeof contentType !== "string" || !Object.hasOwn(allowedTypes, contentType)
      || !Number.isInteger(size) || size <= 0 || size > 20971520) {
      return Response.json({ error: "Unsupported attachment type or size" }, { status: 400 });
    }
    const path = `${user.id}/${crypto.randomUUID()}.${allowedTypes[contentType]}`;
    const { data, error: signingError } = await db.storage.from(bucket).createSignedUploadUrl(path);
    if (signingError || !data) throw signingError;
    return Response.json({ signedUrl: data.signedUrl, url: `${origin}/storage/v1/object/authenticated/${bucket}/${path}` });
  } catch (error) {
    console.error("Feedback attachment operation failed", error);
    return Response.json({ error: "Attachment operation failed" }, { status: 503 });
  }
});
