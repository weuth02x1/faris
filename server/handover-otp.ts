function handoverAuth() {
  const url = process.env.HANDOVER_SUPABASE_URL?.trim().replace(/\/$/, "") ?? "";
  const key = process.env.HANDOVER_SUPABASE_SERVICE_ROLE_KEY?.trim() ?? "";
  if (!url || !key) return null;
  return { url, key };
}

export function handoverOtpEnabled() {
  return handoverAuth() !== null;
}

export async function sendHandoverCode(email: string) {
  const auth = handoverAuth();
  if (!auth) return false;
  try {
    const response = await fetch(`${auth.url}/auth/v1/otp`, {
      method: "POST",
      signal: AbortSignal.timeout(8000),
      headers: authHeaders(auth.key),
      body: JSON.stringify({ email, create_user: true }),
    });
    if (!response.ok) {
      console.error(JSON.stringify({ mail: "handover_rejected", status: response.status, detail: (await response.text()).slice(0, 300) }));
      return false;
    }
    return true;
  } catch (error) {
    console.error(JSON.stringify({ mail: "handover_failed", detail: error instanceof Error ? error.message : "unknown" }));
    return false;
  }
}

export async function verifyHandoverCode(email: string, code: string) {
  const auth = handoverAuth();
  if (!auth) return false;
  try {
    const response = await fetch(`${auth.url}/auth/v1/verify`, {
      method: "POST",
      signal: AbortSignal.timeout(8000),
      headers: authHeaders(auth.key),
      body: JSON.stringify({ type: "signup", email, token: code }),
    });
    if (!response.ok) {
      console.error(JSON.stringify({ mail: "handover_verify_rejected", status: response.status, detail: (await response.text()).slice(0, 300) }));
      return false;
    }
    const body = (await response.json().catch(() => null)) as { user?: { id?: unknown } } | null;
    const userId = typeof body?.user?.id === "string" ? body.user.id : "";
    if (userId) await deleteHandoverUser(auth, userId);
    return true;
  } catch (error) {
    console.error(JSON.stringify({ mail: "handover_verify_failed", detail: error instanceof Error ? error.message : "unknown" }));
    return false;
  }
}

async function deleteHandoverUser(auth: { url: string; key: string }, userId: string) {
  try {
    const response = await fetch(`${auth.url}/auth/v1/admin/users/${userId}`, {
      method: "DELETE",
      signal: AbortSignal.timeout(8000),
      headers: authHeaders(auth.key),
    });
    if (!response.ok) {
      console.error(JSON.stringify({ mail: "handover_cleanup_rejected", status: response.status }));
    }
  } catch (error) {
    console.error(JSON.stringify({ mail: "handover_cleanup_failed", detail: error instanceof Error ? error.message : "unknown" }));
  }
}

function authHeaders(key: string) {
  return {
    apikey: key,
    authorization: `Bearer ${key}`,
    "content-type": "application/json",
  };
}
