import { callWeb } from "../call";

export const runtime = "nodejs";

export function GET(request: Request) {
  return callWeb(request);
}
