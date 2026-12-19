import { createClient } from "https://esm.sh/@supabase/supabase-js@2.108.0";
import { getSupabaseAdminKey, isInternalSupabaseRequest } from "../_shared/supabase-keys.ts";

const supabaseUrl = Deno.env.get("SUPABASE_URL")!.replace(/\/$/, "");
const db = createClient(supabaseUrl, getSupabaseAdminKey(), {
  auth: { persistSession: false, autoRefreshToken: false },
});
const avatars = db.storage.from("avatars");
const maxBytes = 2 * 1024 * 1024;
const maxEncodedLength = Math.ceil(maxBytes / 3) * 4;

Deno.serve(async (request) => {
  if (request.method !== "POST") return Response.json({ error: "Method not allowed" }, { status: 405 });
  if (isInternalSupabaseRequest(request)) {
    const { data, error } = await db.rpc("profile_avatar_cleanup_candidates");
    if (error) return Response.json({ error: "Could not load cleanup candidates" }, { status: 503 });
    const paths = (data ?? []).map((item: { object_name: string }) => item.object_name);
    if (!paths.length) return Response.json({ removed: 0 });
    const { data: removed, error: removeError } = await avatars.remove(paths);
    if (removeError) return Response.json({ error: "Avatar cleanup will be retried" }, { status: 503 });
    return Response.json({ removed: removed?.length ?? 0 });
  }

  const token = request.headers.get("authorization")?.match(/^Bearer (\S+)$/i)?.[1];
  if (!token) return Response.json({ error: "Unauthorized" }, { status: 401 });
  const { data: { user }, error: authError } = await db.auth.getUser(token);
  if (authError || !user) return Response.json({ error: "Unauthorized" }, { status: 401 });

  const { data: profile, error: profileError } = await db.from("profiles")
    .select("avatar_url, is_banned").eq("id", user.id).maybeSingle();
  if (profileError) return Response.json({ error: "Could not load profile" }, { status: 503 });
  if (!profile || profile.is_banned) return Response.json({ error: "Forbidden" }, { status: 403 });

  if (Number(request.headers.get("content-length")) > maxEncodedLength + 32) {
    return Response.json({ error: "Avatar is too large" }, { status: 413 });
  }
  let bytes: Uint8Array;
  try {
    const { jpeg } = await request.json();
    if (typeof jpeg !== "string" || jpeg.length > maxEncodedLength) {
      return Response.json({ error: "Invalid avatar size" }, { status: 413 });
    }
    bytes = Uint8Array.from(atob(jpeg), (character) => character.charCodeAt(0));
  } catch {
    return Response.json({ error: "Invalid avatar image" }, { status: 400 });
  }
  if (bytes.length > maxBytes || bytes[0] !== 0xff || bytes[1] !== 0xd8 || bytes[2] !== 0xff) {
    return Response.json({ error: "A JPEG avatar is required" }, { status: 400 });
  }

  const path = `${user.id}/${crypto.randomUUID()}.jpg`;
  const { error: uploadError } = await avatars.upload(path, bytes, { contentType: "image/jpeg" });
  if (uploadError) return Response.json({ error: "Avatar upload failed" }, { status: 503 });

  const avatarUrl = `${supabaseUrl}/storage/v1/object/authenticated/avatars/${path}`;
  const { data: saved, error: saveError } = await db.rpc("save_profile_avatar", {
    p_user_id: user.id, p_previous_url: profile.avatar_url, p_avatar_url: avatarUrl,
  });
  if (saveError) return Response.json({ error: "Could not save avatar" }, { status: 503 });
  if (!saved) return Response.json({ error: "Profile changed during upload" }, { status: 409 });
  return Response.json({ avatarUrl });
});
