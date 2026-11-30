import { handleWeb } from "../server/plugin";

export const runtime = "nodejs";

export function POST(request: Request) {
  return handleWeb(request);
}
