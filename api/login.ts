import { callWeb } from "../server/call";

export const runtime = "nodejs";

export function POST(request: Request) {
  return callWeb(request);
}
