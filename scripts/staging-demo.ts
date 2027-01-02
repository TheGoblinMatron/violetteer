// Operator-only. Never run this on startup or as part of a release.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash, randomInt, randomUUID } from 'node:crypto';
import { readFileSync, lstatSync } from 'node:fs';
import { join } from 'node:path';
import pg from 'pg';
import sharp from 'sharp';
import { generateDescription } from '../server/lib/plantDescription.ts';

const author = 'violetteer-staging-synthetic-art-v1';
type Group = { blossom: string; foliage: string; images: Buffer[][] };
const host = 'violet-g73apjkiojhdc';
const storage = host.replace('-', '');

export async function fixtures(dir: string) {
  const read = (name: string) => {
    const path = join(dir, name);
    const stat = lstatSync(path);
    assert(stat.isFile() && stat.size < 5_000_000);
    return readFileSync(path);
  };
  const prompts: Record<string, string> = JSON.parse(read('prompts.json').toString());
  assert.equal(Object.keys(prompts).length, 35);
  const groups = new Map<string, Group>();
  for (const [key, prompt] of Object.entries(prompts)) {
    assert(/^\d+-[1-5]$/.test(key));
    const id = key.split('-')[0];
    const [blossom, foliage] = prompt
      .split('Saintpaulia) with ')[1]
      .split('. ')[0]
      .split(/ and (?=cream edge|light green|quilted)/);
    assert(foliage && blossom);
    const group: Group = groups.get(id) ?? { blossom, foliage, images: [] };
    assert(group.blossom === blossom && group.foliage === foliage);
    const pair: Buffer[] = [];
    for (const size of ['main', 'thumb']) {
      const bytes = read(key + '-' + size + '.webp');
      const meta = await sharp(bytes).metadata();
      assert(meta.format === 'webp' && !meta.exif && !meta.xmp);
      pair.push(bytes);
    }
    group.images.push(pair);
    groups.set(id, group);
  }
  assert.equal(groups.size, 23);
  return [...groups.values()];
}

export async function seed(
  db: pg.Client,
  groups: Group[],
  upload: (path: string, bytes: Buffer) => Promise<void>,
) {
  const pick = <T>(a: T[]) => a[randomInt(a.length)];
  const names =
    'Amber April Autumn Blue Coral Distant Evening Frost Golden Hidden Indigo Lilac Lunar Misty Morning Opal Plum Quiet Rose Silver Spring Summer Sunset Velvet Winter'
      .split(' ')
      .flatMap((x) =>
        'Breeze Charm Cloud Dance Dream Echo Garden Glow Halo Lace Meadow Moon Pearl Promise Rain Ribbon Snow Song Star Tide Whisper'
          .split(' ')
          .map((y) => 'Demo · ' + x + ' ' + y),
      );
  const plants = Array.from({ length: 100 }, (_, index) => {
    const { blossom, foliage } = groups[index] ?? pick(groups);
    const plant = {
      name: names.splice(randomInt(names.length), 1)[0],
      blossom,
      foliage,
      habit: pick(['Standard', 'Miniature', 'Semiminiature', 'Large']),
    };
    return { ...plant, description: generateDescription(plant), publicId: randomUUID() };
  });
  const q = async (sql: string, ...args: unknown[]) => (await db.query(sql, args)).rows;
  await q('BEGIN');
  try {
    await q("SET LOCAL lock_timeout='5s'");
    await q('SELECT pg_advisory_xact_lock(hashtext($1))', author);
    const [before] = await q(
      `select (select count(*)::int from "Plant" where name like 'Demo · %') plants,
 (select count(*)::int from "PlantPhoto" where "userId"=$1) photos,
 (select count(*)::int from "Plant" p join "PlantPhoto" f on p."primaryPhotoId"=f.id where f."userId"=$1 and p.name like 'Demo · %' and f."plantId"=p.id) covers`,
      author,
    );
    if (before.plants || before.photos) {
      assert.deepEqual(
        before,
        { plants: 100, photos: 35, covers: 23 },
        'Partial or conflicting demo data. Inspect before retrying.',
      );
      await q('ROLLBACK');
      return 'already present';
    }
    await q(
      `insert into "User"(id,name,email,"profileIsPublic","updatedAt") values ($1,'AI demo images','synthetic-art@violetteer.invalid',false,now())`,
      author,
    );
    const rows = await q(
      `insert into "Plant" ("publicId",name,blossom,foliage,habit,description,"updatedAt")
 select "publicId",name,blossom,foliage,habit,description,now() from json_populate_recordset(null::"Plant",$1) returning id,"publicId"`,
      JSON.stringify(plants),
    );
    const photos = [];
    const files: Array<[string, Buffer]> = [];
    for (const [i, group] of groups.entries()) {
      const plantId = rows.find((r) => r.publicId === plants[i].publicId)!.id;
      for (const pair of group.images) {
        // Stable synthetic namespace so retries can reuse verified partial uploads.
        const digest = createHash('sha256').update(pair[0]).update(pair[1]).digest('hex');
        const [imageUrl, thumbnailUrl] = pair.map((bytes, n) => {
          const path = 'user-photos/0/' + digest + (n ? '-thumb.webp' : '-main.webp');
          files.push([path, bytes]);
          return '/api/media/' + path;
        });
        photos.push({ plantId, imageUrl, thumbnailUrl });
      }
    }
    assert.equal(files.length, 70);
    await q(
      `insert into "PlantPhoto" ("plantId","imageUrl","thumbnailUrl","userId",caption,"attributionNote",source) select "plantId","imageUrl","thumbnailUrl",$2,'AI-generated demo image · fictional cultivar','Synthetic staging fixture','USER' from json_populate_recordset(null::"PlantPhoto",$1)`,
      JSON.stringify(photos),
      author,
    );
    await q(
      `update "Plant" p set "primaryPhotoId"=f.cover from (select "plantId",min(id) cover from "PlantPhoto" where "userId"=$1 group by 1) f where p.id=f."plantId"`,
      author,
    );
    await q(
      `insert into "Tag"(category,name,"displayName",color,"sortOrder") select 'color',n,initcap(n),c,i from (values ('pink','#FF69B4',1),('purple','#8B008B',3),('lavender','#E6E6FA',4),('blue','#4169E1',5),('white','#FFFFFF',6)) as t(n,c,i) on conflict(category,name) do nothing`,
    );
    const ids = rows.map((r) => r.id);
    await q(
      `insert into "PlantTag"("plantId","tagId") select p.id,t.id from "Plant" p join "Tag" t on t.category='color' and t.name=any(string_to_array(p.blossom,' ')) where p.id=any($1)`,
      ids,
    );
    const check = () =>
      q(
        `select count(*)::int plants,count(distinct f."plantId")::int covers,count(distinct t."plantId")::int tagged from (select distinct id,"primaryPhotoId" from "Plant" where id=any($1)) p left join "PlantPhoto" f on p."primaryPhotoId"=f.id and p.id=f."plantId" left join (select distinct "plantId" from "PlantTag") t on t."plantId"=p.id`,
        ids,
      );
    assert.deepEqual((await check())[0], { plants: 100, covers: 23, tagged: 100 });
    for (const [path, bytes] of files) await upload(path, bytes);
    await q('COMMIT');
    return 'created';
  } catch (error) {
    await q('ROLLBACK');
    throw error;
  }
}

function token(resource: string) {
  return execFileSync(
    'az',
    ['account', 'get-access-token', '--resource', resource, '--query', 'accessToken', '-o', 'tsv'],
    { encoding: 'utf8' },
  ).trim();
}
async function run() {
  const [, , dir, mode] = process.argv;
  assert(
    dir && (!mode || mode === '--apply-staging'),
    'Provide the demo-photos.local folder and optionally --apply-staging',
  );
  const data = await fixtures(dir);
  if (!mode) {
    console.log('Validated 35 AI photo pairs in 23 groups. No writes.');
    return;
  }
  const db = new pg.Client({
    host: host + '.postgres.database.azure.com',
    database: 'violetteer_staging',
    user: 'Violetteer Staging DB Admins',
    ssl: { rejectUnauthorized: true },
    password: token('https://ossrdbms-aad.database.windows.net'),
    connectionTimeoutMillis: 12000,
  });
  await db.connect();
  try {
    const auth = token('https://storage.azure.com/');
    console.log(
      await seed(db, data, async (path, bytes) => {
        const url = 'https://' + storage + '.blob.core.windows.net/media/' + path;
        const headers = {
          Authorization: 'Bearer ' + auth,
          'x-ms-version': '2023-11-03',
          'x-ms-date': new Date().toUTCString(),
        };
        const put = await fetch(url, {
          method: 'PUT',
          redirect: 'error',
          signal: AbortSignal.timeout(20000),
          headers: {
            ...headers,
            'x-ms-blob-type': 'BlockBlob',
            'If-None-Match': '*',
            'Content-Type': 'image/webp',
            'x-ms-blob-cache-control': 'private, no-store',
          },
          body: new Uint8Array(bytes),
        });
        assert(put.ok || put.status === 412, 'Staging blob write failed');
        const get = await fetch(url, { headers, redirect: 'error', signal: AbortSignal.timeout(20000) });
        assert(
          get.ok && bytes.equals(Buffer.from(await get.arrayBuffer())),
          'Staging blob verification failed',
        );
      }),
    );
  } finally {
    await db.end();
  }
}
if (import.meta.main) await run();
