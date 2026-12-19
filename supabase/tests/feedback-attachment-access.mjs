import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';

const require = createRequire(import.meta.url);
const { PGlite } = require(process.env.EVENT_TEST_PGLITE_PATH || '@electric-sql/pglite');
const db = new PGlite();
const owner = '00000000-0000-0000-0000-000000000001';
const other = '00000000-0000-0000-0000-000000000002';
const admin = '00000000-0000-0000-0000-000000000003';
const path = owner + '/file.jpg';
const prefix = 'https://avxzgaozbfeqttmhmlld.supabase.co/storage/v1/object/';
const legacyPath = 'feedback-example-123.jpg';
const legacy = prefix + 'public/covers/' + legacyPath;
const privateUrl = prefix + 'authenticated/feedback-attachments/';
const migration = readFileSync(new URL('../migrations/060_private_feedback_attachments.sql', import.meta.url), 'utf8');
try {
  await db.exec(`
    CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role BYPASSRLS;
    CREATE SCHEMA auth; CREATE SCHEMA storage;
    CREATE FUNCTION auth.uid() RETURNS UUID LANGUAGE sql STABLE AS $$ SELECT nullif(current_setting('test.user', true), '')::uuid $$;
    CREATE TABLE profiles(id UUID PRIMARY KEY, is_banned BOOLEAN DEFAULT FALSE);
    CREATE TABLE feedbacks(id UUID PRIMARY KEY DEFAULT gen_random_uuid(), user_id UUID, media_url TEXT, user_viewed_reply BOOLEAN DEFAULT FALSE);
    CREATE TABLE storage.buckets(id TEXT PRIMARY KEY, name TEXT, public BOOLEAN, file_size_limit BIGINT, allowed_mime_types TEXT[]);
    CREATE TABLE storage.objects(bucket_id TEXT, name TEXT, created_at TIMESTAMPTZ DEFAULT now());
    ALTER TABLE storage.objects ENABLE ROW LEVEL SECURITY;
    ALTER TABLE profiles ENABLE ROW LEVEL SECURITY;
    CREATE POLICY own_profile ON profiles FOR SELECT TO authenticated USING(id=auth.uid());
    CREATE FUNCTION public.has_admin_permission(TEXT) RETURNS BOOLEAN LANGUAGE sql STABLE AS $$ SELECT auth.uid() = '${admin}'::UUID $$;
    CREATE POLICY "Authenticated users can upload to covers" ON storage.objects FOR INSERT TO authenticated WITH CHECK(bucket_id='covers');
    CREATE POLICY "Allow public select from covers" ON storage.objects FOR SELECT TO public USING(bucket_id='covers');
    GRANT USAGE ON SCHEMA storage,auth TO anon,authenticated,service_role;
    GRANT SELECT,INSERT ON storage.objects TO authenticated;
    GRANT SELECT ON storage.objects TO anon;
    GRANT SELECT ON profiles TO authenticated;
    INSERT INTO profiles(id) VALUES ('${owner}'),('${other}'),('${admin}');
    INSERT INTO storage.objects VALUES ('covers','${legacyPath}',now()-interval '5 hours'),
      ('covers','cover.jpg',now()), ('feedback-attachments','${path}',now()-interval '5 hours'),
      ('feedback-attachments','legacy/${legacyPath}',now());
    INSERT INTO feedbacks(user_id,media_url) VALUES ('${owner}', '${JSON.stringify([{url:legacy,type:'image'}])}');
  `);
  await db.exec(migration);
  await db.exec(migration);
  await db.query('INSERT INTO feedbacks(user_id,media_url) VALUES($1,$2)', [owner, privateUrl + path]);
  await assert.rejects(() => db.query('INSERT INTO feedbacks(user_id,media_url) VALUES($1,$2)', [other, privateUrl + path]), {code:'23514'});
  await db.exec('SET ROLE service_role');
  await db.query('SELECT finish_legacy_feedback_attachment($1)', [legacyPath]);
  await db.exec('RESET ROLE');
  assert.ok((await db.query('SELECT media_url FROM feedbacks')).rows.some(row => row.media_url.includes(privateUrl + 'legacy/' + legacyPath)));
  const visible = async () => (await db.query("SELECT name FROM storage.objects WHERE bucket_id='feedback-attachments' ORDER BY name")).rows.map(row=>row.name);
  await db.exec('SET ROLE authenticated');
  for (const [id,count] of [[owner,2],[other,0],[admin,2]]) {
    await db.query("SELECT set_config('test.user',$1,false)",[id]);
    assert.equal((await visible()).length,count);
  }
  await db.query("SELECT set_config('test.user',$1,false)",[other]);
  await assert.rejects(() => db.exec("INSERT INTO storage.objects(bucket_id,name) VALUES ('covers','arbitrary.jpg')"), {code:'42501'});
  await db.exec('SET ROLE anon');
  assert.equal((await db.query('SELECT name FROM storage.objects')).rows.length,0);
  await db.exec('RESET ROLE');
  await db.query('DELETE FROM feedbacks WHERE media_url=$1',[privateUrl+path]);
  await db.exec('SET ROLE service_role');
  assert.ok((await db.query('SELECT * FROM feedback_attachment_maintenance()')).rows.some(row => row.object_name===path && !row.referenced));
  console.log('Private feedback access, cover policy, legacy migration and orphan selection passed.');
} finally {
  await db.close();
}
