/**
 * Public Firebase environment helper (retains legacy export names for compatibility).
 */
import firebaseConfig from "../../firebase-applet-config.json";

export function getSupabasePublicEnv(): { url?: string; anonKey?: string } {
  const projectId =
    (import.meta.env.VITE_FIREBASE_PROJECT_ID as string | undefined) ||
    firebaseConfig.projectId ||
    "smfta-shop";
  const apiKey =
    (import.meta.env.VITE_FIREBASE_API_KEY as string | undefined) ||
    firebaseConfig.apiKey ||
    "firebase-configured";
  return {
    url: `https://firestore.googleapis.com/v1/projects/${projectId}`,
    anonKey: apiKey,
  };
}

export function supabaseProjectRef(): string {
  return (
    (import.meta.env.VITE_FIREBASE_PROJECT_ID as string | undefined) ||
    firebaseConfig.projectId ||
    "smfta-shop"
  );
}

export function supabasePublicObjectUrl(bucket: string, path: string): string {
  const cleanBucket = String(bucket || "products").replace(/^\/+|\/+$/g, "");
  const cleanPath = String(path || "").replace(/^\/+/, "");
  return `/firebase-storage/${cleanBucket}/${cleanPath}`;
}

export const supabaseConfigError: string | null = null;
