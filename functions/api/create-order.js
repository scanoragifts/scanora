const allowedTemplates = new Set(["gift", "wedding"]);
const json = (body, status = 200) => new Response(JSON.stringify(body), {
  status,
  headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" }
});

export async function onRequestPost({ request }) {
  let body;
  try {
    body = await request.json();
  } catch {
    return json({ error: "A valid JSON request is required." }, 400);
  }

  const template = body?.templateType;
  const ref = body?.ref || "direct";
  if (!allowedTemplates.has(template) || typeof ref !== "string" || !/^[A-Za-z0-9._-]{1,80}$/.test(ref)) {
    return json({ error: "The selected template or shop referral code is invalid." }, 400);
  }
  return json({ error: "Please refresh the page to use the current checkout." }, 410);
}
