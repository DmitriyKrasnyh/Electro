import { chromium } from "playwright-core"
import { preview } from "vite"
import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
const server = await preview({ preview: { host: "127.0.0.1", port: 4202 } })
const browser = await chromium.launch({ channel: "chrome" })
const origin = server.resolvedUrls.local[0]
const page = await browser.newPage({
  viewport: { width: 320, height: 700 },
  isMobile: true,
  hasTouch: true,
  serviceWorkers: "block",
})
page.setDefaultTimeout(5000)
const now = new Date().toISOString()
const user = { id: "a", email: "demo@brigada.local", app_metadata: {} }
const org = { name: "Управляющая компания", enabled: true, photos: false, plans: false, documents: true }
const profiles = [
  { id: "a", name: "Администратор", username: "demo", is_admin: true },
  { id: "u", name: "Сотрудник", username: "viewer", viewer_org: org.name },
]
const floors = [{ id: "f", object: "o", name: "Первый этаж" }]
const tables = {
  profiles,
  floors,
  objects: [{ id: "o", name: "Тест" }],
  tasks: [{ id: "t", floor: "f", title: "Монтаж", system: "electric", status: "done" }],
  photos: [{ id: "p", file: "p.png", task: "t", type: "after", author: "a", taken_at: now }],
}
const api = {
  user,
  electro_access: "crew",
  manage_access: { orgs: [org], people: profiles },
  portal_data: {
    name: "Объект",
    floors,
    rooms: [{ id: "r", name: "101 Холл", floor: "Первый этаж", level: "f" }],
    documents: [],
    works: [],
    photos: [],
  },
  project_backups: [{ id: "b", created: now, reason: "daily", tasks: 1, photos: 1 }],
}
await page.addInitScript(
  (user) =>
    localStorage.setItem(
      "electro-auth",
      JSON.stringify({
        user,
        access_token: "test",
        refresh_token: "demo",
        expires_at: Math.floor(Date.now() / 1000) + 3600,
        token_type: "bearer",
      }),
    ),
  user,
)
await page.route("**/*", async (r) => {
  const url = r.request().url()
  if (url.startsWith(origin)) return r.continue()
  const key = new URL(url).pathname.split("/").pop()
  if (url.includes("/object/photos/publications/") && r.request().method() === "POST")
    return r.fulfill({ json: { Key: "photos/publications/" + key } })
  if (key === "publications") {
    const { action, payload } = r.request().postDataJSON()
    if (action === "preview") return r.fulfill({ json: { ...api.portal_data, permissions: org } })
    if (action === "history")
      return r.fulfill({
        json: [{ action: "access", file: "p.png", when: now, by: "Тест", audience: ["Эксплуатация"] }],
      })
    if (action === "replace" || action === "upload") {
      assert.match(payload.path, /^publications\/[a-z0-9]+[.]png$/)
      assert.equal(payload.items.length, action === "upload" ? 0 : 1)
    }
    if (action === "access") assert.deepEqual(payload.audience, ["Эксплуатация"])
    const material = {
      source: "task:p:p.png",
      revision: 0,
      rooms: [],
      bucket: "photos",
      title: "Монтаж",
      original: "p.png",
      file: "p.png",
      audience: payload?.audience ?? [],
    }
    return r.fulfill({
      json: { ...api.portal_data, files: [material], orgs: [org, { ...org, name: "Эксплуатация", photos: true }] },
    })
  }
  if (key === "manage_access") {
    const { action, payload } = r.request().postDataJSON()
    if (action === "add") api.manage_access.orgs.push({ ...org, name: payload.name })
  }
  if (key === "electro-create") {
    const { name, login, org } = r.request().postDataJSON()
    profiles.push({ name, username: login, viewer_org: org, id: "new" })
    return r.fulfill({ json: { ok: true } })
  }
  if (key === "p.png") return r.fulfill({ body: readFileSync("public/icons/icon-512.png"), contentType: "image/png" })
  if (url.includes("/sign/photos")) return r.fulfill({ json: [{ path: "p.png", signedURL: "/photos/p.png" }] })
  return r.fulfill({ json: api[key] ?? tables[key]?.map((t) => ({ ...t, updated: now, created: now })) ?? [] })
})
const click = (name) =>
  ["Организации", "Люди", "Копии", "Публикации"].includes(name)
    ? page.locator(".admin-nav").getByRole("link", { name, exact: true }).click()
    : page.getByText(name, { exact: true }).filter({ visible: true }).click()
async function check(name) {
  if (process.env.ADMIN_SHOTS) await page.screenshot({ path: "/tmp/adm-" + name + ".png" })
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), name)
}
try {
  await page.goto(origin + "admin")
  await page.locator(".admin-list button").first().waitFor()
  await check("people")
  await page.getByLabel("Фильтры", { exact: true }).click()
  await page.getByLabel("Группа", { exact: true }).selectOption("admins")
  await page.locator(".admin-list button").nth(1).waitFor({ state: "detached" })
  assert.equal(await page.locator(".admin-list button").count(), 1)
  await click("Сбросить")
  await page.locator(".admin-list button").nth(1).waitFor()
  assert.equal(await page.locator(".admin-list button").count(), 2)
  await click("Организации")
  await page.getByLabel("Поиск", { exact: true }).fill("Управ")
  await page.getByText("Их кабинет").waitFor()
  await check("org")
  await click("Их кабинет")
  await page.getByText("101 Холл").waitFor()
  assert.equal(await page.locator(".portal-tabs button").count(), 2)
  await click("Документы")
  await click("К управлению")
  assert.equal(await page.getByLabel("Поиск", { exact: true }).inputValue(), "Управ")
  await click("Сотрудники · 1")
  await page.locator(".admin-list button").first().waitFor()
  assert.equal(await page.locator(".admin-list button").count(), 1)
  await click("Добавить")
  assert.equal(await page.locator("dialog select").inputValue(), "org:" + org.name)
  await check("editor")
  await click("Отмена")
  await click("Публикации")
  await page.getByLabel("Поиск фото").fill("Монтаж")
  await page.getByText("Скрыто от всех").waitFor()
  await check("photos")
  await page.getByLabel("Просмотреть Монтаж").click()
  await page.locator('[role="dialog"] img').waitFor()
  await click("Закрыть")
  await click("Скрыто от всех")
  await page.locator("dialog").getByLabel("Эксплуатация").check()
  assert.equal(
    await page
      .locator("dialog")
      .getByLabel(/Управляющая компания/)
      .isEnabled(),
    false,
  )
  page.once("dialog", (d) => d.accept())
  await click("Сохранить доступ")
  await page.getByText("Видят · Эксплуатация").waitFor()
  await page.getByLabel("Действия · Монтаж").click()
  await click("История")
  await page.getByText(/Тест · /).waitFor()
  await page.locator("dialog").getByLabel("Закрыть").click()
  await click("Выбрать")
  await page.getByLabel("Выбрать Монтаж").check()
  await click("Доступ · 1")
  await page.locator("dialog").getByLabel("Закрыть").click()
  await page.locator(".publication-actions").getByText("Снять выбор").click()
  await click("Предпросмотр")
  await click("101 Холл")
  await click("К управлению")
  assert.equal(await page.getByLabel("Поиск фото").inputValue(), "Монтаж")
  for (const name of ["Заменить", "Загрузить"]) {
    if (name === "Заменить") await page.getByLabel("Действия · Монтаж").click()
    await click(name)
    await page.getByLabel("Выбрать файл").setInputFiles("public/icons/icon-512.png")
    await page.locator("dialog img").waitFor()
    await click("Загрузить скрытым")
    await page.getByText(/Файл загружен/).waitFor()
    await page.getByText("Скрыто от всех").waitFor()
  }
  await click("Копии")
  await page.getByText("Скачать ZIP").waitFor()
  assert.equal(await page.getByText("Вернуть записи").isVisible(), false)
  await check("copies")
  await click("Восстановление")
  await page.getByText("Вернуть записи").waitFor()
  await check("recovery")
  await click("Организации")
  await click("Добавить")
  await page.getByLabel("Название организации").fill("Тестовая")
  await click("Создать")
  await click("Добавить первого сотрудника")
  assert.equal(await page.locator("dialog select").inputValue(), "org:Тестовая")
  await page.getByLabel("Имя", { exact: true }).fill("Иван")
  await page.getByLabel("Логин", { exact: true }).fill("ivan")
  await page.getByLabel("Пароль", { exact: true }).fill("demo-example")
  await click("Создать")
  await page.locator(".admin-list").getByText("Иван").waitFor()
  assert.equal(await page.locator(".admin-list button").count(), 1)
  console.log("Проверены доступ, предпросмотр, сотрудники, фототека и копии")
} finally {
  await browser.close()
  await server.close()
}
