export async function callWeb(request: Request) {
  try {
    const { handleWeb } = await import("./plugin");
    return await handleWeb(request);
  } catch (error) {
    const message = error instanceof Error ? error.message : "تعذر التنفيذ.";
    return new Response(JSON.stringify({ error: message.replace(/\s+/g, " ").slice(0, 180) }), {
      status: 500,
      headers: { "content-type": "application/json; charset=utf-8", "cache-control": "private, no-store" },
    });
  }
}
