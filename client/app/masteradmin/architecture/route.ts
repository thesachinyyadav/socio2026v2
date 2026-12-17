import { createServerClient } from "@supabase/ssr";
import { NextRequest, NextResponse } from "next/server";

// Internal architecture reference. Master admins only.
//
// The document is NOT in this repository. It lives in a private Supabase Storage
// bucket (see server/migrations/004-*.sql) and is read with the signed-in user's
// own session, so there are two independent locks:
//   1. this handler: valid session, is_masteradmin, masteradmin_expires_at
//   2. the database: a storage policy that only lets an active master admin read
//      the bucket, so a bug in (1) still cannot expose the file.
// middleware.ts also redirects non-admins away from /masteradmin/* before this runs.
//
// To publish or update the page, upload the HTML to bucket "internal-docs" as
// "architecture.html" from the Supabase dashboard (Storage). Nothing to redeploy.

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const BUCKET = "internal-docs";
const OBJECT_PATH = "architecture.html";

const PRIVATE_HEADERS = {
  "Cache-Control": "private, no-store, max-age=0",
  "X-Robots-Tag": "noindex, nofollow, noarchive",
};

// Same answer for "not signed in", "not an admin", "expired" and "file missing",
// so the response does not reveal that the page exists.
const notFound = () =>
  new NextResponse("Not found", {
    status: 404,
    headers: { "Content-Type": "text/plain; charset=utf-8", ...PRIVATE_HEADERS },
  });

export async function GET(request: NextRequest) {
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const supabaseAnonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!supabaseUrl || !supabaseAnonKey) return notFound();

  const supabase = createServerClient(supabaseUrl, supabaseAnonKey, {
    cookies: {
      getAll() {
        return request.cookies.getAll();
      },
      setAll() {
        // Read-only: this route never needs to refresh or write cookies.
      },
    },
  });

  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user?.email) return notFound();

  const { data: profile, error } = await supabase
    .from("users")
    .select("is_masteradmin, masteradmin_expires_at")
    .eq("email", user.email)
    .single();

  if (error || !profile?.is_masteradmin) return notFound();

  if (
    profile.masteradmin_expires_at &&
    new Date(profile.masteradmin_expires_at).getTime() <= Date.now()
  ) {
    return notFound();
  }

  // Lock 2: this download runs as the user, so the bucket policy applies.
  const { data: file, error: downloadError } = await supabase.storage
    .from(BUCKET)
    .download(OBJECT_PATH);

  if (downloadError || !file) return notFound();

  return new NextResponse(await file.text(), {
    status: 200,
    headers: { "Content-Type": "text/html; charset=utf-8", ...PRIVATE_HEADERS },
  });
}
