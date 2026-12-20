import { createClient } from "npm:@supabase/supabase-js@2"
const headers = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
}
const reply = (status: number, message: string) => Response.json({ message }, { status, headers })
Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers })
  if (req.method !== "POST") return reply(405, "POST")
  const url = Deno.env.get("SUPABASE_URL")!
  const client = createClient(url, Deno.env.get("SUPABASE_ANON_KEY")!, {
    global: { headers: { Authorization: req.headers.get("authorization") ?? "" } },
  })
  // Проверка JWT и полномочий в базе до создания привилегированного клиента.
  const { data: access, error } = await client.rpc("manage_access")
  if (error || !access) return reply(403, "Нет доступа")
  const { login, password, name, org } = await req.json()
  if (
    typeof login !== "string" ||
    !/^[a-z0-9._-]{3,48}$/.test(login) ||
    ["uk", "expluatation", "soyuznio"].includes(login) ||
    typeof password !== "string" ||
    password.length < 10 ||
    typeof name !== "string" ||
    !name.trim() ||
    name.length > 100 ||
    (org !== "" && !access.orgs.some((o: { name: string }) => o.name === org))
  )
    return reply(400, "Проверьте поля")
  const server = createClient(url, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!)
  const result = await server.auth.admin.createUser({
    email: login + "@brigada.local",
    password,
    email_confirm: true,
    app_metadata: { electro_name: name.trim(), ...(org ? { electro_viewer: org } : {}) },
  })
  return result.error ? reply(400, "Не удалось создать пользователя") : reply(200, "Готово")
})
