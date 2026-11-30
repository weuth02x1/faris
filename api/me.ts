import { callWeb } from "../server/call";

export const runtime = "nodejs";

export function GET(request: Request) {
  return callWeb(request);
}
