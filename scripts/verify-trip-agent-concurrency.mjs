import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { randomUUID } from 'node:crypto';
import assert from 'node:assert/strict';

const run = promisify(execFile);
const database = process.env.TRIP_AGENT_TEST_DATABASE_URL;
if (!database || !['localhost', '127.0.0.1', '[::1]'].includes(new URL(database).hostname)) {
  throw new Error('Use a localhost throwaway database loaded with trip_agent_runtime_fixture.sql.');
}
const sql = async (query) => (await run('psql', [database, '-XAt', '-v', 'ON_ERROR_STOP=1', '-c', query])).stdout.trim();
const actor = randomUUID();
const thread = randomUUID();
const trip = `quota-test-${randomUUID()}`;
const reserve = async (id) => JSON.parse(await sql(`select public.reserve_trip_agent_request('${actor}','${id}','${trip}',null,'${thread}',120);`));
try {
  await sql(`insert into auth.users(id) values('${actor}');
    insert into public.trips(id,owner_id) values('${trip}','${actor}');
    insert into public.trip_agent_threads(id,trip_id,created_by) values('${thread}','${trip}','${actor}');`);
  const duplicateId = randomUUID();
  const duplicates = await Promise.all(Array.from({ length: 8 }, () => reserve(duplicateId)));
  assert.equal(duplicates.filter((result) => result.allowed).length, 1);
  assert.equal(duplicates.filter((result) => result.idempotent).length, 7);
  const requests = await Promise.all(Array.from({ length: 8 }, () => reserve(randomUUID())));
  assert.equal(requests.filter((result) => result.allowed).length, 2);
  await sql(`insert into public.trip_agent_messages(id,thread_id,trip_id,role,parts)
    values('${randomUUID()}','${thread}','${trip}','assistant',
    '[{"type":"tool-ask_traveler","state":"output-available","output":{"kind":"trip-agent-question"}}]');`);
  const replies = await Promise.all(Array.from({ length: 8 }, () => reserve(randomUUID())));
  assert.equal(replies.filter((result) => result.allowed && result.freeContinuation).length, 1);
  assert.equal(await sql(`select used_count from public.trip_agent_usage_daily where user_id='${actor}';`), '3');
  console.log('PASS: concurrent duplicate dispatch, three-request quota, and single-use clarification.');
} finally {
  await sql(`delete from public.trips where id='${trip}'; delete from auth.users where id='${actor}';`);
}
