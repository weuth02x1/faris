import { handleWeb } from "../server/plugin";

export const runtime = "nodejs";

export function GET(request: Request) {
  return handleWeb(request);
}
