import { PGlite } from "@electric-sql/pglite"
import fs from "node:fs"
import assert from "node:assert/strict"
import { fileURLToPath } from "node:url"
process.chdir(fileURLToPath(new URL("../..", import.meta.url)))
const db = new PGlite()
try {
  await db.exec(`create role anon;create role authenticated;create schema auth;create schema storage;
create table auth.users(id uuid primary key,email text, raw_app_meta_data jsonb,encrypted_password text,updated_at timestamptz);
create function auth.uid() returns uuid language sql as $$select '00000000-0000-0000-0000-000000000001'::uuid$$;
create table storage.buckets(id text primary key,name text,public boolean,file_size_limit bigint,allowed_mime_types text[]);
create table storage.objects(bucket_id text,name text);`)
  for (const n of [1, 4, 5, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 22]) {
    const src = fs.readFileSync(
      "supabase/" + fs.readdirSync("supabase").find((s) => s.startsWith(String(n).padStart(2, "0") + "_")),
      "utf8",
    )
    await db.exec(src.replace(/create extension if not exists pg_cron;|select cron.schedule.*;/g, ""))
  }
  await db.exec(`insert into auth.users(id,email) values(auth.uid(),'demo@example.test');
update profiles set is_admin=true;
insert into objects(name) values('Тест');
insert into floors(object,name) select id,'Первый' from objects;
insert into rooms(floor,name) select id,'Зал' from floors;
insert into tasks(floor,room,title,system) select floor,id,'Монтаж','electric' from rooms;
select project_backups('save');
delete from tasks;
update rooms set name='Изменено';
select project_backups('restore',(select id from electro_private.snapshots where reason='manual'));
`)
  const { rows } = await db.query(
    "select rooms.name,tasks.title,(select count(*) from electro_private.snapshots) copies from rooms join tasks on tasks.room=rooms.id",
  )
  assert.deepEqual(rows, [{ name: "Зал", title: "Монтаж", copies: 3 }])
  await db.exec(`insert into public.materials(name,unit) values('Кабель','м');
  select move_material(gen_random_uuid(),id,12) from materials;
  insert into requisitions(material,quantity) select id,5 from materials;
  select process_request(id,'received') from requisitions;
  insert into work_rates(id,unit,planned,rate) select id,'шт',3,100 from tasks;
  insert into task_history(task,field,"user",new_value,changed_at) select id,'status',auth.uid(),'Сдано','2026-10-10' from tasks;
  update tasks set status='done';
  select apply_changes(jsonb_build_array(
    jsonb_build_object('table','tasks','method','update','id',id,'body',jsonb_build_object('title','Новый заголовок','status','checked')),
    jsonb_build_object('table','task_history','method','create','id','abc','body',jsonb_build_object('task',id,'field','status','user',auth.uid(),'new_value','Проверено','changed_at','2026-10-09'))))
  from tasks;`)
  assert.deepEqual((await db.query("select title,status from tasks")).rows, [
    { title: "Новый заголовок", status: "done" },
  ])
  await assert.rejects(db.query("select move_material(gen_random_uuid(),id,-18) from materials"), /insufficient_stock/)
  await assert.rejects(db.query("select process_request(id,'received') from requisitions"))
  assert.equal(Number((await db.query("select sum(amount) s from movements")).rows[0].s), 17)
  await db.exec(
    "insert into electro_private.organizations(name) values ('Управляющая компания') on conflict do nothing",
  )
  await db.exec(`insert into electro_private.organizations(name) values ('Эксплуатация');
    insert into documents(object,title,file) select id,'Паспорт','doc.pdf' from objects;
    update floors set plan='level.png';
    insert into photos(task,file,type,author) select id,'image.jpg','after',auth.uid() from tasks;
    insert into storage.objects values ('documents','publications/new.pdf'),('photos','publications/new.jpg');`)
  async function manage(action, payload = {}) {
    return (await db.query("select public.publications($1,$2::jsonb) as result", [action, JSON.stringify(payload)]))
      .rows[0].result
  }
  const plan = [
    { id: crypto.randomUUID(), name: "коробка", unit: "шт", quantity: 3 },
    { id: crypto.randomUUID(), name: "кабель", unit: "м", quantity: 2.5 },
  ]
  const addPlan = (rows) => db.query("select add_purchase_plan($1::jsonb)", [JSON.stringify(rows)])
  await db.exec("update profiles set is_admin=false; set role authenticated")
  await assert.rejects(addPlan([plan[0], { ...plan[1], unit: "шт" }]), /unit_mismatch/)
  assert.equal((await db.query("select count(*) n from materials")).rows[0].n, 1)
  await addPlan(plan)
  await addPlan(plan)
  assert.equal((await db.query("select count(*) n from materials")).rows[0].n, 2)
  assert.equal((await db.query("select count(*) n from requisitions where state='open'")).rows[0].n, 2)
  assert.equal((await db.query("select count(*) n from movements")).rows[0].n, 2)
  await db.exec("reset role; update profiles set is_admin=true")
  const uk = "Управляющая компания"
  const all = await manage("list")
  assert.equal(all.files.length, 3)
  assert.equal((await manage("preview", { org: uk })).documents.length, 0)
  const shared = await manage("access", { items: all.files, audience: [uk] })
  await assert.rejects(manage("access", { items: all.files, audience: [] }), /stale_revision/)
  const doc = shared.files.find((f) => f.bucket === "documents")
  const replacement = await manage("replace", { bucket: "documents", items: [doc], path: "publications/new.pdf" })
  assert.equal((await manage("preview", { org: uk })).documents.length, 0)
  const restored = await manage("restore", { items: [replacement.files[0]], path: "doc.pdf" })
  await manage("access", { items: [restored.files[0]], audience: [uk] })
  assert.equal((await manage("history", doc)).length, 4)
  const uploaded = await manage("upload", { bucket: "photos", path: "publications/new.jpg", title: "Снимок" })
  assert.deepEqual(uploaded.files[0].audience, [])
  assert.equal((await manage("preview", { org: "Эксплуатация" })).photos.length, 0)
  assert.equal((await manage("preview", { org: "Эксплуатация" })).floors[0].plan, null)
  await db.exec("update electro_private.organizations set plans=false where name='Управляющая компания'")
  await db.exec(
    "insert into auth.users(id,email) values('00000000-0000-0000-0000-000000000002','uk@brigada.local'); create or replace function auth.uid() returns uuid language sql as $$select '00000000-0000-0000-0000-000000000002'::uuid$$; set role authenticated",
  )
  await assert.rejects(addPlan(plan), (e) => e.code === "42501")
  await assert.rejects(db.query("select project_backups()"), (e) => e.code === "42501")
  await assert.rejects(db.query("select manage_access()"), (e) => e.code === "42501")
  assert.equal((await db.query("select count(*) n from work_rates")).rows[0].n, 0)
  assert.equal((await db.query("select count(*) n from materials")).rows[0].n, 0)
  await assert.rejects(
    db.query("select move_material(gen_random_uuid(),gen_random_uuid(),1)"),
    (e) => e.code === "42501",
  )
  const portal = (await db.query("select public.portal_data() as data")).rows[0].data
  await assert.rejects(manage("list"), (e) => e.code === "42501")
  await assert.rejects(manage("preview", { org: "Эксплуатация" }), (e) => e.code === "42501")
  assert.equal(portal.documents[0].file, "doc.pdf")
  assert.equal(portal.photos.length, 1)
  assert.equal(portal.floors.length, 0)
  const canRead = async (bucket, path) =>
    (await db.query("select public.portal_file($1,$2) ok", [bucket, path])).rows[0].ok
  assert.equal(await canRead("documents", "doc.pdf"), true)
  assert.equal(await canRead("documents", "publications/new.pdf"), false)
  assert.equal(await canRead("plans", "level.png"), false)
  assert.equal(await canRead("photos", "publications/new.jpg"), false)
  assert.ok(portal.rooms.length > 0 && portal.works.length > 0)
  assert.ok(portal.rooms.every((r) => !("total" in r)))
  for (const work of portal.works) assert.deepEqual(Object.keys(work).sort(), ["id", "room", "system", "title"])
  console.log("Кабинет организации получает работы без признаков сдачи")
  console.log("Склад, повторная приёмка, параллельные правки и финансовые права проверены")
  console.log("Восстановление записей, страховая копия и ограничения прав проверены")
} catch (e) {
  console.log(e.message, e.detail, e.where, e.query?.slice(0, 100))
  process.exitCode = 1
}
await db.close()
