import { callWeb } from "../call";

export const runtime = "nodejs";

export function POST(request: Request) {
  return callWeb(request);
}
