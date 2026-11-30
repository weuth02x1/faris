export async function callWeb(request: Request) {
  try {
    const { handleWeb } = await import("./plugin");
    return await handleWeb(request);
  } catch {
    return new Response(JSON.stringify({ error: "تعذر التنفيذ." }), {
      status: 500,
      headers: { "content-type": "application/json; charset=utf-8", "cache-control": "private, no-store" },
    });
  }
}
