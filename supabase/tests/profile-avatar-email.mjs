import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';

const require = createRequire(import.meta.url);
const { PGlite } = require(process.env.EVENT_TEST_PGLITE_PATH || '@electric-sql/pglite');
const db = new PGlite();
const owner = '00000000-0000-0000-0000-000000000001';
const member = '00000000-0000-0000-0000-000000000005';
const admin = '00000000-0000-0000-0000-000000000006';
const superAdmin = '00000000-0000-0000-0000-000000000007';
const bannedAdmin = '00000000-0000-0000-0000-000000000008';
const current = owner + '/00000000-0000-0000-0000-000000000002.jpg';
const old = owner + '/00000000-0000-0000-0000-000000000003.jpg';
const recent = owner + '/00000000-0000-0000-0000-000000000004.jpg';
const url = 'https://project.example.invalid/storage/v1/object/authenticated/avatars/' + current;
const legacy = 'data:image/jpeg;base64,' + 'x'.repeat(100000);
const migration = readFileSync(new URL('../migrations/058_profile_avatar_storage_and_email_domains.sql', import.meta.url), 'utf8');
const readAccessMigration = readFileSync(new URL('../migrations/059_profile_avatar_read_access.sql', import.meta.url), 'utf8');
const setViewer = id => db.query("SELECT set_config('test.user_id', $1, false)", [id]);

try {
  await db.exec(`
    CREATE ROLE anon;
    CREATE ROLE authenticated;
    CREATE ROLE service_role BYPASSRLS;
    CREATE SCHEMA auth;
    CREATE SCHEMA storage;
    CREATE FUNCTION auth.uid() RETURNS UUID LANGUAGE sql STABLE
      AS $$ SELECT nullif(current_setting('test.user_id', true), '')::uuid $$;
    CREATE TABLE auth.users (id UUID PRIMARY KEY, email TEXT, email_change TEXT NOT NULL DEFAULT '', sign_ins INT DEFAULT 0);
    CREATE TABLE profiles (id UUID PRIMARY KEY REFERENCES auth.users ON DELETE CASCADE,
      avatar_url TEXT, is_banned BOOLEAN DEFAULT FALSE, updated_at TIMESTAMPTZ DEFAULT now(), role TEXT DEFAULT 'student');
    CREATE TABLE allowed_signup_domains (domain TEXT, enabled BOOLEAN);
    CREATE TABLE storage.buckets (id TEXT PRIMARY KEY, name TEXT, public BOOLEAN, file_size_limit BIGINT, allowed_mime_types TEXT[]);
    CREATE TABLE storage.objects (bucket_id TEXT, name TEXT, created_at TIMESTAMPTZ);
    ALTER TABLE storage.objects ENABLE ROW LEVEL SECURITY;
    ALTER TABLE profiles ENABLE ROW LEVEL SECURITY;
    CREATE POLICY "Users can read own profile" ON profiles FOR SELECT TO authenticated USING (id = auth.uid());
    GRANT USAGE ON SCHEMA auth, storage TO anon, authenticated;
    GRANT SELECT ON storage.objects TO anon, authenticated;
    GRANT SELECT ON profiles TO authenticated;
    GRANT SELECT, UPDATE ON profiles TO service_role;
    INSERT INTO auth.users VALUES ('${owner}', 'legacy@example.invalid');
    INSERT INTO profiles(id) VALUES ('${owner}');
    INSERT INTO auth.users(id) VALUES ('${member}'), ('${admin}'), ('${superAdmin}'), ('${bannedAdmin}');
    INSERT INTO profiles(id, role, is_banned) VALUES
      ('${member}', 'student', false), ('${admin}', 'admin', false),
      ('${superAdmin}', 'super_admin', false), ('${bannedAdmin}', 'admin', true);
    INSERT INTO allowed_signup_domains VALUES ('studio.unibo.it', true), ('disabled.example.invalid', false);
    INSERT INTO storage.objects VALUES ('avatars','${current}',now()-interval '2 hours'),
      ('avatars','${old}',now()-interval '2 hours'), ('avatars','${recent}',now());
  `);
  await db.exec(migration);
  await db.exec(migration);
  await db.exec(readAccessMigration);
  await db.exec(readAccessMigration);
  const updateEmail = (column, email) => db.query(`UPDATE auth.users SET ${column} = $1 WHERE id = $2`, [email, owner]);
  await db.query('UPDATE auth.users SET sign_ins = 1 WHERE id = $1', [owner]);
  await assert.rejects(() => updateEmail('email_change', 'member@example.invalid'), { code: '23514' });
  await assert.rejects(() => updateEmail('email', 'member@disabled.example.invalid'), { code: '23514' });
  await updateEmail('email_change', 'member@STUDIO.UNIBO.IT');
  await updateEmail('email', 'member@studio.unibo.it');
  await updateEmail('email_change', '');

  await db.query('UPDATE profiles SET avatar_url = $1 WHERE id = $2', [legacy, owner]);
  await db.exec('SET ROLE service_role');
  const save = async previous => (await db.query('SELECT save_profile_avatar($1,$2,$3) AS saved', [owner, previous, url])).rows[0].saved;
  assert.equal(await save(null), false);
  assert.equal(await save(legacy), true);
  assert.equal(await save(legacy), false);
  const candidates = async () => (await db.query('SELECT object_name FROM profile_avatar_cleanup_candidates()')).rows.map(row => row.object_name);
  assert.deepEqual(await candidates(), [old]);

  await db.exec('SET ROLE anon');
  assert.equal((await db.query('SELECT name FROM storage.objects')).rows.length, 0);
  await assert.rejects(() => db.query('SELECT can_read_profile_avatar($1)', [current]), { code: '42501' });
  await db.exec('SET ROLE authenticated');
  const visibleObjects = async () => (await db.query('SELECT name FROM storage.objects')).rows.map(row => row.name);
  for (const [viewer, expected] of [[owner, [current]], [admin, [current]], [superAdmin, [current]],
    [member, []], [bannedAdmin, []], ['', []]]) {
    await setViewer(viewer);
    assert.deepEqual(await visibleObjects(), expected, viewer);
    if (viewer && viewer !== owner) {
      assert.equal((await db.query('SELECT id FROM profiles WHERE id = $1', [owner])).rows.length, 0);
    }
  }
  await setViewer(admin);
  await assert.rejects(() => candidates(), { code: '42501' });
  await assert.rejects(() => save(url), { code: '42501' });
  await db.exec('RESET ROLE');
  await db.query('UPDATE profiles SET avatar_url = NULL WHERE id = $1', [owner]);
  await db.exec('SET ROLE authenticated');
  assert.deepEqual(await visibleObjects(), []);
  await db.exec('SET ROLE service_role');
  assert.equal(await save(null), true);
  await db.exec('RESET ROLE');
  await db.query('DELETE FROM auth.users WHERE id = $1', [owner]);
  await db.exec('SET ROLE service_role');
  assert.deepEqual(await candidates(), [current, old]);
  console.log('Email changes, private avatar access under profile RLS, legacy replacement and orphan cleanup passed.');
} finally {
  await db.close();
}
