import { createServerClient } from "@supabase/ssr";
import { NextRequest, NextResponse } from "next/server";
import architectureHtml from "@/lib/architectureHtml";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const headers = { "Cache-Control": "private, no-store", "X-Robots-Tag": "noindex, nofollow" };
const notFound = () => new NextResponse("Not found", { status: 404, headers });

// Serves the architecture page only if the signed-in user has is_masteradmin = true.
export async function GET(request: NextRequest) {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!url || !key) return notFound();

  const supabase = createServerClient(url, key, {
    cookies: { getAll: () => request.cookies.getAll(), setAll() {} },
  });

  const { data: { user } } = await supabase.auth.getUser();
  if (!user?.email) return notFound();

  const { data: profile } = await supabase
    .from("users").select("is_masteradmin").eq("email", user.email).single();
  if (!profile?.is_masteradmin) return notFound();

  return new NextResponse(architectureHtml, {
    status: 200,
    headers: { "Content-Type": "text/html; charset=utf-8", ...headers },
  });
}
