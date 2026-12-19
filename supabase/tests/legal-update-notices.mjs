import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';

const require = createRequire(import.meta.url);
const { PGlite } = require(process.env.EVENT_TEST_PGLITE_PATH || '@electric-sql/pglite');
const db = new PGlite();
const [owner, admin, member, fresh, banned] = Array.from({ length: 5 }, (_, i) =>
  '00000000-0000-0000-0000-00000000000' + (i + 1));
const migrate = name => db.exec(readFileSync(new URL('../migrations/' + name, import.meta.url), 'utf8'));
const actor = id => db.query("SELECT set_config('test.user', $1, false)", [id]);
const pending = async () => (await db.query('SELECT * FROM pending_legal_updates()')).rows;
const publish = (documents, test) => db.query('SELECT publish_legal_update($1::text[], $2)', [documents, test]);
const confirm = ids => db.query('SELECT confirm_legal_updates($1::uuid[])', [ids]);
const history = async () => (await db.query('SELECT * FROM recent_legal_update_notices()')).rows;

try {
  await db.exec(`
    CREATE ROLE anon;
    CREATE ROLE authenticated;
    CREATE SCHEMA auth;
    CREATE TABLE auth.users(id UUID PRIMARY KEY, created_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp());
    CREATE FUNCTION auth.uid() RETURNS UUID LANGUAGE sql STABLE
      AS $$ SELECT nullif(current_setting('test.user', true), '')::uuid $$;
    CREATE TABLE public.profiles(id UUID PRIMARY KEY REFERENCES auth.users, role TEXT, is_banned BOOLEAN);
    CREATE TABLE public.admin_permissions(admin_id UUID, permission TEXT, granted_by UUID, PRIMARY KEY(admin_id,permission));
    INSERT INTO auth.users(id) VALUES ('${owner}'),('${admin}'),('${member}'),('${banned}');
    INSERT INTO public.profiles VALUES ('${owner}','super_admin',false),('${admin}','admin',NULL),
      ('${member}','student',false),('${banned}','student',true);
  `);
  await migrate('016_add_cssa_card_admin_permission.sql');
  await migrate('056_legal_update_notices.sql');
  await actor(owner);
  await publish(['privacy'], false);
  await actor(member);
  const [original] = await pending();
  await confirm([original.id]);
  await db.query('INSERT INTO auth.users(id) VALUES ($1)', [fresh]);
  await migrate('057_legal_update_notice_fixes.sql');
  await migrate('057_legal_update_notice_fixes.sql');
  await db.exec('SET ROLE authenticated');
  await actor(fresh);
  assert.deepEqual(await pending(), []);
  await actor(banned);
  assert.deepEqual(await pending(), []);
  await actor('');
  assert.deepEqual(await pending(), []);
  await actor(admin);
  assert.equal(Number((await history())[0].confirmation_count), 1);
  await assert.rejects(() => publish(['privacy'], false), { code: '23505' });
  await assert.rejects(() => publish(['privacy', 'terms'], false), { code: '23505' });
  assert.equal((await history()).length, 1);
  await publish(['terms'], false);
  await actor(fresh);
  assert.deepEqual((await pending()).map(n => n.document), ['terms']);
  await actor(member);
  const [terms] = await pending();
  assert.equal(terms.document, 'terms');
  await confirm([terms.id]);
  await confirm([terms.id]);
  assert.deepEqual(await pending(), []);
  await assert.rejects(() => history(), { code: '42501' });
  await actor(admin);
  await publish(['privacy'], true);
  const oldTest = (await pending()).find(n => n.is_test);
  await publish(['terms'], true);
  assert.deepEqual((await pending()).filter(n => n.is_test).map(n => n.document), ['terms']);
  await publish(['privacy', 'terms'], true);
  const test = (await pending()).filter(n => n.is_test);
  assert.deepEqual(test.map(n => n.document), ['privacy', 'terms']);
  await confirm(test.map(n => n.id));
  assert.deepEqual((await pending()).filter(n => n.is_test), []);
  await actor(owner);
  assert.ok((await history()).every(n => !n.is_test));
  await db.query("SELECT super_admin_set_legal_update_access($1,true,ARRAY['articles.sync'],false)", [admin]);
  await actor(admin);
  assert.deepEqual((await db.query('SELECT get_my_admin_permissions() AS result')).rows[0].result, ['articles.sync']);
  await assert.rejects(() => publish(['terms'], true), { code: '42501' });
  await assert.rejects(() => history(), { code: '42501' });
  await actor(fresh);
  await assert.rejects(() => confirm([oldTest.id]), { code: '22023' });
  console.log('Legal update migration, registration, confirmations, deduplication, test batches and access passed.');
} finally {
  await db.close();
}
