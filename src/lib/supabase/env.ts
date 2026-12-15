/** Fail closed on missing config or accidental use of the shared Suite database. */
export function requireSupabasePublicConfig() {
  const ref = process.env.SUPABASE_PROJECT_REF;
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
  if (!ref || !/^[a-z0-9]{20}$/.test(ref) || !url || !key || !key.startsWith("sb_publishable_")) throw new Error("Configure the approved independent Supabase project reference, URL and publishable key before signing in.");
  if (["npecinuzhiqyonvyduhc", "fvrwsskwtbtagknngefz", "nftufhffzlokryafcbku"].includes(ref)) throw new Error("The shared Suite database cannot be used by this independent installation.");
  const parsed = new URL(url);
  if (parsed.protocol !== "https:" || parsed.hostname !== `${ref}.supabase.co` || parsed.port || parsed.pathname !== "/" || parsed.search || parsed.hash || parsed.username || parsed.password) throw new Error("The HTTPS Supabase URL must match the approved independent project reference.");
  return { url: parsed.origin, key };
}
