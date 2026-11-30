import { handleWeb } from "../server/plugin";

export const runtime = "nodejs";

export async function GET(request: Request) {
  return handleWeb(request);
}

export async function POST(request: Request) {
  return handleWeb(request);
}
