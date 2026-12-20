// Проверка собранной PWA в отдельном профиле Chrome. Сервер Supabase подменён.
import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { preview } from "vite"
import { chromium } from "playwright-core"

const browser = await chromium.launch({ channel: "chrome" })
const server = await preview({ preview: { host: "127.0.0.1", port: 4198 } })
try {
  const origin = server.resolvedUrls.local[0]
  const boot = await browser.newPage({ serviceWorkers: "block" })
  let attempts = 0
  await boot.route("**/assets/index-*.js", (r) => (++attempts === 1 ? r.abort() : r.continue()))
  await boot.goto(origin, { waitUntil: "commit" })
  await boot.getByLabel("Логин").waitFor({ timeout: 6000 })
  assert.equal(attempts, 2)
  await boot.addInitScript(() =>
    Object.defineProperty(window, "localStorage", {
      get() {
        throw new Error("blocked")
      },
    }),
  )
  await boot.reload()
  await boot.getByText(/Браузер блокирует хранилище/).waitFor({ timeout: 4000 })
  await boot.close()
  const p = await browser.newPage({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true })
  p.setDefaultTimeout(15000)
  const now = new Date().toISOString()
  const user = { id: "u", email: "demo@brigada.local", app_metadata: {} }
  const tables = {
    site_photos: [],
    profiles: [{ id: "u", username: "demo", name: "Тест" }],
    objects: [{ id: "o", name: "Объект" }],
    floors: [{ id: "f", object: "o", name: "Этаж" }],
    tasks: [
      { id: "t", floor: "f", system: "electric", assignee: "u", status: "in_progress", title: "Монтаж", steps: {} },
      {
        id: "s",
        floor: "f",
        system: "electric",
        assignee: "u",
        status: "in_progress",
        title: "Тест этапов",
        steps: JSON.stringify([{ text: "Проверка этапа", done: false }]),
      },
    ],
    photos: [{ id: "p", file: "p.png", task: "t", type: "after", author: "u", taken_at: now }],
  }
  let first,
    fail = true
  await p.addInitScript(() => {
    AbortSignal.timeout = undefined
    localStorage.setItem("read-alerts:u", "{")
  })
  await p.context().route("**/*", async (r) => {
    const url = r.request().url()
    if (url.startsWith(origin)) return r.continue()
    const path = new URL(url).pathname
    const key = path.split("/").pop()
    if (key === "token")
      return r.fulfill({
        json: { user, access_token: "test", refresh_token: "demo", expires_in: 3600, token_type: "bearer" },
      })
    if (path.includes("/object/sign/photos")) {
      if (fail) return r.fulfill({ status: 503, json: { message: "wait" } })
      return r.fulfill({
        json: r
          .request()
          .postDataJSON()
          .paths.map((path) => ({ path, signedURL: "/photos/" + path })),
      })
    }
    if (path.includes("/object/photos/") && r.request().method() === "POST") {
      first ??= key
      if (key === first && fail) return r.fulfill({ status: 503, json: { message: "temporary", statusCode: "503" } })
      return r.fulfill({ json: { Key: "photos/" + key } })
    }
    if (key === "apply_changes") {
      for (const change of r.request().postDataJSON().requests) {
        tables[change.table].push({ ...change.body, id: change.id })
      }
      return r.fulfill({ json: [] })
    }
    if (path.endsWith(".png") || path.endsWith(".jpg"))
      return r.fulfill({ body: readFileSync("public/icons/icon-512.png"), contentType: "image/png" })
    const rows = tables[key]?.map((t) => ({ created: now, updated: now, ...t }))
    return r.fulfill({ json: key === "user" ? user : key === "electro_access" ? "crew" : (rows ?? []) })
  })
  const inspect = () =>
    p.evaluate(async () => {
      const db = await new Promise((resolve, reject) => {
        const a = indexedDB.open("electro-user-u")
        a.onsuccess = () => resolve(a.result)
        a.onerror = () => reject(a.error)
      })
      const get = (t) =>
        new Promise((resolve, reject) => {
          const a = db.transaction(t).objectStore(t).getAll()
          a.onsuccess = () => resolve(a.result)
          a.onerror = () => reject(a.error)
        })
      const result = [
        (await get("outbox")).length,
        [...(await get("photos")), ...(await get("site_photos"))].filter((i) => i.localFile?.size).length,
      ]
      db.close()
      return result
    })
  async function expectQueue(count, local) {
    for (let i = 0; i < 80; i++) {
      if (String(await inspect()) === String([count, local])) return
      await p.waitForTimeout(100)
    }
    assert.deepEqual(await inspect(), [count, local])
  }
  await p.goto(origin + "tasks/t")
  await p.getByLabel("Логин").fill("demo")
  await p.getByLabel("Пароль").fill("test")
  await p.getByRole("button", { name: "Войти" }).click()
  await p.locator(".task-tools").waitFor()
  await p.getByText(/Не удалось прочитать этапы/).waitFor()
  await p.waitForFunction(() => navigator.serviceWorker.controller !== null)
  await p.goto(origin)
  await p.getByText("Проверка этапа", { exact: true }).waitFor()
  await p.locator('a[href="/tasks/t"]').first().click()
  await p.locator(".task-tools").waitFor()
  await p.context().setOffline(true)
  for (let i = 0; i < 2; i++) {
    await p.locator(".task-tools input").setInputFiles("public/icons/icon-512.png")
    await p.getByText("До", { exact: true }).click()
    await p.getByText("Сохранить фото", { exact: true }).click()
    await p.locator(".task-tools").waitFor()
  }
  await expectQueue(2, 2)
  await p.reload()
  await p.locator(".task-tools").waitFor()
  await expectQueue(2, 2)
  await p.goto(origin + "hidden-works")
  await p.locator('input[type="file"]').first().setInputFiles("public/icons/icon-512.png")
  await p.locator("form select").first().selectOption("f")
  await p.getByText("Сохранить фото", { exact: true }).click()
  await expectQueue(3, 3)
  await p.goto(origin + "sync")
  const downloading = p.waitForEvent("download")
  await p.getByText("Скачать копию фото").last().click()
  const copy = await downloading
  assert.ok(readFileSync(await copy.path()).length > 0)
  await expectQueue(3, 3)
  await p.context().setOffline(false)
  await expectQueue(1, 3)
  assert.equal(tables.photos.length, 2)
  assert.equal(tables.site_photos.length, 1)
  fail = false
  await p.evaluate(() => window.dispatchEvent(new Event("online")))
  await expectQueue(0, 0)
  assert.equal(new Set(tables.photos.map((t) => t.file)).size, 3)
  console.log(
    "Проверены запуск без сети, сохранение фото задач и скрытых работ, скачивание копии, частичная отправка, автоматический повтор и обновление ссылок",
  )
} finally {
  await browser.close()
  await server.close()
}
